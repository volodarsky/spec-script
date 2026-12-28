// Файл межсервисного прогона (e2e --services): сервисы, их следующие версии и сценарии обмена. Всё, что можно проверить без запуска, —
// здесь: имена, команды и их маршруты, поля записей, порядок остановок. Ошибка называет место в файле.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { inInt64, isInt, outOfInt64 } from './bigint.ts';
import { parseYamlExact } from './exact.ts';
import type { Consumer, Message } from './events-contract.ts';
import { consumers, eventMessages } from './events-contract.ts';
import { prepare, type Prepared } from './event-routes.ts';
import { migrations } from './e2e-process.ts';
import { markProblem } from './generation.ts';
import { authSchemes, httpEnabled, httpRoutes, routeOf, SYSTEM, type Routes } from './http.ts';
import { parseIR, type IR } from './lib.ts';
import { projectContract } from './project-contract.ts';
import { buildRel, keyOf, loadProfile, migrationsOf, projectOf, type Profile, type Table } from './rel.ts';

/** Один вариант сервиса: каталог проекта с собранной моделью. */
export type Project = { dir: string; go: string; main: string; profile: Profile; ir: IR; tables: Table[]; contract: Prepared; messages: Message[]; consumers: Consumer[];
  source: string; routes: Routes; prefix: string; migrations: string };
export type ServiceSpec = { name: string; now: Project; next?: Project; env: Record<string, string>; seed?: string };
type Actor = { role: string; id: string };
export type Value = unknown;   // $имя — id записи из ответа прежнего вызова
export type Step =
  | { kind: 'call'; service: string; aggregate: string; command: string; actor: Actor; on?: Value; args: Record<string, Value>; as?: string; error?: string }
  | { kind: 'stop' | 'start' | 'redeliver' | 'upgrade' | 'crash'; service: string }
  | { kind: 'resolve'; service: string; consumer: string; of?: Value; event?: string; repeat: 'yes' | 'no'; entry?: string };   // entry — прежний ключ записи журнала
export type RecordCheck = { service: string; aggregate: string; id: Value; fields: Record<string, Value> };
export type CommandCheck = { service: string; aggregate: string; command: string; count: number; error?: string };
export type Exchange = { id: string; title: string; steps: Step[]; records: RecordCheck[]; effects: CommandCheck[]; refused: CommandCheck[]; repeated: CommandCheck[] };
export type ServicesFile = { path: string; timeoutMs: number; services: ServiceSpec[]; scenarios: Exchange[] };

const chain = (p: Project) => migrations(p.migrations).length > 0;
export const schemaOf = (p: Project) => readFileSync(join(p.go, 'pg/zz_schema.sql'), 'utf8');
export class ServicesError extends Error {}
const map = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export function loadProject(dir: string, main?: string): Project {
  if (!existsSync(join(dir, 'profile.yaml'))) throw new Error('нет profile.yaml: нужен каталог проекта SpecScript');
  const at = (f: string) => join(dir, f), profile = loadProfile(at('profile.yaml')), project = projectOf(profile), go = at(project.goDir), file = at('out/model.ir.json');
  if (!existsSync(file)) throw new Error(`нет ${file}: выполните specscript gen`);
  const ir = parseIR(readFileSync(file, 'utf8'), file), stale = markProblem(ir, go, profile);
  if (stale) throw new Error(`${stale}; выполните specscript gen`);
  if (profile.storage?.kind !== 'postgres' || !httpEnabled(profile) || profile.events?.broker !== 'kafka') throw new Error('нужны storage.kind: postgres, api.kind: http и events.broker: kafka в profile.yaml');
  // по журналу видно, какая команда выполнена по какому сообщению: без него путь события не доказать
  if (!profile.journal) throw new Error('нужен journal: true в profile.yaml: по журналу действий сообщение связывается с командой');
  const schemes = authSchemes(profile, ir);
  if (schemes ? !schemes.some(s => s.kind === 'headers') : profile.api?.actor) throw new Error('участника передают заголовки, а в api.auth нет схемы kind: headers');
  const pkg = main ?? `./cmd/${project.name}`;
  if (!pkg.startsWith('./') || pkg.split('/').includes('..') || !existsSync(join(go, pkg))) throw new Error(`нет пакета ${pkg} в ${go}: укажите main (например ./cmd/${project.name})`);
  return { dir, go, main: pkg, profile, ir, tables: buildRel(ir, profile).tables, contract: prepare(projectContract(dir)), messages: eventMessages(ir, profile), consumers: consumers(ir, profile),
    source: profile.events.source ?? project.name, routes: httpRoutes(ir), prefix: profile.api?.basePath ?? '', migrations: at(migrationsOf(profile).dir) };
}

/** Колонка поля записи: по ней прогон сверяет итог. Поле хранится иначе (список, структура, ключ из другой таблицы) — причина. */
export function columnOf(p: Project, aggregate: string, field: string): { column: string; flag?: [string, string]; moment: boolean } | string {
  const t = p.tables.find(x => x.role === 'root' && x.aggregate === aggregate);
  if (!t || t.hosted) return `записи ${aggregate} хранятся не в своей таблице: сверить их нельзя`;
  const c = t.columns.find(x => x.path.length === 1 && x.path[0] === field);
  if (!Object.hasOwn(p.ir.aggregates[aggregate].fields, field)) return `у ${aggregate} нет поля ${field}`;
  if (!c || c.json || c.partRef || c.idOf && c.idOf !== aggregate && keyOf(p.tables.find(x => x.role === 'root' && x.aggregate === c.idOf) ?? t).surrogate) return `${aggregate}.${field} хранится не одним значением в таблице: сверьте другое поле`;
  return { column: c.name, ...(c.flag ? { flag: c.flag } : {}), moment: c.kind === 'timestamptz' };
}

/** Целое вне диапазона своего типа: место внутри значения и причина. Прочее сверяет сам сервис. */
function wideAt(f: any, v: unknown, types: Record<string, any>, at: string): [string, string] | undefined {
  if (f?.type === 'list' && Array.isArray(v)) { for (const [i, x] of v.entries()) { const bad = wideAt(f.of, x, types, `${at}[${i}]`); if (bad) return bad; } return; }
  if (f?.type === 'model' && map(v)) { for (const [k, x] of Object.entries(v)) { const bad = wideAt(types[f.model]?.[k], x, types, `${at}.${k}`); if (bad) return bad; } return; }
  if (f?.type !== 'int' || !(isInt(v) || typeof v === 'string' && /^-?\d+$/.test(v))) return;
  const n = BigInt(v);
  return !inInt64(n) ? [at, outOfInt64(n)] : !f.big && !Number.isSafeInteger(Number(n)) ? [at, `${n} — вне точного диапазона целых: весь int64 — у поля с @bigint`] : undefined;
}

export function loadServicesFile(path: string): ServicesFile {
  let doc: any;
  try { doc = parseYamlExact(readFileSync(path, 'utf8')); } catch (e) { throw new ServicesError(`${path}: ${(e as Error).message}`); }
  const fail = (at: string, text: string): never => { throw new ServicesError(`${path}: ${at} — ${text}`); };
  const object = (x: unknown, at: string, keys: string[]): Record<string, any> => {
    if (!map(x)) return fail(at, 'нужны поля «имя: значение»');
    const odd = Object.keys(x).find(k => !keys.includes(k));
    return odd === undefined ? x : fail(`${at}.${odd}`, `нет такой настройки (есть ${keys.join(', ')})`);
  };
  const list = (x: unknown, at: string): unknown[] => x === undefined ? [] : Array.isArray(x) ? x : fail(at, 'нужен список');
  const text = (x: unknown, at: string): string => typeof x === 'string' && x.trim() ? x : fail(at, 'нужна непустая строка');
  const root = object(doc, 'файл', ['timeout', 'services', 'scenarios']), dir = dirname(resolve(path));
  const limit = /^([1-9]\d*)(s|m)$/.exec(String(root.timeout ?? '30s')) ?? fail('timeout', 'срок вида 30s или 2m');

  const project = (at: string, d: unknown, main: unknown): Project => {
    const p = resolve(dir, text(d, at));
    try { return loadProject(p, main === undefined ? undefined : text(main, at.replace(/\.\w+$/, '.main'))); } catch (e) { return fail(at, `${p}: ${(e as Error).message}`); }
  };
  if (!map(root.services)) fail('services', 'нужны сервисы «имя: { dir }»');
  const services: ServiceSpec[] = Object.entries(root.services).map(([name, raw]) => {
    const at = `services.${name}`, s = object(raw, at, ['dir', 'main', 'next', 'env', 'seed']);
    if (!/^[a-z][a-z0-9-]{0,30}$/.test(name)) fail(at, 'имя сервиса: латиница в нижнем регистре, цифры, -, не длиннее 31 знака');
    const now = project(`${at}.dir`, s.dir, s.main), next = s.next === undefined ? undefined : project(`${at}.next`, s.next, s.main);
    if (next && next.source !== now.source) fail(`${at}.next`, `отправитель событий ${next.source}, а у прежней версии ${now.source}: это другой сервис`);
    if (next && chain(now) !== chain(next)) fail(`${at}.next`, 'миграции есть только у одной версии: обновить базу нечем');
    // базе прежней версии достанутся только новые миграции: изменённая прежняя осталась бы незамеченной
    const later = next ? migrations(next.migrations) : [], changed = next && migrations(now.migrations).find(m => later.find(x => x.Version === m.Version)?.SQL !== m.SQL);
    if (changed) fail(`${at}.next`, `миграция ${String(changed.Version).padStart(4, '0')}_${changed.Name} не та же, что у прежней версии: применённые миграции не меняют`);
    if (next && !chain(next) && schemaOf(now) !== schemaOf(next)) fail(`${at}.next`, 'схема базы изменилась, а миграций нет: запишите их командой specscript evolve --write');
    const env = s.env === undefined ? {} : object(s.env, `${at}.env`, Object.keys(map(s.env) ? s.env : {})), odd = Object.entries(env).find(([, v]) => typeof v === 'object');
    if (odd) fail(`${at}.env.${odd[0]}`, 'нужно простое значение');
    const seed = s.seed === undefined ? undefined : resolve(dir, text(s.seed, `${at}.seed`));
    if (seed && !existsSync(seed)) fail(`${at}.seed`, `нет файла ${seed}`);
    return { name, now, ...(next ? { next } : {}), env: Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])), ...(seed ? { seed } : {}) };
  });
  if (services.length < 2) fail('services', 'нужны хотя бы два сервиса; события одного сервиса проверяет e2e --events');
  for (const [i, s] of services.entries()) {
    const twin = services.slice(0, i).find(x => x.now.source === s.now.source || x.now.contract.service === s.now.contract.service);
    if (twin) fail(`services.${s.name}`, `отправитель событий тот же, что у ${twin.name} (${s.now.source}): номера их событий совпали бы`);
    for (const c of s.now.consumers) { const other = services.slice(0, i).find(x => x.now.consumers.some(y => y.topic === c.topic && y.group === c.group)); if (other) fail(`services.${s.name}`, `группа ${c.group} уже читает ${c.topic} в ${other.name}: сообщения разделились бы`); }
  }

  const serviceOf = (x: unknown, at: string) => services.find(s => s.name === x) ?? fail(at, `нет сервиса ${x} (есть ${services.map(s => s.name).join(', ')})`);
  // «сервис.Агрегат» или «сервис.Агрегат.Команда»: есть в той версии сервиса, которая работает к этому месту
  const target = (x: unknown, at: string, version: (s: ServiceSpec) => Project, command: boolean) => {
    const [name, aggregate, cmd, ...more] = text(x, at).split('.');
    if (more.length || !aggregate || !cmd === command) return fail(at, `нужно «сервис.Агрегат${command ? '.Команда' : ''}»`);
    const s = serviceOf(name, at), p = version(s);
    if (!Object.hasOwn(p.ir.aggregates, aggregate)) return fail(at, `в ${name} нет агрегата ${aggregate}`);
    if (command && !Object.hasOwn(p.ir.aggregates[aggregate].commands, cmd)) return fail(at, `в ${name} нет команды ${aggregate}.${cmd}`);
    return { s, p, aggregate, command: cmd };
  };
  const ids = new Set<string>();
  const scenarios = list(root.scenarios, 'scenarios').map((raw, n): Exchange => {
    const place = `scenarios[${n}]`, x = object(raw, place, ['id', 'title', 'steps', 'then']), id = text(x.id, `${place}.id`), at = id;
    if (ids.has(id)) fail(at, 'id повторяется'); ids.add(id);
    const names = new Set<string>(), off = new Set<string>(), upgraded = new Set<string>(), version = (s: ServiceSpec) => upgraded.has(s.name) ? s.next! : s.now;
    const known = (v: unknown, where: string): void => {
      if (typeof v === 'string' && v.startsWith('$') && !v.startsWith('$$')) { if (!names.has(v.slice(1))) fail(where, `${v}: до этого места нет вызова с as: ${v.slice(1)}`); }
      else if (Array.isArray(v)) v.forEach((e, i) => known(e, `${where}[${i}]`));
      else if (map(v)) for (const [k, e] of Object.entries(v)) known(e, `${where}.${k}`);
    };
    const steps = list(x.steps, `${at}.steps`).map((rawStep, i): Step => {
      const here = `${at}.steps[${i}]`, kind = map(rawStep) ? (['call', 'stop', 'start', 'redeliver', 'upgrade', 'crash', 'resolve'] as const).filter(k => k in rawStep) : [];
      if (kind.length !== 1) return fail(here, 'нужно одно действие: call, stop, start, redeliver, upgrade, crash или resolve');
      if (kind[0] === 'resolve') {
        const step = object(rawStep, here, ['resolve', 'of', 'event', 'repeat', 'entry']), [name, consumer, ...more] = text(step.resolve, `${here}.resolve`).split('.');
        if (!consumer || more.length) return fail(`${here}.resolve`, 'нужно «сервис.приём»: приём — имя из events.consume');
        const s = serviceOf(name, `${here}.resolve`), all = version(s).consumers, c = all.find(x => x.name === consumer);
        if (!c) return fail(`${here}.resolve`, `в ${name} нет приёма ${consumer} (есть ${all.map(x => x.name).join(', ') || '—'})`);
        if (!c.errors) return fail(`${here}.resolve`, `у приёма ${consumer} не задана тема errors: спорное сообщение не откладывается, приём на нём стоит`);
        if (off.has(s.name)) fail(here, `${s.name} остановлен`);
        if (step.repeat !== 'yes' && step.repeat !== 'no') return fail(`${here}.repeat`, 'нужно решение: yes — повтор, no — новое сообщение');
        if (step.entry !== undefined && step.repeat !== 'yes') fail(`${here}.entry`, 'прежняя запись называется только при repeat: yes');
        known(step.of, `${here}.of`);
        return { kind: 'resolve', service: s.name, consumer, repeat: step.repeat, ...(step.of === undefined ? {} : { of: step.of }), ...(step.event === undefined ? {} : { event: text(step.event, `${here}.event`) }), ...(step.entry === undefined ? {} : { entry: text(step.entry, `${here}.entry`) }) };
      }
      if (kind[0] !== 'call') {
        const step = object(rawStep, here, [kind[0]]), s = serviceOf(step[kind[0]], here), down = off.has(s.name);
        if (kind[0] === 'crash' && !down) fail(here, `${s.name} работает: сначала stop, потом вызов, событие которого он возьмёт, потом crash`);
        if (kind[0] === 'start' ? !down : down && kind[0] !== 'upgrade' && kind[0] !== 'crash') fail(here, `${s.name} ${down ? 'уже остановлен' : 'уже работает'}`);
        if (kind[0] === 'stop') off.add(s.name);
        if (kind[0] === 'start') off.delete(s.name);
        if ((kind[0] === 'redeliver' || kind[0] === 'crash') && !version(s).consumers.length) fail(here, `${s.name} сообщений не принимает: ${kind[0] === 'crash' ? 'прервать нечего' : 'повторять нечего'}`);
        if (kind[0] === 'upgrade') { if (!s.next) fail(here, `у ${s.name} нет следующей версии: укажите services.${s.name}.next`); if (upgraded.has(s.name)) fail(here, `${s.name} уже обновлён`); upgraded.add(s.name); }
        return { kind: kind[0], service: s.name };
      }
      const c = object(rawStep, here, ['call', 'actor', 'on', 'args', 'as', 'error']), t = target(c.call, `${here}.call`, version, true), cmd = t.p.ir.aggregates[t.aggregate].commands[t.command!];
      if (off.has(t.s.name)) fail(here, `${t.s.name} остановлен`);
      const route = t.p.routes.commands.find(r => r.agg === t.aggregate && r.cmd === t.command);
      if (!route) return fail(`${here}.call`, `у ${t.aggregate}.${t.command} нет маршрута HTTP`);
      const who = typeof c.actor === 'string' ? { role: c.actor } : object(c.actor, `${here}.actor`, ['role', 'id']), role = text(who.role, `${here}.actor`);
      if (role === SYSTEM || !t.p.ir.actors.includes(role)) fail(`${here}.actor`, `роль ${role} не принимается по HTTP (есть ${t.p.ir.actors.filter(a => a !== SYSTEM).join(', ')})`);
      const args = c.args === undefined ? {} : object(c.args, `${here}.args`, Object.keys(cmd.params));
      known(args, `${here}.args`); known(c.on, `${here}.on`);
      // отказ ждут и от негодного ввода: такой сценарий вправе послать что угодно
      if (c.error === undefined) for (const [k, v] of Object.entries(args)) { const bad = wideAt(cmd.params[k], v, t.p.ir.types as any ?? {}, `${here}.args.${k}`); if (bad) fail(...bad); }
      if (!route.factory !== (c.on !== undefined)) fail(here, route.factory ? 'команда создаёт запись: on не нужен' : 'нужен on: id записи');
      if (c.error !== undefined) text(c.error, `${here}.error`);
      if (c.as !== undefined) { if (!/^[A-Za-z]\w*$/.test(String(c.as)) || names.has(c.as)) fail(`${here}.as`, 'имя: латиница и цифры, без повторов'); if (c.error !== undefined) fail(`${here}.as`, 'у отказа нет записи'); names.add(c.as); }
      return { kind: 'call', service: t.s.name, aggregate: t.aggregate, command: t.command!, actor: { role, id: who.id === undefined ? 'e2e' : String(who.id) }, ...(c.on !== undefined ? { on: c.on } : {}), args, ...(c.as ? { as: c.as } : {}), ...(c.error !== undefined ? { error: c.error } : {}) };
    });
    if (!steps.some(s => s.kind === 'call')) fail(`${at}.steps`, 'нет ни одного вызова');
    const then = x.then === undefined ? {} : object(x.then, `${at}.then`, ['records', 'effects', 'refused', 'repeated']), count = (v: unknown, where: string) => v === undefined ? 1 : Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : fail(where, 'нужно целое число');
    const records = list(then.records, `${at}.then.records`).map((r, i): RecordCheck => {
      const here = `${at}.then.records[${i}]`, o = object(r, here, ['record', 'id', 'fields']), t = target(o.record, `${here}.record`, version, false);
      if (o.id === undefined) fail(here, 'нужен id'); known(o.id, `${here}.id`);
      const fields = map(o.fields) && Object.keys(o.fields).length ? o.fields : fail(`${here}.fields`, 'нужны поля «имя: значение»');
      known(fields, `${here}.fields`);
      for (const [f, v] of Object.entries(fields)) { const col = columnOf(t.p, t.aggregate, f); if (typeof col === 'string') fail(`${here}.fields.${f}`, col); if (typeof v === 'object' && v !== null) fail(`${here}.fields.${f}`, 'нужно простое значение'); const bad = wideAt(t.p.ir.aggregates[t.aggregate].fields[f], v, {}, `${here}.fields.${f}`); if (bad) fail(...bad); }
      return { service: t.s.name, aggregate: t.aggregate, id: o.id, fields };
    });
    const checks = (key: 'effects' | 'refused' | 'repeated') => list(then[key], `${at}.then.${key}`).map((r, i): CommandCheck => {
      const here = `${at}.then.${key}[${i}]`, o = object(r, here, ['command', 'count', ...(key === 'refused' ? ['error'] : [])]), t = target(o.command, `${here}.command`, version, true);
      return { service: t.s.name, aggregate: t.aggregate, command: t.command!, count: count(o.count, `${here}.count`), ...(key === 'refused' ? { error: text(o.error, `${here}.error`) } : {}) };
    });
    return { id, title: x.title === undefined ? id : text(x.title, `${at}.title`), steps, records, effects: checks('effects'), refused: checks('refused'), repeated: checks('repeated') };
  });
  if (!scenarios.length) fail('scenarios', 'нужен хотя бы один сценарий');
  return { path, timeoutMs: Number(limit[1]) * (limit[2] === 'm' ? 60_000 : 1000), services, scenarios };
}
export const routeFor = (p: Project, aggregate: string, command: string) => p.routes.commands.find(r => r.agg === aggregate && r.cmd === command) ?? routeOf(p.routes, command)!;
/** Значение с подстановкой: $имя — id из ответа, $$ — знак доллара. */
export const resolveValue = (v: unknown, ids: Map<string, string>): unknown => typeof v === 'string' ? (v.startsWith('$$') ? v.slice(1) : v.startsWith('$') ? ids.get(v.slice(1)) : v)
  : Array.isArray(v) ? v.map(e => resolveValue(e, ids)) : map(v) ? Object.fromEntries(Object.entries(v).map(([k, e]) => [k, resolveValue(e, ids)])) : v;

// specscript play — исследование модели на копии состояния: читатель берёт действие сценария, меняет вход и видит проверки,
// ветку, итог, записи, события и вложенные вызовы. Считает тот же симулятор, что check и explore (sequenceSteps); файлы
// проекта не меняются, уведомления и события никуда не отправляются. Сервер слушает только 127.0.0.1.
import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { canonInt, inInt64, outOfInt64, parseJsonExact } from './bigint.ts';
import { loadScenarioSet, stepDetail, type LoadedScenarios } from './check.ts';
import type { SourcePoint } from './command-ir.ts';
import { compileModel } from './compile-model.ts';
import { checkCoverage, type CheckCoverage } from './coverage/checks.ts';
import { reportFor } from './diagnostics.ts';
import { classify, guaranteeOf, sequenceSteps, stepAction, type Move } from './explore.ts';
import { labelOf, moneyLabel, shownValue } from './labels.ts';
import { DEFAULT_AT, givenIds, idNotation, loadIR, ownerOf, resolveScenarioIds, type CommandScenario, type Dict, type IR } from './lib.ts';
import { PAGE } from './play-page.ts';
import { errorText, paramLabel } from './reading/card.ts';
import { derivedType, normalized, scenarioId, useIdNotation } from './reading/facts.ts';
import { loadProfile } from './rel.ts';
import { siteAddresses } from './addresses.ts';
import { scaledValue } from './scale.ts';
import { addressed, type TraceNode } from './trace.ts';
import type { Fact, Step, World } from './simulator/simulator.ts';

const IR_PATH = 'out/model.ir.json';
type Input = { key: string; label: string; control: 'enum' | 'boolean' | 'text' | 'json'; value: string | null; shown: string; optional: boolean; options?: { value: string; label: string }[]; hint?: string };
export type Item = { scenario: string; title: string; step?: number; command: string; sc: CommandScenario; prefix: Move[]; point?: SourcePoint; problem?: string };
// правка входа: значения — текстом, как в форме; null — «нет значения»; отсутствует — как в сценарии
export type Edits = { args?: Record<string, string | null>; actor?: string; as?: string | null; at?: string; given?: { type: string; id: string; field: string; value: string | null }[] };
type Line = { label: string; before?: string; after: string };
export type Played = {
  outcome: { kind: 'done' | 'refused' | 'violation' | 'undecided' | 'invalid'; text: string; code?: string; nested?: boolean };
  edited: boolean; earlier: { step: number; command: string; outcome: string }[];
  checks: { id: string; address: string; ok: boolean; error: string; text: string; source?: string }[];
  branches: { command: string; label: string; branch: number; when?: string; from?: string; to?: string; depth: number; creates?: string }[];
  changes: { record: string; lines: Line[] }[]; created: { record: string; lines: Line[] }[];
  events: { name: string; label: string; lines: Line[] }[]; notified: { to: string; text: string }[]; withdrawn: string[];
  trace: (TraceNode & { depth: number; label?: string; source?: string })[];
  shown: Record<string, string>;
};
export class EditError extends Error {}

export function createPlay(ir: IR, files: LoadedScenarios[], tz = 'UTC') {
  const items: Item[] = [];
  for (const file of files) {
    const ids = resolveScenarioIds(ir, file);
    const problem = (id: string) => { const e = ids.get(id)?.errors[0]; return e ? { problem: e } : {}; };
    const add = (sc: CommandScenario, prefix: Move[], point?: SourcePoint, step?: number) => {
      const type = ownerOf(ir, sc.when.command);
      if (type) items.push({ scenario: sc.id, title: sc.title, ...(step ? { step } : {}), command: `${type}.${sc.when.command}`, sc, prefix, point, ...problem(sc.id) });
    };
    for (const [i, sc] of file.scenarios.entries()) if (sc.when) add(sc as CommandScenario, [], file.points[i]);
    for (const [k, f] of (file.flows ?? []).entries()) for (const [n, st] of f.steps.entries()) if (st.when) {
      const { sc, prefix } = stepAction(f, n);
      add(sc, prefix, file.flowPoints?.[k], n + 1);
    }
  }
  let known: Map<string, CheckCoverage> | undefined;
  const checkOf = (id: string) => (known ??= new Map(checkCoverage(ir, new Map()).map(c => [c.id, c]))).get(id);
  const name = (key: string) => labelOf(ir, key);
  const show = (f: any, v: unknown) => shownValue(ir, f, v, { timezone: tz });
  useIdNotation(ir, idNotation(ir, loadProfile()));   // id в подписях — как в сценарии (invoice_1)
  const recordName = (t: string, id: string) => `${name(t)} ${scenarioId(ir, t, id)}`;

  // ---------- значения формы ----------
  const complex = (f: any) => ['json', 'list', 'model'].includes(f.type);
  const text = (f: any, v: unknown): string | null => v === undefined || v === null ? null : complex(f) || typeof v === 'object' ? JSON.stringify(v)
    : f.type === 'int' && f.scale ? show(f, v).replace(/[\s\u00a0]/g, '').replace(',', '.') : String(v);
  function parse(f: any, s: string | null, label: string): unknown {
    if (s === null) return null;
    const bad = (why: string) => new EditError(`${label}: ${why}`);
    if (complex(f)) { try { return parseJsonExact(s); } catch { throw bad('неверный JSON'); } }
    if (f.type === 'int') {
      if (f.scale) {
        // в форме — значение («60» — это 60,00), а не хранимое целое, как целое число в сценарии
        const r = /^-?\d+([.,]\d+)?$/.test(s) ? scaledValue(f.scale, /[.,]/.test(s) ? s : `${s},0`, !!f.big) : undefined;
        if (!r) throw bad(`нужно число, после запятой — не больше ${f.scale}`);
        if ('error' in r) throw bad(r.error);
        return r.value;
      }
      if (!/^-?\d+$/.test(s)) throw bad(f.unit === 'kopeck' ? 'нужно целое число копеек' : 'нужно целое число');
      if (!inInt64(BigInt(s))) throw bad(outOfInt64(s));
      const v = canonInt(BigInt(s));
      if (typeof v === 'bigint' && !f.big) throw bad('слишком большое число');
      return v;
    }
    if (f.type === 'boolean') { if (s !== 'true' && s !== 'false') throw bad('нужно true или false'); return s === 'true'; }
    if (f.type === 'enum' && f.values && !f.values.includes(s)) throw bad(`нет значения «${s}»`);
    if (f.type === 'plainDate' && !(/^\d{4}-\d\d-\d\d$/.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.startsWith(s))) throw bad('нужна дата ГГГГ-ММ-ДД');
    if (f.type === 'utcDateTime') {
      if (!/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(s) || !Number.isFinite(Date.parse(s))) throw bad('нужен момент с поясом: 2026-11-10T10:45:00+03:00');
      return normalized(f, s);
    }
    return s;
  }
  const input = (key: string, label: string, f: any, v: unknown): Input => ({ key, label: moneyLabel(label, f), value: text(f, v), shown: show(f, v), optional: !!f.optional,
    control: f.type === 'enum' && f.values ? 'enum' : f.type === 'boolean' ? 'boolean' : complex(f) ? 'json' : 'text',
    ...(f.type === 'enum' && f.values ? { options: f.values.map((x: string) => ({ value: x, label: labelOf(ir, `${f.enum}.${x}`, x) })) } : {}),
    ...(f.type === 'int' && f.unit === 'kopeck' && !f.scale ? { hint: 'в копейках' } : {}) });
  const MOMENT = { type: 'utcDateTime' };

  const paramsOf = (item: Item): Record<string, any> => { const [t, c] = item.command.split('.'); return ir.aggregates[t].commands[c].params ?? {}; };
  const paramName = (item: Item, k: string) => { const [t, c] = item.command.split('.'); return paramLabel(ir, t, c, k, paramsOf(item)[k]); };
  const own = (item: Item, sc = item.sc, when = sc.when): Move => ({ command: when.command, args: when.args, actor: when.actor, as: when.as, at: when.at ?? DEFAULT_AT,
    ...(item.prefix.length && when.on !== undefined ? { on: when.on } : {}) });
  const steps = (item: Item, sc = item.sc) => sequenceSteps(ir, sc, item.point, [...item.prefix, own(item, sc)]);

  // ---------- вход действия ----------
  function describe(item: Item) {
    let world: World = {}, problem = item.problem;
    // состояние — до первого шага: его и можно менять, шаги до выбранного повторяются от него
    if (!problem) try { world = stepDetail.get(steps(item)[0])!.before(); } catch (e) {
      const partial = (e as any).partial?.[0] as Step | undefined;
      if (partial) world = stepDetail.get(partial)?.before() ?? {}; else problem = String((e as Error).message);
    }
    const [type, cmd] = item.command.split('.'), when = item.sc.when;
    return {
      scenario: item.scenario, title: item.title, step: item.step, command: item.command, label: name(item.command), description: ir.docs?.[item.command], problem,
      source: item.point && `${item.point.file}:${item.point.line}`, before: item.prefix.map(m => ({ step: m.step! + 1, label: name(`${ownerOf(ir, m.command)}.${m.command}`) })),
      params: Object.entries(paramsOf(item)).map(([k, f]) => input(k, paramName(item, k), f, when.args[k])),
      actor: { value: when.actor, options: [...new Set([...ir.actors, ...ir.aggregates[type].commands[cmd].actors, when.actor])].map(r => ({ value: r, label: labelOf(ir, `${ir.roleEnum ?? 'Role'}.${r}`, r) })) },
      as: when.as ?? null, at: input('at', 'Время', MOMENT, when.at ?? DEFAULT_AT),
      records: Object.entries(world).flatMap(([t, byId]) => Object.entries(byId).map(([id, state]) => ({ type: t, id, label: recordName(t, id), own: t === type,
        fields: Object.entries<any>(ir.aggregates[t].fields).filter(([k]) => k !== 'id').map(([k, f]) => input(k, labelOf(ir, `${t}.${k}`, k), f, state[k])) }))),
    };
  }

  function edit(item: Item, e: Edits): { sc: CommandScenario; shown: Record<string, string> } {
    const params = paramsOf(item), args = { ...item.sc.when.args }, given = structuredClone(item.sc.given) as Record<string, Dict[]>, shown: Record<string, string> = {};
    for (const [k, s] of Object.entries(e.args ?? {})) {
      if (!Object.hasOwn(params, k)) throw new EditError(`у команды нет параметра ${k}`);
      const v = parse(params[k], s, paramName(item, k));
      if (v === null) delete args[k]; else args[k] = v;
      shown[`args.${k}`] = show(params[k], v ?? undefined);
    }
    for (const g of e.given ?? []) {
      const a = Object.hasOwn(ir.aggregates, g.type) ? ir.aggregates[g.type] : undefined, f = a && Object.hasOwn(a.fields, g.field) && g.field !== 'id' ? a.fields[g.field] : undefined;
      if (!a || !f) throw new EditError(`нет поля ${g.type}.${g.field}`);
      const v = parse(f, g.value, `${recordName(g.type, g.id)}: ${labelOf(ir, `${g.type}.${g.field}`, g.field)}`), list = (given[g.type] ??= []), i = givenIds(ir, given, g.type).indexOf(g.id);
      // id — явно: у образца другого статуса он может быть другим
      if (i < 0) list.push({ id: g.id, [g.field]: v }); else list[i] = { ...list[i], id: list[i].id ?? g.id, [g.field]: v };
      shown[`given.${g.type}.${g.id}.${g.field}`] = show(f, v);
    }
    const when = { ...item.sc.when, args };
    if (e.actor !== undefined) when.actor = e.actor;
    if (e.as !== undefined) { if (e.as === null || e.as === '') delete when.as; else when.as = e.as; }
    if (e.at !== undefined) { when.at = parse(MOMENT, e.at, 'Время') as string; shown.at = show(MOMENT, when.at); }
    return { sc: { ...item.sc, given, when } as CommandScenario, shown };
  }

  // ---------- итог ----------
  const fieldType = (t: string, k: string) => ir.aggregates[t].fields[k] ?? derivedType(ir, t, k);
  const lines = (t: string, state: Dict, was?: Dict): Line[] => {
    const a = ir.aggregates[t], out: Line[] = [];
    for (const k of new Set([...Object.keys(a.fields), ...Object.keys(a.derived ?? {})])) {
      if (k === 'id' || (was ? isDeepStrictEqual(state[k] ?? null, was[k] ?? null) : state[k] === undefined || state[k] === null)) continue;
      const f = fieldType(t, k);
      out.push({ label: moneyLabel(labelOf(ir, `${t}.${k}`, k), f), ...(was ? { before: show(f, was[k]) } : {}), after: show(f, state[k]) });
    }
    return out;
  };
  const refusal = (code: string) => { const x = errorText(ir, code); return x.label === code ? code : `${x.label} (${code})`; };
  const outcomeOf = (st: Step): Played['outcome'] => st.violation ? { kind: 'violation', code: st.violation, text: guaranteeOf(ir, 'invariant', st.violation).text }
    : st.ensures ? { kind: 'violation', code: st.ensures, text: guaranteeOf(ir, 'ensures', st.ensures).text }
    : st.error ? { kind: 'refused', code: st.error, text: refusal(st.error), ...(stepDetail.get(st)?.nested ? { nested: true } : {}) }
    : { kind: 'done', text: 'Команда выполнена' };
  const branchOf = (f: Fact): Played['branches'][number] => {
    const b = ir.aggregates[f.aggregate].commands[f.command].branches[f.branch], state = (t: string, s: string) => labelOf(ir, `${(ir.aggregates[t].fields[ir.aggregates[t].stateField] as any)?.enum}.${s}`, s);
    const base = { command: `${f.aggregate}.${f.command}`, label: name(`${f.aggregate}.${f.command}`), branch: f.branch, depth: f.depth, ...(b.when ? { when: (ir as any).exprSrc?.[f.aggregate]?.[b.when] ?? b.when } : {}) };
    return f.kind === 'creates' ? { ...base, creates: `${name(f.target)}: ${state(f.target, f.status)}` }
      : { ...base, ...(f.kind === 'transition' ? { from: state(f.aggregate, f.from) } : {}), ...(f.to ? { to: state(f.aggregate, f.to) } : {}) };
  };

  // трасса для чтения: адрес, подпись, глубина вложенности и место в модели
  const traceOf = (nodes: TraceNode[]): Played['trace'] => {
    address ??= siteAddresses(ir);
    const depth = (x: TraceNode): number => (x.in ? depth(nodes[x.in - 1]) + 1 : 0);
    return addressed(nodes, address).map((x, i) => {
      const [t, c] = nodes[i].at.split(/[.#]/), at = checkOf(nodes[i].at)?.location ?? (c && x.kind !== 'status' ? ir.commandSources?.[`${t}.${c}`]?.declaration : undefined);
      const label = x.kind === 'status' ? labelOf(ir, `${(ir.aggregates[t].fields[ir.aggregates[t].stateField] as any)?.enum}.${c}`, c) : x.kind === 'guard' || x.kind === 'branch' ? undefined : name(nodes[i].at);
      return { ...x, depth: depth(x), ...(label && label !== x.at ? { label } : {}), ...(at ? { source: `${at.file}:${at.line}` } : {}) };
    });
  };
  let address: ReadonlyMap<string, string> | undefined;

  function run(item: Item, e: Edits = {}): Played {
    const { sc, shown } = edit(item, e);
    const res: Played = { outcome: { kind: 'invalid', text: '' }, edited: !isDeepStrictEqual({ w: sc.when, g: sc.given }, { w: item.sc.when, g: item.sc.given }), earlier: [], trace: [], checks: [], branches: [], changes: [], created: [], events: [], notified: [], withdrawn: [], shown };
    if (item.problem) { res.outcome.text = item.problem; return res; }
    const earlier = (list: Step[]) => { res.earlier = list.slice(0, item.prefix.length).map((st, i) => ({ step: item.prefix[i].step! + 1, command: name(`${ownerOf(ir, item.prefix[i].command)}.${item.prefix[i].command}`), outcome: outcomeOf(st).text })); };
    let done: Step[];
    try { done = steps(item, sc); } catch (x) {
      const c = classify(x), partial = ((x as any).partial ?? []).filter(Boolean) as Step[];
      earlier(partial);
      const at = partial.length < item.prefix.length ? `Шаг ${item.prefix[partial.length].step! + 1}: ` : '';
      res.outcome = 'skipped' in c ? { kind: 'invalid', text: at + c.skipped.replace(/^given: /, 'такой записи быть не может — ') } : { kind: 'undecided', code: c.id, text: at + guaranteeOf(ir, c.kind, c.id).text };
      return res;
    }
    earlier(done);
    const st = done.at(-1)!, d = stepDetail.get(st)!, before = d.before();
    res.outcome = outcomeOf(st);
    res.checks = d.checks.map(h => { const c = checkOf(h.id); return { id: h.id, address: c?.address ?? h.id, ok: h.ok, error: c ? refusal(c.error) : '', text: c?.written ?? '', ...(c?.location ? { source: `${c.location.file}:${c.location.line}` } : {}) }; });
    res.branches = d.facts.map(branchOf);
    res.trace = traceOf(d.trace);
    for (const [t, byId] of Object.entries(before)) for (const [id, was] of Object.entries(byId)) {
      if (st.states[t]?.[id] === null) { res.changes.push({ record: `${recordName(t, id)} — удалена`, lines: [] }); continue; }
      const diff = lines(t, st.states[t]?.[id] ?? was, was);
      if (diff.length) res.changes.push({ record: recordName(t, id), lines: diff });
    }
    res.created = st.created.map(c => ({ record: recordName(c.type, String(c.state.id)), lines: lines(c.type, c.state) }));
    res.events = st.events.map(ev => ({ name: ev.name, label: name(ev.name), lines: Object.entries(ev.data).map(([k, v]) => {
      const f = eventField(ev.name, k);
      return { label: moneyLabel(labelOf(ir, `${ev.name}.${k}`, k), f), after: show(f, v) };
    }) }));
    res.notified = st.notified.map(n => ({ to: n.to, text: n.text }));
    res.withdrawn = [...st.withdrawn];
    return res;
  }
  const eventField = (event: string, k: string): any => { const e = (ir.events as any)?.[event]; return e?.fields?.[k] ?? e?.[k]; };
  return { items, describe, run };
}
export type Play = ReturnType<typeof createPlay>;

// ---------- сервер ----------
const LIMIT = 1 << 20;
async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size <= LIMIT) chunks.push(c); }
  if (size > LIMIT) throw new EditError('слишком большой запрос');
  let v: any;
  try { v = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new EditError('неверный JSON запроса'); }
  if (!v || typeof v !== 'object') throw new EditError('неверный запрос');
  return v;
}
// форма запроса страницы: значения — строка или null
function editsOf(v: any): Edits {
  const str = (x: unknown) => typeof x === 'string', cell = (x: unknown) => x === null || str(x), rec = (x: any) => !!x && typeof x === 'object' && !Array.isArray(x);
  const e = v ?? {};
  if (!rec(e) || e.args !== undefined && !(rec(e.args) && Object.values(e.args).every(cell)) || e.actor !== undefined && !str(e.actor) || e.as !== undefined && !cell(e.as) || e.at !== undefined && !str(e.at)
    || e.given !== undefined && !(Array.isArray(e.given) && e.given.every((g: any) => rec(g) && str(g.type) && str(g.id) && str(g.field) && cell(g.value)))) throw new EditError('неверная форма правок');
  return e;
}
export function serve(play: Play, project: string, port = 0): Promise<{ server: Server; url: string }> {
  const server = createServer(async (req, res) => {
    const send = (code: number, type: string, text: string) => { res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }); res.end(text); };
    const json = (code: number, x: unknown) => send(code, 'application/json', JSON.stringify(x));
    try {
      // чужой сайт в браузере: имя хоста, подставленное через DNS, и запросы с других страниц не проходят
      const own = (server.address() as AddressInfo).port, hosts = [`127.0.0.1:${own}`, `localhost:${own}`];
      if (!hosts.includes(req.headers.host ?? '') || req.headers.origin && !hosts.some(h => req.headers.origin === `http://${h}`)) return json(403, { error: 'только с этого компьютера' });
      const url = new URL(req.url ?? '/', 'http://localhost');
      const itemAt = (n: unknown) => { const x = play.items[Number(n)]; if (!x) throw new EditError('нет такого действия'); return x; };
      if (req.method === 'GET' && url.pathname === '/') return send(200, 'text/html', PAGE);
      if (req.method === 'GET' && url.pathname === '/actions') return json(200, { project, actions: play.items.map(x => ({ scenario: x.scenario, title: x.title, step: x.step, command: x.command })) });
      if (req.method === 'GET' && url.pathname === '/action') return json(200, play.describe(itemAt(url.searchParams.get('n') ?? NaN)));
      if (req.method === 'POST' && url.pathname === '/run') {
        if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return json(415, { error: 'нужен application/json' });
        const v = await body(req);
        return json(200, play.run(itemAt(v.n), editsOf(v.edits)));
      }
      json(404, { error: 'нет такой страницы' });
    } catch (e) { json(e instanceof EditError ? 400 : 500, { error: String((e as Error).message) }); }
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` }));
  });
}

async function main() {
  const report = reportFor('play', false);
  const option = (m: string) => { report.error(m, 'cli', 'cli.option'); report.finish(); };
  let port = 0, open = true;
  try {
    const { values } = parseArgs({ args: process.argv.slice(2), options: { port: { type: 'string' }, 'no-open': { type: 'boolean' } } });
    if (values.port !== undefined) { port = Number(values.port); if (!/^\d+$/.test(values.port) || port > 65535) return option('--port — число от 0 до 65535'); }
    open = !values['no-open'];
  } catch { return option('play [--port N] [--no-open]'); }
  if (!await compileModel(report, undefined, IR_PATH) || report.summary.errors) return report.finish();
  const ir = loadIR(IR_PATH), files = loadScenarioSet(report, [], ir), profile = loadProfile();
  if (report.summary.errors) return report.finish();
  const play = createPlay(ir, files, profile.project?.timezone);
  if (!play.items.length) return option('в spec/ нет сценариев с командами: исследовать нечего');
  let at: Awaited<ReturnType<typeof serve>>;
  try { at = await serve(play, profile.project?.name ?? '', port); } catch (e) { return option((e as NodeJS.ErrnoException).code === 'EADDRINUSE' ? `порт ${port} занят` : String((e as Error).message)); }
  console.log(`Исследование модели: ${at.url}\nДействий: ${play.items.length}. Файлы проекта не меняются. После правки модели или сценариев запустите команду заново. Остановить — Ctrl+C.`);
  if (open && process.stdout.isTTY) {
    const [cmd, ...args] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : ['xdg-open'];
    spawn(cmd, [...args, at.url], { stdio: 'ignore', detached: true }).on('error', () => { /* адрес уже напечатан */ }).unref();
  }
}
if (import.meta.main) await main();

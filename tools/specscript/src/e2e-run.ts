// Исполнение сценария через сеть и сравнение с ожиданиями. Ожидания — из сценария (then), наблюдения — из ответа сервера,
// повторного чтения через API, базы и outbox; сверка с моделью целиком ловит и то, чего в then не написали.
import { parseJsonExact, wireOf } from './bigint.ts';
import { countPath, httpRoutes, queryString, routeOf, viewRouteOf, type Routes } from './http.ts';
import { createdIdOf, DEFAULT_AT, idKind, ownerOf, stepWorlds, thenIds, viewOwnerOf, type CommandScenario, type Dict, type IR, type QueryScenario, type ReadScenario } from './lib.ts';
import { observeRead, traceCommand, traceFlow } from './check.ts';
import { difference } from './parity-cases.ts';
import { comparable, unorderedLists, type Unordered } from './parity-compare.ts';
import { agentParams } from './lib.ts';
import { relatedCommands } from './impact.ts';
import { buildRel, loadProfile } from './rel.ts';
import { countersOf } from './e2e-go.ts';
import type { Env } from './e2e-env.ts';
import { castOf, type Cast, type Extra, type Login, type Person } from './e2e-auth.ts';
import { partial, same, scenarioStatus, stepStatus, type E2EScenario, type E2EStep, type Observation, type Request, type ScenarioResult, type Source, type StepResult } from './e2e-plan.ts';

export class TransportError extends Error { readonly sent: boolean; constructor(message: string, sent: boolean) { super(message); this.sent = sent; } }

export type Answer = { status: number; body: any; location?: string };
export type Headers = Record<string, string>;
export const actorHeaders = (role: string, id?: string): Headers => ({ 'X-Actor': role, ...(id ? { 'X-Actor-Id': id } : {}) });
export async function send(base: string, method: string, path: string, headers: Headers, body?: unknown, ms = 15_000): Promise<Answer> {
  const url = base + path;
  let r: Response;
  try {
    r = await fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(ms),
      headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch (e) {
    const cause = (e as any).cause?.code ?? (e as any).cause?.message ?? (e as Error).message;
    // соединение не установлено — запрос точно не выполнен; иначе итог неизвестен, и повторять команду нельзя
    throw new TransportError(`${method} ${path}: ${cause}`, cause !== 'ECONNREFUSED');
  }
  let text: string;
  try { text = await r.text(); } catch (e) { throw new TransportError(`${method} ${path}: ответ оборвался (${(e as Error).message})`, true); }
  let parsed: any;
  try { parsed = text ? parseJsonExact(text) : undefined; } catch { parsed = undefined; }
  return { status: r.status, body: parsed, ...(r.headers.get('location') ? { location: r.headers.get('location')! } : {}) };
}

// проверка границы входа (--auth oidc): схема, что сделали, что ожидалось; токенов и cookie здесь нет
export type AccessCheck = { scheme: string; check: string; status: 'passed' | 'failed' | 'skipped'; expected?: string; actual?: string; scenario?: string; reason?: string };

export function runner(ir: IR, env: Env, repeat = (id: string) => `npx specscript e2e --http --scenario ${id}`, login?: Login) {
  const profile = loadProfile(), routes: Routes = httpRoutes(ir), prefix: string = profile.api?.basePath ?? '';
  const unordered: Unordered = unorderedLists(ir, profile);
  // команды с кодом агента (impl/) модель целиком не предсказывает: проверяются только ожидания сценария
  const hooks = Object.entries(ir.aggregates).flatMap(([t, a]) => Object.entries(a.commands).flatMap(([n, c]) => agentParams(c).length ? [`${t}.${n}`] : []));
  const opaque = new Set(relatedCommands(ir, hooks, new Map()).map(c => c.command));

  type Model = { steps: (Dict | undefined)[]; note?: string };
  // ожидаемый итог команд по модели: созданные записи и всё, что изменилось
  function model(x: E2EScenario): Model {
    if (x.steps.some(s => s.sc.when && opaque.has(`${ownerOf(ir, s.sc.when.command)}.${s.sc.when.command}`))) return { steps: [], note: 'эффект impl/: модель целиком не сверяется' };
    if (x.flow) return { steps: traceFlow(ir, x.flow, x.point).map(o => o.kind === 'command' ? o.step : undefined) };
    const sc = x.steps[0].sc;
    return { steps: [sc.when ? traceCommand(ir, sc as CommandScenario, [sc.when.args], x.point).steps[0] : undefined] };
  }

  // последовательности базы — за id исходных записей: дальше база выдаёт те же числа, что и счётчики сценариев
  const tables = env.server ? [] : buildRel(ir, profile).tables.filter(t => t.role === 'root' && idKind(ir, t.aggregate, profile) === 'number');
  const sequences = (x: E2EScenario) => Object.entries(countersOf(x)).flatMap(([type, last]) => tables.filter(t => t.aggregate === type)
    .map(t => ({ Table: t.name, Name: (t as any).hosted?.seq ?? '', Last: last })));

  // тот же сценарий с другими условиями действий (момент, участник) и весь его итог по модели
  const changed = (x: E2EScenario, patch: (op: Dict) => Dict): E2EScenario => {
    const edit = (sc: any) => { const k = sc.when ? 'when' : sc.query ? 'query' : 'read'; return { ...sc, [k]: { ...sc[k], ...patch(sc[k]) } }; };
    return { ...x, ...(x.flow && { flow: { ...x.flow, steps: x.flow.steps.map(edit) } }), steps: x.steps.map(s => ({ ...s, sc: edit(s.sc) })) };
  };
  const view = (x: E2EScenario): any => {
    const sc = x.steps[0].sc;
    return x.flow ? traceFlow(ir, x.flow, x.point) : sc.when ? traceCommand(ir, sc as CommandScenario, [sc.when.args], x.point).steps : observeRead(ir, sc as QueryScenario, x.point);
  };
  // Токен всегда чей-то. Участнику без id прогон даёт учётную запись, если по модели итог от этого не меняется.
  function withIds(x: E2EScenario): E2EScenario | string {
    const roles = [...new Set(x.steps.map(s => { const sc: any = s.sc, op = sc.when ?? sc.query ?? sc.read; return op.as ? '' : op.actor as string; }).filter(Boolean))];
    if (!roles.length) return x;
    const id = (role: string) => {
      const s = login!.schemes.find(y => y.possible.includes(role)), type = s?.view?.agg ?? s?.participant, n = 990001 + (ir.roles ?? []).indexOf(role);
      return type && idKind(ir, type, profile) === 'uuid' ? `00000000-0000-4000-8000-000000${n}` : String(n);
    };
    const named = changed(x, op => op.as ? {} : { as: id(op.actor) });
    try { if (!difference(view(x), view(named))) return named; } catch { /* причина та же: с id сценарий другой */ }
    return `участник ${roles.join(', ')} без id (as), и с id итог другой: токен всегда чей-то`;
  }

  // Штатный сервер: часы системные, id — из базы, таймеры идут. Годится сценарий, который от этого не зависит:
  // модель даёт тот же итог сейчас и в момент сценария, не создаёт записей с UUID и не трогает виды с таймерами.
  const timed = new Set(Object.entries(ir.aggregates).filter(([, a]) => Object.values<any>(a.commands).some(c => c.timer || c.timerRun)).map(([t]) => t));
  function unsuitable(x: E2EScenario): string | undefined {
    if (Object.keys((x.flow ?? x.steps[0].sc as any).rules ?? {}).length) return 'внешние правила заданы в сценарии, штатный сервер спрашивает настоящие';
    if (!x.steps.every(s => s.net)) return 'часть шагов не вызывается по HTTP';
    const t = Object.keys((x.flow ?? x.steps[0].sc).given).find(g => timed.has(g));
    if (t) return `у ${t} есть команды таймера: фоновый проход может изменить запись`;
    const now = new Date().toISOString().slice(0, 19) + 'Z';
    let was: any, is: any;
    try { was = view(x); is = view(changed(x, () => ({ at: now }))); } catch { return 'модель не даёт итог на текущее время'; }
    if (difference(was, is)) return 'итог зависит от времени, а часы штатного сервера не управляются';
    const made: Dict[] = x.flow ? was.flatMap((o: Dict) => o.step?.created ?? []) : x.steps[0].sc.when ? was[0].created : [];
    return made.some(c => idKind(ir, c.type, profile) !== 'number') ? 'создаёт записи с UUID: штатный сервер выдаёт случайные id' : undefined;
  }

  function commandObservations(x: E2EScenario, n: number, sc: CommandScenario, got: Dict, answer: Answer | undefined, want: Dict | undefined, created: { type: string; id: string; data: Dict }[]): Observation[] {
    const out: Observation[] = [];
    const add = (expectation: string, source: Source, expected: unknown, actual: unknown, ok = same(actual, expected)) =>
      out.push({ expectation, source, status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected, actual: actual ?? null }) });
    const then = sc.then, target = ownerOf(ir, sc.when.command)!;
    if ('error' in then) {
      if (answer) {
        add('then.error', 'response', then.error, answer.body?.error);
        add('код ответа', 'response', got.wantStatus, answer.status);
      } else add('then.error', 'database', then.error, got.error);
      const changed = (got.changes as Dict[]).map(c => `${c.kind === 'added' ? 'появилась' : c.kind === 'removed' ? 'пропала' : 'изменилась'} запись ${c.type} ${c.id}${c.fields ? `: ${c.fields.join(', ')}` : ''}`);
      add('записи не изменились', 'database', [], changed);
      add('событий нет', 'outbox', [], got.events.map((e: Dict) => e.name));
      add('уведомления не изменились', 'database', [], [...got.notified.map((v: Dict) => v.text), ...got.withdrawn]);
    } else {
      if (answer) {
        const route = routeOf(routes, sc.when.command)!, made = created.find(c => c.type === route.creates);
        if (answer.status >= 400) { add('команда выполнена', 'response', 'успех', `${answer.status} ${answer.body?.error ?? ''}`.trim()); }
        else {
          add('код ответа', 'response', made ? 201 : route.creates ? 'успех' : 200, answer.status, made ? answer.status === 201 : answer.status === 200 || (!!route.creates && answer.status === 201));
          if (made) add(`адрес созданной записи ${made.type}`, 'response', `${prefix}${routes.bases[made.type]}/${made.id}`, answer.location);
        }
      } else add('команда выполнена', 'database', null, got.error);
      const record = (type: string, id: string) => { const s = got.states[type]?.[id]; return s && { ...s.fields, ...s.derived }; };
      for (const [type, list] of Object.entries(then.states)) {
        const ids = thenIds(ir, sc.given, type, list);
        list.forEach((data, i) => {
          const now = record(type, String(ids[i])), name = list.length > 1 || (sc.given[type]?.length ?? 0) > 1 ? `${type} ${ids[i]}` : type;
          for (const [k, v] of Object.entries(data)) add(`then.${name}.${k}`, 'database', v, now?.[k]);
          // тот же агрегат — в ответе на команду (созданный командой вернётся он, а не цель)
          if (answer && answer.status < 400 && type === target && !routeOf(routes, sc.when.command)!.creates && same(answer.body?.id, ids[i]))
            for (const [k, v] of Object.entries(data)) add(`then.${name}.${k}`, 'response', v, answer.body?.[k]);
        });
      }
      const nth: Record<string, number> = {};
      for (const c of created) {
        const k = nth[c.type] = (nth[c.type] ?? -1) + 1, name = k ? `${c.type}[${k}]` : c.type;
        const s = got.created.find((g: Dict) => g.type === c.type && same(g.state?.fields?.id, c.id))?.state, now = s && { ...s.fields, ...s.derived };
        for (const [f, v] of Object.entries(c.data)) add(`then.created.${name}.${f}`, 'database', v, now?.[f]);
        if (!Object.keys(c.data).length) add(`then.created.${name}`, 'database', c.id, now?.id);
      }
      const names = got.events.map((e: Dict) => e.name), wanted = then.events.map(e => e.name);
      add('then.events', 'outbox', wanted, names, then.eventsInOrder ? same(names, wanted) : same([...names].sort(), [...wanted].sort()));
      const seen: Record<string, number> = {};
      for (const e of then.events) {
        const k = seen[e.name] = (seen[e.name] ?? -1) + 1, g = got.events.filter((y: Dict) => y.name === e.name)[k];
        for (const [f, v] of Object.entries(e.data ?? {})) add(`then.events.${e.name}.${f}`, 'outbox', v, g?.data?.[f]);
      }
      if (then.notified) add('then.notified', 'database', then.notified, got.notified, partial(got.notified, then.notified));
      if (then.withdrawn) add('then.withdrawn', 'database', then.withdrawn, got.withdrawn, same([...new Set(got.withdrawn)].sort(), [...then.withdrawn].sort()));
      if (then.unchanged) {
        const changes = got.changes as Dict[];
        const known = (type: string) => Object.keys(got.before[type] ?? {});
        const listed = new Set(Object.entries(then.states).flatMap(([t, l]) => thenIds(ir, sc.given, t, l).map(id => `${t}|${id}`)));
        for (const r of then.unchanged.records) {
          const id = r.id ?? known(r.type)[0], fields = r.fields === 'all' ? undefined : r.fields;
          listed.add(`${r.type}|${id}`);
          const c = changes.find(y => y.type === r.type && y.id === id), was = got.before[r.type]?.[id], now = got.states[r.type]?.[id];
          const moved = !c && !now ? ['запись пропала'] : c?.kind === 'removed' ? ['запись пропала'] : [...(c?.fields ?? []), ...Object.keys(now?.derived ?? {}).filter(f => !same(now.derived[f], was?.derived?.[f]))]
            .filter(f => !fields || fields.includes(f));
          add(`then.unchanged.${r.type}${fields ? ': ' + fields.join(', ') : ''}`, 'database', [], moved);
        }
        if (then.unchanged.others) add('then.unchanged.others', 'database', [], changes.filter(c => c.kind !== 'added' && !listed.has(`${c.type}|${c.id}`)).map(c => `${c.type} ${c.id}`));
      }
    }
    if (want) {
      const d = difference(comparable(ir, want, false, unordered), comparable(ir, got, true, unordered));
      out.push({ expectation: 'весь итог — как в модели', source: 'model', status: d ? 'failed' : 'passed', ...(d && { expected: d.expected ?? null, actual: d.actual ?? null, reason: d.path }) });
    }
    return out;
  }

  function readObservations(sc: QueryScenario | ReadScenario, got: Dict, answer: Answer): Observation[] {
    const out: Observation[] = [], then: any = sc.then;
    const add = (expectation: string, expected: unknown, actual: unknown, ok = same(actual, expected), source: Source = 'response') =>
      out.push({ expectation, source, status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected, actual: actual ?? null }) });
    const body = answer.body;
    if ('error' in then) { add('then.error', then.error, body?.error); add('код ответа', got.wantStatus, answer.status); }
    else if (answer.status !== 200) add('код ответа', 200, `${answer.status} ${body?.error ?? ''}`.trim());
    else if (sc.read) for (const [k, v] of Object.entries(then.fields)) add(`then.${sc.read.type}.${k}`, v, body?.[k]);
    else if ('count' in then) add('then.count', then.count, body?.count);
    else {
      if ('ids' in then) add('then.ids', then.ids, body?.items?.map((i: Dict) => i.id));
      else { const rows = then.items ?? then.rows; add(then.items ? 'then.items' : 'then.rows', rows, body?.items, partial(body?.items, rows)); }
      if (then.more !== undefined) add('then.more', then.more, !!body?.cursor);
    }
    add('чтение ничего не меняет', [], [...got.changed, ...got.events], undefined, 'database');
    return out;
  }

  // Одно действие по сети. Команду с неизвестным итогом не повторяем: итог показывает база.
  async function act(s: E2EStep, cursor: string | undefined, target: string | undefined, requests: Request[], who: Headers): Promise<Answer> {
    const sc: any = s.sc;
    let method = 'GET', path: string, shown: string, body: unknown;
    if (sc.when) {
      const route = routeOf(routes, sc.when.command)!, cmd = ir.aggregates[route.agg].commands[sc.when.command];
      method = 'POST'; shown = route.path; path = route.path.replace('{id}', encodeURIComponent(target ?? ''));
      body = wireOf(cmd.params as any, sc.when.args, ir.types as any);
    } else if (sc.query) {
      const route = viewRouteOf(routes, sc.query.view)!, view: any = ir.aggregates[viewOwnerOf(ir, sc.query.view)!].views![sc.query.view], qs = queryString(view, sc.query);
      if (sc.query.count) { shown = route.path + '/count'; path = countPath(route.path, qs, !!view.page); }
      else {
        const after = view.page && cursor !== undefined ? 'after=' + encodeURIComponent(cursor) : '';
        shown = route.path; path = route.path + (qs || after ? '?' + [qs, after].filter(Boolean).join('&') : '');
      }
    } else { shown = routes.bases[sc.read.type] + '/{id}'; path = `${routes.bases[sc.read.type]}/${encodeURIComponent(sc.read.id)}`; }
    const r: Request = { method, path: prefix + shown };
    requests.push(r);
    const a = await send(env.base, method, prefix + path, who, body);
    r.status = a.status;
    return a;
  }

  // то же состояние — отдельным чтением через API от того же участника; ему может быть не разрешено — это не расхождение
  async function reread(sc: CommandScenario, created: { type: string; id: string; data: Dict }[], requests: Request[], who: Headers, renamed = false): Promise<Observation[]> {
    if ('error' in sc.then) return [];
    const list = [...Object.entries(sc.then.states).flatMap(([type, l]) => { const ids = thenIds(ir, sc.given, type, l); return l.map((data, i) => ({ type, id: String(ids[i]), data })); }), ...created];
    const out: Observation[] = [];
    for (const { type, id, data } of list) {
      if ((ir.aggregates[type] as any).read?.none || !Object.keys(data).length) continue;
      const r: Request = { method: 'GET', path: `${prefix}${routes.bases[type]}/{id}` };
      requests.push(r);
      const a = await send(env.base, 'GET', `${prefix}${routes.bases[type]}/${encodeURIComponent(id)}`, who);
      r.status = a.status;
      if (a.status === 403 || a.status === 404 || a.status === 401 && renamed) continue;
      for (const [k, v] of Object.entries(data)) { const ok = a.status === 200 && same(a.body?.[k], v);
        out.push({ expectation: `then.${type}.${k}`, source: 'api', status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected: v, actual: a.status === 200 ? a.body?.[k] ?? null : a.status }) }); }
    }
    return out;
  }

  const bearer = (token: string, role?: string): Headers => ({ Authorization: `Bearer ${token}`, ...(role && { 'X-Actor-Role': role }) });
  async function prepare(x: E2EScenario, index: number, extras: Extra[] = []) {
    await env.stand.ask({ Op: 'given', Index: index, Sequences: sequences(x), Extras: extras });
    if (!env.server) await env.restart();   // после исходных данных: фоновые проходы штатного сервера стартуют вместе с ним
    await env.server?.ask({ Start: true, Last: countersOf(x), Rules: (x.flow ?? x.steps[0].sc as any).rules ?? {} });
  }

  // Граница входа: кого сервис обязан не пустить и как живёт сессия. Действие — команда из сценария, которая участнику
  // разрешена: отказ объясняется только входом. После отказа в базе и outbox ничего не должно измениться.
  async function access(xs: E2EScenario[]): Promise<AccessCheck[]> {
    const out: AccessCheck[] = [];
    for (const scheme of login!.schemes) {
      const add = (check: string, expected: string, actual: string, extra: Partial<AccessCheck> = {}) =>
        out.push({ scheme: scheme.name, check, status: expected === actual ? 'passed' : 'failed', expected, actual, ...extra });
      const skip = (check: string, reason: string) => out.push({ scheme: scheme.name, check, status: 'skipped', reason });
      let found: { x: E2EScenario; index: number; cast: Cast; person: Person } | undefined;
      for (const [index, x] of xs.entries()) {
        const sc: any = x.steps[0].sc;
        if (x.flow || !x.steps[0].net || !sc.when || 'error' in sc.then || !env.server && unsuitable(x)) continue;
        const cast = castOf(ir, login!.schemes, x);
        if (typeof cast === 'string') continue;
        const person = [...cast.people.values()][0];
        if (person.scheme !== scheme.name) continue;
        // запись участника, которую добавляет прогон, можно сделать недействующей
        if (!found || scheme.active && !found.cast.extras.length && cast.extras.length) found = { x, index, cast, person };
        if (!scheme.active || found.cast.extras.length) break;
      }
      if (!found) { skip('вход', 'в выборке нет сценария с командой участника этой схемы'); continue; }
      const { x, index, cast, person } = found, s = x.steps[0], sc: any = s.sc, type = ownerOf(ir, sc.when.command)!;
      const target = ir.aggregates[type].commands[sc.when.command].factory ? undefined : String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]);
      const attempt = async (who: Headers) => {
        await env.server?.ask({ At: sc.when.at ?? DEFAULT_AT });
        await env.stand.ask({ Op: 'step', Step: `${index}.0`, Read: false, Direct: false, All: false, Error: '', Withdraw: [] });
        let a: Answer | undefined, failure: TransportError | undefined;
        try { a = await act(s, undefined, target, [], who); } catch (e) { if (!(e instanceof TransportError)) throw e; failure = e; }
        // итог команды здесь не разбирается: стенду важно только, что стало с записями
        const got = await env.stand.ask({ Op: 'done', Error: 'e2e', Created: [] });
        return { answer: a ? a.status < 400 ? 'команда выполнена' : `${a.status} ${a.body?.error ?? ''}`.trim() : failure!.message, moved: !!(got.changes.length || got.events.length) };
      };
      const denied = async (check: string, code: string, who: Headers) => {
        const { answer, moved } = await attempt(who);
        add(check, code, moved ? `${answer}, но данные изменились` : answer, { scenario: x.id });
      };
      await prepare(x, index, cast.extras);
      const token = await login!.token(person), [head, body, sign] = token.split('.');
      await denied('без входа', '401 Unauthenticated', {});
      await denied('заголовки участника без токена', '401 Unauthenticated', actorHeaders(person.role, person.id));
      await denied('токен с чужой подписью', '401 Unauthenticated', bearer(`${head}.${body}.${[...sign].reverse().join('')}`));
      if (scheme.audience) await denied('токен другого приложения', '401 Unauthenticated', bearer(await login!.foreign(person)));
      if (scheme.login) {
        let session;
        try { session = await login!.browser(person, env.base, prefix); } catch (e) { add('вход через страницу провайдера', 'сессия', (e as Error).message, { scenario: x.id }); }
        if (session) {
          const cookie = { Cookie: session.cookie }, me = await send(env.base, 'GET', `${prefix}/auth/me`, cookie);
          add('вход через страницу провайдера', `200 ${person.id}`, `${me.status} ${me.body?.id ?? me.body?.error ?? ''}`.trim(), { scenario: x.id });
          add('роль сессии', person.role, (me.body?.roles ?? []).includes(person.role) ? person.role : (me.body?.roles ?? []).join(', ') || 'нет');
          await denied('cookie сессии с чужого сайта', '401 Unauthenticated', { ...cookie, Origin: 'https://other.invalid' });
          const done = await attempt({ ...cookie, 'X-Actor-Role': person.role });
          add('команда по сессии', 'команда выполнена', done.answer, { scenario: x.id });
          const bye = await send(env.base, 'POST', `${prefix}/auth/logout`, cookie);
          add('выход', '200', String(bye.status));
          await denied('cookie после выхода', '401 Unauthenticated', cookie);
        }
      }
      if (scheme.active) {
        const own = cast.extras.find(e => e.ID === person.id), a = own && ir.aggregates[own.Type];
        const idle = a && ((a.fields[a.stateField] as any).values as string[]).find(v => !scheme.active!.includes(v));
        if (!own || !idle) skip('недействующий участник', 'в выборке нет сценария, где запись участника можно сделать недействующей');
        else {
          await prepare(x, index, cast.extras.map(e => e === own ? { ...e, Status: idle } : e));
          await denied(`недействующий участник (${own.Type}: ${idle})`, '403 ActorNotAllowed', bearer(token));
        }
      }
    }
    return out;
  }

  async function run(x: E2EScenario, index: number): Promise<ScenarioResult> {
    const began = performance.now(), steps: StepResult[] = [];
    const result = (extra: Partial<ScenarioResult> = {}): ScenarioResult => ({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) },
      status: scenarioStatus(steps), required: x.applicable && x.steps.every(s => s.net), repeat: repeat(x.id), durationMs: Math.round(performance.now() - began), steps, ...extra });
    if (!x.applicable) return result({ status: 'not_applicable', reason: x.reason, repeat: '' });
    let expected: Model;
    try { expected = model(x); } catch (e) { return result({ status: 'error', reason: `модель: ${(e as Error).message}` }); }
    if (!env.server) { const why = unsuitable(x); if (why) return result({ status: 'skipped', reason: why, required: false }); }
    let cast: Cast | undefined;
    if (login) {
      const named = withIds(x);
      if (typeof named === 'string') return result({ status: 'skipped', reason: named, required: false });
      x = named;
      const c = castOf(ir, login.schemes, x);
      if (typeof c === 'string') return result({ status: 'skipped', reason: c, required: false });
      cast = c;
    }
    await prepare(x, index, cast?.extras);
    const worlds = x.flow ? stepWorlds(ir, x.flow) : undefined;
    for (const [n, s] of x.steps.entries()) {
      const head = { step: n + 1, operation: s.operation, ...(s.title && { title: s.title }), transport: s.net ? 'network' as const : 'direct' as const };
      if (steps.some(p => ['failed', 'error', 'blocked'].includes(p.status))) {
        const first = steps.find(p => p.status !== 'passed' && p.status !== 'partial')!;
        steps.push({ ...head, status: 'blocked', reason: `не выполнялся: шаг ${first.step} не прошёл`, requests: [], observations: [] });
        continue;
      }
      const sc: any = s.sc, op = sc.when ?? sc.query ?? sc.read, requests: Request[] = [], key = `${index}.${n}`;
      const want = expected.steps[n], type = sc.when && ownerOf(ir, sc.when.command)!;
      const named: { type: string; id: string; data: Dict }[] = sc.when && !('error' in sc.then) ? sc.then.created.map((c: Dict) =>
        ({ type: c.type, id: String(c.data.id ?? createdIdOf(ir, sc, type, c.type, c.nth, worlds?.[n])), data: c.data })) : [];
      const target = sc.when && !ir.aggregates[type].commands[sc.when.command].factory ? String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]) : undefined;
      await env.server?.ask({ At: op.at ?? DEFAULT_AT });
      // курсор «после записи» знает только сервис: стенд отдаёт его до начала шага
      const cursor: string | undefined = s.net && sc.query?.after !== undefined && !sc.query.count ? (await env.stand.ask({ Op: 'cursor', Step: key })).cursor : undefined;
      const answer: { value?: Answer; error?: TransportError } = {};
      // участник: токен его учётной записи или заголовки тестового входа
      const who: Headers = !s.net || !cast ? actorHeaders(op.actor, op.as)
        : bearer(await login!.token(cast.people.get(`${op.actor}|${op.as ?? ''}`)!), op.actor);
      const message = { Op: 'step', Step: key, Read: !sc.when, Direct: !s.net, All: n === 0, Error: 'error' in sc.then ? sc.then.error : '',
        Withdraw: want?.withdrawn ?? (sc.when && !('error' in sc.then) ? sc.then.withdrawn ?? [] : []) };
      let got = await env.stand.ask(message);
      if (s.net) {
        try { answer.value = await act(s, cursor, target, requests, who); }
        catch (e) { if (!(e instanceof TransportError)) throw e; answer.error = e; }
        const ok = answer.value && answer.value.status < 400;
        got = await env.stand.ask({ Op: 'done', Error: ok ? '' : answer.value?.body?.error ?? (answer.value ? `HTTP ${answer.value.status}` : 'нет ответа'),
          Created: ok && sc.when ? (want ? want.created.map((c: Dict) => ({ Aggregate: c.type, ID: c.state.id })) : named.map(c => ({ Aggregate: c.type, ID: c.id }))) : [] });
      }
      // запись участника добавил прогон: в сценарии и модели её нет
      for (const e of cast?.extras ?? []) for (const states of [got.states, got.before]) if (states?.[e.Type]) {
        delete states[e.Type][e.ID];
        if (!Object.keys(states[e.Type]).length) delete states[e.Type];
      }
      if (answer.error) {
        const e = answer.error, moved = sc.when && (got.changes.length || got.events.length);
        steps.push({ ...head, status: 'error', requests, observations: [],
          reason: `${e.message}. ${!e.sent ? 'Соединения не было, запрос не выполнен' : !sc.when ? 'Ответ не получен' : `Итог неизвестен, команда не повторялась. В базе ${moved ? 'есть изменения' : 'изменений нет'}`}` });
        continue;
      }
      const observations = sc.when ? commandObservations(x, n, sc, got, answer.value, want, named)
        : s.net ? readObservations(sc, got, answer.value!) : [];
      if (sc.when && s.net && answer.value!.status < 400) {
        // команда сменила значение, по которому участника узнают (телефон): прежний токен уже не его — чтения нет
        const p = cast?.people.get(`${op.actor}|${op.as ?? ''}`), v = login?.schemes.find(y => y.name === p?.scheme)?.view;
        const renamed = !!v && got.changes.some((c: Dict) => c.type === v.agg && c.id === p!.id && c.fields?.includes(v.param));
        observations.push(...await reread(sc, named, requests, who, renamed));
      }
      const reason = s.net ? undefined : `выполнен прямым вызовом — ${s.reason}`;
      const step = { ...head, requests, observations, ...(reason && { reason }) };
      steps.push({ ...step, status: stepStatus(step) });
    }
    return result(expected.note ? { reason: expected.note } : {});
  }
  return { run, access };
}

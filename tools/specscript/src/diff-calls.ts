// diff: что изменилось у команды через вызванные ею (D2 плана 1.82). Само изменение видно у вызванной команды; здесь — у кого ещё и по какому
// пути вызовов. Факты — из operation.ts и effects.ts, те же, что показывает explain: возможное по модели, а не то, что было в прогоне.
import { allCommands, callRoutes, commandEffects, type Effect } from './effects.ts';
import { resolvedExpressions, type ResolvedExpr } from './expr-scope.ts';
import type { IR } from './lib.ts';
import { lockPaths, projectCode, uniqueRefusals, unlockedReads } from './operation.ts';

export type CallKind = 'lock' | 'read' | 'write' | 'create' | 'delete' | 'transition' | 'event' | 'call' | 'unique' | 'code' | 'path' | 'order';
/** Чем факт отличается от другого: полями, а не текстом и не местом в модели. */
export type FactId = Record<string, string | boolean | string[] | undefined>;
type Fact = { kind: CallKind; what: string; fact: FactId; command: string; path: string[] };   // command — чьё это; path — от вызывающей до неё
export type CallChange = { change: 'added' | 'removed'; kind: CallKind; what: string; fact: FactId; command: string; callers: { command: string; path: string[] }[] };

const TIMES = { once: '', maybe: ' — при условии', each: ' — на каждый элемент списка' };
function effectOf(e: Effect): [CallKind, string, FactId] {
  const times = TIMES[e.times], t = e.times;
  switch (e.kind) {
    case 'write': return ['write', `пишет ${e.aggregate}.${e.field}${e.created ? ' новой записи' : ''}${e.by ? ' (код impl/)' : ''}${times}`, { aggregate: e.aggregate, field: e.field, created: e.created, by: e.by, times: t }];
    case 'create': return ['create', `создаёт ${e.aggregate} (${e.status})${times}`, { aggregate: e.aggregate, status: e.status, times: t }];
    case 'transition': return ['transition', `${e.aggregate}: ${e.from.join(' | ') || 'новая'} → ${e.to ?? 'статус прежний'}${times}`, { aggregate: e.aggregate, from: e.from, to: e.to, times: t }];
    case 'event': return ['event', `событие ${e.event}${times}`, { event: e.event, times: t }];
    case 'delete': return ['delete', `удаляет ${e.aggregate}${times}`, { aggregate: e.aggregate, times: t }];
    case 'call': return ['call', `вызывает ${e.target}${times}`, { target: e.target, times: t }];
  }
}
/** Что команда делает через вызовы. Ключ факта — без имени команды: переименованная вызванная команда исполнения не меняет. */
export function callFacts(ir: IR, op: string, all: ResolvedExpr[]): Map<string, Fact> {
  const out = new Map<string, Fact>(), effects = commandEffects(ir, op), pathTo = new Map([[op, [op]]]);
  for (const e of effects) if (e.kind === 'call' && !pathTo.has(e.target)) pathTo.set(e.target, [op, ...e.path, e.target]);
  const add = (kind: CallKind, what: string, fact: FactId, command: string) => { const k = JSON.stringify([kind, fact]); if (command !== op && !out.has(k)) out.set(k, { kind, what, fact, command, path: pathTo.get(command) ?? [op, command] }); };
  for (const l of lockPaths(ir, op).flat()) add('lock', `запирает ${l.aggregate}${l.shared ? ` разделяемо (${l.via.split('.').at(-1)})` : ''}${l.many ? ' — каждую из списка' : ''}`, { aggregate: l.aggregate, ...(l.shared ? { shared: true, relation: l.via.split('.').at(-1) } : {}), many: l.many }, l.command);
  for (const e of effects) if (e.path.length) add(...effectOf(e), e.command);
  for (const r of unlockedReads(ir, op, all)) add('read', `читает без блокировки ${r.aggregate}.${r.field}${r.decides ? ' — от этого зависит решение' : ''}`, { aggregate: r.aggregate, field: r.field, decides: r.decides }, r.command);
  for (const c of pathTo.keys()) if (c !== op) {
    for (const u of uniqueRefusals(ir, c)) add('unique', `отказ ${u.error}: ${u.aggregate}.${u.fields.join(' + ')} не повторяется`, { aggregate: u.aggregate, fields: u.fields, error: u.error }, c);
    for (const w of projectCode(ir, c)) add('code', `${w} — внутри модель не видит`, { code: w }, c);
  }
  return out;
}
/** Что команда запирает раньше: пары соседних действий — своих @hold и вызовов. Место вызванной команды — первая запись, которую она запирает. */
function lockOrder(ir: IR, op: string): Map<string, { first: string; then: string; branches: boolean }> {
  const out = new Map<string, { first: string; then: string; branches: boolean }>(), paths = lockPaths(ir, op);
  for (const p of paths) {
    const items = new Map<string, string>();
    for (const l of p) if (l.path.length || l.shared) { const relation = l.via.split('.')[0], target = l.path.length ? l.path[1] ?? l.command : undefined, id = `${relation} ${target ?? 'hold'}`; if (!items.has(id)) items.set(id, `${l.aggregate} (${relation}${l.path.length || !l.shared ? '' : ', разделяемо'})`); }
    const list = [...items];
    list.forEach(([a, first], i) => { for (const [b, then] of list.slice(i + 1)) out.set(JSON.stringify([a, b]), { first, then, branches: false }); });
  }
  for (const [k, x] of out) x.branches = out.has(JSON.stringify(JSON.parse(k).reverse()));
  return out;
}
/** Одно изменение — одна строка, сколько бы команд и путей к нему ни вело. Команды, которой нет в одной из моделей, здесь нет: о ней — план. */
export function callChanges(before: IR, after: IR, limited: string[] = []): CallChange[] {   // limited — команды, пути вызовов которых не сравнить: их слишком много
  const old = resolvedExpressions(before), now = resolvedExpressions(after), there = new Set(allCommands(before)), out = new Map<string, CallChange>();
  const put = (change: CallChange['change'], x: Omit<CallChange, 'change' | 'callers'>, k: string, command: string, path: string[]) => {
    const key = `${change}|${k}`, c = out.get(key) ?? out.set(key, { change, ...x, callers: [] }).get(key)!;
    if (!c.callers.some(y => y.command === command && y.path.join() === path.join())) c.callers.push({ command, path });
  };
  const flips = new Map<string, { what: string; fact: FactId }[]>();
  for (const op of allCommands(after)) if (there.has(op)) {
    const a = lockOrder(before, op), b = lockOrder(after, op);
    for (const [k, x] of b) { const [p, q] = JSON.parse(k) as string[], back = JSON.stringify([q, p]); if (!a.has(k) && a.has(back)) flips.set(op, [...flips.get(op) ?? [], { what: `запирает ${x.first} раньше, чем ${x.then}, — было ${x.branches ? 'только ' : ''}наоборот; если записи те же — риск взаимной блокировки с командой, где порядок прежний`, fact: { first: p, then: q } }]); }
  }
  for (const op of allCommands(after)) {
    if (!there.has(op)) continue;
    const from = callRoutes(before, op), into = callRoutes(after, op), known = (x: typeof from) => new Set(['', ...x.routes.map(r => r.key)]), reached = (x: typeof from) => new Set(x.routes.map(r => r.hops.at(-1)!.to));
    if (from.limited || into.limited) limited.push(op);
    else for (const [change, x, y] of [['removed', from, into], ['added', into, from]] as const) {
      const other = known(y), there = reached(y), way = (r: typeof x.routes[0]) => r.hops.map(h => `${h.relation}:${h.to}:${h.nth}`).join('/'), first = (z: typeof from, to: string) => { const r = z.routes.find(q => q.hops.at(-1)!.to === to); return r && way(r); };
      for (const r of x.routes) {
        const h = r.hops.at(-1)!, nodes = [op, ...r.hops.map(q => q.to)];
        // сам вызов сменила эта же команда — о нём план; больше не доходит вовсе — скажут факты; у кратчайшего пути другая кратность — тоже они
        if (r.hops.length < 2 || other.has(r.key) || !other.has(r.parent) || !there.has(h.to) || first(x, h.to) === way(r) && first(y, h.to) === way(r)) continue;
        put(change, { kind: 'path', what: `путь к ${h.to} через ${h.from} (${h.relation})${TIMES[h.times]}`, fact: { target: h.to, from: h.from, relation: h.relation, times: h.times }, command: h.to }, JSON.stringify(['path', h]), op, nodes);
      }
    }
    for (const at of [{ to: op, nodes: [op] }, ...into.routes.map(r => ({ to: r.hops.at(-1)!.to, nodes: [op, ...r.hops.map(q => q.to)] }))]) for (const f of flips.get(at.to) ?? []) put('added', { kind: 'order', ...f, command: at.to }, JSON.stringify(['order', at.to, f.fact]), op, at.nodes);
    const a = callFacts(before, op, old), b = callFacts(after, op, now);
    for (const [change, was, to] of [['removed', a, b], ['added', b, a]] as const) for (const [k, f] of was) {
      if (to.has(k)) continue;
      put(change, { kind: f.kind, what: f.what, fact: f.fact, command: f.command }, `${k}|${f.command}`, op, f.path);
    }
  }
  return [...out.values()].sort((x, y) => x.command.localeCompare(y.command) || x.kind.localeCompare(y.kind) || x.what.localeCompare(y.what) || x.change.localeCompare(y.change));
}
export const callsText = (list: CallChange[]): string[] => (list.length ? ['Через вызовы — изменилось и у вызывающих (возможное по модели):',
  ...list.flatMap(c => [`  ${c.change === 'added' ? 'теперь' : 'больше нет'}: ${c.what}`, ...c.callers.map(x => `    ${x.path.join(' → ')}`)])] : []);

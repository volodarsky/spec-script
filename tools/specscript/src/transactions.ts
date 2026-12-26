// Две команды одновременно (analyze --transactions, D4 плана 1.63, прототип). Postgres, READ COMMITTED: строку до конца транзакции
// запирает только тот агрегат, который команда меняет (своя запись и цели вызовов), остальное читается без блокировки (docs/storage.md).
// Связь из @hold читается с разделяемой блокировкой: запись не меняется до конца команды, держать её могут многие сразу.
// Отсюда два вида возможных конфликтов:
//   решение по устаревшему — каждая из двух команд прочла без блокировки то, что меняет другая: по очереди такого итога не бывает;
//   встречные блокировки   — одни и те же записи запираются в разном порядке. Postgres обрывает одну, Store.Do её повторяет.
// Всё это «может быть»: совпадут ли записи, решают данные. Чтение в одну сторону — не конфликт: итог такой же, как по очереди.
import { ruleCall, relOrMany } from './cel-go.ts';
import type { SourcePoint } from './command-ir.ts';
import { allCommands, commandEffects } from './effects.ts';
import { resolvedExpressions, type ResolvedExpr } from './expr-scope.ts';
import { agentParams, branchesOf, eachesOf, type IR } from './lib.ts';

/** Чтение чужой записи без блокировки: via — как она названа в выражении; grows — список «всех, кто ссылается» (@hasMany): его меняет и новая
 *  запись; список по id из данных команды новая запись не меняет. */
export type Read = { command: string; aggregate: string; field: string; via: string; grows: boolean; site: string; decides: boolean; error?: string };
export type Lock = { command: string; aggregate: string; via: string; many: boolean; path: string[]; shared?: true };   // shared — @hold
/** mutual — команда над двумя записями, каждая из которых ссылается на другую: без таких данных конфликта нет. */
export type Stale = { commands: [string, string]; reads: [Read[], Read[]]; same: boolean; mutual: boolean; common: string[]; locations: (SourcePoint | undefined)[] };
export type Crossed = { commands: [string, string]; aggregates: [string, string]; locks: [Lock[], Lock[]]; common: string[] };
export type Transactions = { commands: number; stale: Stale[]; crossed: Crossed[]; loops: Lock[]; external: { command: string; what: string }[] };

/** Записи, которые команда запирает, — по порядку в каждом пути по веткам. Повтор того же вида по той же связи не считается. */
function lockPaths(ir: IR, op: string): Lock[][] {
  const walk = (at: string, via: string, many: boolean, path: string[]): Lock[][] => {
    const [type, name] = at.split('.'), agg = ir.aggregates[type], cmd = agg.commands[name], own: Lock[] = cmd.factory ? [] : [{ command: at, aggregate: type, via, many, path }];
    for (const h of cmd.hold ?? []) { const rel = relOrMany(agg, cmd, h); if (rel) own.push({ command: at, aggregate: rel.aggregate, via: `${via === 'self' ? '' : `${via}.`}${h}`, many, path, shared: true }); }
    if (path.includes(at)) return [own];
    let out: Lock[][] = [];
    for (const b of branchesOf(cmd)) {
      let paths: Lock[][] = [own];
      for (const [i, each] of [...b.invokes.map(i => [i, false] as const), ...eachesOf(b).map(i => [i, true] as const)]) {
        const rel = relOrMany(agg, cmd, i.relation);
        if (!rel) continue;
        const nested = walk(`${rel.aggregate}.${i.command}`, `${via === 'self' ? '' : `${via}.`}${i.relation}`, many || each, [...path, at]);
        paths = paths.flatMap(p => nested.map(n => [...p, ...n])).slice(0, 64);
      }
      out = [...out, ...paths];
    }
    return out;
  };
  return walk(op, 'self', false, []);
}

/** Что команда читает из чужих записей без блокировки — вместе с вызванными командами. */
function unlockedReads(ir: IR, op: string, all: ResolvedExpr[]): Read[] {
  const out = new Map<string, Read>(), commands = [op, ...new Set(commandEffects(ir, op).flatMap(e => (e.kind === 'call' ? [e.target] : [])))];
  const derived = (type: string, member: string, seen: string[] = []): string[] => {   // @derived → поля, из которых он вычислен
    if (!ir.aggregates[type].derived?.[member] || seen.includes(member)) return [member];
    return all.filter(x => x.owner.kind === 'derived' && x.owner.aggregate === type && x.owner.name === member)
      .flatMap(x => x.r.steps.filter(s => s.owner === type && s.kind !== 'relation').flatMap(s => derived(type, s.member, [...seen, member])));
  };
  for (const at of commands) {
    const [type, name] = at.split('.'), agg = ir.aggregates[type], cmd = agg.commands[name], called = new Set(branchesOf(cmd).flatMap(b => b.invokes.map(i => i.relation)));
    for (const x of all) {
      if (x.owner.aggregate !== type || x.owner.kind !== 'command' || x.owner.name !== name) continue;
      const guard = /@guard#(\d+)/.exec(x.site), decides = !!guard || /\.when$/.test(x.site), add = (aggregate: string, field: string, via: string, grows: boolean) => {
        const key = `${at}|${aggregate}.${field}|${via}|${x.site}`;
        if (!out.has(key)) out.set(key, { command: at, aggregate, field, via, grows, site: x.site, decides, ...(guard ? { error: (cmd as any).guards?.[+guard[1]]?.error } : {}) });
      };
      const foreign = (root: string) => x.r.roots.get(root)?.symbol === 'relation' && !called.has(root);
      for (const root of x.r.roots.keys()) if (foreign(root)) { const rel = relOrMany(agg, cmd, root); if (rel?.hasMany) add(rel.aggregate, rel.hasMany.field, root, true); }
      for (const s of x.r.steps) {
        const root = s.path.split('.')[0];
        if (s.kind === 'relation' || !foreign(root) || s.path === `${root}.${s.member}` && cmd.hold?.includes(root)) continue;   // @hold: прочитано с блокировкой
        for (const f of derived(s.owner, s.member)) add(s.owner, f, s.path, !!relOrMany(agg, cmd, root)?.hasMany);
      }
    }
  }
  return [...out.values()];
}

export function transactions(ir: IR): Transactions {
  const all = resolvedExpressions(ir), ops = allCommands(ir), out: Transactions = { commands: ops.length, stale: [], crossed: [], loops: [], external: [] };
  const facts = new Map(ops.map(op => {
    const paths = lockPaths(ir, op), effects = commandEffects(ir, op), writes = new Map<string, { record: boolean; list: boolean }>();
    for (const e of effects) if (e.kind === 'write') { const k = `${e.aggregate}.${e.field}`, was = writes.get(k); writes.set(k, { record: !!was?.record || !e.created, list: true }); }
    const order = new Map<string, Lock[][]>();   // «X до Y» → запертые записи: по одной паре на каждое сочетание блокировок
    for (const p of paths) for (const [i, a] of p.entries()) for (const b of p.slice(i + 1)) if (a.aggregate !== b.aggregate || a.via !== b.via) { const k = `${a.aggregate}|${b.aggregate}`, was = order.get(k) ?? []; if (!was.some(w => w[0].shared === a.shared && w[1].shared === b.shared)) order.set(k, [...was, [a, b]]); }
    return [op, { paths, writes, reads: unlockedReads(ir, op, all), locks: new Set(paths.flat().map(l => l.aggregate)), alone: new Set(paths.flat().filter(l => !l.shared).map(l => l.aggregate)), order }] as const;
  }));
  const where = (op: string) => ir.commandSources?.[op]?.declaration;
  for (const [i, a] of ops.entries()) for (const b of ops.slice(i)) {
    const [x, y] = [facts.get(a)!, facts.get(b)!], hits = (r: typeof x, w: typeof x) => r.reads.filter(q => { const z = w.writes.get(`${q.aggregate}.${q.field}`); return !!z && (z.record || q.grows); });
    const [ra, rb] = [hits(x, y), hits(y, x)], self = [a.split('.')[0], b.split('.')[0]];
    // запись, которую запирают обе: они пойдут по очереди, если она одна и та же. Две записи одного вида — нет
    const common = (skip: string[]) => [...x.locks].filter(t => y.locks.has(t) && (x.alone.has(t) || y.alone.has(t)) && !(self[0] === self[1] && t === self[0]) && !skip.includes(t));
    const mutual = a === b && !ra.some(r => r.grows);
    if (mutual && ir.aggregates[self[0]].commands[a.split('.')[1]].factory) { /* две новые записи друг на друга не ссылаются */ }
    else if (ra.length && rb.length && [...ra, ...rb].some(r => r.decides)) out.stale.push({ commands: [a, b], reads: [ra, rb], same: a === b, mutual, common: common([]), locations: [where(a), where(b)] });
    for (const [k, las] of x.order) {
      const [p, q] = k.split('|'), lbs = y.order.get(`${q}|${p}`);
      if (!lbs || a === b && p > q) continue;   // пара одной команды — один раз
      // две разделяемые блокировки одной записи друг другу не мешают
      const hit = las.flatMap(la => lbs.map(lb => [la, lb] as [Lock[], Lock[]])).find(([la, lb]) => !(la[0].shared && lb[1].shared) && !(la[1].shared && lb[0].shared));
      if (hit) out.crossed.push({ commands: [a, b], aggregates: [p, q], locks: hit, common: common([p, q]) });
    }
  }
  for (const [op, f] of facts) {
    const [type, name] = op.split('.'), cmd = ir.aggregates[type].commands[name], seen = new Set<string>();
    // записи списка запираются по одной в порядке списка; список из данных команды приходит в любом порядке
    for (const l of f.paths.flat()) { const rel = l.many && l.path.length === 1 ? relOrMany(ir.aggregates[type], cmd, l.via) : undefined; if (rel && !rel.hasMany && !seen.has(l.via)) { seen.add(l.via); out.loops.push(l); } }
    for (const g of cmd.guards ?? []) { const r = ruleCall(ir, g.expr); if (r) out.external.push({ command: op, what: `внешнее правило ${r.name}` }); }
    if (agentParams(cmd).length) out.external.push({ command: op, what: 'эффект impl/' });
  }
  return out;
}

const paths = (reads: Read[]) => { const by = new Map<string, Read[]>(); for (const r of reads) by.set(`${r.aggregate}.${r.field}`, [...by.get(`${r.aggregate}.${r.field}`) ?? [], r]); return [...by].map(([f, rs]) => `${f} (${[...new Set(rs.map(r => (r.error ? `отказ ${r.error}` : r.decides ? 'условие ветки' : 'значение')))].join(', ')})`).join('; '); };
const together = (common: string[]) => (common.length ? `; обе запирают ${common.join(', ')}: если это одна запись, команды пойдут по очереди` : '');
export function transactionsText(x: Transactions): string[] {
  const live = x.stale.filter(s => !s.mutual), mutual = x.stale.filter(s => s.mutual);
  const out = ['', `Одновременные команды (Postgres): могут решить по устаревшему — ${live.length}, встречные блокировки — ${x.crossed.length}. Это возможные конфликты по модели, а не найденные сбои`];
  for (const s of live) {
    const [a, b] = s.commands;
    out.push('', s.same ? `${a} дважды, над разными записями` : `${a} и ${b}`, `  каждая читает без блокировки то, что меняет другая${together(s.common)}`);
    out.push(`  ${a} читает: ${paths(s.reads[0])}`, ...(s.same ? [] : [`  ${b} читает: ${paths(s.reads[1])}`]));
  }
  if (mutual.length) out.push('', `Только если две записи ссылаются друг на друга: ${mutual.map(s => s.commands[0]).join(', ')}`);
  for (const c of x.crossed) {
    const say = (l: Lock[]) => l.map(k => `${k.aggregate}${k.via === 'self' ? '' : ` (${k.via}${k.shared ? ', @hold' : ''})`}`).join(' → ');
    const same = c.commands[0] === c.commands[1] && c.aggregates[0] === c.aggregates[1];
    out.push('', c.commands[0] === c.commands[1] ? `${c.commands[0]} дважды` : c.commands.join(' и '), `  ${same ? `запирает ${say(c.locks[0])}: вторая может назвать те же записи наоборот` : `запирают записи в разном порядке: ${say(c.locks[0])} и ${say(c.locks[1])}`}. Postgres оборвёт одну, она повторится${together(c.common)}`);
  }
  if (x.loops.length) out.push('', 'Записи по списку из данных запираются в порядке списка — в разных запросах он может быть разным:', ...x.loops.map(l => `  ${l.path[0]}: ${l.via} → ${l.command}`));
  if (x.external.length) out.push('', 'Код проекта внутри транзакции (блокировки держатся, пока он работает):', ...x.external.map(e => `  ${e.command}: ${e.what}`));
  return out;
}

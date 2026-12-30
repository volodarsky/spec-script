// Операция целиком (D1 плана 1.70): что команда делает в своей транзакции — вместе с вызванными командами. Собрано из готовых обходов:
//   command-reads.ts — что читает (impact, контексты)       effects.ts   — переходы, записи, события, вызовы (impact, routes, trace, e2e)
//   exec-plan.ts     — порядок действий (симулятор, Go)      operation.ts — блокировки, чтения без них, уникальность, код проекта
// Берут: explain, impact, analyze --transactions. Всё это — возможное по модели, а не то, что было в прогоне (наблюдение — trace.ts).
// Чего модель не знает — projectCode: внутри impl/ чтения и записи не видны.
import { ruleCall, relOrMany } from './cel-go.ts';
import { commandReads } from './command-reads.ts';
import { freeIdentifiers } from './dependencies.ts';
import { callRoutes, commandEffects, directEffects, type Effect, type Times } from './effects.ts';
import { resolvedExpressions, type ResolvedExpr } from './expr-scope.ts';
import { agentParams, branchesOf, cel, eachesOf, type IR } from './lib.ts';

/** Чтение чужой записи без блокировки: via — как она названа в выражении; grows — список «всех, кто ссылается» (@hasMany): его меняет и новая
 *  запись; список по id из данных команды новая запись не меняет. */
export type Read = { command: string; aggregate: string; field: string; via: string; grows: boolean; site: string; decides: boolean; error?: string; through?: string };   // through — вычисляемое поле (@derived), ради которого прочитано это
export type Lock = { command: string; aggregate: string; via: string; many: boolean; path: string[]; shared?: true };   // shared — @hold
/** Отказ базы и симулятора при записи: такое значение уже есть (@unique, @uniqueBy). command — кто записывает: сама операция или вызванная. */
export type Unique = { command: string; aggregate: string; fields: string[]; error: string; when?: string };
export type Operation = { command: string; locks: Lock[][]; reads: Read[]; nested: Effect[]; unique: Unique[]; unknown: string[];
  again: { path: string[]; relation: string; times: Times }[]; againLimited?: true };   // againLimited — путей больше предела, again неполон; again — остальные пути к вызванной команде: она выполняется и по ним; nested знает только кратчайший

/** Записи, которые команда запирает, — по порядку в каждом пути по веткам. Повтор того же вида по той же связи не считается. */
export function lockPaths(ir: IR, op: string): Lock[][] {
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
export function unlockedReads(ir: IR, op: string, all: ResolvedExpr[]): Read[] {
  const out = new Map<string, Read>(), commands = [op, ...new Set(commandEffects(ir, op).flatMap(e => (e.kind === 'call' ? [e.target] : [])))];
  const derived = (type: string, member: string, seen: string[] = []): string[] => {   // @derived → поля, из которых он вычислен
    if (!ir.aggregates[type].derived?.[member] || seen.includes(member)) return [member];
    return all.filter(x => x.owner.kind === 'derived' && x.owner.aggregate === type && x.owner.name === member)
      .flatMap(x => x.r.steps.filter(s => s.owner === type && s.kind !== 'relation').flatMap(s => derived(type, s.member, [...seen, member])));
  };
  for (const at of commands) {
    const [type, name] = at.split('.'), agg = ir.aggregates[type], cmd = agg.commands[name], called = new Set(branchesOf(cmd).flatMap(b => b.invokes.map(i => i.relation)));
    for (const f of commandReads(ir, at, all)) {
      if (!f.site || f.ensures || f.root?.symbol !== 'relation' || called.has(f.root.name)) continue;
      const root = f.root.name, grows = !!relOrMany(agg, cmd, root)?.hasMany, list = f.link && f.grows && f.via === root;
      if (f.link ? !list : f.via === root && cmd.hold?.includes(root)) continue;   // @hold: прочитано с блокировкой
      const guard = /@guard#(\d+)/.exec(f.site), decides = !!guard || /\.when$/.test(f.site), via = list ? root : `${f.via}.${f.field}`;
      for (const field of list ? [f.field] : derived(f.aggregate, f.field)) {
        const key = `${at}|${f.aggregate}.${field}|${via}|${f.site}`;
        if (!out.has(key)) out.set(key, { command: at, aggregate: f.aggregate, field, via, grows, site: f.site, decides, ...(field === f.field ? {} : { through: f.field }), ...(guard ? { error: (cmd as any).guards?.[+guard[1]]?.error } : {}) });
      }
    }
  }
  return [...out.values()];
}

/** Код проекта внутри транзакции: что он читает и меняет, модель не знает. */
export function projectCode(ir: IR, op: string): string[] {
  const [type, name] = op.split('.'), cmd = ir.aggregates[type].commands[name];
  return [...(cmd.guards ?? []).flatMap(g => { const r = ruleCall(ir, g.expr); return r ? [`внешнее правило ${r.name}`] : []; }), ...(agentParams(cmd).length ? ['эффект impl/'] : [])];
}

/** Отказы уникальности, до которых может дойти сама команда, без вызванных. Условие по одному статусу решается сразу: отмена освобождает
 *  время врача и занять его не может. Условие по другим полям — «может быть». */
export function uniqueRefusals(ir: IR, op: string): Unique[] {
  const [type, name] = op.split('.'), agent = agentParams(ir.aggregates[type].commands[name]).length > 0, out = new Map<string, Unique>();
  const effects = directEffects(ir, op), factory = !!ir.aggregates[type].commands[name].factory;
  for (const branch of new Set(effects.map(e => e.branch))) for (const target of new Set(effects.flatMap(e => (e.kind === 'write' && e.branch === branch ? [`${e.created ? 'new' : 'own'} ${e.aggregate}`] : [])))) {
    const [record, aggregate] = target.split(' '), a = ir.aggregates[aggregate], mine = effects.filter(e => e.branch === branch), made = record === 'new' || factory;
    const written = new Set(mine.flatMap(e => (e.kind === 'write' && e.aggregate === aggregate && !!e.created === (record === 'new') ? [e.field] : [])));
    // статус до → после; у новой записи прежнего нет
    const move = mine.find(e => e.kind === 'transition' && record === 'own'), birth = mine.find(e => e.kind === 'create' && e.aggregate === aggregate && record === 'new');
    const states: [string | undefined, string | undefined][] = birth?.kind === 'create' ? [[undefined, birth.status]] : move?.kind === 'transition' ? (made ? [[undefined, move.to]] : move.from.map(s => [s, move.to ?? s])) : [[undefined, undefined]];
    const rules: { fields: string[]; error: string; when?: string }[] = [...(a.unique ?? []).map(u => ({ fields: [u.field], error: u.error })), ...(a.uniqueBy ?? [])];
    for (const u of rules) {
      const uses = u.when ? conditionFields(u.when) : [], byStatus = !!u.when && uses.every(f => f === a.stateField);
      const holds = (s?: string) => !u.when || !byStatus || s === undefined || cel(u.when, { self: { [a.stateField]: s } });
      const possible = made ? u.fields.every(f => written.has(f) || agent) && states.some(([, to]) => holds(to))
        : states.some(([from, to]) => holds(to) && (u.fields.some(f => written.has(f)) || (byStatus ? !holds(from) : uses.some(f => written.has(f)))));
      if (possible) out.set(`${aggregate}|${u.fields}|${u.error}`, { command: op, aggregate, fields: u.fields, error: u.error, ...(u.when ? { when: u.when } : {}) });
    }
  }
  return [...out.values()];
}
const conditionFields = (when: string): string[] => [...when.matchAll(/\bself\.(\w+)/g)].map(m => m[1]).concat(freeIdentifiers(when).map(x => x.name).filter(n => n !== 'self'));

export function operation(ir: IR, op: string, all: ResolvedExpr[] = resolvedExpressions(ir)): Operation {
  const nested = commandEffects(ir, op).filter(e => e.path.length), commands = [op, ...new Set(nested.map(e => e.command))];
  const locks = new Map(lockPaths(ir, op).map(p => [JSON.stringify(p.map(l => [l.aggregate, l.via, l.shared])), p]));   // ветки с одинаковыми блокировками — один раз
  const seen = new Set<string>(), routes = callRoutes(ir, op), again = routes.routes.flatMap(r => { const to = r.hops.at(-1)!.to, first = !seen.has(to); seen.add(to); return first ? [] : [{ path: r.hops.map(h => h.to), relation: r.hops.at(-1)!.relation, times: r.times }]; });
  return { command: op, again, ...(routes.limited ? { againLimited: true as const } : {}), locks: [...locks.values()], reads: unlockedReads(ir, op, all), nested, unique: commands.flatMap(c => uniqueRefusals(ir, c)),
    unknown: commands.flatMap(c => projectCode(ir, c).map(w => (c === op ? w : `${c}: ${w}`))) };
}

const group = <T>(xs: T[], key: (x: T) => string) => { const by = new Map<string, T[]>(); for (const x of xs) by.set(key(x), [...by.get(key(x)) ?? [], x]); return [...by]; };
/** Строки explain. Команда, которая запирает только свою запись и ничего чужого не читает, в них не нуждается — пустой список. */
export function operationText(x: Operation): string[] {
  const lock = (l: Lock) => `${l.aggregate}${l.via === 'self' ? '' : ` (${l.via}${l.shared ? ', разделяемо' : ''}${l.many ? ', каждая из списка' : ''})`}`;
  const paths = x.locks.filter(p => p.length), out: string[] = [];
  const names = (r: Read[]) => [...new Set(r.map(q => (q.through ? `${q.field} (для ${q.through})` : q.field)))].join(', ');
  if (paths.some(p => p.length > 1 || p[0].via !== 'self')) out.push(...paths.map(p => `  Запирает до конца: ${[...new Set(p.map(lock))].join(' → ')}`));
  for (const [via, reads] of group(x.reads, r => `${r.command === x.command ? '' : `${r.command}: `}${r.via.includes('.') && !r.grows ? r.via.slice(0, r.via.lastIndexOf('.')) : r.via.split('.')[0]}`))
    out.push(`  Читает без блокировки: ${via} — ${reads[0].aggregate}.${names(reads)}`);
  for (const [command, es] of group(x.nested, e => e.command)) {
    const of = (f: (e: Effect) => string[]) => [...new Set(es.flatMap(f))], writes = of(e => (e.kind === 'write' && !e.created ? [e.field] : [])), made = of(e => (e.kind === 'create' ? [e.aggregate] : [])), gone = of(e => (e.kind === 'delete' ? [e.aggregate] : [])), events = of(e => (e.kind === 'event' ? [e.event] : []));
    out.push(`  Через вызов ${es[0].path.join(' → ')}: ${[writes.length ? `пишет ${writes.join(', ')}` : '', made.length ? `создаёт ${made.join(', ')}` : '', gone.length ? `удаляет ${gone.join(', ')}` : '', events.length ? `события ${events.join(', ')}` : ''].filter(Boolean).join('; ') || 'ничего не меняет'}`);
  }
  for (const a of x.again) out.push(`  Ещё путь: ${a.path.join(' → ')} (${a.relation})${{ once: '', maybe: ' — при условии', each: ' — на каждый элемент списка' }[a.times]}`);
  if (x.againLimited) out.push('  Ещё пути: их слишком много, показаны не все');
  for (const u of x.unique) out.push(`  Не повторяется: ${u.aggregate}.${u.fields.join(' + ')} → отказ ${u.error}${u.command === x.command ? '' : ` (${u.command})`}`);
  if (x.unknown.length) out.push(`  По модели не видно: ${x.unknown.join(', ')}`);
  return out;
}

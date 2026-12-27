// Две команды одновременно (analyze --transactions, D4 плана 1.63, прототип). Postgres, READ COMMITTED: строку до конца транзакции
// запирает только тот агрегат, который команда меняет (своя запись и цели вызовов), остальное читается без блокировки (docs/storage.md).
// Связь из @hold читается с разделяемой блокировкой: запись не меняется до конца команды, держать её могут многие сразу.
// Отсюда два вида возможных конфликтов:
//   решение по устаревшему — каждая из двух команд прочла без блокировки то, что меняет другая: по очереди такого итога не бывает;
//   встречные блокировки   — одни и те же записи запираются в разном порядке. Postgres обрывает одну, Store.Do её повторяет.
// Всё это «может быть»: совпадут ли записи, решают данные. Чтение в одну сторону — не конфликт: итог такой же, как по очереди.
import { relOrMany } from './cel-go.js';
                                                   
import { allCommands, commandEffects } from './effects.js';
import { resolvedExpressions } from './expr-scope.js';
                                   
import { lockPaths, projectCode, unlockedReads,                      } from './operation.js';

/** mutual — команда над двумя записями, каждая из которых ссылается на другую: без таких данных конфликта нет. */
                                                                                                                                                                      
                                                                                                                              
                                                                                                                                                  

export function transactions(ir    )               {
  const all = resolvedExpressions(ir), ops = allCommands(ir), out               = { commands: ops.length, stale: [], crossed: [], loops: [], external: [] };
  const facts = new Map(ops.map(op => {
    const paths = lockPaths(ir, op), effects = commandEffects(ir, op), writes = new Map                                            ();
    for (const e of effects) if (e.kind === 'write') { const k = `${e.aggregate}.${e.field}`, was = writes.get(k); writes.set(k, { record: !!was?.record || !e.created, list: true }); }
    const order = new Map                  ();   // «X до Y» → запертые записи: по одной паре на каждое сочетание блокировок
    for (const p of paths) for (const [i, a] of p.entries()) for (const b of p.slice(i + 1)) if (a.aggregate !== b.aggregate || a.via !== b.via) { const k = `${a.aggregate}|${b.aggregate}`, was = order.get(k) ?? []; if (!was.some(w => w[0].shared === a.shared && w[1].shared === b.shared)) order.set(k, [...was, [a, b]]); }
    return [op, { paths, writes, reads: unlockedReads(ir, op, all), locks: new Set(paths.flat().map(l => l.aggregate)), alone: new Set(paths.flat().filter(l => !l.shared).map(l => l.aggregate)), order }]         ;
  }));
  const where = (op        ) => ir.commandSources?.[op]?.declaration;
  for (const [i, a] of ops.entries()) for (const b of ops.slice(i)) {
    const [x, y] = [facts.get(a) , facts.get(b) ], hits = (r          , w          ) => r.reads.filter(q => { const z = w.writes.get(`${q.aggregate}.${q.field}`); return !!z && (z.record || q.grows); });
    const [ra, rb] = [hits(x, y), hits(y, x)], self = [a.split('.')[0], b.split('.')[0]];
    // запись, которую запирают обе: они пойдут по очереди, если она одна и та же. Две записи одного вида — нет
    const common = (skip          ) => [...x.locks].filter(t => y.locks.has(t) && (x.alone.has(t) || y.alone.has(t)) && !(self[0] === self[1] && t === self[0]) && !skip.includes(t));
    const mutual = a === b && !ra.some(r => r.grows);
    if (mutual && ir.aggregates[self[0]].commands[a.split('.')[1]].factory) { /* две новые записи друг на друга не ссылаются */ }
    else if (ra.length && rb.length && [...ra, ...rb].some(r => r.decides)) out.stale.push({ commands: [a, b], reads: [ra, rb], same: a === b, mutual, common: common([]), locations: [where(a), where(b)] });
    for (const [k, las] of x.order) {
      const [p, q] = k.split('|'), lbs = y.order.get(`${q}|${p}`);
      if (!lbs || a === b && p > q) continue;   // пара одной команды — один раз
      // две разделяемые блокировки одной записи друг другу не мешают
      const hit = las.flatMap(la => lbs.map(lb => [la, lb]                    )).find(([la, lb]) => !(la[0].shared && lb[1].shared) && !(la[1].shared && lb[0].shared));
      if (hit) out.crossed.push({ commands: [a, b], aggregates: [p, q], locks: hit, common: common([p, q]) });
    }
  }
  for (const [op, f] of facts) {
    const [type, name] = op.split('.'), cmd = ir.aggregates[type].commands[name], seen = new Set        ();
    // записи списка запираются по одной в порядке списка; список из данных команды приходит в любом порядке
    for (const l of f.paths.flat()) { const rel = l.many && l.path.length === 1 ? relOrMany(ir.aggregates[type], cmd, l.via) : undefined; if (rel && !rel.hasMany && !seen.has(l.via)) { seen.add(l.via); out.loops.push(l); } }
    for (const what of projectCode(ir, op)) out.external.push({ command: op, what });
  }
  return out;
}

const paths = (reads        ) => { const by = new Map                (); for (const r of reads) by.set(`${r.aggregate}.${r.field}`, [...by.get(`${r.aggregate}.${r.field}`) ?? [], r]); return [...by].map(([f, rs]) => `${f} (${[...new Set(rs.map(r => (r.error ? `отказ ${r.error}` : r.decides ? 'условие ветки' : 'значение')))].join(', ')})`).join('; '); };
const together = (common          ) => (common.length ? `; обе запирают ${common.join(', ')}: если это одна запись, команды пойдут по очереди` : '');
export function transactionsText(x              )           {
  const live = x.stale.filter(s => !s.mutual), mutual = x.stale.filter(s => s.mutual);
  const out = ['', `Одновременные команды (Postgres): могут решить по устаревшему — ${live.length}, встречные блокировки — ${x.crossed.length}. Это возможные конфликты по модели, а не найденные сбои`];
  for (const s of live) {
    const [a, b] = s.commands;
    out.push('', s.same ? `${a} дважды, над разными записями` : `${a} и ${b}`, `  каждая читает без блокировки то, что меняет другая${together(s.common)}`);
    out.push(`  ${a} читает: ${paths(s.reads[0])}`, ...(s.same ? [] : [`  ${b} читает: ${paths(s.reads[1])}`]));
  }
  if (mutual.length) out.push('', `Только если две записи ссылаются друг на друга: ${mutual.map(s => s.commands[0]).join(', ')}`);
  for (const c of x.crossed) {
    const say = (l        ) => l.map(k => `${k.aggregate}${k.via === 'self' ? '' : ` (${k.via}${k.shared ? ', @hold' : ''})`}`).join(' → ');
    const same = c.commands[0] === c.commands[1] && c.aggregates[0] === c.aggregates[1];
    out.push('', c.commands[0] === c.commands[1] ? `${c.commands[0]} дважды` : c.commands.join(' и '), `  ${same ? `запирает ${say(c.locks[0])}: вторая может назвать те же записи наоборот` : `запирают записи в разном порядке: ${say(c.locks[0])} и ${say(c.locks[1])}`}. Postgres оборвёт одну, она повторится${together(c.common)}`);
  }
  if (x.loops.length) out.push('', 'Записи по списку из данных запираются в порядке списка — в разных запросах он может быть разным:', ...x.loops.map(l => `  ${l.path[0]}: ${l.via} → ${l.command}`));
  if (x.external.length) out.push('', 'Код проекта внутри транзакции (блокировки держатся, пока он работает):', ...x.external.map(e => `  ${e.command}: ${e.what}`));
  return out;
}

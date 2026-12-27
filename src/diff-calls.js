// diff: что изменилось у команды через вызванные ею (D2 плана 1.82). Само изменение видно у вызванной команды; здесь — у кого ещё и по какому
// пути вызовов. Факты — из operation.ts и effects.ts, те же, что показывает explain: возможное по модели, а не то, что было в прогоне.
import { allCommands, commandEffects,             } from './effects.js';
import { resolvedExpressions,                   } from './expr-scope.js';
                                   
import { lockPaths, projectCode, uniqueRefusals, unlockedReads } from './operation.js';

                                                                                                                  
                                                                                 // command — чьё это; path — от вызывающей до неё
                                                                                                                                                        

const TIMES = { once: '', maybe: ' — при условии', each: ' — на каждый элемент списка' };
function effectOf(e        )                     {
  const times = TIMES[e.times];
  switch (e.kind) {
    case 'write': return ['write', `пишет ${e.aggregate}.${e.field}${e.created ? ' новой записи' : ''}${e.by ? ' (код impl/)' : ''}${times}`];
    case 'create': return ['create', `создаёт ${e.aggregate} (${e.status})${times}`];
    case 'transition': return ['transition', `${e.aggregate}: ${e.from.join(' | ') || 'новая'} → ${e.to ?? 'статус прежний'}${times}`];
    case 'event': return ['event', `событие ${e.event}${times}`];
    case 'call': return ['call', `вызывает ${e.target}${times}`];
  }
}
/** Что команда делает через вызовы. Ключ факта — без имени команды: переименованная вызванная команда исполнения не меняет. */
export function callFacts(ir    , op        , all                )                    {
  const out = new Map              (), effects = commandEffects(ir, op), pathTo = new Map([[op, [op]]]);
  for (const e of effects) if (e.kind === 'call' && !pathTo.has(e.target)) pathTo.set(e.target, [op, ...e.path, e.target]);
  const add = (kind          , what        , command        ) => { const k = `${kind}|${what}`; if (command !== op && !out.has(k)) out.set(k, { kind, what, command, path: pathTo.get(command) ?? [op, command] }); };
  for (const l of lockPaths(ir, op).flat()) add('lock', `запирает ${l.aggregate}${l.shared ? ` разделяемо (${l.via.split('.').at(-1)})` : ''}${l.many ? ' — каждую из списка' : ''}`, l.command);
  for (const e of effects) if (e.path.length) add(...effectOf(e), e.command);
  for (const r of unlockedReads(ir, op, all)) add('read', `читает без блокировки ${r.aggregate}.${r.field}${r.decides ? ' — от этого зависит решение' : ''}`, r.command);
  for (const c of pathTo.keys()) if (c !== op) {
    for (const u of uniqueRefusals(ir, c)) add('unique', `отказ ${u.error}: ${u.aggregate}.${u.fields.join(' + ')} не повторяется`, c);
    for (const w of projectCode(ir, c)) add('code', `${w} — внутри модель не видит`, c);
  }
  return out;
}
/** Одно изменение — одна строка, сколько бы команд и путей к нему ни вело. Команды, которой нет в одной из моделей, здесь нет: о ней — план. */
export function callChanges(before    , after    )               {
  const old = resolvedExpressions(before), now = resolvedExpressions(after), there = new Set(allCommands(before)), out = new Map                    ();
  for (const op of allCommands(after)) {
    if (!there.has(op)) continue;
    const a = callFacts(before, op, old), b = callFacts(after, op, now);
    for (const [change, from, to] of [['removed', a, b], ['added', b, a]]         ) for (const [k, f] of from) {
      if (to.has(k)) continue;
      const key = `${change}|${k}|${f.command}`, c = out.get(key) ?? out.set(key, { change, kind: f.kind, what: f.what, command: f.command, callers: [] }).get(key) ;
      c.callers.push({ command: op, path: f.path });
    }
  }
  return [...out.values()].sort((x, y) => x.command.localeCompare(y.command) || x.kind.localeCompare(y.kind) || x.what.localeCompare(y.what) || x.change.localeCompare(y.change));
}
export const callsText = (list              )           => (list.length ? ['Через вызовы — изменилось и у вызывающих (возможное по модели):',
  ...list.flatMap(c => [`  ${c.change === 'added' ? 'теперь' : 'больше нет'}: ${c.what}`, ...c.callers.map(x => `    ${x.path.join(' → ')}`)])] : []);

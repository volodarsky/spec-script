// diff: поведение двух версий модели на соседних входах (F04, D2). Входы — как у explore (F03): от сценариев
// изменённой команды — границы условий, перечисления, роль, участник, повтор, цепочки по матрице. Входы строятся по
// каждой версии (у базы свои границы: 10 000 у базы, 10 001 у текущей) и исполняются на обеих; различие — первое
// расхождение исхода шага, затем записей, событий, уведомлений (как explore --mutants), сокращается. Одно различие —
// на команду шага и пару исходов (или место записи); ещё входы с ним — числом.
import { isDeepStrictEqual } from 'node:util';
import { stepDetail,                                } from './check.js';
import { explore, inputLines,                                                              } from './explore.js';
import { ownerOf,         } from './lib.js';

                                                                              
                                  
                                                                 
                                                                               
                                                
                                                                                 
                                                                                
                                                      
                                                                                                   
                                                                                                           
                                                            
                                                                           
  
// appeared, disappeared — события не было или не стало; count — другое число публикаций; data — другое значение поля;
// order — те же события в другом порядке (event — первое, что стоит не на своём месте)
                                                                                                                           
                                                           
const text = (v         ) => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? String(x) : x) ?? '';
// значения поля у всех публикаций события, без учёта порядка: перестановка двух публикаций — не новое значение
const bag = (xs      , field        ) => xs.map(e => text(e.data?.[field])).sort();
export const dataChanged = (a      , b      , field        ) => a.length > 0 && a.length === b.length && !isDeepStrictEqual(bag(a, field), bag(b, field));
export function eventChanges(before      , after      )                {
  const out                = [];
  for (const event of new Set([...before, ...after].map(e => e.name).sort())) {
    const a = before.filter(e => e.name === event), b = after.filter(e => e.name === event);
    if (a.length !== b.length) { out.push({ event, kind: !a.length ? 'appeared' : !b.length ? 'disappeared' : 'count' }); continue; }
    for (const field of [...new Set([...a, ...b].flatMap(e => Object.keys(e.data ?? {})))].sort()) if (dataChanged(a, b, field)) out.push({ event, kind: 'data', field });
  }
  if (!out.length) { const i = before.findIndex((e, n) => text(e) !== text(after[n])); if (i >= 0) out.push({ event: before[i] .name, kind: 'order' }); }
  return out;
}
// Шаг различия у двух версий — в той же форме, что наблюдение сценария: одно правило отнесения для обоих (diff-meaning.ts)
                                                                                                 
const evidence = new WeakMap                              ();
export const evidenceOf = (d                    ) => evidence.get(d);
const ranOf = (st        )        => (stepDetail.get(st       )?.facts ?? []).filter(f => f.kind !== 'creates').map(f => ({ operation: `${f.aggregate}.${f.command}`, branch: f.branch }));

                                                                                                                         
                                          
                                                                                                                                
  

// команды для поиска: изменённые (план) и те, что их вызывают (relatedCommands — пути вызовов)
export function behaviorCommands(paths                      , changed          ) {
  return [...new Set([...changed, ...paths.flatMap(p => p.path)])];
}

export function behaviorDiff(base    , ir    , files                   , commands          , opt                 , tz        )           {
  const out           = { ...opt, tried: 0, commands: [], differences: [], skipped: [] };
  const seen = new Map                            ();
  for (const command of commands) {
    const [type, name] = command.split('.');
    const inBase = !!base.aggregates[type]?.commands[name], inCurrent = !!ir.aggregates[type]?.commands[name];
    if (!inBase || !inCurrent) {
      out.commands.push({ command, tried: 0, scenarios: 0, differences: 0, reason: inBase ? 'команды нет в текущей версии' : 'команды нет в базе' });
      continue;
    }
    const search = { tried: 0, scenarios: 0, differences: 0 };
    // в обе стороны: входы по текущей версии (мутант — база) и по базе (мутант — текущая)
    for (const [model, other, names, current] of [[ir, base, ['текущая', 'база'], true], [base, ir, ['база', 'текущая'], false]]         ) {
      // одно различие — на команду шага, пару исходов шага, место записи и изменения событий: так видно и разные правила
      // одной команды. Порядок — «база, текущая» в обоих направлениях
      const key = (d                  , seq        ) => {
        const [was, now] = current ? [d.mutant, d.model] : [d.model, d.mutant], [a, b] = current ? [d.steps?.[1], d.steps?.[0]] : [d.steps?.[0], d.steps?.[1]];
        const nested = a && b ? [...new Set([...ranOf(a), ...ranOf(b)].map(r => r.operation))].sort() : [];
        return [seq[d.step - 1].command, was[d.step - 1], now[d.step - 1], d.path ?? '', nested.join(','),
          a && b ? eventChanges(a.events        , b.events        ).map(e => `${e.kind}:${e.event}.${e.field ?? ''}`).join(',') : ''].join('\u0000');
      };
      const o          = { ...opt, command, mutant: { id: current ? 'base' : 'current', description: '', ir: other, names: [...names], flip: current, key } };
      let r = explore(model, structuredClone(files), o, tz);
      // у команды нет своих сценариев — сценарии вида (команду достигают цепочки), как explore --mutants
      if (!r.scenarios) r = explore(model, structuredClone(files), { ...o, command: undefined, type }, tz);
      search.tried += r.tried;
      search.scenarios = Math.max(search.scenarios, r.scenarios);
      for (const s of r.skipped) if (!out.skipped.some(x => x.scenario === s.scenario)) out.skipped.push(s);
      for (const f of r.findings) {
        const at = f.sequence[f.step - 1];
        const b = current ? f.mutant  : f.outcome, c = current ? f.outcome : f.mutant ;
        const id = f.kind ;
        const prior = seen.get(id);
        if (prior) {
          prior.also += f.also + 1;
          continue;
        }
        const [was, now] = current ? [f.steps?.[1], f.steps?.[0]] : [f.steps?.[0], f.steps?.[1]];
        const ran = was && now ? { base: ranOf(was), current: ranOf(now) } : undefined, events = was && now ? eventChanges(was.events        , now.events        ) : [];
        const d                     = { command: `${ownerOf(ir, at.command) ?? ownerOf(base, at.command)}.${at.command}`, scenario: f.scenario,
          ...(f.flowStep ? { flowStep: f.flowStep } : {}), sequence: f.sequence, changed: f.changed, step: f.step, base: b, current: c,
          differ: f.differ , ...(events.length ? { events } : {}), ...(ran ? { ran } : {}), also: f.also, input: inputLines(model, f, tz) };
        if (was && now) evidence.set(d, { before: was, after: now, ran: ran  });
        seen.set(id, d);
        out.differences.push(d);
        search.differences++;
      }
    }
    out.tried += search.tried;
    out.commands.push({ command, ...search });
  }
  return out;
}

export function behaviorText(b          ) {
  const lines = [`Соседние входы (seed ${b.seed}, до ${b.budget} на сценарий, цепочки до ${b.depth}): команд ${b.commands.length}, последовательностей ${b.tried}, различий: ${b.differences.length}`];
  for (const c of b.commands) if (c.reason) lines.push(`  Не искали ${c.command}: ${c.reason}`);
  for (const d of b.differences) {
    lines.push(`  ${d.command} — от ${d.scenario}${d.flowStep ? `, шаг ${d.flowStep}` : ''}`);
    for (const s of d.input) lines.push(`    ${s}`);
    lines.push(`    база: ${d.base.join(' → ')}`, `    текущая: ${d.current.join(' → ')}`, `    различие: ${d.differ}`);
    if (d.also) lines.push(`    ещё входов с этим различием: ${d.also}`);
  }
  return lines;
}

// diff: поведение двух версий модели на соседних входах (F04, D2). Входы — как у explore (F03): от сценариев
// изменённой команды — границы условий, перечисления, роль, участник, повтор, цепочки по матрице. Входы строятся по
// каждой версии (у базы свои границы: 10 000 у базы, 10 001 у текущей) и исполняются на обеих; различие — первое
// расхождение исхода шага, затем записей, событий, уведомлений (как explore --mutants), сокращается. Одно различие —
// на команду шага и пару исходов (или место записи); ещё входы с ним — числом.
                                                  
import { explore, inputLines,                                                              } from './explore.js';
import { ownerOf,         } from './lib.js';

                                                                              
                                  
                                                                 
                                                                               
                                                
                                                                                 
                                                                                
                                                      
                                                            
                                                                           
  
                                                                                                                         
                                          
                                                                                                                                
  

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
    // одно различие — на команду шага, пару исходов шага и место записи: так видно и разные правила одной команды
    const key = (d                  , seq        ) => `${seq[d.step - 1].command}\u0000${d.model[d.step - 1]}\u0000${d.mutant[d.step - 1]}\u0000${d.path ?? ''}`;
    const search = { tried: 0, scenarios: 0, differences: 0 };
    // в обе стороны: входы по текущей версии (мутант — база) и по базе (мутант — текущая)
    for (const [model, other, names, current] of [[ir, base, ['текущая', 'база'], true], [base, ir, ['база', 'текущая'], false]]         ) {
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
        // ключ — в порядке «база, текущая» в обоих направлениях
        const [cmd, x, y, place] = f.kind .split('\u0000');
        const id = [cmd, current ? y : x, current ? x : y, place].join('\u0000');
        const prior = seen.get(id);
        if (prior) {
          prior.also += f.also + 1;
          continue;
        }
        const d                     = { command: `${ownerOf(ir, at.command) ?? ownerOf(base, at.command)}.${at.command}`, scenario: f.scenario,
          ...(f.flowStep ? { flowStep: f.flowStep } : {}), sequence: f.sequence, changed: f.changed, step: f.step, base: b, current: c,
          differ: f.differ , also: f.also, input: inputLines(model, f, tz) };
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

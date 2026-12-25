// coverage --suggest (B2 плана после 1.41): какие сценарии показали бы недостающие исходы условий. Кандидаты — те же, что у
// explore (соседние входы, роли, границы, связи, короткие цепочки от готовых сценариев); один прогон кандидата под
// наблюдателем условий сразу говорит, что он показал. Отказ другого правила с тем же кодом нужного исхода не даёт.
// Из найденного — наименьший набор: каждый следующий сценарий добавляет больше всего новых исходов.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
                                          
                                                      

import { loadScenarioSet, scenarioEvidence,                      } from '../check.js';
import { reportFor } from '../diagnostics.js';
import { draftOf, explore, inputLines, minimize, runSequence,                } from '../explore.js';
import { observed,                                   } from './conditions.js';
import { decisive,                 } from './mcdc.js';

                                                                                                                    // decides — часть такова и решает итог (--mcdc)
                          
                                                           
                                                                                
                                                                                                 
                                                                                                            
                                                                                                                                    
                                                                                                                 
                
  
// черновики с ответом модели вместо ожиданий: их можно загрузить и прогнать; в JSON не входят
export const filledOf = new WeakMap                    ();
                                                                                                                                       
                                                                                                                   
                                                                          // --mutations: чего не замечают прежние сценарии, сколько из этого обнаружат новые, что останется

const goalKey = (site        , path        , outcome        ) => [site, path, outcome].join('|');
const goalText = (g      , written = false) => `${g.address}${g.path ? ` часть ${g.path}` : ''}${written ? `: ${g.written.replace(/\s+/g, ' ')}` : ''} — ${g.outcome === 'true' ? 'истинно' : 'ложно'}${g.decides ? ' и решает итог' : ''}`;
// что ищем и как узнать это в наблюдениях одного прогона
                                                                                                                                                                              
export const outcomes = (coverage                     )         => ({ vectors: false, shown: looks => new Set(looks.map(l => goalKey(l.site, l.path, l.outcome))),
  targets: coverage.flatMap(c => c.missing.map(o => ({ key: goalKey(c.site, c.path, o), goal: { address: c.address, path: c.path, written: c.written, outcome: o }, operation: c.operation, kind: c.kind, standard: c.standard }))) });
/** Недостающие половины пар: часть истинна (или ложна) и решает итог, а такого прогона среди сценариев нет. */
export const halves = (ir    , r            )         => ({ vectors: true, shown: looks => decisive(ir, looks),
  targets: r.influences.filter(i => i.status === 'missing').flatMap(i => (['true', 'false']         ).filter(o => !i.decisive .includes(o)).map(o => (
    { key: goalKey(i.site, i.paths[0], `${o}!`), goal: { address: i.address, path: i.paths[0], written: i.written, outcome: o, decides: true          }, operation: i.operation, kind: i.kind }))) });

// ответ модели как then сценария: отказ или статус записи и события
function answer(ir    , type        , step      , target         )       {
  if (step.error) return { error: step.error };
  const records = Object.entries      (step.states[type] ?? {}), self = records.find(([id]) => id === target) ?? records.at(-1);
  const field = ir.aggregates[type].stateField, events = step.events.map((e     ) => e.name ?? e);
  // созданное: вид и статус (сколько и чего), поля — решение человека
  const created       = {};
  for (const c of step.created) (created[c.type] ??= []).push({ [ir.aggregates[c.type].stateField]: c.state[ir.aggregates[c.type].stateField] });
  return { ...(self && field && !step.created.some(c => c.type === type && c.state.id === self[0]) ? { [type]: { ...(records.length > 1 ? { id: self[0] } : {}), [field]: self[1][field] } } : {}), ...(step.created.length ? { created } : {}), ...(events.length ? { events } : {}) };
}

const draftFile = (draft      , section      ) => stringify({ title: 'Черновик', sections: { [draft.section]: section }, scenarios: [draft] });

// черновик с ответом модели проходит штатный загрузчик и прогон и показывает то, ради чего предложен
function problemOf(ir    , draft      , section      , goals          , refused         , search        )                     {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-suggest-'));
  try {
    const path = join(dir, 'draft.scenarios.yaml');
    writeFileSync(path, draftFile(draft, section));
    const inner = reportFor('coverage', true), files = loadScenarioSet(inner, [path], ir), bad = inner.diagnostics.find(d => d.severity === 'error');
    if (bad) return bad.message;
    const ev = scenarioEvidence(ir, files, undefined, search.vectors ? 'vectors' : true);
    if (ev.failed.length) return ev.errors[0]?.message ?? 'сценарий не проходит';
    const shown = search.shown(ev.looks);
    return goals.every(g => shown.has(g)) ? undefined : `прогон черновика не показал ${refused ? 'этот отказ' : 'эти исходы'}`;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function suggest(ir    , files                   , search        , opt                                                    , tz        )              {
  const goals = new Map              (), noSearch         = [], commands = new Set        ();
  for (const c of search.targets) {
    const [type, name] = c.operation.split('.');
    if (opt.command ? c.operation !== opt.command && !(c.kind === 'invariant' && opt.command.startsWith(`${type}.`)) : c.standard) continue;
    if (name ? ir.aggregates[type].commands[name] : c.kind === 'invariant') {
      goals.set(c.key, c.goal);
      for (const n of name ? [name] : Object.keys(ir.aggregates[type].commands)) if (!opt.command || `${type}.${n}` === opt.command) commands.add(`${type}.${n}`);
    } else noSearch.push(c.goal);   // представление и чтение по id: explore ищет по командам
  }
                                                 
  const best = new Map               ();
  const cost = (x       )                      => [x.c.sequence.length, x.c.changed.length, x.c.sc.id, JSON.stringify([x.c.sequence, x.c.changed.map(d => d.to)], (_, v) => (typeof v === 'bigint' ? String(v) : v))];
  const cheaper = (a       , b       ) => { const x = cost(a), y = cost(b); for (const i of x.keys()) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
  // исходы, которые показала последовательность; нарушение гарантии, «не решено» и пропуск — не пример
  const shows = (c           , sequence = c.sequence) => {
    const { value: r, looks } = observed(ir, () => runSequence(ir, c.sc, c.point, sequence), search.vectors);
    if (r.guarantee || r.skipped || !r.steps) return;
    return { r, shown: search.shown(looks) };
  };
  let tried = 0;
  const seek = (pairs         ) => { for (const command of [...commands].sort()) {
    // второй проход — только для команд, у которых что-то не найдено
    const open = pairs ? [...goals].filter(([k, g]) => g.address.startsWith(`${command}.`) && ![...best.values()].some(x => x.goals.includes(k))) : undefined;
    if (open && !open.length) continue;
    tried += explore(ir, structuredClone(files), { seed: opt.seed, budget: opt.budget, depth: 3, command, ...(pairs && { pairs: true          }), observe: c => {
      const s = shows(c), hit = s ? [...goals.keys()].filter(g => s.shown.has(g)) : [];
      if (!hit.length || open && !open.some(([k]) => hit.includes(k))) return;
      const key = hit.join('\n'), x = { c, goals: hit }, was = best.get(key);
      if (!was || cheaper(x, was)) best.set(key, x);
    } }, tz).tried;
  } };
  seek(false); seek(true);
  const left = new Set(goals.keys()), suggestions               = [];
  const fresh = (x       ) => x.goals.filter(g => left.has(g)).length;
  for (;;) {
    let pick                   ;
    for (const x of best.values()) if (fresh(x) && (!pick || fresh(x) > fresh(pick) || (fresh(x) === fresh(pick) && cheaper(x, pick)))) pick = x;
    if (!pick) break;
    const { c } = pick, want = pick.goals.filter(g => left.has(g)), keeps = (seq                       ) => { const s = shows(c, seq); return !!s && want.every(g => s.shown.has(g)); };
    const min = minimize(c.sequence, c.changed, keeps), { r } = shows(c, min.sequence) ;
    want.forEach(g => left.delete(g));
    const last = r.steps .at(-1) , at = min.sequence.at(-1) , type = Object.keys(ir.aggregates).find(t => ir.aggregates[t].commands[at.command]) ;
    const command = `${type}.${at.command}`, text = draftOf(ir, c.raw                    , c.sc, min.sequence, { guarantee: { kind: 'mutant', id: '', text: '' }, outcome: r.outcome }, suggestions.length + 1, c.target, c.flowStep);
    const [body] = parse(text)          ;
    body.id = `${c.sc.id}~suggest-${suggestions.length + 1}`;
    const expected = answer(ir, type, last, at.on ?? c.target), filled = structuredClone(body);
    if (filled.steps) (filled.steps          ).forEach((st, i) => { if (st.then && !Object.keys(st.then).length) st.then = answer(ir, Object.keys(ir.aggregates).find(t => ir.aggregates[t].commands[min.sequence[i].command]) , r.steps [i], min.sequence[i].on ?? c.target); });
    else filled.then = expected;
    const section = files.map(f => (f       ).sections?.[c.sc.section]).find(Boolean) ?? { title: c.sc.section };
    const problem = problemOf(ir, filled, section, want, !!last.error, search), list = want.map(g => goals.get(g) );
    const stopped = last.error ? list.find(g => !g.path && !g.decides && g.outcome === 'false' && !g.address.includes('.@branch.'))?.address : undefined;
    const draft = [`# черновик coverage --suggest: ${list.map(g => goalText(g)).join('; ')}`,
      `# ответ текущей модели (не требование): ${JSON.stringify(expected)}`, '# решение — человека: верно ли это поведение; then и название — по решению', stringify([body], { lineWidth: 0 })].join('\n');
    const one             = { scenario: c.sc.id, ...(c.flowStep ? { flowStep: c.flowStep } : {}), input: inputLines(ir, { command, sequence: min.sequence, changed: min.changed }, tz), outcome: r.outcome,
      shows: list, ...(stopped ? { stopped } : {}), expected, verified: !problem, ...(problem ? { problem } : {}), draft };
    suggestions.push(one); filledOf.set(one, draftFile(filled, section));
  }
  return { tried, seed: opt.seed, budget: opt.budget, suggestions, notFound: [...left].map(g => goals.get(g) ), noSearch };
}

export function suggestText(x             )           {
  const goal = (g      ) => goalText(g, true);
  return [`Предложения: ${x.suggestions.length}; опробовано вариантов: ${x.tried} (--seed ${x.seed} --budget ${x.budget})`,
    ...x.suggestions.flatMap((s, i) => ['', `${i + 1}. от ${s.scenario}${s.flowStep ? `, шаг ${s.flowStep}` : ''}`, ...s.input.map(l => `   ${l}`), `   модель: ${s.outcome.join(' → ')}${s.stopped ? ` — на ${s.stopped}` : ''}`,
      ...s.shows.map(g => `   покажет ${goal(g)}`), ...(s.kills?.length ? [`   обнаружит изменения модели: ${s.kills.join(', ')}`] : []),
      ...(s.http ? [`   через сервер: ${s.http.status === 'passed' ? 'как в модели' : `${s.http.status}${s.http.reason ? ` — ${s.http.reason}` : ''}`}`] : []), ...(s.problem ? [`   черновик не подтверждён: ${s.problem}`] : [])]),
    ...(x.pairs ? ['', `Пар не хватало: ${x.pairs.missing}; с этими черновиками появится ${x.pairs.closed}`] : []),
    ...(x.mutations ? ['', `Изменения команд, которых прежние сценарии не замечают: ${x.mutations.survived}; новые обнаружат ${x.mutations.detected}`, ...x.mutations.left.map(id => `  - останется ${id}`)] : []),
    ...(x.notFound.length ? ['', `Перебор закончен, пример не найден: ${x.notFound.length} (это не значит, что исход недостижим)`, ...x.notFound.map(g => `  - ${goal(g)}`)] : []),
    ...(x.noSearch.length ? ['', `Поиска нет (представления и чтение по id): ${x.noSearch.length}`, ...x.noSearch.map(g => `  - ${goal(g)}`)] : [])];
}

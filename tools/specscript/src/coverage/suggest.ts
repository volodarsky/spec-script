// coverage --suggest (B2 плана после 1.41): какие сценарии показали бы недостающие исходы условий. Кандидаты — те же, что у
// explore (соседние входы, роли, границы, связи, короткие цепочки от готовых сценариев); один прогон кандидата под
// наблюдателем условий сразу говорит, что он показал. Отказ другого правила с тем же кодом нужного исхода не даёт.
// Из найденного — наименьший набор: каждый следующий сценарий добавляет больше всего новых исходов.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import type { Dict, IR } from '../lib.ts';

import { loadScenarioSet, scenarioEvidence, type LoadedScenarios } from '../check.ts';
import { reportFor } from '../diagnostics.ts';
import { answer } from '../explore-confirm.ts';
import { exampleReads } from '../explore-reads.ts';
import { draftOf, explore, inputLines, minimize, runSequence, type Candidate } from '../explore.ts';
import { observed, type ConditionCoverage, type Look } from './conditions.ts';
import { decisive, type McdcReport } from './mcdc.ts';

export type Goal = { address: string; path: string; written: string; outcome: 'true' | 'false'; decides?: true };   // decides — часть такова и решает итог (--mcdc)
export type Suggestion = {
  scenario: string; flowStep?: number;   // исходный пример
  input: string[]; outcome: string[];    // чем отличается и что ответила модель
  shows: Goal[]; stopped?: string;       // новые исходы; адрес проверки, на которой остановилось
  expected: Dict; verified: boolean; problem?: string;   // expected — ответ текущей модели, а не требование
  kills?: string[];                                       // --mutations: выжившие изменения модели, которые этот сценарий обнаружит
  http?: { status: string; reason?: string; repeat?: string };             // --http: итог черновика через сервер
  draft: string;
};
// черновики с ответом модели вместо ожиданий: их можно загрузить и прогнать; в JSON не входят
export const filledOf = new WeakMap<Suggestion, string>();
export type Suggestions = { tried: number; seed: number; budget: number; suggestions: Suggestion[]; notFound: Goal[]; noSearch: Goal[];
  pairs?: { missing: number; closed: number };   // --mcdc: сколько пар не хватало и сколько появится с черновиками
  mutations?: { survived: number; detected: number; left: string[] } };   // --mutations: чего не замечают прежние сценарии, сколько из этого обнаружат новые, что останется

const goalKey = (site: string, path: string, outcome: string) => [site, path, outcome].join('|');
const goalText = (g: Goal, written = false) => `${g.address}${g.path ? ` часть ${g.path}` : ''}${written ? `: ${g.written.replace(/\s+/g, ' ')}` : ''} — ${g.outcome === 'true' ? 'истинно' : 'ложно'}${g.decides ? ' и решает итог' : ''}`;
// что ищем и как узнать это в наблюдениях одного прогона
export type Search = { vectors: boolean; targets: { key: string; goal: Goal; operation: string; kind: string; standard?: boolean }[]; shown: (looks: Look[]) => Set<string> };
export const outcomes = (coverage: ConditionCoverage[]): Search => ({ vectors: false, shown: looks => new Set(looks.map(l => goalKey(l.site, l.path, l.outcome))),
  targets: coverage.flatMap(c => c.missing.map(o => ({ key: goalKey(c.site, c.path, o), goal: { address: c.address, path: c.path, written: c.written, outcome: o }, operation: c.operation, kind: c.kind, standard: c.standard }))) });
/** Недостающие половины пар: часть истинна (или ложна) и решает итог, а такого прогона среди сценариев нет. */
export const halves = (ir: IR, r: McdcReport): Search => ({ vectors: true, shown: looks => decisive(ir, looks),
  targets: r.influences.filter(i => i.status === 'missing').flatMap(i => (['true', 'false'] as const).filter(o => !i.decisive!.includes(o)).map(o => (
    { key: goalKey(i.site, i.paths[0], `${o}!`), goal: { address: i.address, path: i.paths[0], written: i.written, outcome: o, decides: true as const }, operation: i.operation, kind: i.kind }))) });

const draftFile = (draft: Dict, section: Dict) => stringify({ title: 'Черновик', sections: { [draft.section]: section }, scenarios: [draft] });

// черновик с ответом модели проходит штатный загрузчик и прогон и показывает то, ради чего предложен
function problemOf(ir: IR, draft: Dict, section: Dict, goals: string[], refused: boolean, search: Search): string | undefined {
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

export function suggest(ir: IR, files: LoadedScenarios[], search: Search, opt: { seed: number; budget: number; command?: string }, tz: string): Suggestions {
  const goals = new Map<string, Goal>(), noSearch: Goal[] = [], reading = new Map<string, Map<string, Goal>>(), commands = new Set<string>();
  for (const c of search.targets) {
    const [type, name] = c.operation.split('.');
    const target = c.kind === 'readGuard' ? `${c.operation}.@readGuard` : c.operation;
    if (opt.command ? target !== opt.command && !(c.kind === 'invariant' && opt.command.startsWith(`${type}.`)) : c.standard) continue;
    if (name ? ir.aggregates[type].commands[name] : c.kind === 'invariant') {
      goals.set(c.key, c.goal);
      for (const n of name ? [name] : Object.keys(ir.aggregates[type].commands)) if (!opt.command || `${type}.${n}` === opt.command) commands.add(`${type}.${n}`);
    } else (reading.get(target) ?? reading.set(target, new Map()).get(target)!).set(c.key, c.goal);   // представление и чтение по id: explore ищет по командам
  }
  type Found = { c: Candidate; goals: string[] };
  const best = new Map<string, Found>();
  const cost = (x: Found): (number | string)[] => [x.c.sequence.length, x.c.changed.length, x.c.sc.id, JSON.stringify([x.c.sequence, x.c.changed.map(d => d.to)], (_, v) => (typeof v === 'bigint' ? String(v) : v))];
  const cheaper = (a: Found, b: Found) => { const x = cost(a), y = cost(b); for (const i of x.keys()) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
  // исходы, которые показала последовательность; нарушение гарантии, «не решено» и пропуск — не пример
  const shows = (c: Candidate, sequence = c.sequence) => {
    const { value: r, looks } = observed(ir, () => runSequence(ir, c.sc, c.point, sequence), search.vectors);
    if (r.guarantee || r.skipped || !r.steps) return;
    return { r, shown: search.shown(looks) };
  };
  let tried = 0;
  const seek = (pairs: boolean) => { for (const command of [...commands].sort()) {
    // второй проход — только для команд, у которых что-то не найдено
    const open = pairs ? [...goals].filter(([k, g]) => g.address.startsWith(`${command}.`) && ![...best.values()].some(x => x.goals.includes(k))) : undefined;
    if (open && !open.length) continue;
    tried += explore(ir, structuredClone(files), { seed: opt.seed, budget: opt.budget, depth: 3, command, ...(pairs && { pairs: true as const }), observe: c => {
      const s = shows(c), hit = s ? [...goals.keys()].filter(g => s.shown.has(g)) : [];
      if (!hit.length || open && !open.some(([k]) => hit.includes(k))) return;
      const key = hit.join('\n'), x = { c, goals: hit }, was = best.get(key);
      if (!was || cheaper(x, was)) best.set(key, x);
    } }, tz).tried;
  } };
  seek(false); seek(true);
  const left = new Set(goals.keys()), suggestions: Suggestion[] = [];
  const fresh = (x: Found) => x.goals.filter(g => left.has(g)).length;
  for (;;) {
    let pick: Found | undefined;
    for (const x of best.values()) if (fresh(x) && (!pick || fresh(x) > fresh(pick) || (fresh(x) === fresh(pick) && cheaper(x, pick)))) pick = x;
    if (!pick) break;
    const { c } = pick, want = pick.goals.filter(g => left.has(g)), keeps = (seq: Candidate['sequence']) => { const s = shows(c, seq); return !!s && want.every(g => s.shown.has(g)); };
    const min = minimize(c.sequence, c.changed, keeps), { r } = shows(c, min.sequence)!;
    want.forEach(g => left.delete(g));
    const last = r.steps!.at(-1)!, at = min.sequence.at(-1)!, type = Object.keys(ir.aggregates).find(t => ir.aggregates[t].commands[at.command])!;
    const command = `${type}.${at.command}`, text = draftOf(ir, c.raw as Dict | undefined, c.sc, min.sequence, { guarantee: { kind: 'mutant', id: '', text: '' }, outcome: r.outcome }, suggestions.length + 1, c.target, c.flowStep);
    const [body] = parse(text) as Dict[];
    body.id = `${c.sc.id}~suggest-${suggestions.length + 1}`;
    const expected = answer(ir, type, last, at.on ?? c.target), filled = structuredClone(body);
    if (filled.steps) (filled.steps as Dict[]).forEach((st, i) => { if (st.then && !Object.keys(st.then).length) st.then = answer(ir, Object.keys(ir.aggregates).find(t => ir.aggregates[t].commands[min.sequence[i].command])!, r.steps![i], min.sequence[i].on ?? c.target); });
    else filled.then = expected;
    const section = files.map(f => (f as any).sections?.[c.sc.section]).find(Boolean) ?? { title: c.sc.section };
    const problem = problemOf(ir, filled, section, want, !!last.error, search), list = want.map(g => goals.get(g)!);
    const stopped = last.error ? list.find(g => !g.path && !g.decides && g.outcome === 'false' && !g.address.includes('.@branch.'))?.address : undefined;
    const draft = [`# черновик coverage --suggest: ${list.map(g => goalText(g)).join('; ')}`,
      `# ответ текущей модели (не требование): ${JSON.stringify(expected)}`, '# решение — человека: верно ли это поведение; then и название — по решению', stringify([body], { lineWidth: 0 })].join('\n');
    const one: Suggestion = { scenario: c.sc.id, ...(c.flowStep ? { flowStep: c.flowStep } : {}), input: inputLines(ir, { command, sequence: min.sequence, changed: min.changed }, tz), outcome: r.outcome,
      shows: list, ...(stopped ? { stopped } : {}), expected, verified: !problem, ...(problem ? { problem } : {}), draft };
    suggestions.push(one); filledOf.set(one, draftFile(filled, section));
  }
  // представления и чтение по id — от своих сценариев; нет ни одного — начать не с чего
  const notFound = [...left].map(g => goals.get(g)!);
  for (const [target, own] of [...reading].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [type, name] = target.split('.'), copy = structuredClone(files);
    const found = exampleReads(ir, name === '@readGuard' ? { type } : { type, view: name }, copy, new Set(own.keys()), opt.budget, run => { const { value, looks } = observed(ir, run, search.vectors); return { value, shown: search.shown(looks) }; });
    tried += found.tried;
    const open = new Set(own.keys());
    for (const x of found.examples) {
      const want = x.goals.filter(g => open.has(g)), list = want.map(g => own.get(g)!), body = x.body(`${x.scenario}~suggest-${suggestions.length + 1}`), section = files.map(f => (f as any).sections?.[x.section]).find(Boolean) ?? { title: x.section };
      want.forEach(g => open.delete(g));
      const problem = problemOf(ir, body, section, want, x.refused, search), expected = body.then as Dict;
      const stopped = x.refused ? list.find(g => !g.path && !g.decides && g.outcome === 'false')?.address : undefined;
      const one: Suggestion = { scenario: x.scenario, input: [`отличия от сценария: ${x.edits.join('; ')}`, `запрос: ${x.request}`], outcome: [x.model], shows: list, ...(stopped ? { stopped } : {}), expected, verified: !problem, ...(problem ? { problem } : {}),
        draft: [`# черновик coverage --suggest: ${list.map(g => goalText(g)).join('; ')}`, `# ответ текущей модели (не требование): ${JSON.stringify(expected)}`, '# решение — человека: верно ли это поведение; then и название — по решению', stringify([{ ...body, then: {} }], { lineWidth: 0 })].join('\n') };
      suggestions.push(one); filledOf.set(one, draftFile(body, section));
    }
    (found.scenarios ? notFound : noSearch).push(...[...open].map(g => own.get(g)!));
  }
  return { tried, seed: opt.seed, budget: opt.budget, suggestions, notFound, noSearch };
}

export function suggestText(x: Suggestions): string[] {
  const goal = (g: Goal) => goalText(g, true);
  return [`Предложения: ${x.suggestions.length}; опробовано вариантов: ${x.tried} (--seed ${x.seed} --budget ${x.budget})`,
    ...x.suggestions.flatMap((s, i) => ['', `${i + 1}. от ${s.scenario}${s.flowStep ? `, шаг ${s.flowStep}` : ''}`, ...s.input.map(l => `   ${l}`), `   модель: ${s.outcome.join(' → ')}${s.stopped ? ` — на ${s.stopped}` : ''}`,
      ...s.shows.map(g => `   покажет ${goal(g)}`), ...(s.kills?.length ? [`   обнаружит изменения модели: ${s.kills.join(', ')}`] : []),
      ...(s.http ? [`   через сервер: ${s.http.status === 'passed' ? 'как в модели' : `${s.http.status}${s.http.reason ? ` — ${s.http.reason}` : ''}`}`] : []), ...(s.problem ? [`   черновик не подтверждён: ${s.problem}`] : [])]),
    ...(x.pairs ? ['', `Пар не хватало: ${x.pairs.missing}; с этими черновиками появится ${x.pairs.closed}`] : []),
    ...(x.mutations ? ['', `Изменения команд, которых прежние сценарии не замечают: ${x.mutations.survived}; новые обнаружат ${x.mutations.detected}`, ...x.mutations.left.map(id => `  - останется ${id}`)] : []),
    ...(x.notFound.length ? ['', `Перебор закончен, пример не найден: ${x.notFound.length} (это не значит, что исход недостижим)`, ...x.notFound.map(g => `  - ${goal(g)}`)] : []),
    ...(x.noSearch.length ? ['', `Начать поиск не с чего — у запроса или чтения нет ни одного сценария: ${x.noSearch.length}`, ...x.noSearch.map(g => `  - ${goal(g)}`)] : [])];
}

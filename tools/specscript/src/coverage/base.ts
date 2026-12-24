// coverage --base <ревизия>: какие пробелы появились с этой ревизии (план после 1.23, этап C; для CI). База — снимок модели и
// сценарии из Git, посчитанные теми же инструментами; профиль — текущий (как в diff). Код из Git не исполняется.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { baseScenarios, baseSnapshot } from '../plan-diff.ts';
import { loadScenarioSet, scenarioEvidence, type LoadedScenarios, type ScenarioEvidence } from '../check.ts';
import type { IR } from '../lib.ts';
import { conditionCoverage, type ConditionCoverage } from './conditions.ts';
import { reportFor } from '../diagnostics.ts';
import { analyzeModel } from '../analyze-model.ts';
import { coverageReport, missingKey, missingText, type AggregateCoverage, type Missing } from './report.ts';
import { processesOf, SIGNALS, SIGNAL_TEXT, type Process, type Signal } from './process.ts';

// lost — в базе пример был; иначе в базе не было самого варианта, проверки или процесса
export type NewGap = { lost: boolean } & (Missing | { kind: 'process'; operation: string; signal: Signal; location?: Process['location'] });
type Covered = { aggregates: AggregateCoverage[]; processes: Process[]; shown: Set<string> };

const signalKey = (p: Process, s: Signal) => ['process', p.operation, s].join('|');

// модель и сценарии ревизии, прогнанные текущими инструментами
function atBase<X>(base: string, conditions: boolean, use: (ir: IR, files: LoadedScenarios[], ev: ScenarioEvidence) => X): { commit: string; was: X } {
  const { commit, ir } = baseSnapshot(base), dir = mkdtempSync(join(tmpdir(), 'specscript-base-'));
  try {
    const paths = baseScenarios(commit).map(f => { const p = join(dir, basename(f.path)); writeFileSync(p, f.text); return p; });
    const inner = reportFor('coverage', true), files = paths.length ? loadScenarioSet(inner, paths, ir) : [];
    const bad = inner.diagnostics.find(d => d.severity === 'error');
    if (bad) throw new Error(`сценарии ${base} не читаются: ${bad.message}`);
    // у снимка нет исходника модели: места пусты, но ячейки считаются
    const ev = scenarioEvidence(ir, files, { aggregates: new Map(), commands: new Map(), views: new Map(), notifications: new Map() }, conditions);
    if (ev.failed.length) throw new Error(`сценарии ${base} не проходят на своей модели с текущими инструментами (${ev.failed.slice(0, 3).join(', ')}): базы для сравнения нет`);
    return { commit, was: use(ir, files, ev) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function newGaps(base: string, now: Omit<Covered, 'shown'>, only?: string): { base: string; commit: string; gaps: NewGap[] } {
  const { commit, was } = atBase(base, false, (ir, files, ev): Covered => {
    const shown = new Set<string>();
    return { aggregates: only && !ir.aggregates[only] ? [] : coverageReport(ir, ev, files, analyzeModel(ir), only, shown), processes: processesOf(ir, ev.acts, only), shown };
  });
  const old = new Set([...was.aggregates.flatMap(a => a.missing.map(missingKey)), ...was.processes.flatMap(p => SIGNALS.filter(s => p.examples[s] === null).map(s => signalKey(p, s)))]);
  const had = new Set([...was.shown, ...was.processes.flatMap(p => SIGNALS.filter(s => p.examples[s]).map(s => signalKey(p, s)))]);
  const gaps: NewGap[] = [
    ...now.aggregates.flatMap(a => a.missing).filter(m => !old.has(missingKey(m))).map(m => ({ lost: had.has(missingKey(m)), ...m })),
    ...now.processes.flatMap(p => SIGNALS.filter(s => p.examples[s] === null && !old.has(signalKey(p, s))).map(signal =>
      ({ lost: had.has(signalKey(p, signal)), kind: 'process' as const, operation: p.operation, signal, ...(p.location ? { location: p.location } : {}) })))];
  return { base, commit, gaps };
}

export function newGapsText(x: ReturnType<typeof newGaps>): string[] {
  const at = `${x.base} (${x.commit.slice(0, 7)})`;
  if (!x.gaps.length) return [`Новых пробелов относительно ${at} нет`];
  return [`Новые пробелы относительно ${at}: ${x.gaps.length}`, ...x.gaps.flatMap(g => {
    const why = g.lost ? 'в базе пример был' : 'в базе этого не было';
    return g.kind === 'process' ? [`  - процесс ${g.operation}: ${SIGNAL_TEXT[g.signal]} — нет примера; ${why}`] : missingText(g, why);
  })];
}

// Исходы условий относительно ревизии. Условие узнаётся по адресу и записи; переехавшее (адрес другой, запись в той же
// операции та же) — не новый пробел: moved — его прежний адрес.
export type ConditionGap = { kind: 'condition'; address: string; path: string; operation: string; written: string; outcome: 'true' | 'false'; lost: boolean; moved?: string };
export function newConditionGaps(base: string, now: ConditionCoverage[], by: { operation?: string; role?: string }): { base: string; commit: string; gaps: ConditionGap[] } {
  const { commit, was } = atBase(base, true, (ir, _files, ev) => conditionCoverage(ir, ev.looks, by));
  const place = (c: ConditionCoverage) => [c.address, c.path, c.written].join('|'), text = (c: ConditionCoverage) => [c.operation, c.kind, c.path, c.written].join('|');
  const at = new Map(was.map(c => [place(c), c])), byText = new Map(was.map(c => [text(c), c]));
  const gaps = now.flatMap(c => {
    const same = at.get(place(c)), old = same ?? byText.get(text(c));
    return c.missing.filter(o => !old?.missing.includes(o)).map(outcome => ({ kind: 'condition' as const, address: c.address, path: c.path, operation: c.operation, written: c.written, outcome,
      lost: !!old, ...(old && !same ? { moved: old.address } : {}) }));
  });
  return { base, commit, gaps };
}
export function conditionGapsText(x: ReturnType<typeof newConditionGaps>): string[] {
  const at = `${x.base} (${x.commit.slice(0, 7)})`;
  if (!x.gaps.length) return [`Новых непоказанных исходов относительно ${at} нет`];
  return [`Новые непоказанные исходы относительно ${at}: ${x.gaps.length}`, ...x.gaps.map(g =>
    `  - ${g.address}${g.path ? ` часть ${g.path}` : ''}: ${g.written.replace(/\s+/g, ' ')} — не было ${g.outcome === 'true' ? 'истинно' : 'ложно'}; ${g.lost ? `в базе пример был${g.moved ? ` (адрес был ${g.moved})` : ''}` : 'в базе этого условия не было'}`)];
}

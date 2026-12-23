// coverage --base <ревизия>: какие пробелы появились с этой ревизии (план после 1.23, этап C; для CI). База — снимок модели и
// сценарии из Git, посчитанные теми же инструментами; профиль — текущий (как в diff). Код из Git не исполняется.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { baseScenarios, baseSnapshot } from '../plan-diff.ts';
import { loadScenarioSet, scenarioEvidence } from '../check.ts';
import { reportFor } from '../diagnostics.ts';
import { analyzeModel } from '../analyze-model.ts';
import { coverageReport, missingKey, missingText, type AggregateCoverage, type Missing } from './report.ts';
import { processesOf, SIGNALS, SIGNAL_TEXT, type Process, type Signal } from './process.ts';

// lost — в базе пример был; иначе в базе не было самого варианта, проверки или процесса
export type NewGap = { lost: boolean } & (Missing | { kind: 'process'; operation: string; signal: Signal; location?: Process['location'] });
type Covered = { aggregates: AggregateCoverage[]; processes: Process[]; shown: Set<string> };

const signalKey = (p: Process, s: Signal) => ['process', p.operation, s].join('|');

export function newGaps(base: string, now: Omit<Covered, 'shown'>, only?: string): { base: string; commit: string; gaps: NewGap[] } {
  const { commit, ir } = baseSnapshot(base), dir = mkdtempSync(join(tmpdir(), 'specscript-base-'));
  let was: Covered;
  try {
    const paths = baseScenarios(commit).map(f => { const p = join(dir, basename(f.path)); writeFileSync(p, f.text); return p; });
    const inner = reportFor('coverage', true), files = paths.length ? loadScenarioSet(inner, paths, ir) : [];
    const bad = inner.diagnostics.find(d => d.severity === 'error');
    if (bad) throw new Error(`сценарии ${base} не читаются: ${bad.message}`);
    // у снимка нет исходника модели: места пусты, но ячейки считаются
    const ev = scenarioEvidence(ir, files, { aggregates: new Map(), commands: new Map(), views: new Map(), notifications: new Map() });
    if (ev.failed.length) throw new Error(`сценарии ${base} не проходят на своей модели с текущими инструментами (${ev.failed.slice(0, 3).join(', ')}): базы для сравнения нет`);
    const shown = new Set<string>();
    was = { aggregates: only && !ir.aggregates[only] ? [] : coverageReport(ir, ev, files, analyzeModel(ir), only, shown), processes: processesOf(ir, ev.acts, only), shown };
  } finally { rmSync(dir, { recursive: true, force: true }); }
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

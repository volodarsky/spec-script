// coverage --base <ревизия>: какие пробелы появились с этой ревизии (план после 1.23, этап C; для CI). База — снимок модели и
// сценарии из Git, посчитанные теми же инструментами; профиль — текущий (как в diff). Код из Git не исполняется.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { baseScenarios, baseSnapshot } from '../plan-diff.js';
import { loadScenarioSet, scenarioEvidence,                                             } from '../check.js';
                                    
import { conditionCoverage,                        } from './conditions.js';
import { reportFor } from '../diagnostics.js';
import { analyzeModel } from '../analyze-model.js';
import { coverageReport, missingKey, missingText,                                      } from './report.js';
import { processesOf, SIGNALS, SIGNAL_TEXT,                           } from './process.js';

// lost — в базе пример был; иначе в базе не было самого варианта, проверки или процесса
                                                                                                                                            
                                                                                             

const signalKey = (p         , s        ) => ['process', p.operation, s].join('|');

// модель и сценарии ревизии, прогнанные текущими инструментами
function atBase   (base        , conditions         , use                                                               )                             {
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

export function newGaps(base        , now                        , only         )                                                   {
  const { commit, was } = atBase(base, false, (ir, files, ev)          => {
    const shown = new Set        ();
    return { aggregates: only && !ir.aggregates[only] ? [] : coverageReport(ir, ev, files, analyzeModel(ir), only, shown), processes: processesOf(ir, ev.acts, only), shown };
  });
  const old = new Set([...was.aggregates.flatMap(a => a.missing.map(missingKey)), ...was.processes.flatMap(p => SIGNALS.filter(s => p.examples[s] === null).map(s => signalKey(p, s)))]);
  const had = new Set([...was.shown, ...was.processes.flatMap(p => SIGNALS.filter(s => p.examples[s]).map(s => signalKey(p, s)))]);
  const gaps           = [
    ...now.aggregates.flatMap(a => a.missing).filter(m => !old.has(missingKey(m))).map(m => ({ lost: had.has(missingKey(m)), ...m })),
    ...now.processes.flatMap(p => SIGNALS.filter(s => p.examples[s] === null && !old.has(signalKey(p, s))).map(signal =>
      ({ lost: had.has(signalKey(p, signal)), kind: 'process'         , operation: p.operation, signal, ...(p.location ? { location: p.location } : {}) })))];
  return { base, commit, gaps };
}

export function newGapsText(x                            )           {
  const at = `${x.base} (${x.commit.slice(0, 7)})`;
  if (!x.gaps.length) return [`Новых пробелов относительно ${at} нет`];
  return [`Новые пробелы относительно ${at}: ${x.gaps.length}`, ...x.gaps.flatMap(g => {
    const why = g.lost ? 'в базе пример был' : 'в базе этого не было';
    return g.kind === 'process' ? [`  - процесс ${g.operation}: ${SIGNAL_TEXT[g.signal]} — нет примера; ${why}`] : missingText(g, why);
  })];
}

// Исходы условий относительно ревизии. Условие узнаётся по адресу и записи; переехавшее (адрес другой, запись в той же
// операции та же) — не новый пробел: moved — его прежний адрес.
                                                                                                                                                                              
export function newConditionGaps(base        , now                     , by                                       )                                                         {
  const { commit, was } = atBase(base, true, (ir, _files, ev) => conditionCoverage(ir, ev.looks, by));
  const place = (c                   ) => [c.address, c.path, c.written].join('|'), text = (c                   ) => [c.operation, c.kind, c.path, c.written].join('|');
  const at = new Map(was.map(c => [place(c), c])), byText = new Map(was.map(c => [text(c), c]));
  const gaps = now.flatMap(c => {
    const same = at.get(place(c)), old = same ?? byText.get(text(c));
    return c.missing.filter(o => !old?.missing.includes(o)).map(outcome => ({ kind: 'condition'         , address: c.address, path: c.path, operation: c.operation, written: c.written, outcome,
      lost: !!old, ...(old && !same ? { moved: old.address } : {}) }));
  });
  return { base, commit, gaps };
}
export function conditionGapsText(x                                     )           {
  const at = `${x.base} (${x.commit.slice(0, 7)})`;
  if (!x.gaps.length) return [`Новых непоказанных исходов относительно ${at} нет`];
  return [`Новые непоказанные исходы относительно ${at}: ${x.gaps.length}`, ...x.gaps.map(g =>
    `  - ${g.address}${g.path ? ` часть ${g.path}` : ''}: ${g.written.replace(/\s+/g, ' ')} — не было ${g.outcome === 'true' ? 'истинно' : 'ложно'}; ${g.lost ? `в базе пример был${g.moved ? ` (адрес был ${g.moved})` : ''}` : 'в базе этого условия не было'}`)];
}

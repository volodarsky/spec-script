// specscript coverage [--aggregate Агрегат] [--json] — каких примеров нет в сценариях (coverage/report.ts).
// Отсутствие примера — не ошибка: код выхода 0. Обязательные пробелы по-прежнему останавливает check --strict.
import { compileModel } from './compile-model.ts';
import { reportFor } from './diagnostics.ts';
import { loadScenarioSet, scenarioEvidence } from './check.ts';
import { parseIR } from './lib.ts';
import { analyzeModel } from './analyze-model.ts';
import { coverageReport, coverageText, type Share } from './coverage/report.ts';

const args = process.argv.slice(2).filter(a => a !== '--json');
const report = reportFor('coverage', process.argv.includes('--json'));

async function main() {
  const only = args[0] === '--aggregate' ? args[1] : undefined;
  if (args.length && (args.length !== 2 || !only || only.startsWith('-'))) return report.error('specscript coverage [--aggregate <Агрегат>] [--json]', 'cli', 'cli.option');
  const model = await compileModel(report);
  if (!model) return;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель');
  if (only && !ir.aggregates[only]) return report.error(`нет агрегата ${only} (есть: ${Object.keys(ir.aggregates).join(', ')})`, 'cli', 'cli.option');
  try {
    const files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return;
    const ev = scenarioEvidence(ir, files, model.targets);
    if (ev.failed.length) return report.error(`сценарии не проходят (${ev.failed.slice(0, 3).join(', ')}${ev.failed.length > 3 ? ` и ещё ${ev.failed.length - 3}` : ''}): сначала specscript check`, 'scenario', 'check.execution');
    const aggregates = coverageReport(ir, ev, files, analyzeModel(ir), only);
    const sum = (f: (a: (typeof aggregates)[number]) => Share): Share => aggregates.reduce((s, a) => ({ covered: s.covered + f(a).covered, total: s.total + f(a).total }), { covered: 0, total: 0 });
    const total = { cells: sum(a => a.cells), transitions: sum(a => a.transitions), creation: sum(a => a.creation), keep: sum(a => a.keep),
      passed: sum(a => ({ covered: a.checks.passed, total: a.checks.total })), refused: sum(a => ({ covered: a.checks.refused, total: a.checks.total })), standard: sum(a => a.standard) };
    for (const line of coverageText(aggregates)) report.log(line);
    const s = (x: Share) => `${x.covered}/${x.total}`;
    if (!only) report.log(`\nВсего: ячейки ${s(total.cells)} · переходы ${s(total.transitions)} · создание ${s(total.creation)} · статус сохраняется ${s(total.keep)} · проверки: проход ${s(total.passed)}, отказ ${s(total.refused)} · встроенные команды ${s(total.standard)}`);
    return { total, aggregates };
  } catch (e) { report.error(e, 'scenario', 'check.execution'); }
}
const result = await main();
report.finish(result ? { result } : {});

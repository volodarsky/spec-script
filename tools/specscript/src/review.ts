// Команды ревью работают в памяти: даже при ошибке не подменяют снимок в out/.
import { compileModel } from './compile-model.ts';
import { reportFor } from './diagnostics.ts';
import { brokenGuarantees, checksOf, loadScenarioSet, observationKeys, simulate } from './check.ts';
import { parseIR } from './lib.ts';
import { exampleName, examplesByOperation, explain, explainText, where } from './review-model.ts';
import { impact, relatedCommands } from './impact.ts';
import { baseSnapshot, changedCommands, compareRuns, migrationFiles, planDiff, resultText } from './plan-diff.ts';

const command = process.argv[2] as 'diff' | 'explain' | 'impact' | 'contexts';
const args = process.argv.slice(3);
const report = reportFor(command, args.includes('--json'));
const { log } = report;
const usage = { diff: '--base <ревизия>', explain: 'Агрегат.Команда [--checks]', impact: 'Агрегат.поле' };
const show = (v: unknown) => v === undefined ? '—' : JSON.stringify(v);

async function review() {
  const withChecks = command === 'explain' && args.includes('--checks');   // покрытие проверок команды — прогоном сценариев
  const params = args.filter(a => a !== '--json' && !(withChecks && a === '--checks'));
  if (command === 'contexts') {
    if (params.length) { report.error('specscript contexts [--json]', 'cli', 'cli.option'); return; }
    const result = (await compileModel(report))?.contexts;
    if (result) log(`${result.configured ? 'Межконтекстных зависимостей' : 'Зависимостей между агрегатами (contexts не задан)'}: ${result.edges.length}; нарушений: ${report.summary.errors}`);
    return result;
  }
  const valid = command === 'diff' ? params.length === 2 && params[0] === '--base' && params[1] && !params[1].startsWith('-')
    : params.length === 1 && /^[^.\s-][^.\s]*\.[^.\s]+$/u.test(params[0]);
  if (!valid) {
    report.error(`specscript ${command} ${usage[command]} [--json]`, 'cli', 'cli.option');
    return;
  }
  const model = await compileModel(report);
  if (!model) return;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель');
  const files = loadScenarioSet(report, [], ir);
  if (report.summary.errors) return;
  const examples = examplesByOperation(ir, files);
  if (command === 'explain') {
    const result = explain(ir, params[0], examples, withChecks ? checksOf(ir, files) : undefined);
    if (!report.json) explainText(result, ir).forEach(log);
    return result;
  }
  if (command === 'impact') {
    const result = impact(ir, params[0], examples);
    const via = { reads: 'читает', writes: 'записывает', calls: 'вызывает' };
    log(`Возможное влияние ${result.field} по модели:`);
    for (const edge of result.affected) {
      log(`  ${edge.path.join(' → ')}  [${edge.via.map(v => via[v]).join(', ')}] ${where(edge.location)}`.trimEnd());
      if (edge.scenarios.length) log(`    Сценарии (${edge.scenarios.length}): ${edge.scenarios.map(exampleName).join(', ')}`);
    }
    return result;
  }

  const base = params[1];
  let snapshot;
  try { snapshot = baseSnapshot(base); }
  catch (e) { report.error(e, 'review', 'diff.base'); return; }
  const changes = planDiff(snapshot.ir, ir);
  const migrations = migrationFiles(snapshot.commit);
  const ids = observationKeys(files);   // многошаговый — по наблюдению на шаг
  const now = simulate(ir, files);
  const observations = compareRuns(ids, simulate(snapshot.ir, files), now, brokenGuarantees(now));
  const changed = changedCommands(snapshot.ir, ir, changes);
  for (const [key, list] of examplesByOperation(snapshot.ir, files)) if (!examples.has(key)) examples.set(key, list);
  const commands = relatedCommands(ir, changed, examples, snapshot.ir);
  log(`База: ${base} (${snapshot.commit.slice(0, 10)}), текущая модель из TypeSpec`);
  const titles = { plan: 'План', description: 'Подписи и описания', sample: 'Образцы' };
  for (const category of ['plan', 'description', 'sample'] as const) {
    const group = changes.filter(c => c.category === category);
    log(`${titles[category]}: ${group.length}`);
    for (const c of group) log(`  ${c.path}: ${show(c.before)} → ${show(c.after)}  ${where(c.location)}`);
  }
  log(`Изменённые файлы миграций: ${migrations.join(', ') || 'нет'}`);
  for (const { path, actors, scenarios } of commands) {
    log(`${path.join(' → ')} — роли в двух моделях: ${actors.join(', ')}`);
    log(`  Связанные сценарии (${scenarios.length}): ${scenarios.map(exampleName).join(', ') || '—'}`);
  }
  log(`Симулятор: сравнено ${observations.compared}/${ids.length}, различий: ${observations.changed.length}`);
  const named = (x: { scenario: string; step?: number }) => x.step === undefined ? x.scenario : `${x.scenario} (шаг ${x.step})`;
  for (const c of observations.changed) {
    log(`  ${named(c)}: ${resultText(c.before, c.after)}`);
    for (const g of c.guarantees ?? []) log(`    нарушена гарантия сценария: ${g}`);
  }
  for (const s of observations.skipped) log(`  Не сравнили ${named(s)}: ${s.reason}`);
  return { base, commit: snapshot.commit, changes, commands, migrations, observations };
}

try { report.finish({ result: await review() }); }
catch (e) {
  report.error(e, 'review', `${command}.analysis`);
  report.finish();
}

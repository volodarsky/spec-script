// specscript coverage [--aggregate Агрегат] [--base ревизия] [--find [--drafts файл]] [--json] — каких примеров нет в сценариях (coverage/report.ts).
// Отсутствие примера — не ошибка: код выхода 0. Обязательные пробелы по-прежнему останавливает check --strict.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileModel } from './compile-model.ts';
import { reportFor } from './diagnostics.ts';
import { loadScenarioSet, scenarioEvidence } from './check.ts';
import { parseIR } from './lib.ts';
import { analyzeModel } from './analyze-model.ts';
import { findExample } from './coverage/find.ts';
import { loadProfile } from './rel.ts';
import { processesOf, processText } from './coverage/process.ts';
import { conditionGapsText, newConditionGaps, newGaps, newGapsText } from './coverage/base.ts';
import { suggest, suggestText } from './coverage/suggest.ts';
import { conditionCoverage, conditionsText } from './coverage/conditions.ts';
import { coverageReport, coverageText, type Share } from './coverage/report.ts';

const report = reportFor('coverage', process.argv.includes('--json'));
const args = process.argv.slice(2).filter(a => a !== '--json');
const usage = 'specscript coverage [--aggregate <Агрегат>] [--base <ревизия>] [--find [--drafts <файл.yaml>]] [--json]\n' +
  'specscript coverage --conditions [--operation <Агрегат.Операция>] [--role <роль>] [--missing] [--base <ревизия>] [--json]\n' +
  'specscript coverage --suggest [--command <Агрегат.Команда>] [--seed <n>] [--budget <n>] [--drafts <новый каталог>] [--json]';

// исходы условий — отдельный отчёт: второе вычисление каждого условия по частям
async function conditions(list: string[]) {
  const opts: Record<string, string> = {}, missing = list.includes('--missing'), rest = list.filter(a => a !== '--missing');
  for (let i = 0; i < rest.length; i += 2) opts[rest[i]] = rest[i + 1];
  if (Object.entries(opts).some(([k, v]) => !['--operation', '--role', '--base'].includes(k) || !v || v.startsWith('-')) || Object.keys(opts).length * 2 !== rest.length) return report.error(usage, 'cli', 'cli.option');
  const model = await compileModel(report);
  if (!model) return;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель'), operation = opts['--operation'], role = opts['--role'];
  const [type, name] = (operation ?? '').split('.'), a: any = ir.aggregates[type];
  if (operation && !(a && (!name || a.commands[name] || a.views?.[name]))) return report.error(`нет операции ${operation}: Агрегат.Команда, Агрегат.Представление или Агрегат (чтение и гарантии записи)`, 'cli', 'cli.option');
  if (role && !ir.actors.includes(role)) return report.error(`нет роли ${role} (есть: ${ir.actors.join(', ')})`, 'cli', 'cli.option');
  try {
    const files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return;
    const ev = scenarioEvidence(ir, files, undefined, true);
    if (ev.failed.length) return report.error(`сценарии не проходят (${ev.failed.slice(0, 3).join(', ')}): сначала specscript check`, 'scenario', 'check.execution');
    const now = conditionCoverage(ir, ev.looks, { operation, role });
    const compared = opts['--base'] ? newConditionGaps(opts['--base'], now, { operation, role }) : undefined;
    for (const line of compared ? conditionGapsText(compared) : conditionsText(now, missing, !!operation)) report.log(line);
    return { layer: 'simulator', conditions: missing ? now.filter(c => c.missing.length) : now, ...(compared ? { compared } : {}) };
  } catch (e) { report.error(e, 'scenario', 'check.execution'); }
}

// сценарии, которые показали бы недостающие исходы условий
async function suggestions(rest: string[]) {
  const opts: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) opts[rest[i]] = rest[i + 1];
  const command = opts['--command'], drafts = opts['--drafts'], seed = Number(opts['--seed'] ?? 1), budget = Number(opts['--budget'] ?? 60);
  if (Object.entries(opts).some(([k, v]) => !['--command', '--seed', '--budget', '--drafts'].includes(k) || !v || v.startsWith('-')) || Object.keys(opts).length * 2 !== rest.length
    || !Number.isSafeInteger(seed) || !Number.isSafeInteger(budget) || budget < 1) return report.error(usage, 'cli', 'cli.option');
  if (drafts && existsSync(drafts)) return report.error(`--drafts ${drafts}: уже есть — нужен новый каталог`, 'cli', 'cli.option');
  const model = await compileModel(report);
  if (!model) return;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель'), [type, name] = (command ?? '').split('.');
  if (command && !ir.aggregates[type]?.commands[name]) return report.error(`нет команды ${command}`, 'cli', 'cli.option');
  try {
    const files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return;
    const ev = scenarioEvidence(ir, files, undefined, true);
    if (ev.failed.length) return report.error(`сценарии не проходят (${ev.failed.slice(0, 3).join(', ')}): сначала specscript check`, 'scenario', 'check.execution');
    const found = suggest(ir, files, conditionCoverage(ir, ev.looks), { seed, budget, ...(command ? { command } : {}) }, loadProfile().project?.timezone ?? 'UTC');
    for (const line of suggestText(found)) report.log(line);
    if (drafts && found.suggestions.length) {
      mkdirSync(drafts, { recursive: true });
      for (const [i, s] of found.suggestions.entries()) writeFileSync(join(drafts, `${String(i + 1).padStart(2, '0')}-${s.scenario.replace(/[^\p{L}\p{N}]+/gu, '-')}.yaml`), s.draft);
      report.log(`\nЧерновики: ${drafts} (${found.suggestions.length}) — ожидания пишет человек`);
    }
    return { layer: 'simulator', suggest: found };
  } catch (e) { report.error(e, 'scenario', 'check.execution'); }
}

async function main() {
  if (args.includes('--suggest')) return suggestions(args.filter(a => a !== '--suggest'));
  if (args.includes('--conditions')) return conditions(args.filter(a => a !== '--conditions'));
  const find = args.includes('--find'), rest = args.filter(a => a !== '--find'), opts: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) opts[rest[i]] = rest[i + 1];
  const only = opts['--aggregate'], drafts = opts['--drafts'];
  if (Object.entries(opts).some(([k, v]) => !['--aggregate', '--drafts', '--base'].includes(k) || !v || v.startsWith('-')) || Object.keys(opts).length * 2 !== rest.length || (drafts && !find) || (find && opts['--base'])) return report.error(usage, 'cli', 'cli.option');
  // черновик без ожидания не должен попасть в набор сценариев, а чужой файл — потеряться
  if (drafts && (drafts.endsWith('.scenarios.yaml') || existsSync(drafts))) return report.error(`--drafts ${drafts}: ${existsSync(drafts) ? 'файл уже есть' : 'черновики хранятся отдельно от сценариев — другое имя, не *.scenarios.yaml'}`, 'cli', 'cli.option');
  const model = await compileModel(report);
  if (!model) return;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель');
  if (only && !ir.aggregates[only]) return report.error(`нет агрегата ${only} (есть: ${Object.keys(ir.aggregates).join(', ')})`, 'cli', 'cli.option');
  try {
    const files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return;
    const ev = scenarioEvidence(ir, files, model.targets);
    if (ev.failed.length) return report.error(`сценарии не проходят (${ev.failed.slice(0, 3).join(', ')}${ev.failed.length > 3 ? ` и ещё ${ev.failed.length - 3}` : ''}): сначала specscript check`, 'scenario', 'check.execution');
    const aggregates = coverageReport(ir, ev, files, analyzeModel(ir), only), processes = processesOf(ir, ev.acts, only);
    const compared = opts['--base'] ? newGaps(opts['--base'], { aggregates, processes }, only) : undefined;
    if (find) {
      const tz = loadProfile().project?.timezone ?? 'UTC', texts: string[] = [];
      for (const m of aggregates.flatMap(x => x.missing)) {
        const found = findExample(ir, files, m, texts.length + 1, { seed: 1, budget: 60 }, tz);
        if (found) m.found = found;
        if (found?.draft) texts.push(found.draft);
      }
      if (drafts && texts.length) writeFileSync(drafts, texts.join('\n'));
      if (drafts) report.log(texts.length ? `Черновики: ${drafts} (${texts.length}) — ожидания пишет человек` : 'Черновиков нет');
    }
    const sum = (f: (a: (typeof aggregates)[number]) => Share): Share => aggregates.reduce((s, a) => ({ covered: s.covered + f(a).covered, total: s.total + f(a).total }), { covered: 0, total: 0 });
    const total = { cells: sum(a => a.cells), transitions: sum(a => a.transitions), creation: sum(a => a.creation), keep: sum(a => a.keep),
      passed: sum(a => ({ covered: a.checks.passed, total: a.checks.total })), refused: sum(a => ({ covered: a.checks.refused, total: a.checks.total })), standard: sum(a => a.standard) };
    // с базой — только новое: весь список есть в отчёте без --base и в JSON
    for (const line of compared ? newGapsText(compared) : [...coverageText(aggregates), ...processText(processes)]) report.log(line);
    const s = (x: Share) => `${x.covered}/${x.total}`;
    if (!only) report.log(`\nВсего: ячейки ${s(total.cells)} · переходы ${s(total.transitions)} · создание ${s(total.creation)} · статус сохраняется ${s(total.keep)} · проверки: проход ${s(total.passed)}, отказ ${s(total.refused)} · встроенные команды ${s(total.standard)}`);
    return { total, aggregates, processes, ...(compared ? { compared } : {}) };
  } catch (e) { report.error(e, 'scenario', 'check.execution'); }
}
const result = await main();
report.finish(result ? { result } : {});

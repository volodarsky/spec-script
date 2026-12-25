// specscript coverage [--aggregate Агрегат] [--base ревизия] [--find [--drafts файл]] [--json] — каких примеров нет в сценариях (coverage/report.ts).
// Отсутствие примера — не ошибка: код выхода 0. Обязательные пробелы по-прежнему останавливает check --strict.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileModel } from './compile-model.ts';
import { reportFor } from './diagnostics.ts';
import { loadScenarioSet, scenarioEvidence, type LoadedScenarios } from './check.ts';
import { parseIR, type IR } from './lib.ts';
import { loadExceptions, modelMutations, runModel } from './mutate.ts';
import { analyzeModel } from './analyze-model.ts';
import { findExample } from './coverage/find.ts';
import { loadProfile } from './rel.ts';
import { processesOf, processText } from './coverage/process.ts';
import { conditionGapsText, newConditionGaps, newGaps, newGapsText } from './coverage/base.ts';
import { filledOf, halves, outcomes, suggest, suggestText, type Suggestions } from './coverage/suggest.ts';
import { conditionCoverage, conditionsText, type Seen } from './coverage/conditions.ts';
import { mcdc, mcdcText } from './coverage/mcdc.ts';
import { layerProof, type LayerProof } from './coverage/layers.ts';
import { matrixProblem, type Matrix } from './matrix.ts';
import { mismatch, type RunReport } from './e2e-verdict.ts';
import { candidateOf } from './e2e-candidate.ts';
import { coverageReport, coverageText, type Share } from './coverage/report.ts';

const report = reportFor('coverage', process.argv.includes('--json'));
const args = process.argv.slice(2).filter(a => a !== '--json');
const usage = 'specscript coverage [--aggregate <Агрегат>] [--base <ревизия>] [--find [--drafts <файл.yaml>]] [--json]\n' +
  'specscript coverage --conditions [--operation <Агрегат.Операция>] [--role <роль>] [--missing] [--base <ревизия>] [--json]\n' +
  'specscript coverage --mcdc [--operation <Агрегат.Операция>] [--role <роль>] [--missing] [--matrix <каталог матрицы>] [--json]\n' +
  'specscript coverage --suggest [--mcdc] [--command <Агрегат.Операция>] [--seed <n>] [--budget <n>] [--mutations] [--http] [--drafts <новый каталог>] [--json]';

// исходы условий — отдельный отчёт: второе вычисление каждого условия по частям
async function conditions(list: string[], independent = false) {
  const opts: Record<string, string> = {}, missing = list.includes('--missing'), rest = list.filter(a => a !== '--missing');
  for (let i = 0; i < rest.length; i += 2) opts[rest[i]] = rest[i + 1];
  if (Object.entries(opts).some(([k, v]) => !(independent ? ['--operation', '--role', '--matrix'] : ['--operation', '--role', '--base']).includes(k) || !v || v.startsWith('-')) || Object.keys(opts).length * 2 !== rest.length) return report.error(usage, 'cli', 'cli.option');
  const model = await compileModel(report);
  if (!model) return;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель'), operation = opts['--operation'], role = opts['--role'];
  const [type, name] = (operation ?? '').split('.'), a: any = ir.aggregates[type];
  if (operation && !(a && (!name || a.commands[name] || a.views?.[name]))) return report.error(`нет операции ${operation}: Агрегат.Команда, Агрегат.Представление или Агрегат (чтение и гарантии записи)`, 'cli', 'cli.option');
  if (role && !ir.actors.includes(role)) return report.error(`нет роли ${role} (есть: ${ir.actors.join(', ')})`, 'cli', 'cli.option');
  try {
    const files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return;
    let proof: LayerProof | undefined;
    if (opts['--matrix']) {
      const from = opts['--matrix'];
      let matrix: Matrix | undefined, problem: string | undefined;
      try { matrix = JSON.parse(readFileSync(from.endsWith('.json') ? from : join(from, 'matrix.json'), 'utf8')); problem = matrixProblem(matrix); } catch (e) { problem = (e as Error).message; }
      if (problem) return report.error(`--matrix ${from}: ${problem}`, 'cli', 'cli.option');
      const c = matrix!.candidate, { stale, unsure } = mismatch({ model: c.model, scenariosHash: c.scenarios, tools: c.tools, run: { code: c.code } } as RunReport, candidateOf(ir, files.map(f => f.path)));
      // прежняя модель — прежние условия: её пары к нынешним не относятся
      if (stale) return report.error(`матрица прежняя: ${stale}. Повторите прогоны и e2e --merge`, 'e2e', 'e2e.snapshot');
      if (unsure) report.log(`⚠ ${unsure}`);
      proof = layerProof(matrix!);
    }
    const ev = scenarioEvidence(ir, files, undefined, independent ? 'vectors' : true);
    if (ev.failed.length) return report.error(`сценарии не проходят (${ev.failed.slice(0, 3).join(', ')}): сначала specscript check`, 'scenario', 'check.execution');
    if (independent) {
      const r = mcdc(ir, ev.looks, { operation, role, ...(proof ? { proof } : {}) });
      for (const line of mcdcText(r, missing)) report.log(line);
      return { layer: 'simulator', mcdc: missing ? { ...r, influences: r.influences.filter(i => !i.pair) } : r };
    }
    const now = conditionCoverage(ir, ev.looks, { operation, role });
    const compared = opts['--base'] ? newConditionGaps(opts['--base'], now, { operation, role }) : undefined;
    for (const line of compared ? conditionGapsText(compared) : conditionsText(now, missing, !!operation)) report.log(line);
    return { layer: 'simulator', conditions: missing ? now.filter(c => c.missing.length) : now, ...(compared ? { compared } : {}) };
  } catch (e) { report.error(e, 'scenario', 'check.execution'); }
}

// Чего стоит черновик: какие изменения модели он обнаружит, а прежние сценарии — нет, и что ответит настоящий сервер.
function check(ir: IR, files: LoadedScenarios[], found: Suggestions, mutations: boolean, http: boolean, again: string, command?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-suggest-'));
  try {
    const list = found.suggestions.filter(s => s.verified).map((s, i) => { const path = join(dir, `${i + 1}.scenarios.yaml`); writeFileSync(path, filledOf.get(s)!); return { s, path, loaded: loadScenarioSet(reportFor('coverage', true), [path], ir) }; });
    if (mutations) {
      // все команды поиска, а не только из предложений: иначе незакрытое осталось бы не названным
      const own = modelMutations(ir).filter(m => { const [, type, name] = /^[^:]+:(\w+)\.(\w+)[.#]/.exec(m.id) ?? []; return !!ir.aggregates[type]?.commands[name] && (!command || command === `${type}.${name}`); });
      const exceptions = loadExceptions();
      const left = new Set(runModel(ir, files, own, exceptions).filter(r => r.status === 'survived').map(r => r.id)), ms = own.filter(m => left.has(m.id));
      for (const x of list) x.s.kills = runModel(ir, x.loaded, ms, exceptions).filter(r => r.status === 'killed').map(r => r.id);
      const killed = new Set(list.flatMap(x => x.s.kills ?? []));
      found.mutations = { survived: ms.length, detected: killed.size, left: ms.map(m => m.id).filter(id => !killed.has(id)) };
    }
    if (http && list.length) {
      const here = fileURLToPath(import.meta.url), cli = join(dirname(here), '../bin', `specscript${extname(here)}`);
      const r = spawnSync(process.execPath, [cli, 'e2e', '--http', '--json', ...list.flatMap(x => ['--scenarios', x.path])], { encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'inherit'] });
      let out: any;
      try { out = JSON.parse(r.stdout); } catch { throw new Error(`e2e не дал отчёта (код ${r.status})`); }
      const runs = new Map<string, any>((out.result?.scenarios ?? []).map((x: any) => [x.id, x]));
      if (!runs.size) throw new Error(`--http: ${out.diagnostics?.[0]?.message ?? 'прогон не состоялся'}`);
      for (const x of list) {
        const id = x.loaded[0].scenarios[0]?.id ?? x.loaded[0].flows![0].id, got = runs.get(id), bad = got?.steps?.flatMap((st: any) => st.observations).find((o: any) => o.status === 'failed');
        const reason = bad ? `${bad.expectation}: ожидалось ${JSON.stringify(bad.expected)}, получено ${JSON.stringify(bad.actual)}` : got?.reason ?? got?.steps?.find((st: any) => st.reason)?.reason;
        const status: string = got?.status ?? 'skipped';
        x.s.http = { status, ...(status !== 'passed' && { ...(reason && { reason }), repeat: again }) };   // файл черновика временный: повтор — тем же подбором
        const message = `черновик от ${x.s.scenario}: ${status === 'failed' ? 'сервер отвечает не как модель' : `через сервер не проверен (${status})`}${reason ? ` — ${reason}` : ''}${status === 'passed' ? '' : `; повторить: ${again}`}`;
        if (status === 'failed') report.add({ code: 'e2e.failed', source: 'e2e', severity: 'error', scenario: x.s.scenario, message });
        else if (status === 'error') report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', scenario: x.s.scenario, message });
        else if (status !== 'passed') report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', scenario: x.s.scenario, message });
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// Половина пары — ещё не пара: сценарии и черновики вместе считаются заново
function closedPairs(ir: IR, looks: Seen[], found: Suggestions) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-suggest-'));
  try {
    const more = found.suggestions.filter(s => s.verified).flatMap((s, i) => { const path = join(dir, `${i + 1}.scenarios.yaml`); writeFileSync(path, filledOf.get(s)!); return scenarioEvidence(ir, loadScenarioSet(report, [path], ir), undefined, 'vectors').looks; });
    const missing = mcdc(ir, looks).missing;
    return { missing, closed: missing - mcdc(ir, [...looks, ...more]).missing };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// сценарии, которые показали бы недостающие исходы условий
async function suggestions(list: string[]) {
  const mutations = list.includes('--mutations'), http = list.includes('--http'), pairs = list.includes('--mcdc'), rest = list.filter(a => !['--mutations', '--http', '--mcdc'].includes(a));
  const opts: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) opts[rest[i]] = rest[i + 1];
  const command = opts['--command'], drafts = opts['--drafts'], seed = Number(opts['--seed'] ?? 1), budget = Number(opts['--budget'] ?? 60);
  if (Object.entries(opts).some(([k, v]) => !['--command', '--seed', '--budget', '--drafts'].includes(k) || !v || v.startsWith('-')) || Object.keys(opts).length * 2 !== rest.length
    || !Number.isSafeInteger(seed) || !Number.isSafeInteger(budget) || budget < 1) return report.error(usage, 'cli', 'cli.option');
  if (drafts && existsSync(drafts)) return report.error(`--drafts ${drafts}: уже есть — нужен новый каталог`, 'cli', 'cli.option');
  const model = await compileModel(report);
  if (!model) return;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель'), [type, name] = (command ?? '').split('.');
  if (command && !ir.aggregates[type]?.commands[name] && !(ir.aggregates[type] as any)?.views?.[name] && !(ir.aggregates[type] && name === '@readGuard')) return report.error(`нет команды, представления или чтения ${command}`, 'cli', 'cli.option');
  try {
    const files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return;
    const ev = scenarioEvidence(ir, files, undefined, pairs ? 'vectors' : true);
    if (ev.failed.length) return report.error(`сценарии не проходят (${ev.failed.slice(0, 3).join(', ')}): сначала specscript check`, 'scenario', 'check.execution');
    const found = suggest(ir, files, pairs ? halves(ir, mcdc(ir, ev.looks)) : outcomes(conditionCoverage(ir, ev.looks)), { seed, budget, ...(command ? { command } : {}) }, loadProfile().project?.timezone ?? 'UTC');
    if (pairs) found.pairs = closedPairs(ir, ev.looks, found);
    if (mutations || http) check(ir, files, found, mutations, http, `npx specscript coverage --suggest${pairs ? ' --mcdc' : ''} --http --seed ${seed} --budget ${budget}${command ? ` --command ${command}` : ''}`, command);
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
  if (args.includes('--mcdc')) return conditions(args.filter(a => a !== '--mcdc'), true);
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

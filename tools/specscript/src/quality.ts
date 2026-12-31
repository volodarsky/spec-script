// Статический анализ уже построенного проекта. Без генерации и исправлений на месте.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportFor, type Diagnostic } from './diagnostics.ts';
import { goChecksums } from './generation.ts';
import { loadProfile, projectOf, type Profile } from './rel.ts';
import { checkArtifacts } from './quality-artifacts.ts';
import { changesText, compareMetrics, measure, metricsText, regressions, type Metrics, type MetricsComparison } from './quality-metrics.ts';
import { compareQuality, readBaseline, type Check } from './quality-diff.ts';

const args = process.argv.slice(2);
const report = reportFor('quality', args.includes('--json'), args.includes('--strict'));
const checks: Check[] = [], gaps: string[] = [];   // gaps — чего проверка не охватила: в итог verify
const verify = process.env.SPEC_VERIFY_QUALITY;
const tools = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const TS = '.ts';

function check(name: string, version: string | null, scope: string[]): Check {
  const item: Check = { name, version, scope, status: scope.length ? 'passed' : 'not-applicable' };
  checks.push(item);
  return item;
}

function missing(c: Check, why: string, partial = false) {
  const required = report.strict || (verify === 'strict' && c.name === 'tsc');
  c.status = partial ? 'partial' : 'missing';
  const message = `${c.name}: ${why}`;
  gaps.push(`${c.name} — ${partial ? 'проверено частично' : 'не проверялось'}: ${why}`);
  report.add({ tool: c.name, source: 'quality', message, code: required ? 'quality.required' : 'quality.missing',
    severity: required ? 'error' : 'warning' }, `${required ? '✖' : '⚠'} ${message}`);
}

function fail(c: Check, reason: string, location?: Diagnostic['location'], rule?: string) {
  c.status = 'failed';
  const message = `${c.name}: ${reason}`;
  const pos = location ? [location.file, location.line, location.column].filter(Boolean).join(':') + ': ' : '';
  report.add({ tool: c.name, code: 'quality.failed', source: 'quality', severity: 'error', rule, message, location },
    `✖ ${pos}${message}`);
}

function binary(name: string) {
  const dirs = [join(tools, 'node_modules/.bin'), 'node_modules/.bin', ...(process.env.PATH ?? '').split(delimiter)];
  return dirs.map(d => resolve(d, name)).find(p => existsSync(p));
}

function dependency(id: string, paths: string[]) {
  try { return require.resolve(id, { paths }); } catch { return undefined; }
}

function run(cmd: string, args: string[], cwd: string) {
  return spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GOFLAGS: `${process.env.GOFLAGS ?? ''} -mod=readonly`.trim() } });
}

// Пути в отчёте всегда от корня проекта, даже если проверяли копию.
function analyze(c: Check, cmd: string, args: string[], cwd: string, source = cwd) {
  const r = run(cmd, args, cwd);
  if (r.error) return fail(c, r.error.message);
  if (r.status === 0 && (c.name !== 'gofmt' || !r.stdout.trim())) return;
  const output = [r.stdout, r.stderr].join('\n').trim();
  const lines = output.split(/\r?\n/);
  const mapped = (p: string) => relative('.', resolve(source, relative(cwd, resolve(cwd, p))));
  for (const line of lines) {
    if (!line || line.startsWith('# ')) continue;
    if (c.name === 'gofmt' && r.status === 0) {
      fail(c, 'файл не отформатирован', { file: mapped(line) });
      continue;
    }
    const match = line.match(/^(.+?)[:(](\d+)(?:[:,](\d+))?\)?:\s*(.+)$/);
    if (!match) continue;
    const [, file, row, col, message] = match;
    const rule = message.match(/\b(TS\d+):/)?.[1] ?? message.match(/\(([A-Z]+\d+)\)$/)?.[1];
    fail(c, message, { file: mapped(file), line: Number(row) || undefined, column: Number(col) || undefined }, rule);
  }
  if (c.status !== 'failed') fail(c, output || `завершение ${r.signal ?? r.status}`);
}

// ineffassign v0.2.0 отбрасывает ast.IsGenerated. Ему нужен только синтаксис.
// Копируем zz_*.go в отдельный модуль и сохраняем длину и номер первой строки.
function ineffassign(c: Check, exe: string, dir: string, files: string[]) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-ineffassign-')));
  try {
    writeFileSync(join(tmp, 'go.mod'), 'module specdev/qualityprobe\n');
    for (const file of files) {
      const dest = join(tmp, file);
      mkdirSync(dirname(dest), { recursive: true });
      const src = readFileSync(join(dir, file), 'utf8');
      writeFileSync(dest, src.replace(/^\/\/ Code generated /, '// Code Generated '));
    }
    analyze(c, exe, ['./...'], tmp, dir);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

function goChecks(dir: string) {
  const files = Object.keys(goChecksums(dir));
  if (!files.length || !existsSync(join(dir, 'go.mod'))) {
    fail(check('go', null, [dir]), 'ожидались go.mod и zz_*.go, запустите specscript gen', { file: dir });
    return;
  }
  const go = binary('go');
  const version = go && run(go, ['version'], dir).stdout?.split(' ')[2];
  for (const name of ['gofmt', 'go vet', 'staticcheck', 'errcheck', 'ineffassign']) {
    const core = name === 'gofmt' || name === 'go vet';
    const exe = name === 'go vet' ? go : binary(name);
    const v = core ? version : go && exe && run(go, ['version', '-m', exe], dir).stdout?.match(/\tmod\t\S+\t(\S+)/)?.[1];
    const c = check(name, (exe && v) || null, [name === 'ineffassign' ? `${dir}/**/zz_*.go` : `${dir}/...`]);
    if (!exe || (!go && name !== 'gofmt')) {
      if (core && verify) fail(c, 'инструмент не найден');
      else missing(c, 'инструмент не найден');
      continue;
    }
    if (name === 'ineffassign') ineffassign(c, exe, dir, files);
    else analyze(c, exe, name === 'gofmt' ? ['-l', '.'] : name === 'go vet' ? ['vet', './...'] : ['./...'], dir);
  }
}

async function sdkChecks(cfg: NonNullable<Profile['api']>['ts']) {
  if (!cfg) {
    check('tsc', null, []);
    check('eslint', null, []);
    return;
  }
  const dir = resolve(cfg.dir);
  const paths = [dir, tools];
  const files = ['zz_api', 'zz_labels', 'zz_operations', 'zz_operation_details', ...(cfg.reactQuery ? ['zz_hooks'] : [])].map(f => f + TS);
  const scope = files.map(f => relative('.', join(dir, f)));
  const absent = scope.filter(f => !existsSync(f));
  if (absent.length) {
    const c = check('sdk', null, scope);
    for (const file of absent) fail(c, 'нет файла клиента, запустите specscript gen', { file });
    return;
  }
  const tsc = dependency('typescript/bin/tsc', paths);
  const types = check('tsc', tsc ? require(join(dirname(tsc), '../package.json')).version : null, [...scope]);
  if (!tsc) missing(types, 'установите typescript');
  else {
    if (cfg.reactQuery && !dependency('@tanstack/react-query', [dir])) {
      missing(types, 'для zz_hooks нужен @tanstack/react-query рядом с клиентом', true);
      types.scope.pop();
    }
    analyze(types, process.execPath, [tsc, '--noEmit', '--pretty', 'false', '--strict', '--target', 'es2022',
      '--module', 'esnext', '--moduleResolution', 'bundler', '--lib', 'es2022,dom', '--skipLibCheck',
      ...files.slice(0, types.scope.length)], dir);
  }
  const lint = check('eslint', null, scope);
  const eslint = dependency('eslint', paths), parser = dependency('@typescript-eslint/parser', paths);
  if (!eslint || !parser) return missing(lint, 'установите eslint и @typescript-eslint/parser');
  try {
    const { ESLint } = require(eslint);
    lint.version = ESLint.version;
    const engine = new ESLint({ cwd: dir, overrideConfigFile: true, ignore: false, allowInlineConfig: false,
      overrideConfig: [{ files: ['**/*.ts'], languageOptions: { parser: require(parser) }, rules: {
        'no-constant-binary-expression': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error',
        'no-self-assign': 'error', 'no-fallthrough': 'error', 'no-unsafe-finally': 'error', 'no-duplicate-case': 'error',
      } }] });
    for (const file of scope) {
      const results = await engine.lintText(readFileSync(file, 'utf8'), { filePath: resolve(file) });
      if (!results.length) fail(lint, 'файл пропущен', { file });
      for (const result of results) for (const m of result.messages)
        fail(lint, m.message, { file, line: m.line, column: m.column }, m.ruleId ?? undefined);
    }
  } catch (e) { fail(lint, String(e)); }
}

const params = args.filter(a => !['--json', '--strict', '--metrics'].includes(a));
let metrics: Metrics | undefined, metricsDiff: MetricsComparison | undefined;
let comparison: ReturnType<typeof compareQuality> | undefined;
async function main() {
  let base;
  if (params.length) {
    if (params.length !== 2 || params[0] !== '--against' || !params[1] || params[1].startsWith('-'))
      return report.error('quality [--strict] [--json] [--metrics] [--against <отчёт.json>]', 'cli', 'cli.option');
    try { base = readBaseline(params[1]); }
    catch (e) { return report.error(e, 'quality', 'quality.baseline', params[1]); }
  }
  let profile: Profile, dir: string;
  try {
    profile = loadProfile();
    dir = projectOf(profile).goDir;
  } catch (e) { return report.error(e, 'profile', 'profile.invalid', 'profile.yaml'); }
  try {
    goChecks(dir);
    await sdkChecks(profile.api?.ts);
    await checkArtifacts(profile, (name, version, scope) => {
      const c = check(name, version, scope);
      return file => (rule, reason, line, column) => fail(c, reason, { file, line, column }, rule);
    });
    if (base) comparison = compareQuality(base, { checks, diagnostics: report.diagnostics });
    if (args.includes('--metrics')) {
      metrics = await measure(dir, profile.api?.ts, profile.storage?.kind === 'postgres');
      if (base) metricsDiff = compareMetrics(base.metrics, metrics);
    }
  } catch (e) { report.error(e, 'quality', 'quality.failed'); }
}
await main();
const labels = { passed: 'пройдено', failed: 'ошибка', missing: 'недоступно', partial: 'частично', 'not-applicable': 'не применимо' };
for (const c of checks) report.log(`  ${c.name}${c.version ? ' ' + c.version : ''} — ${labels[c.status]} ${c.scope.join(', ')}`.trimEnd());
if (comparison) {
  const { added, removed, skipped } = comparison;
  report.log(`Новых замечаний ${added.length}, устранено ${removed.length}`);
  for (const [prefix, issues] of [['+', added], ['-', removed]] as const)
    for (const d of issues) report.log(`${prefix} ${d.location?.file} ${d.rule ?? d.message}`);
  if (skipped.length) report.log(`Без сравнения — ${skipped.join(', ')}`);
}
if (process.env.SPEC_VERIFY_GAPS && gaps.length) appendFileSync(process.env.SPEC_VERIFY_GAPS, gaps.join('\n') + '\n');
if (metrics) metricsText(metrics).forEach(l => report.log(l));
if (metricsDiff) {
  changesText(metricsDiff).forEach(l => report.log(l));
  for (const r of regressions(metricsDiff)) report.add({ code: 'quality.regression', source: 'quality', severity: 'warning', message: r.message, field: `${r.part}.${r.metric}` }, `⚠ ${r.message}`);
}
report.finish({ result: { checks, comparison, ...(metrics ? { metrics } : {}), ...(metricsDiff ? { metricsComparison: metricsDiff } : {}) } });
if (verify && !report.summary.errors && checks.some(c => c.name === 'tsc' && ['partial', 'missing'].includes(c.status)))
  process.exitCode = 2;

// specscript e2e — бизнес-сценарии через работающий сервер: отдельный процесс, настоящие запросы, своя база Postgres.
//   --list                 план без запуска: какие сценарии идут по сети, какие нет и почему
//   --http                 прогон по сети (так же и без флага)
//   --scenario id          только этот сценарий (можно несколько раз)
//   --main ./cmd/<имя>     main проекта вместо тестового сервера: системные часы, id из базы, таймеры
//   --auth oidc            вход через Keycloak: токены учётных записей, сессия, отказы; заголовки выключены
//   --ui файл              действия — на экранах проекта в браузере; файл — адаптер экранов (e2e-ui.d.ts)
//   --events               с брокером: доставка событий из outbox в темы Kafka и аварии
//   --strict               обязательные сценарии — проверены полностью; частичный или пропущенный — ошибка
//   --report-dir каталог   отчёт файлами: e2e.json и страница e2e.html
//   --replay отчёт         повторить сценарии отчёта, которые не прошли, в тех же условиях
//   --merge отчёт          собрать готовые отчёты в одну матрицу (флаг повторяется), без запуска
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { loadScenarioSet } from './check.ts';
import { compileModel } from './compile-model.ts';
import { InputError, reportFor } from './diagnostics.ts';
import { fingerprint, markProblem } from './generation.ts';
import { authSchemes, httpEnabled } from './http.ts';
import { loadIR, parseIR, resolveScenarioIds, type IR } from './lib.ts';
import { goPath, loadProfile, projectOf } from './rel.ts';
import { planDiff } from './plan-diff.ts';
import { constructsOf, NAMES, planE2E, redact, summarize, type E2EScenario, type ScenarioResult } from './e2e-plan.ts';
import type { Cleanup } from './e2e-env.ts';
import { columnName, e2ePage, layerOf, type Column } from './e2e-page.ts';
import type { Ui } from './e2e-ui.ts';
import type { AccessCheck, Check } from './e2e-run.ts';

const argv = process.argv.slice(3);   // [2] — снимок IR, его читают генераторы
const report = reportFor('e2e', argv.includes('--json'), argv.includes('--strict'));
const invalid = (message: string): never => { throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message }); };
const progress = (s: string) => { process.stderr.write(s + '\n'); };   // ход прогона — не в отчёт
const show = (v: unknown) => { const s = JSON.stringify(v, (_, x) => typeof x === 'bigint' ? String(x) : x) ?? 'нет'; return s.length > 300 ? s.slice(0, 300) + '…' : s; };

async function main() {
  let opt;
  try {
    ({ values: opt } = parseArgs({ args: argv, options: { json: { type: 'boolean' }, strict: { type: 'boolean' }, list: { type: 'boolean' }, http: { type: 'boolean' },
      scenario: { type: 'string', multiple: true }, 'report-dir': { type: 'string' }, main: { type: 'string' }, auth: { type: 'string' }, events: { type: 'boolean' }, ui: { type: 'string' }, merge: { type: 'string', multiple: true }, replay: { type: 'string' } } }));
  } catch (e) { return invalid((e as Error).message); }
  if (opt.list && (opt.http || opt.strict || opt['report-dir'] || opt.main || opt.auth || opt.events || opt.ui)) invalid('--list показывает план и не запускает прогон: с --http, --main, --auth, --events, --ui, --strict и --report-dir не сочетается');
  let replay: { path: string; report: any } | undefined;
  if (opt.replay !== undefined) {
    const other = ['list', 'http', 'main', 'auth', 'events', 'ui', 'scenario', 'merge'].filter(k => (opt as any)[k] !== undefined);
    if (other.length) invalid(`--replay берёт сценарии и условия из отчёта: с --${other.join(', --')} не сочетается`);
    replay = { path: opt.replay, report: readReport('--replay', opt.replay).report };
    const { args } = replay.report.run, bad = `--replay ${opt.replay}: в отчёте нет условий прогона (run.args): он снят до 1.30.0`;
    if (!Array.isArray(args)) return invalid(bad);
    try { Object.assign(opt, parseArgs({ args, options: { main: { type: 'string' }, auth: { type: 'string' }, events: { type: 'boolean' }, ui: { type: 'string' } } }).values); } catch { return invalid(bad); }
  }
  if (opt.merge) {
    const other = ['list', 'http', 'main', 'auth', 'events', 'ui', 'scenario'].filter(k => (opt as any)[k] !== undefined);
    if (other.length) invalid(`--merge собирает готовые отчёты: с --${other.join(', --')} не сочетается`);
    if (!opt['report-dir']) invalid('--merge: укажите --report-dir — куда записать матрицу');
  }
  if (opt.auth !== undefined && opt.auth !== 'headers' && opt.auth !== 'oidc') invalid(`--auth ${opt.auth}: headers (по умолчанию) или oidc`);
  const oidc = opt.auth === 'oidc';
  if (opt.ui && oidc) invalid('--ui с --auth oidc пока не сочетается: на экранах участника задают заголовки');
  if (opt.ui && opt.http) invalid('--ui и --http — разные прогоны: выберите один');
  const model = await compileModel(report);
  if (!model) return;
  const profile = loadProfile();
  if (profile.storage?.kind !== 'postgres' || !httpEnabled(profile)) invalid('e2e нужны storage.kind: postgres и api.kind: http в profile.yaml');
  let ir: IR;
  const stale = (message: string): never => { throw new InputError({ code: 'e2e.snapshot', source: 'e2e', severity: 'error', message: `${message}; выполните specscript gen` }); };
  const current = parseIR(JSON.stringify(model.ir), 'текущая модель');
  try { ir = loadIR('out/model.ir.json'); } catch (e) { return stale((e as Error).message); }
  if (planDiff(ir, current).some(x => x.category !== 'description')) stale('снимок IR устарел');
  const mark = markProblem(current);
  if (mark) stale(mark);

  const files = loadScenarioSet(report, [], ir);
  if (report.summary.errors) return;
  for (const f of files) for (const [id, x] of resolveScenarioIds(ir, f)) if (x.errors.length)
    throw new InputError({ code: 'scenario.check', source: 'scenario', severity: 'error', message: `${id}: ${x.errors[0]}`, scenario: id });
  const { stepScenarios } = await import('./emit-go-tests.ts');
  const catalog = planE2E(ir, files, stepScenarios);
  for (const id of opt.scenario ?? []) if (!catalog.some(x => x.id === id)) invalid(`нет сценария ${id}`);
  const scenariosHash = hashScenarios(files.map(f => f.path));
  if (replay) {
    const r = replay.report, why = r.model !== fingerprint(ir) ? 'отчёт снят с другой модели' : r.scenariosHash !== scenariosHash ? 'с тех пор изменились сценарии'
      : r.tools !== toolsVersion() ? `отчёт записан инструментами ${r.tools}, сейчас ${toolsVersion()}` : undefined;
    if (why) throw new InputError({ code: 'e2e.snapshot', source: 'e2e', severity: 'error', message: `--replay ${replay.path}: ${why}; повторите прогон без --replay` });
    opt.scenario = r.scenarios.filter((x: ScenarioResult) => x.status === 'failed' || x.status === 'error').map((x: ScenarioResult) => x.id);
    if (!opt.scenario!.length) { report.log('Повторять нечего: в отчёте все сценарии прошли или пропущены'); return { schemaVersion: 1, replayed: 0 }; }
  }
  const selected = opt.scenario ? catalog.filter(x => opt.scenario!.includes(x.id)) : catalog;
  if (!selected.length) invalid('в проекте нет сценариев');
  if (opt.merge) return merge(opt.merge, opt['report-dir']!, ir, scenariosHash, catalog);
  if (opt.list) return list(ir, catalog, selected);

  if (opt.events && profile.events?.broker !== 'kafka') invalid('--events: в профиле нет events.broker: kafka');
  const main = opt.main === undefined ? undefined : mainOf(opt.main, ir, oidc);
  if (oidc && !authSchemes(profile, ir)?.some(s => s.kind === 'oidc')) invalid('--auth oidc: в api.auth профиля нет схемы kind: oidc');
  const { newRunId, startEnv } = await import('./e2e-env.ts');
  const { runner } = await import('./e2e-run.ts');
  const id = newRunId(), started = new Date(), began = performance.now();
  const results: ScenarioResult[] = [];
  let cleanup: Cleanup = { status: 'done' }, close: (() => Promise<Cleanup>) | undefined, fatal: string | undefined, interrupted = false;
  const stop = () => { if (interrupted) return; interrupted = true; progress('Прерван: останавливаю процессы и удаляю базу'); void close?.(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const environment: Record<string, unknown> = { transport: opt.ui ? 'browser' : 'tcp', storage: 'postgres', auth: oidc ? 'oidc' : 'headers', ...(oidc && { provider: 'keycloak' }), events: opt.events ? 'kafka' : 'outbox',
    ...(main ? { server: 'project', main: main.pkg, clock: 'system', ids: 'database', background: opt.events ? 'timers, relay' : 'timers' } : { server: 'test', clock: 'controlled', ids: 'scenario', background: opt.events ? 'relay' : 'off' }) };
  const args = [...(opt.ui ? ['--ui', opt.ui] : []), ...(main ? ['--main', main.pkg] : []), ...(oidc ? ['--auth', 'oidc'] : []), ...(opt.events ? ['--events'] : [])];
  const repeat = (id: string) => `npx specscript e2e ${[...(opt.ui ? [] : ['--http']), ...args].join(' ')} --scenario ${id}`;
  const runnable = selected.filter(x => x.applicable);
  let checks: AccessCheck[] | undefined, delivery: Check[] | undefined, ui: Ui | undefined;
  try {
    const login = oidc && runnable.length ? await (await import('./e2e-auth.ts')).keycloak(ir, id, profile.api?.basePath ?? '') : undefined;
    if (opt.ui && runnable.length) ui = await (await import('./e2e-ui.ts')).loadUi(ir, opt.ui, opt['report-dir']);
    const env = runnable.length ? await startEnv(id, runnable, progress, c => { close = c; }, main, login, opt.events ? kafkaBrokers() : undefined, ui) : undefined;
    if (env) environment.schema = env.schema;
    const http = env && runner(ir, env, repeat, login, ui), run = http?.run;
    if (env) progress(`Сервер и база готовы за ${Math.round(performance.now() - began)} мс, сценариев через сервер: ${runnable.length}`);
    for (const x of selected) {
      const base = { id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, required: x.required, repeat: repeat(x.id), durationMs: 0, steps: [] };
      if (!x.applicable) { results.push({ ...base, repeat: '', status: 'not_applicable', reason: x.reason }); continue; }
      if (interrupted || fatal) { results.push({ ...base, status: 'skipped', reason: interrupted ? 'прогон прерван' : `прогон остановлен: ${fatal!.split('\n')[0]}` }); continue; }
      try { results.push(await run!(x, runnable.indexOf(x))); }
      catch (e) {
        const reason = redact((e as Error).message);
        results.push({ ...base, status: interrupted ? 'skipped' : 'error', reason: interrupted ? 'прогон прерван' : reason });
        // стенд или сервер больше не отвечают по порядку: остальные сценарии недостоверны
        if (!interrupted && !/^стенд: подготовка/.test(reason)) fatal = reason;
      }
    }
    if (login && !interrupted && !fatal) checks = await http!.access(runnable);
    if (opt.events && http && !interrupted && !fatal) delivery = await http.crashes(runnable);
  } catch (e) {
    fatal = interrupted ? undefined : redact((e as Error).message);
    if (fatal) report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', message: fatal }, `✖ ${fatal}`);
  } finally { await ui?.close().catch(() => { /* браузер уже закрыт */ }); if (close) cleanup = await close(); }
  // окружение не запустилось: выбранные сценарии остаются в отчёте и в знаменателе
  for (const x of selected.slice(results.length)) results.push({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, required: x.required, repeat: '', durationMs: 0, steps: [],
    ...(x.applicable ? { status: 'skipped', reason: interrupted ? 'прогон прерван' : 'окружение не запустилось' } : { status: 'not_applicable', reason: x.reason }) });
  process.off('SIGINT', stop); process.off('SIGTERM', stop);

  const operations = new Map(catalog.map(x => [x.id, operationsOf(x)]));
  for (const r of results) r.operations = operations.get(r.id);
  const summary = summarize(catalog.length, results);
  const result = {
    schemaVersion: 1,
    run: { id, startedAt: started.toISOString(), durationMs: Math.round(performance.now() - began), interrupted, cleanup, args, ...revision() },
    model: fingerprint(ir), scenariosHash, tools: toolsVersion(), environment,
    layers: { [opt.ui ? 'ui' : 'http']: summary, ...(checks && { access: checkSummary(checks) }), ...(delivery && { delivery: checkSummary(delivery) }) },
    ...(checks && { access: checks }), ...(delivery && { delivery }), scenarios: results,
  };
  checksOutcome((checks ?? []).map(c => ({ ...c, check: `вход ${c.scheme}: ${c.check}` })), !opt.scenario);
  checksOutcome((delivery ?? []).map(c => ({ ...c, check: `доставка: ${c.check}` })), !opt.scenario);
  reportDir = opt['report-dir'];
  outcome(results, cleanup, interrupted, !!fatal);
  report.log(`\nСценариев: ${summary.selected} из ${summary.catalog}; ${opt.ui ? 'на экранах' : 'через сервер'}: ${summary.applicable}; полностью прошли: ${summary.statuses.passed}` +
    (summary.passedShare === null ? '' : ` (${Math.floor(summary.passedShare * 1000) / 10}%)`));
  report.log((['failed', 'error', 'partial', 'skipped', 'not_applicable'] as const).filter(s => summary.statuses[s]).map(s => `${opt.ui && s === 'not_applicable' ? 'не на экранах' : NAMES[s]}: ${summary.statuses[s]}`).join('; ') || 'Пропусков и сбоев нет');
  report.log(`Проверено ожиданий: ${summary.expectations.passed + summary.expectations.failed}, расхождений: ${summary.expectations.failed}`);
  for (const [name, xs] of [['Проверки входа', checks], ['Аварии доставки', delivery]] as const) if (xs) { const s = checkSummary(xs); report.log(`${name}: ${s.passed} из ${xs.length}${s.skipped ? `, пропущено: ${s.skipped}` : ''}`); }
  if (opt['report-dir']) {
    mkdirSync(opt['report-dir'], { recursive: true });
    const path = join(opt['report-dir'], 'e2e.json');
    writeFileSync(path, JSON.stringify(result, big, 2) + '\n');
    writePage(opt['report-dir'], [{ report: JSON.parse(JSON.stringify(result, big)), dir: '' }]);
    report.log(`Отчёт: ${path}, ${join(opt['report-dir'], 'e2e.html')}`);
  }
  if (interrupted) setImmediate(() => { process.exitCode = 130; });
  return JSON.parse(JSON.stringify(result, big));
}

let reportDir: string | undefined;
const checkSummary = (xs: Check[]) => Object.fromEntries((['passed', 'failed', 'skipped'] as const).map(s => [s, xs.filter(x => x.status === s).length]));
// full — прогнаны все сценарии: тогда пропуск проверки — пробел, а не следствие выборки
function checksOutcome(xs: Check[], full: boolean) {
  for (const x of xs) {
    const name = x.check;
    if (x.status === 'failed') { const message = `${name} — ожидалось «${x.expected}», получено «${x.actual}»`; report.add({ code: 'e2e.failed', source: 'e2e', severity: 'error', ...(x.scenario && { scenario: x.scenario }), message }, `✖ ${message}`); }
    if (x.status === 'skipped') { const message = `${name} — не проверено: ${x.reason}`; report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', message }, `⚠ ${message}`); }
  }
  const gaps = xs.filter(x => x.status === 'skipped').map(x => x.check);
  if (report.strict && full && gaps.length) { const message = `не проверено: ${gaps.join(', ')}`; report.add({ code: 'e2e.strict', source: 'e2e', severity: 'error', message }, `✖ --strict: ${message}`); }
}

const big = (_: string, x: unknown) => typeof x === 'bigint' ? String(x) : x;

// Замечания и ошибки по итогам: первое расхождение сценария, где он записан, как повторить.
function outcome(results: ScenarioResult[], cleanup: Cleanup, interrupted: boolean, stopped: boolean) {
  const common = new Map<string, number>();
  for (const r of results) {
    const at = { file: r.source.file, ...(r.source.line && { line: r.source.line }) }, where = `${at.file}${at.line ? ':' + at.line : ''}`;
    const step = r.steps.find(s => s.status === r.status) ?? r.steps[0], many = r.steps.length > 1 && step ? `, шаг ${step.step} ${step.operation}` : '';
    if (r.status === 'failed') {
      const bad = step.observations.filter(o => o.status === 'failed'), o = bad[0];
      const message = `${r.id}${many}: ${o.expectation} (${SOURCE[o.source]})${o.reason ? ` ${o.reason}` : ''} — ожидалось ${show(o.expected)}, получено ${show(o.actual)}${bad.length > 1 ? `; ещё расхождений: ${bad.length - 1}` : ''}`;
      report.add({ code: 'e2e.failed', source: 'e2e', severity: 'error', scenario: r.id, location: at, message }, `✖ ${message}\n  ${where}${step.screenshot && reportDir ? `\n  экран: ${join(reportDir, step.screenshot)}` : ''}\n  повторить: ${r.repeat}`);
    } else if (r.status === 'error') {
      const message = `${r.id}${many}: ${step?.reason ?? r.reason}`;
      report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', scenario: r.id, location: at, message }, `✖ ${message}\n  ${where}\n  повторить: ${r.repeat}`);
    } else if (r.status === 'partial' || r.status === 'skipped') {
      if (r.status === 'skipped' && (stopped || interrupted)) continue;   // причина одна на всех и уже названа
      const reasons = [...new Set(r.steps.map(s => s.reason).filter(Boolean))], message = `${r.id}: проверен не полностью — ${reasons.join('; ') || r.reason || 'нет проверенных ожиданий'}`;
      // в этих условиях полностью проверить нельзя: таких много и причина общая — одной строкой, поштучно они в JSON
      if (!r.required) { const why = reasons.join('; ') || r.reason!; common.set(why, (common.get(why) ?? 0) + 1); }
      report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', scenario: r.id, location: at, message }, r.required ? `⚠ ${message}` : undefined);
    }
  }
  for (const [why, n] of common) report.log(`⚠ не полностью, сценариев: ${n} — ${why}`);
  const gaps = results.filter(r => r.required && ['skipped', 'partial'].includes(r.status));
  if (report.strict && (gaps.length || interrupted)) {
    const message = interrupted ? 'прогон прерван' : `проверены не полностью: ${gaps.map(g => g.id).join(', ')}`;
    report.add({ code: 'e2e.strict', source: 'e2e', severity: 'error', message }, `✖ --strict: ${message}`);
  } else if (interrupted) report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', message: 'прогон прерван' }, '✖ прогон прерван');
  if (cleanup.status === 'failed') report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', message: `уборка: ${cleanup.reason}` }, `✖ уборка: ${cleanup.reason}`);
}

// Точка запуска проекта: пакет Go и переменные окружения, как у сгенерированного app.FromEnv
function mainOf(pkg: string, ir: IR, oidc: boolean) {
  const profile = loadProfile(), project = projectOf(profile), path = pkg.startsWith('./') ? pkg : `./${pkg}`;
  if (path.split('/').includes('..') || !existsSync(join(goPath(), path))) invalid(`--main ${pkg}: нет такого пакета в каталоге ${goPath()} (например ./cmd/${project.name})`);
  const schemes = authSchemes(profile, ir), headers = schemes?.find(s => s.kind === 'headers');
  if (!oidc) if (schemes && !headers || !schemes && profile.api?.actor) invalid('--main: участника сценария передают заголовки, а в api.auth нет схемы kind: headers');
  const E = (k: string) => `${profile.project?.envPrefix ?? String(project.name).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_${k}`;
  const on = (headers as any)?.enabled as { env?: string } | undefined;
  return { pkg: path, env: (url: string, addr: string, brokers: string) => ({ [E('DATABASE_URL')]: url, [E('HTTP_ADDR')]: addr, [E('KAFKA_BROKERS')]: brokers, ...(on?.env ? { [on.env]: '1' } : {}) }) };
}
function kafkaBrokers(): string {
  if (process.env.SPEC_KAFKA_BROKERS) return process.env.SPEC_KAFKA_BROKERS;
  try { return execFileSync(join(process.env.SPEC_TOOLS!, 'scripts/kafka.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
  catch (e) { throw new Error(`Kafka не запущена: нужен Docker или SPEC_KAFKA_BROKERS (${String((e as any).stderr ?? (e as Error).message).trim()})`); }
}
const operationsOf = (x: E2EScenario) => x.steps.map(s => { const sc: any = s.sc; return { name: s.operation, role: (sc.when ?? sc.query ?? sc.read).actor as string }; });
const url = (p: string) => p.split(sep).map(encodeURIComponent).join('/').replaceAll('%2E%2E', '..');
function writePage(dir: string, columns: Column[]) {
  const to = (p: string) => url(relative(resolve(dir), resolve(p)));
  const book = existsSync('out/html/scenarios.html') ? to('out/html/scenarios.html') : undefined;
  writeFileSync(join(dir, 'e2e.html'), e2ePage(`${projectOf(loadProfile()).name}: сценарии через сервер`, columns, { ...(book && { book }), source: to('.') ? to('.') + '/' : '' }));
}
function readReport(flag: string, p: string): { file: string; report: any } {
  const file = p.endsWith('.json') ? p : join(p, 'e2e.json');
  let r: any;
  try { r = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return invalid(`${flag} ${p}: ${(e as Error).message}`); }
  if (r?.schemaVersion !== 1 || !r.run || !Array.isArray(r.scenarios) || !(r.layers?.http ?? r.layers?.ui)) return invalid(`${flag} ${p}: не отчёт e2e (нужен e2e.json, schemaVersion 1)`);
  return { file, report: r };
}
// Матрица: отчёты этой же модели и этих же сценариев. Другой отчёт остаётся в списке с причиной, но ячеек не заполняет.
function merge(paths: string[], dir: string, ir: IR, scenarios: string, catalog: E2EScenario[]) {
  const model = fingerprint(ir), columns = paths.map((p): Column => {
    const { file, report: r } = readReport('--merge', p);
    const stale = r.model !== model ? 'отчёт снят с другой модели' : r.scenariosHash !== scenarios ? 'с тех пор изменились сценарии' : undefined;
    const from = relative(resolve(dir), resolve(dirname(file)));
    return { report: r, dir: from ? url(from) + '/' : '', ...(stale && { stale }) };
  });
  for (const [i, c] of columns.entries()) if (c.stale) { const message = `${paths[i]}: ${c.stale}, в матрице не учтён`; report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', message }, `⚠ ${message}`); }
  const live = columns.filter(c => !c.stale), bad: string[] = [];
  const rows = catalog.map(x => {
    const statuses = live.flatMap(c => c.report.scenarios.filter(s => s.id === x.id).map(s => s.status));
    if (statuses.some(s => s === 'failed' || s === 'error')) bad.push(x.id);
    return { id: x.id, statuses, passed: statuses.includes('passed') };
  });
  mkdirSync(dir, { recursive: true });
  writePage(dir, columns);
  for (const c of live) { const s = layerOf(c.report); report.log(`${columnName(c.report)}: полностью прошли ${s.statuses.passed} из ${s.applicable}`); }
  const passed = rows.filter(r => r.passed).length;
  report.log(`Прошли полностью хотя бы в одном прогоне: ${passed} из ${rows.length}`);
  report.log(`Матрица: ${join(dir, 'e2e.html')}`);
  if (bad.length) { const message = `не прошли: ${bad.join(', ')}`; report.add({ code: 'e2e.failed', source: 'e2e', severity: 'error', message }, `✖ ${message}`); }
  if (report.strict && live.length < columns.length) { const message = 'есть устаревшие отчёты'; report.add({ code: 'e2e.strict', source: 'e2e', severity: 'error', message }, `✖ --strict: ${message}`); }
  return { schemaVersion: 1, runs: columns.map((c, i) => ({ path: paths[i], name: columnName(c.report), ...(c.stale && { stale: c.stale }), layers: c.report.layers })), catalog: rows.length, passed, failed: bad, scenarios: rows };
}
const SOURCE = { response: 'ответ сервера', api: 'чтение через API', database: 'база', outbox: 'outbox', broker: 'брокер', timer: 'таймер', ui: 'экран', model: 'сверка с моделью' };

function list(ir: IR, catalog: E2EScenario[], selected: E2EScenario[]) {
  const scenarios = selected.map(x => ({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, applicable: x.applicable,
    required: x.required, ...(x.reason && { reason: x.reason }),
    steps: x.steps.map(s => ({ operation: s.operation, kind: s.kind, transport: s.net ? 'network' : s.timer ? 'timer' : 'direct', ...((s.reason ?? s.gap) && { reason: s.reason ?? s.gap }) })) }));
  for (const s of scenarios) report.log(`${s.applicable ? s.required ? '●' : '◐' : '○'} ${s.id}${s.reason ? ` — ${s.reason}` : s.required ? '' : ` — ${s.steps.find(y => y.reason)?.reason}`}`);
  report.log(`\nСценариев: ${selected.length} из ${catalog.length}; ● полностью: ${scenarios.filter(s => s.required).length}; ◐ часть шагов: ${scenarios.filter(s => s.applicable && !s.required).length}; ○ не через сервер: ${scenarios.filter(s => !s.applicable).length}`);
  const constructs = constructsOf(ir, selected);
  report.log('\nЧто есть в сценариях (всего · через сервер · полностью):');
  for (const c of constructs) report.log(`  ${c.name}: ${c.scenarios} · ${c.applicable} · ${c.required}`);
  return { schemaVersion: 1, catalog: catalog.length, selected: selected.length, constructs, scenarios };
}

const hashScenarios = (paths: string[]) => { const h = createHash('sha256'); for (const p of paths) h.update(p).update('\0').update(readFileSync(p)); return h.digest('hex'); };
const toolsVersion = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string;
// ревизия проекта — если он в git; изменённое дерево отмечается, чтобы отчёт не выдавали за коммит
function revision() {
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { return { revision: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain', '--', '.') !== '' }; } catch { return {}; }
}

try { const result = await main(); report.finish(result ? { result } : {}); }
catch (e) { report.error(e, 'e2e', 'e2e.environment'); report.finish(); }

// specscript e2e — бизнес-сценарии через работающий сервер: отдельный процесс, настоящие запросы, своя база Postgres.
//   --list                 план без запуска: какие сценарии идут по сети, какие нет и почему
//   --http                 прогон по сети (так же и без флага)
//   --scenario id          только этот сценарий (можно несколько раз)
//   --strict               обязательные сценарии — проверены полностью; частичный или пропущенный — ошибка
//   --report-dir каталог   отчёт JSON файлом
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadScenarioSet } from './check.ts';
import { compileModel } from './compile-model.ts';
import { InputError, reportFor } from './diagnostics.ts';
import { fingerprint, markProblem } from './generation.ts';
import { httpEnabled } from './http.ts';
import { loadIR, parseIR, resolveScenarioIds, type IR } from './lib.ts';
import { loadProfile } from './rel.ts';
import { planDiff } from './plan-diff.ts';
import { NAMES, planE2E, redact, summarize, type E2EScenario, type ScenarioResult } from './e2e-plan.ts';
import type { Cleanup } from './e2e-env.ts';

const argv = process.argv.slice(3);   // [2] — снимок IR, его читают генераторы
const report = reportFor('e2e', argv.includes('--json'), argv.includes('--strict'));
const invalid = (message: string): never => { throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message }); };
const progress = (s: string) => { process.stderr.write(s + '\n'); };   // ход прогона — не в отчёт
const show = (v: unknown) => { const s = JSON.stringify(v, (_, x) => typeof x === 'bigint' ? String(x) : x) ?? 'нет'; return s.length > 300 ? s.slice(0, 300) + '…' : s; };

async function main() {
  let opt;
  try {
    ({ values: opt } = parseArgs({ args: argv, options: { json: { type: 'boolean' }, strict: { type: 'boolean' }, list: { type: 'boolean' }, http: { type: 'boolean' },
      scenario: { type: 'string', multiple: true }, 'report-dir': { type: 'string' } } }));
  } catch (e) { return invalid((e as Error).message); }
  if (opt.list && (opt.http || opt.strict || opt['report-dir'])) invalid('--list показывает план и не запускает прогон: с --http, --strict и --report-dir не сочетается');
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
  const selected = opt.scenario ? catalog.filter(x => opt.scenario!.includes(x.id)) : catalog;
  if (!selected.length) invalid('в проекте нет сценариев');
  if (opt.list) return list(catalog, selected);

  const { newRunId, startEnv } = await import('./e2e-env.ts');
  const { runner } = await import('./e2e-run.ts');
  const id = newRunId(), started = new Date(), began = performance.now();
  const results: ScenarioResult[] = [];
  let cleanup: Cleanup = { status: 'done' }, close: (() => Promise<Cleanup>) | undefined, fatal: string | undefined, interrupted = false;
  const stop = () => { if (interrupted) return; interrupted = true; progress('Прерван: останавливаю процессы и удаляю базу'); void close?.(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const environment: Record<string, unknown> = { transport: 'tcp', server: 'test', storage: 'postgres', auth: 'headers', clock: 'controlled', ids: 'scenario', background: 'off' };
  const runnable = selected.filter(x => x.applicable);
  try {
    const env = runnable.length ? await startEnv(id, runnable, progress, c => { close = c; }) : undefined;
    if (env) environment.schema = env.schema;
    const run = env && runner(ir, env);
    if (env) progress(`Сервер и база готовы за ${Math.round(performance.now() - began)} мс, сценариев по сети: ${runnable.length}`);
    for (const x of selected) {
      const base = { id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, repeat: `npx specscript e2e --http --scenario ${x.id}`, durationMs: 0, steps: [] };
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
  } catch (e) {
    fatal = interrupted ? undefined : redact((e as Error).message);
    if (fatal) report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', message: fatal }, `✖ ${fatal}`);
  } finally { if (close) cleanup = await close(); }
  // окружение не запустилось: выбранные сценарии остаются в отчёте и в знаменателе
  for (const x of selected.slice(results.length)) results.push({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, repeat: '', durationMs: 0, steps: [],
    ...(x.applicable ? { status: 'skipped', reason: interrupted ? 'прогон прерван' : 'окружение не запустилось' } : { status: 'not_applicable', reason: x.reason }) });
  process.off('SIGINT', stop); process.off('SIGTERM', stop);

  const summary = summarize(catalog.length, results);
  const result = {
    schemaVersion: 1,
    run: { id, startedAt: started.toISOString(), durationMs: Math.round(performance.now() - began), interrupted, cleanup, ...revision() },
    model: fingerprint(ir), scenariosHash: hashScenarios(files.map(f => f.path)), tools: toolsVersion(), environment,
    layers: { http: summary }, scenarios: results,
  };
  outcome(results, cleanup, interrupted, !!fatal);
  report.log(`\nСценариев: ${summary.selected} из ${summary.catalog}; по сети: ${summary.applicable}; полностью прошли: ${summary.statuses.passed}` +
    (summary.passedShare === null ? '' : ` (${Math.floor(summary.passedShare * 1000) / 10}%)`));
  report.log((['failed', 'error', 'partial', 'skipped', 'not_applicable'] as const).filter(s => summary.statuses[s]).map(s => `${NAMES[s]}: ${summary.statuses[s]}`).join('; ') || 'Пропусков и сбоев нет');
  report.log(`Проверено ожиданий: ${summary.expectations.passed + summary.expectations.failed}, расхождений: ${summary.expectations.failed}`);
  if (opt['report-dir']) {
    mkdirSync(opt['report-dir'], { recursive: true });
    const path = join(opt['report-dir'], 'e2e.json');
    writeFileSync(path, JSON.stringify(result, big, 2) + '\n');
    report.log(`Отчёт: ${path}`);
  }
  if (interrupted) setImmediate(() => { process.exitCode = 130; });
  return JSON.parse(JSON.stringify(result, big));
}

const big = (_: string, x: unknown) => typeof x === 'bigint' ? String(x) : x;

// Замечания и ошибки по итогам: первое расхождение сценария, где он записан, как повторить.
function outcome(results: ScenarioResult[], cleanup: Cleanup, interrupted: boolean, stopped: boolean) {
  for (const r of results) {
    const at = { file: r.source.file, ...(r.source.line && { line: r.source.line }) }, where = `${at.file}${at.line ? ':' + at.line : ''}`;
    const step = r.steps.find(s => s.status === r.status) ?? r.steps[0], many = r.steps.length > 1 && step ? `, шаг ${step.step} ${step.operation}` : '';
    if (r.status === 'failed') {
      const bad = step.observations.filter(o => o.status === 'failed'), o = bad[0];
      const message = `${r.id}${many}: ${o.expectation} (${SOURCE[o.source]})${o.reason ? ` ${o.reason}` : ''} — ожидалось ${show(o.expected)}, получено ${show(o.actual)}${bad.length > 1 ? `; ещё расхождений: ${bad.length - 1}` : ''}`;
      report.add({ code: 'e2e.failed', source: 'e2e', severity: 'error', scenario: r.id, location: at, message }, `✖ ${message}\n  ${where}\n  повторить: ${r.repeat}`);
    } else if (r.status === 'error') {
      const message = `${r.id}${many}: ${step?.reason ?? r.reason}`;
      report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', scenario: r.id, location: at, message }, `✖ ${message}\n  ${where}\n  повторить: ${r.repeat}`);
    } else if (r.status === 'partial' || r.status === 'skipped') {
      if (r.status === 'skipped' && (stopped || interrupted)) continue;   // причина одна на всех и уже названа
      const reasons = [...new Set(r.steps.map(s => s.reason).filter(Boolean))], message = `${r.id}: проверен не полностью — ${reasons.join('; ') || r.reason || 'нет проверенных ожиданий'}`;
      report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', scenario: r.id, location: at, message }, `⚠ ${message}`);
    }
  }
  // обязательны сценарии, каждый шаг которых вызывается по сети: их частичный итог — пробел прогона, а не свойство проекта
  const gaps = results.filter(r => r.status === 'skipped' || r.status === 'partial' && r.steps.every(s => s.transport === 'network'));
  if (report.strict && (gaps.length || interrupted)) {
    const message = interrupted ? 'прогон прерван' : `проверены не полностью: ${gaps.map(g => g.id).join(', ')}`;
    report.add({ code: 'e2e.strict', source: 'e2e', severity: 'error', message }, `✖ --strict: ${message}`);
  } else if (interrupted) report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', message: 'прогон прерван' }, '✖ прогон прерван');
  if (cleanup.status === 'failed') report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', message: `уборка: ${cleanup.reason}` }, `✖ уборка: ${cleanup.reason}`);
}
const SOURCE = { response: 'ответ сервера', api: 'чтение через API', database: 'база', outbox: 'outbox', model: 'сверка с моделью' };

function list(catalog: E2EScenario[], selected: E2EScenario[]) {
  const scenarios = selected.map(x => ({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, applicable: x.applicable,
    required: x.steps.every(s => s.net), ...(x.reason && { reason: x.reason }),
    steps: x.steps.map(s => ({ operation: s.operation, kind: s.kind, transport: s.net ? 'network' : 'direct', ...(s.reason && { reason: s.reason }) })) }));
  for (const s of scenarios) report.log(`${s.applicable ? s.required ? '●' : '◐' : '○'} ${s.id}${s.reason ? ` — ${s.reason}` : s.required ? '' : ` — ${s.steps.find(y => y.reason)!.reason}`}`);
  report.log(`\nСценариев: ${selected.length} из ${catalog.length}; ● по сети: ${scenarios.filter(s => s.required).length}; ◐ часть шагов: ${scenarios.filter(s => s.applicable && !s.required).length}; ○ не через сеть: ${scenarios.filter(s => !s.applicable).length}`);
  return { schemaVersion: 1, catalog: catalog.length, selected: selected.length, scenarios };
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

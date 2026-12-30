// specscript e2e — бизнес-сценарии через работающий сервер: отдельный процесс, настоящие запросы, своя база Postgres.
//   --list                 план без запуска: какие сценарии идут по сети, какие нет и почему
//   --http                 прогон по сети (так же и без флага)
//   --scenario id          только этот сценарий (можно несколько раз)
//   --main ./cmd/<имя>     main проекта вместо тестового сервера: часы и проходы таймеров — от прогона
//   --routes <файл>       с --main: маршруты, которые пишет проект (api.routes, @httpImpl), — адаптер e2e-routes.d.ts
//   --clock system         с --main: часы сервера, таймеры по расписанию
//   --no-background        с --main: без фоновых задач проекта (app.Options.Background)
//   --auth oidc            вход через Keycloak: токены учётных записей, сессия, отказы; заголовки выключены
//   --ui файл              действия — на экранах проекта в браузере; файл — адаптер экранов (e2e-ui.d.ts)
//   --tests режим          вместо сервера — тесты Go из сценариев: memory, http, postgres, postgres-http
//   --refusals             вместо сценариев — отказы, выведенные из модели: одно изменение успешного сценария и он сам
//   --races                вместо сценариев — два запроса сразу: заявленные гарантии одновременной работы и повтора
//   --events               с брокером: доставка событий из outbox в темы Kafka и аварии
//   --scenarios файл       сценарии из файла вместо spec/ (можно несколько раз); --keep-scenarios — копия рядом с отчётом
//   --strict               обязательные сценарии — проверены полностью; частичный, пропущенный или пустой прогон — ошибка
//   --affected --base рев. только сценарии, которых касаются изменения с этой ревизии; влияние неизвестно — все
//   --report-dir каталог   отчёт файлами: e2e.json и страница e2e.html
//   --replay отчёт         повторить то, что не прошло: сценарии, а после сбоя окружения или общей проверки — всю выборку
//   --merge отчёт          собрать готовые отчёты и прогон на модели в матрицу: e2e.html и matrix.json (флаг повторяется)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { stringify as stringifyYaml } from 'yaml';
import { analyzeModel } from './analyze-model.js';
import { opaqueOf, RACES, raceInfo, racesOf,            } from './e2e-races.js';
import { changedText, KINDS, refusalsOf,               } from './e2e-refusals.js';
import { loadScenarioSet,                      } from './check.js';
import { compileModel } from './compile-model.js';
import { consumers } from './events-contract.js';
import { InputError, reportFor } from './diagnostics.js';
import { markProblem, scenariosHash, testsProblem } from './generation.js';
import { authSchemes, httpEnabled } from './http.js';
import { loadIR, parseIR, resolveScenarioIds,         } from './lib.js';
import { goPath, loadProfile, projectOf } from './rel.js';
import { planDiff } from './plan-diff.js';
import { EnvironmentError, constructsOf, NAMES, planE2E, redact, summarize,                                       } from './e2e-plan.js';
import { mainEnv,              } from './e2e-process.js';
import { e2ePage,             } from './e2e-page.js';
import { candidateOf, revision } from './e2e-candidate.js';
import { bindSource, keepCopies, sourceOf,             } from './e2e-source.js';
import { MODES, otherTests, packageFailure, runTests, scenarioOf,           } from './e2e-tests.js';
import { checkOf, requiredOf, unmet } from './e2e-required.js';
import { routeInfo as routeInfoOf } from './e2e-routes.js';
import { buildMatrix, columnName, derivedRun, layerId, modelRun, rowsOf,             } from './matrix.js';
import { checkName, HALTED, layerOf, mismatch, outcomeOf, reportProblem, replayOf, replayProblem, verdict,                                                         } from './e2e-verdict.js';
import { affectedText } from './e2e-affected.js';
                                            
                                      
                                                       

const argv = process.argv.slice(3);   // [2] — снимок IR, его читают генераторы
const report = reportFor('e2e', argv.includes('--json'), argv.includes('--strict'));
const invalid = (message        )        => { throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message }); };
const progress = (s        ) => { process.stderr.write(s + '\n'); };   // ход прогона — не в отчёт
const show = (v         ) => { const s = JSON.stringify(v, (_, x) => typeof x === 'bigint' ? String(x) : x) ?? 'нет'; return s.length > 300 ? s.slice(0, 300) + '…' : s; };

async function main() {
  let opt;
  try {
    ({ values: opt } = parseArgs({ args: argv, options: { json: { type: 'boolean' }, strict: { type: 'boolean' }, list: { type: 'boolean' }, http: { type: 'boolean' },
      scenario: { type: 'string', multiple: true }, scenarios: { type: 'string', multiple: true }, 'keep-scenarios': { type: 'boolean' }, 'report-dir': { type: 'string' }, main: { type: 'string' }, clock: { type: 'string' }, 'no-background': { type: 'boolean' }, auth: { type: 'string' }, events: { type: 'boolean' }, ui: { type: 'string' }, tests: { type: 'string' }, refusals: { type: 'boolean' }, values: { type: 'string' }, races: { type: 'boolean' }, routes: { type: 'string' }, trace: { type: 'boolean' }, merge: { type: 'string', multiple: true }, replay: { type: 'string' }, affected: { type: 'boolean' }, base: { type: 'string' } } }));
  } catch (e) { return invalid((e         ).message); }
  // черновики вне spec/: до решения человека сценарием проекта они не становятся
  if (opt.scenarios && (opt.affected || opt.merge || opt.tests)) invalid('--scenarios берёт сценарии из файлов вместо spec/: с --affected, --merge и --tests не сочетается');
  if (opt['keep-scenarios'] && !(opt.scenarios || opt.replay !== undefined)) invalid('--keep-scenarios сохраняет рядом с отчётом файлы из --scenarios: без них не нужен');
  if (opt['keep-scenarios'] && !opt['report-dir']) invalid('--keep-scenarios: укажите --report-dir — куда сохранить');
  if (!opt.affected !== (opt.base === undefined)) invalid('--affected и --base <ревизия> указываются вместе');
  if (opt.affected && (opt.scenario || opt.merge || opt.replay !== undefined)) invalid('--affected сам выбирает сценарии: с --scenario, --merge и --replay не сочетается');
  // план выбора зависит от условий прогона, поэтому с --affected их можно указать и для --list
  if (opt.list && (opt.strict || opt['report-dir'] || !opt.affected && (opt.http || opt.main || opt.auth || opt.events || opt.ui || opt.tests))) invalid('--list показывает план и не запускает прогон: с --http, --main, --auth, --events, --ui, --tests, --strict и --report-dir не сочетается');
  let replay                                                 ;
  if (opt.replay !== undefined) {
    const other = ['list', 'http', 'main', 'clock', 'no-background', 'auth', 'events', 'ui', 'tests', 'refusals', 'races', 'trace', 'values', 'scenario', 'merge'].filter(k => (opt       )[k] !== undefined);
    if (other.length) invalid(`--replay берёт сценарии и условия из отчёта: с --${other.join(', --')} не сочетается`);
    const from = readReport('--replay', opt.replay);
    replay = { path: opt.replay, report: from.report };
    if (opt['report-dir'] && resolve(opt['report-dir']) === resolve(dirname(from.file))) invalid('--report-dir: новый отчёт заменил бы исходный — укажите другой каталог');
    const bound = bindSource(from.report.run.source, opt.scenarios, from.file);
    if ('problem' in bound) throw new InputError({ code: 'e2e.snapshot', source: 'e2e', severity: 'error', message: `--replay ${opt.replay}: ${bound.problem}` });
    opt.scenarios = bound.paths;
    if (from.report.outcome?.strict) report.strict = true;   // исходный прогон требовал полной проверки
    const { args } = replay.report.run, bad = `--replay ${opt.replay}: в отчёте нет условий прогона (run.args): он снят до 1.30.0`;
    if (!Array.isArray(args)) return invalid(bad);
    try { Object.assign(opt, parseArgs({ args, options: { main: { type: 'string' }, clock: { type: 'string' }, 'no-background': { type: 'boolean' }, auth: { type: 'string' }, events: { type: 'boolean' }, ui: { type: 'string' }, tests: { type: 'string' }, refusals: { type: 'boolean' }, values: { type: 'string' }, races: { type: 'boolean' }, routes: { type: 'string' }, trace: { type: 'boolean' } } }).values); } catch { return invalid(bad); }
  }
  if (opt.merge) {
    const other = ['list', 'http', 'main', 'clock', 'no-background', 'auth', 'events', 'ui', 'tests', 'refusals', 'races', 'trace', 'values', 'scenario'].filter(k => (opt       )[k] !== undefined);
    if (other.length) invalid(`--merge собирает готовые отчёты: с --${other.join(', --')} не сочетается`);
    if (!opt['report-dir']) invalid('--merge: укажите --report-dir — куда записать матрицу');
  }
  if (opt.auth !== undefined && opt.auth !== 'headers' && opt.auth !== 'oidc') invalid(`--auth ${opt.auth}: headers (по умолчанию) или oidc`);
  if (opt.clock !== undefined && opt.clock !== 'system' && opt.clock !== 'scenario') invalid(`--clock ${opt.clock}: scenario (по умолчанию) или system`);
  if ((opt.clock || opt['no-background']) && !opt.main) invalid('--clock и --no-background настраивают штатный сервер: нужен --main');
  const oidc = opt.auth === 'oidc';
  if (opt.ui && opt.http) invalid('--ui и --http — разные прогоны: выберите один');
  if (opt.tests !== undefined && !Object.hasOwn(MODES, opt.tests)) invalid(`--tests ${opt.tests}: ${Object.keys(MODES).join(', ')}`);
  if (opt.tests && (opt.http || opt.ui || opt.main || opt.auth || opt.events)) invalid('--tests запускает тесты Go вместо сервера: с --http, --ui, --main, --auth и --events не сочетается');
  if (opt.refusals && (opt.ui || opt.tests || opt.events || opt.affected)) invalid('--refusals проверяет решения сервера: с --ui, --tests, --events и --affected не сочетается');
  if (opt.races && (opt.ui || opt.tests || opt.events || opt.affected || opt.refusals || opt.main || opt.auth)) invalid('--races работает с тестовым сервером и заголовками участника: с --main, --auth, --ui, --tests, --events, --refusals и --affected не сочетается');
  if (opt.routes !== undefined && !opt.main) invalid('--routes проверяет маршруты, которые пишет проект: их обслуживает штатный сервер — добавьте --main ./cmd/<имя>');
  if (opt.routes !== undefined && (opt.ui || opt.events || opt.affected || opt.refusals || opt.list)) invalid('--routes — отдельный прогон: с --ui, --events, --refusals, --affected и --list не сочетается');
  if (opt.values !== undefined && (opt.tests || opt.races || opt.list)) invalid('--values показывает значения полей, которые изменила команда: с --tests, --races и --list не сочетается');
  if (opt.trace && (opt.main || opt.tests || opt.races)) invalid('--trace наблюдает тестовый сервер, запрос за запросом: с --main, --tests и --races не сочетается');
  const tests = opt.tests                    , needs = tests ? MODES[tests] : { http: true, pg: true };
  const model = await compileModel(report);
  if (!model) return;
  const profile = loadProfile();
  if (needs.pg && profile.storage?.kind !== 'postgres' || needs.http && !httpEnabled(profile))
    invalid(tests ? `--tests ${tests}: в profile.yaml нет ${needs.pg && profile.storage?.kind !== 'postgres' ? 'storage.kind: postgres' : 'api.kind: http'}` : 'e2e нужны storage.kind: postgres и api.kind: http в profile.yaml');
  let ir    ;
  const stale = (message        )        => { throw new InputError({ code: 'e2e.snapshot', source: 'e2e', severity: 'error', message: `${message}; выполните specscript gen` }); };
  const current = parseIR(JSON.stringify(model.ir), 'текущая модель');
  try { ir = loadIR('out/model.ir.json'); } catch (e) { return stale((e         ).message); }
  if (planDiff(ir, current).some(x => x.category !== 'description')) stale('снимок IR устарел');
  const mark = markProblem(current);
  if (mark) stale(mark);

  const files = loadScenarioSet(report, opt.scenarios ?? [], ir);
  if (report.summary.errors) return;
  // тесты Go построены из других сценариев: их успех о текущих ничего не говорит — до базы и запуска
  const outdated = tests && !opt.list ? testsProblem(scenariosHash(files.map(f => f.path))) : undefined;
  if (outdated) throw new InputError({ code: 'e2e.staleTests', source: 'e2e', severity: 'error', message: `${outdated}; выполните specscript gen` });
  const legends = new Map                                  ();   // id домена → как записан в сценарии
  for (const f of files) for (const [id, x] of resolveScenarioIds(ir, f)) if (legends.set(id, x.legend) && x.errors.length)
    throw new InputError({ code: 'scenario.check', source: 'scenario', severity: 'error', message: `${id}: ${x.errors[0]}`, scenario: id });
  const { stepScenarios } = await import('./emit-go-tests.js');
  let catalog = planE2E(ir, files, stepScenarios, opt.events && !opt.main ? consumers(ir, profile) : []), refusals                      ;
  if (opt.refusals) {
    refusals = refusalsOf(ir, legends, catalog, analyzeModel(ir), profile);
    for (const s of refusals.skipped) report.log(`○ ${s.what} (от ${s.scenario}) — ${s.reason}`);
    if (!refusals.list.length) invalid('--refusals: отказов вывести не из чего — нужен успешный сценарий из одной команды, доступной по HTTP');
    catalog = [...refusals.controls, ...refusals.list.map(x => x.scenario)];
    // сценарий — всё, что из него выведено; отказ — он сам; контроль — всегда рядом
    if (opt.scenario) for (const id of [...opt.scenario]) {
      const own = refusals.list.filter(x => x.refusal.id === id || x.refusal.from === id);
      if (own.length) opt.scenario.push(...own.flatMap(x => [x.refusal.id, x.refusal.control]));
      else if (!catalog.some(x => x.id === id)) invalid(`--refusals: из сценария ${id} отказ не выведен — нужна успешная команда по HTTP, а такой же отказ не должен уже быть у другого сценария (список — --list)`);
    }
    if (opt.scenario) opt.scenario = [...new Set(opt.scenario)].filter(id => catalog.some(x => x.id === id));
  }
  let races                   ;
  if (opt.races) {
    races = racesOf(ir, catalog, profile, opaqueOf(ir));
    for (const s of races.skipped) report.log(`○ ${s.what} (от ${s.scenario}) — ${s.reason}`);
    if (!races.list.length) invalid('--races: проверять нечего — нужен успешный сценарий из одной команды, доступной по HTTP');
    catalog = races.list;
    if (opt.scenario) opt.scenario = [...new Set(opt.scenario.flatMap(id => { const own = catalog.filter(x => x.id === id || x.race .from === id).map(x => x.id); return own.length ? own : invalid(`--races: из сценария ${id} проверка не выведена (список — --list)`); }))];
  }
  let ways                           ;
  if (opt.routes !== undefined) {
    const { loadRoutes, routeCases } = await import('./e2e-routes.js');
    try { ways = catalog = routeCases(ir, profile, catalog, await loadRoutes(opt.routes), opt.routes); } catch (e) { if (e instanceof EnvironmentError) invalid(e.message); throw e; }
    if (!ways.length) invalid('--routes: проверять нечего — в профиле нет api.routes, в модели нет @httpImpl');
    if (opt.scenario) opt.scenario = [...new Set(opt.scenario.flatMap(id => { const own = ways .filter(x => x.id === id || x.route .from === id).map(x => x.id); return own.length ? own : invalid(`--routes: сценарий ${id} не проверяет ни один маршрут`); }))];
  }
  for (const id of opt.scenario ?? []) if (!catalog.some(x => x.id === id)) invalid(`нет сценария ${id}`);
  const was = replay?.report.run.source;   // файлы те же (bindSource), имена — исходного прогона
  let source         = was?.kind === 'files' ? { kind: 'files', files: was.files.map(({ copy: _, ...f }) => f) } : sourceOf(opt.scenarios);
  // имя вместо пути: в отчёт не попадает, где файл лежал; на экране — как есть
  const local = new Map                ();
  if (source.kind === 'files') for (const [i, f] of source.files.entries()) { local.set(f.name, opt.scenarios [i]); for (const x of catalog) if (x.file === opt.scenarios [i]) x.file = f.name; }
  const candidate = candidateOf(ir, files.map(f => f.path), source);
  if (replay) {
    // код проекта мог измениться: повтор после исправления — для этого он и нужен
    const { code: _, ...now } = candidate, why = replayProblem(replay.report, now);
    if (why) throw new InputError({ code: 'e2e.snapshot', source: 'e2e', severity: 'error', message: `--replay ${replay.path}: ${why}; повторите прогон без --replay` });
    const plan = replayOf(replay.report);
    if ('none' in plan) { report.log('Повторять нечего: исходный прогон прошёл'); return { schemaVersion: 2, replayed: 0 }; }
    if ('impossible' in plan) throw new InputError({ code: 'e2e.environment', source: 'e2e', severity: 'error', message: `--replay ${replay.path}: ${plan.impossible}` });
    if (plan.left !== undefined) report.log(`⚠ исходный прогон не убрал за собой: ${plan.left}. Повтор этого не исправит`);
    report.log(plan.ids ? `Повтор: сценариев ${plan.ids.length}` : 'Повтор: все сценарии, как в исходном прогоне');
    opt.scenario = plan.ids && refusals ? [...new Set([...plan.ids, ...refusals.list.filter(x => plan.ids .includes(x.refusal.id)).map(x => x.refusal.control)])] : plan.ids;
  }
  const choice = opt.affected ? await choose(opt.base , { ir, profile, files, catalog, on: { ui: opt.ui, main: opt.main, oidc, events: opt.events, tests } }, opt['report-dir']) : undefined;
  if (choice && !opt.list) {
    if (choice.status === 'unchanged' || choice.status === 'irrelevant') return { schemaVersion: 2, affected: choice };
    if (choice.status === 'uncovered') { const message = `изменения подтвердить нечем: ${choice.gaps.map(g => `${g.operation} — ${g.reason}`).join('; ') || 'ни один сценарий их не касается'}`; report.add({ code: 'e2e.emptySelection', source: 'e2e', severity: 'error', message }, `✖ ${message}`); return { schemaVersion: 2, affected: choice }; }
  }
  if (choice && choice.status !== 'full') opt.scenario = choice.scenarios.map(s => s.id);
  const selected = opt.scenario ? catalog.filter(x => opt.scenario .includes(x.id)) : catalog;
  if (!catalog.length) invalid('в проекте нет сценариев');
  if (opt.merge) return merge(opt.merge, opt['report-dir'] , candidate, ir, catalog, files);
  if (opt.list && refusals) return refusalList(refusals, new Set(selected.map(x => x.id)));
  if (opt.list && races) return raceList(races, selected);
  if (opt.list) return { ...list(ir, catalog, selected), ...(choice && { affected: choice }) };

  // поле — «Агрегат.поле», только целиком и по имени: шаблон или весь агрегат показал бы и то, о чём не подумали
  const values = new Set((opt.values?.split(',') ?? []).map(x => x.trim()));
  for (const x of values) { const [a, f, ...rest] = x.split('.'); if (rest.length || !Object.hasOwn(ir.aggregates, a) || !Object.hasOwn(ir.aggregates[a].fields, f ?? '')) invalid(`--values ${x}: нет такого поля — перечислите «Агрегат.поле» через запятую`); }
  if (opt.events && profile.events?.broker !== 'kafka') invalid('--events: в профиле нет events.broker: kafka');
  const main = opt.main === undefined ? undefined : await mainOf(opt.main, ir, oidc, opt.clock, !opt['no-background']);
  if (oidc && !authSchemes(profile, ir)?.some(s => s.kind === 'oidc')) invalid('--auth oidc: в api.auth профиля нет схемы kind: oidc');
  const { newRunId, startEnv } = await import('./e2e-env.js');
  const id = newRunId(), started = new Date(), began = performance.now();
  const results                   = [];
  let cleanup          = { status: 'done' }, close                                      , fatal                    , phase                   = 'prepare', interrupted = false;
  const stop = () => { if (interrupted) return; interrupted = true; progress('Прерван: останавливаю процессы и удаляю базу'); void close?.(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const environment                          = tests ? { transport: needs.http ? 'handler' : 'call', storage: needs.pg ? 'postgres' : 'memory', auth: 'none', events: 'outbox', server: 'test', clock: 'controlled', ids: 'scenario', background: 'off' } : { transport: opt.ui ? 'browser' : 'tcp', storage: 'postgres', auth: oidc ? 'oidc' : 'headers', ...(oidc && { provider: 'keycloak' }), events: opt.events ? 'kafka' : 'outbox',
    ...(opt.refusals && { cases: 'refusals' }), ...(opt.races && { cases: 'races' }), ...(ways && { cases: 'routes' }), ...(opt.trace && { trace: true }), ...(main ? { server: 'project', main: main.pkg, clock: main.clock === 'scenario' ? 'controlled' : 'system', ids: 'database', background: [...(main.clock === 'system' ? ['timers'] : []), ...(opt.events ? ['relay'] : []), ...(main.background ? ['project'] : [])].join(', ') || 'off' } : { server: 'test', clock: 'controlled', ids: 'scenario', background: opt.events ? 'relay' : 'off' }) };
  const args = [...(tests ? ['--tests', tests] : []), ...(opt.ui ? ['--ui', opt.ui] : []), ...(main ? ['--main', main.pkg, ...(opt.clock === 'system' ? ['--clock', 'system'] : []), ...(main.background ? [] : ['--no-background'])] : []), ...(oidc ? ['--auth', 'oidc'] : []), ...(opt.events ? ['--events'] : []), ...(opt.routes !== undefined ? ['--routes', opt.routes] : []), ...(opt.trace ? ['--trace'] : []), ...(values.size ? ['--values', [...values].join(',')] : []), ...(opt.refusals ? ['--refusals'] : []), ...(opt.races ? ['--races'] : [])];
  const own = source.kind === 'files' ? source.files.flatMap(f => ['--scenarios', f.name]) : [];
  const repeat = (id        ) => `npx specscript e2e ${[...(opt.ui || tests ? [] : ['--http']), ...args, ...own].join(' ')} --scenario ${id}`;
  const runnable = selected.filter(x => x.applicable && !x.route?.missing);
  let unclean           = [];
  let stopped                     , checks                           , delivery                     , others                     , ui                ;
  try {
    if (tests) {
      progress(`Тесты Go: ${columnName({ environment })}`);
      // выбор по изменениям пропускает только сценарии, которых изменения не касаются: ручные тесты к модели не привязаны
      const ev = await runTests(tests, goPath(), !opt.scenario ? {} : choice ? { skip: catalog.filter(x => !selected.includes(x)) } : { only: selected }, id, c => { close = c; });
      phase = 'tests';
      for (const x of selected) results.push(scenarioOf(x, ev, needs.http, { id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, required: true, repeat: repeat(x.id), durationMs: 0 }));
      others = [...(!opt.scenario || choice ? otherTests(ev, catalog) : []), ...packageFailure(ev)];
      if (!others.length && opt.scenario) others = undefined;
    } else {
    const { runner } = await import('./e2e-run.js');
    if (opt.ui && runnable.length) ui = await (await import('./e2e-ui.js')).loadUi(ir, opt.ui, opt['report-dir']);
    const login = oidc && runnable.length ? await (await import('./e2e-auth.js')).keycloak(ir, id, profile.api?.basePath ?? '') : undefined;
    const env = runnable.length ? await startEnv(id, runnable, progress, c => { close = c; }, main, login, opt.events ? kafkaBrokers() : undefined, ui, !!opt.trace) : undefined;
    if (env) { environment.schema = env.schema; unclean = env.unclean; }
    if (env?.control?.ids) environment.ids = 'scenario';
    const http = env && runner(ir, env, repeat, login, ui, !!opt.trace, values), run = http?.run;
    if (env) progress(`Сервер и база готовы за ${Math.round(performance.now() - began)} мс, сценариев через сервер: ${runnable.length}`);
    phase = 'scenario';
    for (const x of selected) {
      const base = { id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, required: x.required, repeat: repeat(x.id), durationMs: 0, steps: [] };
      if (!x.applicable) { results.push({ ...base, repeat: '', status: 'not_applicable', reason: x.reason }); continue; }
      if (x.route?.missing) { results.push({ ...base, status: 'skipped', reason: x.route.missing }); continue; }
      if (interrupted || fatal) { results.push({ ...base, status: 'skipped', reason: interrupted ? HALTED.interrupted : `${HALTED.stopped}: ${fatal .split('\n')[0]}` }); continue; }
      try { results.push(await run (x, runnable.indexOf(x))); }
      catch (e) {
        const reason = redact((e         ).message);
        results.push({ ...base, status: interrupted ? 'skipped' : 'error', reason: interrupted ? HALTED.interrupted : reason });
        // стенд или сервер больше не отвечают по порядку: остальные сценарии недостоверны
        if (!interrupted && !/^стенд: подготовка/.test(reason)) fatal = reason;
      }
    }
    phase = 'access';
    if (login && !interrupted && !fatal) checks = await http .access(runnable);
    phase = 'delivery';
    if (opt.events && http && !interrupted && !fatal) delivery = await http.crashes(runnable);
    }
  } catch (e) {
    fatal = interrupted ? undefined : redact((e         ).message);
    if (fatal) stopped = { phase, message: fatal };
    if (fatal) report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', message: fatal }, `✖ ${fatal}`);
  } finally { await ui?.close().catch(() => { /* браузер уже закрыт */ }); if (close) cleanup = await close(); }
  // окружение не запустилось: выбранные сценарии остаются в отчёте и в знаменателе
  for (const x of selected.slice(results.length)) results.push({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, required: x.required, repeat: x.applicable ? repeat(x.id) : '', durationMs: 0, steps: [],
    ...(x.applicable ? { status: 'skipped', reason: interrupted ? HALTED.interrupted : HALTED.prepare } : { status: 'not_applicable', reason: x.reason }) });
  for (const why of new Set(unclean)) { const n = unclean.filter(x => x === why).length, message = `штатный сервер: ${why}${n > 1 ? ` (остановок: ${n})` : ''}`; report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', message }, `⚠ ${message}`); }
  process.off('SIGINT', stop); process.off('SIGTERM', stop);

  // отказ без успешного контроля ничего не доказывает: сервис мог отказать по другой причине
  if (refusals) { const by = new Map(results.map(r => [r.id, r])); for (const { refusal: y } of refusals.list) { const r = by.get(y.id), c = by.get(y.control); if (r?.status === 'passed' && c?.status !== 'passed') Object.assign(r, { status: 'partial', reason: `контроль ${y.control} не прошёл: причина отказа не подтверждена` }); } }
  const operations = new Map(catalog.map(x => [x.id, operationsOf(x)]));
  for (const r of results) r.operations = operations.get(r.id);
  // у маршрута без проверки шагов нет: операции — из его объявления
  for (const x of ways ?? []) { const r = results.find(y => y.id === x.id); if (r) r.operations = x.route .operations.map(o => ({ name: o.split('.')[1], role: (x.steps[0]?.sc       )?.when?.actor ?? '' })); }
  const summary = summarize(catalog.length, results), full = !opt.scenario;
  const required = full ? requiredOf(ir, profile).filter(n => n.layer === layerId({ environment })) : [];
  if (cleanup.reason) cleanup = { ...cleanup, reason: redact(cleanup.reason) };
  if (fatal && !stopped) stopped = { phase: 'scenario', message: fatal };
  const total          = { ...verdict({ required, full, scenarios: results, access: checks, delivery, tests: others, stopped, interrupted, cleanup }), strict: report.strict };
  if (opt['keep-scenarios'] && opt['report-dir']) source = keepCopies(source, opt.scenarios ?? [], opt['report-dir']);
  const result = {
    schemaVersion: 2, outcome: total, selection: { full, ...(!full && { ids: opt.scenario }), ...(choice && { affected: choice }) },
    run: { id, startedAt: started.toISOString(), durationMs: Math.round(performance.now() - began), interrupted, ...(stopped && { stopped }), cleanup, ...(unclean.length && { unclean: [...new Set(unclean)] }), args, source, ...(replay && { replayOf: replay.report.run.id }), ...revision(), ...(candidate.code && { code: candidate.code }) },
    model: candidate.model, scenariosHash: candidate.scenarios, tools: candidate.tools, environment,
    layers: { [tests ? 'tests' : opt.ui ? 'ui' : 'http']: summary, ...(checks && { access: checkSummary(checks) }), ...(delivery && { delivery: checkSummary(delivery) }) },
    ...(checks && { access: checks }), ...(delivery && { delivery }), ...(others && { tests: others }), ...(refusals && { refusals: refusals.list.map(x => x.refusal).filter(y => results.some(r => r.id === y.id)) }), ...(ways && { routes: selected.map(x => routeInfoOf(x.route )) }), ...(required.length && { required }), ...(races && { races: selected.map(x => raceInfo(x.race )) }), scenarios: results,
  };
  checksOutcome((checks ?? []).map(c => ({ ...c, check: checkName('access', c) })), full);
  checksOutcome((others ?? []).filter(c => c.status === 'failed').map(c => ({ ...c, check: checkName('tests', c) })), full);
  checksOutcome((delivery ?? []).map(c => ({ ...c, check: checkName('delivery', c) })), full);
  reportDir = opt['report-dir'];
  outcome(results, cleanup, interrupted, !!fatal, local);
  for (const x of total.reasons) if (x.phase === 'selection') selectionOutcome(x); else if (x.phase === 'required') requiredOutcome(x);
  if (!full) for (const x of results) if (x.status === 'not_applicable' && total.reasons[0]?.code !== 'e2e.emptySelection') report.log(`○ ${x.id} — ${x.reason}`);
  report.log(`\nСценариев: ${summary.selected} из ${summary.catalog}; ${opt.ui ? 'на экранах' : tests ? columnName({ environment }) : 'через сервер'}: ${summary.applicable}; полностью прошли: ${summary.statuses.passed}` +
    (summary.passedShare === null ? '' : ` (${Math.floor(summary.passedShare * 1000) / 10}%)`));
  report.log((['failed', 'error', 'partial', 'skipped', 'not_applicable']         ).filter(s => summary.statuses[s]).map(s => `${s !== 'not_applicable' ? NAMES[s] : opt.ui ? 'не на экранах' : tests ? 'не по HTTP' : NAMES[s]}: ${summary.statuses[s]}`).join('; ') || 'Пропусков и сбоев нет');
  report.log(`Проверено ожиданий: ${summary.expectations.passed + summary.expectations.failed}, расхождений: ${summary.expectations.failed}`);
  for (const [name, xs] of [['Проверки входа', checks], ['Аварии доставки', delivery], ['Другие тесты пакета', others?.length ? others : undefined]]         ) if (xs) { const s = checkSummary(xs); report.log(`${name}: ${s.passed} из ${xs.length}${s.skipped ? `, пропущено: ${s.skipped}` : ''}`); }
  if (races) { report.log('\nОдновременные запросы, прошли из проверенных:'); for (const [k, name] of Object.entries(RACES)) { const xs = results.filter(r => selected.find(x => x.id === r.id)?.race .kind === k); if (xs.length) report.log(`  ${name}: ${xs.filter(r => r.status === 'passed').length} из ${xs.length}`); } }
  if (refusals) refusalText(refusals, results).forEach(l => report.log(l));
  if (opt['report-dir'] && refusals) {
    mkdirSync(opt['report-dir'], { recursive: true });
    writeFileSync(join(opt['report-dir'], 'refusals.yaml'), draftFile(refusals, new Set(results.map(r => r.id))));
  }
  if (opt['report-dir']) {
    mkdirSync(opt['report-dir'], { recursive: true });
    const path = join(opt['report-dir'], 'e2e.json');
    writeFileSync(path, JSON.stringify(result, big, 2) + '\n');
    const own = JSON.parse(JSON.stringify(result, big))             ;
    writePage(opt['report-dir'], [{ report: own, dir: '' }], total, buildMatrix({ project: projectOf(profile).name, now: candidate, rows: rowsOf(ir, catalog, files).rows, runs: [{ report: own }] }));
    report.log(`Отчёт: ${path}, ${join(opt['report-dir'], 'e2e.html')}`);
  }
  if (interrupted) setImmediate(() => { process.exitCode = 130; });
  return JSON.parse(JSON.stringify(result, big));
}

// Выбор по изменениям: план — в журнал и файлом; пробелы — замечаниями, прогон они не останавливают
async function choose(base        , now     , dir                    ) {
  const { affectedSince } = await import('./e2e-changes.js');
  let x                                  ;
  try { x = affectedSince(base, now); } catch (e) { return invalid(`--base: ${(e         ).message}`); }
  affectedText(x, base).forEach(l => report.log(l));
  for (const g of x.gaps) { const message = `${g.operation}: ${g.reason}${g.change === g.operation ? '' : ` (${g.change})`}`; report.add({ code: 'e2e.uncovered', source: 'e2e', severity: 'warning', message }, `⚠ ${message}`); }
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'affected.json'), JSON.stringify(x, big, 2) + '\n'); }
  return x;
}

let reportDir                    ;
// выполнять было нечего или ничего не проверено: явная выборка — ошибка всегда, весь каталог — только с --strict
function selectionOutcome({ code, message }        ) {
  if (code === 'e2e.emptySelection') return report.add({ code, source: 'e2e', severity: 'error', message }, `✖ ${message}`);
  report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', message }, `⚠ ${message}`);
  if (report.strict) report.add({ code: 'e2e.strict', source: 'e2e', severity: 'error', message }, `✖ --strict: ${message}`);
}
const requiredOutcome = ({ message }        ) => report.add({ code: 'e2e.required', source: 'e2e', severity: 'error', message: `обязательная проверка: ${message}` }, `✖ обязательная проверка: ${message}`);
const checkSummary = (xs         ) => Object.fromEntries((['passed', 'failed', 'skipped']         ).map(s => [s, xs.filter(x => x.status === s).length]));
// full — прогнаны все сценарии: тогда пропуск проверки — пробел, а не следствие выборки
function checksOutcome(xs         , full         ) {
  for (const x of xs) {
    const name = x.check;
    if (x.status === 'failed') { const message = `${name} — ожидалось «${x.expected}», получено «${x.actual}»`; report.add({ code: 'e2e.failed', source: 'e2e', severity: 'error', ...(x.scenario && { scenario: x.scenario }), message }, `✖ ${message}`); }
    if (x.status === 'skipped') { const message = `${name} — не проверено: ${x.reason}`; report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', message }, `⚠ ${message}`); }
  }
  const gaps = xs.filter(x => x.status === 'skipped').map(x => x.check);
  if (report.strict && full && gaps.length) { const message = `не проверено: ${gaps.join(', ')}`; report.add({ code: 'e2e.strict', source: 'e2e', severity: 'error', message }, `✖ --strict: ${message}`); }
}

const big = (_        , x         ) => typeof x === 'bigint' ? String(x) : x;

// Замечания и ошибки по итогам: первое расхождение сценария, где он записан, как повторить.
function outcome(shown                  , cleanup         , interrupted         , stopped         , local                             ) {
  // внешний файл сценариев: в отчёте — имя, здесь — путь, по которому его открыли
  const results = !local.size ? shown : shown.map(r => ({ ...r, source: { ...r.source, file: local.get(r.source.file) ?? r.source.file }, repeat: [...local].reduce((s, [name, path]) => s.replace(`--scenarios ${name} `, () => `--scenarios ${path} `), r.repeat) }));
  const common = new Map                ();
  // --values: разрешённые поля, которые изменил шаг
  for (const r of results) for (const s of r.steps) for (const c of s.data?.changes ?? []) for (const [f, v] of Object.entries(c.values ?? {}))
    report.log(`  ${r.id}${r.steps.length > 1 ? `, шаг ${s.step}` : ''}: ${c.aggregate}.${f} ${c.kind === 'added' ? 'создано' : `${show(v.before)} →`} ${show(v.after)}`);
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
      const reasons = [...new Set(r.steps.map(s => s.reason ?? s.observations.find(o => o.status === 'skipped')?.reason).filter(Boolean))], message = `${r.id}: проверен не полностью — ${reasons.join('; ') || r.reason || 'нет проверенных ожиданий'}`;
      // в этих условиях полностью проверить нельзя: таких много и причина общая — одной строкой, поштучно они в JSON
      if (!r.required) { const why = reasons.join('; ') || r.reason ; common.set(why, (common.get(why) ?? 0) + 1); }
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
async function mainOf(pkg        , ir    , oidc         , clock                    , background         ) {
  const profile = loadProfile(), project = projectOf(profile), path = pkg.startsWith('./') ? pkg : `./${pkg}`;
  if (path.split('/').includes('..') || !existsSync(join(goPath(), path))) invalid(`--main ${pkg}: нет такого пакета в каталоге ${goPath()} (например ./cmd/${project.name})`);
  const schemes = authSchemes(profile, ir), headers = schemes?.find(s => s.kind === 'headers');
  if (!oidc) if (schemes && !headers || !schemes && profile.api?.actor) invalid('--main: участника сценария передают заголовки, а в api.auth нет схемы kind: headers');
  // свой запуск мимо go/app прогон не подменяет: у него системные часы, а просьба об управлении — ошибка
  const { usesApp } = await import('./e2e-control.js');   // читает снимок модели: до проверки снимка не загружается
  const own = usesApp(path, resolve(goPath()));
  if (!own && (clock === 'scenario' || !background)) invalid(`--main ${pkg}: точка запуска не использует пакет app — часами и фоновыми задачами прогон управлять не может`);
  return { pkg: path, env: mainEnv(profile, ir), clock: own && clock !== 'system' ? 'scenario'          : 'system'         , background };
}
function kafkaBrokers()         {
  if (process.env.SPEC_KAFKA_BROKERS) return process.env.SPEC_KAFKA_BROKERS;
  try { return execFileSync(join(process.env.SPEC_TOOLS , 'scripts/kafka.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
  catch (e) { throw new Error(`Kafka не запущена: нужен Docker или SPEC_KAFKA_BROKERS (${String((e       ).stderr ?? (e         ).message).trim()})`); }
}
const operationsOf = (x             ) => x.steps.map(s => { const sc      = s.sc; return { name: s.operation, role: (sc.when ?? sc.query ?? sc.read).actor           }; });
const url = (p        ) => p.split(sep).map(encodeURIComponent).join('/').replaceAll('%2E%2E', '..');
function writePage(dir        , columns          , total         , matrix        , absent           = []) {
  const to = (p        ) => url(relative(resolve(dir), resolve(p)));
  const book = existsSync('out/html/scenarios.html') ? to('out/html/scenarios.html') : undefined;
  writeFileSync(join(dir, 'e2e.html'), e2ePage(`${matrix.project}: ${columns.length > 1 ? 'матрица исполнения' : 'сценарии, ' + columnName(columns[0].report)}`, columns, matrix, { ...(book && { book }), source: to('.') ? to('.') + '/' : '' }, total, absent));
}
function readReport(flag        , p        )                                      {
  const file = p.endsWith('.json') ? p : join(p, 'e2e.json');
  let r     ;
  try { r = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return invalid(`${flag} ${p}: ${(e         ).message}`); }
  const problem = reportProblem(r);
  return problem ? invalid(`${flag} ${p}: ${problem}`) : { file, report: r };
}
// Матрица: прогон на модели и отчёты об одном кандидате — модели, сценариях, коде и инструментах. Другой отчёт виден как прежний, но в итог
// не входит. Сбой любого прогона — сбой матрицы: успех другого его не закрывает.
function merge(paths          , dir        , now                                , ir    , catalog               , files                   ) {
  const absent           = [], found                                                                 = [];
  let first         ;
  for (const p of paths) {
    try {
      const { file, report: r } = readReport('--merge', p), from = relative(resolve(dir), resolve(dirname(file)));
      if (found.some(c => isDeepStrictEqual(c.report, r))) { report.log(`${p}: тот же прогон указан повторно`); continue; }
      const twin = found.find(c => c.report.run.id === r.run.id);
      if (twin) invalid(`--merge ${p}: run.id — тот же прогон, что в ${twin.path}, а результаты другие`);
      found.push({ path: p, report: r, dir: from ? url(from) + '/' : '', total: outcomeOf(r), ...mismatch(r, now) });
    } catch (e) { first ??= e; absent.push((e         ).message.replace(/^--merge /, '')); }
  }
  if (!found.length) throw first;   // показывать нечего
  const reasons           = [], warn = (message        ) => report.add({ code: 'e2e.incomplete', source: 'e2e', severity: 'warning', message }, `⚠ ${message}`);
  const fail = (code                                                                                         , message        ) => { if (code !== 'e2e.strict') broken = true; report.add({ code, source: 'e2e', severity: 'error', message }, `✖ ${code === 'e2e.strict' ? '--strict: ' : ''}${message}`); };
  let broken = false;
  for (const message of absent) { reasons.push({ code: 'e2e.environment', phase: 'prepare', message: `нет отчёта: ${message}` }); fail('e2e.environment', `нет отчёта: ${message}`); }
  for (const c of found) if (c.stale ?? c.unsure) warn(`${c.path}: ${c.stale ? `${c.stale}, в матрице не учтён` : c.unsure}`);
  const live = found.filter(c => !c.stale), layered = live.filter(c => !derivedRun(c.report)), bad           = [];
  const rows = catalog.map(x => {
    const cells = layered.flatMap(c => c.report.scenarios.filter(s => s.id === x.id)), statuses = cells.map(s => s.status), due = cells.filter(s => s.required && s.status !== 'not_applicable');
    if (statuses.some(s => s === 'failed' || s === 'error' || s === 'blocked')) bad.push(x.id);
    return { id: x.id, statuses, passed: statuses.includes('passed'), passedAll: due.length > 0 && due.every(s => s.status === 'passed') };
  });
  for (const c of live) { const s = layerOf(c.report); report.log(`${columnName(c.report)}: полностью прошли ${s.statuses.passed} из ${s.applicable}`); }
  const passed = rows.filter(r => r.passed).length, passedAll = rows.filter(r => r.passedAll).length;
  report.log(`Прошли полностью хотя бы в одном прогоне: ${passed} из ${rows.length}; во всех, где обязательны: ${passedAll}`);
  if (bad.length) fail('e2e.failed', `не прошли: ${bad.join(', ')}`);
  const denied = live.flatMap(c => derivedRun(c.report) ? c.report.scenarios.filter(s => ['failed', 'error', 'blocked'].includes(s.status)).map(s => s.id) : []);
  if (denied.length) fail('e2e.failed', `случаи, выведенные из модели, не прошли: ${[...new Set(denied)].join(', ')}`);
  const open           = [];
  for (const c of live) {
    // обязательные проверки считаются по всем отчётам сразу, ниже
    c.total.reasons = c.total.reasons.filter(x => x.code !== 'e2e.required');
    const name = `${c.path} (${columnName(c.report)})`, common = c.total.reasons.filter(x => !x.scenario && x.code !== 'e2e.incomplete'), gaps = c.total.reasons.filter(x => x.code === 'e2e.incomplete');
    reasons.push(...c.total.reasons.map(x => ({ ...x, message: `${name}: ${x.message}` })));
    for (const x of common) fail(x.code                , `${name}: ${x.message}`);
    if (gaps.length) { open.push(name); warn(`${name}: проверено не полностью — ${gaps.slice(0, 5).map(x => x.scenario ?? x.message).join(', ')}${gaps.length > 5 ? ` и ещё ${gaps.length - 5}` : ''}`); }
  }
  if (!live.length) { const message = 'все отчёты устарели: подтверждать нечем'; reasons.push({ code: 'e2e.environment', phase: 'selection', message }); fail('e2e.snapshot', message); }
  if (report.strict && live.length < found.length) fail('e2e.strict', 'есть устаревшие отчёты');
  if (report.strict && open.length) fail('e2e.strict', `проверено не полностью: ${open.join(', ')}`);
  const at = new Date(), began = performance.now(), { rows: steps, evidence } = rowsOf(ir, catalog, files), model = modelRun(catalog, evidence, now, at.toISOString(), Math.round(performance.now() - began));
  if (model.outcome .status !== 'passed') { const message = `на модели не проходят: ${evidence.failed.join(', ')}`; reasons.push({ code: 'e2e.failed', phase: 'scenario', message }); fail('e2e.failed', message); }
  const ran = [{ report: model }, ...live], ids = (n                       ) => catalog.filter(x => operationsOf(x).some(o => o.name === n.operation.split('.')[1])).map(x => x.id);
  for (const u of unmet(requiredOf(ir, loadProfile()), l => { const xs = ran.filter(c => layerId(c.report) === l); return xs.length ? xs.flatMap(c => c.report.scenarios) : undefined; }, n => /-(routes|refusals|races)$/.test(n.layer) ? [] : ids(n))) {
    const r         = { code: 'e2e.required', phase: 'required', check: checkOf(u.need), message: u.message };
    reasons.push(r); requiredOutcome(r); broken = true;
  }
  // ошибка любого входа — не зелёный заголовок, даже если список причин о ней молчит
  const failed = broken || reasons.some(x => x.code !== 'e2e.incomplete');
  const total          = { status: failed ? 'failed' : reasons.length || live.length < found.length ? 'incomplete' : 'passed', strict: report.strict, reasons };
  mkdirSync(dir, { recursive: true });
  const matrix = buildMatrix({ project: projectOf(loadProfile()).name, now, revision: revision(), args: ['e2e', ...paths.flatMap(p => ['--merge', p]), '--report-dir', dir], outcome: total, rows: steps, runs: [{ report: model }, ...found] });
  writeFileSync(join(dir, 'matrix.json'), JSON.stringify(matrix, null, 1) + '\n');
  writePage(dir, [{ report: model, dir: '' }, ...found.filter(c => !derivedRun(c.report))], total, matrix, absent);
  report.log(`Матрица: ${join(dir, 'e2e.html')}, ${join(dir, 'matrix.json')}`);
  return { schemaVersion: 2, outcome: total, matrix: matrix.layers, runs: found.map(c => ({ path: c.path, name: columnName(c.report), ...(c.stale && { stale: c.stale }), ...(c.unsure && { unsure: c.unsure }), outcome: c.total, layers: c.report.layers })),
    ...(absent.length && { absent }), catalog: rows.length, passed, passedAll, failed: bad, failedRuns: live.filter(c => c.total.status === 'failed').map(c => c.path), scenarios: rows };
}
const SOURCE = { response: 'ответ сервера', api: 'чтение через API', database: 'база', outbox: 'outbox', broker: 'брокер', timer: 'таймер', ui: 'экран', model: 'сверка с моделью', simulator: 'симулятор', test: 'тест Go' };

function raceList(x       , selected               ) {
  const list = selected.map(s => raceInfo(s.race ));
  for (const y of list) report.log(`● ${y.id} — ${RACES[y.kind]}: ${[...new Set(y.operations)].join(' и ')} → ${y.expected}`);
  report.log(`\nСлучаев: ${list.length}`);
  return JSON.parse(JSON.stringify({ schemaVersion: 1, races: list, skipped: x.skipped }, big));
}
function refusalList(x          , ids             ) {
  const list = x.list.filter(y => ids.has(y.refusal.id)).map(({ refusal: { draft: _, ...y } }) => ({ ...y, change: changedText(y) }));
  for (const y of list) report.log(`● ${y.id} — ${y.operation}: ${y.change} → ${y.error}${y.address ? ` (${y.address})` : ''}; контроль ${y.control}`);
  report.log(`\nОтказов: ${list.length}, контрольных сценариев: ${new Set(list.map(y => y.control)).size}`);
  return JSON.parse(JSON.stringify({ schemaVersion: 1, refusals: list, skipped: x.skipped }, big));
}
function refusalText(x          , results                  ) {
  const by = new Map(results.map(r => [r.id, r.status])), own = x.list.filter(y => by.has(y.refusal.id));
  return ['\nОтказы из модели, прошли из проверенных:', ...Object.entries(KINDS).flatMap(([k, name]) => { const xs = own.filter(y => y.refusal.kind === k); return xs.length ? [`  ${name}: ${xs.filter(y => by.get(y.refusal.id) === 'passed').length} из ${xs.length}`] : []; })];
}
const draftFile = (x          , ids             ) => `# Черновики: отказы, выведенные из модели (specscript e2e --refusals). Это поведение модели, а не согласованное требование.\n# Нужный сценарий автор переносит в spec/ сам и проверяет, верен ли отказ.\n${stringifyYaml(x.list.filter(y => ids.has(y.refusal.id)).map(y => y.refusal.draft), { lineWidth: 0, aliasDuplicateObjects: false })}`;

function list(ir    , catalog               , selected               ) {
  const scenarios = selected.map(x => ({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, applicable: x.applicable,
    required: x.required, ...(x.reason && { reason: x.reason }),
    steps: x.steps.map(s => ({ operation: s.operation, kind: s.kind, transport: s.net ? 'network' : s.timer ? 'timer' : s.message ? 'broker' : 'direct', ...((s.reason ?? s.gap) && { reason: s.reason ?? s.gap }) })) }));
  for (const s of scenarios) report.log(`${s.applicable ? s.required ? '●' : '◐' : '○'} ${s.id}${s.reason ? ` — ${s.reason}` : s.required ? '' : ` — ${s.steps.find(y => y.reason)?.reason}`}`);
  report.log(`\nСценариев: ${selected.length} из ${catalog.length}; ● полностью: ${scenarios.filter(s => s.required).length}; ◐ часть шагов: ${scenarios.filter(s => s.applicable && !s.required).length}; ○ не через сервер: ${scenarios.filter(s => !s.applicable).length}`);
  const constructs = constructsOf(ir, selected);
  report.log('\nЧто есть в сценариях (всего · через сервер · полностью):');
  for (const c of constructs) report.log(`  ${c.name}: ${c.scenarios} · ${c.applicable} · ${c.required}`);
  return { schemaVersion: 1, catalog: catalog.length, selected: selected.length, constructs, scenarios };
}

try { const result = await main(); report.finish(result ? { result } : {}); }
catch (e) { report.error(e, 'e2e', 'e2e.environment'); report.finish(); }

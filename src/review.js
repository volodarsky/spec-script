// Команды ревью работают в памяти: даже при ошибке не подменяют снимок в out/.
import { compileModel } from './compile-model.js';
import { reportFor } from './diagnostics.js';
import { brokenGuarantees, executedOf, checksOf, loadScenarioSet, observationKeys, simulate } from './check.js';
import { parseIR,         } from './lib.js';
import { consumers } from './events-contract.js';
import { fingerprint } from './generation.js';
import { candidateOf } from './e2e-candidate.js';
import { mismatch,                } from './e2e-verdict.js';
import { matrixProblem,             } from './matrix.js';
import { exampleName, examplesByOperation, explain, explainText, where } from './review-model.js';
import { impact, relatedCommands } from './impact.js';
import { baseFile, baseProfile, baseSnapshot, baseSqlFiles, changedCommands, commitInfo, compareRuns, headInfo, migrationFiles, planDiff, resultText } from './plan-diff.js';
import { diffPage } from './diff-page.js';
import { changeReport } from './change-report.js';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { behaviorCommands, behaviorDiff, behaviorText,               } from './diff-behavior.js';
import { commandWords, wordsDiff, wordsText } from './diff-words.js';
import { limitsOf, limitsText } from './diff-limits.js';
import { structureDiff, structureText,                } from './diff-structure.js';
import { meaningDiff, meaningText,              } from './diff-meaning.js';
import { callChanges, callsText } from './diff-calls.js';
import { ownerOf } from './lib.js';
import { buildRel, goPath, loadProfile, migrationsOf, sqlDirOf,              } from './rel.js';
import { consequenceText } from './impact-effects.js';
import { commandCost, costText,                  } from './explain-cost.js';
import { baselineOf, comparedText, compareCost, grewText, inputsOf } from './cost-baseline.js';

const command = process.argv[2]                                              ;
const args = process.argv.slice(3);
const report = reportFor(command, args.includes('--json'));
const { log } = report;
const usage = { diff: '--base <ревизия> [--inputs scenarios] [--seed N] [--budget N] [--page <файл.html>] [--report-dir <каталог> [--against <quality.json>] [--matrix <каталог>]]', explain: 'Агрегат.Команда [--checks] [--scenario <id> --postgres [--step N] [--rounds N] [--was <отчёт.json>]]', impact: 'Агрегат.<поле | правило | Команда> или таблица.колонка' };
const show = (v         ) => v === undefined ? '—' : JSON.stringify(v);

function costOptions(params          )                                                     {
  if (!params.some(p => p.startsWith('--'))) return;
  const take = (name        ) => { const i = params.indexOf(name); return i < 0 ? undefined : params.splice(i, 2)[1] ?? ''; };
  const scenario = take('--scenario'), step = take('--step'), rounds = take('--rounds'), was = take('--was'), at = params.indexOf('--postgres'), whole = (s                    , most        ) => s === undefined || /^[1-9]\d*$/.test(s) && Number(s) <= most;
  if (at >= 0) params.splice(at, 1);
  if (!scenario || at < 0 || !whole(step, 1000) || !whole(rounds, 1000) || was === '' || was?.startsWith('-')) return 'bad';
  return { scenario, rounds: Number(rounds ?? 30), ...(step === undefined ? {} : { step: Number(step) }), ...(was === undefined ? {} : { was }) };
}

async function review() {
  const withChecks = command === 'explain' && args.includes('--checks');   // покрытие проверок команды — прогоном сценариев
  const params = args.filter(a => a !== '--json' && !(withChecks && a === '--checks'));
  // explain --scenario: замер команды в прогоне сценария; значения вынимаются, остальное — как обычно
  const measure = command === 'explain' ? costOptions(params) : undefined;
  // diff: --base <ревизия>, входы (--inputs neighbours|scenarios), seed и бюджет соседних входов (как explore)
  const opts                         = {};
  if (command === 'diff') for (let i = 0; i + 1 < params.length; i += 2) opts[params[i]] = params[i + 1];
  const number = (s                    , d        , max        ) => s === undefined ? d : /^\d+$/.test(s) && Number(s) <= max ? Number(s) : NaN;
  const behaviorOpt = { seed: number(opts['--seed'], 1, 0xffffffff), budget: number(opts['--budget'], 60, 10000), depth: 3 };
  const inputs = opts['--inputs'] ?? 'neighbours';
  if (command === 'contexts') {
    if (params.length) { report.error('specscript contexts [--json]', 'cli', 'cli.option'); return; }
    const result = (await compileModel(report))?.contexts;
    if (result) log(`${result.configured ? 'Межконтекстных зависимостей' : 'Зависимостей между агрегатами (contexts не задан)'}: ${result.edges.length}; нарушений: ${report.summary.errors}`);
    return result;
  }
  const valid = command === 'diff'
    ? params.length % 2 === 0 && !!opts['--base'] && !opts['--base'].startsWith('-') && Object.keys(opts).length === params.length / 2
      && Object.keys(opts).every(k => ['--base', '--inputs', '--seed', '--budget', '--page', '--report-dir', '--against', '--matrix'].includes(k)) && !['--page', '--report-dir', '--against', '--matrix'].some(k => (opts[k] ?? '').startsWith('-')) && !((opts['--against'] || opts['--matrix']) && !opts['--report-dir']) && ['neighbours', 'scenarios'].includes(inputs)
      && Number.isFinite(behaviorOpt.seed) && Number.isFinite(behaviorOpt.budget) && !(inputs === 'scenarios' && (opts['--seed'] || opts['--budget']))
    : params.length === 1 && measure !== 'bad' && /^[^.\s-][^.\s]*\.[^.\s]+$/u.test(params[0]);
  if (!valid) {
    report.error(`specscript ${command} ${usage[command]} [--json]`, 'cli', 'cli.option');
    return;
  }
  let matrix                    ;
  if (opts['--matrix']) {
    const file = opts['--matrix'].endsWith('.json') ? opts['--matrix'] : join(opts['--matrix'], 'matrix.json');
    let problem                    ;
    try { matrix = JSON.parse(readFileSync(file, 'utf8')); problem = matrixProblem(matrix); } catch (e) { problem = (e         ).message; }
    if (problem) { report.error(`--matrix ${opts['--matrix']}: ${problem}`, 'cli', 'cli.option'); return; }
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
    if (!measure || measure === 'bad') return result;
    const { was, ...how } = measure, inputs = inputsOf(ir, files, how.scenario, params[0]);
    const before = was === undefined ? undefined : baselineOf(was, { command: params[0], ...how, inputs });   // несопоставимое — отказ до замера
    const cost = { ...await commandCost(params[0], how, examples.get(params[0]) ?? []), inputs };
    if (!report.json) ['', ...costText(cost, params[0])].forEach(l => log(l));
    if (!before) return { ...result, cost };
    const compared = compareCost(before, cost);
    if (!report.json) ['', ...comparedText(compared, was )].forEach(l => log(l));
    if (compared.grew) report.error(`${params[0]}, ${how.scenario}: запросов SQL стало больше — ${grewText(compared)}`, 'review', 'explain.cost-grew');
    return { ...result, cost, compared };
  }
  if (command === 'impact') {
    const profile = loadProfile();
    const result = impact(ir, params[0], examples, profile.storage?.kind === 'postgres' ? buildRel(ir, profile) : undefined, profile.handlers, consumers(ir, profile));
    const via = { reads: 'читает', writes: 'записывает', calls: 'вызывает' };
    log(`Возможное влияние ${result.field} по модели:`);
    if (!result.affected.length) log(result.target === 'command' ? '  другие команды её не вызывают' : '  не используется');
    for (const edge of result.affected) {
      log(`  ${edge.path.join(' → ')}  [${edge.via.map(v => via[v]).join(', ')}] ${where(edge.location)}`.trimEnd());
      if (edge.scenarios.length) log(`    Сценарии (${edge.scenarios.length}): ${edge.scenarios.map(exampleName).join(', ')}`);
    }
    if (result.operations.length) log('\nЧто делают эти операции:');
    consequenceText(result.operations, result.target === 'command').forEach(l => log(l));
    if (result.handlers.length) log('\nРучной код (profile.yaml: handlers):');
    for (const h of result.handlers) log(`  ${h.on} — ${h.file}${h.changes ? `; меняет: ${h.changes.join(', ')}` : ''}${h.calls ? `; выполняет: ${h.calls.join(', ')}` : ''}${h.note ? `; ${h.note}` : ''}`);
    if (result.consumers.length) log('\nСообщения Kafka (profile.yaml: events.consume):');
    for (const c of result.consumers) log(`  ${c.aggregate}.${c.command} — тема ${c.topic}, группа ${c.group}, сообщение ${c.message}`);
    for (const l of result.limits) log(`Граница анализа: ${l}`);
    return result;
  }

  const base = opts['--base'];
  let snapshot;
  try { snapshot = baseSnapshot(base); }
  catch (e) { report.error(e, 'review', 'diff.base'); return; }
  const changes = planDiff(snapshot.ir, ir);
  const migrations = migrationFiles(snapshot.commit);
  const ids = observationKeys(files);   // многошаговый — по наблюдению на шаг
  const now = simulate(ir, files);
  const was = simulate(snapshot.ir, files);
  const observations = compareRuns(ids, was, now, brokenGuarantees(now));
  const changed = changedCommands(snapshot.ir, ir, changes);
  for (const [key, list] of examplesByOperation(snapshot.ir, files)) if (!examples.has(key)) examples.set(key, list);
  const commands = relatedCommands(ir, changed, examples, snapshot.ir);
  log(`База: ${base} (${snapshot.commit.slice(0, 10)}), текущая модель из TypeSpec`);
  const titles = { plan: 'План', description: 'Подписи и описания', sample: 'Образцы' };
  for (const category of ['plan', 'description', 'sample']         ) {
    const group = changes.filter(c => c.category === category);
    log(`${titles[category]}: ${group.length}`);
    for (const c of group) log(`  ${c.path}: ${show(c.before)} → ${show(c.after)}  ${where(c.location)}`);
  }
  log(`Изменённые файлы миграций: ${migrations.join(', ') || 'нет'}`);
  for (const { path, actors, scenarios } of commands) {
    log(`${path.join(' → ')} — роли в двух моделях: ${actors.join(', ')}`);
    log(`  Связанные сценарии (${scenarios.length}): ${scenarios.map(exampleName).join(', ') || '—'}`);
  }
  const limited           = [], calls = callChanges(snapshot.ir, ir, limited);
  callsText(calls).forEach(l => log(l));
  if (limited.length) log(`Пути вызовов не сравнены — их слишком много: ${limited.join(', ')}`);
  log(`Симулятор: сравнено ${observations.compared}/${ids.length}, различий: ${observations.changed.length}`);
  const named = (x                                     ) => x.step === undefined ? x.scenario : `${x.scenario} (шаг ${x.step})`;
  for (const c of observations.changed) {
    log(`  ${named(c)}: ${resultText(c.before, c.after)}`);
    for (const g of c.guarantees ?? []) log(`    нарушена гарантия сценария: ${g}`);
  }
  for (const s of observations.skipped) log(`  Не сравнили ${named(s)}: ${s.reason}`);
  let behavior                      ;
  if (inputs === 'scenarios') log('Соседние входы: не искали (--inputs scenarios)');
  else {
    let tz = 'UTC';
    try { tz = (loadProfile()       )?.project?.timezone ?? 'UTC'; } catch { /* пояс по умолчанию */ }
    behavior = behaviorDiff(snapshot.ir, ir, files, behaviorCommands(commands, changed), behaviorOpt, tz);
    behaviorText(behavior).forEach(l => log(l));
  }
  // словами модели, по командам (D3, D4): изменённые части текста модели, различия сценариев и соседних входов —
  // у команды шага, где они разошлись
  // текст модели старой версии строится тем же render-model: сбой на нём не отменяет остальной diff
  let words                              , wordsError                    ;
  try { words = wordsDiff(snapshot.ir, ir, changes); }
  catch (e) { wordsError = (e         ).message; words = { byCommand: new Map(), other: [], plan: changes }; }
  const commandOf = new Map                ();
  for (const f of files) {
    for (const sc of f.scenarios) if (sc.when) commandOf.set(sc.id, sc.when.command);
    for (const fl of f.flows ?? []) fl.steps.forEach((st, i) => { if (st.when) commandOf.set(`${fl.id}\u0000${i + 1}`, st.when.command); });
  }
  const full = (name         ) => name && `${ownerOf(ir, name) ?? ownerOf(snapshot.ir, name)}.${name}`;
  const obsCommand = (x                                     ) => full(commandOf.get(x.step === undefined ? x.scenario : `${x.scenario}\u0000${x.step}`));
  const names = new Set        ([...words.byCommand.keys(), ...changed]);
  for (const c of observations.changed) { const n = obsCommand(c); if (n) names.add(n); }
  for (const d of behavior?.differences ?? []) names.add(d.command);
  const byCommand = commandWords(ir, snapshot.ir, words, [...names].sort());
  for (const c of observations.changed) byCommand.find(x => x.command === obsCommand(c))?.scenarios.push({ scenario: c.scenario, ...(c.step === undefined ? {} : { step: c.step }), text: resultText(c.before, c.after) });
  behavior?.differences.forEach((d, i) => byCommand.find(x => x.command === d.command)?.differences.push(i));
  if (wordsError) log(`Словами модели: не удалось построить текст модели (${wordsError})`);
  wordsText(byCommand, words.other).forEach(l => log(l));
  const described = { commands: byCommand, other: words.other, ...(wordsError ? { error: wordsError } : {}) };
  const limits = limitsOf(snapshot.ir, ir, ids, was, now, observations.skipped, byCommand.map(c => c.command), changes, behavior);
  limitsText(limits).forEach(l => log(l));
  // права, смысл полей и моменты публикации (этап E); сбой здесь не отменяет остальной diff
  let meaning                             ;
  try {
    const m = meaning = meaningDiff(snapshot.ir, ir, files, observations.changed, behavior, { base: executedOf(was), current: executedOf(now) });
    meaningText(m).forEach(l => log(l));
    for (const f of m.fields) if (f.kind === 'changed' && f.sameType) report.add({ code: 'diff.meaning', source: 'review', severity: 'warning', field: f.field, ...(f.operation ? { command: f.operation } : {}),
      message: `${f.field}: значение вычисляется иначе (${f.removed.join('; ')} ⇒ ${f.added.join('; ')}), а тип прежний — потребители API и событий этого не увидят` });
  } catch (e) {
    meaning = { error: (e         ).message.split('\n')[0] };
    log(`Права и смысл полей: не сравнивались — ${meaning.error}`);
  }
  // переходы, таблицы и контракты обеих версий (1.28); сбой здесь не отменяет остальной diff
  let structure                               ;
  try {
    let old                     ;
    const profile = loadProfile();
    try { old = baseProfile(snapshot.commit); } catch (e) { throw new Error(`profile.yaml базы: ${(e         ).message}`); }
    structure = structureDiff({ base: snapshot.ir, ir, files, examples, baseProfile: old, profile, ...stored(snapshot.commit, old ?? profile, profile) });
    structureText(structure).forEach(l => log(l));
  } catch (e) {
    structure = { error: (e         ).message.split('\n')[0] };
    log(`Переходы, таблицы и контракты: не сравнивались — ${structure.error}`);
  }
  const result = { base, commit: snapshot.commit, changes, commands, calls, ...(limited.length ? { callsLimited: limited } : {}), migrations, observations, described, limits, meaning, structure, ...(behavior ? { behavior: { inputs, ...behavior } } : {}) };
  if (opts['--page'] || opts['--report-dir']) {
    const scenarios = new Map                                         ();
    for (const f of files) for (const sc of [...f.scenarios, ...(f.flows ?? [])]) scenarios.set(sc.id, { title: sc.title, ...((sc       ).why ? { why: (sc       ).why } : {}) });
    let project = basename(process.cwd());
    try { project = (loadProfile()       )?.project?.name ?? project; } catch { /* имя каталога */ }
    const versions = { base: { label: 'база', rev: base, commit: snapshot.commit, ...commitInfo(snapshot.commit) }, current: { label: 'текущая', rev: 'рабочая копия (TypeSpec)', ...headInfo() } };
    if (opts['--page']) {
      const page = resolve(opts['--page']);
      const book = existsSync('out/html/scenarios.html') ? relative(dirname(page), resolve('out/html/scenarios.html')) : undefined;
      writeFileSync(page, diffPage({ project, ...versions, ...(book ? { book } : {}), changes, described,
        related: commands, scenarios, ...(behavior ? { behavior: { inputs, ...behavior } } : {}), limits, migrations, meaning, structure }));
      log(`Страница: ${opts['--page']}`);
    }
    if (opts['--report-dir']) {
      const profile = loadProfile(), rel = profile.storage?.kind === 'postgres' ? buildRel(ir, profile) : undefined;
      const own = examplesByOperation(ir, files);
      changeReport({ dir: resolve(opts['--report-dir']), project, ...versions, against: opts['--against'], inputs, seed: behaviorOpt.seed, budget: behaviorOpt.budget,
        ...(matrix && { matrix: { report: matrix, dir: opts['--matrix'].endsWith('.json') ? dirname(opts['--matrix']) : opts['--matrix'], ...staleMatrix(matrix, ir, files.map(f => f.path), snapshot) } }),
        diff: result, diagnostics: report.diagnostics, impactOf: c => impact(ir, c, own, rel, profile.handlers, consumers(ir, profile)), scenarios });
      log(`Отчёт: ${join(opts['--report-dir'], 'report.html')}`);
    }
  }
  return result;
}

// Матрица — о текущей версии или о прежней: прогон базы изменение не подтверждает
function staleMatrix(m        , ir    , paths          , base                            ) {
  const { stale } = mismatch({ model: m.candidate.model, scenariosHash: m.candidate.scenarios, tools: m.candidate.tools, run: { code: m.candidate.code } }             , candidateOf(ir, paths));
  if (!stale) return {};
  let old = false;
  try { old = m.candidate.model !== fingerprint(ir) && m.candidate.model === fingerprint(base.ir, baseProfile(base.commit)       ); } catch { /* профиль базы не читается: скажем только, что матрица прежняя */ }
  return { stale: old ? 'матрица снята с базовой версии: изменённую она не подтверждает — повторите прогоны и e2e --merge' : `матрица прежняя: ${stale}; повторите прогоны и e2e --merge` };
}

// SQL-дополнения, решения о переименовании и выпущенные файлы обеих версий: база — из Git, текущая — из рабочей копии
function stored(commit        , was         , now         ) {
  const dir = sqlDirOf(now), next = join(migrationsOf(now).dir, 'next.yaml'), read = (p        ) => (existsSync(p) ? readFileSync(p, 'utf8') : undefined);
  const after = existsSync(dir) ? Object.fromEntries(readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => [f, read(join(dir, f)) ])) : {};
  return { sql: { before: baseSqlFiles(commit, sqlDirOf(was)), after }, renames: parseYaml(read(next) ?? '')?.rename ?? {},
    released: (file        ) => { const path = goPath(file, now); return { path, before: baseFile(commit, goPath(file, was)), after: read(path) }; } };
}

try { report.finish({ result: await review() }); }
catch (e) {
  report.error(e, 'review', `${command}.analysis`);
  report.finish();
}

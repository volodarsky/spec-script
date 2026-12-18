// Сопоставление на одинаковых входах. Запускаем именно существующий Go:
// генерация поверх проверяемой реализации могла бы скрыть расхождение.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { loadScenarioSet, observeRead, traceCommand, traceFlow, type FlowObservation, type Trace } from './check.ts';
import { compileModel } from './compile-model.ts';
import { InputError, reportFor } from './diagnostics.ts';
import { CODES } from './codes.ts';
import { agentParams, DEFAULT_AT, loadIR, ownerOf, parseIR, resolveScenarioIds, viewOwnerOf, withDerived, type Dict, type IR, type QueryScenario, type ReadScenario, type StepsScenario } from './lib.ts';
import { loadProfile } from './rel.ts';
import { markProblem } from './generation.ts';
import { planDiff } from './plan-diff.ts';
import { relatedCommands } from './impact.ts';
import { difference, shrink, variations, type Difference } from './parity-cases.ts';
import type { Fixture, FlowFixture, ReadFixture, Run } from './parity-go.ts';

const argv = process.argv.slice(3);
const report = reportFor('parity', argv.includes('--json'));
// Ошибки ввода — со своими кодами; parity.execution остаётся за сбоем самой сверки.
type InputCode = 'cli.option' | 'parity.replay' | 'parity.snapshot' | 'scenario.check' | 'scenario.command';
function invalid(code: InputCode, message: string, scenario?: string): never {
  throw new InputError({ code, source: CODES[code].source, severity: 'error', message, ...(scenario && { scenario }) });
}
const integer = (s: string, max: number, code: InputCode = 'cli.option') =>
  /^\d+$/.test(s) && Number(s) <= max ? Number(s) : invalid(code, `нужно целое от 0 до ${max}: ${s}`);

// Симулятор хранит объекты модели, Go возвращает структуры с Version,
// вычисляемыми методами и nil вместо пустого обязательного списка.
function stateOf(ir: IR, type: string, value: Dict | null | undefined, go: boolean) {
  if (!value) return null;
  const a = ir.aggregates[type];
  const data = go ? { ...value.fields, ...value.derived } : value;
  const out: Dict = {};
  for (const [k, f] of Object.entries(a.fields)) {
    if (data[k] != null) out[k] = data[k];
    else if (!f.optional && f.type === 'list') out[k] = [];
    else if (!f.optional && f.type === 'json') out[k] = {};
  }
  for (const k of Object.keys(a.derived ?? {})) if (data[k] != null) out[k] = data[k];
  return out;
}

// Ответ запроса или чтения в общем виде (P05): отказ — код; чтение — запись; агрегаты — id по порядку и записи;
// проекция и сводка — строки по порядку; счётчик — число; страница — more. Курсор не сравнивается (непрозрачен).
// Документированное различие представлений одно: необязательное поле строки без значения — без ключа
// (Go пишет null, симулятор — нет ключа); null внутри значения JSON не трогается.
function readComparable(ir: IR, f: ReadFixture, out: Dict, go: boolean, world?: Record<string, Record<string, Dict>>) {
  const base = { changed: go ? out.changed : [], events: go ? out.events : [] };
  if (out.setup) return { setup: out.setup, ...base };
  if (out.error) return { error: out.error, ...base };
  const sc = f.sc;
  if (sc.read) return { state: stateOf(ir, sc.read.type, go ? out.state : out.state, go), ...base };
  const qv = sc.query!, T = viewOwnerOf(ir, qv.view)!, v = ir.aggregates[T].views![qv.view] as any;
  const more = v.page && !qv.count ? { more: !!out.more } : {};
  if (qv.count) return { count: go ? out.count : out.ids.length, ...base };
  if (v.projection || v.summary) {
    const rows: Dict[] = go ? out.items : (out.items ?? out.rows);
    const optional = new Set(Object.entries<any>(v.projection?.fields ?? v.summary?.fields ?? {}).filter(([, x]) => x?.optional).map(([k]) => k));
    const clean = (r: Dict) => Object.fromEntries(Object.entries(r).filter(([k, x]) => !(x == null && (x === undefined || optional.has(k) || !go))));
    return { items: rows.map(clean), ...more, ...base };
  }
  return { ids: out.ids, rows: go ? out.rows.map((x: Dict) => stateOf(ir, T, x, true))
    : out.ids.map((id: string) => stateOf(ir, T, withDerived(ir.aggregates[T], world![T][id]), false)), ...more, ...base };
}

function comparable(ir: IR, step: Dict, go: boolean) {
  const state = (type: string, value: Dict) => stateOf(ir, type, value, go);
  const states: Dict = {};
  for (const [type, records] of Object.entries<Dict>(step.states))
    states[type] = Object.fromEntries(Object.entries(records).map(([id, value]) => [id, state(type, value)]));
  const created = step.created.map((x: Dict) => ({ type: x.type, state: state(x.type, x.state) }));
  // Данные события — по схеме: отсутствующее необязательное поле (undefined, null, опущено в JSON Go) — без ключа.
  // Внутри значений (json) null не трогаем: он значим.
  const events = (step.events ?? []).map((e: Dict) => {
    const schema = (ir as any).events?.[e.name] ?? {};
    const data = e.data && typeof e.data === 'object' ? Object.fromEntries(Object.entries<unknown>(e.data)
      .filter(([k, v]) => !(v == null && (schema[k]?.optional || v === undefined)))) : e.data;
    return { ...e, data };
  });
  return { error: step.error ?? null, ensures: step.ensures ?? null, states, created, events, notified: step.notified,
    withdrawn: [...new Set(step.withdrawn)].sort(), stray: go ? step.stray ?? [] : [] };
}

// Сначала — разные результаты исполнителей (в том числе нарушение постусловия только у одного и неполный откат);
// затем — нарушенный контракт модели: инвариант после успеха или постусловие, даже если Go нарушил его так же.
function mismatch(ir: IR, trace: Trace, actual: Dict[]) {
  for (const [i, step] of trace.steps.entries()) {
    // инвариант после успеха — сразу; остановка на инварианте (step.error, R26) — сначала отказ и откат, затем нарушение
    const d = step.violation && !step.error ? { path: 'invariant', expected: 'выполнен', actual: step.violation }
      : difference(comparable(ir, step, false), comparable(ir, actual[i], true))
        ?? (step.ensures ? { path: 'ensures', expected: 'выполнено', actual: step.ensures }
          : step.violation ? { path: 'invariant', expected: 'выполнен', actual: step.violation } : undefined);
    if (d) return { step: i + 1, ...d };
  }
}

type Trial = { fixture: number; trace: Trace };
type Failure = Difference & { scenario: string; backend: string; step: number; args?: Dict[]; kind?: 'command' | 'query' | 'read' | 'flow'; operation?: string };
const input = ({ sc }: Fixture) => ({ given: sc.given, when: { at: DEFAULT_AT, ...sc.when }, rules: sc.rules ?? {} });
const readInput = ({ sc }: ReadFixture) => sc.query ? { given: sc.given, query: { at: DEFAULT_AT, ...sc.query }, rules: (sc as any).rules ?? {} }
  : { given: sc.given, read: { at: DEFAULT_AT, ...sc.read }, rules: (sc as any).rules ?? {} };
// вход многошагового (повтор v3): given, шаги с разрешёнными моментами, правила
const flowInput = ({ f }: FlowFixture) => ({ given: f.given, steps: f.steps.map(st => st.when ? { when: { at: DEFAULT_AT, ...st.when } }
  : st.query ? { query: { at: DEFAULT_AT, ...st.query } } : { read: { at: DEFAULT_AT, ...st.read } }), rules: f.rules ?? {} });
const stepOp = (f: StepsScenario, n: number) => { const st = f.steps[n]; return st.when?.command ?? st.query?.view ?? `чтение ${st.read!.type}`; };
// наблюдение шага в общем виде: команда — как у одиночного шага, запрос и чтение — как у --include-reads
function flowComparable(ir: IR, f: StepsScenario, n: number, o: Dict, go: boolean, sim?: FlowObservation) {
  const st = f.steps[n];
  if (st.when) return comparable(ir, go ? o : (sim as any).step, go);
  const rf = { sc: { ...st, given: f.given } as any, raw: undefined, kind: st.query ? 'query' : 'read' } as ReadFixture;
  return readComparable(ir, rf, go ? o : (sim as any).out, go, (sim as any)?.world);
}
const asRun = ({ fixture, trace }: Trial): Run => ({ fixture,
  steps: trace.steps.map((s, i) => ({ args: trace.args[i], withdraw: s.withdrawn })) });

async function parity(dir: string) {
  let opt;
  try {
    ({ values: opt } = parseArgs({ args: argv, options: {
      json: { type: 'boolean' }, postgres: { type: 'boolean' }, scenario: { type: 'string' },
      cases: { type: 'string' }, seed: { type: 'string' }, save: { type: 'string' }, replay: { type: 'string' },
      'include-reads': { type: 'boolean' },
    } }));
  } catch (e) { return invalid('cli.option', (e as Error).message); }
  if (opt.replay && (opt.scenario || opt.cases || opt.seed)) invalid('cli.option', '--replay задаёт сценарий, входы и seed');
  let replay;
  try { replay = opt.replay ? JSON.parse(readFileSync(opt.replay, 'utf8')) : undefined; }
  catch (e) { return invalid('parity.replay', `файл повтора ${opt.replay}: ${(e as Error).message}`); }
  // версия 1 — команда (как в 1.9), версия 2 — запрос или чтение (P01): вход — сам сценарий, без args
  if (opt.replay && !(replay?.version === 1 && typeof replay.scenario === 'string' && Array.isArray(replay.args) &&
      replay.args.length && replay.args.length <= 3 && ['memory', 'postgres'].includes(replay.backend) ||
      replay?.version === 2 && typeof replay.scenario === 'string' && ['query', 'read'].includes(replay.kind) && ['memory', 'postgres'].includes(replay.backend) ||
      replay?.version === 3 && typeof replay.scenario === 'string' && replay.kind === 'flow' && ['memory', 'postgres'].includes(replay.backend)))
    invalid('parity.replay', 'неверный файл повтора parity');
  const reading = !!opt['include-reads'] || replay?.version === 2;
  const seed = replay ? integer(String(replay.seed), 0xffffffff, 'parity.replay') : integer(opt.seed ?? '1', 0xffffffff);
  const limit = integer(opt.cases ?? '0', 100);
  const scenario = replay?.scenario ?? opt.scenario;
  const pg = opt.postgres;
  if (replay?.backend === 'postgres' && !pg) invalid('parity.replay', 'для этого повтора добавьте --postgres');
  const model = await compileModel(report);
  if (!model) return;
  if (pg && loadProfile().storage?.kind !== 'postgres') invalid('cli.option', '--postgres требует storage.kind: postgres');
  let ir: IR;
  try { ir = loadIR(process.argv[2]); }
  catch (e) { return invalid('parity.snapshot', `${(e as Error).message}; выполните specscript gen`); }
  if (planDiff(ir, parseIR(JSON.stringify(model.ir), 'текущая модель')).some(x => x.category !== 'description'))
    invalid('parity.snapshot', 'снимок IR устарел, выполните specscript gen');
  // Go должен быть построен полной генерацией из этой же модели (go/zz_generation.json): ir и check обновляют
  // только IR, и без этой сверки parity сравнил бы модель с кодом прошлой модели
  const stale = markProblem(parseIR(JSON.stringify(model.ir), 'текущая модель'));
  if (stale) invalid('parity.snapshot', `${stale}; выполните specscript gen`);
  const { commandSources, checkSources, checkWritten, ...plan } = ir;
  const hash = createHash('sha256').update(JSON.stringify(plan)).digest('hex');
  if (replay && replay.model !== hash) invalid('parity.replay', 'для повтора нужен снимок исходной модели');
  // Раскрытая строка YAML сохраняется вместе с примером: после перестановки,
  // изменения или удаления таблицы вход по-прежнему воспроизводим.
  const replayPath = join(dir, 'replay.scenarios.yaml');
  if (replay) {
    if (!(replay.version === 1 ? replay.raw?.when : replay.version === 3 ? Array.isArray(replay.raw?.steps) : replay.raw?.[replay.kind]) || replay.raw.id !== scenario) invalid('parity.replay', 'нет исходного сценария в файле повтора');
    writeFileSync(replayPath, JSON.stringify({ title: 'Повтор', sections: { replay: { title: 'Повтор' } },
      scenarios: [{ ...replay.raw, section: 'replay' }] }));
  }
  const files = loadScenarioSet(report, replay ? [replayPath] : [], ir);
  if (report.summary.errors) return;
  const fixtures: Fixture[] = [], trials: Trial[] = [];
  const readFixtures: ReadFixture[] = [];
  const flowFixtures: FlowFixture[] = [];
  let notCommand: string | undefined;   // --scenario выбрал запрос или чтение без --include-reads
  const skipped: { scenario: string; reason: string }[] = [];
  const hooks = Object.entries(ir.aggregates).flatMap(([type, a]) =>
    Object.entries(a.commands).flatMap(([name, cmd]) => agentParams(cmd).length ? [`${type}.${name}`] : []));
  const opaque = new Map(relatedCommands(ir, hooks, new Map()).map(c => [c.command, c.path]));
  for (const file of files) {
    const ids = resolveScenarioIds(ir, file);
    // многошаговые (D12): сверка по шагам, без вариаций; шаг с эффектом impl/ — пропуск всего сценария
    for (const [k, f] of (file.flows ?? []).entries()) {
      if (scenario !== undefined && f.id !== scenario) continue;
      if (replay && replay.version !== 3) continue;
      const problem = ids.get(f.id)?.errors[0];
      if (problem) invalid('scenario.check', `${f.id}: ${problem}`, f.id);
      const hook = f.steps.flatMap(st => st.when ? [opaque.get(`${ownerOf(ir, st.when.command)}.${st.when.command}`)] : []).find(Boolean);
      if (hook) { skipped.push({ scenario: f.id, reason: `эффект impl/: ${hook.join(' → ')}` }); continue; }
      const fx: FlowFixture = { f, raw: file.rawFlows?.[k], point: file.flowPoints?.[k] };
      if (replay && !isDeepStrictEqual(replay.input, flowInput(fx))) invalid('parity.replay', `${f.id}: исходные данные изменились`, f.id);
      flowFixtures.push(fx);
    }
    if (replay?.version === 3) continue;
    for (const [i, sc] of file.scenarios.entries()) {
      if (scenario !== undefined && sc.id !== scenario) continue;
      if (!sc.when) {
        if (!reading) { if (scenario !== undefined) notCommand = sc.query ? 'запрос' : 'чтение'; continue; }
        if (replay?.version === 1) continue;
        const problem = ids.get(sc.id)?.errors[0];
        if (problem) invalid('scenario.check', `${sc.id}: ${problem}`, sc.id);
        const f: ReadFixture = { sc: sc as QueryScenario | ReadScenario, raw: file.rawScenarios?.[i], point: file.points[i], kind: sc.query ? 'query' : 'read' };
        if (replay && !isDeepStrictEqual(replay.input, readInput(f))) invalid('parity.replay', `${sc.id}: исходные данные изменились`, sc.id);
        readFixtures.push(f);
        continue;
      }
      if (replay?.version === 2) continue;
      const problem = ids.get(sc.id)?.errors[0];
      if (problem) invalid('scenario.check', `${sc.id}: ${problem}`, sc.id);
      const type = ownerOf(ir, sc.when.command);
      if (!type) invalid('scenario.command', `${sc.id}: нет команды ${sc.when.command}`, sc.id);
      const cmd = ir.aggregates[type].commands[sc.when.command];
      const hook = opaque.get(`${type}.${sc.when.command}`);
      if (hook) {
        skipped.push({ scenario: sc.id, reason: `эффект impl/: ${hook.join(' → ')}` });
        continue;
      }
      const fixture = fixtures.push({ sc, raw: file.rawScenarios?.[i], point: file.points[i] }) - 1;
      if (replay) {
        if (!isDeepStrictEqual(replay.input, input(fixtures[fixture]))) invalid('parity.replay', `${sc.id}: исходные данные изменились`, sc.id);
        for (const args of replay.args) {
          if (!args || typeof args !== 'object' || Array.isArray(args) ||
              !isDeepStrictEqual(Object.keys(args).sort(), Object.keys(sc.when.args).sort()) ||
              Object.keys(args).some(k => !isDeepStrictEqual(args[k], sc.when.args[k]) &&
                (cmd.params[k]?.type !== 'int' || !Number.isSafeInteger(args[k]))))
            invalid('parity.replay', `${sc.id}: неверные параметры повтора`, sc.id);
        }
      }
      const trace = traceCommand(ir, sc, replay?.args ?? [sc.when.args], file.points[i]);
      trials.push({ fixture, trace });
      if (limit && trace.initial && !trace.steps[0].error &&
          cmd.branches.every(b => !b.creates.length && !b.invokes.length && !b.invokesEach.length)) {
        for (const args of variations(cmd, trace.initial, sc.when.args, seed, limit))
          trials.push({ fixture, trace: traceCommand(ir, sc, args, file.points[i]) });
      }
    }
  }
  if (notCommand) invalid('cli.option', `${scenario} — ${notCommand}; добавьте --include-reads`);
  const none = !fixtures.length && !readFixtures.length && !flowFixtures.length;
  if (none && scenario !== undefined && !skipped.length)
    invalid('cli.option', reading ? `нет сценария ${scenario}` : `нет сценария команды ${scenario}`);
  if (none) throw new Error(skipped[0]?.reason ?? `нет сценариев команд${scenario ? ': ' + scenario : ''}`);
  // симулятор — до Go: ошибка самого сценария — его код, а не сбой стенда
  const readSims = readFixtures.map(f => observeRead(ir, f.sc, f.point));
  const flowSims = flowFixtures.map(x => traceFlow(ir, x.f, x.point));
  const { compileProbe } = await import('./parity-go.ts');
  const run = compileProbe(dir, fixtures, readFixtures, flowFixtures);
  const runs = trials.map(asRun);
  const failures: Failure[] = [];
  const backends = pg ? ['memory', 'postgres'] : ['memory'];
  for (const backend of backends) {
    const url = backend === 'memory' ? '' : process.env.SPEC_PG_URL ||
      execFileSync(join(process.env.SPEC_TOOLS!, 'scripts/pg.sh'), { encoding: 'utf8' }).trim();
    if (backend === 'postgres' && !url) throw new Error('нет адреса тестовой базы');
    const observed = run(runs, url);
    for (const [i, { fixture, trace }] of trials.entries()) {
      const sc = fixtures[fixture].sc;
      const d = mismatch(ir, trace, observed[i]);
      if (!d) continue;
      let detail = d;
      const args = shrink(trace.args.slice(0, d.step), xs => {
        const shorter = traceCommand(ir, sc, xs, fixtures[fixture].point);
        const diff = mismatch(ir, shorter, run([asRun({ fixture, trace: shorter })], url)[0]);
        if (!diff || diff.path !== d.path || !isDeepStrictEqual(diff.expected, d.expected) || !isDeepStrictEqual(diff.actual, d.actual)) return false;
        detail = diff;
        return true;
      });
      const failure: Failure = { scenario: sc.id, backend, args, ...detail, ...(reading ? { kind: 'command' as const } : {}) };
      if (opt.save && !failures.length) writeFileSync(opt.save, JSON.stringify({
        version: 1, model: hash, irVersion: ir.irVersion, seed, raw: fixtures[fixture].raw, input: input(fixtures[fixture]), ...failure,
      }, null, 2) + '\n', { flag: 'wx' });
      failures.push(failure);
      const show = (x: unknown) => JSON.stringify(x) ?? 'отсутствует';
      // контракт: оба исполнителя дали одно нарушение (expected — «выполнено»); иначе — разные результаты по полю ensures
      const message = detail.path === 'ensures' && detail.expected === 'выполнено'
        ? `${sc.id} (${backend}, шаг ${detail.step}): нарушено постусловие ${detail.actual} — симулятор и Go согласны, контракт модели нарушен`
        : `${sc.id} (${backend}, шаг ${detail.step}) ${detail.path}: ${show(detail.expected)} → ${show(detail.actual)}`;
      report.add({ code: 'parity.mismatch', source: 'parity', severity: 'error', scenario: sc.id,
        command: sc.when.command, field: detail.path, message }, `✖ ${message}`);
    }
    // многошаговые: шаги по порядку, первое расхождение — с номером и операцией шага; дальше шаги не сравниваются
    const flowGot = run.flows(flowFixtures.map((_, i) => ({ flow: i, withdraw: flowSims[i].map(o => o.kind === 'command' ? o.withdraw : []) })),
      flowFixtures.map(x => x.f.steps.length), url);
    for (const [i, { f }] of flowFixtures.entries()) {
      for (const [n, sim] of flowSims[i].entries()) {
        const d = sim.kind === 'command' && sim.step.violation && !sim.step.error
          ? { path: 'invariant', expected: 'выполнен', actual: sim.step.violation }
          : difference(flowComparable(ir, f, n, {}, false, sim), flowComparable(ir, f, n, flowGot[i][n], true))
            ?? (sim.kind === 'command' && sim.step.ensures ? { path: 'ensures', expected: 'выполнено', actual: sim.step.ensures }
              : sim.kind === 'command' && sim.step.violation ? { path: 'invariant', expected: 'выполнен', actual: sim.step.violation } : undefined);
        if (!d) continue;
        const failure: Failure = { scenario: f.id, backend, step: n + 1, kind: 'flow', operation: stepOp(f, n), ...d };
        if (opt.save && !failures.length) writeFileSync(opt.save, JSON.stringify({
          version: 3, kind: 'flow', model: hash, irVersion: ir.irVersion, seed, raw: flowFixtures[i].raw, input: flowInput(flowFixtures[i]), ...failure,
        }, null, 2) + '\n', { flag: 'wx' });
        failures.push(failure);
        const show = (x: unknown) => JSON.stringify(x) ?? 'отсутствует';
        const message = d.path === 'ensures' && d.expected === 'выполнено' || d.path === 'invariant'
          ? `${f.id} (${backend}, шаг ${n + 1} ${stepOp(f, n)}): нарушено ${d.path === 'ensures' ? 'постусловие' : 'инвариант'} ${d.actual} — контракт модели нарушен`
          : `${f.id} (${backend}, шаг ${n + 1} ${stepOp(f, n)}) ${d.path}: ${show(d.expected)} → ${show(d.actual)}`;
        report.add({ code: 'parity.mismatch', source: 'parity', severity: 'error', scenario: f.id,
          command: f.steps[n].when?.command ?? f.steps[n].query?.view ?? `Read${f.steps[n].read!.type}`, field: d.path, message }, `✖ ${message}`);
        break;
      }
    }
    // запросы и чтения: один шаг; расхождение — первый путь, где ответы различаются
    const got = run.reads(readFixtures.map((_, i) => i), url);
    for (const [i, f] of readFixtures.entries()) {
      const d = difference(readComparable(ir, f, readSims[i].out, false, readSims[i].world), readComparable(ir, f, got[i], true));
      if (!d) continue;
      const failure: Failure = { scenario: f.sc.id, backend, step: 1, kind: f.kind, ...d };
      if (opt.save && !failures.length) writeFileSync(opt.save, JSON.stringify({
        version: 2, kind: f.kind, model: hash, irVersion: ir.irVersion, seed, raw: f.raw, input: readInput(f), ...failure,
      }, null, 2) + '\n', { flag: 'wx' });
      failures.push(failure);
      const show = (x: unknown) => JSON.stringify(x) ?? 'отсутствует';
      const op = f.sc.query ? f.sc.query.view : `${f.sc.read!.type}:${f.sc.read!.id}`;
      const message = `${f.sc.id} (${backend}, ${f.kind === 'query' ? 'запрос' : 'чтение'} ${op}) ${d.path}: ${show(d.expected)} → ${show(d.actual)}`;
      report.add({ code: 'parity.mismatch', source: 'parity', severity: 'error', scenario: f.sc.id,
        command: f.sc.query ? f.sc.query.view : `Read${f.sc.read!.type}`, field: d.path, message }, `✖ ${message}`);
    }
  }
  const steps = runs.reduce((n, r) => n + r.steps.length, 0);
  for (const s of skipped) report.log(`Пропуск ${s.scenario}: ${s.reason}`);
  report.log(`Сценариев команд: ${fixtures.length}; последовательностей: ${runs.length}; шагов: ${steps}; стенды: ${backends.join(', ')}; расхождений: ${failures.length}`);
  const queries = readFixtures.filter(f => f.kind === 'query').length;
  if (reading) report.log(`Запросов: ${queries}; чтений: ${readFixtures.length - queries}; шагов: ${readFixtures.length}`);
  const flowSteps = flowFixtures.reduce((n, x) => n + x.f.steps.length, 0);
  if (flowFixtures.length) report.log(`Сценариев с шагами: ${flowFixtures.length}; шагов: ${flowSteps}`);
  return { seed, model: hash, scenarios: fixtures.length, sequences: runs.length, steps, backends, failures,
    skipped: reading ? skipped.map(s => ({ ...s, kind: 'command' as const })) : skipped,
    ...(reading ? { reads: { queries, reads: readFixtures.length - queries, steps: readFixtures.length } } : {}),
    ...(flowFixtures.length ? { flows: { scenarios: flowFixtures.length, steps: flowSteps } } : {}) };
}

const temp = mkdtempSync(join(tmpdir(), 'specscript-parity-'));
try { report.finish({ result: await parity(temp) }); }
catch (e) { report.error(e, 'parity', 'parity.execution'); report.finish(); }
finally { rmSync(temp, { recursive: true, force: true }); }

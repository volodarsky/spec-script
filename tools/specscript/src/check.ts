// Проверка модели и сценариев + матрица «состояние × команда».
// Запуск: node src/check.ts [--strict] [--json] [файлы сценариев...]

import { once } from './held.ts';
import { loadProfile, buildRel, stubPlan } from './rel.ts';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generatorRefusal } from './go-names.ts';
import { compilerCode } from './codes.ts';
import { readdirSync } from 'node:fs';
import {
  loadIR, loadScenarios, instantiate, givenIds, thenIds, branchesOf, createsOf, intRange, ownerOf, viewOwnerOf, agentParams, BUILTIN_ERRORS,
  createdIdOf, resolveScenarioIds, showIds, stepWorlds,
  type Aggregate, type Command, type Field, type CommandScenario, type Dict, type IR, type Scenario, type ScenarioFile, type QueryScenario, type ReadScenario, type ScenarioIds, type StepsScenario, type Step as ScenarioStep, modelValues,
} from './lib.ts';
import { ruleProblems } from './calc.ts';
import { ruleCall } from './cel-go.ts';
import { expressionIndex } from './expr-scope.ts';
import { difference } from './parity-cases.ts';
import { unknownExpectationKeys, unchangedProblems } from './expectations.ts';
import { createSimulator, goneOf, isGone, settle, violationText, violationGo, type CheckHit, type Fact, type Outcome, type Step, type Trace, type World } from './simulator/simulator.ts';
import { coverage } from './coverage/coverage.ts';
import { remarks } from './coverage/remarks.ts';
import { closed, type TraceNode } from './trace.ts';
import { observer, watchingOf, type Seen } from './coverage/conditions.ts';
import { checkCoverage, checksText, type CheckCoverage, type CheckHits } from './coverage/checks.ts';
import { loadProperties } from './properties.ts';
import { InputError, reportFor, type Diagnostic, type Report } from './diagnostics.ts';
import { CODES } from './codes.ts';
import { compileModel, position, type CompiledModel } from './compile-model.ts';
import type { SourcePoint } from './command-ir.ts';
import { scenarioNames } from './scenario-names.ts';
import { PlanError } from './exec-plan.ts';
import { httpEnabled, httpRoutes, routeOf, bodyRequired, queryRequired, SYSTEM } from './http.ts';
import type { ProbeResult } from './gen-refusal.ts';

const irPath = 'out/model.ir.json';
// сухой прогон генератора Go (gen-probe.ts): последняя строка stdout — результат JSON; иначе — сбой процесса
function runProbe(): ProbeResult {
  const g = spawnSync(process.execPath, [fileURLToPath(new URL('./gen-probe.ts', import.meta.url)), irPath], { encoding: 'utf8' });
  const last = `${g.stdout ?? ''}`.trim().split('\n').at(-1) ?? '';
  let r: ProbeResult | undefined;
  try { r = JSON.parse(last); } catch { r = undefined; }
  if (g.status === 0 && r && typeof r.ok === 'boolean') return r;
  const why = g.error ? g.error.message : `код ${g.status ?? g.signal}${`${g.stderr ?? ''}`.trim() ? `: ${`${g.stderr}`.trim().split('\n').slice(-3).join(' / ')}` : ''}`;
  return { ok: false, kind: 'internal', message: `проверка генератора не дала результата (${why})` };
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  const report = reportFor('check', args.includes('--json'), args.includes('--strict'));
  const withChecks = args.includes('--checks');   // покрытие проверок: раздел «Проверки» и result.checks
  const paths = args.filter(a => a !== '--strict' && a !== '--json' && a !== '--checks');
  let checks: CheckCoverage[] | undefined;
  const unknown = paths.find(a => a.startsWith('-'));
  if (unknown) report.error(`неизвестная опция: ${unknown}`, 'cli', 'cli.option');
  else {
    const model = await compileModel(report, undefined, irPath);
    // генератор Go — сухим прогоном по тому же IR (R14, R36): явный результат (gen-probe.ts), а не строка stderr.
    // Отказ на модели (повтор имени в пакете domain и прочие, которых check иначе не видит) — ошибка модели;
    // отказ на сценариях check находит сам — сообщается, только если check его не нашёл и проверяются все файлы;
    // сбой генератора или процесса — ошибка инструментов, а не тихий пропуск.
    let probe: ProbeResult | undefined;
    if (model && !report.summary.errors) {
      probe = runProbe();
      if (!probe.ok && probe.kind === 'model') {
        const message = generatorRefusal(model.ir as IR, probe.message);
        report.add({ code: compilerCode('specscript/model'), source: 'model', severity: 'error', message }, `✖ ${message}`);
      } else if (!probe.ok && probe.kind === 'plan') {
        // ошибка построения плана исполнения — так же, как при исполнении сценариев (R41c): ошибка инструментов
        report.error(probe.message, 'scenario', 'check.execution');
      } else if (!probe.ok && probe.kind === 'internal') {
        const message = `сбой генератора Go при проверке модели — ошибка инструментов SpecScript: ${probe.message}`;
        report.add({ code: 'check.generator', source: 'cli', severity: 'error', message }, `✖ ${message}`);
      }
    }
    if (model && !report.summary.errors) {
      const before = report.summary.errors;
      try { const ir = loadIR(irPath); checks = check(report, loadScenarioSet(report, paths, ir), model.targets, ir, undefined, undefined, withChecks); }
      catch (e) { report.error(e, 'scenario', 'check.execution'); }
      if (!paths.length) try { loadProperties(loadIR(irPath)); } catch (e) { report.error(e, 'scenario', 'check.execution'); }
      if (probe && !probe.ok && probe.kind === 'scenario' && !paths.length && report.summary.errors === before) {
        const message = `генерация тестов Go из сценариев отказала: ${probe.message}`;
        report.add({ code: 'scenario.generator', source: 'scenario', severity: 'error', message }, `✖ ${message}`);
      }
    }
  }
  report.finish(checks ? { result: { checks } } : {});
}

export type LoadedScenarios = ScenarioFile & { path: string; points: SourcePoint[] };
// texts — тексты вместо файлов (редактор: ещё не сохранённое)
export function loadScenarioSet(report: Report, paths: string[] = [], ir?: IR, texts?: ReadonlyMap<string, string>) {
  const files: LoadedScenarios[] = [];
  try {
    if (!paths.length) paths = readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort().map(f => `spec/${f}`);
  } catch (e) { report.error(e, 'scenario', 'scenario.directory', 'spec'); return files; }
  const register = scenarioNames();
  for (const path of paths) {
    const points: SourcePoint[] = [];
    try {
      const file = loadScenarios(path, points, register, ir, texts?.get(path));
      for (const d of file.momentWarnings ?? []) report.add(d, `⚠ ${d.location?.file}:${d.location?.line}: ${d.scenario}: ${d.field} — ${d.message}`);
      files.push({ path, points, ...file });
    }
    catch (e) { report.error(e, 'scenario', 'scenario.load', path); }
  }
  return files;
}

// Как получен шаг трассы (play): записи до него, достигнутые проверки, выбранные ветки. Отдельно от Step — его сравнивают
// parity и diff; before — вычисляется по запросу: поиску и сверке он не нужен.
export type StepDetail = { before: () => World; checks: CheckHit[]; facts: Fact[]; nested: boolean; trace: TraceNode[] };
export const stepDetail = new WeakMap<Step, StepDetail>();
// На уровне модуля, а не внутри check: замыкание, созданное там, держит весь прогон — симулятор с разобранной моделью.
// Шаг хранят долго (parity и explore --go — до конца команды), и на тысяче сценариев память кончалась (#9).
const recordsBefore = (ir: IR, was: World, known: { t: string; id: string }[]) => () => {
  const { withDerived } = once(ir, 'values', () => modelValues(ir)), w: World = {};
  for (const { t, id } of known) (w[t] ??= {})[id] = withDerived(ir.aggregates[t], was[t][id]);
  return w;
};

export type Observation = { input: unknown; result: unknown } | { reason: string };
export type { Trace } from './simulator/simulator.ts';

// Вход уже переведён в единицы домена, включая id и @scale. Повторные
// команды одной последовательности выполняются в мире предыдущего шага.
export function traceCommand(ir: IR, sc: CommandScenario, args: Dict[], point?: SourcePoint): Trace {
  const trace: Trace = { args, steps: [] };
  const results = new Map<string, Observation>();
  const file = { path: '', points: point ? [point] : [], title: '', sections: { [sc.section]: { title: '' } }, scenarios: [sc] };
  const inner = reportFor('check', true);
  check(inner, [file], undefined, ir, results, trace);
  const failure = results.get(sc.id);
  if (failure && 'reason' in failure) {
    // ошибка самого сценария — с её кодом и координатами, а не сбоем сверки; partial — шаги до неё (explore: номер шага)
    const d = inner.diagnostics.find(x => x.severity === 'error' && x.source === 'scenario');
    if (d) throw Object.assign(new InputError({ ...d, scenario: d.scenario ?? sc.id }, `${sc.id}: ${failure.reason}`), { partial: trace.steps });
    throw Object.assign(new Error(`${sc.id}: ${failure.reason}`), { partial: trace.steps });
  }
  if (trace.steps.length !== args.length) throw new Error(`${sc.id}: неполная трасса симулятора`);
  return trace;
}

// Наблюдение запроса или чтения (parity --include-reads, P03): тот же путь, что в check, без печати диагностики;
// мир given и фактический ответ симулятора — до сравнения с then (поля then в ответ не подставляются).
export type ReadObservation = { world: Record<string, Record<string, Dict>>; out: Dict };
// Наблюдения многошагового сценария (parity, F01 M4): шаги — на мире после прошлого шага, как в check; на шаг —
// трасса команды (состояния given и созданных прошлыми шагами, созданные, события, уведомления) или ответ запроса/чтения.
// Ожидания then шага-команды не сверяются (это check), ошибка самого сценария — с её кодом.
export type FlowObservation = { kind: 'command'; step: Step; withdraw: string[] } | ({ kind: 'query' | 'read' } & ReadObservation);
export function traceFlow(ir: IR, f: StepsScenario, point?: SourcePoint): FlowObservation[] {
  const obs: FlowObservation[] = [];
  const file = { path: '', points: [], flowPoints: point ? [point] : [], title: '', sections: { [f.section]: { title: '' } },
    scenarios: [], flows: [{ ...f, index: 0 }] } as unknown as LoadedScenarios;
  const inner = reportFor('check', true);
  check(inner, [file], undefined, ir, undefined, undefined, false, undefined, obs);
  const d = inner.diagnostics.find(x => x.severity === 'error');
  if (d) throw Object.assign(new InputError({ ...d, scenario: d.scenario ?? f.id }, `${f.id}: ${d.message}`), { partial: obs.map(o => (o as any).step) });
  if (obs.length !== f.steps.length) throw new Error(`${f.id}: неполная трасса симулятора (${obs.length} из ${f.steps.length} шагов)`);
  return obs;
}

export function observeRead(ir: IR, sc: QueryScenario | ReadScenario, point?: SourcePoint): ReadObservation {
  const results = new Map<string, Observation>();
  const file = { path: '', points: point ? [point] : [], title: '', sections: { [sc.section]: { title: '' } }, scenarios: [sc] };
  const inner = reportFor('check', true);
  const seen: Partial<ReadObservation> = {};
  check(inner, [file], undefined, ir, results, undefined, false, seen);
  const failure = results.get(sc.id);
  if (failure && 'reason' in failure) {
    const d = inner.diagnostics.find(x => x.severity === 'error' && x.source === 'scenario');
    if (d) throw new InputError({ ...d, scenario: d.scenario ?? sc.id }, `${sc.id}: ${failure.reason}`);
    throw new Error(`${sc.id}: ${failure.reason}`);
  }
  if (!seen.world || !seen.out) {
    const d = inner.diagnostics.find(x => x.severity === 'error' && x.source === 'scenario');
    if (d) throw new InputError({ ...d, scenario: d.scenario ?? sc.id });
    throw new Error(`${sc.id}: симулятор не дал ответа`);
  }
  return seen as ReadObservation;
}

// Сравнение наблюдает фактические результаты до проверки then. Проверка
// ожиданий и матрица относятся к check, а не к сравнению двух моделей.
// сценарии, которые не прошли на этой модели (mutate): id сценария или «(модель)» для ошибки вне сценария
export function scenarioFailures(ir: IR, files: LoadedScenarios[]): string[] {
  const r = reportFor('check', true);
  check(r, structuredClone(files), undefined, ir);
  return [...new Set(r.diagnostics.filter(d => d.severity === 'error').map(d => d.scenario ?? '(модель)'))].sort();
}

// покрытие проверок без вывода (explain --checks): прогон сценариев, как в check
type StepHit = (scenario: string, step: number, hit: CheckHit) => void;
export function checksOf(ir: IR, files: LoadedScenarios[], onStep?: StepHit): CheckCoverage[] {
  return check(reportFor('check', true), structuredClone(files), undefined, ir, undefined, undefined, onStep ?? true) ?? [];
}

// Исполненные ветки и создания из сценариев, чьи ожидания подтверждены (книга, 1.27): тот же прогон, что check --checks.
// role — роль сценария (у вложенного вызова её нет: initiator — роль команды сценария, вызвавшей его).
export type Witnessed = Fact & { scenario: string; step?: number; role?: string; initiator?: string };
export type ScenarioEvidence = { checks: CheckCoverage[]; checkSteps: Map<string, Set<number>>; facts: Witnessed[]; cells: Set<string>; failed: string[]; acts: Act[]; errors: Diagnostic[]; looks: Seen[] };
// действие подтверждённого сценария по порядку: команда (target — её запись, у фабрики нет; nested — отказала вызванная
// команда, всё откатилось) или чтение и запрос; step — у сценария с шагами; from — статус записи перед командой
// stage — где остановилась отказанная команда: status — таблица статусов, guard — правило команды (check — его адрес), data — запись
// (занятый id, уникальность), nested — вызванная команда, early — раньше правил: роль, входные данные, нет связанной записи,
// late — правила пройдены, но не нашлось связанной записи (в том числе той, чью команду надо вызвать) или календаря
export type Stage = 'status' | 'guard' | 'data' | 'nested' | 'early' | 'late';
export type Act = { scenario: string; step?: number; command?: string; target?: string; from?: string; read?: string; error?: string; nested?: boolean; stage?: Stage; check?: string };
function stageOf(out: { refusedCell?: string; nested?: boolean; data?: boolean; late?: boolean }, hits: CheckHit[], op: string): Pick<Act, 'stage' | 'check'> {
  if (out.nested) return { stage: 'nested' };
  if (out.refusedCell) return { stage: 'status' };
  if (out.data) return { stage: 'data' };
  if (out.late) return { stage: 'late' };
  const last = hits.at(-1);
  return last && !last.ok && last.id.startsWith(`${op}.@guard#`) ? { stage: 'guard', check: last.id } : { stage: 'early' };
}
export const checkStepKey = (check: string, ok: boolean, scenario: string) => [check, ok, scenario].join('|');
// cells — ячейки матрицы «Агрегат|Статус×Команда», как у check; только с targets (без них матрица не считается)
// looks — исходы условий: только с conditions, это второе вычисление каждого условия по частям
export function scenarioEvidence(ir: IR, files: LoadedScenarios[], targets?: CompiledModel['targets'], conditions: boolean | 'vectors' = false): ScenarioEvidence {
  const checkSteps = new Map<string, Set<number>>(), facts: Witnessed[] = [], acts: Act[] = [], looks: Seen[] = [], inner = reportFor('check', true);
  let cells = new Set<string>();
  const checks = check(inner, structuredClone(files), targets, ir, undefined, undefined, (id, step, hit) => {
    const key = checkStepKey(hit.id, hit.ok, id);
    if (!checkSteps.has(key)) checkSteps.set(key, new Set());
    checkSteps.get(key)!.add(step);
  }, undefined, undefined, f => facts.push(f), c => { cells = c; }, a => acts.push(a), conditions ? l => looks.push(l) : undefined, conditions === 'vectors') ?? [];
  const errors = inner.diagnostics.filter(d => d.severity === 'error'), failed = [...new Set(errors.map(d => d.scenario ?? '(модель)'))];
  return { checks, checkSteps, facts, cells, failed, acts, errors, looks };
}

// Ключи наблюдений (diff): одиночный — id; многошаговый — по ключу на шаг (D13), в порядке файла.
export type ObservationKey = { key: string; scenario: string; step?: number };
export const stepKey = (id: string, step: number) => `${id}#шаг${step}`;
export function observationKeys(files: LoadedScenarios[]): ObservationKey[] {
  return files.flatMap(file => {
    const flows = new Map((file.flows ?? []).map(f => [f.index, f]));
    const out: ObservationKey[] = [];
    for (let i = 0, k = 0; i < file.scenarios.length + flows.size; i++) {
      const f = flows.get(i);
      if (f) out.push(...f.steps.map((_, n) => ({ key: stepKey(f.id, n + 1), scenario: f.id, step: n + 1 })));
      else { const id = file.scenarios[k++].id; out.push({ key: id, scenario: id }); }
    }
    return out;
  });
}

export function simulate(ir: IR, files: LoadedScenarios[]) {
  const results = new Map<string, Observation>();
  check(reportFor('check', true), structuredClone(files), undefined, ir, results);
  return results;
}

// что исполнено при прогоне simulate, по ключу наблюдения: операции с ветками, вложенные вызовы — тоже (отказ — ничего)
export type Ran = { operation: string; branch: number };
const executions = new WeakMap<Map<string, Observation>, Map<string, Ran[]>>();
export const executedOf = (results: Map<string, Observation>): ReadonlyMap<string, Ran[]> => executions.get(results) ?? new Map<string, Ran[]>();
// нарушенные гарантии (F02) по ключу наблюдения при прогоне simulate: те же сообщения, что у check
const guarantees = new WeakMap<Map<string, Observation>, Map<string, string[]>>();
export const brokenGuarantees = (results: Map<string, Observation>) => guarantees.get(results) ?? new Map<string, string[]>();

// null в сценарии — «поля нет» (необязательное поле без значения)
// во вложенных объектах тоже: поле со значением null — то же, что его нет (как в Go-тестах через HTTP)
function noNulls(x: unknown): unknown {
  return Array.isArray(x) ? x.map(noNulls)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, noNulls(v)])) : x;
}
// значения равны (пустое и null — одно); то же правило у then.<Вид>
function same(a: unknown, b: unknown) { return !difference(noNulls(b) ?? null, noNulls(a) ?? null); }

// then.unchanged (F02): после действия — как до него; у записи — поля модели и вычисляемые; others — все записи,
// которых нет в then. Как и у then.<Вид>: неизменное поле симулятор проверяет и у команды с кодом агента (impl/);
// что код агента его не трогает — проверяет Go-тест
function unchangedBroken(ir: IR, sc: CommandScenario, world: World, after: World, withDerived: ReturnType<typeof createSimulator>['withDerived']): string[] {
  if ('error' in sc.then || !sc.then.unchanged) return [];
  const out: string[] = [];
  const listed = new Set(Object.entries<Dict[]>(sc.then.states).flatMap(([t, l]) => (thenIds(ir, sc.given, t, l) as string[]).map(id => `${t}|${id}`)));
  const recs = sc.then.unchanged.records.map(r => ({ type: r.type, id: r.id ?? Object.keys(world[r.type] ?? {})[0], fields: r.fields }));
  if (sc.then.unchanged.others) for (const [t, byId] of Object.entries(world)) for (const id of Object.keys(byId))
    if (!listed.has(`${t}|${id}`) && !recs.some(r => r.type === t && r.id === id)) recs.push({ type: t, id, fields: 'all' });
  for (const r of recs) {
    const a = ir.aggregates[r.type], name = Object.keys(world[r.type]).length > 1 ? `${r.type} ${r.id}` : r.type;
    const was = withDerived(a, world[r.type][r.id]), now = after[r.type]?.[r.id];
    if (!now && !sc.then.unchanged.records.some(x => x.type === r.type && (x.id === undefined || x.id === r.id))) continue;   // others: удалённые сверяет then.deleted
    if (!now) { out.push(`then.unchanged: ${name} — запись удалена`); continue; }
    const got = withDerived(a, now);
    // все поля — в порядке модели, затем вычисляемые
    const fields = r.fields === 'all' ? [...new Set([...Object.keys(a.fields), ...Object.keys(a.derived ?? {}), ...Object.keys(was), ...Object.keys(got)])] : r.fields;
    for (const k of fields) if (!same(got[k], was[k]))
      out.push(`then.unchanged: ${name}.${k} = ${got[k] === undefined ? 'пусто' : JSON.stringify(got[k])}, было ${was[k] === undefined ? 'пусто' : JSON.stringify(was[k])}`);
  }
  return out;
}

// порядок событий (F02, eventsInOrder): только когда набор совпал — иначе это другое расхождение
function orderBroken(sc: CommandScenario, events: { name: string }[]): string | undefined {
  if ('error' in sc.then || !sc.then.eventsInOrder) return;
  const want = sc.then.events.map((e: { name: string }) => e.name), order = events.map(e => e.name);
  if ([...want].sort().join() !== [...order].sort().join() || want.join() === order.join()) return;
  return `then.events: порядок [${order.join(', ')}], ожидался [${want.join(', ')}] (eventsInOrder)`;
}

function check(report: Report, files: LoadedScenarios[], targets: CompiledModel['targets'] | undefined, ir: IR,
  results?: Map<string, Observation>, traceOf?: Trace, withChecks: boolean | StepHit = false, seen?: Partial<ReadObservation>, flowObs?: FlowObservation[],
  onFact?: (fact: Witnessed) => void, onCells?: (cells: Set<string>) => void, onAct?: (act: Act) => void, onLook?: (look: Seen) => void, vectors = false): CheckCoverage[] | undefined {
  const { log, strict, summary } = report;
  if (summary.errors) return;
  summary.total = files.reduce((n, f) => n + f.scenarios.length + (f.flows?.length ?? 0), 0);
  // запись id «агрегат_число» (числовые ключи) -> id домена; чужой префикс там, где модель знает вид id, — ошибка сценария
  const IDS = new Map<string, ScenarioIds>();
  if (!traceOf && !seen && !flowObs) for (const f of files) for (const [id, x] of resolveScenarioIds(ir, f, once(ir, 'profile', () => loadProfile()), !!results)) IDS.set(id, x);

  // цели заготовок Postgres-тестов — то же правило, что у стенда (rel.ts: stubPlan)
  // ключи настраиваемых полей, занятые полями модели (только с Postgres: в памяти ключи не делятся)
  const profile = once(ir, 'profile', () => loadProfile());
  const PG = profile.storage?.kind === 'postgres';
  const STUB_TARGETS = PG ? once(ir, 'stubs', () => stubPlan(ir, buildRel(ir, profile)).targets) : new Set<string>();
  const sim = createSimulator(ir, STUB_TARGETS);
  const { withDerived } = sim;
  const { kinds: KINDS, prefix: PREFIX, refType, reservedIn, reservedText, violated } = sim;   // вид id агрегата: строка, число из базы (storage.keys: bigint), UUID (@idKey("uuid"))
  let current: { scenario: string; location: SourcePoint; command?: string } | undefined;
  const earlyRemarks: string[] = [];   // замечания, найденные при прогоне сценариев
  // что читают выражения — по общему разбору (expr-scope.ts); строится, только когда нужен
  let index: ReturnType<typeof expressionIndex> | undefined;
  const exprs = () => (index ??= once(ir, 'expressions', () => expressionIndex(ir)));
  // системный справочник назван по таблице (с 0.5.0): прежнее имя <Enum>Dict в сценарии — подсказка с новым
  const dictRenamed = (msg: string): string => {
    const name = /нет (?:агрегата|команды|представления) (\w+)/.exec(msg)?.[1];
    if (name) for (const [n, a] of Object.entries<any>(ir.aggregates)) for (const e of a.dictionary?.enums ?? (a.dictionary?.enum ? [a.dictionary.enum] : []))
      if (name.includes(`${e}Dict`) && `${e}Dict` !== n) return ` — системный справочник назван по таблице: ${name.replace(`${e}Dict`, n)}`;
    // «в given нет DictCaseType»: в сценарии агрегат мог остаться под прежним именем
    const missing = /в given нет (\w+)/.exec(msg)?.[1], d = missing && (ir.aggregates as any)[missing]?.dictionary;
    const was = d ? (d.enums ?? (d.enum ? [d.enum] : [])).map((e: string) => `${e}Dict`).filter((x: string) => x !== missing) : [];
    if (was.length) return ` — системный справочник назван по таблице: прежнее имя в сценарии (${was.join(', ')}) замените на ${missing}`;
    return '';
  };
  // HTTP проекта (R56, R63): внешние участники — разрешённые хоть где-то, кроме System (как api.External)
  const HTTP = httpEnabled(profile);
  let routesMemo: ReturnType<typeof httpRoutes> | undefined;
  const ROUTES_HTTP = () => (routesMemo ??= once(ir, 'routes', () => httpRoutes(ir)));
  const viaHttp = (role: string) => role !== SYSTEM && (ir.actors as string[]).includes(role);
  // нулевое значение параметра в записи сценария — для подсказки
  const zeroOf = (p: any): string => p.type === 'int' || p.type === 'decimal' ? '0' : p.type === 'list' ? '[]' : p.type === 'enum' ? (p.values?.[0] ?? '…')
    : String(p.type).startsWith('ref:') ? 'id существующей записи' : p.type === 'plainDate' ? '"2026-03-05"' : p.type === 'utcDateTime' ? '"2026-03-05T09:00:00+03:00"' : '""';
  const fail = (id: string, msg: string, code: 'scenario.check' | 'scenario.view' | 'scenario.read' | 'scenario.section' | 'scenario.command' | 'scenario.evaluation' | 'model.sample' = 'scenario.check', location?: SourcePoint) => {
    msg = STEP.prefix + msg + dictRenamed(msg);
    // «Агрегат.поле = …» или «Событие.поле = …»: вид id, который ждёт поле
    const m = /(\w+)\.(\w+) = /.exec(msg), a = m && (ir.aggregates as any)[m[1]];
    const f = m && (a ? a.fields[m[2]] : (ir as any).events?.[m[1]]?.[m[2]]);
    const t = m && a && m[2] === 'id' ? m[1] : [f?.type, f?.of?.type].find((x: any) => typeof x === 'string' && x.startsWith('ref:'))?.slice(4);
    const message = showIds(IDS.get(id)?.legend, msg, t ? PREFIX[t] : undefined);
    const rk = STEP.key ?? id;   // шаг многошагового — свой ключ наблюдения
    if (results && !results.has(rk)) results.set(rk, { reason: message });
    report.add({ code, message: current ? message : `${id}: ${message}`, severity: 'error',
      source: CODES[code].source, location, ...current });
    const line = `  ✖ ${id}: ${message}`;
    failed.push(line);
    log(line);
  };
  const failed: string[] = [];   // ошибки ещё раз — в конце, рядом с итогом (вывод длинный)
  // шаг многошагового сценария (F01): мир перед шагом, мир после него, начало сообщений «шаг N (операция): »
  // trace, refs, seen — наблюдения шага для parity (traceFlow): трасса команды, записи для сравнения (given и созданные), ответ чтения
  const STEP: { world?: World; after?: World; ids?: Record<string, Record<string, Dict>>; prefix: string;
    trace?: Trace; refs?: { t: string; id: string }[]; seen?: Partial<ReadObservation>; key?: string;
    numbered?: Map<string, string> } = { prefix: '' };   // numbered — вид → шаг с отказом, выдавший ему номер @number (1.12.1)
  const rkey = (sc: Scenario) => STEP.key ?? sc.id;   // ключ наблюдения (diff): у шага — stepKey   // ids — stepWorlds: как предскажет Go-тест
  const worldOf = (sc: Scenario) => STEP.world ?? sim.buildWorld(sc, m => fail(sc.id, m));
  const stepScenario = (f: StepsScenario, st: ScenarioStep): Scenario => {
    const common = { id: f.id, section: f.section, title: f.title, ...(f.why !== undefined ? { why: f.why } : {}), given: f.given };
    if (st.when) return { ...common, when: st.when, then: st.then, ...(f.rules ? { rules: f.rules } : {}) };
    if (st.query) return { ...common, query: st.query, then: st.then, ...(f.rules ? { rules: f.rules } : {}) };
    return { ...common, read: st.read!, then: st.then as any };
  };
  // по значению, не по записи: порядок ключей структуры (в том числе элемента списка) не важен (19a)
  // где именно расходится вложенное значение: « (payments[0].amount: 100, модель даёт 90)»; у простого — пусто
  const where = (got: unknown, want: unknown) => {
    const d = difference(noNulls(want) ?? null, noNulls(got) ?? null);
    return d?.path ? ` (${d.path.replace(/^\./, '')}: ${JSON.stringify(d.expected ?? null)}, модель даёт ${JSON.stringify(d.actual ?? null)})` : '';
  };
  // then.items: объект — перечисленные поля (рекурсивно), список — та же длина и элементы по порядку
  const partial = (g: unknown, w: unknown): boolean =>
    Array.isArray(w) ? Array.isArray(g) && g.length === w.length && w.every((x, i) => partial(g[i], x))
    : w && typeof w === 'object' ? !!g && typeof g === 'object' && !Array.isArray(g) && Object.entries(w).every(([k, x]) => partial((g as Dict)[k], x))
    : same(g, w);

  // ---------- 1. образцы ----------
  if (!results) log(`\nОбразцы: ${irPath}\n`);
  if (targets) for (const [name, agg] of Object.entries(ir.aggregates))
    for (const status of agg.fields[agg.stateField].values!) {
      const bad = violated(agg, instantiate(agg, status));
      if (bad.length) {
        const target = targets.aggregates.get(name);
        fail(`${name}.${status}`, `образец нарушает ${bad.map(i => i.id).join(', ')}`, 'model.sample', target && position(target));
      }
      else log(`  ✔ ${name}.${status}`);
    }

  // ---------- уведомления (@notify, @unnotify) ----------
  const coveredNotes = new Set<string>();   // "notify#i" / "unnotify#i" — правило сработало в сценарии, который его проверяет

  // ---------- запрос к представлению ----------
  const coveredViews = new Set<string>();   // "Type.View"
  const coveredViewErrors = new Set<string>(); // "Type.View:Error"

  function checkQuery(sc: QueryScenario) {
    const type = viewOwnerOf(ir, sc.query.view);
    if (!type) { fail(sc.id, `нет представления ${sc.query.view}`, 'scenario.view'); return; }
    const v = ir.aggregates[type].views![sc.query.view];
    const denied = !v.actors.includes(sc.query.actor);
    if (!results && denied && !('error' in sc.then && sc.then.error === 'ActorNotAllowed'))
      fail(sc.id, `${sc.query.actor} не может смотреть ${sc.query.view} (разрешено: ${v.actors.join(', ')}; отказ — then: { error: ActorNotAllowed })`);
    for (const [k, x] of Object.entries(sc.query.args)) {
      const p = v.params[k];
      if (!p) fail(sc.id, `у ${sc.query.view} нет параметра «${k}»`);
      else if (x === null && !p.optional) {
        fail(sc.id, `${sc.query.view}.${k}: null недопустим — передайте значение параметра явно`);
        return;
      } else if (x !== null && p.type === 'enum' && !p.values.includes(x)) fail(sc.id, `${sc.query.view}.${k} = «${x}» — не значение ${p.enum} (${p.values.join(', ')})`);
    }
    // обязательность — как у GET (queryRequired, R56): список без значения — пустой, как в генераторе и прямом вызове
    for (const [k, p] of Object.entries<any>(v.params))
      if (queryRequired(p) && !(k in sc.query.args)) fail(sc.id, `не передан параметр «${k}» представления ${sc.query.view}`);
    const world = worldOf(sc);
    if (!world) return;
    // ссылка из given на агрегат с @idKey("uuid") или на значение справочника, которых в given нет: в Postgres создаётся запись-заготовка,
    // и представление по этому агрегату её увидит (в памяти и в симуляторе её нет)
    for (const [t, byId] of Object.entries(world)) for (const state of Object.values(byId)) for (const r of Object.values<any>((ir.aggregates[t] as any).relations ?? {}))
      if (r.aggregate === type && STUB_TARGETS.has(type)) for (const rid of [state[r.field]].flat().filter(Boolean))
        if (!world[type]?.[rid as string]) earlyRemarks.push(`${sc.id}: given ${t}.${r.field} ссылается на ${type}, которого нет в given, а представление — по ${type}: в Postgres в списке появится запись-заготовка — добавьте ${type} в given`);
    if (sc.query.sort !== undefined && !v.sortable) fail(sc.id, `sort — у представления с @sortable; у ${sc.query.view} его нет`);
    if ((sc.query.limit !== undefined || sc.query.after !== undefined) && !v.page) fail(sc.id, `limit и after — у представления с @page; у ${sc.query.view} его нет`);
    if (sc.query.count && !v.count) fail(sc.id, `count — у представления с @count; у ${sc.query.view} его нет`);
    if (!results && !!sc.query.count !== ('count' in sc.then) && !('error' in sc.then)) fail(sc.id, `счётчик: query.count: true и then: { count: N } — вместе`);
    if (!results && 'more' in sc.then && sc.then.more !== undefined && !v.page) fail(sc.id, `then.more — у представления с @page; у ${sc.query.view} его нет`);
    resetChecks(sc.query.actor);
    const out: any = denied ? { error: 'ActorNotAllowed' } : sim.runQuery(world, type, sc.query.view, { ...sc.query.args }, { id: sc.query.as ?? '', role: sc.query.actor }, sc.query.count ? { all: true } : { limit: sc.query.limit, after: sc.query.after, sort: sc.query.sort });
    pendingHits = sim.takeChecks();
    if (onAct) pendingActs = [{ read: type, ...(out.error ? { error: out.error } : {}) }];
    if (seen ?? STEP.seen) Object.assign((seen ?? STEP.seen)!, { world, out });
    if (results) {
      // Идентификаторы исходных строк проекции не входят в её результат.
      if ('error' in out) observe(sc, world, out);
      else if (sc.query.count) observe(sc, world, { count: out.ids.length });
      else if (out.items) observe(sc, world, { items: out.items, more: out.more });
      else observe(sc, world, out);
      return;
    }
    const calc = v.projection?.call && ruleCall(ir, v.projection.call)?.name;
    if (calc && !('error' in out) && sim.rules()[calc] === undefined) fail(sc.id, `${sc.query.view}: ответ ${calc}() даёт код impl/ — задайте его в сценарии: given: { rules: { ${calc}: { ${Object.entries<any>(ir.types![v.projection!.model]).filter(([, f]) => !f.optional).map(([f]) => `${f}: …`).join(', ')} } } }`);
    if (!('error' in out) && !('error' in sc.then)) cover(coveredViews, `${type}.${sc.query.view}`);
    if ('error' in sc.then) {
      if (!('error' in out)) fail(sc.id, `ожидалась ошибка ${sc.then.error}, а модель показывает [${out.ids.join(', ')}]`);
      else if (out.error !== sc.then.error) fail(sc.id, `ожидалась ошибка ${sc.then.error}, модель даёт ${out.error}`);
      else cover(coveredViewErrors, `${type}.${sc.query.view}:${out.error}`);
    } else if ('error' in out) fail(sc.id, `ожидался список, а модель даёт ошибку ${out.error}${out.error === 'NotFound' ? ' — нет агрегата по id из параметра: добавьте его в given' : ''}`);
    else if ('count' in sc.then) {
      if (out.ids.length !== sc.then.count) fail(sc.id, `then.count: ${sc.then.count}, модель: ${out.ids.length}`);
    } else if ('items' in sc.then || 'rows' in sc.then) {
      // строки результата: проекция или сводка; в сценарии items и rows — одно и то же (сравниваются указанные поля, по порядку)
      const want: Dict[] = (sc.then as any).items ?? (sc.then as any).rows, got: Dict[] | undefined = out.items ?? out.rows;
      if (!got) { fail(sc.id, `then.items / then.rows — у проекции (@project) или сводки (@groupBy); ${sc.query.view} отдаёт агрегаты: then: { ids: [...] }`); return; }
      const one = (sc.then as any).result === true;
      if (one !== !!v.single) { fail(sc.id, v.single ? `${sc.query.view} — один результат: then: { result: { поля } }` : `then.result — у представления с одним результатом; ${sc.query.view} отдаёт список: then: { rows: [...] }`); return; }
      const at = (i: number) => (one ? 'then.result' : `then[${i}]`);
      if (got.length !== want.length) fail(sc.id, `then: ${want.length} строк(и), модель даёт ${got.length}: ${JSON.stringify(got)}`);
      else want.forEach((w, i) => {
        for (const [k, x] of Object.entries(w))
          if (!(k in got[i])) fail(sc.id, `${at(i)}: в ${one ? 'результате' : 'строке'} нет поля «${k}»`);
          else if (!partial(got[i][k], x)) fail(sc.id, `${at(i)}.${k} = ${JSON.stringify(x)}, модель даёт ${JSON.stringify(got[i][k])}`);
      });
    } else if (out.items || out.rows) fail(sc.id, v.single ? `${sc.query.view} — один результат: then: { result: { поля } }` : `${sc.query.view} — ${out.rows ? 'сводка' : 'проекция'}: then: { rows: [{ поля }, ...] } (или items)`);
    else if (out.ids.join(',') !== sc.then.ids.join(','))
      fail(sc.id, `then: ids [${sc.then.ids.join(', ')}], модель даёт [${out.ids.join(', ')}]`);
    else if (sc.then.more !== undefined && out.more !== sc.then.more)
      fail(sc.id, `then.more: ${sc.then.more}, модель: ${out.more ? 'страница не последняя' : 'дальше записей нет'}`);
  }

  const unknownIn = (t: string, data: Dict) => unknownExpectationKeys(ir, t, data);

  // ---------- чтение по id ----------
  const coveredReads = new Set<string>();   // "Type:ok" / "Type:NotFound" / ...
  function checkRead(sc: ReadScenario) {
    const { type } = sc.read;
    const agg = ir.aggregates[type];
    if (!agg) { fail(sc.id, `read: нет агрегата ${type}`, 'scenario.read'); return; }
    const world = worldOf(sc);
    if (!world) return;
    resetChecks(sc.read.actor);
    const read = sim.read(world, sc.read);
    pendingHits = sim.takeChecks();
    const out = 'error' in read ? { error: read.error } : read;
    if (onAct) pendingActs = [{ read: type, ...('error' in read ? { error: read.error } : {}) }];
    if (seen ?? STEP.seen) Object.assign((seen ?? STEP.seen)!, { world, out });
    if (results) { observe(sc, world, out); return; }
    // отказ по условию чтения закрывает пробел, отсутствующий id — нет
    cover(coveredReads, `${type}:${'error' in read ? (read.error === 'NotFound' && !read.denied ? 'missing' : read.error) : 'ok'}`);
    if ('error' in sc.then) {
      if (!('error' in out)) fail(sc.id, `ожидалась ошибка ${sc.then.error}, а чтение проходит`);
      else if (out.error !== sc.then.error) fail(sc.id, `ожидалась ошибка ${sc.then.error}, модель даёт ${out.error}`);
    } else if ('error' in out) fail(sc.id, `ожидалось чтение, а модель даёт ошибку ${out.error}`);
    else if (unknownIn(type, sc.then.fields).length) fail(sc.id, `then: у ${type} нет полей ${unknownIn(type, sc.then.fields).join(', ')}`);
    else for (const [k, v] of Object.entries(sc.then.fields))
      if (!same(out.state[k], v)) fail(sc.id, `then: ${type}.${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify(out.state[k])}${where(out.state[k], v)}`);
  }

  // ---------- проход по сценариям ----------
  const coveredCells = new Set<string>();    // "Type|Status×Command"
  const coveredBranches = new Set<string>(); // "Type.Command#i"
  // Зачёт только после сравнения всех ожиданий сценария, включая события и уведомления.
  const observations: [Set<string>, string][] = [];
  const cover = (set: Set<string>, key: string) => observations.push([set, key]);
  const passed = new Set<string>();
  // покрытие проверок: что достигнуто выполнением сценария (when, query, read), зачёт — как у остального, после всех ожиданий
  const checkHits: CheckHits = new Map();
  type LocatedHit = CheckHit & { step?: number };
  let pendingHits: LocatedHit[] = [];
  let pendingLooks: Omit<Seen, 'scenario'>[] = [];   // исходы условий (onLook) — так же, после всех ожиданий
  let role: string | undefined;
  const resetChecks = (by?: string) => { sim.takeChecks(); sim.takeTrace(); pendingLooks = []; role = by; };
  const watching = watchingOf(ir);
  if (watching) sim.watch(watching);
  if (onLook) sim.watch(observer(ir, l => pendingLooks.push({ ...l, ...(role ? { role } : {}) }), vectors));
  // исполненные ветки (onFact): как проверки — у шага свой номер, публикация — после всех ожиданий сценария
  type LocatedFact = Fact & { step?: number; role?: string; initiator?: string };
  let pendingFacts: LocatedFact[] = [];
  let pendingActs: Omit<Act, 'scenario'>[] = [];   // действия (onAct) — так же
  // Поля, которые в сценарии меняются, но модель их не меняет: это делает код агента, проверяют Go-тесты.
  // Поле, которое по сценарию не меняется, симулятор проверяет и у команды с кодом агента.
  // поля, которые пишет код агента: симулятор их не знает, проверяют Go-тесты. Агрегат.Команда -> поле -> сценарии
  const skipped = new Map<string, Map<string, string[]>>();
  const skip = (cmd: string, field: string, id: string) => {
    const m = skipped.get(cmd) ?? new Map<string, string[]>();
    m.set(field, [...(m.get(field) ?? []), id]);
    skipped.set(cmd, m);
  };

  // Поля, которые команда меняет формально (модель знает как) — остальные меняет агент.
  function formalFields(cmd: Command, agg: Aggregate, args: Dict) {
    const own = new Set<string>([agg.stateField, ...Object.keys(args)]); // аргументы с именем поля — приближение эффекта агента
    const created = new Set<string>(['id']);
    for (const b of branchesOf(cmd)) {
      Object.keys(b.set ?? {}).forEach(f => own.add(f));
      for (const cr of createsOf(b)) {
        const t = ir.aggregates[cr.aggregate];
        // одноимённый аргумент: параметр агента — приближение эффекта (симулятор пишет его, R17); участвующий в CEL у
        // команды с хуком — поле может заполнить хук (R24): не формальное, проверка — в Go-тестах
        const hook = agentParams(cmd).length > 0;
        const byArg = Object.keys(args).filter(k => !hook || agentParams(cmd).includes(k));
        [t.stateField, cr.link, ...(cr.copy ?? []), ...Object.keys(cr.set ?? {}), ...byArg].forEach(f => { if (f) created.add(f); });
        if (cr.backlink) own.add(cr.backlink);
      }
      if (b.invokes.length || b.invokesEach.length) own.add('*related'); // связанные агрегаты меняются их собственными командами — формально
    }
    if (cmd.factory) own.forEach(f => created.add(f));   // фабрика: её агрегат — созданный
    return { own, created };
  }

  // одна операция сценария (одиночного или шага): ошибка вычисления — ошибка сценария, ошибка плана — инструментов
  const attempt = (sc: Scenario, file: LoadedScenarios) => {
    try { checkScenario(sc, file); } catch (e: unknown) {
      // ошибка построения плана исполнения — инструментов, не сценария: проверка останавливается (R41c)
      if (e instanceof PlanError) throw e;
      // Ошибка вычисления относится к одному сценарию, остальные проверяются.
      const key = /No such key: (\w+)/.exec(String((e as Error)?.message ?? e))?.[1];
      const cmd = sc.when?.command, owner = cmd ? ownerOf(ir, cmd) : undefined;
      const isParam = key && cmd && owner && ir.aggregates[owner].commands[cmd].params[key];
      fail(sc.id, key && isParam ? `у команды ${cmd} в сценарии нет параметра ${key} (необязательный — в модели через has(input.${key}))`
        : key ? `нет значения «${key}» (необязательное поле — в модели через has(….${key}))`
        : `ошибка вычисления: ${String((e as Error)?.message ?? e).split('\n')[0]}`, 'scenario.evaluation');
    }
  };
  const commit = (id: string, hits: LocatedHit[]) => {
    for (const [set, key] of observations) set.add(key);
    for (const f of pendingFacts) onFact?.({ ...f, scenario: id });
    for (const a of pendingActs) onAct?.({ ...a, scenario: id });
    for (const l of pendingLooks) onLook?.({ ...l, scenario: id });
    for (const h of hits) {
      // Номера шагов нужны книге только после успешной проверки всего сценария.
      if (typeof withChecks === 'function' && h.step) withChecks(id, h.step, h);
      const e = checkHits.get(h.id) ?? { passed: new Set<string>(), refused: new Set<string>() };
      (h.ok ? e.passed : e.refused).add(id);
      checkHits.set(h.id, e);
    }
    passed.add(id);
    log(`  ✔ ${id}`);
  };
  // многошаговый (F01): мир шага — мир после прошлого (после отказа — прежний); первый неожиданный результат
  // останавливает сценарий; время — своё у шага, номера @number и внешние правила — сценария
  const checkFlow = (f: StepsScenario, file: LoadedScenarios) => {
    try { return flowSteps(f, file); } finally { STEP.refs = undefined; STEP.numbered = undefined; }   // записи для parity — на весь сценарий
  };
  const flowSteps = (f: StepsScenario, file: LoadedScenarios) => {
    const hits: LocatedHit[] = [], facts: LocatedFact[] = [], acts: typeof pendingActs = [], looks: typeof pendingLooks = [];
    const scs = f.steps.map(st => stepScenario(f, st)), worlds = stepWorlds(ir, f);
    sim.begin(scs[0]);
    let world = sim.buildWorld(scs[0], m => fail(f.id, m));
    for (const [n, sc] of scs.entries()) {
      if (!world) return false;
      const before = summary.errors;
      sim.at((sc.when ?? sc.query ?? sc.read)?.at);
      STEP.world = world; STEP.after = world; STEP.ids = worlds[n];
      STEP.prefix = `шаг ${n + 1} (${sc.when?.command ?? sc.query?.view ?? `чтение ${sc.read!.type}`}): `;
      if (current) current.command = sc.when?.command;
      if (flowObs) {
        if (n === 0) STEP.refs = Object.entries<Dict[]>(f.given).flatMap(([t, records]) => givenIds(ir, f.given, t).slice(0, records.length).map(id => ({ t, id })));
        if (sc.when) STEP.trace = { args: [sc.when.args], steps: [] }; else STEP.seen = {};
      }
      if (results) STEP.key = stepKey(f.id, n + 1);
      pendingHits = []; pendingFacts = []; pendingActs = []; pendingLooks = [];
      try { attempt(sc, file); } finally { STEP.world = undefined; STEP.prefix = ''; STEP.key = undefined; STEP.ids = undefined; }   // следующий сценарий — без данных шага
      if (flowObs) {
        const tr = STEP.trace, sn = STEP.seen;
        STEP.trace = undefined; STEP.seen = undefined;
        if (tr?.steps.length) flowObs.push({ kind: 'command', step: tr.steps[0], withdraw: tr.steps[0].withdrawn });
        else if (sn?.out) flowObs.push({ kind: sc.query ? 'query' : 'read', world: sn.world!, out: sn.out });
        else return false;
      }
      if (typeof withChecks === 'function') for (const hit of pendingHits) hit.step = n + 1;
      hits.push(...pendingHits);
      facts.push(...pendingFacts.map(x => ({ ...x, step: n + 1 })));
      acts.push(...pendingActs.map(x => ({ ...x, step: n + 1 })));
      looks.push(...pendingLooks.map(x => ({ ...x, step: n + 1 })));
      if (summary.errors !== before) return false;
      world = STEP.after;
    }
    pendingHits = hits; pendingFacts = facts; pendingActs = acts; pendingLooks = looks;
    return true;
  };

  for (const file of files) {
    log(`\nСценарии: ${file.path}\n`);
    // в порядке файла: одиночные — по своим координатам, многошаговые — на своих местах (index)
    const flows = new Map((file.flows ?? []).map((f, k) => [f.index, { f, point: file.flowPoints![k] }]));
    const order: ({ sc: Scenario; point: SourcePoint } | { f: StepsScenario; point: SourcePoint })[] = [];
    let k = 0;
    for (let i = 0; order.length < file.scenarios.length + flows.size; i++)
      order.push(flows.get(i) ?? { sc: file.scenarios[k], point: file.points[k++] });
    for (const x of order) {
      const id = 'f' in x ? x.f.id : x.sc.id;
      current = { scenario: id, location: x.point, command: 'sc' in x ? x.sc.when?.command : undefined };
      const before = summary.errors;
      observations.length = 0;
      pendingHits = []; pendingFacts = []; pendingActs = []; pendingLooks = [];
      if ('f' in x) { if (flowObs || (!traceOf && !seen)) checkFlow(x.f, file); }
      else attempt(x.sc, file);
      if (summary.errors === before && ('sc' in x || (!results && !traceOf && !seen && !flowObs))) commit(id, pendingHits);
    }
  }

  function observe(sc: Scenario, world: World, result: Dict) {
    if (results?.has(rkey(sc))) return;
    if (result.error && !ir.errors.includes(result.error) && !BUILTIN_ERRORS.includes(result.error)) {
      results?.set(rkey(sc), { reason: result.error });
      return;
    }
    const input = { world, action: sc.when ?? sc.query ?? sc.read, rules: sim.rules() };
    results?.set(rkey(sc), { input, result: noNulls(result) });
  }

  function checkScenario(sc: Scenario, file: LoadedScenarios) {
    if (!STEP.world) sim.begin(sc);
    const RULES = sim.rules();
    for (const e of ruleProblems(ir, RULES)) fail(sc.id, e);
    for (const e of IDS.get(sc.id)?.errors ?? []) fail(sc.id, e);
    if (!file.sections?.[sc.section]) fail(sc.id, !file.sections ? 'в файле нет разделов (sections)' : sc.section === undefined ? 'не указан раздел (section)' : `нет раздела «${sc.section}»`, 'scenario.section');
    if (!results && 'error' in sc.then && !(ir as any).errors.includes(sc.then.error) && !BUILTIN_ERRORS.includes(sc.then.error))
      fail(sc.id, `then.error: нет ошибки ${sc.then.error} (ошибки модели — @error; встроенные: ${BUILTIN_ERRORS.join(', ')})`);
    // роль сценария — из объявленных (enum ролей), иначе Go-тест получил бы несуществующую domain.Role… (R63)
    const who = (sc.when ?? sc.query ?? sc.read)?.actor;
    const declared: string[] = (ir.roleEnum ? ir.enums?.[ir.roleEnum] : undefined) ?? ir.roles ?? ir.actors;
    if (who !== undefined && !declared.includes(who)) { fail(sc.id, `by: роль «${who}» не объявлена в модели (роли: ${declared.join(', ')})`); return; }
    // роль не принимается по HTTP (ни одна операция её не разрешает — нет в External): через HTTP был бы 401, а не отказ
    // сценария; тест Go в режиме SPEC_VIA=http проверяет сценарий прямым вызовом и пишет об этом в журнал (R63, решение человека)
    if (who !== undefined && who !== SYSTEM && !viaHttp(who) && HTTP) {
      const d = { source: 'scenario' as const, severity: 'warning' as const, code: 'scenario.http-role' as const, scenario: sc.id, field: `${sc.when ? 'when' : sc.query ? 'query' : 'read'}.by`,
        message: `роль «${who}» не принимается по HTTP (ни одна операция её не разрешает): через HTTP — 401 Unauthenticated, сценарий проверяется прямым вызовом` };
      report.add(d, `⚠ ${d.scenario}: ${d.field} — ${d.message}`);
    }
    if (sc.query) { checkQuery(sc); return; }
    if (sc.read) { checkRead(sc); return; }

    const type = ownerOf(ir, sc.when.command);
    if (!type) { fail(sc.id, `нет команды ${sc.when.command}`, 'scenario.command'); return; }
    const agg = ir.aggregates[type];
    const cmd = agg.commands[sc.when.command];
    const denied = !cmd.actors.includes(sc.when.actor);
    if (!results && denied && !('error' in sc.then && sc.then.error === 'ActorNotAllowed'))
      fail(sc.id, `${sc.when.actor} не может выполнять ${sc.when.command} (разрешено: ${cmd.actors.join(', ')}; отказ — then: { error: ActorNotAllowed })`);
    const factory = !!cmd.factory;
    // actor.id пишется в ссылку на участника (@participant), а as: нет — id пустой: в памяти проходит, в Postgres ключ "" не число
    if (!results && ir.participant && !sc.when.as && !('error' in sc.then)) {
      const op = `${type}.${sc.when.command}`;
      const writes = (t: string, set: Dict | undefined, site: string) => Object.keys(set ?? {})
        .filter(f => once(ir, `site ${site}.set.${f}`, () => exprs().site(`${site}.set.${f}`)).paths.has('actor.id') && refType(ir.aggregates[t]?.fields[f]) === ir.participant).map(f => `${t}.${f}`);
      const hit = branchesOf(cmd).flatMap((b: any, bi: number) => [...writes(type, b.set, `${op}#${bi}`),
        ...createsOf(b).flatMap((cr: any, ci: number) => writes(cr.aggregate, cr.set, `${op}#${bi}.creates#${ci}`))]);
      // замечание, а не ошибка: при ключе-коде участника и необязательной ссылке пустой id в Postgres станет NULL (КНО);
      // при числовом ключе запись упадёт — invalid input syntax for type bigint: ""
      if (hit.length) earlyRemarks.push(`${sc.id}: ${sc.when.command} пишет actor.id в ссылку на участника ${ir.participant} (${[...new Set(hit)].join(', ')}), а as: нет — id пустой; при числовом ключе участника запись в Postgres не пройдёт: задайте as:`);
    }
    if (!factory && !(STEP.world ? Object.keys(STEP.world[type] ?? {}).length || Object.keys(goneOf(STEP.world)).some(k => k.startsWith(`${type}|`)) : sc.given[type])) { fail(sc.id, `${sc.when.command} — команда ${type}, но в given нет ${type}`); return; }
    if (factory && sc.when.on) fail(sc.id, `when.on у фабрики не нужен: агрегат создаётся`);
    for (const [k, v] of Object.entries(sc.when.args)) {
      const p = cmd.params[k];
      if (!p) fail(sc.id, `у ${sc.when.command} нет параметра «${k}»`);
      else if (p.type === 'enum' && (typeof v !== 'string' || !p.values?.includes(v))) fail(sc.id, `${sc.when.command}.${k} = «${v}» — не значение ${p.enum} (${p.values?.join(', ')})`);
      else if (!results && p.type === 'json' && reservedIn(type, v).length && (!('error' in sc.then) || sc.then.error !== 'InvalidInput'))
        fail(sc.id, `${sc.when.command}.${k}: ${reservedIn(type, v).map(x => reservedText(type, x)).join('; ')} — команда откажет InvalidInput: задайте поле модели`);
      else if (p.type === 'list' && p.of?.type === 'enum' && Array.isArray(v))
        for (const x of v) if (!p.of.values?.includes(x)) fail(sc.id, `${sc.when.command}.${k}: «${x}» — не значение ${p.of.enum} (${p.of.values?.join(', ')})`);
    }

    // вход, который HTTP примет иначе, чем прямой вызов (R56): стандартный опубликованный маршрут, внешний участник —
    // нет обязательного поля тела (или null) → 400 InvalidInput до сервиса; прямой вызов берёт нулевое значение.
    // Сценарий, ждущий тот же отказ InvalidInput, согласован; иначе — ошибка с путём, ответом HTTP и исправлением (1.17)
    if (!results && HTTP && viaHttp(sc.when.actor)) {
      const route = routeOf(ROUTES_HTTP(), sc.when.command);
      const missing = route ? Object.entries<any>(cmd.params).filter(([k, p]) => bodyRequired(p) && (sc.when.args[k] === undefined || sc.when.args[k] === null)).map(([k]) => k) : [];
      const expects = 'error' in sc.then ? sc.then.error : undefined;
      if (missing.length && expects !== 'InvalidInput') {
        const k = missing[0], p = cmd.params[k];
        const fix = expects === 'ActorNotAllowed' ? 'запрет по роли через HTTP проверяется после разбора тела — передайте корректное тело'
          : `передайте значение явно (${k}: ${zeroOf(p)})`;
        const d = { source: 'scenario' as const, scenario: sc.id,
          severity: 'error' as const, code: 'scenario.http-input' as const,   // 1.17: ошибка для всех (до 1.17 — предупреждение)
          field: `when.${sc.when.command}.${k}`,
          message: `через HTTP (POST ${route!.path}) поле «${k}» обязательно${sc.when.args[k] === null ? ' (null — как отсутствие)' : ''}: ответ 400 InvalidInput до сервиса, ` +
            `а сценарий ждёт ${expects ? `ошибку ${expects}` : 'успех'} (прямой вызов берёт нулевое значение)${missing.length > 1 ? `; так же — ${missing.slice(1).join(', ')}` : ''}: ${fix}` +
            ' (перевести все: specscript migrate strict)' };
        report.add(d, `✖ ${d.scenario}: ${d.field} — ${d.message}`);
      }
    }

    const world = worldOf(sc);
    // записи вида в порядке given: ключи объекта с числовыми id JS упорядочивает по возрастанию
    const givenOrder = (t: string) => givenIds(ir, sc.given, t);
    const targetId = world && !factory ? (sc.when.on ?? givenOrder(type)[0]) : undefined;
    const gone = !!world && !factory && isGone(world, type, targetId);   // удалена прошлым шагом — NotFound до проверки роли, как в Go
    if (world && !factory && !world[type]?.[targetId!] && !gone) fail(sc.id, `when.on: ${STEP.world ? 'ни в given, ни среди созданных прошлыми шагами' : 'в given'} нет ${type} ${sc.when.on}`);
    // гарантии (F02): форма по модели и данным перед действием — до исполнения
    else if (world && sc.then.unchanged && unchangedProblems(ir, sc.then.unchanged, world, 'states' in sc.then ? sc.then.states : {},
      t => 'states' in sc.then ? thenIds(ir, sc.given, t, sc.then.states[t] ?? []) as string[] : []).map(m => fail(sc.id, m)).length) { /* ошибки — выше */ }
    else if (world) {
      const execute = (w: World, args: Dict): Outcome => denied && !gone ? { error: 'ActorNotAllowed' }
        : sim.run(w, type, targetId, sc.when.command, args, { id: sc.when.as ?? '', role: sc.when.actor });
      const trace = traceOf ?? STEP.trace;
      if (trace) {
        let current = world;
        const refs = STEP.refs ?? Object.entries<Dict[]>(sc.given).flatMap(([t, records]) => records.map(data => {
          const a = ir.aggregates[t];
          return { t, id: String(data.id ?? a.examples?.[data[a.stateField]]?.id ?? a.examples?.base?.id) };
        }));
        if (targetId && !gone) trace.initial = withDerived(agg, world[type][targetId]);
        for (const args of trace.args) {
          const mark = sim.issueMark(), was = current, known = [...refs];
          sim.takeChecks(); sim.takeTrace();
          const out = settle(ir, execute(current, args));
          const checks = sim.takeChecks();
          if (out.kind !== 'done') sim.burn(mark);   // откат: выданные id в Go не возвращаются
          if (out.kind === 'undecided') throw new Error(out.reason);
          const step: Step = { states: {}, created: [], events: [], notified: [], withdrawn: [] };
          if (out.kind === 'refused') {
            if (!ir.errors.includes(out.error) && !BUILTIN_ERRORS.includes(out.error)) throw new Error(out.error);
            step.error = out.error;
          } else if (out.kind === 'ensures') step.ensures = out.ensures;   // откат: мир, созданные и события — как до шага
          else if (out.kind === 'invariant') {
            // откат, как у постусловия; отказ — текстом Go (parity сверяет его и откат), нарушение — контракт модели (R26)
            step.error = violationGo(out.violation);
            step.violation = `${out.violation.aggregate}.${out.violation.invariant}`;
          } else {
            const nt = sim.notesOf(out.events, out.world, out.created);
            if ('error' in nt) throw new Error(nt.error);
            current = out.world;
            step.events = out.events;
            step.notified = nt.notes;
            step.withdrawn = nt.withdrawn;
            for (const { type: t, state } of out.created) {
              (current[t] ??= {})[state.id] = state;
              step.created.push({ type: t, state: withDerived(ir.aggregates[t], state) });
            }
          }
          // При отказе проверяем и откат: сравниваем всё исходное состояние.
          for (const { t, id } of refs)
            (step.states[t] ??= {})[id] = current[t]?.[id] ? withDerived(ir.aggregates[t], current[t][id]) : null;
          if (out.kind === 'done') {
            for (const { type: t, state } of out.created) refs.push({ t, id: state.id });
            for (const { t, id } of refs) {
              if (!current[t]?.[id]) continue;   // удалена
              const bad = violated(ir.aggregates[t], current[t][id]);
              if (bad.length) step.violation = `${t}.${bad[0].id}`;
            }
          }
          stepDetail.set(step, { checks, facts: out.kind === 'done' ? out.facts : [], nested: out.kind === 'refused' && !!out.nested, trace: closed(sim.takeTrace(), out.kind === 'done'), before: recordsBefore(ir, was, known) });
          trace.steps.push(step);
        }
        if (STEP.world) STEP.after = current;   // шаг: следующий — на мире после этого (отказ — прежний)
        return;
      }
      resetChecks(sc.when.actor);
      const mark = sim.issueMark();
      const from = targetId ? world[type]?.[targetId]?.[ir.aggregates[type].stateField] : undefined;
      const untouched = JSON.stringify(world);   // самопроверка: исполнение не меняет данные перед действием на месте
      const out = settle(ir, execute(world, sc.when.args));
      pendingHits = sim.takeChecks();
      if (onAct) pendingActs = [{ command: `${type}.${sc.when.command}`, ...(targetId ? { target: targetId } : {}), ...(from ? { from: String(from) } : {}), ...(out.kind === 'refused' ? { error: out.error, ...(out.nested ? { nested: true } : {}), ...stageOf(out, pendingHits, `${type}.${sc.when.command}`) } : {}) }];
      // отказ и откат ничего не записывают (F02, D4): мир перед действием — тот же; иначе — ошибка симулятора, не сценария
      if (out.kind !== 'done' && JSON.stringify(world) !== untouched)
        fail(sc.id, `симулятор изменил данные при ${out.kind === 'refused' ? `отказе ${out.error}` : 'откате'} — ошибка инструментов SpecScript, сообщите о ней`);
      if (STEP.world && out.kind !== 'done')
        for (const t of sim.burn(mark)) if (!STEP.numbered?.has(t)) (STEP.numbered ??= new Map()).set(t, STEP.prefix.replace(/: $/, ''));
      // номер @number, выданный шагом с отказом: в памяти Go он возвращается, в Postgres — нет; следующий номер не предсказать
      if (STEP.world && out.kind === 'done' && STEP.numbered)
        for (const t of new Set(out.created.map(c => c.type))) if (STEP.numbered.has(t))
          fail(sc.id, `создаётся ${t} с номером @number, а ${STEP.numbered.get(t)} — отказ после выдачи номера ${t}: в памяти номер возвращается, в Postgres — нет, номер этой записи не предсказать — вынесите отказ в отдельный сценарий`);
      // шаг: мир следующего — после команды с созданными; отказ и откат ничего не записывают
      if (STEP.world && out.kind === 'done') {
        STEP.after = { ...out.world };
        for (const { type: t, state } of out.created) STEP.after[t] = { ...(STEP.after[t] ?? {}), [state.id]: state };
      }

      if (results) {
        if (out.kind === 'undecided') results.set(rkey(sc), { reason: out.reason });
        else if (out.kind === 'refused') observe(sc, world, { error: out.error });
        else if (out.kind === 'ensures') observe(sc, world, { ensures: out.ensures });
        // нарушенный инвариант — не результат для сравнения: сценарий не сравнивается, причина — в skipped (R26)
        else if (out.kind === 'invariant') results.set(rkey(sc), { reason: `${violationText(out.violation)} — в Go команда останавливается на нём` });
        else {
          const ran = executions.get(results) ?? new Map<string, Ran[]>();
          executions.set(results, ran);
          ran.set(rkey(sc), out.facts.filter(f => f.kind !== 'creates').map(f => ({ operation: `${f.aggregate}.${f.command}`, branch: f.branch })));
          const nt = sim.notesOf(out.events, out.world, out.created);
          if ('error' in nt) { results.set(rkey(sc), { reason: nt.error }); return; }
          // then видит и вычисляемые поля. Не включаем в результат команды
          // справочники и остальные исходные данные, которые она не меняла.
          const states: World = {};
          for (const [t, records] of Object.entries(out.world)) for (const [id, state] of Object.entries(records)) {
            if ((t === type && id === targetId) || !same(state, world[t]?.[id]))
              (states[t] ??= {})[id] = withDerived(ir.aggregates[t], state);
          }
          const created = out.created.map(({ type, state }) => ({ type, state: withDerived(ir.aggregates[type], state) }));
          const deleted = out.deleted.map(x => ({ type: x.type, id: x.state.id }));
          observe(sc, world, { states, created, ...(deleted.length ? { deleted } : {}), events: out.events, notified: nt.notes, withdrawn: nt.withdrawn });
          // гарантии (F02) — к наблюдению: diff отличает изменение, нарушающее then.unchanged или eventsInOrder
          if (!('error' in sc.then)) {
            const order = orderBroken(sc, out.events);
            const broken = [...unchangedBroken(ir, sc, world, out.world, withDerived), ...(order ? [order] : [])];
            if (broken.length) { const g = guarantees.get(results) ?? new Map<string, string[]>(); guarantees.set(results, g); g.set(rkey(sc), broken.map(m => STEP.prefix + m)); }
          }
        }
        return;
      }

      if (out.kind === 'undecided') fail(sc.id, out.reason);
      // нарушение формального постусловия — ошибка модели при любом ожидании сценария: попытка откатывается
      else if (out.kind === 'ensures') {
        const [op, eid] = out.ensures.split(':');
        fail(sc.id, `после команды ${op} нарушено постусловие ${eid}`);
      } else if (out.kind === 'invariant') {
        // нарушенный инвариант (своя, созданная, у вызванной команды на любой глубине) — ошибка модели при любом then (R26)
        const text = violationText(out.violation);
        fail(sc.id, 'error' in sc.then ? `ожидалась ошибка ${sc.then.error}, а ${text} — в Go команда останавливается на нём`
          : out.violation.created ? text : `после команды ${text}`);
      } else if ('error' in sc.then) {
        // созданная запись нарушила инвариант до вызовов (R16): в Go — ошибка инварианта, отказ вызова не наступает
        // своя запись — тоже (R19): инвариант проверяется до постусловий и записи
        const bad = out.kind === 'done' ? [
          ...(targetId && out.world[type]?.[targetId] ? violated(ir.aggregates[type], out.world[type][targetId]).map(inv => `${type} ${targetId} нарушает ${inv.id}`) : []),
          ...out.created.flatMap(m => violated(ir.aggregates[m.type], m.state).map(inv => `созданный ${m.type} нарушает ${inv.id}`))] : [];
        if (bad.length) fail(sc.id, `ожидалась ошибка ${sc.then.error}, а ${bad[0]} — в Go команда останавливается на нём`);
        else if (out.kind !== 'refused') fail(sc.id, `ожидалась ошибка ${sc.then.error}, а модель выполняет команду успешно`);
        else if (out.error !== sc.then.error) fail(sc.id, `ожидалась ошибка ${sc.then.error}, модель даёт ${out.error}`);
        else if (out.refusedCell) cover(coveredCells, out.refusedCell);
      } else if (out.kind === 'refused') fail(sc.id, `ожидался успех, а модель даёт ошибку ${out.error}${out.error === 'NotFound' ? ' — нет агрегата по id из параметра: добавьте его в given' : ''}`);
      else {
        const agentFx = agentParams(cmd).length > 0;
        const formal = formalFields(cmd, agg, sc.when.args);
        for (const [t, list] of Object.entries<Dict[]>(sc.then.states)) list.forEach((data, i) => {
          // агрегат в then — по id, иначе по порядку в given (thenIds — то же правило в книге)
          const tid = thenIds(ir, sc.given, t, list)[i] as string;
          const raw = out.world[t]?.[tid];
          if (!raw && out.deleted.some(x => x.type === t && String(x.state.id) === tid)) { fail(sc.id, `then: ${t} ${tid} — запись удалена этой командой: проверяйте then.deleted`); return; }
          if (!raw) { fail(sc.id, `then: ${t} ${tid ?? `#${i + 1}`} нет в сценарии`); return; }
          const got = withDerived(ir.aggregates[t], raw);   // вычисляемые поля (@derived) — тоже проверяются
          const name = Object.keys(world[t]).length > 1 ? `${t} ${tid}` : t;
          const unknown = unknownIn(t, data);
          if (unknown.length) { fail(sc.id, `then: у ${name} нет полей ${unknown.join(', ')}`); return; }
          for (const [k, v] of Object.entries(data))
            if (same(got[k], v)) continue;
            else if (agentFx && t === type && tid === targetId && !formal.own.has(k)) skip(`${type}.${sc.when.command}`, k, sc.id);
            else
              fail(sc.id, `then: ${name}.${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify(got[k])}${where(got[k], v)}`);
        });
        // then.unchanged (F02) — unchangedBroken
        for (const m of unchangedBroken(ir, sc, world, out.world, withDerived)) fail(sc.id, m);
        // удалённые: названы все и только они
        const wanted = new Set((sc.then.deleted ?? []).map(x => `${x.type} ${x.id}`)), removed = new Set(out.deleted.map(x => `${x.type} ${x.state.id}`));
        for (const x of removed) if (!wanted.has(x)) fail(sc.id, `команда удаляет ${x}, но в then.deleted его нет`);
        for (const x of wanted) if (!removed.has(x)) fail(sc.id, `в then.deleted есть ${x}, но команда его не удаляет`);
        // созданные одного вида — по порядку: then.created: Вид: [ … ]
        const nthOf = (t: string, n: number) => out.created.filter(y => y.type === t)[n];
        for (const t of new Set(out.created.map(m => m.type))) {
          const got = out.created.filter(m => m.type === t).length, want = sc.then.created.filter((x: { type: string }) => x.type === t).length;
          if (!want) fail(sc.id, `команда создаёт ${t}, но в then.created его нет`);
          else if (got !== want) fail(sc.id, `then.created: ${t} — ${want}, модель создаёт ${got}`);
        }
        // id созданного без id в then.created — Go-тест вычислит его так же; не вычислить — ошибка здесь, а не в gen
        for (const x of sc.then.created) if (!x.data.id) {
          try {
            const want = createdIdOf(ir, sc, type, x.type, x.nth, STEP.ids), m = nthOf(x.type, x.nth);
            if (m && m.state.id !== want) fail(sc.id, `then.created: id созданного ${x.type} — ${m.state.id}, а Go-тест ищет ${want}${STEP.world && sim.burned(x.type).length ? ` (id ${sim.burned(x.type).join(', ')} выдан шагом с отказом и не возвращается)` : ''}: укажите id в then.created`);
          } catch (e: any) { fail(sc.id, `then.created: ${e.message}`); }
        }
        for (const x of sc.then.created) {
          const m = nthOf(x.type, x.nth);
          if (!m) { if (!x.nth) fail(sc.id, `в then.created есть ${x.type}, но команда его не создаёт`); continue; }
          const st = withDerived(ir.aggregates[x.type], m.state);
          const unknown = unknownIn(x.type, x.data);
          if (unknown.length) { fail(sc.id, `then.created: у ${x.type} нет полей ${unknown.join(', ')}`); continue; }
          for (const [k, v] of Object.entries(x.data))
            if (same(st[k], v)) continue;
            else if (agentFx && !formal.created.has(k)) skip(`${type}.${sc.when.command}`, `created.${k}`, sc.id);
            else
              fail(sc.id, `then.created: ${x.type}.${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify(st[k])}${where(st[k], v)}`);
        }

        for (const [t, byId] of Object.entries(out.world)) for (const s of Object.values(byId))
          for (const inv of violated(ir.aggregates[t], s)) fail(sc.id, `после команды ${t} ${s.id} нарушает ${inv.id}`);
        // постусловия (@ensures): формальные эффекты модели не должны их нарушать; у команды с кодом агента (impl/)
        // симулятор его эффектов не знает — проверка в Go-тестах, здесь пропуск
        for (const b of out.skipped) {
          const [op, eid] = b.split(':');
          skip(op, `@ensures.${eid}`, sc.id);
        }
        // Postgres: ссылка, которую команда записала (новая запись или изменённое поле), должна вести на запись — внешний ключ;
        // заготовки тестов есть только у справочников, участника и ключей-кодов (STUB_TARGETS). В памяти это проходит молча.
        if (PG) for (const [t, st] of [...Object.entries(out.world).flatMap(([t, byId]) => Object.values(byId).map(x => [t, x] as const)),
          ...out.created.map(c => [c.type, c.state] as const)]) {
          const before = world[t]?.[st.id as string];
          for (const r of Object.values<any>(ir.aggregates[t].relations ?? {})) {
            if (!r.field || r.enum || STUB_TARGETS.has(r.aggregate) || r.aggregate === ir.participant) continue;
            const v = st[r.field], was = before?.[r.field];
            if (v == null || v === '' || JSON.stringify(v) === JSON.stringify(was)) continue;
            for (const ref of (Array.isArray(v) ? v : [v]).map(String))
              if (!out.world[r.aggregate]?.[ref] && !out.created.some(c => c.type === r.aggregate && String(c.state.id) === ref)
                && !(Array.isArray(was) && was.map(String).includes(ref)))
                fail(sc.id, `${t}${before ? ` ${st.id}` : ' (создан)'}.${r.field} = ${ref}, а ${r.aggregate} ${ref} нет в given — в Postgres внешний ключ не пройдёт: добавьте ${r.aggregate} в given`);
          }
        }
        for (const [t, byId] of Object.entries(out.world)) for (const s of Object.values(byId))
          for (const [f, fd] of Object.entries<any>(ir.aggregates[t].fields)) {
            const r = fd.type === 'int' ? intRange(fd.bits) : fd.type === 'list' && fd.of?.type === 'int' ? intRange(fd.of.bits) : undefined, v = s[f];
            if (r && v != null && [v].flat().some((x: unknown) => Number(x) < r[0] || Number(x) > r[1])) fail(sc.id, `после команды ${t} ${s.id}: ${f} = ${v} — вне диапазона int${fd.bits} (колонка ${fd.bits === 32 ? 'integer' : 'smallint'})`);
          }
        for (const m of out.created)
          for (const inv of violated(ir.aggregates[m.type], m.state))
            fail(sc.id, `созданный ${m.type} нарушает ${inv.id}`);

        // уведомления: считаются всегда (связь без агрегата в given — неполный сценарий, как в Go), сравниваются — если указаны
        const nt = sim.notesOf(out.events, out.world, out.created);
        if ('error' in nt) fail(sc.id, nt.error);
        else {
          if (sc.then.notified) {
            nt.fired.filter(f => f.startsWith('notify#')).forEach(f => cover(coveredNotes, f));
            const show = (n: Dict) => `${n.to}: «${n.text}»`;
            if (nt.notes.length !== sc.then.notified.length) fail(sc.id, `then.notified: ${sc.then.notified.length}, модель даёт ${nt.notes.length}: [${nt.notes.map(show).join(', ')}]`);
            else sc.then.notified.forEach((w: Dict, i: number) => {
              for (const [k, v] of Object.entries(w))
                if (!(k in nt.notes[i])) fail(sc.id, `then.notified[${i}]: нет поля «${k}» (есть: to, text, link, key, event, class)`);
                else if (!same((nt.notes[i] as Dict)[k], v)) fail(sc.id, `then.notified[${i}].${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify((nt.notes[i] as Dict)[k])}${where((nt.notes[i] as Dict)[k], v)}`);
            });
          }
          if (sc.then.withdrawn) {
            nt.fired.filter(f => f.startsWith('unnotify#')).forEach(f => cover(coveredNotes, f));
            const exp = [...new Set<string>(sc.then.withdrawn)].sort().join(', '), got = [...new Set(nt.withdrawn)].sort().join(', ');
            if (exp !== got) fail(sc.id, `then.withdrawn: [${exp}], модель даёт [${got}]`);
          }
        }

        const exp = sc.then.events.map((e: { name: string }) => e.name).sort().join(', '), got = out.events.map(e => e.name).sort().join(', ');
        if (exp !== got) fail(sc.id, `then: события [${exp}], модель даёт [${got}]`);
        // порядок (F02): только когда набор совпал — иначе ошибка выше
        else { const m = orderBroken(sc, out.events); if (m) fail(sc.id, m); }
        const seen: Record<string, number> = {}; // одноимённые события — по порядку появления
        for (const e of sc.then.events) {
          const k = seen[e.name] = (seen[e.name] ?? -1) + 1;
          const o = out.events.filter(x => x.name === e.name)[k];
          if (o && e.data) for (const [k, v] of Object.entries(e.data)) {
            if (!(k in o.data)) fail(sc.id, `then: у события ${e.name} нет поля «${k}»`);
            else if (!same(o.data[k], v)) fail(sc.id, `then: ${e.name}.${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify(o.data[k])}${where(o.data[k], v)}`);
          }
        }
        out.branches.forEach(b => cover(coveredBranches, b));
        out.cells.forEach(c => cover(coveredCells, c));
        if (onFact) pendingFacts = out.facts.map(f => f.depth ? { ...f, initiator: sc.when.actor } : { ...f, role: sc.when.actor });
      }
    }
  }

  current = undefined;
  summary.passed = passed.size;
  const checks = withChecks ? checkCoverage(ir, checkHits) : undefined;
  if (!targets) return checks;
  coverage(report, ir, targets, { cells: coveredCells, branches: coveredBranches, views: coveredViews, viewErrors: coveredViewErrors, reads: coveredReads, notes: coveredNotes },
    files.flatMap(f => f.scenarios), passed, skipped);
  onCells?.(coveredCells);   // вместе с ячейками команд, которые от статуса не зависят

  // ---------- замечания: не ошибки сценариев, но стоит посмотреть ----------
  const remarkList = remarks(ir, KINDS, earlyRemarks);
  for (const message of remarkList) report.add({ source: 'model', severity: 'warning', code: 'model.remark', message });
  if (remarkList.length) { log(`\nЗамечания (${remarkList.length}):`); remarkList.forEach(w => log(`  ! ${w}`)); }
  if (failed.length) log(`\nНе прошли:\n${failed.join('\n')}`);
  if (strict && summary.gaps) {
    const message = `нерешённые вопросы и пробелы в покрытии: ${summary.gaps} (см. выше)`;
    report.add({ source: 'coverage', code: 'coverage.strict', severity: 'error', message }, `  ✖ --strict: ${message}`);
  }
  if (checks) checksText(checks).forEach(l => log(l));
  log(`\nСценариев пройдено: ${summary.passed}/${summary.total}; пробелов: ${summary.gaps}`);
  log(`\nОшибок: ${summary.errors}\n`);
  return checks;
}

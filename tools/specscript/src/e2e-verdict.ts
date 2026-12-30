// Итог прогона e2e — один расчёт для одиночного запуска, объединения, повтора, JSON и страницы. Здесь же — проверка
// отчёта при чтении и план повтора. Ни процессов, ни файлов.
// Итог (status) — что произошло; строгость — политика завершения команды: неполный прогон без --strict — код 0.
import { isDeepStrictEqual } from 'node:util';
import type { RaceInfo } from './e2e-races.ts';
import type { Refusal } from './e2e-refusals.ts';
import { checkOf, unmet, type Need } from './e2e-required.ts';
import type { RouteInfo } from './e2e-routes.ts';
import { sourceProblem, type Source } from './e2e-source.ts';
import { scenarioStatus, stepStatus, STATUSES, summarize, type LayerSummary, type Operation, type ScenarioResult, type StepResult } from './e2e-plan.ts';

export type Phase = 'prepare' | 'selection' | 'scenario' | 'access' | 'delivery' | 'tests' | 'run' | 'cleanup' | 'required';   // required — список обязательных проверок профиля (с 1.104)
export type Reason = { code: 'e2e.failed' | 'e2e.environment' | 'e2e.incomplete' | 'e2e.emptySelection' | 'e2e.required'; phase: Phase; message: string; scenario?: string; check?: string };   // check — какая общая проверка (с 1.50); message — только для людей
export type Outcome = { status: 'passed' | 'failed' | 'incomplete'; strict?: boolean; reasons: Reason[] };
export type Stopped = { phase: Phase; message: string };
type Checked = { check: string; status: string; reason?: string; scheme?: string };
type CleanupResult = { status: string; reason?: string };
// required — обязательные операции на слое этого прогона: только у полного, выборка их и не обещала
export type RunFacts = { required?: Need[]; full: boolean; scenarios: ScenarioResult[]; access?: Checked[]; delivery?: Checked[]; tests?: Checked[]; stopped?: Stopped; interrupted: boolean; cleanup: CleanupResult };

export type RunReport = { schemaVersion: number; model: string; scenariosHash: string; tools: string; environment: Record<string, any>;
  run: { id: string; startedAt: string; durationMs: number; interrupted: boolean; revision?: string; dirty?: boolean; args?: string[];
    cleanup?: CleanupResult; stopped?: Stopped; code?: string; replayOf?: string; source?: Source };   // source — с 1.50
  selection?: { full: boolean; ids?: string[] }; outcome?: Outcome;   // с формата 2
  layers: Record<string, LayerSummary | Record<string, number>>; scenarios: ScenarioResult[]; access?: any[]; delivery?: any[]; tests?: any[]; refusals?: Refusal[]; races?: RaceInfo[]; routes?: RouteInfo[]; required?: Need[] };
export const layerOf = (r: RunReport) => (r.layers.ui ?? r.layers.http ?? r.layers.tests ?? r.layers.model) as LayerSummary;

export const OUTCOMES = { passed: 'пройден', failed: 'не пройден', incomplete: 'проверено не полностью' };
// почему сценарий не выполнялся: не из-за самого сценария, а потому что остановился прогон
export const HALTED = { interrupted: 'прогон прерван', stopped: 'прогон остановлен', prepare: 'окружение не запустилось' };
const halted = (r: ScenarioResult) => r.status === 'skipped' && Object.values(HALTED).some(x => r.reason?.startsWith(x));
const whyOf = (r: ScenarioResult) => {
  const step = r.steps.find(s => s.status === r.status), o = step?.observations.find(x => x.status === 'failed');
  return o ? `не совпало: ${o.expectation}` : step?.reason ?? r.reason ?? step?.observations.find(x => x.status === 'skipped')?.reason ?? 'нет проверенных ожиданий';
};

// Общая проверка: в отчёте — как записана, для людей — с названием вида. Одно место: и для прогона, и для прочитанного отчёта
export const checkName = (phase: 'access' | 'delivery' | 'tests', c: Checked) => phase === 'access' ? `вход ${c.scheme ? `${c.scheme}: ` : ''}${c.check}` : `${phase === 'delivery' ? 'доставка:' : 'тест'} ${c.check}`;
const checkId = (c: Checked) => c.scheme ? `${c.scheme}: ${c.check}` : c.check;

export function verdict(x: RunFacts): Outcome {
  const bad: Reason[] = [], gaps: Reason[] = [];
  // остановка на сценарии уже видна в нём самом
  if (x.stopped && x.stopped.phase !== 'scenario') bad.push({ code: 'e2e.environment', ...x.stopped });
  if (x.interrupted) bad.push({ code: 'e2e.environment', phase: 'run', message: HALTED.interrupted });
  for (const r of x.scenarios) {
    const at = { phase: 'scenario' as const, scenario: r.id, message: whyOf(r) };
    if (r.status === 'failed') bad.push({ code: 'e2e.failed', ...at });
    else if (r.status === 'error' || r.status === 'blocked') bad.push({ code: 'e2e.environment', ...at });
    else if ((r.status === 'partial' || r.status === 'skipped') && r.required) gaps.push({ code: 'e2e.incomplete', ...at });
  }
  for (const phase of ['access', 'delivery', 'tests'] as const) for (const c of x[phase] ?? []) {
    if (c.status === 'failed') bad.push({ code: 'e2e.failed', phase, check: checkId(c), message: checkName(phase, c) });
    // у выборки пропуск проверки — её следствие, у полного прогона — пробел
    if (c.status === 'skipped' && x.full && phase !== 'tests') gaps.push({ code: 'e2e.incomplete', phase, check: checkId(c), message: `${checkName(phase, c)} — ${c.reason ?? 'не проверено'}` });
  }
  if (x.cleanup.status === 'failed') bad.push({ code: 'e2e.environment', phase: 'cleanup', message: `уборка: ${x.cleanup.reason ?? 'не удалась'}` });
  if (x.full) for (const u of unmet(x.required ?? [], () => x.scenarios)) bad.push({ code: 'e2e.required', phase: 'required', check: checkOf(u.need), message: u.message });
  const runnable = x.scenarios.filter(r => r.status !== 'not_applicable');
  if (!runnable.length && !x.full) bad.push({ code: 'e2e.emptySelection', phase: 'selection', message: `в этих условиях выполнить нечего: ${x.scenarios.map(r => `${r.id} — ${r.reason ?? 'не применим'}`).join('; ')}` });
  else if (!bad.length && !gaps.length && !runnable.some(r => r.steps.some(s => s.observations.some(o => o.status !== 'skipped'))))
    gaps.push({ code: 'e2e.incomplete', phase: 'selection', message: 'ни одно ожидание не проверено' });
  return { status: bad.length ? 'failed' : gaps.length ? 'incomplete' : 'passed', reasons: [...bad, ...gaps] };
}

// Отчёт формата 1 (1.34 и раньше) выборку и причину остановки не хранит: они выводятся из сценариев и условий
export function factsOf(r: RunReport): RunFacts {
  // до 1.112 исход операции в отчёте не записан, а узнавался по тексту наблюдения: записанный тогда итог проверяется тем же правилом
  const old = !r.scenarios.some(s => s.operations?.some(o => o.outcome)), refused = (s: ScenarioResult) => s.steps.some(x => x.observations.some(o => o.expectation === 'then.error'));
  const scenarios = old ? r.scenarios.map(s => ({ ...s, operations: s.operations?.map((o): Operation => ({ ...o, outcome: refused(s) ? 'refusal' : 'success' })) })) : r.scenarios;
  const { interrupted, cleanup = { status: 'done' } } = r.run, common = { required: r.required, scenarios, access: r.access, delivery: r.delivery, tests: r.tests, interrupted, cleanup };
  if (r.schemaVersion >= 2) return { ...common, full: r.selection!.full, stopped: r.run.stopped };
  const at = r.scenarios.find(s => !interrupted && halted(s)), lost = layerOf(r).applicable > 0 && !interrupted && !at;
  const stopped: Stopped | undefined = at ? { phase: at.reason!.startsWith(HALTED.stopped) ? 'scenario' : 'prepare', message: at.reason! }
    : lost && r.environment.auth === 'oidc' && !r.access ? { phase: 'access', message: 'проверки входа не выполнены' }
    : lost && r.environment.events === 'kafka' && !r.delivery ? { phase: 'delivery', message: 'проверки доставки не выполнены' } : undefined;
  return { ...common, full: r.scenarios.length === layerOf(r).catalog, stopped };
}
// Итог всегда считается по фактам; записанному в файле верим только в строгости — это условие прогона, а не вывод
export const outcomeOf = (r: RunReport): Outcome => ({ ...verdict(factsOf(r)), ...(r.outcome?.strict !== undefined && { strict: r.outcome.strict }) });

// Записанные причины против вычисленных: код, фаза и о чём причина, с учётом повторов. Текст и порядок не важны
function reasonsProblem(told: any[], real: Reason[]): string | undefined {
  const odd = told.findIndex(x => !x || typeof x !== 'object' || typeof x.code !== 'string' || typeof x.phase !== 'string');
  if (odd >= 0) return `outcome.reasons[${odd}]: причина записана неверно`;
  // до 1.50 общая проверка в причине не названа — сверяется число
  const common = (x: any) => ['required', 'access', 'delivery', 'tests'].includes(x.phase), old = told.some(common) && !told.some(x => common(x) && x.check !== undefined);
  const key = (x: any) => [x.code, x.phase, x.scenario ?? (old ? '' : x.check) ?? ''].join(' · ').replace(/( · )+$/, '');
  const left = new Map<string, number>();
  for (const x of real) left.set(key(x), (left.get(key(x)) ?? 0) + 1);
  for (const [i, x] of told.entries()) { const k = key(x), n = left.get(k) ?? 0; if (!n) return `outcome.reasons[${i}]: причина «${k}» не следует из результатов прогона`; left.set(k, n - 1); }
  const lost = [...left].find(([, n]) => n > 0)?.[0];
  if (lost) return `outcome.reasons: нет причины «${lost}», хотя она следует из результатов прогона`;
}
// Что обязательно было бы записано, дойди прогон до конца; нет этого и нет причины остановки — отчёт неполон
function missingFacts(r: any, applicable: number): string | undefined {
  const { stopped, cleanup, interrupted } = r.run;
  if (typeof interrupted !== 'boolean') return 'run.interrupted: не записано, прерван ли прогон';
  if (!['done', 'failed'].includes(cleanup.status)) return `run.cleanup.status: «${cleanup.status}» — неизвестно, убрал ли прогон за собой`;
  if (stopped !== undefined && !(stopped && PHASES.has(stopped.phase) && typeof stopped.message === 'string')) return 'run.stopped: причина остановки записана неверно';
  if (!applicable || interrupted || stopped) return;
  if (r.environment.auth === 'oidc' && !r.access) return 'access: проверки входа не записаны, а прогон не остановлен';
  if (r.environment.events === 'kafka' && !r.delivery) return 'delivery: проверки доставки не записаны, а прогон не остановлен';
  if (r.selection.full && r.layers.tests && !r.tests) return 'tests: другие тесты пакета не записаны, а прогон не остановлен';
}
const PHASES = new Set<string>(['prepare', 'selection', 'scenario', 'access', 'delivery', 'tests', 'run', 'cleanup', 'required'] satisfies Phase[]);

const SOURCES = new Set(['response', 'api', 'database', 'outbox', 'broker', 'timer', 'model', 'ui', 'simulator', 'test']), RESULTS = new Set(['passed', 'failed', 'skipped']);
const TRANSPORTS = new Set(['network', 'browser', 'timer', 'direct', 'broker', 'call', 'handler', 'model']);
// Статусы сценария выводятся из наблюдений теми же правилами, что при записи. Значения из ответа в сообщение не попадают.
// Без наблюдений вывести нечего: сбой, «не дошёл», «пропущен» и «не через сервер» держатся на причине
function scenarioProblem(s: ScenarioResult): string | undefined {
  const at = `сценарий ${s.id}`;
  for (const [i, x] of s.steps.entries()) {
    const step = `${at}, шаг ${i + 1}`;
    if (x.step !== i + 1) return `${step}: номер шага «${x.step}»`;
    if (!STATUSES.includes(x.status) || !TRANSPORTS.has(x.transport)) return `${step}: неизвестен статус или способ вызова`;
    for (const [n, o] of x.observations.entries()) if (typeof o?.expectation !== 'string' || !SOURCES.has(o.source) || !RESULTS.has(o.status)) return `${step}, наблюдение ${n + 1}: неизвестен источник или статус`;
    const real = stepStatus(x), told = unproven(x);
    if (told ? !x.reason : x.status !== real) return told ? `${step}: статус «${x.status}» без причины` : `${step}: статус «${x.status}» не сходится с наблюдениями: по ним «${real}»`;
  }
  // отказ из модели без пройденного контроля (--refusals) не доказан: единственное понижение после прогона
  const real = s.steps.length ? scenarioStatus(s.steps) : undefined, lowered = real === 'passed' && s.status === 'partial' && s.reason;
  if (real ? s.status !== real && !lowered : !['skipped', 'error', 'not_applicable'].includes(s.status)) return `${at}: статус «${s.status}» не сходится с шагами${real ? `: по ним «${real}»` : ': их нет'}`;
}
const unproven = (x: StepResult) => x.status === 'error' || x.status === 'blocked' && !x.observations.length || x.status === 'skipped' && x.observations.every(o => o.status === 'skipped');

// Что не так с файлом отчёта; пусто — ему можно верить: числа сводки и итог сходятся с деталями
export function reportProblem(r: any): string | undefined {
  const isObject = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
  if (!isObject(r) || r.schemaVersion === undefined) return 'не отчёт e2e (нужен e2e.json)';
  if (r.schemaVersion !== 1 && r.schemaVersion !== 2) return `формат отчёта ${r.schemaVersion}, эти инструменты читают 1 и 2`;
  const layer = r.layers?.ui ?? r.layers?.http ?? r.layers?.tests;
  if (!isObject(r.run) || !isObject(r.environment) || !isObject(layer) || !isObject(layer.statuses) || !Array.isArray(r.scenarios)
    || ![r.model, r.scenariosHash, r.tools].every(x => typeof x === 'string')) return 'не отчёт e2e: нет run, environment, layers, scenarios или отпечатков';
  if (r.schemaVersion === 2 && !(isObject(r.outcome) && Array.isArray(r.outcome.reasons) && isObject(r.selection) && typeof r.selection.full === 'boolean'
    && (r.selection.full || Array.isArray(r.selection.ids)) && isObject(r.run.cleanup))) return 'в отчёте нет итога, выборки или результата уборки';
  const ids = new Set<string>();
  for (const s of r.scenarios) {
    if (!isObject(s) || typeof s.id !== 'string' || !STATUSES.includes(s.status) || !Array.isArray(s.steps)
      || !s.steps.every((x: any) => isObject(x) && Array.isArray(x.observations))) return `сценарий ${s?.id ?? '?'} записан неверно`;
    if (ids.has(s.id)) return `сценарий ${s.id} записан дважды`;
    ids.add(s.id);
    const problem = scenarioProblem(s as ScenarioResult);
    if (problem) return problem;
  }
  const want: string[] = r.selection?.ids ?? [], other = r.selection?.full === false && (want.find(id => !ids.has(id)) ?? [...ids].find(id => !want.includes(id)));
  if (other) return `выборка и результаты расходятся: ${other}`;
  for (const k of ['access', 'delivery', 'tests']) if (r[k] !== undefined && !(Array.isArray(r[k])
    && r[k].every((c: any) => isObject(c) && typeof c.check === 'string' && ['passed', 'failed', 'skipped'].includes(c.status)))) return `проверки ${k} записаны неверно`;
  if (r.required !== undefined && !(Array.isArray(r.required) && r.required.every((n: any) => isObject(n) && typeof n.operation === 'string' && typeof n.layer === 'string' && ['all', 'any'].includes(n.want)))) return 'обязательные проверки required записаны неверно';
  const real = summarize(layer.catalog, r.scenarios);
  for (const [k, v] of Object.entries(real)) if (!isDeepStrictEqual(layer[k], v)) return `сводка не сходится со сценариями: ${k}`;
  if (real.selected > real.catalog) return 'сводка не сходится со сценариями: в прогоне их больше, чем в каталоге';
  if (r.selection?.full && real.selected !== real.catalog) return 'выборка и результаты расходятся: прогон назван полным, а сценариев в нём меньше, чем в каталоге';
  for (const k of ['access', 'delivery']) if (r[k] && isObject(r.layers[k])) for (const [status, n] of Object.entries(r.layers[k])) if (r[k].filter((c: any) => c.status === status).length !== n) return `сводка проверок ${k} не сходится с ними`;
  if (r.schemaVersion === 1) return;
  let lost = missingFacts(r, real.applicable);
  const { status, reasons } = verdict(factsOf(r as RunReport));
  if (lost ?? (lost = sourceProblem(r.run.source))) return lost;
  if (r.outcome.status !== status) return `outcome.status: итог «${r.outcome.status}» не сходится с деталями: по ним «${status}»`;
  return reasonsProblem(r.outcome.reasons, reasons);
}

// Другая модель, другие сценарии, другой код или другие инструменты — отчёт не об этом кандидате; условия (вход, Kafka,
// экраны) у прогонов разные намеренно. unsure — сравнить нечем
export type Candidate = { model: string; scenarios: string; tools: string; code?: string };
export function mismatch(r: RunReport, now: Candidate): { stale?: string; unsure?: string } {
  if (r.run.source?.kind === 'files') return { stale: `прогон на внешних файлах (${r.run.source.files.map(f => f.name).join(', ')}), а не на сценариях проекта` };
  if (r.model !== now.model) return { stale: 'отчёт снят с другой модели' };
  if (r.scenariosHash !== now.scenarios) return { stale: 'с тех пор изменились сценарии' };
  if (r.tools !== now.tools) return { stale: `отчёт записан инструментами ${r.tools}, сейчас ${now.tools}` };
  if (!r.run.code || !now.code) return { unsure: 'неизвестно, тот же ли это код проекта: отпечаток считается только в git' };
  return r.run.code === now.code ? {} : { stale: 'с тех пор изменился код проекта' };
}

/** Почему прогон не повторить: сам набор сценариев уже найден (e2e-source.ts), код проекта мог измениться. */
export function replayProblem(r: RunReport, now: Candidate): string | undefined {
  if (r.tools !== now.tools) return `отчёт записан инструментами ${r.tools}, сейчас ${now.tools}`;
  if (r.model !== now.model) return 'отчёт снят с другой модели';
  if (r.scenariosHash !== now.scenarios) return r.run.source ? 'с тех пор изменились сценарии' : 'с тех пор изменились сценарии, или прогон шёл на внешних файлах (--scenarios): до 1.50 это не записывалось';
}

// Что повторить: ids — выборка (нет — весь каталог, как в исходном прогоне); left — что не убрал исходный прогон
export type Replay = { ids?: string[]; left?: string } | { none: true } | { impossible: string };
export function replayOf(r: RunReport): Replay {
  const facts = factsOf(r), { status, reasons } = verdict(facts), left = facts.cleanup.status === 'failed' ? facts.cleanup.reason ?? 'причина не записана' : undefined;
  if (status === 'passed') return { none: true };
  if (reasons.every(x => x.phase === 'cleanup')) return { impossible: `сценарии прошли, но прогон не убрал за собой (${left}); повтор этого не исправит` };
  const rest = left === undefined ? {} : { left }, whole = { ...(facts.full ? {} : { ids: r.selection?.ids ?? r.scenarios.map(s => s.id) }), ...rest };
  // сбой подготовки или общей проверки к сценарию не привязан: повторяется исходная выборка
  if (reasons.some(x => !x.scenario && x.phase !== 'cleanup' && x.phase !== 'run')) return whole;
  const ids = r.scenarios.filter(s => ['failed', 'error', 'blocked'].includes(s.status) || halted(s) || s.required && ['partial', 'skipped'].includes(s.status)).map(s => s.id);
  // не прошли все выполнимые — это та же выборка: полный прогон остаётся полным со своими обязательными проверками
  return ids.length && ids.length < r.scenarios.filter(s => s.status !== 'not_applicable').length ? { ids, ...rest } : whole;
}

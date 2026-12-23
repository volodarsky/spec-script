// План и итоги сетевого прогона (e2e): какие сценарии идут через сеть, что в них проверяется, как считать статусы.
// Сценарии — из общего загрузчика (loadScenarioSet), второго разбора языка нет. Здесь нет ни процессов, ни сети.
import { isDeepStrictEqual } from 'node:util';
import type { LoadedScenarios } from './check.ts';
import type { IR, Scenario, StepsScenario } from './lib.ts';
import type { SourcePoint } from './command-ir.ts';
import { httpRoutes, routeOf, SYSTEM, viewRouteOf, type Routes } from './http.ts';

// сбой окружения: стенд, сервер, база, провайдер входа — не поведение проекта
export class EnvironmentError extends Error {}

export type Status = 'passed' | 'failed' | 'error' | 'partial' | 'skipped' | 'blocked' | 'not_applicable';
export type E2EStep = { sc: Scenario; operation: string; kind: 'command' | 'query' | 'read'; title?: string; net: boolean; reason?: string };
export type E2EScenario = { id: string; title: string; file: string; point?: SourcePoint; raw: any; flow?: StepsScenario; steps: E2EStep[];
  applicable: boolean; reason?: string };

// источник наблюдения: ответ на действие, повторное чтение через API, база, outbox, брокер, сверка с моделью целиком
export type Source = 'response' | 'api' | 'database' | 'outbox' | 'broker' | 'model';
export type Observation = { expectation: string; source: Source; status: 'passed' | 'failed' | 'skipped'; expected?: unknown; actual?: unknown; reason?: string };
export type Request = { method: string; path: string; status?: number };
export type StepResult = { step: number; operation: string; title?: string; transport: 'network' | 'direct' | 'broker'; status: Status; reason?: string;
  requests: Request[]; observations: Observation[] };
export type ScenarioResult = { id: string; title: string; source: { file: string; line?: number }; status: Status; reason?: string; repeat: string;
  required: boolean;   // каждый шаг можно полностью проверить в этих условиях: --strict требует успеха
   durationMs: number; steps: StepResult[] };

const operationOf = (sc: Scenario) => sc.when?.command ?? sc.query?.view ?? `чтение ${sc.read!.type}`;

// почему шаг не вызвать по сети; пусто — вызывается
function unreachable(ir: IR, routes: Routes, sc: Scenario): string | undefined {
  const role = (sc.when ?? sc.query ?? sc.read)!.actor;
  if (role === SYSTEM) return `${operationOf(sc)}: участник System, по HTTP операция не вызывается`;
  if (!ir.actors.includes(role)) return `роль ${role} не принимается по HTTP`;
  if (sc.when) {
    if (routeOf(routes, sc.when.command)) return;
    return routes.impl.some(r => r.cmd === sc.when!.command) ? `${sc.when.command}: маршрут пишется в impl/ (@httpImpl), тестовый сервер его не знает`
      : `${sc.when.command}: у команды нет маршрута HTTP`;
  }
  if (sc.query) return viewRouteOf(routes, sc.query.view) ? undefined : `${sc.query.view}: у представления нет маршрута HTTP`;
  return (ir.aggregates[sc.read!.type] as any).read?.none ? `${sc.read!.type}: чтение по id закрыто (@noRead)` : undefined;
}

export function planE2E(ir: IR, files: LoadedScenarios[], stepsOf: (f: StepsScenario) => Scenario[]): E2EScenario[] {
  const routes = httpRoutes(ir), out: E2EScenario[] = [];
  for (const file of files) {
    const add = (head: { id: string; title: string }, list: Scenario[], point: SourcePoint | undefined, raw: unknown, flow?: StepsScenario) => {
      const steps = list.map((sc, n): E2EStep => {
        const reason = unreachable(ir, routes, sc);
        return { sc, operation: operationOf(sc), kind: sc.when ? 'command' : sc.query ? 'query' : 'read', ...(flow?.steps[n].title && { title: flow.steps[n].title }),
          net: !reason, ...(reason && { reason }) };
      });
      const net = steps.some(s => s.net);
      out.push({ id: head.id, title: head.title, file: file.path, ...(point && { point }), raw, ...(flow && { flow }), steps, applicable: net,
        ...(!net && { reason: steps[0]?.reason }) });
    };
    // порядок — как в файле: у многошаговых есть место среди всех
    const flows = new Map((file.flows ?? []).map((f, k) => [f.index, k]));
    for (let pos = 0, i = 0; pos < file.scenarios.length + flows.size; pos++) {
      const k = flows.get(pos);
      if (k !== undefined) { const f = file.flows![k]; add(f, stepsOf(f), file.flowPoints?.[k], file.rawFlows?.[k], f); }
      else { const sc = file.scenarios[i]; add(sc, [sc], file.points[i], file.rawScenarios?.[i]); i++; }
    }
  }
  return out;
}

// Итог шага: расхождение важнее непроверенного; пусто — ничего не проверено, это не успех.
export function stepStatus(s: Pick<StepResult, 'observations' | 'transport'>): Status {
  if (s.observations.some(o => o.status === 'failed')) return 'failed';
  if (!s.observations.length) return 'skipped';
  return s.transport === 'direct' || s.observations.some(o => o.status === 'skipped') ? 'partial' : 'passed';
}
export function scenarioStatus(steps: Pick<StepResult, 'status'>[]): Status {
  const has = (s: Status) => steps.some(x => x.status === s);
  for (const s of ['error', 'failed', 'blocked'] as const) if (has(s)) return s === 'blocked' ? 'error' : s;
  if (!steps.length || steps.every(s => s.status === 'skipped')) return 'skipped';
  return steps.every(s => s.status === 'passed') ? 'passed' : 'partial';
}

export type LayerSummary = { catalog: number; selected: number; applicable: number; statuses: Record<Status, number>; passedShare: number | null; expectations: { passed: number; failed: number; skipped: number } };
export const STATUSES: Status[] = ['passed', 'failed', 'error', 'partial', 'skipped', 'blocked', 'not_applicable'];
// Доля прошедших — среди применимых в выборке: частичные, пропущенные и сбойные остаются в знаменателе.
export function summarize(catalog: number, results: ScenarioResult[]): LayerSummary {
  const statuses = Object.fromEntries(STATUSES.map(s => [s, results.filter(r => r.status === s).length])) as Record<Status, number>;
  const applicable = results.length - statuses.not_applicable;
  const all = results.flatMap(r => r.steps.flatMap(s => s.observations));
  const count = (s: Observation['status']) => all.filter(o => o.status === s).length;
  return { catalog, selected: results.length, applicable, statuses, passedShare: applicable ? statuses.passed / applicable : null,
    expectations: { passed: count('passed'), failed: count('failed'), skipped: count('skipped') } };
}

export const NAMES: Record<Status, string> = { passed: 'прошёл', failed: 'не совпал', error: 'сбой', partial: 'частично', skipped: 'пропущен', blocked: 'не дошёл', not_applicable: 'не через сеть' };

// как в тестах из сценариев: null и нет поля — одно; число — его десятичной записью (@bigint в API — строкой)
export const plainValue = (x: unknown): unknown => typeof x === 'number' || typeof x === 'bigint' ? String(x)
  : Array.isArray(x) ? x.map(v => plainValue(v) ?? null)
  : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, plainValue(v)]))
  : x ?? undefined;
export const same = (a: unknown, b: unknown) => isDeepStrictEqual(plainValue(a), plainValue(b));
// строки проекции: объект — перечисленные поля, список — та же длина
export const partial = (got: any, want: any): boolean => Array.isArray(want) ? Array.isArray(got) && got.length === want.length && want.every((w, i) => partial(got[i], w))
  : want && typeof want === 'object' ? !!got && typeof got === 'object' && Object.entries(want).every(([k, w]) => partial(got[k], w))
  : same(got, want);

// адрес базы — без пароля: журналы процессов попадают в отчёт
// пароль базы и токены (JWT) — не в журнал и не в отчёт
export const redact = (s: string) => s.replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '***').replace(/(postgres(?:ql)?:\/\/[^:@/\s]*):[^@/\s]*@/g, '$1:***@');

// Общая матрица исполнения: какой сценарий на каком слое проверен — симулятор, тесты Go, сеть, вход, брокер, экраны.
// Слой — условия прогона, а не прогон: повтор в тех же условиях сценариев не прибавляет. Своих итогов здесь нет: статусы
// и наблюдения берутся из отчётов, а операция, переход и события шага — из модели и сценария. Ни файлов, ни процессов.
import { scenarioEvidence, type LoadedScenarios, type ScenarioEvidence, type Stage } from './check.ts';
import { branchKey } from './reading/transitions.ts';
import { STATUSES, summarize, WAY, type E2EScenario, type ScenarioResult, type Source, type Status, type StepData, type StepResult } from './e2e-plan.ts';
import { ownerOf, viewOwnerOf, type IR } from './lib.ts';
import type { RaceInfo } from './e2e-races.ts';
import type { RouteInfo } from './e2e-routes.ts';
import { changedText, type Refusal } from './e2e-refusals.ts';
import { outcomeOf, verdict, type Candidate, type Outcome, type RunReport } from './e2e-verdict.ts';

export type RowStep = { step: number; operation: string; aggregate: string; role: string; title?: string;
  transitions: string[];   // что прошёл этот шаг в симуляторе, вместе с вызванными командами
  branches?: string[];     // адреса пройденных веток (reading/transitions.ts: branchKey), с 1.41
  refusal?: { command: string; stage: Stage; from?: string; check?: string };   // отказ: где остановлен и из какого статуса записи
  events: string[]; error?: string };
export type Row = { id: string; title: string; source: { file: string; line?: number }; steps: RowStep[] };
// scenarios — слой → итог; confirmed — у скольких сценариев подтверждён каждый источник: outbox — ещё не доставка
export type Counts = { catalog: number; selected: number; applicable: number; applicableShare: number | null; passed: number; partial: number; failed: number; skipped: number; unsupported: number };
export type Layer = Counts & { layer: string; name: string; runs: string[]; full: boolean; confirmed: Partial<Record<Source, number>>; checks: { access?: number; delivery?: number; tests?: number } };
export type Run = { id: string; layer: string; startedAt: string; durationMs: number; revision?: string; dirty?: boolean; args: string[]; environment: Record<string, unknown>; outcome: Outcome['status']; full: boolean; path?: string; stale?: string };
// ключ наблюдения: проект, модель и сценарии — у матрицы целиком, остальное — здесь
export type Observed = { run: string; scenario: string; step: number; operation: string; transport: StepResult['transport']; status: Status; effects: Partial<Record<Source, 'passed' | 'failed' | 'skipped'>>; data?: StepData;
  trace?: 'passed' | 'failed' };   // e2e --trace: решения шага в процессе сервера сверены с моделью
export type Matrix = { schemaVersion: 1; project: string; candidate: Candidate; revision?: string; dirty?: boolean; args: string[]; outcome?: Outcome;
  layers: Layer[]; runs: Run[]; operations: { operation: string; scenarios: number; layers: (Counts & { layer: string })[]; refusals?: { total: number; passed: number } }[];
  scenarios: (Row & { layers: Record<string, Status> })[]; observations: Observed[];
  refusals?: Refused[]; races?: (RaceInfo & { run: string; status: Status })[]; routes?: (RouteInfo & { run: string; status: Status; reason?: string; repeat: string })[] };
// прогон случаев, выведенных из модели: слоем сценариев не считается
export const derivedRun = (r: Pick<RunReport, 'refusals' | 'races' | 'routes'>) => !!(r.refusals || r.races || r.routes);
// отказ, выведенный из модели (e2e --refusals): к сценариям слоя не прибавляется
export type Refused = Omit<Refusal, 'draft' | 'changed'> & { change: string; run: string; status: Status };
export type MatrixRun = { report: RunReport; path?: string; stale?: string };

export function columnName({ environment: e }: Pick<RunReport, 'environment'>): string {
  if (e.transport === 'model') return 'симулятор';
  if (e.transport === 'call' || e.transport === 'handler') return ['тесты Go', ...(e.transport === 'handler' ? ['HTTP в процессе'] : []), ...(e.storage === 'postgres' ? ['Postgres'] : [])].join(' + ');
  return [e.transport === 'browser' ? 'экраны' : 'сеть', ...(e.auth === 'oidc' ? ['Keycloak'] : []), ...(e.events === 'kafka' ? ['Kafka'] : []), ...(e.server === 'project' ? ['штатный сервер'] : []), ...(e.cases === 'refusals' ? ['отказы из модели'] : e.cases === 'races' ? ['одновременные запросы'] : e.cases === 'routes' ? ['маршруты проекта'] : [])].join(' + ');
}
export function layerId({ environment: e }: Pick<RunReport, 'environment'>): string {
  if (e.transport === 'model') return 'model';
  if (e.transport === 'call' || e.transport === 'handler') return ['go', ...(e.transport === 'handler' ? ['http'] : []), ...(e.storage === 'postgres' ? ['postgres'] : [])].join('-');
  return [e.transport === 'browser' ? 'ui' : 'http', ...(e.auth === 'oidc' ? ['oidc'] : []), ...(e.events === 'kafka' ? ['kafka'] : []), ...(e.server === 'project' ? ['main'] : []), ...(e.cases ? [e.cases] : [])].join('-');
}

// прогон сценариев на модели и строки матрицы по нему: симулятор запускается один раз
export function rowsOf(ir: IR, catalog: E2EScenario[], files: LoadedScenarios[]): { rows: Row[]; evidence: ScenarioEvidence } {
  const evidence = scenarioEvidence(ir, files), went = new Map<string, string[]>(), branches = new Map<string, string[]>();
  for (const f of evidence.facts) {
    const key = `${f.scenario}|${f.step ?? 1}`, list = went.get(key) ?? [];
    const name = f.kind === 'transition' ? `${f.aggregate}: ${f.from} → ${f.to ?? f.from}` : f.kind === 'factory' ? `${f.aggregate}: создание` : `${f.target}: создание`;
    if (!list.includes(name)) list.push(name);
    went.set(key, list);
    const at = branches.get(key) ?? [], address = branchKey(f);
    if (!at.includes(address)) at.push(address);
    branches.set(key, at);
  }
  const refusals = new Map(evidence.acts.filter(a => a.command && a.stage).map(a => [`${a.scenario}|${a.step ?? 1}`, { command: a.command!, stage: a.stage!, ...(a.from && { from: a.from }), ...(a.check && { check: a.check }) }]));
  const rows = catalog.map((x): Row => ({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, steps: x.steps.map((s, i) => {
    const sc: any = s.sc, aggregate: string = sc.when ? ownerOf(ir, sc.when.command)! : sc.query ? viewOwnerOf(ir, sc.query.view)! : sc.read.type;
    return { step: i + 1, operation: sc.read ? aggregate : `${aggregate}.${sc.when?.command ?? sc.query.view}`, aggregate, role: (sc.when ?? sc.query ?? sc.read).actor, ...(s.title && { title: s.title }),
      transitions: went.get(`${x.id}|${i + 1}`) ?? [], ...(branches.has(`${x.id}|${i + 1}`) && { branches: branches.get(`${x.id}|${i + 1}`)! }), ...(refusals.has(`${x.id}|${i + 1}`) && { refusal: refusals.get(`${x.id}|${i + 1}`)! }), events: [...new Set<string>((sc.then?.events ?? []).map((e: any) => e.name))], ...(sc.then && 'error' in sc.then && { error: sc.then.error }) };
  }) }));
  return { rows, evidence };
}

// симулятор — таким же отчётом, как прогоны: он всегда о текущей модели
export function modelRun(catalog: E2EScenario[], evidence: ScenarioEvidence, now: Candidate, startedAt: string, durationMs: number): RunReport {
  const broken = new Map(evidence.errors.filter(d => d.scenario).map(d => [d.scenario!, d.message]));
  const scenarios = catalog.map((x): ScenarioResult => {
    const why = broken.get(x.id), at = why === undefined ? 0 : Math.min(+(/шаг (\d+)/.exec(why)?.[1] ?? 1), x.steps.length);
    return { id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) }, status: why === undefined ? 'passed' : 'failed', required: true, repeat: 'npx specscript check', durationMs: 0,
      operations: x.steps.map(s => { const sc: any = s.sc; return { name: s.operation, role: (sc.when ?? sc.query ?? sc.read).actor }; }),
      steps: x.steps.map((s, i): StepResult => ({ step: i + 1, operation: s.operation, ...(s.title && { title: s.title }), transport: 'model', requests: [],
        ...(at && i + 1 > at ? { status: 'blocked' as const, reason: 'до шага не дошло', observations: [] } : { status: i + 1 === at ? 'failed' as const : 'passed' as const,
          observations: [{ expectation: 'ожидания сценария на модели', source: 'simulator' as const, status: i + 1 === at ? 'failed' as const : 'passed' as const, ...(i + 1 === at && { expected: 'сценарий выполнен', actual: why }) }] }) })) };
  });
  const cleanup = { status: 'done' };
  return { schemaVersion: 2, model: now.model, scenariosHash: now.scenarios, tools: now.tools, environment: { transport: 'model' }, selection: { full: true }, outcome: verdict({ full: true, scenarios, interrupted: false, cleanup }),
    run: { id: 'model', startedAt, durationMs, interrupted: false, cleanup, args: [], ...(now.code && { code: now.code }) }, layers: { model: summarize(catalog.length, scenarios) }, scenarios };
}

// несколько прогонов одного слоя: расхождение не закрывается успехом соседа, успех — пропуском
const ORDER: Status[] = ['failed', 'error', 'blocked', 'passed', 'partial', 'skipped', 'not_applicable'];
export const worst = (xs: Status[]) => ORDER.find(s => xs.includes(s));

export function countsOf(catalog: number, statuses: Status[]): Counts {
  const n = (...of: Status[]) => statuses.filter(s => of.includes(s)).length, unsupported = n('not_applicable'), applicable = statuses.length - unsupported;
  return { catalog, selected: statuses.length, applicable, applicableShare: statuses.length ? applicable / statuses.length : null, passed: n('passed'), partial: n('partial'), failed: n('failed', 'error', 'blocked'), skipped: n('skipped'), unsupported };
}

export function buildMatrix(x: { project: string; now: Candidate; revision?: { revision?: string; dirty?: boolean }; args?: string[]; outcome?: Outcome; rows: Row[]; runs: MatrixRun[] }): Matrix {
  const fresh = x.runs.filter(r => !r.stale), live = fresh.filter(r => !derivedRun(r.report)), ids = [...new Set(live.map(r => layerId(r.report)))];
  const cells = new Map(ids.map(id => {
    const by = new Map<string, Status[]>();
    for (const r of live) if (layerId(r.report) === id) for (const s of r.report.scenarios) by.set(s.id, [...(by.get(s.id) ?? []), s.status]);
    return [id, new Map([...by].map(([k, v]) => [k, worst(v)!]))] as const;
  }));
  const pick = (id: string, rows: Row[]) => rows.map(r => cells.get(id)!.get(r.id)).filter(s => s !== undefined);
  const layers = ids.map((id): Layer => {
    const runs = live.filter(r => layerId(r.report) === id), confirmed: Layer['confirmed'] = {}, seen = new Map<Source, Map<string, boolean>>();
    for (const r of runs) for (const s of r.report.scenarios) for (const o of s.steps.flatMap(st => st.observations)) if (o.status !== 'skipped') {
      const of = seen.get(o.source) ?? new Map<string, boolean>(); seen.set(o.source, of);
      of.set(s.id, (of.get(s.id) ?? true) && o.status === 'passed');
    }
    for (const [source, of] of seen) confirmed[source] = [...of.values()].filter(Boolean).length;
    const checks = Object.fromEntries((['access', 'delivery', 'tests'] as const).filter(k => runs.some(r => r.report[k]?.length)).map(k => [k, new Set(runs.flatMap(r => (r.report[k] ?? []).filter(c => c.status === 'passed').map(c => `${c.scheme ?? ''}${c.check}`))).size]));
    return { layer: id, name: columnName(runs[0].report), runs: runs.map(r => r.report.run.id), full: runs.some(r => r.report.selection?.full), ...countsOf(x.rows.length, pick(id, x.rows)), confirmed, checks };
  });
  const refusals = fresh.flatMap(({ report: r }) => { const by = new Map(r.scenarios.map(s => [s.id, s.status])); return (r.refusals ?? []).flatMap(({ draft: _, changed, ...y }): Refused[] => by.has(y.id) ? [{ ...y, change: changedText({ ...y, changed }), run: r.run.id, status: by.get(y.id)! }] : []); });
  const races = fresh.flatMap(({ report: r }) => (r.races ?? []).flatMap(y => r.scenarios.filter(s => s.id === y.id).map(s => ({ ...y, run: r.run.id, status: s.status }))));
  const routes = fresh.flatMap(({ report: r }) => (r.routes ?? []).flatMap(y => r.scenarios.filter(s => s.id === y.id).map(s => { const reason = s.reason ?? s.steps[0]?.observations.find(o => o.status === 'failed')?.expectation; return { ...y, run: r.run.id, status: s.status, repeat: s.repeat, ...(reason && { reason }) }; })));
  const operations = [...new Set(x.rows.flatMap(r => r.steps.map(s => s.operation)))].sort().map(operation => {
    const rows = x.rows.filter(r => r.steps.some(s => s.operation === operation));
    const own = new Map<string, Status[]>();   // один отказ в нескольких прогонах — один отказ
    for (const r of refusals) if (r.operation === operation) own.set(r.id, [...(own.get(r.id) ?? []), r.status]);
    return { operation, scenarios: rows.length, layers: ids.map(layer => ({ layer, ...countsOf(rows.length, pick(layer, rows)) })),
      ...(own.size && { refusals: { total: own.size, passed: [...own.values()].filter(v => worst(v) === 'passed').length } }) };
  });
  const byId = new Map(x.rows.map(r => [r.id, r]));
  return { schemaVersion: 1, project: x.project, candidate: x.now, ...x.revision, args: x.args ?? [], ...(x.outcome && { outcome: x.outcome }), layers,
    runs: x.runs.map(({ report: r, path, stale }) => ({ id: r.run.id, layer: layerId(r), startedAt: r.run.startedAt, durationMs: r.run.durationMs, ...(r.run.revision && { revision: r.run.revision, dirty: r.run.dirty }), args: r.run.args ?? [], environment: r.environment,
      outcome: outcomeOf(r).status, full: r.selection?.full ?? false, ...(path && { path }), ...(stale && { stale }) })),
    operations, scenarios: x.rows.map(r => ({ ...r, layers: Object.fromEntries(ids.flatMap(id => { const s = cells.get(id)!.get(r.id); return s ? [[id, s]] : []; })) })),
    observations: live.flatMap(({ report: r }) => r.scenarios.flatMap(s => s.steps.map((st): Observed => {
      const effects: Observed['effects'] = {};
      for (const o of st.observations) effects[o.source] = [effects[o.source], o.status].includes('failed') ? 'failed' : [effects[o.source], o.status].includes('skipped') ? 'skipped' : 'passed';
      const way = st.observations.find(o => o.expectation === WAY && o.source === 'model')?.status;
      return { run: r.run.id, scenario: s.id, step: st.step, operation: byId.get(s.id)?.steps[st.step - 1]?.operation ?? st.operation, transport: st.transport, status: st.status, effects, ...(st.data && { data: st.data }), ...((way === 'passed' || way === 'failed') && { trace: way }) };
    }))), ...(refusals.length && { refusals }), ...(races.length && { races }), ...(routes.length && { routes }) };
}

export function matrixProblem(m: any): string | undefined {
  if (!m || typeof m !== 'object' || m.schemaVersion === undefined || !Array.isArray(m.operations) || !Array.isArray(m.layers) || !Array.isArray(m.scenarios) || !Array.isArray(m.runs) || typeof m.candidate?.model !== 'string') return 'не матрица исполнения (нужен matrix.json от e2e --merge)';
  if (m.schemaVersion !== 1) return `формат матрицы ${m.schemaVersion}, эти инструменты читают 1`;
  if (!m.scenarios.every((s: any) => typeof s?.id === 'string' && Array.isArray(s.steps) && Object.values(s.layers ?? { x: '' }).every(v => STATUSES.includes(v as Status)))) return 'сценарии матрицы записаны неверно';
  // внутренние связи и числа: по матрице строятся сводка diff и отметки на схемах
  const twice = (xs: unknown[]) => xs.find((x, i) => xs.indexOf(x) !== i);
  const again = twice(m.scenarios.map((s: any) => s.id)) ?? twice(m.runs.map((r: any) => r.id)) ?? twice(m.layers.map((l: any) => l.layer));
  if (again !== undefined) return `«${again}» записан дважды`;
  // итог матрицы не лучше итогов её прогонов
  const worst = m.runs.filter((r: any) => !r.stale).map((r: any) => r.outcome);
  if (m.outcome && (worst.includes('failed') && m.outcome.status !== 'failed' || worst.includes('incomplete') && m.outcome.status === 'passed')) return `итог матрицы «${m.outcome.status}» не сходится с итогами прогонов`;
  const runs = new Map<string, any>(m.runs.map((r: any) => [r.id, r])), layers = new Set(m.layers.map((l: any) => l.layer)), rows = new Map<string, any>(m.scenarios.map((s: any) => [s.id, s]));
  for (const s of m.scenarios) for (const l of Object.keys(s.layers)) if (!layers.has(l)) return `сценарий ${s.id}: слоя ${l} нет`;
  for (const l of m.layers) {
    const real = countsOf(m.scenarios.length, m.scenarios.flatMap((s: any) => s.layers[l.layer] ?? []));
    for (const [k, v] of Object.entries(real)) if (l[k] !== v) return `слой ${l.layer}: ${k} не сходится со сценариями`;
    for (const id of l.runs ?? []) if (runs.get(id)?.layer !== l.layer || runs.get(id).stale) return `слой ${l.layer}: прогона ${id} нет или он прежний`;
  }
  for (const o of Array.isArray(m.observations) ? m.observations : [undefined]) {
    const layer = runs.get(o?.run)?.layer, row = rows.get(o?.scenario), at = `наблюдение ${o?.scenario ?? '?'}, шаг ${o?.step ?? '?'}`;
    if (!row || !layers.has(layer) || runs.get(o.run).stale) return `${at}: нет такого сценария или прогона`;
    if (!STATUSES.includes(o.status) || !o.effects || ![undefined, 'passed', 'failed'].includes(o.trace) || o.trace === 'failed' && o.effects.model !== 'failed') return `${at}: записано неверно`;
    if (o.status === 'passed' && Object.values(o.effects).some(e => e !== 'passed') || ['failed', 'error'].includes(o.status) && !['failed', 'error', 'blocked'].includes(row.layers[layer])) return `${at}: статус «${o.status}» расходится с эффектами или итогом слоя`;
  }
}

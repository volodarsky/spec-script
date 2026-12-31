// quality --metrics: размер, сложность функций, повторы, время сборки, запросы SQL и память (quality-run.ts). Части считаются отдельно: код генератора, его
// тесты, клиент TypeScript, ручной код, runtime инструментов. Рост сверх согласованных порогов (LIMITS) — предупреждение, код выхода не меняется.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { arch, cpus, devNull, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureRuns, type RunMetrics, type Runs } from './quality-run.ts';
import { loadProfile, type Profile } from './rel.ts';

export type PartMetrics = { files: number; lines: number; bytes: number; functions?: number; complexityP95?: number; complexityMax?: number; nestingMax?: number; copies?: number };
export type Metrics = {
  model: string | null;               // отпечаток модели и профиля (zz_generation.json): меняется и вместе с инструментами
  source?: string;                    // отпечаток исходников: tsp, сценарии, профиль (с 1.62.0): разные модели не сравниваются
  environment: { go: string; platform: string; cpu: string };
  parts: Record<string, PartMetrics>;
  build: { runs: number[]; medianMs: number };   // сборка пакетов проекта; зависимости уже собраны
  run?: RunMetrics;                   // прогон тестов из сценариев: запросы SQL и выделения памяти (нет в первых отчётах)
};
export type MetricChange = { part: string; metric: string; before: number | null; after: number | null };
export type MetricsComparison = { changes: MetricChange[] } | { skipped: string };
const RUNS = 5;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
// промежуток между прогонами «до» и «после» больше разброса самих прогонов: иначе разница — это разброс
const apart = (a: number[], b: number[]) => {
  const [a0, a1, b0, b1] = [Math.min(...a), Math.max(...a), Math.min(...b), Math.max(...b)];
  return Math.max(b0 - a1, a0 - b1) > Math.max(a1 - a0, b1 - b0);
};

/** Исходники проекта как они записаны: от версии инструментов отпечаток не зависит. */
export function sourceHash(root = '.'): string {
  const h = createHash('sha256'), dirs = [...new Set([dirname(String(loadProfile(join(root, 'profile.yaml')).project?.model ?? 'tsp/main.tsp')), 'spec'])];
  const files = dirs.filter(d => existsSync(join(root, d))).flatMap(d => (readdirSync(join(root, d), { recursive: true }) as string[]).filter(f => /\.(tsp|yaml|sql)$/.test(f) && !f.includes('node_modules')).map(f => join(d, f)));
  for (const f of ['profile.yaml', ...files.sort()]) if (existsSync(join(root, f))) { const text = readFileSync(join(root, f)); h.update(`${f}\0${text.length}\0`).update(text); }
  return h.digest('hex');
}

export async function measure(goDir: string, ts: NonNullable<Profile['api']>['ts'] | undefined, postgres: boolean): Promise<Metrics> {
  const go = (args: string[], cwd = goDir, env = {}) => {
    const r = spawnSync('go', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ...env } });
    if (r.error || r.status !== 0) throw new Error(`go ${args[0]}: ${(r.error?.message ?? r.stderr).trim().split('\n')[0]}`);
    return r.stdout.trim();
  };
  // счётчик — один файл без зависимостей: собирается вне модуля проекта
  const parts: Metrics['parts'] = JSON.parse(go(['run', fileURLToPath(new URL('../quality/metrics/main.go', import.meta.url)), '--json', '.']));
  if (ts) {
    const texts = ['zz_api.ts', 'zz_labels.ts', 'zz_operations.ts', 'zz_operation_details.ts', 'zz_hooks.ts'].map(f => join(ts.dir, f)).filter(existsSync).map(f => readFileSync(f, 'utf8'));
    parts.sdk = { files: texts.length, lines: texts.reduce((n, t) => n + t.split('\n').length - 1, 0), bytes: texts.reduce((n, t) => n + Buffer.byteLength(t), 0) };
  }
  const module = go(['list', '-m']);
  // новый флаг каждый раз — пакеты проекта собираются заново, а стандартная библиотека и зависимости берутся из кеша
  const build = (id: string) => { const from = performance.now(); go(['build', '-o', devNull, `-gcflags=${module}/...=-D=${id}`, './...']); return Math.round(performance.now() - from); };
  build(`warm-${process.pid}`);
  const runs = Array.from({ length: RUNS }, (_, i) => build(`run-${process.pid}-${i}`));
  let model: string | null = null;
  try { model = JSON.parse(readFileSync(join(goDir, 'zz_generation.json'), 'utf8')).model ?? null; } catch { /* прежняя генерация без отметки */ }
  return { model, source: sourceHash(), environment: { go: go(['env', 'GOVERSION']), platform: `${platform()}/${arch()}`, cpu: cpus()[0]?.model ?? '' }, parts,
    build: { runs, medianMs: median(runs) }, run: await measureRuns(goDir, module, postgres) };
}

export function compareMetrics(before: Metrics | undefined, after: Metrics): MetricsComparison {
  if (!before) return { skipped: 'в прежнем отчёте нет измерений — запишите его с --metrics' };
  // отпечаток модели меняется и от новых инструментов; исходники у двух выпусков одни — их сравнить можно
  const same0 = before.source !== undefined && before.source === after.source || !!before.model && before.model === after.model;
  if (!same0) return { skipped: before.source === undefined ? 'модель, профиль или инструменты другие, а в прежнем отчёте нет отпечатка исходников (он есть с 1.62.0): снимите прежний отчёт заново'
    : 'модель или профиль другие: разница размера ничего не говорит о генераторе' };
  const changes: MetricChange[] = [];
  for (const part of new Set([...Object.keys(before.parts), ...Object.keys(after.parts)])) {
    const a: any = before.parts[part] ?? {}, b: any = after.parts[part] ?? {};
    for (const metric of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[metric] !== b[metric]) changes.push({ part, metric, before: a[metric] ?? null, after: b[metric] ?? null });
  }
  // время — только на той же машине и той же версии Go, и только если прогоны не перекрываются: иначе это разброс
  const same = JSON.stringify(before.environment) === JSON.stringify(after.environment);
  if (same && apart(before.build.runs, after.build.runs)) changes.push({ part: 'build', metric: 'medianMs', before: before.build.medianMs, after: after.build.medianMs });
  // прогон — на тех же сценариях; память зависит и от версии Go, число запросов — нет
  if (before.run?.scenarios && before.run.scenarios === after.run?.scenarios) for (const part of ['sql', 'memory'] as const) {
    const a = before.run[part], b = after.run[part];
    if ('skipped' in a || 'skipped' in b || part === 'memory' && !same) continue;
    for (const metric of Object.keys(b.runs[0])) {
      const x = a.runs.map((r: any) => r[metric]), y = b.runs.map((r: any) => r[metric]);
      if (apart(x, y)) changes.push({ part, metric, before: median(x), after: median(y) });
    }
  }
  return { changes };
}

// Согласовано человеком 23 декабря 2026 года по базе измерений: рост больше порога — предупреждение, не ошибка.
// Сложность и вложенность — только у кода генератора и только рост на той же модели: сами значения зависят от её правил.
// Размер и число повторов порогов не имеют: их только показываем.
export const LIMITS: { part: string; metric: string; percent: number }[] = [
  { part: 'generated', metric: 'complexityMax', percent: 0 }, { part: 'generated', metric: 'nestingMax', percent: 0 },
  { part: 'sql', metric: 'total', percent: 0 },
  { part: 'memory', metric: 'objects', percent: 5 }, { part: 'memory', metric: 'bytes', percent: 5 },
  { part: 'build', metric: 'medianMs', percent: 20 },
];
export type Regression = { part: string; metric: string; message: string };
export function regressions(c: MetricsComparison): Regression[] {
  if ('skipped' in c) return [];
  return c.changes.flatMap(({ part, metric, before, after }) => {
    const limit = LIMITS.find(l => l.part === part && l.metric === metric);
    // null — измерения не было, ноль — было: рост с нуля — рост, но процента у него нет
    if (!limit || before === null || after === null || after * 100 <= before * (100 + limit.percent)) return [];
    const grown = before === 0 ? `${after}` : `${((after - before) / before * 100).toFixed(1).replace('.', ',')} %`;
    return [{ part, metric, message: `${NAMES[part]}, ${METRICS[metric]}: ${before} → ${after} (+${grown}, допустимо ${limit.percent ? `до ${limit.percent} %` : 'без роста'})` }];
  });
}

const NAMES: Record<string, string> = { generated: 'сгенерировано', generatedTests: 'тесты из сценариев', sdk: 'клиент TypeScript', handwritten: 'ручной код', runtime: 'runtime инструментов', build: 'сборка', sql: 'запросы SQL', memory: 'выделения памяти' };
const METRICS: Record<string, string> = { files: 'файлов', lines: 'строк', bytes: 'байт', functions: 'функций', complexityP95: 'сложность, 95-й процентиль', complexityMax: 'наибольшая сложность', nestingMax: 'наибольшая вложенность', copies: 'повторов тел', medianMs: 'мс', total: 'всего', reads: 'чтений', writes: 'записей', transactions: 'начал и завершений транзакций', other: 'прочих', objects: 'объектов' };
const runText = (part: 'sql' | 'memory', x: Runs<Record<string, number>>) => `  ${NAMES[part]} на прогон сценариев — ${'skipped' in x ? `не измерены: ${x.skipped}`
  : Object.keys(x.runs[0]).map(k => { const v = x.runs.map(r => r[k]), [a, b] = [Math.min(...v), Math.max(...v)]; return `${METRICS[k]} ${a === b ? a : `${median(v)} (${a}–${b})`}`; }).join(', ')}`;
export const metricsText = (m: Metrics) => ['Измерения (пороги — при сравнении, --against):', ...Object.entries(m.parts).map(([p, x]) => `  ${NAMES[p] ?? p} — ${Object.entries(x).map(([k, v]) => `${METRICS[k] ?? k} ${v}`).join(', ')}`),
  `  сборка пакетов проекта — ${m.build.medianMs} мс (${Math.min(...m.build.runs)}–${Math.max(...m.build.runs)}), ${m.environment.go}, ${m.environment.platform}`,
  ...(m.run ? [runText('sql', m.run.sql), runText('memory', m.run.memory)] : [])];
export const changesText = (c: MetricsComparison) => 'skipped' in c ? [`Измерения не сравнивались: ${c.skipped}`]
  : [`Изменилось измерений: ${c.changes.length}`, ...c.changes.map(x => `  ${NAMES[x.part] ?? x.part}, ${METRICS[x.metric] ?? x.metric}: ${x.before ?? '—'} → ${x.after ?? '—'}`)];

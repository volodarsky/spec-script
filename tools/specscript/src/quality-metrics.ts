// quality --metrics: размер, сложность функций, повторы и время сборки. Части считаются отдельно: код генератора, его
// тесты, клиент TypeScript, ручной код, runtime инструментов. Порогов нет: это измерения, а не проверка.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { arch, cpus, devNull, platform } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Profile } from './rel.ts';

export type PartMetrics = { files: number; lines: number; bytes: number; functions?: number; complexityP95?: number; complexityMax?: number; copies?: number };
export type Metrics = {
  model: string | null;               // отпечаток модели и профиля (zz_generation.json): разные модели не сравниваются
  environment: { go: string; platform: string; cpu: string };
  parts: Record<string, PartMetrics>;
  build: { runs: number[]; medianMs: number };   // сборка пакетов проекта; зависимости уже собраны
};
export type MetricChange = { part: string; metric: string; before: number | null; after: number | null };
export type MetricsComparison = { changes: MetricChange[] } | { skipped: string };
const RUNS = 5;

export function measure(goDir: string, ts: NonNullable<Profile['api']>['ts'] | undefined): Metrics {
  const go = (args: string[], cwd = goDir, env = {}) => {
    const r = spawnSync('go', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ...env } });
    if (r.error || r.status !== 0) throw new Error(`go ${args[0]}: ${(r.error?.message ?? r.stderr).trim().split('\n')[0]}`);
    return r.stdout.trim();
  };
  // счётчик — один файл без зависимостей: собирается вне модуля проекта
  const parts: Metrics['parts'] = JSON.parse(go(['run', fileURLToPath(new URL('../quality/metrics/main.go', import.meta.url)), '--json', '.']));
  if (ts) {
    const texts = ['zz_api.ts', 'zz_labels.ts', 'zz_hooks.ts'].map(f => join(ts.dir, f)).filter(existsSync).map(f => readFileSync(f, 'utf8'));
    parts.sdk = { files: texts.length, lines: texts.reduce((n, t) => n + t.split('\n').length - 1, 0), bytes: texts.reduce((n, t) => n + Buffer.byteLength(t), 0) };
  }
  const module = go(['list', '-m']);
  // новый флаг каждый раз — пакеты проекта собираются заново, а стандартная библиотека и зависимости берутся из кеша
  const build = (id: string) => { const from = performance.now(); go(['build', '-o', devNull, `-gcflags=${module}/...=-D=${id}`, './...']); return Math.round(performance.now() - from); };
  build(`warm-${process.pid}`);
  const runs = Array.from({ length: RUNS }, (_, i) => build(`run-${process.pid}-${i}`));
  let model: string | null = null;
  try { model = JSON.parse(readFileSync(join(goDir, 'zz_generation.json'), 'utf8')).model ?? null; } catch { /* прежняя генерация без отметки */ }
  return { model, environment: { go: go(['env', 'GOVERSION']), platform: `${platform()}/${arch()}`, cpu: cpus()[0]?.model ?? '' }, parts,
    build: { runs, medianMs: [...runs].sort((a, b) => a - b)[RUNS >> 1] } };
}

export function compareMetrics(before: Metrics | undefined, after: Metrics): MetricsComparison {
  if (!before) return { skipped: 'в прежнем отчёте нет измерений — запишите его с --metrics' };
  if (!before.model || before.model !== after.model) return { skipped: 'модель или профиль другие: разница размера ничего не говорит о генераторе' };
  const changes: MetricChange[] = [];
  for (const part of new Set([...Object.keys(before.parts), ...Object.keys(after.parts)])) {
    const a: any = before.parts[part] ?? {}, b: any = after.parts[part] ?? {};
    for (const metric of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[metric] !== b[metric]) changes.push({ part, metric, before: a[metric] ?? null, after: b[metric] ?? null });
  }
  // время — только на той же машине и той же версии Go, и только если прогоны не перекрываются: иначе это разброс
  const same = JSON.stringify(before.environment) === JSON.stringify(after.environment);
  const apart = Math.max(...before.build.runs) < Math.min(...after.build.runs) || Math.max(...after.build.runs) < Math.min(...before.build.runs);
  if (same && apart) changes.push({ part: 'build', metric: 'medianMs', before: before.build.medianMs, after: after.build.medianMs });
  return { changes };
}

const NAMES: Record<string, string> = { generated: 'сгенерировано', generatedTests: 'тесты из сценариев', sdk: 'клиент TypeScript', handwritten: 'ручной код', runtime: 'runtime инструментов', build: 'сборка' };
const METRICS: Record<string, string> = { files: 'файлов', lines: 'строк', bytes: 'байт', functions: 'функций', complexityP95: 'сложность, 95-й процентиль', complexityMax: 'наибольшая сложность', copies: 'повторов тел', medianMs: 'мс' };
export const metricsText = (m: Metrics) => ['Измерения (без порогов):', ...Object.entries(m.parts).map(([p, x]) => `  ${NAMES[p] ?? p} — ${Object.entries(x).map(([k, v]) => `${METRICS[k] ?? k} ${v}`).join(', ')}`),
  `  сборка пакетов проекта — ${m.build.medianMs} мс (${Math.min(...m.build.runs)}–${Math.max(...m.build.runs)}), ${m.environment.go}, ${m.environment.platform}`];
export const changesText = (c: MetricsComparison) => 'skipped' in c ? [`Измерения не сравнивались: ${c.skipped}`]
  : [`Изменилось измерений: ${c.changes.length}`, ...c.changes.map(x => `  ${NAMES[x.part] ?? x.part}, ${METRICS[x.metric] ?? x.metric}: ${x.before ?? '—'} → ${x.after ?? '—'}`)];

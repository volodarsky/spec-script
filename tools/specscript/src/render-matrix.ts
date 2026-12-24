// specscript render --matrix <каталог> [--report-dir <каталог>] — книга с исполнением на слоях: отметки прогонов e2e на схемах
// статусов и таблиц. Пишется отдельной копией (по умолчанию — book/ рядом с матрицей): out/ от прогонов не зависит.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { loadScenarioSet } from './check.ts';
import { reportFor } from './diagnostics.ts';
import { candidateOf } from './e2e-candidate.ts';
import { mismatch, type RunReport } from './e2e-verdict.ts';
import { fieldColumns } from './impact-effects.ts';
import { loadIR } from './lib.ts';
import { matrixProblem, type Matrix } from './matrix.ts';
import { attach } from './reading/attached.ts';
import { executionOf } from './reading/execution.ts';
import { buildRel, loadProfile, type Rel } from './rel.ts';

const report = reportFor('render', false), args = process.argv.slice(2);
// колонки, которые пишет сам агрегат: ссылка гостя на хозяина (hostedIn.by) — ключ чужой строки, гость его не меняет
function writtenColumns(rel: Rel): Map<string, string[]> {
  const columns = fieldColumns(rel);
  for (const t of rel.tables) if (t.hosted) columns.delete(`${t.aggregate}.${t.hosted.by}`);
  return columns;
}
async function main() {
  const opts: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) opts[args[i]] = args[i + 1];
  const from = opts['--matrix'];
  if (!from || Object.keys(opts).length * 2 !== args.length || Object.entries(opts).some(([k, v]) => !['--matrix', '--report-dir'].includes(k) || !v || v.startsWith('-')))
    return report.error('specscript render [--matrix <каталог матрицы> [--report-dir <каталог>]]', 'cli', 'cli.option');
  const file = from.endsWith('.json') ? from : join(from, 'matrix.json'), home = dirname(file), dir = opts['--report-dir'] ?? join(home, 'book');
  // out/ сверяется при verify: книга с прогонами туда не пишется
  if (!relative(resolve('out'), resolve(dir)).startsWith('..')) return report.error(`--report-dir ${dir}: в out/ — только то, что зависит от модели; укажите другой каталог`, 'cli', 'cli.option');
  let matrix: Matrix, problem: string | undefined;
  try { matrix = JSON.parse(readFileSync(file, 'utf8')); problem = matrixProblem(matrix); } catch (e) { problem = (e as Error).message; }
  if (problem) return report.error(`--matrix ${from}: ${problem}`, 'cli', 'cli.option');
  const ir = loadIR('out/model.ir.json'), profile = loadProfile(), files = loadScenarioSet(report, [], ir), c = matrix!.candidate;
  if (report.summary.errors) return;
  const { stale, unsure } = mismatch({ model: c.model, scenariosHash: c.scenarios, tools: c.tools, run: { code: c.code } } as RunReport, candidateOf(ir, files.map(f => f.path)));
  if (unsure) report.log(`⚠ ${unsure}`);
  const page = join(home, 'e2e.html'), to = relative(resolve(dir), resolve(existsSync(page) ? page : file)).split(sep).map(encodeURIComponent).join('/').replaceAll('%2E%2E', '..');
  attach({ dir, page: to, execution: executionOf(matrix!, profile.storage?.kind === 'postgres' ? writtenColumns(buildRel(ir, profile)) : new Map(), to, stale) });
  await import('./html-book.ts');
  // прежняя матрица текущую версию не подтверждает — как в e2e --merge, когда устарели все отчёты
  if (stale) { const message = `матрица прежняя: ${stale}. Книга записана без отметок; повторите прогоны и e2e --merge`; report.add({ code: 'e2e.snapshot', source: 'e2e', severity: 'error', message }, `✖ ${message}`); }
}
await main();
report.finish();

// specscript render [--matrix <каталог>] [--services <отчёт>] [--report-dir <каталог>] — книга с исполнением: отметки прогонов e2e на схемах
// статусов и таблиц, доставка между сервисами на странице процессов. Пишется отдельной копией (по умолчанию — book/ рядом с матрицей): out/ от прогонов не зависит.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { loadScenarioSet } from './check.ts';
import { reportFor } from './diagnostics.ts';
import { candidateOf } from './e2e-candidate.ts';
import { mismatch, type RunReport } from './e2e-verdict.ts';
import { fieldColumns } from './impact-effects.ts';
import { loadIR } from './lib.ts';
import { matrixProblem, type Matrix } from './matrix.ts';
import { fingerprint } from './generation.ts';
import { projectProcesses } from './event-process.ts';
import { attach, type Attached } from './reading/attached.ts';
import { exchangeProblem, exchangeView, mine, type ExchangeReport, type ExchangeView } from './reading/exchange.ts';
import { processesMarkdown } from './reading/processes.ts';
import { executionOf } from './reading/execution.ts';
import { buildRel, loadProfile, type Rel } from './rel.ts';

const report = reportFor('render', false), args = process.argv.slice(2);
// колонки, которые пишет сам агрегат: ссылка гостя на хозяина (hostedIn.by) — ключ чужой строки, гость его не меняет
function writtenColumns(rel: Rel): Map<string, string[]> {
  const columns = fieldColumns(rel);
  for (const t of rel.tables) if (t.hosted) columns.delete(`${t.aggregate}.${t.hosted.by}`);
  return columns;
}
const USAGE = 'specscript render [--matrix <каталог матрицы>] [--services <отчёт обмена>] [--report-dir <каталог>]';
/** Отчёт по адресу: сам файл или каталог с ним. */
function read(option: string, from: string, name: string, problemOf: (x: any) => string | undefined): { doc: any; file: string } | undefined {
  const file = from.endsWith('.json') ? from : join(from, name);
  let doc: any, problem: string | undefined;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); if (option === '--services' && doc?.command === 'e2e' && doc.result) doc = doc.result; problem = problemOf(doc); } catch (e) { problem = (e as Error).message; }
  if (problem) { report.error(`${option} ${from}: ${problem}`, 'cli', 'cli.option'); return; }
  return { doc, file };
}
async function main() {
  const opts: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) opts[args[i]] = args[i + 1];
  if (!opts['--matrix'] && !opts['--services'] || Object.keys(opts).length * 2 !== args.length || Object.entries(opts).some(([k, v]) => !['--matrix', '--services', '--report-dir'].includes(k) || !v || v.startsWith('-')))
    return report.error(USAGE, 'cli', 'cli.option');
  const m = opts['--matrix'] ? read('--matrix', opts['--matrix'], 'matrix.json', matrixProblem) : undefined, s = opts['--services'] ? read('--services', opts['--services'], 'services.json', exchangeProblem) : undefined;
  if (report.summary.errors) return;
  const home = dirname((m ?? s)!.file), dir = opts['--report-dir'] ?? join(home, 'book');
  // out/ сверяется при verify: книга с прогонами туда не пишется
  if (!relative(resolve('out'), resolve(dir)).startsWith('..')) return report.error(`--report-dir ${dir}: в out/ — только то, что зависит от модели; укажите другой каталог`, 'cli', 'cli.option');
  const ir = loadIR('out/model.ir.json'), profile = loadProfile(), files = loadScenarioSet(report, [], ir), rel = profile.storage?.kind === 'postgres' ? buildRel(ir, profile) : undefined;
  if (report.summary.errors) return;
  if (s && !existsSync('out/processes.md')) return report.error('--services: у проекта нет событий — страницы процессов нет', 'cli', 'cli.option');
  const outdated: string[] = [];
  let execution: Attached['execution'], pages: Attached['pages'];
  if (m) {
    const matrix: Matrix = m.doc, c = matrix.candidate;
    const { stale, unsure } = mismatch({ model: c.model, scenariosHash: c.scenarios, tools: c.tools, run: { code: c.code } } as RunReport, candidateOf(ir, files.map(f => f.path)));
    if (unsure) report.log(`⚠ ${unsure}`);
    const page = join(home, 'e2e.html'), to = relative(resolve(dir), resolve(existsSync(page) ? page : m.file)).split(sep).map(encodeURIComponent).join('/').replaceAll('%2E%2E', '..');
    execution = { marks: executionOf(matrix, rel ? writtenColumns(rel) : new Map(), to, stale), page: to };
    // прежняя матрица текущую версию не подтверждает — как в e2e --merge, когда устарели все отчёты
    if (stale) outdated.push(`матрица прежняя: ${stale}. Книга записана без отметок; повторите прогоны и e2e --merge`);
  }
  if (s) {
    const x: ExchangeReport = s.doc, me = mine(x, { model: fingerprint(ir, profile as any), source: (profile as any).events?.source ?? (profile as any).project.name });
    const view: ExchangeView = 'stale' in me ? { head: `**Прогон обмена не показан:** ${me.stale}.`, receivers: () => [], senders: () => [] } : exchangeView(x, me);
    pages = { 'processes.md': `${processesMarkdown(ir, profile, projectProcesses(ir, profile), rel, view)}\n` };
    if ('stale' in me) outdated.push(`отчёт обмена прежний: ${me.stale}. Книга записана без доставок; повторите e2e --services`);
  }
  attach({ dir, ...(execution ? { execution } : {}), ...(pages ? { pages } : {}) });
  await import('./html-book.ts');
  for (const message of outdated) report.add({ code: 'e2e.snapshot', source: 'e2e', severity: 'error', message }, `✖ ${message}`);
}
await main();
report.finish();

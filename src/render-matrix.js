// specscript render [--matrix <каталог>] [--services <отчёт>] [--cost <отчёт>] [--report-dir <каталог>] — книга с исполнением: отметки прогонов e2e на схемах
// статусов и таблиц, доставка между сервисами на странице процессов, запросы SQL у команд. Пишется отдельной копией (по умолчанию — book/ рядом с матрицей): out/ от прогонов не зависит.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { loadScenarioSet } from './check.js';
import { reportFor } from './diagnostics.js';
import { candidateOf } from './e2e-candidate.js';
import { mismatch,                } from './e2e-verdict.js';
import { fieldColumns } from './impact-effects.js';
import { loadIR } from './lib.js';
import { matrixProblem,             } from './matrix.js';
import { fingerprint } from './generation.js';
import { projectProcesses } from './event-process.js';
import { attach,               } from './reading/attached.js';
import { inputsOf } from './cost-baseline.js';
import { readCosts, sqlHtml,              } from './reading/op-sql.js';
import { exchangeProblem, exchangeView, mine,                                        } from './reading/exchange.js';
import { processesMarkdown } from './reading/processes.js';
import { executionOf } from './reading/execution.js';
import { buildRel, loadProfile,          } from './rel.js';

const report = reportFor('render', false), args = process.argv.slice(2);
// колонки, которые пишет сам агрегат: ссылка гостя на хозяина (hostedIn.by) — ключ чужой строки, гость его не меняет
function writtenColumns(rel     )                        {
  const columns = fieldColumns(rel);
  for (const t of rel.tables) if (t.hosted) columns.delete(`${t.aggregate}.${t.hosted.by}`);
  return columns;
}
const USAGE = 'specscript render [--matrix <каталог матрицы>] [--services <отчёт обмена>] [--cost <отчёт explain>] [--report-dir <каталог>]';
/** Отчёт по адресу: сам файл или каталог с ним. */
function read(option        , from        , name        , problemOf                                )                                         {
  const file = from.endsWith('.json') ? from : join(from, name);
  let doc     , problem                    ;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); if (option === '--services' && doc?.command === 'e2e' && doc.result) doc = doc.result; problem = problemOf(doc); } catch (e) { problem = (e         ).message; }
  if (problem) { report.error(`${option} ${from}: ${problem}`, 'cli', 'cli.option'); return; }
  return { doc, file };
}
async function main() {
  const opts                         = {};
  for (let i = 0; i < args.length; i += 2) opts[args[i]] = args[i + 1];
  if (!opts['--matrix'] && !opts['--services'] && !opts['--cost'] || Object.keys(opts).length * 2 !== args.length || Object.entries(opts).some(([k, v]) => !['--matrix', '--services', '--cost', '--report-dir'].includes(k) || !v || v.startsWith('-')))
    return report.error(USAGE, 'cli', 'cli.option');
  const m = opts['--matrix'] ? read('--matrix', opts['--matrix'], 'matrix.json', matrixProblem) : undefined, s = opts['--services'] ? read('--services', opts['--services'], 'services.json', exchangeProblem) : undefined;
  let costs            = [];
  if (opts['--cost']) try { costs = readCosts(opts['--cost']); } catch (e) { report.error(`--cost ${opts['--cost']}: ${(e         ).message}`, 'cli', 'cli.option'); }
  if (report.summary.errors) return;
  const home = dirname((m ?? s ?? costs[0]).file), dir = opts['--report-dir'] ?? join(home, 'book');
  // out/ сверяется при verify: книга с прогонами туда не пишется
  if (!relative(resolve('out'), resolve(dir)).startsWith('..')) return report.error(`--report-dir ${dir}: в out/ — только то, что зависит от модели; укажите другой каталог`, 'cli', 'cli.option');
  const ir = loadIR('out/model.ir.json'), profile = loadProfile(), files = loadScenarioSet(report, [], ir), rel = profile.storage?.kind === 'postgres' ? buildRel(ir, profile) : undefined;
  if (report.summary.errors) return;
  if (s && !existsSync('out/processes.md')) return report.error('--services: у проекта нет событий — страницы процессов нет', 'cli', 'cli.option');
  const outdated           = [];
  let execution                       , pages                   ;
  if (m) {
    const matrix         = m.doc, c = matrix.candidate;
    const { stale, unsure } = mismatch({ model: c.model, scenariosHash: c.scenarios, tools: c.tools, run: { code: c.code } }             , candidateOf(ir, files.map(f => f.path)));
    if (unsure) report.log(`⚠ ${unsure}`);
    const page = join(home, 'e2e.html'), to = relative(resolve(dir), resolve(existsSync(page) ? page : m.file)).split(sep).map(encodeURIComponent).join('/').replaceAll('%2E%2E', '..');
    execution = { marks: executionOf(matrix, rel ? writtenColumns(rel) : new Map(), to, stale), page: to };
    // прежняя матрица текущую версию не подтверждает — как в e2e --merge, когда устарели все отчёты
    if (stale) outdated.push(`матрица прежняя: ${stale}. Книга записана без отметок; повторите прогоны и e2e --merge`);
  }
  if (s) {
    const x                 = s.doc, me = mine(x, { model: fingerprint(ir, profile       ), source: (profile       ).events?.source ?? (profile       ).project.name });
    const view               = 'stale' in me ? { head: `**Прогон обмена не показан:** ${me.stale}.`, receivers: () => [], senders: () => [] } : exchangeView(x, me);
    pages = { 'processes.md': `${processesMarkdown(ir, profile, projectProcesses(ir, profile), rel, view)}\n` };
    if ('stale' in me) outdated.push(`отчёт обмена прежний: ${me.stale}. Книга записана без доставок; повторите e2e --services`);
  }
  const shown = new Map                (), model = costs.length ? fingerprint(ir, profile       ) : '';
  for (const c of costs) {
    const [a, n] = c.command.split('.'), known = !!ir.aggregates[a]?.commands[n];
    const old = !known ? 'такой команды в модели нет' : !c.cost.run.model ? 'отчёт снят до 1.89.0, модель в нём не названа' : c.cost.run.model !== model ? 'модель или профиль с тех пор изменились' : c.cost.inputs !== inputsOf(ir, files, c.cost.scenario, c.command) ? 'данные сценария с тех пор изменились' : undefined;
    if (known) shown.set(c.command, (shown.get(c.command) ?? '') + sqlHtml(c, old));
    if (old) outdated.push(`замер ${c.command}, ${c.cost.scenario} прежний: ${old}. Повторите explain --scenario`);
  }
  attach({ dir, ...(shown.size ? { costs: shown } : {}), ...(execution ? { execution } : {}), ...(pages ? { pages } : {}) });
  await import('./html-book.js');
  for (const message of outdated) report.add({ code: 'e2e.snapshot', source: 'e2e', severity: 'error', message }, `✖ ${message}`);
}
await main();
report.finish();

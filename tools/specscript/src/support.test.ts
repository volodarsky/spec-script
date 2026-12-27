// node --test: матрица поддержки (D1 плана 1.63) — docs/support.md сходится с прогоном, дефект инструмента меняет свою ячейку.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { CORPUS } from './support/corpus.ts';
import { missing } from './support/guarantees.ts';
import { rowOf, table, TOOL_LIST, type Reports } from './support/matrix.ts';
import { supportRows } from './support/run.ts';

const root = mkdtempSync(join(tmpdir(), 'specscript-support-'));
after(() => rmSync(root, { recursive: true, force: true }));
const DOC = new URL('../docs/support.md', import.meta.url);

test('каждая конструкция корпуса видна каждому инструменту; docs/support.md — итог этого прогона; потерянное событие меняет ячейку', async () => {
  const { rows, reports } = await supportRows(root, CORPUS);
  const defects = rows.flatMap(r => TOOL_LIST.filter(t => r.cells[t].status === 'defect').map(t => `${r.id}, ${t}: ${r.cells[t].note}`));
  assert.deepEqual(defects, []);
  // без Go или Postgres эти ячейки не запускались — остальные всё равно сверяются
  const doc = readFileSync(DOC, 'utf8'), got = rows.map(r => ({ ...r, cells: Object.fromEntries(TOOL_LIST.map(t => [t, r.cells[t].status === 'skipped' ? { status: 'ok' as const } : r.cells[t]])) as typeof r.cells }));
  assert.equal(table(got), doc, 'таблица устарела: node scripts/support.ts --write');
  if (process.env.SPEC_PG_URL) assert.ok(rows.every(r => r.cells.postgres.status === 'ok' && r.cells.go.status === 'ok'), 'с SPEC_PG_URL исполняется всё');

  // контроль: из ответа инструмента пропало то, что делает конструкция, — дефект именно в его ячейке
  const broken = (id: string, tool: 'routes' | 'impact' | 'plan' | 'go' | 'http' | 'explain' | 'book', edit: (r: any) => void) => {
    const c = CORPUS.find(x => x.id === id)!, copy: Reports = structuredClone({ ...reports.get(id) });
    edit(copy[tool]);
    const row = rowOf(c, copy), was = rows.find(r => r.id === id)!;
    assert.deepEqual(TOOL_LIST.filter(t => row.cells[t].status !== was.cells[t].status), [tool], `${id}, ${tool}`);
    assert.notEqual(table(got.map(r => (r.id === id ? { ...row, cells: { ...r.cells, [tool]: row.cells[tool] } } : r))), doc);
    return row.cells[tool].note!;
  };
  // так выглядел дефект до 1.65.0: у события создаваемой записи нет ни одной команды
  assert.match(broken('creates-each', 'routes', r => { r.result.processes[0].steps = []; }), /TaskAdded: пишут Case\.PlanTasks, названы никто/);
  assert.match(broken('invokes', 'routes', r => { r.result.processes[0].steps.push({ command: 'Task.Report', events: ['CaseNoted'] }); }), /названы Case\.Note, Task\.Report/);
  assert.match(broken('creates', 'impact', r => { r.op.result.operations[0].events = []; }), /нет событий TaskAdded/);
  assert.match(broken('invokes', 'impact', r => { r.op.result.operations[0].limits = []; }), /не названа вызванная Case\.Note/);
  assert.match(broken('creates-each', 'plan', r => { r.ops = r.ops.filter((x: string) => x !== 'publish'); }), /в плане нет: publish/);
  assert.match(broken('guard-first', 'book', r => { r.section = r.section.replace('раньше статуса', ''); }), /в разделе нет/);
  assert.match(broken('unique-by', 'explain', r => { r.result.operation.unique = []; }), /не сказано: TitleTaken/);
  assert.match(broken('unique-by', 'impact', r => { r.op.result.operations[0].errors = []; }), /не назван отказ TitleTaken/);
  assert.match(broken('hold', 'explain', r => { r.text = r.text.replace(', разделяемо', ''); }), /разделяемо/);   // пропала блокировка
  if (reports.get('hold')!.http) assert.match(broken('hold', 'http', r => { r.out = r.out.replace(/--- PASS: \S*start_closed/, '--- FAIL: start_closed'); }), /не исполнены: start\/closed/);   // искажён ответ
  if (reports.get('creates')!.go) assert.match(broken('creates', 'go', r => { r.out = r.out.replace(/--- PASS: \S*add_ok/, '--- SKIP: add_ok'); }), /не исполнены: add\/ok/);
});

test('у каждой гарантии доставки, миграций и одновременности есть свой тест', () => assert.deepEqual(missing(), []));

test('docs/defects.md: у каждой найденной ошибки есть тест, и он на месте', () => {
  const rows = readFileSync(new URL('../../../docs/defects.md', import.meta.url), 'utf8').split('\n').filter(l => /^\| (?!Вход)/.test(l)), odd: string[] = [];
  for (const l of rows) {
    const [, file, name] = /\| `([^`]+)` — «(.+)» \|$/.exec(l) ?? [];
    let text = ''; try { text = readFileSync(join(import.meta.dirname, '..', file ?? ''), 'utf8'); } catch { /* файла нет */ }
    if (!name || !text.replaceAll('\\\\', '').replaceAll('\\', '').includes(name)) odd.push(l);
  }
  assert.deepEqual([odd, rows.length > 20], [[], true]);
});

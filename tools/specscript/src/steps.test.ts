// node --test: шаги генерации идут одновременно, только если не трогают файлы друг друга.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { AFTER, GEN, RENDER, runSteps, type Start } from './steps.ts';

const TOOLS = resolve(import.meta.dirname, '..'), BIN = join(TOOLS, 'bin/specscript.ts');
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Порядок, который следует из AFTER, — со всеми промежуточными. */
function before(step: string, out = new Set<string>()): Set<string> { for (const x of AFTER[step] ?? []) if (!out.has(x)) { out.add(x); before(x, out); } return out; }

for (const project of ['examples/vetclinic', 'tools/lab']) test(`${project}: шаги, которые могут идти одновременно, не читают и не пишут файлы друг друга`, async () => {
  const root = mkdtempSync(join(tmpdir(), 'specscript-steps-')), dir = join(root, 'p'), log = join(root, 'access.jsonl');
  try {
    cpSync(resolve(TOOLS, '../..', project), dir, { recursive: true, filter: f => !/\/(node_modules|dist)$/.test(f) });
    mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
    symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
    const code = await new Promise(ok => spawn(process.execPath, [BIN, 'gen'], { cwd: dir, stdio: 'ignore', env: { ...process.env, NODE_OPTIONS: `--import ${join(TOOLS, 'src/testdata/file-access.mjs')}`, FILE_ACCESS: log } }).on('close', ok));
    assert.equal(code, 0);
    const all = readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l) as { step: string; reads: string[]; writes: string[] }), of = new Map(all.map(x => [x.step, x]));
    // файл внутри прочитанного или удалённого каталога — тоже этот каталог; сами out и go читают многие: их состав никто не меняет
    const meet = (a: string[], b: string[]) => a.filter(x => b.some(y => x === y || !['.', 'go', 'out'].includes(y) && x.startsWith(`${y}/`) || !['.', 'go', 'out'].includes(x) && y.startsWith(`${x}/`)));
    let linked = 0;
    for (const [i, a] of GEN.entries()) for (const b of GEN.slice(i + 1)) {
      const x = of.get(a)!, y = of.get(b)!, shared = [...meet(x.writes, y.reads), ...meet(y.writes, x.reads), ...meet(x.writes, y.writes)];
      if (before(b).has(a)) linked += shared.length ? 1 : 0; else assert.deepEqual(shared, [], `${a} и ${b}: общие файлы, а порядок в AFTER не записан`);
    }
    assert.ok(linked >= 5, `связей по файлам найдено ${linked}: наблюдение не работает`);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('порядок: предшественники раньше, вывод — по списку, не больше jobs сразу', async () => {
  const began: string[] = [], ended: string[] = [], printed: string[] = []; let now = 0, most = 0;
  const start: Start = async s => { for (const x of AFTER[s] ?? []) if (GEN.includes(x)) assert.ok(ended.includes(x), `${s} раньше ${x}`); began.push(s); most = Math.max(most, ++now); await wait(s === 'emit-go.ts' ? 60 : 5); now--; ended.push(s); return { code: 0, out: [], err: [] }; };
  assert.equal(await runSteps(GEN, start, s => printed.push(s), 3), 0);
  assert.deepEqual(printed, GEN); assert.equal(most, 3); assert.ok(ended.indexOf('emit-go.ts') > 0);
  // по одному — ровно прежний порядок; render — часть списка: чужих предшественников не ждёт
  began.length = 0; await runSteps(GEN, start, () => {}, 1); assert.deepEqual(began, GEN);
  assert.equal(await runSteps(RENDER, async () => ({ code: 0, out: [], err: [] }), () => {}, 4), 0);
});

test('сбой шага: зависимые не начинаются, начатые заканчиваются, код — первого по списку', async () => {
  const began: string[] = [], printed: string[] = [];
  const start: Start = async s => { began.push(s); await wait(s === 'emit-http.ts' ? 5 : 20); return { code: s === 'emit-http.ts' ? 3 : s === 'emit-pg.ts' ? 2 : 0, out: [], err: [] }; };
  assert.equal(await runSteps(GEN, start, s => printed.push(s), 4), 2);
  assert.deepEqual(began, ['emit-go.ts', 'emit-pg.ts', 'emit-http.ts', 'emit-events.ts']);
  assert.deepEqual(printed, began);
});

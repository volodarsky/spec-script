// explore --concurrency (D3 плана 1.89): две команды в заданном порядке запросов. node --test src/concurrency.test.ts
// Со стендом — нужны Go и SPEC_PG_URL (или Docker); у каждого прогона своя база.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Ajv } from 'ajv';
import { judge, nextId, pairsOf, statementText } from './concurrency.ts';
import type { Observed } from './concurrency-go.ts';
import { loadIR } from './lib.ts';
import { folderProject, HELD, RISKY } from './support/folder-project.ts';

const TOOLS = join(import.meta.dirname, '..'), BIN = join(TOOLS, 'bin/specscript.ts'), root = mkdtempSync(join(tmpdir(), 'specscript-race-'));
after(() => rmSync(root, { recursive: true, force: true }));
const seen = (x: Partial<Observed>): Observed => ({ run: 0, first: 0, pause: -1, executed: true, blocked: false, errors: ['', ''], retried: [0, 0], statements: [['begin', 'SELECT 1', 'UPDATE a SET b = 1'], []], states: {}, created: [], events: [], notified: [], journal: [], ...x });

test('суд: законен итог любого из двух порядков; повтор после взаимной блокировки — не находка', () => {
  const a = seen({ errors: ['', 'Busy'], states: { A: { 1: 5 } } }), b = seen({ first: 1, errors: ['Busy', ''], states: { A: { 1: 7 } } }), at = (x: Partial<Observed>) => judge([a, b, seen({ pause: 2, ...x })]);
  assert.equal(at({ errors: ['Busy', ''], states: { A: { 1: 7 } }, retried: [1, 0], blocked: true }).found, undefined);
  assert.deepEqual([at({ errors: ['Busy', ''], states: { A: { 1: 7 } }, retried: [1, 0], blocked: true })].map(r => [r.schedules, r.blocked, r.retries]), [[1, 1, 1]]);
  const both = at({ errors: ['', ''], states: { A: { 1: 7 } } }).found!;
  assert.deepEqual([both.kind, both.before, both.schedule, both.outcome, both.serial], ['not-serial', 'UPDATE a', { first: 0, pause: 2 }, ['выполнена', 'выполнена'], [['выполнена', 'отказ Busy'], ['отказ Busy', 'выполнена']]]);
  assert.equal(at({ errors: ['', 'Busy'], states: { A: { 1: 5 } }, journal: [{ command: 'X', outcome: 'ok' }, { command: 'X', outcome: 'ok' }] }).found?.path.split('[')[0], 'journal');
  // исходы как по очереди, а запись другая — тоже находка, отличие — от порядка с теми же исходами
  assert.deepEqual([at({ errors: ['Busy', ''], states: { A: { 1: 6 } } }).found].map(f => [f!.path, f!.expected, f!.actual]), [['states.A.1', 7, 6]]);
  assert.equal(at({ errors: ['', '!conn closed'], states: {} }).found!.kind, 'failure');
  // порядок событий зависит от того, кто раньше закрепил; неисполненное и не дождавшееся расписание итогом не считается
  const e = [{ name: 'X' }, { name: 'Y' }], ev = seen({ events: e });
  assert.equal(judge([ev, ev, seen({ pause: 2, events: [...e].reverse() })]).found, undefined);
  assert.deepEqual([at({ executed: false, errors: ['', ''] }).schedules, at({ timeout: 'вторая команда: timeout' }).late], [0, 'вторая команда: timeout']);
});

test('номера по шаблону — по происхождению; два одинаковых номера остаются находкой', () => {
  const made = (by: number, number: string) => ({ by, type: 'Visit', id: String(by), state: { fields: { number } } }), numbers = { Visit: ['number'] };
  const run = (no: string[], x: Partial<Observed> = {}) => seen({ created: no.map((n, i) => made(i, n)), notified: no.map(n => ({ text: `Приём ${n}` })), ...x });
  const serial = [run(['П-1', 'П-2']), run(['П-2', 'П-1'], { first: 1 })];
  assert.equal(judge([...serial, run(['П-7', 'П-3'], { pause: 2 })], numbers).found, undefined);
  assert.equal(judge([...serial, run(['П-3', 'П-3'], { pause: 2 })], numbers).found?.kind, 'not-serial');
});

test('id второй записи и запрос коротко', () => {
  assert.deepEqual([nextId('9'), nextId('9007199254740993'), nextId('00000000-0000-7000-8000-000000000001'), nextId('d-1')], ['16', '9007199254741000', '00000000-0000-7000-8000-000000000078', 'd-1-2']);
  assert.deepEqual(['SELECT a FROM docs WHERE id = $1 FOR KEY SHARE', 'UPDATE docs SET a = 1', 'INSERT INTO journal (a) VALUES (1)', 'begin'].map(statementText), ['SELECT docs FOR KEY SHARE', 'UPDATE docs', 'INSERT journal', 'BEGIN']);
});

const pg = (suffix: string, ...a: string[]) => spawnSync(join(TOOLS, 'scripts/pg.sh'), a, { cwd: TOOLS, encoding: 'utf8', env: { ...process.env, SPEC_PG_SUFFIX: suffix } });
const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL ? 'нет SPEC_PG_URL' : false;
const spec = (cwd: string, url: string, ...args: string[]): Promise<{ code: number; out: string }> => new Promise(done => {
  const p = spawn(process.execPath, [BIN, ...args], { cwd, env: { ...process.env, SPEC_PG_URL: url } }); let out = '';
  for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', x => { out += x; });
  p.on('close', code => done({ code: code ?? 1, out }));
});

test('публикация в закрываемую папку: находка, три повтора в разных базах, с @hold то же расписание её не даёт', { skip, timeout: 300_000 }, async () => {
  const names = ['_race1', '_race2', '_race3', '_race4'], urls = names.map(n => { const r = pg(n); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); }), file = join(root, 'found.json');
  try {
    const dirs = await Promise.all([['risky', RISKY], ['held', HELD]].map(async ([n, publish], i) => {
      const dir = folderProject(root, n, publish), gen = await spec(dir, urls[i], 'gen'); assert.equal(gen.code, 0, gen.out);
      const tidy = spawnSync('go', ['mod', 'tidy'], { cwd: join(dir, 'go'), encoding: 'utf8' }); assert.equal(tidy.status, 0, tidy.stderr);
      return dir;
    })), [risky, held] = dirs;
    assert.deepEqual([risky, held].map(d => pairsOf(loadIR(join(d, 'out/model.ir.json'))).map(p => p.commands)), [[['Doc.Publish', 'Folder.Close']], []]);
    const first: { code: number; out: string } = await spec(risky, urls[0], 'explore', '--concurrency', '--save', file, '--json'), r: any = JSON.parse(first.out);
    assert.equal(first.code, 1, first.out);
    const validate = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')) as object);
    assert.ok(validate(r as any), JSON.stringify(validate.errors));
    const [f] = r.result.conflicts;
    assert.deepEqual([r.result.conflicts.length, f.outcome, f.serial, f.before], [1, ['выполнена', 'выполнена'], [['выполнена', 'отказ HasLive'], ['отказ FolderClosed', 'выполнена']], 'UPDATE docs']);
    const again = await Promise.all(urls.slice(0, 3).map(u => spec(risky, u, 'explore', '--concurrency', '--replay', file, '--json')));
    for (const a of again) { const x = JSON.parse(a.out).result; assert.deepEqual([a.code, x.reproduced, x.conflicts[0].schedule, x.conflicts[0].outcome], [1, true, f.schedule, f.outcome]); }
    const [fixed, named] = [await spec(held, urls[3], 'explore', '--concurrency', '--replay', file, '--json'), await spec(held, urls[3], 'explore', '--concurrency', '--pair', 'Doc.Publish,Folder.Close', '--json')].map(x => ({ ...x, r: JSON.parse(x.out).result }));
    assert.deepEqual([fixed.code, fixed.r.reproduced, fixed.r.tried > 5], [0, false, true], fixed.out);
    assert.deepEqual([named.code, named.r.pairs[0].status, named.r.pairs[0].blocked > 0], [0, 'clean', true], named.out);
    const wrong = await Promise.all([['--pair', 'Doc.Publish,Folder.Lost'], ['--go'], ['--replay', join(TOOLS, 'package.json')]].map(a => spec(held, urls[3], 'explore', '--concurrency', ...a, '--json')));
    assert.deepEqual(wrong.map(w => JSON.parse(w.out).diagnostics[0].code), ['cli.option', 'cli.option', 'explore.replay']);
  } finally { for (const n of names) pg(n, 'drop', TOOLS); }
});

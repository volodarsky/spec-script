import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCommand } from './command-ir.ts';
import { mapExprs } from './rules.ts';
import { loadIR } from './lib.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('загрузчик переводит старую запись в план, но отвергает повреждённый или неизвестный формат', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ir-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'model.ir.json');
  const Copy = { actors: ['Clerk'], from: ['Open'], params: {}, creates: { aggregate: 'Task', status: 'Open' } };
  const aggregates = { Task: { commands: { Copy } } };
  writeFileSync(file, JSON.stringify({ aggregates }));
  assert.deepEqual(loadIR(file).aggregates.Task.commands.Copy.branches[0].creates, [Copy.creates]);
  writeFileSync(file, JSON.stringify({ irVersion: 1, aggregates }));
  assert.throws(() => loadIR(file), /Task\.Copy: неверный план команды/);
  writeFileSync(file, JSON.stringify({ irVersion: 99, aggregates }));
  assert.throws(() => loadIR(file), /версия IR: 99/);
});

test('порядок общих и локальных эффектов, переопределение поля и независимость веток', () => {
  const common = { aggregate: 'Task', status: 'Open', set: { title: 'input.title' } };
  const each = { relation: 'tasks', command: 'Close' };
  const command = normalizeCommand({
    actors: ['Clerk'], from: ['Open'], params: {},
    creates: common, emits: ['Saved'], set: { done: 'false', title: 'input.title' },
    branches: [
      { when: 'input.done', creates: { aggregate: 'Log', status: 'New' }, invokesEach: each,
        set: { done: 'true' }, emits: ['Done', 'Saved'] },
      { emits: ['Deferred'] },
    ],
  });
  const [yes, no] = command.branches;
  assert.deepEqual(yes.creates.map(c => c.aggregate), ['Task', 'Log']);
  assert.deepEqual(no.creates, [common]);
  assert.deepEqual(yes.emits, ['Saved', 'Done']);
  assert.deepEqual(no.emits, ['Saved', 'Deferred']);
  assert.deepEqual(yes.set, { title: 'input.title', done: 'true' });
  assert.equal(no.set?.done, 'false');
  assert.deepEqual(yes.invokesEach, [each]);
  mapExprs({ commands: { Save: command } }, e => `(${e})`);
  assert.equal(yes.creates[0].set?.title, '(input.title)');
  assert.equal(no.creates[0].set?.title, '(input.title)');
  assert.equal(common.set.title, 'input.title');
});

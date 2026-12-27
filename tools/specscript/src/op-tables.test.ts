// «Транзакция и таблицы» у команды (D3 плана 1.82): блокировки, чтения и таблицы вместе с вызванными командами. node --test src/op-tables.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { allCommands } from './effects.ts';
import { loadIR } from './lib.ts';
import { opAnchor } from './reading/op-tables.ts';

for (const project of ['examples/vetclinic', 'tools/lab']) test(`${project}: раздел у каждой команды, адреса — без повторов, ссылки — на свои колонки`, () => {
  const dir = join(import.meta.dirname, '../../..', project), md = readFileSync(join(dir, 'out/model.md'), 'utf8'), schema = readFileSync(join(dir, 'out/html/schema.html'), 'utf8'), ids = new Set([...schema.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
  const own = [...md.matchAll(/id="(op-tables-[^"]+)"/g)].map(m => m[1]), all = allCommands(loadIR(join(dir, 'out/model.ir.json'))).map(opAnchor);
  assert.deepEqual([own.length, new Set(own).size, own.filter(x => !all.includes(x))], [own.length, own.length, []]);
  assert.ok(own.length >= all.length * 0.9, `${own.length} из ${all.length}`);
  const blocks = md.split(/<details class="check-examples op-tables"/).slice(1).map(b => b.split('<details class="check-examples">')[0]);
  assert.deepEqual(blocks.flatMap(b => [...b.matchAll(/"(erc-[^"]+)"/g)].map(m => m[1])).filter(x => !ids.has(x)), []);
});

test('приём: порядок блокировок, вызванная команда, чтения без блокировки, уникальность', () => {
  const md = readFileSync(join(import.meta.dirname, '../../../examples/vetclinic/out/model.md'), 'utf8'), block = md.split(`id="${opAnchor('Visit.Complete')}"`)[1].split('class="check-examples"')[0];
  assert.match(block, /Запирает до конца, по порядку:\*\* Приём → Запись на приём/);
  assert.match(block, /<code>appointment<\/code> — запирает, пишет/);
  assert.match(block, /<code>invoice<\/code> — создаёт запись/);
  assert.match(block, /<code>dict_service<\/code> — читает без блокировки/);
  assert.match(block, /иначе `InvoiceNumberTaken`/);
});

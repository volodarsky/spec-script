import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadScenarios } from './lib.ts';

const load = (yaml: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-scenarios-'));
  try {
    const path = join(dir, 'x.scenarios.yaml');
    writeFileSync(path, `title: Проверка\nsections: { s: { title: Раздел } }\nscenarios:\n${yaml}`);
    return loadScenarios(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('сценарий с when без given: пустое исходное состояние, загрузка не падает', () => {
  const doc = load('  - id: book/register\n    section: s\n    title: Регистрация\n    when: { CreateBook: { title: Тихий Дон }, by: Librarian }\n    then: { created: { Book: { id: book-new } } }\n');
  assert.equal(doc.scenarios.length, 1);
  assert.deepEqual(doc.scenarios[0].given, {});
  assert.ok(doc.scenarios[0].when);
});

test('given.rules остаётся при сценарии с when', () => {
  const doc = load('  - id: book/lend\n    section: s\n    title: Выдача\n    given: { rules: { inStock: false } }\n    when: { LendBook: {}, by: Librarian }\n    then: { error: NoCopy }\n');
  const first = doc.scenarios[0];
  assert.deepEqual(first.when && first.rules, { inStock: false });
});

test('when и query вместе — ошибка с id сценария', () => {
  assert.throws(() => load('  - id: book/both\n    section: s\n    title: Два\n    when: { LendBook: {}, by: Librarian }\n    query: { Books: {} }\n    then: {}\n'), /book\/both/);
});

const scenario = (op: string, then: string) => load(`  - id: book/test
    title: Книги
    section: s
    ${op}
    then: ${then}
`);
const lend = 'when: { LendBook: {}, by: Librarian }';
const books = 'query: { Books: {}, by: Librarian }';
const read = 'read: { Book: b1, by: Librarian }';

test('запрещены ожидания, которые раньше исчезали при выборе then.error', () => {
  for (const [op, extra] of [[lend, 'Book: { status: Lent }'], [lend, 'events: [BookLent]'],
    [lend, 'created: {}'], [books, 'ids: []'], [read, 'Book: {}']])
    assert.throws(() => scenario(op, `{ error: ActorNotAllowed, ${extra} }`),
      /x\.scenarios\.yaml:8: book\/test: then\..*then\.error несовместим/);
});

test('в запросе только один вид результата; more относится только к ids', () => {
  assert.throws(() => scenario(books, '{ count: 0, ids: [b1] }'), /ровно одно/);
  assert.throws(() => scenario(books, '{ items: [], more: false }'), /then\.more/);
  assert.throws(() => scenario(books, '{ ids: b1 }'), /then\.ids/);
  assert.deepEqual(scenario(books, '{ ids: [], more: false }').scenarios[0].then, { ids: [], more: false });
});

test('опечатки, неверный агрегат чтения и некорректные типы дают диагностику до генерации', () => {
  assert.throws(() => scenario(lend, '{ evnets: [Lent] }'), /then\.evnets/);
  assert.throws(() => scenario(lend, '{ created: { Book: {}, book: {} } }'), /then\.created\.book/);
  assert.throws(() => scenario(lend, '{ events: BookLent }'), /then\.events/);
  assert.throws(() => scenario(read, '{ Author: {} }'), /then\.Author/);
  assert.throws(() => scenario('when: { LendBook: {}, by: Librarian, ass: 3 }', '{}'), /when\.ass/);
  assert.throws(() => scenario(lend, '{ Book: { amount: 9007199254740993 } }'), /:8:.*9007199254740993/);
});

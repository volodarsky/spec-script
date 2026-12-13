import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadScenarios } from './lib.ts';
import { parseScenarioYaml } from './scenario-yaml.ts';
import { InputError } from './diagnostics.ts';
import type { SourcePoint } from './command-ir.ts';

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

const table = `  - section: s
    given: { use: library }
    query: { Books: { archived: { $: flag } }, by: Librarian }
    then: { ids: { $: found } }
    examples:
      - { id: books/live, title: Выданы, flag: false, found: [book_1] }
      - { id: books/old, title: Архив, flag: true, found: [] }
fixtures:
  library:
    Book: [{ id: book_1, price: 60.00 }]
`;

test('примеры query и read: строки независимы, типы и id не зависят от позиции', () => {
  const doc = load(table);
  const [live, old] = doc.scenarios;
  assert.deepEqual(live.query?.args, { archived: false });
  assert.deepEqual(old.then, { ids: [] });
  assert.deepEqual(live.given.Book, [{ id: 'book_1', price: '60.00' }]);
  assert.notEqual(live.given.Book[0], old.given.Book[0]);
  assert.deepEqual(doc.rawScenarios?.[0], { section: 's', id: 'books/live', title: 'Выданы',
    given: { Book: [{ id: 'book_1', price: '60.00' }] },
    query: { Books: { archived: false }, by: 'Librarian' }, then: { ids: ['book_1'] } });
  const reversed = table.replace(/(      - .*\n)(      - .*\n)/, '$2$1');
  assert.deepEqual(load(reversed).scenarios, [old, live]);
  const read = load(`  - section: s
    read: { Book: { $: key }, by: Librarian }
    then: { Book: { id: { $: key }, metadata: { $: data } } }
    examples:
      - { id: book/r, title: Чтение, key: 12, data: { $: literal, other: null } }
`);
  assert.equal(read.scenarios[0].read?.id, '12');
  assert.deepEqual(read.scenarios[0].then, { fields: { id: 12, metadata: { $: 'literal', other: null } } });
});

test('координаты в раскрытой таблице указывают на id строки, ячейку или исходное общее поле', () => {
  const points: SourcePoint[] = [];
  const file = 'books.scenarios.yaml', text = `scenarios:\n${table}`;
  parseScenarioYaml(text, file, points);
  assert.deepEqual(points.map(p => p.line), [7, 8]);
  for (const [bad, field, line, scenario] of [
    [text.replace('found: []', 'found: false'), 'then.ids', 8, 'books/old'],
    [text.replace('flag: true, ', ''), 'examples.flag', 8, 'books/old'],
    [text.replace('by: Librarian', 'by: false'), 'query.by', 4, 'books/live'],
    [text.replace('books/old', 'books/live'), 'id', 8, 'books/live'],
  ] as const) {
    assert.throws(() => parseScenarioYaml(bad, file), (e: unknown) => {
      assert.ok(e instanceof InputError);
      assert.equal(e.diagnostic.scenario, scenario);
      assert.equal(e.diagnostic.field, field);
      assert.equal(e.diagnostic.location?.line, line);
      return true;
    });
  }
});

test('таблица не теряет столбцы и не перезаписывает данные набора', () => {
  for (const [bad, message] of [
    [table.replace('use: library', 'use: missing'), /нет набора/],
    [table.replace('use: library', 'use: library, Book: {}'), /уже задано/],
    [table.replace('flag: false', 'typo: false, flag: false'), /не используется/],
    [table.replace('$: flag', '$: flag, or: true'), /подстановка/],
    [table.replace('id: books/live, ', ''), /нет id/],
    [table.replace('title: Архив, ', ''), /нет названия/],
    [table.replace(/examples:[^]*fixtures:/, 'examples: []\nfixtures:'), /непустой список/],
    [table.replace('books/old', 'books-live'), /якорь sc-books-live/],
    [table.replace('books/old', 'books--live'), /имя теста TestScenario_books_live/],
  ] as const) assert.throws(() => load(bad), message);
});

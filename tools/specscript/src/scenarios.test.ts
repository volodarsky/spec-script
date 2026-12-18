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

// F01, M1: многошаговая запись — разбор, время шагов, ошибки формы с путём шага
const FLOW = `  - id: inv/flow
    section: s
    title: Оплата по частям
    given: { Invoice: { status: Issued }, rules: { insured: true } }
    steps:
      - title: Часть картой
        when: { Pay: { method: Card, amount: 100000 }, by: Receptionist, as: "1003", at: 2026-11-10T10:45:00+03:00 }
        then: { Invoice: { status: PartiallyPaid }, events: [PaymentReceived] }
      - when: { Pay: { method: Cash, amount: 999999 }, by: Receptionist, as: "1003" }
        then: { error: Overpayment }
      - when: { Pay: { method: Cash, amount: 130000 }, by: Receptionist, at: 2026-11-10T10:50:00+03:00 }
        then: { Invoice: { status: Paid } }
      - read: { Invoice: invoice_1, by: Receptionist }
        then: { Invoice: { status: Paid } }
  - id: inv/one
    section: s
    title: Обычный
    when: { Pay: { method: Card, amount: 1 }, by: Receptionist }
    then: { Invoice: { status: PartiallyPaid } }
`;

test('многошаговый сценарий (F01): шаги разобраны, время без at — от прошлого шага; одиночные — прежние, с прежними координатами', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-scenarios-'));
  try {
    const path = join(dir, 'x.scenarios.yaml');
    writeFileSync(path, `title: Проверка\nsections: { s: { title: Раздел } }\nscenarios:\n${FLOW}`);
    const points: SourcePoint[] = [];
    const doc = loadScenarios(path, points);
    assert.deepEqual(doc.scenarios.map(s => s.id), ['inv/one']);
    assert.deepEqual(points.map(p => p.line), [18]);
    assert.deepEqual(doc.flowPoints?.map(p => p.line), [4]);
    const [f] = doc.flows!;
    assert.equal(f.index, 0);
    assert.deepEqual(f.rules, { insured: true });
    assert.deepEqual(f.given, { Invoice: [{ status: 'Issued' }] });
    assert.equal(f.steps.length, 4);
    assert.equal(f.steps[0].title, 'Часть картой');
    assert.deepEqual(f.steps.map(s => (s.when ?? s.query ?? s.read)?.at),
      ['2026-11-10T10:45:00+03:00', '2026-11-10T10:45:00+03:00', '2026-11-10T10:50:00+03:00', '2026-11-10T10:50:00+03:00']);
    assert.deepEqual(f.steps[1].then, { error: 'Overpayment' });
    assert.equal(f.steps[1].when?.as, '1003');
    assert.equal(f.steps[2].when?.as, undefined);
    assert.deepEqual(f.steps[3].read, { type: 'Invoice', id: 'invoice_1', actor: 'Receptionist', at: '2026-11-10T10:50:00+03:00' });
    assert.deepEqual(doc.rawScenarios?.map((s: any) => s.id), ['inv/one']);
    assert.deepEqual(doc.rawFlows?.map((s: any) => s.id), ['inv/flow']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('многошаговый сценарий (F01): ошибки формы — с путём шага и координатами', () => {
  const file = 'x.scenarios.yaml', text = `scenarios:\n${FLOW}`;
  for (const [bad, field, line, message] of [
    // время назад
    [text.replace('at: 2026-11-10T10:50:00+03:00 }', 'at: 2026-11-10T10:40:00+03:00 }'), 'steps.2.when.at', 12, /раньше времени шага 1/],
    // шаг без then
    [text.replace('        then: { error: Overpayment }\n', ''), 'steps.1.then', 10, /ожидался объект с результатом/],
    // два действия в шаге
    [text.replace('      - read: { Invoice: invoice_1, by: Receptionist }', '      - read: { Invoice: invoice_1, by: Receptionist }\n        query: { All: {}, by: Receptionist }'), 'steps.3', 14, /шаг 4: нужно одно из when/],
    // неизвестный ключ шага
    [text.replace('      - title: Часть картой', '      - title: Часть картой\n        given: {}'), 'steps.0.given', 8, /неизвестный ключ «given»/],
    // ожидание запроса в шаге — по виду операции шага
    [text.replace('then: { Invoice: { status: Paid } }\n  - id', 'then: { ids: [] }\n  - id'), 'steps.3.then.ids', 15, /неизвестный ключ «ids»/],
    // when рядом со steps
    [text.replace('    steps:', '    when: { Pay: {}, by: Receptionist }\n    steps:'), 'when', 6, /у шага: при steps/],
    // один шаг
    [text.replace(/      - when: \{ Pay: \{ method: Cash, amount: 999999[^]*?      - read: \{ Invoice: invoice_1, by: Receptionist \}\n        then: \{ Invoice: \{ status: Paid \} \}\n/, ''), 'steps', 7, /хотя бы из двух шагов/],
    // пустой title
    [text.replace('title: Часть картой', 'title: ""'), 'steps.0.title', 7, /нужна строка/],
  ] as const) {
    assert.throws(() => parseScenarioYaml(bad, file), (e: unknown) => {
      assert.ok(e instanceof InputError, String(e));
      assert.equal(e.diagnostic.scenario, 'inv/flow');
      assert.equal(e.diagnostic.field, field, e.message);
      assert.equal(e.diagnostic.location?.line, line, e.message);
      assert.match(e.message, message);
      return true;
    });
  }
  // given.rules — можно, если среди шагов есть команда; только запросы и чтения — нет
  const reads = text.replace(/        when: \{ Pay: \{ method: Card[^\n]*\n        then: [^\n]*\n/, '        read: { Invoice: invoice_1, by: Receptionist }\n        then: { Invoice: { status: Issued } }\n')
    .replace(/      - when: \{ Pay: \{ method: Cash, amount: 999999[^]*?then: \{ Invoice: \{ status: Paid \} \}\n      - read/, '      - read');
  assert.throws(() => parseScenarioYaml(reads, file), /неизвестный ключ «rules»/);
});

test('многошаговый сценарий (F01): подстановки examples — и в шагах', () => {
  const doc = load(`  - section: s
    given: { Invoice: { status: Issued } }
    steps:
      - when: { Pay: { method: { $: method }, amount: 100000 }, by: Receptionist }
        then: { Invoice: { status: PartiallyPaid } }
      - when: { Pay: { method: Cash, amount: { $: rest } }, by: Receptionist }
        then: { error: { $: error } }
    examples:
      - { id: inv/flow-card, title: Картой, method: Card, rest: 999999, error: Overpayment }
      - { id: inv/flow-cash, title: Наличными, method: Cash, rest: 0, error: AmountInvalid }
`);
  assert.deepEqual(doc.scenarios, []);
  assert.deepEqual(doc.flows!.map(f => [f.id, f.index, f.steps[0].when?.args.method, f.steps[1].when?.args.amount, f.steps[1].then]),
    [['inv/flow-card', 0, 'Card', 999999, { error: 'Overpayment' }], ['inv/flow-cash', 1, 'Cash', 0, { error: 'AmountInvalid' }]]);
});

// F02 (1.13): гарантии — then.unchanged и then.eventsInOrder
const GUARANTEES = `  - id: inv/g
    section: s
    title: Гарантии
    given: { Invoice: { status: Issued } }
    when: { Pay: { method: Card, amount: 1 }, by: Receptionist }
    then: { Invoice: { status: PartiallyPaid }, events: [PaymentReceived, InvoicePaid], eventsInOrder: true, unchanged: { Invoice: [total], Clinic: all, others: true } }
  - id: inv/g-error
    section: s
    title: Отказ
    when: { Pay: { method: Card, amount: 0 }, by: Receptionist }
    then: { error: AmountInvalid, unchanged: { Invoice: { invoice_1: all, invoice_2: [paid, payments] } } }
`;

test('гарантии (F02, M1): then.unchanged и eventsInOrder разобраны — запись по виду и по id, others; у отказа — unchanged', () => {
  const doc = load(GUARANTEES);
  const [g, e] = doc.scenarios as any[];
  assert.deepEqual(g.then.unchanged, { records: [{ type: 'Invoice', fields: ['total'] }, { type: 'Clinic', fields: 'all' }], others: true });
  assert.equal(g.then.eventsInOrder, true);
  assert.deepEqual(e.then, { error: 'AmountInvalid', unchanged: { records: [{ type: 'Invoice', id: 'invoice_1', fields: 'all' }, { type: 'Invoice', id: 'invoice_2', fields: ['paid', 'payments'] }] } });
  // без новых ключей — прежний вид (ключей unchanged и eventsInOrder нет)
  const plain = load(GUARANTEES.replace(', eventsInOrder: true, unchanged: { Invoice: [total], Clinic: all, others: true }', '')).scenarios[0] as any;
  assert.deepEqual(Object.keys(plain.then).sort(), ['created', 'events', 'states']);
  // в шаге и с подстановкой examples
  const flow = load(`  - section: s
    given: { Invoice: { status: Issued } }
    steps:
      - when: { Pay: { method: Card, amount: 1 }, by: Receptionist }
        then: { Invoice: { status: PartiallyPaid }, unchanged: { Invoice: [{ $: field }] } }
      - when: { Pay: { method: Cash, amount: 0 }, by: Receptionist }
        then: { error: AmountInvalid, unchanged: { others: true } }
    examples:
      - { id: inv/gf, title: Сумма, field: total }
`).flows![0];
  assert.deepEqual(flow.steps.map(s => (s.then as any).unchanged), [{ records: [{ type: 'Invoice', fields: ['total'] }] }, { records: [], others: true }]);
});

test('гарантии (F02, M1): ошибки формы — с путём, в одиночном сценарии и в шаге', () => {
  const file = 'x.scenarios.yaml', text = `scenarios:\n${GUARANTEES}`, steps = `scenarios:\n${FLOW}`;
  const g = (from: string, to: string) => text.replace(from, to);
  const U = 'unchanged: { Invoice: [total], Clinic: all, others: true }';
  for (const [bad, scenario, field, message] of [
    [g(U, 'unchanged: []'), 'inv/g', 'then.unchanged', /нужен объект \{ Вид: \[поля\] \| all/],
    [g(U, 'unchanged: {}'), 'inv/g', 'then.unchanged', /нужен объект/],
    [g(U, 'unchanged: { Invoice: [] }'), 'inv/g', 'then.unchanged.Invoice', /all или непустой список полей/],
    [g(U, 'unchanged: { Invoice: everything }'), 'inv/g', 'then.unchanged.Invoice', /all или непустой список полей/],
    [g(U, 'unchanged: { Invoice: [paid, paid] }'), 'inv/g', 'then.unchanged.Invoice', /поле «paid» указано дважды/],
    [g(U, 'unchanged: { Invoice: {} }'), 'inv/g', 'then.unchanged.Invoice', /нужны id записей/],
    [g(U, 'unchanged: { Invoice: { invoice_1: [] } }'), 'inv/g', 'then.unchanged.Invoice.invoice_1', /all или непустой список полей/],
    [g(U, 'unchanged: { others: false }'), 'inv/g', 'then.unchanged.others', /others: true/],
    [g(U, 'unchanged: { invoice: all }'), 'inv/g', 'then.unchanged.invoice', /неизвестный ключ «invoice»: вид записи/],
    [g('eventsInOrder: true', 'eventsInOrder: false'), 'inv/g', 'then.eventsInOrder', /eventsInOrder: true/],
    [g('events: [PaymentReceived, InvoicePaid]', 'events: [PaymentReceived]'), 'inv/g', 'then.eventsInOrder', /у двух и больше событий/],
    [g('error: AmountInvalid,', 'error: AmountInvalid, eventsInOrder: true,'), 'inv/g-error', 'then.eventsInOrder', /then\.error несовместим с «eventsInOrder»/],
    // в шаге — путь шага; у чтения и запроса гарантий нет
    [steps.replace('then: { error: Overpayment }', 'then: { error: Overpayment, unchanged: { others: 1 } }'), 'inv/flow', 'steps.1.then.unchanged.others', /others: true/],
    [steps.replace('then: { Invoice: { status: Paid } }\n  - id', 'then: { Invoice: { status: Paid }, unchanged: { others: true } }\n  - id'), 'inv/flow', 'steps.3.then.unchanged', /только у команды: запрос и чтение ничего не пишут/],
  ] as const) {
    assert.throws(() => parseScenarioYaml(bad, file), (e: unknown) => {
      assert.ok(e instanceof InputError, String(e));
      assert.equal(e.diagnostic.scenario, scenario, e.message);
      assert.equal(e.diagnostic.field, field, e.message);
      assert.match(e.message, message);
      return true;
    });
  }
});

// Место, повторы и ключи опций декораторов (src/decorator-rules.ts): что раньше молча терялось — ошибка на месте записи.
// node --test src/decorator-rules.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, NodeHost } from '@typespec/compiler';
import { buildIR } from './ir.ts';
import { RULES } from './decorator-rules.ts';

const TOOLS = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'specscript-decorators-'));
mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
after(() => rmSync(dir, { recursive: true, force: true }));

const OPEN = '@by(Actor.Clerk) @from(St.Draft) @to(St.Open) @emits(Opened) @forbidden(St.Open, Bad)';
const MODEL = `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk, Boss, System }
enum St { Draft, Open, Closed }
@error model Bad {}
@error model Bad2 {}
@event model Opened { docId: string }
@event model Other { docId: string }
@aggregate @initial(St.Draft) @terminal(St.Closed) @terminalError(Bad)
@sample(#{ id: "d-1", title: "t", size: 5 })
model Doc { id: string; title: string; size: int32; @status status: St; }
@commands(Doc) interface C {
  @by(Actor.Clerk) @factory @to(St.Draft) Create(title: string, size: int32): void;
  ${OPEN} OpenIt(n: int32): void;
  @by(Actor.Clerk, Actor.System) @from(St.Open) @to(St.Closed) CloseIt(): void;
}
@views(Doc) interface V { @by(Actor.Clerk) @filter("self.size > 0") Docs(): Doc[]; }
`;
let n = 0;
async function problems(...edits: [string, string][]) {
  const text = edits.reduce((s, [a, b]) => { assert.equal(s.split(a).length, 2, a); return s.replace(a, b); }, MODEL);
  const file = join(dir, `m${n++}.tsp`);
  writeFileSync(file, text);
  const program = await compile(NodeHost, file, { noEmit: true });
  return program.diagnostics.map(d => {
    const at = d.target as any, pos = at?.pos ?? at?.node?.pos;
    return { message: d.message, source: pos === undefined ? '' : text.slice(pos, at.end ?? at.node?.end).trim() };
  });
}
const one = async (message: RegExp, source: RegExp, ...edits: [string, string][]) => {
  const got = await problems(...edits);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.match(got[0].message, message);
  assert.match(got[0].source, source);
};
const onOpen = (dec: string): [string, string] => [OPEN, `${dec} ${OPEN}`];
const branch = (opts: string): [string, string] => ['@to(St.Open) @emits(Opened) @forbidden', `@branch(${opts}) @forbidden`];

test('исходная модель и таблица правил: ошибок нет, в таблице — каждый декоратор словаря', async () => {
  assert.deepEqual(await problems(), []);
  const names = ['specscript.tsp', 'storage.tsp'].flatMap(f => [...readFileSync(join(TOOLS, 'tsp', f), 'utf8').matchAll(/^extern dec (\w+)/gm)].map(m => m[1]));
  assert.deepEqual(Object.keys(RULES).sort(), [...new Set(names)].sort());
});

test('неизвестный ключ в опциях — ошибка, в том числе во вложенных creates и invokes', async () => {
  await one(/^Doc\.OpenIt: @branch — неизвестный ключ «wen» \(есть: name, when, to,/, /^wen/, branch('#{ to: St.Open, wen: "input.n > 0" }'));
  await one(/@branch, creates — неизвестный ключ «whn»/, /^whn/,
    branch('#{ to: St.Open, creates: #{ aggregate: "Doc", status: St.Draft, whn: "input.n > 0", set: #{ title: "self.title", size: "1" } } }'));
  await one(/@branch, invokes — неизвестный ключ «wen»/, /^wen/, ['OpenIt(n: int32)', 'OpenIt(@ref(Doc, "o") oId: string, n: int32)'],
    branch('#{ to: St.Open, invokes: #[#{ command: "o.CloseIt", wen: "input.n > 0" }] }'));
  await one(/args ветки действует только вместе с invokes строкой/, /^args/, branch('#{ to: St.Open, args: #{ n: "1" } }'));
  await one(/@creates — неизвестный ключ «wen»/, /^wen/, onOpen('@creates(Doc, St.Draft, #{ set: #{ title: "self.title", size: "1" }, wen: "true" })'));
  await one(/^Doc\.Create: @factory — неизвестный ключ «idd» \(есть: id\)/, /^idd/, ['@factory', '@factory(#{ idd: "input.title" })']);
  await one(/^Doc: @sample — нет поля «foo»/, /^foo/, ['size: 5 })', 'size: 5, foo: 1 })']);
  await one(/^Doc: @sampleFor — нет поля «foo»/, /^foo/, ['@sample(', '@sampleFor(St.Open, #{ foo: 1 }) @sample(']);
});

test('поле автора valueKind не отключает проверку соседних ключей', async () => {
  const got = await problems(branch('#{ to: St.Open, valueKind: "x", wen: "input.n > 0" }'));
  assert.deepEqual(got.map(g => g.source.split(':')[0]).sort(), ['valueKind', 'wen']);
  assert.equal((await problems(branch('#{ to: St.Open, creates: #{ aggregate: "Doc", status: St.Draft, valueKind: "EnumValue", whn: "true", set: #{ title: "self.title", size: "1" } } }'))).length, 2);
});

test('eachArgs и eachWhen: подсказка замены — у ветки при любом значении, в других местах — неизвестный ключ', async () => {
  await one(/^Doc\.OpenIt: eachArgs и eachWhen убраны/, /^eachWhen: false/, branch('#{ to: St.Open, eachWhen: false }'));
  await one(/@branch, creates — неизвестный ключ «eachWhen»/, /^eachWhen/,
    branch('#{ to: St.Open, creates: #{ aggregate: "Doc", status: St.Draft, eachWhen: "false", set: #{ title: "self.title", size: "1" } } }'));
  await one(/@factory — неизвестный ключ «eachArgs»/, /^eachArgs/, ['@factory', '@factory(#{ eachArgs: "x" })']);
});

test('образец проверяется вглубь: вложенная модель, список, перечисление; верный образец и const — без ошибок', async () => {
  const nested = (v: string): [string, string][] => [
    ['@aggregate @initial', 'enum Pay { Card, Cash }\nmodel Line { how: Pay; sum: int32; tags?: string[]; }\nmodel Box { lines: Line[]; }\n@aggregate @initial'],
    ['model Doc { id: string;', 'model Doc { id: string; first?: Line; lines?: Line[]; box?: Box; extra?: Record<unknown>;'], ['size: 5 })', `size: 5, ${v} })`]];
  await one(/^Doc: @sample — нет поля «first\.summ» \(есть: how, sum, tags\)/, /^summ/, ...nested('first: #{ how: Pay.Card, summ: 1 }'));
  await one(/нет поля «lines\[1\]\.summ»/, /^summ/, ...nested('lines: #[#{ how: Pay.Card, sum: 1 }, #{ how: Pay.Cash, summ: 1 }]'));
  await one(/нет поля «box\.lines\[0\]\.valueKind»/, /^valueKind/, ...nested('box: #{ lines: #[#{ valueKind: "x", how: Pay.Card, sum: 1 }] }'));
  await one(/^Doc\.lines\[0\]\.how: в образце «Draft» — не значение Pay/, /^how/, ...nested('lines: #[#{ how: St.Draft, sum: 1 }]'));
  const [types, field] = nested('');
  await one(/^Doc: @sampleFor — нет поля «lines\[0\]\.summ»/, /^summ/, types, field, ['@sample(', '@sampleFor(St.Open, #{ lines: #[#{ how: Pay.Card, summ: 1 }] }) @sample(']);
  // Record<unknown> — любые ключи; const — та же запись, вынесенная отдельно
  assert.deepEqual(await problems(...nested('lines: #[#{ how: Pay.Card, sum: 1, tags: #["a"] }], extra: #{ any: #{ thing: 1 } }')), []);
  await one(/@branch — неизвестный ключ «wen»/, /^wen/, ['@commands(Doc)', 'const Opts = #{ to: St.Open, wen: "true" };\n@commands(Doc)'], branch('Opts'));
});

test('краткие и полные формы вызовов принимаются; не объект в опциях — ошибка', async () => {
  const ref: [string, string] = ['OpenIt(n: int32)', 'OpenIt(@ref(Doc, "o") oId: string, @refs(Doc, "os") ids: string[], n: int32)'];
  for (const v of ['invokes: "o.CloseIt"', 'invokes: #[#{ command: "o.CloseIt", when: "input.n > 0", args: #{} }]', 'invokesEach: "os.CloseIt"',
    'invokesEach: #{ command: "os.CloseIt", when: "item.size > 0" }', 'invokesEach: #["os.CloseIt"]']) assert.deepEqual(await problems(ref, branch(`#{ to: St.Open, ${v} }`)), [], v);
  await one(/@factory — опции задаются объектом/, /^@factory/, ['@factory', '@factory("input.title")']);
});

test('повтор одиночного декоратора — ошибка на втором; накапливаемые — можно, но не с одним ключом', async () => {
  const last = (dec: string) => new RegExp(`^@${dec}`);
  await one(/^Doc\.OpenIt: @by — задано дважды.*одним списком/, /^@by\(Actor\.Clerk\)/, onOpen('@by(Actor.Boss)'));
  for (const d of ['@from(St.Open)', '@emits(Other)', '@to(St.Draft)']) await one(/задано дважды/, last(d.slice(1, d.indexOf('('))), onOpen(d));
  await one(/^Doc\.Docs: @filter — задано дважды.*через &&/, /self\.size > 0/, ['@filter("self.size > 0")', '@filter("self.size > 9") @filter("self.size > 0")']);
  await one(/^Doc: @readBy — задано дважды/, /Boss/, ['model Doc {', '@readBy(Actor.Clerk) @readBy(Actor.Boss) model Doc {']);
  await one(/@effect «size» — задано дважды/, /"2"/, onOpen('@effect("size", "1") @effect("size", "2")'));
  await one(/@forbidden для Open — задано дважды/, /Bad\)/, onOpen('@forbidden(St.Open, Bad2)'));
  await one(/^Doc\.OpenIt\.oId: @ref — задано дважды/, /"b"/, ['OpenIt(n: int32)', 'OpenIt(@ref(Doc, "a") @ref(Doc, "b") oId: string, n: int32)']);
  await one(/@invariant «a» — задано дважды/, /^@invariant\("a", "self.size > 1"/, ['model Doc {', '@invariant("a", "self.size > 0") @invariant("a", "self.size > 1", #{ database: true }) model Doc {']);
  await one(/^Doc: @invariant — неизвестный ключ «databse» \(есть: database\)/, /^databse/, ['model Doc {', '@invariant("a", "self.size > 0", #{ databse: true }) model Doc {']);
  await one(/^Doc: @invariant — database: true или false/, /^database/, ['model Doc {', '@invariant("a", "self.size > 0", #{ database: "yes" }) model Doc {']);
  assert.deepEqual(await problems(onOpen('@guard("input.n > 0", Bad) @guard("input.n > 1", Bad2) @effect("size", "1") @effect("title", "self.title")'),
    ['model Doc {', '@readGuard("self.size > 0") @readGuard("self.size > 1") model Doc {'],
    ['OpenIt(n: int32)', 'OpenIt(@atLeast(1, Bad) @atMost(9, Bad2) n: int32, @trim @lower s: string)']), []);
  // несколько @ref на поле события — связи с разными агрегатами
  assert.deepEqual(await problems(['@event model Opened { docId', '@event model Opened { @ref(Doc, "a") @ref(Doc, "b") docId']), []);
});

test('декоратор не на своём месте — ошибка, а не тишина', async () => {
  for (const d of ['@filter("self.size > 0")', '@project(#{ x: "1" })', '@orderBy("title")', '@page(5)', '@count', '@sortable("title")', '@groupBy("title")', '@totals(#{ n: "count()" })'])
    await one(/^Doc\.OpenIt: @\w+ — только у представления/, new RegExp(`^${d.slice(0, 5)}`), onOpen(d));
  await one(/^Doc\.Docs: @httpImpl — у представления нет/, /^@httpImpl/, ['@filter(', '@httpImpl @filter(']);
  for (const d of ['@unique(Bad)', '@number("A-{seq}")']) await one(/^Doc\.OpenIt\.n: @\w+ — только у поля агрегата/, /^@/, ['OpenIt(n', `OpenIt(${d} n`]);
  await one(/^Opened: @readGuard — только у агрегата/, /^@readGuard/, ['@event model Opened', '@readGuard("true") @event model Opened']);
  await one(/^Free: @by — только у команды или представления/, /^@by/, ['@commands(Doc)', '@by(Actor.Clerk) op Free(): void;\n@commands(Doc)']);
});

test('общая запись — не ошибка: spread, is, extends, @@; повтор через @@ — ошибка', async () => {
  assert.deepEqual(await problems(['@aggregate @initial', 'model Named { @unique(Bad) code: string; }\n@aggregate @initial'], ['title: "t", size', 'code: "c", title: "t", size'],
    ['model Doc { id: string;', 'model Doc { id: string; ...Named;'], ['Create(title', 'Create(code: string, title']), []);
  // op is: своя запись заменяет унаследованную
  assert.deepEqual(await problems(['@commands(Doc)', '@by(Actor.Boss) op Base(n: int32): void;\n@commands(Doc)'], ['OpenIt(n: int32): void', 'OpenIt is Base']), []);
  assert.deepEqual(await problems(['@commands(Doc) interface C {', `interface Shared { ${OPEN} Again(): void; }\n@commands(Doc) interface C extends Shared {`]), []);
  assert.deepEqual(await problems(['@views(Doc)', '@@label(Doc.title, "Название");\n@views(Doc)']), []);
  await one(/@by — задано дважды/, /by/, ['@views(Doc)', '@@by(C.OpenIt, Actor.Boss);\n@views(Doc)']);
});

test('повторная сборка IR той же программы даёт те же ошибки (редактор и запись IR)', async () => {
  const file = join(dir, `m${n++}.tsp`);
  writeFileSync(file, MODEL.replace(OPEN, `@by(Actor.Boss) ${OPEN}`));
  const program = await compile(NodeHost, file, { noEmit: true });
  const list = () => buildIR(program).problems.map(p => p.message);
  assert.deepEqual(list(), list());
});

test('имена проверок и веток: повтор, пустое, чужой адрес — ошибка на декораторе', async () => {
  const guards = (...ds: string[]) => onOpen(ds.join(' '));
  assert.deepEqual(await problems(guards('@guard("input.n > 0", Bad, "positive")', '@guard("input.n < 9", Bad)')), []);
  await one(/^Doc\.OpenIt: @guard «a» — имя уже есть у другой проверки/, /^@guard\("input\.n < 9"/, guards('@guard("input.n > 0", Bad, "a")', '@guard("input.n < 9", Bad, "a")'));
  await one(/^Doc\.OpenIt: @guard — имя: латиница/, /^@guard/, guards('@guard("input.n > 0", Bad, "")'));
  await one(/^Doc\.OpenIt: @guard «Bad2» — это адрес соседней проверки/, /^@guard\("input\.n > 0"/, guards('@guard("input.n > 0", Bad, "Bad2")', '@guard("input.n < 9", Bad2)'));
  const model = (d: string): [string, string] => ['@aggregate @initial', `${d} @aggregate @initial`];
  await one(/^Doc: @readGuard «own» — имя уже есть/, /^@readGuard/, model('@readGuard("self.size > 0", "own") @readGuard("self.size > 1", "own")'));
  const two = (a: string, b: string): [string, string] => ['@to(St.Open) @emits(Opened) @forbidden', `@branch(#{ ${a}when: "input.n > 0", to: St.Open }) @branch(#{ ${b}to: St.Closed }) @forbidden`];
  assert.deepEqual(await problems(two('name: "big", ', 'name: "rest", ')), []);
  await one(/@branch «big» — имя уже есть у другой ветки/, /^name: "big"/, two('name: "big", ', 'name: "big", '));
  await one(/@branch «Closed» — это адрес соседней ветки/, /^name: "Closed"/, two('name: "Closed", ', ''));
  await one(/@branch «else» — это адрес соседней ветки/, /^name: "else"/, two('name: "else", ', ''));
  await one(/@branch — имя: латиница/, /^name: ""/, two('name: "", ', ''));
});

test('форма вызова и значений ветки: одиночный объект invokes — то же, что список; чужая форма — ошибка с местом (#40)', async () => {
  const line: [string, string][] = [
    ['@aggregate @initial(St.Draft) @terminal', `@aggregate @initial(St.Draft) @sample(#{ id: "l-1" }) model Line { id: string; @status status: St; }
@commands(Line) interface LC { @by(Actor.System) @from(St.Draft) @to(St.Closed) CloseLine(): void; }
@aggregate @initial(St.Draft) @terminal`],
    ['size: int32; @status', 'size: int32; @ref(Line, "line") lineId: string; @status'], ['size: 5 }', 'size: 5, lineId: "l-1" }'],
    ['Create(title: string, size: int32)', 'Create(title: string, size: int32, lineId: string)']];
  const calls = async (invokes: string) => {
    const file = join(dir, `m${n++}.tsp`);
    writeFileSync(file, [...line, branch(`#{ to: St.Open, emits: #["Opened"], invokes: ${invokes} }`)].reduce((s, [a, b]) => { assert.equal(s.split(a).length, 2, a); return s.replace(a, b); }, MODEL));
    const program = await compile(NodeHost, file, { noEmit: true });
    assert.deepEqual(program.diagnostics.map(d => d.message), []);
    return (buildIR(program).ir as any).aggregates.Doc.commands.OpenIt.branches[0].invokes;
  };
  const listed = await calls('#[#{ command: "line.CloseLine" }]');
  assert.equal(listed.length, 1);
  assert.deepEqual(await calls('#{ command: "line.CloseLine" }'), listed);
  for (const [opts, message, at] of [
    ['to: St.Open, emits: "Opened"', /@branch — emits: список имён событий/, /^emits: "Opened"/],
    ['to: St.Open, emits: #[5]', /@branch — emits: список имён событий/, /^emits/],
    ['to: St.Open, emits: #["Opened"], when: 5', /@branch — when: условие строкой/, /^when: 5/],
    ['to: "Opne", emits: #["Opened"]', /@branch — to: значение enum/, /^to: "Opne"/],
  ] as const) {
    const got = (await problems(branch(`#{ ${opts} }`))).filter(g => message.test(g.message));
    assert.equal(got.length, 1, opts);
    assert.match(got[0].source, at);
  }
  for (const g of await problems(branch('#{ to: St.Open, emits: "Opened" }'))) assert.doesNotMatch(g.message, /is not a function/);
});

test('образец: момент и дата конструктором TypeSpec — то же, что строкой; другой конструктор — ошибка на поле', async () => {
  const fields: [string, string] = ['size: int32; @status', 'size: int32; at: utcDateTime; day?: plainDate; @status'], sample = (at: string): [string, string] => ['title: "t", size: 5 }', `title: "t", size: 5, at: ${at}, day: plainDate.fromISO("2026-01-02") }`];
  assert.deepEqual(await problems(fields, sample('utcDateTime.fromISO("2026-01-02T03:04:05Z")')), []);
  const wrong = await problems(fields, sample('utcDateTime.now()'));
  assert.equal(wrong.length, 1); assert.match(wrong[0].message, /Doc\.at: в образце значение другого типа — нужен момент строкой/);
  const file = join(dir, `iso${n++}.tsp`);
  writeFileSync(file, [fields, sample('utcDateTime.fromISO("2026-01-02T03:04:05Z")')].reduce((s, [a, b]) => s.replace(a, b), MODEL));
  const base = (buildIR(await compile(NodeHost, file, { noEmit: true })) as any).ir.aggregates.Doc.examples.base;
  assert.deepEqual([base.at, base.day], ['2026-01-02T03:04:05Z', '2026-01-02']);
});

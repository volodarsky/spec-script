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
  await one(/^Doc\.OpenIt: @branch — неизвестные ключи: wen \(есть: when, to,/, /^@branch/, branch('#{ to: St.Open, wen: "input.n > 0" }'));
  await one(/@branch, creates — неизвестные ключи: whn/, /^@branch/,
    branch('#{ to: St.Open, creates: #{ aggregate: "Doc", status: St.Draft, whn: "input.n > 0", set: #{ title: "self.title", size: "1" } } }'));
  await one(/@branch, invokes — неизвестные ключи: wen/, /^@branch/, ['OpenIt(n: int32)', 'OpenIt(@ref(Doc, "o") oId: string, n: int32)'],
    branch('#{ to: St.Open, invokes: #[#{ command: "o.CloseIt", wen: "input.n > 0" }] }'));
  await one(/args ветки действует только вместе с invokes строкой/, /^@branch/, branch('#{ to: St.Open, args: #{ n: "1" } }'));
  await one(/@creates — неизвестные ключи: wen/, /^@creates/, onOpen('@creates(Doc, St.Draft, #{ set: #{ title: "self.title", size: "1" }, wen: "true" })'));
  await one(/^Doc\.Create: @factory — неизвестные ключи: idd \(есть: id\)/, /^@factory/, ['@factory', '@factory(#{ idd: "input.title" })']);
  await one(/^Doc: @sample — нет поля «foo»/, /^@sample/, ['size: 5 })', 'size: 5, foo: 1 })']);
  await one(/^Doc: @sampleFor — нет поля «foo»/, /^@sampleFor/, ['@sample(', '@sampleFor(St.Open, #{ foo: 1 }) @sample(']);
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
  await one(/@check «a» — id уже есть у другого инварианта/, /^@check/, ['model Doc {', '@invariant("a", "self.size > 0") @check("a", "self.size > 1") model Doc {']);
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

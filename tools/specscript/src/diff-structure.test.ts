// Структурное сравнение версий (этап 1.28): переходы, таблицы, HTTP и события на паре версий с известным изменением.
// node --test src/diff-structure.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Ajv } from 'ajv';
import { schemaObjects } from './schema-objects.ts';
import { ddlDiff, matchWays, schemaText, structureText } from './diff-structure.ts';

import { eventChanges } from './diff-behavior.ts';
const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
const validate = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')));
const dirs: string[] = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const MODEL = `enum Actor { Clerk }
enum DocStatus { @label("черновик") Draft, @label("в работе") Open, @label("закрыт") Closed }
@error model DocClosed {}
@event model DocOpened { docId: string; title: string }

@label("Документ")
@aggregate @initial(DocStatus.Draft) @terminal(DocStatus.Closed)
@sample(#{ id: "d-1", title: "t", size: 5 })
model Doc {
  id: string;
  title: string;
  size: int32;
  note?: string;
  @status status: DocStatus;
}

@commands(Doc)
interface DocCommands {
  @label("Создать") @by(Actor.Clerk) @factory @to(DocStatus.Draft)
  CreateDoc(title: string, size: int32): void;

  @label("Открыть") @by(Actor.Clerk) @from(DocStatus.Draft) @forbidden(DocStatus.Open, DocClosed) @forbidden(DocStatus.Closed, DocClosed)
  @emits(DocOpened)
  @branch(#{ when: "self.size > 10", to: DocStatus.Closed })
  @branch(#{ to: DocStatus.Open })
  OpenDoc(): void;

  @label("Закрыть") @by(Actor.Clerk) @from(DocStatus.Open) @forbidden(DocStatus.Draft, DocClosed) @forbidden(DocStatus.Closed, DocClosed) @to(DocStatus.Closed)
  CloseDoc(): void;
}
`;
const SCENARIOS = `
  - id: doc/open
    section: s
    title: Открыть
    given: { Doc: { id: d-1, size: 5, status: Draft } }
    when: { OpenDoc: {}, by: Clerk }
    then: { Doc: { status: Open }, events: [DocOpened] }
  - id: doc/open-big
    section: s
    title: Большой закрывается сразу
    given: { Doc: { id: d-1, size: 50, status: Draft } }
    when: { OpenDoc: {}, by: Clerk }
    then: { Doc: { status: Closed }, events: [DocOpened] }
`;
const PROFILE = `project: { name: t, module: specdev/t, model: tsp/main.tsp }
storage: { kind: postgres }
events: { delivery: outbox, broker: kafka, source: t }
api: { kind: http }
`;

const run = (dir: string, cmd: string, ...args: string[]) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const cli = (dir: string, ...args: string[]) => run(dir, process.execPath, join(TOOLS, 'bin/specscript.ts'), ...args);
function write(dir: string, model: string, profile = PROFILE) {
  writeFileSync(join(dir, 'profile.yaml'), profile);
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n\n${model}`);
}
function base(profile = PROFILE, model = MODEL, scenarios = SCENARIOS) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-structure-'));
  dirs.push(dir);
  for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  write(dir, model, profile);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), `title: t\nsections: { s: { title: Раздел } }\nscenarios:${scenarios}`);
  const ir = cli(dir, 'ir');
  assert.equal(ir.status, 0, ir.stdout + ir.stderr);
  for (const a of [['init', '-q'], ['add', '-f', 'tsp', 'spec', 'profile.yaml', 'out/model.ir.json'], ['commit', '-qm', 'база']]) {
    const r = run(dir, 'git', '-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...a);
    assert.equal(r.status, 0, r.stderr);
  }
  return dir;
}
function diff(dir: string) {
  const r = cli(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios', '--page', 'diff.html', '--json');
  assert.equal(r.status, 0, r.stdout.slice(0, 3000) + r.stderr);
  return { s: JSON.parse(r.stdout).result.structure, html: readFileSync(join(dir, 'diff.html'), 'utf8') };
}
const replace = (s: string, ...pairs: [string, string][]) => pairs.reduce((x, [a, b]) => { assert.equal(x.split(a).length, 2, a); return x.replace(a, b); }, s);
const ways = (s: any) => s.transitions.changes.map((c: any) => [c.kind, c.from ?? null, c.command, c.before?.to ?? null, c.after?.to ?? null]);

test('одинаковые версии: различий нет ни в одной части, страница это говорит', () => {
  const { s, html } = diff(base());
  assert.deepEqual(s.transitions, { statuses: [], changes: [], reordered: [], reach: [], notes: [] });
  assert.deepEqual(s.schema, { tables: [], renames: [], sql: [] });
  for (const c of [s.http, s.events]) assert.deepEqual(c, { operations: [], fields: [], breaking: [], compatible: [] });
  assert.match(html, /Переходы и статусы не изменились/);
});

test('пара версий: добавленные и удалённые переходы, колонки, операции и поля; ссылки — на примеры и ограничения', () => {
  const dir = base();
  write(dir, replace(MODEL,
    ['  note?: string;\n', '  comment?: string;\n'],
    ['  @branch(#{ when: "self.size > 10", to: DocStatus.Closed })\n', ''],
    ['  @branch(#{ to: DocStatus.Open })\n', '  @to(DocStatus.Open)\n'],
    ['  @label("Закрыть") @by(Actor.Clerk) @from(DocStatus.Open) @forbidden(DocStatus.Draft, DocClosed) @forbidden(DocStatus.Closed, DocClosed) @to(DocStatus.Closed)\n  CloseDoc(): void;',
      '  @label("Вернуть") @by(Actor.Clerk) @from(DocStatus.Open) @forbidden(DocStatus.Draft, DocClosed) @forbidden(DocStatus.Closed, DocClosed) @to(DocStatus.Draft)\n  ReturnDoc(): void;'],
    ['title: string }', 'title: string; size: int32 }']));
  const { s, html } = diff(dir);
  assert.deepEqual(ways(s).sort(), [
    ['added', 'Open', 'ReturnDoc', null, 'Draft'],
    ['removed', 'Draft', 'OpenDoc', 'Closed', null],
    ['removed', 'Open', 'CloseDoc', 'Closed', null]].sort());
  // пример удалённой ветки — из прогона тех же сценариев на базе
  const gone = s.transitions.changes.find((c: any) => c.command === 'OpenDoc');
  assert.deepEqual(gone.examples.before.map((w: any) => w.scenario), ['doc/open-big']);
  const [table] = s.schema.tables;
  assert.deepEqual([table.kind, table.aggregate, table.fields.map((f: any) => [f.kind, f.field])], ['changed', 'Doc', [['removed', 'note'], ['added', 'comment']]]);
  assert.deepEqual(s.http.operations.map((o: any) => [o.kind, o.operation]), [['removed', 'closeDoc'], ['added', 'returnDoc']]);
  const view = s.http.fields.find((f: any) => f.owner === 'DocView');
  assert.deepEqual(view.fields.map((f: any) => [f.kind, f.field]).sort(), [['added', 'comment'], ['removed', 'note']]);
  assert.ok(s.http.breaking.some((b: string) => /\/close: маршрут удалён/.test(b)), JSON.stringify(s.http.breaking));
  const event = s.events.fields.find((f: any) => f.owner === 'DocOpened');
  assert.deepEqual(event.fields.map((f: any) => [f.kind, f.field]), [['added', 'size']]);
  assert.deepEqual(event.examples.map((e: any) => e.id), ['doc/open', 'doc/open-big']);
  // страница: примеры, «нет примера» → ограничения; все внутренние ссылки ведут на существующие места
  assert.match(html, /doc\/open-big — Большой закрывается сразу/);
  assert.match(html, /<a href="#limits-structure">нет примера<\/a>/);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, to] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(to), to);
  // файлы проекта сравнение не создаёт
  assert.deepEqual(readdirSync(dir).filter(f => !f.startsWith('.')).sort(), ['diff.html', 'node_modules', 'out', 'profile.yaml', 'spec', 'tsp']);
});

test('ветки сопоставляются по смыслу: сдвиг номеров — не изменение, условие и результат — изменение, порядок — отдельно', () => {
  const branches = (...b: string[]) => replace(MODEL,
    ['  @branch(#{ when: "self.size > 10", to: DocStatus.Closed })\n  @branch(#{ to: DocStatus.Open })\n', b.map(x => `  @branch(#{ ${x} })\n`).join('')]);
  const big = 'when: "self.size > 10", to: DocStatus.Closed', rest = 'to: DocStatus.Open', zero = 'when: "self.size == 0", to: DocStatus.Draft';
  const dir = base();
  const changes = (...b: string[]) => { write(dir, branches(...b)); return diff(dir).s; };
  assert.deepEqual(ways(changes(zero, big, rest)), [['added', 'Draft', 'OpenDoc', null, 'Draft']]);
  assert.deepEqual(ways(changes('when: "self.size  >  10", to: DocStatus.Closed', rest)), [], 'пробелы в выражении');
  assert.deepEqual(ways(changes('when: "self.size > 20", to: DocStatus.Closed', rest)), [['changed', 'Draft', 'OpenDoc', 'Closed', 'Closed']]);
  assert.deepEqual(ways(changes('when: "self.size > 10", to: DocStatus.Draft', rest)), [['changed', 'Draft', 'OpenDoc', 'Closed', 'Draft']]);
  // условие и результат другие сразу — не выдаём за одну ветку
  assert.deepEqual(ways(changes('when: "self.size > 20", to: DocStatus.Draft', rest)).map((w: any) => w[0]).sort(), ['added', 'removed']);
  const ordered = base(PROFILE, branches(zero, big, rest));
  write(ordered, branches(big, zero, rest));
  const { transitions } = diff(ordered).s;
  assert.deepEqual([transitions.changes, transitions.reordered], [[], [{ command: 'Doc.OpenDoc', from: 'Draft' }]]);
});

const way = (index: number, key: string, to: string) => ({ index, key, to, branch: index, when: key });
const orderOf = (a: [string, string][], b: [string, string][]) => matchWays(a.map(([k, t], i) => way(i, k, t)), b.map(([k, t], i) => way(i, k, t))).reordered;
test('порядок веток: перестановка видна и при новом условии, вставка и удаление — не перестановка', () => {
  const paid: [string, string] = ['amount > 100', 'Paid'], part: [string, string] = ['amount > 50', 'Part'], rest: [string, string] = ['', 'Open'];
  assert.equal(orderOf([paid, part], [part, ['amount > 120', 'Paid']]), true);
  assert.equal(orderOf([paid, part], [part, ['amount > 100', 'Closed']]), true, 'новый результат');
  assert.equal(orderOf([paid, part], [['amount > 120', 'Paid'], part]), false);
  assert.equal(orderOf([paid, part, rest], [['amount == 0', 'Draft'], paid, part, rest]), false, 'вставка в начало');
  assert.equal(orderOf([['amount == 0', 'Draft'], paid, part], [paid, part]), false, 'удаление первой');
  assert.equal(orderOf([paid, part, paid], [part, paid]), false, 'одинаковые ветки: какая осталась, неизвестно');
});

test('перестановка вместе с новой границей: два изменения, запись CEL, перекрытие — в JSON, тексте и на странице', () => {
  const branches = (...b: string[]) => replace(MODEL,
    ['  @branch(#{ when: "self.size > 10", to: DocStatus.Closed })\n  @branch(#{ to: DocStatus.Open })\n', b.map(x => `  @branch(#{ ${x} })\n`).join('')]);
  const big = (n: number) => `when: "self.size > ${n}", to: DocStatus.Closed`, mid = 'when: "self.size > 50", to: DocStatus.Open', rest = 'to: DocStatus.Draft';
  const dir = base(PROFILE, branches(big(100), mid, rest));
  write(dir, branches(mid, big(120), rest));
  const { s, html } = diff(dir), t = s.transitions;
  assert.deepEqual(t.changes.map((c: any) => [c.before.cel, c.after.cel]), [['self.size > 100', 'self.size > 120']]);
  assert.deepEqual(t.reordered, [{ command: 'Doc.OpenDoc', from: 'Draft' }]);
  // «> 120» после «> 50» не выполнится никогда
  assert.deepEqual(t.changes[0].after.excluded, { kind: 'shadowed', blockers: [0] });
  assert.deepEqual(t.reach.map((r: any) => [r.kind, r.command, r.way.branch, r.excluded.blockers]), [['lost', 'Doc.OpenDoc', 1, [0]]]);
  const text = structureText(s).join('\n');
  for (const out of [text, html.replace(/&gt;/g, '>')]) {
    assert.match(out, /self\.size > 100[\s\S]*self\.size > 120/);
    assert.match(out, /порядок веток/);
    assert.match(out, /ветка 2 \(.*\) больше не выполняется: всегда перекрыта веткой 1/);
  }
  // неизменная ветка, которую перекрыла соседняя, — тоже последствие; обратная правка — «снова может»
  write(dir, branches('when: "self.size > 40", to: DocStatus.Closed', mid, rest));
  const lost = diff(dir).s.transitions;
  assert.deepEqual([lost.changes.length, lost.reordered.length, lost.reach.map((r: any) => [r.kind, r.way.cel])], [1, 0, [['lost', 'self.size > 50']]]);
});

test('условия с одинаковыми словами различимы: поле и параметр, символы разметки в литералах, тело @rule', () => {
  const open = (when: string, rule = '') => replace(MODEL, ['size: int32;\n  note', '@label("размер") size: int32;\n  note'], ['OpenDoc(): void', 'OpenDoc(@label("размер") size: int32): void'],
    ['when: "self.size > 10"', `when: "${when}"`], ['@label("Документ")', `${rule}@label("Документ")`]);
  const pair = (a: string, b: string, ra = '', rb = '') => {
    const dir = base(PROFILE, open(a, ra)); write(dir, open(b, rb));
    const { s, html } = diff(dir); assert.equal(s.transitions.changes.length, 1);
    return { c: s.transitions.changes[0], text: structureText(s).join('\n'), html };
  };
  const mixed = pair('input.size > self.size', 'self.size > input.size');
  assert.equal(mixed.c.before.when, mixed.c.after.when);
  assert.match(mixed.text, /\[input\.size > self\.size\].*\[self\.size > input\.size\]/);
  assert.match(mixed.html, /<code>input\.size &gt; self\.size<\/code>[\s\S]*<code>self\.size &gt; input\.size<\/code>/);
  const stars = pair("self.id == '*'", "self.id == '**'");
  assert.deepEqual([stars.c.before.when, stars.c.after.when], ['id = «*»', 'id = «**»']);
  assert.match(pair("self.id == '[a](b)`'", "self.id == '_x_'").c.before.when, /«\[a\]\(b\)`»/);
  const rule = (n: number) => `@rule("large", "self.size > ${n}", "большой")\n`;
  const ruled = pair('large', 'large', rule(10), rule(20));
  assert.deepEqual([ruled.c.before.when, ruled.c.before.cel, ruled.c.after.expanded], ['большой', 'large', 'self.size > 20']);
  assert.match(ruled.text, /\[self\.size > 10\].*\[self\.size > 20\]/);
});

test('профиль базы: включённые позже таблицы, API и события — добавлены; без них — причина, а не «не изменилось»', () => {
  const dir = base(PROFILE.replace(/storage:[\s\S]*/, 'storage: { kind: memory }\n'));
  const off = diff(dir);
  assert.deepEqual([off.s.schema, off.s.http, off.s.events], [{ skipped: 'в профиле нет PostgreSQL' }, { skipped: 'в профиле нет HTTP API' }, { skipped: 'в профиле нет Kafka' }]);
  assert.match(off.html, /Не сравнивалось: в профиле нет HTTP API/);
  write(dir, MODEL);
  const { s } = diff(dir);
  assert.ok(s.schema.tables.length && s.schema.tables.every((t: any) => t.kind === 'added'));
  assert.ok(s.http.operations.length && s.http.operations.every((o: any) => o.kind === 'added'));
  assert.deepEqual(s.events.operations.map((o: any) => [o.kind, o.operation]), [['added', 'DocOpened']]);
});

test('schemaText: неизвестные ключи схемы не теряются', () => {
  assert.equal(schemaText({ type: ['string', 'null'], maxLength: 5 }), 'string | null, длина до 5');
  assert.equal(schemaText({ type: 'string', 'x-normalized': { maxLength: 5 } }), 'string, после нормализации — длина до 5');
  assert.equal(schemaText({ type: 'array', items: { $ref: '#/components/schemas/Line' } }), 'список: Line');
  assert.notEqual(schemaText({ type: 'integer', 'x-scale': 2 }), schemaText({ type: 'integer', 'x-scale': 3 }));
});

// ---------- права, смысл полей, моменты публикации (этап E) ----------
const BILL = `enum Actor { Clerk, Boss }
enum BillStatus { Draft, Sent, Paid }
@error model NotYours {}
@error model Closed {}
@event model BillSent { billId: string; total: int32 }
@rule("mine", "actor.role == 'Boss' || self.ownerId == actor.id")
@derived("left", "self.total - self.paid")
@aggregate @initial(BillStatus.Draft) @terminal(BillStatus.Paid)
@sample(#{ id: "b-1", ownerId: "u-1", base: 100, fine: 7, total: 0, paid: 0 })
model Bill { id: string; ownerId: string; base: int32; fine: int32; total: int32; paid: int32; @status status: BillStatus; }
@commands(Bill)
interface BillCommands {
  @by(Actor.Clerk, Actor.Boss) @from(BillStatus.Draft) @forbidden(BillStatus.Sent, Closed) @forbidden(BillStatus.Paid, Closed)
  @guard("mine", NotYours) @effect("total", "self.base") @emits(BillSent) @to(BillStatus.Sent)
  Send(): void;
  @by(Actor.Boss) @from(BillStatus.Sent) @forbidden(BillStatus.Draft, Closed) @forbidden(BillStatus.Paid, Closed)
  @effect("paid", "self.total") @to(BillStatus.Paid)
  Settle(): void;
}
`;
const bill = (id: string, status: string, cmd: string, by: string, as: string, then: string) => `
  - { id: ${id}, section: s, title: ${id}, given: { Bill: { id: b-1, status: ${status}, ownerId: u-1, base: 100, fine: 7, total: 100 } }, when: { ${cmd}: {}, by: ${by}, as: ${as} }, then: ${then} }`;
const BILLS = bill('send', 'Draft', 'Send', 'Clerk', 'u-1', '{ Bill: { status: Sent, total: 100 }, events: [BillSent] }') + bill('settle', 'Sent', 'Settle', 'Boss', 'u-9', '{ Bill: { status: Paid }, events: [] }');
function billDiff(model: string) {
  const dir = base(PROFILE, BILL, BILLS);
  write(dir, model);
  const r = cli(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios', '--page', 'diff.html', '--json');
  assert.equal(r.status, 0, r.stdout.slice(0, 3000) + r.stderr);
  const doc: any = JSON.parse(r.stdout), valid: boolean = validate(doc);
  assert.ok(valid, JSON.stringify(validate.errors));
  return { m: doc.result.meaning, codes: doc.diagnostics.map((d: any) => [d.code, d.severity, d.field]), html: readFileSync(join(dir, 'diff.html'), 'utf8') };
}

test('смысл поля: сумма теперь включает пени, тип прежний — предупреждение, кого это касается, видно в сценарии', () => {
  const { m, codes, html } = billDiff(replace(BILL, ['"self.base"', '"self.base + self.fine"']));
  assert.deepEqual([m.rights, m.moments, m.eventFields], [[], [], []]);
  const [f, ...rest] = m.fields;
  assert.deepEqual([rest.length, f.field, f.operation, f.kind, f.sameType, f.removed, f.added], [0, 'Bill.total', 'Bill.Send', 'changed', true, ['self.base'], ['self.base + self.fine']]);
  assert.deepEqual([f.affects.derived, f.affects.operations, f.affects.events], [['Bill.left'], ['Bill.Settle'], ['BillSent.total']]);
  assert.deepEqual(f.seen, { level: 'scenarios', scenarios: [{ scenario: 'send' }], neighbours: 0 });
  assert.deepEqual(codes, [['diff.meaning', 'warning', 'Bill.total']]);
  assert.match(html, /Bill\.total — записывает Bill\.Send/);
});

test('права: роль и условие участника; без подтверждающего входа — возможное влияние; изменение тела правила видно', () => {
  const { m, codes } = billDiff(replace(BILL, ['@by(Actor.Boss) @from', '@by(Actor.Boss, Actor.Clerk) @from'], ["actor.role == 'Boss' || self.ownerId == actor.id", "self.ownerId == actor.id"]));
  assert.deepEqual(m.rights.map((r: any) => [r.operation, r.kind, r.removed, r.added, r.seen.level]), [
    ['Bill.Send', 'condition', ["actor.role == 'Boss' || self.ownerId == actor.id"], ['self.ownerId == actor.id'], 'possible'],
    ['Bill.Settle', 'roles', [], ['Clerk'], 'possible']]);
  assert.deepEqual([m.fields, codes], [[], []]);
});

test('событие: публикуется при другом условии и берёт поле из другого места; перестановка скобок — не изменение', () => {
  const { m } = billDiff(replace(BILL, ['@emits(BillSent) @to(BillStatus.Sent)', '@eventField(BillSent, "total", "self.fine") @branch(#{ when: "self.base > 500", to: BillStatus.Sent, emits: #["BillSent"] }) @branch(#{ to: BillStatus.Sent, emits: #[] })'],
    ['"self.total - self.paid"', '"(self.total) - (self.paid)"']));
  assert.deepEqual(m.moments.map((e: any) => [e.event, e.operation, e.removed, e.added, e.seen.level]), [['BillSent', 'Bill.Send', ['Draft → Sent'], ['Draft → Sent, если self.base > 500'], 'scenarios']]);
  assert.deepEqual(m.eventFields.map((e: any) => [e.event, e.field, e.removed, e.added, e.seen.level]), [['BillSent', 'total', ['Bill.total'], ['self.fine'], 'possible']]);
  assert.deepEqual([m.fields, m.rights], [[], []]);
});

// ---------- ветка и операция у изменения смысла (ревью A–I, R2 и R3) ----------
// два вида оплаты и общая публикация: Pay — две ветки, PayByInsurance — одна
const PAY = `enum Actor { Boss, System }
enum PayStatus { Open, Part, Done }
@error model Closed {}
@event model Paid { invoiceId: string; amount: int32; }
@aggregate @initial(PayStatus.Open) @terminal(PayStatus.Done) @sample(#{ id: "i-1", total: 100, paid: 0, note: "" })
model Invoice { id: string; total: int32; paid: int32; note: string; @status status: PayStatus; }
@aggregate @initial(DeskStatus.Free) @terminal() @sample(#{ id: "d-1", n: 0 })
model Desk { id: string; n: int32; @status status: DeskStatus; }
enum DeskStatus { Free }
@commands(Desk)
interface DeskCommands {
  @by(Actor.Boss) @from(DeskStatus.Free) @branch(#{ set: #{ n: "self.n + 1" }, invokes: #[#{ command: "invoice.PayByInsurance", args: #{ amount: "input.amount" } }] })
  Accept(@ref(Invoice, "invoice") invoiceId: string, amount: int32): void;
}
@commands(Invoice)
interface Invoices {
  @by(Actor.Boss) @from(PayStatus.Open) @forbidden(PayStatus.Part, Closed) @forbidden(PayStatus.Done, Closed)
  @branch(#{ name: "full", when: "self.paid + input.amount == self.total", to: PayStatus.Done, set: #{ paid: "self.total", note: "'полная'" }, emits: #["Paid"] })
  @branch(#{ name: "part", to: PayStatus.Part, set: #{ paid: "self.paid + input.amount", note: "'частичная'" }, emits: #["Paid"] })
  Pay(amount: int32): void;
  @by(Actor.Boss, Actor.System) @from(PayStatus.Open) @forbidden(PayStatus.Part, Closed) @forbidden(PayStatus.Done, Closed)
  @branch(#{ to: PayStatus.Done, set: #{ paid: "input.amount" }, emits: #["Paid"] })
  PayByInsurance(amount: int32): void;
}
`;
const INV = 'given: { Invoice: { id: i-1, status: Open, total: 100, paid: 0 } }';
const pay = (id: string, cmd: string, amount: number, then: string) => `
  - { id: ${id}, section: s, title: ${id}, ${INV}, when: { ${cmd}: { amount: ${amount} }, by: Boss }, then: { Invoice: ${then} } }`;
const CASH = pay('cash', 'Pay', 100, '{ status: Done, paid: 100 }'), PART = pay('part', 'Pay', 40, '{ status: Part, paid: 40 }'), POLICY = pay('policy', 'PayByInsurance', 100, '{ status: Done, paid: 100 }');
const DESK = `
  - { id: desk, section: s, title: desk, given: { Invoice: { id: i-1, status: Open, total: 100, paid: 0 }, Desk: { id: d-1, status: Free, n: 0 } }, when: { Accept: { invoiceId: i-1, amount: 100 }, by: Boss }, then: { Desk: { n: 1 } } }`;
const FLOW = `
  - id: both
    section: s
    title: both
    given: { Invoice: [{ id: i-1, status: Open, total: 100, paid: 0 }, { id: i-2, status: Open, total: 100, paid: 0 }] }
    steps:
      - { when: { Pay: { amount: 100 }, by: Boss, on: i-1 }, then: { Invoice: { id: i-1, status: Done } } }
      - { when: { PayByInsurance: { amount: 100 }, by: Boss, on: i-2 }, then: { Invoice: { id: i-2, status: Done } } }`;
function payDiff(scenarios: string, edits: [string, string][], inputs = 'scenarios', model = PAY, extra: string[] = []) {
  const dir = base(PROFILE, model, scenarios);
  write(dir, replace(model, ...edits));
  const args = ['diff', '--base', 'HEAD', '--inputs', inputs, ...extra], r = cli(dir, ...args, '--page', 'diff.html', '--json');
  assert.equal(r.status, 0, r.stdout.slice(0, 3000) + r.stderr);
  const doc: any = JSON.parse(r.stdout);
  assert.ok(doc.result.meaning.fields, JSON.stringify(doc.result.meaning));
  return { m: doc.result.meaning, behavior: doc.result.behavior, codes: doc.diagnostics.map((d: any) => [d.code, d.field]), html: readFileSync(join(dir, 'diff.html'), 'utf8'), text: () => cli(dir, ...args).stdout };
}
const seenOf = (list: any[]) => list.map((x: any) => [x.operation, x.seen.level, x.seen.scenarios.map((s: any) => s.scenario + (s.step ?? ''))]);
const SWAP: [string, string][] = [['paid: "self.total", note', 'paid: "@", note'], ['paid: "self.paid + input.amount", note', 'paid: "self.total", note'], ['paid: "@", note', 'paid: "self.paid + input.amount", note']];
const WHEN = 'self.paid + input.amount == self.total';

test('смысл поля: формулы двух веток поменялись местами — видно и без сценариев, с условиями; порядок присваиваний и запись CEL — не изменение (R2)', () => {
  const { m, codes, html, text } = payDiff('', SWAP);
  assert.deepEqual(m.fields.map((f: any) => [f.field, f.operation, f.removed, f.added, f.seen.level]), [['Invoice.paid', 'Invoice.Pay',
    [`self.total, если ${WHEN}`, 'self.paid + input.amount, в остальных случаях'], [`self.paid + input.amount, если ${WHEN}`, 'self.total, в остальных случаях'], 'possible']]);
  assert.deepEqual(codes, [['diff.meaning', 'Invoice.paid']]);
  assert.match(html, /self\.total, в остальных случаях/);
  assert.match(text(), /self\.total, в остальных случаях/);
  const same = payDiff('', [['set: #{ paid: "self.total", note: "\'полная\'" }', 'set: #{ note: "\'полная\'", paid: "(self.total)" }'], [`"${WHEN}"`, '"(self.paid + input.amount) == (self.total)"']]);
  assert.deepEqual([same.m.fields, same.m.moments, same.m.eventFields, same.codes], [[], [], [], []]);
});
test('смысл поля: сменилось только условие — видны ветка и «в остальных случаях»; одинаковая во всех ветках формула от условия не зависит (R2)', () => {
  const edit: [string, string][] = [[`"${WHEN}"`, '"self.paid + input.amount >= self.total"']];
  const { m } = payDiff(PART, edit);
  const paid = m.fields.find((f: any) => f.field === 'Invoice.paid');
  assert.deepEqual([paid.removed, paid.added, paid.seen.level], [
    [`self.total, если ${WHEN}`, `self.paid + input.amount, если не (${WHEN})`],
    ['self.total, если self.paid + input.amount >= self.total', 'self.paid + input.amount, если не (self.paid + input.amount >= self.total)'], 'possible']);
  const flat: [string, string][] = [['paid: "self.paid + input.amount", note: "\'частичная\'"', 'paid: "self.total", note: "\'полная\'"']];
  const dir = base(PROFILE, replace(PAY, ...flat), '');
  write(dir, replace(PAY, ...flat, ...edit));
  const same = JSON.parse(cli(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios', '--json').stdout).result.meaning;
  assert.deepEqual(same.fields, []);
});
test('сценарий подтверждает ту ветку, которую он прошёл (R2, R3)', () => {
  const { m } = payDiff(CASH + PART, [['paid: "self.paid + input.amount", note', 'paid: "self.paid + input.amount + 1", note']]);
  assert.deepEqual(seenOf(m.fields), [['Invoice.Pay', 'scenarios', ['part']]]);
});

const MOMENTS: [string, string][] = [
  ['set: #{ paid: "self.total", note: "\'полная\'" }, emits: #["Paid"]', 'set: #{ paid: "self.total", note: "\'полная\'" }, emits: #[]'],
  ['set: #{ paid: "input.amount" }, emits: #["Paid"]', 'set: #{ paid: "input.amount" }, emits: #[]']];
test('момент публикации: общее событие двух команд — подтверждение только у исполненной; вложенная команда и шаги (R3)', () => {
  assert.deepEqual(seenOf(payDiff(CASH, MOMENTS).m.moments), [['Invoice.Pay', 'scenarios', ['cash']], ['Invoice.PayByInsurance', 'possible', []]]);
  assert.deepEqual(seenOf(payDiff(POLICY, MOMENTS).m.moments), [['Invoice.Pay', 'possible', []], ['Invoice.PayByInsurance', 'scenarios', ['policy']]]);
  assert.deepEqual(seenOf(payDiff(DESK, MOMENTS).m.moments), [['Invoice.Pay', 'possible', []], ['Invoice.PayByInsurance', 'scenarios', ['desk']]]);
  assert.deepEqual(seenOf(payDiff(FLOW, MOMENTS).m.moments), [['Invoice.Pay', 'scenarios', ['both1']], ['Invoice.PayByInsurance', 'scenarios', ['both2']]]);
});
test('поля события и записи: подтверждение — у исполненной операции; соседние входы — отдельно (R3)', () => {
  const edits: [string, string][] = [['paid: "self.total", note', 'paid: "self.total + 1", note'], ['set: #{ paid: "input.amount" }', 'set: #{ paid: "input.amount + 1" }']];
  assert.deepEqual(seenOf(payDiff(CASH, edits).m.fields), [['Invoice.Pay', 'scenarios', ['cash']], ['Invoice.PayByInsurance', 'possible', []]]);
  const source: [string, string][] = [['  @branch(#{ name: "full"', '  @eventField(Paid, "amount", "input.amount + 1")\n  @branch(#{ name: "full"'], ['  @branch(#{ to: PayStatus.Done, set', '  @eventField(Paid, "amount", "input.amount + 2")\n  @branch(#{ to: PayStatus.Done, set']];
  assert.deepEqual(seenOf(payDiff(POLICY, source).m.eventFields), [['Invoice.Pay', 'possible', []], ['Invoice.PayByInsurance', 'scenarios', ['policy']]]);
  // сценарий прошёл другую ветку, соседний вход — изменённую
  const near = payDiff(PART, [['paid: "self.total", note', 'paid: "self.total + 1", note']], 'neighbours').m.fields;
  assert.deepEqual(near.map((f: any) => [f.operation, f.seen.level, f.seen.scenarios]), [['Invoice.Pay', 'neighbours', []]]);
});

// ---------- соседний вход подтверждает именно то событие, которое на нём изменилось (T4) ----------
const SETTLED = replace(PAY, ['@event model Paid { invoiceId: string; amount: int32; }', '@event model Paid { invoiceId: string; amount: int32; }\n@event model Settled { invoiceId: string; amount: int32; }'],
  [`note: "'полная'" }, emits: #["Paid"]`, `note: "'полная'" }, emits: #["Paid", "Settled"]`],
  ['  @branch(#{ name: "full"', '  @eventField(Paid, "amount", "input.amount") @eventField(Settled, "amount", "self.total")\n  @branch(#{ name: "full"']);
const NOT_SETTLED: [string, string][] = [['emits: #["Paid", "Settled"]', 'emits: #["Paid"]'], [' @eventField(Settled, "amount", "self.total")', '']], PLUS: [string, string] = ['@eventField(Paid, "amount", "input.amount")', '@eventField(Paid, "amount", "input.amount + 1")'];
const eventsSeen = (m: any) => [...m.moments.map((x: any) => [x.event, x.operation, x.seen.level]), ...m.eventFields.map((x: any) => [`${x.event}.${x.field}`, x.operation, x.seen.level])];
test('событие на соседнем входе: сумма одного события не подтверждает публикацию другого; полная оплата — подтверждает (T4)', () => {
  // ветка полной оплаты ждёт пометку, которой в данных сценария нет: соседние входы до неё не доходят
  const unreachable = replace(SETTLED, [`when: "${WHEN}"`, `when: "${WHEN} && self.note == 'срочно'"`]);
  const far = payDiff(PART, [...NOT_SETTLED, PLUS], 'neighbours', unreachable);
  assert.ok(far.behavior.differences.length > 0);
  assert.deepEqual(eventsSeen(far.m), [['Settled', 'Invoice.Pay', 'possible'], ['Paid.amount', 'Invoice.Pay', 'scenarios']]);
  // на сценарии видна только сумма, а граница полной оплаты среди соседних входов есть
  const near = payDiff(PART, [...NOT_SETTLED, PLUS], 'neighbours', SETTLED);
  assert.deepEqual(eventsSeen(near.m), [['Settled', 'Invoice.Pay', 'neighbours'], ['Paid.amount', 'Invoice.Pay', 'scenarios']]);
  assert.ok(near.behavior.differences.some((d: any) => d.events?.some((e: any) => e.event === 'Settled' && e.kind === 'disappeared')), JSON.stringify(near.behavior.differences));
});
test('событие на соседнем входе: одинаковые поля разных событий и вложенный вызов — у своей операции (T4)', () => {
  // amount есть у обоих событий, изменился только у Settled
  const own = payDiff(PART, [['@eventField(Settled, "amount", "self.total")', '@eventField(Settled, "amount", "self.total + 1")'], ['paid: "self.paid + input.amount", note', 'paid: "self.paid + input.amount + 1", note']], 'neighbours', SETTLED);
  assert.deepEqual(eventsSeen(own.m), [['Settled.amount', 'Invoice.Pay', 'neighbours']]);
  // Accept вызывает PayByInsurance: различие — у вызванной команды, у Pay — только возможное
  const nested = payDiff(DESK, [['set: #{ paid: "self.total", note: "\'полная\'" }, emits: #["Paid", "Settled"]', 'set: #{ paid: "self.total", note: "\'полная\'" }, emits: #["Settled"]'], MOMENTS[1]!], 'neighbours', SETTLED);
  assert.deepEqual(eventsSeen(nested.m), [['Paid', 'Invoice.Pay', 'possible'], ['Paid', 'Invoice.PayByInsurance', 'scenarios']]);
  assert.ok(nested.m.moments[1].seen.neighbours > 0 && nested.m.moments[0].seen.neighbours === 0);
});
test('отказ в одной из версий — не изменение публикации; перестановка событий — не новое значение (T4)', () => {
  const { m } = payDiff(CASH, [['  @by(Actor.Boss) @from(PayStatus.Open) @forbidden(PayStatus.Part, Closed)', '  @by(Actor.System) @from(PayStatus.Open) @forbidden(PayStatus.Part, Closed)'], ...NOT_SETTLED], 'scenarios', SETTLED);
  assert.deepEqual([m.rights.map((r: any) => [r.operation, r.seen.level]), eventsSeen(m)], [[['Invoice.Pay', 'scenarios']], [['Settled', 'Invoice.Pay', 'possible']]]);
  const e = (name: string, amount: number) => ({ name, data: { amount } });
  assert.deepEqual(eventChanges([e('A', 1), e('B', 2)], [e('B', 2), e('A', 1)]), [{ event: 'A', kind: 'order' }]);
  assert.deepEqual(eventChanges([e('A', 1), e('A', 2)], [e('A', 2), e('A', 1)]), [{ event: 'A', kind: 'order' }]);
  assert.deepEqual(eventChanges([e('A', 1), e('A', 2)], [e('A', 1), e('A', 3), e('B', 1)]), [{ event: 'A', kind: 'data', field: 'amount' }, { event: 'B', kind: 'appeared' }]);
  assert.deepEqual(eventChanges([e('A', 1)], [e('A', 1), e('A', 1)]), [{ event: 'A', kind: 'count' }]);
});

// ---------- индексы, CHECK, SQL-дополнения, переименования, выпущенные файлы (этап E) ----------
test('schemaObjects: индексы и CHECK из DDL; скобки и кавычки внутри условия; UNIQUE без условия — среди ключей', () => {
  const o = schemaObjects(`CREATE TABLE doc (id text, s text NOT NULL CONSTRAINT doc_s CHECK (s IN ('a)', 'it''s (')), n int);
CREATE INDEX i1 ON doc (n DESC);
CREATE UNIQUE INDEX u1 ON doc (n);
CREATE UNIQUE INDEX u2 ON doc (n) WHERE n > 0;
CREATE UNIQUE INDEX u3 ON doc (lower(s));
ALTER TABLE doc ADD CONSTRAINT doc_n CHECK (n > 0 AND (n < 5));`);
  assert.deepEqual([...o.get('doc')!], [['CHECK doc_s', "s IN ('a)', 'it''s (')"], ['INDEX i1', '(n DESC)'], ['UNIQUE INDEX u2', '(n) WHERE n > 0'], ['UNIQUE INDEX u3', '(lower(s))'], ['CHECK doc_n', 'n > 0 AND (n < 5)']]);
  const [t] = ddlDiff('CREATE TABLE a (x int); CREATE INDEX i ON a (x);', 'CREATE TABLE a (x int); CREATE INDEX i ON a (x) WHERE x > 1;');
  assert.deepEqual(t.fields, [{ kind: 'changed', field: 'INDEX i', before: '(x)', after: '(x) WHERE x > 1' }]);
});

test('таблицы: индекс, CHECK, SQL-дополнение и переименование; решение в next.yaml подтверждает его', () => {
  const dir = base();
  const git = (...a: string[]) => assert.equal(run(dir, 'git', '-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...a).status, 0);
  mkdirSync(join(dir, 'storage'));
  writeFileSync(join(dir, 'storage/extra.sql'), 'CREATE INDEX doc_low ON doc (lower(title));\nCREATE VIEW big AS SELECT * FROM doc;\n');
  git('add', '-f', 'storage'); git('commit', '-qm', 'sql');
  writeFileSync(join(dir, 'storage/extra.sql'), 'CREATE INDEX doc_low ON doc (upper(title));\n');
  writeFileSync(join(dir, 'storage/more.sql'), 'CREATE INDEX doc_two ON doc (size, title);\n');
  write(dir, replace(MODEL, ['  note?: string;\n', '  comment?: string;\n'], ['@label("Документ")\n', '@label("Документ")\n@indexBy(#["-size"])\n@invariant("size-ok", "self.size >= 0", #{ database: true })\n']));
  const { s, html } = diff(dir);
  const [t] = s.schema.tables, kinds = t.fields.map((f: any) => [f.kind, f.field.split(' ')[0]]);
  assert.ok(kinds.some(([k, f]: any) => k === 'added' && f === 'INDEX') && kinds.some(([k, f]: any) => k === 'added' && f === 'CHECK'), JSON.stringify(t.fields));
  assert.deepEqual(s.schema.renames.map((r: any) => [r.from, r.to, r.single, r.confirmed]), [['Doc.note', 'comment', true, undefined]]);
  assert.deepEqual(s.schema.sql.map((x: any) => [x.kind, x.file, x.added.length, x.removed.length]), [['changed', 'extra.sql', 1, 1], ['added', 'more.sql', 1, 0]]);
  assert.match(html, /Анализ неполный/);
  mkdirSync(join(dir, 'migrations'), { recursive: true });
  writeFileSync(join(dir, 'migrations/next.yaml'), 'rename: { Doc.note: comment }\n');
  assert.equal(diff(dir).s.schema.renames[0].confirmed, true);
});

test('выпущенные файлы: отличие генератора отделено от изменения модели; нет файла — причина', () => {
  const dir = base(), api = join(dir, 'go/api/zz_openapi.json');
  mkdirSync(join(dir, 'go'), { recursive: true });
  const emit = () => { const r = run(dir, process.execPath, join(TOOLS, 'src/emit-http.ts')); assert.equal(r.status, 0, r.stderr); };
  emit();
  const released = readFileSync(api, 'utf8'), old = JSON.parse(released);
  const gone = Object.keys(old.paths).find(p => /close/.test(p))!;
  delete old.paths[gone];   // прежняя версия инструментов этот маршрут не выпускала
  writeFileSync(api, JSON.stringify(old));
  for (const a of [['add', '-f', 'go/api/zz_openapi.json'], ['commit', '-qm', 'api']]) assert.equal(run(dir, 'git', '-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...a).status, 0);
  writeFileSync(api, released);
  const { s, html } = diff(dir), of = (x: any, f: string) => x.artifacts.find((a: any) => a.file.endsWith(f));
  assert.deepEqual(s.http.compatible, []);
  assert.ok(of(s, 'openapi.json').toolsOnly.some((x: string) => x.includes('close')), JSON.stringify(s.artifacts));
  assert.match(of(s, 'schema.sql').skipped, /в ревизии базы нет файла/);
  assert.match(html, /id="artifacts"/);
  // модель изменилась, а gen не выполнен
  write(dir, replace(MODEL, ['  note?: string;\n', '']));
  assert.ok(of(diff(dir).s, 'openapi.json').notReleased.length > 0);
});

test('diff --report-dir: число сводки — место в отчёте команды; чужая операция с тем же событием не попадает; невыполненное — не ноль (S1)', () => {
  const dir = base(PROFILE, PAY, (CASH + PART + POLICY).replace(/ \} \}$/gm, ', events: [Paid] } }'));
  write(dir, replace(PAY, [`"${WHEN}"`, '"self.paid + input.amount >= self.total - 50"']));
  const snapshot = readFileSync(join(dir, 'out/model.ir.json'), 'utf8');
  const r = cli(dir, 'diff', '--base', 'HEAD', '--budget', '20', '--report-dir', 'rep', '--json');
  assert.equal(r.status, 0, r.stdout.slice(0, 3000) + r.stderr);
  assert.equal(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'), snapshot, 'снимок модели не меняется');
  const read = (f: string) => JSON.parse(readFileSync(join(dir, 'rep', f), 'utf8')), rep = read('report.json');
  assert.deepEqual(rep.commands.map((c: any) => c.command), ['Invoice.Pay']);
  const sections = Object.fromEntries(rep.commands[0].sections.map((s: any) => [s.id, s]));
  assert.deepEqual(sections.scenarios.items.map((x: any) => x.scenario), []);
  assert.ok(sections.neighbours.items.length);
  assert.deepEqual([sections.coverage.status, sections.coverage.numbers.map((n: any) => n.value)], ['done', [sections.coverage.items.length, 0]]);
  assert.ok(sections.coverage.items.length);
  for (const s of rep.commands[0].sections) assert.doesNotMatch(JSON.stringify(s.items), /policy|PayByInsurance/, s.id);
  for (const s of rep.commands[0].sections) {
    const saved = s.file && read(s.file);
    // тот же отчёт даёт сама команда
    if (s.status === 'done') assert.deepEqual(JSON.parse(cli(dir, ...s.run.replace('npx specscript ', '').split(' ')).stdout).result, saved.result, s.run);
    for (const n of s.numbers) {
      const [, path, op] = /^(.*?)(?:\[operation=(.*)\])?$/.exec(n.path)!;
      let v: any = path.split('.').reduce((x: any, k: string) => x[k], saved);
      if (op) v = v.filter((x: any) => x.operation === op);
      assert.equal(Array.isArray(v) ? v.length : v, n.value, `${s.id}: ${n.path}`);
    }
  }
  assert.deepEqual([rep.metrics.status, rep.metrics.numbers], ['skipped', []]);
  // сценарий больше не проходит: пробелы покрытия не посчитаны, причина названа
  write(dir, replace(PAY, [`"${WHEN}"`, '"self.paid + input.amount >= self.total - 80"']));
  cli(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios', '--report-dir', 'rep');
  const after = Object.fromEntries(read('report.json').commands[0].sections.map((s: any) => [s.id, s]));
  assert.deepEqual(after.scenarios.items.map((x: any) => x.scenario), ['part']);
  assert.deepEqual([after.coverage.status, after.coverage.numbers, after.neighbours.status, after.guarantees.status], ['failed', [], 'skipped', 'skipped']);
  assert.match(after.coverage.reason, /\(part\)/);
  assert.match(readFileSync(join(dir, 'rep/report.html'), 'utf8'), /не выполнено<\/b>: сценарии не проходят/);
  assert.equal(JSON.parse(cli(dir, 'diff', '--base', 'HEAD', '--against', 'q.json', '--json').stdout).diagnostics[0].code, 'cli.option');
});

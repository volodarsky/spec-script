// Читаемый вид (1.9.0): опись адресов, факты, тексты и граф книги сценариев.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pageInventory, problems } from './reading/inventory.ts';
import { buildBook, readSpecFiles, type Book } from './reading/book.ts';
import { recordFacts, targetOf, valuesFacts } from './reading/facts.ts';
import { loadIR } from './lib.ts';
import { shownValue, moneyText, momentText } from './labels.ts';

const ROOT = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
// книга проекта: IR из out/ (его свежесть проверяет verify), сценарии — из spec/ заново
const bookOf = (project: string, timezone = 'Europe/Moscow'): Book =>
  buildBook(loadIR(ROOT(`${project}/out/model.ir.json`)), readSpecFiles(ROOT(project)), { project: { name: project.split('/').pop(), timezone } } as any);
const baseline = (name: string) => JSON.parse(readFileSync(new URL(`./testdata/reading-1.8/${name}.json`, import.meta.url), 'utf8'));

test('опись страниц: id, явные якоря, заголовки, внутренние ссылки; повторы и битые ссылки, кириллица в адресе', () => {
  const a = pageInventory('<h2 id="содержание">Содержание</h2><a id="sc-x"></a><h3 id="a&amp;b">A &amp; <code>B</code></h3>' +
    '<a href="#sc-x">x</a><a href="#%D1%81%D0%BE%D0%B4%D0%B5%D1%80%D0%B6%D0%B0%D0%BD%D0%B8%D0%B5">c</a><a href="b.html#y">y</a>' +
    '<a href="https://example.org/#z">ext</a><a href="../spec/a.yaml">src</a><a href="#нет">bad</a><p id="sc-x"></p>');
  assert.deepEqual(a.ids, ['содержание', 'sc-x', 'a&b', 'sc-x']);
  assert.deepEqual(a.explicit, ['sc-x']);
  assert.deepEqual(a.headings, [{ level: 2, id: 'содержание', text: 'Содержание' }, { level: 3, id: 'a&b', text: 'A & B' }]);
  assert.deepEqual(a.links, ['#sc-x', '#%D1%81%D0%BE%D0%B4%D0%B5%D1%80%D0%B6%D0%B0%D0%BD%D0%B8%D0%B5', 'b.html#y', '#нет']);
  const b = pageInventory('<h1 id="y">Y</h1><a href="a.html">a</a><a href="c.html#q">c</a>');
  assert.deepEqual(problems({ 'a.html': a, 'b.html': b }), { duplicates: ['a.html: sc-x'], broken: ['a.html: #нет', 'b.html: c.html#q'] });
});

test('книга: главы, разделы и страницы в авторском порядке, три вида действий, индекс операций; якоря 1.8 (D02)', () => {
  for (const [project, name, n, reads] of [['examples/vetclinic', 'vetclinic', 222, 14], ['tools/lab', 'lab', 188, 1]] as const) {
    const b = bookOf(project);
    assert.equal(b.pages.length, n);
    assert.equal(b.pages.filter(p => p.kind === 'read').length, reads);
    assert.ok(b.pages.every(p => p.aggregate && b.ir.aggregates[p.aggregate]), 'операция каждого примера — в модели');
    assert.ok(b.pages.every(p => p.path.startsWith('spec/') && !p.path.includes(ROOT(''))), 'путь — относительно проекта');
    // адреса глав, разделов и сценариев — те же, что в 1.8 (scenarios.html)
    const old = baseline(name)['scenarios.html'].explicit as string[];
    const now = [...b.chapters.flatMap(c => [c.anchor, ...c.sections.filter(s => s.pages.length).map(s => s.anchor)]), ...b.pages.map(p => p.anchor)];
    assert.deepEqual([...new Set(now)].sort(), old.filter(a => a !== 'содержание').sort());
    // главы — по имени файла (код символов), внутри — порядок файла; индекс — все страницы по разу
    assert.deepEqual(b.chapters.map(c => c.path), [...b.chapters.map(c => c.path)].sort((x, y) => (x < y ? -1 : 1)));
    assert.deepEqual([...b.byKey.values()].flat().map(p => p.id).sort(), b.pages.map(p => p.id).sort());
    for (const p of b.pages) assert.equal(b.byId.get(p.id), p);
  }
  const vet = bookOf('examples/vetclinic');
  assert.deepEqual(vet.byKey.get('Invoice.Pay')!.map(p => p.id).slice(0, 2), ['inv/pay-part', 'inv/pay-min']);
  const r = vet.byId.get('inv/read-owner')!;
  assert.deepEqual([r.kind, r.key, r.actor], ['read', 'Invoice.read', 'Owner']);
  const q = vet.byId.get('inv/revenue')!;
  assert.deepEqual([q.kind, q.aggregate, q.operation], ['query', 'Invoice', q.scenario.query!.view]);
  assert.equal(vet.project.timezone, 'Europe/Moscow');
});

const frozen = <T>(x: T): T => { if (x && typeof x === 'object') { for (const v of Object.values(x)) frozen(v); Object.freeze(x); } return x; };

test('факты: слои instantiate с источником, расчёт @derived с единицей, null, @scale, вход не меняется; цель действия (D03)', () => {
  const vet = bookOf('examples/vetclinic');
  const pay = vet.byId.get('inv/pay-change')!;
  frozen(pay.scenario);   // запись сценария не меняется ни фактами, ни целью
  const t = targetOf(vet.ir, pay)!;
  assert.deepEqual([t.type, t.index, t.id, t.byDefault], ['Invoice', 0, 'invoice_1', undefined]);
  const { facts, state } = recordFacts(vet.ir, 'Invoice', t.record);
  const f = (k: string) => facts.find(x => x.name === k)!;
  assert.deepEqual([f('id').origin, f('id').explicit], ['given', true]);
  assert.deepEqual([f('total').value, f('total').origin, f('total').sample, f('total').explicit, f('total').type.unit], [230000, 'sample', 'base', false, 'kopeck']);
  assert.deepEqual([f('paid').value, f('paid').origin, f('paid').sample], [100000, 'sample', 'PartiallyPaid']);
  assert.deepEqual([f('status').value, f('status').origin], ['PartiallyPaid', 'given']);
  const rest = f('remaining');
  assert.deepEqual([rest.value, rest.origin, rest.formula, rest.operands, rest.type], [130000, 'calculated', 'self.total - self.paid', ['total', 'paid'], { type: 'int', unit: 'kopeck' }]);
  assert.equal(state.paid, 100000);
  // отказ рядом: без явного id и времени — id из образца, не из соседнего примера
  const over = vet.byId.get('inv/overpay-limit')!;
  assert.equal(targetOf(vet.ir, over)!.id, '00000000-0000-7000-8000-000000000001');
  assert.equal(over.at, undefined);
  // фабрика и запрос — цели нет; чтение — запись с id чтения
  const factory = vet.pages.find(p => p.kind === 'command' && (vet.ir.aggregates[p.aggregate!] as any).commands[p.operation].factory)!;
  assert.equal(targetOf(vet.ir, factory), undefined);
  assert.equal(targetOf(vet.ir, vet.byId.get('inv/revenue')!), undefined);
  const read = vet.byId.get('inv/read-owner')!;
  assert.equal(targetOf(vet.ir, read)!.id, read.scenario.read!.id);
  // несколько записей: on — нужная, без on — первая по правилу языка (отмечено)
  const two = (on?: string) => ({ ...pay, ...(on ? { on } : {}), scenario: { ...pay.scenario, given: { Invoice: [{ id: 'a', status: 'Issued' }, { id: 'b', status: 'Issued' }] } } as any });
  assert.deepEqual([targetOf(vet.ir, two('b'))!.index, targetOf(vet.ir, two('b'))!.byDefault], [1, undefined]);
  assert.deepEqual([targetOf(vet.ir, two())!.index, targetOf(vet.ir, two())!.byDefault], [0, true]);
  assert.equal(targetOf(vet.ir, two('нет')), undefined);
  // null в given удаляет значение образца: факт «нет значения» из сценария
  const lab = bookOf('tools/lab');
  const ct = lab.pages.flatMap(p => p.scenario.given.Period ?? []).find(d => d.regionId === null)!;   // образец Period задаёт регион
  assert.equal((lab.ir.aggregates.Period as any).examples.base.regionId, 'msk');
  const reg = recordFacts(lab.ir, 'Period', frozen(ct));
  assert.deepEqual(pick(reg.facts.find(x => x.name === 'regionId')!), { raw: null, absent: true, origin: 'given', explicit: true });
  assert.ok(!('regionId' in reg.state));
  // @scale: «60.00» в given — 6000, исходная запись сохранена
  const lot = lab.byId.get('lot/heavy')!.scenario.given.Lot[0];
  const tons = recordFacts(lab.ir, 'Lot', lot).facts.find(x => x.name === 'tons')!;
  assert.deepEqual([tons.raw, tons.value, tons.type.scale], [lot.tons, 6000, 2]);
  assert.deepEqual(valuesFacts(lab.ir, 'Lot.HeavyLots', { minTons: '50,00' }, { minTons: { type: 'int', scale: 2 } }, 'input').map(x => [x.raw, x.value, x.origin]), [['50,00', 5000, 'input']]);
});
const pick = (f: any) => ({ raw: f.raw, absent: f.absent, origin: f.origin, explicit: f.explicit });

test('значения для людей: копейки, @scale (целое и запись), момент в поясе проекта, дата без сдвига, пустые и отсутствующие (D04a)', () => {
  const vet = bookOf('examples/vetclinic');
  const ir = vet.ir, money = { type: 'int', unit: 'kopeck' }, o = { timezone: 'Europe/Moscow' };
  assert.deepEqual([0, 1, 230000, 140001, -500, 123456789].map(v => shownValue(ir, money, v)), ['0 ₽', '0,01 ₽', '2 300 ₽', '1 400,01 ₽', '−5 ₽', '1 234 567,89 ₽']);
  assert.equal(moneyText(9007199254740991n * 10n), '900 719 925 474 099,1 ₽'.replace('099,1', '099,10'));
  assert.deepEqual([[2, 6000], [2, '60,00'], [2, '60.5'], [1, 125], [1, 80], [2, 12025]].map(([n, v]) => shownValue(ir, { type: 'int', scale: n }, v)), ['60,00', '60,00', '60,50', '12,5', '8,0', '120,25']);
  assert.equal(shownValue(ir, { type: 'int', unit: 'kg' }, 5), '5 kg');   // единица — как объявлена, без догадок
  assert.equal(shownValue(ir, { type: 'int' }, 0), '0');
  assert.equal(shownValue(ir, { type: 'utcDateTime' }, '2026-11-10T07:50:00Z', o), '10.11.2026 10:50');
  assert.equal(shownValue(ir, { type: 'utcDateTime' }, '2026-11-10T21:30:05Z', o), '11.11.2026 00:30:05');
  assert.equal(shownValue(ir, { type: 'utcDateTime' }, '2026-11-10T07:50:00Z'), '10.11.2026 07:50');   // по умолчанию UTC
  assert.equal(momentText('2026-11-10'), '2026-11-10');
  assert.equal(shownValue(ir, { type: 'plainDate' }, '2026-03-01', { timezone: 'Pacific/Kiritimati' }), '01.03.2026');
  assert.deepEqual(['', null, undefined, [], {}, false, true].map(v => shownValue(ir, undefined, v)),
    ['пустая строка («»)', 'нет значения', 'не задано', 'пустой список', 'пустой набор', 'нет', 'да']);
  assert.deepEqual(['', null, []].map(v => shownValue(ir, undefined, v, { lang: 'en' })), ['empty string ("")', 'no value', 'empty list']);
  assert.equal(shownValue(ir, { type: 'enum', enum: 'PaymentMethod' }, 'Cash'), ir.labels!['PaymentMethod.Cash']);
  assert.equal(shownValue(ir, { type: 'enum', enum: 'Нет' }, 'Code'), 'Code');
  const pay = shownValue(ir, { type: 'model', model: 'Payment' }, { method: 'Card', amount: 100000, paidAt: '2026-11-10T07:45:00Z' }, o);
  assert.equal(pay, `${ir.labels!['Payment.method'] ?? 'method'}: ${ir.labels!['PaymentMethod.Card']} · ${ir.labels!['Payment.amount'] ?? 'amount'}: 1 000 ₽ · ${ir.labels!['Payment.paidAt'] ?? 'paidAt'}: 10.11.2026 10:45`);
});

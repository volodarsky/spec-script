// Читаемый вид (1.9.0): опись адресов, факты, тексты и граф книги сценариев.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pageInventory, problems } from './reading/inventory.ts';
import { buildBook, readSpecFiles, type Book } from './reading/book.ts';
import { loadIR } from './lib.ts';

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

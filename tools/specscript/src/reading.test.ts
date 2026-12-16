// Читаемый вид (1.9.0): опись адресов, факты, тексты и граф книги сценариев.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageInventory, problems } from './reading/inventory.ts';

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

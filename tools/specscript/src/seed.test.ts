import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCSV, seedSQL } from './seed.ts';

// модель ветклиники: справочник услуг (PriceItem, dict_service: код по @codePattern, цена — обязательное число)
const VET = new URL('../../../examples/vetclinic/out/', import.meta.url);
const ir = JSON.parse(readFileSync(new URL('model.ir.json', VET), 'utf8')), rel = JSON.parse(readFileSync(new URL('model.rel.json', VET), 'utf8'));

test('seed: строки справочника — INSERT … ON CONFLICT (код) DO NOTHING; статус, порядок, необязательные — по умолчанию', () => {
  const r = seedSQL(ir, rel, { PriceItem: [{ id: 'exam', title: 'Осмотр', price: 150000 }, { id: 'xray', title: 'Рентген', price: '320000', status: 'Inactive', description: "снимок 'в двух проекциях'" }] });
  assert.deepEqual(r.problems, []);
  const s = r.sql.join('\n');
  assert.match(s, /^-- PriceItem: 2 строк\(и\)/);
  assert.ok(s.includes('INSERT INTO dict_service (code, is_active, title, sort_order, description, valid_from, valid_to, price, needs_consent, lab_test) VALUES'), s);
  assert.ok(s.includes("  ('exam', TRUE, 'Осмотр', 1, NULL, NULL, NULL, 150000, NULL, NULL)"), s);
  assert.ok(s.includes("  ('xray', FALSE, 'Рентген', 2, 'снимок ''в двух проекциях''', NULL, NULL, 320000, NULL, NULL)"), s);
  assert.ok(s.endsWith('ON CONFLICT (code) DO NOTHING;'), s);
});

test('seed: ошибки — понятным списком', () => {
  const r = seedSQL(ir, rel, {
    PriceItem: [{ id: 'Exam', title: 'Осмотр', price: 1 }, { id: 'a', title: 'x', price: 'дорого' }, { id: 'a', title: 'y', price: 1 }, { title: 'z', price: 1, colour: 'red' }, { id: 'b', title: 'w' }],
    Species: [{ id: 'dog', title: 'собака' }],
    Nope: [{ id: 'x' }],
  });
  for (const s of ['PriceItem[1]: код Exam не по формату ^[a-z][a-z0-9_]*$', 'PriceItem[2].price: "дорого" — нужно целое число', 'PriceItem[3]: код a повторяется',
    'PriceItem[4]: поля colour у PriceItem нет', 'PriceItem[4]: нет id', 'PriceItem[5]: нет обязательного поля price',
    'Species: значения справочника-перечисления задаёт модель', 'Nope: такого справочника'])
    assert.ok(r.problems.some(p => p.includes(s)), `нет «${s}» в\n${r.problems.join('\n')}`);
});

test('seed: CSV — запятая или точка с запятой, кавычки, пустая ячейка — значения нет', () => {
  assert.deepEqual(parseCSV('id;title;price\nexam;"Осмотр; первичный";150000\r\nxray;"Рентген ""2"" проекции";\n'),
    [{ id: 'exam', title: 'Осмотр; первичный', price: '150000' }, { id: 'xray', title: 'Рентген "2" проекции', price: '' }]);
  assert.deepEqual(parseCSV('id,title\na,b\n'), [{ id: 'a', title: 'b' }]);
});

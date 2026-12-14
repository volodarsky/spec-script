// @scale(n): запись в сценариях, вид для людей, YAML и сравнение API.
// node --test src/scale.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scaledValue, formatScaled, scaledText } from './scale.ts';
import { celValue, parseScenarioYaml } from './lib.ts';
import { planApi, planEvents } from './evolve.ts';

test('запись значения: целое — как есть, с запятой или точкой — × 10^n', () => {
  assert.deepEqual(scaledValue(2, 6000), { value: 6000 });
  assert.deepEqual(scaledValue(2, '60,00'), { value: 6000 });
  assert.deepEqual(scaledValue(2, '60.5'), { value: 6050 });
  assert.deepEqual(scaledValue(2, 60.5), { value: 6050 });
  assert.deepEqual(scaledValue(2, '-0,07'), { value: -7 });
  assert.deepEqual(scaledValue(2, '1 200,50'), { value: 120050 });
  assert.deepEqual(scaledValue(3, '0.125'), { value: 125 });
  assert.match((scaledValue(2, '60,001') as any).error, /знаков после запятой больше 2/);
  assert.match((scaledValue(2, 0.125) as any).error, /знаков после запятой больше 2/);
  assert.match((scaledValue(2, '6000') as any).error, /без запятой/);
  assert.deepEqual(scaledValue(2, 'abc'), { value: 'abc' });   // не число — сравнение покажет расхождение
});

test('граница @scale(2): обе крайние суммы точны, лишняя копейка отклоняется', () => {
  for (const sign of ['', '-']) {
    const yaml = parseScenarioYaml(`limit: ${sign}90071992547409.91\noutside: ${sign}90071992547409.92\n`);
    const amount = sign ? Number.MIN_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
    assert.deepEqual(scaledValue(2, yaml.limit), { value: amount });
    assert.deepEqual(scaledValue(2, formatScaled(2, amount)), { value: amount });
    assert.ok('error' in scaledValue(2, yaml.outside));
  }
});

test('вид для людей: запятая, n знаков, разряды узким пробелом от пяти цифр', () => {
  assert.equal(formatScaled(2, 6000), '60,00');
  assert.equal(formatScaled(2, -9223372036854775808n), '-92 233 720 368 547 758,08');
  assert.equal(formatScaled(2, 7), '0,07');
  assert.equal(formatScaled(2, -7), '-0,07');
  assert.equal(formatScaled(2, 123456), '1234,56');
  assert.equal(formatScaled(2, 1234567), '12 345,67');
  assert.equal(formatScaled(1, 1234567890), '123 456 789,0');
  assert.equal(scaledText(2, '60.5'), '60,50');
  assert.equal(scaledText(2, 'x'), 'x');
});

test('целые CEL: точные промежуточные значения допустимы, неточный результат не округляется', () => {
  assert.equal(celValue('9007199254740993 - 9007199254740992', {}), 1);
  assert.equal(celValue('input.n + 1', { input: { n: 9007199254740990 } }), Number.MAX_SAFE_INTEGER);
  assert.throws(() => celValue('input.n + 2', { input: { n: Number.MAX_SAFE_INTEGER } }), /9007199254740993.*точного диапазона/);
  assert.throws(() => celValue(`[{'x': -9007199254740993}]`, {}), /-9007199254740993.*точного диапазона/);
  assert.throws(() => celValue('input.n == 0', { input: { n: 2 ** 53 } }), /точного диапазона/);
});

test('YAML сценариев: дробное без кавычек — запись как в файле', () => {
  assert.deepEqual(parseScenarioYaml('a: 60.00\nb: 6000\nc: "60.00"\nd: [1.50, -2.0]\ne: 1e3\n'),
    { a: '60.00', b: 6000, c: '60.00', d: ['1.50', '-2.0'], e: 1000 });
});

test('API: x-scale добавлен — совместимо, изменён или убран — несовместимо', () => {
  const api0 = JSON.parse(readFileSync(new URL('testdata/openapi.json', import.meta.url), 'utf8'));
  const withScale = (n: number | undefined) => {
    const a = structuredClone(api0), p = a.components.schemas.PaymentView.properties;
    if (n) p.amount = { ...p.amount, 'x-scale': n, description: 'пояснение' };
    return a;
  };
  assert.deepEqual(planApi(withScale(undefined), withScale(2)), { breaking: [], compatible: ['PaymentView.amount: число с фиксированной точкой (x-scale: 2)'] });
  assert.deepEqual(planApi(withScale(2), withScale(3)).breaking, ['PaymentView.amount: масштаб числа изменился (x-scale: 2 → 3) — прежние значения значат другое']);
  assert.deepEqual(planApi(withScale(2), withScale(undefined)).breaking, ['PaymentView.amount: масштаб числа изменился (x-scale: 2 → нет) — прежние значения значат другое']);
  // параметр представления
  const view = (schema: any) => ({ ...api0, paths: { ...api0.paths, '/x': { get: { parameters: [{ name: 'min', in: 'query', required: true, schema }], responses: {} } } } });
  const int = { type: 'integer', format: 'int64' };
  assert.deepEqual(planApi(view(int), view({ ...int, 'x-scale': 2, description: 'd' })), { breaking: [], compatible: ['GET /x: параметр min: число с фиксированной точкой (x-scale: 2)'] });
  assert.deepEqual(planApi(view({ ...int, 'x-scale': 2, description: 'd' }), view({ ...int, 'x-scale': 1, description: 'e' })).breaking,
    ['GET /x: параметр min: масштаб числа изменился (x-scale: 2 → 1) — прежние значения значат другое']);
  // событие
  const ev0 = JSON.parse(readFileSync(new URL('testdata/asyncapi.json', import.meta.url), 'utf8'));
  const ev = structuredClone(ev0);
  ev.components.schemas.InvoicePaid.properties.paidAmount['x-scale'] = 2;
  assert.deepEqual(planEvents(ev, ev0).breaking, ['событие InvoicePaid.paidAmount: масштаб числа изменился (x-scale: 2 → нет) — прежние значения значат другое']);
});

test('@unit: x-unit в схеме — пояснение к тому же целому; появилась или убрана — совместимо, другая — несовместимо', async () => {
  const { schemaOf } = await import('./schema.ts');
  assert.deepEqual(schemaOf({ type: 'int', unit: 'RUB' }, n => n), { type: 'integer', format: 'int64', 'x-unit': 'RUB' });
  assert.equal(schemaOf({ type: 'int', unit: 't', scale: 2 }, n => n)['x-unit'], 't');
  const api0 = JSON.parse(readFileSync(new URL('testdata/openapi.json', import.meta.url), 'utf8'));
  const withUnit = (u: string | undefined) => {
    const a = structuredClone(api0), p = a.components.schemas.PaymentView.properties;
    if (u) p.amount = { ...p.amount, 'x-unit': u };
    return a;
  };
  assert.deepEqual(planApi(withUnit(undefined), withUnit('RUB')), { breaking: [], compatible: ['PaymentView.amount: единица RUB (x-unit)'] });
  assert.deepEqual(planApi(withUnit('RUB'), withUnit(undefined)), { breaking: [], compatible: ['PaymentView.amount: единица RUB убрана (x-unit)'] });
  // TypeScript: тот же number, единица — в комментарии поля
  const { tsClient } = await import('./emit-ts.ts');
  const ts = tsClient(withUnit('RUB'), { aggregates: {}, enums: {}, types: {}, events: {}, errors: [] })['zz_api.ts'];
  assert.match(ts, /\/\*\* Единица: RUB\. \*\/\n\s+amount\??: number/);
  assert.deepEqual(planApi(withUnit('RUB'), withUnit('USD')).breaking, ['PaymentView.amount: единица изменилась (x-unit: RUB → USD) — прежние значения значат другое']);
});

test('evolve: аннотации элемента списка — на каждом уровне отдельно от формы, с путём «[]» (09)', () => {
  const api0 = JSON.parse(readFileSync(new URL('testdata/openapi.json', import.meta.url), 'utf8'));
  const int = { type: 'integer', format: 'int64' };
  // ответ (…View), запрос (…Request), событие; элемент и элемент элемента
  const api = (schema: any, name = 'PaymentView') => {
    const a = structuredClone(api0);
    a.components.schemas[name] = { type: 'object', properties: { prices: schema }, required: ['prices'] };
    return a;
  };
  const list = (item: any) => ({ type: 'array', items: item });
  for (const name of ['PaymentView', 'PayRequest']) {
    assert.deepEqual(planApi(api(list(int), name), api(list({ ...int, 'x-unit': 'RUB' }), name)), { breaking: [], compatible: [`${name}.prices[]: единица RUB (x-unit)`] });
    assert.deepEqual(planApi(api(list({ ...int, 'x-unit': 'RUB' }), name), api(list(int), name)), { breaking: [], compatible: [`${name}.prices[]: единица RUB убрана (x-unit)`] });
    assert.deepEqual(planApi(api(list({ ...int, 'x-unit': 'RUB' }), name), api(list({ ...int, 'x-unit': 'USD' }), name)).breaking,
      [`${name}.prices[]: единица изменилась (x-unit: RUB → USD) — прежние значения значат другое`]);
  }
  assert.deepEqual(planApi(api(list(list(int))), api(list(list({ ...int, 'x-unit': 'RUB' })))), { breaking: [], compatible: ['PaymentView.prices[][]: единица RUB (x-unit)'] });
  // не маскируется: смена физического типа вместе с единицей, масштаб элемента, format, enum элемента
  assert.deepEqual(planApi(api(list(int)), api(list({ type: 'string', 'x-unit': 'RUB' }))).breaking, ['PaymentView.prices: тип изменился']);
  assert.deepEqual(planApi(api(list(int)), api(list({ ...int, format: 'int32', 'x-unit': 'RUB' }))).breaking, ['PaymentView.prices: тип изменился']);
  assert.deepEqual(planApi(api(list({ ...int, 'x-scale': 2, description: 'd' })), api(list({ ...int, 'x-scale': 3, description: 'e' }))).breaking,
    ['PaymentView.prices[]: масштаб числа изменился (x-scale: 2 → 3) — прежние значения значат другое']);
  assert.deepEqual(planApi(api(list({ type: 'string', enum: ['a', 'b'] })), api(list({ type: 'string', enum: ['a'] }))).breaking, ['PaymentView.prices: удалены значения b']);
  // параметр запроса — список с единицей элемента
  const view = (schema: any) => ({ ...api0, paths: { ...api0.paths, '/x': { get: { parameters: [{ name: 'ps', in: 'query', required: true, schema }], responses: {} } } } });
  assert.deepEqual(planApi(view(list(int)), view(list({ ...int, 'x-unit': 'RUB' }))), { breaking: [], compatible: ['GET /x: параметр ps[]: единица RUB (x-unit)'] });
  // событие
  const ev0 = JSON.parse(readFileSync(new URL('testdata/asyncapi.json', import.meta.url), 'utf8'));
  const ev = (item: any) => { const e = structuredClone(ev0); e.components.schemas.InvoicePaid.properties.prices = list(item); return e; };
  assert.deepEqual(planEvents(ev(int), ev({ ...int, 'x-unit': 'RUB' })), { breaking: [], compatible: ['событие InvoicePaid.prices[]: единица RUB (x-unit)'] });
  assert.deepEqual(planEvents(ev({ ...int, 'x-unit': 'RUB' }), ev({ ...int, 'x-unit': 'USD' })).breaking,
    ['событие InvoicePaid.prices[]: единица изменилась (x-unit: RUB → USD) — прежние значения значат другое']);
});

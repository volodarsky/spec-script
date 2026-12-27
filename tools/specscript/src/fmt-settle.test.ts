// Форматирование сходится (issue #48): перечисление с длинным и коротким элементами. node --test src/fmt-settle.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatTypeSpec } from '@typespec/compiler';
import { settled } from './fmt-settle.ts';

const tsp = (x: string) => formatTypeSpec(x, { printWidth: 120, endOfLine: 'lf' });
const long = (n: string) => `  @label("Списание не прошло — push") @dictionaryValue(#{ kind: "PAYMENT_FAILED", channel: "PUSH" }) PAYMENT_FAILED_${n},\n`;
const short = (n: string) => `  @label("Списание прошло — push") @dictionaryValue(#{ kind: "PAYMENT_SUCCESS", channel: "PUSH" }) PAYMENT_OK_${n},\n`;

test('длинный и короткий элементы: один вид из любого прохода', async () => {
  const text = `enum E {\n${long('PUSH')}${short('PUSH')}}\n`, once = await tsp(text), twice = await tsp(once);
  assert.notEqual(once, twice, 'форматтер сходится сам: settled больше не нужен');
  const out = await settled(tsp, text);
  assert.deepEqual([await settled(tsp, once), await settled(tsp, twice), await settled(tsp, out)], [out, out, out]);
  assert.equal(out.replace(/\s+/g, ''), text.replace(/\s+/g, ''));
});

test('два вида чередуются — более короткий, из любого из них', async () => {
  const flip = async (x: string) => (x === 'a\n\nb' ? 'a\nb' : 'a\n\nb');
  for (const x of ['a b', 'a\nb', 'a\n\nb']) assert.equal(await settled(flip, x), 'a\nb');
});

test('любой порядок до четырёх элементов сходится и повторно не меняется', async () => {
  for (let n = 1; n <= 4; n++) for (let mask = 0; mask < 1 << n; mask++) {
    const body = Array.from({ length: n }, (_, i) => (mask >> i & 1 ? long : short)(`P${i}`)).join('');
    for (const text of [`enum E {\n${body}}\n`, `enum E {\n${body.replaceAll(',\n', ',\n\n')}}\n`]) { const out = await settled(tsp, text); assert.equal(await settled(tsp, out), out, text); }
  }
});

test('не сходится вовсе — ошибка, а не случайный вид', async () => {
  let i = 0;
  await assert.rejects(settled(async () => String(i++), 'x'), /повторное форматирование/);
});

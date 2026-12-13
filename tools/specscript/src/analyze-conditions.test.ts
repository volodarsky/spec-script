import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCommand } from './command-ir.ts';
import { analyzeConditions } from './analyze-conditions.ts';
import type { Aggregate, Field } from './lib.ts';

const agg: Aggregate = {
  fields: { n: { type: 'int' } }, stateField: 'status', initial: 'Open', terminal: [],
  commands: {}, invariants: [], views: {},
};
function analyze(guards: string[], branches: string[], params: Record<string, Field> = { n: { type: 'int' } }) {
  return analyzeConditions(agg, normalizeCommand({
    from: ['Open'], actors: ['Clerk'], params,
    guards: guards.map(expr => ({ expr, error: 'Invalid' })), branches: branches.map(when => ({ when })),
  }));
}

test('analyze: две ветки вместе закрывают третью, противоречие с guard отличается от затенения', () => {
  const result = analyze(['-2 <= input.n && !(self.n < 1)'], [
    'input.n < 0', 'input.n >= 0', 'input.n == -1 || input.n == 1', 'self.n == 0',
  ]);
  assert.ok(result.choices);
  assert.deepEqual(result.choices.map(x => [x.matched, x.selected]), [
    [true, true], [true, true], [true, false], [false, false],
  ]);
  assert.deepEqual(result.choices[2].blockers, new Set([0, 1]));
  assert.equal(result.missing, undefined);
});

test('analyze: единственный непокрытый вход на границе int64, ограничение ширины int16', () => {
  assert.deepEqual(analyze([], ['input.n != 9223372036854775807']).missing, { 'input.n': '9223372036854775807' });
  assert.deepEqual(analyze([], ['input.n != -9223372036854775808']).missing, { 'input.n': '-9223372036854775808' });
  assert.equal(analyze(['input.n > 32767'], ['true'], { n: { type: 'int', bits: 16 } }).allowed, false);
  assert.equal(analyze(['input.n >= 32767'], ['true'], { n: { type: 'int', bits: 16 } }).allowed, true);
});

test('analyze: отсутствие поля и значение false различаются, свидетельство не придумывает содержимое поля', () => {
  const params = { n: { type: 'int', optional: true }, active: { type: 'boolean' } };
  const result = analyze([], ['!has(input.n)', 'input.active == true'], params);
  assert.deepEqual(result.missing, { 'has(input.n)': true, 'input.active': false });
  assert.equal(analyze([], ['input.active', '!input.active'], params).missing, undefined);
  assert.equal(analyze(['has(input.n)'], ['!has(input.n)'], params).choices?.[0].matched, false);
  assert.ok(analyze([], ['has(input.n) && input.n > 0'], params).reason);
});

test('analyze: неизвестная семантика и превышение бюджета не превращаются в доказательство', () => {
  const optional = analyze([], ['input.n > 0'], { n: { type: 'int', optional: true } });
  assert.deepEqual(optional.unsupported, ['input.n > 0']);
  const params = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`n${i}`, { type: 'int' }]));
  const large = analyze(Object.keys(params).map(k => `input.${k} > 0`), ['true'], params);
  assert.match(large.reason ?? '', /4096/);
  assert.equal(large.choices, undefined);
});

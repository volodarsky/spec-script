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
  // Чтение необязательного поля — неизвестное условие, а не значение-заполнитель.
  const opaque = analyze([], ['has(input.n) && input.n > 0'], params);
  assert.deepEqual(opaque.unsupported, ['has(input.n) && input.n > 0']);
  // Без поля условие ложно и вычисляется: такой пример настоящий.
  assert.deepEqual(opaque.missing, { 'has(input.n)': false });
  assert.equal(analyze(['has(input.n)'], ['has(input.n) && input.n > 0'], params).missing, undefined);
});

test('analyze: неизвестная семантика и превышение бюджета не превращаются в доказательство', () => {
  const optional = analyze([], ['input.n > 0'], { n: { type: 'int', optional: true } });
  assert.deepEqual(optional.unsupported, ['input.n > 0']);
  assert.equal(optional.reason, undefined);
  assert.equal(optional.missing, undefined, 'вход без ветки при неизвестном условии не доказан');
  const params = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`n${i}`, { type: 'int' }]));
  const large = analyze(Object.keys(params).map(k => `input.${k} > 0`), ['true'], params);
  assert.match(large.reason ?? '', /4096/);
  assert.equal(large.choices, undefined);
});

const sums: Aggregate = { ...agg, fields: { paid: { type: 'int' }, total: { type: 'int' }, small: { type: 'int', bits: 16 } } };
function analyzeSums(guards: string[], branches: string[], params: Record<string, Field>) {
  return analyzeConditions(sums, normalizeCommand({
    from: ['Open'], actors: ['Clerk'], params,
    guards: guards.map(expr => ({ expr, error: 'Invalid' })), branches: branches.map(when => ({ when })),
  }));
}
const pay = { amount: { type: 'int' }, method: { type: 'enum', values: ['Cash', 'Card', 'Insurance'] } };

test('analyze: непрозрачная проверка не мешает доказать невозможность ветки, но пример не выдаётся', () => {
  const guards = ['actor.id in clinic.ids', "input.method != 'Insurance'", 'self.paid + input.amount < self.total'];
  const result = analyzeSums(guards, ['self.paid + input.amount == self.total', "input.method == 'Cash'", 'true'], pay);
  assert.deepEqual(result.unsupported, ['actor.id in clinic.ids']);
  assert.ok(result.choices && result.allowed);
  assert.deepEqual(result.choices.map(x => [x.matched, x.selected]), [[false, false], [true, true], [true, true]]);
  assert.equal(result.choices[2].example, undefined, 'непрозрачная проверка не вычисляется — пример не подтверждён');
  // Без непрозрачной проверки тот же перебор даёт подтверждённый пример.
  const plain = analyzeSums(guards.slice(1), ["input.method == 'Cash'", "input.method == 'Cash' || input.method == 'Card'"], pay);
  assert.deepEqual(plain.choices?.[1].example, { 'input.method': 'Cash', 'self.paid': '0', 'input.amount': '-1', 'self.total': '0' });
  assert.deepEqual(analyzeSums(guards.slice(1), ["input.method == 'Cash'"], pay).missing,
    { 'input.method': 'Card', 'self.paid': '0', 'input.amount': '-1', 'self.total': '0' });
  // Исходная граница <= оставляет ветку полной оплаты возможной.
  const original = analyzeSums(['self.paid + input.amount <= self.total'], ['self.paid + input.amount == self.total', 'true'], pay);
  assert.deepEqual(original.choices?.map(x => x.selected), [true, true]);
});

test('analyze: a + b и b + a — одна форма, перенос через знак сравнения тоже', () => {
  const result = analyzeSums(['self.paid + input.amount <= self.total'],
    ['input.amount + self.paid - self.total > 0', 'self.total - self.paid == input.amount', '2 * input.amount + 2 * self.paid < 2 * self.total + 1', 'true'], pay);
  assert.equal(result.count, 3);   // значения формы: 0, -1, 1
  // При проверке f <= 0 третья ветка (2f < 1, то есть f <= 0) верна всегда: «иначе» недостижимо.
  assert.deepEqual(result.choices?.map(x => [x.matched, x.selected]), [[false, false], [true, true], [true, true], [true, false]]);
  assert.deepEqual(result.choices?.[3].blockers, new Set([1, 2]));
  assert.deepEqual(result.choices?.[3].example, { 'input.amount': '0', 'self.paid': '0', 'self.total': '0' });
});

test('analyze: пример, которого нет в модели, отклоняется проверкой исходного CEL', () => {
  // Формы a + b и a - b независимы в переборе: a + b == 0 и a - b == 1 вместе требуют нецелого a.
  const params = { a: { type: 'int' }, b: { type: 'int' } };
  const result = analyzeSums([], ['input.a + input.b == 0 && input.a - input.b == 1', 'input.a + input.b == 0 && input.a - input.b == 1 || input.a > 5'], params);
  assert.deepEqual(result.choices?.map(x => [x.matched, x.selected]), [[true, true], [true, true]]);
  assert.deepEqual(result.choices?.[1].blockers, new Set([0]));
  assert.equal(result.choices?.[1].example, undefined);
  // Ширина поля ограничивает решение формы: self.small + input.amount == 40000 при small = 40000 вне int16.
  const narrow = analyzeSums([], ['self.small - input.amount != 40000'], pay);
  assert.deepEqual(narrow.missing, { 'self.small': '0', 'input.amount': '-40000' });
});

test('analyze: граница int64 в линейной форме — переполнение не становится примером', () => {
  const params = { a: { type: 'int' }, b: { type: 'int' } };
  const max = '9223372036854775807';
  // Вход a + b == max есть (a = max, b = 0); a + b > max — только с переполнением.
  assert.deepEqual(analyzeSums([], [`input.a + input.b != ${max}`], params).missing, { 'input.a': max, 'input.b': '0' });
  const over = analyzeSums([], [`input.a + input.b <= ${max}`], params);
  assert.equal(over.missing, undefined);
  // Вычитание у нижней границы: b = 1, a - b == min требует a = min + 1.
  const min = '-9223372036854775808';
  assert.deepEqual(analyzeSums(['input.b == 1'], [`input.a - input.b != ${min}`], params).missing, { 'input.a': '-9223372036854775807', 'input.b': '1' });
});

test('analyze: форма за пределами int64 без переполнения в выражении — ветка достижима, пример подтверждён', () => {
  const params = { a: { type: 'int' }, b: { type: 'int' } };
  const when = 'input.a * 1000000000000000 > 9223372036854775807 - input.b';
  const result = analyzeSums([], [when, 'true'], params);
  assert.deepEqual(result.choices?.map(x => [x.matched, x.selected]), [[true, true], [true, true]]);
  const only = analyzeSums([], [when], params);
  assert.ok(only.missing, 'вход, не подходящий ни под одну ветку, существует');
  assert.equal(analyzeSums([`!(${when})`], ['false', 'true'], params).allowed, true);
  // ветка подтверждена конкретным входом: a = 9223, b = 400000000000000 (из плана)
  const guard = analyzeSums([when], ['input.a < 0'], params);
  assert.equal(guard.allowed, true);
  assert.ok(guard.missing, JSON.stringify(guard));
  const w = guard.missing!;
  assert.ok(BigInt(w['input.a'] as string) * 1000000000000000n > 9223372036854775807n - BigInt(w['input.b'] as string), JSON.stringify(w));
});

test('analyze: пример учитывает разрешённые статусы, запреты и нормализацию параметра', () => {
  const status = { ...agg, fields: { ...agg.fields, status: { type: 'enum', values: ['Open', 'Hold', 'Done'] } } };
  const run = (cmd: object) => analyzeConditions(status, normalizeCommand({ from: ['Open'], actors: ['Clerk'], params: {}, guards: [], ...cmd } as any));
  // @from(Open) и единственная ветка self.status == 'Open': Done не пример
  assert.equal(run({ branches: [{ when: "self.status == 'Open'" }] }).missing, undefined);
  // @from(Open, Hold) с запретом Hold: Hold тоже не пример
  assert.equal(run({ from: ['Open', 'Hold'], forbidden: { Hold: 'Locked' }, branches: [{ when: "self.status == 'Open'" }] }).missing, undefined);
  // без запрета Hold — настоящий пропуск ветки
  assert.deepEqual(run({ from: ['Open', 'Hold'], branches: [{ when: "self.status == 'Open'" }] }).missing, { 'self.status': 'Hold' });
  // @trim: пробел после нормализации — пустая строка, не контрпример к input.name != ' '
  const trimmed = { name: { type: 'string', normalize: ['trim'] } };
  assert.equal(run({ params: trimmed, branches: [{ when: "input.name != ' '" }] }).missing, undefined);
  assert.deepEqual(run({ params: { name: { type: 'string' } }, branches: [{ when: "input.name != ' '" }] }).missing, { 'input.name': ' ' });
});

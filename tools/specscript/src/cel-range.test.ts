// Границы целых выражений: оператор Go остаётся там, где результат всегда помещается в int64, иначе — проверяемый вызов.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCelGo, pascal, type Scope } from './cel-go.ts';
import { celValue, ArithmeticError } from './lib.ts';

const n = { type: 'int' }, big = { type: 'int', big: true }, i32 = { type: 'int', bits: 32 };
const ir = {
  aggregates: { A: {
    fields: { n, m: n, big, small: i32, opt: { type: 'int', optional: true }, ns: { type: 'list', of: n }, bigs: { type: 'list', of: big }, name: { type: 'string' }, day: { type: 'plainDate' } },
    derived: { twice: 'self.n * 2', square: 'self.n * self.n', huge: 'self.big + 1', viaSquare: 'self.square > 0' },
    commands: {}, views: { List: { params: {} } },
  } },
  types: { In: { k: n, big, small: i32 }, ListInput: { small: i32 } },
  enums: {},
};
const cg = createCelGo(ir, pascal);
const scope: Scope = { self: { go: 'x', type: { k: 'model', name: 'A' } }, input: { go: 'in', type: { k: 'model', name: 'In' } } };
const go = (e: string, sc = scope) => cg.translate(e, sc).code;

test('без проверки: результат по границам всегда в int64', () => {
  for (const [e, code] of [
    ['self.n + self.m', 'x.N + x.M'], ['self.n - input.k + 1', '(x.N - in.K) + 1'], ['self.n * 1000', 'x.N * 1000'],
    ['self.small * input.small', 'x.Small * in.Small'], ['self.n / 100', 'x.N / 100'], ['self.big / 100', 'x.Big / 100'],
    ['self.big % 10', 'x.Big % 10'], ['-self.n', '-x.N'], ['self.twice + 1', 'x.Twice() + 1'], ['size(self.ns) * 2', 'int64(len(x.Ns)) * 2'],
    ['self.name + self.name', 'x.Name + x.Name'], ['self.ns + [1]', 'specrt.Concat(x.Ns, []int64{1})'],
    ['self.ns.map(v, v + 1)', 'specrt.Map(x.Ns, func(v int64) int64 { return v + 1 })'],
  ]) assert.equal(go(e), code);
});

test('с проверкой: произведение полей, @bigint, делитель, который может быть нулём', () => {
  for (const [e, code] of [
    ['self.n * self.m', 'specrt.MulInt(x.N, x.M)'], ['self.n * 1025', 'specrt.MulInt(x.N, 1025)'], ['self.big + 1', 'specrt.AddInt(x.Big, 1)'],
    ['self.big - 1', 'specrt.SubInt(x.Big, 1)'], ['-self.big', 'specrt.NegInt(x.Big)'], ['self.big / -1', 'specrt.DivInt(x.Big, -1)'],
    ['self.n / self.m', 'specrt.DivInt(x.N, x.M)'], ['self.n % self.m', 'specrt.ModInt(x.N, x.M)'], ['self.n / 0', 'specrt.DivInt(x.N, 0)'],
    ['self.square + 1', 'specrt.AddInt(x.Square(), 1)'], ['sum(self.ns) + 1', 'specrt.AddInt(specrt.Sum(x.Ns), 1)'],
    ['self.bigs.map(v, v + 1)', 'specrt.Map(x.Bigs, func(v int64) int64 { return specrt.AddInt(v, 1) })'],
    ['self.ns.map(v, v * v).filter(w, w + 1 > 0)', 'specrt.Filter(specrt.Map(x.Ns, func(v int64) int64 { return specrt.MulInt(v, v) }), func(w int64) bool { return specrt.AddInt(w, 1) > 0 })'],
    ['(self.n > 0 ? self.n : self.big) + 1', 'specrt.AddInt(func() int64 { if x.N > 0 { return x.N }; return x.Big }(), 1)'],
  ]) assert.equal(go(e), code);
});

test('int32 параметра представления не гарантирован: проверяется только точность JSON', () => {
  const view: Scope = { input: { go: 'in', type: { k: 'model', name: 'ListInput' } } };
  assert.equal(go('input.small * input.small', view), 'specrt.MulInt(in.Small, in.Small)');
});

test('части условия, вычисление которых может отказать', () => {
  assert.deepEqual(cg.failing('self.n + 1 > 0 && self.n * self.m > 0 && self.name == ""', scope), [false, true, false]);
  assert.deepEqual(cg.failing('self.square > 0 && self.twice > 0 && sum(self.ns) > 0', scope), [true, false, true]);
  assert.deepEqual(cg.failing('addMonths(self.day, 1) > self.day && addMonths(date(now), 3) > self.day && addMonths(date(now), self.n) > self.day && dayOfMonth(self.day) * 1000 > 0', { ...scope, now: { go: 'now', type: { k: 'string', ts: true } } } as Scope), [true, false, true, false]);
  assert.deepEqual([cg.derivedFails('A', 'twice'), cg.derivedFails('A', 'huge'), cg.derivedFails('A', 'viaSquare')], [false, true, true]);
});

test('симулятор: отказ арифметики — слева направо, скобки и строки не меняют смысла', () => {
  const max = 9223372036854775807n, ctx = { input: { a: max, m: -max - 1n, z: 0, s: 'x', l: [1, 2] } };
  const id = (e: string) => { try { return celValue(e, ctx, v => BigInt(v)); } catch (err) { return err instanceof ArithmeticError ? err.id : String(err); } };
  for (const [e, want] of [
    ['input.a + 1 > 0 || true', 'int64-overflow'], ['true || input.a + 1 > 0', true], ['input.a + 1 > 0 && false', 'int64-overflow'],
    ['false && input.a + 1 > 0', false], ['input.l.exists(x, x == 2 || input.a + x > 0)', 'int64-overflow'], ['true ? 1 : input.a + 1', 1n],
    ['-input.m > 0', 'int64-overflow'], ['input.m / -1 > 0', 'int64-overflow'], ['input.m % -1', 0n], ['1 / input.z', 'division-by-zero'],
    ['1 % input.z', 'division-by-zero'], ['sum([input.a, 1]) > 0', 'int64-overflow'], ['sum([input.a, 1, -1])', max],
    ['(1 + 2) * (3 - (-4))', 21n], ['10 - (4 - 3)', 9n], ['-(2 + 3) * 2', -10n], ['-7 / 2', -3n], ['-7 % 2', -1n],
    ['input.s + "\\"+1\\n" + \'я\'', 'x"+1\nя'], ['size(input.l + [3])', 3n], ['(input.z == 0 ? null : 1) == null', true],
  ] as const) assert.equal(id(e), want, e);
});

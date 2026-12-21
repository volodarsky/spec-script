// Снимки могут сравниваться в любом порядке в одном процессе.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { celValue, modelValues, parseIR, parseScenarioYaml } from './lib.ts';
import { scenarioDocument } from './scenario-yaml.ts';
import { createSimulator } from './simulator/simulator.ts';
import { weightedRound } from './simulator/summary.ts';

const snapshot = (big: boolean) => JSON.stringify({
  types: {}, events: {}, enums: {}, errors: [],
  aggregates: { Meter: {
    fields: { reading: { type: 'int', ...(big ? { big: true } : {}) } },
    // Поле с обычным логическим значением в образце не включает режим int64.
    sample: { big: true }, commands: {}, invariants: [], derived: { mirror: 'self.reading + 2' },
  } },
});

for (const firstBig of [true, false]) {
  test(`два снимка в одном процессе, первым загружен ${firstBig ? 'int64' : 'обычный'}`, () => {
    const load = (big: boolean) => {
      const ir = parseIR(snapshot(big), big ? 'int64' : 'ordinary');
      return { ir, sim: createSimulator(ir), values: modelValues(ir) };
    };
    const first = load(firstBig), second = load(!firstBig);
    const [wide, safe] = firstBig ? [first, second] : [second, first];
    const yaml = 'reading: 9007199254740993';
    const limit = 9007199254740993n;
    const failure = /9007199254740993.*точного диапазона/;
    const state = { reading: Number.MAX_SAFE_INTEGER };
    for (const big of [true, false]) {
      parseIR(snapshot(big), 'ещё одна модель');
      assert.equal(scenarioDocument(yaml, undefined, { ir: wide.ir }).doc.reading, limit);
      assert.throws(() => scenarioDocument(yaml, undefined, { ir: safe.ir }), failure);
      assert.throws(() => parseScenarioYaml(yaml), failure);
      assert.equal(wide.sim.withDerived(wide.ir.aggregates.Meter, state).mirror, limit);
      assert.throws(() => safe.sim.withDerived(safe.ir.aggregates.Meter, state), failure);
      assert.deepEqual(wide.values.celValue("[{'n': 9007199254740993}]", {}), [{ n: limit }]);
      assert.throws(() => safe.values.celValue("[{'n': 9007199254740993}]", {}), failure);
      assert.throws(() => celValue('9007199254740993', {}), failure);
      assert.equal(weightedRound(2n * limit, 2n, 0, wide.values.resultInteger), limit);
      assert.throws(() => weightedRound(2n * limit, 2n, 0, safe.values.resultInteger), failure);
      assert.throws(() => wide.values.resultInteger(2n ** 63n), /вне int64/);
    }
  });
}

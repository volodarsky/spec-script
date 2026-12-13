import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCommand } from './command-ir.ts';
import { difference, shrink, variations } from './parity-cases.ts';

test('parity: границы из CEL, воспроизводимые разбиения и неизменность прочих аргументов', () => {
  const pay = normalizeCommand({
    actors: ['Clerk'], from: ['Open'], params: { amount: { type: 'int' }, method: { type: 'string' } },
    guards: [{ expr: 'input.amount >= 1 && self.paid + input.amount <= self.total', error: 'Invalid' }],
  });
  const args = { amount: 30000, method: 'Card' };
  const cases = (seed: number) => variations(pay, { paid: 100000, total: 230000 }, args, seed, 20);
  const xs = cases(42);
  assert.deepEqual(xs, cases(42));
  assert.notDeepEqual(xs, cases(43));
  for (const n of [0, 1, 129999, 130000, 130001])
    assert.ok(xs.some(x => x.length === 1 && x[0].amount === n), String(n));
  assert.ok(xs.some(x => x.length === 2 && x[0].amount + x[1].amount === 130000));
  assert.ok(xs.every(x => x.every(s => s.method === 'Card')));
});

test('parity: отличие вложенного поля, недостающее событие и сокращение по воспроизводимости', () => {
  const event = { name: 'Updated', data: { tags: ['a'] } };
  assert.deepEqual(difference({ events: [event] }, { events: [{ ...event, data: { tags: ['b'] } }] }),
    { path: 'events[0].data.tags[0]', expected: 'a', actual: 'b' });
  assert.deepEqual(difference({ events: [event] }, { events: [] }),
    { path: 'events[0]', expected: event, actual: undefined });
  assert.deepEqual(shrink([2, 0, 3], xs => xs.reduce((sum, n) => sum + n, 0) === 5), [2, 3]);
});

test('выпуск: новый пропуск, исчезнувший пропуск и расхождение parity останавливают выпуск', async () => {
  const { problems } = await import(new URL('../scripts/parity-check.mjs', import.meta.url).href) as
    { problems: (report: unknown, project: string) => string[] };
  const report = (skipped: string[], failures: object[] = []) => ({
    version: 1, command: 'parity', ok: !failures.length, diagnostics: [],
    result: { backends: ['memory', 'postgres'], steps: 10, failures, skipped: skipped.map(scenario => ({ scenario, reason: 'эффект impl/' })) },
  });
  const lab = ['l46/remark-plain', 'l46/remark-urgent'];
  assert.deepEqual(problems(report(lab), 'tools/lab'), []);
  assert.deepEqual(problems(report([]), 'examples/vetclinic'), []);
  assert.match(problems(report([...lab, 'l99/new']), 'tools/lab').join(), /новый пропуск l99\/new/);
  assert.match(problems(report(['l46/remark-plain']), 'tools/lab').join(), /l46\/remark-urgent больше не пропускается/);
  assert.match(problems(report([], [{ scenario: 'inv/pay-full', backend: 'postgres', step: 0 }]), 'examples/vetclinic').join(), /расхождение inv\/pay-full/);
  assert.match(problems(report([]), 'examples/other').join(), /нет списка/);
});

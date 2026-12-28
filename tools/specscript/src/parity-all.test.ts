// parity --all (D1 плана 1.89): как отчёты parity и e2e сводятся по слоям. node --test src/parity-all.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absent, combine, gaps, type Inputs, type Ran } from './parity-all.ts';

const cases = ['pay', 'deny', 'read', 'told'].map(id => ({ id, title: id, file: 'spec/a.scenarios.yaml' }));
const seen = (source: string, status = 'passed', more = {}) => ({ expectation: `ожидание ${source}`, source, status, ...more });
const step = (n: number, transport: string, observations: any[], status = 'passed', more = {}) => ({ step: n, operation: `Op${n}`, transport, status, observations, ...more });
const scenario = (id: string, steps: any[], status = 'passed', more = {}) => ({ id, status, required: true, steps, ...more });
const parity = (failures: any[] = [], skipped: any[] = []): Ran => ({ ok: !failures.length, diagnostics: [], result: { failures, skipped } });
const server = (change: Record<string, any> = {}, delivery: any[] = [{ check: 'перезапуск', status: 'passed' }]): Ran => {
  const all: Record<string, any> = { pay: scenario('pay', [step(1, 'network', [seen('response'), seen('model')]), step(2, 'broker', [seen('broker')])]), deny: scenario('deny', [step(1, 'network', [seen('response')])]),
    read: scenario('read', [step(1, 'network', [seen('response')])]), told: scenario('told', [step(1, 'broker', [seen('database')])]), ...change };
  return { ok: Object.values(all).every(s => s.status === 'passed'), diagnostics: [], result: { scenarios: Object.values(all), delivery } };
};
const input = (x: Partial<Inputs> = {}): Inputs => ({ cases, layers: ['memory', 'postgres', 'http', 'kafka'], missing: {}, parity: parity(), e2e: server(), ...x });
const row = (x: Inputs, id: string) => Object.values(combine(x).cases.find(c => c.id === id)!.layers).map(c => c!.status);

test('всё совпало: слой без своих наблюдений — неприменим, а не совпал', () => {
  assert.deepEqual(row(input(), 'pay'), ['matched', 'matched', 'matched', 'matched']);
  assert.deepEqual(row(input(), 'deny'), ['matched', 'matched', 'matched', 'not_applicable']);
  assert.deepEqual(row(input(), 'told'), ['matched', 'matched', 'not_applicable', 'matched']);
  assert.deepEqual([combine(input()).differences, gaps(combine(input()))], [[], []]);
});

test('расхождение — у своего слоя, с шагом, полем и командой повтора; большое целое не округлено', () => {
  const far = 9007199254740993n, f = { scenario: 'pay', backend: 'postgres', step: 1, path: 'states.Invoice.1.paid', expected: far, actual: far + 1n };
  const pg = combine(input({ parity: parity([f]) }));
  assert.deepEqual(row(input({ parity: parity([f]) }), 'pay'), ['matched', 'mismatch', 'matched', 'matched']);
  assert.deepEqual(pg.differences, [{ scenario: 'pay', layer: 'postgres', step: 1, path: f.path, expected: far, actual: far + 1n, repeat: 'npx specscript parity --include-reads --postgres --scenario pay' }]);
  assert.match(JSON.stringify(pg), /"expected":9007199254740993,"actual":9007199254740994/);
  const deny = input({ e2e: server({ deny: scenario('deny', [step(1, 'network', [seen('response', 'failed', { expected: 'A', actual: 'B' })], 'failed')], 'failed') }) });
  assert.deepEqual(row(deny, 'deny').slice(0, 3), ['matched', 'matched', 'mismatch']);
  assert.deepEqual(combine(deny).differences.map(d => [d.layer, d.step, d.operation, d.expected, d.actual, d.repeat]), [['http', 1, 'Op1', 'A', 'B', 'npx specscript e2e --http --scenario deny']]);
  const told = input({ e2e: server({ pay: scenario('pay', [step(1, 'network', [seen('response')]), step(2, 'broker', [seen('broker', 'failed')], 'failed')], 'failed') }) });
  assert.deepEqual(row(told, 'pay'), ['matched', 'matched', 'matched', 'mismatch']);
  // шаг не совпал без названного наблюдения и авария доставки — тоже расхождения
  assert.deepEqual(combine(input({ e2e: server({ deny: scenario('deny', [step(1, 'network', [], 'failed', { reason: 'ответ 500' })], 'failed') }, [{ check: 'сервер убит', status: 'failed', scenario: 'pay', expected: '1', actual: '2' }]) })).differences.map(d => [d.layer, d.path]),
    [['http', 'ответ 500'], ['kafka', 'доставка: сервер убит']]);
});

test('непроверенное не выглядит совпавшим: среда, сбой исполнителя, остановка, часть ожиданий', () => {
  const down = input({ missing: { http: { status: 'unavailable', reason: 'нет ответа' }, kafka: { status: 'not_applicable', reason: 'нет брокера' } }, e2e: undefined }), a = combine(down);
  assert.deepEqual([a.layers.http.status, a.layers.kafka.status, gaps(a)], ['unavailable', 'not_applicable', ['сервер по HTTP: среда недоступна — нет ответа']]);
  const broken: Ran = { ok: false, diagnostics: [{ code: 'parity.execution', message: 'Go не собрался' }] }, b = combine(input({ parity: broken }));
  assert.deepEqual([b.layers.memory.status, b.layers.memory.reason, gaps(b).length], ['not_run', 'Go не собрался', 2]);
  // сервер остановился на первом шаге: до доставки не дошло
  const early = input({ e2e: server({ pay: scenario('pay', [step(1, 'network', [seen('response', 'failed')], 'failed')], 'failed') }) });
  assert.deepEqual(row(early, 'pay').slice(2), ['mismatch', 'not_run']);
  const dead = input({ e2e: server({ deny: scenario('deny', [step(1, 'network', [], 'error', { reason: 'сервер не отвечает' })], 'error') }) });
  assert.deepEqual([row(dead, 'deny')[2], combine(dead).layers.http.status], ['unavailable', 'unavailable']);
  // часть проверить нельзя никогда — не пробел; можно, но не проверено — пробел
  const part = (required: boolean) => combine(input({ e2e: server({ deny: scenario('deny', [step(1, 'network', [seen('response'), seen('api', 'skipped', { reason: 'чтение закрыто' })], 'partial')], 'partial', { required }) }) }));
  assert.deepEqual([part(false), part(true)].map(x => [x.layers.http.status, gaps(x)]), [['partial', []], ['partial', ['сервер по HTTP: проверено не полностью — частично 1']]]);
  const crash = combine(input({ e2e: server({}, [{ check: 'сервер убит', status: 'skipped' }]) }));
  assert.deepEqual([gaps(crash), gaps(crash, false)], [['Kafka: аварии доставки не проверены: 1'], []]);
  assert.deepEqual(row(input({ parity: parity([], [{ scenario: 'pay', reason: 'эффект impl/' }]) }), 'pay').slice(0, 2), ['not_applicable', 'not_applicable']);
});

test('слои проекта — по профилю', () => {
  const of = (p: any) => Object.keys(absent(p)).sort();
  assert.deepEqual([of({}), of({ storage: { kind: 'postgres' } }), of({ storage: { kind: 'postgres' }, api: { kind: 'http' } }), of({ storage: { kind: 'postgres' }, api: { kind: 'http' }, events: { broker: 'kafka' } })],
    [['http', 'kafka', 'postgres'], ['http', 'kafka'], ['kafka'], []]);
});

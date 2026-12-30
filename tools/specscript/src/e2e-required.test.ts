// Обязательные проверки e2e.required и маршруты проекта: разбор профиля, причины, отчёт. Настоящий прогон — e2e-main.test.ts.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { requiredOf, runOf, unmet, type Need } from './e2e-required.ts';
import { operationsOf, type E2EScenario, type Expected, type ScenarioResult, type Status } from './e2e-plan.ts';
import { scenarioOf } from './e2e-tests.ts';
import { modelRun } from './matrix.ts';
import { outcomeOf } from './e2e-verdict.ts';
import { testName } from './scenario-names.ts';
import { pathOf } from './e2e-routes.ts';
import { instantiate, parseIR } from './lib.ts';
import { readFileSync } from 'node:fs';

const ir = parseIR(readFileSync(resolve(import.meta.dirname, '../../lab/out/model.ir.json'), 'utf8'), 'лаборатория');
const of = (required: unknown) => requiredOf(ir, { e2e: { required } });
const run = (id: string, status: Status, outcome: Expected = 'success', name = 'Recolor'): ScenarioResult => ({ id, title: id, source: { file: 'x' }, status, repeat: `повтор ${id}`, required: true, durationMs: 0, operations: [{ name, role: 'Clerk', step: 1, outcome }],
  ...(status === 'skipped' && { reason: 'нет часов' }), steps: status === 'skipped' ? [] : [{ step: 1, operation: name, transport: 'network', status, requests: [], observations: [{ expectation: 'код ответа', source: 'response', status: status === 'passed' ? 'passed' : 'failed' }] }] });

test('e2e.required: формы записи и ошибки с местом', () => {
  assert.deepEqual(of({ 'Label.Recolor': ['http', 'http-main-routes'] }).map(n => [n.layer, n.want]), [['http', 'all'], ['http-main-routes', 'all']]);
  assert.deepEqual(of({ 'Label.Recolor': { 'http-main': 'any' }, 'Label.LabelByName': 'go-postgres' }).map(n => [n.operation, n.layer, n.want]), [['Label.Recolor', 'http-main', 'any'], ['Label.LabelByName', 'go-postgres', 'all']]);
  assert.deepEqual(requiredOf(ir, {}), []);
  assert.throws(() => of({ 'Label.Paint': ['http'] }), /e2e\.required\.Label\.Paint — нет такой команды/);
  assert.throws(() => of({ 'Case.Recolor': ['http'] }), /нет такой команды/);
  assert.throws(() => of({ 'Label.Recolor': ['main-http'] }), /слоя «main-http» не бывает/);
  assert.throws(() => of({ 'Label.Recolor': { http: 'some' } }), /all — каждый сценарий/);
  assert.throws(() => of({ 'Label.Recolor': [] }), /нужен список слоёв/);
  assert.throws(() => of({ 'Label.Recolor': ['http', 'http'] }), /назван дважды/);
});

test('e2e.required: пропуск, частичная проверка и расхождение — причина, сценарий и повтор', () => {
  const need = (want: 'all' | 'any'): Need[] => [{ operation: 'Label.Recolor', layer: 'http-main', want }], say = (want: 'all' | 'any', xs: ScenarioResult[] | undefined, ids?: string[]) => unmet(need(want), () => xs, ids && (() => ids)).map(x => x.message);
  assert.deepEqual(say('all', [run('a', 'passed'), run('b', 'passed', 'refusal')]), []);
  assert.match(say('all', undefined)[0], /нет прогона — npx specscript e2e --http --main/);
  assert.match(say('all', [run('x', 'passed', 'success', 'Other')])[0], /ни один сценарий операции не выполнялся/);
  assert.match(say('all', [run('a', 'passed'), run('b', 'skipped')])[0], /b — не выполнен \(нет часов\); повторить: повтор b/);
  assert.match(say('all', [run('a', 'passed')], ['a', 'c'])[0], /не выполнялись: c/);
  // хотя бы один успешный: пропуск соседа — не ошибка, расхождение — ошибка, одни отказы успеха не доказывают
  assert.deepEqual(say('any', [run('a', 'passed'), run('b', 'skipped')]), []);
  assert.match(say('any', [run('a', 'passed'), run('b', 'failed')])[0], /b — не совпал/);
  assert.match(say('any', [run('a', 'passed', 'refusal')])[0], /прошли только ожидаемые отказы/);
  // два прогона одного слоя: расхождение не закрыто успехом
  assert.match(say('all', [run('a', 'passed'), run('a', 'failed')])[0], /a — не совпал/);
  assert.equal(runOf('go-http-postgres'), 'npx specscript e2e --tests postgres-http');
});

// шаги сценария на каждом слое: чем операция должна кончиться, известно из сценария, а не из текста проверок
const step = (operation: string, error?: string) => ({ operation, sc: { when: { actor: 'Clerk', command: operation }, then: error ? { error } : {} }, net: true, kind: 'command' });
const plan = (id: string, ...steps: ReturnType<typeof step>[]) => ({ id, title: id, file: 'x', steps, ...(steps.length > 1 && { flow: {} }) }) as unknown as E2EScenario;
const LAYERS: Record<string, (x: E2EScenario, status: Status) => ScenarioResult> = {
  model: (x, status) => modelRun([x], { errors: status === 'failed' ? [{ scenario: x.id, message: 'шаг 1: не сошлось' }] : [] } as any, {} as any, '2026-01-01T00:00:00Z', 0).scenarios[0],
  go: (x, status) => {
    const name = testName(x.id), one = { status: status === 'failed' ? 'fail' as const : 'pass' as const, seconds: 0, output: [] }, tests = new Map([[name, one]]);
    x.steps.forEach((s, i) => tests.set(`${name}/шаг_${i + 1}:_${s.operation}`, one));
    return scenarioOf(x, { tests, rest: [] }, false, { id: x.id, title: x.id, source: { file: 'x' }, required: true, repeat: '', durationMs: 0, operations: operationsOf(x) });
  },
  http: (x, status) => ({ ...run(x.id, status), operations: operationsOf(x), steps: x.steps.map((s, i) => ({ step: i + 1, operation: s.operation, transport: 'network', status, requests: [], observations: [{ expectation: 'любой текст', source: 'response', status: status === 'failed' ? 'failed' : 'passed' }] })) }),
};
for (const [layer, on] of Object.entries(LAYERS)) test(`any и all: исход самой операции, а не сценария — ${layer}`, () => {
  const ok = plan('ok', step('Recolor')), deny = plan('deny', step('Recolor', 'Forbidden')), mixed = plan('mixed', step('Recolor'), step('CreateLabel', 'NameTaken')), other = plan('other', step('CreateLabel'), step('Recolor', 'Forbidden'));
  const skipped: ScenarioResult = { ...run('skip', 'skipped'), operations: operationsOf(ok) };
  const cases: [string, ScenarioResult[], boolean, boolean][] = [   // набор, any, all
    ['только отказ', [on(deny, 'passed')], false, true], ['успех A, отказ B', [on(mixed, 'passed')], true, true], ['успех B, отказ A', [on(other, 'passed')], false, true],
    ['успех и пропуск', [on(ok, 'passed'), skipped], true, false], ['успех и расхождение', [on(ok, 'passed'), on(deny, 'failed')], false, false],
    ['успех шага в непрошедшем сценарии', [on(mixed, 'failed')], false, false]];
  for (const [name, rows, any, all] of cases) for (const [want, good] of [['any', any], ['all', all]] as const)
    assert.equal(unmet([{ operation: 'Label.Recolor', layer, want }], () => rows).length, good ? 0 : 1, `${name}, ${want}`);
});

test('any: своя проверка маршрута и гонка с разными исходами успеха операции не доказывают', () => {
  const say = (x: E2EScenario) => unmet([{ operation: 'Label.Recolor', layer: 'http', want: 'any' }], () => [{ ...run(x.id, 'passed'), operations: operationsOf(x) }]).map(m => m.message);
  const route = (own: object) => ({ ...plan('r', step('Recolor')), route: { operations: ['Label.Recolor'], ...own } }) as unknown as E2EScenario;
  assert.deepEqual(say(route({ call: {} })), []);
  assert.match(say(route({ probe: {} }))[0], /успех операции .* не виден/);
  const race = (...orders: (string | null)[][]) => ({ ...plan('g', step('Recolor'), step('CreateLabel')), race: { operations: ['Label.Recolor', 'Label.CreateLabel'], orders: orders.map(errors => ({ errors })) } }) as unknown as E2EScenario;
  assert.deepEqual(say(race([null, 'X'], [null, null])), []);
  assert.match(say(race([null, 'X'], ['X', null]))[0], /не виден/);
  assert.match(say(race(['X', null], ['X', null]))[0], /только ожидаемые отказы/);
});

test('отчёт до 1.112 без исходов: записанный итог сходится с прежним правилом', () => {
  const old = (expectation: string) => { const r = run('a', 'passed'); return { ...r, operations: [{ name: 'Recolor', role: 'Clerk' }], steps: r.steps.map(s => ({ ...s, observations: [{ ...s.observations[0], expectation }] })) }; };
  const of = (x: unknown) => outcomeOf({ schemaVersion: 2, run: { interrupted: false }, selection: { full: true }, layers: {}, required: [{ operation: 'Label.Recolor', layer: 'http', want: 'any' }], scenarios: [x] } as any).status;
  assert.deepEqual([of(old('код ответа')), of(old('then.error'))], ['passed', 'failed']);
});

test('маршрут проекта: значения пути и запроса', () => {
  const x = (path: string) => ({ id: 'r', route: `GET ${path}`, method: 'GET', path, operations: [] });
  assert.equal(pathOf(x('/labels/{id}/print'), { query: { size: 'A4 x' } }, 'a/b'), '/labels/a%2Fb/print?size=A4+x');
  assert.equal(pathOf(x('/files/{path...}'), { params: { path: 'a b/c' } }), '/files/a%20b/c');
  assert.throws(() => pathOf(x('/labels/{id}/files/{file}'), {}, '1'), /не задано значение \{file\}/);
});

test('исходные данные: образец, замена структуры целиком, null и пустое значение', () => {
  const agg: any = { stateField: 'status', fields: { a: { type: 'string' }, tags: { type: 'list', of: { type: 'string' } }, address: { type: 'model', model: 'Address' }, note: { type: 'string', optional: true }, status: { type: 'enum' } },
    examples: { base: { a: 'образец', tags: ['x', 'y'], address: { city: 'Тверь', street: 'Лесная' }, note: 'есть' }, Open: { a: 'открыт' } } };
  assert.deepEqual(instantiate(agg, 'Open'), { a: 'открыт', tags: ['x', 'y'], address: { city: 'Тверь', street: 'Лесная' }, note: 'есть', status: 'Open' });
  assert.deepEqual(instantiate(agg, 'Open', { address: { city: 'Клин' }, tags: [], a: '', note: null }), { a: '', tags: [], address: { city: 'Клин' }, status: 'Open' });
});

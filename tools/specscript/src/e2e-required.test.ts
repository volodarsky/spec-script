// Обязательные проверки e2e.required и маршруты проекта: разбор профиля, причины, отчёт. Настоящий прогон — e2e-main.test.ts.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { requiredOf, runOf, unmet, type Need } from './e2e-required.ts';
import type { ScenarioResult, Status } from './e2e-plan.ts';
import { pathOf } from './e2e-routes.ts';
import { instantiate, parseIR } from './lib.ts';
import { readFileSync } from 'node:fs';

const ir = parseIR(readFileSync(resolve(import.meta.dirname, '../../lab/out/model.ir.json'), 'utf8'), 'лаборатория');
const of = (required: unknown) => requiredOf(ir, { e2e: { required } });
const run = (id: string, status: Status, expectation = 'код ответа', name = 'Recolor'): ScenarioResult => ({ id, title: id, source: { file: 'x' }, status, repeat: `повтор ${id}`, required: true, durationMs: 0, operations: [{ name, role: 'Clerk' }],
  ...(status === 'skipped' && { reason: 'нет часов' }), steps: status === 'skipped' ? [] : [{ step: 1, operation: name, transport: 'network', status, requests: [], observations: [{ expectation, source: 'response', status: status === 'passed' ? 'passed' : 'failed' }] }] });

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
  assert.deepEqual(say('all', [run('a', 'passed'), run('b', 'passed', 'then.error')]), []);
  assert.match(say('all', undefined)[0], /нет прогона — npx specscript e2e --http --main/);
  assert.match(say('all', [run('x', 'passed', 'код ответа', 'Other')])[0], /ни один сценарий операции не выполнялся/);
  assert.match(say('all', [run('a', 'passed'), run('b', 'skipped')])[0], /b — не выполнен \(нет часов\); повторить: повтор b/);
  assert.match(say('all', [run('a', 'passed')], ['a', 'c'])[0], /не выполнялись: c/);
  // хотя бы один успешный: пропуск соседа — не ошибка, расхождение — ошибка, одни отказы успеха не доказывают
  assert.deepEqual(say('any', [run('a', 'passed'), run('b', 'skipped')]), []);
  assert.match(say('any', [run('a', 'passed'), run('b', 'failed')])[0], /b — не совпал/);
  assert.match(say('any', [run('a', 'passed', 'then.error')])[0], /есть только отказы/);
  // два прогона одного слоя: расхождение не закрыто успехом
  assert.match(say('all', [run('a', 'passed'), run('a', 'failed')])[0], /a — не совпал/);
  assert.equal(runOf('go-http-postgres'), 'npx specscript e2e --tests postgres-http');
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

// node --test: ограничения сравнения (diff-limits.ts) — где ответ задаёт код проекта, сравнение названо условным.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limitsOf, limitsText } from './diff-limits.ts';

const model = (call: string, filter = 'self.id == input.id') => ({ rules: { price: { params: {}, result: 'Quote' } }, aggregates: { Route: { commands: {}, views: {
  Cost: { projection: { model: 'Quote', fields: {}, call }, filter }, Plain: { filter } } } } }) as any;
const limits = (a: any, b: any, paths: string[]) => limitsOf(a, b, [], new Map(), new Map(), [], [], paths.map(path => ({ path, category: 'plan', before: 'x', after: 'y' })));

test('представление с расчётом impl/: изменён вызов — «не проверено»; изменён отбор — «условное»; без расчёта оговорки нет', () => {
  const call = 'aggregates.Route.views.Cost.projection.call', filter = 'aggregates.Route.views.Cost.filter';
  const swapped = limits(model('price(self, input.a, input.b)'), model('price(self, input.b, input.a)'), [call]);
  assert.deepEqual(swapped.impl, [{ command: 'Route.Cost', rules: ['price'], agentParams: [], changedCalls: [call] }]);
  assert.match(limitsText(swapped).join('\n'), /Route\.Cost: ответ правила price задаёт код агента[\s\S]*изменён вызов price .*изменение не проверено/);
  assert.deepEqual(limits(model('price(self)'), model('price(self)', 'true'), [filter]).impl.map(x => [x.command, x.changedCalls]), [['Route.Cost', []]]);
  assert.deepEqual(limits(model('price(self)'), model('price(self)', 'true'), ['aggregates.Route.views.Plain.filter']).impl, []);
  assert.deepEqual(limits(model('price(self)'), model('price(self)'), []).impl, []);
});

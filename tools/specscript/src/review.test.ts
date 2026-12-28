import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCommand } from './command-ir.ts';
import { compareRuns, planDiff, resultText } from './plan-diff.ts';
import { explain } from './review-model.ts';
import { impact, relatedCommands } from './impact.ts';
import type { Aggregate, IR } from './lib.ts';

function aggregate(): Aggregate {
  return {
    fields: { id: { type: 'string' }, status: { type: 'enum', values: ['Open', 'Done'] }, amount: { type: 'int' } },
    stateField: 'status', initial: 'Open', terminal: ['Done'], commands: {}, views: {}, invariants: [],
  };
}

function model(): IR {
  const bill = aggregate(), order = aggregate();
  const command = { actors: ['Clerk'], from: ['Open'], params: {} };
  bill.derived = { balance: 'self.amount - 1' };
  bill.invariants = [{ id: 'positive', expr: 'self.amount > 0' }];
  bill.commands.Pay = normalizeCommand({
    ...command, guards: [{ expr: 'self.balance > 0', error: 'Empty' }, { expr: 'self.amount <= 10', error: 'Limit' }],
    set: { amount: 'self.amount - 1' }, emits: ['Paid'],
    branches: [{ when: 'self.balance == 1', to: 'Done', emits: ['Closed'] }, { to: 'Open' }],
  });
  bill.views.Totals = { actors: ['Clerk'], params: {}, order: [],
    summary: { model: 'Row', keys: [], totals: [{ name: 'sum', field: 'amount', fn: 'sum' }] } };
  order.relations = { bill: { aggregate: 'Bill', field: 'billId' }, bills: { aggregate: 'Bill', many: true, field: 'billIds' } };
  order.commands.Settle = normalizeCommand({ ...command, branches: [{ invokes: [{ relation: 'bill', command: 'Pay' }] }] });
  order.commands.Batch = normalizeCommand({ ...command, branches: [{ invokesEach: { relation: 'bills', command: 'Pay', when: 'item.amount > 0' } }] });
  order.commands.Sum = normalizeCommand({ ...command, set: { amount: 'sum(bills.map(b, b.amount))' } });
  order.commands.Other = normalizeCommand({ ...command, guards: [{ expr: `self.amount > 0 && 'bill.amount' != ''`, error: 'Empty' }] });
  return { irVersion: 1, aggregates: { Bill: bill, Order: order }, enums: {}, types: {}, events: {},
    errors: ['Limit', 'Empty'], actors: ['Clerk'], labels: { Bill: 'Счёт' } };
}

test('diff: игнорирует координаты и оформление CEL, сохраняет порядок проверок, веток и событий', () => {
  const a = model(), b = model();
  b.commandSources = { 'Bill.Pay': { declaration: { file: 'b.tsp', line: 42, column: 7 }, branches: [] } };
  const cmd = b.aggregates.Bill.commands.Pay;
  a.aggregates.Bill.rules = { small: { expr: 'self.amount < 10' } };
  b.aggregates.Bill.rules = { small: { expr: 'self.amount<10' } };
  a.unnotify = [{ event: 'Paid', key: "'bill:' + event.id" }];
  b.unnotify = [{ event: 'Paid', key: "'bill:'+event.id" }];
  cmd.guards![0].expr = 'self.balance>0';
  assert.deepEqual(planDiff(a, b), []);
  b.labels!.Bill = 'Квитанция';
  b.aggregates.Bill.examples = { base: { amount: 1 } };
  assert.deepEqual(planDiff(a, b).map(x => x.category), ['sample', 'description']);
  cmd.guards!.reverse();
  cmd.branches[0].emits.reverse();
  cmd.branches[1].set!.amount = 'self.amount + 1';
  const changes = planDiff(a, b).filter(x => x.category === 'plan');
  assert.ok(changes.every(x => x.command === 'Bill.Pay' && x.location?.line === 42));
  assert.ok(changes.some(x => x.path.endsWith('guards.0.error') && x.after === 'Limit'));
  assert.ok(changes.some(x => x.path.endsWith('branches.0.emits.0') && x.after === 'Closed'));
  assert.ok(changes.some(x => x.path.endsWith('branches.1.set.amount') && x.after === 'self.amount + 1'));
  cmd.branches.reverse();
  assert.ok(planDiff(a, b).some(x => x.path.endsWith('branches.0.to') && x.after === 'Open'));
});

test('explain: общие эффекты один раз, префикс событий не нарушает порядок', () => {
  const ir = model();
  const x = explain(ir, 'Bill.Pay', new Map());
  assert.deepEqual(x.common.set, { amount: 'self.amount - 1' });
  assert.deepEqual(x.common.emits, ['Paid']);
  assert.deepEqual(x.branches.map(b => b.emits), [['Closed'], []]);
  assert.deepEqual(x.guards.map(g => g.error), ['Empty', 'Limit']);
  ir.aggregates.Bill.commands.Pay.branches[0].emits.reverse();
  assert.deepEqual(explain(ir, 'Bill.Pay', new Map()).common.emits, []);
});

test('impact: путь через вычисляемое поле, сводка, связи и вложенные вызовы; строки и одноимённые поля не считаются', () => {
  const ir = model();
  const { affected } = impact(ir, 'Bill.amount', new Map());
  assert.deepEqual(affected.find(e => e.target === 'Bill.Pay')?.via, ['reads', 'writes']);
  const paths = affected.map(e => e.path.join('/'));
  for (const path of ['Bill.amount/Bill.balance/Bill.Pay', 'Bill.amount/Bill.invariant:positive',
    'Bill.amount/Bill.Totals', 'Bill.amount/Order.Sum', 'Bill.amount/Bill.Pay/Order.Settle',
    'Bill.amount/Bill.Pay/Order.Batch', 'Bill.amount/Order.Batch']) assert.ok(paths.includes(path), path);
  assert.ok(!affected.some(e => e.target === 'Order.Other'));
  ir.aggregates.Order.views.ByAmount = { actors: ['Clerk'], params: {},
    order: [{ field: 'bill.amount', rel: { aggregate: 'Bill', field: 'billId', target: 'amount' } }] };
  assert.ok(impact(ir, 'Bill.amount', new Map()).affected.some(e => e.target === 'Order.ByAmount'));
  assert.deepEqual(relatedCommands(ir, ['Bill.Pay'], new Map()).map(x => x.command), ['Bill.Pay', 'Order.Settle', 'Order.Batch']);
  assert.throws(() => impact(ir, 'Bill.typo', new Map()), /нет поля/);
});

test('diff: изменение образца или отсутствие результата не доказывают расхождение на одинаковом входе', () => {
  const a = { input: { n: 1 }, result: { n: 2 } }, b = { input: { n: 2 }, result: { n: 3 } };
  const comparison = compareRuns(['first', 'second', 'third'], new Map([['first', a], ['second', a], ['third', a]]),
    new Map([['first', b], ['third', { ...a, result: { n: 4 } }]]));
  assert.equal(comparison.compared, 1);
  assert.deepEqual(comparison.changed, [{ scenario: 'third', before: { n: 2 }, after: { n: 4 } }]);
  assert.deepEqual(comparison.skipped.map(s => s.scenario), ['first', 'second']);
  assert.equal(resultText({ payments: [{ method: 'Card', amount: 10 }] }, { payments: [{ method: 'Cash', amount: 10 }] }),
    'payments[0].method: "Card" → "Cash"');
});

test('impact: @guard представления — связи параметров, фильтр — связи записи', () => {
  const named = () => ({ ...aggregate(), fields: { ...aggregate().fields, name: { type: 'string' } } });
  const item = aggregate();
  item.fields.ownerId = { type: 'ref:User' };
  item.relations = { owner: { aggregate: 'User', field: 'ownerId' } };
  const ir: IR = { irVersion: 1, aggregates: { Item: item, User: named(), Partner: named() }, enums: {}, types: {}, events: {},
    errors: ['Denied'], actors: ['Clerk'] };
  const view = (filter?: string, guard?: string) => {
    item.views.ByOwner = { actors: ['Clerk'], params: { ownerId: { type: 'ref:Partner' } }, order: [],
      relations: { owner: { aggregate: 'Partner', field: 'ownerId' } }, ...(filter && { filter }),
      ...(guard && { guards: [{ expr: guard, error: 'Denied' }] }) } as any;
    return ['User.name', 'Partner.name'].filter(f => impact(ir, f, new Map()).affected.some(e => e.target === 'Item.ByOwner'));
  };
  assert.deepEqual(view("owner.name != ''"), ['User.name']);
  assert.deepEqual(view(undefined, "owner.name != ''"), ['Partner.name']);
  assert.deepEqual(view("owner.name != ''", "owner.name != ''"), ['User.name', 'Partner.name']);
});

test('diff: агрегат, добавленный или удалённый целиком, — его команды без повторов; описание — не команда', async () => {
  const { changedCommands } = await import('./plan-diff.ts');
  const full = model(), none = model();
  delete (none.aggregates as any).Order;
  const names = (a: IR, b: IR) => changedCommands(a, b, planDiff(a, b));
  assert.deepEqual(names(none, full), ['Order.Settle', 'Order.Batch', 'Order.Sum', 'Order.Other']);
  assert.deepEqual(names(full, none), ['Order.Settle', 'Order.Batch', 'Order.Sum', 'Order.Other']);
  const described = model();
  described.labels!.Bill = 'Квитанция';
  assert.deepEqual(names(full, described), []);
  const changed = model();
  changed.aggregates.Bill.commands.Pay.guards![1].error = 'Empty';
  assert.deepEqual(names(full, changed), ['Bill.Pay']);
});

test('diff: убранное из середины списка правило не задевает соседей (#50)', () => {
  const rule = (event: string, text = `'${event}'`) => ({ event, to: 'event.id', text, key: `'${event}'` });
  const model = (notify: object[]) => ({ aggregates: {}, notify }) as any;
  const rules = ['A', 'B', 'B', 'C', 'D', 'E'].map((e, i) => rule(e, `'текст ${i}'`));
  const got = planDiff(model(rules), model([rules[0], { ...rules[1], text: "'новый'" }, ...rules.slice(4), rule('F')]))
    .map(x => [x.path, x.kind, (x.before as any)?.text ?? x.before, (x.after as any)?.text ?? x.after]);
  assert.deepEqual(got, [
    ['notify.1.text', 'changed', "'текст 1'", "'новый'"],
    ['notify.2', 'removed', "'текст 2'", undefined], ['notify.3', 'removed', "'текст 3'", undefined],
    ['notify.4', 'added', undefined, "'F'"]]);
  assert.equal(planDiff(model(rules), model([rules[1], rules[0], ...rules.slice(2)])).length, 2, 'переставили — убрано и добавлено');
});

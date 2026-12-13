// Тесты @rule: подстановка именованных условий в CEL.
// node --test src/rules.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandRules, mapExprs } from './rules.ts';

const rules = {
  linked: { expr: 'actor.id in child.parentIds' },
  mine: { expr: 'linked && actor.id == self.authorId' },
  cyc: { expr: 'cyc || self.x' },
};

test('@rule: имя -> (выражение); целиком — без скобок', () => {
  assert.equal(expandRules('linked', rules), 'actor.id in child.parentIds');
  assert.equal(expandRules('linked && !self.credited', rules), '(actor.id in child.parentIds) && !self.credited');
  assert.equal(expandRules('!linked', rules), '!(actor.id in child.parentIds)');
});

test('@rule: только переменные — не поля и не строки', () => {
  assert.equal(expandRules("self.linked == 'linked'", rules), "self.linked == 'linked'");
  assert.equal(expandRules('input.linked || linked', rules), 'input.linked || (actor.id in child.parentIds)');
});

test('@rule: правило в правиле и цикл', () => {
  assert.equal(expandRules('mine', rules), '(actor.id in child.parentIds) && actor.id == self.authorId');
  assert.throws(() => expandRules('cyc', rules), /ссылается на себя/);
  assert.throws(() => expandRules('items.exists(child, mine)', rules), /«mine» читает «child».*локальную переменную/);
});

test('@rule: все выражения агрегата', () => {
  const a: any = { invariants: [{ expr: 'linked' }], checks: [{ expr: 'linked' }], indexes: [{ when: 'linked' }], uniqueBy: [{ when: 'linked' }],
    commands: { C: { guards: [{ expr: 'linked', error: 'E' }],
    branches: [{ when: 'linked', set: { x: 'linked' }, creates: [{ when: 'linked', set: { x: 'linked' } }],
      invokesEach: [{ relation: 'items', command: 'X', when: 'linked' }], invokes: [{ relation: 'r', command: 'X', args: { a: 'linked' }, when: 'linked' }] }] } },
    views: { V: { guards: [], filter: 'linked', projection: { fields: { f: 'linked' } } } }, read: { guards: ['linked'] } };
  mapExprs(a, e => expandRules(e, rules));
  assert.ok(!JSON.stringify(a).includes('"linked"'));
});

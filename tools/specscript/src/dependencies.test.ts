import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandDependencies, dependencies, viewExpressions } from './dependencies.ts';
import { normalizeCommand } from './command-ir.ts';
import { agentParams } from './lib.ts';
import { expandRules } from './rules.ts';

test('CEL: строки, локальные имена и поля не вызывают загрузку связей, часов и календаря', () => {
  const d = dependencies([
    `{'input.note': 'now addWorkDays( child.id', 'x': self.now}`,
    `self.rows.exists(child, child.tags.all(now, now != input . tag))`,
    `!has(self.meta) || self.meta.code == input.codes[0]`,
  ]);
  assert.deepEqual(d.roots, new Set(['self', 'input']));
  assert.deepEqual(d.paths, new Set(['self.now', 'self.rows', 'input.tag', 'self.meta', 'self.meta.code', 'input.codes']));
  assert.equal(d.usesNow, false);
  assert.equal(d.usesCalendar, false);
  assert.equal(dependencies('addWorkDays(date(now), 1)').usesCalendar, true);
  assert.equal(dependencies('now').usesNow, true);
  assert.equal(expandRules('flags.exists(active, active) && active', { active: { expr: 'self.ok' } }),
    'flags.exists(active, active) && (self.ok)');
});

test('CEL: только настоящие зависимости исключают параметр из порта агента', () => {
  const cmd = normalizeCommand({
    actors: ['Clerk'], from: [], factory: { id: 'owner.code' },
    params: Object.fromEntries(['memo', 'code', 'ownerId', 'taskIds', 'tag'].map(k => [k, { type: 'string' }])),
    relations: { owner: { aggregate: 'Owner', param: 'ownerId' }, tasks: { aggregate: 'Task', param: 'taskIds', many: true } },
    branches: [{
      when: 'allowed.active', set: { text: "'input.memo'" },
      creates: { aggregate: 'Note', status: 'Open', id: 'input . code', when: 'policy.ok', set: { label: 'category.name' } },
      invokes: [{ relation: 'parent', command: 'Add', when: 'manager.active', args: { x: 'source.id' } }],
      invokesEach: { relation: 'tasks', command: 'Tag', when: 'item.id != skip.id', args: { tag: 'input.tag' } },
    }],
  });
  const d = commandDependencies(cmd);
  assert.deepEqual(d.loads, new Set(['owner', 'allowed', 'input', 'policy', 'category', 'manager', 'source', 'item', 'skip', 'parent']));
  assert.deepEqual(d.each, new Set(['tasks']));
  assert.deepEqual(agentParams(cmd), ['memo']);
});

test('CEL: счётчик представления не вычисляет проекцию', () => {
  const v = { actors: [], params: {}, order: [], filter: 'actor.id == self.ownerId',
    projection: { model: 'Row', fields: { date: 'addWorkDays(date(now), 1)' } } };
  const count = dependencies(viewExpressions(v, true));
  assert.equal(count.usesCalendar, false);
  assert.equal(count.usesNow, false);
  assert.deepEqual(count.roots, new Set(['actor', 'self']));
  assert.equal(dependencies(viewExpressions(v)).usesCalendar, true);
});

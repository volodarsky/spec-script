// Тесты allowed: какие команды и проверки попадают в список доступных команд.
// node --test src/http.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { httpRoutes, allowedPlan } from './http.ts';

const cmd = (x: any) => ({ actors: ['Parent'], from: ['Open'], params: {}, branches: [{ emits: [], creates: [], invokes: [], invokesEach: [] }], ...x });
const ir = {
  actors: ['Parent', 'System'],
  aggregates: {
    Task: {
      relations: { child: { aggregate: 'Child', field: 'childId' } },
      commands: {
        Close: cmd({ guards: [
          { expr: 'actor.id in child.parentIds', error: 'NotLinked' },     // состояние — в allowed
          { expr: 'size(input.note) > 0', error: 'NoNote' },               // только ввод — при вызове, без отметки
          { expr: 'input.who in self.watchers', error: 'NotWatcher' },     // состояние с параметром — при вызове, с отметкой
        ] }),
        Move: cmd({ relations: { target: { aggregate: 'Child', param: 'targetId' } },
          guards: [{ expr: 'target.open', error: 'Closed' }] }),           // связь по параметру — при вызове
        Tick: cmd({ actors: ['System'] }),                                 // только System — не кнопка
        Hidden: cmd({ internal: true }),
        Create: cmd({ factory: {} }),                                      // фабрика — не у агрегата
      },
    },
    Child: { commands: {} },
  },
};

test('allowed: команды и проверки', () => {
  const plan = allowedPlan(ir, httpRoutes(ir), 'Task');
  assert.deepEqual(plan.map(p => p.cmd), ['Close', 'Move']);
  const close = plan[0];
  assert.deepEqual(close.guards.map(g => g.error), ['NotLinked']);
  assert.deepEqual(close.skipped.map(g => [g.error, g.state]), [['NoNote', false], ['NotWatcher', true]]);
  assert.deepEqual(plan[1].guards, []);
  assert.deepEqual(plan[1].skipped.map(g => [g.error, g.state]), [['Closed', true]]);
});

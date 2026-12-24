// node --test: список шире чтения (@readGuard) — по каждой роли.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roleVerdict, widerLists } from './coverage/list-access.ts';

test('условие при известной роли: решено, зависит от участника или только от данных', () => {
  const own = "actor.role != 'Owner' || self.ownerId == actor.id";
  assert.equal(roleVerdict(own, 'Owner'), 'actor');
  assert.equal(roleVerdict(own, 'Vet'), true);
  const see = "actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || actor.id in clinic.vetIds";
  assert.deepEqual(['Owner', 'Admin', 'Vet'].map(r => roleVerdict(see, r)), ['actor', true, 'actor']);
  assert.equal(roleVerdict("actor.role in ['Admin', 'Vet'] && self.open", 'Vet'), 'data');
  assert.equal(roleVerdict("actor.role in ['Admin', 'Vet'] && self.open", 'Owner'), false);
  assert.equal(roleVerdict("!(actor.role == 'Owner')", 'Owner'), false);
  assert.equal(roleVerdict("self.ids.exists(x, x == actor.id)", 'Vet'), 'actor');
  assert.equal(roleVerdict("self.name == 'actor'", 'Vet'), 'data');
});

test('замечание называет роли, для которых список шире; правило только о данных и роли без ограничения — нет', () => {
  const ir = (guard: string, views: any) => ({ aggregates: { Bill: { read: { actors: ['Owner', 'Desk', 'Admin'], guards: [guard] }, views } } }) as any;
  const guard = "actor.role == 'Admin' || (actor.role == 'Owner' ? self.ownerId == actor.id : actor.id in clinic.deskIds)";
  const roles = (v: any, g = guard) => widerLists(ir(g, { All: v })).map(w => w.match(/^Bill\.All: (.*?) — /)![1]);
  assert.deepEqual(roles({ actors: ['Owner', 'Desk', 'Admin', 'System'], filter: 'self.open' }), ['Owner, Desk']);
  assert.deepEqual(roles({ actors: ['Owner', 'Desk'], filter: 'true', guards: [{ expr: "actor.role != 'Owner' || input.ownerId == actor.id" }] }), ['Desk']);
  assert.deepEqual(roles({ actors: ['Owner'], filter: 'self.ownerId == actor.id' }), []);
  assert.deepEqual(roles({ actors: ['Admin', 'System'], filter: 'true' }), []);
  assert.deepEqual(roles({ actors: ['Owner'], filter: 'true' }, 'self.open'), []);
  const open = ir(guard, { All: { actors: ['Desk', 'Admin', 'System'], filter: 'true' } });
  delete open.aggregates.Bill.read.actors;   // без @readBy читает любой внешний участник
  assert.match(widerLists(open).join(), /^Bill\.All: Desk — /);
  assert.deepEqual(roles({ actors: ['Owner'], filter: 'true', standard: true }), []);
});

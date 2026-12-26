// node --test: общий обход эффектов команд (effects.ts, D2 плана 1.63) — тот же, что исполняет план, и что видно через вызовы.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allCommands, commandEffects, directEffects, eventSources, type Effect } from './effects.ts';
import { commandPlan } from './exec-plan.ts';
import { loadIR, type IR } from './lib.ts';

const load = (p: string) => loadIR(new URL(`../../${p}/out/model.ir.json`, import.meta.url).pathname);
const PROJECTS: [string, IR][] = [['lab', load('lab')], ['ветклиника', load('../examples/vetclinic')]];
const sorted = (xs: string[]) => [...xs].sort();

for (const [title, ir] of PROJECTS) test(`${title}: прямые эффекты каждой команды — те же, что в плане исполнения`, () => {
  const facts = { event: 0, create: 0, call: 0, write: 0 };
  for (const op of allCommands(ir)) {
    const [agg, name] = op.split('.'), plan = commandPlan(ir, agg, name), effects = directEffects(ir, op);
    for (const b of plan.branches) {
      const own = effects.filter(e => e.branch === b.index), of = <K extends Effect['kind']>(kind: K) => own.filter(e => e.kind === kind) as Extract<Effect, { kind: K }>[];
      const ops = [...b.ops, ...plan.finish.filter(o => o.branch === b.index)], to = ops.flatMap(o => (o.writes ? [{ ...o.writes, each: o.each, many: o.kind === 'invoke-each' }] : [])) as any[];
      const published = to.filter(w => w.to === 'events').flatMap(w => [...w.own.map((e: string) => `${e} ${agg}`), ...w.about.map((x: any) => `${x.event} ${x.aggregate}`)]);
      assert.deepEqual(sorted(of('event').map(e => `${e.event} ${e.about}`)), sorted(published), `${op}#${b.index}: события`);
      const created = to.filter(w => w.to === 'created');
      assert.deepEqual(of('create').map(e => `${e.aggregate} ${e.times === 'each'}`), created.map(w => `${w.aggregate} ${!!w.each}`), `${op}#${b.index}: создаёт`);
      for (const w of created) for (const f of w.fields) assert.ok(of('write').some(e => e.aggregate === w.aggregate && e.field === f && e.created), `${op}#${b.index}: ${w.aggregate}.${f}`);
      assert.deepEqual(sorted(of('call').map(e => `${e.target} ${e.times === 'each'}`)), sorted(to.filter(w => w.to === 'call').map(w => `${w.aggregate}.${w.command} ${w.many}`)), `${op}#${b.index}: вызывает`);
      const fields = to.flatMap(w => (w.to === 'assign' ? w.fields : w.to === 'backlink' ? [w.field] : []));
      for (const f of fields) assert.ok(of('write').some(e => e.aggregate === agg && e.field === f && !e.created), `${op}#${b.index}: ${f}`);
      facts.event += published.length; facts.create += created.length; facts.call += of('call').length; facts.write += fields.length;
    }
  }
  assert.ok(Object.values(facts).every(n => n > 0), JSON.stringify(facts));   // сверено не впустую
});

test('вложенный эффект: у него своя команда и путь; повтор на элемент виден; источник события — только пишущая команда', () => {
  const ir = PROJECTS[0][1];
  for (const op of allCommands(ir)) {
    const all = commandEffects(ir, op);
    assert.deepEqual(all.filter(e => !e.path.length), directEffects(ir, op), op);
    for (const e of all) assert.equal(e.path.at(-1) ?? op, e.command, op);
  }
  const deep = allCommands(ir).flatMap(op => commandEffects(ir, op).filter(e => e.kind === 'event' && e.path.length).map(e => ({ op, e })));
  assert.ok(deep.length);
  const sources = eventSources(ir);
  for (const { e } of deep) if (e.kind === 'event') assert.ok(sources.get(e.event)!.includes(e.command));
  const times = (op: string) => directEffects(ir, op).filter(e => e.kind === 'event').map(e => e.times);
  assert.deepEqual([times('Case.PlanTasks'), times('Case.AddTask')], [['each'], ['once']]);
});

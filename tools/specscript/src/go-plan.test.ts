import { test } from 'node:test';
import assert from 'node:assert/strict';
import { domainPlan } from './go-plan.ts';
import { domainFiles } from './go-domain.ts';
import { renderGo } from './go-write.ts';
import { normalizeCommand, type Command, type CommandInput } from './command-ir.ts';
import type { Aggregate } from './lib.ts';

const aggregate = (commands: Record<string, Command> = {}, options: Partial<Aggregate> = {}): Aggregate => ({
  initial: 'Open', terminal: [], stateField: 'status', invariants: [], fields: {}, views: {}, commands, ...options,
});
const command = (opts: Partial<CommandInput> = {}) => normalizeCommand({ actors: ['System'], from: ['Open'], params: {}, ...opts });

test('план Go: сквозные вызовы по полю, параметру и обратной связи, цикл без импорта соседнего пакета', () => {
  const aggregates = {
    Case: aggregate({
      Open: command({ factory: {}, relations: { author: { aggregate: 'Staff', param: 'authorId' } },
        branches: [{ invokes: [{ relation: 'author', command: 'Assign' }] }] }),
      Close: command({ branches: [{ invokesEach: { relation: 'tasks', command: 'Finish' } }] }),
    }, { hasMany: { tasks: { aggregate: 'Task', field: 'caseId' } } }),
    Task: aggregate({ Finish: command({ branches: [{ invokes: [{ relation: 'owner', command: 'Close' }] }] }) },
      { relations: { owner: { aggregate: 'Case', field: 'caseId' } } }),
    Staff: aggregate({ Assign: command() }),
  };
  const plan = domainPlan({ aggregates });
  assert.equal(plan.place('Case').pkg, 'cases');
  assert.equal(plan.place('Case').receiver, 'CaseService');
  assert.equal(plan.call('Case', 'Case', 'Open'), 's.open');
  // close — встроенная функция Go: сохраняем экранирование goName из прежнего API.
  assert.equal(plan.call('Task', 'Case', 'Close'), 's.In.Close_Tx');
  assert.equal(plan.call('Case', 'Case', 'Close'), 's.Close_Tx');
  assert.equal(plan.call('Case', 'Task', 'Finish'), 's.In.FinishTx');
  assert.deepEqual(plan.internal.map(x => x.method), ['AssignTx', 'Close_Tx', 'FinishTx']);
  assert.match(plan.transaction('Task', 'Finish').params, /x \*Task, in FinishInput/);
  assert.doesNotMatch(plan.transaction('Case', 'Open').params, /x \*Case/);
  assert.throws(() => domainPlan({ aggregates: { ...aggregates, Cases: aggregate() } }), /пакет Go cases: и Case, и Cases/);
});

test('план Go: общий пакет справочников и проверка создаваемого агрегата без собственных команд', () => {
  const a = aggregate({ Update: command({ branches: [{ invokes: [{ relation: 'other', command: 'SetValue' }],
    creates: { aggregate: 'Log', status: 'Open' } }] }) }, {
    dictionary: { table: 'a' }, relations: { other: { aggregate: 'B', field: 'code' } },
  });
  const b = aggregate({ SetValue: command() }, { dictionary: { table: 'b' } });
  const plan = domainPlan({ aggregates: { A: a, B: b, Log: aggregate(), Empty: aggregate() } });
  assert.equal(plan.place('A').receiver, 'DictService');
  assert.equal(plan.place('A').core, plan.place('B').core);
  assert.notEqual(plan.place('A').commands, plan.place('B').commands);
  assert.equal(plan.call('A', 'B', 'SetValue'), 's.setValue');
  assert.deepEqual(plan.internal, []);
  assert.equal(plan.check('Log'), 'CheckLog');
  assert.equal(plan.check('Empty'), 'checkEmpty');
});

test('фасад Go: литералы не добавляют псевдонимы, вызовы и импорты; пакет b виден рядом с локальной b', () => {
  const plan = domainPlan({ aggregates: { A: aggregate(), B: aggregate() } });
  const domain = domainFiles(plan, 'm');
  const literal = '`строка\nfunc NotCode() {\n}\n\ns.clock s.ping() context.Background()\n`';
  const a = plan.place('A'), b = plan.place('B');
  domain.add(a.core, `type ${domain.define('type', 'A')} struct { X string \`json:"s.uow"\` }`);
  domain.add(a.commands, `func (s *${a.receiver}) Title() string {\n\treturn ${literal} // s.fx\n}`);
  domain.add(b.views, `func ${domain.define('var', 'ListCursor', b.pkg)}() {}`);
  const files = renderGo(domain.render(), { known: { context: 'context', specrt: 'specdev/specrt' } });
  assert.ok(files[a.commands].includes(literal + ' // s.fx'));
  assert.doesNotMatch(files[a.commands], /"context"/);
  assert.ok(files[a.core].includes('`json:"s.uow"`'));
  assert.doesNotMatch(files['domain/core/zz_internal.go'], /PingTx/);
  assert.doesNotMatch(files['domain/zz_aliases.go'], /NotCode/);
  assert.match(files['domain/zz_aliases.go'], /type A = core.A\nvar ListCursor = agg_b.ListCursor/);
  assert.match(files['domain/zz_service.go'], /agg_b "m\/domain\/b"/);
  assert.match(files['domain/zz_service.go'], /BService: agg_b.BService\{Base: b\}/);
  assert.throws(() => domain.define('type', 'ListCursor'), /повторное объявление domain.ListCursor/);
});

// План исполнения команды (1.7.5, A01): порядок как в сгенерированном Go — на контрольных проектах.
// Сложные формы (фабрика, снимки, creates.when, условные вызовы) — в features.test.ts «(A01)».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expressionIndex } from './expr-scope.ts';
import { modelMutations } from './mutate.ts';
import { checkedPlan, commandPlan, commandPlans, planProblems, renderPlan, PlanError, type CommandPlan } from './exec-plan.ts';

const irOf = (project: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../${project}/out/model.ir.json`, import.meta.url)), 'utf8'));

test('Invoice.Pay: проверки, ветки, постусловия и запись — в порядке Go (A01)', () => {
  assert.equal(renderPlan(commandPlan(irOf('examples/vetclinic'), 'Invoice', 'Pay')), `Invoice.Pay
  load — → self; отказ NotFound
  actor — отказ ActorNotAllowed
  input method, amount — отказ InvalidInput
  status Issued, PartiallyPaid — отказ AlreadyPaid | InvoiceClosed | NotDecided
  guard#0 — видит before; отказ AmountInvalid
  guard#1 — видит before; читает clinic; отказ NotFound | NotClinicStaff
  guard#2 — видит before; отказ UseInsurancePayment
  guard#3 — видит before; отказ Overpayment
  branch
 ветка #0 (self.paid + input.amount >= self.total)
  set paid — если self.paid + input.amount >= self.total; видит before; → value paid
  set payments — если self.paid + input.amount >= self.total; видит before; → value payments
  event-field PaymentReceived.amount — если self.paid + input.amount >= self.total; видит before; → event PaymentReceived.amount
  assign — если self.paid + input.amount >= self.total; → paid, payments, status = Paid
  publish — если self.paid + input.amount >= self.total; → PaymentReceived, InvoicePaid
 ветка #1
  set paid — видит before; → value paid
  set payments — видит before; → value payments
  event-field PaymentReceived.amount — видит before; → event PaymentReceived.amount
  assign — → paid, payments, status = PartiallyPaid
  publish — → PaymentReceived
 завершение
  check-self — отказ invariant:Invoice
  ensures payment-recorded — видит result; отказ ensures:payment-recorded
  ensures one-payment-added — видит result; отказ ensures:one-payment-added
  save-self — → сохранить Invoice; отказ unique
  save-created — → созданные по порядку; отказ AlreadyExists | unique`);
});

test('план каждой команды контрольных проектов: пролог, ветки, завершение (A01)', () => {
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const ir = irOf(project);
    const plans = commandPlans(ir);
    assert.equal(plans.length, Object.values<any>(ir.aggregates).reduce((n, a) => n + Object.keys(a.commands).length, 0));
    for (const p of plans) {
      const at = `${project}: ${p.aggregate}.${p.command}`;
      assert.deepEqual(p.prologue.slice(0, p.factory ? 1 : 2).map(o => o.kind), p.factory ? ['actor'] : ['load', 'actor'], at);
      assert.equal(p.prologue.at(-1)!.kind, 'branch', at);
      assert.equal(p.branches.length, ir.aggregates[p.aggregate].commands[p.command].branches.length, at);
      for (const b of p.branches) assert.equal(b.ops.filter(o => o.kind === 'assign').length, 1, at);
      const fin = p.finish.map(o => o.kind);
      assert.equal(fin[0], 'check-self', at);
      assert.ok(fin.includes('save-self'), at);
      // всё, что может отказать по чтению связи, её и читает
      for (const o of [...p.prologue, ...p.branches.flatMap(b => b.ops), ...p.finish])
        if (o.reads.lazy.length) assert.ok(o.fails.includes('NotFound'), `${at}: ${o.kind}`);
    }
  }
});

test('план полон: каждое место выражения — в одной операции, каждый участок команды — своя операция (A02)', () => {
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const ir = irOf(project);
    for (const p of commandPlans(ir)) assert.deepEqual(planProblems(ir, p), [], `${project}: ${p.aggregate}.${p.command}`);
  }
  // отрицательный контроль: неполный план проверка находит
  const ir = irOf('examples/vetclinic');
  const pay = () => commandPlan(ir, 'Invoice', 'Pay');
  const dropped = pay();
  dropped.branches[1].ops = dropped.branches[1].ops.filter(o => !(o.kind === 'set' && o.name === 'paid'));
  assert.deepEqual(planProblems(ir, dropped), [
    'Invoice.Pay: место Invoice.Pay#1.set.paid не исполняется ни одной операцией',
    'Invoice.Pay: ветка #1: нет операции set paid',
  ]);
  const twice = pay();
  twice.finish.push({ ...twice.finish.find(o => o.kind === 'ensures')! });
  assert.deepEqual(planProblems(ir, twice), [
    'Invoice.Pay: место Invoice.Pay.@ensures.payment-recorded — в 2 операциях',
    'Invoice.Pay: завершение: операция ensures payment-recorded — 2 раза',
    'Invoice.Pay: завершение: save-self раньше ensures payment-recorded',
  ]);
  const noAt = pay();
  for (const o of noAt.branches.flatMap(b => b.ops)) if (o.kind === 'event-field') delete o.at;
  assert.deepEqual(planProblems(ir, noAt), ['Invoice.Pay: место исходника «@eventField PaymentReceived.amount» не у операции']);
});

test('данные операций — для исполнителей, текст — только renderPlan: цикл, снимок, отложенные вызовы фабрики (R40a)', () => {
  const ir = irOf('tools/lab');
  const ops = commandPlan(ir, 'Case', 'Retitle').branches[0].ops;
  const at = (k: string) => ops.find(o => o.kind === k)!;
  // список цикла: откуда берутся id — из данных операции, а не повторным разбором связи
  assert.deepEqual(at('each-ids').writes, { to: 'each-ids', index: 0, relation: 'tasks', aggregate: 'Task', from: 'hasMany', key: 'caseId' });
  assert.deepEqual(at('set').writes, { to: 'value', field: 'title' });
  // снимок: копия своей записи (R28) — флаг, а не строка
  assert.deepEqual(at('snapshot').snap, { self: true, before: [], early: [] });
  assert.deepEqual(at('invoke-each').writes, { to: 'call', relation: 'tasks', aggregate: 'Task', command: 'Annotate', each: true });
  assert.deepEqual(at('assign').writes, { to: 'assign', fields: ['title'] });
  // фабрика: вызовы — в завершении, после записи нового агрегата, по ветке; снимок связей — в ветке
  const deal = commandPlan(ir, 'Deal', 'CreateDeal');
  assert.deepEqual(deal.finish.map(o => o.kind), ['check-self', 'save-self', 'invoke', 'invoke', 'invoke', 'save-created']);
  assert.deepEqual(deal.finish.filter(o => o.kind === 'invoke').map(o => [o.branch, o.index, o.deferred, o.writes]), [
    [0, 0, true, { to: 'call', relation: 'a', aggregate: 'Pool', command: 'Take' }],
    [0, 1, true, { to: 'call', relation: 'b', aggregate: 'Pool', command: 'Take' }],
    [0, 2, true, { to: 'call', relation: 'a', aggregate: 'Pool', command: 'Mark' }],
  ]);
  const snap = deal.branches[0].ops.find(o => o.kind === 'snapshot')!.snap!;
  assert.deepEqual([snap.self, snap.before, snap.early.map(e => e.path)], [false, ['a', 'b'], ['a', 'b']]);
  assert.deepEqual(deal.finish.find(o => o.kind === 'save-self')!.writes, { to: 'save-self', aggregate: 'Deal', create: true });
});

test('потеря, повтор и перестановка обязательных операций — с командой и операцией (R41a, R41b)', () => {
  const vet = irOf('examples/vetclinic'), lab = irOf('tools/lab');
  const damaged = (ir: any, a: string, c: string, f: (p: CommandPlan) => void) => { const p = commandPlan(ir, a, c); f(p); return planProblems(ir, p); };
  // по одной удаляются обязательные операции Invoice.Pay: каждую проверка называет
  for (const k of ['load', 'actor', 'input', 'status', 'check-self', 'save-self', 'save-created']) {
    const got = damaged(vet, 'Invoice', 'Pay', p => { p.prologue = p.prologue.filter(o => o.kind !== k); p.finish = p.finish.filter(o => o.kind !== k); });
    assert.equal(got[0], `Invoice.Pay: ${['check-self', 'save-self', 'save-created'].includes(k) ? 'завершение' : 'пролог'}: нет операции ${k}`, k);
  }
  // повтор
  assert.deepEqual(damaged(vet, 'Invoice', 'Pay', p => p.prologue.splice(5, 0, { ...p.prologue[5] })), [
    'Invoice.Pay: место Invoice.Pay.@guard#1 — в 2 операциях',
    'Invoice.Pay: пролог: операция guard#1 — 2 раза',
  ]);
  // перестановка: статус раньше участника; публикация раньше значений; запись раньше проверок
  assert.deepEqual(damaged(vet, 'Invoice', 'Pay', p => { [p.prologue[1], p.prologue[3]] = [p.prologue[3], p.prologue[1]]; }), [
    'Invoice.Pay: пролог: status раньше input',
    'Invoice.Pay: пролог: input раньше actor',
  ]);
  assert.deepEqual(damaged(vet, 'Invoice', 'Pay', p => { const b = p.branches[1].ops; b.unshift(b.pop()!); }), ['Invoice.Pay: ветка #1: publish раньше set paid']);
  assert.ok(damaged(vet, 'Invoice', 'Pay', p => { p.finish.reverse(); }).includes('Invoice.Pay: завершение: save-created раньше check-self'));
  // операция чужой ветки
  assert.ok(damaged(vet, 'Invoice', 'Pay', p => {
    p.branches[1].ops = [...p.branches[1].ops.filter(o => o.kind !== 'event-field'), { ...p.branches[0].ops.find(o => o.kind === 'event-field')! }];
  }).includes('Invoice.Pay: ветка #1: операция event-field PaymentReceived.amount — из ветки #0'));
  // потеря снимка: своей записи (R28) и связи, которую меняет вызов
  assert.deepEqual(damaged(lab, 'Case', 'Retitle', p => { p.branches[0].ops = p.branches[0].ops.filter(o => o.kind !== 'snapshot'); }),
    ['Case.Retitle: ветка #0: нет снимка self до первого вызова — следующий вызов читает self']);
  assert.deepEqual(damaged(lab, 'Deal', 'CreateDeal', p => { const o = p.branches[0].ops.find(o => o.kind === 'snapshot')!; o.snap = { ...o.snap!, before: ['a'] }; }),
    ['Deal.CreateDeal: ветка #0: нет снимка связи b до первого вызова — её меняет вызов, а читает следующий']);
  // проверка созданного и хук
  assert.deepEqual(damaged(lab, 'Case', 'Remark', p => { p.branches[0].ops = p.branches[0].ops.filter(o => o.kind !== 'check-created'); }),
    ['Case.Remark: ветка #0: нет операции check-created#0']);
  assert.deepEqual(damaged(lab, 'Case', 'Remark', p => { const b = p.branches[0].ops; b.unshift(...b.splice(b.findIndex(o => o.kind === 'check-created'), 1)); }),
    ['Case.Remark: ветка #0: check-created#0 раньше create#0', 'Case.Remark: ветка #0: check-created#0 раньше agent-hook#0']);
  assert.deepEqual(damaged(lab, 'Case', 'Remark', p => { p.branches[1].ops = p.branches[1].ops.filter(o => o.kind !== 'agent-hook'); }),
    ['Case.Remark: ветка #1: нет операции agent-hook']);
  // вызов фабрики раньше записи нового агрегата
  assert.ok(damaged(lab, 'Deal', 'CreateDeal', p => { p.finish.unshift(...p.finish.splice(p.finish.findIndex(o => o.kind === 'invoke'), 1)); })
    .includes('Deal.CreateDeal: завершение: invoke#0 раньше save-self'));
});

test('план с ошибкой построения останавливает исполнение и генерацию: checkedPlan — с описанием (R41c)', () => {
  const vet = irOf('examples/vetclinic');
  assert.equal(renderPlan(checkedPlan(vet, 'Invoice', 'Pay')), renderPlan(commandPlan(vet, 'Invoice', 'Pay')));
  // симулятор и генератор Go берут план только через checkedPlan
  for (const f of ['simulator/simulator.ts', 'emit-go.ts']) {
    const src = readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');
    assert.match(src, /checkedPlan\(/, f);
    assert.doesNotMatch(src, /\bcommandPlan\(/, f);
  }
  // ошибка построения — PlanError с командой и списком нарушений: индекс выражений с местом, которого план не исполняет
  const real = expressionIndex(vet);
  const own = real.all.find(x => x.owner.kind === 'command' && x.owner.aggregate === 'Invoice' && x.owner.name === 'Pay')!;
  const fake = { ...real, all: [...real.all, { ...own, site: 'Invoice.Pay#1.set.ghost' }] };
  assert.throws(() => checkedPlan(vet, 'Invoice', 'Pay', fake), (e: Error) => e instanceof PlanError
    && e.message === 'план исполнения Invoice.Pay построен неверно — это ошибка инструментов SpecScript, а не модели:\n  - Invoice.Pay: место Invoice.Pay#1.set.ghost не исполняется ни одной операцией');
});

test('правила плана не срабатывают на мутациях модели: IR без публикации события, без ветки, с другим условием исполняется (R41c)', () => {
  // мутация меняет IR (убирает событие из emits, переставляет ветки…) — план такого IR полон; не собирается только
  // мутация с неверным выражением (её отбрасывает разбор выражений, как mutate: «не собралось»)
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const ir0 = irOf(project);
    let built = 0;
    for (const m of modelMutations(ir0)) {
      const ir = structuredClone(ir0); m.apply(ir);
      let index;
      try { index = expressionIndex(ir); } catch { continue; }
      built++;
      for (const p of commandPlans(ir, index)) assert.deepEqual(planProblems(ir, p, index), [], `${project}: ${m.id}`);
    }
    assert.ok(built > 100, `${project}: собралось мутаций ${built}`);
  }
});

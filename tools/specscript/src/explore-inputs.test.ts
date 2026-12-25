// F03 M1: генератор входов поиска контрпримеров
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadIR, type IR } from './lib.ts';
import { givenVariations, nextCommands, OUTSIDER, stepVariations, type Variation } from './explore-inputs.ts';

const ROOT = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const vet = loadIR(ROOT('examples/vetclinic/out/model.ir.json')) as IR;
const lab = loadIR(ROOT('tools/lab/out/model.ir.json')) as IR;
const to = (vs: Variation[], dim: string, key?: string) => vs.filter(v => v.changed[0].dim === dim && v.changed[0].key === key).map(v => v.changed[0].to);

// счёт 2 300 ₽, оплачено 1 000 ₽: остаток 130 000 коп.
const invoice = { id: 'i1', status: 'PartiallyPaid', total: 230000, paid: 100000, clinicId: 'c1', payments: [] };
const world: any = { Invoice: { i1: invoice }, Clinic: { c1: { id: 'c1', receptionistIds: ['1003'], managerIds: ['1004'] } } };
const pay = { args: { method: 'Card', amount: 100000 }, actor: 'Receptionist', as: '1003', at: '2026-11-10T07:45:00Z' };

test('explore, входы (F03, M1): Invoice.Pay — границы в копейках, 0 и 1, способ, роли, свой и посторонний участник', () => {
  const vs = stepVariations(vet, 'Invoice', 'Pay', { self: invoice, world, action: pay });
  const amounts = to(vs, 'param', 'amount');
  for (const n of [0, 1, 129999, 130000, 130001, 139999, 140000, 140001]) assert.ok(amounts.includes(n), `сумма ${n}: ${amounts}`);
  assert.ok(to(vs, 'param', 'method').includes('Insurance'));
  assert.ok(!to(vs, 'param', 'method').includes('Card'), 'исходное значение — не вариант');
  const roles = to(vs, 'role');
  assert.ok(roles.includes('Manager'), 'роль из @by');
  assert.ok(roles.some(r => !vet.aggregates.Invoice.commands.Pay.actors!.includes(r as string)), 'роль вне @by');
  assert.deepEqual(to(vs, 'as'), ['1004', OUTSIDER]);
  // каждое — одно измерение, остальное — как в сценарии
  for (const v of vs) {
    assert.equal(v.changed.length, 1);
    const { dim, key } = v.changed[0];
    if (dim === 'param') assert.deepEqual({ ...v.action, args: { ...v.action.args, [key!]: pay.args[key as 'amount'] } }, pay);
  }
  assert.match(vs.find(v => v.changed[0].to === 140001)!.changed[0].why, /граница .*= 10001/);
});

test('explore, входы (F03, M1): время у границы minutesBetween; строки — пустая, длина у границы, @oneOf', () => {
  // Appointment.Cancel: владелец — не позже чем за 120 минут до начала
  const appt = { id: 'a1', status: 'Confirmed', ownerId: 'owner_1', clinicId: 'c1', startsAt: '2026-11-10T10:00:00Z' };
  const vs = stepVariations(vet, 'Appointment', 'Cancel', { self: appt, world: { Appointment: { a1: appt } } as any,
    action: { args: { reason: 'уезжаем' }, actor: 'Owner', as: 'owner_1', at: '2026-11-10T06:00:00Z' } });
  const at = to(vs, 'at');
  for (const t of ['2026-11-10T07:59:00Z', '2026-11-10T08:00:00Z', '2026-11-10T08:01:00Z', '2026-11-10T05:59:00Z', '2026-11-10T06:01:00Z']) assert.ok(at.includes(t), `${t}: ${at}`);
  assert.deepEqual(to(vs, 'param', 'reason').slice(0, 2), ['', '   ']);
  assert.ok(to(vs, 'as').includes(OUTSIDER), 'self.ownerId == actor.id — посторонний');
  // lab: название метки до 20 символов, цвет из списка
  const create = Object.entries(lab.aggregates).find(([, a]) => a.commands.CreateLabel)!;
  const ls = stepVariations(lab, create[0], 'CreateLabel', { world: {} as any, action: { args: { name: 'срочно', color: 'red' }, actor: 'Clerk' } });
  assert.ok(to(ls, 'param', 'name').some(n => (n as string).length === 20) && to(ls, 'param', 'name').some(n => (n as string).length === 21));
  assert.ok(to(ls, 'param', 'color').includes('green') && to(ls, 'param', 'color').includes('~'));
});

test('explore, входы (F03, M1): один seed — один список; случайные значения — после границ и внутри промежутков', () => {
  const ctx = { self: invoice, world, action: pay };
  const a = stepVariations(vet, 'Invoice', 'Pay', ctx, { seed: 27, random: 5 });
  assert.deepEqual(stepVariations(vet, 'Invoice', 'Pay', ctx, { seed: 27, random: 5 }), a);
  const base = stepVariations(vet, 'Invoice', 'Pay', ctx);
  assert.deepEqual(a.slice(0, base.length), base, 'детерминированные — первыми и те же');
  const extra = a.slice(base.length);
  assert.ok(extra.length > 0 && extra.every(v => /^случайное между/.test(v.changed[0].why)));
  for (const v of extra) {
    const [lo, hi] = v.changed[0].why.match(/-?\d+/g)!.map(Number);
    assert.ok((v.changed[0].to as number) > lo && (v.changed[0].to as number) < hi);
  }
});

test('explore, входы (F03, M1): цепочка — команды, разрешённые статусом, и одна запрещённая', () => {
  const next = nextCommands(vet, 'Invoice', 'PartiallyPaid');
  assert.deepEqual(next.filter(x => x.allowed).map(x => x.name), ['Pay', 'PayByInsurance', 'Refund']);
  assert.deepEqual(next.filter(x => !x.allowed).map(x => x.name), ['CancelInvoice']);
  assert.deepEqual(nextCommands(vet, 'Invoice', 'Refunded').map(x => [x.name, x.allowed]), [['Pay', false]]);
});

test('explore, входы (план 1.17, S2.1): даты — граница пары необязательных параметров, которых нет в сценарии; has() — с параметром и без', () => {
  const create = { args: { code: 'beagle', title: 'Бигль', sortOrder: 1, species: 'Dog' }, actor: 'Admin', at: '2026-03-05T09:00:00+03:00' };
  const vs = stepVariations(vet, 'Breed', 'CreateBreed', { world: {} as any, action: create });
  const pairs = vs.filter(v => v.changed.some(c => c.key === 'validFrom') && v.changed.some(c => c.key === 'validTo'))
    .map(v => [v.action.args.validFrom, v.action.args.validTo]);
  // validFrom <= validTo: равно, на день раньше, на день позже (оба входа подставлены от даты сценария)
  assert.deepEqual(pairs, [['2026-03-05', '2026-03-05'], ['2026-03-04', '2026-03-05'], ['2026-03-06', '2026-03-05']]);
  assert.ok(vs.every(v => v.changed.length === 1 || v.changed.every(c => /^граница input\.validFrom <= input\.validTo/.test(c.why))));
  // has(input.description) не в условии — description не подставляется; заданный параметр has() — убирается
  assert.ok(!vs.some(v => v.changed.some(c => c.key === 'description')));
  const given = stepVariations(vet, 'Breed', 'CreateBreed', { world: {} as any, action: { ...create, args: { ...create.args, validFrom: '2026-01-01' } } });
  const without = given.find(v => v.changed[0].why === 'has(input.validFrom): параметра нет');
  assert.ok(without && !('validFrom' in without.action.args));
  // validTo нет — подставляется от даты сценария, validFrom — у её границы
  assert.deepEqual(given.filter(v => v.changed[0].why.startsWith('граница')).map(v => [v.action.args.validFrom, v.action.args.validTo]),
    [['2026-03-05', '2026-03-05'], ['2026-03-04', '2026-03-05'], ['2026-03-06', '2026-03-05']]);
});

test('explore, входы (план 1.17, S2.2): строка не по формату — шаблон @matches и input.x.matches(…) в условии', () => {
  const reg = { args: { name: 'Петров', phone: '+79160000001' }, actor: 'Receptionist' };
  const vs = stepVariations(vet, 'Owner', 'Register', { world: {} as any, action: reg });
  assert.deepEqual(vs.filter(v => v.changed[0].key === 'phone' && v.changed[0].why.startsWith('не по формату')).map(v => v.changed[0].to), ['+79160000001~', 'x']);
  // код справочника — условие, а не @matches параметра
  const price = { args: { code: 'exam', title: 'Осмотр', sortOrder: 1, price: 150000 }, actor: 'Admin' };
  const ps = stepVariations(vet, 'PriceItem', 'CreatePriceItem', { world: {} as any, action: price });
  assert.deepEqual(ps.filter(v => v.changed[0].why === 'не по формату ^[a-z][a-z0-9_]*$').map(v => v.changed[0].to), ['exam~', '~']);
});

test('explore, входы (план 1.17, S2.3): связанные записи в given — статус, список, поле из эффекта; значение входа — в другом списке своей записи', () => {
  // запись на приём: условия читают clinic.receptionistIds, owner.status, pet.status, clinic.status, clinic.vetIds (id домена — числа, в файле — owner_1)
  const world: any = { Owner: { 1: { id: '1', status: 'Active' } }, Pet: { 1: { id: '1', ownerId: '1', status: 'Alive' } },
    Clinic: { msk_center: { id: 'msk_center', status: 'Open', vetIds: ['1001'], receptionistIds: ['1003'] } } };
  const given = { Owner: [{ id: '1', status: 'Active' }], Pet: [{ id: '1', ownerId: '1', status: 'Alive' }], Clinic: [{ status: 'Open', vetIds: ['1001'] }] };
  const raw = { Owner: { id: 'owner_1', status: 'Active' }, Pet: { id: 'pet_1', ownerId: 'owner_1', status: 'Alive' }, Clinic: { status: 'Open', vetIds: ['1001'] } };
  const legend = new Map([['1', new Set(['owner_1', 'pet_1'])]]);
  const action = { args: { clinicId: 'msk_center', petId: '1', ownerId: '1', vetId: '1001', reason: 'x', startsAt: '2026-11-10T07:00:00Z' }, actor: 'Receptionist', as: '1003' };
  const vs = givenVariations(vet, 'Appointment', 'Book', given, { world, action }, legend);
  assert.deepEqual(vs.map(v => [v.changed[0].key, v.changed[0].to]), [['Clinic.msk_center.receptionistIds', []],
    ['Owner.owner_1.status', 'Blocked'], ['Pet.pet_1.status', 'Deceased'], ['Clinic.msk_center.status', 'Suspended'], ['Clinic.msk_center.vetIds', []]]);
  // правка: разобранный given — по id домена, файл — по id сценария; запись без id — образец вида
  const owner = vs[1];
  assert.deepEqual(owner.patch(given)!.Owner, [{ id: '1', status: 'Blocked' }]);
  assert.deepEqual(owner.patch(raw, true)!.Owner, { id: 'owner_1', status: 'Blocked' });
  assert.deepEqual(vs[4].patch(raw, true)!.Clinic, { status: 'Open', vetIds: [] });
  // ссылка pet.ownerId — на другую запись, только если она есть в мире сценария
  assert.ok(!vs.some(v => v.changed[0].key === 'Pet.pet_1.ownerId'));
  world.Owner[2] = { id: '2', status: 'Active' };
  const two = givenVariations(vet, 'Appointment', 'Book', given, { world, action }, new Map([['1', new Set(['owner_1', 'pet_1'])], ['2', new Set(['owner_2'])]]));
  const ref = two.find(v => v.changed[0].key === 'Pet.pet_1.ownerId')!;
  assert.deepEqual([ref.changed[0].from, ref.changed[0].to, ref.patch(given)!.Pet[0].ownerId], ['owner_1', 'owner_2', '2']);
  // AssignStaff: staff.position читают эффекты; UnassignStaff: сотрудник — только в другом списке филиала
  const clinic = { id: 'msk_center', status: 'Open', vetIds: ['1001'], nurseIds: [], receptionistIds: [], managerIds: [] };
  const staffWorld: any = { Clinic: { msk_center: clinic }, Staff: { 1001: { id: '1001', status: 'Active', position: 'Vet' } } };
  const assign = givenVariations(vet, 'Clinic', 'AssignStaff', { Clinic: [{ vetIds: [] }], Staff: [{ id: '1001', position: 'Vet' }] },
    { self: { ...clinic, vetIds: [] }, world: staffWorld, action: { args: { staffId: '1001' }, actor: 'Admin' } });
  assert.deepEqual(assign.filter(v => v.changed[0].key === 'Staff.1001.position').map(v => v.changed[0].to), ['Nurse', 'Receptionist', 'Manager']);
  const un = givenVariations(vet, 'Clinic', 'UnassignStaff', { Clinic: [{ vetIds: ['1001'] }] },
    { self: clinic, world: staffWorld, action: { args: { staffId: '1001' }, actor: 'Admin' } });
  assert.deepEqual(un.map(v => v.changed.map(c => [c.key, c.to])), [
    [['Clinic.msk_center.vetIds', []], ['Clinic.msk_center.nurseIds', ['1001']]],
    [['Clinic.msk_center.vetIds', []], ['Clinic.msk_center.receptionistIds', ['1001']]],
    [['Clinic.msk_center.vetIds', []], ['Clinic.msk_center.managerIds', ['1001']]]]);
});

test('explore: для @bigint доступны оба предела и соседи 2^53', () => {
  const vs = stepVariations(lab, 'Meter', 'Read', { self: { reading: 0 }, world: {}, action: { actor: 'Clerk', args: { delta: 1 } } });
  const values = to(vs, 'param', 'delta');
  for (const n of [-9223372036854775808n, 9223372036854775807n, 9007199254740992n, 9007199254740993n, -9007199254740993n])
    assert.ok(values.includes(n), String(n));
});

test('explore, входы: границы срока в днях, рабочих днях и рабочих часах; необязательное поле — без него', () => {
  const at = (type: string, name: string, self: any, now: string) => to(stepVariations(lab, type, name, { self, world: {} as any, action: { args: {}, actor: 'Clerk', at: now } }), 'at');
  const archive = at('Case', 'Archive', { id: 'c', closedAt: '2026-10-01T09:00:00Z' }, '2026-11-05T09:00:00Z');
  for (const d of ['2026-10-30', '2026-10-31', '2026-11-01']) assert.ok(archive.some(x => String(x).startsWith(d)), `${d}: ${archive}`);
  const extension = at('Case', 'RequestExtension', { id: 'c', deadlineAt: '2026-11-13T20:59:59Z' }, '2026-11-02T07:00:00Z');
  for (const d of ['2026-11-12', '2026-11-13']) assert.ok(extension.some(x => String(x).startsWith(d)), `${d}: ${extension}`);
  assert.ok(at('Ticket', 'Remind', { id: 't', remindedAt: '2026-11-06T07:00:00Z' }, '2026-11-09T07:00:00Z').includes('2026-11-06T11:00:00Z'));
  const given = { Case: { status: 'Closed' } }, self = { id: 'c', closedAt: '2026-10-01T09:00:00Z' }, ctx = { self, world: { Case: { c: self } } as any, action: { args: {}, actor: 'Clerk' } };
  const without = (pairs: boolean) => givenVariations(lab, 'Case', 'Archive', given, ctx, undefined, pairs).find(v => v.changed[0].why === 'has(self.closedAt)');
  // связанная запись: литерал условия (previous.note != '') и числа рядом с теми, с которыми её сравнивают; запись без id — рядом с другой
  const p6 = { id: 'period_2026', previousId: 'period_2025' }, p5 = { id: 'period_2025', note: 'год' }, periods = { Period: [{ status: 'Active', previousId: 'period_2025' }, { id: 'period_2025' }] };
  const rename = givenVariations(lab, 'Period', 'RenamePeriod', periods, { self: p6, world: { Period: { period_2026: p6, period_2025: p5 } } as any, action: { args: { note: 'x' }, actor: 'Clerk' } }, undefined, false, true);
  const patched = (k: string, to: unknown) => rename.find(v => v.changed[0].key === k && v.changed[0].to === to)?.patch(periods);
  assert.deepEqual(patched('Period.period_2025.note', ''), { Period: [{ status: 'Active', previousId: 'period_2025' }, { id: 'period_2025', note: '' }] });
  assert.deepEqual(patched('Period.period_2026.previousId', null), { Period: [{ status: 'Active', previousId: null }, { id: 'period_2025' }] });
  const pools = { Pool: [{ id: 'pool_1', free: 10 }, { id: 'pool_2', free: 6 }] };
  const deal = givenVariations(lab, 'Deal', 'CreateDeal', pools, { world: { Pool: { pool_1: pools.Pool[0], pool_2: pools.Pool[1] } } as any, action: { args: { aId: 'pool_1', bId: 'pool_2' }, actor: 'Clerk' } }, undefined, false, true);
  assert.deepEqual(deal.filter(v => v.changed[0].key === 'Pool.pool_1.free').map(v => v.changed[0].to), [9, 11, 5, 6, 7]);
  assert.deepEqual([without(false), without(true)!.patch(given)], [undefined, { Case: { status: 'Closed', closedAt: null } }]);
});

test('explore, входы: время — у границы срока в месяцах и у дня месяца (#27)', () => {
  // настоящая модель с подменёнными условиями: Appointment.Cancel ветклиники и поля срока
  const ir: any = structuredClone(vet), a = ir.aggregates.Appointment;
  Object.assign(a.fields, { begin: { type: 'plainDate' }, payDay: { type: 'int' } });
  a.commands.Cancel.guards = [{ error: 'E', expr: 'date(now) >= addMonths(self.begin, 1)' }, { error: 'E', expr: 'dayOfMonth(date(now)) != self.payDay' }];
  const at = to(stepVariations(ir, 'Appointment', 'Cancel', { self: { id: 'n', begin: '2026-01-31', payDay: 15 }, world: {} as any, action: { args: { reason: 'x' }, actor: 'Owner', as: 'o', at: '2026-05-10T07:00:00Z' } }), 'at')
    .map(x => String(x).slice(0, 10));
  for (const d of ['2026-02-27', '2026-02-28', '2026-03-01', '2026-05-14', '2026-05-15', '2026-05-16']) assert.ok(at.includes(d), `${d}: ${at}`);
});

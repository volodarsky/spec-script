// impact (этап D): цель — правило, команда, колонка; последствия и граница анализа. node --test src/impact-effects.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Ajv } from 'ajv';
import { parse } from 'yaml';
import { commandReads } from './command-reads.ts';
import { allCommands } from './effects.ts';
import { resolvedExpressions } from './expr-scope.ts';
import { graph, impact } from './impact.ts';
import { fieldColumns, ruleSites } from './impact-effects.ts';
import { loadIR } from './lib.ts';
import { buildRel } from './rel.ts';
import { checkHandlers } from './handlers.ts';
import { fingerprint } from './generation.ts';

const TOOLS = join(import.meta.dirname, '..'), VET = join(TOOLS, '../../examples/vetclinic'), LAB = join(TOOLS, '../lab');
const validate = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')));
const cli = (dir: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'impact', ...args], { cwd: dir, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
};
const json = (dir: string, target: string): any => {
  const doc: any = JSON.parse(cli(dir, target, '--json').out);
  assert.ok(validate(doc), JSON.stringify(validate.errors));
  return doc;
};

test('правило: проверка, отказ, роли, переходы, записи, колонки, события, сценарии', () => {
  const { result } = json(VET, 'Invoice.withinChange');
  assert.equal(result.target, 'rule');
  assert.deepEqual(result.affected.map((x: any) => [x.path, x.via]), [[['Invoice.withinChange', 'Invoice.Pay'], ['reads']]]);
  assert.ok(result.affected[0].scenarios.length > 10);
  const [pay] = result.operations;
  assert.deepEqual([pay.uses, pay.errors, pay.roles], [[{ address: 'Invoice.Pay.@guard.Overpayment', as: 'guard', error: 'Overpayment' }], ['Overpayment'], ['Receptionist', 'Manager']]);
  assert.deepEqual(pay.transitions, [{ from: ['Issued', 'PartiallyPaid'], to: 'Paid' }, { from: ['Issued', 'PartiallyPaid'], to: 'PartiallyPaid' }]);
  assert.deepEqual([pay.writes, pay.events], [['Invoice.status', 'Invoice.paid', 'Invoice.payments'], ['PaymentReceived', 'InvoicePaid']]);
  assert.ok(pay.columns.includes('invoice.paid') && pay.columns.includes('invoice_payments.amount'));
});

test('правило в @let и в другом правиле: видны места, где его имени нет', () => {
  // accepted (@let) записан через coversRest: значения paid и payments, поле события, постусловие
  const uses = json(VET, 'Invoice.coversRest').result.operations[0].uses.map((u: any) => `${u.as} ${u.address}`);
  for (const u of ['branch Invoice.Pay.@branch.Paid', 'value Invoice.Pay.@branch.else.set.paid', 'event Invoice.Pay.@eventField.PaymentReceived.amount', 'ensures Invoice.Pay.@ensures.payment-recorded'])
    assert.ok(uses.includes(u), `${u}: ${uses}`);
  const desk = json(VET, 'Invoice.clinicDesk').result;
  assert.ok(desk.affected.some((x: any) => x.path.join() === 'Invoice.clinicDesk,Invoice.canSee,Invoice.read'));
  // соседний агрегат с таким же именем правила не затронут
  assert.ok(!desk.operations.some((o: any) => o.operation.startsWith('Appointment.')));
  assert.ok(desk.operations.find((o: any) => o.operation === 'Invoice.PayByInsurance').limits.some((l: string) => /insuranceCovers/.test(l)));
});

test('команда: кто её вызывает; колонка: обратный путь к полю даёт то же, что само поле', () => {
  const c = json(VET, 'Appointment.CompleteVisit').result;
  assert.deepEqual([c.target, c.affected.map((x: any) => [x.target, x.via]), c.operations.map((o: any) => o.operation)],
    ['command', [['Visit.Complete', ['calls']]], ['Appointment.CompleteVisit', 'Visit.Complete']]);
  assert.match(cli(VET, 'Visit.Complete').out, /другие команды её не вызывают/);
  const column = json(VET, 'invoice.paid').result, field = json(VET, 'Invoice.paid').result;
  assert.deepEqual([column.target, column.fields], ['column', ['Invoice.paid']]);
  assert.deepEqual(column.operations, field.operations);
  assert.deepEqual(column.affected.map((x: any) => x.path.slice(1)), field.affected.map((x: any) => x.path));
  for (const t of ['invoice.version', 'nope.paid', 'Invoice.nope']) assert.equal(json(VET, t).diagnostics[0].code, 'impact.target', t);
});

test('у каждого поля обоих проектов есть колонка; каждое использованное правило ведёт к операции', () => {
  for (const dir of [VET, LAB]) {
    const ir = loadIR(join(dir, 'out/model.ir.json')), rel = buildRel(ir, parse(readFileSync(join(dir, 'profile.yaml'), 'utf8'))), columns = fieldColumns(rel);
    for (const [an, a] of Object.entries(ir.aggregates)) for (const f of Object.keys(a.fields)) assert.ok(columns.get(`${an}.${f}`)?.length, `${an}.${f}`);
    assert.ok(ruleSites(ir).length);
    for (const { site, rules } of ruleSites(ir)) for (const r of rules) {
      const x = impact(ir, `${site.split('.')[0]}.${r}`, new Map(), rel);
      assert.ok(x.target === 'rule' && x.affected.length, `${site} ${r}`);
    }
  }
});

test('граница: параметр, который обрабатывает код impl/, назван', () => {
  const ir = loadIR(join(LAB, 'out/model.ir.json')), all = Object.entries(ir.aggregates).flatMap(([an, a]) => Object.keys(a.commands).map(c => `${an}.${c}`));
  const limits = all.flatMap(c => impact(ir, c, new Map()).operations.filter(o => o.operation === c).flatMap(o => o.limits.filter(l => /impl\//.test(l)).map(() => c)));
  assert.ok(limits.length, 'в lab есть команды с кодом агента');
  // без Postgres колонок нет, остальное — есть
  assert.deepEqual(impact(ir, limits[0], new Map()).operations[0].columns, []);
});

test('handlers: обработчик виден у события, команды и поля; без записи — граница; устаревшее — ошибка; на генерацию не влияет', () => {
  const ir = loadIR(join(VET, 'out/model.ir.json')), file = 'go/impl/effects.go';
  const list = checkHandlers(ir, [{ on: 'InvoicePaid', file, changes: ['Invoice.number', 'чек в кассе'] }, { on: 'Visit.Complete', file, note: 'печать' }], VET);
  const at = (t: string) => impact(ir, t, new Map(), undefined, list);
  assert.deepEqual(at('Invoice.withinChange').handlers.map(h => h.on), ['InvoicePaid']);
  assert.deepEqual(at('Invoice.number').handlers.map(h => h.on), ['InvoicePaid', 'Visit.Complete']);
  assert.deepEqual(at('Clinic.phone').handlers, []);
  // InvoicePaid описан, PaymentReceived — нет
  assert.ok(at('Invoice.withinChange').limits.some(l => /не описаны.*: PaymentReceived$/.test(l)), JSON.stringify(at('Invoice.withinChange').limits));
  const error = (h: unknown) => { try { checkHandlers(ir, h, VET); return ''; } catch (e) { return (e as Error).message; } };
  for (const [h, re] of [[{ on: 'Nope', file }, /нет события Nope/], [{ on: 'Invoice.Nope', file }, /нет команды Invoice\.Nope/], [{ on: 'InvoicePaid', file: 'go/impl/gone.go' }, /нет файла go\/impl\/gone\.go/],
    [{ on: 'InvoicePaid', file: 'go/impl' }, /нет файла/], [{ on: 'InvoicePaid', file: '../x.go' }, /внутри него/], [{ on: 'InvoicePaid', file, changes: ['Invoice.nope'] }, /нет поля Invoice\.nope/],
    [{ on: 'InvoicePaid', file, what: 1 }, /«what»/], ['InvoicePaid', /нужна запись/]] as const) assert.match(error([h]), re);
  assert.match(error({}), /нужен список/);
  assert.match(error([{ on: 'InvoicePaid', file }, { on: 'InvoicePaid', file: './go/impl/effects.go' }]), /уже записаны/);
  // все ошибки сразу
  assert.equal(error([{ on: 'Nope', file: 'nope' }]).split('\n').length, 2);
  assert.equal(fingerprint(ir, { storage: {}, handlers: list as any }), fingerprint(ir, { storage: {} }));
  // запись ветклиники — через CLI
  assert.deepEqual(json(VET, 'Invoice.PayByInsurance').result.handlers.map((h: any) => h.on), ['Invoice.PayByInsurance']);
  assert.match(cli(VET, 'Invoice.PayByInsurance').out, /Ручной код .*\n  Invoice\.PayByInsurance — go\/impl\/effects\.go; спрашивает страховую/);
});

test('чтения — отдельно от записей: своя запись, другая — по связи, с местом и отказом', () => {
  const at = (dir: string, c: string) => json(dir, c).result.operations.find((o: any) => o.operation === c), read = (o: any, field: string) => o.reads.filter((r: any) => r.field === field);
  const book = at(VET, 'Appointment.Book');
  assert.deepEqual(read(book, 'Clinic.status'), [{ field: 'Clinic.status', record: 'other', via: 'clinic', uses: [{ address: 'Appointment.Book.@guard.ClinicSuspended', as: 'guard', error: 'ClinicSuspended' }] }]);
  assert.ok(!book.reads.some((r: any) => r.record === 'own'), 'новая запись своей прежней не имеет');
  assert.ok(!book.writes.includes('Clinic.status'));
  const pay = at(VET, 'Invoice.Pay');
  assert.deepEqual(read(pay, 'Invoice.status'), [{ field: 'Invoice.status', record: 'own', via: 'self', uses: [{ as: 'status' }] }]);
  assert.ok(read(pay, 'Invoice.paid')[0].uses.some((u: any) => u.as === 'value') && pay.writes.includes('Invoice.paid'), 'поле и читают, и пишут');
  const text = cli(VET, 'Appointment.Book').out;
  assert.match(text, /\n    читает по связи clinic: .*Clinic\.status \(отказ ClinicSuspended\).*\n(.*\n)*    пишет: Appointment\.id/);
  // список «все, кто ссылается»: назван и сам список, и вызов его команд; выборка чтений отдельно не перечисляет
  assert.deepEqual(read(at(LAB, 'Case.Close'), 'Task.caseId').map((r: any) => [r.record, r.via, r.uses]), [['other', 'tasks', [{ as: 'call' }]]]);
  assert.equal(json(VET, 'Clinic.status').result.operations.find((o: any) => o.operation === 'Clinic.OpenClinics').reads, undefined);
});

test('обход чтений один: каждое чтение команды — связь графа, и наоборот', () => {
  for (const dir of [VET, LAB]) {
    const ir = loadIR(join(dir, 'out/model.ir.json')), all = resolvedExpressions(ir), edges = graph(ir), want = new Set<string>();
    for (const op of allCommands(ir)) for (const r of commandReads(ir, op, all)) want.add(`${r.aggregate}.${r.field} ${op}`);
    const got = [...edges].flatMap(([from, es]) => es.filter(e => e.kind === 'command' && e.via === 'reads' && !(ir.aggregates[from.split('.')[0]] as any).rules?.[from.split('.').at(-1)!]).map(e => `${from} ${e.target}`));
    assert.ok(got.length > 100);
    assert.deepEqual(got.filter(x => !want.has(x)), []);
    assert.deepEqual([...want].filter(x => !edges.get(x.split(' ')[0])?.some(e => e.via === 'reads' && e.target === x.split(' ')[1])), []);
  }
});

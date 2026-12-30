// Операция целиком (D1 плана 1.70): блокировки, чтения без них, вызванные команды, уникальность. node --test src/operation.test.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Ajv } from 'ajv';
import { allCommands } from './effects.ts';
import { resolvedExpressions } from './expr-scope.ts';
import { loadIR, loadScenarios, ownerOf } from './lib.ts';
import { operation, operationText } from './operation.ts';

const TOOLS = join(import.meta.dirname, '..'), VET = join(TOOLS, '../../examples/vetclinic'), LAB = join(TOOLS, '../lab');
const load = (dir: string) => { const ir = loadIR(join(dir, 'out/model.ir.json')), all = resolvedExpressions(ir); return { ir, of: (op: string) => operation(ir, op, all) }; };
const vet = load(VET), lab = load(LAB);
const cli = (dir: string, ...a: string[]) => spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...a], { cwd: dir, encoding: 'utf8' }).stdout;

test('блокировки по порядку, чтения без них, вызванные команды и код проекта', () => {
  const v = vet.of('Visit.Vaccinate');
  assert.deepEqual(v.locks.map(p => p.map(l => `${l.aggregate} ${l.via}${l.many ? '*' : ''}`)), [['Visit self', 'Pet pet', 'Vaccination pet.vaccinations*']]);
  assert.deepEqual([...new Set(v.reads.map(r => `${r.command} ${r.aggregate}.${r.field}`))].sort(),
    ['Pet.RecordVaccination DictSpecies.vaccinationIntervalDays', 'Visit.Vaccinate Clinic.nurseIds', 'Visit.Vaccinate Clinic.vetIds', 'Visit.Vaccinate Vaccine.status']);
  const text = operationText(v).join('\n');
  assert.match(text, /Через вызов Pet\.RecordVaccination: пишет status; создаёт Vaccination; события VaccinationGiven/);
  assert.match(text, /Через вызов Pet\.RecordVaccination → Vaccination\.Renew: /);
  // @hold: запись заперта разделяемо, и среди чтений без блокировки её нет
  const book = vet.of('Appointment.Book');
  assert.deepEqual(book.locks, [[{ command: 'Appointment.Book', aggregate: 'Clinic', via: 'clinic', many: false, path: [], shared: true }]]);
  assert.ok(!book.reads.some(r => r.aggregate === 'Clinic'));
  assert.deepEqual(vet.of('Invoice.PayByInsurance').unknown, ['внешнее правило insuranceCovers']);
  // своя запись и больше ничего — раздела нет
  assert.deepEqual(allCommands(vet.ir).filter(op => { const x = vet.of(op); return !x.reads.length && !x.nested.length && !x.unique.length && !x.unknown.length && x.locks.flat().every(l => l.via === 'self'); }).flatMap(op => operationText(vet.of(op))), []);
});

test('уникальность: отказ — у команд, которые могут занять значение, и только у них', () => {
  const who = (error: string, m = vet) => allCommands(m.ir).filter(op => m.of(op).unique.some(u => u.error === error));
  // отмена, приход и завершение статус меняют, но занятое время не занимают
  assert.deepEqual(who('SlotTaken'), ['Appointment.Request', 'Appointment.Book', 'Appointment.WalkIn', 'Appointment.Reschedule']);
  assert.deepEqual(who('PhoneTaken'), ['Owner.Register', 'Owner.UpdateContacts']);
  assert.deepEqual(vet.of('Visit.Complete').unique, [{ command: 'Visit.Complete', aggregate: 'Invoice', fields: ['number'], error: 'InvoiceNumberTaken' }]);
});

test('каждый отказ уникальности из сценариев предсказан', () => {
  const seen: string[] = [];
  for (const [dir, m] of [[VET, vet], [LAB, lab]] as const) {
    const aggregates = Object.values<any>(m.ir.aggregates), rules = JSON.stringify(aggregates.map(a => Object.values<any>(a.commands).map(c => [c.guards, c.forbidden, c.otherwise])));
    // ошибка, у которой нет другой причины: не проверка и не запрет по статусу
    const errors = new Set(aggregates.flatMap(a => [...a.unique ?? [], ...a.uniqueBy ?? []].map(u => u.error)).filter(e => !rules.includes(`"${e}"`)));
    for (const f of readdirSync(join(dir, 'spec')).filter(f => f.endsWith('.scenarios.yaml'))) {
      const file = loadScenarios(join(dir, 'spec', f), undefined, undefined, m.ir);
      for (const x of [...file.scenarios, ...(file.flows ?? []).flatMap(w => w.steps)] as any[]) {
        const error = x.then?.error, op = x.when && `${ownerOf(m.ir, x.when.command)}.${x.when.command}`;
        if (!op || !errors.has(error)) continue;
        seen.push(error);
        assert.ok(m.of(op).unique.some(u => u.error === error), `${x.id ?? file.title}: ${op} → ${error}`);
      }
    }
  }
  assert.deepEqual(seen.sort(), ['BatchAlreadyReceived', 'ChipTaken', 'DuplicateCase', 'PhoneTaken', 'ReviewExists', 'RoomPlaceTaken', 'ShelfNameTaken', 'SlotTaken', 'TagTitleTaken']);
});

test('explain и impact: одни и те же отказы; у поля — без списка чтений', () => {
  const validate: { (x: unknown): boolean; errors?: unknown } = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')));
  const json = (...a: string[]) => { const d: any = JSON.parse(cli(VET, ...a, '--json')); assert.ok(validate(d), JSON.stringify(validate.errors)); return d.result; };
  assert.ok(json('explain', 'Appointment.Book').operation.unique.some((u: any) => u.error === 'SlotTaken'));
  const by = (target: string) => Object.fromEntries(json('impact', target).operations.map((o: any) => [o.operation, o.errors]));
  assert.ok(by('Appointment.vetId')['Appointment.Book'].includes('SlotTaken'));
  assert.ok(!by('Appointment.reason')['Appointment.Book'].includes('SlotTaken'), 'поле не входит в набор');
  assert.match(cli(VET, 'explain', 'Appointment.Book'), /Не повторяется: Appointment\.vetId \+ startsAt → отказ SlotTaken/);
  assert.match(cli(VET, 'impact', 'Appointment.Book'), /читает по связи clinic/);
  assert.doesNotMatch(cli(VET, 'impact', 'Clinic.status'), /читает у своей записи|читает по связи/);
});

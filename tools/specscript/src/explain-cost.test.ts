// Цена команды в сценарии (explain --scenario, D3 плана 1.70). node --test src/explain-cost.test.ts
// Замер — на ветклинике; нужны Go и Docker или SPEC_PG_URL.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Ajv } from 'ajv';
import { pickExample, splitRequest, statementOf } from './explain-cost.ts';

const TOOLS = join(import.meta.dirname, '..'), VET = join(TOOLS, '../../examples/vetclinic');
const tables = new Map([['invoice', 'Invoice'], ['invoice_lines', 'Invoice'], ['clinic', 'Clinic']]);

test('запрос SQL: таблица — не из подзапроса, блокировка, номер', () => {
  const of = (sql: string) => { const { sql: _, ...x } = statementOf(sql, tables); return x; };
  assert.deepEqual(of('SELECT (SELECT k.uuid FROM clinic k WHERE k.id = 1), pos FROM invoice_lines WHERE id = (SELECT id FROM invoice)'), { what: 'read', table: 'invoice_lines', aggregate: 'Invoice' });
  assert.deepEqual(of('SELECT id FROM "app"."invoice" WHERE id = $1 FOR UPDATE'), { what: 'lock', table: 'invoice', aggregate: 'Invoice' });
  assert.deepEqual(of("SELECT pg_advisory_xact_lock(hashtext('x'))"), { what: 'lock' });
  assert.deepEqual(of('SELECT nextval($1::regclass)'), { what: 'number' });
  assert.deepEqual(of('INSERT INTO journal (a) VALUES ($1)'), { what: 'write', table: 'journal' });
});

test('команда — первая транзакция; одинаковые запросы посчитаны; без транзакции команды нет', () => {
  const x = splitRequest(['begin', 'SELECT 1 FROM clinic', 'SELECT 1 FROM clinic', 'UPDATE invoice SET a = 1', 'commit', 'begin', 'SELECT 1 FROM invoice', 'commit'], tables);
  assert.deepEqual([x.command.statements.length, x.command.repeats, x.rest.statements.length, x.rest.repeats], [5, [{ sql: 'SELECT 1 FROM clinic', times: 2 }], 3, []]);
  assert.deepEqual(splitRequest(['SELECT 1 FROM clinic'], tables).command.statements, []);
});

test('сценарий и шаг: чужой сценарий и неоднозначный шаг — отказ с подсказкой', () => {
  const ex = (id: string, step?: number) => ({ id, title: '', link: '', location: {} as any, ...(step ? { step } : {}) }), all = [ex('a/one'), ex('a/flow', 1), ex('a/flow', 3)];
  assert.deepEqual(pickExample('A.B', { scenario: 'a/one', rounds: 1 }, all), { index: 0 });
  assert.deepEqual(pickExample('A.B', { scenario: 'a/flow', step: 3, rounds: 1 }, all), { index: 1, step: 3 });
  assert.throws(() => pickExample('A.B', { scenario: 'a/flow', rounds: 1 }, all), /--step 1 \| 3/);
  assert.throws(() => pickExample('A.B', { scenario: 'a/flow', step: 2, rounds: 1 }, all), /шаг 2/);
  assert.throws(() => pickExample('A.B', { scenario: 'b/none', rounds: 1 }, all), /не выполняет A\.B/);
});

const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL && spawnSync('docker', ['info']).status !== 0 ? 'нет Postgres' : false;
test('замер на ветклинике: успех, отказ шага, списки — одним запросом; временная база убрана', { skip }, async () => {
  const validate: { (x: unknown): boolean; errors?: unknown } = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')));
  const cost = (...a: string[]) => new Promise<any>((ok, bad) => {
    const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'explain', ...a, '--postgres', '--rounds', '3', '--json'], { cwd: VET });
    let out = '';
    p.stdout.setEncoding('utf8').on('data', x => { out += x; });
    p.on('close', () => { try { const d = JSON.parse(out); assert.ok(validate(d), JSON.stringify(validate.errors)); ok(d); } catch (e) { bad(e); } });
  });
  const [pay, flow, complete, timer] = await Promise.all([cost('Invoice.Pay', '--scenario', 'inv/pay-part'), cost('Invoice.Pay', '--scenario', 'inv/pay-flow', '--step', '2'),
    cost('Visit.Complete', '--scenario', 'visit/complete'), cost('Appointment.ExpireRequest', '--scenario', 'appt/expire-request')]);
  const what = (p: any) => p.statements.filter((s: any) => s.what !== 'transaction').map((s: any) => `${s.what} ${s.table}`);
  const c = pay.result.cost;
  assert.deepEqual([c.code, what(c.command)[0], c.time.samples, c.run.trace], [200, 'lock invoice', 3, false]);
  assert.deepEqual(what(c.command).filter((s: string) => s.startsWith('write')), ['write invoice', 'write invoice_payments', 'write journal', 'write outbox']);
  assert.ok(what(c.rest).length && what(c.rest).every((s: string) => s.startsWith('read')), 'после команды — только чтение');
  // записанные таблицы — среди возможных по модели
  assert.deepEqual(pay.result.operation.locks.map((p: any) => p.map((l: any) => l.aggregate)), [['Invoice']]);
  assert.equal(flow.result.cost.code, 422);
  assert.deepEqual([what(flow.result.cost.command).filter((s: string) => s.startsWith('write')), what(flow.result.cost.rest)], [[], ['write journal']]);
  assert.equal(what(complete.result.cost.command).filter((s: string) => s === 'read dict_service').length, 1, 'две услуги прейскуранта — одним запросом');
  assert.equal(what(complete.result.cost.command).filter((s: string) => s === 'write invoice_lines').length, 1, 'две строки счёта — одним запросом');
  // место модели у каждого запроса команды: чему понадобилась связь, вызванная команда, создание
  const placed = (p: any) => p.statements.filter((s: any) => s.what !== 'transaction');
  for (const x of [pay, flow, complete]) assert.ok([...placed(x.result.cost.command), ...placed(x.result.cost.rest)].every((s: any) => s.place && s.place.kind !== 'code'), 'место не установлено');
  const at = (table: string, what: string) => { const { go, location, ...p } = placed(complete.result.cost.command).find((s: any) => s.table === table && s.what === what).place; assert.match(go, /^go\/pg\/zz_\w+\.go:\d+$/); assert.match(location.file, /^tsp\//); return p; };
  assert.deepEqual(at('visit', 'lock'), { kind: 'own', through: ['Visit.Complete'], name: 'Visit' });
  assert.deepEqual(at('clinic', 'read'), { kind: 'link', through: ['Visit.Complete'], name: 'clinic', usedBy: 'Visit.Complete.@guard.NotClinicVet' });
  assert.deepEqual(at('dict_service', 'read'), { kind: 'link', through: ['Visit.Complete'], name: 'services', usedBy: 'Invoice.lines' });
  assert.deepEqual(at('appointment', 'write'), { kind: 'save', through: ['Visit.Complete', 'Appointment.CompleteVisit'], name: 'Appointment' });
  assert.deepEqual(at('invoice_lines', 'write'), { kind: 'create', through: ['Visit.Complete'], name: 'Invoice' });
  assert.deepEqual(at('pet', 'read').kind, 'notify');
  assert.deepEqual([timer.ok, timer.diagnostics[0].code], [false, 'explain.scenario']);
});

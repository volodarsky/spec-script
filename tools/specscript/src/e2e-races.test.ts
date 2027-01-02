// Одновременные запросы (e2e --races; план после 1.34, C4): план проверок и поломки, которые видны только при одновременности.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const TOOLS = resolve(import.meta.dirname, '..'), VET = resolve(TOOLS, '../../examples/vetclinic'), LAB = resolve(TOOLS, '../lab'), BIN = join(TOOLS, 'bin/specscript.ts');
const env = { ...process.env, SPEC_TOOLS: TOOLS };
const run = (cwd: string, args: string[]) => new Promise<{ code: number | null; out: string; d: any }>(res => {
  const p = spawn(process.execPath, [BIN, 'e2e', '--races', ...args, '--json'], { cwd, env }); let out = '';
  p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.resume(); p.on('close', code => { let d; try { d = JSON.parse(out); } catch { /* не JSON */ } res({ code, out, d }); });
});

test('e2e --races --list: проверяются заявленные гарантии, остальное названо с причиной', async () => {
  const [a, lab, ...wrong] = await Promise.all([run(VET, ['--list']), run(LAB, ['--list']), run(VET, ['--main', './cmd/vetclinic']), run(VET, ['--refusals']), run(VET, ['--list', '--scenario', 'inv/pay-zero'])]);
  assert.equal(a.code, 0, a.out.slice(0, 2000));
  const by = new Map<string, any>(a.d.result.races.map((x: any) => [x.id, x]));
  assert.equal(by.size, a.d.result.races.length);
  const expected = (id: string) => by.get(id)?.expected;
  assert.equal(expected('inv/pay-part~twice'), 'успех + успех');
  assert.equal(expected('inv/pay-part~version'), 'успех + PreconditionFailed');
  assert.equal(expected('inv/pay-part~key'), 'успех + успех');
  assert.equal(expected('appt/book~twice'), 'успех + SlotTaken');   // @unique
  assert.equal(expected('inv/cancel~with-Pay'), 'успех + InvoiceClosed или HasPayments + успех');
  const why = lab.d.result.skipped.map((x: any) => `${x.what}: ${x.reason}`).join('\n');
  assert.match(why, /Case\.Remark: эффект impl/);
  assert.match(why, /Board\.AddExpert: повтор добавляет в список членства/);
  for (const w of wrong) assert.equal(w.d.diagnostics[0].code, 'cli.option');
});

const docker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0 || !!process.env.SPEC_PG_URL;
test('e2e --races: номер @number вправе уйти вперёд только на число отказов', async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(LAB);   // модуль при загрузке читает profile.yaml проекта
  const { shiftedNumbers } = await import('./e2e-run.ts');
  const ir = JSON.parse(readFileSync(join(LAB, 'out/model.ir.json'), 'utf8'));
  const got = (n: string) => ({ created: [{ type: 'Case', state: { number: n, title: 'Новая' } }], events: [{ data: { number: n } }] });
  const want = got('КНО-2026-00001');
  assert.deepEqual(shiftedNumbers(ir, want, got('КНО-2026-00002'), 1), got('КНО-2026-00002'));
  // отказа не было, сдвиг больше числа отказов, номер назад, другой год, не по шаблону — остаётся расхождением
  for (const [n, refused] of [['КНО-2026-00002', 0], ['КНО-2026-00003', 1], ['КНО-2026-00000', 1], ['КНО-2025-00002', 1], ['КНО-2026-2', 1]] as const)
    assert.deepEqual(shiftedNumbers(ir, want, got(n), refused), want, n);
  // год и номер могут стоять в шаблоне дважды, с разной шириной и без разделителя: согласованы должны быть все места
  for (const [number, was, good, ...wrong] of [
    ['{yyyy}-{seq}-{yyyy}', '2026-1-2026', '2026-2-2026', '2026-2-2027', '2027-2-2026', '2027-2-2027', '2026-4-2026'],
    ['{seq}/{seq:4}', '9/0009', '10/0010', '10/0011', '10/10', '9/0010'],
    ['{seq}{seq}', '1212', '1313', '1213'], ['{yyyy}{seq}', '20269', '202610', '202710'], ['{seq}{yyyy}', '92026', '102026', '102027'],
    ['N.{seq:2}', 'N.99', 'N.100', 'Nx100'], ['{seq:5}', '00001', '00002', '2'], ['{seq}', '999', '1000', '01000'],
  ]) {
    const own = { aggregates: { Doc: { fields: { number: { number } } } } }, doc = (v: string) => ({ created: [{ type: 'Doc', state: { number: v } }] });
    assert.deepEqual(shiftedNumbers(own as any, doc(was), doc(good), 2), doc(good), `${number}: ${good}`);
    assert.deepEqual(shiftedNumbers(own as any, doc(was), doc(good), 0), doc(was), `${number}: отказов не было`);
    for (const bad of wrong) assert.deepEqual(shiftedNumbers(own as any, doc(was), doc(bad), 2), doc(was), `${number}: ${bad}`);
  }
});

test('e2e --races: потерянное изменение при двух успехах, неучтённые If-Match и ключ запроса — найдены; повтор даёт то же', { skip: !docker && 'нет Docker и SPEC_PG_URL' }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-races-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(VET, dir, { recursive: true, filter: p => !/\/(node_modules|web|html)(\/|$)/.test(p.slice(VET.length)) });
  symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'), 'dir');
  // правка — в теле одной функции: у соседних команд такой же код
  const change = (f: string, within: string, a: string, b: string) => {
    const p = join(dir, f), s = readFileSync(p, 'utf8'), from = s.indexOf(within), at = s.indexOf(a, from);
    assert.ok(from >= 0 && at >= 0, `${f}: ${within} … ${a}`);
    writeFileSync(p, s.slice(0, at) + b + s.slice(at + a.length));
  };
  writeFileSync(join(dir, 'go/go.mod'), readFileSync(join(dir, 'go/go.mod'), 'utf8').replaceAll('../../../tools/specscript/runtime', join(TOOLS, 'runtime')));
  // счёт: ни блокировки, ни сверки версии — второй платёж затирает первый, а оба ответа 200
  change('go/pg/zz_invoice.go', ') load(', 'query += " FOR UPDATE"', 'query += ""');
  // …и прежние строки списков неизвестны: иначе вторая вставка платежа попала бы на занятый номер и получила отказ
  change('go/pg/zz_invoice.go', ') load(', 'if lock && (', 'if false && (');
  change('go/pg/zz_invoice.go', '"UPDATE invoice SET', ' AND version = ', ' AND 0 <= ');
  // владелец: If-Match не проверяется; питомец: повтор по ключу выполняет команду ещё раз
  change('go/domain/owner/zz_commands.go', ') UpdateContacts(', 'if err := specrt.CheckVersion(x.Version, opts); err != nil {', 'if err := specrt.CheckVersion(x.Version, nil); err != nil {');
  change('go/domain/pet/zz_commands.go', ') AddAllergy(', 'specrt.RequestKey(ctx)', '""');
  assert.equal(spawnSync(process.execPath, [join(TOOLS, 'src/generation.ts'), '--write'], { cwd: dir, env }).status, 0);
  const pick = (d: any) => Object.fromEntries(d.result.scenarios.map((s: any) => [s.id, s]));
  const contacts = 'owner/contacts-blocked', allergy = 'pet/allergy';
  const r = await run(dir, ['inv/pay-part', contacts, allergy].flatMap(x => ['--scenario', x]).concat('--report-dir', 'rep/races'));
  assert.equal(r.code, 1, r.out.slice(0, 3000));
  const got = pick(r.d), failed = (id: string) => got[id].steps[0].observations.filter((o: any) => o.status === 'failed').map((o: any) => o.expectation);
  // исходы верные, потеря видна только по записи
  assert.deepEqual(failed('inv/pay-part~twice'), ['весь итог — как у команд по очереди']);
  assert.equal(got['inv/pay-part~twice'].steps[0].requests.filter((q: any) => q.status === 200).length, 2);
  assert.ok(failed(`${contacts}~version`).includes('исходы запросов'));
  assert.equal(got[`${allergy}~key`].status, 'failed');
  // соседние проверки, которых поломка не касается
  assert.deepEqual([got[`${contacts}~twice`].status, got[`${allergy}~twice`].status], ['passed', 'passed']);
  const bad = (x: any) => Object.values<any>(pick(x)).filter(s => s.status !== 'passed').map(s => s.id).sort();
  const again = await new Promise<any>(res => { const p = spawn(process.execPath, [BIN, 'e2e', '--replay', 'rep/races', '--json'], { cwd: dir, env }); let out = ''; p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.resume(); p.on('close', () => res(JSON.parse(out))); });
  assert.deepEqual(bad(again), bad(r.d));
  const merged = spawnSync(process.execPath, [BIN, 'e2e', '--merge', 'rep/races', '--report-dir', 'rep', '--json'], { cwd: dir, env, encoding: 'utf8' }), m = JSON.parse(readFileSync(join(dir, 'rep/matrix.json'), 'utf8'));
  assert.equal(merged.status, 1);
  assert.deepEqual([m.layers.map((l: any) => l.layer), m.races.length], [['model'], r.d.result.races.length]);
});

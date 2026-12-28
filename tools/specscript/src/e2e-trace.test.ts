// Ход исполнения в процессе сервера (e2e --trace; B3 плана после 1.41): поломка, при которой ответ, база и события верны.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const TOOLS = resolve(import.meta.dirname, '..'), VET = resolve(TOOLS, '../../examples/vetclinic'), BIN = join(TOOLS, 'bin/specscript.ts');
const env = { ...process.env, SPEC_TOOLS: TOOLS };
const run = (cwd: string, args: string[]) => new Promise<{ code: number | null; out: string; d: any }>(res => {
  const p = spawn(process.execPath, [BIN, 'e2e', ...args, '--json'], { cwd, env }); let out = '';
  p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.resume(); p.on('close', code => { let d; try { d = JSON.parse(out); } catch { /* не JSON */ } res({ code, out, d }); });
});
const docker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0 || !!process.env.SPEC_PG_URL;
const WAY = 'ход исполнения — как в модели';

test('e2e --trace: проверки местами — ответ, база и события верны, а ход другой; таймер с повторным проходом виден', { skip: !docker && 'нет Docker и SPEC_PG_URL' }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-trace-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(VET, dir, { recursive: true, filter: p => !/\/(node_modules|web|html)(\/|$)/.test(p.slice(VET.length)) });
  symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'), 'dir');
  const mod = join(dir, 'go/go.mod');
  writeFileSync(mod, readFileSync(mod, 'utf8').replaceAll('../../../tools/specscript/runtime', join(TOOLS, 'runtime')));
  const file = join(dir, 'go/domain/invoice/zz_commands.go'), src = readFileSync(file, 'utf8');
  const block = (at: string) => { const i = src.indexOf(`\t// ${at}: `); assert.ok(i > 0, at); return src.slice(i, src.indexOf('\n\t}\n', i) + 4); };
  const a = block('Invoice.Pay.@guard.NotClinicStaff'), b = block('Invoice.Pay.@guard.UseInsurancePayment');
  assert.ok(src.includes(a + b));
  writeFileSync(file, src.replace(a + b, b + a));
  assert.equal(spawnSync(process.execPath, [join(TOOLS, 'src/generation.ts'), '--write'], { cwd: dir, env }).status, 0);
  const pick = ['inv/pay-part', 'inv/pay-flow', 'vacc/overdue'].flatMap(x => ['--scenario', x]);
  const [traced, plain, ...wrong] = await Promise.all([run(dir, ['--http', '--trace', ...pick, '--report-dir', 'rep']), run(dir, ['--http', ...pick]),
    run(dir, ['--trace', '--races']), run(dir, ['--trace', '--main', './cmd/vetclinic']), run(dir, ['--trace', '--tests', 'memory'])]);
  for (const w of wrong) assert.equal(w.d.diagnostics[0].code, 'cli.option');
  assert.equal(plain.code, 0, plain.out.slice(0, 3000));   // без трассы поломка не видна
  assert.equal(traced.code, 1, traced.out.slice(0, 3000));
  const got = Object.fromEntries(traced.d.result.scenarios.map((s: any) => [s.id, s]));
  const failed = got['inv/pay-part'].steps[0].observations.filter((o: any) => o.status === 'failed');
  assert.deepEqual(failed.map((o: any) => [o.expectation, o.reason, o.expected, o.actual]),
    [[WAY, 'Invoice.Pay.@guard.NotClinicStaff', 'guard Invoice.Pay.@guard.NotClinicStaff ✓', 'guard Invoice.Pay.@guard.UseInsurancePayment ✓']]);
  assert.equal(got['inv/pay-flow'].status, 'failed');
  // после прохода сервер перезапускается: ход и SQL первого прохода не потеряны
  const timer = got['vacc/overdue'].steps[0];
  assert.equal(timer.status, 'passed', JSON.stringify(timer));
  assert.ok(timer.observations.some((o: any) => o.expectation === WAY && o.status === 'passed'));
  assert.ok(timer.data.sql.length > 0, JSON.stringify(timer.data));
  assert.ok(!plain.d.result.scenarios.some((s: any) => s.steps.some((p: any) => p.observations.some((o: any) => o.expectation === WAY))));
  // повтор — с теми же условиями
  assert.deepEqual(traced.d.result.run.args, ['--trace']);
});

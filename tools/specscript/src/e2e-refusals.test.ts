// Отказы из модели (e2e --refusals; план после 1.34, C4): одно изменение, контроль, черновики; поломки сервера видны.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

const TOOLS = resolve(import.meta.dirname, '..'), VET = resolve(TOOLS, '../../examples/vetclinic'), BIN = join(TOOLS, 'bin/specscript.ts');
const env = { ...process.env, SPEC_TOOLS: TOOLS };
const run = (cwd: string, args: string[], vars = {}) => new Promise<{ code: number | null; out: string; d: any }>(res => {
  const p = spawn(process.execPath, [BIN, ...args, '--json'], { cwd, env: { ...env, ...vars } }); let out = '';
  p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.resume(); p.on('close', code => { let d; try { d = JSON.parse(out); } catch { /* не JSON */ } res({ code, out, d }); });
});
function project(t: { after: (f: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-refusals-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(VET, dir, { recursive: true, filter: p => !/\/(node_modules|web|html)(\/|$)/.test(p.slice(VET.length)) });
  symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'), 'dir');
  const change = (f: string, a: string, b: string) => { const p = join(dir, f), s = readFileSync(p, 'utf8'); assert.equal(s.split(a).length, 2, `${f}: ${a}`); writeFileSync(p, s.replace(a, () => b)); };
  writeFileSync(join(dir, 'go/go.mod'), readFileSync(join(dir, 'go/go.mod'), 'utf8').replaceAll('../../../tools/specscript/runtime', join(TOOLS, 'runtime')));
  return { dir, change };
}

test('e2e --refusals --list: роль, статус, связь и граница — по одному изменению с контролем; порядок и id повторяются', async () => {
  const [a, b, one] = await Promise.all([run(VET, ['e2e', '--refusals', '--list']), run(VET, ['e2e', '--refusals', '--list']), run(VET, ['e2e', '--refusals', '--list', '--scenario', 'inv/pay-part~amount-240001'])]);
  assert.equal(a.code, 0, a.out.slice(0, 2000));
  assert.equal(a.out, b.out);
  const list: any[] = a.d.result.refusals, by = new Map(list.map(x => [x.id, x]));
  assert.equal(by.size, list.length);
  const pick = (id: string) => { const x = by.get(id); assert.ok(x, id); return [x.kind, x.operation, x.error, x.address, x.control]; };
  assert.deepEqual(pick('inv/pay-part~role-Owner'), ['role', 'Invoice.Pay', 'ActorNotAllowed', 'Invoice.Pay.@by', 'inv/pay-part']);
  assert.deepEqual(pick('inv/pay-part~status-Paid'), ['status', 'Invoice.Pay', 'AlreadyPaid', 'Invoice.Pay.@from', 'inv/pay-part']);
  // граница суммы: первый отказ и последнее значение, которое ещё проходит, отличаются на единицу
  assert.deepEqual(pick('inv/pay-part~amount-240001'), ['limit', 'Invoice.Pay', 'Overpayment', 'Invoice.Pay.@guard.Overpayment', 'inv/pay-part~amount-240000']);
  assert.deepEqual(pick('inv/pay-part~amount-0'), ['limit', 'Invoice.Pay', 'AmountInvalid', 'Invoice.Pay.@guard.amount.AmountInvalid', 'inv/pay-part~amount-1']);
  assert.ok(list.some(x => x.kind === 'missing' && x.error === 'NotFound'));
  assert.ok(list.every(x => x.changed.length >= 1 && x.control && x.error));
  assert.deepEqual(one.d.result.refusals.map((x: any) => x.id), ['inv/pay-part~amount-240001']);
  await Promise.all([['--refusals', '--ui', 'x'], ['--refusals', '--tests', 'memory'], ['--refusals', '--events'], ['--refusals', '--list', '--scenario', 'inv/pay-zero']].map(async args =>
    assert.equal((await run(VET, ['e2e', ...args])).d.diagnostics[0].code, 'cli.option', args.join(' '))));
});

test('e2e --refusals: черновики — настоящие сценарии: check принимает их с отказом модели; без базы отказы не выданы за проверенные', async t => {
  const { dir } = project(t);
  // база недоступна: отчёт и черновики есть, но ни один отказ не подтверждён
  const r = await run(dir, ['e2e', '--refusals', '--report-dir', 'rep'], { SPEC_PG_URL: 'postgres://u:p@127.0.0.1:1/x' });
  assert.equal(r.code, 1);
  assert.ok(r.d.result.refusals.length > 100 && r.d.result.scenarios.every((s: any) => s.status === 'skipped'));
  const text = readFileSync(join(dir, 'rep/refusals.yaml'), 'utf8'), drafts = parse(text) as any[];
  assert.match(text, /^# Черновики/);
  assert.equal(drafts.length, r.d.result.refusals.length);
  // разделы у файлов сценариев свои: черновики кладутся рядом с исходными
  const files = spawnSync('ls', ['spec'], { cwd: dir, encoding: 'utf8' }).stdout.split('\n').filter(f => f.endsWith('.scenarios.yaml')), from = new Map(r.d.result.refusals.map((x: any) => [x.id, x.from]));
  let placed = 0;
  for (const f of files) {
    const p = join(dir, 'spec', f), s = readFileSync(p, 'utf8'), own = drafts.filter(d => new RegExp(`^\\s*-?\\s*id: ["']?${String(from.get(d.id)).replace(/[/.]/g, '\\$&')}["']?\\s*$`, 'm').test(s));
    if (!own.length) continue;
    placed += own.length;
    const doc = parse(s, { intAsBigInt: true } as any);
    writeFileSync(p, (await import('yaml')).stringify({ ...doc, scenarios: [...doc.scenarios, ...own] }, { aliasDuplicateObjects: false }));
  }
  assert.ok(placed > drafts.length / 2, `${placed} из ${drafts.length}`);
  const checked = await run(dir, ['check']);
  assert.deepEqual(checked.d.diagnostics.filter((x: any) => x.severity === 'error').slice(0, 5), []);
});

const docker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0 || !!process.env.SPEC_PG_URL;
test('coverage --suggest --http: черновик исполняет сервер; ответ не как в модели — ошибка с причиной', { skip: !docker && 'нет Docker и SPEC_PG_URL' }, async t => {
  const { dir } = project(t), F = join(dir, 'go/domain/invoice/zz_commands.go'), ask = () => run(dir, ['coverage', '--suggest', '--command', 'Invoice.PayByInsurance', '--http']);
  const good = await ask(), of = (r: any) => r.d.result.suggest.suggestions.find((s: any) => s.shows.some((g: any) => g.written === 'actor.id in clinic.managerIds'));
  assert.equal(good.code, 0, good.out.slice(0, 2000));
  assert.deepEqual(of(good).http, { status: 'passed' });
  // в этой команде Go забыл управляющих: модель разрешает, сервер — нет
  const src = readFileSync(F, 'utf8'), at = src.indexOf(' || slices.Contains(clinic().ManagerIds, actor.ID)', src.indexOf('PayByInsurance: Issued'));
  assert.ok(at > 0);
  writeFileSync(F, src.slice(0, at) + src.slice(at).replace(' || slices.Contains(clinic().ManagerIds, actor.ID)', ''));
  assert.equal(spawnSync(process.execPath, [join(TOOLS, 'src/generation.ts'), '--write'], { cwd: dir, env }).status, 0);
  const bad = await ask();
  assert.equal(bad.code, 1, bad.out.slice(0, 2000));
  assert.equal(of(bad).http.status, 'failed');
  assert.ok(bad.d.diagnostics.some((d: any) => d.code === 'e2e.failed' && /сервер отвечает не как модель/.test(d.message)), JSON.stringify(bad.d.diagnostics));
});

test('e2e --refusals: снятая проверка роли, сдвинутая граница и запись, изменённая при верной ошибке, — найдены; повтор даёт то же; матрица и сводка', { skip: !docker && 'нет Docker и SPEC_PG_URL' }, async t => {
  const { dir, change } = project(t), F = 'go/domain/invoice/zz_commands.go';
  const mark = () => assert.equal(spawnSync(process.execPath, [join(TOOLS, 'src/generation.ts'), '--write'], { cwd: dir, env }).status, 0);
  const only = ['--scenario', 'inv/pay-part'], status = (r: any) => Object.fromEntries(r.d.result.scenarios.map((s: any) => [s.id, s.status]));
  // уплачено больше суммы запрещает и CHECK таблицы: у границы оплаты ответ сервера всё равно другой
  change(F, 'if !((x.Paid + in.Amount) <= (x.Total + 10000)) {', 'if !((x.Paid + in.Amount) <= (x.Total + 10001)) {');
  change(F, `	if err != nil {
		s.Refused(ctx, actor, "Pay", "Invoice", id, err)
	}`, `	if err != nil {
		if actor.Role == RoleVet {
			_ = s.UOW.Do(ctx, func(st Store) error {
				x, err := st.Invoices().Get(ctx, id)
				if err != nil {
					return err
				}
				x.Paid++
				return st.Invoices().Save(ctx, x)
			})
		}
		s.Refused(ctx, actor, "Pay", "Invoice", id, err)
	}`);
  // проверки роли у оплаты нет у владельца
  const src = readFileSync(join(dir, F), 'utf8'), at = src.indexOf('if !specrt.OneOf(actor.Role, RoleReceptionist, RoleManager) {', src.indexOf(') pay('));
  writeFileSync(join(dir, F), src.slice(0, at) + src.slice(at).replace('RoleReceptionist, RoleManager)', 'RoleReceptionist, RoleManager, RoleOwner)'));
  mark();
  const broken = await run(dir, ['e2e', '--refusals', ...only, '--report-dir', 'rep/refusals']);
  assert.equal(broken.code, 1, broken.out.slice(0, 3000));
  const got = status(broken), failed = Object.keys(got).filter(k => got[k] !== 'passed').sort();
  assert.deepEqual(failed, ['inv/pay-part~amount-240001', 'inv/pay-part~role-Owner', 'inv/pay-part~role-Vet'], JSON.stringify(broken.d.diagnostics).slice(0, 3000));
  const seen = (id: string) => broken.d.result.scenarios.find((s: any) => s.id === id).steps[0].observations.filter((o: any) => o.status === 'failed').map((o: any) => o.expectation);
  assert.ok(seen('inv/pay-part~role-Owner').includes('then.error'));
  // код и тип отказа верные, а запись изменилась
  assert.ok(!seen('inv/pay-part~role-Vet').includes('then.error') && !seen('inv/pay-part~role-Vet').includes('код ответа') && seen('inv/pay-part~role-Vet').includes('записи не изменились'));
  const again = await run(dir, ['e2e', '--replay', 'rep/refusals']);
  assert.deepEqual([again.code, Object.keys(status(again)).filter(k => status(again)[k] !== 'passed').sort()], [1, failed]);
  // матрица: отказы отдельно от сценариев слоя, их сбой — сбой матрицы
  const merged = await run(dir, ['e2e', '--merge', 'rep/refusals', '--report-dir', 'rep']), m = JSON.parse(readFileSync(join(dir, 'rep/matrix.json'), 'utf8'));
  assert.equal(merged.code, 1);
  assert.match(JSON.stringify(merged.d.diagnostics), /случаи, выведенные из модели, не прошли: inv/);
  assert.deepEqual([m.layers.map((l: any) => l.layer), m.refusals.length, m.operations.find((o: any) => o.operation === 'Invoice.Pay').refusals], [['model'], broken.d.result.refusals.length, { total: m.refusals.length, passed: m.refusals.length - 3 }]);
  assert.match(readFileSync(join(dir, 'rep/e2e.html'), 'utf8'), /Отказы из модели/);
});

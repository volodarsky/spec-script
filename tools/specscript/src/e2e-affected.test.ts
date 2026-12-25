import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'yaml';
import { loadScenarioSet, observationKeys, simulate, type LoadedScenarios } from './check.ts';
import { reportFor } from './diagnostics.ts';
import { affected, fileChange, profileChange, type AffectedInput, type Conditions } from './e2e-affected.ts';
import { planE2E, type E2EScenario } from './e2e-plan.ts';
import { parseIR, type IR } from './lib.ts';
import { modelMutations } from './mutate.ts';

// как stepScenarios (emit-go-tests.ts): тот модуль при загрузке читает проект из текущего каталога
const stepScenarios = ({ steps, given, rules, id, title, section }: any) => steps.map((s: any) => ({ id, title, section, given, rules, ...s }));
const ROOT = resolve(import.meta.dirname, '../../..');
type Project = { ir: IR; profile: any; files: LoadedScenarios[]; catalog: E2EScenario[] };
function load(dir: string): Project {
  const at = (p: string) => join(ROOT, dir, p), inner = reportFor('e2e', true);
  const ir = parseIR(readFileSync(at('out/model.ir.json'), 'utf8'), dir), names = readdirSync(at('spec')).filter(f => f.endsWith('.scenarios.yaml')).sort().map(f => `spec/${f}`);
  const files = loadScenarioSet(inner, names, ir, new Map(names.map(f => [f, readFileSync(at(f), 'utf8')])));
  assert.equal(inner.summary.errors, 0);
  return { ir, profile: parse(readFileSync(at('profile.yaml'), 'utf8')), files, catalog: planE2E(ir, files, stepScenarios) };
}
const vet = load('examples/vetclinic'), lab = load('tools/lab');
const LAYOUT = { goDir: 'go', nested: ['web'], sqlDir: 'storage', migrations: 'migrations' };
const input = (p: Project, edit: (ir: any) => void, extra: Partial<AffectedInput> = {}): AffectedInput => {
  const ir = structuredClone(p.ir); edit(ir);
  return { base: p, now: { ...p, ir }, catalog: p.catalog, files: [], layout: LAYOUT, on: {}, ...extra };
};
const plan = (...a: Parameters<typeof input>) => affected(input(...a));
const ids = (x: ReturnType<typeof affected>) => x.scenarios.map(s => s.id);

// Полный набор мутаций модели: сценарий, у которого изменился итог, выбран по зависимостям — без сверки в симуляторе
for (const [name, p] of [['ветклиника', vet], ['lab', lab]] as const) test(`e2e --affected: мутации модели (${name}) — ни один изменившийся сценарий не пропущен`, () => {
  const keys = observationKeys(p.files), was = simulate(p.ir, p.files), missed: string[] = [];
  let seen = 0, chosen = 0;
  for (const m of modelMutations(p.ir)) {
    const ir = structuredClone(p.ir);
    if (m.apply!(ir) === (false as any)) continue;
    let now: typeof was;
    try { now = simulate(ir, p.files); } catch { continue; }   // такую модель компилятор не принимает
    const changed = new Set(keys.filter(k => !isDeepStrictEqual((was.get(k.key) as any)?.result, (now.get(k.key) as any)?.result)).map(k => k.scenario));
    const x = affected({ base: p, now: { ...p, ir }, catalog: p.catalog, files: [], layout: LAYOUT, on: {} });
    if (!changed.size || x.status === 'full') continue;
    const got = new Set(ids(x));
    seen++; chosen += got.size;
    for (const id of changed) if (!got.has(id)) missed.push(`${m.id}: ${id}`);
  }
  console.log(`# ${name}: мутаций с изменением итога ${seen}, в среднем выбрано ${Math.round(chosen / seen)} из ${p.catalog.length}`);
  assert.ok(seen > 30, String(seen));
  assert.deepEqual(missed, []);
});

const why = (x: ReturnType<typeof affected>, id: string) => x.scenarios.find(s => s.id === id)?.reasons.map(r => r.path.join(' → ') || r.change);

test('e2e --affected: нет изменений, изменения без влияния и изменения без сценария — разные исходы', () => {
  assert.equal(plan(vet, () => {}).status, 'unchanged');
  const label = plan(vet, ir => { ir.labels['Invoice.Pay'] = 'Оплата'; }, { files: ['README.md', 'out/model.md', 'out/api.md', 'web/src/App.tsx'] });
  assert.deepEqual([label.status, label.ignored.map(i => i.change), label.notes], ['irrelevant', ['README.md', 'out/', 'web/src/App.tsx', 'подписи и описания: 1'], ['изменены экраны: проверьте прогоном с --ui']]);
  assert.equal(plan(vet, ir => { ir.labels['Invoice.Pay'] = 'Оплата'; }, { on: { ui: 'web/e2e/scenarios.ts' } }).status, 'full');
  // операция без сценариев: подтвердить нечем
  const lone = plan({ ...vet, files: [], catalog: [] }, ir => { ir.aggregates.Invoice.commands.Pay.guards.pop(); });
  assert.deepEqual([lone.status, lone.gaps], ['uncovered', [{ operation: 'Invoice.Pay', change: 'Invoice.Pay', reason: 'нет сценария' }]]);
});

test('e2e --affected: команда, вложенная команда, поле, чтение и образец — путь от изменения до сценария', () => {
  const pay = plan(vet, ir => { ir.aggregates.Invoice.commands.Pay.guards.pop(); });
  assert.equal(pay.status, 'selection');
  assert.ok(ids(pay).includes('inv/overpay') && ids(pay).every(id => id.startsWith('inv/')), ids(pay).join());
  assert.deepEqual(pay.scenarios.find(s => s.id === 'inv/pay-flow')!.reasons[0].steps?.length! > 1, true);
  const nested = plan(lab, ir => { ir.aggregates.Case.commands.AttachUnit.guards = []; });
  assert.ok(nested.scenarios.some(s => s.reasons.some(r => r.path.join(' → ') === 'Case.AttachUnit → Unit.CreateUnit')), JSON.stringify(nested.scenarios));
  // запись целиком: операции агрегата, команды, которые его создают, и сценарии, где запись лежит в базе
  const field = plan(vet, ir => { ir.aggregates.Invoice.fields.note = { type: 'string', optional: true }; });
  assert.ok(ids(field).includes('inv/pay-part') && field.scenarios.some(s => s.id.startsWith('visit/')), ids(field).join());
  const read = plan(vet, ir => { ir.aggregates.Pet.read.guards = []; });
  assert.ok(read.scenarios.length && read.changes[0] === 'Pet: read');
  const sample = plan(vet, ir => { ir.aggregates.Invoice.examples.base.total = 1; });
  assert.deepEqual(why(sample, 'inv/pay-part'), ['Invoice: образец → given.Invoice']);
});

test('e2e --affected: удалённое правило — потребители из базы, событие — кто его публикует, отсутствие отказа — пробел', () => {
  const gone = plan(vet, ir => { delete ir.aggregates.Invoice.commands.PayByInsurance; }, { catalog: vet.catalog.filter(s => !s.steps.some(x => x.operation === 'PayByInsurance')) });
  assert.ok(gone.changes.includes('Invoice.PayByInsurance'));
  const event = plan(vet, ir => { ir.events.PaymentReceived.note = { type: 'string' }; });
  assert.ok(ids(event).includes('inv/pay-part'));
  assert.deepEqual(event.scenarios.find(s => s.id === 'inv/pay-part')!.layers.map(l => l.layer), ['http', 'events']);
  assert.deepEqual(event.notes, ['изменения затрагивают события: доставку проверяет --events']);
  const guard = { id: 'x', address: 'Invoice.Pay/новая', kind: 'guard', aggregate: 'Invoice', command: 'Pay', error: 'Overpayment', expr: 'input.amount < 5', written: '', rules: [], passed: [], refused: [] } as any;
  const fresh = plan(vet, ir => { ir.aggregates.Invoice.commands.Pay.guards.push({ expr: 'input.amount < 5', error: 'Overpayment' }); }, { checks: [guard] });
  assert.deepEqual(fresh.gaps, [{ operation: 'Invoice.Pay', change: 'Invoice.Pay/новая', reason: 'нет сценария с отказом Overpayment' }]);
  const role = plan(vet, ir => { ir.aggregates.Invoice.commands.Pay.actors = ['Manager']; });
  assert.ok(role.notes.some(n => n.endsWith('--auth oidc')), role.notes.join());
});

test('e2e --affected: изменённые, новые и удалённые сценарии; расхождение в симуляторе — страховка', () => {
  const cut = (drop: string, edit?: string) => vet.files.map(f => ({ ...f, scenarios: f.scenarios.filter(s => s.id !== drop).map(s => s.id === edit ? { ...s, then: {} } as any : s.id === 'inv/pay-min' ? { ...s, title: 'другое название' } : s) }));
  const input0 = (base: LoadedScenarios[], now: Project, extra = {}): AffectedInput => ({ base: { ...vet, files: base }, now, catalog: now.catalog, files: [], layout: LAYOUT, on: {}, ...extra });
  const x = affected(input0(cut('inv/pay-part', 'inv/pay-zero'), vet));
  assert.deepEqual([x.status, x.scenarios.map(s => [s.id, s.reasons[0].change])], ['selection', [['inv/pay-part', 'новый сценарий'], ['inv/pay-zero', 'сценарий изменён']]]);
  const gone = affected(input0(vet.files, { ...vet, files: cut('inv/pay-part').map((f, i) => ({ ...f, scenarios: f.scenarios.map(s => vet.files[i].scenarios.find(o => o.id === s.id)!) })), catalog: vet.catalog.filter(s => s.id !== 'inv/pay-part') }));
  assert.deepEqual([gone.status, gone.removed], ['irrelevant', ['inv/pay-part']]);
  assert.deepEqual(ids(affected(input0(vet.files, vet, { simulated: new Map([['inv/pay-min', 'успех → отказ']]) }))), ['inv/pay-min']);
});

test('e2e --affected: неизвестное влияние — полный прогон с причиной', () => {
  const of = (f: string, on: Conditions = {}) => { const x = fileChange(f, LAYOUT, on); return 'full' in x ? 'full' : 'model' in x ? 'model' : 'ignored'; };
  assert.deepEqual(['go/impl/effects.go', 'go/go.mod', 'migrations/0002.sql', 'storage/x.sql', 'package-lock.json', 'Makefile', 'spec/data.json'].map(f => of(f)), Array(7).fill('full'));
  assert.deepEqual(['tsp/a.tsp', 'spec/a.scenarios.yaml', 'profile.yaml', 'package.json', 'go/domain/zz_x.go'].map(f => of(f)), Array(5).fill('model'));
  assert.deepEqual(['README.md', 'out/api.md', 'go/impl/a_test.go', 'go/cmd/app/main.go', 'web/src/App.tsx', 'spec/properties.yaml'].map(f => of(f)), Array(6).fill('ignored'));
  // e2e --tests: ручные тесты и их данные — часть прогона (R1 плана 1.49)
  const tests = { tests: 'memory' };
  assert.deepEqual(['go/tests/a_test.go', 'go/tests/testdata/x.json', 'go/tests/testdata/x.md', 'go/tests/lib/help.go', 'go/impl/testdata/x', 'go/cmd/app/main.go'].map(f => of(f, tests)), Array(6).fill('full'));
  assert.deepEqual(['go/tests/a_test.go', 'go/tests/testdata/x.json'].map(f => of(f)), Array(2).fill('ignored'));   // сеть их не исполняет
  assert.deepEqual([of('go/tests/zz_spec_a_test.go', tests), of('go/impl/a_test.go', tests)], ['model', 'ignored']);
  assert.match(plan(vet, () => {}, { files: ['go/impl/a_test.go'], on: tests }).notes.join(), /specscript verify/);
  assert.match(plan(vet, () => {}, { files: ['go/tests/a_test.go'] }).notes.join(), /--tests/);
  assert.deepEqual([of('go/cmd/app/main.go', { main: './cmd/app' }), of('web/src/App.tsx', { ui: './web/e2e/scenarios.ts' }), of('e2e/ui.ts', { ui: './e2e/ui.ts' })], ['full', 'full', 'full']);
  assert.deepEqual(profileChange({ render: { html: true }, storage: { kind: 'postgres' } } as any, { storage: { kind: 'postgres' }, api: {} } as any), ['api']);
  const full = (edit: (ir: any) => void, extra = {}) => { const x = plan(vet, edit, extra); return x.status === 'full' && x.full.join('; '); };
  assert.match(String(full(() => {}, { unknown: ['инструменты SpecScript: src/a.ts'] })), /инструменты/);
  assert.match(String(full(() => {}, { generated: true })), /сгенерированный Go/);
  assert.match(String(full(ir => { ir.actors.push('Guest'); })), /модель: actors/);
  assert.match(String(full(ir => { ir.aggregates.Staff.fields.name.optional = true; })), /участник/);
  const timer = (ir: any) => { ir.aggregates.Vaccination.views.DueVaccinations.filter = 'true'; };
  assert.equal(full(timer), false);
  assert.match(String(full(timer, { on: { main: './cmd/vetclinic' } })), /таймер/);
  const view = (ir: any) => { ir.aggregates.Owner.views.OwnerByPhone.filter = 'true'; };
  assert.equal(full(view), false);
  assert.match(String(full(view, { on: { oidc: true } })), /участник входит/);
  assert.match(String(full(view, { on: { ui: 'web/e2e/scenarios.ts' } })), /экраны/);
});

test('e2e --affected --base: план по Git — правка модели, кода, испорченная база; условия и ошибки вызова', t => {
  const TOOLS = join(ROOT, 'tools/specscript'), VET = join(ROOT, 'examples/vetclinic'), dir = mkdtempSync(join(tmpdir(), 'specscript-affected-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(VET, dir, { recursive: true, filter: p => !/\/(node_modules|web|html)(\/|$)/.test(p.slice(VET.length)) });
  symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'), 'dir');
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  const git = (...a: string[]) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@invalid', ...a], { cwd: dir }).status, 0);
  const run = (...a: string[]) => { const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', ...a, '--json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SPEC_TOOLS: TOOLS } }); return { code: r.status, ...JSON.parse(r.stdout) }; };
  const edit = (f: string, a: string, b: string) => { const p = join(dir, f), s = readFileSync(p, 'utf8'); assert.ok(s.includes(a)); writeFileSync(p, s.replace(a, () => b)); };
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'база');
  const same = run('--affected', '--base', 'HEAD');
  assert.deepEqual([same.code, same.result.affected.status], [0, 'unchanged']);   // прогон не нужен: ни Docker, ни Go не запускались
  // сценарий: id в снимке базы и сейчас переведены одинаково — изменён один
  edit('spec/invoice.scenarios.yaml', 'remaining: 229999,', 'remaining: 229998,');
  const one = run('--affected', '--base', 'HEAD', '--list');
  assert.deepEqual([one.result.affected.status, one.result.scenarios.map((s: any) => s.id)], ['selection', ['inv/pay-min']]);
  edit('go/impl/effects.go', 'return false, ', 'return true, ');
  const code = run('--affected', '--base', 'HEAD', '--list');
  assert.deepEqual([code.result.affected.status, code.result.affected.full, code.result.selected], ['full', ['код Go: go/impl/effects.go'], code.result.catalog]);
  assert.equal(run('--affected', '--base', 'HEAD', '--list', '--main', './cmd/vetclinic').code, 0);
  writeFileSync(join(dir, 'out/model.ir.json'), '{}'); git('commit', '-qam', 'снимок испорчен'); git('checkout', '-q', 'HEAD~1', '--', 'out/model.ir.json');
  assert.match(run('--affected', '--base', 'HEAD', '--list').result.affected.full.join(), /нет совместимой базы HEAD/);
  for (const [args, re] of [[['--affected'], /указываются вместе/], [['--base', 'HEAD'], /указываются вместе/], [['--affected', '--base', 'HEAD', '--scenario', 'inv/pay-min'], /не сочетается/], [['--affected', '--base', 'нет-такой'], /не найдена ревизия/]] as [string[], RegExp][]) {
    const r = run(...args); assert.equal(r.code, 1); assert.match(r.diagnostics.map((d: any) => d.message).join(), re);
  }
});

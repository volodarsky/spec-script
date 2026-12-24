// node --test: исходы условий и их частей (coverage --conditions, B1).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..'), dirs: string[] = [];
after(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

const MODEL = `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk, Boss, System }
enum St { Open, Paid }
@error model Bad {}
@error model Stranger {}
@error model Done {}
@aggregate @initial(St.Open) @terminal(St.Paid) @terminalError(Done)
@rule("full", "self.paid + input.sum >= self.total", "закрывает остаток")
@rule("mine", "actor.role == 'Boss' || self.ownerId == actor.id", "своя")
@invariant("not-over", "self.paid <= self.total")
@readGuard("mine")
@sample(#{ id: "b-1", total: 10, paid: 0, ownerId: "u-1" })
model Bill { id: string; @status status: St; total: int64; paid: int64; ownerId: string; note?: string; }
@commands(Bill) interface C {
  @by(Actor.Clerk, Actor.Boss) @from(St.Open)
  @guard("mine", Stranger)
  @guard("input.sum > 0 && (!full || self.paid + input.sum == self.total)", Bad, "sum")
  @branch(#{ when: "full", to: St.Paid, emits: #[], set: #{ paid: "self.paid + input.sum" } })
  @branch(#{ emits: #[], set: #{ paid: "self.paid + input.sum" } })
  Pay(sum: int64): void;
}
`;
const sc = (id: string, sum: number, then: string, by = 'by: Clerk, as: u-1') =>
  `  - { id: ${id}, section: s, title: ${id}, given: { Bill: { id: b-1, status: Open } }, when: { Pay: { sum: ${sum} }, ${by} }, then: ${then} }\n`;
const PART = sc('p/part', 4, '{ Bill: { status: Open, paid: 4 } }');
function project(scenarios: string, model = MODEL) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-conditions-'));
  dirs.push(dir);
  for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), model);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), `title: t\nsections: { s: { title: Р } }\nscenarios:\n${scenarios}`);
  return dir;
}
function run(dir: string, ...args: string[]) {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'coverage', '--conditions', '--json', ...args], { cwd: dir, encoding: 'utf8' });
  const d = JSON.parse(r.stdout);
  const at = (address: string, path = '') => {
    const c = d.result.conditions.find((x: any) => x.address === address && x.path === path);
    return c && [c.true.scenarios.join(), c.false.scenarios.join()];
  };
  return { ok: d.ok as boolean, d, at };
}

test('частичная оплата, отказ по участнику, нулевая сумма, короткое замыкание, одно правило в двух местах', () => {
  const { at, d } = run(project(PART + sc('p/stranger', 4, '{ error: Stranger }', 'by: Clerk, as: u-2') + sc('p/zero', 0, '{ error: Bad }') + sc('p/boss', 10, '{ Bill: { status: Paid, paid: 10 } }', 'by: Boss, as: u-9')));
  // отказ участнику: сумма не проверялась
  assert.deepEqual(at('Bill.Pay.@guard.Stranger'), ['p/boss,p/part,p/zero', 'p/stranger']);
  assert.deepEqual(at('Bill.Pay.@guard.sum'), ['p/boss,p/part', 'p/zero']);
  assert.deepEqual(at('Bill.Pay.@guard.sum', '1'), ['p/boss,p/part', 'p/zero']);
  // нулевая сумма: второй операнд не вычислялся; !full истинно — третий тоже
  assert.deepEqual(at('Bill.Pay.@guard.sum', '2'), ['p/boss,p/part', '']);
  assert.deepEqual(at('Bill.Pay.@guard.sum', '2.1'), ['p/part', 'p/boss']);
  assert.deepEqual(at('Bill.Pay.@guard.sum', '2.2'), ['p/boss', '']);
  // роль Boss решает сама: владелец не сверяется
  assert.deepEqual(at('Bill.Pay.@guard.Stranger', '1'), ['p/boss', 'p/part,p/stranger,p/zero']);
  assert.deepEqual(at('Bill.Pay.@guard.Stranger', '2'), ['p/part,p/zero', 'p/stranger']);
  // правило full — в проверке и в ветке: исходы у каждого места свои
  assert.deepEqual(at('Bill.Pay.@guard.sum', '2.1.1'), ['p/boss', 'p/part']);
  assert.deepEqual(at('Bill.Pay.@branch.Paid'), ['p/boss', 'p/part']);
  const c = (a: string) => d.result.conditions.find((x: any) => x.address === a && !x.path);
  assert.equal(c('Bill.Pay.@branch.Paid').name, 'full');
  assert.deepEqual(c('Bill.@readGuard').missing, ['true', 'false']);   // чтений в сценариях нет
  // гарантия записи: ложный исход не требуется, это предположение
  assert.deepEqual([c('Bill.@invariant.not-over').missing, c('Bill.@invariant.not-over').assumed], [[], ['false']]);
  // последняя ветка без условия: выполнена при частичной оплате, ложной не бывает
  assert.deepEqual([at('Bill.Pay.@branch.else'), c('Bill.Pay.@branch.else').missing], [['p/part', ''], []]);
  assert.equal(d.result.layer, 'simulator');
});

test('повтор примера исходов не прибавляет; --role, --operation, --missing; неподтверждённый сценарий не считается', () => {
  const one = run(project(PART)), two = run(project(PART + PART.replace('p/part', 'p/again')));
  const missing = (r: any) => r.d.result.conditions.flatMap((c: any) => c.missing.map((m: string) => `${c.address}|${c.path}|${m}`));
  assert.deepEqual(missing(two), missing(one));
  const dir = project(PART + sc('p/boss', 10, '{ Bill: { status: Paid } }', 'by: Boss, as: u-9'));
  assert.deepEqual(run(dir, '--role', 'Boss').at('Bill.Pay.@branch.Paid'), ['p/boss', '']);
  assert.ok(run(dir, '--operation', 'Bill.Pay', '--missing').d.result.conditions.every((c: any) => c.operation === 'Bill.Pay' && c.missing.length));
  for (const bad of [['--role', 'Nobody'], ['--operation', 'Bill.Нет'], ['--find']]) assert.equal(run(dir, ...bad).d.diagnostics[0].code, 'cli.option');
  assert.equal(run(project(sc('p/wrong', 4, '{ Bill: { paid: 5 } }'))).ok, false);
});

test('--base: новый непоказанный исход, пропавший пример и переехавший адрес различаются', () => {
  const dir = project(PART + sc('p/zero', 0, '{ error: Bad }'));
  const git = (...a: string[]) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a], { cwd: dir, encoding: 'utf8' }).status, 0, a.join(' '));
  assert.equal(spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'ir'], { cwd: dir }).status, 0);
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'база');
  assert.deepEqual(run(dir, '--base', 'HEAD').d.result.compared.gaps, []);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), `title: t\nsections: { s: { title: Р } }\nscenarios:\n${PART}`);
  writeFileSync(join(dir, 'tsp/main.tsp'), MODEL.replace('Bad, "sum")', 'Bad, "amount")\n  @guard("self.total < 1000", Bad, "huge")'));
  const gaps = run(dir, '--base', 'HEAD').d.result.compared.gaps.filter((g: any) => !g.path);
  assert.deepEqual(gaps.map((g: any) => [g.address, g.outcome, g.lost, g.moved ?? '']), [
    ['Bill.Pay.@guard.amount', 'false', true, 'Bill.Pay.@guard.sum'], ['Bill.Pay.@guard.huge', 'false', false, '']]);
});

test('наблюдение не меняет прогон: проверки, переходы и действия те же, что без него', async () => {
  const lab = join(TOOLS, '../lab');
  process.chdir(lab);   // профиль читается из каталога проекта
  const { loadScenarioSet, scenarioEvidence } = await import('./check.ts');
  const { reportFor } = await import('./diagnostics.ts');
  const { readFileSync, readdirSync } = await import('node:fs');
  const ir = JSON.parse(readFileSync(join(lab, 'out/model.ir.json'), 'utf8'));
  const files = loadScenarioSet(reportFor('check', true), readdirSync(join(lab, 'spec')).filter(f => f.endsWith('.scenarios.yaml')).map(f => join(lab, 'spec', f)), ir);
  const targets = { aggregates: new Map(), commands: new Map(), views: new Map(), notifications: new Map() } as any;
  const { looks: none, ...plain } = scenarioEvidence(ir, files, targets), { looks, ...watched } = scenarioEvidence(ir, files, targets, true);
  assert.deepEqual(plain.failed, []);
  assert.equal(none.length, 0);
  assert.ok(looks.length > 100);
  assert.deepEqual(watched, plain);
});

const cli = (dir: string, ...args: string[]) => JSON.parse(spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'coverage', '--json', ...args], { cwd: dir, encoding: 'utf8' }).stdout);
test('--suggest: убранный отказ найден у своего условия, черновик закрывает пробел и больше не предлагается', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  // два правила с одним кодом Bad: подходит только отказ нужного адреса
  const model = MODEL.replace('Bad, "sum")', 'Bad, "sum")\n  @guard("input.sum != 7", Bad, "seven")');
  const dir = project(PART, model), spec = join(dir, 'spec/main.scenarios.yaml'), before = readFileSync(spec, 'utf8');
  const want = 'Bill.Pay.@guard.sum', x = cli(dir, '--suggest', '--command', 'Bill.Pay', '--drafts', 'drafts').result.suggest;
  assert.deepEqual(cli(dir, '--suggest', '--command', 'Bill.Pay').result.suggest, x);   // повтор — то же
  const s = x.suggestions.find((s: any) => s.stopped === want);
  assert.ok(s, JSON.stringify(x));
  assert.deepEqual([s.scenario, s.expected, s.verified], ['p/part', { error: 'Bad' }, true]);
  assert.ok(x.suggestions.every((s: any) => s.verified), JSON.stringify(x.suggestions.map((s: any) => s.problem)));
  assert.equal(readFileSync(spec, 'utf8'), before);
  assert.equal(readdirSync(join(dir, 'drafts')).length, x.suggestions.length);
  assert.equal(cli(dir, '--suggest', '--drafts', 'drafts').diagnostics[0].code, 'cli.option');   // каталог уже есть
  // чего стоит черновик: без него отключённую проверку не замечает ни один сценарий
  const m = cli(dir, '--suggest', '--command', 'Bill.Pay', '--mutations').result.suggest, id = `true:${want}`;
  assert.ok(m.suggestions.find((s: any) => s.stopped === want).kills.includes(id), JSON.stringify(m));
  assert.ok(m.mutations.detected > 0 && !m.mutations.left.includes(id), JSON.stringify(m.mutations));
  assert.equal(m.mutations.survived, m.mutations.detected + m.mutations.left.length);
  assert.equal(x.mutations, undefined);
  // lint называет тот же отказ, но только по сценариям этого запуска; без них о нём ничего не известно
  const lint = (...a: string[]) => JSON.parse(spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'lint', '--json', ...a], { cwd: dir, encoding: 'utf8' }).stdout).diagnostics.filter((d: any) => d.code === 'lint.unshown-refusal').map((d: any) => d.id);
  assert.ok(lint('--scenarios').includes(`unshown-refusal:${want}`));
  assert.deepEqual(lint(), []);
  // человек подтвердил ожидание — пробела и предложения больше нет
  assert.match(s.draft, /then: \{\}/);
  writeFileSync(join(dir, 'spec/more.scenarios.yaml'), `title: t\nsections: { s: { title: Р } }\nscenarios:\n${s.draft.replace('then: {}', 'then: { error: Bad }').replace(/^(?!#)/gm, '  ')}`);
  const again = cli(dir, '--suggest', '--command', 'Bill.Pay').result.suggest;
  assert.ok(![...again.suggestions.flatMap((s: any) => s.shows), ...again.notFound].some((g: any) => g.address === want && !g.path && g.outcome === 'false'));
});

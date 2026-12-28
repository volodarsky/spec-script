// Доверие к отчётам E2E: тесты Go от прежних сценариев, правка кода рядом с файлом отчёта, статусы против наблюдений.
// База не нужна. node --test src/e2e-trust.test.ts
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { artifactsOf } from './artifacts.ts';
import { reportProblem } from './e2e-verdict.ts';
import { scenarioPaths, scenariosHash } from './generation.ts';
import { installedProblem } from './installed.ts';
import { matrixProblem } from './matrix.ts';

const TOOLS = join(import.meta.dirname, '..'), VET = join(TOOLS, '../../examples/vetclinic'), go = spawnSync('go', ['version']).status === 0;

test('выпуск в package.json и запущенная версия: расхождение названо, без тега выпуска не сверяется (#10)', () => {
  const dev = (s: string) => ({ devDependencies: { '@specdev/specscript': s } });
  assert.equal(installedProblem(dev('git+https://github.com/o/r.git#npm-v1.37.0'), '1.36.0'), 'package.json: npm-v1.37.0, запущено: 1.36.0 — удалите запись пакета из package-lock.json и выполните npm install');
  assert.match(installedProblem({ dependencies: { '@specdev/specscript': 'github:o/r#npm-v1.37.0' } }, '1.36.0')!, /npm-v1\.37\.0/);
  for (const s of ['github:o/r#npm-v1.36.0', 'github:o/r#main', 'github:o/r#4f2a91c', 'file:../../tools/specscript', '^1.30.0']) assert.equal(installedProblem(dev(s), '1.36.0'), undefined, s);
  assert.equal(installedProblem({}, '1.36.0'), undefined);
});

test('файл инструментов узнаётся по содержимому, исходник с тем же именем и соседи отчёта — нет', t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-artifacts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (f: string, x: unknown) => { const p = join(dir, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, typeof x === 'string' ? x : JSON.stringify(x)); return p; };
  const report = { schemaVersion: 2, run: {}, layers: {}, scenarios: [] }, own = [put('rep/e2e.json', report), put('rep/e2e.html', ''), put('rep/ui/a-1.png', ''),
    put('rep/affected.json', { status: 'selected', commit: 'c', changes: [], scenarios: [] }), put('sum/report.json', { base: {}, metrics: {}, commands: [] }), put('sum/report.html', ''), put('sum/diff.json', {})];
  const source = [put('rep/effects.go', ''), put('impl/e2e.json', {}), put('impl/e2e.html', ''), put('impl/affected.json', []), put('impl/effects.go', ''), put('impl/report.json', { title: 'x' }), put('impl/diff.json', {}), put('impl/ui/logo.png', ''), join(dir, 'gone/e2e.json')];
  assert.deepEqual([...artifactsOf([...own, ...source])].sort(), own.sort());
});

test('отпечаток сценариев: содержимое, порядок шагов, добавление, перенос и удаление файла; без изменений — тот же', t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-hash-')), cwd = process.cwd();
  t.after(() => { process.chdir(cwd); rmSync(dir, { recursive: true, force: true }); });
  process.chdir(dir); mkdirSync('spec');
  const put = (f: string, s: string) => writeFileSync(`spec/${f}.scenarios.yaml`, s), now = () => scenariosHash(scenarioPaths());
  put('a', 'given: 1\nsteps: [x, y]\n'); put('b', 'then: 2\n');
  const seen = [now()]; assert.equal(now(), seen[0]);
  const step = (f: () => void) => { f(); const h = now(); assert.ok(!seen.includes(h)); seen.push(h); };
  step(() => put('a', 'given: 3\nsteps: [x, y]\n')); step(() => put('a', 'given: 1\nsteps: [y, x]\n')); step(() => put('c', ''));
  step(() => { rmSync('spec/b.scenarios.yaml'); put('d', 'then: 2\n'); }); step(() => rmSync('spec/d.scenarios.yaml'));
  writeFileSync('spec/properties.yaml', '[]'); assert.equal(now(), seen.at(-1));   // не сценарии
});

// копия ветклиники в своём репозитории Git, сгенерированная этими инструментами
function copy(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-trust-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(VET, dir, { recursive: true, filter: p => !/\/(node_modules|web|html)(\/|$)/.test(p.slice(VET.length)) });
  symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'), 'dir');
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  for (const f of ['web/src/styles.css', 'web/book.css']) cpSync(join(VET, f), join(dir, f));
  const env = { ...process.env, SPEC_TOOLS: TOOLS }, bin = join(TOOLS, 'bin/specscript.ts');
  const edit = (f: string, a: string, b: string) => { const p = join(dir, f), s = readFileSync(p, 'utf8'); assert.ok(s.includes(a), `${f}: ${a}`); writeFileSync(p, s.replace(a, () => b)); return () => writeFileSync(p, s); };
  const git = (...a: string[]) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@invalid', ...a], { cwd: dir }).status, 0);
  const e2e = (...a: string[]) => { const r = spawnSync(process.execPath, [bin, 'e2e', ...a, '--json'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28, env }); return { code: r.status, ...JSON.parse(r.stdout) }; };
  writeFileSync(join(dir, 'go/go.mod'), readFileSync(join(dir, 'go/go.mod'), 'utf8').replaceAll('../../../tools/specscript/runtime', join(TOOLS, 'runtime'))); edit('profile.yaml', 'html: true', 'html: false');
  const gen = () => { const r = spawnSync(process.execPath, [bin, 'gen'], { cwd: dir, encoding: 'utf8', env }); assert.equal(r.status, 0, r.stderr); };
  gen(); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'база');
  return { dir, e2e, edit, git, gen };
}

test('e2e --tests --affected: ручной тест, его данные и сбой пакета не теряются (R1)', { skip: !go && 'нет Go' }, t => {
  const { dir, e2e, edit, git, gen } = copy(t), run = () => e2e('--tests', 'memory', '--affected', '--base', 'HEAD', '--strict'), failed = (r: any) => (r.result.tests ?? []).filter((x: any) => x.status === 'failed').map((x: any) => x.check);
  const manual = join(dir, 'go/tests/manual_test.go'), src = (body: string, imports = '"testing"') => `package tests\n\nimport (\n\t${imports}\n)\n\n${body}\n`;
  // новый файл, не добавленный в Git: раньше — код 0 и «на прогон не влияет»
  writeFileSync(manual, src('func TestManualReview(t *testing.T) {\n\tt.Fatal("review control")\n}'));
  const bad = run();
  assert.deepEqual([bad.code, bad.result.selection.affected.status, failed(bad)], [1, 'full', ['TestManualReview']]);
  assert.match(bad.result.selection.affected.full[0], /ручной тест: go\/tests\/manual_test\.go/);
  // исправлен — действительно исполнен; дальше он в базе и читает данные
  mkdirSync(join(dir, 'go/tests/testdata'));
  writeFileSync(join(dir, 'go/tests/testdata/want.txt'), 'ok');
  writeFileSync(manual, src('func TestManualReview(t *testing.T) {\n\tif b, _ := os.ReadFile("testdata/want.txt"); string(b) != "ok" {\n\t\tt.Fatal(string(b))\n\t}\n}', '"os"\n\t"testing"'));
  const good = run();
  assert.equal(good.code, 0, JSON.stringify(good.diagnostics));
  assert.ok(good.result.tests.some((x: any) => x.check === 'TestManualReview' && x.status === 'passed'));
  git('add', '-A'); git('commit', '-qm', 'ручной тест');
  const back = edit('go/tests/testdata/want.txt', 'ok', 'другое');
  assert.deepEqual(failed(run()), ['TestManualReview']);
  back();
  // изменена только модель: сценарии — выборкой, ручной тест — всё равно
  edit('go/tests/testdata/want.txt', 'ok', 'другое'); git('commit', '-qam', 'данные сломаны в базе');
  const model = edit('tsp/invoice.tsp', '"self.paid <= self.total")', '"self.paid <= self.total + 0")'); gen();
  const part = run();
  assert.deepEqual([part.code, part.result.selection.affected.status, failed(part)], [1, 'selection', ['TestManualReview']]);
  assert.ok(part.result.scenarios.length < part.result.layers.tests.catalog && part.result.scenarios.every((s: any) => s.status === 'passed'));
  model(); gen();
  // пакет падает после успешных тестов
  writeFileSync(manual, src('func TestMain(m *testing.M) {\n\tm.Run()\n\tos.Exit(3)\n}', '"os"\n\t"testing"'));
  assert.deepEqual(failed(run()), ['пакет tests']);
});

test('e2e --tests и --merge: прежние тесты Go не запускаются, правка рядом с e2e.json видна, противоречивый отчёт не принимается', { skip: !go && 'нет Go' }, t => {
  const { dir, e2e, edit, git, gen } = copy(t);
  const pay = ['--scenario', 'inv/pay-part'];

  // ожидание изменилось, тесты Go прежние: раньше прогон был успешным
  const back = edit('spec/invoice.scenarios.yaml', 'remaining: 130000', 'remaining: 123457');
  const old = e2e('--tests', 'memory', ...pay);
  assert.deepEqual([old.code, old.diagnostics.map((d: any) => d.code), old.result?.scenarios], [1, ['e2e.staleTests'], undefined]);
  assert.match(old.diagnostics[0].message, /specscript gen/);
  assert.equal(e2e('--list', ...pay).code, 0);   // сетевой прогон и список на тесты Go не опираются
  back();
  // отметка прежних инструментов — без сведений о сценариях
  const mark = join(dir, 'go/zz_generation.json'), saved = readFileSync(mark, 'utf8'), { scenarios: _, ...rest } = JSON.parse(saved);
  writeFileSync(mark, JSON.stringify(rest));
  assert.match(e2e('--tests', 'memory', ...pay).diagnostics[0].message, /прежней версией инструментов; выполните specscript gen/);
  writeFileSync(mark, saved);

  // правка кода рядом с файлом по имени e2e.json
  writeFileSync(join(dir, 'go/impl/e2e.json'), '{}'); git('add', '-A'); git('commit', '-qm', 'имя отчёта у исходника');
  assert.equal(e2e('--tests', 'memory', ...pay, '--report-dir', 'rep').code, 0);
  const merge = (...from: string[]) => e2e(...from.flatMap(f => ['--merge', f]), '--strict', '--report-dir', 'sum');
  assert.equal(merge('rep').result.runs[0].stale, undefined);   // сам отчёт кандидата не меняет
  const undo = edit('go/impl/effects.go', 'package impl', 'package impl\n\n// правка');
  assert.equal(merge('rep').result.runs[0].stale, 'с тех пор изменился код проекта');
  const near = e2e('--affected', '--base', 'HEAD', '--list');
  assert.match(JSON.stringify(near.result.affected), /go\/impl\/effects\.go/, JSON.stringify(near).slice(0, 2000));
  undo();
  assert.equal(merge('rep').code, 0);

  // статус шага против наблюдения
  const report = JSON.parse(readFileSync(join(dir, 'rep/e2e.json'), 'utf8'));
  const good = structuredClone(report), broken = (f: (r: any) => void, of = good, check: (x: any) => string | undefined = reportProblem) => { const r = structuredClone(of); f(r); return check(r) ?? 'принят'; };
  assert.equal(reportProblem(good), undefined);
  assert.match(broken(r => { r.scenarios[0].steps[0].status = 'ok'; }), /шаг 1: неизвестен статус/);
  assert.match(broken(r => { r.scenarios.push(r.scenarios[0]); }), /записан дважды/);
  assert.match(broken(r => { r.scenarios[0].steps[0].step = 2; }), /номер шага «2»/);
  assert.match(broken(r => { r.scenarios[0].steps = []; }), /статус «passed» не сходится с шагами: их нет/);
  assert.match(broken(r => { r.scenarios[0].steps[0].observations = []; }), /inv\/pay-part, шаг 1: статус «passed»/);
  assert.match(broken(r => { r.scenarios[0].steps[0].observations[0].source = 'слухи'; }), /наблюдение 1: неизвестен источник/);
  assert.match(broken(r => { r.selection.ids = ['inv/pay-zero']; }), /выборка и результаты расходятся/);
  assert.match(broken(r => { r.layers.tests.passedShare = 0.5; }), /passedShare/);
  assert.match(broken(r => { r.layers.tests.expectations.passed++; }), /expectations/);
  const matrix = JSON.parse(readFileSync(join(dir, 'sum/matrix.json'), 'utf8')), torn = (f: (m: any) => void) => broken(f, matrix, matrixProblem);
  assert.equal(matrixProblem(matrix), undefined);
  assert.match(torn(m => { m.layers.at(-1).passed++; }), /passed не сходится со сценариями/);
  assert.match(torn(m => { m.observations[0].run = 'нет'; }), /нет такого сценария или прогона/);
  assert.match(torn(m => { m.runs.push(m.runs[0]); }), /записан дважды/);
  assert.match(torn(m => { const o = m.observations.find((x: any) => x.status === 'passed'); o.effects[Object.keys(o.effects)[0]] = 'failed'; }), /расходится с эффектами/);
  report.scenarios[0].steps[0].observations[0].status = 'failed';
  mkdirSync(join(dir, 'forged')); writeFileSync(join(dir, 'forged/e2e.json'), JSON.stringify(report));
  const forged = merge('forged');
  assert.equal(forged.code, 1);
  assert.match(JSON.stringify(forged.diagnostics), /forged.*inv\/pay-part, шаг 1: статус «passed» не сходится с наблюдениями: по ним «failed»/);

  // R2: прогон остановлен до сценариев, причины в файле стёрты — раньше матрица была зелёной
  const lost = e2e('--ui', 'web/e2e/нет.ts', ...pay, '--report-dir', 'lost');
  assert.deepEqual([lost.code, lost.result.outcome.status], [1, 'failed']);
  const file = join(dir, 'lost/e2e.json'), blank = JSON.parse(readFileSync(file, 'utf8'));
  blank.outcome.reasons = []; writeFileSync(file, JSON.stringify(blank));
  const both = merge('lost', 'rep');
  assert.deepEqual([both.code, both.result.outcome.status, both.result.runs.length], [1, 'failed', 1]);   // годный отчёт показан
  assert.match(JSON.stringify(both.result.absent), /lost: outcome\.reasons: нет причины «e2e\.environment · prepare»/);
  assert.match(readFileSync(join(dir, 'sum/e2e.html'), 'utf8'), /<title>[^<]*итог: не пройден/);
  assert.equal(e2e('--replay', 'lost').code, 1);
  // тот же прогон с другими результатами
  const other = structuredClone(good); other.run.durationMs++; mkdirSync(join(dir, 'twin')); writeFileSync(join(dir, 'twin/e2e.json'), JSON.stringify(other));
  assert.match(JSON.stringify(merge('rep', 'twin').result.absent), /run\.id — тот же прогон/);
});

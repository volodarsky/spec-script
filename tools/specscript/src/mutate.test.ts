// Классификация прогона go test -json для мутаций Go (11) и уникальность id (12).
// node --test src/mutate.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { classifyGoTest, duplicateIds, duplicateMessage, goMutations, runGo, type GoRun, type Mutation } from './mutate.ts';

const ev = (x: object) => JSON.stringify({ Time: '2026-12-14T00:00:00Z', ...x });
const pkg = (p: string, action: string, extra: object = {}) => ev({ Action: action, Package: p, ...extra });
const run = (status: number | null, lines: string[], extra: Partial<GoRun> = {}): GoRun => ({ status, stdout: lines.join('\n') + '\n', stderr: '', ...extra });
const PASS = [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestA' }), pkg('m/a', 'pass', { Test: 'TestA' }), pkg('m/a', 'pass'), pkg('m/b', 'start'), pkg('m/b', 'skip')];

test('classifyGoTest: таблица доказательств', () => {
  assert.deepEqual(classifyGoTest(run(0, PASS)), { outcome: 'pass' });
  // завершённый прогон, упал конкретный тест — обнаружена
  assert.deepEqual(classifyGoTest(run(1, [pkg('m/a', 'start'), pkg('m/a', 'fail', { Test: 'TestA/sub' }), pkg('m/a', 'fail', { Test: 'TestA' }), pkg('m/a', 'fail')])),
    { outcome: 'fail', tests: ['TestA', 'TestA/sub'] });
  // не собралось — сообщение компилятора
  const build = classifyGoTest(run(1, [
    ev({ Action: 'build-output', ImportPath: 'm/b [m/b.test]', Output: '# m/b\n' }),
    ev({ Action: 'build-output', ImportPath: 'm/b [m/b.test]', Output: 'b/b.go:2:23: cannot use "s"\n' }),
    ev({ Action: 'build-fail', ImportPath: 'm/b [m/b.test]' }),
    pkg('m/b', 'start'), pkg('m/b', 'output', { Output: 'FAIL\tm/b [build failed]\n' }), pkg('m/b', 'fail', { FailedBuild: 'm/b [m/b.test]' }),
  ]));
  assert.equal(build.outcome, 'build');
  assert.match(build.message!, /b\/b\.go:2:23/);
});

test('classifyGoTest: без надёжного результата — error, даже если тест успел упасть', () => {
  const error = (r: GoRun, re: RegExp) => { const v = classifyGoTest(r); assert.equal(v.outcome, 'error', JSON.stringify(v)); assert.match(v.message!, re); };
  // эксперимент ревью: код 2 без результатов тестов
  error(run(2, []), /код 2, нет упавших тестов/);
  error(run(0, []), /без результатов пакетов/);
  error(run(null, PASS, { signal: 'SIGKILL' }), /сигналом SIGKILL/);
  error(run(null, [], { error: Object.assign(new Error('spawnSync go ETIMEDOUT'), { code: 'ETIMEDOUT' }) }), /превышен предел mutate/);
  error(run(null, [], { error: Object.assign(new Error('spawnSync go ENOENT'), { code: 'ENOENT' }) }), /ENOENT/);
  // обрыв: пакет начат, итога нет — хотя тест уже упал
  error(run(1, [pkg('m/a', 'start'), pkg('m/a', 'fail', { Test: 'TestA' }), pkg('m/a', 'fail'), pkg('m/b', 'start')]), /оборван: нет итога пакетов m\/b$/);
  error(run(1, [pkg('m/a', 'start'), 'panic: что-то не JSON', pkg('m/a', 'fail')]), /не читается/);
  // код 0 при отказе теста — несогласованно
  error(run(0, [pkg('m/a', 'start'), pkg('m/a', 'fail', { Test: 'TestA' }), pkg('m/a', 'fail')]), /код выхода 0, но есть отказы/);
  // отказ пакета без упавшего теста (TestMain, os.Exit) — даже если в другом пакете тест упал
  error(run(1, [pkg('m/a', 'start'), pkg('m/a', 'output', { Output: 'exit status 3\n' }), pkg('m/a', 'fail')]), /отказ пакетов без упавшего теста: m\/a/);
  error(run(1, [pkg('m/a', 'start'), pkg('m/a', 'fail'), pkg('m/b', 'start'), pkg('m/b', 'fail', { Test: 'TestB' }), pkg('m/b', 'fail')]), /без упавшего теста: m\/a/);
  // ошибка сборки, но код выхода не 1 — сбой среды
  error(run(2, [ev({ Action: 'build-fail', ImportPath: 'm/b' }), pkg('m/b', 'start'), pkg('m/b', 'fail', { FailedBuild: 'm/b' })]), /ошибка сборки с кодом выхода 2/);
});

test('runGo: сбой исходного прогона — baseline, сбой мутации — error; проект не меняется', () => {
  const root = mkdtempSync(join(tmpdir(), 'specscript-mutate-unit-'));
  try {
    const goDir = join(root, 'go');
    mkdirSync(goDir);
    writeFileSync(join(goDir, 'go.mod'), 'module m\n\ngo 1.24\n');
    writeFileSync(join(goDir, 'f.go'), 'package m\n\nconst X = 1\n');
    const m: Mutation = { id: 'go-cmp:f.go:-#0', operator: 'go-cmp', by: 'go test', description: 'x', apply: () => {}, file: 'f.go', edit: t => t.replace('1', '2') };
    const ex = { equivalent: new Map<string, string>(), known: new Set<string>() };
    // исходный прогон не прошёл — мутации не запускаются
    let calls = 0;
    const failing = runGo(goDir, [m], ex, () => { calls++; return run(2, []); });
    assert.equal(calls, 1);
    assert.deepEqual(failing.results, []);
    assert.match(failing.baseline!, /код 2/);
    // исходный прошёл, мутация — код 2 без тестов: error, а не killed; копия возвращена до следующей мутации
    const seen: string[] = [];
    const r = runGo(goDir, [m, { ...m, id: 'go-cmp:f.go:-#1', edit: t => t.replace('1', '3') }], ex, dir => {
      seen.push(readFileSync(join(dir, 'f.go'), 'utf8'));
      return seen.length === 1 ? run(0, PASS) : run(2, []);
    });
    assert.deepEqual(r.results.map(x => x.status), ['error', 'error']);
    assert.match(r.results[0].message!, /код 2/);
    assert.equal(r.results[0].tests, undefined);
    assert.deepEqual(seen.map(t => t.match(/X = (\d)/)![1]), ['1', '2', '3']);
    assert.equal(readFileSync(join(goDir, 'f.go'), 'utf8'), 'package m\n\nconst X = 1\n');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('duplicateIds: повтор id в полном наборе', () => {
  assert.deepEqual(duplicateIds([{ id: 'a' }, { id: 'b' }, { id: 'a' }, { id: 'a' }]), ['a']);
  assert.deepEqual(duplicateIds([{ id: 'a' }, { id: 'b' }]), []);
});

test('classifyGoTest: тайм-аут тестового бинарника — error, даже если другой тест пакета упал; паника — fail (R12)', () => {
  const error = (r: GoRun, re: RegExp) => { const v = classifyGoTest(r); assert.equal(v.outcome, 'error', JSON.stringify(v)); assert.match(v.message!, re); };
  const out = (p: string, text: string, test?: string) => pkg(p, 'output', { Output: text, ...(test ? { Test: test } : {}) });
  // TestA упал, TestB превысил -timeout: итога у TestB нет, пакет — fail (так пишет go test -json)
  error(run(1, [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestA' }), pkg('m/a', 'fail', { Test: 'TestA' }), pkg('m/a', 'run', { Test: 'TestB' }),
    out('m/a', 'panic: test timed out after 2s\n'), out('m/a', '\trunning tests:\n'), pkg('m/a', 'fail')]), /тайм-аут тестового бинарника \(-timeout\) в m\/a, не завершён TestB/);
  // тест без итога в пакете без упавшего теста — оборван
  error(run(1, [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestB' }), pkg('m/a', 'output', { Output: 'exit status 2\n' }), pkg('m/a', 'fail')]), /оборван: не завершён TestB в m\/a|без упавшего теста/);
  // внешний предел mutate — отдельное сообщение
  error(run(null, [], { error: Object.assign(new Error('spawnSync go ETIMEDOUT'), { code: 'ETIMEDOUT' }) }), /превышен предел mutate/);
  // паника в тесте: упавший тест с итогом, приостановленный параллельный — без итога; это обнаружение, а не обрыв
  assert.deepEqual(classifyGoTest(run(1, [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestP' }), pkg('m/a', 'pause', { Test: 'TestP' }),
    pkg('m/a', 'run', { Test: 'TestA' }), out('m/a', 'panic: assignment to entry in nil map\n', 'TestA'), pkg('m/a', 'fail', { Test: 'TestA' }), pkg('m/a', 'fail')])),
    { outcome: 'fail', tests: ['TestA'] });
  // подтесты, skip и параллельные с итогом — как раньше
  assert.deepEqual(classifyGoTest(run(0, [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestP' }), pkg('m/a', 'pause', { Test: 'TestP' }), pkg('m/a', 'run', { Test: 'TestS' }),
    pkg('m/a', 'run', { Test: 'TestS/sub' }), pkg('m/a', 'skip', { Test: 'TestS/sub' }), pkg('m/a', 'pass', { Test: 'TestS' }), pkg('m/a', 'cont', { Test: 'TestP' }),
    pkg('m/a', 'pass', { Test: 'TestP' }), pkg('m/a', 'pass')])), { outcome: 'pass' });
});

test('runGo на настоящем go test -json: TestA упал, TestB того же пакета превысил -timeout — error, а не killed (R12)', () => {
  if (spawnSync('go', ['version']).status !== 0) return;
  const root = mkdtempSync(join(tmpdir(), 'specscript-mutate-r12-'));
  try {
    const goDir = join(root, 'go');
    mkdirSync(join(goDir, 'p'), { recursive: true });
    writeFileSync(join(goDir, 'go.mod'), 'module m\n\ngo 1.24\n');
    writeFileSync(join(goDir, 'p/p.go'), 'package p\n\nconst Slow = false\n\nconst X = 1\n');
    writeFileSync(join(goDir, 'p/p_test.go'), 'package p\n\nimport (\n\t"testing"\n\t"time"\n)\n\n' +
      'func TestA(t *testing.T) {\n\tif X != 1 {\n\t\tt.Fatal("X")\n\t}\n}\n\n' +
      'func TestB(t *testing.T) {\n\tif Slow {\n\t\ttime.Sleep(time.Minute)\n\t}\n}\n');
    const m: Mutation = { id: 'go-cmp:p/p.go:-#0', operator: 'go-cmp', by: 'go test', description: 'x', apply: () => {}, file: 'p/p.go', edit: t => t.replace('Slow = false', 'Slow = true').replace('X = 1', 'X = 2') };
    const plain: Mutation = { ...m, id: 'go-cmp:p/p.go:-#1', edit: t => t.replace('X = 1', 'X = 2') };
    const ex = { equivalent: new Map<string, string>(), known: new Set<string>() };
    const go = (dir: string): GoRun => spawnSync('go', ['test', '-json', '-p', '1', '-count=1', '-timeout', '3s', './...'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, GOFLAGS: '-mod=mod' } });
    const r = runGo(goDir, [m, plain], ex, go);
    assert.equal(r.baseline, undefined);
    assert.equal(r.results[0].status, 'error', JSON.stringify(r.results[0]));
    assert.match(r.results[0].message!, /тайм-аут тестового бинарника.*не завершён TestB/);
    // обычное завершение с упавшим TestA — killed со свидетельством
    assert.equal(r.results[1].status, 'killed', JSON.stringify(r.results[1]));
    assert.deepEqual(r.results[1].tests, ['TestA']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('goMutations: несколько func init() в одном файле — разные id, однозначные — прежние (R13)', () => {
  const root = mkdtempSync(join(tmpdir(), 'specscript-mutate-r13-'));
  try {
    mkdirSync(join(root, 'impl'), { recursive: true });
    const init = 'package impl\n\nvar a, b int\n\nfunc init() {\n\tif a > 1 {\n\t\ta = 0\n\t}\n}\n\nfunc init() {\n\tif b < 2 {\n\t\tb = 0\n\t}\n}\n\nfunc one() {\n\tif a == b {\n\t\ta = 1\n\t}\n}\n';
    writeFileSync(join(root, 'impl/init.go'), init);
    const ms = goMutations(root);
    assert.deepEqual(ms.map(m => m.id), ['go-cmp:impl/init.go:init[1]#0', 'go-cmp:impl/init.go:init[2]#0', 'go-cmp:impl/init.go:one#0']);
    assert.deepEqual(duplicateIds(ms), []);
    // каждая — независимо воспроизводима: меняет своё сравнение и только его
    const edited = ms.map(m => m.edit!(init));
    assert.match(edited[0], /if a >= 1 \{/); assert.match(edited[0], /if b < 2 \{/);
    assert.match(edited[1], /if a > 1 \{/); assert.match(edited[1], /if b <= 2 \{/);
    assert.match(edited[2], /if a != b \{/);
    // остаточная коллизия — сообщение с id для штатного отчёта (mutate.environment)
    assert.deepEqual(duplicateIds([{ id: 'x' }, { id: 'x' }, { id: 'y' }]), ['x']);
    assert.match(duplicateMessage(['x']), /одинаковым id: x/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('classifyGoTest на настоящем go test -json: тест без итога оправдывает только штатная паника, не упавший сосед (R38)', () => {
  if (spawnSync('go', ['version']).status !== 0) return;
  const root = mkdtempSync(join(tmpdir(), 'specscript-mutate-r38-'));
  try {
    writeFileSync(join(root, 'go.mod'), 'module m\n\ngo 1.24\n');
    const cases: Record<string, string> = {
      // TestA упал, TestB завершил процесс (os.Exit) — итога у TestB нет: не обнаружение, а сбой
      exitb: 'func TestA(t *testing.T) { t.Fatal("a") }\nfunc TestB(t *testing.T) { os.Exit(2) }',
      parexit: 'func TestP(t *testing.T) { t.Parallel(); time.Sleep(50 * time.Millisecond) }\nfunc TestA(t *testing.T) { t.Fatal("a") }\nfunc TestB(t *testing.T) { os.Exit(2) }',
      // штатная паника: приостановленные и продолженные параллельные остаются без итога — это обнаружение
      parpanic: 'func TestP(t *testing.T) { t.Parallel(); time.Sleep(50 * time.Millisecond) }\nfunc TestS(t *testing.T) { panic("boom") }',
      activepanic: 'func TestP(t *testing.T) { t.Parallel(); time.Sleep(500 * time.Millisecond) }\nfunc TestQ(t *testing.T) { t.Parallel(); time.Sleep(20 * time.Millisecond); panic("boom") }',
      subpanic: 'func TestA(t *testing.T) { t.Run("x", func(t *testing.T) { panic("boom") }) }',
      skipfail: 'func TestA(t *testing.T) { t.Skip("s") }\nfunc TestB(t *testing.T) { t.Fatal("b") }',
    };
    const verdict = (name: string) => {
      mkdirSync(join(root, name));
      writeFileSync(join(root, name, 'a_test.go'), `package ${name}\n\nimport (\n\t"os"\n\t"testing"\n\t"time"\n)\n\nvar _, _ = os.Exit, time.Sleep\n\n${cases[name]}\n`);
      return classifyGoTest(spawnSync('go', ['test', '-json', '-count=1', `./${name}`], { cwd: root, encoding: 'utf8', env: { ...process.env, GOFLAGS: '-mod=mod' } }));
    };
    for (const name of ['exitb', 'parexit']) {
      const v = verdict(name);
      assert.equal(v.outcome, 'error', `${name}: ${JSON.stringify(v)}`);
      assert.match(v.message!, /оборван: не завершён TestB/);
    }
    assert.deepEqual(verdict('parpanic'), { outcome: 'fail', tests: ['TestS'] });
    assert.deepEqual(verdict('activepanic'), { outcome: 'fail', tests: ['TestQ'] });
    assert.deepEqual(verdict('subpanic'), { outcome: 'fail', tests: ['TestA', 'TestA/x'] });
    assert.deepEqual(verdict('skipfail'), { outcome: 'fail', tests: ['TestB'] });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('classifyGoTest: паника чужой горутины без итога своего теста — error, чужой fail в пакете её не оправдывает (R54)', () => {
  const error = (r: GoRun, re: RegExp) => { const v = classifyGoTest(r); assert.equal(v.outcome, 'error', JSON.stringify(v)); assert.match(v.message!, re); };
  const out = (p: string, text: string, test?: string) => pkg(p, 'output', { Output: text, ...(test ? { Test: test } : {}) });
  // ревью 1.8.0, panicgo: TestA упал (t.Error), горутина TestB паникует — у TestB нет итога; раньше — killed по TestA
  error(run(1, [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestA' }), pkg('m/a', 'fail', { Test: 'TestA' }), pkg('m/a', 'run', { Test: 'TestB' }),
    out('m/a', 'panic: worker stopped\n', 'TestB'), out('m/a', 'goroutine 8 [running]:\n', 'TestB'), pkg('m/a', 'fail')]), /оборван: не завершён TestB в m\/a/);
  // два пакета с одноимёнными тестами: штатная паника TestS в m/a не оправдывает оборванный TestS в m/b
  error(run(1, [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestS' }), out('m/a', 'panic: boom [recovered]\n', 'TestS'), pkg('m/a', 'fail', { Test: 'TestS' }), pkg('m/a', 'fail'),
    pkg('m/b', 'start'), pkg('m/b', 'run', { Test: 'TestT' }), pkg('m/b', 'fail', { Test: 'TestT' }), pkg('m/b', 'run', { Test: 'TestS' }),
    out('m/b', 'panic: worker\n', 'TestS'), pkg('m/b', 'fail')]), /не завершён TestS в m\/b/);
  // штатная паника подтеста: вывод — у родителя, fail — у обоих; приостановленный параллельный без итога — обнаружение
  assert.deepEqual(classifyGoTest(run(1, [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestP' }), pkg('m/a', 'pause', { Test: 'TestP' }),
    pkg('m/a', 'run', { Test: 'TestB' }), pkg('m/a', 'run', { Test: 'TestB/sub' }), pkg('m/a', 'fail', { Test: 'TestB/sub' }),
    out('m/a', 'panic: boom [recovered, repanicked]\n', 'TestB'), pkg('m/a', 'fail', { Test: 'TestB' }), pkg('m/a', 'fail')])),
    { outcome: 'fail', tests: ['TestB', 'TestB/sub'] });
  // вывод паники у подтеста, итог fail — только у родителя: штатная (родитель записан)
  assert.deepEqual(classifyGoTest(run(1, [pkg('m/a', 'start'), pkg('m/a', 'run', { Test: 'TestP' }), pkg('m/a', 'pause', { Test: 'TestP' }),
    pkg('m/a', 'run', { Test: 'TestB' }), pkg('m/a', 'run', { Test: 'TestB/sub' }), out('m/a', 'panic: boom\n', 'TestB/sub'), pkg('m/a', 'fail', { Test: 'TestB' }), pkg('m/a', 'fail')])),
    { outcome: 'fail', tests: ['TestB'] });
});

test('runGo на настоящем go test -json: паника горутины после упавшего соседа — error, не killed; штатные исходы — прежние (R54)', () => {
  if (spawnSync('go', ['version']).status !== 0) return;
  const root = mkdtempSync(join(tmpdir(), 'specscript-mutate-r54-'));
  try {
    const go = (dir: string): GoRun => spawnSync('go', ['test', '-json', '-p', '1', '-count=1', '-timeout', '20s', './...'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, GOFLAGS: '-mod=mod' } });
    const ex = { equivalent: new Map<string, string>(), known: new Set<string>() };
    // panicgo из ревью: мутация > → >= ломает TestA и запускает горутину TestB, которая паникует
    const goDir = join(root, 'go');
    mkdirSync(join(goDir, 'impl'), { recursive: true });
    writeFileSync(join(goDir, 'go.mod'), 'module m\n\ngo 1.24\n');
    writeFileSync(join(goDir, 'impl/limit.go'), 'package impl\n\nfunc valid(n int) bool {\n\tif n > 0 {\n\t\treturn true\n\t}\n\treturn false\n}\n');
    writeFileSync(join(goDir, 'impl/limit_test.go'), 'package impl\n\nimport "testing"\n\n' +
      'func TestA(t *testing.T) {\n\tif valid(0) {\n\t\tt.Error("bad result")\n\t}\n}\n\n' +
      'func TestB(t *testing.T) {\n\tif valid(0) {\n\t\tgo func() { panic("worker stopped") }()\n\t\tselect {}\n\t}\n}\n');
    const m = goMutations(goDir).find(x => x.file === 'impl/limit.go')!;
    assert.match(m.description, /> → >=/);
    const r = runGo(goDir, [m], ex, go);
    assert.equal(r.baseline, undefined);
    assert.equal(r.results[0].status, 'error', JSON.stringify(r.results[0]));
    assert.match(r.results[0].message!, /оборван: не завершён TestB/);
    // штатно: упал тест, мутация обнаружена; штатная паника с приостановленными параллельными — тоже
    const plain: Mutation = { ...m, id: 'x#1', edit: t => t.replace('n > 0', 'n >= 0') };
    writeFileSync(join(goDir, 'impl/limit_test.go'), 'package impl\n\nimport (\n\t"testing"\n\t"time"\n)\n\n' +
      'func TestP(t *testing.T) {\n\tt.Parallel()\n\ttime.Sleep(50 * time.Millisecond)\n}\n\n' +
      'func TestA(t *testing.T) {\n\tif valid(0) {\n\t\tpanic("boom")\n\t}\n}\n');
    const r2 = runGo(goDir, [plain], ex, go);
    assert.equal(r2.results[0].status, 'killed', JSON.stringify(r2.results[0]));
    assert.deepEqual(r2.results[0].tests, ['TestA']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

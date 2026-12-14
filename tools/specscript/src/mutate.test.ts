// Классификация прогона go test -json для мутаций Go (11) и уникальность id (12).
// node --test src/mutate.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyGoTest, duplicateIds, runGo, type GoRun, type Mutation } from './mutate.ts';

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
  error(run(null, [], { error: Object.assign(new Error('spawnSync go ETIMEDOUT'), { code: 'ETIMEDOUT' }) }), /превышено время/);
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

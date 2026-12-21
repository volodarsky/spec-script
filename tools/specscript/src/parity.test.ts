import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeCommand } from './command-ir.ts';
import { difference, shrink, variations } from './parity-cases.ts';

test('parity: границы из CEL, воспроизводимые разбиения и неизменность прочих аргументов', () => {
  const pay = normalizeCommand({
    actors: ['Clerk'], from: ['Open'], params: { amount: { type: 'int' }, method: { type: 'string' } },
    guards: [{ expr: 'input.amount >= 1 && self.paid + input.amount <= self.total', error: 'Invalid' }],
  });
  const args = { amount: 30000, method: 'Card' };
  const cases = (seed: number) => variations(pay, { paid: 100000, total: 230000 }, args, seed, 20);
  const xs = cases(42);
  assert.deepEqual(xs, cases(42));
  assert.notDeepEqual(xs, cases(43));
  for (const n of [0, 1, 129999, 130000, 130001])
    assert.ok(xs.some(x => x.length === 1 && x[0].amount === n), String(n));
  assert.ok(xs.some(x => x.length === 2 && x[0].amount + x[1].amount === 130000));
  assert.ok(xs.every(x => x.every(s => s.method === 'Card')));
});

test('parity: отличие вложенного поля, недостающее событие и сокращение по воспроизводимости', () => {
  const event = { name: 'Updated', data: { tags: ['a'] } };
  assert.deepEqual(difference({ events: [event] }, { events: [{ ...event, data: { tags: ['b'] } }] }),
    { path: 'events[0].data.tags[0]', expected: 'a', actual: 'b' });
  assert.deepEqual(difference({ events: [event] }, { events: [] }),
    { path: 'events[0]', expected: event, actual: undefined });
  // ключ со значением undefined и отсутствие ключа — не расхождение массива целиком (R04)
  assert.equal(difference({ events: [{ name: 'E', data: { a: undefined } }] }, { events: [{ data: {}, name: 'E' }] }), undefined);
  assert.deepEqual(difference({ events: [{ data: { a: undefined } }] }, { events: [{ data: { a: null } }] }),
    { path: 'events[0].data.a', expected: undefined, actual: null });
  assert.deepEqual(shrink([2, 0, 3], xs => xs.reduce((sum, n) => sum + n, 0) === 5), [2, 3]);
});

test('выпуск: новый пропуск, исчезнувший пропуск и расхождение parity останавливают выпуск', async () => {
  const { problems } = await import(new URL('../scripts/parity-check.mjs', import.meta.url).href) as
    { problems: (report: unknown, project: string, status: unknown) => string[] };
  const report = (skipped: string[], failures: object[] = []) => ({
    version: 1, command: 'parity', ok: !failures.length, diagnostics: [],
    result: { backends: ['memory', 'postgres'], scenarios: 3, sequences: 4, steps: 10, failures, skipped: skipped.map(scenario => ({ scenario, reason: 'эффект impl/' })),
      reads: { queries: 2, reads: 1, steps: 3 }, flows: { scenarios: 1, steps: 4 } },
  });
  const lab = ['l46/remark-plain', 'l46/remark-urgent'];
  assert.deepEqual(problems(report(lab), 'tools/lab', 0), []);
  assert.deepEqual(problems(report([]), 'examples/vetclinic', 0), []);
  assert.match(problems(report([...lab, 'l99/new']), 'tools/lab', 0).join(), /новый пропуск l99\/new/);
  assert.match(problems(report(['l46/remark-plain']), 'tools/lab', 0).join(), /l46\/remark-urgent больше не пропускается/);
  assert.match(problems(report([], [{ scenario: 'inv/pay-full', backend: 'postgres', step: 0 }]), 'examples/vetclinic', 0).join(), /расхождение inv\/pay-full/);
  assert.match(problems(report([]), 'examples/other', 0).join(), /нет списка/);
  // 1.10: выпуск сверяет и запросы с чтениями; их расхождение — с видом, а не шагом
  assert.match(problems(report([], [{ scenario: 'q/a', backend: 'memory', step: 1, kind: 'query' }]), 'examples/vetclinic', 0).join(), /расхождение q\/a \(memory, запрос\)/);
  const noReads = report([]); delete (noReads.result as any).reads;
  assert.match(problems(noReads, 'examples/vetclinic', 0).join(), /без запросов и чтений — запустите с --include-reads/);
  // 1.12: многошаговые — шаг и операция в расхождении; поле flows обязательно, с числами
  assert.match(problems(report([], [{ scenario: 'inv/pay-flow', backend: 'memory', step: 2, kind: 'flow', operation: 'Pay' }]), 'examples/vetclinic', 0).join(),
    /расхождение inv\/pay-flow \(memory, шаг 2 Pay\)/);
  const flows = report([]);
  (flows.result as any).flows = { scenarios: 1 };
  assert.match(problems(flows, 'examples/vetclinic', 0).join(), /неверно flows\.steps/);
  delete (flows.result as any).flows;
  assert.match(problems(flows, 'examples/vetclinic', 0).join(), /parity без сценариев с шагами/);
  assert.deepEqual((problems as any)(flows, 'examples/vetclinic', 0, { base: true }), []);   // проект прежнего выпуска (compat.sh)
});

test('выпуск: parity-check запускается из пути с пробелами и останавливает выпуск по коду выхода и чтению отчёта', () => {
  const dir = mkdtempSync(join(tmpdir(), 'parity check '));
  try {
    const script = join(dir, 'parity-check.mjs');
    copyFileSync(new URL('../scripts/parity-check.mjs', import.meta.url), script);
    const run = (report: unknown, status = 0, project = 'tools/lab') => {
      const file = join(dir, 'отчёт parity.json');
      writeFileSync(file, typeof report === 'string' ? report : JSON.stringify(report));
      const r = spawnSync(process.execPath, [script, file, project, String(status)], { encoding: 'utf8' });
      return { code: r.status, out: r.stdout + r.stderr };
    };
    const lab = ['l46/remark-plain', 'l46/remark-urgent'];
    const report = (over: object = {}, result: object = {}) => ({
      version: 1, command: 'parity', ok: true, diagnostics: [], ...over,
      result: { backends: ['memory', 'postgres'], scenarios: 3, sequences: 4, steps: 10, failures: [], skipped: lab.map(scenario => ({ scenario, reason: 'эффект impl/' })),
        reads: { queries: 2, reads: 1, steps: 3 }, flows: { scenarios: 1, steps: 5 }, ...result },
    });
    const ok = run(report());
    assert.equal(ok.code, 0, ok.out);
    assert.match(ok.out, /parity tools\/lab: 10 шагов команд и 3 запросов и чтений на каждом стенде, 5 шагов в сценариях с шагами \(1\)/);
    const stops = (r: { code: number | null; out: string }, pattern: RegExp) => { assert.equal(r.code, 1, r.out); assert.match(r.out, pattern); };
    stops(run(report({}, { reads: { queries: 2, reads: 1, steps: 4 } })), /reads\.steps ≠ queries \+ reads/);
    stops(run(report({ ok: false }, { failures: [{ scenario: 'l1/a', backend: 'postgres', step: 2 }] }), 1), /расхождение l1\/a \(postgres, шаг 2\)/);
    stops(run(report({}, { skipped: [...lab, 'l99/new'].map(scenario => ({ scenario, reason: 'эффект impl/' })) })), /новый пропуск l99\/new/);
    stops(run(report({}, { backends: ['memory'] })), /parity без Postgres/);
    stops(run(report({}, { backends: ['postgres'] })), /без стенда в памяти/);
    // Пустой прогон с ok и кодом 0 — из ревью 1.4: достаточно было упоминания Postgres.
    stops(run(report({}, { scenarios: 0, sequences: 0, steps: 0, backends: ['postgres'], skipped: [] }), 0, 'examples/vetclinic'),
      /пустой прогон parity: scenarios = 0[\s\S]*steps = 0[\s\S]*без стенда в памяти/);
    stops(run(report({}, { steps: undefined })), /steps = undefined/);
    stops(run(report({}, { skipped: undefined, failures: undefined }), 0, 'examples/vetclinic'), /нет списка failures[\s\S]*нет списка skipped/);
    stops(run(report(), 1), /parity завершился с кодом 1/);
    stops(run(''), /отчёт parity пуст/);
    stops(run('{"version": 1,'), /не читается как JSON/);
    stops(run('', 1), /пуст[\s\S]*кодом 1/);
    const failed = { version: 1, command: 'parity', ok: false, diagnostics: [{ code: 'parity.execution', message: 'нет Postgres' }] };
    stops(run(failed, 1), /parity\.execution: нет Postgres/);
    const r = spawnSync(process.execPath, [script, join(dir, 'нет.json'), 'tools/lab', '0'], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /не прочитан/);
    stops(run(report(), 'x' as unknown as number), /нет кода выхода/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('parity: точные пределы @bigint, соседи большого порога и разбиения', () => {
  const cmd = normalizeCommand({ actors: ['Clerk'], from: ['Open'], params: { n: { type: 'int', big: true } },
    guards: [{ expr: 'input.n <= self.limit', error: 'Invalid' }] });
  const limit = 9007199254741007n;
  const cases = (budget: number) => variations(cmd, { limit }, { n: limit + 5n }, 5, budget);
  const xs = cases(50);
  assert.deepEqual(cases(6), xs.slice(0, 6));
  for (const n of [limit - 1n, limit, limit + 1n, 9007199254740993n, -9223372036854775808n, 9223372036854775807n])
    assert.ok(xs.some(x => x.length === 1 && x[0].n === n), String(n));
  assert.ok(xs.some(x => x.length === 2 && BigInt(x[0].n) + BigInt(x[1].n) === limit));
});

// Релизная проверка отчёта mutate (scripts/mutate-check.mjs): полный обязательный набор и согласованная сводка (12).
// node --test src/mutate-check.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-ignore — скрипт без типов
import { problems } from '../scripts/mutate-check.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'mutate-check.mjs');

// отчёт, который выпуск принимает: model — все 4 мутации; go — 8 из 9 с seed 27
function report(mode: 'model' | 'go') {
  const go = mode === 'go';
  const mutations: any[] = go
    ? [...Array(8)].map((_, i) => ({ id: `go-cmp:f.go:S.m#${i}`, status: i < 6 ? 'killed' : 'survived', known: i >= 6 || undefined, tests: i < 6 ? ['TestScenario_a'] : undefined }))
    : [
      { id: 'cmp:A.B.@guard#0:0', status: 'killed', scenarios: ['a/b'] },
      { id: 'true:A.B.@guard#0', status: 'survived', known: true },
      { id: 'cmp:A.B.@effect.x:0', status: 'equivalent', why: 'граница не меняет результат' },
      { id: 'drop-event:A.B#0.E', status: 'invalid', message: 'тип' },
    ];
  const n = (s: string) => mutations.filter(m => m.status === s).length;
  return {
    version: 1, command: 'mutate', strict: true, ok: true, summary: { errors: 0, warnings: 0 }, diagnostics: [],
    result: {
      go, seed: go ? 27 : 1, limit: go ? 8 : 0, mutations, replay: 'npx specscript mutate',
      summary: { generated: go ? 9 : 4, selected: mutations.length, killed: n('killed'), survived: n('survived'), new: 0,
        equivalent: n('equivalent'), invalid: n('invalid'), errors: n('error') },
    },
  };
}

test('mutate-check: настоящий отчёт обоих режимов проходит', () => {
  assert.deepEqual(problems(report('model'), 0, 'model'), []);
  assert.deepEqual(problems(report('go'), 0, 'go'), []);
});

test('mutate-check: испорченные копии блокируют выпуск даже при ok: true и коде 0', () => {
  const cases: [string, 'model' | 'go', (d: any) => void, RegExp][] = [
    ['без result', 'model', d => { delete d.result; }, /нет result/],
    ['нулевая выборка', 'model', d => { d.result.mutations = []; Object.assign(d.result.summary, { generated: 0, selected: 0, killed: 0, survived: 0, equivalent: 0, invalid: 0 }); }, /generated = 0/],
    ['не все мутации модели', 'model', d => { d.result.summary.generated = 5; }, /выбрано 4 из 5/],
    ['оборванный массив', 'model', d => { d.result.mutations.pop(); }, /в массиве 3, а selected 4/],
    ['дубликат id', 'model', d => { d.result.mutations[1].id = d.result.mutations[0].id; }, /повторяется/],
    ['чужой режим', 'go', d => { d.result.go = false; }, /режим отчёта model, ожидался go/],
    ['другая выборка Go', 'go', d => { d.result.seed = 1; }, /seed 1/],
    ['Go меньше 8', 'go', d => { d.result.summary.generated = 7; }, /не меньше 8/],
    ['неверные счётчики', 'model', d => { d.result.summary.killed = 2; d.result.summary.survived = 0; }, /summary\.killed 2, по массиву 1/],
    ['killed без свидетельства', 'go', d => { delete d.result.mutations[0].tests; }, /без свидетельства/],
    ['equivalent без причины', 'model', d => { delete d.result.mutations[2].why; }, /без причины/],
    ['новая выжившая', 'model', d => { delete d.result.mutations[1].known; }, /summary\.new 0, по массиву 1/],
    ['сбой', 'model', d => { d.result.mutations[0].status = 'error'; d.result.summary.killed = 0; d.result.summary.errors = 1; }, /сбоев проверки: 1/],
    ['одни invalid', 'model', d => { for (const m of d.result.mutations) m.status = 'invalid'; Object.assign(d.result.summary, { killed: 0, survived: 0, equivalent: 0, invalid: 4 }); }, /ни одна мутация не проверила/],
    ['без --strict', 'model', d => { d.strict = false; }, /без --strict/],
    ['по --only', 'model', d => { d.result.only = ['x']; }, /--only/],
  ];
  for (const [name, mode, spoil, re] of cases) {
    const d = report(mode);
    spoil(d);
    const p = problems(d, 0, mode).join('\n');
    assert.match(p, re, `${name}: ${p}`);
  }
  // код выхода и режим аргумента
  assert.match(problems(report('model'), 1, 'model').join(), /код выхода mutate 1/);
  assert.match(problems(report('model'), 0, 'both').join(), /режим «both»/);
});

test('mutate-check: скрипт завершается ошибкой на испорченном отчёте и проходит на настоящем', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-mutate-check-'));
  try {
    const run = (doc: unknown, mode: string) => {
      const f = join(dir, 'r.json');
      writeFileSync(f, JSON.stringify(doc));
      return spawnSync(process.execPath, [SCRIPT, f, 'proj', '0', mode], { encoding: 'utf8' });
    };
    assert.equal(run(report('go'), 'go').status, 0);
    const bad = report('go');
    bad.result.mutations.length = 3;
    const r = run(bad, 'go');
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /в массиве 3, а selected 8/);
    assert.equal(run(report('go'), 'model').status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

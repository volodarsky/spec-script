// node --test: на всей линии 1.x снимки IR прежних выпусков читаются без ложных различий.
// testdata/compat/lab — модель и сценарии tools/lab на v1.0.0 (с 0.20.0 модель не менялась) и её снимки:
// ir-v0.20.0.json — без номера версии, ir-v1.0.0.json — irVersion: 1 (снимок 0.29.0 с ним совпадает побайтно);
// migrations-v0.20.0.json — migrations/snapshot.json без номера формата (на 1.0.0 — побайтно тот же).
// Изменили формат IR — приведите старые снимки в parseIR; снимки здесь не обновляют, новый добавляют только при выпуске.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileModel } from './compile-model.ts';
import { reportFor } from './diagnostics.ts';
import { loadScenarioSet, simulate, observationKeys } from './check.ts';
import { parseIR } from './lib.ts';
import { compareRuns, planDiff } from './plan-diff.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
const LAB = join(TOOLS, 'src', 'testdata', 'compat', 'lab');
const SNAPSHOTS = ['ir-v0.20.0.json', 'ir-v1.0.0.json'];

// модель выпуска 1.0.0 — с декораторами, убранными в 1.25: сначала переход, как у проекта при обновлении
function decorators(dir: string) {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin', 'specscript.ts'), 'migrate', 'decorators', '--write'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
}

test('снимки IR 0.20.0 и 1.0.0: план совпадает с текущей сборкой, сценарии дают те же результаты', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-compat-'));
  const cwd = process.cwd();
  try {
    for (const part of ['tsp', 'spec', 'profile.yaml']) cpSync(join(LAB, part), join(dir, part), { recursive: true });
    mkdirSync(join(dir, 'node_modules', '@specdev'), { recursive: true });
    symlinkSync(TOOLS, join(dir, 'node_modules', '@specdev', 'specscript'), 'dir');
    decorators(dir);
    process.chdir(dir);
    const report = reportFor('check', true);
    const model = await compileModel(report);
    assert.ok(model, JSON.stringify(report.summary));
    const current = parseIR(JSON.stringify(model.ir), 'текущая модель');
    const files = loadScenarioSet(report, [], current);
    assert.equal(report.summary.errors, 0);
    const ids = observationKeys(files);   // многошаговые — по наблюдению на шаг
    assert.ok(ids.length > 150, `сценариев: ${ids.length}`);
    const now = simulate(current, files);
    for (const name of SNAPSHOTS) {
      const before = parseIR(readFileSync(join(LAB, name), 'utf8'), name);
      assert.deepEqual(planDiff(before, current), [], name);
      const runs = compareRuns(ids, simulate(before, files), now);
      assert.deepEqual([runs.compared, runs.changed, runs.skipped], [ids.length, [], []], name);
    }
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('снимок миграций без номера формата: evolve без изменений; запись — format 1; неизвестный формат — отказ', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-compat-'));
  try {
    for (const part of ['tsp', 'spec', 'profile.yaml']) cpSync(join(LAB, part), join(dir, part), { recursive: true });
    mkdirSync(join(dir, 'node_modules', '@specdev'), { recursive: true });
    symlinkSync(TOOLS, join(dir, 'node_modules', '@specdev', 'specscript'), 'dir');
    mkdirSync(join(dir, 'go'));
    writeFileSync(join(dir, 'go', 'go.mod'), 'module specdev/lab\n\ngo 1.24\n');
    mkdirSync(join(dir, 'migrations'));
    const snapshot = join(dir, 'migrations', 'snapshot.json');
    const evolve = (...args: string[]) => {
      const r = spawnSync(process.execPath, [join(TOOLS, 'bin', 'specscript.ts'), 'evolve', ...args], { cwd: dir, encoding: 'utf8' });
      return { status: r.status, out: `${r.stdout}${r.stderr}`.trim() };
    };
    decorators(dir);
    // событий без Kafka в снимках до 1.26 нет: подсказка, а не изменение
    const unchanged = { status: 0, out: 'изменений нет\nсобытия в migrations/snapshot.json ещё не записаны, их изменения не проверяются: specscript evolve --write events (SQL не будет)' };
    cpSync(join(LAB, 'migrations-v0.20.0.json'), snapshot);
    assert.deepEqual(evolve(), unchanged);

    const old = JSON.parse(readFileSync(snapshot, 'utf8'));
    // Неизвестный формат и повреждённый снимок: каждый режим отказывает, каталог миграций побайтно прежний.
    const migrations = () => readdirSync(join(dir, 'migrations')).sort().map(f => [f, readFileSync(join(dir, 'migrations', f), 'utf8')]);
    const verifyStep = () => {   // шаг verify.sh: node src/evolve.ts --check
      const r = spawnSync(process.execPath, [join(TOOLS, 'src', 'evolve.ts'), '--check'], { cwd: dir, encoding: 'utf8' });
      return { status: r.status, out: `${r.stdout}${r.stderr}`.trim() };
    };
    for (const [text, message] of [
      [JSON.stringify({ ...old, format: 999 }), /неизвестный формат снимка миграций 999/],
      ['{"format": 1,', /не читается как JSON/],
      ['[]', /снимок миграций повреждён/],
    ] as const) {
      writeFileSync(snapshot, text);
      const before = migrations();
      for (const r of [evolve(), evolve('--check'), evolve('--write', 'next'), evolve('--impl', 'auth_tables'), verifyStep()]) {
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, message);
      }
      assert.deepEqual(migrations(), before);
    }
    writeFileSync(snapshot, JSON.stringify(old));
    assert.deepEqual(evolve(), unchanged);
    writeFileSync(snapshot, JSON.stringify({ ...old, format: 1 }));
    assert.deepEqual(evolve(), unchanged);

    rmSync(snapshot);
    assert.equal(evolve('--write', 'init').status, 0);
    const written = JSON.parse(readFileSync(snapshot, 'utf8'));
    assert.equal(written.format, 1);
    // контракт — без пояснений (description, summary, requestBody.required), как сравнивает evolve; сами пояснения
    // генератор может уточнять (1.11.1: тело POST)
    const noDoc = (v: any): any => Array.isArray(v) ? v.map(noDoc) : !v || typeof v !== 'object' ? v
      : Object.fromEntries(Object.entries(v).filter(([k, x]) => !((k === 'description' || k === 'summary') && typeof x === 'string'))
        .map(([k, x]) => [k, k === 'requestBody' && x && typeof x === 'object' ? noDoc({ ...(x as any), required: undefined }) : noDoc(x)]));
    // В 0.20 null уже входил в type, но отсутствовал в enum. У нового
    // снимка допускаем только это уточнение двух известных полей.
    const expected = structuredClone(old);
    for (const name of ['CaseView', 'OpenRequest']) {
      const field = expected.openapi.components.schemas[name].properties.outChannel;
      assert.deepEqual(field.type, ['string', 'null']);
      assert.deepEqual(field.enum, ['Mail', 'Sms']);
      field.enum.push(null);
    }
    // 1.73: предел нормализуемого параметра — в x-normalized; прежние снимки его не знают
    const { name } = written.openapi.components.schemas.CreateLabelRequest.properties;
    assert.deepEqual(name['x-normalized'], { maxLength: 20 });
    delete name['x-normalized'];
    for (const key of ['rel', 'openapi']) assert.deepEqual(noDoc(written[key]), noDoc(expected[key]), key);
    assert.deepEqual([old.events, written.events.delivery], [undefined, 'outbox']);
    assert.deepEqual(evolve(), { status: 0, out: 'изменений нет' });
    assert.ok(existsSync(join(dir, 'migrations', '0001_init.sql')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

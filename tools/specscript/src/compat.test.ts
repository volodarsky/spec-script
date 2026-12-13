// node --test: на всей линии 1.x снимки IR прежних выпусков читаются без ложных различий.
// testdata/compat/lab — модель и сценарии tools/lab на v1.0.0 (с 0.20.0 модель не менялась) и её снимки:
// ir-v0.20.0.json — без номера версии, ir-v1.0.0.json — irVersion: 1 (снимок 0.29.0 с ним совпадает побайтно).
// Изменили формат IR — приведите старые снимки в parseIR; снимки здесь не обновляют, новый добавляют только при выпуске.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileModel } from './compile-model.ts';
import { reportFor } from './diagnostics.ts';
import { loadScenarioSet, simulate } from './check.ts';
import { parseIR } from './lib.ts';
import { compareRuns, planDiff } from './plan-diff.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
const LAB = join(TOOLS, 'src', 'testdata', 'compat', 'lab');
const SNAPSHOTS = ['ir-v0.20.0.json', 'ir-v1.0.0.json'];

test('снимки IR 0.20.0 и 1.0.0: план совпадает с текущей сборкой, сценарии дают те же результаты', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-compat-'));
  const cwd = process.cwd();
  try {
    for (const part of ['tsp', 'spec', 'profile.yaml']) cpSync(join(LAB, part), join(dir, part), { recursive: true });
    mkdirSync(join(dir, 'node_modules', '@specdev'), { recursive: true });
    symlinkSync(TOOLS, join(dir, 'node_modules', '@specdev', 'specscript'), 'dir');
    process.chdir(dir);
    const report = reportFor('check', true);
    const model = await compileModel(report);
    assert.ok(model, JSON.stringify(report.summary));
    const current = parseIR(JSON.stringify(model.ir), 'текущая модель');
    const files = loadScenarioSet(report);
    assert.equal(report.summary.errors, 0);
    const ids = files.flatMap(f => f.scenarios.map(sc => sc.id));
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

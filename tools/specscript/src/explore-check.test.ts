// Релизная проверка отчётов explore (scripts/explore-check.mjs, D8 плана 1.14): находки — ровно принятые, детерминизм.
// node --test src/explore-check.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-ignore — скрипт без типов
import { problems } from '../scripts/explore-check.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'explore-check.mjs');
const finding = (kind: string, id: string, command: string) => ({ scenario: 'x', command, guarantee: { kind, id, text: `${kind}: ${id}` } });
const report = (findings: object[], extra: object = {}) => ({ version: 1, command: 'explore', ok: !findings.length, strict: false,
  summary: { errors: findings.length, warnings: 0 }, diagnostics: findings.map(() => ({ code: 'explore.finding', source: 'explore', severity: 'error', message: '…' })),
  result: { seed: 7, budget: 60, depth: 3, model: 'm', scenarios: 10, tried: 300, findings, skipped: [], ...extra } });
const lab = [finding('invariant', 'Pool.range-free', 'Pool.Load')];

test('explore-check: принятые находки и детерминизм проходят', () => {
  const v = report([]), l = report(lab);
  assert.deepEqual(problems(v, structuredClone(v), 'examples/vetclinic', 0), []);
  assert.deepEqual(problems(l, structuredClone(l), 'tools/lab', 1), []);
});

test('explore-check: новая находка, пропавшая принятая, разный JSON, другой seed, сбой — не проходят', () => {
  const extra = report([finding('invariant', 'Invoice.inv-no-overpay', 'Invoice.Pay')]);
  assert.match(problems(extra, structuredClone(extra), 'examples/vetclinic', 1).join('\n'), /новые находки .*Invoice\.inv-no-overpay\|Invoice\.Pay/);
  assert.match(problems(report([]), report([]), 'tools/lab', 0).join('\n'), /принятая находка не найдена/);
  const a = report([]), b = report([], { tried: 301 });
  assert.match(problems(a, b, 'examples/vetclinic', 0).join('\n'), /детерминизм/);
  const s = report([], { seed: 1 });
  assert.match(problems(s, structuredClone(s), 'examples/vetclinic', 0).join('\n'), /seed\/budget\/depth/);
  const m = report([], { mutants: [] });
  assert.match(problems(m, structuredClone(m), 'examples/vetclinic', 0).join('\n'), /без --replay, --mutants, --go/);
  const fail = { ...report([]), ok: false, diagnostics: [{ code: 'explore.execution', source: 'explore', severity: 'error', message: 'сбой' }] };
  assert.match(problems(fail, structuredClone(fail), 'examples/vetclinic', 1).join('\n'), /explore\.execution: сбой/);
  assert.match(problems(report([]), report([]), 'examples/other', 0).join('\n'), /нет списка принятых/);
});

test('explore-check: скрипт — код выхода и сообщение', () => {
  const dir = mkdtempSync(join(tmpdir(), 'explore-check-'));
  try {
    const a = join(dir, 'a.json'), b = join(dir, 'b.json');
    writeFileSync(a, JSON.stringify(report(lab))); writeFileSync(b, JSON.stringify(report(lab)));
    const ok = spawnSync(process.execPath, [SCRIPT, a, b, 'tools/lab', '1'], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /explore tools\/lab: 10 действий, 300 последовательностей, seed 7; находки — принятые \(1\)/);
    const bad = spawnSync(process.execPath, [SCRIPT, a, b, 'examples/vetclinic', '1'], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /✖ examples\/vetclinic: explore\n {2}- новые находки/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

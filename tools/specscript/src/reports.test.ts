// Сверка отчётов CLI между выпусками (D4 плана 1.89). node --test src/reports.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { compare, differences } = await import(new URL('../scripts/reports.mjs', import.meta.url).href) as { compare: (a: string, b: string, base: string, expected: any[]) => any; differences: (a: unknown, b: unknown) => { path: string; kind: string }[] };
const of = (a: unknown, b: unknown) => differences(a, b).map(d => [d.path, d.kind]);

test('смысл: решение, пропавшее поле, тип и состав — отличия; новое поле, время и текст — нет', () => {
  const was = { ok: true, diagnostics: [{ code: 'routes.mismatch', message: 'а' }], result: { order: 'transition', durationMs: 5, seen: [1, 2], none: null } };
  assert.deepEqual(of(was, { ...was, result: { ...was.result, order: 'any' } }), [['report.result.order', 'value']]);
  assert.deepEqual(of(was, { ...was, result: { ...was.result, order: undefined } }), [['report.result.order', 'lost']]);
  assert.deepEqual(of(was, { ...was, result: { ...was.result, order: ['any'], none: 0 } }), [['report.result.order', 'type'], ['report.result.none', 'type']]);
  assert.deepEqual(of(was, { ...was, result: { ...was.result, seen: [2] } }), [['report.result.seen[]', 'item']]);
  assert.deepEqual(of(was, { ...was, result: { ...was.result, seen: [2, 1] } }), [['report.result.seen[0]', 'value'], ['report.result.seen[1]', 'value']]);
  assert.deepEqual(of(was, { ...was, fresh: 1, diagnostics: [{ code: 'routes.mismatch', message: 'б', line: 3 }], result: { ...was.result, durationMs: 900 } }), []);
  assert.deepEqual(of(was, { ...was, diagnostics: [{ code: 'routes.unchecked', message: 'а' }] }), [['report.diagnostics[0].code', 'value']]);
});

test('файлы: число за 2^53 на единицу другое, код выхода, отчёта нет, объяснения', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reports-'));
  try {
    const put = (side: string, name: string, text: string) => { mkdirSync(join(dir, side), { recursive: true }); writeFileSync(join(dir, side, `${name}.json`), text); writeFileSync(join(dir, side, 'inputs.txt'), 'x\n'); };
    const run = (expected: any[] = []) => compare(join(dir, 'a'), join(dir, 'b'), '1.89.4', expected), left = (r: any) => r.left.map((d: any) => [d.report, d.path, d.kind]);
    const doc = (code: number, total: string) => `{"code":${code},"report":{"total":${total}}}`;
    put('a', 'x', doc(0, '9007199254740993')); put('b', 'x', doc(0, '9007199254740992'));
    assert.deepEqual(left(run()), [['x', 'report.total', 'value']]);
    const why = { base: '1.89.4', report: 'x', path: '^report\\.total$', why: 'задача' };
    assert.deepEqual([left(run([why])), run([why]).explained.length, run([{ ...why, base: '1.88.0' }]).left.length], [[], 1, 1]);
    put('b', 'x', doc(1, '9007199254740993'));
    assert.deepEqual([left(run()), run([why]).stale.length], [[['x', 'code', 'value']], 1]);
    // у прежнего выпуска команды не было — не отличие; у нового пропала — отличие
    put('b', 'x', doc(0, '9007199254740993')); put('a', 'y', '{"code":1,"unsupported":"нет команды"}'); put('b', 'y', doc(0, '1')); put('a', 'z', doc(0, '1')); put('b', 'z', '{"code":1,"unsupported":"нет команды"}');
    assert.deepEqual([left(run()), run().missing, run().notes.length], [[['z', 'report', 'lost']], 1, 1]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

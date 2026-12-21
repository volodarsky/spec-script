// Проверяем, что инструменты находят дефекты внутри файлов с заголовком Code generated.
// Go читает подмену через overlay, TypeScript — копию. Дерево примеров остаётся неизменным.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
function run(cwd: string, cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  if (r.error) throw r.error;
  return { status: r.status, out: r.stdout + r.stderr };
}

test('качество генерации: go vet анализирует zz_*.go с пометкой Code generated', t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-vet-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const go = join(root, 'tools/lab/go');
  const file = join(go, 'domain/core/zz_meter.go');
  const src = readFileSync(file, 'utf8');
  assert.match(src, /^\/\/ Code generated .*DO NOT EDIT\./);
  const copy = join(dir, 'zz_meter.go'), overlay = join(dir, 'overlay.json');
  writeFileSync(overlay, JSON.stringify({ Replace: { [file]: copy } }));
  const vet = () => run(go, 'go', ['vet', '-overlay', overlay, './domain/core']);
  writeFileSync(copy, src);
  const clean = vet();
  assert.equal(clean.status, 0, clean.out);
  writeFileSync(copy, src + '\nfunc qualityProbe(x int) { x = x }\n');
  const bad = vet();
  assert.notEqual(bad.status, 0);
  assert.match(bad.out, /zz_meter\.go:\d+:\d+: self-assignment of x/);
});

test('качество генерации: tsc видит ошибку в SDK, линтер не отключён для всего файла', t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-tsc-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sdk = join(root, 'examples/vetclinic/web/src/api');
  const file = 'zz_labels.ts';
  const src = readFileSync(join(sdk, file), 'utf8');
  const tsc = () => run(dir, process.execPath, [join(root, 'tools/specscript/node_modules/typescript/bin/tsc'),
    '--noEmit', '--strict', '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler', '--skipLibCheck', file]);
  writeFileSync(join(dir, file), src);
  const clean = tsc();
  assert.equal(clean.status, 0, clean.out);
  writeFileSync(join(dir, file), src + '\nexport const qualityProbe: string = 42\n');
  const bad = tsc();
  assert.notEqual(bad.status, 0);
  assert.match(bad.out, /zz_labels\.ts.*TS2322/);
  for (const f of [file, 'zz_api.ts', 'zz_hooks.ts'])
    assert.doesNotMatch(readFileSync(join(sdk, f), 'utf8'), /\/\*\s*eslint-disable\s*\*\//, f);
});

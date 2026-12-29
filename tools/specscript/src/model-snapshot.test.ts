import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';

test('снимок модели: пока одна команда его пишет, другая читает его целым', async () => {
  const tools = resolve(import.meta.dirname, '..'), lab = resolve(tools, '../lab'), dir = mkdtempSync(join(tmpdir(), 'specscript-ir-')), out = join(dir, 'model.ir.json');
  try {
    const run = () => new Promise<number>(done => spawn(process.execPath, [join(tools, 'src/tsp-to-ir.ts'), 'tsp/main.tsp', out], { cwd: lab, stdio: 'ignore' }).on('close', c => done(c ?? 1)));
    assert.equal(await run(), 0);
    let live = true, reads = 0;
    const writers = Promise.all([run(), run(), run()]).finally(() => { live = false; });
    while (live) { JSON.parse(readFileSync(out, 'utf8')); reads++; await new Promise(r => setImmediate(r)); }
    assert.deepEqual(await writers, [0, 0, 0]);
    assert.ok(reads > 10);
    assert.deepEqual(readdirSync(dir), ['model.ir.json']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

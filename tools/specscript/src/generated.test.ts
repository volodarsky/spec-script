// node --test: что verify считает сгенерированным (generated.ts): всё, что генератор пишет в out/, и ничего чужого.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { changed, isGenerated } from './generated.ts';

const ROOT = join(import.meta.dirname, '../../..');

test('каждый файл out/ и zz_* обоих проектов — сгенерированный; посторонний — нет', () => {
  for (const dir of ['examples/vetclinic', 'tools/lab']) {
    const files = execFileSync('git', ['ls-files', 'out', 'go'], { cwd: join(ROOT, dir), encoding: 'utf8' }).split('\n').filter(f => f.startsWith('out/') || /(^|\/)zz_/.test(f));
    assert.ok(files.length > 20, dir);
    assert.deepEqual(files.filter(f => !isGenerated(f)), [], dir);
  }
  for (const f of ['out/.DS_Store', 'out/html/.DS_Store', 'out/notes.txt', 'out/e2e/report.json', 'go/impl/effects.go', 'go/third_party/specscript/.DS_Store']) assert.equal(isGenerated(f), false, f);
  assert.ok(isGenerated('go/third_party/specscript/specrt/journal.go'));
});

test('расхождение называет файл: изменён, появился, исчез', () => {
  const line = (c: string, f: string) => `${c.repeat(64)} ${f}\n`;
  assert.deepEqual(changed(line('a', 'out/model.md') + line('a', 'out/api.md') + line('a', 'out/README.md'), line('b', 'out/model.md') + line('a', 'out/README.md') + line('a', 'out/schema.md')),
    ['out/api.md — исчез', 'out/model.md', 'out/schema.md — появился']);
});

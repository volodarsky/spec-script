// Шаблон CI проекта (K12.2): читается, команды и флаги есть в CLI. node --test src/ci-template.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

const TOOLS = join(import.meta.dirname, '..'), read = (f: string) => readFileSync(join(TOOLS, f), 'utf8');

test('шаблон CI: задания разобраны, права только на чтение, каждая команда и флаг описаны в README', () => {
  const doc = parse(read('templates/project/ci.github.yml')), cli = read('bin/specscript.ts'), readme = read('README.md');
  assert.deepEqual(doc.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(doc.jobs), ['fast', 'full']);
  const steps = Object.values<any>(doc.jobs).flatMap(j => { assert.ok(j['timeout-minutes'] > 0); return j.steps; }), runs = steps.flatMap(s => s.run ? [s.run as string] : []);
  // имя ветки — только через окружение: подстановка выражения прямо в команду дала бы выполнить чужой текст
  assert.ok(runs.every(r => !r.includes('${{')), 'выражение внутри run');
  assert.ok(steps.filter(s => s.uses).every(s => /^actions\/[\w-]+@v\d+$/.test(s.uses)));
  const used = runs.flatMap(r => [...r.matchAll(/npx specscript ([a-z-]+)([^|>&\n]*)/g)]);
  assert.ok(used.length >= 9);
  for (const [text, cmd, rest] of used) {
    assert.ok(cli.includes(`case '${cmd}'`), `${text}: нет команды`);
    const lines = readme.split('\n').filter(l => l.includes(`specscript ${cmd}`)).join('\n');
    for (const [flag] of rest.matchAll(/--[a-z-]+/g)) assert.ok(lines.includes(flag), `${text}: ${flag} не описан в README`);
  }
  const page = read('docs/ci.md');
  for (const [, cmd] of used) assert.ok(page.includes(cmd), `docs/ci.md не называет ${cmd}`);
  for (const [, link] of page.matchAll(/\]\(([\w./-]+\.md)/g)) assert.ok(existsSync(join(TOOLS, 'docs', link)), link);
});

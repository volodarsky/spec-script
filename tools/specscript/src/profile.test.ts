import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectOf } from './rel.ts';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const prof = (p: Record<string, unknown>) => ({ project: { name: 'demo', module: 'demo/service', ...p } }) as any;

test('project.app: по умолчанию go/app генерируется, false — у проекта своя точка запуска', () => {
  assert.equal(projectOf(prof({})).app, true);
  assert.equal(projectOf(prof({ app: true })).app, true);
  assert.equal(projectOf(prof({ app: false })).app, false);
});

test('project.app: не boolean — ошибка профиля', () => {
  assert.throws(() => projectOf(prof({ app: 'нет' })), /project\.app/);
});

test('карта контекстов в документации совпадает с действующей в ветклинике', () => {
  const tools = join(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (path: string) => parseYaml(readFileSync(path, 'utf8')).contexts;
  const doc = read(join(tools, 'docs', 'contexts.vetclinic.yaml'));
  assert.ok(doc && Object.keys(doc).length === 4);
  assert.deepEqual(read(join(tools, '..', '..', 'examples', 'vetclinic', 'profile.yaml')), doc);
});

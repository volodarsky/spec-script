// node --test: скиллы для OpenCode — из тех же файлов, что у Claude Code, без следов Claude Code.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSkills, parseSkill, FOR_OPENCODE, ROOT } from './skills.ts';

test('скиллы: id, путь к плагину подставлен', () => {
  const skills = loadSkills();
  assert.deepEqual(skills.map(s => s.id), ['specscript-change', 'specscript-new']);
  const fresh = skills.find(s => s.id === 'specscript-new')!;
  assert.ok(fresh.content.includes(`node ${ROOT}/bin/specscript.ts init`));
  assert.ok(fresh.content.includes(`${ROOT}/package.json`));
  for (const s of skills) assert.doesNotMatch(s.content, /\{\{|\$\{/, s.id);
});

test('каждая точная поправка находит свой текст', () => {
  const used = new Set<string>();
  loadSkills(ROOT, used);
  for (const [from] of FOR_OPENCODE) if (typeof from === 'string') assert.ok(used.has(from), `поправка не сработала — текст скилла изменился: «${from}»`);
});

test('ссылки на скиллы — по их id', () => {
  const ids = new Set(loadSkills().map(s => s.id));
  for (const s of loadSkills())
    for (const [, id] of s.content.matchAll(/(specscript[-:][a-z]+)/g)) assert.ok(ids.has(id), `${s.id}: ${id}`);
});

test('нет следов Claude Code', () => {
  for (const s of loadSkills()) {
    const lines = [s.description, ...s.content.split('\n')].filter(l => /claude/i.test(l));
    assert.deepEqual(lines, [], s.id);
  }
});

test('правила нового проекта называют скиллы обоих агентов', () => {
  const t = readFileSync(join(ROOT, 'templates/project/AGENTS.md.tmpl'), 'utf8');
  for (const id of ['specscript:new', 'specscript:change', 'specscript-new', 'specscript-change']) assert.ok(t.includes(id), id);
});

test('frontmatter', () => {
  assert.deepEqual(parseSkill('---\nname: x\ndescription: "Что-то: с двоеточием"\n---\n\n# Тело\n'),
    { name: 'x', description: 'Что-то: с двоеточием', body: '# Тело\n' });
  assert.throws(() => parseSkill('# без frontmatter'));
});

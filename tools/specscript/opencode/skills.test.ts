// node --test: скиллы для OpenCode — из тех же файлов, что у Claude Code, без следов Claude Code.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LOADED } from '../src/doctor-opencode.ts';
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

// Скиллы ведут агента по CLI: команда или флаг, которых нет, ломают работу молча.
test('команды из скиллов есть в CLI, флаги описаны в README', () => {
  const bin = readFileSync(join(ROOT, 'bin', 'specscript.ts'), 'utf8');
  const commands = new Set([...bin.matchAll(/case '([a-z-]+)':/g)].map(m => m[1]));
  const init = readFileSync(join(ROOT, 'src', 'init.ts'), 'utf8');
  const scripts = Object.fromEntries([...init.matchAll(/(\w+): 'specscript (\w+)'/g)].map(m => [m[1], m[2]]));
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  let checked = 0;
  for (const s of loadSkills()) {
    for (const [, span] of s.content.matchAll(/`([^`]+)`/g)) {
      const call = /^(?:npx specscript (\w[\w-]*)|npm run (?:--silent )?(\w+))(.*)$/.exec(span);
      const flags = (call ? call[3] : span).match(/(?<![\w-])--[a-z][\w-]*/g) ?? [];
      if (call) {
        const command = call[1] ?? scripts[call[2]];
        assert.ok(command && commands.has(command), `${s.id}: нет команды CLI — ${span}`);
        checked++;
      }
      for (const flag of flags.filter(f => f !== '--silent'))
        assert.ok(readme.includes(flag), `${s.id}: флаг ${flag} не описан в README — ${span}`);
    }
  }
  assert.ok(checked > 10, `проверено вызовов: ${checked}`);
});

test('номер версии — загруженного кода: повторный setup после смены package.json называет прежний', async t => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'opencode-plugin-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const f of ['opencode', 'src', 'skills', 'package.json']) cpSync(join(ROOT, f), join(dir, f), { recursive: true });
  const number = (version: string) => writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')), version }));
  number('1.0.0');
  const plugin = (await import(pathToFileURL(join(dir, 'opencode/plugin.ts')).href)).default;
  const loaded = () => {
    const input = { env: {} as Record<string, string> };
    plugin.setup({ shell: { hook: (_: string, f: (x: typeof input) => void) => f(input) }, skill: { transform() {} }, command: { transform() {} } });
    return input.env[LOADED];
  };
  assert.equal(loaded(), '1.0.0');
  number('2.0.0');
  assert.equal(loaded(), '1.0.0');
});

// Скиллы для OpenCode — те же файлы, что у плагина Claude Code (skills/<имя>/SKILL.md), с поправками при загрузке:
// путь к плагину вместо ${CLAUDE_PLUGIN_ROOT}, имена specscript-new / specscript-change вместо specscript:new / specscript:change.
// Тексты пишутся один раз; поправка, которая перестала находить свой текст, — ошибка (тест), а не тихое расхождение.
// Без зависимостей во время работы: файл загружает OpenCode, а тесты — node.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Каталог плагина — он же инструменты SpecScript (bin/, tsp/, README.md, package.json). */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

                        
                                                                                         
             
                      
               
                  
 

/** Поправки текста для OpenCode: [что, на что]. Строка — точное совпадение (должно найтись), RegExp — все вхождения. */
export const FOR_OPENCODE                              = [
  ['`AGENTS.md` — правила проекта (и `CLAUDE.md` со ссылкой на него)', '`AGENTS.md` — правила проекта'],
  [/\$\{CLAUDE_PLUGIN_ROOT\}/g, '{{root}}'],
  [/\bspecscript:(new|change)\b/g, 'specscript-$1'],
];

/** Frontmatter SKILL.md: name и description — однострочные. */
export function parseSkill(text        )                                                      {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error('нет frontmatter');
  const field = (k        ) => new RegExp(`^${k}:[ \\t]*(.*)$`, 'm').exec(m[1])?.[1].trim().replace(/^(["'])(.*)\1$/, '$2') ?? '';
  const name = field('name'), description = field('description');
  if (!name || !description) throw new Error('в frontmatter нужны name и description');
  return { name, description, body: m[2].replace(/^\n+/, '') };
}

/** Текст скилла Claude Code -> для OpenCode; used — какие строковые поправки сработали. */
export function forOpenCode(text        , root        , used = new Set        ())         {
  for (const [from, to] of FOR_OPENCODE) {
    if (typeof from === 'string') { if (text.includes(from)) used.add(from); text = text.replaceAll(from, to); }
    else text = text.replace(from, to);
  }
  return text.replaceAll('{{root}}', root);
}

export function loadSkills(root = ROOT, used = new Set        ())          {
  const dir = join(root, 'skills');
  return readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(dir, d.name, 'SKILL.md')))
    .map(d => d.name).sort()
    .map(name => {
      const path = join(dir, name, 'SKILL.md');
      let skill;
      try { skill = parseSkill(readFileSync(path, 'utf8')); } catch (e) { throw new Error(`${path}: ${(e         ).message}`); }
      if (skill.name !== name) throw new Error(`${path}: name «${skill.name}» не совпадает с каталогом «${name}»`);
      return { id: `specscript-${name}`, description: forOpenCode(skill.description, root, used), path, content: forOpenCode(skill.body, root, used) };
    });
}

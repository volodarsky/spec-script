// Плагин OpenCode в specscript doctor. Подключённая версия — из настроек OpenCode (тег в адресе или package.json папки); загруженную сообщает сам
// плагин: он добавляет её в окружение команд, которые запускает агент (opencode/plugin.ts). Настройки только читаются.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
                                        
import { sourceOf } from './package-spec.js';

/** Переменная окружения с версией загруженного плагина. */
export const LOADED = 'SPECSCRIPT_OPENCODE_PLUGIN';
const PKG = '@specdev/specscript', VERSION = /^\d+\.\d+\.\d+$/;
const read = (path        ) => { try { return readFileSync(path, 'utf8'); } catch { return undefined; } };

/** JSON с примечаниями и запятой перед закрывающей скобкой; то же внутри строк — просто текст. */
export function jsonc(text        )      {
  const string = String.raw`"(?:\\.|[^"\\])*"`, keep = (m        ) => m[0] === '"' ? m : '';
  return JSON.parse(text.replace(new RegExp(String.raw`${string}|\/\/[^\n]*|\/\*[\s\S]*?\*\/`, 'g'), keep).replace(new RegExp(String.raw`${string}|,(?=\s*[}\]])`, 'g'), keep));
}

                                                                   // at — вид источника: сам адрес может нести токен

/** Что подключено записью plugins: наш пакет (версия известна или нет) или чужой плагин — undefined. */
function ours(target         , dir        )                     {
  if (typeof target !== 'string') return undefined;
  const tag = /#npm-v(\d+\.\d+\.\d+)$/.exec(target)?.[1];
  if (/^(github:|git\+|https?:|git@)/.test(target)) return /[/:]spec-script(\.git)?([?#]|$)/.test(target) ? { version: tag, at: sourceOf(target) } : undefined;
  if (target === PKG || target.startsWith(`${PKG}@`)) return { version: VERSION.exec(target.slice(PKG.length + 1))?.[0], at: sourceOf(target) };
  let path        ;
  try { path = target.startsWith('file:') ? fileURLToPath(target) : resolve(dir, target.replace(/^~(?=\/)/, homedir())); } catch { return undefined; }
  try { const p = JSON.parse(read(join(path, 'package.json')) ?? '{}'); return p.name === PKG ? { version: p.version, at: sourceOf(target) } : undefined; } catch { return undefined; }
}

// Все подключения в том порядке, в каком их загружает OpenCode: из двух работает первое (2.7.0, проверено на живой программе).
function connected(dirs          )                                                        {
  let seen = false, broken                    ;
  const targets           = [];
  for (const dir of dirs) for (const name of ['opencode.jsonc', 'opencode.json']) {
    const path = join(dir, name);
    if (!existsSync(path)) continue;
    seen = true;
    let config     ;
    try { config = jsonc(read(path) ?? ''); } catch { broken ??= path; continue; }
    const list = [config?.plugins, config?.plugin].flatMap(x => Array.isArray(x) ? x : []);
    // запись — адрес, пара [адрес, настройки] или объект с адресом
    for (const x of list) { const t = ours(Array.isArray(x) ? x[0] : typeof x === 'object' ? x?.package ?? x?.target : x, dir); if (t) targets.push({ ...t, config: path }); }
  }
  return { seen, broken, targets };
}

export const configDirs = (env = process.env) => [join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode'), resolve('.'), resolve('.opencode')];

export function opencode(running        , dirs = configDirs(), loaded = process.env[LOADED])         {
  const base = { id: 'plugin-opencode', title: 'Плагин OpenCode: подключён' }, now = { id: 'plugin-opencode-loaded', title: 'Плагин OpenCode: загружен' };
  const { seen, broken, targets } = connected(dirs), target = targets[0], live = VERSION.test(loaded ?? '') ? loaded : undefined;
  const fix = 'обновите плагин specscript (в OpenCode — /specscript-version) и выполните /reload';
  const against = (item             , version        )       => version === running ? { ...item, status: 'ok', found: version }
    : { ...item, status: 'problem', found: `${version}, а инструменты проекта ${running}`, fix };
  if (!target) {
    if (live) return [against(now, live)];
    return [broken ? { ...base, status: 'unknown', found: `настройки не читаются: ${broken}` } : { ...base, status: 'none', found: seen ? 'не подключён' : 'OpenCode не настроен' }];
  }
  // другое подключение с другой версией не загрузится никогда, и /reload тут не поможет
  const other = targets.find(t => t.version !== target.version);
  if (other) return [{ ...base, status: 'problem', found: `дважды: ${target.version ?? 'без номера'} (${target.config}) и ${other.version ?? 'без номера'} (${other.config}) — OpenCode загружает первую`,
    fix: 'оставьте одно подключение и выполните /reload' }, ...(live ? [against(now, live)] : [])];
  if (!target.version) return [live ? against(now, live) : { ...base, status: 'unknown', found: `${target.at} — без номера версии; его знает только сам OpenCode` }];
  return [against(base, target.version), !live ? { ...now, status: 'unknown', found: 'команда запущена не из OpenCode, или его плагин свою версию не сообщил' }
    : live === target.version ? { ...now, status: 'ok', found: live } : { ...now, status: 'problem', found: `${live}, а подключён ${target.version}`, fix: 'выполните /reload в OpenCode' }];
}

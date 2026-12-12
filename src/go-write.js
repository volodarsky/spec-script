// Запись сгенерированных файлов Go — одна для всех генераторов: импорты, шапка, gofmt.
//   Явный блок import — лишние из него убираются (Go их не допускает); к нему добавляются пакеты из known по употреблению
//   «псевдоним.» (комментарии не в счёт: «пакета domain.» — не импорт).
// Стандартная библиотека — первой группой, остальное — второй.

import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { goCode } from './go-code.js';

const BLOCK = /^import \(\n([\s\S]*?)\n\)\n*/m;
const aliasOf = (line        )                               => {
  const m = /^\t(?:([\w.]+) )?"([^"]+)"$/.exec(line);
  if (!m) return;
  return [m[1] ?? m[2].split('/').filter(x => !/^v\d+$/.test(x)).pop() , line];
};
// стандартная библиотека: первый сегмент пути без точки и не свой модуль (у модуля проекта точки может и не быть: kno/cases)
const pathOf = (line        ) => /"([^"]+)"/.exec(line)?.[1] ?? '';
const isStd = (line        , own          ) => { const p = pathOf(line); return !p.split('/')[0].includes('.') && !own.some(o => p === o || p.startsWith(o + '/')); };

export function goImports(body        , known                         = {}, own           = [])         {
  const code = goCode(body.replace(BLOCK, ''));
  const used = (alias        ) => alias === '_' || alias === '.' || new RegExp(`(?<![\\w.])${alias.replace('.', '\\.')}\\.`).test(code);
  const m = BLOCK.exec(body);
  // явный блок — без лишних; к нему — известные по употреблению
  const lines = [...(m ? m[1].split('\n').filter(l => l.trim()).filter(l => { const a = aliasOf(l); return !a || used(a[0]); }) : []),
    ...Object.entries(known).filter(([a]) => used(a)).map(([, p]) => `\t"${p}"`), ...(/^\/\/go:embed /m.test(body) ? ['\t_ "embed"'] : [])];
  const head = body.replace(BLOCK, '');
  if (!lines.length) return head;
  const std = [...new Set(lines.filter(l => isStd(l, own)))].sort(), other = [...new Set(lines.filter(l => !isStd(l, own)))].sort();
  const block = [...std, ...(std.length && other.length ? [''] : []), ...other].join('\n');
  return head.replace(/^(package \w+\n\n)/m, `$1import (\n${block}\n)\n\n`);   // m: перед package может быть комментарий пакета
}

// files: путь -> текст (без шапки); пишет с шапкой и импортами, затем gofmt (и над extra — шаблонами)
export function writeGo(files                        , header        , o                                                                       = {})           {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
    writeFileSync(path, header + goImports(body, o.known, o.own));
  }
  const all = [...Object.keys(files), ...(o.extra ?? [])];
  if (all.length) execFileSync('gofmt', ['-w', ...all]);
  return all;
}

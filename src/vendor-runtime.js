// Рантайм Go в проекте: specscript vendor-runtime
//
// Копия общего Go-кода инструментов (specrt, pgrt, kafkart, authrt, filert, callrt, s3rt) — в <goDir>/third_party/specscript; go.mod проекта
// ссылается на неё (replace specdev/specscript => ./third_party/specscript). Тогда сборка сервиса (образ, CI) — только Go:
// без npm ci, node_modules и доступа к GitHub. Копия — той же версии, что инструменты: npm run gen обновляет её сама
// (шаг генерации с --refresh), руками её не правят. Вернуть ссылку на node_modules — specscript vendor-runtime --off.

import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { goPath, RUNTIME } from './rel.js';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(TOOLS, 'runtime');
const REL = 'third_party/specscript';
const MARK = 'VERSION';   // версия инструментов в копии; по ней же копия узнаётся (чужую папку не трогаем)

const version = () => JSON.parse(readFileSync(join(TOOLS, 'package.json'), 'utf8')).version          ;
// строка replace — до конца строки: перевод строки в захват не попадает (иначе конец файла теряется), пробелы по краям — попадают
const replaceRe = new RegExp(`^replace[ \\t]+${RUNTIME.replace(/[./]/g, '\\$&')}[ \\t]+=>[ \\t]+(\\S+)[ \\t]*$`, 'm');

// хранилище S3 — отдельный модуль внутри рантайма: строка replace есть только у проекта, который его подключил; путь — следом за рантаймом
const s3Re = new RegExp(`^replace[ \\t]+${RUNTIME.replace(/[./]/g, '\\$&')}/s3rt[ \\t]+=>[ \\t]+(\\S+)[ \\t]*$`, 'm');

// путь из строки replace; нет строки — undefined
export const replaceTarget = (text        ) => replaceRe.exec(text)?.[1];

// замена пути в строке replace: остальной файл — как был, в том числе перевод строки в конце (или его отсутствие)
export const withReplace = (text        , target        ) => text.replace(replaceRe, `replace ${RUNTIME} => ${target}`)
  .replace(s3Re, `replace ${RUNTIME}/s3rt => ${target}/s3rt`);

// файлы рантайма без тестов: в копии — только то, что собирается в сервис
function files(dir        )           {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'testdata' ? [] : files(p);
    return e.name.endsWith('_test.go') ? [] : [p];
  });
}

export function vendor(goDir        )         {
  const dst = join(goDir, REL);
  if (existsSync(dst) && !existsSync(join(dst, MARK))) throw new Error(`${dst} — не копия рантайма (нет ${MARK}): уберите её или переименуйте`);
  rmSync(dst, { recursive: true, force: true });
  for (const f of files(SRC)) {
    const to = join(dst, relative(SRC, f));
    mkdirSync(dirname(to), { recursive: true });
    cpSync(f, to);
  }
  writeFileSync(join(dst, MARK), `${version()}\n`);
  writeFileSync(join(dst, 'README.md'), `# Рантайм SpecScript ${version()}\n\nКопия общего Go-кода инструментов (specscript vendor-runtime). Не править: npm run gen обновляет её вместе с версией инструментов.\n`);
  return dst;
}

const vendored = (goDir        ) => {
  const mod = join(goDir, 'go.mod');
  return existsSync(mod) && replaceTarget(readFileSync(mod, 'utf8')) === `./${REL}`;
};

// Копия рантайма в проекте — та же, что у инструментов: состав файлов (без тестов) и VERSION. Возвращает расхождения.
export function copyProblems(goDir        )           {
  const dst = join(goDir, REL);
  if (!existsSync(dst)) return [];
  const want = files(SRC).map(f => relative(SRC, f)).sort();
  const got = files(dst).map(f => relative(dst, f)).sort();
  const out           = [];
  const miss = want.filter(f => !got.includes(f)), extra = got.filter(f => !want.includes(f) && !['README.md', MARK].includes(f));
  if (miss.length) out.push(`нет файлов: ${miss.join(', ')}`);
  if (extra.length) out.push(`лишние файлы: ${extra.join(', ')}`);
  const v = existsSync(join(dst, MARK)) ? readFileSync(join(dst, MARK), 'utf8').trim() : '';
  if (v !== version()) out.push(`VERSION: ${v || 'нет'} (у инструментов ${version()})`);
  return out;
}

/** Файлы копии, которые правили: содержимое — не как у инструментов. */
export function copyDiffers(goDir        )           {
  const dst = join(goDir, REL);
  const bad = files(SRC).map(f => relative(SRC, f)).filter(f => existsSync(join(dst, f)) && !readFileSync(join(dst, f)).equals(readFileSync(join(SRC, f))));
  return bad.length ? [`другое содержимое: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? ` и ещё ${bad.length - 3}` : ''}`] : [];
}

if (import.meta.main) {
  const args = process.argv.slice(2), goDir = goPath();
  const mod = join(goDir, 'go.mod');
  if (args[0] === '--refresh') {
    // шаг генерации: копия есть — та же версия и те же файлы, что у инструментов
    if (vendored(goDir)) vendor(goDir);
    process.exit(0);
  }
  if (args[0] === '--check') {
    // проверка проекта: копия рантайма не разошлась с инструментами (состав файлов и VERSION); копии нет — нечего проверять
    const bad = copyProblems(goDir);
    if (bad.length) { console.log(`✖ ${join(goDir, REL)}: копия рантайма расходится с инструментами — обновите: specscript vendor-runtime\n${bad.map(x => '  ' + x).join('\n')}`); process.exit(1); }
    console.log(existsSync(join(goDir, REL)) ? `копия рантайма совпадает с инструментами (${version()})` : 'копии рантайма нет — не нужна');
    process.exit(0);
  }
  if (!existsSync(mod)) { console.log(`✖ нет ${mod}`); process.exit(1); }
  const text = readFileSync(mod, 'utf8');
  if (replaceTarget(text) === undefined) { console.log(`✖ ${mod}: нет строки replace ${RUNTIME} => …`); process.exit(1); }
  if (args[0] === '--off') {
    // обратно: ссылка на пакет инструментов в node_modules
    const back = relative(goDir, join('node_modules', '@specdev', 'specscript', 'runtime'));
    writeFileSync(mod, withReplace(text, back));
    rmSync(join(goDir, REL), { recursive: true, force: true });
    console.log(`go.mod: replace ${RUNTIME} => ${back}; ${join(goDir, REL)} удалена`);
    process.exit(0);
  }
  try { vendor(goDir); } catch (e     ) { console.log(`✖ ${e.message}`); process.exit(1); }
  writeFileSync(mod, withReplace(text, `./${REL}`));
  console.log(`Записано: ${join(goDir, REL)} (рантайм ${version()}); go.mod: replace ${RUNTIME} => ./${REL}\n` +
    `Сборка сервиса — без node_modules: cd ${goDir} && go build ./...; копию коммитят, npm run gen её обновляет`);
}

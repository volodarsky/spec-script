// Копия проекта для пробного обновления (upgrade.ts): что копировать и как, чтобы запись в копии не доходила до исходных файлов.
// Обычные файлы — содержимым; ссылка создаётся заново, на ту же цель внутри копии. Куда её перенести нельзя (цель вне репозитория, не попала в копию,
// не существует) — отказ до установки и генерации: иначе генератор писал бы через неё в исходный проект.
import { spawnSync } from 'node:child_process';
import { constants, cpSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, symlinkSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Файлы для копии: известные git и новые неигнорируемые; каталог в этом списке — вложенный репозиторий или сабмодуль. Не git — все, кроме node_modules. */
export function sources(root        )           {
  const r = spawnSync('git', ['ls-files', '-zco', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });
  const own = r.status === 0 && spawnSync('git', ['rev-parse', '--show-prefix'], { cwd: root, encoding: 'utf8' }).stdout?.trim() === '';
  const names = own ? [...new Set(r.stdout.split('\0').filter(Boolean))] : readdirSync(root).filter(x => x !== '.git' && x !== 'node_modules');
  return names.flatMap(f => {
    const path = f.replace(/\/$/, ''), st = lstatSync(join(root, path), { throwIfNoEntry: false });
    return !st ? [] : st.isDirectory() ? sources(join(root, path)).map(x => join(path, x)) : [path];   // удалённый, но не закоммиченный — пропускается
  }).sort();
}
/** Корень того, что копируется: репозиторий целиком (проект может ссылаться на соседние каталоги), вне git — сам проект. */
export function sourceRoot(project        )         {
  let at = project;
  for (;;) {   // проект в сабмодуле — вместе с внешним репозиторием
    const r = spawnSync('git', ['rev-parse', '--show-superproject-working-tree', '--show-toplevel'], { cwd: at, encoding: 'utf8' });
    const [top, inner] = r.status === 0 ? r.stdout.trim().split('\n') : [];
    if (!top) return at;
    at = realpathSync(top);
    if (!inner) return at;
  }
}

/** path — root или внутри него; оба — настоящие пути. */
export const within = (root        , path        ) => { const r = relative(root, path); return r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r); };

/** Настоящий путь того, чего ещё может не быть: ближайший существующий каталог без ссылок и остаток. */
export function physical(path        )         {
  const st = lstatSync(path, { throwIfNoEntry: false });
  return st ? realpathSync(path) : dirname(path) === path ? path : join(physical(dirname(path)), basename(path));
}

                                    // ссылка → её цель, обе — от корня
/** Ссылки проекта и их цели внутри копии; чего перенести нельзя — все сразу одной ошибкой. */
function linksOf(root        , files          )        {
  const kept = new Set(files), out        = new Map(), bad           = [];
  for (const f of files) for (let d = dirname(f); d !== '.' && !kept.has(d); d = dirname(d)) kept.add(d);
  for (const f of files) {
    const st = lstatSync(join(root, f));
    if (st.isFile()) continue;
    if (!st.isSymbolicLink()) { bad.push(`${f} — не файл, не каталог и не ссылка`); continue; }
    const text = readlinkSync(join(root, f)), no = (why        ) => { bad.push(`${f} → ${text}: ${why}`); };
    let end        , next        ;
    try {
      end = realpathSync(join(root, f));
      const to = resolve(dirname(join(root, f)), text);
      next = to === root ? root : join(realpathSync(dirname(to)), basename(to));   // следующее звено цепочки: оно само может быть ссылкой
    } catch (e) { no((e                         ).code === 'ELOOP' ? 'ссылки замкнуты в круг' : 'цели нет'); continue; }
    const at = relative(root, next);
    if (!within(root, end) || !within(root, next)) no('цель вне репозитория проекта');
    else if (at !== '' && !kept.has(at) || relative(root, end) !== '' && !kept.has(relative(root, end))) no('цель в копию не попадает: git её игнорирует');
    else out.set(f, at);
  }
  if (bad.length) throw new Error(`копию сделать нельзя, запись через ссылку попала бы не в неё:\n${bad.map(x => '  ' + x).join('\n')}\nУберите ссылку или замените её файлом на время пробы.`);
  return out;
}

export function copySources(from        , to        )         {
  const files = sources(from), links = linksOf(from, files);
  for (const f of files) {
    mkdirSync(dirname(join(to, f)), { recursive: true });
    if (!links.has(f)) cpSync(join(from, f), join(to, f), { mode: constants.COPYFILE_FICLONE });
  }
  for (const [f, target] of links) symlinkSync(relative(dirname(f), target) || '.', join(to, f));
  const base = realpathSync(to);
  for (const f of links.keys()) {
    const now = relative(base, realpathSync(join(to, f))), was = relative(from, realpathSync(join(from, f)));
    if (now !== was) throw new Error(`ссылка ${f} в копии ведёт в ${now}, а должна в ${was}`);
  }
  return files.length;
}

/** node_modules проекта в копии — для проверки прежней версией: свой каталог со ссылками на пакеты. Скрытое (.cache, .vite), кроме .bin, не связывается:
 *  туда пишут инструменты, и писать они будут в копию. */
export function linkModules(modules        , to        )       {
  mkdirSync(to);
  for (const x of readdirSync(modules)) if (!x.startsWith('.') || x === '.bin') symlinkSync(join(modules, x), join(to, x));
}

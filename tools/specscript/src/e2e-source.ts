// Откуда взяты сценарии прогона e2e: набор проекта (spec/) или внешние файлы (--scenarios). По отчёту их находит --replay.
// В отчёт пишутся имя, размер и отпечаток, а не содержимое и не путь на машине автора; переносимая копия — только с
// --keep-scenarios. Путь из чужого отчёта сам не открывается: файл указывает человек, а отпечаток подтверждает, что он тот же.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export type SourceFile = { name: string; hash: string; size: number; copy?: string };   // copy — рядом с отчётом
export type Source = { kind: 'project' } | { kind: 'files'; files: SourceFile[] };

const print = (path: string) => { const b = readFileSync(path); return { hash: createHash('sha256').update(b).digest('hex'), size: b.length }; };
// внутри проекта — путь от него, снаружи — только имя файла
const nameOf = (path: string) => { const p = relative('.', resolve(path)); return isAbsolute(p) || p.split(sep)[0] === '..' ? basename(path) : p.split(sep).join('/'); };
const copyName = (i: number, name: string) => `scenarios/${String(i + 1).padStart(2, '0')}-${basename(name).replace(/[^\p{L}\p{N}._-]+/gu, '-')}`;
const COPY = /^scenarios\/\d{2,}-[\p{L}\p{N}._-]+$/u;

export function sourceOf(paths: string[] | undefined): Source {
  if (!paths?.length) return { kind: 'project' };
  const names = paths.map(nameOf);   // файлы с одним именем из разных каталогов различает номер
  return { kind: 'files', files: paths.map((p, i) => ({ name: names.indexOf(names[i]) === i ? names[i] : `${names[i]}~${i + 1}`, ...print(p) })) };
}
/** Отпечаток набора внешних файлов: порядок, имена и содержимое; от каталога, где файл лежал, не зависит. */
export const sourceHash = (files: SourceFile[]) => createHash('sha256').update(JSON.stringify(files.map(f => [f.name, f.size, f.hash]))).digest('hex');

export function keepCopies(source: Source, paths: string[], dir: string): Source {
  if (source.kind !== 'files') return source;
  mkdirSync(join(dir, 'scenarios'), { recursive: true });
  return { kind: 'files', files: source.files.map((f, i) => { const copy = copyName(i, f.name); copyFileSync(paths[i], join(dir, copy)); return { ...f, copy }; }) };
}

export function sourceProblem(x: any): string | undefined {
  if (x === undefined || x?.kind === 'project') return;
  const ok = x?.kind === 'files' && Array.isArray(x.files) && x.files.length > 0
    && x.files.every((f: any) => typeof f?.name === 'string' && /^[0-9a-f]{64}$/.test(f.hash) && Number.isSafeInteger(f.size) && (f.copy === undefined || typeof f.copy === 'string' && COPY.test(f.copy)));
  return ok ? undefined : 'run.source: откуда взяты сценарии, записано неверно';
}

/** Файлы для повтора в порядке исходного прогона. given — что указал человек; report — файл отчёта. */
export function bindSource(source: Source | undefined, given: string[] | undefined, report: string): { paths?: string[] } | { problem: string } {
  if (!source) return given ? { problem: 'в отчёте не записано, откуда взяты сценарии (он снят до 1.50): сверить указанный файл не с чем. Повторите прогон без --replay' } : {};
  if (source.kind === 'project') return given ? { problem: 'прогон шёл на сценариях проекта: --scenarios для повтора не нужен' } : {};
  const read = (p: string) => { try { return print(p); } catch { return undefined; } }, again = source.files.map(f => `--scenarios <${basename(f.name)}>`).join(' ');
  if (!given) {
    const paths = source.files.map(f => f.copy && join(dirname(report), f.copy)), found = paths.map(p => p && read(p));
    const changed = source.files.findIndex((f, i) => found[i] && found[i].hash !== f.hash);
    if (changed >= 0) return { problem: `копия сценариев рядом с отчётом изменилась: ${source.files[changed].copy}` };
    if (found.every(Boolean)) return { paths: paths as string[] };
    return { problem: `прогон шёл на внешних файлах (${source.files.map(f => f.name).join(', ')}) — укажите их: --replay ${dirname(report)} ${again}. Чтобы отчёт переносился вместе со сценариями, снимайте его с --keep-scenarios` };
  }
  // сопоставляем по содержимому: файл могли перенести или переименовать, а имена — совпадать
  const files = given.map(path => ({ path, print: read(path), used: false })), gone = files.find(f => !f.print);
  if (gone) return { problem: `нет файла ${gone.path}` };
  const paths: string[] = [], lost: string[] = [];
  for (const f of source.files) {
    const x = files.find(y => !y.used && y.print!.hash === f.hash);
    if (x) { x.used = true; paths.push(x.path); } else lost.push(f.name);
  }
  const extra = files.filter(f => !f.used).map(f => f.path);
  if (lost.length) return { problem: extra.length ? `содержимое изменилось с тех пор: ${extra.join(', ')} — не ${lost.join(', ')} из отчёта. Нужен прежний файл или новый прогон без --replay` : `не указаны файлы исходного прогона: ${lost.join(', ')}` };
  return extra.length ? { problem: `в исходном прогоне не было: ${extra.join(', ')}` } : { paths };
}

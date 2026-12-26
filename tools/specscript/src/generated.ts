// Файлы, которые пишет генератор, с отпечатками — сверка повторной генерации в verify (scripts/verify.sh). В out/ человек и другие
// программы кладут и своё (.DS_Store, заметки): оно к детерминизму не относится. В каталогах Go и клиента сгенерированное — zz_*.
// Запуск: node src/generated.ts <каталог или файл>… | node src/generated.ts --git <каталог или файл>… | node src/generated.ts --diff <прежний вывод> <новый>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';

// новый файл в out/ — и сюда: иначе упадёт generated.test.ts
const OUT = /^out\/(README\.md|api\.md|model\.md|processes\.md|scenarios\.md|schema\.md|model\.ir\.json|model\.rel\.json|html\/[^/]+\.html)$/;
export const isGenerated = (f: string) => !/\/\.[^/]*$/.test(f) && (OUT.test(f) || /(^|\/)zz_[^/]*$/.test(f) || /\/third_party\/specscript\//.test(f));

export function generatedFiles(roots: string[]): string[] {
  const walk = (p: string): string[] => (!existsSync(p) ? [] : statSync(p).isDirectory() ? readdirSync(p).flatMap(e => walk(`${p}/${e}`)) : [p]);
  return [...new Set(roots.flatMap(walk))].filter(isGenerated).sort();
}
const hashes = (roots: string[]) => generatedFiles(roots).map(f => `${createHash('sha256').update(readFileSync(f)).digest('hex')} ${f}`);

/** Что изменилось между двумя снимками: изменён, появился, исчез. */
export function changed(before: string, after: string): string[] {
  const read = (s: string) => new Map(s.split('\n').filter(Boolean).map(l => [l.slice(65), l.slice(0, 64)] as const)), a = read(before), b = read(after);
  return [...new Set([...a.keys(), ...b.keys()])].sort().filter(f => a.get(f) !== b.get(f)).map(f => `${f}${!a.has(f) ? ' — появился' : !b.has(f) ? ' — исчез' : ''}`);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === '--diff') {
    const list = changed(readFileSync(args[1], 'utf8'), readFileSync(args[2], 'utf8'));
    if (list.length) { console.log(`✖ повторная генерация дала другой результат, файлов: ${list.length}\n${list.slice(0, 20).map(f => `  ${f}`).join('\n')}${list.length > 20 ? `\n  и ещё ${list.length - 20}` : ''}`); process.exitCode = 1; }
    else console.log('regen-diff = ∅');
  } else if (args[0] === '--git') {
    // отличия от git — только у сгенерированных файлов. -z: имена без кавычек, у переименованного прежнее имя — отдельной записью
    const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }), prefix = git('rev-parse', '--show-prefix').trim();
    const list = git('status', '--porcelain', '-z', '--untracked-files=all', '--', ...args.slice(1)).split('\0').filter(Boolean);
    for (let i = 0; i < list.length; i++) {
      const state = list[i].slice(0, 2), names = [list[i].slice(3), ...(/[RC]/.test(state) ? [list[++i]] : [])].map(f => (f.startsWith(prefix) ? f.slice(prefix.length) : f));
      if (names.some(isGenerated)) console.log(`${state} ${names.join(' <- ')}`);
    }
  } else console.log(hashes(args).join('\n'));
}

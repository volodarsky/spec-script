// Что в проекте записали сами инструменты: отчёт прогона, матрица, сводка diff, книга с отметками. От прогона такие файлы
// появляются, но кандидата не меняют. Распознаётся каждый файл — по имени и содержимому, а не каталог: исходник рядом
// с отчётом остаётся исходником. Общее для отпечатка кода (e2e-candidate.ts) и выбора по изменениям (e2e-changes.ts).
import { existsSync, readFileSync } from 'node:fs';

export const BOOK_MARK = '<meta name="generator" content="specscript render --matrix">';
const isObject = (x         )                           => !!x && typeof x === 'object' && !Array.isArray(x);
const KNOWN                                                      = {
  'e2e.json': x => typeof x.schemaVersion === 'number' && isObject(x.run) && isObject(x.layers) && Array.isArray(x.scenarios),
  'matrix.json': x => typeof x.schemaVersion === 'number' && isObject(x.candidate) && Array.isArray(x.runs) && Array.isArray(x.scenarios),
  'affected.json': x => typeof x.status === 'string' && typeof x.commit === 'string' && Array.isArray(x.changes) && Array.isArray(x.scenarios),
  'report.json': x => 'base' in x && 'metrics' in x && Array.isArray(x.commands),
};
const inDir = (f        , name        ) => f.replace(/[^/]*$/, name);

export function artifactsOf(files                  )              {
  const known = new Set(files), cache = new Map                 (), out = new Set        ();
  // удалённый файл не прочитать — был ли он отчётом, неизвестно: считается изменением
  const valid = (f        )          => {
    let ok = cache.get(f);
    if (ok === undefined) {
      const check = KNOWN[f.replace(/^.*\//, '')];
      if (!check || !existsSync(f)) ok = false; else try { const x = JSON.parse(readFileSync(f, 'utf8')); ok = isObject(x) && check(x); } catch { ok = false; }
      cache.set(f, ok);
    }
    return ok;
  };
  const run = (f        ) => valid(inDir(f, 'e2e.json')) || valid(inDir(f, 'matrix.json'));
  for (const f of known) {
    const name = f.replace(/^.*\//, '');
    if (KNOWN[name] ? valid(f)
      : name === 'e2e.html' || name === 'refusals.yaml' ? run(f)
      : /(^|\/)ui\/[^/]+\.png$/.test(f) ? valid(f.replace(/ui\/[^/]+$/, 'e2e.json'))
      : /(^|\/)scenarios\/\d{2,}-[^/]+$/.test(f) ? valid(f.replace(/scenarios\/[^/]+$/, 'e2e.json'))   // e2e --keep-scenarios
      : /^(report\.html|(diff|quality|coverage|impact-.+)\.json)$/.test(name) ? valid(inDir(f, 'report.json'))
      : name.endsWith('.html') && existsSync(f) && readFileSync(f, 'utf8').slice(0, 2000).includes(BOOK_MARK)) out.add(f);
  }
  return out;
}

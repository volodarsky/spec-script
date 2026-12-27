// О чём отчёт: отпечатки модели, сценариев, кода проекта и версия инструментов. По ним прогоны собираются в матрицу,
// а сводка diff отличает прогон текущей версии от прежнего.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { artifactsOf } from './artifacts.js';
                                                  
import { fingerprint, scenariosHash } from './generation.js';
import { sourceHash,             } from './e2e-source.js';
                                   

const toolsVersion = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version          ;
// Отпечаток кода проекта: содержимое файлов, известных git, с незакоммиченными правками. Без документов (*.md), out/ —
// модель сверяется отдельно — и того, что записали сами прогоны (artifacts.ts)
function codeHash()                     {
  let files          ;
  try { files = execFileSync('git', ['ls-files', '-zco', '--exclude-standard', '--', '.'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean); } catch { return; }
  const known = new Set(files), h = createHash('sha256'), own = artifactsOf(known);
  for (const f of [...known].sort()) {
    if (/\.md$|^out\//.test(f) || own.has(f)) continue;
    const st = lstatSync(f, { throwIfNoEntry: false });
    if (!st || st.isDirectory()) continue;   // удалён или вложенный репозиторий
    h.update(f).update('\0').update(st.isSymbolicLink() ? readlinkSync(f) : readFileSync(f)).update('\0');
  }
  return h.digest('hex');
}
export const candidateOf = (ir    , paths          , source         = { kind: 'project' })            => ({ model: fingerprint(ir), scenarios: source.kind === 'files' ? sourceHash(source.files) : scenariosHash(paths), tools: toolsVersion(), code: codeHash() });

// ревизия проекта — если он в git; изменённое дерево отмечается, чтобы отчёт не выдавали за коммит
export function revision()                                         {
  const git = (...a          ) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { return { revision: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain', '--', '.') !== '' }; } catch { return {}; }
}

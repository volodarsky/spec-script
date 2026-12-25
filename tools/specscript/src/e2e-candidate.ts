// О чём отчёт: отпечатки модели, сценариев, кода проекта и версия инструментов. По ним прогоны собираются в матрицу,
// а сводка diff отличает прогон текущей версии от прежнего.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { artifactsOf } from './artifacts.ts';
import type { Candidate } from './e2e-verdict.ts';
import { fingerprint, scenariosHash } from './generation.ts';
import { sourceHash, type Source } from './e2e-source.ts';
import type { IR } from './lib.ts';

const toolsVersion = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string;
// Отпечаток кода проекта: содержимое файлов, известных git, с незакоммиченными правками. Без документов (*.md), out/ —
// модель сверяется отдельно — и того, что записали сами прогоны (artifacts.ts)
function codeHash(): string | undefined {
  let files: string[];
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
export const candidateOf = (ir: IR, paths: string[], source: Source = { kind: 'project' }): Candidate => ({ model: fingerprint(ir), scenarios: source.kind === 'files' ? sourceHash(source.files) : scenariosHash(paths), tools: toolsVersion(), code: codeHash() });

// ревизия проекта — если он в git; изменённое дерево отмечается, чтобы отчёт не выдавали за коммит
export function revision(): { revision?: string; dirty?: boolean } {
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { return { revision: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain', '--', '.') !== '' }; } catch { return {}; }
}

// О чём отчёт: отпечатки модели, сценариев, кода проекта и версия инструментов. По ним прогоны собираются в матрицу,
// а сводка diff отличает прогон текущей версии от прежнего.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import type { Candidate } from './e2e-verdict.ts';
import { fingerprint } from './generation.ts';
import type { IR } from './lib.ts';

const hashScenarios = (paths: string[]) => { const h = createHash('sha256'); for (const p of paths) h.update(p).update('\0').update(readFileSync(p)); return h.digest('hex'); };
const toolsVersion = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string;
// Отпечаток кода проекта: содержимое файлов, известных git, с незакоммиченными правками. Без документов (*.md), out/ —
// модель сверяется отдельно — и каталогов отчётов (прогоны, матрица, сводка diff): они появляются от самих прогонов
function codeHash(): string | undefined {
  let files: string[];
  try { files = execFileSync('git', ['ls-files', '-zco', '--exclude-standard', '--', '.'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean); } catch { return; }
  const known = new Set(files), h = createHash('sha256');
  const reports = files.filter(f => /(^|\/)e2e\.(json|html)$/.test(f) || /(^|\/)report\.json$/.test(f) && ['report.html', 'diff.json'].every(x => known.has(f.replace(/[^/]*$/, x))))
    .map(f => f.replace(/[^/]*$/, '')).filter(Boolean);
  for (const f of [...known].sort()) {
    if (/\.md$|^out\/|(^|\/)(e2e\.(json|html)|matrix\.json)$/.test(f) || reports.some(d => f.startsWith(d))) continue;
    const st = lstatSync(f, { throwIfNoEntry: false });
    if (!st || st.isDirectory()) continue;   // удалён или вложенный репозиторий
    h.update(f).update('\0').update(st.isSymbolicLink() ? readlinkSync(f) : readFileSync(f)).update('\0');
  }
  return h.digest('hex');
}
export const candidateOf = (ir: IR, paths: string[]): Candidate => ({ model: fingerprint(ir), scenarios: hashScenarios(paths), tools: toolsVersion(), code: codeHash() });

// ревизия проекта — если он в git; изменённое дерево отмечается, чтобы отчёт не выдавали за коммит
export function revision(): { revision?: string; dirty?: boolean } {
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try { return { revision: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain', '--', '.') !== '' }; } catch { return {}; }
}

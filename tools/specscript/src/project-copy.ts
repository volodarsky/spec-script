// Копия проекта для проверки перехода (migrate strict, migrate ids): без сгенерированного, Go и зависимостей (ссылка).
// Правка проверяется на копии, исходные файлы до записи не меняются.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocument } from 'yaml';
import type { Diagnostic } from './diagnostics.ts';
import { copyHandlerFiles } from './handlers.ts';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'specscript.ts');
const SKIP = new Set(['node_modules', 'go', 'out', 'web', 'dist', '.git']);
export function projectCopy(root: string): string {
  const work = mkdtempSync(join(tmpdir(), 'specscript-migrate-')), profile = join(root, 'profile.yaml');
  for (const e of readdirSync(root, { withFileTypes: true })) if (!SKIP.has(e.name)) cpSync(join(root, e.name), join(work, e.name), { recursive: true });
  if (existsSync(join(root, 'node_modules'))) symlinkSync(resolve(root, 'node_modules'), join(work, 'node_modules'), 'dir');
  if (existsSync(profile)) copyHandlerFiles(parseDocument(readFileSync(profile, 'utf8')).toJS()?.handlers, root, work);
  return work;
}
export function checkCopy(work: string): { ok: boolean; summary: any; diagnostics: Diagnostic[] } {
  const r = spawnSync(process.execPath, [BIN, 'check', '--json'], { cwd: work, encoding: 'utf8', env: { ...process.env }, maxBuffer: 1 << 28 });
  try { return JSON.parse(r.stdout); } catch { return { ok: false, summary: {}, diagnostics: [{ code: 'cli.execution', source: 'cli', severity: 'error', message: `${r.stdout}${r.stderr}`.trim() } as any] }; }
}

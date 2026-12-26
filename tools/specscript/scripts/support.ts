// Матрица поддержки конструкций (src/support): node scripts/support.ts [случай…] [--write]
// --write — записать docs/support.md; нужны Go и SPEC_PG_URL (у каждого случая — своя схема в этой базе).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { supportRows } from '../src/support/run.ts';
import { CORPUS } from '../src/support/corpus.ts';
import { TOOL_LIST, TOOL_NAMES, table } from '../src/support/matrix.ts';

const args = process.argv.slice(2), write = args.includes('--write'), ids = args.filter(a => a !== '--write'), root = mkdtempSync(join(tmpdir(), 'specscript-support-'));
try {
  const unknown = ids.filter(i => !CORPUS.some(c => c.id === i));
  if (unknown.length || write && ids.length) throw new Error(unknown.length ? `нет случая ${unknown.join(', ')} (есть: ${CORPUS.map(c => c.id).join(', ')})` : '--write — для всей таблицы');
  const { rows } = await supportRows(root, CORPUS.filter(c => !ids.length || ids.includes(c.id)));
  for (const r of rows) for (const t of TOOL_LIST) console.log(`${r.id.padEnd(14)} ${TOOL_NAMES[t].padEnd(16)} ${r.cells[t].status}${r.cells[t].note ? ` — ${r.cells[t].note}` : ''}`);
  const bad = rows.some(r => TOOL_LIST.some(t => r.cells[t].status === 'defect')), part = rows.some(r => TOOL_LIST.some(t => r.cells[t].status === 'skipped'));
  if (write && part) throw new Error('таблица не записана: нужны Go и SPEC_PG_URL');
  if (write) writeFileSync(new URL('../docs/support.md', import.meta.url), table(rows));
  process.exitCode = bad ? 1 : 0;
} catch (e) { console.error(`✖ ${(e as Error).message}`); process.exitCode = 1; } finally { rmSync(root, { recursive: true, force: true }); }

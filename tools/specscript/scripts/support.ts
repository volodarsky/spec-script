// Матрица поддержки конструкций (src/support): node scripts/support.ts [случай…] [--write]
//   --guarantees [гарантия…] [--strict] [--broken]   доставка, миграции, одновременность: тесты, которые их доказывают; SPEC_PG_URL и SPEC_KAFKA_BROKERS
// --write — записать docs/support.md; нужны Go и SPEC_PG_URL (у каждого случая — своя схема в этой базе).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { supportRows } from '../src/support/run.ts';
import { CORPUS } from '../src/support/corpus.ts';
import { caught, GUARANTEES, missing, verdicts } from '../src/support/guarantees.ts';
import { TOOL_LIST, TOOL_NAMES, table } from '../src/support/matrix.ts';

const args = process.argv.slice(2), write = args.includes('--write'), ids = args.filter(a => a !== '--write'), root = mkdtempSync(join(tmpdir(), 'specscript-support-'));
async function guarantees() {
  const flags = ['--guarantees', '--strict', '--broken'], names = args.filter(a => !flags.includes(a)), odd = names.filter(n => !GUARANTEES.some(g => g.id === n)), list = GUARANTEES.filter(g => !names.length || names.includes(g.id));
  if (odd.length) throw new Error(`нет гарантии ${odd.join(', ')} (есть: ${GUARANTEES.map(g => g.id).join(', ')})`);
  if (missing().length) throw new Error(missing().join('; '));
  const SAY = { ok: 'подтверждено', defect: '✖ не подтверждено', skipped: 'не запускалось' };
  let bad = false, idle = 0;
  if (args.includes('--broken')) for (const g of list) for (const [n, b] of (g.broken ?? []).entries()) {
    const v = await caught(root, g, n);
    if (!v.named) bad = true;
    console.log(`${g.id.padEnd(8)} ${b.what}: ${v.named ? `замечено — ${b.says.exec(v.text!)![0]}` : v.status === 'defect' ? `✖ тест упал по другой причине — ${v.note}` : v.status === 'ok' ? '✖ не замечено' : `✖ не запускалось — ${v.note}`}`);
  } else for (const v of await verdicts(list)) {
    if (v.status === 'defect') bad = true; else if (v.status === 'skipped') idle++;
    console.log(`${v.id.padEnd(8)} ${SAY[v.status]}${v.note ? ` — ${v.note}` : ''}`);
  }
  if (idle) console.log(`не запускалось: ${idle} — это не подтверждение`);
  process.exitCode = bad || idle && args.includes('--strict') ? 1 : 0;
}
try {
  if (args.includes('--guarantees')) await guarantees(); else await matrix();
} catch (e) { console.error(`✖ ${(e as Error).message}`); process.exitCode = 1; } finally { rmSync(root, { recursive: true, force: true }); }
async function matrix() {
  const unknown = ids.filter(i => !CORPUS.some(c => c.id === i));
  if (unknown.length || write && ids.length) throw new Error(unknown.length ? `нет случая ${unknown.join(', ')} (есть: ${CORPUS.map(c => c.id).join(', ')})` : '--write — для всей таблицы');
  const { rows } = await supportRows(root, CORPUS.filter(c => !ids.length || ids.includes(c.id)));
  for (const r of rows) for (const t of TOOL_LIST) console.log(`${r.id.padEnd(14)} ${TOOL_NAMES[t].padEnd(16)} ${r.cells[t].status}${r.cells[t].note ? ` — ${r.cells[t].note}` : ''}`);
  const bad = rows.some(r => TOOL_LIST.some(t => r.cells[t].status === 'defect')), part = rows.some(r => TOOL_LIST.some(t => r.cells[t].status === 'skipped'));
  if (write && part) throw new Error('таблица не записана: нужны Go и SPEC_PG_URL');
  if (write) writeFileSync(new URL('../docs/support.md', import.meta.url), table(rows));
  process.exitCode = bad ? 1 : 0;
}

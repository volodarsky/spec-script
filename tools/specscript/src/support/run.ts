// Прогон корпуса: случаи одновременно, у каждого своя схема в одной базе (go test и parity её очищают).
import { spawnSync } from 'node:child_process';
import type { Case } from './corpus.ts';
import { collect, rowOf, type Reports, type Row } from './matrix.ts';

export async function supportRows(root: string, cases: Case[]): Promise<{ rows: Row[]; reports: Map<string, Reports> }> {
  const go = spawnSync('go', ['version']).status === 0, pg = process.env.SPEC_PG_URL, reports = new Map<string, Reports>();
  await Promise.all(cases.map(async c => { reports.set(c.id, await collect(root, c, { go, ...(pg ? { pg } : {}) })); }));
  return { rows: cases.map(c => rowOf(c, reports.get(c.id)!)), reports };
}

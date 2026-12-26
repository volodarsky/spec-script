// Прогон корпуса: случаи одновременно, у каждого своя схема в одной базе (go test и parity её очищают).
import { spawnSync } from 'node:child_process';
                                        
import { collect, rowOf,                        } from './matrix.js';

export async function supportRows(root        , cases        )                                                          {
  const go = spawnSync('go', ['version']).status === 0, pg = process.env.SPEC_PG_URL, reports = new Map                 ();
  await Promise.all(cases.map(async c => { reports.set(c.id, await collect(root, c, { go, ...(pg ? { pg } : {}) })); }));
  return { rows: cases.map(c => rowOf(c, reports.get(c.id) )), reports };
}

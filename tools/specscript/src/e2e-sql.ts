// SQL одной команды из трассы тестового сервера: операция и таблица без текста запроса и значений, закреплена ли транзакция,
// какое ограничение базы отказало. Колонки не называются: UPDATE всегда перечисляет их все, и запись в SQL — ещё не изменение.
import type { StepData, StepSQL } from './e2e-plan.ts';

export type Query = { conn: number; sql: string; rows: number; failed?: boolean; code?: string; constraint?: string; table?: string };

const bare = (s: string) => s.replace(/"/g, '').split('.').pop()!;
// первая таблица FROM на верхнем уровне: подзапросы в скобках — не она
function source(sql: string): string | undefined {
  let depth = 0, flat = '';
  for (const c of sql.replace(/'(?:[^']|'')*'/g, "''")) { if (c === '(') depth++; else if (c === ')') depth--; else if (!depth) flat += c; }
  const m = /\bFROM\s+([\w."]+)/i.exec(flat);
  return m ? bare(m[1]) : undefined;
}
export function operation(sql: string): { op: string; table: string } | undefined {
  const write = /^\s*(?:(INSERT) INTO|(UPDATE)|(DELETE) FROM)\s+(?:ONLY\s+)?([\w."]+)/i.exec(sql);
  if (write) return { op: (write[1] ?? write[2] ?? write[3]).toUpperCase(), table: bare(write[4]) };
  const from = /^\s*SELECT\b/i.test(sql) ? source(sql) : undefined;
  return from ? { op: 'SELECT', table: from } : undefined;
}

type Tx = { ops: StepSQL[]; points: { name: string; from: number }[]; broken: boolean };
export function stepSQL(queries: Query[]): Required<Pick<StepData, 'sql' | 'refused'>> {
  const out: StepSQL[] = [], refused: NonNullable<StepData['refused']> = [], open = new Map<number, Tx>();
  const put = (x: StepSQL) => { const same = out.find(y => y.op === x.op && y.table === x.table && y.done === x.done); if (same) same.rows += x.rows; else out.push({ ...x }); };
  const close = (conn: number, done: boolean) => { for (const x of open.get(conn)?.ops ?? []) put({ ...x, done }); open.delete(conn); };
  for (const q of queries) {
    if (q.constraint && !refused.some(r => r.constraint === q.constraint)) refused.push({ constraint: q.constraint, table: q.table ?? '', code: q.code ?? '' });
    const word = /^\s*(\w+)/.exec(q.sql)?.[1].toLowerCase();
    const tx = open.get(q.conn);
    if (word === 'begin') { close(q.conn, false); open.set(q.conn, { ops: [], points: [], broken: false }); continue; }
    // commit после ошибки запроса база выполняет как откат
    if (word === 'commit') { close(q.conn, !q.failed && !tx?.broken); continue; }
    if (word === 'rollback') {
      const to = /\bto\s+(?:savepoint\s+)?("[^"]+"|\w+)/i.exec(q.sql)?.[1];
      if (!to) { close(q.conn, false); continue; }
      // до точки сохранения: сделанное после неё не закреплено, что бы ни стало с транзакцией; сама точка остаётся
      const at = tx?.points.findLastIndex(p => p.name === to) ?? -1;
      if (tx && at >= 0 && !q.failed) {
        for (const x of tx.ops.splice(tx.points[at].from)) put({ ...x, done: false });
        tx.points.length = at + 1; tx.broken = false;
      }
      continue;
    }
    if (tx && q.failed) tx.broken = true;
    if (word === 'savepoint' && tx && !q.failed) { tx.points.push({ name: /^\s*savepoint\s+("[^"]+"|\w+)/i.exec(q.sql)?.[1] ?? '', from: tx.ops.length }); continue; }
    const o = operation(q.sql);
    if (!o || q.failed) continue;
    const x = { ...o, rows: q.rows, done: true };
    if (tx) tx.ops.push(x); else put(x);
  }
  for (const conn of [...open.keys()]) close(conn, false);
  return { sql: out, refused };
}

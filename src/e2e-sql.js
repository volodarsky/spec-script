// SQL одной команды из трассы тестового сервера: операция и таблица без текста запроса и значений, закреплена ли транзакция,
// какое ограничение базы отказало. Колонки не называются: UPDATE всегда перечисляет их все, и запись в SQL — ещё не изменение.
                                                       

                                                                                                                                      

const bare = (s        ) => s.replace(/"/g, '').split('.').pop() ;
// первая таблица FROM на верхнем уровне: подзапросы в скобках — не она
function source(sql        )                     {
  let depth = 0, flat = '';
  for (const c of sql.replace(/'(?:[^']|'')*'/g, "''")) { if (c === '(') depth++; else if (c === ')') depth--; else if (!depth) flat += c; }
  const m = /\bFROM\s+([\w."]+)/i.exec(flat);
  return m ? bare(m[1]) : undefined;
}
export function operation(sql        )                                            {
  const write = /^\s*(?:(INSERT) INTO|(UPDATE)|(DELETE) FROM)\s+(?:ONLY\s+)?([\w."]+)/i.exec(sql);
  if (write) return { op: (write[1] ?? write[2] ?? write[3]).toUpperCase(), table: bare(write[4]) };
  const from = /^\s*SELECT\b/i.test(sql) ? source(sql) : undefined;
  return from ? { op: 'SELECT', table: from } : undefined;
}

export function stepSQL(queries         )                                              {
  const out            = [], refused                                   = [], open = new Map                   ();
  const put = (x         ) => { const same = out.find(y => y.op === x.op && y.table === x.table && y.done === x.done); if (same) same.rows += x.rows; else out.push({ ...x }); };
  const close = (conn        , done         ) => { for (const x of open.get(conn) ?? []) put({ ...x, done }); open.delete(conn); };
  for (const q of queries) {
    if (q.constraint && !refused.some(r => r.constraint === q.constraint)) refused.push({ constraint: q.constraint, table: q.table ?? '', code: q.code ?? '' });
    const word = /^\s*(\w+)/.exec(q.sql)?.[1].toLowerCase();
    if (word === 'begin') { close(q.conn, false); open.set(q.conn, []); continue; }
    if (word === 'commit') { close(q.conn, !q.failed); continue; }
    if (word === 'rollback') { if (!/\bto\b/i.test(q.sql)) close(q.conn, false); continue; }
    const o = operation(q.sql);
    if (!o || q.failed) continue;
    const x = { ...o, rows: q.rows, done: true }, tx = open.get(q.conn);
    if (tx) tx.push(x); else put(x);
  }
  for (const conn of [...open.keys()]) close(conn, false);
  return { sql: out, refused };
}

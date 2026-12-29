// Цена команды в одном сценарии (explain --scenario, D3 плана 1.70): запросы SQL, строки, память и время — из прогона, а не из модели.
// Это запрос HTTP из теста сценария, на Postgres, во временной базе. Подготовка записей не входит. Команда и чтение записи для ответа —
// разные транзакции одного запроса, поэтому SQL разделён между ними точно; строки, память и время известны только у запроса целиком.
import { spawn } from 'node:child_process';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { InputError } from './diagnostics.js';
import { placeText,            } from './query-places.js';
                                                 

                                                                                                                                                                 
                                                                                                            // repeats — один и тот же запрос несколько раз
                           
                                                                                                                                                           
                                                                 
                                                                                                                                             
                                                                                                                                                                          
                                                                                                                                                                                                                                                                              
  
                                                                              

const fail = (message        , command        )        => { throw new InputError({ code: 'explain.scenario', source: 'review', severity: 'error', message, command }); };

/** Таблица самого запроса, а не вложенного: FROM вне скобок. */
function mainTable(sql        )                     {
  const flat           = [];
  let depth = 0;
  for (const piece of sql.split(/([()])/)) { if (piece === '(') depth++; else if (piece === ')') depth--; else if (!depth) flat.push(piece); }
  return /\b(?:FROM|INSERT INTO|UPDATE)\s+"?(?:\w+"?\."?)?(\w+)"?/i.exec(flat.join(' '))?.[1];
}
export function statementOf(sql        , tables                     )            {
  if (/^\s*(begin|commit|rollback|savepoint|release|set)\b/i.test(sql)) return { sql, what: 'transaction' };
  if (/\bnextval\(/i.test(sql) && !/\bFROM\b/i.test(sql)) return { sql, what: 'number' };
  const table = mainTable(sql), what = /^\s*(insert|update|delete)\b/i.test(sql) ? 'write' : /\bfor (update|share)\b|pg_advisory_xact_lock/i.test(sql) ? 'lock' : /^\s*(select|with)\b/i.test(sql) ? 'read' : 'other';
  return { sql, what, ...(table ? { table, ...(tables.has(table) ? { aggregate: tables.get(table) } : {}) } : {}) };
}
const part = (statements             )       => {
  // одинаковые запросы из разных мест — разные повторы
  const times = new Map                                                       ();
  for (const s of statements) if (s.what !== 'transaction') { const k = `${s.sql}|${s.place ? placeText(s.place) + s.place.go : ''}`, seen = times.get(k); if (seen) seen.times++; else times.set(k, { sql: s.sql, times: 1, ...(s.place ? { place: s.place } : {}) }); }
  return { statements, repeats: [...times.values()].filter(r => r.times > 1) };
};
/** Первая транзакция запроса — команда; остальное — после неё. */
export function splitRequest(queries          , tables                     , places          )                                {
  const all = queries.map((q, i) => { const s = statementOf(q, tables); return s.what === 'transaction' || !places ? s : { ...s, place: places[i] }; }), from = all.findIndex(s => s.what === 'transaction'), end = all.findIndex((s, i) => i > from && /^\s*(commit|rollback)\b/i.test(s.sql));
  if (from < 0 || end < 0) return { command: part([]), rest: part(all) };
  return { command: part(all.slice(from, end + 1)), rest: part([...all.slice(0, from), ...all.slice(end + 1)]) };
}
/** Какой запрос теста измерять: у сценария с шагами команда может встретиться не раз. */
export function pickExample(command        , o             , examples           )                                   {
  const mine = examples.filter(e => e.id === o.scenario);
  if (!mine.length) fail(`сценарий ${o.scenario} не выполняет ${command}${examples.length ? ` (есть: ${[...new Set(examples.map(e => e.id))].slice(0, 8).join(', ')}${examples.length > 8 ? ', …' : ''})` : ': у неё нет сценариев'}`, command);
  if (o.step !== undefined) { const index = mine.findIndex(e => e.step === o.step); if (index < 0) fail(`шаг ${o.step} сценария ${o.scenario} не выполняет ${command} (есть шаги ${mine.map(e => e.step ?? '—').join(', ')})`, command); return { index, step: o.step }; }
  if (mine.length > 1) fail(`в сценарии ${o.scenario} команда ${command} — в нескольких шагах: выберите --step ${mine.map(e => e.step).join(' | ')}`, command);
  return { index: 0, ...(mine[0].step === undefined ? {} : { step: mine[0].step }) };
}

/** Замер — отдельным процессом (explain-cost-run.ts): модули стенда берут снимок модели из первого аргумента. */
export async function commandCost(command        , o             , examples           )                       {
  const p = spawn(process.execPath, [fileURLToPath(new URL(`./explain-cost-run${extname(import.meta.url)}`, import.meta.url)), 'out/model.ir.json', JSON.stringify({ command, ...o, ...pickExample(command, o, examples) })], { stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  p.stdout.setEncoding('utf8').on('data', x => { out += x; });
  await new Promise      ((ok, bad) => p.once('error', bad).once('close', () => ok()));
  let answer                                                          ;
  try { answer = JSON.parse(out); } catch { throw new Error('замер прерван'); }
  if (answer.refused) fail(answer.refused, command);
  if (!answer.cost) throw new Error(answer.error ?? 'замер не выполнен');
  return answer.cost;
}

export const WHAT = { read: 'чтение', lock: 'чтение с блокировкой', write: 'запись', number: 'номер из последовательности', other: 'прочее', transaction: 'начало и конец транзакции' };
function partText(p      , within        )           {
  const by = new Map                ();
  for (const s of p.statements) if (s.what !== 'transaction') { const k = `${s.table ? `${s.table}${s.aggregate ? ` (${s.aggregate})` : ''}: ` : ''}${s.what === 'lock' && !s.table ? 'блокировка по ключу' : WHAT[s.what]}${s.place ? ` — ${placeText(s.place, within)}` : ''}`; by.set(k, (by.get(k) ?? 0) + 1); }
  return [...by].map(([k, n]) => `    ${n} × ${k}`).concat(p.repeats.map(r => `    повтор: один и тот же запрос, раз — ${r.times}: ${r.place ? `${placeText(r.place, within)}; ${r.place.go}` : r.sql.replace(/\s+/g, ' ').slice(0, 100)}`));
}
const ms = (us        ) => `${(us / 1000).toFixed(2)} мс`, own = (p      ) => p.statements.filter(s => s.what !== 'transaction').length;
export function costText(c             , command        )           {
  return [`Замер: ${c.scenario}${c.step === undefined ? '' : `, шаг ${c.step}`} — ${c.request} → ${c.code}`,
    `  Команда, SQL ${own(c.command)}:`, ...partText(c.command, command),
    ...(own(c.rest) ? [`  ${c.code < 400 ? 'Чтение записи для ответа' : 'После отказа (журнал)'}, SQL ${own(c.rest)}:`, ...partText(c.rest, command)] : []),
    `  Запрос целиком: строк из базы ${c.rows}, выделений памяти ${c.memory.objects} (${Math.round(c.memory.bytes / 1024)} КБ); время — медиана ${ms(c.time.medianUs)}${c.time.p95Us === undefined ? '' : `, P95 ${ms(c.time.p95Us)}`}, повторов ${c.time.samples}`,
    `  Прогон: specscript ${c.run.specscript}${c.run.commit ? `, ${c.run.commit.slice(0, 10)}${c.run.dirty ? ' с правками' : ''}` : ''}, Postgres, временная база, без трассы, ${c.run.machine}`,
    '  Подготовка записей не входит. Время и память самой команды без ответа не измеряются. Другие данные — другие числа.'];
}

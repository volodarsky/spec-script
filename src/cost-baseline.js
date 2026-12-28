// Сравнение двух замеров команды (explain --scenario … --was <файл>, D1 плана 1.82): прежний отчёт explain --json — база. Число запросов SQL при тех же
// входах не случайно, поэтому рост — ошибка; строки, память, ответ и время зависят от базы и машины и только показаны.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
                                                  
import { InputError } from './diagnostics.js';
import { WHAT,                                             } from './explain-cost.js';
import { stable } from './generation.js';
                                   
import { placeText } from './query-places.js';

export const COST_FORMAT = 1;
                                                                                                                      
                        
                                                                                                                                                      
                                                                                                                                   
                                                                                                                                                                                                
  
const refuse = (message        )        => { throw new InputError({ code: 'explain.baseline', source: 'review', severity: 'error', message }); };

/** Данные, на которых идёт замер: сценарий без подписей и ожиданий и образцы участвующих агрегатов. */
export function inputsOf(ir    , files                   , id        , command        )         {
  const all = files.flatMap(f => [...f.scenarios, ...(f.flows ?? [])])         , bare = (x     )      => {
    const { id: _, title, why, section, then, steps, ...input } = x;
    return { ...input, ...(steps ? { steps: steps.map(bare) } : {}) };
  };
  const mine = all.filter(s => s.id === id).map(bare), used = new Set([command.split('.')[0]]), walk = (x     ) => { if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (Object.hasOwn(ir.aggregates, k)) used.add(k); walk(v); } };
  const plain = (x     )      => (typeof x === 'bigint' ? `${x}n` : Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)])) : x);
  walk(mine);
  return createHash('sha256').update(stable(plain({ mine, samples: [...used].sort().map(a => { const x = ir.aggregates[a]       ; return [a, x.examples]; }) }))).digest('hex').slice(0, 16);
}

                                                                                  
/** База для сравнения; другая команда или другие входы — отказ до замера. */
export function baselineOf(file        , asked       )              {
  let doc     ;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return refuse(`--was ${file}: ${(e         ).message}`); }
  const cost = doc?.result?.cost, count = (p     ) => Array.isArray(p?.statements) && p.statements.every((s     ) => s && typeof s === 'object' && Object.hasOwn(WHAT, s.what));
  if (doc?.command !== 'explain' || !cost) refuse(`--was ${file}: это не отчёт explain --scenario … --postgres --json`);
  if (cost.format !== COST_FORMAT) refuse(`--was ${file}: формат замера ${cost.format ?? 'до 1.86.0'}, а нужен ${COST_FORMAT}; снимите базу заново`);
  if (!count(cost.command) || !count(cost.rest) || ![cost.rows, cost.memory?.bytes, cost.time?.medianUs].every(Number.isFinite) || typeof cost.run !== 'object' || !cost.run) refuse(`--was ${file}: отчёт повреждён`);
  const command = doc.result.command ?? doc.result.operation?.command;
  const odd = [command !== undefined && command !== asked.command && `команда ${command}, а не ${asked.command}`, cost.scenario !== asked.scenario && `сценарий ${cost.scenario}, а не ${asked.scenario}`,
    asked.step !== undefined && cost.step !== asked.step && `шаг ${cost.step ?? '—'}, а не ${asked.step}`, cost.scenario === asked.scenario && cost.inputs !== asked.inputs && 'входы сценария или образец с тех пор изменились'].filter(Boolean);
  if (odd.length) refuse(`--was ${file}: замеры несопоставимы — ${odd.join('; ')}. Если так и задумано, снимите базу заново`);
  return cost;
}

const own = (p      ) => p.statements.filter(s => s.what !== 'transaction');
function part(was      , now      ) {
  const lines = new Map              ();
  for (const [p, side] of [[was, 'was'], [now, 'now']]         ) for (const s of own(p)) {
    const place = s.place && placeText(s.place), k = JSON.stringify([s.what, s.table, place]), l = lines.get(k) ?? lines.set(k, { what: s.what, ...(s.table ? { table: s.table } : {}), ...(place ? { place } : {}), was: 0, now: 0 }).get(k) ;
    l[side]++;
    if (side === 'now' && s.place) l.go = s.place.go;
  }
  return { was: own(was).length, now: own(now).length, changed: [...lines.values()].filter(l => l.was !== l.now) };
}
export function compareCost(was             , now             )           {
  if (was.code !== now.code) refuse(`замеры несопоставимы — ответ был ${was.code}, стал ${now.code}: команда идёт другим путём`);
  const p = { command: part(was.command, now.command), rest: part(was.rest, now.rest) }, two = (a        , b        ) => ({ was: a, now: b });
  const notes = ([['machine', 'машина'], ['postgres', 'Postgres'], ['go', 'Go']]         ).filter(([k]) => was.run[k] !== now.run[k]).map(([k, name]) => `${name}: ${was.run[k] ?? '—'} → ${now.run[k] ?? '—'}`);
  return { part: p, grew: p.command.now > p.command.was || p.rest.now > p.rest.was, rows: two(was.rows, now.rows), memory: two(was.memory.bytes, now.memory.bytes),
    ...(was.response && now.response ? { response: two(was.response.bytes, now.response.bytes) } : {}), time: two(was.time.medianUs, now.time.medianUs), ...(was.run.profile && now.run.profile && was.run.profile !== now.run.profile ? { profile: true          } : {}), notes };
}

const NAMES = { command: 'команда', rest: 'остальной запрос' };
const lineText = (l      ) => `${l.was} → ${l.now} × ${l.table ? `${l.table}: ` : ''}${WHAT[l.what]}${l.place ? ` — ${l.place}` : ''}${l.now > l.was && l.go ? `; ${l.go}` : ''}`;
/** Что стало дороже — одной строкой, для диагностики. */
export const grewText = (c          ) => (['command', 'rest']         ).filter(k => c.part[k].now > c.part[k].was).map(k => `${NAMES[k]}: запросов SQL ${c.part[k].was} → ${c.part[k].now} (${c.part[k].changed.filter(l => l.now > l.was).map(lineText).join('; ')})`).join('; ') + (c.profile ? '; profile.yaml с тех пор изменился' : '');
export function comparedText(c          , file        )           {
  const kb = (n        ) => `${(n / 1024).toFixed(1)} КБ`, ms = (n        ) => `${(n / 1000).toFixed(2)} мс`, pair = (x                              , f                        = String) => `${f(x.was)} → ${f(x.now)}`;
  return [`Против ${file}:`, ...(c.profile ? ['  profile.yaml с тех пор изменился: число запросов могло стать другим из-за него'] : []), ...(['command', 'rest']         ).flatMap(k => [`  ${NAMES[k]}: запросов SQL ${c.part[k].was === c.part[k].now ? `${c.part[k].now}, столько же` : pair(c.part[k])}`, ...c.part[k].changed.map(l => `    ${lineText(l)}`)]),
    `  строк из базы ${pair(c.rows)}; память ${pair(c.memory, kb)}${c.response ? `; ответ ${pair(c.response, n => `${n} Б`)}` : ''}; время — медиана ${pair(c.time, ms)}`,
    c.notes.length ? `  Память и время несопоставимы: ${c.notes.join('; ')}` : '  Память и время — для сведения: рост по ним ошибкой не считается'];
}

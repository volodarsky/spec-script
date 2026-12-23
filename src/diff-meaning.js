// diff: права, смысл полей и моменты публикации (план после 1.23, этап E). Типы и таблицы при этом могут не измениться:
// сумма счёта теперь включает пени, событие уходит из другой ветки, проверку участника ослабили. Сравниваются выражения
// и ветки двух моделей (по дереву CEL, правила раскрыты), а не тексты.
//   seen: scenarios — изменение видно в сценариях (наблюдение отличается именно этим); neighbours — на соседних входах;
//   possible — модели разные, но ни один вход этого не показал: возможное влияние, а не доказанное.
import { isDeepStrictEqual } from 'node:util';
                                                   
                                                  
import { branchesOf, createsOf, ownerOf, viewOwnerOf,         } from './lib.js';
import { branchEmissions, eventFieldSources } from './events.js';
import { freeIdentifiers } from './dependencies.js';
import { impact } from './impact.js';
import { canonicalExpr } from './plan-diff.js';

                                              
                                                                                                           
                                                                                                                              
// removed, added — чем значение вычислялось и чем теперь; sameType — тип поля прежний: по таблице и API изменения не видно
                                                                                                                                                            
                                                                                                             
                                                                                                                                                      
                                                                                                                             
                                                                                                                            

                                                        
                                  // каноническая запись -> как показать
const canon = (e        ) => { try { return canonicalExpr(e); } catch { return e; } };
const written = (ir     , type        , e        , c      )         => c?.letSrc?.[e] ?? ir.exprSrc?.[type]?.[e] ?? e;
const put = (m                  , key        , id        , text        ) => { const b = m.get(key) ?? new Map(); b.set(id, text); m.set(key, b); };

// разница двух наборов; одинаковая запись у разных выражений (изменилось тело правила) — показать раскрытое
function delta(a                 , b                 , full                                    ) {
  const removed = [...a ?? []].filter(([k]) => !b?.has(k)), added = [...b ?? []].filter(([k]) => !a?.has(k));
  const both = new Set(removed.map(([, t]) => t).filter(t => added.some(([, x]) => x === t)));
  const show = ([k, t]                  ) => (both.has(t) ? full(k) ?? t : t);
  return { removed: removed.map(show), added: added.map(show) };
}

// поле <- операция <- выражения: set, creates (и copy), @derived
function values(ir    , texts                     ) {
  const out = new Map             ();
  const add = (field        , op        , type        , e        , c      ) => { const id = canon(e); texts.set(id, e); put(out, `${field}|${op}`, id, written(ir, type, e, c)); };
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    for (const [f, e] of Object.entries        (a.derived ?? {})) add(`${an}.${f}`, '', an, e);
    for (const [cn, c] of Object.entries     (a.commands)) for (const b of branchesOf(c)) {
      for (const [f, e] of Object.entries        ((b.set ?? {})       )) add(`${an}.${f}`, `${an}.${cn}`, an, e, c);
      for (const x of createsOf(b)         ) {
        for (const f of x.copy ?? []) add(`${x.aggregate}.${f}`, `${an}.${cn}`, an, `self.${f}`, c);
        for (const [f, e] of Object.entries        (x.set ?? {})) add(`${x.aggregate}.${f}`, `${an}.${cn}`, an, e, c);
      }
    }
  }
  return out;
}
// кто может: роли и условия, где участвует сам участник (проверки, отбор представления)
function rights(ir    , texts                     ) {
  const roles = new Map                  (), conditions = new Map             (), errors = new Map                     ();
  const personal = (e        ) => { try { return freeIdentifiers(e).some(x => x.name === 'actor'); } catch { return false; } };
  const add = (op        , actors                      , type        , list                                    , c      ) => {
    roles.set(op, actors ?? []);
    for (const g of list) if (g.expr && personal(g.expr)) {
      const id = canon(g.expr);
      texts.set(id, g.expr);
      put(conditions, op, id, written(ir, type, g.expr, c));
      if (g.error) errors.set(op, (errors.get(op) ?? new Set()).add(g.error));
    }
  };
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    for (const [cn, c] of Object.entries     (a.commands)) add(`${an}.${cn}`, c.actors, an, c.guards ?? [], c);
    for (const [vn, v] of Object.entries     (a.views ?? {})) add(`${an}.${vn}`, v.actors, an, [...v.guards ?? [], ...(v.filter ? [{ expr: v.filter }] : [])]);
    if (a.read) add(`${an}.read`, a.read.actors, an, (a.read.guards ?? []).map((expr        ) => ({ expr, error: 'NotFound' })));
  }
  return { roles, conditions, errors };
}
// когда публикуется: команда, исходные статусы, условие ветки, результат, о какой записи
function moments(ir    ) {
  const out = new Map             ();
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands)) for (const b of branchesOf(c)         )
    for (const e of branchEmissions(an, b)) {
      const created = createsOf(b).find((x     ) => x.aggregate === e.about && (x.emits ?? []).includes(e.event))       , when = [b.when, e.created ? created?.when : undefined].filter(Boolean)            ;
      const from = c.factory ? 'создание' : c.from.join(', '), to = b.to ?? 'статус не меняется';
      put(out, `${e.event}|${an}.${cn}`, JSON.stringify([c.factory ? null : [...c.from].sort(), when.map(canon), b.to ?? null, e.about]),
        `${from} → ${to}${when.length ? `, если ${when.map(w => written(ir, an, w, c)).join(' и ')}` : ''}${e.created ? `, о записи ${e.about}` : ''}`);
    }
  return out;
}
function eventValues(ir    , texts                     ) {
  const out = new Map             ();
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands)) for (const s of eventFieldSources(ir, an, cn)) {
    const id = s.expr ? canon(s.expr) : `${s.source}:${s.about}.${s.name ?? ''}`;
    if (s.expr) texts.set(id, s.expr);
    put(out, `${s.event}|${s.field}|${an}.${cn}`, id, s.expr ? written(ir, an, s.expr, c) : s.source === 'input' ? `параметр ${s.name ?? s.field}` : `${s.about}.${s.name ?? 'id'}`);
  }
  return out;
}

export function meaningDiff(base    , ir    , files                   , changed           , behavior           )          {
  const texts = new Map                (), full = (id        ) => texts.get(id);
  const operations = new Map                ();   // сценарий и шаг -> операция
  for (const f of files) {
    const put = (id        , step                    , x     ) => {
      const op = x.when ? `${ownerOf(ir, x.when.command) ?? ownerOf(base, x.when.command)}.${x.when.command}` : x.query ? `${viewOwnerOf(ir, x.query.view) ?? viewOwnerOf(base, x.query.view)}.${x.query.view}` : x.read ? `${x.read.type}.read` : '';
      operations.set(`${id}|${step ?? ''}`, op);
    };
    for (const s of f.scenarios) put(s.id, undefined, s);
    for (const fl of f.flows ?? []) fl.steps.forEach((s, i) => put(fl.id, i + 1, s));
  }
  const seen = (hit                                     , near                                                 )       => {
    const scenarios = changed.filter(c => hit(c, operations.get(`${c.scenario}|${c.step ?? ''}`) ?? '')).map(c => ({ scenario: c.scenario, ...(c.step === undefined ? {} : { step: c.step }) }));
    const neighbours = (behavior?.differences ?? []).filter(near).length;
    return { level: scenarios.length ? 'scenarios' : neighbours ? 'neighbours' : 'possible', scenarios, neighbours };
  };
  const keys = (a                      , b                      ) => [...new Set([...a.keys(), ...b.keys()])];
  const inBoth = (op        ) => [base, ir].every(m => { const [t, n] = op.split('.'); const a      = m.aggregates[t]; return a && (n === 'read' ? a.read : a.commands[n] ?? a.views?.[n]); });
  const kind = (a         , b         ) => (a === undefined ? 'added'          : b === undefined ? 'removed'          : 'changed'         );

  // ---------- права ----------
  const ra = rights(base, texts), rb = rights(ir, texts), out          = { rights: [], fields: [], moments: [], eventFields: [] };
  const errorOf = (x         ) => (x       )?.error                      ;
  const refusal = (op        , errors             ) => seen((c, o) => o === op && errorOf(c.before) !== errorOf(c.after) && [c.before, c.after].some(x => errors.has(errorOf(x) ?? '')),
    d => d.command === op && [...d.base, ...d.current].some(x => [...errors].some(e => x === `отказ ${e}`)));
  for (const op of keys(ra.roles, rb.roles)) {
    if (!inBoth(op)) continue;   // операция появилась или исчезла целиком — об этом разделы переходов и API
    const a = ra.roles.get(op) , b = rb.roles.get(op) , removed = a.filter(x => !b.includes(x)), added = b.filter(x => !a.includes(x));
    if (removed.length || added.length) out.rights.push({ operation: op, kind: 'roles', removed, added, seen: refusal(op, new Set(['ActorNotAllowed'])) });
    const d = delta(ra.conditions.get(op), rb.conditions.get(op), full);
    if (d.removed.length || d.added.length) out.rights.push({ operation: op, kind: 'condition', ...d, seen: refusal(op, new Set([...ra.errors.get(op) ?? [], ...rb.errors.get(op) ?? []])) });
  }

  // ---------- смысл полей ----------
  const va = values(base, texts), vb = values(ir, texts);
  const fieldDef = (m    , f        ) => { const [t, n] = f.split('.'), a      = m.aggregates[t]; return a && (a.fields[n] ?? (a.derived?.[n] !== undefined ? 'derived' : undefined)); };
  // значение поля этого вида записей в наблюдении: состояния, созданные, прочитанная запись
  const valuesIn = (x     , t        , f        , op        ) => x && !x.error ? [Object.entries     (x.states?.[t] ?? {}).map(([id, s]) => [id, s?.[f]]),
    (x.created ?? []).filter((c     ) => c.type === t).map((c     ) => c.state?.[f]), op === `${t}.read` ? x.state?.[f] : null] : undefined;
  for (const key of keys(va, vb)) {
    const [field, op] = key.split('|'), x = fieldDef(base, field), y = fieldDef(ir, field);
    if (x === undefined || y === undefined || (op && !inBoth(op))) continue;
    const d = delta(va.get(key), vb.get(key), full);
    if (!d.removed.length && !d.added.length) continue;
    const [t, f] = field.split('.'), uses = impact(ir, field, new Map()).affected;
    const names = (k          ) => [...new Set(uses.filter(u => k.includes(u.kind) && u.target !== op && (!k.includes('command') || u.via.includes('reads'))).map(u => u.target))];
    const derived = names(['derived']), carried = new Set([field, ...derived]);
    const events = [...new Set(Object.entries     (ir.aggregates).flatMap(([an, a]) => Object.keys(a.commands).flatMap(cn => eventFieldSources(ir, an, cn)
      .filter(s => (s.source === 'field' || s.source === 'derived') && carried.has(`${s.about}.${s.name ?? s.field}`)).map(s => `${s.event}.${s.field}`))))];
    out.fields.push({ field, operation: op, kind: kind(va.get(key), vb.get(key)), sameType: isDeepStrictEqual(x, y), ...d,
      affects: { derived, invariants: names(['invariant', 'check']), operations: names(['command', 'view', 'read']), events },
      seen: seen((c, o) => { const a = valuesIn(c.before, t, f, o), b = valuesIn(c.after, t, f, o); return !!a && !!b && !isDeepStrictEqual(a, b); },
        b => (!op || b.command === op) && new RegExp(`\\b${f}\\b`).test(b.differ.split(': ').slice(0, 2).join(': '))) });
  }

  // ---------- события: когда и с чем ----------
  const eventsIn = (x     , event        ) => (x && !x.error ? (x.events ?? []).filter((e     ) => e.name === event) : []);
  const ma = moments(base), mb = moments(ir);
  for (const key of keys(ma, mb)) {
    const [event, op] = key.split('|');
    if (!base.events?.[event] || !ir.events?.[event] || !inBoth(op)) continue;
    const d = delta(ma.get(key), mb.get(key), () => undefined);
    if (d.removed.length || d.added.length) out.moments.push({ event, operation: op, kind: kind(ma.get(key), mb.get(key)), ...d,
      seen: seen(c => eventsIn(c.before, event).length !== eventsIn(c.after, event).length, b => b.command === op && /\bevents\b/.test(b.differ)) });
  }
  const ea = eventValues(base, texts), eb = eventValues(ir, texts);
  for (const key of keys(ea, eb)) {
    const [event, field, op] = key.split('|');
    if (!ea.has(key) || !eb.has(key)) continue;   // нового или исчезнувшего поля и публикации касаются другие разделы
    const d = delta(ea.get(key), eb.get(key), full);
    if (d.removed.length || d.added.length) out.eventFields.push({ event, field, operation: op, ...d,
      seen: seen(c => { const a = eventsIn(c.before, event), b = eventsIn(c.after, event); return a.length > 0 && a.length === b.length && !isDeepStrictEqual(a.map((e     ) => e.data?.[field]), b.map((e     ) => e.data?.[field])); },
        b => b.command === op && /\bevents\b/.test(b.differ) && b.differ.includes(field)) });
  }
  return out;
}

export const seenText = (s      ) => s.level === 'scenarios' ? `видно в сценариях: ${s.scenarios.map(x => `${x.scenario}${x.step ? ` (шаг ${x.step})` : ''}`).join(', ')}`
  : s.level === 'neighbours' ? `видно на соседних входах (${s.neighbours}), в сценариях — нет` : 'возможное влияние: ни один проверенный вход этого не показал';
const from = (x                                        ) => `${x.removed.join('; ') || '—'}  ⇒  ${x.added.join('; ') || '—'}`;
const affectsText = (a                         ) => [['вычисляемые поля', a.derived], ['инварианты', a.invariants], ['читают', a.operations], ['поля событий', a.events]]
  .filter(([, xs]) => xs.length).map(([t, xs]) => `${t}: ${(xs            ).join(', ')}`).join('; ');
// строки разделов — для текста и страницы
export function meaningRows(m         )                                                                                                            {
  const row = (head        , x                                                    , note = '') => ({ head, before: x.removed.join('; ') || '—', after: x.added.join('; ') || '—', ...(note ? { note } : {}), seen: seenText(x.seen) });
  return [
    { title: 'Права', rows: m.rights.map(r => row(`${r.operation}: ${r.kind === 'roles' ? 'роли' : 'условие для участника'}`, r)) },
    { title: 'Смысл полей', rows: m.fields.map(f => row(`${f.field}${f.operation ? ` — записывает ${f.operation}` : ' — вычисляемое'}${f.kind === 'changed' ? '' : f.kind === 'added' ? ' (раньше не записывала)' : ' (больше не записывает)'}`, f,
      [f.sameType ? 'тип поля прежний' : 'тип поля тоже изменился', affectsText(f.affects)].filter(Boolean).join('; '))) },
    { title: 'Когда публикуются события', rows: m.moments.map(e => row(`${e.event} — ${e.operation}`, e)) },
    { title: 'Откуда поля событий', rows: m.eventFields.map(e => row(`${e.event}.${e.field} — ${e.operation}`, e)) },
  ];
}
export const meaningText = (m         )           => meaningRows(m).flatMap(s => [`${s.title}: ${s.rows.length}`, ...s.rows.flatMap(r => [`  ${r.head}: ${from({ removed: [r.before], added: [r.after] })}`, ...(r.note ? [`    ${r.note}`] : []), `    ${r.seen}`])]);

// diff: права, смысл полей и моменты публикации (план после 1.23, этап E). Типы и таблицы при этом могут не измениться:
// сумма счёта теперь включает пени, событие уходит из другой ветки, проверку участника ослабили. Сравниваются выражения
// и ветки двух моделей (по дереву CEL, правила раскрыты), а не тексты. Запись поля и публикация — вместе с условием ветки:
// формулы двух веток, поменявшиеся местами, — другой смысл (ревью A–I, R2).
//   seen: scenarios — изменение видно в сценариях (наблюдение отличается именно этим); neighbours — на соседних входах;
//   possible — модели разные, но ни один вход этого не показал: возможное влияние, а не доказанное.
import { isDeepStrictEqual } from 'node:util';
import { dataChanged, evidenceOf,               } from './diff-behavior.js';
import { stepKey,                                } from './check.js';
import { branchesOf, createsOf, ownerOf, viewOwnerOf,         } from './lib.js';
import { branchEmissions, eventFieldSources } from './events.js';
import { freeIdentifiers } from './dependencies.js';
import { impact } from './impact.js';
import { canonicalExpr } from './plan-diff.js';

                                              
                                                                                                           
                                                                                                                              
// removed, added — чем значение вычислялось и чем теперь; sameType — тип поля прежний: по таблице и API изменения не видно
                                                                                                                                                            
                                                                                                             
                                                                                                                                                      
                                                                                                                             
                                                                                                                            

                                                                                               
// запись набора: как показать (от короткого текста к подробному) и ветки операции, где она действует
                                                        
                                 // каноническая запись ->
const canon = (e        ) => { try { return canonicalExpr(e); } catch { return e; } };
const written = (ir     , type        , e        , c      )         => c?.letSrc?.[e] ?? ir.exprSrc?.[type]?.[e] ?? e;
const put = (m                  , key        , id        , texts          , branch         ) => {
  const b = m.get(key) ?? new Map               (), e = b.get(id) ?? { texts, branches: new Set        () };
  if (branch !== undefined) e.branches.add(branch);
  b.set(id, e); m.set(key, b);
};

// разница двух наборов; одинаковый короткий текст по обе стороны (изменилось тело правила или условие соседней ветки) —
// показать подробнее
function delta(a                 , b                 ) {
  const removed = [...a ?? []].filter(([k]) => !b?.has(k)).map(([, e]) => e), added = [...b ?? []].filter(([k]) => !a?.has(k)).map(([, e]) => e);
  const show = (e       , other         ) => e.texts.find((t, i) => !other.some(o => (o.texts[i] ?? o.texts.at(-1)) === t)) ?? e.texts.at(-1) ;
  const branches = (es         ) => new Set(es.flatMap(e => [...e.branches]));
  return { removed: removed.map(e => show(e, added)), added: added.map(e => show(e, removed)), was: branches(removed), now: branches(added) };
}

// Когда действует ветка: её условие и условия веток раньше неё — выполняется первая подходящая. Раньше считаются только
// ветки, где значение другое (values — по ветке, пусто — не записывает); одно и то же во всех ветках — всегда
                                                                     
function wayOf(ir    , type        , c     , bs       , values          , i        )      {
  if (values.every(v => v === values[0])) return { id: null, short: '', long: '', raw: '' };
  const own = bs[i].when                      ;
  const prior = bs.slice(0, i).filter((b, j) => b.when && values[j] !== values[i]).map(b => b.when          );
  const say = (show                       ) => `, если ${[...(own ? [show(own)] : []), ...prior.map(e => `не (${show(e)})`)].join(' и ')}`;
  const show = (e        ) => written(ir, type, e, c);
  return { id: [own ? canon(own) : null, [...new Set(prior.map(canon))].sort()],
    short: own ? `, если ${show(own)}` : prior.length ? ', в остальных случаях' : '', long: own || prior.length ? say(show) : '', raw: own || prior.length ? say(e => e) : '' };
}

// поле <- операция <- выражения: set, creates (и copy) с условием записи, @derived
function values(ir    ) {
  const out = new Map             ();
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    for (const [f, e] of Object.entries        (a.derived ?? {})) put(out, `${an}.${f}|`, canon(e), [written(ir, an, e), e]);
    for (const [cn, c] of Object.entries     (a.commands)) {
                                                                                
      const bs = branchesOf(c)         , writes = new Map                   (), from = c.factory ? null : [...c.from].sort();
      const add = (field        , role        , i        , w       ) => {
        const key = `${field}|${role}`, list = writes.get(key) ?? bs.map(()          => []);
        list[i] .push(w); writes.set(key, list);
      };
      bs.forEach((b, i) => {
        for (const [f, e] of Object.entries        (b.set ?? {})) add(`${an}.${f}`, 'set', i, { expr: e });
        const made = createsOf(b)         ;
        for (const x of made) {
          const at = { ...(x.items !== undefined ? { items: x.items } : {}), ...(x.when ? { when: x.when } : {}), ...(x.as && made.filter(y => y.aggregate === x.aggregate).length > 1 ? { as: x.as } : {}) };
          for (const f of x.copy ?? []) add(`${x.aggregate}.${f}`, 'new', i, { expr: `self.${f}`, ...at });
          for (const [f, e] of Object.entries        (x.set ?? {})) add(`${x.aggregate}.${f}`, 'new', i, { expr: e, ...at });
        }
      });
      for (const [key, perBranch] of writes) {
        const [field, role] = key.split('|'), ids = (w       ) => [canon(w.expr), w.when ? canon(w.when) : null, w.as ?? null, ...(w.items !== undefined ? [canon(w.items)] : [])];
        const same = perBranch.map(ws => (ws.length ? JSON.stringify(ws.map(ids)) : ''));
        perBranch.forEach((ws, i) => {
          if (!ws.length) return;
          const way = wayOf(ir, an, c, bs, same, i);
          for (const w of ws) {
            const text = (tail        , show                       ) => `${show(w.expr)}${tail}${w.when ? `${tail ? ' и' : ', если'} ${show(w.when)}` : ''}${w.as ? ` (создаётся ${w.as})` : ''}${w.items !== undefined ? ` (для каждого из ${show(w.items)})` : ''}`;
            const show = (e        ) => written(ir, an, e, c), raw = text(way.raw, e => e);
            put(out, `${field}|${an}.${cn}`, JSON.stringify([role, from, way.id, ...ids(w)]), [text(way.short, show), text(way.long, show), raw, `${from?.join(', ') ?? 'создание'}: ${raw}`], i);
          }
        });
      }
    }
  }
  return out;
}
// кто может: роли и условия, где участвует сам участник (проверки, отбор представления)
function rights(ir    ) {
  const roles = new Map                  (), conditions = new Map             (), errors = new Map                     ();
  const personal = (e        ) => { try { return freeIdentifiers(e).some(x => x.name === 'actor'); } catch { return false; } };
  const add = (op        , actors                      , type        , list                                    , c      ) => {
    roles.set(op, actors ?? []);
    for (const g of list) if (g.expr && personal(g.expr)) {
      put(conditions, op, canon(g.expr), [written(ir, type, g.expr, c), g.expr]);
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
// когда публикуется: команда, исходные статусы, условие ветки (и веток раньше неё), результат, о какой записи
function moments(ir    ) {
  const out = new Map             ();
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands)) {
    const bs = branchesOf(c)         ;
    const all = bs.map(b => branchEmissions(an, b).map(e => {
      const created = e.created ? (createsOf(b)         ).find(x => x.aggregate === e.about && (x.emits ?? []).includes(e.event)) : undefined;
      return { ...e, when: created?.when                      , to: b.to ?? null };
    }));
    for (const event of new Set(all.flat().map(e => e.event))) {
      const mine = all.map(es => es.filter(e => e.event === event)), idOf = (e                             ) => [e.when ? canon(e.when) : null, e.to, e.about];
      const same = mine.map(es => (es.length ? JSON.stringify(es.map(idOf)) : ''));
      mine.forEach((es, i) => {
        const way = wayOf(ir, an, c, bs, same, i);
        for (const e of es) {
          const text = (tail        , show                       ) => `${c.factory ? 'создание' : c.from.join(', ')} → ${e.to ?? 'статус не меняется'}${tail}${e.when ? `${tail ? ' и' : ', если'} ${show(e.when)}` : ''}${e.created ? `, о записи ${e.about}` : ''}`;
          const show = (x        ) => written(ir, an, x, c);
          put(out, `${event}|${an}.${cn}`, JSON.stringify([c.factory ? null : [...c.from].sort(), way.id, ...idOf(e)]), [text(way.short, show), text(way.long, show), text(way.raw, x => x)], i);
        }
      });
    }
  }
  return out;
}
// откуда поле события — с условием ветки, если ветки публикуют его из разных мест
function eventValues(ir    ) {
  const out = new Map             ();
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands)) {
    const bs = branchesOf(c)         , groups = new Map                                              ();
    for (const s of eventFieldSources(ir, an, cn)) groups.set(`${s.event}|${s.field}`, [...groups.get(`${s.event}|${s.field}`) ?? [], s]);
    const idOf = (s                                              ) => (s.expr ? canon(s.expr) : `${s.source}:${s.about}.${s.name ?? ''}`);
    for (const [key, list] of groups) {
      // ветка без публикации значение не задаёт: когда событие публикуется — раздел выше
      const ids = bs.map((_, i) => list.filter(s => s.branch === i).map(idOf).join('\n'));
      for (const s of list) {
        const way = wayOf(ir, an, c, bs, ids.map(v => v || ids[s.branch] ), s.branch);
        const text = (show                       ) => s.expr ? show(s.expr) : s.source === 'input' ? `параметр ${s.name ?? s.field}` : `${s.about}.${s.name ?? 'id'}`;
        const short = text(e => written(ir, an, e, c));
        put(out, `${key}|${an}.${cn}`, JSON.stringify([way.id, idOf(s)]), [short + way.short, short + way.long, text(e => e) + way.raw], s.branch);
      }
    }
  }
  return out;
}

// что исполнил сценарий (шаг) в каждой версии: операции с ветками, вложенные вызовы — тоже (check.ts: executedOf)
                                                                                                 
export function meaningDiff(base    , ir    , files                   , changed           , behavior           , executed           )          {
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
  // Различие — от этого изменения, если сценарий прошёл изменённую ветку этой операции (сам или вложенным вызовом) и из
  // изменений того же поля или события прошёл только его. Прошёл несколько — которое из них видно, не установить
  // соседний вход — то же наблюдение, что и у сценария, и то же правило отнесения; шаг, который не выполнен хотя бы в
  // одной версии, о полях и событиях ничего не говорит
  const nearBy = (hit                                     ) => (d                                 ) => {
    const e = evidenceOf(d);
    return !!e && hit({ scenario: d.scenario, ...e }, d.command);
  };
  const both = (hit                                     )       => seen(hit, nearBy(hit));
                                        
  const ranIn = (c         , op        , d       )          => {
    const key = c.step === undefined ? c.scenario : stepKey(c.scenario, c.step);
    if (c.ran) return c.ran.base.some(r => r.operation === op && d.was.has(r.branch)) || c.ran.current.some(r => r.operation === op && d.now.has(r.branch));
    if (!executed) return operations.get(`${c.scenario}|${c.step ?? ''}`) === op;
    const hit = (m                            , branches             ) => (m.get(key) ?? []).some(r => r.operation === op && branches.has(r.branch));
    return hit(executed.base, d.was) || hit(executed.current, d.now);
  };
  const only = (deltas                    , group        , op        ) => {
    const rivals = [...deltas].filter(([k]) => k.startsWith(`${group}|`)).map(([k, d]) => [k.slice(group.length + 1), d]         );
    return (c         ) => { const ran = rivals.filter(([o, d]) => o && ranIn(c, o, d)); return ran.length === 1 && ran[0] [0] === op; };
  };
  const deltasOf = (a                  , b                  , skip                           = () => false) => new Map(keys(a, b).filter(k => !skip(k))
    .map(k => [k, delta(a.get(k), b.get(k))]         ).filter(([, d]) => d.removed.length || d.added.length));
  const keys = (a                      , b                      ) => [...new Set([...a.keys(), ...b.keys()])];
  const inBoth = (op        ) => [base, ir].every(m => { const [t, n] = op.split('.'); const a      = m.aggregates[t]; return a && (n === 'read' ? a.read : a.commands[n] ?? a.views?.[n]); });
  const kind = (a         , b         ) => (a === undefined ? 'added'          : b === undefined ? 'removed'          : 'changed'         );

  // ---------- права ----------
  const ra = rights(base), rb = rights(ir), out          = { rights: [], fields: [], moments: [], eventFields: [] };
  const errorOf = (x         ) => (x       )?.error                      ;
  const refusal = (op        , errors             ) => seen((c, o) => o === op && errorOf(c.before) !== errorOf(c.after) && [c.before, c.after].some(x => errors.has(errorOf(x) ?? '')),
    d => { const a = d.base[d.step - 1], b = d.current[d.step - 1]; return d.command === op && a !== b && [a, b].some(x => [...errors].some(e => x === `отказ ${e}`)); });
  for (const op of keys(ra.roles, rb.roles)) {
    if (!inBoth(op)) continue;   // операция появилась или исчезла целиком — об этом разделы переходов и API
    const a = ra.roles.get(op) , b = rb.roles.get(op) , removed = a.filter(x => !b.includes(x)), added = b.filter(x => !a.includes(x));
    if (removed.length || added.length) out.rights.push({ operation: op, kind: 'roles', removed, added, seen: refusal(op, new Set(['ActorNotAllowed'])) });
    const d = delta(ra.conditions.get(op), rb.conditions.get(op));
    if (d.removed.length || d.added.length) out.rights.push({ operation: op, kind: 'condition', removed: d.removed, added: d.added, seen: refusal(op, new Set([...ra.errors.get(op) ?? [], ...rb.errors.get(op) ?? []])) });
  }

  // ---------- смысл полей ----------
  const va = values(base), vb = values(ir);
  const fieldDef = (m    , f        ) => { const [t, n] = f.split('.'), a      = m.aggregates[t]; return a && (a.fields[n] ?? (a.derived?.[n] !== undefined ? 'derived' : undefined)); };
  // значение поля этого вида записей в наблюдении: состояния, созданные, прочитанная запись
  const valuesIn = (x     , t        , f        , op        ) => x && !x.error ? [Object.entries     (x.states?.[t] ?? {}).map(([id, s]) => [id, s?.[f]]),
    (x.created ?? []).filter((c     ) => c.type === t).map((c     ) => c.state?.[f]), op === `${t}.read` ? x.state?.[f] : null] : undefined;
  const df = deltasOf(va, vb);
  for (const [key, d] of df) {
    const [field, op] = key.split('|'), x = fieldDef(base, field), y = fieldDef(ir, field);
    if (x === undefined || y === undefined || (op && !inBoth(op))) continue;
    const mine = op ? only(df, field, op) : () => true;   // @derived — у любой операции
    const [t, f] = field.split('.'), uses = impact(ir, field, new Map()).affected;
    const names = (k          ) => [...new Set(uses.filter(u => k.includes(u.kind) && u.target !== op && (!k.includes('command') || u.via.includes('reads'))).map(u => u.target))];
    const derived = names(['derived']), carried = new Set([field, ...derived]);
    const events = [...new Set(Object.entries     (ir.aggregates).flatMap(([an, a]) => Object.keys(a.commands).flatMap(cn => eventFieldSources(ir, an, cn)
      .filter(s => (s.source === 'field' || s.source === 'derived') && carried.has(`${s.about}.${s.name ?? s.field}`)).map(s => `${s.event}.${s.field}`))))];
    out.fields.push({ field, operation: op, kind: kind(va.get(key), vb.get(key)), sameType: isDeepStrictEqual(x, y), removed: d.removed, added: d.added,
      affects: { derived, invariants: names(['invariant', 'check']), operations: names(['command', 'view', 'read']), events },
      seen: both((c, o) => { const a = valuesIn(c.before, t, f, o), b = valuesIn(c.after, t, f, o); return !!a && !!b && !isDeepStrictEqual(a, b) && mine(c); }) });
  }

  // ---------- события: когда и с чем ----------
  // отказ в одной из версий — изменение прав или проверок, а не публикации
  const published = (c         , event        ) => [c.before, c.after].every((x     ) => x && !x.error && !x.ensures)
    ? [c.before, c.after].map((x     ) => (x.events ?? []).filter((e     ) => e.name === event)) : undefined;
  const ma = moments(base), mb = moments(ir);
  const dm = deltasOf(ma, mb);
  for (const [key, d] of dm) {
    const [event, op] = key.split('|'), mine = only(dm, event, op);
    if (!base.events?.[event] || !ir.events?.[event] || !inBoth(op)) continue;
    out.moments.push({ event, operation: op, kind: kind(ma.get(key), mb.get(key)), removed: d.removed, added: d.added,
      seen: both(c => { const p = published(c, event); return !!p && p[0] .length !== p[1] .length && mine(c); }) });
  }
  const ea = eventValues(base), eb = eventValues(ir);
  // нового или исчезнувшего поля и публикации касаются другие разделы
  const de = deltasOf(ea, eb, k => !ea.has(k) || !eb.has(k));
  for (const [key, d] of de) {
    const [event, field, op] = key.split('|'), mine = only(de, `${event}|${field}`, op);
    out.eventFields.push({ event, field, operation: op, removed: d.removed, added: d.added,
      seen: both(c => { const p = published(c, event); return !!p && dataChanged(p[0] , p[1] , field) && mine(c); }) });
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

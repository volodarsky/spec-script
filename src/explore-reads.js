// Поиск входа, на котором мутация представления или правила чтения даёт другой ответ (explore --mutants, M1 плана 1.49).
// Начинаем с готовых сценариев запроса или чтения и меняем то, что читает условие: роль, участника, параметр у границы, время,
// поле записи или связанной с ней, а ещё добавляем вторую запись. Найденное проверяется целиком: черновик проходит на
// модели и падает на мутации — иначе он не доказательство.
import { isDeepStrictEqual } from 'node:util';
import { parse } from '@marcbachmann/cel-js';
import { stringify } from 'yaml';
import { loadScenarioSet, observeRead, scenarioFailures,                      } from './check.js';
                                                   
import { reportFor } from './diagnostics.js';
import { OUTSIDER } from './explore-inputs.js';
import { DEFAULT_AT, idKinds, idNumber, idPrefixes, nextId, resolveScenarioIds,                                                           } from './lib.js';

                                             
                                                                           
                                                                                                                                                                                                                                                                       
                                                                                                      

/** Где мутация: представление (view) или правило чтения вида. */
export function mutantRead(ir    , id        )                                              {
  const [type, part] = id.slice(id.indexOf(':') + 1).split('.'), name = part?.replace(/[:#].*$/, ''), a = ir.aggregates[type];
  return a?.views?.[name] ? { type, view: name } : a && name === '@readGuard' ? { type } : undefined;
}

                                                                                                                                     
// что читает условие: поля записей по видам, параметры, литералы
function readsOf(ir    , type        , view     , exprs          )        {
  const out        = { records: new Map(), params: new Set(), literals: [], actor: false, now: false };
  const owner = (n     )                     => {
    if (n?.op === 'id') return n.args === 'self' ? type : (ir.aggregates[type].relations?.[n.args] ?? view?.relations?.[n.args])?.aggregate;
    if (n?.op === '.') { const o = owner(n.args[0]); return o && ir.aggregates[o]?.relations?.[n.args[1]]?.aggregate; }
  };
  const field = (t        , f        ) => { if (ir.aggregates[t].fields[f]) (out.records.get(t) ?? out.records.set(t, new Set()).get(t) ).add(f); };
  const walk = (n     )       => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== 'object') return;
    if (n.op === 'value') { if (typeof n.args === 'string') out.literals.push(n.args); else if (typeof n.args === 'bigint') out.literals.push(Number(n.args)); return; }
    if (n.op === 'id') { if (n.args === 'now') out.now = true; if (n.args === 'actor') out.actor = true; return; }
    if (n.op === '.') {
      if (n.args[0]?.op === 'id' && n.args[0].args === 'input') out.params.add(n.args[1]);
      const o = owner(n.args[0]);
      if (o) field(o, n.args[1]);
      // связь ведёт к записи по полю-ссылке: его смена — смена владельца
      if (n.args[0]?.op === 'id') { const r = ir.aggregates[type].relations?.[n.args[0].args]; if (r?.field) field(type, r.field); }
      return walk(n.args[0]);
    }
    walk(n.args);
  };
  for (const e of exprs) walk(parse(e).ast);
  return out;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/, MOMENT = /^\d{4}-\d{2}-\d{2}T/;
// соседние значения: число ±1, день ±1, момент ±1 секунда и ±1 минута
function near(v         )            {
  if (typeof v === 'number') return Number.isSafeInteger(v) ? [v, v - 1, v + 1] : [v];
  if (typeof v === 'bigint') return [v, v - 1n, v + 1n];
  if (typeof v !== 'string') return v === undefined || v === null ? [] : [v];
  const at = Date.parse(v), iso = (ms        ) => new Date(ms).toISOString();
  if (DATE.test(v)) return [v, iso(at - 864e5).slice(0, 10), iso(at + 864e5).slice(0, 10)];
  if (MOMENT.test(v) && Number.isFinite(at)) return [v, ...[-1000, 1000, -60000, 60000].map(d => iso(at + d).replace('.000Z', 'Z'))];
  return [v];
}
const fits = (f     , v         ) => f.type === 'int' ? (typeof v === 'bigint' || Number.isSafeInteger(v)) && !(f.type === 'int' && f.unsigned && Number(v) < 0)
  : f.type === 'enum' ? (f.values ?? []).includes(v) : f.type === 'boolean' ? typeof v === 'boolean'
  : f.type === 'plainDate' ? typeof v === 'string' && DATE.test(v) : f.type === 'utcDateTime' || f.type === 'offsetDateTime' ? typeof v === 'string' && MOMENT.test(v)
  : f.type === 'string' || String(f.type).startsWith('ref:') ? typeof v === 'string' : false;

const shown = (v         ) => v === undefined ? 'нет' : v === OUTSIDER ? 'посторонний' : JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? String(x) : x));

function editsOf(ir    , where                                 , sc          , world                                      , r       )         {
  const { type, view } = where, v = view ? (ir.aggregates[type]       ).views[view] : undefined, act = (sc.query ?? sc.read) , out         = [], seen = new Set        ();
  const add = (order        , text        , apply               ) => { if (!seen.has(text)) { seen.add(text); out.push({ order, text, apply }); } };
  const pool = new Set         (r.literals), args = (sc.query?.args ?? {})        ;
  for (const p of r.params) if (args[p] !== undefined) [args[p]].flat().forEach(x => pool.add(x));
  for (const [t, fs] of r.records) for (const rec of Object.values(world[t] ?? {})) for (const f of fs) [rec[f]].flat().forEach(x => { if (x !== undefined && typeof x !== 'object') pool.add(x); });
  if (act.at) pool.add(act.at);
  const values = [...pool].flatMap(near);
  // участник и роль
  const actors           = v?.actors ?? (ir.aggregates[type]       ).read?.actors ?? [];
  for (const role of actors) if (role !== act.actor && role !== 'System') add(1, `роль: ${role} вместо ${act.actor}`, x => { (x.query ?? x.read) .actor = role; });
  if (r.actor) {
    const ids = new Set        ([OUTSIDER]);
    for (const [t, fs] of r.records) for (const rec of Object.values(world[t] ?? {})) for (const f of fs) if (f !== ir.aggregates[t].stateField && f !== 'id' || t === type) [rec[f]].flat().forEach(x => { if (typeof x === 'string' && !DATE.test(x) && !MOMENT.test(x)) ids.add(x); });
    for (const id of ids) if (id !== act.as) add(1, `участник: ${shown(id)} вместо ${shown(act.as)}`, x => { (x.query ?? x.read) .as = id; });
  }
  // параметры: значения, с которыми их сравнивают, и соседи; необязательный — без него
  for (const p of r.params) {
    const f = v?.params?.[p];
    if (!f) continue;
    if (f.optional && args[p] !== undefined) add(2, `${p}: нет вместо ${shown(args[p])}`, x => { delete (x.query .args        )[p]; });
    for (const x of new Set([...values, ...(f.values ?? []), ...(f.type === 'boolean' ? [true, false] : [])])) if (fits(f, x) && x !== args[p]) add(2, `${p}: ${shown(x)} вместо ${shown(args[p])}`, y => { (y.query .args        )[p] = x; });
  }
  if (r.now) for (const t of values) if (typeof t === 'string' && MOMENT.test(t) && t !== act.at) add(2, `время: ${t}`, x => { (x.query ?? x.read) .at = t; });
  // поля записей из given; связанная запись, которой в given нет, — образец, менять нечего
  const variants = (t        , f        , cur         )            => {
    const d      = ir.aggregates[t].fields[f];
if (d.type === 'list') {
      const of = String(d.of?.type ?? ''), xs = new Set         ([...(act.as ? [act.as] : []), ...[...pool].filter(x => fits({ ...d.of, type: of }, x) && !(typeof x === 'string' && (DATE.test(x) || MOMENT.test(x)) && of !== 'plainDate'))]);
      return of === 'model' || !of ? [] : [[], ...[...xs].map(x => [x]), ...(Array.isArray(cur) ? [...xs].filter(x => !cur.includes(x)).map(x => [...cur, x]) : [])];
    }
    // ссылка — на запись, которая есть, на участника сценария или на того, кого нет
    if (String(d.type).startsWith('ref:')) return [...(d.optional && cur !== undefined ? [undefined] : []), ...Object.keys(world[d.type.slice(4)] ?? {}), ...(d.type.slice(4) === ir.participant || !world[d.type.slice(4)] ? [act.as, OUTSIDER].filter(x => x !== undefined) : [])];
    return [...(d.optional && cur !== undefined ? [undefined] : []), ...(d.values ?? []), ...(d.type === 'boolean' ? [true, false] : []), ...values, ...(act.as ? [act.as] : []), OUTSIDER].filter(x => x === undefined || fits(d, x));
  };
  for (const [t, fs] of r.records) for (const [i, rec] of (sc.given[t] ?? []).entries()) {
    const full = world[t]?.[rec.id          ] ?? rec;
    for (const f of fs) if (f !== 'id') for (const x of variants(t, f, full[f])) if (!isDeepStrictEqual(x, full[f]))
      add(3, `${t} ${full.id ?? ''}: ${f} — ${shown(x)} вместо ${shown(full[f])}`, y => { const at = y.given[t][i]; if (x === undefined) delete at[f]; else at[f] = structuredClone(x); });
  }
  // вторая запись: копия первой с другим id и одним отличием — видна ли она рядом
  const own = sc.given[type] ?? [], full = own.length ? world[type]?.[own[0].id          ] ?? own[0] : undefined;
  if (view && full) for (const f of r.records.get(type) ?? []) if (f !== 'id') for (const x of variants(type, f, full[f])) if (x !== undefined && !isDeepStrictEqual(x, full[f])) {
    const kind = idKinds(ir)[type], id = kind === 'text' ? `${full.id}_2` : nextId(kind, Object.keys(world[type] ?? {}));
    add(4, `ещё ${type} ${id}: ${f} — ${shown(x)}`, y => { y.given[type].push({ ...structuredClone(own[0]), id, [f]: structuredClone(x) }); });
  }
  return out.sort((a, b) => a.order - b.order);
}

                                  
const answerOf = (out     )         => out.error ? { error: out.error } : out.state ? { state: out.state } : out.items || out.rows ? { rows: out.items ?? out.rows, ...(out.more ? { more: true } : {}) } : { ids: out.ids, ...(out.more ? { more: true } : {}) };
const answerText = (a        ) => a.error ? `отказ ${a.error}` : a.state ? `видит ${a.state.id}` : a.rows ? `строк: ${a.rows.length} ${shown(a.rows).slice(0, 160)}` : `видит ${a.ids.length ? a.ids.join(', ') : 'ничего'}`;

// then по ответу модели — самое короткое, что отличает его от ответа мутанта
function thenOf(ir    , type        , view     , a        , b        )       {
  if (a.error) return { error: a.error };
  if (a.state) { const s = ir.aggregates[type].stateField; return { [type]: { id: a.state.id, [s]: a.state[s] } }; }
  if (a.ids) return { ids: a.ids };
  const rows = a.rows.map((r      , i        ) => { const o = b.rows?.length === a.rows.length ? b.rows[i] : undefined, ks = Object.keys(r).filter(k => o && !isDeepStrictEqual(o[k], r[k])); return Object.fromEntries((ks.length ? ks : Object.keys(r).slice(0, 1)).map(k => [k, r[k]])); });
  return view.single ? { result: rows[0] } : { rows };
}

                                                                                  
// готовые сценарии запроса или чтения — с них начинается поиск
function casesOf(ir    , { type, view }                                 , files                   )         {
  for (const f of files) resolveScenarioIds(ir, f);   // «visit_1» → настоящий id, на месте
  return files.flatMap(f => f.scenarios.map((sc, i) => ({ sc: sc            , raw: f.rawScenarios?.[i]                    , point: f.points[i]                           , f })))
    .filter(x => view ? x.sc.query?.view === view && ir.aggregates[type].views[view] && !x.sc.query.count : x.sc.read?.type === type);
}
const editsFor = (ir    , where                                 , x      , reads       )         => {
  let world     ;
  try { world = observeRead(ir, structuredClone(x.sc), x.point).world; } catch { return []; }
  return editsOf(ir, where, x.sc, world, reads);
};
// два отличия сразу: порядок не важен, второе — не раньше первого; поле записи и копия этой записи — не пара
const apart = (a      , b      ) => !(a.order >= b.order && !(a.order === 1 && b.order === 1 && a.text < b.text) || a.order === 3 && b.order === 4);
// черновик: сценарий x, изменённый до sc, с ответом a
function bodyOf(ir    , { type, view }                                 , x      , sc          , then      , a        , id        )       {
  const act = (sc.query ?? sc.read) , base = (x.sc.query ?? x.sc.read) , rawAct = (x.raw?.[view ? 'query' : 'read'] ?? {})        , touched = !isDeepStrictEqual(sc.given, x.sc.given);
  const head       = view ? { ...rawAct, [view]: isDeepStrictEqual(act, { ...base, actor: act.actor, as: act.as, at: act.at }) && rawAct[view] !== undefined ? rawAct[view] : (act       ).args } : { ...rawAct };
  head.by = act.actor;
  for (const k of ['as', 'at']         ) if (act[k] !== base[k]) head[k] = act[k];
  // id записи — как пишет автор: visit_1, а не ключ базы
  const kinds = idKinds(ir), prefix = idPrefixes(ir), written = (t        , id         ) => { const k = prefix[t] && idNumber(kinds[t], String(id)); return k ? `${prefix[t]}_${k}` : id; };
  if (then.ids) then.ids = (then.ids             ).map(i => written(type, i));
  else if (a.state) (then[type]        ).id = written(type, a.state.id);
  const given = (t        , r      ) => (r.id === undefined ? r : { ...r, id: written(t, r.id) });
  return { id, section: x.sc.section, title: `Черновик: ${x.sc.title}`,
    given: touched || !x.raw ? Object.fromEntries(Object.entries(sc.given).map(([t, rs]) => [t, rs.length === 1 ? given(t, rs[0]) : rs.map(r => given(t, r))])) : x.raw.given, [view ? 'query' : 'read']: head, then };
}

                                                                                                                                                                                
/** Входы запроса или чтения, на которых прогон показывает ещё не показанное (coverage --suggest): сначала одно отличие от готового
 *  сценария, затем два — и только для того, что одним не нашлось. look исполняет чтение и называет показанное. */
export function exampleReads(ir    , where                                 , files                   , goals             , budget        ,
  look                                                       )                                                                {
  const a      = ir.aggregates[where.type], v = where.view ? a.views[where.view] : undefined, cases = casesOf(ir, where, files), left = new Set(goals), examples                = [];
  const reads = readsOf(ir, where.type, v, [...(v ? v.guards ?? [] : (a.read?.guards ?? []).map((expr        ) => ({ expr }))).map((g     ) => g.expr), ...(v?.filter ? [v.filter] : [])]);
  let tried = 0;
  const attempt = (x      , edits        ) => {
    const sc = edited(x.sc, edits);
    tried++;
    let r                                       ;
    try { r = look(() => answerOf(observeRead(ir, sc, x.point).out)); } catch { return; }   // данные невозможны — не пример
    const hit = [...goals].filter(g => r.shown.has(g));
    if (!hit.some(g => left.has(g))) return;
    hit.forEach(g => left.delete(g));
    const act      = sc.query ?? sc.read;
    examples.push({ scenario: x.sc.id, section: x.sc.section, edits: edits.map(e => e.text), goals: hit, model: answerText(r.value), refused: !!r.value.error,
      request: `${where.view ? `${where.view} ${shown(act.args ?? {})}` : `чтение ${where.type} ${shown(act.id)}`} — ${act.actor}${act.as === undefined ? '' : ` (${act.as})`}, ${act.at ?? DEFAULT_AT}`,
      body: id => bodyOf(ir, where, x, sc, thenOf(ir, where.type, v, r.value, {}), r.value, id) });
  };
  const singles = cases.map(x => ({ x, edits: editsFor(ir, where, x, reads) })), limit = budget * 10;
  for (const { x, edits } of singles) for (const e of edits.slice(0, limit)) if (left.size) attempt(x, [e]);
  for (const { x, edits } of singles) {
    const end = tried + limit;
    for (const a of edits) for (const b of edits) if (left.size && tried < end && apart(a, b)) attempt(x, [a, b]);
  }
  return { tried, scenarios: cases.length, examples };
}

export function searchReads(ir    , mutant    , where                                 , files                   , id        , exprs          , budget        , n        )             {
  const { type, view } = where, v = view ? (ir.aggregates[type]       ).views[view] : undefined;
  const cases = casesOf(ir, where, files);
  if (!cases.length) return { tried: 0, scenarios: 0, reason: `у ${view ? `${type}.${view}` : `чтения ${type}`} нет сценария: напишите хотя бы один — поиск начнёт с него` };
  const reads = readsOf(ir, type, v, exprs);
  let tried = 0, unconfirmed                    ;
  const run = (sc          , point              ) => {
    tried++;
    try {
      const a = answerOf(observeRead(ir, sc, point).out), b = answerOf(observeRead(mutant, sc, point).out);
      return isDeepStrictEqual(a, b) ? undefined : { a, b };
    } catch { return; }   // данные невозможны (инвариант, ссылка) или условие не вычисляется — не пример
  };
  const confirmed = (x      , edits        )                          => {
    const sc = edited(x.sc, edits), d = run(sc, x.point);
    if (!d) return;
    const act = (sc.query ?? sc.read) , body = bodyOf(ir, where, x, sc, thenOf(ir, type, v, d.a, d.b), d.a, `${x.sc.id}~mutant-${n}`);
    const section = (x.f       ).sections?.[x.sc.section] ?? { title: x.sc.section };
    const filled = stringify({ title: 'Черновик', sections: { [x.sc.section]: section }, scenarios: [body] }, { lineWidth: 0 });
    // целиком: загрузчик, прогон на модели и на мутации; падать мутация должна на этом сценарии
    const path = 'draft.scenarios.yaml', inner = reportFor('coverage', true), loaded = loadScenarioSet(inner, [path], ir, new Map([[path, filled]])), bad = inner.diagnostics.find(y => y.severity === 'error');
    if (bad) { unconfirmed = bad.message; return; }
    if (scenarioFailures(ir, loaded).length) { unconfirmed = 'черновик не проходит на модели'; return; }
    if (!scenarioFailures(mutant, loaded).includes(body.id          )) { unconfirmed = 'различие не выражается ожиданиями сценария'; return; }
    const draft = [`# черновик explore: мутант отличим: ${id}`, `# модель: ${answerText(d.a)}`, `# мутант: ${answerText(d.b)}`, '# then — ответ текущей модели, а не требование: верно ли это поведение, решает человек', stringify([body], { lineWidth: 0 })].join('\n');
    const action = { command: view ?? '@readGuard', args: view ? ((act       ).args ?? {})         : { id: (act       ).id }, actor: act.actor, ...(act.as !== undefined ? { as: act.as } : {}), at: act.at ?? DEFAULT_AT };
    return { scenario: x.sc.id, action, input: edits.map(e => e.text), model: answerText(d.a), mutant: answerText(d.b), ...(edits.length ? {} : { weakThen: true          }), draft, filled, id: body.id          , loaded };
  };
  // 0: готовый пример уже различает, а then этого не проверяет; затем одно отличие, затем два
  for (const x of cases) if (run(x.sc, x.point)) { const f = confirmed(x, []); if (f) return { tried, scenarios: cases.length, finding: f }; }
  const singles = cases.map(x => ({ x, edits: editsFor(ir, where, x, reads) }));
  const limit = budget * 10;
  for (const { x, edits } of singles) for (const e of edits.slice(0, limit)) if (run(edited(x.sc, [e]), x.point)) { const f = confirmed(x, [e]); if (f) return { tried, scenarios: cases.length, finding: f }; }
  const end = tried + limit * cases.length;
  for (const { x, edits } of singles) for (const a of edits) for (const b of edits) {
    if (!apart(a, b)) continue;
    if (tried >= end) break;
    if (run(edited(x.sc, [a, b]), x.point)) { const f = confirmed(x, [a, b]); if (f) return { tried, scenarios: cases.length, finding: f }; }
  }
  return { tried, scenarios: cases.length, ...(unconfirmed ? { reason: `вход, который различает, есть, но черновик не подтвердился: ${unconfirmed}` } : {}) };
}
const edited = (sc          , edits        )           => { const x = structuredClone(sc); for (const e of edits) e.apply(x); return x; };

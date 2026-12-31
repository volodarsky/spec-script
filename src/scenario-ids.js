import { createsOf, branchesOf } from './lib.js';
// Обход сценария и образца по типам модели: где стоит id агрегата и какого вида.
// Один обход — для проверки записи id (src/lib.ts) и для переписывания id в файлах (src/migrate-ids.ts):
// первая читает разобранный YAML (обычные значения), вторая — узлы YAML с позициями в тексте; разницу скрывает Access.
//   Вид id задаёт модель: поле id, @ref, @refs, параметр-ссылка, when.on, then.ids, read.
//   Остальные строки (поле события без @ref, получатель уведомления, as) посещаются без вида.

                         
                                                                                                   
                                                                                     
                                                                                               
  
// обычные значения (разобранный YAML, образцы из IR)
export const plain                  = {
  map: n => (n && typeof n === 'object' && !Array.isArray(n) ? Object.entries(n          ) : undefined),
  seq: n => (Array.isArray(n) ? n : undefined),
  scalar: n => (typeof n === 'string' || typeof n === 'number' ? n : undefined),
};

// id, созданный командой сценария: вид, фабрика ли, и чей это потомок (id агрегата команды в given)
                                                                                                                // count — сколько записей вида создаёт одна ветка
                   
                                                                        
                                                                                                   
                                                                                                            
                                                                                  
                                                                                                                                     
                                                                                    
                                                                                              
  
                                                                                                

const refOf = (f     )                     => (typeof f?.type === 'string' && f.type.startsWith('ref:') ? f.type.slice(4) : undefined);
const listRef = (f     )                     => (f?.type === 'list' ? refOf(f.of) : undefined);

// Тип параметра команды или представления: @ref, связь по параметру (@ref у параметра), запись параметра в поле-ссылку.
export function paramField(ir     , owner        , op     , p        )      {
  const f = op.params?.[p];
  if (refOf(f) || listRef(f)) return f;
  for (const r of Object.values     (op.relations ?? {})) if (r.param === p) return r.many ? { type: 'list', of: { type: `ref:${r.aggregate}` } } : { type: `ref:${r.aggregate}` };
  const sets                                     = [];
  for (const b of op.branches ?? []) {
    if (b.set) sets.push([owner, b.set]);
    for (const cr of createsOf(b)) if (cr.set) sets.push([cr.aggregate, cr.set]);
  }
  for (const [a, set] of sets) for (const [field, expr] of Object.entries(set)) {
    const fd = ir.aggregates[a]?.fields[field], e = String(expr).replace(/\s+/g, '');
    if (e === `input.${p}` && (refOf(fd) || listRef(fd))) return fd;
    if (e === `[input.${p}]` && listRef(fd)) return fd.of;
  }
  return f;
}

export function idWalker   (ir     , A           , visit          ) {
  const agg = (t        ) => ir.aggregates[t];
  const at = (c     , key                 )      => ({ ...c, where: typeof key === 'number' ? `${c.where}[${key}]` : `${c.where}.${key}` });
  const scalar = (n               , c     , type         ) => {
    const v = A.scalar(n);
    if (v === undefined || (!type && typeof v !== 'string')) return;
    if (type && c.seen) (c.seen[type] ??= new Set()).add(String(v));
    visit(n     , v, type, c);
  };
  const untyped = (n               , c     )       => {
    const s = A.seq(n), m = A.map(n);
    if (s) s.forEach((x, i) => untyped(x, at(c, i)));
    else if (m) for (const [k, v] of m) untyped(v, at(c, k));
    else scalar(n, c);
  };
  // значение поля по его типу в модели
  const value = (n               , f     , c     )       => {
    const r = refOf(f), s = A.seq(n);
    if (r) return scalar(n, c, r);
    if (f?.type === 'list' && s) return s.forEach((x, i) => value(x, f.of, at(c, i)));
    if (f?.type === 'model' && A.map(n)) return fields(n, ir.types?.[f.model] ?? {}, c);
    untyped(n, c);
  };
  // поля агрегата (own — его вид: поле id), структуры или события
  const fields = (n               , fs                     , c     , own         )       => {
    for (const [k, v] of A.map(n) ?? []) {
      if (own && k === 'id') scalar(v, at(c, k), own);
      else if (fs[k]) value(v, fs[k], at(c, k));
      else untyped(v, at(c, k));
    }
  };
  const get = (n               , k        ) => A.map(n)?.find(([key]) => key === k)?.[1];
  const typed = (n               ) => (A.map(n) ?? []).filter(([k]) => /^[A-Z]/.test(k));
  const each = (n               , fn                ) => { const s = A.seq(n); if (s) s.forEach(fn); else if (n !== undefined && n !== null) fn(n); };
  const ownerOf = (kind                      , name        ) => Object.keys(ir.aggregates).find(a => agg(a)[kind]?.[name]);

  // сценарий в том виде, как он записан в YAML: { id, given, when | query | read, then }
  function scenario(sc   ) {
    const sid = String(A.scalar(get(sc, 'id')) ?? '?');
    const seen                              = {}, before = { seen };
    const c = (where        , extra               = {})      => ({ scenario: sid, where, ...extra });
    const given                              = {}, firstId                         = {};
    for (const [t, list] of typed(get(sc, 'given'))) {
      const a = agg(t);
      if (!a) continue;
      each(list, x => {
        fields(x, a.fields, c(`given: ${t}`, before), t);
        const st = A.scalar(get(x, a.stateField)), id = A.scalar(get(x, 'id')) ?? a.examples?.[st          ]?.id ?? a.examples?.base?.id;
        if (id !== undefined) { (given[t] ??= new Set()).add(String(id)); firstId[t] ??= String(id); }
      });
    }
    const when = get(sc, 'when'), query = get(sc, 'query'), read = get(sc, 'read'), then = get(sc, 'then');
    let thenCtx               = { given };
    if (when !== undefined) {
      const [cn, args] = typed(when)[0] ?? [], owner = cn && ownerOf('commands', cn);
      if (owner) {
        const cmd = agg(owner).commands[cn];
        for (const [p, v] of A.map(args) ?? []) value(v, paramField(ir, owner, cmd, p), c(`${cn}.${p}`, before));
        const on = get(when, 'on');
        scalar(on, c('when.on'), owner);
        // созданные командой: id в then, которого нет в given. id, который модель вычисляет сама (id: CEL), к ним не относится
        const created = new Map                 ();
        const mainId = cmd.factory ? undefined : (A.scalar(on) !== undefined ? String(A.scalar(on)) : firstId[owner]);
        if (cmd.factory && !cmd.factory.id) created.set(owner, { crType: owner, factory: true, mainType: owner, count: 1 });
        for (const list of branchesOf(cmd).map(createsOf)) for (const cr of list)
          if (!cr.id) created.set(cr.aggregate, { crType: cr.aggregate, factory: false, mainType: owner, mainId,
            count: Math.max(created.get(cr.aggregate)?.count ?? 0, list.filter(x => x.aggregate === cr.aggregate).length) });
        thenCtx = { given, created, inputs: seen };
      }
      untyped(get(when, 'as'), c('when.as'));
    }
    if (query !== undefined) {
      const [vn, args] = typed(query)[0] ?? [], owner = vn && ownerOf('views', vn);
      if (owner) {
        for (const [p, v] of A.map(args) ?? []) value(v, paramField(ir, owner, agg(owner).views[vn], p), c(`${vn}.${p}`));
        each(get(then, 'ids'), x => scalar(x, c('then.ids'), owner));
        untyped(get(then, 'items'), c('then.items'));
      }
      untyped(get(query, 'as'), c('query.as'));
    }
    if (read !== undefined) {
      const [t, id] = typed(read)[0] ?? [];
      if (t && agg(t)) scalar(id, c(`read: ${t}`), t);
      untyped(get(read, 'as'), c('read.as'));
    }
    for (const [t, list] of typed(then)) if (agg(t)) each(list, x => fields(x, agg(t).fields, c(`then: ${t}`, thenCtx), t));
    for (const [t, data] of typed(get(then, 'created'))) if (agg(t)) {
      let nth = 0;
      each(data, x => fields(x, agg(t).fields, c(`then.created: ${t}`, { ...thenCtx, nth: nth++ }), t));
    }
    for (const [t, ids] of typed(get(then, 'deleted'))) if (agg(t)) each(ids, x => scalar(x, c(`then.deleted: ${t}`, thenCtx), t));
    each(get(then, 'events'), e => { for (const [en, data] of A.map(e) ?? []) fields(data, ir.events?.[en] ?? {}, c(`then.events: ${en}`, thenCtx)); });
    for (const k of ['notified', 'withdrawn']) untyped(get(then, k), c(`then.${k}`, thenCtx));
  }
  // образец агрегата (@sample, @sampleFor)
  const sample = (n   , type        , where        ) => fields(n, agg(type).fields, { scenario: '', where }, type);
  return { scenario, sample, fields };
}

// Области имён по местам выражений (этап 3, D2): для каждого выражения модели — какие имена ему видны,
// какой тип ждёт место и какое условие уже проверено снаружи (has() в нём сужает необязательные значения).
// Области те же, что у проверки CEL в ir.ts: совпадение проверяет cel-typed.test.ts — каждое выражение
// обоих проектов разбирается без ошибки и с ожидаемым типом.
//
// Владелец выражения (owner) — то, что нужно потребителям (contexts, impact): агрегат, операция,
// ветка, связь вызова для item. Ключ места (site) — тот же, что у exprSites.
import { withInputs, relScope, readScope, eventScope, calScope, allOf, ruleCall, relOrMany,                    } from './cel-go.js';
import { createCelTyped,               } from './cel-typed.js';
import { branchEmissions } from './events.js';
import { calendar } from './dependencies.js';
import { createsOf, eachesOf } from './lib.js';
                                   

                     
                    
                                                                                                                                             
                                                                             
                  
                                                     
                                                                     
                                                                                                         
                                                     
                                 
  
                                                                                                               

const NOW        = { now: { go: 'now', type: { k: 'string', ts: true }      } };
const ACTOR        = { actor: { go: 'actor', type: { k: 'model', name: 'Actor' } } };

// Тип поля события как назначения: единица — из типа поля, вид ссылки — из @ref на поле события (ir.eventRelations).
// Одно определение для явного @eventField и автоматического заполнения (ir.ts).
export function eventFieldType(ir     , fromField               , event        , f        )                {
  const fd = ir.events?.[event]?.[f];
  const t = fd ? fromField(fd) : undefined;
  const ref = Object.values     (ir.eventRelations?.[event] ?? {}).find((r     ) => r.field === f)?.aggregate;
  if (!t || !ref) return t;
  return t.k === 'ptr' && t.of.k === 'string' ? { k: 'ptr', of: { ...t.of, ref } } : t.k === 'string' ? { ...t, ref } : t;
}

// Области по владельцу выражения — для проверки модели и для редактора (editor-cel.ts), которому область нужна и там, где
// выражение ещё не дописано. ir — с параметрами команд (withInputs).
const selfOf = (an        )        => ({ self: { go: 'x', type: { k: 'model', name: an }, kind: 'self' } });
const callScope = (ir     , name        )        => ({ input: { go: 'in', type: { k: 'model', name: `${name}Input` }, kind: 'input' }, ...ACTOR, ...calScope(ir), ...NOW });
export const recordScope = (ir     , an        )        => ({ ...selfOf(an), ...readScope(ir.aggregates[an], an), ...ACTOR, ...calScope(ir), ...NOW });   // now — время запроса (#2)
// межагрегатное свойство поиска (explore --property): запись, её связи и время, без участника
export const propertyScope = (ir     , an        )        => ({ ...selfOf(an), ...readScope(ir.aggregates[an], an), ...calScope(ir), ...NOW });
export function commandScopes(ir     , an        , cn        )                                                     {
  const a = ir.aggregates[an], c = a.commands[cn], self = selfOf(an), base = callScope(ir, cn);
  const hm        = c.factory ? {} : Object.fromEntries(Object.entries     (a.hasMany ?? {})
    .map(([hn, h]) => [hn, { go: hn, type: { k: 'list', of: { k: 'model', name: h.aggregate } }, kind: 'relation' }]));
  const command        = c.factory ? { ...relScope({}, '', c), ...base } : { ...self, ...relScope(a, an, c), ...hm, ...base };
  return {
    command,
    created: c.factory ? { ...command, ...self } : command,
    // @ensures: self — до команды (в фабрике нет), result — после; связей нет (постусловие — о самой записи)
    ensures: { ...base, ...(c.factory ? {} : self), result: { go: 'x', type: { k: 'model', name: an }, kind: 'result' } },
  };
}
export function viewScopes(ir     , an        , vn        )                                  {
  const a = ir.aggregates[an], base = callScope(ir, vn);
  return { guard: { ...base, ...relScope({}, '', a.views[vn]) }, record: { ...base, ...selfOf(an), ...readScope(a, an) } };
}
export const itemScope = (aggregate        )        => ({ item: { go: 'item', type: { k: 'model', name: aggregate }, kind: 'item' } });
// item в createsEach — элемент списка items. Список с ошибкой — без item: о ней скажет проверка самого списка (ir.ts)
export function elementScope(ir     , items                    , scope       , assume         )        {
  try {
    const { type } = createCelTyped(ir).resolve(items , scope, undefined, assume);
    return type.k === 'list' ? { item: { go: 'item', type: type.of, kind: 'item' } } : {};
  } catch { return {}; }
}
// вид элемента createsEach (агрегат или структура) — для подписей; у списка значений вида нет
export function elementModel(ir0    , an        , cn        , items        )                     {
  const ir = withInputs(ir0), t = elementScope(ir, items, commandScopes(ir, an, cn).created).item?.type;
  return t?.k === 'model' ? t.name : undefined;
}
export const notifyScope = (ir     , event        )        => ({ ...eventScope(ir, event), ...NOW });

export function scopedExpressions(ir0    )               {
  const ir      = withInputs(ir0);
  const { fromField } = createCelTyped(ir);
  const out               = [];
  const add = (site        , expr         , scope       , owner       , want    , assume         ) => {
    if (typeof expr === 'string') out.push({ site, expr, scope, owner, ...(want ? { want } : {}), ...(assume ? { assume } : {}) });
  };
  const fieldT = (f     ) => (f ? fromField(f) : undefined);
  const eventT = (event        , f        ) => eventFieldType(ir, fromField, event, f);

  for (const [an, a] of Object.entries     (ir.aggregates)) {
    const self = selfOf(an);
    for (const i of a.invariants ?? []) add(`${an}.@invariant.${i.id}`, i.expr, self, { aggregate: an, kind: 'invariant', name: i.id }, { k: 'bool' });
    for (const i of a.checks ?? []) add(`${an}.@check.${i.id}`, i.expr, self, { aggregate: an, kind: 'check', name: i.id }, { k: 'bool' });
    (a.uniqueBy ?? []).forEach((u     , i        ) => add(`${an}.@uniqueBy#${i}.when`, u.when, self, { aggregate: an, kind: 'uniqueBy' }, { k: 'bool' }));
    (a.indexes ?? []).forEach((u     , i        ) => add(`${an}.@indexBy#${i}.when`, u.when, self, { aggregate: an, kind: 'indexBy' }, { k: 'bool' }));
    for (const [d, e] of Object.entries(a.derived ?? {})) add(`${an}.@derived.${d}`, e, self, { aggregate: an, kind: 'derived', name: d });
    const readSc = recordScope(ir, an);
    (a.read?.guards ?? []).forEach((g        , i        ) => add(`${an}.@readGuard#${i}`, g, readSc, { aggregate: an, kind: 'read' }, { k: 'bool' }));

    for (const p of ir.properties ?? []) if (p.aggregate === an) add(`@property.${p.id}`, p.expr, propertyScope(ir, an), { aggregate: an, kind: 'property', name: p.id }, { k: 'bool' });

    for (const [cn, c] of Object.entries     (a.commands ?? {})) {
      const op = `${an}.${cn}`;
      const owner = (extra                 = {})        => ({ aggregate: an, kind: 'command', name: cn, ...extra });
      const { command: sc, created: csc, ensures: ensSc } = commandScopes(ir, an, cn);
      (c.guards ?? []).forEach((g     , i        ) => {
        const rc = ruleCall(ir, g.expr);
        if (!rc) return add(`${op}.@guard#${i}`, g.expr, sc, owner(), { k: 'bool' });
        // внешнее правило: аргументы — по типам параметров правила
        const params = Object.values     (ir.rules[rc.name].params);
        rc.args.forEach((e, k) => add(`${op}.@guard#${i}`, e, sc, owner(), fieldT(params[k])));
      });
      add(`${op}.@factory.id`, c.factory?.id, sc, owner(), { k: 'string' });
      // @let — само выражение, без сужения места использования (там имя уже раскрыто); не часть чтений команды
      for (const [ln, l] of Object.entries     (c.lets ?? {})) add(`${op}.@let.${ln}`, l.expr, sc, { aggregate: an, kind: 'let', name: `${cn}.${ln}` });
      for (const e of c.ensures ?? []) add(`${op}.@ensures.${e.id}`, e.expr, ensSc, { aggregate: an, kind: 'ensures', name: `${cn}.${e.id}` }, { k: 'bool' });
      (c.branches ?? []).forEach((b     , bi        ) => {
        const br = `${op}#${bi}`, bw = b.when;
        add(`${br}.when`, b.when, sc, owner({ branch: bi }), { k: 'bool' });
        for (const [f, e] of Object.entries(b.set ?? {})) add(`${br}.set.${f}`, e, sc, owner({ branch: bi }), fieldT(a.fields[f]), bw);
        for (const key of ['invokes', 'invokesEach']         ) {
          const list = key === 'invokes' ? b.invokes ?? [] : eachesOf(b);
          list.forEach((inv     , ii        ) => {
            const each = key === 'invokesEach';
            const rel = relOrMany(a, c, inv.relation);
            if (!rel) return;
            const isc        = each ? { ...sc, ...itemScope(rel.aggregate) } : csc;
            const o = owner({ branch: bi, ...(each ? { invoke: inv.relation } : {}) });
            const target = ir.aggregates[rel.aggregate]?.commands[inv.command];
            add(`${br}.${key}#${ii}.when`, inv.when, isc, o, { k: 'bool' }, bw);
            for (const [p, e] of Object.entries(inv.args ?? {})) add(`${br}.${key}#${ii}.args.${p}`, e, isc, o, fieldT(target?.params[p]), allOf(b.when, inv.when));
          });
        }
        // созданные раньше в ветке — по имени (as)
        const named        = {};
        createsOf(b).forEach((cr     , ci        ) => {
          const cw = allOf(b.when, cr.when), o = owner({ branch: bi, create: ci }), base        = { ...csc, ...named };
          add(`${br}.creates#${ci}.items`, cr.items, base, o, undefined, bw);
          const s        = cr.items === undefined ? base : { ...base, ...elementScope(ir, cr.items, base, bw) };
          for (const [f, e] of Object.entries(cr.set ?? {})) add(`${br}.creates#${ci}.set.${f}`, e, s, o, fieldT(ir.aggregates[cr.aggregate]?.fields[f]), cw);
          add(`${br}.creates#${ci}.id`, cr.id, s, o, { k: 'string' }, cw);
          add(`${br}.creates#${ci}.when`, cr.when, s, o, { k: 'bool' }, bw);
          if (cr.as) named[cr.as] = { go: cr.as, type: { k: 'model', name: cr.aggregate }, kind: 'created' };
        });
        // @eventField — в каждой ветке, что публикует событие о самом агрегате: when ветки уже истинно
        for (const { event, created } of branchEmissions(an, b)) if (!created)
          for (const [f, e] of Object.entries        (c.eventSet?.[event] ?? {}))
            add(`${op}.@eventField.${event}.${f}`, e, sc, owner({ branch: bi }), eventT(event, f), bw);
      });
    }

    for (const [vn, v] of Object.entries     (a.views ?? {})) {
      const op = `${an}.${vn}`;
      const owner = (part                    )        => ({ aggregate: an, kind: 'view', name: vn, part });
      const { guard: guardSc, record: itemSc } = viewScopes(ir, an, vn);
      (v.guards ?? []).forEach((g     , i        ) => add(`${op}.@guard#${i}`, g.expr, guardSc, owner('guard'), { k: 'bool' }));
      add(`${op}.@filter`, v.filter, itemSc, owner('record'), { k: 'bool' });
      const pm = v.projection && ir.types[v.projection.model];
      for (const [f, e] of Object.entries(v.projection?.fields ?? {})) add(`${op}.@project.${f}`, e, itemSc, owner('record'), fieldT(pm?.[f]));
      if (v.projection?.call) {
        const rc = ruleCall(ir, v.projection.call), ps = Object.values     (rc ? ir.rules[rc.name].params : {});
        rc?.args.forEach((e, k) => add(`${op}.@project`, e, itemSc, owner('record'), ps[k] && fieldT(ps[k])));
      }
      (v.summary?.keys ?? []).forEach((k     , i        ) => add(`${op}.@groupBy#${i}`, k.expr, itemSc, owner('record')));
      (v.summary?.totals ?? []).forEach((t     , i        ) => {
        add(`${op}.total#${i}.expr`, t.expr, itemSc, owner('record'));
        add(`${op}.total#${i}.weight`, t.weight, itemSc, owner('record'));
        add(`${op}.total#${i}.cond`, t.cond, itemSc, owner('record'), { k: 'bool' });
      });
    }
  }
  for (const key of ['notify', 'unnotify']         )
    (ir[key] ?? []).forEach((n     , i        ) => {
      const sc = notifyScope(ir, n.event);
      const owner        = { aggregate: '', kind: 'notify', event: n.event, notify: key, name: String(i) };
      for (const f of ['when', 'to', 'text', 'link', 'key'])
        add(`@${key}#${i}(${n.event}).${f}`, n[f], sc, owner, f === 'when' ? { k: 'bool' } : undefined, f === 'when' ? undefined : n.when);
    });
  return out;
}

// Разобранные выражения модели: место, область, владелец и результат типизированного разбора.
// Модель уже проверена (ir): ошибка разбора здесь — расхождение областей, а не ошибка модели.
                                                        
// Без кэша: IR меняют на месте (тесты, ir.ts до сериализации), а разбор всей модели — миллисекунды.
export function resolvedExpressions(ir    )                 {
  const typed = createCelTyped(withInputs(ir));
  return scopedExpressions(ir).map(s => {
    try { return { ...s, r: typed.resolve(s.expr, s.scope, s.want, s.assume) }; }
    catch (e     ) { throw new Error(`${s.site}: ${e.message}`); }
  });
}

// Поиск места для проверки модели (ir.ts): ключ места, текст выражения и, для @eventField, ветка.
// Нет места — расхождение обхода ir.ts и scopedExpressions: внутренняя ошибка, а не ошибка модели.
export function sitesAt(ir    ) {
  const bySite = new Map                      ();
  for (const s of scopedExpressions(ir)) bySite.set(s.site, [...(bySite.get(s.site) ?? []), s]);
  return (site        , expr        , branch         )             => {
    const s = bySite.get(site)?.find(x => x.expr === expr && (branch === undefined || x.owner.branch === branch));
    if (!s) throw new Error(`внутренняя ошибка: нет области имён для ${site} «${expr}»`);
    return s;
  };
}

// Что читают выражения набора мест: имена области (корни), связи, к которым обращаются как к полю
// (по имени связи — загрузчик подставляет её в связанный агрегат), пути модели и вызванные функции.
// Вместо синтаксического dependencies(): имена — по области места, связи — только настоящие связи агрегатов.
                                                                                                                                                    
export function readsOf(list                )        {
  const roots = new Set        (), relations = new Set        (), paths = new Set        (), calls = new Set        ();
  for (const { r } of list) {
    for (const k of r.roots.keys()) roots.add(k);
    for (const s of r.steps) if (s.kind === 'relation') relations.add(s.member);
    for (const p of r.reads) paths.add(p);
    for (const c of r.calls) calls.add(c);
  }
  return { roots, relations, paths, calls, usesNow: roots.has('now'), usesCalendar: calendar.some(c => calls.has(c)) };
}

// Индекс разобранных выражений модели: один разбор на потребителя (симулятор, генератор).
export function expressionIndex(ir    ) {
  const all = resolvedExpressions(ir);
  const where = (match                              ) => readsOf(all.filter(match));
  return {
    all,
    where,
    site: (prefix        ) => where(x => x.site === prefix || x.site.startsWith(prefix + '.') || x.site.startsWith(prefix + '#')),
    // команда: всё, что читают её выражения; loads — связи, которые нужно загрузить (читаются или вызываются)
    command(aggregate        , name        ) {
      const c = ir.aggregates[aggregate].commands[name];
      const reads = where(x => x.owner.kind === 'command' && x.owner.aggregate === aggregate && x.owner.name === name);
      const invoked = new Set(c.branches.flatMap(b => (b.invokes ?? []).map(i => i.relation)));
      const each = new Set(c.branches.flatMap(b => (b.invokesEach ?? []).map(i => i.relation)));
      return { ...reads, invoked, each, loads: new Set([...reads.roots, ...invoked]) };
    },
  };
}

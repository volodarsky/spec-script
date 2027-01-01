// Трансляция CEL -> Go с проверкой типов по IR.
// Поддерживается подмножество, нужное модели; всё остальное — понятная ошибка при генерации.

import { parse } from '@marcbachmann/cel-js';
import { dependencies, notificationExpressions, invocationExpressions, accessChains, chainText,                                   } from './dependencies.js';
import { dualParse } from './cel-dual.js';
import { createCelTyped,            } from './cel-typed.js';
import { createRanges, intArith,            } from './cel-range.js';

// Go-имя поля: dueDate -> DueDate, invoiceId -> InvoiceID, id -> ID
export const pascal = (s        ) => {
  if (s === 'id') return 'ID';
  return (s[0].toUpperCase() + s.slice(1)).replace(/Id$/, 'ID');
};

// Имя из модели как локальное имя Go: ключевые слова и предопределённые имена Go (case, type, len, string) и имена,
// которые занимает сгенерированный код (x — агрегат команды, in — параметры, ctx, err, …), — с «_» в конце.
// Полноту списка проверяет тест «имена из сгенерированного Go» (boundaries.test.ts): каждое локальное имя — именем связи и @let.
const VIEW_LOCALS = 'q picked cmpK after k0 k1 k2 k3 err_ res_';   // представления и обёртка команды
const GO_RESERVED = new Set(('break case chan const continue default defer else fallthrough for func go goto if import interface map package range ' +
  'return select struct switch type var any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string ' +
  'uint uint8 uint16 uint32 uint64 uintptr true false iota nil append cap clear close complex copy delete imag len make max min new panic print ' +
  'println real recover x in ctx st s out err actor item r rid sub n created res ev e errors specrt strings slices cmp maps time strconv json utf8 domain rules ' +
  VIEW_LOCALS).split(' '));
// производственный календарь в области видимости CEL (команды и представления — там он читается в транзакции)
export const WCAL = '$workCalendar';
export const calScope = (ir     )        => (ir.workCalendar ? { [WCAL]: { go: 'wcal', type: { k: 'bool' } } } : {});
export const goName = (s        )         => (GO_RESERVED.has(s) ? goName(s + '_') : s);   // err_ и res_ — результат в обёртке команды: err — «err__»
// переменная лямбды (.map(s, …)) видна только в теле выражения: занятые там — ключевые слова Go и то, что выражения читают
const LAMBDA_TAKEN = new Set([...GO_RESERVED].filter(w => !['s', 'out', 'err', 'r', 'rid', 'sub', 'n', 'created', 'res', 'e', 'st', 'ctx', ...VIEW_LOCALS.split(' ')].includes(w)));
const lambdaName = (s        ) => (LAMBDA_TAKEN.has(s) ? s + '_' : s);

// Параметры команд как типы `<Команда>Input` — чтобы CEL видел input.amount и т. п.
export const withInputs = (ir     ) => ({
  ...ir,
  enums: { ...ir.enums, ...(ir.roleEnum ? { [ir.roleEnum]: ir.roles ?? ir.actors } : {}) },
  types: {
    ...(ir.events ?? {}),   // события — типы для event.<поле> в @notify
    ...ir.types,
    // actor в CEL: кто выполняет команду — id и роль
    Actor: { id: { type: 'string' }, ...(ir.roleEnum ? { role: { type: 'enum', enum: ir.roleEnum, values: ir.roles ?? ir.actors } } : {}) },
    ...Object.fromEntries(Object.values     (ir.aggregates).flatMap(a =>
      [...Object.entries     (a.commands), ...Object.entries     (a.views ?? {})].map(([cn, c]) => [`${cn}Input`, c.params]))),
  },
});


// Связи команды: поля агрегата (@ref, @refs) и параметры (@refs). many — список агрегатов.
                                                                                                            
export const relsOf = (agg     , cmd      )                      => ({ ...(agg.relations ?? {}), ...(cmd?.relations ?? {}) });

// Имя загрузчика связи «Агрегат.связь» в сгенерированном Go (см. loadersGo в go-ctx.ts).
export const loaderName = (agg        , rel        ) => `load${agg}${rel[0].toUpperCase()}${rel.slice(1)}`;
// Условия, которые уже проверены к моменту вычисления (when ветки, creates, вызова), — одним выражением для сужения has().
export const allOf = (...conds                        ) => conds.filter(Boolean).map(x => `(${x})`).join(' && ') || undefined;
// В модели есть уведомления (@notify, @unnotify).
export const hasNotify = (ir     ) => !!(ir.notify?.length || ir.unnotify?.length);

// Связь invokes/invokesEach по имени: связи агрегата и команды, для invokesEach — ещё и @hasMany
// (агрегаты, которые ссылаются на этот: hasMany — поле у них и список ли оно).
export const relOrMany = (agg     , cmd     , name        )                                                                      => {
  const r = relsOf(agg, cmd)[name];
  if (r) return r;
  const h = agg.hasMany?.[name];
  return h ? { aggregate: h.aggregate, many: true, hasMany: { field: h.field, ...(h.list ? { list: true } : {}) } } : undefined;
};

// Связи, которые ветка читает до первого вызова (21). Выражения команды — по состоянию до неё, а связь читается при
// первом обращении (10). Вызов (invokes, invokesEach) меняет записи — свои и, вложенными командами, другие (R28, R29):
// связь, которую читают выражения после первого вызова, читается до него, если её запись может изменить вызов —
// в Go и симуляторе одинаково. Один invokesEach — тоже несколько вызовов: его when и args в следующей итерации и в
// следующем цикле читают уже после вызова (R01). Читается каждый шаг пути по связям: корень (target.hits), путь через
// self (self.target.hits — в Go загрузчик по id поля) и через другую запись (group.team.hits), список (@refs,
// @hasMany — self.members). Корень, по которому идёт обычный invokes, сюда не входит, если его не меняют другие
// вызовы: у него свой снимок …Before (его запись меняет сам вызов, снимок — перед ним); item — запись цикла, она своя.
export function readBeforeCalls(agg     , cmd     , b     , factory         , aggs                      = {})           {
  return earlyReads(agg, cmd, b, factory, aggs).map(e => e.path);
}
// То же с условием (R22): связь, которую читают только выражения циклов (invokesEach), читается заранее, лишь если хотя
// бы один из этих циклов не пуст (loops — их номера); читают выражения обычных вызовов — всегда (loops нет). optional —
// на пути есть необязательное поле или связь: без значения связи нет, читать нечего (R21).
// steps — путь структурно (R48), если в нём выбор элемента списка: индекс или любой элемент; без него путь — поля через «.»
                                                                                                    
// Шаги пути раннего чтения: структурные (steps) или поля строки пути (в ней тогда нет выбора элемента).
export const earlySteps = (e           )              => e.steps ?? e.path.split('.').map(field => ({ field }));
// Шаги пути по связям: «self.team.hits» → [{path: self.team, …}]; после списка (many) путь не продолжается.
// pick — выбор элемента списка, полученного предыдущим шагом, перед этим шагом (R48): индекс или каждый элемент.
                                                                                                                                                                        
// Шаги цепочки по связям от агрегата start (list — значение уже список записей: корень-связь @refs). После списка путь
// продолжается только через выбор элемента; поле, не являющееся связью, и прочие шаги путь заканчивают.
export function chainHops(chain             , start                                       , aggs                     )            {
  const out            = [];
  let A = start.aggregate, list = !!start.list, pick                             ;
  for (let i = 1; i < chain.length; i++) {
    const st             = chain[i];
    if (!('field' in st)) {
      if (!list || pick !== undefined) break;
      pick = 'index' in st ? st.index : 'each';
      continue;
    }
    if (list && pick === undefined) break;
    const a = aggs[A], r = a?.relations?.[st.field], h = a?.hasMany?.[st.field];
    if (!r && !h) break;
    const hop          = { path: chainText(chain.slice(0, i + 1)), name: st.field, aggregate: (r ?? h).aggregate, ...(pick !== undefined ? { pick } : {}) };
    if (h) Object.assign(hop, { hasMany: true, many: true });
    else Object.assign(hop, { field: r.field, ...(r.many ? { many: true } : {}), ...(a.fields?.[r.field]?.optional ? { optional: true } : {}) });
    out.push(hop);
    A = hop.aggregate; list = !!hop.many; pick = undefined;
  }
  return out;
}
export function pathHops(path        , start                                           , aggs                     )            {
  const s = path.split('.'), out            = [];
  let A = start.aggregate;
  for (let i = 1; i < s.length; i++) {
    const a = aggs[A], r = a?.relations?.[s[i]], h = a?.hasMany?.[s[i]];
    if (!r && !h) break;
    const hop          = { path: s.slice(0, i + 1).join('.'), aggregate: (r ?? h).aggregate };
    if (h) Object.assign(hop, { hasMany: true, many: true });
    else Object.assign(hop, { field: r.field, ...(r.many ? { many: true } : {}), ...(a.fields?.[r.field]?.optional ? { optional: true } : {}) });
    out.push(hop);
    if (hop.many) break;
    A = hop.aggregate;
  }
  return out;
}
// Виды агрегатов, записи которых могут изменить вызовы: сами вызванные и, транзитивно, вызванные их командами.
export function changedByCalls(agg     , cmd     , calls                                         , aggs                     )              {
  const out = new Set        (), seen = new Set        ();
  const visit = (A     , C     , rel        , command        ) => {
    const T = relOrMany(A, C, rel)?.aggregate;
    if (!T) return;
    out.add(T);
    if (seen.has(`${T}.${command}`)) return;
    seen.add(`${T}.${command}`);
    const TA = aggs[T], TC = TA?.commands?.[command];
    for (const tb of TC?.branches ?? []) for (const i of [...(tb.invokes ?? []), ...(tb.invokesEach ?? [])]) visit(TA, TC, i.relation, i.command);
  };
  for (const i of calls) visit(agg, cmd, i.relation, i.command);
  return out;
}
export function earlyReads(agg     , cmd     , b     , factory         , aggs                      = {})              {
  const each = b.invokesEach ?? [], inv = b.invokes ?? [];
  if (!(inv.length > 1 || each.length)) return [];
  const callExprs = inv.slice(1).flatMap((i     ) => factory ? invocationExpressions(i) : Object.values(i.args ?? {}));
  const loopExprs = each.map((ie     ) => invocationExpressions(ie));
  // пути — цепочками доступа (R48): после выбора элемента списка путь продолжается
  const withChains = (exprs       ) => { const cs = accessChains(exprs); return { ...dependencies(exprs), paths: new Set(cs.map(chainText)), chains: cs }; };
  const byCall = withChains(callExprs);
  const byLoop = loopExprs.map(withChains);
  const rels = relsOf(agg, cmd);
  const self = Object.keys(aggs).find(n => aggs[n] === agg);
  const typeOf = (rn        ) => relOrMany(agg, cmd, rn)?.aggregate;
  const all = changedByCalls(agg, cmd, [...inv, ...each], aggs);
  // корень с вызовом по нему — снимок …Before перед этим вызовом: раньше читать, только если запись меняют другие вызовы
  const invoked = new Set(inv.map((i     ) => i.relation));
  const changesRoot = (rn        ) => !!typeOf(rn) && (invoked.has(rn)
    ? changedByCalls(agg, cmd, [...inv.filter((i     ) => i.relation !== rn), ...each], aggs).has(typeOf(rn) ) : all.has(typeOf(rn) ));
  const out              = [];
  const add = (path        , read                                                            , extra                     = {}) => {
    if (out.some(e => e.path === path)) return;
    if (read(byCall)) return out.push({ path, ...extra });
    const loops = byLoop.flatMap((d     , j        ) => read(d) ? [j] : []);
    if (loops.length) out.push({ path, loops, ...extra });
  };
  const roots = new Set([...byCall.roots, ...byLoop.flatMap((d     ) => [...d.roots])]);
  for (const rn of roots) if (rels[rn] || agg.hasMany?.[rn]) if (changesRoot(rn)) add(rn, d => d.roots.has(rn), rels[rn]?.optional ? { optional: true } : {});
  // шаги путей по связям: от self и от корня-связи (корень @refs — список: дальше только через выбор элемента, R48)
  const chains = new Map                     ();
  for (const c of [...byCall.chains, ...byLoop.flatMap((d     ) => d.chains)]) if (!chains.has(chainText(c))) chains.set(chainText(c), c);
  for (const p of [...chains.keys()].sort()) {
    const chain = chains.get(p) , r0 = (chain[0]                     ).field, rr = r0 === 'self' ? undefined : relOrMany(agg, cmd, r0);
    const start = r0 === 'self' ? (self ? { aggregate: self } : undefined) : rr ? { aggregate: rr.aggregate, optional: !!rels[r0]?.optional, list: !!rr.many } : undefined;
    if (!start) continue;
    let optional = !!start.optional;
    const hops = chainHops(chain, start, aggs);
    hops.forEach((h, k) => {
      optional ||= !!h.optional;
      const picked = hops.slice(0, k + 1).some(x => x.pick !== undefined);
      if (all.has(h.aggregate)) add(h.path, d => d.paths.has(h.path), { ...(optional ? { optional: true } : {}),
        ...(picked ? { steps: chain.slice(0, chain.findIndex((_, i) => chainText(chain.slice(0, i + 1)) === h.path) + 1) } : {}) });
    });
  }
  return out;
}

// Связи как переменные CEL: ссылка — агрегат, @refs — список агрегатов. Ссылка на агрегат своего вида (previous) — тоже:
// это другая строка того же вида, читается в той же транзакции.
export function relScope(agg     , aggName        , cmd      )        {
  const sc        = {};
  for (const [rn, r] of Object.entries(relsOf(agg, cmd))) {
    if (r.many) sc[rn] = { go: goName(rn), type: { k: 'list', of: { k: 'model', name: r.aggregate } }, kind: 'relation' };
    // необязательный @ref (параметр или поле): связь — только под has(input.<параметр>) / has(self.<поле>) (в Go — nil без значения)
    else if (r.optional) sc[rn] = { go: goName(rn), type: { k: 'model', name: r.aggregate }, kind: 'relation', ...(r.param
      ? { when: `in.${pascal(r.param)}`, hint: `связь «${rn}» — только под has(input.${r.param})` }
      : { when: `x.${pascal(r.field )}`, hint: `связь «${rn}» — только под has(self.${r.field})` }) };
    else sc[rn] = { go: goName(rn), type: { k: 'model', name: r.aggregate }, kind: 'relation' };
  }
  return sc;
}

// Переменные CEL уведомления (@notify, @unnotify): event — данные события, связи — агрегаты по полям события с @ref.
// Необязательное поле — связь только под has(event.<поле>).
export function eventScope(ir     , event        )        {
  const sc        = { event: { go: 'ev', type: { k: 'model', name: event }, kind: 'event' } };
  for (const [rn, r] of Object.entries     (ir.eventRelations?.[event] ?? {}))
    sc[rn] = { go: goName(rn), type: { k: 'model', name: r.aggregate }, kind: 'relation',
      ...(r.optional ? { when: `ev.${pascal(r.field)}`, hint: `связь «${rn}» — только под has(event.${r.field})` } : {}) };
  return sc;
}
// Правила уведомлений события и связи, на которые они ссылаются (только их и загружают).
export function notifyRules(ir     , event        ) {
  const notes = (ir.notify ?? []).filter((n     ) => n.event === event), withdraws = (ir.unnotify ?? []).filter((n     ) => n.event === event);
  const { roots, fields } = dependencies([...notes, ...withdraws].flatMap(notificationExpressions));
  return { notes, withdraws, fields, rels: Object.keys(ir.eventRelations?.[event] ?? {}).filter(rn => roots.has(rn)) };
}

// Что гарантирует условие ветки: has(self.<поле>) / has(input.<параметр>) — конъюнкты верхнего уровня (a && has(...) && b).
export function guaranteedHas(when                    )              {
  const out = new Set        ();
  if (!when) return out;
  let ast     ;
  try { ast = parse(when).ast; } catch { return out; }
  const walk = (n     ) => {
    if (n?.op === '&&') return n.args.forEach(walk);
    if (n?.op === 'call' && n.args[0] === 'has') {
      const f = n.args[1]?.[0];
      if (f?.op === '.' && f.args[0]?.op === 'id') out.add(`${f.args[0].args}.${f.args[1]}`);
    }
  };
  walk(ast);
  return out;
}

// Методы строк: число аргументов, тип результата, функция Go. Семантика — как в симуляторе (lib.ts).
const RTP = 'specrt';
// Проверяемая арифметика (runtime/specrt/int64.go): прерывает вычисление, поэтому функции с ней нужен Recover.
const CHECKED                         = { '+': 'AddInt', '-': 'SubInt', '*': 'MulInt', '/': 'DivInt', '%': 'ModInt', '-_': 'NegInt' };
export const STRING_METHODS                                      = {
  trim: [0, { k: 'string' }, 'strings.TrimSpace'],
  lowerAscii: [0, { k: 'string' }, `${RTP}.LowerASCII`],
  lower: [0, { k: 'string' }, 'strings.ToLower'],   // Unicode (кириллица): поиск без учёта регистра
  startsWith: [1, { k: 'bool' }, 'strings.HasPrefix'],
  endsWith: [1, { k: 'bool' }, 'strings.HasSuffix'],
  contains: [1, { k: 'bool' }, 'strings.Contains'],
  matches: [1, { k: 'bool' }, `${RTP}.Matches`],
  replace: [2, { k: 'string' }, `${RTP}.Replace`],   // по выражению RE2 (литерал), замена — как есть
};

// Регулярное выражение должно одинаково работать в Go (RE2) и в симуляторе (RegExp с флагом u):
// разрешено общее подмножество — без просмотра вперёд/назад, обратных ссылок, флагов (?i) и т. п.
export function re2Problem(re        )                     {
  if (/\(\?[=!]|\(\?<[=!]/.test(re)) return 'просмотр вперёд/назад — нет в RE2 (Go regexp)';
  if (/\\[1-9]|\\k</.test(re)) return 'обратные ссылки — нет в RE2 (Go regexp)';
  if (/\(\?(?!:)/.test(re)) return 'флаги и именованные группы (?…) не поддержаны: пишите явно, например [Aa] вместо (?i)';
  if (/\\[pP]\{|\\[uUxc]/.test(re)) return 'экранирование \\u, \\x, \\p{…} пишется в Go и JS по-разному — укажите символ как есть';
  try { new RegExp(re, 'u'); } catch (e     ) { return `не регулярное выражение: ${e.message}`; }
  if (/\\[sS]/.test(re)) return '\\s в Go и JS — разные наборы пробелов: перечислите символы явно, например [ \\t]';
  return undefined;
}

// Переменные для чтения: связи агрегата и обратные (@hasMany) — список агрегатов.
export function readScope(agg     , aggName        )        {
  const sc = relScope(agg, aggName);
  for (const [hn, h] of Object.entries     (agg.hasMany ?? {})) sc[hn] = { go: goName(hn), type: { k: 'list', of: { k: 'model', name: h.aggregate } }, kind: 'relation' };
  return sc;
}

               
                                                                                                                                                                                                        
                                                                         
                                                                                                                  
                                                                                                                      
                                                       
                               
                        
                                
                                                                                                
                        

// when — Go-код необязательного значения: переменная доступна, только если оно сужено has(); hint — подсказка иначе
// kind — что за имя (для разбора cel-typed.ts: связь, созданный в ветке, item…); на Go не влияет
                                                                                                             
                                                                                                                                      
                                                                                                         // cat — склейка строк: слева скобки не нужны; nil — литерал null


// Go-имя enum: enum ролей (@by) — domain.Role (Actor — структура «кто выполняет»)
export const goEnum = (ir     , name        ) => (name === ir.roleEnum ? 'Role' : name);

// значение с именем в Go: go — имя функции, note — комментарий к ней, always — с именем всегда (@let), method — уже
// объявлено методом структуры правил (rules.<method>)
                                                                                                      
export const RULES_VAR = 'rules';
                                                                                                                  

export function createCelGo(ir     , pascal                       ) {
  // правила типов — в общем разборе (cel-typed.ts); здесь — тип поля IR и вид кода Go
  const typedCel = createCelTyped(ir, pascal);
  const { fromField } = typedCel;
  // параметры представления проверяются как точное число JSON: int32 и int16 у них — не гарантия (go-integers.ts)
  const viewInputs = new Set(Object.values     (ir.aggregates ?? {}).flatMap(a => Object.keys(a.views ?? {}).map(v => `${v}Input`)));
  const ranges = createRanges({
    field: (model, name) => {
      const f = ir.aggregates?.[model]?.fields[name] ?? ir.types?.[model]?.[name];
      return f && viewInputs.has(model) && f.bits ? { ...f, bits: undefined } : f;
    },
    derived: (agg, name) => typedCel.resolve(ir.aggregates[agg].derived[name], { self: { go: 'x', type: { k: 'model', name: agg } } }).node,
  });

  // Go-тип для параметров замыканий
  const goOf = (t   )         =>
    t.k === 'int' ? 'int64' : t.k === 'string' ? 'string' : t.k === 'bool' ? 'bool'
    : t.k === 'enum' ? goEnum(ir, t.name) : t.k === 'model' ? t.name : t.k === 'list' ? '[]' + goOf(t.of) : t.k === 'json' ? 'map[string]any'
    // необязательный Record<unknown> в Go — тот же map (нет значения — nil), без указателя (R23)
    : t.of.k === 'json' ? 'map[string]any' : '*' + goOf(t.of);

  // Значение на место типа want (поле, параметр, ветка ?:, поле события): обязательное в необязательное — указателем
  // с явным типом назначения (литерал 42 иначе даст *int, а не *int64); готовый указатель и nil — как есть.
  const toWant = (o                                          , want               )         =>
    want?.k === 'ptr' && want.of.k !== 'json' && o.type.k !== 'ptr' && !o.nil ? `${RTP}.Ptr[${goOf(want.of)}](${o.code})` : o.code;

  const needs = new Set        ();
  // Значения с именем из модели (@let, @rule): подвыражение, чей код совпал с кодом значения, печатается меткой, а
  // takeNames заменяет метки вызовом функции или прежним кодом. Совпадение — по готовому коду Go: другая запись
  // (prev вместо x) или другое сужение has() имени не получает.
  // Метка — \u0001<номер><вид>(): вид p — операнд в скобках, n — отрицание.
                                                                                                                               
  let named = new Map               (), names          = [], naming = false, lastKept           = [];
  const MARK = /\u0001(\d+)([pn]?)\(\)/g;
  // namesFor — значения места; letsOn — печатать ли сейчас по именам
  const letsOn = (on         ) => { naming = on; };
  function namesFor(defs           ) {
    named = new Map(); names = [];
    letsOn(true);
    // значение, записанное через другое, раскрыто: короткие — раньше, чтобы длинное печаталось уже с их именами
    for (const d of [...defs].sort((a, b) => a.expr.length - b.expr.length)) {
      let node       , o     , loaders          ;
      // правило читает то, чего в этом месте нет (параметр другой команды, сужение has() снаружи), — без имени
      try { const r = typedCel.resolve(d.expr, d.scope); node = r.node; loaders = [...r.loaders]; o = printGo(node, d.scope); } catch (e) { if (d.always) throw e; continue; }
      if (!node.children.length || ['.', 'map'].includes(node.op) || o.type.k === 'model' || o.nil || named.has(o.code)) continue;
      const x = { ...d, type: goOf(o.type), code: o.code, call: node.op === '?:', loaders, binary: o.binary, inverted: o.inverted };
      named.set(o.code, x); names.push(x);
    }
    letsOn(false);
  }
  // простое значение, которое встречается один раз, — прежним кодом на месте метки
  const inlined = (k        , code        ) => (t        ) => t.replace(MARK, (m, i, kind) => (+i !== k ? m : kind === 'n' ? names[k].inverted ?? `!(${code})` : kind === 'p' ? `(${code})` : code));
  const uses = (t        , k        ) => [...t.matchAll(MARK)].filter(m => +m[1] === k).length;
  const FUNC = 'func(';
  // Значения, объявленные методами: base и те, что нужны только им. Область значений — с именами полей структуры.
  function takeMethods(base             )                {
    letsOn(false);
    const codes = names.map(n => n.code), kept           = [];
    for (let k = names.length - 1; k >= 0; k--) {
      const n = kept.reduce((s, i) => s + uses(codes[i], k), 0);
      if (base.has(names[k].go) || n > 1 || n && names[k].code.includes(FUNC)) { kept.unshift(k); continue; }
      if (n) for (const i of kept) codes[i] = inlined(k, codes[k])(codes[i]);
    }
    const res = kept.map(k => {
      const code = codes[k].replace(MARK, (_, i, kind) => `${kind === 'n' ? '!' : ''}${RULES_VAR}.${names[+i].method}()`), head = `func() ${names[k].type} { `;
      // условное выражение уже функция: её тело и есть тело метода
      const body = names[k].call && code.startsWith(head) ? code.slice(head.length, -' }()'.length) : `return ${code}`;
      return { go: names[k].go, type: names[k].type, loaders: names[k].loaders, code, body };
    });
    named = new Map(); names = [];
    return res;
  }
  // Готовый текст места: метки заменены, нужные функции объявлены перед ним. Именем печатается @let и то правило,
  // которое встречается не раз или само содержит функцию; остальные — прежним кодом. Место из нескольких частей
  // (проверки команды, затем ветки): функция объявляется перед первой частью, которой она нужна.
  function takeNames(place                   , indent        )         {
    let texts = typeof place === 'string' ? [place] : place;
    letsOn(false);
    const kept                             = [], codes = names.map(n => n.code);
    const count = (k        ) => [...texts, ...kept.filter(x => !x.d.method).map(x => codes[names.indexOf(x.d)])].reduce((n, t) => n + uses(t, k), 0);
    // от длинных к коротким: кто встречается в длинном, известно, когда решено про него самого
    for (let k = names.length - 1; k >= 0; k--) {
      const d = names[k], n = count(k);
      if (!n) continue;
      if (d.always || d.method || n > 1 || d.code.includes(FUNC)) { kept.unshift({ d, go: d.go }); continue; }
      const inline = inlined(k, codes[k]);
      texts = texts.map(inline);
      for (const x of kept) { const i = names.indexOf(x.d); codes[i] = inline(codes[i]); }
    }
    // имя занято связью или переменной лямбды — с «_»
    const all = [...texts, ...kept.map(x => codes[names.indexOf(x.d)])].join('\n');
    for (const x of kept) if (x.d.method) x.go = `${RULES_VAR}.${x.d.method}`; else while (new RegExp(`\\b${x.go}\\b`).test(all) || kept.some(y => y !== x && y.go === x.go)) x.go += '_';
    const call = (t        ) => t.replace(MARK, (_, i, kind) => `${kind === 'n' ? '!' : ''}${kept.find(x => x.d === names[+i]) .go}()`);
    const first = new Map               (), local = kept.filter(x => !x.d.method);
    lastKept = kept.map(x => x.d.go);
    for (const { d } of [...local].reverse()) {
      const k = names.indexOf(d), at = [texts.findIndex(t => uses(t, k)), ...local.filter(x => first.has(x.d) && uses(codes[names.indexOf(x.d)], k)).map(x => first.get(x.d) )].filter(i => i >= 0);
      first.set(d, Math.min(...at));
    }
    const decls = (i        ) => local.filter(x => first.get(x.d) === i).map(({ d, go }) => {
      // условное выражение — уже функция с вызовом: без вызова она и есть тело
      const code = call(codes[names.indexOf(d)]), body = d.call && code.slice(0, -'()'.length);
      return `${indent}// ${d.note.replace(/\s*\n\s*/g, ' ')}\n${indent}${go} := ${body || `func() ${d.type} { return ${code} }`}\n`;
    }).join('');
    const out = texts.map((t, i) => decls(i) + call(t)).join('');
    named = new Map(); names = [];
    return out;
  }
  // имя не видно там, где переменная лямбды закрывает одноимённую связь: такой узел читает свою переменную
  const closed = (n       , own           = [])          => n.op === 'id' && n.symbol === 'local' ? own.includes(n.name )
    : n.children.every((c, i) => closed(c, n.op === 'rcall' && n.local && i ? [...own, n.local.name] : own));
  // Код Go печатается по типизированному дереву общего разбора (cel-typed.ts): типы, имена, сужение has()
  // и ошибки — оттуда, здесь — только как это выглядит в Go. want — тип места (строковый литерал поля-enum —
  // значение enum), assume — условие, уже проверенное снаружи (when у @notify): has() в нём сужает значения в expr.
  // С SPECSCRIPT_DUAL_PARSE прочитанные пути сверяются с синтаксическим fieldPaths (dependencies.ts).
  const dual = !!process.env.SPECSCRIPT_DUAL_PARSE;
  const translate = (expr        , scope       , want    , assume         )      => printed(expr, scope, want, assume);

  function printed(expr        , scope       , want    , assume         )      {
    const r = typedCel.resolve(expr, scope, want, assume);
    if (dual) dualParse.paths(expr, r.reads);
    for (const l of r.loaders) needs.add(l);
    return printGo(r.node, scope);
  }

  // Печать узла: binary — нужен в скобках как операнд; cat — склейка строк (слева скобки не нужны)
  // locals — границы целых переменных макросов (cel-range.ts)
  function printGo(n       , scope       , locals                             = new Map())      {
    const o = printNode(n, scope, locals), l = naming && n.children.length ? named.get(o.code) : undefined;
    if (!l || goOf(o.type) !== l.type || !closed(n)) return o;
    const k = names.indexOf(l);
    return { code: `\u0001${k}()`, inverted: `\u0001${k}n()`, type: o.type, binary: o.binary };
  }
  function printNode(n       , scope       , locals                            )      {
    const p = (x       ) => printGo(x, scope, locals);
    const wrap = (o     ) => (!o.binary ? o.code : /^\u0001\d+\(\)$/.test(o.code) ? o.code.replace('()', 'p()') : `(${o.code})`);
    const out = (code        , extra               = {})      => ({ code, type: n.type, ...extra });
    const c = n.children;
    // Запись связи в Go — указатель (загрузчик *T, связь команды — *T), а значение записи в списке и результат
    // замыкания — T (R60): там, где запись целиком становится значением (результат map, элемент литерала, ветка ?:),
    // указатель разыменовывается один раз. Нет записи — загрузчик уже прервал вычисление (NotFound), nil сюда не приходит.
    // Доступ к полю (loadX(id).Hits) не меняется.
    // self — *T и в команде, и в снимке selfBefore/prev. Переменная лямбды уже T.
    const pointer = (x       ) => x.type.k === 'model' && ((x.op === '.' && x.member === 'one') ||
      (x.op === 'id' && (x.symbol === 'relation' || x.symbol === 'self')));
    const value = (x       , at = locals)      => { const o = printGo(x, scope, at); return pointer(x) ? { ...o, code: `*${o.code}` } : o; };
    if (intArith(n) && ranges.checked(n, locals))
      return out(`${RTP}.${CHECKED[n.op]}(${c.map(x => p(x).code).join(', ')})`);
    switch (n.op) {
      case 'value':
        if (n.value === null) return out('nil', { nil: true });
        if (n.type.k === 'enum') return out(goEnum(ir, n.type.name) + n.value);
        if (typeof n.value === 'bigint') return out(n.value.toString());
        if (typeof n.value === 'string') return out(JSON.stringify(n.value));
        return out(String(n.value));
      case 'id':
        return out(n.symbol === 'local' ? lambdaName(n.name ) : scope[n.name ].go);
      case '.': {
        const obj = p(c[0]).code;
        switch (n.member) {
          case 'json': return out(`specrt.JSONString(${obj}, ${JSON.stringify(n.name)})`);
          case 'derived': return out(`${obj}.${pascal(n.name )}()`);
          case 'hasMany': return out(`${n.loader .fn}(${obj}.ID)`);
          case 'many': { const id = `${obj}.${n.loader .via}`; return out(`${n.loader .fn}(${n.loader .enumKey ? `specrt.Strings(${id})` : id})`); }
          case 'one': { const id = `${obj}.${n.loader .via}`, one = n.loader .optional ? `*${id}` : id; return out(`${n.loader .fn}(${n.loader .enumKey ? `string(${one})` : one})`); }
          default: return out(n.deref ? `(*${obj}.${pascal(n.name )})` : `${obj}.${pascal(n.name )}`);
        }
      }
      case '[]': {
        const [xs, i] = c.map(p);
        return out(c[0].type.k === 'json' ? `specrt.JSONString(${xs.code}, ${i.code})` : `specrt.At(${xs.code}, ${i.code})`);
      }
      case '!_': {
        // Отказ в проверке !x означает x. У бинарного выражения !x || y такой замены нет.
        const x = p(c[0]);
        if (/^[\w.]+ != nil$/.test(x.code)) return out(x.code.replace(' != nil', ' == nil'), { binary: true, inverted: x.code });
        return out(`!${wrap(x)}`, { inverted: x.code });
      }
      case '-_': return out(`-${wrap(p(c[0]))}`);
      case '&&': case '||': case '==': case '!=': case '<': case '<=': case '>': case '>=': case '-': case '*': case '/': case '%': {
        const [a, b] = c.map(p);
        return out(`${wrap(a)} ${n.op} ${wrap(b)}`, { binary: true });
      }
      case '+': {
        const [a, b] = c.map(p);
        if (n.type.k === 'list') return out(`specrt.Concat(${a.code}, ${b.code})`);
        if (n.type.k === 'string') return out(`${a.cat ? a.code : wrap(a)} + ${wrap(b)}`, { binary: true, cat: true });
        return out(`${wrap(a)} + ${wrap(b)}`, { binary: true });
      }
      case '?:': {
        // необязательный результат: обычное значение ветки — указателем; null — nil
        const branch = (x       ) => toWant(value(x), n.type);
        // ветка — тоже условие того же типа: его условия — подряд в этой же функции (a ? … : b ? … : c)
        const head = `func() ${goOf(n.type)} { `, tail = ' }()';
        const body = (x       ) => { const code = branch(x); return x.op === '?:' && code.startsWith(head) ? code.slice(head.length, -tail.length) : `return ${code}`; };
        // «значение или пусто»: сначала выход — значение без лишнего уровня вложенности
        if (branch(c[2]) === 'nil') return out(`${head}if !(${p(c[0]).code}) { return nil }; ${body(c[1])}${tail}`);
        return out(`${head}if ${p(c[0]).code} { ${body(c[1])} }; ${body(c[2])}${tail}`);
      }
      case 'list': {
        const of = (n.type       ).of     ;
        return out(`[]${goOf(of)}{${c.map(x => value(x).code).join(', ')}}`);
      }
      case 'map': {
        const fields = ir.types[(n.type       ).name];
        return out(`${(n.type       ).name}{${c.map(x => {
          return `${pascal(x.part )}: ${toWant(p(x), fromField(fields[x.part ]))}`;
        }).join(', ')}}`);
      }
      case 'in': {
        if (n.alts) {
          const left = p(c[0]), alts = c.slice(1).map(p);
          // элемент после первого с вызовом (чтение связи — loader(), 10): элементы вычисляются все, как в CEL, — совпадение
          // раньше не пропускает чтение записи, которой нет
          // необязательные операнды сюда не приходят (cel-typed: сначала has(), R08) — сравниваются значения, не адреса
          // пустой список (x in []): false, левая часть вычисляется один раз — с её отказом чтения (R35)
          // пустой список — без сравнения: тип слева может быть несравнимым (список, JSON), а slices.Contains требует comparable (R51)
          if (!alts.length) return out(`specrt.InNone(${left.code})`);
          if (alts.slice(1).some(a => a.code.includes('(')))
            return out(`slices.Contains([]${goOf(c[0].type)}{${alts.map(a => a.code).join(', ')}}, ${left.code})`);
          return out(alts.map(x => `${wrap(left)} == ${x.code}`).join(' || '), { binary: true });
        }
        const [x, xs] = c.map(p);
        return out(c[1].type.k === 'json' ? `specrt.JSONHas(${xs.code}, ${x.code})` : `slices.Contains(${xs.code}, ${x.code})`);
      }
      case 'call': {
        const a = c.map(p), cal = () => scope[WCAL].go;
        switch (n.name) {
          case 'size': return out(c[0].type.k === 'string' ? `int64(utf8.RuneCountInString(${a[0].code}))` : `int64(len(${a[0].code}))`);
          case 'has': {
            const f = c[0];
            if (f.member === 'json') return out(`specrt.JSONHas(${p(f.children[0]).code}, ${JSON.stringify(f.name)})`, { binary: true });
            // необязательный Record<unknown> — map без указателя, как список: пустой — «нет значения» и в памяти, и в
            // Postgres (там '{}' читается непустой map), R42
            return out(f.type.k === 'ptr' && f.type.of.k !== 'json' ? `${a[0].code} != nil` : `len(${a[0].code}) > 0`, { binary: true });
          }
          case 'words': return out(`specrt.Words(${a[0].code})`);
          case 'merge': return out(`specrt.JSONMerge(${a[0].code}, ${a[1].code})`);
          case 'date': return out(`specrt.DateOf(${a[0].code}, TimeZone)`);
          case 'endOfDay': return out(`specrt.EndOfDay(${a[0].code}, TimeZone)`);
          case 'startOfDay': return out(`specrt.AtTime(${a[0].code}, "00:00", TimeZone)`);
          case 'atTime': return out(`specrt.AtTime(${a[0].code}, ${a[1].code}, TimeZone)`);
          case 'addMinutes': return out(`specrt.AddMinutes(${a[0].code}, ${a[1].code})`);
          case 'minutesBetween': return out(`specrt.MinutesBetween(${a[0].code}, ${a[1].code})`);
          case 'addDays': return out(`specrt.AddDays(${a[0].code}, ${a[1].code})`);
          case 'addMonths': return out(`specrt.AddMonths(${a[0].code}, ${a[1].code})`);
          case 'dayOfMonth': return out(`specrt.DayOfMonth(${a[0].code})`);
          case 'addWorkDays': return out(`${cal()}.AddWorkDays(${a[0].code}, ${a[1].code})`);
          case 'workDaysBetween': return out(`${cal()}.WorkDaysBetween(${a[0].code}, ${a[1].code})`);
          case 'addWorkHours': return out(`${cal()}.AddWorkHours(${a[0].code}, ${a[1].code}, TimeZone)`);
          case 'workHoursBetween': return out(`${cal()}.WorkHoursBetween(${a[0].code}, ${a[1].code}, TimeZone)`);
          case 'string': {
            const k = c[0].type.k;
            return out(k === 'int' ? `strconv.FormatInt(${a[0].code}, 10)` : k === 'bool' ? `strconv.FormatBool(${a[0].code})` : `string(${a[0].code})`);
          }
          case 'sum': return out(`specrt.Sum(${a[0].code})`);
        }
        throw new Error(`печать Go: функция ${n.name}()`);
      }
      case 'rcall': {
        if (n.local) {
          const list = p(c[0]), body = value(c[1], ranges.within(n, locals)), fn = { all: 'All', exists: 'Exists', map: 'Map', filter: 'Filter' }[n.name ];
          return out(`specrt.${fn}(${list.code}, func(${lambdaName(n.local.name)} ${goOf(n.local.elem)}) ${goOf(c[1].type)} { return ${body.code} })`);
        }
        const a = c.map(p);
        if (n.name === 'matches') return out(`${RTP}.Matches(${a[0].code}, ${JSON.stringify(n.value)})`);
        if (n.name === 'replace') return out(`${RTP}.Replace(${a[0].code}, ${JSON.stringify(n.value)}, ${a[1].code})`);
        const fn = STRING_METHODS[n.name ][2];
        return out(a.length === 1 ? `${fn}(${a[0].code})` : `${fn}(${a[0].code}, ${a[1].code})`);
      }
    }
    throw new Error(`печать Go: узел «${n.op}»`);
  }

  // связи, прочитанные из выражений как поля («Агрегат.связь») — с прошлого вызова takeNeeds: им нужны загрузчики (loaderName)
  const takeNeeds = ()           => { const out = [...needs].sort(); needs.clear(); return out; };
  // может ли вычисление отказать из-за арифметики: по частям условия, соединённым && (порядок — как в тексте)
  const conjuncts = (n       )          => (n.op === '&&' ? n.children.flatMap(conjuncts) : [n]);
  const failing = (expr        , scope       )            => conjuncts(typedCel.resolve(expr, scope).node).map(n => ranges.fails(n));
  return { translate, failing, derivedFails: ranges.derivedFails, fromField, derivedType: typedCel.derivedType, goOf, toWant, takeNeeds, namesFor, letsOn, takeNames, takeMethods, keptNames: () => lastKept, nameList: () => names.map(n => n.go) };
}

// Имя хранилища агрегата в Go: Invoices, DictCurrencies (согласная + y -> ies); остальное — просто s (как было: имена — часть кода impl/).
export const goPlural = (s        ) => (/[^aeiouAEIOU]y$/.test(s) ? s.slice(0, -1) + 'ies' : s + 's');

// Вызов внешнего правила (@externalRule) целиком в @guard: имя и выражения аргументов (их текст — для перевода по одному).
export function ruleCall(ir     , expr        )                                                                 {
  if (!ir.rules) return;
  let n     ;
  try { n = parse(expr).ast; } catch { return; }
  const negated = n.op === '!_';
  if (negated) n = n.args;
  if (n.op !== 'call' || !ir.rules[n.args[0]]) return;
  // аргументы — текстом между скобками вызова: позиция узла не включает скобки подвыражения ((…) + […])
  const args = callArgs(expr, n.args[0]);
  return { name: n.args[0], args: args?.length === n.args[1].length ? args : n.args[1].map((a     ) => expr.slice(a.start, a.end)), negated };
}

// аргументы вызова name(…) — по запятым верхнего уровня (вне строк, скобок и списков)
function callArgs(expr        , name        )                       {
  const m = new RegExp(`(?<![\\w.])${name}\\s*\\(`).exec(expr);
  if (!m) return;
  const out           = [];
  let depth = 0, cur = '', quote = '';
  for (let k = m.index + m[0].length; k < expr.length; k++) {
    const ch = expr[k];
    if (quote) { cur += ch; if (ch === '\\') cur += expr[++k] ?? ''; else if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) {
      if (!depth) { if (cur.trim() || out.length) out.push(cur.trim()); return out; }
      depth--;
    } else if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
}

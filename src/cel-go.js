// Трансляция CEL -> Go с проверкой типов по IR.
// Поддерживается подмножество, нужное модели; всё остальное — понятная ошибка при генерации.

import { parse } from '@marcbachmann/cel-js';

// Go-имя поля: dueDate -> DueDate, invoiceId -> InvoiceID, id -> ID
export const pascal = (s        ) => {
  if (s === 'id') return 'ID';
  return (s[0].toUpperCase() + s.slice(1)).replace(/Id$/, 'ID');
};

// Имя из модели как локальное имя Go: ключевые слова и предопределённые имена Go (case, type, len, string) и имена,
// которые занимает сгенерированный код (x — агрегат команды, in — параметры, ctx, err, …), — с «_» в конце.
const GO_RESERVED = new Set(('break case chan const continue default defer else fallthrough for func go goto if import interface map package range ' +
  'return select struct switch type var any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string ' +
  'uint uint8 uint16 uint32 uint64 uintptr true false iota nil append cap clear close complex copy delete imag len make max min new panic print ' +
  'println real recover x in ctx st s out err actor item r rid sub n created res ev e errors specrt strings slices cmp maps time strconv json utf8 domain').split(' '));
// производственный календарь в области видимости CEL (команды и представления — там он читается в транзакции)
export const WCAL = '$workCalendar';
export const calScope = (ir     )        => (ir.workCalendar ? { [WCAL]: { go: 'wcal', type: { k: 'bool' } } } : {});
// вызов функций календаря в выражениях — тогда команде или представлению нужен календарь
export const usesCalendar = (exprs        ) => /\b(addWorkDays|workDaysBetween|addWorkHours|workHoursBetween)\s*\(/.test(exprs);
export const goName = (s        ) => (GO_RESERVED.has(s) ? s + '_' : s);
// переменная лямбды (.map(s, …)) видна только в теле выражения: занятые там — ключевые слова Go и то, что выражения читают
const LAMBDA_TAKEN = new Set([...GO_RESERVED].filter(w => !['s', 'out', 'err', 'r', 'rid', 'sub', 'n', 'created', 'res', 'e', 'st', 'ctx'].includes(w)));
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
// Упоминается ли переменная (связь, @hasMany) в выражениях: имя само по себе, а не поле с тем же именем (self.wishes, input.wishes).
// Одно правило для симулятора и генераторов — от него зависит, что загружается.
export const mentions = (exprs        , name        ) => new RegExp(`(?<![.\\w])${name}\\b`).test(exprs);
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

// Связи как переменные CEL: ссылка — агрегат, @refs — список агрегатов. Ссылка на агрегат своего вида (previous) — тоже:
// это другая строка того же вида, читается в той же транзакции.
export function relScope(agg     , aggName        , cmd      )        {
  const sc        = {};
  for (const [rn, r] of Object.entries(relsOf(agg, cmd))) {
    if (r.many) sc[rn] = { go: goName(rn), type: { k: 'list', of: { k: 'model', name: r.aggregate } } };
    // необязательный @ref (параметр или поле): связь — только под has(input.<параметр>) / has(self.<поле>) (в Go — nil без значения)
    else if (r.optional) sc[rn] = { go: goName(rn), type: { k: 'model', name: r.aggregate }, ...(r.param
      ? { when: `in.${pascal(r.param)}`, hint: `связь «${rn}» — только под has(input.${r.param})` }
      : { when: `x.${pascal(r.field )}`, hint: `связь «${rn}» — только под has(self.${r.field})` }) };
    else sc[rn] = { go: goName(rn), type: { k: 'model', name: r.aggregate } };
  }
  return sc;
}

// Переменные CEL уведомления (@notify, @unnotify): event — данные события, связи — агрегаты по полям события с @ref.
// Необязательное поле — связь только под has(event.<поле>).
export function eventScope(ir     , event        )        {
  const sc        = { event: { go: 'ev', type: { k: 'model', name: event } } };
  for (const [rn, r] of Object.entries     (ir.eventRelations?.[event] ?? {}))
    sc[rn] = { go: goName(rn), type: { k: 'model', name: r.aggregate },
      ...(r.optional ? { when: `ev.${pascal(r.field)}`, hint: `связь «${rn}» — только под has(event.${r.field})` } : {}) };
  return sc;
}
// Правила уведомлений события и связи, на которые они ссылаются (только их и загружают).
export function notifyRules(ir     , event        )                                                     {
  const notes = (ir.notify ?? []).filter((n     ) => n.event === event), withdraws = (ir.unnotify ?? []).filter((n     ) => n.event === event);
  const exprs = [...notes, ...withdraws].flatMap((n     ) => [n.when, n.to, n.text, n.link, n.key]).filter(Boolean).join(' ');
  return { notes, withdraws, rels: Object.keys(ir.eventRelations?.[event] ?? {}).filter(rn => mentions(exprs, rn)) };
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
const STRING_METHODS                                      = {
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
  for (const [hn, h] of Object.entries     (agg.hasMany ?? {})) sc[hn] = { go: goName(hn), type: { k: 'list', of: { k: 'model', name: h.aggregate } } };
  return sc;
}

               
                                                                                                                                    
                               
                        
                                
                                                                                                
                        

// when — Go-код необязательного значения: переменная доступна, только если оно сужено has(); hint — подсказка иначе
                                                                                          
                                                                       // cat — склейка строк: слева скобки не нужны

const INT    = { k: 'int' }, STR    = { k: 'string' }, BOOL    = { k: 'bool' };

// Go-имя enum: enum ролей (@by) — domain.Role (Actor — структура «кто выполняет»)
export const goEnum = (ir     , name        ) => (name === ir.roleEnum ? 'Role' : name);

export function createCelGo(ir     , pascal                       ) {
  const show = (t   )         =>
    t.k === 'enum' || t.k === 'model' ? t.name : t.k === 'list' ? `list<${show(t.of)}>` : t.k === 'ptr' ? `optional<${show(t.of)}>` : t.k;
  const same = (a   , b   ) => show(a) === show(b);

  // тип поля IR -> T
  function fromField(f     )    {
    let t   ;
    switch (f.type) {
      case 'string': t = STR; break;
      case 'plainDate': t = { k: 'string', date: true }; break;   // дата ГГГГ-ММ-ДД: сравнивается как строка
      case 'json': t = { k: 'json' }; break;
      case 'utcDateTime': t = { k: 'string', ts: true }; break;   // момент 2026-11-03T07:00:00Z: сравнивается как строка
      case 'int': t = INT; break;
      case 'boolean': t = BOOL; break;
      case 'enum': t = { k: 'enum', name: f.enum }; break;
      case 'list': return { k: 'list', of: fromField(f.of) };
      case 'model': t = { k: 'model', name: f.model }; break;
      default:
        if (String(f.type).startsWith('ref:')) { t = STR; break; }
        throw new Error(`тип поля ${JSON.stringify(f)} не поддержан в CEL`);
    }
    return f.optional ? { k: 'ptr', of: t } : t;
  }

  // Go-тип для параметров замыканий
  const goOf = (t   )         =>
    t.k === 'int' ? 'int64' : t.k === 'string' ? 'string' : t.k === 'bool' ? 'bool'
    : t.k === 'enum' ? goEnum(ir, t.name) : t.k === 'model' ? t.name : t.k === 'list' ? '[]' + goOf(t.of) : t.k === 'json' ? 'map[string]any' : '*' + goOf(t.of);

  const needs = new Set        ();
  // вычисляемые поля агрегата: их тип выводится из выражения
  const derivedTypes = new Map           ();
  function derivedType(agg        , name        )    {
    const key = `${agg}.${name}`;
    if (!derivedTypes.has(key)) {
      const expr = ir.aggregates[agg].derived[name];
      derivedTypes.set(key, translate(expr, { self: { go: 'x', type: { k: 'model', name: agg } } }).type);
    }
    return derivedTypes.get(key) ;
  }

  // want — тип, куда пойдёт значение (поле, параметр): строковый литерал для поля-enum — значение enum ('Sending').
  // assume — условие, которое уже проверено снаружи (when у @notify): has() в нём сужает необязательные значения в expr
  function translate(expr        , scope       , want    , assume         )      {
    const pure = Object.keys(scope).every(k => k === 'self');   // @derived, @invariant: только self, хранилища нет
    const fail = (msg        )        => { throw new Error(`CEL «${expr}»: ${msg}`); };
    const wrap = (o     ) => (o.binary ? `(${o.code})` : o.code);

    // Сужение после has(): в `has(a.f) && <выр>`, `!has(a.f) || <выр>`, `has(a.f) ? <выр> : ...`
    // необязательное a.f внутри <выр> — обычное значение (в Go — *a.F). Ключ — Go-код поля.
    let narrowed = new Set        ();
    const narrow =    (codes          , fn         )    => {
      const saved = narrowed; narrowed = new Set([...saved, ...codes]);
      try { return fn(); } finally { narrowed = saved; }
    };
    // поля, которые точно есть, если n истинно (negated: если n ложно)
    function present(n     , negated = false)           {
      if (n.op === '!_') return present(n.args, !negated);
      // правый операнд — при уже суженных левым: !has(input.p) || !has(prev.x) || … — prev видна под has(input.p)
      if (n.op === (negated ? '||' : '&&')) { const l = present(n.args[0], negated); return [...l, ...narrow(l, () => present(n.args[1], negated))]; }
      if (!negated && n.op === 'call' && n.args[0] === 'has' && n.args[1][0]?.op === '.') {
        const x = field(go(n.args[1][0].args[0]), n.args[1][0].args[1], true);
        if (x.type.k === 'ptr') return [x.code];
      }
      return [];
    }

    function field(obj     , f        , raw = false)      {
      const out = field0(obj, f);
      return !raw && out.type.k === 'ptr' && narrowed.has(out.code) ? { code: `(*${out.code})`, type: out.type.of } : out;
    }

    function field0(obj     , f        )      {
      // ключ набора значений: строкой (нет ключа — пусто); has(self.extra.key) — ключ есть
      if (obj.type.k === 'json') return { code: `specrt.JSONString(${obj.code}, ${JSON.stringify(f)})`, type: STR, jsonKey: [obj.code, f] }       ;
      if (obj.type.k === 'ptr') fail(`поле «${f}» у необязательного значения: сначала has()`);
      if (obj.type.k !== 'model') fail(`у ${show(obj.type)} нет полей`);
      const name = (obj.type       ).name;
      const agg = ir.aggregates[name];
      const fields = agg ? agg.fields : ir.types[name];
      if (fields?.[f]) return { code: `${obj.code}.${pascal(f)}`, type: fromField(fields[f]) };
      if (agg?.derived?.[f]) return { code: `${obj.code}.${pascal(f)}()`, type: derivedType(name, f) };
      // связь агрегата как поле значения: t.unit.headIds у элемента @hasMany, kase.subTasks у связи события —
      // связанное читается из хранилища по ходу вычисления (не в @derived и @invariant: там хранилища нет)
      const rel = agg?.relations?.[f], hm = agg?.hasMany?.[f];
      if (rel || hm) {
        if (pure) fail(`«${f}» — связь ${name}: в @derived и @invariant связи недоступны (вычисляются без хранилища)`);
        const fn = loaderName(name, f);
        needs.add(`${name}.${f}`);
        if (hm) return { code: `${fn}(${obj.code}.ID)`, type: { k: 'list', of: { k: 'model', name: hm.aggregate } } };
        const id = `${obj.code}.${pascal(rel.field)}`;
        // поле-перечисление со строкой справочника (@ref(<enum>)): загрузчик ждёт строку — код значения
        const fd = agg.fields[rel.field], isEnum = (fd?.type === 'list' ? fd.of : fd)?.type === 'enum';
        if (rel.many) return { code: `${fn}(${isEnum ? `specrt.Strings(${id})` : id})`, type: { k: 'list', of: { k: 'model', name: rel.aggregate } } };
        if (rel.optional && !narrowed.has(id)) fail(`связь «${f}» — только под has(….${rel.field}) (поле необязательное)`);
        const one = rel.optional ? `*${id}` : id;
        return { code: `${fn}(${isEnum ? `string(${one})` : one})`, type: { k: 'model', name: rel.aggregate } };
      }
      return fail(`у ${name} нет поля «${f}»`);
    }

    // литерал строки рядом с enum — это значение enum (проверяем, что оно существует)
    function literalAs(v     , want   )         {
      if (want.k === 'string' && (want       ).ts && typeof v.args === 'string' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v.args))
        fail(`момент «${v.args}» — в виде 2026-11-03T07:00:00Z (UTC, до секунды)`);
      if (want.k === 'enum' && typeof v.args === 'string') {
        if (!ir.enums[want.name].includes(v.args)) fail(`«${v.args}» — не значение ${want.name} (${ir.enums[want.name].join(', ')})`);
        return goEnum(ir, want.name) + v.args;
      }
      return go(v).code;
    }

    function compare(op        , l     , r     )      {
      const a = l.op === 'value' && typeof l.args === 'string' ? null : go(l);
      const b = r.op === 'value' && typeof r.args === 'string' ? null : go(r);
      // необязательное значение — и рядом с литералом: без has() Go сравнил бы указатель со строкой
      if (a?.type.k === 'ptr' || b?.type.k === 'ptr') fail(`сравнение необязательного значения: сначала has()`);
      if (a && !b) return { code: `${wrap(a)} ${op} ${literalAs(r, a.type)}`, type: BOOL, binary: true };
      if (!a && b) return { code: `${literalAs(l, b.type)} ${op} ${wrap(b)}`, type: BOOL, binary: true };
      const x = a ?? go(l), y = b ?? go(r);
      if (x.type.k === 'ptr' || y.type.k === 'ptr') fail(`сравнение необязательного значения: сначала has()`);
      if (!same(x.type, y.type)) fail(`нельзя сравнить ${show(x.type)} и ${show(y.type)}`);
      if (!!(x.type       ).ts !== !!(y.type       ).ts && ((x.type       ).date || (y.type       ).date)) fail(`момент сравнивается с датой через date(момент) — в поясе проекта`);
      if (op !== '==' && op !== '!=' && x.type.k !== 'int' && x.type.k !== 'string') fail(`${op} не определён для ${show(x.type)}`);
      return { code: `${wrap(x)} ${op} ${wrap(y)}`, type: BOOL, binary: true };
    }

    // bodyWant — тип элемента результата map (литерал структуры в теле)
    function lambda(listNode     , args       , kind                                     , bodyWant    )      {
      const list = go(listNode);
      if (list.type.k !== 'list') fail(`${kind}() применяется к списку, а не к ${show(list.type)}`);
      const v = args[0].args          ;
      const elem = (list.type       ).of     ;
      const saved = scope; scope = { ...scope, [v]: { go: lambdaName(v), type: elem } };
      let body     ;
      try { body = bodyWant ? typed(args[1], bodyWant) : go(args[1]); } finally { scope = saved; }
      if (kind !== 'map' && body.type.k !== 'bool') fail(`условие в ${kind}() должно быть bool`);
      const fn = { all: 'All', exists: 'Exists', map: 'Map', filter: 'Filter' }[kind];
      return {
        code: `specrt.${fn}(${list.code}, func(${lambdaName(v)} ${goOf(elem)}) ${goOf(body.type)} { return ${body.code} })`,
        type: kind === 'map' ? { k: 'list', of: body.type } : kind === 'filter' ? list.type : BOOL,
      };
    }

    // `c ? x : null` (или наоборот): null — «нет значения», результат необязательный; value — как вычислить другую ветку
    function nullBranch(n     , cond     , value                 )                  {
      const [c, l, r] = n.args, isNull = (v     ) => v.op === 'value' && v.args === null;
      if (isNull(l) === isNull(r)) return undefined;
      const first = isNull(l);
      const o = first ? narrow(present(c, true), () => value(r)) : narrow(present(c), () => value(l));
      const t    = o.type.k === 'ptr' ? o.type : { k: 'ptr', of: o.type };
      const v = o.type.k === 'ptr' ? o.code : `${RTP}.Ptr(${o.code})`;
      return { code: `func() ${goOf(t)} { if ${cond.code} { return ${first ? 'nil' : v} }; return ${first ? v : 'nil'} }()`, type: t };
    }

    function translate0(n     , sc       )      {
      const saved = scope; scope = sc;
      try { return go(n); } finally { scope = saved; }
    }

    function go(n     )      {
      switch (n.op) {
        case 'value':
          if (typeof n.args === 'bigint') return { code: n.args.toString(), type: INT };
          if (typeof n.args === 'string') return { code: JSON.stringify(n.args), type: STR };
          if (typeof n.args === 'boolean') return { code: String(n.args), type: BOOL };
          if (n.args === null) return fail(`null — только целиком как значение необязательного поля (set: { поле: "null" }); проверка «нет значения» — !has(...)`);
          return fail(`литерал ${String(n.args)} не поддержан (деньги — целые числа)`);
        case 'id':
        {
          const v = (n.args !== WCAL ? scope[n.args] : undefined) ?? fail(`неизвестная переменная «${n.args}» (доступны: ${Object.keys(scope).filter(k => k !== WCAL).join(', ')})`);
          if (v.when && !narrowed.has(v.when)) fail(v.hint ?? `«${n.args}» — сначала has()`);
          return { code: v.go, type: v.type };
        }
        case '.':
          return field(go(n.args[0]), n.args[1]);
        case '[]': {
          // xs[i]: вне границ в Go — нулевое значение, в CEL — ошибка; пишите size(xs) > i ? xs[i]… : …
          const xs = go(n.args[0]), i = go(n.args[1]);
          // набор значений (Record<unknown>) по ключу-выражению: строкой, как self.extra.ключ (нет ключа — пусто)
          if (xs.type.k === 'json') {
            if (i.type.k !== 'string') fail(`ключ набора значений — строка`);
            return { code: `specrt.JSONString(${xs.code}, ${i.code})`, type: STR };
          }
          if (xs.type.k !== 'list') fail(`[] — у списка, а не у ${show(xs.type)}`);
          if (i.type.k !== 'int') fail(`индекс списка — int`);
          return { code: `specrt.At(${xs.code}, ${i.code})`, type: (xs.type       ).of };
        }
        case '!_': {
          const x = go(n.args);
          if (x.type.k !== 'bool') fail(`! применяется к bool`);
          if (/^[\w.]+ != nil$/.test(x.code)) return { code: x.code.replace(' != nil', ' == nil'), type: BOOL, binary: true }; // !has(x)
          return { code: `!${wrap(x)}`, type: BOOL };
        }
        case '-_': {
          const x = go(n.args);
          if (x.type.k !== 'int') fail(`унарный минус — для int`);
          return { code: `-${wrap(x)}`, type: INT };
        }
        case '&&': case '||': {
          const a = go(n.args[0]);
          const b = narrow(present(n.args[0], n.op === '||'), () => go(n.args[1]));
          if (a.type.k !== 'bool' || b.type.k !== 'bool') fail(`${n.op} применяется к bool`);
          return { code: `${wrap(a)} ${n.op} ${wrap(b)}`, type: BOOL, binary: true };
        }
        case '?:': {
          // ленивое вычисление, как в CEL: `n > 0 ? a / n : 0` не должно делить на ноль
          const [c, l, r] = n.args;
          const cond = go(c);
          if (cond.type.k !== 'bool') fail(`условие в ?: должно быть bool, получено ${show(cond.type)}`);
          // пустой список в одной ветке — тип по другой: has(x) ? [x] : []
          const empty = (v     ) => v.op === 'list' && !v.args.length;
          if (empty(l) !== empty(r)) {
            const other = empty(l) ? narrow(present(c, true), () => go(r)) : narrow(present(c), () => go(l));
            if (other.type.k !== 'list') fail(`ветки ?: разных типов: список и ${show(other.type)}`);
            const none = `${goOf(other.type)}{}`;
            return { code: `func() ${goOf(other.type)} { if ${cond.code} { return ${empty(l) ? none : other.code} }; return ${empty(l) ? other.code : none} }()`, type: other.type };
          }
          const orNull = nullBranch(n, cond, go);
          if (orNull) return orNull;
          const isLit = (v     ) => v.op === 'value' && typeof v.args === 'string';
          const a = isLit(l) ? null : narrow(present(c), () => go(l)), b = isLit(r) ? null : narrow(present(c, true), () => go(r));
          const t = (a ?? b ?? go(l)).type;
          const x = a ? a.code : literalAs(l, t), y = b ? b.code : literalAs(r, t);
          // значение и необязательное значение того же типа — результат необязательный
          if (a && b && !same(a.type, b.type) && (a.type.k === 'ptr') !== (b.type.k === 'ptr')) {
            const [pa, pb] = [a, b].map(o => (o.type.k === 'ptr' ? o : { code: `${RTP}.Ptr(${o.code})`, type: { k: 'ptr', of: o.type }      }));
            if (same(pa.type, pb.type)) return { code: `func() ${goOf(pa.type)} { if ${cond.code} { return ${pa.code} }; return ${pb.code} }()`, type: pa.type };
          }
          if (a && b && !same(a.type, b.type)) fail(`ветки ?: разных типов: ${show(a.type)} и ${show(b.type)}`);
          if (!a && b && b.type.k !== 'string' && b.type.k !== 'enum') fail(`ветки ?: разных типов: string и ${show(b.type)}`);
          if (a && !b && a.type.k !== 'string' && a.type.k !== 'enum') fail(`ветки ?: разных типов: ${show(a.type)} и string`);
          return { code: `func() ${goOf(t)} { if ${cond.code} { return ${x} }; return ${y} }()`, type: t };
        }
        case '==': case '!=': case '<': case '<=': case '>': case '>=':
          return compare(n.op, n.args[0], n.args[1]);
        case '+': case '-': case '*': case '/': case '%': {
          const [a, b] = n.args.map(go);
          if (n.op === '+' && a.type.k === 'list' && same(a.type, b.type))
            return { code: `specrt.Concat(${a.code}, ${b.code})`, type: a.type };
          // склейка строк (даты — тоже строки: результат — просто строка)
          if (n.op === '+' && a.type.k === 'string' && b.type.k === 'string')
            return { code: `${a.cat ? a.code : wrap(a)} + ${wrap(b)}`, type: STR, binary: true, cat: true };
          if (a.type.k !== 'int' || b.type.k !== 'int') fail(`${n.op}: ожидались int, получено ${show(a.type)} и ${show(b.type)}`);
          return { code: `${wrap(a)} ${n.op} ${wrap(b)}`, type: INT, binary: true };
        }
        case 'list': {
          if (!n.args.length) return fail(`пустой список [] — только как значение поля-списка (тип элемента иначе неизвестен)`);
          const xs = n.args.map(go);
          if (xs.some((x     ) => !same(x.type, xs[0].type))) fail(`элементы списка разных типов`);
          return { code: `[]${goOf(xs[0].type)}{${xs.map((x     ) => x.code).join(', ')}}`, type: { k: 'list', of: xs[0].type } };
        }
        case 'in': {
          const [l, r] = n.args;
          const left = go(l);
          if (r.op === 'list') {
            const alts = r.args.map((v     ) => `${wrap(left)} == ${literalAs(v, left.type)}`);
            return { code: alts.join(' || '), type: BOOL, binary: true };
          }
          const right = go(r);
          // ключ в наборе значений (Record<unknown>): есть и не null — как has(self.extra.ключ)
          if (right.type.k === 'json') {
            if (left.type.k !== 'string') fail(`in: ключ набора значений — строка, получено ${show(left.type)}`);
            return { code: `specrt.JSONHas(${right.code}, ${left.code})`, type: BOOL };
          }
          // 'Student' in input.roles: строковый литерал в списке enum — значение enum
          if (right.type.k === 'list' && right.type.of.k === 'enum' && l.op === 'value' && typeof l.args === 'string')
            return { code: `slices.Contains(${right.code}, ${literalAs(l, right.type.of)})`, type: BOOL };
          if (right.type.k !== 'list' || !same(right.type.of, left.type)) fail(`in: ${show(left.type)} в ${show(right.type)}`);
          return { code: `slices.Contains(${right.code}, ${left.code})`, type: BOOL };
        }
        case 'call': {
          const [name, args] = n.args;
          if (name === 'size') {
            const x = go(args[0]);
            if (x.type.k !== 'list' && x.type.k !== 'string') fail(`size() от ${show(x.type)}`);
            // строка — число символов (как в CEL), а не байтов
            if (x.type.k === 'string') return { code: `int64(utf8.RuneCountInString(${x.code}))`, type: INT };
            return { code: `int64(len(${x.code}))`, type: INT };
          }
          if (name === 'has') {
            if (args[0].op !== '.') fail(`has() принимает поле`);
            const x = field(go(args[0].args[0]), args[0].args[1], true);
            if ((x       ).jsonKey) return { code: `specrt.JSONHas(${(x       ).jsonKey[0]}, ${JSON.stringify((x       ).jsonKey[1])})`, type: BOOL, binary: true };
            if (x.type.k === 'ptr') return { code: `${x.code} != nil`, type: BOOL, binary: true };
            if (x.type.k === 'list') return { code: `len(${x.code}) > 0`, type: BOOL, binary: true };
            return fail(`has() для обязательного поля — всегда true`);
          }
          if (name === 'words') {
            // words(s) — слова строки в нижнем регистре (поиск «по словам»: words(input.q).all(w, текст.lower().contains(w)))
            if (args.length !== 1) fail(`words(строка)`);
            const x = go(args[0]);
            if (x.type.k !== 'string') fail(`words: аргумент — строка, получено ${show(x.type)}`);
            return { code: `specrt.Words(${x.code})`, type: { k: 'list', of: STR } };
          }
          if (name === 'merge') {
            // merge(a, b) — набор значений b поверх a (null удаляет ключ): set: #{ extra: "merge(self.extra, input.extra)" }
            if (args.length !== 2) fail(`merge(набор, набор)`);
            const [a, b] = args.map(go);
            if (a.type.k !== 'json' || b.type.k !== 'json') fail(`merge: аргументы — наборы значений (Record<unknown>), получено ${show(a.type)} и ${show(b.type)}`);
            return { code: `specrt.JSONMerge(${a.code}, ${b.code})`, type: { k: 'json' } };
          }
          if ((ir       ).rules?.[name]) fail(`внешнее правило ${name}() — только целиком в @guard: @guard("${name}(…)", Ошибка)`);
          if (name === 'date' || name === 'endOfDay') {
            // date(момент) — дата в поясе проекта; endOfDay(дата) — момент 23:59:59 в поясе проекта (сроки: endOfDay(addWorkDays(…)))
            if (args.length !== 1) fail(`${name}(${name === 'date' ? 'момент' : 'дата'})`);
            const d = go(args[0]);
            if (name === 'date' && !(d.type.k === 'string' && (d.type       ).ts)) fail(`date: аргумент — момент (utcDateTime или now), получено ${show(d.type)}`);
            if (name === 'endOfDay' && !(d.type.k === 'string' && (d.type       ).date)) fail(`endOfDay: аргумент — дата (plainDate), получено ${show(d.type)}`);
            return name === 'date' ? { code: `specrt.DateOf(${d.code}, TimeZone)`, type: { k: 'string', date: true } } : { code: `specrt.EndOfDay(${d.code}, TimeZone)`, type: { k: 'string', ts: true }      };
          }
          if (name === 'minutesBetween') {
            // minutesBetween(a, b) — полных минут от момента a до b (b раньше — отрицательное): опоздание, длительность
            if (args.length !== 2) fail(`minutesBetween(момент, момент)`);
            const a = go(args[0]), b = go(args[1]);
            for (const [x, i] of [[a, 'первый'], [b, 'второй']]         )
              if (!(x.type.k === 'string' && (x.type       ).ts)) fail(`minutesBetween: ${i} аргумент — момент (utcDateTime или now), получено ${show(x.type)}`);
            return { code: `specrt.MinutesBetween(${a.code}, ${b.code})`, type: INT };
          }
          if (name === 'addDays') {
            // addDays(дата, n) — дата на n дней позже (n < 0 — раньше), по календарю, без часовых поясов
            if (args.length !== 2) fail(`addDays(дата, дни)`);
            const d = go(args[0]), k = go(args[1]);
            if (d.type.k !== 'string' || !(d.type       ).date) fail(`addDays: первый аргумент — дата (поле или параметр plainDate), получено ${show(d.type)}`);
            if (k.type.k !== 'int') fail(`addDays: второй аргумент — целое число дней`);
            return { code: `specrt.AddDays(${d.code}, ${k.code})`, type: { k: 'string', date: true } };
          }
          if (name === 'addWorkDays' || name === 'workDaysBetween') {
            // производственный календарь (@workCalendar): только там, где он читается в транзакции — команды и представления
            const cal = scope[WCAL];
            if (!cal) fail(`${name}() — только в командах и представлениях (календарь читается в их транзакции)${ir.workCalendar ? '' : '; и нужен агрегат с @workCalendar'}`);
            if (args.length !== 2) fail(name === 'addWorkDays' ? `addWorkDays(дата, рабочие дни)` : `workDaysBetween(дата, дата)`);
            const d = go(args[0]), k = go(args[1]);
            if (d.type.k !== 'string' || !(d.type       ).date) fail(`${name}: первый аргумент — дата (plainDate), получено ${show(d.type)}`);
            if (name === 'addWorkDays') {
              if (k.type.k !== 'int') fail(`addWorkDays: второй аргумент — целое число рабочих дней`);
              return { code: `${cal.go}.AddWorkDays(${d.code}, ${k.code})`, type: { k: 'string', date: true } };
            }
            if (k.type.k !== 'string' || !(k.type       ).date) fail(`workDaysBetween: второй аргумент — дата (plainDate)`);
            return { code: `${cal.go}.WorkDaysBetween(${d.code}, ${k.code})`, type: INT };
          }
          if (name === 'addWorkHours' || name === 'workHoursBetween') {
            // рабочие часы по производственному календарю: рабочий день — сутки [00:00, 24:00) в поясе проекта, нерабочий — 0 часов
            const cal = scope[WCAL];
            if (!cal) fail(`${name}() — только в командах и представлениях (календарь читается в их транзакции)${ir.workCalendar ? '' : '; и нужен агрегат с @workCalendar'}`);
            if (args.length !== 2) fail(name === 'addWorkHours' ? `addWorkHours(момент, рабочие часы)` : `workHoursBetween(момент, момент)`);
            const m = go(args[0]), k = go(args[1]);
            if (!(m.type.k === 'string' && (m.type       ).ts)) fail(`${name}: первый аргумент — момент (utcDateTime или now), получено ${show(m.type)}`);
            if (name === 'addWorkHours') {
              if (k.type.k !== 'int') fail(`addWorkHours: второй аргумент — целое число рабочих часов`);
              return { code: `${cal.go}.AddWorkHours(${m.code}, ${k.code}, TimeZone)`, type: { k: 'string', ts: true }      };
            }
            if (!(k.type.k === 'string' && (k.type       ).ts)) fail(`workHoursBetween: второй аргумент — момент (utcDateTime или now), получено ${show(k.type)}`);
            return { code: `${cal.go}.WorkHoursBetween(${m.code}, ${k.code}, TimeZone)`, type: INT };
          }
          if (name === 'string') {
            // string(x) — число или bool строкой (для текстов: '(' + string(event.price) + '★)')
            if (args.length !== 1) fail(`string(значение)`);
            const x = go(args[0]);
            if (x.type.k === 'int') return { code: `strconv.FormatInt(${x.code}, 10)`, type: STR };
            if (x.type.k === 'bool') return { code: `strconv.FormatBool(${x.code})`, type: STR };
            if (x.type.k === 'string') return x;
            if (x.type.k === 'enum') return { code: `string(${x.code})`, type: STR };
            return fail(`string() от ${show(x.type)}`);
          }
          if (name === 'sum') {
            const x = go(args[0]);
            if (x.type.k !== 'list' || x.type.of.k !== 'int') fail(`sum() принимает list<int>, получено ${show(x.type)}`);
            return { code: `specrt.Sum(${x.code})`, type: INT };
          }
          return fail(`функция ${name}() не поддержана`);
        }
        case 'rcall': {
          const [name, target, args] = n.args;
          if (name === 'all' || name === 'exists' || name === 'map' || name === 'filter') return lambda(target, args, name);
          if (STRING_METHODS[name]) {
            const x = go(target);
            if (x.type.k === 'ptr') fail(`.${name}() у необязательного значения: сначала has()`);
            if (x.type.k !== 'string') fail(`.${name}() — метод строки, а не ${show(x.type)}`);
            const [arity, out, fn] = STRING_METHODS[name];
            if (args.length !== arity) fail(`.${name}() — ${['без аргументов', 'один аргумент', 'два аргумента'][arity]}`);
            if (name === 'matches') {
              if (args[0].op !== 'value' || typeof args[0].args !== 'string') fail(`matches() — выражение только литералом: проверяется в модели`);
              const bad = re2Problem(args[0].args);
              if (bad) fail(`matches('${args[0].args}'): ${bad}`);
              return { code: `${RTP}.Matches(${x.code}, ${JSON.stringify(args[0].args)})`, type: BOOL };
            }
            if (name === 'replace') {
              // s.replace(выражение, замена) — все совпадения; выражение — литерал (проверяется, как у matches), замена — как есть ($1 не подставляется)
              if (args[0].op !== 'value' || typeof args[0].args !== 'string') fail(`replace() — выражение только литералом: проверяется в модели`);
              const bad = re2Problem(args[0].args);
              if (bad) fail(`replace('${args[0].args}', …): ${bad}`);
              const r = go(args[1]);
              if (r.type.k === 'ptr') fail(`.replace(): замена — необязательное значение: сначала has()`);
              if (r.type.k !== 'string') fail(`.replace(): замена — строка, а не ${show(r.type)}`);
              return { code: `${RTP}.Replace(${x.code}, ${JSON.stringify(args[0].args)}, ${r.code})`, type: STR };
            }
            if (!arity) return { code: `${fn}(${x.code})`, type: out };
            const a = go(args[0]);
            if (a.type.k !== 'string') fail(`.${name}() — аргумент строка, а не ${show(a.type)}`);
            return { code: `${fn}(${x.code}, ${a.code})`, type: out };
          }
          return fail(`метод .${name}() не поддержан`);
        }
        default:
          return fail(`конструкция «${n.op}» не поддержана`);
      }
    }

    // значение по типу места, куда оно пишется: строковый литерал поля-enum — значение enum,
    // ['Admin', 'Parent'] в поле list<enum> — список значений, [] — пустой список того же типа; то же в ветках ?:
    function typed(n     , t               )      {
      if (t?.k === 'enum' && n.op === 'value' && typeof n.args === 'string') return { code: literalAs(n, t), type: t };
      if (t?.k === 'list' && n.op === 'list') {
        const xs = n.args.map((x     ) => typed(x, t.of));
        for (const x of xs) if (!same(x.type, t.of)) fail(`элемент списка — ${show(x.type)}, ожидался ${show(t.of)}`);
        return { code: `[]${goOf(t.of)}{${xs.map((x     ) => x.code).join(', ')}}`, type: t };
      }
      // литерал словаря по типу модели: {'n': s.n, 'text': s.text} в поле JourneyStage — структура
      if (t?.k === 'model' && n.op === 'map') {
        const fields = ir.types[t.name];
        if (!fields) fail(`литерал структуры: ${t.name} — не модель`);
        const parts           = [];
        const seen = new Set        ();
        for (const [kn, vn] of n.args) {
          if (kn.op !== 'value' || typeof kn.args !== 'string') fail(`ключ литерала структуры — строка с именем поля`);
          const f = fields[kn.args];
          if (!f) fail(`у ${t.name} нет поля «${kn.args}»`);
          seen.add(kn.args);
          const want = fromField(f), base = want.k === 'ptr' ? want.of : want;
          const x = typed(vn, base);
          if (!same(x.type, base)) fail(`${t.name}.${kn.args}: ожидался ${show(base)}, получено ${show(x.type)}`);
          parts.push(`${pascal(kn.args)}: ${want.k === 'ptr' ? `specrt.Ptr(${x.code})` : x.code}`);
        }
        for (const [f, fd] of Object.entries     (fields)) if (!fd.optional && !seen.has(f)) fail(`литерал ${t.name}: нет поля «${f}»`);
        return { code: `${t.name}{${parts.join(', ')}}`, type: t };
      }
      // список + список в поле-списке: элементы — по типу поля (литерал структуры, enum, [])
      if (t?.k === 'list' && n.op === '+') {
        const a = typed(n.args[0], t), b = typed(n.args[1], t);
        if (!same(a.type, t) || !same(b.type, t)) fail(`+: ожидались ${show(t)}, получено ${show(a.type)} и ${show(b.type)}`);
        return { code: `specrt.Concat(${a.code}, ${b.code})`, type: t };
      }
      if (t?.k === 'list' && t.of.k === 'model' && n.op === 'rcall' && n.args[0] === 'map') return lambda(n.args[1], n.args[2], 'map', t.of);
      if (t && n.op === '?:' && (n.args[1].op === 'list' || n.args[2].op === 'list' || t.k === 'enum' || t.k === 'model')) {
        const cond = go(n.args[0]);
        if (cond.type.k !== 'bool') fail(`условие в ?: должно быть bool, получено ${show(cond.type)}`);
        const orNull = nullBranch(n, cond, x => typed(x, t));
        if (orNull) return orNull;
        const a = narrow(present(n.args[0]), () => typed(n.args[1], t)), b = narrow(present(n.args[0], true), () => typed(n.args[2], t));
        if (!same(a.type, b.type)) fail(`ветки ?: разных типов: ${show(a.type)} и ${show(b.type)}`);
        return { code: `func() ${goOf(a.type)} { if ${cond.code} { return ${a.code} }; return ${b.code} }()`, type: a.type };
      }
      return go(n);
    }

    let ast     ;
    try { ast = parse(expr).ast; } catch (e     ) { fail(`синтаксис: ${e.message.split('\n')[0]}`); }
    // null — «нет значения»: только целиком как значение необязательного поля (set, аргумент необязательного параметра)
    if (ast?.op === 'value' && ast.args === null) {
      if (want?.k === 'ptr') return { code: 'nil', type: want };
      fail(`null — только для необязательного поля или параметра («нет значения»)`);
    }
    if (assume) {
      let cond     ;
      try { cond = parse(assume).ast; } catch { cond = undefined; }
      if (cond) return narrow(present(cond), () => typed(ast, want?.k === 'ptr' ? want.of : want));
    }
    return typed(ast, want?.k === 'ptr' ? want.of : want);
  }

  // связи, прочитанные из выражений как поля («Агрегат.связь») — с прошлого вызова takeNeeds: им нужны загрузчики (loaderName)
  const takeNeeds = ()           => { const out = [...needs].sort(); needs.clear(); return out; };
  return { translate, fromField, goOf, takeNeeds };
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

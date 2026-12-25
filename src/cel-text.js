// CEL -> текст для людей (читаемый вид модели, src/render-model.ts).
// Поля агрегата — `поле`, параметры команды — *параметр*, связанный агрегат — `связь.поле`, значения — «значение».
//   self.paidAmount + input.amount <= self.total   ->  `paidAmount` + *amount* ≤ `total`
//   !has(self.email)                               ->  `email` не указан
//   self.lines.all(l, l.amount >= 0)               ->  для каждого из `lines`: `amount` ≥ 0
// С контекстом (IR, агрегат, команда) вместо имён из кода — названия из @label:
//   `оплачено` + *сумма* ≤ `к оплате`;  `статус` = «просрочен»

import { parse } from '@marcbachmann/cel-js';
import { formatScaled } from './scale.js';
import { expandRules } from './rules.js';
import { letAnchor } from './lets.js';

// view — cmd это представление; guard — проверка представления (связи — по параметрам, self нет)
import { eventFieldLabel } from './labels.js';
                                                                                                                                                                                                     // ensures — постусловие: поля записи «до» (self) и «после» (result)   // item — агрегат элемента invokesEach (eachWhen, args)   // event — выражение уведомления (@notify): event.<поле> и связи события   // raw — само определение @rule: не сворачивать в название
                                                                                

const OPS                         = { '==': '=', '!=': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥', '+': '+', '-': '−', '*': '×', '/': '÷', '%': 'mod' };
// приоритет: больше — связывает сильнее
const PREC                         = { '?:': 1, '||': 2, '&&': 3, '==': 4, '!=': 4, '<': 4, '<=': 4, '>': 4, '>=': 4, in: 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };

// название для людей: @label из IR, иначе имя из кода
export const labelOf = (ir     , key        , fallback = key.split('.').pop() ) => ir?.labels?.[key] ?? fallback;

// Тот же текст без разметки Markdown (diff: страница и терминал). Знаки разметки из самих литералов и названий на время
// вывода подменяются служебными символами: `self.id == '*'` и `self.id == '**'` должны остаться разными условиями.
const MARKS = '`*[]()', HIDDEN = 0xE000;
const hide = (s        ) => s.replace(/[`*[\]()]/g, c => String.fromCharCode(HIDDEN + MARKS.indexOf(c)));
const show = (s        ) => s.replace(/[\uE000-\uE005]/g, c => MARKS[c.charCodeAt(0) - HIDDEN]);
const hiddenLabels = new WeakMap                                ();
export function celPlain(expr        , ctx         )         {
  const labels = ctx?.ir?.labels ?? {};
  if (!hiddenLabels.has(labels)) hiddenLabels.set(labels, Object.fromEntries(Object.entries        (labels).map(([k, v]) => [k, hide(v)])));
  const md = celText(expr, { ...ctx, agg: ctx?.agg ?? '', ir: ctx?.ir && { ...ctx.ir, labels: hiddenLabels.get(labels) }, hideMarks: true });
  return show(md.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*]/g, ''));
}
// литералы выражения — с подменёнными знаками разметки
function hideLiterals(n     )       {
  if (Array.isArray(n)) n.forEach(hideLiterals);
  else if (n && typeof n === 'object') {
    if (n.op === 'value' && typeof n.args === 'string') n.args = hide(n.args);
    else hideLiterals(n.args);
  }
}

/** want — тип результата (например, enum поля, в которое пишется значение): строковые литералы показываются как значения enum. */
export function celText(expr        , ctx         , want     )         {
  // выражение с @rule в IR развёрнуто — показываем, как написано: правило — названием со ссылкой на определение
  // @let — у команды: как написано, с именами значений (они — подписями; в читаемом виде — ссылкой на «Расчёт»).
  // raw (explain): значения — тоже именами (формула — в «Расчёте»), а @rule — раскрыты, как раньше
  const command = ctx?.cmd && !ctx.view ? ctx.ir?.aggregates?.[ctx.agg]?.commands?.[ctx.cmd] : undefined;
  const lets = command?.lets;
  const written = command?.letSrc?.[expr];
  // def — определение @let как написано (не искать, во что оно раскрыто в местах использования)
  const unrule = (e        ) => { try { return expandRules(e, ctx .ir.aggregates[ctx .agg].rules ?? {}); } catch { return e; } };
  if (ctx?.def) { if (ctx.raw) expr = unrule(expr); }
  else if (!ctx?.raw) expr = written ?? ctx?.ir?.exprSrc?.[ctx.agg]?.[expr] ?? expr;
  else if (written) expr = unrule(written);
  const letOf = (n        ) => !lets?.[n] ? undefined
    : ctx?.raw ? lets[n].label : `[${lets[n].label}](#${letAnchor(ctx .agg, ctx .cmd , n)})`;
  const ruleOf = (n        ) => (ctx?.ir?.aggregates?.[ctx.agg]?.rules?.[n]
    ? `[${ctx.ir.labels?.[`${ctx.agg}.${n}`] ?? n}](#rule-${ctx.agg.toLowerCase()}-${n.toLowerCase()})` : undefined);
  let ast     ;
  try { ast = parse(expr).ast; } catch { return '`' + (ctx?.hideMarks ? hide(expr) : expr) + '`'; }
  const ir = ctx?.ir;
  const lambdaVars = new Map                            ();   // переменная -> модель элемента списка
  // вложенные лямбды: переменные видны по имени (*s*.`номер` ≥ *t*.`номер`), иначе не различить
  const named = (expr.match(/\.(all|exists|map|filter)\(/g) ?? []).length > 1;
  if (ctx?.hideMarks) { hideLiterals(ast); expr = hide(expr); }

  const cmdOf = () => ctx?.cmd ? (ctx.view ? ir?.aggregates[ctx.agg]?.views?.[ctx.cmd] : ir?.aggregates[ctx.agg]?.commands[ctx.cmd]) : undefined;
  // поле модели: тип и название
  function fieldOf(model                    , f        )                            {
    if (!ir || !model) return { ty: undefined, label: f };
    if (model.startsWith('event:')) return { ty: ir.events?.[model.slice(6)]?.[f], label: eventFieldLabel(ir, f) };
    const a = ir.aggregates[model];
    const ty = a ? (a.fields[f] ?? (a.derived?.[f] !== undefined ? { type: 'int' } : undefined)) : ir.types[model]?.[f];
    return { ty, label: labelOf(ir, `${model}.${f}`, f) };
  }
  // корень пути: self, input, связь, переменная лямбды
  function root(name        )                                                                               {
    if (name === 'self') return { model: ctx?.agg, text: '', ...(ctx?.ensures ? { when: 'до' } : {}) };
    if (name === 'result' && ctx?.ensures) return { model: ctx.agg, text: '', when: 'после' };
    if (name === 'input') return { text: '', input: true };
    if (name === 'actor') return { text: '' };
    if (name === 'item' && ctx?.item) return { model: ctx.item, text: labelOf(ir, ctx.item, ctx.item).toLowerCase() };
    if (ctx?.event) {
      if (name === 'event') return { model: `event:${ctx.event}`, text: '' };
      const er = ir?.eventRelations?.[ctx.event]?.[name];
      if (er) return { model: er.aggregate, text: labelOf(ir, er.aggregate, name) };
    }
    if (lambdaVars.has(name)) return { model: lambdaVars.get(name), text: named ? `*${name}*` : '' };
    if (ctx?.cmd && (ctx.guard || !ctx.view)) {   // связь по параметру: проверка представления, фабрика
      const pr = cmdOf()?.relations?.[name];
      if (pr && !pr.many) return { model: pr.aggregate, text: labelOf(ir, `${ctx.agg}.${ctx.cmd}.${pr.param}`, pr.param) };
    }
    const rel = ir?.aggregates[ctx .agg]?.relations?.[name];
    if (rel) return { model: rel.aggregate, text: labelOf(ir, `${ctx .agg}.${rel.field}`, name) };
    if (!ir) return { text: name };
    return undefined;
  }
  // путь поля: self.a -> `a`; input.x -> *x*; invoice.status -> `invoice.status`
  function path(n     )                                       {
    if (n.op !== '.' || n.args[0].op !== 'id') return undefined;
    const r = root(n.args[0].args);
    if (!r) return undefined;
    const f = n.args[1];
    if (n.args[0].args === 'actor' && f === 'id') return { text: '**тот, кто выполняет**', ty: { type: 'string' } };
    if (n.args[0].args === 'actor' && f === 'role') return { text: '**роль того, кто выполняет**', ty: { type: 'enum', enum: ir?.roleEnum } };
    if (r.input) {
      const p = ctx?.cmd ? cmdOf()?.params?.[f] : undefined;
      return { text: `*${ir && ctx?.cmd ? labelOf(ir, `${ctx.agg}.${ctx.cmd}.${f}`, f) : f}*`, ty: p };
    }
    const { ty, label } = fieldOf(r.model, f);
    if (r.text.startsWith('*')) return { text: `${r.text}.\`${label}\``, ty }; // переменная лямбды по имени
    if (r.when) return { text: `\`${label}\` ${r.when}`, ty };   // постусловие: до или после команды
    return { text: '`' + (r.text ? r.text + '.' : '') + label + '`', ty };
  }
  // связь-список (@refs) по имени: название и модель элемента
  const manyRel = (n     ) => {
    if (n.op !== 'id' || !ir || !ctx?.agg) return undefined;
    const rels = ctx.guard ? cmdOf()?.relations ?? {} : { ...(ir.aggregates[ctx.agg]?.relations ?? {}), ...(ctx.cmd && !ctx.view ? cmdOf()?.relations ?? {} : {}) };
    const h = ir.aggregates[ctx.agg]?.hasMany?.[n.args];
    if (h) return { text: '`' + labelOf(ir, `${ctx.agg}.${n.args}`, n.args) + '`', model: h.aggregate           };   // @hasMany
    const r = rels[n.args];
    if (!r?.many) return undefined;
    const label = r.param ? labelOf(ir, `${ctx.agg}.${ctx.cmd}.${r.param}`, r.param) : labelOf(ir, `${ctx.agg}.${r.field}`, r.field);
    return { text: r.param ? `*${label}*` : '`' + label + '`', model: r.aggregate           };
  };
  const typeOf = (n     )     => n.op === 'rcall' && n.args[0] === 'filter' ? typeOf(n.args[1]) : path(n)?.ty ?? (manyRel(n) ? { type: 'list', of: { type: 'model', model: manyRel(n) .model } } : undefined);

  function value(v        , w    )         {
    if (v === '') return 'пусто';
    return `«${w?.type === 'enum' && ir ? labelOf(ir, `${w.enum}.${v}`, v) : v}»`;
  }

  // x >= atTime(d, "07:00") && x < atTime(d, "22:00") — «с 07:00 до 22:00»: конец не входит
  const dayWindow = ([a, b]       ) => {
    const at = (n     ) => n.op === 'call' && n.args[0] === 'atTime' ? n.args[1] : undefined;
    if (a?.op !== '>=' || b?.op !== '<') return;
    const from = at(a.args[1]), to = at(b.args[1]);
    if (!from || !to || go(a.args[0]) !== go(b.args[0]) || go(from[0]) !== go(to[0])) return;
    return { x: a.args[0], day: from[0], from: from[1].args, to: to[1].args };
  };
  function go(n     , outer = 0, w     )         {
    const wrap = (s        , p        ) => (p < outer ? `(${s})` : s);
    const p = path(n);
    if (p) return p.text;
    switch (n.op) {
      case 'value':
        if (typeof n.args === 'string') return value(n.args, w);
        if (typeof n.args === 'boolean') return n.args ? 'да' : 'нет';
        if (n.args === null) return 'нет значения';
        // число рядом с полем @scale (сравнение) — в том же виде, что поле: 6000 -> «60,00»
        if ((typeof n.args === 'bigint' || Number.isInteger(n.args)) && (w       )?.scale) return formatScaled((w       ).scale, n.args);
        return String(n.args);
      case 'id': return lambdaVars.has(n.args) ? (named ? `*${n.args}*` : manyRel(n)?.text ?? n.args)
        : ruleOf(n.args) ?? letOf(n.args) ?? manyRel(n)?.text ?? n.args;
      case '.': return `${go(n.args[0], 7)}.\`${n.args[1]}\``;   // поле не по пути (xs[0].name)
      case '[]': return `${go(n.args[0], 7)}[${go(n.args[1])}]`;
      case 'map': return `{${n.args.map(([k, v]       ) => `${k.args}: ${go(v)}`).join(', ')}}`;
      case 'list': return n.args.length ? `{${n.args.map((x     ) => go(x, 0, w?.type === 'list' ? w.of : w)).join(', ')}}` : 'пусто';
      case '!_': {
        const x = n.args;
        if (x.op === 'call' && x.args[0] === 'has') return `${go(x.args[1][0])} не указан`;
        return `не ${go(x, 7)}`;
      }
      case '-_': return `−${go(n.args, 7)}`;
      case '&&': case '||': {
        const pr = PREC[n.op], span = n.op === '&&' && dayWindow(n.args);
        if (span) return wrap(`${go(span.x, 5)} с ${span.from} до ${span.to} дня ${go(span.day, 7)}`, 4);
        // «и» внутри «или» — всегда в скобках: так читается однозначно
        const inner = n.op === '||' ? PREC['&&'] + 1 : pr;
        return wrap(`${go(n.args[0], inner)} ${n.op === '&&' ? '**и**' : '**или**'} ${go(n.args[1], inner)}`, pr);
      }
      case '?:': {
        const [c, a, b] = n.args;
        return wrap(`если ${go(c, 2)}, то ${go(a, 2, w)}, иначе ${go(b, 2, w)}`, 1);
      }
      case 'in': {
        const [l, r] = n.args;
        return wrap(`${go(l, 5)} ∈ ${go(r, 5, typeOf(l))}`, 4);
      }
      case 'call': {
        const [name, args] = n.args;
        if (name === 'has') return `${go(args[0])} указан`;
        if (name === 'size') return `размер ${go(args[0], 7)}`;
        if (name === 'string') return go(args[0], 7);   // число строкой — в тексте это то же число
        if (name === 'addWorkDays') {
          const k = args[1], lit = k.op === 'value' ? Number(k.args) : k.op === '-_' && k.args.op === 'value' ? -Number(k.args.args) : undefined;
          return lit === undefined ? `${go(args[0], 5)} + ${go(k, 6)} рабочих дней` : `${go(args[0], 5)} ${lit < 0 ? '−' : '+'} ${Math.abs(lit)} рабочих дней`;
        }
        if (name === 'workDaysBetween') return `рабочих дней с ${go(args[0], 7)} по ${go(args[1], 7)}`;
        if (name === 'addWorkHours') {
          const k = args[1], lit = k.op === 'value' ? Number(k.args) : k.op === '-_' && k.args.op === 'value' ? -Number(k.args.args) : undefined;
          return lit === undefined ? `${go(args[0], 5)} + ${go(k, 6)} рабочих часов` : `${go(args[0], 5)} ${lit < 0 ? '−' : '+'} ${Math.abs(lit)} рабочих часов`;
        }
        if (name === 'workHoursBetween') return `рабочих часов с ${go(args[0], 7)} по ${go(args[1], 7)}`;
        if (name === 'words') return `слова ${go(args[0], 7)}`;
        if (name === 'startOfDay') return `начало дня ${go(args[0], 7)}`;
        if (name === 'atTime') return `${args[1].args} дня ${go(args[0], 7)}`;
        if (name === 'addMinutes') {
          const k = args[1], lit = k.op === 'value' ? Number(k.args) : k.op === '-_' && k.args.op === 'value' ? -Number(k.args.args) : undefined;
          return lit === undefined ? `${go(args[0], 5)} + ${go(k, 6)} мин.` : `${go(args[0], 5)} ${lit < 0 ? '−' : '+'} ${Math.abs(lit)} мин.`;
        }
        if (name === 'minutesBetween') return `полных минут от ${go(args[0], 7)} до ${go(args[1], 7)}`;
        if (name === 'addDays') {
          const k = args[1], lit = k.op === 'value' ? Number(k.args) : k.op === '-_' && k.args.op === 'value' ? -Number(k.args.args) : undefined;
          return lit === undefined ? `${go(args[0], 5)} + ${go(k, 6)} дн.` : `${go(args[0], 5)} ${lit < 0 ? '−' : '+'} ${Math.abs(lit)} дн.`;
        }
        if (name === 'addMonths') {
          const k = args[1], lit = k.op === 'value' ? Number(k.args) : k.op === '-_' && k.args.op === 'value' ? -Number(k.args.args) : undefined;
          return lit === undefined ? `${go(args[0], 5)} + ${go(k, 6)} мес.` : `${go(args[0], 5)} ${lit < 0 ? '−' : '+'} ${Math.abs(lit)} мес.`;
        }
        if (name === 'dayOfMonth') return `число месяца ${go(args[0], 7)}`;
        if (name === 'sum') {
          const a = args[0];
          if (a.op === 'rcall' && a.args[0] === 'map') return `сумма ${lambda(a)}`;
          return `сумма ${go(a, 7)}`;
        }
        return `${name}(${args.map((x     ) => go(x)).join(', ')})`;
      }
      case 'rcall': {
        const [name] = n.args;
        // строки: «*логин* без пробелов по краям в нижнем регистре подходит под `^[a-z]+$`»
        const [, tgt, sargs] = n.args;
        if (name === 'trim') return `${go(tgt, 7)} без пробелов по краям`;
        if (name === 'lowerAscii' || name === 'lower') return `${go(tgt, 7)} в нижнем регистре`;
        if (name === 'matches') return wrap(`${go(tgt, 7)} подходит под \`${sargs[0]?.args}\``, 4);
        // замена по выражению: «*наименование* без `^(ООО|АО)[ ]*`», с непустой заменой — «… с заменой `-` на «_»»
        if (name === 'replace') {
          const [re, repl] = sargs ?? [];
          const pat = '`' + String(re?.args) + '`';
          return repl?.op === 'value' && repl.args === '' ? `${go(tgt, 7)} без ${pat}` : `${go(tgt, 7)} с заменой ${pat} на ${go(repl, 7)}`;
        }
        if (name === 'startsWith') return wrap(`${go(tgt, 7)} начинается с ${go(sargs[0], 7)}`, 4);
        if (name === 'endsWith') return wrap(`${go(tgt, 7)} заканчивается на ${go(sargs[0], 7)}`, 4);
        if (name === 'contains') return wrap(`${go(tgt, 7)} содержит ${go(sargs[0], 7)}`, 4);
        // поиск по словам: words(q).all(w, текст.contains(w)) — «все слова q есть в тексте»
        if (name === 'all' && tgt?.op === 'call' && tgt.args[0] === 'words') {
          const [, , [v, body]] = n.args;
          if (body?.op === 'rcall' && body.args[0] === 'contains' && body.args[2]?.[0]?.op === 'id' && body.args[2][0].args === v.args)
            return wrap(`все слова ${go(tgt.args[1][0], 7)} есть в ${go(body.args[1], 7)}`, 4);
        }
        if (name === 'all') return `для каждого ${named ? '' : 'из '}${lambda(n)}`;
        if (name === 'exists') return `хотя бы для одного ${named ? '' : 'из '}${lambda(n)}`;
        if (name === 'map') return lambda(n);
        if (name === 'filter') {
          // list.filter(v, v != X) -> «list без X»
          const [, target, [v, body]] = n.args;
          if (body.op === '!=' && body.args[0].op === 'id' && body.args[0].args === v.args) return `${go(target, 7)} без ${go(body.args[1], 7)}`;
          return `(${lambda(n)})`;
        }
        return '`' + expr + '`';
      }
      default:
        // size(x) > 0 / == 0 -> «x не пусто» / «x пусто»
        if ((n.op === '>' || n.op === '==') && n.args[0].op === 'call' && n.args[0].args[0] === 'size' && n.args[1].op === 'value' && Number(n.args[1].args) === 0)
          return `${go(n.args[0].args[1][0])} ${n.op === '>' ? 'не пусто' : 'пусто'}`;
        // равенство условий: (A) ⇔ (B)
        if ((n.op === '==' || n.op === '!=') && [n.args[0], n.args[1]].some(boolish))
          return wrap(`(${go(n.args[0])}) ${n.op === '==' ? '⇔' : '⇎'} (${go(n.args[1])})`, 4);
        // склейка строк с литералом — шаблон текста: "`имя` подтвердил(а): «`название`»"
        if (n.op === '+') {
          const parts        = [];
          const flat = (x     ) => { if (x.op === '+') { flat(x.args[0]); flat(x.args[1]); } else parts.push(x); };
          flat(n);
          if (parts.some(x => x.op === 'value' && typeof x.args === 'string'))
            return '"' + parts.map(x => x.op === 'value' && typeof x.args === 'string' ? x.args : go(x, 7)).join('') + '"';
        }
        if (OPS[n.op]) {
          const pr = PREC[n.op];
          const [l, r] = n.args;
          const cmp = PREC[n.op] === 4;   // сравнение: литерал справа — значение того же типа, что слева
          // умножение и деление: число-множитель безразмерно — масштаб @scale (60,00) к нему не относится
          const ow = PREC[n.op] === 6 && (w       )?.scale ? { ...w, scale: undefined }       : w;
          return wrap(`${go(l, pr, cmp ? typeOf(r) : ow)} ${OPS[n.op]} ${go(r, pr + 1, cmp ? typeOf(l) : ow)}`, pr);
        }
        return '`' + expr + '`';
    }
  }

  function boolish(n     )          {
    return ['==', '!=', '<', '<=', '>', '>=', 'in', '&&', '||', '!_'].includes(n.op) || (n.op === 'call' && n.args[0] === 'has')
      || (n.op === 'rcall' && ['matches', 'startsWith', 'endsWith', 'contains'].includes(n.args[0]));
  }

  // list.all(v, body) -> `list`: body;  sum(list.map(v, body)) -> body по `list`
  function lambda(n     )         {
    const [name, target, [v, body]] = n.args;
    const lt = typeOf(target);
    lambdaVars.set(v.args, lt?.type === 'list' ? lt.of?.model : undefined);
    const b = go(body);
    lambdaVars.delete(v.args);
    const tgt = named ? `*${v.args}* из ${go(target)}` : go(target);
    return name === 'map' ? `${b} по ${tgt}` : name === 'filter' ? `${tgt}, где ${b}` : `${tgt}: ${b}`;
  }

  return go(ast, 0, want);
}

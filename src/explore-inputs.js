// Входы поиска контрпримеров (F03, D3): от действия сценария — варианты, в каждом изменено одно измерение:
// целый параметр (точки форм analyze, их соседи, 0, 1, границы типа), перечисление и строка (значения, литералы,
// пустая, длина у границы, не по формату @matches), роль (из @by и одна вне его), участник (из списка связи и посторонний), время (у границ
// minutesBetween и ± минута), даты и моменты (у границ сравнений: равно, ± день или секунда; отсутствующий параметр
// подставляется), необязательный параметр из has() — с ним и без него. Сначала — детерминированные границы, затем случайные значения по seed.
import { conditionAxes,                     } from './analyze-conditions.js';
import { expressionIndex } from './expr-scope.js';
import { canonInt, precisionEdges } from './bigint.js';
import { addMonths, atTime, dateOf, idKinds, idNumber, idPrefixes, nextId, scenarioRange,                                  } from './lib.js';
import { HHMM } from './cel-typed.js';
                                                      

                                                                             
// dim 'given' (план 1.17, D6): key — «Тип.id.поле» связанной записи в given сценария
                                                                                                                              
                                                              
                                                                        

// стенд вне списков связи: такого id нет ни в одном списке участников
export const OUTSIDER = 'explore-outsider';
const compareInts = (a        , b        ) => a < b ? -1 : a > b ? 1 : 0;

// деревья условий из IR — как у analyze (общий разбор, области имён мест)
const indexes = new WeakMap                      ();
export function treesOf(ir    , type        , name        )                 {
  let at = indexes.get(ir);
  if (!at) { at = new Map(expressionIndex(ir).all.map(x => [`${x.site}\u0000${x.expr}`, x.r.node])); indexes.set(ir, at); }
  const command = `${type}.${name}`, map = at;
  return (expr, w) => map.get(`${w.guard !== undefined ? `${command}.@guard#${w.guard}` : `${command}#${w.branch}.when`}\u0000${expr}`);
}

// LCG: тот же поток, что у parity --cases
function stream(seed        ) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
}

const conditionsOf = (cmd         ) => [...(cmd.guards ?? []).map(g => g.expr), ...cmd.branches.flatMap(b => (b.when ? [b.when] : []))];

export function stepVariations(ir    , type        , name        , ctx             , opt                                     = {})              {
  const agg = ir.aggregates[type], cmd = agg.commands[name];
  const out              = [], seen = new Set        ([JSON.stringify(ctx.action)]);
  const push = (action        , ...changed          ) => {
    const k = JSON.stringify(action);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ action, changed });
  };
  const withArg = (key        , to         , why        ) =>
    push({ ...ctx.action, args: { ...ctx.action.args, [key]: to } }, { dim: 'param', key, from: ctx.action.args[key], to, why });
  const axes = conditionAxes(agg, cmd, treesOf(ir, type, name));
  const self = ctx.self ?? {};
  const next = stream(opt.seed ?? 1);
  const extras                 = [];

  // 1. целые параметры: точки форм — решаем форму относительно параметра при прочих значениях сценария
  for (const [key, f] of Object.entries(cmd.params ?? {})) {
    if (f.type !== 'int' || f.optional && ctx.action.args[key] === undefined) continue;
    const [min, max] = scenarioRange(f);
    const ok = (n        ) => n >= min && n <= max;
    const points                               = [];
    for (const x of axes) if (x.kind === 'form') {
      const t = x.terms.find(t => t.base === 'input' && t.key === key);
      if (!t) continue;
      let rest = 0n, known = true;
      for (const o of x.terms) if (o !== t) {
        const v = (o.base === 'input' ? ctx.action.args : self)[o.key];
        if (typeof v !== 'bigint' && !Number.isSafeInteger(v)) { known = false; break; }
        rest += o.coef * BigInt(v);
      }
      if (!known) continue;
      for (const p of x.points) {
        const d = p - rest;
        if (d % t.coef === 0n) points.push({ n: d / t.coef, why: `граница ${x.name} = ${p}` });
      }
    }
    points.sort((a, b) => compareInts(a.n, b.n));
    for (const p of points) if (ok(p.n)) withArg(key, canonInt(p.n), p.why);
    for (const n of [0n, 1n]) if (ok(n)) withArg(key, canonInt(n), String(n));
    for (const n of [min, max]) withArg(key, canonInt(n), n === min ? 'наименьшее значение типа' : 'наибольшее значение типа');
    if (f.big) for (const n of precisionEdges) withArg(key, canonInt(n), 'граница точности JavaScript');
    // случайное значение внутри каждого промежутка между границами — после детерминированных
    const cuts = [...new Set([min, ...points.map(p => p.n).filter(ok), ...(f.big ? precisionEdges : []), max])].sort(compareInts);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const lo = cuts[i], hi = cuts[i + 1];
      if (hi - lo > 1n) extras.push(() => {
        const width = hi - lo - 1n;
        const offset = f.big ? ((BigInt(next()) << 32n) | BigInt(next())) % width : BigInt(next() % Math.min(Number(width), 0xffffffff));
        withArg(key, canonInt(lo + 1n + offset), `случайное между ${lo} и ${hi}`);
      });
    }
  }

  // 2. перечисления — каждое значение; строки — литералы условий, пустая, длина у границы, значения @oneOf
  for (const [key, f] of Object.entries(cmd.params ?? {})) {
    const cur = ctx.action.args[key];
    if (f.type === 'enum') for (const v of f.values ?? []) withArg(key, v, 'значение перечисления');
    if (f.type !== 'string') continue;
    for (const x of axes) if (x.kind === 'choice' && x.base === 'input' && x.key === key) for (const v of x.literals) withArg(key, v, 'литерал условия');
    // формат (план 1.17 D5): шаблоны @matches параметра и input.<ключ>.matches('…') в условиях — по два значения не по
    // шаблону: рядом с заданным и короткое (шаблоны языка — общее подмножество RE2 и JS)
    const patterns = new Set        (((f       ).checks ?? []).filter((c     ) => c.kind === 'matches' && typeof c.value === 'string').map((c     ) => c.value));
    for (const m of conditionsOf(cmd).join('\n').matchAll(new RegExp(`input\\.${key}\\.matches\\((["'])((?:\\\\.|(?!\\1).)*)\\1\\)`, 'g')))
      patterns.add(m[2] .replace(/\\(.)/g, '$1'));
    for (const pattern of patterns) {
      let re                    ;
      try { re = new RegExp(pattern, 'u'); } catch { continue; }
      const bad = [typeof cur === 'string' ? `${cur}~` : undefined, 'x', '~', ' '].filter((v)              => v !== undefined && !re .test(v));
      for (const v of bad.slice(0, 2)) withArg(key, v, `не по формату ${pattern}`);
    }
    for (const c of (f       ).checks ?? []) {
      if (c.kind === 'nonEmpty') { withArg(key, '', 'пустая строка'); withArg(key, '   ', 'только пробелы'); }
      if (c.kind === 'atMost' && Number.isSafeInteger(c.value)) { withArg(key, 'я'.repeat(c.value), `длина ${c.value}`); withArg(key, 'я'.repeat(c.value + 1), `длина ${c.value + 1}`); }
      if (c.kind === 'atLeast' && typeof cur === 'string' && Number.isSafeInteger(c.value) && c.value > 0) { withArg(key, 'я'.repeat(c.value - 1), `длина ${c.value - 1}`); withArg(key, 'я'.repeat(c.value), `длина ${c.value}`); }
      if (c.kind === 'oneOf' && Array.isArray(c.value)) { for (const v of c.value) withArg(key, v, 'значение @oneOf'); withArg(key, '~', 'значение вне @oneOf'); }
    }
  }

  // 3. роль — каждая из @by и первая вне его; участник — из списков связи и посторонний
  const roles           = (ir       ).roles ?? (ir       ).actors ?? [];
  for (const r of cmd.actors ?? []) if (r !== ctx.action.actor) push({ ...ctx.action, actor: r }, { dim: 'role', from: ctx.action.actor, to: r, why: 'роль из @by' });
  const outside = roles.find(r => !(cmd.actors ?? []).includes(r));
  if (outside) push({ ...ctx.action, actor: outside }, { dim: 'role', from: ctx.action.actor, to: outside, why: 'роль вне @by' });
  const text = conditionsOf(cmd).join('\n'), members                                = [];
  for (const m of text.matchAll(/actor\.id in (self|\w+)\.(\w+)/g)) {
    const base = m[1] , field = m[2] ;
    const rel = base === 'self' ? undefined : agg.relations?.[base];
    const record = base === 'self' ? self : rel?.field ? ctx.world[rel.aggregate]?.[self[rel.field]] : undefined;
    for (const id of Array.isArray(record?.[field]) ? record [field] : []) members.push({ id: String(id), why: `участник из ${base}.${field}` });
  }
  for (const m of text.matchAll(/self\.(\w+) == actor\.id|actor\.id == self\.(\w+)/g)) {
    const field = (m[1] ?? m[2]) , v = self[field];
    if (typeof v === 'string') members.push({ id: v, why: `участник = self.${field}` });
  }
  if (members.length || /actor\.id/.test(text)) members.push({ id: OUTSIDER, why: 'посторонний участник' });
  for (const m of members) if (m.id !== ctx.action.as) push({ ...ctx.action, as: m.id }, { dim: 'as', from: ctx.action.as, to: m.id, why: m.why });

  // 4. время — у границ minutesBetween(now, self.x) ⋚ N и ± минута, если условия читают now
  if (ctx.action.at && /\bnow\b/.test(text)) {
    const at = Date.parse(ctx.action.at), MIN = 60000;
    const atIso = (ms        ) => new Date(ms).toISOString().replace('.000Z', 'Z');
    const moved = (ms        , why        ) => { if (Number.isFinite(ms)) push({ ...ctx.action, at: atIso(ms) }, { dim: 'at', from: ctx.action.at, to: atIso(ms), why }); };
    for (const m of text.matchAll(/minutesBetween\((now|self\.(\w+)), (now|self\.(\w+))\)\s*(<=|>=|<|>|==|!=)\s*(-?\d+)/g)) {
      const [, a, fa, , fb, , n] = m, field = a === 'now' ? fb : fa, base = Date.parse(self[field ]);
      if (!field || !Number.isFinite(base)) continue;
      const point = a === 'now' ? base - Number(n) * MIN : base + Number(n) * MIN;   // minutesBetween(a, b) = b − a
      for (const d of [-1, 0, 1]) moved(point + d * MIN, `граница ${m[0]}`);
    }
    // время суток: atTime(…, "07:00") и начало дня — в тот же день, сама граница и секунда до неё
    const day = dateOf(ctx.action.at), clocks = [...text.matchAll(/["'](\d\d:\d\d)["']/g)].map(m => m[1]).filter(t => HHMM.test(t));
    if (/\bstartOfDay\(/.test(text)) clocks.push('00:00');
    if (/\b(atTime|startOfDay)\(/.test(text)) for (const t of new Set(clocks)) for (const d of [-1000, 0]) moved(Date.parse(atTime(day, t)) + d, `граница ${t}`);
    // срок от поля записи в днях или месяцах — день границы и соседние; рабочие дни — ещё и дни рядом: календарь здесь неизвестен
    for (const m of text.matchAll(/(addDays|addMonths|addWorkDays)\((?:self\.(\w+)|date\(self\.(\w+)\)), (-?\d+)\)/g)) {
      const from = self[(m[2] ?? m[3]) ], n = Number(m[4]);
      if (typeof from !== 'string') continue;
      const start = m[3] ? dateOf(from) : from;
      let edge = start;
      if (m[1] === 'addMonths') try { edge = addMonths(start, BigInt(n)); } catch { continue; }   // вне 0001–9999 годов
      const noon = Date.parse(atTime(edge, '12:00')) + (m[1] === 'addMonths' ? 0 : n * 1440 * MIN);
      const near = m[1] === 'addWorkDays' ? [-4, -3, -2, -1, 0, 1, 2, 3, 4] : [-1, 0, 1];
      for (const d of near) moved(noon + d * 1440 * MIN, `граница ${m[0]}`);
    }
    // рабочие часы от момента записи — у границы и после ночи или выходных
    for (const m of text.matchAll(/workHoursBetween\(self\.(\w+), now\)\s*(?:<=|>=|<|>|==|!=)\s*(\d+)/g)) {
      const from = Date.parse(self[m[1] ]), n = Number(m[2]);
      if (Number.isFinite(from)) for (const h of [n - 1, n, n + 1, n + 24, n + 72]) moved(from + h * 60 * MIN, `граница ${m[0]}`);
    }
    for (const m of text.matchAll(/dayOfMonth\(date\(now\)\)\s*(?:<=|>=|<|>|==|!=)\s*(?:self\.(\w+)|(\d+))/g)) {
      const n = Number(m[1] ? self[m[1]] : m[2]);
      if (n >= 1 && n <= 31) for (const d of [-1, 0, 1]) moved(Date.parse(atTime(`${day.slice(0, 8)}01`, '12:00')) + (n - 1 + d) * 1440 * MIN, `граница ${m[0]}`);
    }
    if (Number.isFinite(at)) { moved(at - MIN, 'на минуту раньше'); moved(at + MIN, 'на минуту позже'); }
  }

  // 5. даты и моменты — у границ сравнений с другим входом или полем записи (равно, на день / секунду раньше и позже);
  // необязательный параметр, которого нет в сценарии, подставляется (план 1.17, D4): иначе условие о нём не проверить
  const base = (key        ) => {
    const t = cmd.params?.[key]?.type, v = ctx.action.args[key];
    if (typeof v === 'string') return v;
    const day = (ctx.action.at ?? '2026-01-01').slice(0, 10);
    return t === 'plainDate' ? day : t === 'utcDateTime' ? `${day}T00:00:00Z` : undefined;
  };
  const shift = (key        , v        , d        ) => {
    const t = cmd.params?.[key]?.type;
    if (t === 'plainDate') { const ms = Date.parse(`${v}T00:00:00Z`); return Number.isFinite(ms) ? new Date(ms + d * 86400000).toISOString().slice(0, 10) : undefined; }
    if (t === 'utcDateTime') { const ms = Date.parse(v); return Number.isFinite(ms) ? new Date(ms + d * 1000).toISOString().replace('.000Z', 'Z') : undefined; }
  };
  const temporal = (key        ) => ['plainDate', 'utcDateTime'].includes(cmd.params?.[key]?.type ?? '');
  // несколько параметров за раз (граница пары отсутствующих входов): по изменению на параметр
  const withArgs = (set      , why        ) =>
    push({ ...ctx.action, args: { ...ctx.action.args, ...set } }, ...Object.entries(set).map(([key, to])         => ({ dim: 'param', key, from: ctx.action.args[key], to, why })));
  const COMPARE = /\b(input|self)\.(\w+)\s*(<=|>=|<|>|==|!=)\s*(input|self)\.(\w+)/g;
  for (const m of text.matchAll(COMPARE)) {
    const [, b1, k1, , b2, k2] = m;
    const sides = [[b1, k1], [b2, k2]].filter(([b, k]) => b === 'input' && temporal(k ))                      ;
    if (!sides.length) continue;
    const [, key] = sides[0], other = sides[1]?.[1] ?? (b1 === 'input' && k1 === key ? k2 : k1);
    const otherIsInput = sides.length === 2;
    const ref = otherIsInput ? base(other ) : self[other ];
    if (typeof ref !== 'string') continue;
    for (const [d, why] of [[0, 'равно'], [-1, 'раньше'], [1, 'позже']]         ) {
      const v = shift(key, ref, d);
      if (v === undefined) continue;
      const set       = { [key]: v };
      if (otherIsInput && ctx.action.args[other ] === undefined) set[other ] = ref;
      withArgs(set, `граница ${m[0]}: ${why}`);
    }
  }
  // has(input.x): необязательный параметр — с ним и без него
  for (const m of text.matchAll(/has\(input\.(\w+)\)/g)) {
    const key = m[1] , f = cmd.params?.[key];
    if (!f?.optional) continue;
    if (ctx.action.args[key] === undefined) {
      const v = temporal(key) ? base(key) : f.type === 'int' ? 0 : f.type === 'string' ? 'x' : f.type === 'boolean' ? true : f.type === 'enum' ? f.values?.[0] : undefined;
      if (v !== undefined) withArg(key, v, `has(input.${key}): параметр задан`);
    } else {
      const { [key]: _, ...args } = ctx.action.args;
      push({ ...ctx.action, args }, { dim: 'param', key, from: ctx.action.args[key], to: undefined, why: `has(input.${key}): параметра нет` });
    }
  }

  for (let i = 0; i < (opt.random ?? 0) && extras.length; i++) extras[next() % extras.length]();
  return out;
}

// цепочка (D3.5): команды, которые после шага можно попробовать с записью в этом статусе — разрешённые матрицей,
// и одна запрещённая (её отказ — тоже исход), по порядку модели
export function nextCommands(ir    , type        , status        )                                       {
  const agg = ir.aggregates[type], out                                       = [];
  let refused                    ;
  for (const [name, cmd] of Object.entries(agg.commands)) {
    if (cmd.factory) continue;
    if (cmd.from.includes(status) && !cmd.forbidden?.[status]) out.push({ name, allowed: true });
    else refused ??= name;
  }
  if (refused) out.push({ name: refused, allowed: false });
  return out;
}

// Связанные записи (план 1.17, D6): условия команды читают поле записи по ссылке (pet.status, clinic.vetIds,
// pet.ownerId) — варианты given, в каждом изменено одно поле одной такой записи: перечисление — каждое другое значение,
// ссылка или строка — посторонний id, список — пустой. Запись — по id из параметра ссылки (или из записи команды).
// patch — правка given: и разобранного (записи вида — список), и записанного в файле (объект или список)
// raw — given из файла: id — как в сценарии (по легенде «id домена → запись в сценарии»); иначе — разобранный, id домена
                                                                                                                                      
export function givenVariations(ir    , type        , name        , given                  , ctx             , legend                           , pairs = false, wide = pairs)                   {
  if (!given || typeof given !== 'object' || 'use' in given) return [];
  const agg = ir.aggregates[type], cmd = agg.commands[name];
  // условия и эффекты (staff.position == 'Vet' ? … в set): что читает команда
  const effects = cmd.branches.flatMap(b => Object.values        ((b       ).set ?? {}));
  const text = [...conditionsOf(cmd), ...effects].join('\n'), out                   = [], seen = new Set        ();
  const formsOf = (aggregate        , id        ) => {
    const forms = [...(legend?.get(id) ?? [])];
    const inGiven = (g      ) => { const r = g[aggregate]; return new Set((Array.isArray(r) ? r : r ? [r] : []).map((x      ) => String(x?.id))); };
    return (g      ) => forms.find(f => inGiven(g).has(f)) ?? forms.find(f => f.startsWith(aggregate.toLowerCase())) ?? id;
  };
  // значение входа в списке своей записи (input.x in self.L): перенос в каждый другой такой список — в нём одном
  const lists = [...new Set([...text.matchAll(/input\.(\w+) in self\.(\w+)/g)].map(m => `${m[1]}\u0000${m[2]}`))].map(k => k.split('\u0000')                    );
  const selfId = ctx.self?.id;
  if (typeof selfId === 'string') for (const [key, L] of lists) {
    const v = ctx.action.args[key];
    if (v === undefined || (Array.isArray(ctx.self [L]) && ctx.self [L].includes(v) && lists.filter(x => x[0] === key).every(([, o]) => o === L || !ctx.self [o]?.includes?.(v)))) continue;
    const shownIn = formsOf(type, selfId), set       = {};
    for (const [k2, o] of lists) if (k2 === key && Array.isArray(ctx.self [o])) set[o] = o === L ? [...ctx.self [o].filter((x         ) => x !== v), v] : ctx.self [o].filter((x         ) => x !== v);
    const patch = (g      , raw = false) => Object.entries(set).reduce                  ((acc, [f, val]) => acc && patchGiven(acc, type, raw ? shownIn(acc) : selfId, f, val), g);
    if (patch(given)) out.push({ patch, changed: Object.entries(set).filter(([f, val]) => JSON.stringify(val) !== JSON.stringify(ctx.self [f]))
      .map(([f, val]) => ({ dim: 'given', key: `${type}.${shownIn(given)}.${f}`, from: ctx.self [f], to: val, why: `input.${key} — только в self.${L}` })) });
  }
  // литералы, с которыми условие сравнивает поле: previous.note != ''
  const literalsOf = (path        ) => [...text.matchAll(new RegExp(`\\b${path.replace('.', '\\.')}\\s*[!=]=\\s*(['"])((?:(?!\\1)[^\\\\])*)\\1`, 'g'))].map(m => m[2] );
  // другая запись вида: которая уже есть в мире сценария или копия нынешней с новым id (совпало уникальное поле — вход отпадёт сам)
  const second = (aggregate        , id        ) => {
    const there = Object.keys(ctx.world[aggregate] ?? {}).find(k => k !== id);
    if (there) { const form = formsOf(aggregate, there); return { id: there, shown: form(given), add: (g      ) => g, form }; }
    if (!wide || !ctx.world[aggregate]?.[id]) return;
    const kind = idKinds(ir)[aggregate] , next = kind === 'text' ? `${id}_2` : nextId(kind, Object.keys(ctx.world[aggregate] )), n = idNumber(kind, next), prefix = idPrefixes(ir)[aggregate];
    const written = prefix && n ? `${prefix}_${n}` : next, now = formsOf(aggregate, id);
    return { id: next, shown: written, form: () => written, add: (g      , raw = false)       => withCopy(g, aggregate, raw ? now(g) : id, raw ? written : next) };
  };
  // необязательное поле записи, наличие которого проверяет условие: has(self.closedAt) — без него
  if (wide && typeof selfId === 'string') for (const f of new Set([...text.matchAll(/has\(self\.(\w+)\)/g)].map(m => m[1]))) {
    const cur = ctx.self [f];
    if (cur === undefined || cur === null || !agg.fields[f]?.optional) continue;
    const shownIn = formsOf(type, selfId), patch = (g      , raw = false) => patchGiven(g, type, raw ? shownIn(g) : selfId, f, null);
    if (patch(given)) out.push({ patch, changed: [{ dim: 'given', key: `${type}.${shownIn(given)}.${f}`, from: cur, to: null, why: `has(self.${f})` }] });
  }
  // участник — только в одном из списков, которые читает условие (actor.id in clinic.managerIds), и в каждой роли из @by:
  // одной ролью или одной записью такого исхода не получить
  if (pairs) {
    const who = ctx.action.as, own = [...new Set([...text.matchAll(/actor\.id in (\w+)\.(\w+)/g)].map(m => `${m[1]}\u0000${m[2]}`))].map(k => k.split('\u0000')                    );
    const place = (alias        ) => {
      const crel = (cmd       ).relations?.[alias], rel = agg.relations?.[alias]       ;
      const aggregate                     = alias === 'self' ? type : rel?.aggregate ?? crel?.aggregate;
      const id = alias === 'self' ? ctx.self?.id : crel ? ctx.action.args[crel.param] : rel?.field ? ctx.action.args[rel.field] ?? ctx.self?.[rel.field] : undefined;
      const record = aggregate && !rel?.many && typeof id === 'string' ? alias === 'self' ? ctx.self : ctx.world[aggregate]?.[id] : undefined;
      return record && { aggregate: aggregate , id: id          , record };
    };
    if (who) for (const [alias, L] of own) {
      const at = place(alias);
      if (!at || !Array.isArray(at.record[L])) continue;
      const set       = {}, shownIn = formsOf(at.aggregate, at.id);
      for (const [a, f] of own) if (a === alias && Array.isArray(at.record[f])) set[f] = [...at.record[f].filter((x         ) => x !== who), ...(f === L ? [who] : [])];
      const patch = (g      , raw = false) => Object.entries(set).reduce                  ((acc, [f, val]) => acc && patchGiven(acc, at.aggregate, raw ? shownIn(acc) : at.id, f, val), g);
      if (!patch(given)) continue;
      const lists = Object.entries(set).filter(([f, val]) => JSON.stringify(val) !== JSON.stringify(at.record[f]))
        .map(([f, val])         => ({ dim: 'given', key: `${at.aggregate}.${shownIn(given)}.${f}`, from: at.record[f], to: val, why: `участник — только в ${alias}.${L}` }));
      for (const actor of cmd.actors) if (actor !== 'System') out.push({ patch, action: { actor }, changed: [...lists, ...(actor !== ctx.action.actor ? [{ dim: 'role'         , from: ctx.action.actor, to: actor, why: 'роль из @by' }] : [])] });
    }
  }
  // числа связанных записей, которые читает команда: их сравнивают между собой (a.free < b.free) — границы у каждого
  const numbers = new Set        ();
  const relatedId = (alias        ) => { const c = (cmd       ).relations?.[alias], r = agg.relations?.[alias]       ; return c ? { aggregate: c.aggregate, id: ctx.action.args[c.param] } : r?.field && !r.many ? { aggregate: r.aggregate, id: ctx.action.args[r.field] ?? ctx.self?.[r.field] } : undefined; };
  if (wide) for (const [, alias, field] of text.matchAll(/\b([a-z]\w*)\.(\w+)\b(?!\s*\()/g)) {
    const at = relatedId(alias ), v = at && ir.aggregates[at.aggregate]?.fields[field ]?.type === 'int' ? ctx.world[at.aggregate]?.[at.id          ]?.[field ] : undefined;
    if (typeof v === 'bigint' || Number.isSafeInteger(v)) for (const d of [-1n, 0n, 1n]) numbers.add(BigInt(v          ) + d);
  }
  for (const m of text.matchAll(/\b([a-z]\w*)\.(\w+)\b(?!\s*\()/g)) {
    const [, alias, field] = m;
    // связь агрегата (поле записи) или команды (параметр-ссылка, @ref на параметре)
    const crel = (cmd       ).relations?.[alias ]                                                    ;
    const rel = agg.relations?.[alias ] ?? (crel ? { aggregate: crel.aggregate, field: undefined, param: crel.param } : undefined);
    if (!rel || (rel       ).many || seen.has(`${alias}.${field}`)) continue;
    seen.add(`${alias}.${field}`);
    const t = ir.aggregates[rel.aggregate], f = t?.fields?.[field ];
    if (!f || field === 'id') continue;
    const id = (rel       ).param ? ctx.action.args[(rel       ).param] : rel.field ? ctx.action.args[rel.field] ?? ctx.self?.[rel.field] : undefined;
    const record = typeof id === 'string' ? ctx.world[rel.aggregate]?.[id] : undefined;
    if (!record) continue;
    const cur = record[field ];
    // как записан в сценарии: легенда общая для видов (у числовых ключей «1» — и owner_1, и pet_1) — тот, что есть у вида
    const shownIn = formsOf(rel.aggregate, id          );
    const shown = shownIn(given);
    // ссылка — на другую запись того же вида, если она есть в мире сценария (новую не добавляем: уникальные поля образца)
    const target = f.type.startsWith('ref:') ? f.type.slice(4) : undefined;
    const curShown = target && typeof cur === 'string' ? formsOf(target, cur)(given) : cur;
    const other = target ? second(target, typeof cur === 'string' ? cur : '') : undefined;
    const values            = f.type === 'enum' ? (f.values ?? []).filter((v        ) => v !== cur)
      : f.type === 'list' ? (Array.isArray(cur) && cur.length ? [[]] : [])
      : target ? (other ? [other.shown] : [])
      : f.type === 'string' ? [...(cur !== OUTSIDER ? [OUTSIDER] : []), ...(wide ? literalsOf(`${alias}.${field}`).filter(v => v !== cur) : [])]
      : f.type === 'int' && wide ? [...numbers].filter(n => String(n) !== String(cur) && n >= scenarioRange(f)[0] && n <= scenarioRange(f)[1]).map(canonInt) : [];
    for (const v of values) {
      const patch = (g      , raw = false) => patchGiven(other ? other.add(g, raw) : g, rel.aggregate, raw ? shownIn(g) : id          , field , target && !raw ? other .id : v);
      if (patch(given)) out.push({ patch, changed: [{ dim: 'given', key: `${rel.aggregate}.${shown}.${field}`, from: target ? curShown : cur, to: v, why: `условие читает ${alias}.${field}` }] });
    }
  }
  // смена владельца (план 1.49, M1): ссылка своей записи, по которой условие читает связь или которую сравнивает, — на другую запись
  if (wide && typeof selfId === 'string') for (const f of new Set([...text.matchAll(/\b([a-z]\w*)\.(\w+)/g)].map(m => m[1] === 'self' ? m[2] : (agg.relations?.[m[1] ]       )?.field))) {
    const target = f && agg.fields[f]?.type?.startsWith('ref:') ? agg.fields[f].type.slice(4)           : undefined, cur = f && ctx.self [f];
    const other = target && typeof cur === 'string' ? second(target, cur) : undefined;
    if (!other || ctx.action.args[f] !== undefined) continue;
    const shownIn = formsOf(type, selfId), patch = (g      , raw = false) => patchGiven(other.add(g, raw), type, raw ? shownIn(g) : selfId, f, raw ? other.form(g) : other.id);
    if (patch(given)) out.push({ patch, changed: [{ dim: 'given', key: `${type}.${shownIn(given)}.${f}`, from: formsOf(target , cur)(given), to: other.shown, why: `другая запись ${target}` }] });
  }
  // вторая связанная запись: параметр-ссылка — на копию, у которой отличается только id
  if (wide) for (const [alias, r] of Object.entries((cmd       ).relations ?? {})                                                    ) {
    const cur = ctx.action.args[r.param], other = typeof cur === 'string' && new RegExp(`\\b(?:${alias}|input\\.${r.param})\\b`).test(text) ? second(r.aggregate, cur) : undefined;
    if (!other) continue;
    out.push({ patch: (g, raw = false) => other.add(g, raw), action: { args: { ...ctx.action.args, [r.param]: other.id } }, changed: [{ dim: 'param', key: r.param, from: cur, to: other.id, why: `другая запись ${r.aggregate}` }] });
  }
  return out;
}
// given с копией записи под новым id; запись без id — образец вида: чтобы не спутать две, она получает свой id явно
function withCopy(given      , aggregate        , id        , next        )       {
  const list = [given[aggregate] ?? {}].flat()          , at = list.findIndex(r => r?.id === id), i = at >= 0 ? at : list.findIndex(r => r?.id === undefined), own = i >= 0 ? list[i]  : {};
  const named = i >= 0 ? list.with(i, { id, ...own }) : [...list, { id }];
  return structuredClone({ ...given, [aggregate]: [...named, { ...own, id: next }] });
}
// given с изменённым полем записи: запись вида — объект (одна) или список (по id); нет в given — добавляется с id
export function patchGiven(given      , aggregate        , id        , field        , value         )                   {
  const g = structuredClone(given), cur = g[aggregate];
  if (cur === undefined) { g[aggregate] = { id, [field]: value }; return g; }
  if (Array.isArray(cur)) {
    let i = cur.findIndex((r      ) => r?.id === id);
    if (i < 0 && cur.filter((r      ) => r?.id === undefined).length === 1) i = cur.findIndex((r      ) => r?.id === undefined);   // запись без id — образец вида с этим id
    if (i < 0) { cur.push({ id, [field]: value }); return g; }
    cur[i] = { ...cur[i], [field]: value };
    return g;
  }
  if (cur && typeof cur === 'object') {
    if (cur.id !== undefined && cur.id !== id) { g[aggregate] = [cur, { id, [field]: value }]; return g; }
    g[aggregate] = { ...cur, [field]: value };
    return g;
  }
}

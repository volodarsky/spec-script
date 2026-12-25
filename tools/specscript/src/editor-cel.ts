// CEL для редактора: какие имена модели стоят в условии и что можно написать в месте курсора. Правила типов — в
// cel-typed.ts; здесь тип нужен только чтобы найти поле, поэтому обязательность, единицы и has() не проверяются:
// подсказка работает и в недописанном выражении.
import { parse } from '@marcbachmann/cel-js';
import { STRING_METHODS, WCAL, type Scope, type T } from './cel-go.ts';
import { createCelTyped } from './cel-typed.ts';
import type { Rules } from './rules.ts';

// Имя модели: «вид:владелец.имя» — одно и то же в TypeSpec, CEL и сценарии
//   type:Invoice, member:Invoice.paid (поле, @derived, значение перечисления), rel:Invoice.pet, rel:Invoice.Pay.pet,
//   rule:Invoice.withinChange, let:Invoice.Pay.accepted, op:Invoice.Pay, param:Invoice.Pay.amount, as:Visit.Finish.newInvoice
export type Occurrence = { symbol: string; start: number; end: number };
export type Option = { label: string; kind: 'field' | 'relation' | 'variable' | 'rule' | 'let' | 'function' | 'value' | 'type' | 'command' | 'key'; detail?: string; symbol?: string };
export type CelContext = {
  scope: Scope;
  aggregate?: string;      // чьи @rule
  op?: string;             // «Агрегат.Команда»: @let и связи параметров
  event?: string;          // уведомление: связи события
  want?: T;                // что ждёт место: значения перечисления, поля структуры
  noLets?: boolean;
  fields?: string;         // @groupBy: поле агрегата — без self
  functions?: string[];    // @groupBy, @totals: свои функции
};

const FUNCTIONS: Record<string, string> = {
  has: 'есть ли значение: has(self.поле)', size: 'длина строки или списка', words: 'слова строки в нижнем регистре', string: 'число строкой',
  date: 'дата момента в поясе проекта', startOfDay: 'начало дня', atTime: 'время этого дня: atTime(дата, "07:00")', endOfDay: 'конец дня', addMinutes: 'момент через n минут', addDays: 'дата через n дней', addMonths: 'дата через n месяцев', dayOfMonth: 'число месяца: от 1 до 31', minutesBetween: 'минут между моментами', merge: 'набор значений с заменёнными ключами',
  addWorkDays: 'дата через рабочие дни', workDaysBetween: 'рабочих дней между датами', addWorkHours: 'момент через рабочие часы', workHoursBetween: 'рабочих часов между моментами',
};
const CALENDAR = ['addWorkDays', 'workDaysBetween', 'addWorkHours', 'workHoursBetween'];
const LIST_METHODS: Record<string, string> = { exists: 'есть элемент: exists(x, условие)', all: 'все элементы: all(x, условие)', filter: 'отбор: filter(x, условие)', map: 'преобразование: map(x, выражение)' };
const MACROS = new Set(Object.keys(LIST_METHODS));
const strip = (t: T | undefined): T | undefined => (t?.k === 'ptr' ? strip(t.of) : t);
const own = (o: any, k: string) => o && Object.hasOwn(o, k);

// ir — с параметрами команд (withInputs)
export function createEditorCel(ir: any) {
  const { fromField, show } = createCelTyped(ir);
  const inputOp = new Map<string, string>();
  for (const [an, a] of Object.entries<any>(ir.aggregates)) for (const n of [...Object.keys(a.commands ?? {}), ...Object.keys(a.views ?? {})]) inputOp.set(`${n}Input`, `${an}.${n}`);
  const fieldType = (f: any): T | undefined => { try { return f && fromField(f); } catch { return; } };
  const list = (aggregate: string): T => ({ k: 'list', of: { k: 'model', name: aggregate } });

  const command = (c: CelContext) => { const [a, n] = c.op?.split('.') ?? []; return a ? ir.aggregates[a]?.commands[n] ?? ir.aggregates[a]?.views?.[n] : undefined; };
  const rules = (c: CelContext): Rules => ir.aggregates[c.aggregate ?? '']?.rules ?? {};
  const lets = (c: CelContext): Rules => (c.noLets ? {} : command(c)?.lets ?? {});
  const relation = (name: string, c: CelContext): string =>
    c.event ? `rel:${c.event}.${name}` : own(command(c)?.relations, name) ? `rel:${c.op}.${name}` : `rel:${c.aggregate}.${name}`;

  function members(t: T | undefined): Record<string, { type?: T; option: Option }> {
    const s = strip(t), out: Record<string, { type?: T; option: Option }> = {};
    if (s?.k === 'list') { for (const [n, d] of Object.entries(LIST_METHODS)) out[n] = { option: { label: n, kind: 'function', detail: d } }; return out; }
    if (s?.k === 'string') { for (const n of Object.keys(STRING_METHODS)) out[n] = { type: STRING_METHODS[n][1], option: { label: n, kind: 'function', detail: 'метод строки' } }; return out; }
    if (s?.k !== 'model') return out;
    const a = ir.aggregates[s.name], op = inputOp.get(s.name), label = (n: string) => ir.labels?.[`${op ?? s.name}.${n}`];
    const add = (n: string, type: T | undefined, kind: Option['kind'], symbol?: string) => {
      out[n] = { type, option: { label: n, kind, detail: [type && show(type), label(n)].filter(Boolean).join(' — '), symbol } };
    };
    for (const [n, f] of Object.entries<any>(a?.fields ?? ir.types[s.name] ?? {})) add(n, fieldType(f), 'field', op ? `param:${op}.${n}` : s.name === 'Actor' ? undefined : `member:${s.name}.${n}`);
    for (const [n, expr] of Object.entries<string>(a?.derived ?? {})) add(n, typeOf(expr, { scope: { self: { go: '', type: s, kind: 'self' } } }), 'field', `member:${s.name}.${n}`);
    for (const [n, r] of Object.entries<any>(a?.relations ?? {})) add(n, r.many ? list(r.aggregate) : { k: 'model', name: r.aggregate }, 'relation', `rel:${s.name}.${n}`);
    for (const [n, h] of Object.entries<any>(a?.hasMany ?? {})) add(n, list(h.aggregate), 'relation', `rel:${s.name}.${n}`);
    return out;
  }

  const active = new Set<string>();
  function typeOf(expr: string, c: CelContext): T | undefined {
    if (active.has(expr)) return;   // цикл @rule: о нём сообщает проверка модели
    active.add(expr);
    try { return walk(parse(expr).ast, expr, c, () => {}, c.want); } catch { return; } finally { active.delete(expr); }
  }

  function walk(n: any, expr: string, c: CelContext, emit: (o: Occurrence) => void, want?: T): T | undefined {
    const go = (x: any, w?: T) => walk(x, expr, c, emit, w);
    const at = (symbol: string | undefined, start: number, name: string) => { if (symbol && expr.slice(start, start + name.length) === name) emit({ symbol, start, end: start + name.length }); };
    const w = strip(want);
    switch (n.op) {
      case 'value':
        if (typeof n.args === 'string' && w?.k === 'enum' && ir.enums[w.name]?.includes(n.args)) at(`member:${w.name}.${n.args}`, n.start + 1, n.args);
        return typeof n.args === 'string' ? { k: 'string' } : typeof n.args === 'boolean' ? { k: 'bool' } : typeof n.args === 'bigint' ? { k: 'int' } : undefined;
      case 'id': {
        const name = n.args as string, s = c.scope[name];
        if (s) {
          if (s.kind === 'relation') at(relation(name, c), n.start, name);
          if (s.kind === 'created') at(`as:${c.op}.${name}`, n.start, name);
          return s.type;
        }
        for (const [kind, rs, owner] of [['let', lets(c), c.op], ['rule', rules(c), c.aggregate]] as const) if (own(rs, name)) {
          at(`${kind}:${owner}.${name}`, n.start, name);
          return typeOf(rs[name].expr, { ...c, want: undefined });
        }
        const f = c.fields ? members({ k: 'model', name: c.fields })[name] : undefined;
        if (f) at(f.option.symbol, n.start, name);
        return f?.type;
      }
      case '.': case '.?': {
        const base = go(n.args[0]), name = n.args[1] as string, m = members(base)[name];
        if (!m || m.option.kind === 'function') return;
        at(m.option.symbol, n.end - name.length, name);
        return m.type;
      }
      case '[]': { const l = strip(go(n.args[0])); go(n.args[1]); return l?.k === 'list' ? l.of : undefined; }
      case '!_': case '-_': return go(n.args);
      case '&&': case '||': go(n.args[0]); go(n.args[1]); return { k: 'bool' };
      case '?:': { go(n.args[0]); const a = go(n.args[1], want), b = go(n.args[2], want); return a ?? b; }
      case '==': case '!=': case '<': case '<=': case '>': case '>=': {
        const [a, b] = n.args, literal = (x: any) => x.op === 'value';
        if (literal(a)) go(a, go(b)); else go(b, go(a));
        return { k: 'bool' };
      }
      case 'in': {
        const [a, b] = n.args;
        if (a.op === 'value') { const l = strip(go(b)); go(a, l?.k === 'list' ? l.of : undefined); }
        else { const t = go(a); go(b, t && { k: 'list', of: t }); }
        return { k: 'bool' };
      }
      case 'list': {
        let of: T | undefined;
        for (const x of n.args) of = go(x, w?.k === 'list' ? w.of : undefined) ?? of;
        return w?.k === 'list' ? w : of && { k: 'list', of };
      }
      case 'map':
        for (const [k, v] of n.args) {
          const m = typeof k.args === 'string' ? members(w)[k.args] : undefined;
          if (m) at(m.option.symbol, k.start + 1, k.args); else go(k);
          go(v, m?.type);
        }
        return w;
      case 'call': n.args[1].forEach((x: any) => go(x)); return RESULT[n.args[0]];
      case 'rcall': {
        const [name, target, args] = n.args, t = strip(go(target));
        if (!MACROS.has(name) || args[0]?.op !== 'id') { args.forEach((x: any) => go(x)); return STRING_METHODS[name]?.[1]; }
        const inner = { ...c, scope: { ...c.scope, [args[0].args]: { go: '', type: t?.k === 'list' ? t.of : { k: 'json' } as T, kind: 'local' as const } } };
        let body: T | undefined;
        for (const x of args.slice(1)) body = walk(x, expr, inner, emit, name === 'map' && w?.k === 'list' ? w.of : undefined);
        return name === 'filter' ? t : name === 'map' ? body && { k: 'list', of: body } : { k: 'bool' };
      }
      default:   // + - * / %
        if (Array.isArray(n.args)) { const [a, b] = n.args.map((x: any) => (x?.op ? go(x, want) : undefined)); return a ?? b; }
    }
  }
  const RESULT: Record<string, T> = { has: { k: 'bool' }, size: { k: 'int' }, string: { k: 'string' }, date: { k: 'string', date: true }, words: { k: 'list', of: { k: 'string' } } };

  function occurrences(expr: string, c: CelContext): Occurrence[] {
    const out: Occurrence[] = [];
    try { walk(parse(expr).ast, expr, c, o => out.push(o), c.want); } catch { /* ошибку в выражении показывает проверка модели */ }
    return out;
  }

  // Начало последнего операнда в тексте: «a && size(self.items.filter(x, x.ok))» -> начало «size(…)»
  function operand(text: string): number {
    let i = text.length;
    for (;;) {
      const before = i;
      if (text[i - 1] === ')' || text[i - 1] === ']') {
        let depth = 0, quote = '';
        const opens: number[] = [];
        for (let k = 0; k < i; k++) {   // скобки внутри строк не считаются
          const ch = text[k];
          if (quote) { if (ch === '\\') k++; else if (ch === quote) quote = ''; continue; }
          if (ch === "'" || ch === '"') quote = ch;
          else if (ch === '(' || ch === '[') { opens.push(k); depth++; }
          else if (ch === ')' || ch === ']') { depth--; const o = opens.pop(); if (k === i - 1) { if (o === undefined || depth < 0) return i; i = o; break; } }
        }
        if (i === before) return i;
      }
      while (i > 0 && /[\w$]/.test(text[i - 1])) i--;
      if (text[i - 1] === '.' && i > 1) { i--; continue; }
      return i;
    }
  }

  // Переменные макросов, в теле которых стоит курсор: self.items.exists(x, x.|
  function locals(text: string, c: CelContext): CelContext {
    const open: number[] = [];
    let quote = '';
    for (let k = 0; k < text.length; k++) {
      const ch = text[k];
      if (quote) { if (ch === '\\') k++; else if (ch === quote) quote = ''; continue; }
      if (ch === "'" || ch === '"') quote = ch;
      else if ('([{'.includes(ch)) open.push(k); else if (')]}'.includes(ch)) open.pop();
    }
    for (const p of open) {
      const head = /\.(exists|all|filter|map)$/.exec(text.slice(0, p)), name = /^\(\s*([A-Za-z_]\w*)\s*,/.exec(text.slice(p));
      if (!head || !name) continue;
      const target = text.slice(0, p - head[0].length), t = strip(typeOf(target.slice(operand(target)), { ...c, want: undefined }));
      c = { ...c, scope: { ...c.scope, [name[1]]: { go: '', type: t?.k === 'list' ? t.of : { k: 'json' }, kind: 'local' } } };
    }
    return c;
  }

  // Что можно написать в позиции at; from — начало уже набранной части имени
  function complete(expr: string, at: number, c0: CelContext): { from: number; options: Option[] } {
    const text = expr.slice(0, at);
    const quote = openQuote(text);
    const c = locals(quote === undefined ? text : text.slice(0, quote), c0);
    if (quote !== undefined) {   // внутри строки CEL — значения перечисления
      const before = text.slice(0, quote).trimEnd(), op = /(==|!=|\bin\s*\[(?:[^\]]*,)?)$/.exec(before);
      const left = op ? before.slice(0, op.index).trimEnd() : '';
      const t = strip(op ? typeOf(left.slice(operand(left)), { ...c, want: undefined }) : c.want);
      const values: string[] = t?.k === 'enum' ? ir.enums[t.name] ?? [] : [];
      return { from: quote + 1, options: values.map(v => ({ label: v, kind: 'value', detail: ir.labels?.[`${(t as any).name}.${v}`], symbol: `member:${(t as any).name}.${v}` })) };
    }
    const from = at - /[A-Za-z_]\w*$|$/.exec(text)![0].length;
    if (/\d$/.test(text.slice(0, from))) return { from, options: [] };
    if (text[from - 1] === '.') {
      const receiver = text.slice(0, from - 1);
      return { from, options: Object.values(members(typeOf(receiver.slice(operand(receiver)), { ...c, want: undefined }))).map(m => m.option) };
    }
    const options: Option[] = [];
    for (const [name, s] of Object.entries(c.scope)) if (name !== WCAL)
      options.push({ label: name, kind: s.kind === 'relation' ? 'relation' : 'variable', detail: show(s.type), symbol: s.kind === 'relation' ? relation(name, c) : undefined });
    for (const [name, l] of Object.entries(lets(c))) options.push({ label: name, kind: 'let', detail: l.label ?? l.expr, symbol: `let:${c.op}.${name}` });
    for (const [name, r] of Object.entries(rules(c))) options.push({ label: name, kind: 'rule', detail: r.label ?? r.expr, symbol: `rule:${c.aggregate}.${name}` });
    if (c.fields) options.push(...Object.values(members({ k: 'model', name: c.fields })).map(m => m.option));
    for (const name of c.functions ?? []) options.push({ label: name, kind: 'function', detail: 'функция сводки' });
    for (const [name, detail] of Object.entries(FUNCTIONS)) if (!CALENDAR.includes(name) || c.scope[WCAL]) options.push({ label: name, kind: 'function', detail });
    const seen = new Set<string>();
    return { from, options: options.filter(o => !seen.has(o.label) && seen.add(o.label)) };
  }
  return { occurrences, complete, members, fieldType, typeOf };
}

function openQuote(text: string): number | undefined {
  let start: number | undefined;
  for (let k = 0; k < text.length; k++) {
    if (start !== undefined) { if (text[k] === '\\') k++; else if (text[k] === text[start]) start = undefined; }
    else if (text[k] === "'" || text[k] === '"') start = k;
  }
  return start;
}
export type EditorCel = ReturnType<typeof createEditorCel>;

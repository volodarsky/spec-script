// @filter представления -> условие SQL для кандидатов (Postgres).
// Фильтр целиком всегда проверяется ещё и в Go (Service), поэтому SQL — сужение: строк в SQL не меньше, чем в Go.
// Что переводится:
//   - поля агрегата колонками корневой таблицы (необязательные — тоже: сравнение в модели — под has());
//   - части без self (параметры, actor, now, has(input.x)) — вычисляет Go и передаёт параметром ($n);
//   - ==, !=, <, <=, >, >= (строки — побайтно, COLLATE "C", как в Go), in [..], in input.список, has(self.x),
//     startsWith / endsWith / contains по строковой колонке, lower() (Unicode, ICU — как strings.ToLower);
//   - число месяца даты: dayOfMonth(self.x) — date_part;
//   - поиск по словам: words(q).all(w, текст.contains(w)) — текст из колонок, литералов, +, lower() и полей связей;
//   - набор значений (Record<unknown>, jsonb): self.extra.ключ, self.extra[k] — строкой (нет ключа — пусто),
//     k in self.extra и has(self.extra.ключ) — ключ есть и не null;
//   - x in self.список — массив (= ANY), таблица списка и членство (EXISTS);
//   - условия по связанному агрегату (ссылка, в том числе необязательная) — EXISTS по его таблице.
// Что не переводится — в положительной позиции заменяется на TRUE (шире), под отрицанием — на FALSE (тоже шире).
// exact — всё условие переведено точно (SQL отбирает ровно то же, что Go: счётчик — count(*) в базе);
// exactIf — условие на параметры (CEL без self), при котором SQL точен: `!has(input.term) || <только Go>` — когда срок не задан.

import { parse } from '@marcbachmann/cel-js';
import type { Table, Column, Rel } from './rel.ts';
import { qid, flagRd } from './ddl.ts';
import { optionalStructs } from './rel.ts';

// выражение CEL без self: Go вычисляет его в Service и передаёт параметром; when — при каком условии оно нужно
// (`!has(input.q) || …input.q…`: только когда q задан — иначе NULL)
export type SqlArg = { cel: string; when?: string };
/** Отбор не больше одной записи: среди условий через && есть self.id == input.<обязательный параметр> (#25). */
export function oneById(v: { filter?: string; params: Record<string, any> }): boolean {
  if (!v.filter) return false;
  const conj = (n: any): any[] => (n.op === '&&' ? n.args.flatMap(conj) : [n]);
  const path = (n: any): string => (n?.op === '.' && n.args[0]?.op === 'id' ? `${n.args[0].args}.${n.args[1]}` : '');
  return conj(parse(v.filter).ast).some(n => {
    if (n.op !== '==') return false;
    const [a, b] = n.args.map(path), other = a === 'self.id' ? b : b === 'self.id' ? a : '';
    const p = /^input\.(\w+)$/.exec(other)?.[1];
    return !!p && !!v.params[p] && !v.params[p].optional;
  });
}
export type SqlFilter = { where: string[]; args: SqlArg[]; exact: boolean; exactIf?: string };
// ключи: id домена (текст SQL e) -> значение колонки ключа или ссылки (числовой ключ, UUID, суррогатный)
export type SqlKeys = {
  rel: Rel;
  key: (t: Table, c: Column, e: string) => string;   // колонка-ключ c таблицы t (своя или ссылка) против id домена e
  pk: (t: Table) => string;                           // первичный ключ таблицы (на него ссылаются списки и членство)
};

// Условие целиком в SQL — для ограничений и частичных индексов базы (@uniqueBy, @invariant (database), @indexBy): литералы — в тексте,
// параметров нет; что не переводится — ошибка (в отличие от @filter, где SQL — лишь сужение).
export function sqlCondition(expr: string, aggName: string, ir: any, table: Table, what: string): string {
  const f = sqlFilter(expr, aggName, ir, table, { params: {} }, true);
  if (!f.exact || f.args.length)
    throw new Error(`${aggName}: ${what} «${expr}» — не переводится в SQL: в условии базы — обязательные простые поля, сравнения, in, &&, ||, !, а для необязательного поля — has(self.поле)`);
  return f.where.join(' AND ');
}

// me — имя строки в CEL (self, project); q — префикс колонок; g — что известно о параметрах здесь (CEL без self)
type Ctx = { agg: string; t: Table; me: string; q: string; outer: string; g?: string };
// ex — когда перевод точен (CEL без self: 'true', 'false' или условие на параметры); cl — часть без self (её значение знает Go)
type Out = { sql: string; ex: string; cl?: string };
const T: Out = { sql: 'TRUE', ex: 'false' }, F: Out = { sql: 'FALSE', ex: 'false' };
const cAnd = (a: string, b: string) => (a === 'false' || b === 'false' ? 'false' : a === 'true' ? b : b === 'true' ? a : `(${a}) && (${b})`);
const cOr = (a: string, b: string) => (a === 'true' || b === 'true' ? 'true' : a === 'false' ? b : b === 'false' ? a : `(${a}) || (${b})`);
// параметр из Go: строка, int64, bool — своим типом; дата, момент, UUID — строкой домена с приведением
const scalar = (p: string, st: string) => (['text', 'bigint', 'boolean'].includes(st) ? `${p}::${st}` : `${p}::text::${st}`);
const array = (p: string, st: string) => (['text', 'bigint', 'boolean'].includes(st) ? `${p}::${st}[]` : `${p}::text[]::${st}[]`);
const SQL_TYPE: Record<string, string> = { text: 'text', bigint: 'bigint', int: 'bigint', smallint: 'bigint', boolean: 'boolean', date: 'date', timestamptz: 'timestamptz', uuid: 'uuid' };
// нижний регистр как strings.ToLower в Go: по Unicode (ICU), а не по правилам базы (с локалью C кириллица не меняется)
const LOWER = (e: string) => `lower(${e} COLLATE "und-x-icu")`;

export function sqlFilter(expr: string | undefined, aggName: string, ir: any, table: Table, view: any, inline = false, keys?: SqlKeys, failing: boolean[] = []): SqlFilter {
  const out: SqlFilter = { where: [], args: [], exact: true };
  if (!expr) return out;
  const root = parse(expr).ast;
  let alias = 0;
  const src = (n: any) => expr.slice(n.start, n.end);
  let G: string | undefined;   // условие текущей части (Ctx.g) — для param
  const param = (n: any) => { out.args.push({ cel: src(n), ...(G && G !== 'true' ? { when: G } : {}) }); return `$${out.args.length}`; };

  // имена в выражении: self, связи, переменные макросов — всё, что не вычислить без строки
  const ids = (n: any, acc = new Set<string>()): Set<string> => {
    if (!n || typeof n !== 'object') return acc;
    if (Array.isArray(n)) { for (const x of n) ids(x, acc); return acc; }
    if (n.op === 'id') acc.add(n.args);
    else if (n.op === 'value') return acc;
    else ids(n.args, acc);
    return acc;
  };
  const rowNames = (agg: string) => new Set(['self', ...Object.keys(ir.aggregates[agg]?.relations ?? {}), ...Object.keys(ir.aggregates[agg]?.hasMany ?? {})]);
  const closed = (n: any, c: Ctx) => !inline && [...ids(n)].every(x => !rowNames(c.agg).has(x) && x !== c.me);

  // набор значений (Record<unknown>) — колонка jsonb агрегата: self.extra
  const jsonCol = (n: any, c: Ctx): Column | undefined => {
    if (inline || n?.op !== '.' || n.args[0].op !== 'id' || n.args[0].args !== c.me) return;
    if (ir.aggregates[c.agg].fields[n.args[1]]?.type !== 'json') return;
    return c.t.columns.find(x => x.path.length === 1 && x.path[0] === n.args[1] && x.json);
  };
  // ключ набора: литерал — в тексте, выражение без строки — параметром
  const jsonKey = (n: any, c: Ctx): string | undefined => {
    if (n.op === 'value' && typeof n.args === 'string') return `'${n.args.replace(/'/g, "''")}'`;
    return closed(n, c) ? `${param(n)}::text` : undefined;
  };

  type Col = { c: Column; sql: string; kind: string };
  const colOf = (n: any, c: Ctx): Col | undefined => {
    // s.lower() — по Unicode, как в Go
    if (n.op === 'rcall' && n.args[0] === 'lower' && !n.args[2]?.length) {
      const x = colOf(n.args[1], c);
      return x && x.kind === 'text' && !x.c.enum && !inline ? { c: x.c, sql: LOWER(x.sql), kind: 'text' } : undefined;
    }
    // значение по ключу набора — строкой, нет ключа — пусто (specrt.JSONString)
    if ((n.op === '.' && jsonCol(n.args[0], c)) || (n.op === '[]' && jsonCol(n.args[0], c))) {
      const jc = jsonCol(n.args[0], c)!, k = n.op === '.' ? jsonKey({ op: 'value', args: n.args[1] }, c) : jsonKey(n.args[1], c);
      return k ? { c: { ...jc, nullable: false, json: undefined }, sql: `COALESCE(${c.q}${qid(jc.name)}->>${k}, '')`, kind: 'text' } : undefined;
    }
    // число месяца даты записи (specrt.DayOfMonth)
    if (n.op === 'call' && n.args[0] === 'dayOfMonth' && n.args[1]?.length === 1 && !inline) {
      const x = colOf(n.args[1][0], c);
      return x?.kind === 'date' ? { c: x.c, sql: `date_part('day', ${x.sql})::bigint`, kind: 'bigint' } : undefined;
    }
    if (n.op !== '.' || n.args[0].op !== 'id' || n.args[0].args !== c.me) return;
    const f = ir.aggregates[c.agg].fields[n.args[1]];
    if (!f || f.type === 'list' || f.type === 'model') return;
    const col = c.t.columns.find(x => x.path.length === 1 && x.path[0] === n.args[1] && !x.json && x.default === undefined && !x.array);
    if (!col || (col.nullable && inline && !f.optional)) return;
    if (col.flag) return { c: col, sql: flagRd(col, c.q + qid(col.name)), kind: 'text' };
    return { c: col, sql: c.q + qid(col.name), kind: col.idOf ? `key:${col.idOf}` : col.kind };
  };
  // ключ есть в наборе и не null (specrt.JSONHas)
  const jsonHas = (jc: Column, k: string, c: Ctx) => `COALESCE(jsonb_typeof(${c.q}${qid(jc.name)}->${k}), 'null') <> 'null'`;
  // значение для сравнения с колонкой: другая колонка, литерал или выражение без строки (параметр)
  const valueOf = (n: any, l: Col, c: Ctx): string | undefined => {
    const o = colOf(n, c);
    // ключ с ключом — только ссылки (у суррогатного ключа своя колонка id домена и ссылки хранят разное)
    if (o) return o.kind === l.kind && o.c.enum === l.c.enum && !(l.kind.startsWith('key:') && [o, l].some(x => x.c.path[0] === 'id')) ? o.sql : undefined;
    if (n.op === 'value') {
      if (typeof n.args === 'bigint') return ['bigint', 'int', 'smallint'].includes(l.kind) ? n.args.toString() : undefined;
      if (typeof n.args === 'boolean') return l.kind === 'boolean' ? String(n.args).toUpperCase() : undefined;
      if (typeof n.args === 'string') {
        if (l.c.enum) return /^\w+$/.test(n.args) ? `'${n.args}'` : undefined;   // значение enum (проверено моделью)
        if (l.kind === 'text') return `'${n.args.replace(/'/g, "''")}'`;
        if (l.kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(n.args)) return `DATE '${n.args}'`;
      }
      return;
    }
    if (!closed(n, c)) return;
    if (l.kind.startsWith('key:')) return keys ? keys.key(c.t, l.c, `${param(n)}::text`) : undefined;
    const st = SQL_TYPE[l.kind];
    return st && scalar(param(n), st);
  };

  const OPS: Record<string, string> = { '==': '=', '!=': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };
  const FLIP: Record<string, string> = { '<': '>', '<=': '>=', '>': '<', '>=': '<=', '==': '==', '!=': '!=' };
  // точность составного условия: обе части точны — или часть без self решает всё сама (… || true, … && false)
  const and = (a: Out, b: Out): Out => {
    const ex = cOr(cAnd(a.ex, b.ex), cOr(a.cl ? `!(${a.cl})` : 'false', b.cl ? `!(${b.cl})` : 'false'));
    const cl = a.cl && b.cl ? `(${a.cl}) && (${b.cl})` : undefined;
    return a.sql === 'FALSE' || b.sql === 'FALSE' ? { sql: 'FALSE', ex, cl }
      : a.sql === 'TRUE' ? { sql: b.sql, ex, cl } : b.sql === 'TRUE' ? { sql: a.sql, ex, cl }
      : { sql: `(${a.sql} AND ${b.sql})`, ex, cl };
  };
  const or = (a: Out, b: Out): Out => {
    const ex = cOr(cAnd(a.ex, b.ex), cOr(a.cl ?? 'false', b.cl ?? 'false'));
    const cl = a.cl && b.cl ? `(${a.cl}) || (${b.cl})` : undefined;
    return a.sql === 'TRUE' || b.sql === 'TRUE' ? { sql: 'TRUE', ex, cl }
      : a.sql === 'FALSE' ? { sql: b.sql, ex, cl } : b.sql === 'FALSE' ? { sql: a.sql, ex, cl }
      : { sql: `(${a.sql} OR ${b.sql})`, ex, cl };
  };
  const not = (a: Out): Out => ({ sql: a.sql === 'TRUE' ? 'FALSE' : a.sql === 'FALSE' ? 'TRUE' : `NOT (${a.sql})`, ex: a.ex, ...(a.cl ? { cl: `!(${a.cl})` } : {}) });
  // не перевелось — параметры этой части не нужны (неиспользованный $n Postgres не примет)
  const mark = () => out.args.length;
  const back = (m: number, pol: number): Out => { out.args.length = m; return pol > 0 ? T : F; };

  const under = (c: Ctx, g: string | undefined): Ctx => (g ? { ...c, g: cAnd(c.g ?? 'true', g) } : c);
  // необязательная колонка: сравнение — только когда значение есть (как has() в модели)
  const guard = (l: Col, sql: string) => (l.c.nullable ? `(${l.sql} IS NOT NULL AND ${sql})` : sql);
  const textOrder = (l: Col) => (l.kind === 'text' && !l.c.enum ? ' COLLATE "C"' : '');

  // x in self.список: массив, таблица списка, членство
  const memberOf = (x: any, listNode: any, c: Ctx): string | undefined => {
    if (listNode.op !== '.' || listNode.args[0].op !== 'id' || listNode.args[0].args !== c.me || !keys) return;
    const field = listNode.args[1], f = ir.aggregates[c.agg].fields[field];
    if (f?.type !== 'list' || !closed(x, c)) return;
    const arr = c.t.columns.find(k => k.array && k.path.length === 1 && k.path[0] === field);
    if (arr) { const st = SQL_TYPE[arr.kind]; return st && `${scalar(param(x), st)} = ANY(${c.q}${qid(arr.name)})`; }
    const tables = keys.rel.tables.filter(t => t.aggregate === c.agg);
    const lt = tables.find(t => t.role === 'list' && t.field === field && t.elem?.scalar);
    const own = `${c.outer}.${qid(keys.pk(c.t))}`;
    if (lt) {
      const v = lt.columns[0], a = `l${++alias}`, p = `${param(x)}::text`;
      const val = v.idOf ? keys.key(lt, v, p) : SQL_TYPE[v.kind] && scalar(p.replace('::text', ''), SQL_TYPE[v.kind]);
      return val && `EXISTS (SELECT 1 FROM ${lt.name} ${a} WHERE ${a}.${qid(lt.parentColumn!)} = ${own} AND ${a}.${qid(v.name)} = ${val})`;
    }
    const mt = tables.find(t => t.role === 'member' && t.members?.fields[field]);
    if (mt) {
      const m = mt.members!, w = mt.columns[0], a = `m${++alias}`, r = `r${alias}`, rt = tables.find(t => t.name === m.roleTable)!;
      const who = w.idOf ? keys.key(mt, w, `${param(x)}::text`) : `${param(x)}::text`;
      return `EXISTS (SELECT 1 FROM ${mt.name} ${a} JOIN ${rt.name} ${r} ON ${r}.${qid(rt.parentColumn!)} = ${a}.id WHERE ${a}.${qid(mt.parentColumn!)} = ${own}` +
        ` AND ${a}.${qid(w.name)} = ${who} AND ${r}.${qid(m.roleColumn)} = '${m.fields[field]}')`;
    }
    return;
  };

  // условие по связанному агрегату (ссылка по полю): EXISTS по его таблице. Необязательная ссылка пуста — строки нет
  // (EXISTS ложно): в модели такое условие — под has(self.ссылка)
  const related = (n: any, c: Ctx, pol: number): Out | undefined => {
    if (!keys || inline) return;
    const m = mark();
    const used = [...ids(n)].filter(x => rowNames(c.agg).has(x) || x === c.me);
    if (used.length !== 1 || used[0] === c.me || used[0] === 'self') return;
    const r = ir.aggregates[c.agg].relations?.[used[0]];
    if (!r?.field || r.many || r.enum) return;
    const rt = keys.rel.tables.find(t => t.role === 'root' && t.aggregate === r.aggregate);
    const ref = c.t.columns.find(k => k.path.length === 1 && k.path[0] === r.field && !k.json);
    if (!rt || !ref?.references) return;
    const a = `p${++alias}`;
    const inner = cond(n, { agg: r.aggregate, t: rt, me: used[0], q: `${a}.`, outer: a, g: c.g }, 1);
    if ((inner.sql === 'TRUE' && inner.ex !== 'true') || (inner.ex !== 'true' && pol < 0)) return back(m, pol);
    const key = ref.referencesColumn ? qid(ref.referencesColumn) : qid(keys.pk(rt));
    return { sql: `EXISTS (SELECT 1 FROM ${rt.name} ${a} WHERE ${a}.${key} = ${c.q}${qid(ref.name)}${inner.sql === 'TRUE' ? '' : ` AND ${inner.sql}`})`, ex: inner.ex };
  };

  // строка из полей записи для поиска (words): колонка, литерал, склейка +, lower(), поле связанной записи (подзапрос);
  // пустое поле — пустая строка (текст поиска не теряет остальных частей)
  // текстовое поле таблицы: колонка или ключ набора полей (storage.tables.<А>.extra: attrs->>'note')
  const textOf = (t: Table, field: string, q: string): string | undefined => {
    const col = t.columns.find(k => k.path.length === 1 && k.path[0] === field && !k.json && !k.array);
    if (col) return col.kind === 'text' && !col.enum && !col.flag ? `${q}${qid(col.name)}` : undefined;
    const jk = t.jsonKeys?.keys.find(k => k.path.length === 1 && k.path[0] === field);
    return jk && jk.kind === 'text' ? `${q}${qid(t.jsonKeys!.column)}->>'${jk.name}'` : undefined;
  };
  const strSql = (n: any, c: Ctx): string | undefined => {
    if (n.op === 'value' && typeof n.args === 'string') return `'${n.args.replace(/'/g, "''")}'`;
    if (n.op === '+') { const [a, b] = n.args.map((x: any) => strSql(x, c)); return a && b ? `(${a} || ${b})` : undefined; }
    if (n.op === 'rcall' && n.args[0] === 'lower' && !n.args[2]?.length) { const x = strSql(n.args[1], c); return x && LOWER(x); }
    if (n.op === '.' && n.args[0].op === 'id' && n.args[0].args !== c.me && keys && !inline) {
      const r = ir.aggregates[c.agg].relations?.[n.args[0].args];
      if (!r?.field || r.many || r.enum) return;
      const rt = keys.rel.tables.find(t => t.role === 'root' && t.aggregate === r.aggregate);
      const ref = c.t.columns.find(k => k.path.length === 1 && k.path[0] === r.field && !k.json);
      if (!rt || !ref?.references) return;
      const a = `s${++alias}`, key = ref.referencesColumn ? qid(ref.referencesColumn) : qid(keys.pk(rt));
      const v = textOf(rt, n.args[1], `${a}.`);
      // ссылка — с именем внешней таблицы: в подзапросе своя колонка с тем же именем перехватила бы её
      return v && `COALESCE((SELECT ${v} FROM ${rt.name} ${a} WHERE ${a}.${key} = ${c.q || `${c.outer}.`}${qid(ref.name)}), '')`;
    }
    if (n.op === '.' && n.args[0].op === 'id' && n.args[0].args === c.me && !inline) {
      const v = textOf(c.t, n.args[1], c.q);
      if (v) return `COALESCE(${v}, '')`;
    }
    const l = colOf(n, c);
    if (!l || l.kind !== 'text' || l.c.enum) return;
    return l.c.nullable ? `COALESCE(${l.sql}, '')` : l.sql;
  };

  function cond(n: any, c: Ctx, pol: number): Out {
    G = c.g;
    const m0 = mark();
    // NULL в сравнении (пустое поле, id, которого нет в таблице ключей: подзапрос даёт NULL) — в CEL такого нет:
    // под отрицанием условие — строго «истина» (IS TRUE), иначе NOT (NULL) отбросил бы строку, которую Go оставит
    const ok = (m: number, sql: string | undefined, p: number): Out => (sql ? { sql: p < 0 && /\$\d/.test(sql) ? `(${sql}) IS TRUE` : sql, ex: 'true' } : back(m, p));
    const rel = related(n, c, pol);
    if (rel) return rel;
    if (n.op === 'value' && typeof n.args === 'boolean') return { sql: n.args ? 'TRUE' : 'FALSE', ex: 'true' };
    if (closed(n, c)) return { sql: `${param(n)}::boolean`, ex: 'true', cl: src(n) };
    const l0 = colOf(n, c);
    if (l0) return ok(m0, l0.kind === 'boolean' ? (l0.c.nullable ? `COALESCE(${l0.sql}, FALSE)` : l0.sql) : undefined, pol);
    switch (n.op) {
      case '!_': return not(cond(n.args, c, -pol));
      // вторая часть вычисляется, когда первая (без self) это допускает: a && b — при a, a || b — при !a
      case '&&': { const a = cond(n.args[0], c, pol), b = cond(n.args[1], under(c, closed(n.args[0], c) ? src(n.args[0]) : undefined), pol); return and(a, b); }
      case '||': { const a = cond(n.args[0], c, pol), b = cond(n.args[1], under(c, closed(n.args[0], c) ? `!(${src(n.args[0])})` : undefined), pol); return or(a, b); }
      case 'call': {
        const x = n.args[1]?.[0];
        if (n.args[0] !== 'has' || x?.op !== '.') return ok(m0, undefined, pol);
        const jc = jsonCol(x.args[0], c);   // has(self.extra.ключ)
        if (jc) return ok(m0, jsonHas(jc, jsonKey({ op: 'value', args: x.args[1] }, c)!, c), pol);
        if (x.args[0].op !== 'id' || x.args[0].args !== c.me) return ok(m0, undefined, pol);
        const f = ir.aggregates[c.agg].fields[x.args[1]];
        // has(self.структура): есть, если заполнено хотя бы одно её обязательное поле, — как при чтении записи (rel.ts)
        if (f?.type === 'model') {
          const cols = f.optional ? optionalStructs(ir, { [x.args[1]]: f }, c.t.columns.filter(k => k.default === undefined))[0].presence : [];
          return ok(m0, cols.length ? `(${cols.map(k => `${c.q}${qid(k.name)} IS NOT NULL`).join(' OR ')})` : undefined, pol);
        }
        const col = c.t.columns.find(k => k.path.length === 1 && k.path[0] === x.args[1] && !k.json && k.default === undefined && !k.array);
        return ok(m0, col && ir.aggregates[c.agg].fields[x.args[1]]?.optional ? `${c.q}${qid(col.name)} IS NOT NULL` : undefined, pol);
      }
      case 'rcall': {
        // поиск по словам: words(q).all(w, текст.contains(w)) — нет слова запроса, которого нет в тексте
        if (n.args[0] === 'all' && n.args[1]?.op === 'call' && n.args[1].args[0] === 'words') {
          const q0 = n.args[1].args[1]?.[0], [v, body] = n.args[2] ?? [];
          const isW = (x: any) => x?.op === 'id' && x.args === v?.args;
          if (!q0 || !closed(q0, c) || body?.op !== 'rcall' || body.args[0] !== 'contains' || !isW(body.args[2]?.[0])) return ok(m0, undefined, pol);
          const text = strSql(body.args[1], c);
          if (!text) return back(m0, pol);
          const a = `w${++alias}`;
          return ok(m0, `NOT EXISTS (SELECT 1 FROM regexp_split_to_table(${LOWER(`${param(q0)}::text`)}, '\\s+') AS ${a}(v) WHERE ${a}.v <> '' AND strpos(${text}, ${a}.v) = 0)`, pol);
        }
        const [fn, obj, [arg]] = n.args, l = colOf(obj, c);
        if (!l || l.kind !== 'text' || l.c.enum || !arg || !closed(arg, c)) return ok(m0, undefined, pol);
        const p = `${param(arg)}::text`;
        const sql = fn === 'startsWith' ? `starts_with(${l.sql}, ${p})` : fn === 'endsWith' ? `right(${l.sql}, length(${p})) = ${p}`
          : fn === 'contains' ? `strpos(${l.sql}, ${p}) > 0` : undefined;
        return ok(m0, sql && guard(l, sql), pol);
      }
      case 'in': {
        const [x, r] = n.args;
        const jc = jsonCol(r, c);   // k in self.extra
        if (jc) { const k = jsonKey(x, c); return ok(m0, k && jsonHas(jc, k, c), pol); }
        const l = colOf(x, c);
        if (!l) return ok(m0, memberOf(x, r, c), pol);
        if (r.op === 'list') {
          if (!r.args.length) return { sql: 'FALSE', ex: 'true' };
          const vs = r.args.map((v: any) => valueOf(v, l, c));
          return ok(m0, vs.every(Boolean) ? guard(l, `${l.sql} IN (${vs.join(', ')})`) : undefined, pol);
        }
        if (!closed(r, c)) return ok(m0, undefined, pol);
        if (l.kind.startsWith('key:')) return ok(m0, keys ? guard(l, `${l.sql} = ANY(ARRAY(SELECT ${keys.key(c.t, l.c, 'x.v')} FROM unnest(${param(r)}::text[]) AS x(v)))`) : undefined, pol);
        const st = SQL_TYPE[l.kind];
        return ok(m0, st ? guard(l, `${l.sql} = ANY(${array(param(r), st)})`) : undefined, pol);
      }
      default: {
        if (!OPS[n.op]) return ok(m0, undefined, pol);
        let [a, b] = n.args, op = n.op;
        if (!colOf(a, c)) { [a, b] = [b, a]; op = FLIP[op]; }
        const l = colOf(a, c);
        if (!l) return ok(m0, undefined, pol);
        if (!['==', '!='].includes(op) && !['bigint', 'int', 'smallint', 'date', 'timestamptz', 'text'].includes(l.kind)) return ok(m0, undefined, pol);
        if (!['==', '!='].includes(op) && l.c.enum) return ok(m0, undefined, pol);
        const v = valueOf(b, l, c);
        const coll = ['==', '!='].includes(op) ? '' : textOrder(l);
        // != — «разные», и пустое с непустым тоже разные (как в CEL): NULL в <> — истина (IS NOT FALSE)
        if (op === '!=' && v && !inline && (l.c.nullable || /\$\d/.test(v))) return ok(m0, `(${l.sql} <> ${v}) IS NOT FALSE`, pol);
        return ok(m0, v && guard(l, `${l.sql}${coll} ${OPS[op]} ${v}`), pol);
      }
    }
  }

  const conj = (n: any): any[] => (n.op === '&&' ? [...conj(n.args[0]), ...conj(n.args[1])] : [n]);
  const top: Ctx = { agg: aggName, t: table, me: 'self', q: '', outer: table.name };
  let ex = 'true';
  for (const [i, part] of conj(root).entries()) {
    // вычисление может отказать (переполнение, деление на ноль): отказ — на той же записи, что и в памяти, поэтому ни
    // эта часть, ни следующие выборку не сужают
    if (failing[i]) { ex = 'false'; break; }
    const r = cond(part, top, 1);
    // часть без self, которая ложна, — ничего не подходит ни в SQL, ни в Go
    ex = r.cl ? cOr(cAnd(ex, r.ex), `!(${r.cl})`) : cAnd(ex, r.ex);
    if (r.sql !== 'TRUE') out.where.push(r.sql);
  }
  out.exact = ex === 'true';
  if (ex !== 'true' && ex !== 'false') out.exactIf = ex;
  // has(self.x) && self.x == … — проверка заполненности уже в сравнении
  out.where = out.where.filter(w => !(/^\S+ IS NOT NULL$/.test(w) && out.where.some(o => o.startsWith(`(${w} AND `))));
  // параметры, которые после упрощения (… OR TRUE) не остались в тексте, — убрать и перенумеровать
  const used = [...new Set(out.where.join(' ').match(/\$\d+/g) ?? [])].map(x => Number(x.slice(1))).sort((a, b) => a - b);
  const to = new Map(used.map((n, i) => [n, i + 1]));
  out.where = out.where.map(w => w.replace(/\$(\d+)/g, (_, n) => `$${to.get(Number(n))}`));
  out.args = used.map(n => out.args[n - 1]);
  return out;
}

// Зависимости CEL вычисляются по дереву выражения. Строки, имена методов и
// локальные переменные макросов не являются ссылками на связи или параметры.
import { parse, type ASTNode } from '@marcbachmann/cel-js';
import type { Command, Invocation } from './command-ir.ts';
import type { Aggregate, View, NotifyRule } from './lib.ts';

type Ref = { name: string; start: number; end: number; locals: ReadonlySet<string> };
type Expression = string | undefined;
export type Expressions = Expression | readonly Expression[];
const macros = new Set(['all', 'exists', 'exists_one', 'map', 'filter']);
export const calendar = ['addWorkDays', 'workDaysBetween', 'addWorkHours', 'workHoursBetween'];

// followItems: результат узла — набор возможных источников значения (путей), а не один путь.
// Селекция и индекс продолжают каждый путь; filter сохраняет источники элементов; map берёт их
// из тела; «+» списков, «?:» и литерал списка объединяют альтернативы. «Что прочитано» (paths)
// и «откуда результат» (возвращаемый набор) различаются: watchers.map(w, w.name) читает
// watchers.name, а результат — строки имени, а не записи User.
function inspect(expr: string, followItems = false) {
  const refs: Ref[] = [];
  const bindings = new Map<string, readonly string[]>();
  const fields = new Set<string>(), paths = new Set<string>(), calls = new Set<string>();
  const none: readonly string[] = [];
  const union = (xs: (readonly string[])[]) => [...new Set(xs.flat())];
  const walk = (n: ASTNode, locals: ReadonlySet<string>): readonly string[] => {
    switch (n.op) {
      case 'value': return none;
      case 'id':
        if (locals.has(n.args)) return bindings.get(n.args) ?? none;
        refs.push({ name: n.args, start: n.start, end: n.end, locals });
        return [n.args];
      case '.': case '.?': {
        const [base, field] = n.args;
        fields.add(field);
        return walk(base, locals).map(prefix => {
          const path = `${prefix}.${field}`;
          paths.add(path);
          return path;
        });
      }
      case '[]': {
        const [base, key] = n.args;
        const prefixes = walk(base, locals);
        walk(key, locals);
        if (!followItems) return none;
        if (key.op !== 'value' || typeof key.args !== 'string') return prefixes;
        return prefixes.map(prefix => {
          const path = `${prefix}.${key.args}`;
          paths.add(path);
          return path;
        });
      }
      case 'call':
        calls.add(n.args[0]);
        n.args[1].forEach(x => walk(x, locals));
        return none;
      case 'rcall': {
        const [name, receiver, args] = n.args;
        const sources = walk(receiver, locals);
        if (macros.has(name) && args[0]?.op === 'id') {
          const item = args[0].args, previous = bindings.get(item);
          const inner = new Set(locals).add(item);
          if (followItems) bindings.set(item, sources);
          const results = args.slice(1).map(x => walk(x, inner));
          // внешняя привязка с тем же именем — обратно, даже если её не было
          if (followItems) { if (previous) bindings.set(item, previous); else bindings.delete(item); }
          if (!followItems) return none;
          if (name === 'filter') return sources;
          if (name === 'map') return results.at(-1) ?? none;
        } else {
          args.forEach(x => walk(x, locals));
        }
        return none;
      }
      case '!_': case '-_': walk(n.args, locals); return none;
      case 'map': n.args.forEach(([key, value]) => { walk(key, locals); walk(value, locals); }); return none;
      case '?:': {
        const [cond, then, otherwise] = n.args;
        walk(cond, locals);
        const alts = [walk(then, locals), walk(otherwise, locals)];
        return followItems ? union(alts) : none;
      }
      case '+': case 'list': {
        const parts = (n.args as ASTNode[]).map(x => walk(x, locals));
        return followItems ? union(parts) : none;
      }
      default: n.args.forEach(x => walk(x, locals)); return none;
    }
  };
  walk(parse(expr).ast, new Set());
  return { refs, fields, paths, calls };
}

const cache = new Map<string, ReturnType<typeof inspect>>();
function analyze(expr: string) {
  let result = cache.get(expr);
  if (!result) {
    result = inspect(expr);
    cache.set(expr, result);
  }
  return result;
}

export const freeIdentifiers = (expr: string): readonly Ref[] => analyze(expr).refs;

// Влияние поля проходит через элементы коллекций: services.map(s, s.price)
// читает services.price. Для загрузчиков s не становится свободным именем.
export function fieldPaths(exprs: Expressions) {
  const result = new Set<string>();
  for (const e of typeof exprs === 'string' ? [exprs] : exprs ?? []) if (e) {
    const { refs, paths } = inspect(e, true);
    for (const ref of refs) result.add(ref.name);
    for (const path of paths) result.add(path);
  }
  return result;
}

export function dependencies(exprs: Expressions) {
  const roots = new Set<string>(), fields = new Set<string>(), paths = new Set<string>(), calls = new Set<string>();
  for (const e of typeof exprs === 'string' ? [exprs] : exprs ?? []) {
    if (!e) continue;
    const info = analyze(e);
    for (const { name } of info.refs) roots.add(name);
    for (const f of info.fields) fields.add(f);
    for (const p of info.paths) paths.add(p);
    for (const c of info.calls) calls.add(c);
  }
  return { roots, fields, paths, calls, usesNow: roots.has('now'), usesCalendar: calendar.some(c => calls.has(c)) };
}

// Один обход для разворачивания @rule в компиляторе и анализа уже развёрнутых выражений.
// Если callback не возвращает строку, обход только читает модель.
type Visitor = (e: string) => string | void;
function visitor(visit: Visitor) {
  function field<T extends object, K extends keyof T>(obj: T, key: K) {
    const value = obj[key];
    if (typeof value !== 'string') return;
    const next = visit(value);
    if (next !== undefined && next !== value) obj[key] = next as T[K];
  }
  const record = (obj?: Record<string, string>) => {
    if (obj) for (const key of Object.keys(obj)) field(obj, key);
  };
  return { field, record };
}

// выражения команды (без @let: их имена в них уже раскрыты); visit может вернуть замену
export function visitCommand(c: Command, visit: Visitor) {
  const { field, record } = visitor(visit);
  for (const g of c.guards ?? []) field(g, 'expr');
  if (c.factory) field(c.factory, 'id');
  for (const fields of Object.values(c.eventSet ?? {})) record(fields);
  for (const b of c.branches) {
    field(b, 'when');
    record(b.set);
    for (const cr of b.creates) {
      field(cr, 'when');
      field(cr, 'id');
      record(cr.set);
    }
    for (const inv of [...b.invokes, ...b.invokesEach]) {
      field(inv, 'when');
      record(inv.args);
    }
  }
}

function visitSummary(s: View['summary'], visit: Visitor) {
  const { field } = visitor(visit);
  for (const k of s?.keys ?? []) field(k, 'expr');
  for (const t of s?.totals ?? []) {
    field(t, 'expr');
    field(t, 'weight');
    field(t, 'cond');
  }
}

function visitView(v: View, visit: Visitor, count = false) {
  const { field, record } = visitor(visit);
  for (const g of v.guards ?? []) field(g, 'expr');
  field(v, 'filter');
  if (count) return;
  record(v.projection?.fields);
  visitSummary(v.summary, visit);
}

export function visitAggregate(a: Partial<Aggregate>, visit: Visitor) {
  const { field, record } = visitor(visit);
  for (const i of [...(a.invariants ?? []), ...(a.checks ?? [])]) field(i, 'expr');
  for (const i of [...(a.uniqueBy ?? []), ...(a.indexes ?? [])]) field(i, 'when');
  record(a.derived);
  const guards = a.read?.guards ?? [];
  for (const i of guards.keys()) field(guards, i);
  for (const c of Object.values(a.commands ?? {})) visitCommand(c, visit);
  for (const v of Object.values(a.views ?? {})) visitView(v, visit);
}

function expressionsOf(walk: (visit: Visitor) => void) {
  const result: string[] = [];
  walk(e => { result.push(e); });
  return result;
}

export const commandExpressions = (cmd: Command) => expressionsOf(visit => visitCommand(cmd, visit));

export function commandDependencies(cmd: Command) {
  const deps = dependencies(commandExpressions(cmd));
  const invoked = new Set(cmd.branches.flatMap(b => b.invokes.map(i => i.relation)));
  const each = new Set(cmd.branches.flatMap(b => b.invokesEach.map(i => i.relation)));
  // invokesEach читает идентификаторы до изменений и загружает элементы в цикле.
  const loads = new Set([...deps.roots, ...invoked]);
  return { ...deps, invoked, each, loads };
}

export const invocationExpressions = (inv: Invocation) => [inv.when, ...Object.values(inv.args ?? {})];
export const summaryExpressions = (s?: View['summary']) => expressionsOf(visit => visitSummary(s, visit));
export const viewExpressions = (v: View, count = false) => expressionsOf(visit => visitView(v, visit, count));
export const notificationExpressions = (n: Partial<NotifyRule>) => [n.when, n.to, n.text, n.link, n.key];

// Зависимости CEL вычисляются по дереву выражения. Строки, имена методов и
// локальные переменные макросов не являются ссылками на связи или параметры.
import { parse,              } from '@marcbachmann/cel-js';
                                                           
                                                            

                                                                                     
                                     
                                                             
const macros = new Set(['all', 'exists', 'exists_one', 'map', 'filter']);
const calendar = ['addWorkDays', 'workDaysBetween', 'addWorkHours', 'workHoursBetween'];

function inspect(expr        ) {
  const refs        = [];
  const fields = new Set        (), paths = new Set        (), calls = new Set        ();
  const walk = (n         , locals                     )                     => {
    switch (n.op) {
      case 'value': return;
      case 'id':
        if (locals.has(n.args)) return;
        refs.push({ name: n.args, start: n.start, end: n.end, locals });
        return n.args;
      case '.': case '.?': {
        const [base, field] = n.args;
        fields.add(field);
        const prefix = walk(base, locals);
        if (!prefix) return;
        const path = `${prefix}.${field}`;
        paths.add(path);
        return path;
      }
      case 'call':
        calls.add(n.args[0]);
        n.args[1].forEach(x => walk(x, locals));
        return;
      case 'rcall': {
        const [name, receiver, args] = n.args;
        walk(receiver, locals);
        if (macros.has(name) && args[0]?.op === 'id') {
          const inner = new Set(locals).add(args[0].args);
          args.slice(1).forEach(x => walk(x, inner));
        } else {
          args.forEach(x => walk(x, locals));
        }
        return;
      }
      case '!_': case '-_': walk(n.args, locals); return;
      case 'map': n.args.forEach(([key, value]) => { walk(key, locals); walk(value, locals); }); return;
      default: n.args.forEach(x => walk(x, locals));
    }
  };
  walk(parse(expr).ast, new Set());
  return { refs, fields, paths, calls };
}

const cache = new Map                                    ();
function analyze(expr        ) {
  let result = cache.get(expr);
  if (!result) {
    result = inspect(expr);
    cache.set(expr, result);
  }
  return result;
}

export const freeIdentifiers = (expr        )                 => analyze(expr).refs;

export function dependencies(exprs             ) {
  const roots = new Set        (), fields = new Set        (), paths = new Set        (), calls = new Set        ();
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
                                            
function visitor(visit         ) {
  function field                                     (obj   , key   ) {
    const value = obj[key];
    if (typeof value !== 'string') return;
    const next = visit(value);
    if (next !== undefined && next !== value) obj[key] = next        ;
  }
  const record = (obj                         ) => {
    if (obj) for (const key of Object.keys(obj)) field(obj, key);
  };
  return { field, record };
}

function visitCommand(c         , visit         ) {
  const { field, record } = visitor(visit);
  for (const g of c.guards ?? []) field(g, 'expr');
  if (c.factory) field(c.factory, 'id');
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

function visitSummary(s                 , visit         ) {
  const { field } = visitor(visit);
  for (const k of s?.keys ?? []) field(k, 'expr');
  for (const t of s?.totals ?? []) {
    field(t, 'expr');
    field(t, 'weight');
    field(t, 'cond');
  }
}

function visitView(v      , visit         , count = false) {
  const { field, record } = visitor(visit);
  for (const g of v.guards ?? []) field(g, 'expr');
  field(v, 'filter');
  if (count) return;
  record(v.projection?.fields);
  visitSummary(v.summary, visit);
}

export function visitAggregate(a                    , visit         ) {
  const { field, record } = visitor(visit);
  for (const i of [...(a.invariants ?? []), ...(a.checks ?? [])]) field(i, 'expr');
  for (const i of [...(a.uniqueBy ?? []), ...(a.indexes ?? [])]) field(i, 'when');
  record(a.derived);
  const guards = a.read?.guards ?? [];
  for (const i of guards.keys()) field(guards, i);
  for (const c of Object.values(a.commands ?? {})) visitCommand(c, visit);
  for (const v of Object.values(a.views ?? {})) visitView(v, visit);
}

function expressionsOf(walk                          ) {
  const result           = [];
  walk(e => { result.push(e); });
  return result;
}

export function commandDependencies(cmd         ) {
  const deps = dependencies(expressionsOf(visit => visitCommand(cmd, visit)));
  const invoked = new Set(cmd.branches.flatMap(b => b.invokes.map(i => i.relation)));
  const each = new Set(cmd.branches.flatMap(b => b.invokesEach.map(i => i.relation)));
  // invokesEach читает идентификаторы до изменений и загружает элементы в цикле.
  const loads = new Set([...deps.roots, ...invoked]);
  return { ...deps, invoked, each, loads };
}

export const invocationExpressions = (inv            ) => [inv.when, ...Object.values(inv.args ?? {})];
export const summaryExpressions = (s                  ) => expressionsOf(visit => visitSummary(s, visit));
export const viewExpressions = (v      , count = false) => expressionsOf(visit => visitView(v, visit, count));
export const notificationExpressions = (n                     ) => [n.when, n.to, n.text, n.link, n.key];

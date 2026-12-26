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
      field(cr, 'items');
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
  if (v.projection?.call) field(v.projection, 'call');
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

// ---------- цепочки доступа (R48) ----------
// Путь чтения структурно: корень и шаги — поле, элемент списка по литеральному индексу или любой элемент
// (макрос all/exists/map/filter, вычисляемый индекс, индекс по результату filter). Строка пути — только для показа
// и сравнения: self.groups[0].team, self.groups[*].team. Шаги после выбора элемента сохраняются (раньше путь
// обрывался на списке), источник элемента — тот же список, а не произвольная запись.
export type AccessStep = { field: string } | { index: number } | { each: true };
export type AccessChain = AccessStep[];
export const chainText = (c: AccessChain): string => c.map((s, i) => 'field' in s ? (i ? '.' : '') + s.field : 'index' in s ? `[${s.index}]` : '[*]').join('');
// Источник значения выражения. Путь (path) — значение лежит по chain; filtered — список после filter или конкатенации:
// позиция элемента в нём неизвестна. Список элементов (elems, R59) — значение выражения — новый список (map, литерал, «+»),
// elem — источник его элемента: выбор из такого списка берёт элемент, а не добавляет второй индекс исходной записи.
// Позиция: at — элемент литерала стоит на месте at; slot — номер шага «любой элемент» в пути elem, отвечающего
// позиции (map по нефильтрованному списку сохраняет порядок: map(g, g)[1] — второй элемент исходного списка).
// origin — путь получен из переменной макроса: id макроса и номер шага выбора элемента (для slot у map).
type Origin = { id: number; slot: number };
type Source =
  | { kind: 'path'; chain: AccessChain; filtered?: boolean; origin?: Origin }
  | { kind: 'elems'; elem: Source; at?: number; slot?: number; filtered?: boolean };
function chainsOf(expr: string): AccessChain[] {
  const reads = new Map<string, AccessChain>();
  const bindings = new Map<string, readonly Source[]>();
  let macroIds = 0;
  const note = (c: AccessChain) => { const t = chainText(c); if (!reads.has(t)) reads.set(t, c); return c; };
  const path = (chain: AccessChain, extra: { filtered?: boolean; origin?: Origin } = {}): Source => ({ kind: 'path', chain: note(chain), ...extra });
  const union = (xs: (readonly Source[])[]) => xs.flat();
  // шаг к полю или выбору элемента: путь продолжается; у списка элементов — от элемента (любого: позиция не выбрана)
  const step = (s: Source, st: AccessStep): Source =>
    s.kind === 'path' ? path([...s.chain, st], s.origin ? { origin: s.origin } : {}) : step(s.elem, st);
  // выбор элемента по ключу: lit — литерал ключа (число — позиция, строка — поле карты)
  const pick = (s: Source, lit: unknown): Source[] => {
    const k = typeof lit === 'bigint' || typeof lit === 'number' ? Number(lit) : undefined;
    if (s.kind === 'path') {
      const st: AccessStep = typeof lit === 'string' ? { field: lit } : k !== undefined && !s.filtered ? { index: k } : { each: true };
      return [step(s, st)];
    }
    if (s.at !== undefined) return k === undefined || s.filtered || s.at === k ? [s.elem] : [];
    if (k !== undefined && !s.filtered && s.slot !== undefined && s.elem.kind === 'path') {
      // путь от выбранного элемента читается по шагам, как обычный: каждый префикс — отдельное чтение
      const chain = s.elem.chain.map((x, i) => i === s.slot ? { index: k } : x);
      for (let i = s.slot + 1; i < chain.length; i++) note(chain.slice(0, i));
      return [path(chain)];
    }
    return [s.elem];
  };
  // элементы списка, по которому идёт макрос: у пути — каждый элемент (новый шаг), у списка элементов — сам элемент
  const itemsOf = (s: Source, id: number): Source =>
    s.kind === 'path' ? path([...s.chain, { each: true }], { origin: { id, slot: s.chain.length } }) : s.elem;
  // позиции после конкатенации неизвестны: путь — как после filter, список элементов — без at и slot
  const shifted = (s: Source): Source => s.kind === 'path' ? { ...s, filtered: true } : { kind: 'elems', elem: s.elem, filtered: true };
  const walk = (n: ASTNode, locals: ReadonlySet<string>): readonly Source[] => {
    switch (n.op) {
      case 'value': return [];
      case 'id':
        if (locals.has(n.args)) return bindings.get(n.args) ?? [];
        return [path([{ field: n.args }])];
      case '.': case '.?': {
        const [base, field] = n.args;
        return walk(base, locals).map(s => step(s, { field }));
      }
      case '[]': {
        const [base, key] = n.args;
        const sources = walk(base, locals);
        walk(key, locals);
        // ключ-строка — поле карты; число — элемент по индексу; иначе (и после filter) — какой-то из элементов
        const lit = key.op === 'value' ? key.args : undefined;
        return sources.flatMap(s => pick(s, lit));
      }
      case 'call': n.args[1].forEach((x: ASTNode) => walk(x, locals)); return [];
      case 'rcall': {
        const [name, receiver, args] = n.args;
        const sources = walk(receiver, locals);
        if (macros.has(name) && args[0]?.op === 'id') {
          const item = args[0].args, previous = bindings.get(item), id = ++macroIds;
          bindings.set(item, sources.map(s => itemsOf(s, id)));
          const results = args.slice(1).map((x: ASTNode) => walk(x, new Set(locals).add(item)));
          if (previous) bindings.set(item, previous); else bindings.delete(item);
          if (name === 'filter') return sources.map(s => s.kind === 'path' ? { ...s, filtered: true } : { ...s, at: undefined, slot: undefined, filtered: true });
          if (name === 'map') {
            // элемент нового списка — результат тела; позиция сохраняется, если тело — путь от переменной этого map
            const filtered = sources.some(s => s.filtered || s.kind === 'elems');
            return (results.at(-1) ?? []).map(r => ({ kind: 'elems' as const, elem: r,
              ...(!filtered && r.kind === 'path' && r.origin?.id === id ? { slot: r.origin.slot } : {}), ...(filtered ? { filtered: true } : {}) }));
          }
          return [];
        }
        args.forEach((x: ASTNode) => walk(x, locals));
        return [];
      }
      case '!_': case '-_': walk(n.args, locals); return [];
      case 'map': n.args.forEach(([k, v]: ASTNode[]) => { walk(k, locals); walk(v, locals); }); return [];
      case '?:': { const [c, t, e] = n.args; walk(c, locals); return union([walk(t, locals), walk(e, locals)]); }
      // литерал списка: элемент на месте i — источники i-го выражения
      case 'list': return (n.args as ASTNode[]).flatMap((x, i) => walk(x, locals).map(s => ({ kind: 'elems' as const, elem: s, at: i })));
      // «+»: у списков — конкатенация (позиции правого сдвинуты на неизвестную длину левого); у чисел и строк результат
      // путём не является — выбор из него не встречается
      case '+': return union((n.args as ASTNode[]).map(x => walk(x, locals).map(shifted)));
      default: n.args.forEach((x: ASTNode) => walk(x, locals)); return [];
    }
  };
  walk(parse(expr).ast, new Set());
  return [...reads.values()];
}
const chainCache = new Map<string, AccessChain[]>();
// все прочитанные цепочки выражений (каждый префикс — отдельно), без повторов, в порядке первого появления
export function accessChains(exprs: Expressions): AccessChain[] {
  const out = new Map<string, AccessChain>();
  for (const e of typeof exprs === 'string' ? [exprs] : exprs ?? []) if (e) {
    let cs = chainCache.get(e);
    if (!cs) { cs = chainsOf(e); chainCache.set(e, cs); }
    // копии: план хранит шаги, кеш разбора не должен меняться вместе с ним
    for (const c of cs) if (!out.has(chainText(c))) out.set(chainText(c), c.map(st => ({ ...st })));
  }
  return [...out.values()];
}

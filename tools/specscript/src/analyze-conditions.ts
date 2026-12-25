// Условия команды сводятся к конечному перебору. Сравнение линейной формы
// целых полей с константой делит её значения на интервалы: достаточно самой
// точки и по одному представителю соседних интервалов. Сравнение перечисления
// или строки с литералом — каждый литерал и «прочее». Разные формы считаются
// независимыми, а условие вне подмножества — неизвестным (любое значение).
// Так перебираемых входов не меньше, чем настоящих: невозможность ветки,
// доказанная перебором, верна и для модели. Пример входа берётся только
// проверенный вычислением исходного CEL на конкретных значениях полей.
//
// Выражения — типизированные деревья общего разбора (cel-typed.ts): self и input — имена области места,
// а не совпадение текста. Без дерева (правило @rule целиком в @guard) условие — неизвестное.
import { NORMALIZE, cel, intRange, transitionSources, type Aggregate, type Command, type Dict, type Field } from './lib.ts';
import { createCelTyped, type TNode } from './cel-typed.ts';
import type { Scope } from './cel-go.ts';

type ASTNode = TNode;
// Дерево условия по тексту и месту (guard — номер правила, branch — номер ветки).
export type ConditionTrees = (expr: string, at: { guard?: number; branch?: number }) => TNode | undefined;

// Без IR (модульные тесты): модель из полей агрегата и параметров команды — только self и input.
function localTrees(agg: Aggregate, cmd: Command): ConditionTrees {
  // перечисление без имени (только values) — под своим условным именем
  const enums: Record<string, string[]> = {};
  const named = (fields: Record<string, Field>, at: string) => Object.fromEntries(Object.entries(fields).map(([k, f]) => {
    if (f.type !== 'enum') return [k, f];
    const name = f.enum ?? `${at}.${k}`;
    enums[name] = f.values ?? [];
    return [k, { ...f, enum: name }];
  }));
  const ir = { aggregates: { Self: { ...agg, fields: named(agg.fields, 'self'), relations: {}, hasMany: {} } },
    types: { Input: named(cmd.params ?? {}, 'input') }, enums };
  const { resolve } = createCelTyped(ir);
  const scope: Scope = { input: { go: 'in', type: { k: 'model', name: 'Input' }, kind: 'input' },
    ...(cmd.factory ? {} : { self: { go: 'x', type: { k: 'model', name: 'Self' }, kind: 'self' } as Scope[string] }) };
  return expr => { try { return resolve(expr, scope).node; } catch { return undefined; } };
}

const LIMIT = 4096;
const INT64 = [-(1n << 63n), (1n << 63n) - 1n] as const;
type Value = bigint | boolean | string;
type Witness = Record<string, string | boolean>;
type Ref = { base: 'input' | 'self'; key: string; name: string; field: Field };
type Term = { ref: Ref; coef: bigint };
type Axis =
  | { kind: 'flag' | 'presence' | 'opaque'; name: string; ref?: Ref; values: Set<Value> }
  | { kind: 'choice'; name: string; ref: Ref; values: Set<Value> }
  | { kind: 'form'; name: string; terms: Term[]; values: Set<Value>; points: Set<bigint> };
type Op = '<' | '<=' | '==' | '!=' | '>=' | '>';
type Cond =
  | { k: 'const'; v: boolean }
  | { k: 'not'; a: Cond }
  | { k: 'and' | 'or'; a: Cond[] }
  | { k: 'axis'; i: number }
  | { k: 'cmp'; i: number; op: Op; c: bigint }
  | { k: 'eq'; i: number; v: string; neg: boolean };

const FLIP: Record<Op, Op> = { '<': '>', '<=': '>=', '==': '==', '!=': '!=', '>=': '<=', '>': '<' };
function gcd(a: bigint, b: bigint): bigint { return b ? gcd(b, a % b) : a; }
function compare(x: bigint, op: Op, c: bigint) {
  switch (op) {
    case '<': return x < c;
    case '<=': return x <= c;
    case '==': return x === c;
    case '!=': return x !== c;
    case '>=': return x >= c;
    case '>': return x > c;
  }
}

const fieldRange = (t: Term) => (intRange(t.ref.field.bits)?.map(BigInt) ?? INT64) as readonly [bigint, bigint];
// Диапазон значений Σ coef·поле при полях в пределах своей ширины.
function formRange(terms: Term[]): [bigint, bigint] {
  let lo = 0n, hi = 0n;
  for (const t of terms) {
    const [min, max] = fieldRange(t), a = t.coef * min, b = t.coef * max;
    lo += a < b ? a : b;
    hi += a < b ? b : a;
  }
  return [lo, hi];
}
const floorDiv = (a: bigint, b: bigint) => { const q = a / b; return q * b !== a && (a < 0n) !== (b < 0n) ? q - 1n : q; };
const ceilDiv = (a: bigint, b: bigint) => -floorDiv(-a, b);
// Значение поля, ближайшее к нулю, при котором coef·поле лежит в [from, to] (или 0, если такого нет).
function nearest(t: Term, from: bigint, to: bigint) {
  const [min, max] = fieldRange(t);
  let lo = t.coef > 0n ? ceilDiv(from, t.coef) : ceilDiv(to, t.coef);
  let hi = t.coef > 0n ? floorDiv(to, t.coef) : floorDiv(from, t.coef);
  if (lo < min) lo = min;
  if (hi > max) hi = max;
  if (lo > hi) return 0n;
  return lo > 0n ? lo : hi < 0n ? hi : 0n;
}

// Оси условий команды (F03): формы «Σ k·поле ⋚ c» с точками c − 1, c, c + 1; литералы перечислений и строк;
// признаки. Общий разбор для analyze и генератора входов explore.
export type ConditionAxis =
  | { kind: 'form'; name: string; terms: { base: 'input' | 'self'; key: string; coef: bigint }[]; points: bigint[] }
  | { kind: 'choice'; name: string; base: 'input' | 'self'; key: string; literals: string[] }
  | { kind: 'flag' | 'presence'; name: string; base: 'input' | 'self'; key: string }
  | { kind: 'opaque'; name: string };
export function conditionAxes(agg: Aggregate, cmd: Command, trees0?: ConditionTrees): ConditionAxis[] {
  return conditionModel(agg, cmd, trees0).axes.map((x): ConditionAxis => x.kind === 'form'
    ? { kind: 'form', name: x.name, terms: x.terms.map(t => ({ base: t.ref.base, key: t.ref.key, coef: t.coef })), points: [...x.points] }
    : x.kind === 'choice' ? { kind: 'choice', name: x.name, base: x.ref.base, key: x.ref.key, literals: [...x.values].map(String) }
    : x.kind === 'opaque' || !x.ref ? { kind: 'opaque', name: x.name } : { kind: x.kind, name: x.name, base: x.ref.base, key: x.ref.key });
}

function conditionModel(agg: Aggregate, cmd: Command, trees0?: ConditionTrees) {
  const treeOf = trees0 ?? localTrees(agg, cmd);
  const axes: Axis[] = [];
  // Статус до команды — только разрешённые источники (@from без @forbidden, как decide):
  // в остальных команда отказывает до веток, и пример там не нужен.
  const sources = cmd.factory ? undefined : transitionSources(cmd);
  const domain = (ref: Ref) => ref.base === 'self' && ref.key === agg.stateField && sources ? sources : ref.field.values;
  // Литерал, который параметр не может принять после @trim/@lowerAscii, в перебор не входит.
  const reachable = (ref: Ref, lit: string) => ref.base !== 'input' ||
    (ref.field.normalize ?? []).reduce((x, n) => NORMALIZE[n]?.(x) ?? x, lit) === lit;
  const index = new Map<string, number>();
  const unsupported = new Set<string>();
  function axis(make: () => Axis, name: string) {
    let i = index.get(name);
    if (i === undefined) { i = axes.push(make()) - 1; index.set(name, i); }
    return i;
  }
  function reference(n: ASTNode): Ref | undefined {
    const obj = n.children[0];
    if (n.op !== '.' || obj?.op !== 'id') return;
    const base = obj.symbol, key = n.name!;
    if (base !== 'input' && base !== 'self') return;
    const field = (base === 'input' ? cmd.params : agg.fields)[key];
    if (field) return { base, key, field, name: `${base}.${key}` };
  }
  function linear(n: ASTNode): { terms: Map<string, Term>; c: bigint } | undefined {
    if (n.op === 'value') return typeof n.value === 'bigint' ? { terms: new Map(), c: n.value } : undefined;
    if (n.op === '-_') {
      const x = linear(n.children[0]);
      return x && scale(x, -1n);
    }
    if (n.op === '+' || n.op === '-') {
      const a = linear(n.children[0]), b = linear(n.children[1]);
      if (!a || !b) return;
      const s = n.op === '+' ? 1n : -1n, terms = new Map(a.terms);
      for (const [k, t] of b.terms) {
        const coef = (terms.get(k)?.coef ?? 0n) + s * t.coef;
        if (coef) terms.set(k, { ref: t.ref, coef }); else terms.delete(k);
      }
      return { terms, c: a.c + s * b.c };
    }
    if (n.op === '*') {
      const a = linear(n.children[0]), b = linear(n.children[1]);
      if (a && b && !a.terms.size) return scale(b, a.c);
      if (a && b && !b.terms.size) return scale(a, b.c);
      return;
    }
    const ref = reference(n);
    if (ref && ref.field.type === 'int' && !ref.field.optional) return { terms: new Map([[ref.name, { ref, coef: 1n }]]), c: 0n };
  }
  function scale(x: { terms: Map<string, Term>; c: bigint }, k: bigint) {
    if (!k) return { terms: new Map<string, Term>(), c: 0n };
    return { terms: new Map([...x.terms].map(([name, t]) => [name, { ref: t.ref, coef: t.coef * k }])), c: x.c * k };
  }
  // a op b → форма op константа; у формы первый по имени коэффициент положителен.
  function inequality(op: Op, a: ASTNode, b: ASTNode): Cond | undefined {
    const l = linear(a), r = linear(b);
    if (!l || !r) return;
    const diff = scale(r, -1n);
    for (const [k, t] of l.terms) {
      const coef = (diff.terms.get(k)?.coef ?? 0n) + t.coef;
      if (coef) diff.terms.set(k, { ref: t.ref, coef }); else diff.terms.delete(k);
    }
    let c = -(l.c + diff.c);
    if (!diff.terms.size) return { k: 'const', v: compare(0n, op, c) };
    let terms = [...diff.terms.values()].sort((x, y) => (x.ref.name < y.ref.name ? -1 : x.ref.name > y.ref.name ? 1 : 0));
    if (terms[0].coef < 0n) { terms = terms.map(t => ({ ref: t.ref, coef: -t.coef })); op = FLIP[op]; c = -c; }
    // g·f op c при целом f: делим на общий множитель, округляя границу.
    const g = terms.reduce((x, t) => gcd(x, t.coef < 0n ? -t.coef : t.coef), 0n);
    if (g > 1n) {
      terms = terms.map(t => ({ ref: t.ref, coef: t.coef / g }));
      const floor = c >= 0n ? c / g : -((-c + g - 1n) / g), exact = floor * g === c;
      if (!exact && (op === '==' || op === '!=')) return { k: 'const', v: op === '!=' };
      // f < c/g ⇔ f <= ⌊c/g⌋, f >= c/g ⇔ f > ⌊c/g⌋: без новой точки перебора.
      if (!exact) op = op === '<' ? '<=' : op === '>=' ? '>' : op;
      c = floor;
    }
    const name = terms.map((t, j) => {
      const sign = t.coef < 0n ? ' - ' : j ? ' + ' : '';
      const abs = t.coef < 0n ? -t.coef : t.coef;
      return `${sign}${abs === 1n ? '' : `${abs} * `}${t.ref.name}`;
    }).join('');
    const i = axis(() => ({ kind: 'form', name, terms, values: new Set([0n]), points: new Set<bigint>() }), name);
    // Границы формы — по коэффициентам и ширине полей, без отсечения по int64: сравнение
    // 1e15·a > max - b не переполняется, хотя сама форма 1e15·a + b выходит за int64.
    const [min, max] = formRange(terms);
    for (const x of [c, c - 1n, c + 1n]) if (x >= min && x <= max) { axes[i].values.add(x); (axes[i] as { points: Set<bigint> }).points.add(x); }
    return { k: 'cmp', i, op, c };
  }
  function choice(op: Op, a: ASTNode, b: ASTNode): Cond | undefined {
    if (op !== '==' && op !== '!=') return;
    const [ref, lit] = reference(a) ? [reference(a), b] : [reference(b), a];
    if (!ref || ref.field.optional || lit.op !== 'value' || typeof lit.value !== 'string') return;
    const text = lit.value;
    if (ref.field.type !== 'string' && !(ref.field.type === 'enum' && ref.field.values)) return;
    const i = axis(() => ({ kind: 'choice', name: ref.name, ref, values: new Set() }), ref.name);
    const values = domain(ref);
    if ((!values || values.includes(text)) && reachable(ref, text)) axes[i].values.add(text);
    return { k: 'eq', i, v: text, neg: op === '!=' };
  }
  function build(n: ASTNode, text: string): Cond {
    const known = supported(n, text);
    if (known) return known;
    const source = n.span ? text.slice(n.span[0], n.span[1]) : text;
    return { k: 'axis', i: axis(() => ({ kind: 'opaque', name: source, values: new Set([false, true]) }), `?${source}`) };
  }
  function supported(n: ASTNode, text: string): Cond | undefined {
    if (n.op === 'value') return typeof n.value === 'boolean' ? { k: 'const', v: n.value } : undefined;
    if (n.op === '!_') return { k: 'not', a: build(n.children[0], text) };
    if (n.op === '&&' || n.op === '||') return { k: n.op === '&&' ? 'and' : 'or', a: n.children.map(x => build(x, text)) };
    if (n.op === '.') return flag(n, false);
    if (n.op === 'call' && n.name === 'has' && n.children.length === 1) return flag(n.children[0], true);
    if (!['<', '<=', '==', '!=', '>=', '>'].includes(n.op) || n.children.length !== 2) return;
    const op = n.op as Op, [a, b] = n.children;
    if (op === '==' || op === '!=') {
      for (const [lit, other] of [[a, b], [b, a]])
        if (lit.op === 'value' && typeof lit.value === 'boolean') {
          const inner = supported(other, text);
          if (!inner) return;
          return (op === '==') === lit.value ? inner : { k: 'not', a: inner };
        }
    }
    return inequality(op, a, b) ?? choice(op, a, b);
  }
  function flag(n: ASTNode, presence: boolean): Cond | undefined {
    const ref = reference(n);
    if (!ref || (presence ? !ref.field.optional : ref.field.optional || ref.field.type !== 'boolean')) return;
    const name = presence ? `has(${ref.name})` : ref.name;
    return { k: 'axis', i: axis(() => ({ kind: presence ? 'presence' : 'flag', name, ref, values: new Set([false, true]) }), name) };
  }

  const guards = (cmd.guards ?? []).map(g => g.expr);
  const conditions = cmd.branches.map(b => b.when ?? 'true');
  const trees = new Map<string, Cond>();
  const sites = [...guards.map((e, i) => [e, { guard: i }] as const), ...conditions.map((e, i) => [e, { branch: i }] as const)];
  for (const [expr, at] of sites) if (!trees.has(expr)) {
    const before = axes.filter(x => x.kind === 'opaque').length;
    const tree = expr === 'true' ? undefined : treeOf(expr, at);
    trees.set(expr, expr === 'true' ? { k: 'const', v: true } : tree ? build(tree, expr)
      : { k: 'axis', i: axis(() => ({ kind: 'opaque', name: expr, values: new Set([false, true]) }), `?${expr}`) });
    if (axes.filter(x => x.kind === 'opaque').length > before) unsupported.add(expr);
  }
  // «Прочее» у перечисления и строки — значение, не равное ни одному литералу.
  for (const x of axes) if (x.kind === 'choice') {
    const values = domain(x.ref);
    const other = values ? values.find(v => !x.values.has(v))
      : Array.from({ length: x.values.size + 1 }, (_, j) => '~'.repeat(j)).find(v => !x.values.has(v));
    if (other !== undefined) x.values.add(other);
  }
  return { axes, trees, unsupported, guards, conditions };
}

// Лишние проверки: номер @guard, который не может отказать, если пройдены проверки до него (и команда разрешена статусом).
// Доказательство — перебор: предыдущие проверки вместе с отрицанием этой невыполнимы. Условие вне подмножества CEL —
// неизвестное, о нём и о противоречивых проверках до него (analysis.guards) вывода нет.
export function redundantGuards(agg: Aggregate, cmd: Command): number[] {
  if (!cmd.factory && !cmd.from.some(s => !cmd.forbidden?.[s])) return [];
  const allowed = (exprs: string[]) => {
    const r = analyzeConditions(agg, { ...cmd, guards: exprs.map(expr => ({ expr, error: '' })), branches: [{ ...cmd.branches[0], when: undefined }] } as Command);
    return 'allowed' in r ? { ok: r.allowed, unknown: r.unsupported } : undefined;
  };
  const exprs = (cmd.guards ?? []).map(g => g.expr);
  return exprs.flatMap((e, i) => {
    if (cmd.guards![i].first) return [];   // проверяется и в статусах, где команды нет: выводу «статус её разрешает» здесь не верим
    const before = i ? allowed(exprs.slice(0, i)) : undefined;
    if (!before?.ok) return [];
    const alone = allowed([e]), refused = allowed([...exprs.slice(0, i), `!(${e})`]);
    return alone && !alone.unknown?.length && refused && !refused.ok ? [i] : [];
  });
}

export function analyzeConditions(agg: Aggregate, cmd: Command, trees0?: ConditionTrees) {
  const { axes, trees, unsupported, guards, conditions } = conditionModel(agg, cmd, trees0);
  const count = axes.reduce((p, x) => p * x.values.size, 1);
  if (count > LIMIT) return { reason: `больше ${LIMIT} комбинаций`, unsupported: [...unsupported] } as const;

  const env: Value[] = [];
  function holds(c: Cond): boolean {
    switch (c.k) {
      case 'const': return c.v;
      case 'not': return !holds(c.a);
      case 'and': return c.a.every(holds);
      case 'or': return c.a.some(holds);
      case 'axis': return env[c.i] === true;
      case 'cmp': return compare(env[c.i] as bigint, c.op, c.c);
      case 'eq': return (env[c.i] === c.v) !== c.neg;
    }
  }
  // Конкретные значения полей для текущей комбинации: формы решаются по
  // очереди, свободные поля — нулём. Не удалось — примера нет.
  function concrete(): { ctx: Record<'self' | 'input', Dict>; witness: Witness } | undefined {
    const ctx: Record<'self' | 'input', Dict> = { self: {}, input: {} }, witness: Witness = {};
    const ints = new Map<string, bigint>();
    for (const [i, x] of axes.entries()) {
      const v = env[i];
      if (x.kind === 'form') {
        const open = x.terms.filter(t => !ints.has(t.ref.name));
        const pick = open.find(t => t.coef === 1n || t.coef === -1n);
        // Свободные поля, кроме выбранного, — ближайшие к нулю значения, при которых
        // выбранное поле ещё укладывается в свою ширину.
        if (pick) {
          const fixed = x.terms.reduce((s, t) => (ints.has(t.ref.name) ? s + t.coef * ints.get(t.ref.name)! : s), 0n);
          let target = (v as bigint) - fixed;
          const others = open.filter(t => t !== pick);
          for (const [j, t] of others.entries()) {
            const [lo, hi] = formRange([pick, ...others.slice(j + 1)]);
            ints.set(t.ref.name, nearest(t, target - hi, target - lo));
            target -= t.coef * ints.get(t.ref.name)!;
          }
        } else for (const t of open) ints.set(t.ref.name, 0n);
        const rest = x.terms.reduce((s, t) => (t === pick ? s : s + t.coef * ints.get(t.ref.name)!), 0n);
        if (pick) {
          const value = ((v as bigint) - rest) * pick.coef;
          const [min, max] = intRange(pick.ref.field.bits)?.map(BigInt) ?? INT64;
          if (value < min || value > max) return;
          ints.set(pick.ref.name, value);
        } else if (rest !== v) return;
        for (const t of x.terms) {
          ctx[t.ref.base][t.ref.key] = ints.get(t.ref.name)!;
          witness[t.ref.name] = String(ints.get(t.ref.name));
        }
      } else if (x.kind === 'presence') {
        // Для has важен только факт наличия; само поле не читается.
        if (v) ctx[x.ref!.base][x.ref!.key] = true;
        witness[x.name] = v as boolean;
      } else if (x.kind !== 'opaque') {
        ctx[x.ref!.base][x.ref!.key] = v;
        witness[x.name] = v as string | boolean;
      }
    }
    return { ctx, witness };
  }
  function evaluated(ctx: Dict, expr: string) {
    try { return cel(expr, ctx); } catch { return undefined; }
  }
  // Пустая клетка в команде с условиями вне подмножества (1.15.1): пример подтверждён исходными выражениями, кроме
  // неизвестных — их значение в переборе становится допущением («если … выполнено / не выполнено»).
  function assuming(expect: (boolean | undefined)[]): { witness: Witness; assumed: { expr: string; value: boolean }[] } | undefined {
    const found = concrete();
    if (!found) return;
    const assumed: { expr: string; value: boolean }[] = [];
    const check = (expr: string, want: boolean) => {
      if (!unsupported.has(expr)) return evaluated(found.ctx, expr) === want;
      if (!assumed.some(a => a.expr === expr)) assumed.push({ expr, value: want });
      return true;
    };
    if (!guards.every(g => check(g, true))) return;
    for (const [j, x] of expect.entries()) if (x !== undefined && !check(conditions[j], x)) return;
    return assumed.length ? { witness: found.witness, assumed } : undefined;
  }
  // Пример подтверждён, если исходные выражения дают то же, что перебор.
  function verified(expect: (boolean | undefined)[]): Witness | undefined {
    const found = concrete();
    if (!found) return;
    if (!guards.every(g => evaluated(found.ctx, g) === true)) return;
    for (const [j, x] of expect.entries()) if (x !== undefined && evaluated(found.ctx, conditions[j]) !== x) return;
    return found.witness;
  }

  const choices = conditions.map(() => ({
    selected: false, matched: false, blockers: new Set<number>(), example: undefined as Witness | undefined,
  }));
  let allowed = false, missing: Witness | undefined, missingIf: ReturnType<typeof assuming>;
  function visit(i: number) {
    if (i < axes.length) {
      for (const x of axes[i].values) { env[i] = x; visit(i + 1); }
      return;
    }
    if (!guards.every(g => holds(trees.get(g)!))) return;
    allowed = true;
    const truth = conditions.map(c => holds(trees.get(c)!));
    const first = truth.indexOf(true);
    for (const [j, matched] of truth.entries()) {
      if (!matched) continue;
      const choice = choices[j];
      choice.matched = true;
      if (j === first) { choice.selected = true; continue; }
      choice.blockers.add(first);
      choice.example ??= verified(truth.map((t, k) => (k <= first || k === j ? t : undefined)));
    }
    if (first === -1) {
      missing ??= verified(truth);
      if (!missing && unsupported.size) missingIf ??= assuming(truth);
    }
  }
  visit(0);
  return { allowed, guards, choices, missing, missingIf: missing ? undefined : missingIf, count, unsupported: [...unsupported] };
}

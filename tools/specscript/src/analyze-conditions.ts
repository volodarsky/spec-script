// Для сравнения целого с константой достаточно самой точки и по одному
// представителю соседних интервалов. На произведении таких интервалов
// результат любой поддержанной логической комбинации постоянен.
import { parse, type ASTNode } from '@marcbachmann/cel-js';
import { cel, intRange, type Aggregate, type Command } from './lib.ts';

const LIMIT = 4096;
type Slot = { base: 'input' | 'self'; key: string; presence: boolean; values: Set<bigint | boolean> };
type Witness = Record<string, string | boolean>;

function literal(n: ASTNode) {
  if (n.op === 'value' && typeof n.args === 'bigint') return n.args;
  if (n.op === '-_' && n.args.op === 'value' && typeof n.args.args === 'bigint') return -n.args.args;
}

export function analyzeConditions(agg: Aggregate, cmd: Command) {
  const slots = new Map<string, Slot>();
  function reference(n: ASTNode) {
    if (n.op !== '.' || n.args[0].op !== 'id') return;
    const base = n.args[0].args, key = n.args[1];
    if (base !== 'input' && (base !== 'self' || cmd.factory)) return;
    const field = (base === 'input' ? cmd.params : agg.fields)[key];
    if (field) return { base, key, field, name: `${base}.${key}` } as const;
  }
  function flag(n: ASTNode, presence: boolean) {
    const ref = reference(n);
    if (!ref || (presence ? !ref.field.optional : ref.field.optional || ref.field.type !== 'boolean')) return false;
    slots.set(ref.name, { base: ref.base, key: ref.key, presence, values: new Set([false, true]) });
    return true;
  }
  function collect(n: ASTNode): boolean {
    if (n.op === 'value') return typeof n.args === 'boolean';
    if (n.op === '!_') return collect(n.args);
    if (n.op === '&&' || n.op === '||') return n.args.every(collect);
    if (n.op === '.') return flag(n, false);
    if (n.op === 'call' && n.args[0] === 'has' && n.args[1].length === 1) return flag(n.args[1][0], true);
    if (!['<', '<=', '==', '!=', '>=', '>'].includes(n.op) || !Array.isArray(n.args)) return false;
    const [a, b] = n.args as ASTNode[];
    if (n.op === '==' || n.op === '!=') {
      if (a.op === 'value' && typeof a.args === 'boolean') return collect(b);
      if (b.op === 'value' && typeof b.args === 'boolean') return collect(a);
    }
    const left = literal(a);
    const point = left ?? literal(b), ref = reference(left === undefined ? a : b);
    if (point === undefined || !ref || ref.field.type !== 'int' || ref.field.optional) return false;
    const { name, base, key, field } = ref;
    const slot = slots.get(name) ?? { base, key, presence: false, values: new Set([0n]) };
    const [min, max] = intRange(field.bits)?.map(BigInt) ?? [-(1n << 63n), (1n << 63n) - 1n];
    for (const x of [point, point - 1n, point + 1n]) if (x >= min && x <= max) slot.values.add(x);
    slots.set(name, slot);
    return true;
  }

  const guards = (cmd.guards ?? []).map(g => g.expr);
  const conditions = cmd.branches.map(b => b.when ?? 'true');
  const unsupported = [...new Set([...guards, ...conditions])].filter(expr => !collect(parse(expr).ast));
  if (unsupported.length) return { reason: 'условие вне поддерживаемого подмножества CEL', unsupported } as const;
  const axes = [...slots.values()];
  const count = axes.reduce((p, x) => p * x.values.size, 1);
  if (count > LIMIT) return { reason: `больше ${LIMIT} комбинаций`, unsupported: [] } as const;

  const ctx: Record<'self' | 'input', Record<string, bigint | boolean>> = { self: {}, input: {} };
  const witness = (): Witness => Object.fromEntries(axes.map(({ base, key, presence }) => {
    const value = ctx[base][key];
    return presence ? [`has(${base}.${key})`, Object.hasOwn(ctx[base], key)]
      : [`${base}.${key}`, typeof value === 'boolean' ? value : String(value)];
  }));
  const choices = conditions.map(() => ({
    selected: false, matched: false, blockers: new Set<number>(), example: undefined as Witness | undefined,
  }));
  let allowed = false, missing: Witness | undefined;
  function visit(i: number) {
    if (i < axes.length) {
      const { base, key, values, presence } = axes[i];
      for (const x of values) {
        // Для has важен только факт наличия; чтение самого необязательного
        // поля не поддержано, поэтому значение-заполнитель не наблюдаемо.
        if (presence && !x) delete ctx[base][key];
        else ctx[base][key] = x;
        visit(i + 1);
      }
      return;
    }
    if (!guards.every(g => cel(g, ctx))) return;
    allowed = true;
    let first = -1;
    for (const [j, expr] of conditions.entries()) {
      if (!cel(expr, ctx)) continue;
      const choice = choices[j];
      choice.matched = true;
      if (first === -1) { first = j; choice.selected = true; }
      else {
        choice.blockers.add(first);
        choice.example ??= witness();
      }
    }
    if (first === -1) missing ??= witness();
  }
  visit(0);
  return { allowed, guards, choices, missing, count };
}

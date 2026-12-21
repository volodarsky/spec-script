// Изменяем один заданный целочисленный аргумент. Остальные данные,
// участник, время и ответы внешних правил берутся из исходного сценария.
import { parse, type ASTNode } from '@marcbachmann/cel-js';
import { canonInt, precisionEdges } from './bigint.ts';
import { scenarioRange, type Command, type Dict } from './lib.ts';
import { isDeepStrictEqual } from 'node:util';

// Подмножество CEL с точной границей: input.x, self.x, целое, сумма
// и разность. Не интерпретируем неизвестное выражение как ноль.
function thresholds(expr: string, param: string, state: Dict, args: Dict): bigint[] {
  type Linear = [bigint, bigint];
  function linear(n: ASTNode): Linear | undefined {
    if (n.op === 'value' && typeof n.args === 'bigint') return [0n, n.args];
    if (n.op === '.' && n.args[0].op === 'id') {
      const [base, key] = n.args;
      if (base.args === 'input' && key === param) return [1n, 0n];
      const v = base.args === 'self' ? state[key] : base.args === 'input' ? args[key] : undefined;
      if (typeof v === 'bigint' || Number.isSafeInteger(v)) return [0n, BigInt(v)];
    }
    if (n.op === '+' || n.op === '-') {
      const a = linear(n.args[0]), b = linear(n.args[1]), sign = n.op === '+' ? 1n : -1n;
      if (a && b) return [a[0] + sign * b[0], a[1] + sign * b[1]];
    }
  }
  const found: bigint[] = [];
  function visit(n: ASTNode) {
    if (n.op === '&&' || n.op === '||') n.args.forEach(visit);
    if (['<', '<=', '==', '!=', '>=', '>'].includes(n.op) && Array.isArray(n.args)) {
      const a = linear(n.args[0] as ASTNode), b = linear(n.args[1] as ASTNode);
      if (!a || !b) return;
      const k = a[0] - b[0];
      if (k === 1n || k === -1n) {
        found.push((b[1] - a[1]) / k);
      }
    }
  }
  visit(parse(expr).ast);
  return found;
}

export function variations(cmd: Command, state: Dict, args: Dict, seed: number, limit: number) {
  const cases: Dict[][] = [];
  // Стабильный поток для дополнительных разбиений на две части.
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (const [key, f] of Object.entries(cmd.params)) {
    if (f.type !== 'int' || !(typeof args[key] === 'bigint' || Number.isSafeInteger(args[key]))) continue;
    const [min, max] = scenarioRange(f);
    const add = (...values: bigint[]) => {
      if (values.some(n => n < min || n > max)) return;
      const steps = values.map(v => ({ ...args, [key]: canonInt(v) }));
      if (!isDeepStrictEqual([args], steps) && !cases.some(c => isDeepStrictEqual(c, steps))) cases.push(steps);
    };
    const exprs = [...(cmd.guards ?? []).map(g => g.expr), ...cmd.branches.flatMap(b => b.when ? [b.when] : [])];
    const points = new Set(exprs.flatMap(e => thresholds(e, key, state, args)));
    add(0n); add(1n);
    for (const n of points) { add(n - 1n); add(n); add(n + 1n); }
    if (f.big) for (const n of [min, max, ...precisionEdges]) add(n);
    const bounds = [...new Set([...points, BigInt(args[key])])].filter(n => n > 1n && n <= max);
    for (const n of bounds) { add(1n, n - 1n); add(n - 1n, 2n); add(1n, n - 1n, 1n); }
    for (let i = 0; bounds.length && i < limit && cases.length < limit; i++) {
      const n = bounds[random() % bounds.length];
      const draw = f.big ? (BigInt(random()) << 32n) | BigInt(random()) : BigInt(random());
      const first = 1n + draw % (n - 1n);
      add(first, n - first);
    }
  }
  return cases.slice(0, limit);
}

export type Difference = { path: string; expected: unknown; actual: unknown };
export function difference(expected: unknown, actual: unknown, path = ''): Difference | undefined {
  if (isDeepStrictEqual(expected, actual)) return;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
      const d = difference(expected[i], actual[i], `${path}[${i}]`);
      if (d) return d;
    }
    return;   // элементы совпали по смыслу (например, ключ со значением undefined и его отсутствие)
  } else if (expected && actual && typeof expected === 'object' && typeof actual === 'object' &&
    !Array.isArray(expected) && !Array.isArray(actual)) {
    for (const k of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      const d = difference((expected as Dict)[k], (actual as Dict)[k], path ? `${path}.${k}` : k);
      if (d) return d;
    }
    return;
  }
  return { path, expected, actual };
}

// Сокращаем только при повторении той же ошибки на том же пути.
export function shrink<T>(sequence: T[], reproduces: (xs: T[]) => boolean): T[] {
  let xs = sequence;
  for (let i = 0; xs.length > 1 && i < xs.length;) {
    const shorter = xs.filter((_, n) => n !== i);
    if (reproduces(shorter)) { xs = shorter; i = 0; }
    else i++;
  }
  return xs;
}

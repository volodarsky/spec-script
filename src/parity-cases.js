// Изменяем один заданный целочисленный аргумент. Остальные данные,
// участник, время и ответы внешних правил берутся из исходного сценария.
import { parse,              } from '@marcbachmann/cel-js';
import { intRange,                         } from './lib.js';
import { isDeepStrictEqual } from 'node:util';

// Подмножество CEL с точной границей: input.x, self.x, целое, сумма
// и разность. Не интерпретируем неизвестное выражение как ноль.
function thresholds(expr        , param        , state      , args      )           {
                                 
  function linear(n         )                     {
    if (n.op === 'value' && typeof n.args === 'bigint') return [0n, n.args];
    if (n.op === '.' && n.args[0].op === 'id') {
      const [base, key] = n.args;
      if (base.args === 'input' && key === param) return [1n, 0n];
      const v = base.args === 'self' ? state[key] : base.args === 'input' ? args[key] : undefined;
      if (Number.isSafeInteger(v)) return [0n, BigInt(v)];
    }
    if (n.op === '+' || n.op === '-') {
      const a = linear(n.args[0]), b = linear(n.args[1]), sign = n.op === '+' ? 1n : -1n;
      if (a && b) return [a[0] + sign * b[0], a[1] + sign * b[1]];
    }
  }
  const found           = [];
  function visit(n         ) {
    if (n.op === '&&' || n.op === '||') n.args.forEach(visit);
    if (['<', '<=', '==', '!=', '>=', '>'].includes(n.op) && Array.isArray(n.args)) {
      const a = linear(n.args[0]           ), b = linear(n.args[1]           );
      if (!a || !b) return;
      const k = a[0] - b[0];
      if (k === 1n || k === -1n) {
        const point = Number((b[1] - a[1]) / k);
        if (Number.isSafeInteger(point)) found.push(point);
      }
    }
  }
  visit(parse(expr).ast);
  return found;
}

export function variations(cmd         , state      , args      , seed        , limit        ) {
  const cases           = [];
  // Стабильный поток для дополнительных разбиений на две части.
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (const [key, f] of Object.entries(cmd.params)) {
    if (f.type !== 'int' || !Number.isSafeInteger(args[key])) continue;
    const [min, max] = intRange(f.bits) ?? [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
    const add = (...values          ) => {
      if (values.some(n => !Number.isSafeInteger(n) || n < min || n > max)) return;
      const steps = values.map(v => ({ ...args, [key]: v }));
      if (!isDeepStrictEqual([args], steps) && !cases.some(c => isDeepStrictEqual(c, steps))) cases.push(steps);
    };
    const exprs = [...(cmd.guards ?? []).map(g => g.expr), ...cmd.branches.flatMap(b => b.when ? [b.when] : [])];
    const points = new Set(exprs.flatMap(e => thresholds(e, key, state, args)));
    add(0); add(1);
    for (const n of points) { add(n - 1); add(n); add(n + 1); }
    const bounds = [...new Set([...points, args[key]])].filter(n => n > 1 && Number.isSafeInteger(n));
    for (const n of bounds) { add(1, n - 1); add(n - 1, 2); add(1, n - 1, 1); }
    for (let i = 0; bounds.length && i < limit && cases.length < limit; i++) {
      const n = bounds[random() % bounds.length], first = 1 + random() % (n - 1);
      add(first, n - first);
    }
  }
  return cases.slice(0, limit);
}

                                                                              
export function difference(expected         , actual         , path = '')                         {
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
      const d = difference((expected        )[k], (actual        )[k], path ? `${path}.${k}` : k);
      if (d) return d;
    }
    return;
  }
  return { path, expected, actual };
}

// Сокращаем только при повторении той же ошибки на том же пути.
export function shrink   (sequence     , reproduces                      )      {
  let xs = sequence;
  for (let i = 0; xs.length > 1 && i < xs.length;) {
    const shorter = xs.filter((_, n) => n !== i);
    if (reproduces(shorter)) { xs = shorter; i = 0; }
    else i++;
  }
  return xs;
}

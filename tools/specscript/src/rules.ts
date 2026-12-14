// Именованные условия (@rule): имя в CEL заменяется на (выражение) — до проверок и генерации.
// В IR выражения уже развёрнуты (симулятор, Go, SQL работают как раньше); исходный текст — в ir.exprSrc
// (агрегат -> развёрнутое -> как написано): по нему читаемый вид показывает название правила, а не выражение.

import { freeIdentifiers } from './dependencies.ts';
export { visitAggregate as mapExprs } from './dependencies.ts';

export type Rules = Record<string, { expr: string; label?: string }>;

// Замена по разбору, а не по тексту: только переменные (не self.<имя>, не строки). Правила в правилах — рекурсивно.
// what — как назвать в ошибке (@rule, @let); bare — замена без скобок (поле целиком: has(note) -> has(input.note))
export function expandRules(expr: string, rules: Rules, stack: string[] = [], what = '@rule', bare?: (x: string) => boolean): string {
  if (!Object.keys(rules).length || typeof expr !== 'string') return expr;
  let refs;
  try { refs = freeIdentifiers(expr); } catch { return expr; }   // синтаксическую ошибку покажет проверка CEL
  const hits = refs.filter(r => Object.hasOwn(rules, r.name));
  let out = expr;
  for (const h of hits.sort((a, b) => b.start - a.start)) {
    if (stack.includes(h.name)) throw new Error(`${what} «${h.name}» ссылается на себя (${[...stack, h.name].join(' → ')})`);
    const x = expandRules(rules[h.name].expr, rules, [...stack, h.name], what, bare);
    if (h.locals.size) {
      const capture = freeIdentifiers(x).find(r => h.locals.has(r.name));
      if (capture) throw new Error(`${what} «${h.name}» читает «${capture.name}»: переименуйте одноимённую локальную переменную в «${expr}»`);
    }
    // правило — всё выражение целиком: без скобок (текст условия тот же, что без правила — контракт API не меняется)
    out = out.slice(0, h.start) + ((hits.length === 1 && expr.trim() === h.name) || bare?.(x) ? x : `(${x})`) + out.slice(h.end);
  }
  return out;
}

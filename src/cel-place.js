// Место ошибки CEL в исходнике TypeSpec: неверный фрагмент внутри строки декоратора, иначе — вся строка, иначе — декоратор.
import { getSourceLocation,                     } from '@typespec/compiler';
import { SyntaxKind, visitChildren,           } from '@typespec/compiler/ast';
                                                 

// строка выражения в аргументах декоратора; одинаковых несколько — первая
function literal(node     , value        )                   {
  if (node?.kind === SyntaxKind.StringLiteral) return node.value === value ? node : undefined;
  return visitChildren(node, (n      ) => literal(n, value));
}

// written — как в исходнике, expr — после раскрытия @rule и @let (по нему считались позиции ошибки)
export function placeIn(node     , written        , expr        , at             )      {
  if (typeof node?.kind !== 'number') return node;   // узла декоратора нет: цель — тип модели
  const lit = literal(node, written);
  if (!lit) return node;
  const { file } = getSourceLocation(lit), raw = file.text.slice(lit.pos, lit.end), whole                 = { file, pos: lit.pos, end: lit.end };
  if (!at || at.expr !== expr) return whole;
  if (written === expr && raw.slice(1, -1) === written) return { file, pos: lit.pos + 1 + at.start, end: lit.pos + 1 + at.end };
  // позиция сдвинута раскрытием или экранированием: фрагмент ищем по тексту — только если он в строке один
  const text = expr.slice(at.start, at.end), word = (c                    ) => c !== undefined && /[\w.]/.test(c), hits           = [];
  for (let i = raw.indexOf(text); text && i >= 0; i = raw.indexOf(text, i + 1)) if (!word(raw[i - 1]) && !word(raw[i + text.length])) hits.push(i);
  return hits.length === 1 ? { file, pos: lit.pos + hits[0], end: lit.pos + hits[0] + text.length } : whole;
}

// причина ошибки без выражения: «у Invoice нет поля «payd»»
export const reasonOf = (e     , expr        )         => String(e?.message ?? e).replace(`CEL «${expr}»: `, '');
// Ошибка выражения — та же, что у правила в нём отдельно. Зависящее от места использования (нет has(), нет переменной,
// связи недоступны) — ошибка использования, а не правила.
export const sameFault = (whole     , expr        , rule     , ruleExpr        )          => {
  const text = reasonOf(rule, ruleExpr);
  return !/has\(|неизвестная переменная|недоступны|переход по связи/.test(text) && reasonOf(whole, expr) === text;
};

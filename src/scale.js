// @scale(n): целое с фиксированной точкой — хранится целое, значение — оно × 10^-n (6000 при n = 2 — 60,00).
// Здесь — запись в сценариях (целое или «60,00») и вид для людей; Go, база, API и CEL работают с целым.

import { canonInt, inInt64, outOfInt64 } from './bigint.js';

// Запись значения поля с @scale в сценарии -> целое.
//   целое число — уже хранимое значение (6000);
//   запись с запятой или точкой — значение (60,00 · 60.5 · "1 200,50"): знаков после запятой — не больше n.
// Не подходит — { error } (текст для сообщения); не запись числа — как есть (сравнение покажет расхождение).
// big (@bigint) — целое во весь int64: разбор по цифрам (bigint, если не точно в number); без отметки — до 2^53
export function scaledValue(n        , v         , big = false)                                         {
  if (typeof v === 'bigint') return big ? { value: v } : { error: `«${v}» — слишком большое число` };
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return Number.isSafeInteger(v) ? { value: v } : { error: `«${v}» — слишком большое число` };
    return parseScaled(n, String(v), big);
  }
  if (typeof v !== 'string') return { value: v };
  return parseScaled(n, v, big);
}

function parseScaled(n        , s        , big = false)                                         {
  const t = s.replace(/[\s\u00a0\u202f]/g, '');
  const m = /^([+-]?)(\d+)[.,](\d+)$/.exec(t);
  if (!m) return /^[+-]?\d+$/.test(t)
    ? { error: `«${s}» — строка без запятой: пишите целым числом без кавычек (хранимое значение: ${t} — это ${formatScaled(n, BigInt(t))}) или с запятой (${t},${'0'.repeat(n)})` }
    : { value: s };
  if (m[3].length > n) return { error: `«${s}» — знаков после запятой больше ${n} (@scale(${n}))` };
  if (big) {
    const b = BigInt(m[1] + m[2] + m[3].padEnd(n, '0'));
    return inInt64(b) ? { value: canonInt(b) } : { error: `${outOfInt64(m[1] + m[2] + m[3].padEnd(n, '0'))} (@scale(${n}): хранимое значение)` };
  }
  const v = Number(m[2] + m[3].padEnd(n, '0'));
  if (!Number.isSafeInteger(v)) return { error: `«${s}» — слишком большое число` };
  return { value: m[1] === '-' ? -v : v };
}

// Целое с @scale(n) -> «60,00»: запятая, n знаков; разряды — узкий неразрывный пробел (U+202F) от пяти цифр (12 345,00).
export function formatScaled(n        , v                 )         {
  const neg = v < 0, digits = String(neg ? -v : v).padStart(n + 1, '0');
  const int = digits.slice(0, -n), frac = digits.slice(-n);
  const grouped = int.length > 4 ? int.replace(/\B(?=(\d{3})+$)/g, '\u202f') : int;
  return `${neg ? '-' : ''}${grouped},${frac}`;
}

// Значение для людей: запись сценария (целое или «60,00») -> «60,00»; не число — как есть.
export function scaledText(n        , v         )         {
  const r = scaledValue(n, v, true);
  return 'value' in r && (typeof r.value === 'bigint' || (typeof r.value === 'number' && Number.isInteger(r.value))) ? formatScaled(n, r.value                   ) : String(v);
}

// Тип для людей: «целое, 2 знака после запятой»
export const scaleNote = (n        ) => `${n} ${n === 1 ? 'знак' : n < 5 ? 'знака' : 'знаков'} после запятой`;

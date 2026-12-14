// Названия для людей из IR (@label в модели): общие для читаемого вида модели и сценариев.
// Без @label — имя из кода.

import { scaledText } from './scale.js';

export const labelOf = (ir     , key        , fallback = key.split('.').pop() )         => ir?.labels?.[key] ?? fallback;

// поле события называется как поле агрегата или параметр команды; <агрегат>Id — сам агрегат
export function eventFieldLabel(ir     , f        )         {
  const labels = ir.labels ?? {};
  for (const an of Object.keys(ir.aggregates)) if (labels[`${an}.${f}`]) return labels[`${an}.${f}`];
  for (const [an, a] of Object.entries     (ir.aggregates))
    for (const cn of Object.keys(a.commands)) if (labels[`${an}.${cn}.${f}`]) return labels[`${an}.${cn}.${f}`];
  const agg = f.endsWith('Id') && Object.keys(ir.aggregates).find(an => an.toLowerCase() + 'id' === f.toLowerCase());
  return agg ? labelOf(ir, agg, agg).toLowerCase() : f;
}

/** Значение для людей: enum — название значения, да/нет, число с @scale — с запятой, вложенные модели — с названиями полей. */
export function valueText(ir     , ty     , v         )         {
  if (v === null || v === undefined) return '—';
  if (ty?.type === 'enum' && typeof v === 'string') return labelOf(ir, `${ty.enum}.${v}`, v);
  if (typeof v === 'boolean') return v ? 'да' : 'нет';
  if (ty?.type === 'int' && ty.scale && (typeof v === 'number' || typeof v === 'string')) return scaledText(ty.scale, v);   // @scale: 6000 -> 60,00
  if (Array.isArray(v)) return v.length ? `[${v.map(x => valueText(ir, ty?.type === 'list' ? ty.of : undefined, x)).join('; ')}]` : '[]';
  if (typeof v === 'object') {
    const fields = ty?.type === 'model' ? ir.types[ty.model] ?? ir.aggregates[ty.model]?.fields : undefined;
    return `{ ${Object.entries(v       ).map(([k, x]) => `${ty?.type === 'model' ? labelOf(ir, `${ty.model}.${k}`, k) : k}: ${valueText(ir, fields?.[k], x)}`).join(', ')} }`;
  }
  return String(v);
}

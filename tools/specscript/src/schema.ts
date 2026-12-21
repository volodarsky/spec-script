// JSON Schema полей модели — общая для OpenAPI (emit-http) и AsyncAPI (emit-events).
// name(model) — имя схемы для вложенной структуры в components.schemas.

import { scaleNote } from './scale.ts';

export const ref = (n: string) => ({ $ref: `#/components/schemas/${n}` });

// В JSON Schema type и enum действуют одновременно. При nullable-типе
// перечисление тоже должно разрешать JSON null (включая ограничение @oneOf).
export const enumValues = (schema: { type: string | string[] }, values: unknown[]) =>
  Array.isArray(schema.type) && schema.type.includes('null') ? [...values, null] : values;

// @scale(n): целое с фиксированной точкой — x-scale: n и пояснение (клиент показывает значение / 10^n);
// @unit на типе поля — x-unit: имя единицы (то же целое, пояснение не меняется)
export const scaleSchema = (f: any) => ({
  ...(f?.scale ? {
    'x-scale': f.scale,
    description: `число с фиксированной точкой, ${scaleNote(f.scale)}: передаётся целым${f.big ? ' (десятичной строкой)' : ''} — значение × ${10 ** f.scale} (${10 ** f.scale * 60} — это ${(60).toFixed(f.scale).replace('.', ',')})`,
  } : {}),
  ...(f?.unit ? { 'x-unit': f.unit } : {}),
});

// целое с @bigint: десятичная строка во весь int64 (src/bigint.ts); диапазон проверяет сервер (specrt.ParseBigDecimal)
export const intSchema = (f: any) => (f?.big
  ? { type: 'string', pattern: '^(0|-?[1-9][0-9]*)$', format: 'int64-decimal', ...scaleSchema(f) }
  : { type: 'integer', format: 'int64', ...scaleSchema(f) });

export function schemaOf(f: any, name: (model: string) => string): any {
  const nul = (x: any) => (f.optional ? (x.$ref ? { oneOf: [x, { type: 'null' }] } : { ...x, type: [x.type, 'null'] }) : x);
  switch (f.type) {
    case 'string': return nul({ type: 'string' });
    case 'plainDate': return nul({ type: 'string', format: 'date' });
    case 'utcDateTime': return nul({ type: 'string', format: 'date-time' });
    case 'json': return nul({ type: 'object', additionalProperties: true });
    case 'int': return nul(intSchema(f));
    case 'boolean': return nul({ type: 'boolean' });
    case 'enum': {
      const schema = nul({ type: 'string' });
      return { ...schema, enum: enumValues(schema, f.values) };
    }
    case 'list': return { type: 'array', items: schemaOf({ ...f.of, optional: false }, name) };
    case 'model': return nul(ref(name(f.model)));
    default:
      if (String(f.type).startsWith('ref:')) return nul({ type: 'string', description: `ID: ${f.type.slice(4)}` });
      throw new Error(`JSON Schema: тип ${f.type}`);
  }
}

export const objectOf = (fields: Record<string, any>, required: string[], name: (model: string) => string) => ({
  type: 'object', additionalProperties: false, required,
  properties: Object.fromEntries(Object.entries(fields).map(([n, f]) => [n, schemaOf(f, name)])),
});

// структуры, на которые ссылаются поля (транзитивно)
export function modelsUsed(ir: any, fields: Record<string, any>, acc = new Set<string>()): Set<string> {
  for (const f of Object.values<any>(fields)) {
    const m = f.type === 'model' ? f.model : f.type === 'list' && f.of?.type === 'model' ? f.of.model : undefined;
    if (m && !acc.has(m)) { acc.add(m); modelsUsed(ir, ir.types[m], acc); }
  }
  return acc;
}

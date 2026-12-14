// Ключи ожиданий сценария (then) — поля модели. Опечатка с null иначе совпала бы с «поля нет»:
// check прошёл бы, а сгенерированный Go-тест — тоже. Одна проверка для check и gen (emit-go-tests).
// Вложенные модели и списки моделей — по их полям, с путём и индексом; json — произвольные ключи.
type Dict = Record<string, unknown>;
type Field = { type: string; model?: string; of?: { type: string; model?: string } };

function unknownKeys(ir: any, fields: Record<string, Field>, data: Dict, extra: Record<string, unknown>, prefix: string): string[] {
  return Object.entries(data).flatMap(([k, v]) => {
    const f = fields[k];
    if (!f) return Object.hasOwn(extra, k) ? [] : [`${prefix}${k}`];
    const model = f.type === 'model' ? f.model : f.type === 'list' && f.of?.type === 'model' ? f.of.model : undefined;
    const inner = model && ir.types?.[model];
    if (!inner || v === null || typeof v !== 'object') return [];
    return (Array.isArray(v) ? v : [v]).flatMap((x, i) => x && typeof x === 'object' && !Array.isArray(x)
      ? unknownKeys(ir, inner, x as Dict, {}, `${prefix}${k}${Array.isArray(v) ? `[${i}]` : ''}.`) : []);
  });
}

// Неизвестные ключи ожидания для записи агрегата: пути вида addr.ctiy, lines[1].prcie.
export function unknownExpectationKeys(ir: any, aggregate: string, data: Dict): string[] {
  const a = ir.aggregates[aggregate];
  return a ? unknownKeys(ir, a.fields, data, a.derived ?? {}, '') : [];
}

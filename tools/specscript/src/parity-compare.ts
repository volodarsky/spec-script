// Наблюдение шага команды в общем виде — для сравнения симулятора с Go (parity, explore --go).
import type { Dict, IR } from './lib.ts';
import { wireOf } from './bigint.ts';

// Симулятор хранит объекты модели, Go возвращает структуры с Version,
// вычисляемыми методами и nil вместо пустого обязательного списка.
export function stateOf(ir: IR, type: string, value: Dict | null | undefined, go: boolean) {
  if (!value) return null;
  const a = ir.aggregates[type];
  const data = go ? { ...value.fields, ...value.derived } : value;
  const out: Dict = {};
  for (const [k, f] of Object.entries(a.fields)) {
    if (data[k] != null) out[k] = data[k];
    else if (!f.optional && f.type === 'list') out[k] = [];
    else if (!f.optional && f.type === 'json') out[k] = {};
  }
  for (const k of Object.keys(a.derived ?? {})) if (data[k] != null) out[k] = data[k];
  return out;
}

export function comparable(ir: IR, step: Dict, go: boolean) {
  const state = (type: string, value: Dict) => stateOf(ir, type, value, go);
  const states: Dict = {};
  for (const [type, records] of Object.entries<Dict>(step.states))
    states[type] = Object.fromEntries(Object.entries(records).map(([id, value]) => [id, state(type, value)]));
  const created = step.created.map((x: Dict) => ({ type: x.type, state: state(x.type, x.state) }));
  // Данные события — по схеме: отсутствующее необязательное поле (undefined, null, опущено в JSON Go) — без ключа.
  // Внутри значений (json) null не трогаем: он значим.
  const events = (step.events ?? []).map((e: Dict) => {
    const schema = (ir as any).events?.[e.name] ?? {};
    const data = e.data && typeof e.data === 'object' ? Object.fromEntries(Object.entries<unknown>(e.data)
      .filter(([k, v]) => !(v == null && (schema[k]?.optional || v === undefined)))) : e.data;
    // данные события — в форме контракта: целое с @bigint у Go — строкой (тег ,string), у симулятора — числом
    return { ...e, data: go ? data : wireOf(schema, data, (ir as any).types) };
  });
  return { error: step.error ?? null, ensures: step.ensures ?? null, states, created, events, notified: step.notified,
    withdrawn: [...new Set(step.withdrawn)].sort(), stray: go ? step.stray ?? [] : [] };
}


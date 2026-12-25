// Наблюдение шага команды в общем виде — для сравнения симулятора с Go (parity, explore --go).
                                         
import { wireOf } from './bigint.js';
import { buildRel,              } from './rel.js';

// Списки членства без pos хранятся множеством: Postgres отдаёт их по id члена, а не в порядке записи (#4).
// Без порядка сравнивается только само поле записи: то, что модель вычислила из порядка (self.vetIds[0]),
// по-прежнему расходится — это настоящая разница хранения.
                                                    
export const unorderedLists = (ir    , profile         )            => profile.storage?.kind !== 'postgres' ? {}
  : Object.fromEntries(buildRel(ir, profile).tables.filter(t => t.members && !t.members.pos).map(t => [t.aggregate, new Set(Object.keys(t.members .fields))]));

// Симулятор хранит объекты модели, Go возвращает структуры с Version,
// вычисляемыми методами и nil вместо пустого обязательного списка.
export function stateOf(ir    , type        , value                         , go         , unordered            = {}) {
  if (!value) return null;
  const a = ir.aggregates[type];
  const data = go ? { ...value.fields, ...value.derived } : value;
  const out       = {};
  for (const [k, f] of Object.entries(a.fields)) {
    if (data[k] != null) out[k] = data[k];
    else if (!f.optional && f.type === 'list') out[k] = [];
    else if (!f.optional && f.type === 'json') out[k] = {};
  }
  for (const k of unordered[type] ?? []) if (Array.isArray(out[k])) out[k] = [...out[k]].sort();
  for (const k of Object.keys(a.derived ?? {})) if (data[k] != null) out[k] = data[k];
  return out;
}

export function comparable(ir    , step      , go         , unordered            = {}) {
  const state = (type        , value      ) => stateOf(ir, type, value, go, unordered);
  const states       = {};
  for (const [type, records] of Object.entries      (step.states))
    states[type] = Object.fromEntries(Object.entries(records).map(([id, value]) => [id, state(type, value)]));
  const created = step.created.map((x      ) => ({ type: x.type, state: state(x.type, x.state) }));
  // Данные события — по схеме: отсутствующее необязательное поле (undefined, null, опущено в JSON Go) — без ключа.
  // Внутри значений (json) null не трогаем: он значим.
  const events = (step.events ?? []).map((e      ) => {
    const schema = (ir       ).events?.[e.name] ?? {};
    const data = e.data && typeof e.data === 'object' ? Object.fromEntries(Object.entries         (e.data)
      .filter(([k, v]) => !(v == null && (schema[k]?.optional || v === undefined)))) : e.data;
    // данные события — в форме контракта: целое с @bigint у Go — строкой (тег ,string), у симулятора — числом
    return { ...e, data: go ? data : wireOf(schema, data, (ir       ).types) };
  });
  return { error: step.error ?? null, ensures: step.ensures ?? null, states, created, events, notified: step.notified,
    withdrawn: [...new Set(step.withdrawn)].sort(), stray: go ? step.stray ?? [] : [] };
}


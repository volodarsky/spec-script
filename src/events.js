import { createsOf } from './lib.js';
// Поля событий заполняются по имени — одно правило для проверок модели, симулятора и Go.
//   <агрегат>Id (invoiceId у Invoice) — ID агрегата;
//   иначе — одноимённое поле агрегата после команды, затем вычисляемое поле;
//   иначе — одноимённый параметр команды.
// Явное значение (@eventField) — важнее всех: только у события о самом агрегате (не о созданном).

                         
                                  
                  
                                   
                                     
                                    

const lowerFirst = (s        ) => s[0].toLowerCase() + s.slice(1);

export function eventSource(ir     , aggName        , cmd     , field        , own                    )                          {
  const a = ir.aggregates[aggName];
  const expr = own && cmd.eventSet?.[own.event]?.[field];
  if (expr !== undefined) return { kind: 'expr', expr };
  if (field === lowerFirst(aggName) + 'Id') return { kind: 'id' };
  if (a.fields[field]) return { kind: 'field', name: field };
  if (a.derived?.[field]) return { kind: 'derived', name: field };
  if (cmd.params?.[field]) return { kind: 'input', name: field };
  return undefined;
}

// События ветки: о самом агрегате (emits) и о созданном (creates.emits).
export function branchEmissions(aggName        , b     )                                                       {
  return [
    ...(b.emits ?? []).map((e        ) => ({ event: e, about: aggName, created: false })),
    ...createsOf(b).flatMap(cr => (cr.emits ?? []).map((e        ) => ({ event: e, about: cr.aggregate, created: true }))),
  ];
}

// Параметры, которые уходят в событие (по имени; @eventField виден и так — это CEL). Модель их использует, эффекта агента
// у них нет (#19). Имя совпало с полем агрегата — в событие идёт поле, а параметр по-прежнему записывает impl/.
export function markEventParams(ir     )       {
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const c of Object.values     (a.commands)) {
    const used = new Set        ();
    for (const b of c.branches ?? []) for (const { event, about, created } of branchEmissions(an, b)) {
      if (!ir.aggregates[about]) continue;   // ошибка модели — о ней скажет проверка creates
      for (const f of Object.keys(ir.events?.[event] ?? {})) {
        const src = eventSource(ir, about, c, f, created ? undefined : { event });
        if (src?.kind === 'input') used.add(src.name);
      }
    }
    if (used.size) c.eventParams = [...used]; else delete c.eventParams;
  }
}

// Поля событий команды — одна структура для explain (текст и JSON) и читаемого вида модели.
// По веткам и событиям в них: откуда значение поля и когда оно вычисляется. expr — @eventField (по состоянию
// до команды, место — location); остальное — автоматически: id, поле или @derived записи после команды
// (о созданном — созданной записи), параметр команды (input).
                                
                                                                                
                                                                                       
                                                                                          
  
export function eventFieldSources(ir     , aggName        , cmdName        )                     {
  const cmd = ir.aggregates[aggName].commands[cmdName];
  const points = ir.commandSources?.[`${aggName}.${cmdName}`]?.eventFields ?? {};
  const out                     = [];
  (cmd.branches ?? []).forEach((b     , branch        ) => {
    for (const { event, about, created } of branchEmissions(aggName, b))
      for (const field of Object.keys(ir.events?.[event] ?? {})) {
        const src = eventSource(ir, about, cmd, field, created ? undefined : { event });
        if (!src) continue;
        const location = src.kind === 'expr' ? points[`${event}.${field}`] : undefined;
        out.push({ branch, event, field, about, created, source: src.kind, automatic: src.kind !== 'expr',
          phase: src.kind === 'expr' ? 'before' : src.kind === 'input' ? 'input' : 'after',
          ...(src.kind === 'expr' ? { expr: src.expr } : {}), ...('name' in src ? { name: src.name } : {}),
          ...(location ? { location } : {}) });
      }
  });
  return out;
}

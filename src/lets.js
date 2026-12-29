// Значения команды (@let) — одна структура для explain (текст и JSON) и раздела «Расчёт» в out/model.md.
// expr — как в IR (имена @let и @rule раскрыты: так считают симулятор, Go и SQL); written — как написано в модели.
                                                   

                                                                                                                

export function commandLets(ir     , agg        , cmd        )               {
  const c = ir.aggregates?.[agg]?.commands?.[cmd];
  const points = ir.commandSources?.[`${agg}.${cmd}`]?.lets ?? {};
  return Object.entries     (c?.lets ?? {}).map(([name, l]) => {
    const location = points[name];
    return { name, label: l.label, expr: l.expr, written: l.src ?? l.expr, ...(location ? { location } : {}) };
  });
}

// якорь значения в out/model.md
export const letAnchor = (agg        , cmd        , name        ) => `let-${agg}-${cmd}-${name}`.toLowerCase();

// Постусловия команды (@ensures) — для explain (текст и JSON) и раздела «Гарантирует» в out/model.md.
// expr — как в IR (имена @let и @rule раскрыты); как написано — по letSrc/exprSrc в cel-text.
                                                                                  
export function commandEnsures(ir     , agg        , cmd        )                   {
  const points = ir.commandSources?.[`${agg}.${cmd}`]?.ensures ?? {};
  return (ir.aggregates?.[agg]?.commands?.[cmd]?.ensures ?? []).map((e     ) => ({ id: e.id, expr: e.expr, ...(points[e.id] ? { location: points[e.id] } : {}) }));
}

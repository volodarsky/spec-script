// Значения команды (@let) — одна структура для explain (текст и JSON) и раздела «Расчёт» в out/model.md.
// expr — как в IR (имена @let и @rule раскрыты: так считают симулятор, Go и SQL); written — как написано в модели.
import type { SourcePoint } from './command-ir.ts';

export type CommandLet = { name: string; label: string; expr: string; written: string; location?: SourcePoint };

export function commandLets(ir: any, agg: string, cmd: string): CommandLet[] {
  const c = ir.aggregates?.[agg]?.commands?.[cmd];
  const points = ir.commandSources?.[`${agg}.${cmd}`]?.lets ?? {};
  return Object.entries<any>(c?.lets ?? {}).map(([name, l]) => {
    const location = points[name];
    return { name, label: l.label, expr: l.expr, written: l.src ?? l.expr, ...(location ? { location } : {}) };
  });
}

// якорь значения в out/model.md
export const letAnchor = (agg: string, cmd: string, name: string) => `let-${agg}-${cmd}-${name}`.toLowerCase();

// Постусловия команды (@ensures) — для explain (текст и JSON) и раздела «Гарантирует» в out/model.md.
// expr — как в IR (имена @let и @rule раскрыты); как написано — по letSrc/exprSrc в cel-text.
export type CommandEnsures = { id: string; expr: string; location?: SourcePoint };
export function commandEnsures(ir: any, agg: string, cmd: string): CommandEnsures[] {
  const points = ir.commandSources?.[`${agg}.${cmd}`]?.ensures ?? {};
  return (ir.aggregates?.[agg]?.commands?.[cmd]?.ensures ?? []).map((e: any) => ({ id: e.id, expr: e.expr, ...(points[e.id] ? { location: points[e.id] } : {}) }));
}

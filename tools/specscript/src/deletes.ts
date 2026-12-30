// Удаление записей (@delete): чьи записи удаляются, кто на них ссылается и какие команды удаляют. Одно правило для проверок
// модели, симулятора, генератора Go и схемы базы.
import type { Dict } from './lib.ts';
import { pascal } from './cel-go.ts';

type Ir = { aggregates: Record<string, any>; types?: Record<string, any> };

/** Команды с @delete: "Агрегат.Команда". */
export const deleteCommands = (ir: Ir): { aggregate: string; command: string; mode: 'soft' | 'hard'; inUse?: string }[] =>
  Object.entries(ir.aggregates).flatMap(([aggregate, a]) => Object.entries<any>(a.commands ?? {})
    .flatMap(([command, c]) => (c.delete ? [{ aggregate, command, mode: c.delete.mode, ...(c.delete.inUse ? { inUse: c.delete.inUse as string } : {}) }] : [])));

/** Агрегаты, записи которых удаляет хоть одна команда. */
export const deletable = (ir: Ir): Set<string> => new Set(deleteCommands(ir).map(d => d.aggregate));

/** Из них — те, чьи строки стираются из базы (@delete("hard")): способ удаления у агрегата один. */
export const erasable = (ir: Ir): Set<string> => new Set(deleteCommands(ir).filter(d => d.mode === 'hard').map(d => d.aggregate));

/** Из стираемых — те, чей id задаёт модель (хоть в одной фабрике или creates): стёртый id можно занять снова, и старый запрос назовёт уже другую запись. */
export function reusable(ir: Ir): Set<string> {
  const named = new Set<string>();
  for (const [aggregate, a] of Object.entries(ir.aggregates)) for (const c of Object.values<any>(a.commands ?? {})) {
    if (c.factory?.id) named.add(aggregate);
    for (const b of c.branches ?? []) for (const cr of b.creates ?? []) if (cr.id) named.add(cr.aggregate);
  }
  return new Set([...erasable(ir)].filter(a => named.has(a)));
}

/** Шаг пути к ссылке: поле; many — список; optional — значения может не быть. Последний шаг — сама ссылка. */
export type RefStep = { field: string; many?: true; optional?: true };
export type RefPath = { target: string; steps: RefStep[] };
export const refText = (p: RefPath) => p.steps.map(s => s.field).join('.');

/** Все ссылки записи (@ref, @refs) — поля и поля вложенных структур, в том числе в списках. */
export function refPaths(ir: Ir, aggregate: string, targets?: ReadonlySet<string>): RefPath[] {
  const out: RefPath[] = [];
  const walk = (fields: Record<string, any>, at: RefStep[], seen: string[]) => {
    for (const [field, f] of Object.entries<any>(fields ?? {})) {
      const many = f.type === 'list', el = many ? f.of : f;
      const steps = [...at, { field, ...(many ? { many: true as const } : {}), ...(f.optional ? { optional: true as const } : {}) }];
      const target = typeof el?.type === 'string' && el.type.startsWith('ref:') ? el.type.slice(4) : el?.refTo;   // refTo — у поля вложенной структуры
      if (target) { if (!targets || targets.has(target)) out.push({ target, steps }); }
      else if (el?.type === 'model' && !seen.includes(el.model)) walk(ir.types?.[el.model] ?? {}, steps, [...seen, el.model]);
    }
  };
  walk(ir.aggregates[aggregate].fields, [], []);
  return out;
}

/** Кто ссылается на записи агрегата: поле и чьё оно. */
export const refsTo = (ir: Ir, target: string): { aggregate: string; path: RefPath }[] =>
  Object.keys(ir.aggregates).flatMap(aggregate => refPaths(ir, aggregate, new Set([target])).map(path => ({ aggregate, path })));

/** Значения ссылки в записи: id, без пустых. */
export function refIds(state: Dict, p: RefPath): string[] {
  let at: unknown[] = [state];
  for (const s of p.steps) at = at.flatMap(x => { const v = (x as Dict | undefined)?.[s.field]; return v == null ? [] : Array.isArray(v) ? v : [v]; });
  return at.filter(v => v != null && v !== '').map(String);
}

/** Go: собрать ссылки записи v на удаляемые агрегаты в out — []Ref{Aggregate, ID}, без пустых. */
export function goRefs(paths: RefPath[], v: string, ref: string): string {
  const step = (at: string, steps: RefStep[], target: string, ind: string, depth: number): string => {
    const [s, ...rest] = steps, x = `${at}.${pascal(s.field)}`;
    const leaf = (e: string, i: string) => `${i}if ${e} != "" {\n${i}\tout = append(out, ${ref}{Aggregate: ${JSON.stringify(target)}, ID: ${e}})\n${i}}\n`;
    const go = (e: string, i: string, d: number) => (rest.length ? step(e, rest, target, i, d) : leaf(e, i));
    if (s.many) { const e = `e${depth || ''}`; return `${ind}for _, ${e} := range ${x} {\n${go(e, ind + '\t', depth + 1)}${ind}}\n`; }
    if (s.optional) return `${ind}if ${x} != nil {\n${go(rest.length ? x : `*${x}`, ind + '\t', depth)}${ind}}\n`;
    return go(x, ind, depth);
  };
  return paths.map(p => step(v, p.steps, p.target, '\t', 0)).join('');
}

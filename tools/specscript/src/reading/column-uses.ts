// Кто использует колонку: команды, которые её записывают и читают, запросы и чтение по id, правила модели. Источник —
// индекс specscript impact по полю модели; служебные колонки (ключ, версия, порядок) поля не имеют.
import type { IR } from '../lib.ts';
import type { Rel } from '../rel.ts';
import { affectedBy, graph } from '../impact.ts';
import { fieldColumns } from '../impact-effects.ts';

export type ColumnUse = { fields: string[]; writes: string[]; reads: string[]; queries: string[]; rules: string[] };
export function columnUses(ir: IR, rel: Rel): Map<string, ColumnUse> {
  const out = new Map<string, ColumnUse>();
  const edges = graph(ir);
  const add = (list: string[], x: string) => { if (!list.includes(x)) list.push(x); };
  for (const [field, columns] of fieldColumns(rel)) {
    const found = affectedBy(ir, edges, [[field]]).list;
    for (const c of columns) {
      const use = out.get(c) ?? { fields: [], writes: [], reads: [], queries: [], rules: [] };
      out.set(c, use);
      add(use.fields, field);
      for (const a of found) {
        if (a.kind === 'command') { if (a.via.includes('writes')) add(use.writes, a.target); if (a.via.includes('reads')) add(use.reads, a.target); }
        else if (a.kind === 'view' || a.kind === 'read') add(use.queries, a.target);
        else if (['invariant', 'check', 'derived', 'rule'].includes(a.kind)) add(use.rules, a.target);
      }
    }
  }
  return out;
}

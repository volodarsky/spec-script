// Кто использует колонку: команды, которые её записывают и читают, запросы и чтение по id, правила модели. Источник —
// индекс specscript impact по полю модели; служебные колонки (ключ, версия, порядок) поля не имеют.
                                    
                                     
import { affectedBy, graph } from '../impact.js';
import { fieldColumns } from '../impact-effects.js';

                                                                                                                    
export function columnUses(ir    , rel     )                         {
  const out = new Map                   ();
  const edges = graph(ir);
  const add = (list          , x        ) => { if (!list.includes(x)) list.push(x); };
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

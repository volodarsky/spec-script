// diff: то в базе данных, чего не видно по колонкам, — индексы, CHECK и SQL-дополнения проекта (storage/*.sql);
// предложения переименований; выпущенные файлы (DDL, OpenAPI, AsyncAPI) обеих версий.
// Модели сравниваются одним — текущим — генератором: видно, что изменила модель. Файлы записаны генераторами своих
// версий: видно, что получат база данных и потребители, в том числе из-за обновления инструментов.
import { sqlFileDiff } from './evolve.js';
import { flat } from './schema-objects.js';
                                                                    

// ---------- SQL-дополнения проекта ----------
                                              
                                                                                                                                                     
export function sqlFilesDiff(before          , after          )              {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().flatMap((file)              => {
    const a = before[file] ?? '', b = after[file] ?? '';
    if (a.trim() === b.trim()) return [];
    const d = sqlFileDiff(a, b), kind = before[file] === undefined ? 'added'          : after[file] === undefined ? 'removed'          : 'changed'         ;
    if (kind === 'changed' && !d.fallback && !d.reordered && !d.stmts.length && !d.removed.length) return [];   // изменилось только оформление
    return [{ kind, file, added: d.stmts.map(flat), removed: d.removed.map(flat), ...(d.reordered ? { reordered: true          } : {}), ...(d.fallback ? { note: d.fallback } : {}) }];
  });
}

// ---------- переименования ----------
// Удалённое и добавленное с одинаковым определением — возможно, переименование. Решает человек: rename в next.yaml
                                                                                                                                   
                                          // «таблица» или «таблица.колонка» -> ключ решения: Агрегат или Агрегат.поле
export function renames(tables               , was      , now      , decided                         = {})           {
  const out           = [];
  const pair = (gone                                 , come                                 , key                                            , table                       ) => {
    for (const g of gone) for (const c of come) if (g.def === c.def) {
      const from = key(g.name, was), next = key(c.name, now);
      // переехало в другую запись или вложенность — не переименование
      if (!from || !next || from.split('.').slice(0, -1).join('.') !== next.split('.').slice(0, -1).join('.')) continue;
      const to = next.split('.').pop() ;
      const single = gone.filter(x => x.def === g.def).length === 1 && come.filter(x => x.def === g.def).length === 1;
      out.push({ from, to, table: table(c.name), before: g.name, after: c.name, single, ...(decided[from] === to ? { confirmed: true          } : {}) });
    }
  };
  const columns = (t             , kind                     ) => t.fields.filter(f => f.kind === kind && !/^(PRIMARY KEY$|UNIQUE |INDEX |CHECK )/.test(f.field))
    .map(f => ({ name: f.field, def: (kind === 'added' ? f.after : f.before)  }));
  for (const t of tables) if (t.kind === 'changed') pair(columns(t, 'removed'), columns(t, 'added'), (n, k) => k.get(`${t.table}.${n}`), () => t.table);
  const whole = (kind                     ) => tables.filter(t => t.kind === kind)
    .map(t => ({ name: t.table, def: columns(t, kind).map(c => `${c.name} ${c.def}`).sort().join('\n') }));
  pair(whole('removed'), whole('added'), (n, k) => k.get(n), n => n);
  return out;
}

// ---------- выпущенные файлы ----------
// changes — чем отличаются сами файлы; toolsOnly — из них нет в сравнении моделей (другой генератор или файл базы
// построен не из её модели); notReleased — модель изменилась, а файлы этого не показывают (например, не выполнен gen)
                                                                                                                                           
export function artifact(file        , before                    , after                    , model                      , compare                                    )           {
  if (before === undefined) return { file, skipped: `в ревизии базы нет файла${after === undefined ? ', в рабочей копии тоже' : ' — он не хранился в Git или появился позже'}` };
  if (after === undefined) return { file, skipped: 'в рабочей копии нет файла — выполните specscript gen' };
  let changes          ;
  try { changes = before === after ? [] : compare(before, after); }
  catch (e) { return { file, skipped: `файл не разобран: ${String((e         ).message ?? e).split('\n')[0]}` }; }
  if (!model) return { file, changes, toolsOnly: [], notReleased: [] };
  return { file, changes, toolsOnly: changes.filter(x => !model.includes(x)), notReleased: model.filter(x => !changes.includes(x)) };
}
export const tableLines = (tables               ) => tables.flatMap(t => t.fields.map((f             ) => `${t.table}: ${f.field}: ${f.before ?? '—'} → ${f.after ?? '—'}`));

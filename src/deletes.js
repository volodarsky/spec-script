// Удаление записей (@delete): чьи записи удаляются, кто на них ссылается и какие команды удаляют. Одно правило для проверок
// модели, симулятора, генератора Go и схемы базы.
                                     
import { pascal } from './cel-go.js';

                                                                           

/** Команды с @delete: "Агрегат.Команда". */
export const deleteCommands = (ir    )                                                                                  =>
  Object.entries(ir.aggregates).flatMap(([aggregate, a]) => Object.entries     (a.commands ?? {})
    .flatMap(([command, c]) => (c.delete ? [{ aggregate, command, mode: c.delete.mode, ...(c.delete.inUse ? { inUse: c.delete.inUse           } : {}) }] : [])));

/** Агрегаты, записи которых удаляет хоть одна команда. */
export const deletable = (ir    )              => new Set(deleteCommands(ir).map(d => d.aggregate));

/** Из них — те, чьи строки стираются из базы (@delete("hard")): способ удаления у агрегата один. */
export const erasable = (ir    )              => new Set(deleteCommands(ir).filter(d => d.mode === 'hard').map(d => d.aggregate));

/** Из стираемых — те, чей id задаёт модель (хоть в одной фабрике или creates): стёртый id можно занять снова, и старый запрос назовёт уже другую запись. */
export function reusable(ir    )              {
  const named = new Set        ();
  for (const [aggregate, a] of Object.entries(ir.aggregates)) for (const c of Object.values     (a.commands ?? {})) {
    if (c.factory?.id) named.add(aggregate);
    for (const b of c.branches ?? []) for (const cr of b.creates ?? []) if (cr.id) named.add(cr.aggregate);
  }
  return new Set([...erasable(ir)].filter(a => named.has(a)));
}

/** Шаг пути к ссылке: поле; many — список; optional — значения может не быть. Последний шаг — сама ссылка. */
                                                                      
                                                           
export const refText = (p         ) => p.steps.map(s => s.field).join('.');

/** Все ссылки записи (@ref, @refs) — поля и поля вложенных структур, в том числе в списках. */
export function refPaths(ir    , aggregate        , targets                      )            {
  const out            = [];
  const walk = (fields                     , at           , seen          ) => {
    for (const [field, f] of Object.entries     (fields ?? {})) {
      const many = f.type === 'list', el = many ? f.of : f;
      const steps = [...at, { field, ...(many ? { many: true          } : {}), ...(f.optional ? { optional: true          } : {}) }];
      const target = typeof el?.type === 'string' && el.type.startsWith('ref:') ? el.type.slice(4) : el?.refTo;   // refTo — у поля вложенной структуры
      if (target) { if (!targets || targets.has(target)) out.push({ target, steps }); }
      else if (el?.type === 'model' && !seen.includes(el.model)) walk(ir.types?.[el.model] ?? {}, steps, [...seen, el.model]);
    }
  };
  walk(ir.aggregates[aggregate].fields, [], []);
  return out;
}

/** Кто ссылается на записи агрегата: поле и чьё оно. */
export const refsTo = (ir    , target        )                                         =>
  Object.keys(ir.aggregates).flatMap(aggregate => refPaths(ir, aggregate, new Set([target])).map(path => ({ aggregate, path })));

/** Значения ссылки в записи: id, без пустых. */
export function refIds(state      , p         )           {
  let at            = [state];
  for (const s of p.steps) at = at.flatMap(x => { const v = (x                    )?.[s.field]; return v == null ? [] : Array.isArray(v) ? v : [v]; });
  return at.filter(v => v != null && v !== '').map(String);
}

/** Go: собрать ссылки записи v на удаляемые агрегаты в out — []Ref{Aggregate, ID}, без пустых. */
export function goRefs(paths           , v        , ref        )         {
  const step = (at        , steps           , target        , ind        , depth        )         => {
    const [s, ...rest] = steps, x = `${at}.${pascal(s.field)}`;
    const leaf = (e        , i        ) => `${i}if ${e} != "" {\n${i}\tout = append(out, ${ref}{Aggregate: ${JSON.stringify(target)}, ID: ${e}})\n${i}}\n`;
    const go = (e        , i        , d        ) => (rest.length ? step(e, rest, target, i, d) : leaf(e, i));
    if (s.many) { const e = `e${depth || ''}`; return `${ind}for _, ${e} := range ${x} {\n${go(e, ind + '\t', depth + 1)}${ind}}\n`; }
    if (s.optional) return `${ind}if ${x} != nil {\n${go(rest.length ? x : `*${x}`, ind + '\t', depth)}${ind}}\n`;
    return go(x, ind, depth);
  };
  return paths.map(p => step(v, p.steps, p.target, '\t', 0)).join('');
}

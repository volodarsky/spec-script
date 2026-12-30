// Повтор запроса по ключу клиента (profile: api.idempotency): какие команды принимают заголовок Idempotency-Key.
// Ключ и отпечаток данных хранит журнал действий (journal: true) — второго механизма нет. Правило ключа — specrt.Idempotent.
                                   
import { httpEnabled, httpRoutes } from './http.js';

/** «Агрегат.Команда» с ключом. Команды с файлом сюда не входят: свой ключ у них есть всегда (filert). */
export function idempotentCommands(ir    , profile     )              {
  const v = profile.api?.idempotency;
  if (v === undefined || v === false) return new Set();
  const bad = (text        )        => { throw new Error(`profile.yaml: api.idempotency — ${text}`); };
  if (v !== true && !(Array.isArray(v) && v.length && v.every(x => typeof x === 'string'))) bad('true (все команды) или список «Агрегат.Команда»');
  if (!httpEnabled(profile)) bad('нужен api.kind: http');
  if (profile.journal !== true) bad('нужен журнал действий (journal: true): ключ и итог команды хранит он');
  const routes = httpRoutes(ir), names = (xs                                ) => xs.map(r => `${r.agg}.${r.cmd}`), all = names(routes.commands);
  if (v === true) return new Set(all);
  for (const n of v            ) {
    if (all.includes(n)) continue;
    bad(names(routes.files).includes(n) ? `${n} — команда с файлом: ключ у неё есть всегда`
      : names(routes.impl).includes(n) ? `${n} — маршрут делает проект (@httpImpl): вызовите в обработчике specrt.Idempotent`
      : `${n} — нет такой команды с маршрутом`);
  }
  if (new Set(v).size !== v.length) bad('команда названа дважды');
  return new Set(v            );
}

// События по агрегатам (AsyncAPI — emit-events) и контракт событий без брокера — для снимка миграций (evolve): событие
// и тогда читает другая версия сервиса — из outbox.
                                   
import { branchesOf } from './lib.js';
import { branchEmissions } from './events.js';
import { modelsUsed, objectOf } from './schema.js';
import { snake,              } from './rel.js';

// агрегат -> события о нём (по всем веткам команд, в порядке модели)
export function eventsByAggregate(ir    )                           {
  const about                           = {};
  for (const [aName, a] of Object.entries     (ir.aggregates))
    for (const c of Object.values     (a.commands))
      for (const b of branchesOf(c))
        for (const { event, about: agg } of branchEmissions(aName, b)) {
          const list = (about[agg] ??= []);
          if (!list.includes(event)) list.push(event);
        }
  return about;
}

// Схемы данных событий и вложенных структур. required — без необязательных: у них нет значения и в старом событии.
function eventSchemas(ir    )                      {
  const schemas                      = {}, types = new Set        (), models = ir.types                       ;
  for (const [e, fields] of Object.entries     (ir.events)) {
    schemas[e] = objectOf(fields, Object.keys(fields).filter(k => !fields[k].optional), m => m);
    modelsUsed(ir, fields, types);
  }
  for (const m of [...types].sort()) schemas[m] = objectOf(models[m], Object.keys(models[m]).filter(k => !models[m][k].optional), x => x);
  return schemas;
}

// Контракт без брокера: темы нет, получатель — обработчики этого же сервиса. Есть Kafka или событий нет — undefined.
export function localEvents(ir    , profile         ) {
  if (profile.events?.broker === 'kafka' || !Object.keys(ir.events ?? {}).length) return;
  const about = eventsByAggregate(ir);
  return { delivery: 'outbox', channels: Object.fromEntries(Object.keys(ir.aggregates).filter(a => about[a]).map(a => [snake(a), { messages: Object.fromEntries(about[a].map(e => [e, {}])) }])),
    components: { schemas: eventSchemas(ir) } };
}

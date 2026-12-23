// События по агрегатам (AsyncAPI — emit-events) и контракт событий без брокера — для снимка миграций (evolve): событие
// и тогда читает другая версия сервиса — из outbox.
import type { IR } from './lib.ts';
import { branchesOf } from './lib.ts';
import { branchEmissions } from './events.ts';
import { modelsUsed, objectOf } from './schema.ts';
import { snake, type Profile } from './rel.ts';

// агрегат -> события о нём (по всем веткам команд, в порядке модели)
export function eventsByAggregate(ir: IR): Record<string, string[]> {
  const about: Record<string, string[]> = {};
  for (const [aName, a] of Object.entries<any>(ir.aggregates))
    for (const c of Object.values<any>(a.commands))
      for (const b of branchesOf(c))
        for (const { event, about: agg } of branchEmissions(aName, b)) {
          const list = (about[agg] ??= []);
          if (!list.includes(event)) list.push(event);
        }
  return about;
}

// Схемы данных событий и вложенных структур. required — без необязательных: у них нет значения и в старом событии.
function eventSchemas(ir: IR): Record<string, any> {
  const schemas: Record<string, any> = {}, types = new Set<string>(), models = ir.types as Record<string, any>;
  for (const [e, fields] of Object.entries<any>(ir.events)) {
    schemas[e] = objectOf(fields, Object.keys(fields).filter(k => !fields[k].optional), m => m);
    modelsUsed(ir, fields, types);
  }
  for (const m of [...types].sort()) schemas[m] = objectOf(models[m], Object.keys(models[m]).filter(k => !models[m][k].optional), x => x);
  return schemas;
}

// Контракт без брокера: темы нет, получатель — обработчики этого же сервиса. Есть Kafka или событий нет — undefined.
export function localEvents(ir: IR, profile: Profile) {
  if (profile.events?.broker === 'kafka' || !Object.keys(ir.events ?? {}).length) return;
  const about = eventsByAggregate(ir);
  return { delivery: 'outbox', channels: Object.fromEntries(Object.keys(ir.aggregates).filter(a => about[a]).map(a => [snake(a), { messages: Object.fromEntries(about[a].map(e => [e, {}])) }])),
    components: { schemas: eventSchemas(ir) } };
}

// Путь события между сервисами по наблюдениям прогона (e2e --services). Каждая связь — со своим источником:
//   запрос → транзакция       запись журнала этой команды и этого участника, появившаяся за время запроса; их ровно одна
//   транзакция → событие      строка outbox той же транзакции базы
//   событие → сообщение       номер строки outbox и отправитель в самом сообщении
//   сообщение → команда       ключ запроса в журнале получателя: приём, отправитель, номер
//   команда → её события      снова одна транзакция базы
// Совпавшие id записей связью не считаются.
import { createHash } from 'node:crypto';
import { eventRoutes,               } from './event-routes.js';
                                                  

                                                                                                                            
                                                                                                                                                    
/** Версии сервиса: from — с какой записи журнала наблюдений работает эта. */
                                                                                
                                                                                                                
                                                                
                                                                                                                                                                             
                                                                     
                                            
                                                                                                                                                                                     
                                                                                

// как url.QueryEscape в Go
const escape = (s        ) => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replaceAll('%20', '+');
/** Ключ сообщения в журнале получателя: тот же, что ставит kafkart (messageKey). */
export function messageKey(consumer        , source        , id        )         {
  const key = `${escape(source)}:${escape(id)}`;
  return key.length > 1000 ? `kafka-v2:${consumer}:event-sha256:${createHash('sha256').update(key).digest('hex')}` : `kafka-v2:${consumer}:event:${key}`;
}
export const epochAt = (xs         , n        ) => xs.findLast(e => n >= e.from) ;
export const journalOf = (rows          ) => rows.filter(r => r.table === 'journal' && r.op === 'INSERT');

const forecasts = new WeakMap                                                             ();
/** Что об этой доставке говорят контракты (specscript routes). */
export function forecast(from         , event        , to         , consumer        )           {
  const known = forecasts.get(from.contract) ?? new WeakMap(); forecasts.set(from.contract, known);
  const routes = known.get(to.contract) ?? eventRoutes([from.contract, to.contract]); known.set(to.contract, routes);
  return routes.routes.find(r => r.from.service === from.contract.service && r.from.event === event && r.to.service === to.contract.service && r.to.consumer === consumer)?.status ?? 'absent';
}

/** События одной транзакции сервиса и всё, что из них вышло. */
export function eventsOf(x          , service        , tx        , seen = new Set        ())              {
  return x.logs[service].filter(r => r.table === 'outbox' && r.op === 'INSERT' && r.tx === tx).flatMap((r)              => {
    const id = String(r.row.id), at = `${service}/${id}`;
    if (seen.has(at)) return [];
    seen.add(at);
    const { project, version } = epochAt(x.epochs[service], r.n), event = String(r.row.name), aggregate = String(r.row.aggregate);
    const topic = project.messages.find(m => m.aggregate === aggregate && m.event === event)?.topic ?? '';
    const copies = x.messages.filter(m => m.topic === topic && m.id === id && m.source === project.source), m = copies[0];
    const head = { service, version, event, aggregate, aggregateId: String(r.row.aggregate_id), outbox: id, topic, copies: copies.length };
    if (!m) return [{ ...head, stage: 'outbox'         , deliveries: [] }];
    return [{ ...head, stage: 'broker'         , partition: m.partition, offset: m.offset, deliveries: Object.keys(x.epochs).flatMap(s => deliveriesOf(x, s, project, event, m, copies, seen)) }];
  });
}
function deliveriesOf(x          , service        , from         , event        , m         , copies           , seen             )             {
  const epochs = x.epochs[service], current = epochs.at(-1) , names = [...new Set(epochs.flatMap(e => e.project.consumers.map(c => c.name)))];
  return names.flatMap((name)             => {
    const rows = journalOf(x.logs[service]).filter(r => r.row.request_key === messageKey(name, m.source, m.id)), done = rows.filter(r => r.row.outcome === 'ok'), last = done[0] ?? rows.filter(r => !String(r.row.outcome).startsWith('ok')).at(-1);
    const epoch = last ? epochAt(epochs, last.n) : current, c = epoch.project.consumers.find(y => y.name === name);
    if (!c || c.topic !== m.topic || c.type !== undefined && c.type !== m.type) return [];
    const parked = x.messages.find(y => y.topic === c.errors && copies.some(o => y.from === `${o.topic}/${o.partition}/${o.offset}`));
    const head = { service, consumer: name, command: `${c.aggregate}.${c.command}`, version: epoch.version, runs: done.length, forecast: forecast(from, event, epoch.project, name) };
    if (done.length) return [{ ...head, stage: 'done', journal: String(done[0].row.id), events: done.flatMap(r => eventsOf(x, service, r.tx, seen)) }];
    const error = last ? String(last.row.outcome) : parked?.error;
    return [error === undefined ? { ...head, stage: 'broker', events: [] } : { ...head, stage: 'refused', error, ...(last ? { journal: String(last.row.id) } : {}), events: [] }];
  });
}

export const walk = (xs             )                                              => xs.flatMap(event => [{ event }, ...event.deliveries.flatMap(delivery => [{ event, delivery }, ...walk(delivery.events)])]);
/** Ждать больше нечего: каждая доставка закончилась или её получатель остановлен. */
export const settled = (xs             , off             ) => walk(xs).every(({ event, delivery }) => delivery ? delivery.stage !== 'broker' || off.has(delivery.service) : event.stage === 'broker' || off.has(event.service));
/** Последняя подтверждённая стадия словами. */
export function stageText({ event: e, delivery: d }                                           )         {
  const place = e.stage === 'broker' ? `тема ${e.topic}, раздел ${e.partition}, смещение ${e.offset}` : '';
  if (!d) return e.stage === 'outbox' ? `outbox ${e.service} (номер ${e.outbox}): в теме ${e.topic} сообщения нет` : `брокер (${place})`;
  return d.stage === 'done' ? `команда выполнена, журнал ${d.service} № ${d.journal}` : d.stage === 'refused' ? `отказ ${d.error}` : `брокер (${place}): ${d.service} его не обработал`;
}
export const pathName = ({ event: e, delivery: d }                                           ) => `${e.service}: ${e.event}${d ? ` → ${d.service}: ${d.command}` : ''}`;

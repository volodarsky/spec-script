// Путь события между сервисами по наблюдениям прогона (e2e --services). Каждая связь — со своим источником:
//   запрос → транзакция       запись журнала этой команды и этого участника, появившаяся за время запроса; их ровно одна
//   транзакция → событие      строка outbox той же транзакции базы
//   событие → сообщение       номер строки outbox и отправитель в самом сообщении
//   сообщение → команда       ключ запроса в журнале получателя: приём, отправитель, номер
//   команда → её события      снова одна транзакция базы
// Совпавшие id записей связью не считаются.
import { createHash } from 'node:crypto';
import { eventRoutes, type Prepared } from './event-routes.ts';
import type { Project } from './services-file.ts';

export type LogRow = { n: number; tx: string; table: string; op: 'INSERT' | 'UPDATE' | 'DELETE'; row: Record<string, any> };
export type Message = { topic: string; partition: number; offset: number; id: string; type: string; source: string; error?: string; from?: string };
/** Версии сервиса: from — с какой записи журнала наблюдений работает эта. */
export type Epoch = { from: number; project: Project; version: 'now' | 'next' };
export type Observed = { logs: Record<string, LogRow[]>; messages: Message[]; epochs: Record<string, Epoch[]> };
export type Forecast = 'ok' | 'mismatch' | 'skipped' | 'absent';
export type Delivery = { service: string; consumer: string; command: string; version: 'now' | 'next'; stage: 'broker' | 'refused' | 'done'; journal?: string; error?: string;
  runs: number;   // сколько раз команда выполнена по этому сообщению
  forecast: Forecast; events: EventPath[] };
export type EventPath = { service: string; version: 'now' | 'next'; event: string; aggregate: string; aggregateId: string; outbox: string; topic: string; stage: 'outbox' | 'broker';
  partition?: number; offset?: number; copies: number; deliveries: Delivery[] };

// как url.QueryEscape в Go
const escape = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replaceAll('%20', '+');
/** Ключ сообщения в журнале получателя: тот же, что ставит kafkart (messageKey). */
export function messageKey(consumer: string, source: string, id: string): string {
  const key = `${escape(source)}:${escape(id)}`;
  return key.length > 1000 ? `kafka-v2:${consumer}:event-sha256:${createHash('sha256').update(key).digest('hex')}` : `kafka-v2:${consumer}:event:${key}`;
}
export const epochAt = (xs: Epoch[], n: number) => xs.findLast(e => n >= e.from)!;
export const journalOf = (rows: LogRow[]) => rows.filter(r => r.table === 'journal' && r.op === 'INSERT');

const forecasts = new WeakMap<Prepared, WeakMap<Prepared, ReturnType<typeof eventRoutes>>>();
/** Что об этой доставке говорят контракты (specscript routes). */
export function forecast(from: Project, event: string, to: Project, consumer: string): Forecast {
  const known = forecasts.get(from.contract) ?? new WeakMap(); forecasts.set(from.contract, known);
  const routes = known.get(to.contract) ?? eventRoutes([from.contract, to.contract]); known.set(to.contract, routes);
  return routes.routes.find(r => r.from.service === from.contract.service && r.from.event === event && r.to.service === to.contract.service && r.to.consumer === consumer)?.status ?? 'absent';
}

/** События одной транзакции сервиса и всё, что из них вышло. */
export function eventsOf(x: Observed, service: string, tx: string, seen = new Set<string>()): EventPath[] {
  return x.logs[service].filter(r => r.table === 'outbox' && r.op === 'INSERT' && r.tx === tx).flatMap((r): EventPath[] => {
    const id = String(r.row.id), at = `${service}/${id}`;
    if (seen.has(at)) return [];
    seen.add(at);
    const { project, version } = epochAt(x.epochs[service], r.n), event = String(r.row.name), aggregate = String(r.row.aggregate);
    const topic = project.messages.find(m => m.aggregate === aggregate && m.event === event)?.topic ?? '';
    const copies = x.messages.filter(m => m.topic === topic && m.id === id && m.source === project.source), m = copies[0];
    const head = { service, version, event, aggregate, aggregateId: String(r.row.aggregate_id), outbox: id, topic, copies: copies.length };
    if (!m) return [{ ...head, stage: 'outbox' as const, deliveries: [] }];
    return [{ ...head, stage: 'broker' as const, partition: m.partition, offset: m.offset, deliveries: Object.keys(x.epochs).flatMap(s => deliveriesOf(x, s, project, event, m, copies, seen)) }];
  });
}
function deliveriesOf(x: Observed, service: string, from: Project, event: string, m: Message, copies: Message[], seen: Set<string>): Delivery[] {
  const epochs = x.epochs[service], current = epochs.at(-1)!, names = [...new Set(epochs.flatMap(e => e.project.consumers.map(c => c.name)))];
  return names.flatMap((name): Delivery[] => {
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

export const walk = (xs: EventPath[]): { event: EventPath; delivery?: Delivery }[] => xs.flatMap(event => [{ event }, ...event.deliveries.flatMap(delivery => [{ event, delivery }, ...walk(delivery.events)])]);
/** Ждать больше нечего: каждая доставка закончилась или её получатель остановлен. */
export const settled = (xs: EventPath[], off: Set<string>) => walk(xs).every(({ event, delivery }) => delivery ? delivery.stage !== 'broker' || off.has(delivery.service) : event.stage === 'broker' || off.has(event.service));
/** Последняя подтверждённая стадия словами. */
export function stageText({ event: e, delivery: d }: { event: EventPath; delivery?: Delivery }): string {
  const place = e.stage === 'broker' ? `тема ${e.topic}, раздел ${e.partition}, смещение ${e.offset}` : '';
  if (!d) return e.stage === 'outbox' ? `outbox ${e.service} (номер ${e.outbox}): в теме ${e.topic} сообщения нет` : `брокер (${place})`;
  return d.stage === 'done' ? `команда выполнена, журнал ${d.service} № ${d.journal}` : d.stage === 'refused' ? `отказ ${d.error}` : `брокер (${place}): ${d.service} его не обработал`;
}
export const pathName = ({ event: e, delivery: d }: { event: EventPath; delivery?: Delivery }) => `${e.service}: ${e.event}${d ? ` → ${d.service}: ${d.command}` : ''}`;

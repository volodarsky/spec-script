// Сообщение события в Kafka: тема, ключ, заголовки, формат (#13). Отправку проверяют runtime/kafkart и e2e --events.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { eventMessages } from './events-contract.ts';
import { planEvents } from './evolve.ts';
import { checkAsyncapi } from './quality-contracts.ts';

const vet = (f: string) => JSON.parse(readFileSync(new URL(`../../../examples/vetclinic/${f}`, import.meta.url), 'utf8'));
const ir = vet('out/model.ir.json');
const messages = (topics: any) => eventMessages(ir, { events: { delivery: 'outbox', broker: 'kafka', source: 'vet', topics } } as any);

test('events.topics: общее правило, тема агрегата, сообщение отдельного события', () => {
  const by = (topics: any) => Object.fromEntries(messages(topics).filter(m => m.aggregate === 'Invoice').map(m => [m.event, m]));
  const plain = by(undefined);
  assert.deepEqual(plain.InvoicePaid, { aggregate: 'Invoice', event: 'InvoicePaid', topic: 'vet.invoice', headers: [], data: false, own: false });
  assert.equal(by({ Invoice: 'billing' }).InvoicePaid.topic, 'billing');
  const own = by({ Invoice: { topic: 'billing', PaymentReceived: { topic: 'payments', key: 'clinicId', headers: ['method', 'amount'], format: 'data' }, InvoicePaid: { key: 'aggregateId' } } });
  assert.deepEqual(own.PaymentReceived, { aggregate: 'Invoice', event: 'PaymentReceived', topic: 'payments', key: 'clinicId', headers: ['method', 'amount'], data: true, own: true });
  assert.deepEqual([own.InvoicePaid.topic, own.InvoicePaid.key, own.InvoiceRefunded.topic], ['billing', undefined, 'billing']);
});

test('events.topics: ошибки профиля — все сразу, с местом', () => {
  const fails = (topics: any) => { try { messages(topics); } catch (e) { return (e as Error).message.split('\n').map(x => x.replace('профиль: events.topics.', '')); } return []; };
  const got = fails({ Bill: 'x', Invoice: { topic: 'с пробелом', Paid: {}, InvoicePaid: 'тема', PaymentReceived: { tema: 1, key: 'nope', headers: ['id', 'method', 'method'], format: 'xml' } } });
  const at = (s: string) => assert.ok(got.some(x => x.startsWith(s)), `${s}: ${got.join(' | ')}`);
  for (const s of ['Bill — нет такого агрегата', 'Invoice.topic — имя темы', 'Invoice.Paid — у Invoice нет события Paid', 'Invoice.InvoicePaid — нужны topic', 'Invoice.PaymentReceived.tema — нет такой настройки',
    'Invoice.PaymentReceived.key — у события PaymentReceived нет поля nope', 'Invoice.PaymentReceived.headers — id — служебный', 'Invoice.PaymentReceived.headers — method — дважды', 'Invoice.PaymentReceived.format — envelope или data']) at(s);
  assert.equal(got.length, 9);
  // поле без значения и поле-список ключом быть не могут
  const odd = structuredClone(ir);
  odd.events.InvoicePaid.note = { type: 'string', optional: true };
  odd.events.InvoicePaid.tags = { type: 'list', of: { type: 'string' } };
  const key = (k: string) => { try { eventMessages(odd, { events: { source: 'vet', topics: { Invoice: { InvoicePaid: { key: k } } } } } as any); return ''; } catch (e) { return (e as Error).message; } };
  assert.match(key('note'), /необязательное/);
  assert.match(key('tags'), /не строка/);
});

test('контракт событий: своё сообщение проходит проверку AsyncAPI; смена ключа, формата и заголовка — в evolve', () => {
  const now = vet('go/kafka/zz_asyncapi.json'), issues: string[] = [];
  checkAsyncapi(now, (...x: any[]) => { issues.push(x.join(' ')); });
  assert.deepEqual(issues, []);
  const m = now.components.messages.PaymentReceived;
  assert.deepEqual([m.bindings.kafka.key['x-event-field'], m.payload, Object.keys(m.headers.properties)], ['clinicId', { $ref: '#/components/schemas/PaymentReceived' }, ['type', 'id', 'method']]);
  const was = structuredClone(now), w = was.components.messages.PaymentReceived;
  delete w.bindings; delete w.headers.properties.method;
  w.headers.properties.amount = { type: 'integer' };
  w.payload = { allOf: [{ $ref: '#/components/schemas/Envelope' }, {}] };
  const p = planEvents(was, now);
  assert.deepEqual(p.breaking, ['событие PaymentReceived: ключ сообщения ID агрегата → clinicId — порядок и раздел темы другие',
    'событие PaymentReceived: значение сообщения — только данные, без конверта', 'событие PaymentReceived: заголовок amount убран']);
  assert.deepEqual(p.compatible, ['событие PaymentReceived: новый заголовок method']);
  assert.match(planEvents(now, was).breaking.join(), /снова в конверте/);
});

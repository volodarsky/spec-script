// Сообщение события в Kafka: тема, ключ, заголовки, формат (#13). Отправку проверяют runtime/kafkart и e2e --events.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { consumers, eventMessages } from './events-contract.ts';
import { planEvents } from './evolve.ts';
import { checkAsyncapi } from './quality-contracts.ts';

const lab = (f: string) => JSON.parse(readFileSync(new URL(`../../lab/${f}`, import.meta.url), 'utf8'));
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
  // без конверта source и time — служебные: по ним получатель различает отправителей; с конвертом это обычные имена полей
  const named = (format?: string) => fails({ Invoice: { PaymentReceived: { headers: ['source', 'time'], ...(format && { format }) } } });
  assert.deepEqual([named('data').filter(x => /служебный заголовок сообщения без конверта/.test(x)).length, named().filter(x => /служебный/.test(x)).length], [2, 0]);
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

const entry = { topic: 'gateway.readings', group: 'lab', message: 'ReadingArrived', command: 'Meter.Report', record: 'meterId' };
const taken = (consume: any, model = lab('out/model.ir.json'), rest: any = {}) => consumers(model, { api: { kind: 'http' }, events: { broker: 'kafka', consume }, ...rest } as any);

test('events.consume: запись разобрана; ошибки — с местом', () => {
  assert.deepEqual(taken(undefined), []);
  assert.deepEqual(taken({ r: entry }), [{ name: 'r', topic: 'gateway.readings', group: 'lab', message: 'ReadingArrived', aggregate: 'Meter', command: 'Report', record: 'meterId', envelope: false }]);
  const fails = (consume: any, want: RegExp, edit = (_: any) => {}, rest?: any) => { const m = lab('out/model.ir.json'); edit(m); assert.throws(() => taken(consume, m, rest), want); };
  const one = (patch: any, want: RegExp, edit?: (m: any) => void) => fails({ r: { ...entry, ...patch } }, want, edit);
  one({ topic: 'с пробелом' }, /consume\.r\.topic — имя темы/);
  one({ group: '' }, /consume\.r\.group — нужна непустая строка/);
  one({ errors: 'gateway.readings' }, /consume\.r\.errors — та же тема/);
  one({ format: 'xml' }, /consume\.r\.format — envelope или data/);
  one({ formerSource: 7 }, /consume\.r\.formerSource — имя отправителя/);
  for (const formerSource of ['', 'lab']) assert.equal(taken({ r: { ...entry, formerSource } })[0].formerSource, formerSource);
  one({ retries: 3 }, /consume\.r\.retries — нет такой настройки/);
  one({ message: 'Nope' }, /нет модели Nope с @message \(есть ReadingArrived, MeterRegistered\)/);
  one({ command: 'Meter.Nope' }, /нет команды Meter\.Nope/);
  one({ command: 'Meter.Read' }, /добавьте System в @by/);
  one({ command: 'Pool.Take' }, /@internalCommand/);
  one({ record: undefined }, /нужно поле сообщения ReadingArrived с id записи Meter/);
  one({ record: 'nope' }, /у ReadingArrived нет поля nope/);
  one({ message: 'MeterRegistered', command: 'Meter.ImportMeter' }, /создаёт запись/);
  fails({ a: entry, b: entry }, /уже читает a/);
  // поля сообщения и параметры команды
  one({}, /ReadingArrived\.color: у Meter\.Report нет такого параметра/, m => { m.messages.ReadingArrived.color = { type: 'string' }; });
  one({}, /ReadingArrived\.reading: string, а параметр Meter\.Report — int64 @bigint/, m => { m.messages.ReadingArrived.reading = { type: 'string' }; });
  one({}, /ReadingArrived\.reading: необязательное, а параметр/, m => { m.messages.ReadingArrived.reading.optional = true; });
  one({}, /ReadingArrived: нет поля marks — это обязательный параметр/, m => { delete m.messages.ReadingArrived.marks; });
  one({}, /структуры, списки структур/, m => { m.messages.ReadingArrived.marks = m.aggregates.Meter.commands.Report.params.marks = { type: 'list', of: { type: 'model', model: 'MeterReading' } }; });
  fails({ r: entry }, /нужен events\.broker: kafka/, undefined, { events: { consume: { r: entry } } });
  fails({ r: entry }, /нужен api\.kind: http/, undefined, { api: {} });
});

test('контракт приёма: receive в AsyncAPI проверяется и сравнивается; отправка от него не зависит', () => {
  const now = lab('go/kafka/zz_asyncapi.json'), problems = (d: any) => { const out: string[] = []; checkAsyncapi(d, (...x: any[]) => { out.push(x.join(' ')); }); return out; };
  assert.deepEqual(problems(now), []);
  assert.deepEqual(planEvents(now, now), { breaking: [], compatible: [] });
  const op = now.operations.receive_meter_readings;
  assert.deepEqual([op.action, op.bindings.kafka.groupId.const, op['x-command'], op['x-record']], ['receive', 'lab', 'Meter.Report', 'meterId']);
  assert.equal(now.channels.consume_meter_readings.address, 'gateway.readings');
  const edit = (f: (d: any) => void) => { const d = structuredClone(now); f(d); return d; };
  assert.match(problems(edit(d => { delete d.operations.receive_meter_readings.bindings; })).join(), /receive receive_meter_readings/);
  const plan = (f: (d: any) => void) => planEvents(now, edit(f));
  assert.deepEqual(plan(d => { delete d.operations.receive_meter_imports; delete d.channels.consume_meter_imports; }).breaking, ['приём meter-imports: убран — сообщения темы registry.meter больше не читаются']);
  assert.deepEqual(plan(d => { d.channels.consume_meter_readings.address = 'x'; d.operations.receive_meter_readings['x-command'] = 'Meter.Other'; }).breaking,
    ['приём meter-readings: тема gateway.readings → x', 'приём meter-readings: команда Meter.Report → Meter.Other']);
  const s = 'ReadingArrived', more = plan(d => { d.components.schemas[s].properties.color = { type: 'string' }; d.components.schemas[s].required.push('color'); });
  assert.deepEqual(more.breaking, ['сообщение ReadingArrived.color: новое обязательное поле']);
  assert.deepEqual(plan(d => { delete d.components.schemas[s].properties.day; }), { breaking: [], compatible: ['сообщение ReadingArrived.day: поле больше не читается'] });
});

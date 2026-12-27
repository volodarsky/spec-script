// node --test: сквозной процесс двух сервисов (пилот M4 плана 1.49): оплата в billing — команда заказа в shop. Настоящие
// процессы, у каждого своя база, общий брокер. Нужны Docker (spec-pg) и SPEC_KAFKA_BROKERS из scripts/kafka.sh.
// Связь — по наблюдаемым номерам: событие платежа (id) → сообщение в теме (заголовок id) → ключ запроса в журнале shop.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TOOLS, brokers, build, buildProbe, exec, post, sleep, sql, start, stop, until, type Model, type Service } from './service-stand.suite.ts';

const BIN = join(TOOLS, 'bin/specscript.ts'), skip = !brokers && 'нужен SPEC_KAFKA_BROKERS (scripts/kafka.sh)';
// у прогона свои темы, группа, базы и порты: соседний прогон и прошлые события сюда не попадают
const run = `two${process.pid}${Date.now().toString(36)}`, topic = `${run}.payment`, errors = `${run}.errors`, group = `${run}-shop`;

const MODELS: Record<string, Model> = {
  billing: { source: run, events: '', tsp: `enum Actor { Clerk, System }
@event model PaymentTaken { paymentId: string; orderId: string; amount: int64; }
enum PaymentStatus { Taken }
@aggregate @initial(PaymentStatus.Taken)
@sample(#{ id: "p-1", orderId: "o-1", amount: 10 })
model Payment { id: string; @status status: PaymentStatus; orderId: string; amount: int64; }
@commands(Payment) interface PaymentCommands {
  @by(Actor.Clerk) @factory(#{})
  @branch(#{ set: #{ orderId: "input.orderId", amount: "input.amount" }, emits: #["PaymentTaken"] })
  Take(orderId: string, amount: int64): Payment;
}` },
  shop: { source: `${run}-shop`, events: `  consume:
    payments: { topic: ${topic}, group: ${group}, message: PaymentTaken, command: Order.Receive, record: orderId, type: PaymentTaken, format: envelope, errors: ${errors} }
`, tsp: `enum Actor { Clerk, System }
@message model PaymentTaken { orderId: string; amount: int64; }
@error model TooMuch {}
enum OrderStatus { New, Paid }
@aggregate @initial(OrderStatus.New)
@sample(#{ id: "o-1", total: 10, paid: 0 })
model Order { id: string; @status status: OrderStatus; total: int64; paid: int64; }
@commands(Order) interface OrderCommands {
  @by(Actor.Clerk) @factory(#{})
  @branch(#{ set: #{ total: "input.total", paid: "0" }, emits: #[] })
  Open(total: int64): Order;
  @by(Actor.System) @from(OrderStatus.New)
  @guard("self.paid + input.amount <= self.total", TooMuch)
  @branch(#{ when: "self.paid + input.amount == self.total", to: OrderStatus.Paid, set: #{ paid: "self.paid + input.amount" }, emits: #[] })
  @branch(#{ to: OrderStatus.New, set: #{ paid: "self.paid + input.amount" }, emits: #[] })
  Receive(amount: int64): void;
}` },
};

// следующие версии обоих: в сообщении появилась валюта, получатель её требует. Тема та же, база и группа — свои
const group2 = `${group}2`, errors2 = `${errors}2`, NEXT = ['billing2', 'shop2'];
MODELS.billing2 = { source: `${run}2`, events: `  topics: { Payment: ${topic} }\n`, tsp: MODELS.billing.tsp.replace('orderId: string; amount: int64; }\nenum', 'orderId: string; amount: int64; currency: string; }\nenum')
  .replace('amount: 10 })', 'amount: 10, currency: "RUB" })').replace('orderId: string; amount: int64; }\n@commands', 'orderId: string; amount: int64; currency: string; }\n@commands')
  .replace('amount: "input.amount" }', 'amount: "input.amount", currency: "\'RUB\'" }') };
MODELS.shop2 = { source: `${run}-shop2`, events: MODELS.shop.events.replace(`group: ${group},`, `group: ${group2},`).replace(`errors: ${errors} `, `errors: ${errors2} `), tsp: MODELS.shop.tsp.replace('orderId: string; amount: int64; }', 'orderId: string; amount: int64; currency: string; }')
  .replace('@error model TooMuch {}', '@error model TooMuch {}\n@error model BadCurrency {}').replace('  @guard("self.paid', '  @guard("input.currency == \'RUB\'", BadCurrency)\n  @guard("self.paid').replace('Receive(amount: int64)', 'Receive(amount: int64, currency: string)') };

const services: Record<string, Service> = {};
let root = '', probe: Awaited<ReturnType<typeof buildProbe>>;
// где сейчас событие платежа: стадия подтверждена наблюдением, а не предположена
type Message = { id: string; source: string; key: string; offset: number; data: any; error?: string };
const messages = async (t: string): Promise<Message[]> => (await probe('read', t)).map(({ value, error, headers, ...m }) => ({ ...m, source: value.source, data: value.data, ...(error ? { error } : {}) }));
async function stage(paymentId: string): Promise<{ at: 'outbox' | 'broker' | 'refused' | 'done' | 'lost'; id?: string; error?: string }> {
  const m = (await messages(topic)).find(x => x.data.paymentId === paymentId);
  if (!m) return { at: await sql(services.billing, `SELECT count(*) FROM outbox WHERE aggregate_id = '${paymentId}'`) === '1' ? 'outbox' : 'lost' };
  if (await sql(services.shop, `SELECT count(*) FROM journal WHERE outcome = 'ok' AND request_key = 'kafka-v2:payments:event:${m.source}:${m.id}'`) === '1') return { at: 'done', id: m.id };
  const e = (await messages(errors)).find(x => x.id === m.id);
  return e ? { at: 'refused', id: m.id, error: e.error } : { at: 'broker', id: m.id };
}
const reaches = (paymentId: string, at: string) => until(`${paymentId}: ${at}`, async () => { const s = await stage(paymentId); return s.at === at && s; }, async () => `последняя подтверждённая стадия — ${JSON.stringify(await stage(paymentId))}\n${services.shop.log.slice(-1500)}`);
const paid = (order: string) => sql(services.shop, `SELECT status || ' ' || paid FROM orders WHERE id = '${order}'`);

before(async () => {
  if (skip) return;
  root = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-two-')));
  for (const s of await Promise.all(Object.entries(MODELS).map(([n, m]) => build(root, n, m)))) services[s.name] = s;
  probe = await buildProbe(root, services.shop);
  await probe('create', topic, errors, errors2);   // подписчик и темы — до первой публикации
  await Promise.all(Object.values(services).filter(s => !NEXT.includes(s.name)).map(start));
});
after(async () => {
  if (skip) return;
  await Promise.all(Object.values(services).map(s => stop(s)));
  // только своё: базы этих каталогов, темы и группа этого прогона
  await exec('bash', [join(TOOLS, 'scripts/pg.sh'), 'drop', ...Object.keys(MODELS).map(n => join(root, n))]).catch(() => {});
  await probe('delete', group, topic, errors, errors2).catch(() => {});
  if (root) rmSync(root, { recursive: true, force: true });
});

test('контракты сходятся: статическая связь до запуска', { skip }, async () => {
  const { stdout } = await exec(process.execPath, [BIN, 'routes', '../shop', '--json'], { cwd: services.billing.dir });
  const r = JSON.parse(stdout).result;
  assert.deepEqual(r.routes.map((x: any) => [x.from.event, x.to.command, x.status]), [['PaymentTaken', 'Order.Receive', 'ok']]);
});

test('два одновременных платежа связаны каждый со своим заказом', { skip }, async () => {
  const [a, b] = await Promise.all([10, 20].map(total => post(services.shop, '/orders', { total })));
  const [pa, pb] = await Promise.all([[a, 10], [b, 20]].map(([o, amount]) => post(services.billing, '/payments', { orderId: o.id, amount })));
  const [sa, sb] = [await reaches(pa.id, 'done'), await reaches(pb.id, 'done')];
  assert.notEqual(sa.id, sb.id);
  assert.deepEqual([await paid(a.id), await paid(b.id)], ['Paid 10', 'Paid 20']);
});

test('отказ команды получателя: заказ прежний, сообщение отложено с причиной', { skip }, async () => {
  const o = await post(services.shop, '/orders', { total: 5 }), p = await post(services.billing, '/payments', { orderId: o.id, amount: 7 });
  assert.equal((await reaches(p.id, 'refused')).error, 'TooMuch');
  assert.equal(await paid(o.id), 'New 0');
});

test('получатель остановлен: последняя стадия — брокер; после запуска доставлено, а повтор всей темы ничего не меняет', { skip }, async () => {
  const o = await post(services.shop, '/orders', { total: 9 });
  // штатно: после SIGKILL брокер ещё 45 с считает участника группы живым, и новый ждёт
  await stop(services.shop);
  const p = await post(services.billing, '/payments', { orderId: o.id, amount: 4 });
  await reaches(p.id, 'broker');
  await sleep(1500);
  assert.equal((await stage(p.id)).at, 'broker', 'публикация без исполнения — не успех');
  assert.equal(await paid(o.id), 'New 0');
  await start(services.shop);
  await reaches(p.id, 'done');
  assert.equal(await paid(o.id), 'New 4');
  // остановка между изменением и закреплением места: те же сообщения приходят снова
  await stop(services.shop);
  await probe('rewind', group, topic);
  const before = [await sql(services.shop, 'SELECT count(*) FROM journal WHERE outcome = \'ok\''), (await messages(topic)).length] as const;
  await start(services.shop);
  await until('тема прочитана заново', async () => (await probe('offset', group, topic))[0] === before[1], async () => `закреплено ${await probe('offset', group, topic)} из ${before[1]}`);
  assert.equal(await paid(o.id), 'New 4', 'сумма не удвоилась');
  assert.equal(await sql(services.shop, 'SELECT count(*) FROM journal WHERE outcome = \'ok\''), before[0]);
});

test('обновление сообщения: порядок по контрактам — тот же, что на брокере; прежнее сообщение новый получатель откладывает, эффект один', { skip }, async () => {
  const contract = (n: string) => join(services[n].dir, 'go/kafka/zz_asyncapi.json');
  // прежние версии под именами новых: сервис тот же, контракт другой
  const was = (n: string, as: string) => { const d = JSON.parse(readFileSync(contract(n), 'utf8')), f = join(root, `${n}-was.json`); d.info.title = JSON.parse(readFileSync(contract(as), 'utf8')).info.title; writeFileSync(f, JSON.stringify(d)); return f; };
  const { stdout } = await exec(process.execPath, [BIN, 'routes', '../shop2', '--was', was('billing', 'billing2'), '--was', was('shop', 'shop2'), '--json'], { cwd: services.billing2.dir });
  const [u] = JSON.parse(stdout).result.upgrades;
  assert.deepEqual([u.order, u.fits, u.problems.oldToNew], ['sender-first', { oldOld: 'ok', newToOld: 'ok', oldToNew: 'mismatch', newNew: 'ok' }, ['нет поля currency']]);
  // те же четыре сочетания на брокере: оба отправителя пишут в одну тему, оба получателя читают её целиком
  // номера событий у обоих начинаются с единицы: сообщения различает отправитель
  await Promise.all(NEXT.map(n => start(services[n])));
  const pay = async (from: string, to: string) => { const o = await post(services[to], '/orders', { total: 10 }), p = await post(services[from], '/payments', { orderId: o.id, amount: 10 }); return { to, order: o.id, payment: p.id }; };
  const [oo, no, on, nn] = await Promise.all([pay('billing', 'shop'), pay('billing2', 'shop'), pay('billing', 'shop2'), pay('billing2', 'shop2')]);
  const state = (x: typeof oo) => sql(services[x.to], `SELECT status || ' ' || paid FROM orders WHERE id = '${x.order}'`);
  for (const x of [oo, no, nn]) await until(`${x.to}: заказ оплачен`, async () => await state(x) === 'Paid 10', () => services[x.to].log.slice(-1500));
  const late = await until('прежнее сообщение отложено новым получателем', async () => (await messages(errors2)).find(m => m.data.paymentId === on.payment), () => services.shop2.log.slice(-1500));
  assert.match(late.error!, /currency|InvalidInput/);
  assert.equal(await state(on), 'New 0');
  // повторная доставка всей темы: каждый эффект — один раз
  await stop(services.shop2);
  await probe('rewind', group2, topic);
  const end = (await messages(topic)).length, done = "SELECT count(*) FROM journal WHERE outcome = 'ok' AND request_key LIKE 'kafka-v2:%'", before = await sql(services.shop2, done);
  await start(services.shop2);
  await until('тема прочитана заново', async () => (await probe('offset', group2, topic))[0] === end, async () => `закреплено ${await probe('offset', group2, topic)} из ${end}`);
  assert.deepEqual([before, await sql(services.shop2, done), await state(nn), await state(on)], ['1', '1', 'Paid 10', 'New 0']);
});

test('два отправителя с одинаковыми номерами: не теряется ни один платёж, повтор каждого узнаётся', { skip }, async () => {
  if (!services.billing2.proc) await start(services.billing2);   // тест запущен один: соседний его не поднял
  const numbers = (n: number) => Promise.all(['billing', 'billing2'].map(s => sql(services[s], `SELECT setval(pg_get_serial_sequence('outbox', 'id'), ${n})`)));
  await numbers(5000);
  const o = await post(services.shop, '/orders', { total: 100 }), pay = (from: string, amount: number) => post(services[from], '/payments', { orderId: o.id, amount });
  const pair = [await pay('billing', 1), await pay('billing2', 2)], sums = async (want: string) => until(want, async () => await paid(o.id) === want, async () => `${await paid(o.id)}\n${services.shop.log.slice(-1500)}`);
  await sums('New 3');
  const sent = (await messages(topic)).filter(m => pair.some(p => p.id === m.data.paymentId));
  assert.deepEqual([sent.map(m => m.id), new Set(sent.map(m => m.source)).size], [['5001', '5001'], 2]);
  // повтор всей темы ничего не меняет: оба отправителя узнаны по своим ключам. Журнал прежних версий — consume-upgrade.test.ts
  await stop(services.shop);
  await probe('rewind', group, topic);
  const done = "SELECT count(*) FROM journal WHERE outcome = 'ok'", before = await sql(services.shop, done), end = (await messages(topic)).length;
  await start(services.shop);
  await until('тема прочитана заново', async () => (await probe('offset', group, topic))[0] === end, async () => `закреплено ${await probe('offset', group, topic)} из ${end}`);
  assert.deepEqual([await paid(o.id), await sql(services.shop, done)], ['New 3', before]);
});

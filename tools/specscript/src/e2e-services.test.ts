// node --test: обмен между сервисами одной командой (e2e --services). Разбор файла и путь события — без окружения; прогоны — настоящие
// процессы, им нужны Docker (Postgres и свой брокер) и Go. SPEC_KAFKA_BROKERS — признак, что окружение для Kafka есть.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TOOLS, brokers, exec } from './service-stand.suite.ts';
import { eventsOf, keyFor, messageKey, walk, type LogRow, type Observed } from './services-trace.ts';

const BIN = join(TOOLS, 'bin/specscript.ts'), skip = !brokers && 'нужен SPEC_KAFKA_BROKERS (scripts/kafka.sh)';
const OLD = 'v1.78.0', hasOld = spawnSync('git', ['-C', TOOLS, 'rev-parse', '-q', '--verify', `refs/tags/${OLD}`]).status === 0;
let root = '';
const BILLING = `enum Actor { Clerk, System }
@event model PaymentTaken { paymentId: string; orderId: string; amount: int64; }
@error model NoMoney {}
enum PaymentStatus { Taken }
@aggregate @initial(PaymentStatus.Taken)
@sample(#{ id: "p-1", orderId: "o-1", amount: 10 })
model Payment { id: string; @status status: PaymentStatus; orderId: string; amount: int64; }
@commands(Payment) interface PaymentCommands {
  @by(Actor.Clerk) @factory(#{}) @guard("input.amount > 0", NoMoney)
  @branch(#{ set: #{ orderId: "input.orderId", amount: "input.amount" }, emits: #["PaymentTaken"] })
  Take(orderId: string, amount: int64): Payment;
}`;
// третий сервис — цепочка: оплаченный заказ сам пишет событие, по нему создаётся отправка
const SHOP = `enum Actor { Clerk, System }
@message model PaymentTaken { orderId: string; amount: int64; }
@event model OrderPaid { orderId: string; }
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
  @branch(#{ when: "self.paid + input.amount == self.total", to: OrderStatus.Paid, set: #{ paid: "self.paid + input.amount" }, emits: #["OrderPaid"] })
  @branch(#{ to: OrderStatus.New, set: #{ paid: "self.paid + input.amount" }, emits: #[] })
  Receive(amount: int64): void;
}`;
const DEPOT = `enum Actor { Clerk, System }
@message model OrderPaid { orderId: string; }
enum ParcelStatus { Waiting }
@aggregate @initial(ParcelStatus.Waiting)
@sample(#{ id: "s-1", orderId: "o-1" })
model Parcel { id: string; @status status: ParcelStatus; orderId: string; }
@commands(Parcel) interface ParcelCommands {
  @by(Actor.System) @factory(#{}) @branch(#{ set: #{ orderId: "input.orderId" }, emits: #[] })
  Prepare(orderId: string): Parcel;
}`;
const PAYMENTS = '  consume:\n    payments: { topic: billing.payment, group: shop, message: PaymentTaken, command: Order.Receive, record: orderId, type: PaymentTaken, format: envelope, errors: shop.errors }\n';
const PAID = '  consume:\n    paid: { topic: shop.order, group: depot, message: OrderPaid, command: Parcel.Prepare, type: OrderPaid, format: envelope, errors: depot.errors }\n';
async function project(name: string, app: string, tsp: string, events: string, tools = TOOLS) {
  const dir = join(root, name), bin = join(tools, 'bin/specscript.ts'), node = (...a: string[]) => exec(process.execPath, [bin, ...a], { cwd: dir, maxBuffer: 1 << 26 });
  await exec(process.execPath, [bin, 'init', dir, app, `specdev/${app}`]);
  mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
  if (!existsSync(join(dir, 'node_modules/@specdev/specscript'))) symlinkSync(tools, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n${tsp}\n`);
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/source: .*\n/, `source: ${app}\n${events}`) + 'journal: true\n');
  await node('gen');
}
const SERVICES = 'services:\n  billing: { dir: billing, next: billing-next }\n  shop: { dir: shop, next: shop-next }\n  depot: { dir: depot }\n';
const file = (name: string, scenarios: string, services = SERVICES) => { const p = join(root, name); writeFileSync(p, `timeout: 20s\n${services}scenarios:\n${scenarios}`); return p; };
const run = (path: string, ...a: string[]) => new Promise<{ code: number; ok: boolean; result: any; diagnostics: any[] }>((ok, no) => {
  execFile(process.execPath, [BIN, 'e2e', '--services', path, '--json', ...a], { cwd: root, maxBuffer: 1 << 26 }, (e, out, err) => { try { ok({ code: e ? Number(e.code) : 0, ...JSON.parse(out) }); } catch { no(new Error(`${out}${err}`)); } });
});
const leftovers = async (id: string) => [
  (await exec('docker', ['ps', '-a', '--filter', `name=spec-e2e-kafka-${id.replaceAll('_', '-')}`, '--format', '{{.Names}}'])).stdout.trim(),
  (await exec('docker', ['exec', 'spec-pg', 'psql', '-U', 'spec', '-d', 'spec', '-tAc', `SELECT datname FROM pg_database WHERE datname LIKE 'spec\\_e2e\\_${id.replaceAll('_', '\\_')}%'`])).stdout.trim()];

before(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-services-test-')));
  // следующие версии: в сообщении появилась валюта, получатель её требует
  const currency = (s: string) => s.replace('orderId: string; amount: int64; }\n@e', 'orderId: string; amount: int64; currency: string; }\n@e');
  await Promise.all([project('billing', 'billing', BILLING, ''), project('shop', 'shop', SHOP, PAYMENTS), project('depot', 'depot', DEPOT, PAID),
    project('billing-next', 'billing', currency(BILLING).replace('emits: #["PaymentTaken"] })', 'emits: #["PaymentTaken"] })\n  @eventField(PaymentTaken, "currency", "\'RUB\'")'), ''),
    project('billing-big', 'billing', BILLING.replaceAll('amount: int64', '@bigint amount: int64'), ''), project('shop-big', 'shop', SHOP.replaceAll(/(amount|total|paid): int64/g, '@bigint $1: int64'), PAYMENTS),
    project('shop-next', 'shop', currency(SHOP).replace('Receive(amount: int64)', 'Receive(amount: int64, currency: string)').replace('@error model TooMuch {}', '@error model TooMuch {}\n@error model BadCurrency {}').replace('  @guard("self.paid', '  @guard("input.currency == \'RUB\'", BadCurrency)\n  @guard("self.paid'), PAYMENTS)]);
});
after(() => { if (root) rmSync(root, { recursive: true, force: true }); });

test('ключ сообщения — тот же, что ставит kafkart', () => {
  for (const x of JSON.parse(readFileSync(join(TOOLS, 'runtime/kafkart/testdata/keys.json'), 'utf8'))) assert.equal(keyFor(x.consumer, x.kind, ...x.parts), x.key);
  assert.equal(messageKey('payments', 'b b/(é)!*~', "7#'"), 'kafka-v2:payments:event:b+b%2F%28%C3%A9%29%21%2A~:7%23%27');
  assert.match(messageKey('payments', 'я'.repeat(400), '7'), /^kafka-v2:payments:event-sha256:[0-9a-f]{64}$/);
});

test('связь — только по наблюдениям: чужая транзакция с тем же id записи не считается, двойное выполнение видно', () => {
  const contract = { service: 'x', doc: { channels: {}, operations: {} }, operations: [] };
  const project = (source: string, messages: object[], consumers: object[]) => ({ source, contract: { ...contract, service: source }, messages, consumers }) as any;
  const a = project('a', [{ aggregate: 'Payment', event: 'Taken', topic: 't' }], []), b = project('b', [], [{ name: 'in', topic: 't', group: 'g', aggregate: 'Order', command: 'Receive', type: 'Taken' }]);
  const row = (n: number, tx: string, table: string, r: object): LogRow => ({ n, tx, table, op: 'INSERT', row: r }), taken = (id: number) => ({ id, name: 'Taken', aggregate: 'Payment', aggregate_id: 'p-1' });
  const done = (n: number, id: string, source = 'a') => row(n, `r${n}`, 'journal', { id: n, outcome: 'ok', request_key: messageKey('in', source, id) }), sent = { topic: 't', partition: 0, type: 'Taken', source: 'a' };
  const x: Observed = { epochs: { a: [{ from: 0, project: a, version: 'now' }], b: [{ from: 0, project: b, version: 'now' }] }, messages: [{ ...sent, offset: 0, id: '1' }, { ...sent, offset: 1, id: '1', source: 'other' }, { ...sent, offset: 2, id: '2' }],
    logs: { a: [row(1, 'mine', 'outbox', taken(1)), row(2, 'alien', 'outbox', taken(2)), row(3, 'mine', 'outbox', taken(3))], b: [done(1, '1', 'other'), done(2, '2')] } };
  const look = () => walk(eventsOf(x, 'a', 'mine')).map(w => [w.event.outbox, w.event.stage, w.delivery?.stage, w.delivery?.runs]);
  assert.deepEqual(look(), [['1', 'broker', undefined, undefined], ['1', 'broker', 'broker', 0], ['3', 'outbox', undefined, undefined]]);
  x.logs.b.push(done(3, '1'), done(4, '1'));
  assert.deepEqual(look()[1], ['1', 'broker', 'done', 2]);
  // признанный повтор — не выполнение; прежний ключ, который могло дать и другое сообщение темы, ничего не доказывает
  const old = (n: number, key: string, outcome = 'ok', changes = {}) => row(n, `r${n}`, 'journal', { id: n, outcome, request_key: key, changes, aggregate: 'Order', aggregate_id: 'o-1' }), see = () => walk(eventsOf(x, 'a', 'mine')).find(w => w.delivery)!.delivery!;
  x.logs.b = [old(1, 'kafka:in:1')];
  assert.deepEqual([see().stage, see().runs], ['broker', 0]);
  x.logs.b = [old(1, 'kafka:in:a#1')];
  assert.deepEqual([see().stage, see().runs, see().repeat], ['done', 1, undefined]);
  x.logs.b.push(old(2, messageKey('in', 'a', '1'), 'ok:repeat', { repeatOf: { from: null, to: 1 } }));
  assert.deepEqual([see().stage, see().runs, see().repeat], ['done', 1, { journal: '2', of: '1', key: 'kafka:in:a#1', record: 'Order o-1' }]);
  x.epochs.b[0].from = 2;   // прежняя запись — из seed, до прогона
  assert.deepEqual([see().stage, see().runs, see().repeat!.of], ['repeat', 0, '1']);
});

const OK = `  - id: pay/ok
    title: Оплата доходит до заказа, заказ — до склада
    steps:
      - { call: shop.Order.Open, actor: Clerk, args: { total: 10 }, as: order }
      - { call: billing.Payment.Take, actor: { role: Clerk, id: c-7 }, args: { orderId: $order, amount: 10 }, as: payment }
    then:
      records:
        - { record: shop.Order, id: $order, fields: { status: Paid, paid: 10 } }
        - { record: billing.Payment, id: $payment, fields: { orderId: $order } }
      effects: [{ command: shop.Order.Receive }, { command: depot.Parcel.Prepare, count: 1 }]
`;
test('файл проверяется до запуска: место и причина', async () => {
  let n = 0; const all: Promise<void>[] = [];
  const bad = (from: string, to: string, want: RegExp, services = SERVICES) => {
    assert.ok(OK.includes(from), from);
    all.push(run(file(`bad${n++}.yaml`, OK.replace(from, to), services), '--list').then(r => { assert.deepEqual([r.code, r.diagnostics[0].code], [1, 'e2e.services']); assert.match(r.diagnostics[0].message, want); }));
  };
  bad('shop.Order.Open', 'shop.Order.Close', /pay\/ok\.steps\[0\]\.call — в shop нет команды Order\.Close/);
  bad('shop.Order.Open', 'shop.Order.Receive', /нет маршрута HTTP/);
  bad('orderId: $order, amount', 'orderId: $other, amount', /steps\[1\]\.args\.orderId — \$other: до этого места нет вызова с as: other/);
  bad('actor: Clerk', 'actor: System', /роль System не принимается по HTTP/);
  bad('paid: 10 }', 'sum: 10 }', /fields\.sum — у Order нет поля sum/);
  bad('total: 10', 'totl: 10', /args\.totl — нет такой настройки \(есть total\)/);
  bad('    then:', '      - { start: shop }\n    then:', /shop уже работает/);
  bad('    then:', '      - { upgrade: depot }\n    then:', /у depot нет следующей версии/);
  bad('    then:', '      - { crash: shop }\n    then:', /shop работает: сначала stop/);
  bad('    then:', '      - { resolve: shop, repeat: yes }\n    then:', /resolve — нужно «сервис\.приём»/);
  bad('    then:', '      - { resolve: shop.paid, repeat: yes }\n    then:', /в shop нет приёма paid \(есть payments\)/);
  bad('    then:', '      - { resolve: shop.payments, repeat: maybe }\n    then:', /нужно решение: yes — повтор/);
  bad('    then:', '      - { resolve: shop.payments, repeat: no, entry: "kafka:payments:1" }\n    then:', /entry — прежняя запись называется только при repeat: yes/);
  bad('    then:', '      - { resolve: shop.payments, of: $none, repeat: yes }\n    then:', /\$none: до этого места нет вызова/);
  bad('pay/ok', 'pay/ok', /нужны хотя бы два сервиса/, 'services:\n  shop: { dir: shop }\n');
  bad('pay/ok', 'pay/ok', /отправитель событий тот же, что у shop/, 'services:\n  shop: { dir: shop }\n  twin: { dir: shop-next }\n');
  bad('pay/ok', 'pay/ok', /services\.shop\.dir — .*nowhere: нет profile\.yaml/, 'services:\n  shop: { dir: nowhere }\n  depot: { dir: depot }\n');
  // применённая миграция у следующей версии изменена, удалена; только новая — порядок
  for (const [n, sql] of [['m-now', ['SELECT 1;']], ['m-edited', ['SELECT 2;', 'SELECT 3;']], ['m-next', ['SELECT 1;', 'SELECT 3;']]] as const) {
    cpSync(join(root, 'billing'), join(root, n), { recursive: true, verbatimSymlinks: true }); mkdirSync(join(root, n, 'migrations'), { recursive: true });
    sql.forEach((s, i) => writeFileSync(join(root, n, `migrations/000${i + 1}_step.sql`), s));
  }
  const pair = (now: string, next: string) => `services:\n  billing: { dir: ${now}, next: ${next} }\n  shop: { dir: shop }\n  depot: { dir: depot }\n`;
  bad('pay/ok', 'pay/ok', /services\.billing\.next — миграция 0001_step не та же, что у прежней версии/, pair('m-now', 'm-edited'));
  bad('pay/ok', 'pay/ok', /миграция 0002_step не та же/, pair('m-next', 'm-now'));
  all.push(run(file('chain.yaml', OK, pair('m-now', 'm-next')), '--list').then(r => assert.equal(r.code, 0, JSON.stringify(r.diagnostics))));
  await Promise.all(all);
  const r = await run(file('list.yaml', OK), '--list');
  assert.deepEqual([r.code, r.result.routes.map((x: any) => [x.from, x.to, x.status])], [0, [['billing', 'shop', 'ok'], ['shop', 'depot', 'ok']]]);
  assert.equal(r.result.upgrades.find((u: any) => u.from.service === 'billing').order, 'sender-first');
});

test('целое вне диапазона своего типа — ошибка файла, а не прогона; ожидаемому отказу негодный ввод разрешён', async () => {
  const big = 'services:\n  billing: { dir: billing-big }\n  shop: { dir: shop-big }\n  depot: { dir: depot }\n', list = (text: string, services: string) => run(file(`wide${text.length}${services.length}.yaml`, text, services), '--list');
  const [arg, field, plain, float, wrong] = await Promise.all([list(OK.replace('total: 10', 'total: 9223372036854775808'), big), list(OK.replace('paid: 10 }', 'paid: "-9223372036854775809" }'), big), list(OK.replace('total: 10', 'total: 9007199254740993'), SERVICES),
    list(OK.replace('total: 10', 'total: 1.00000000000000001'), SERVICES), list(OK.replace('args: { total: 10 }, as: order', 'args: { total: 9223372036854775808 }, error: InvalidInput').replaceAll('$order', 'o-1'), big)]);
  assert.match(arg.diagnostics[0].message, /pay\/ok\.steps\[0\]\.args\.total — «9223372036854775808» — вне int64/);
  assert.match(field.diagnostics[0].message, /then\.records\[0\]\.fields\.paid — «-9223372036854775809» — вне int64/);
  assert.match(plain.diagnostics[0].message, /args\.total — 9007199254740993 — вне точного диапазона целых/);
  assert.match(float.diagnostics[0].message, /строка \d+: число 1\.00000000000000001 не сохранить точно/);
  assert.equal(wrong.code, 0, JSON.stringify(wrong.diagnostics));
});

test('контракты не сходятся: ничего не запускается', async () => {
  const r = await run(file('mismatch.yaml', OK, 'services:\n  billing: { dir: billing }\n  shop: { dir: shop-next }\n  depot: { dir: depot }\n'));
  assert.deepEqual([r.code, r.diagnostics.map(d => d.code), r.result.run], [1, ['routes.mismatch'], undefined]);
  assert.match(r.diagnostics[0].message, /currency/);
});

const find = (r: any, id: string) => r.result.scenarios.find((x: any) => x.id === id);
// у каждого прогона свои базы и брокер: идут одновременно
describe('прогоны', { concurrency: 3 }, () => {
test('путь события, отказ, остановка, повтор темы и обновление версий; прогон убирает за собой', { skip }, async () => {
  const r = await run(file('all.yaml', `${OK}  - id: pay/refused
    steps:
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: o-1, amount: 0 }, error: NoMoney }
      - { call: shop.Order.Open, actor: Clerk, args: { total: 5 }, as: order }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: 7 } }
    then:
      records: [{ record: shop.Order, id: $order, fields: { status: New, paid: 0 } }]
      refused: [{ command: shop.Order.Receive, error: TooMuch }]
  - id: pay/late
    title: Получатель остановлен, накопленное доставлено, повтор ничего не меняет
    steps:
      - { call: shop.Order.Open, actor: Clerk, args: { total: 9 }, as: order }
      - { stop: shop }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: 4 } }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: 5 } }
      - { start: shop }
      - { redeliver: shop }
      - { redeliver: depot }
    then:
      records: [{ record: shop.Order, id: $order, fields: { status: Paid, paid: 9 } }]
      effects: [{ command: shop.Order.Receive, count: 2 }, { command: depot.Parcel.Prepare }]
  - id: upgrade/sender-first
    title: Сначала отправитель, накопленное сообщение принято новой версией
    steps:
      - { call: shop.Order.Open, actor: Clerk, args: { total: 9 }, as: order }
      - { upgrade: billing }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: 4 } }
      - { stop: shop }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: 5 } }
      - { upgrade: shop }
      - { start: shop }
    then:
      records: [{ record: shop.Order, id: $order, fields: { status: Paid } }]
      effects: [{ command: shop.Order.Receive, count: 2 }]
  - id: upgrade/receiver-first
    title: Сначала получатель — прежнее сообщение он не разбирает
    steps:
      - { call: shop.Order.Open, actor: Clerk, args: { total: 9 }, as: order }
      - { upgrade: shop }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: 4 } }
    then:
      records: [{ record: shop.Order, id: $order, fields: { paid: 0 } }]
      refused: [{ command: shop.Order.Receive, error: InvalidInput }]
`), '--report-dir', join(root, 'report'));
  assert.deepEqual([r.code, r.diagnostics, r.result.scenarios.map((x: any) => [x.id, x.status, x.problems, x.notes])], [0, [], ['pay/ok', 'pay/refused', 'pay/late', 'upgrade/sender-first', 'upgrade/receiver-first'].map(id => [id, 'passed', [], []])]);
  const [paid] = find(r, 'pay/ok').events, [received] = paid.deliveries, [shipped] = received.events;
  assert.deepEqual([paid.event, paid.stage, paid.topic, received.command, received.stage, received.runs, received.forecast, shipped.event, shipped.deliveries[0].command, shipped.deliveries[0].stage],
    ['PaymentTaken', 'broker', 'billing.payment', 'Order.Receive', 'done', 1, 'ok', 'OrderPaid', 'Parcel.Prepare', 'done']);
  assert.ok(Number.isInteger(paid.offset) && Number.isInteger(paid.partition) && received.journal && find(r, 'pay/ok').steps[1].journal);
  // четыре сочетания версий: прогноз routes и то, что было на брокере
  const seen = ['pay/ok', 'upgrade/sender-first', 'upgrade/receiver-first'].flatMap(id => find(r, id).events).flatMap((e: any) => e.deliveries.map((d: any) => [e.version, d.version, d.forecast, d.stage]));
  assert.deepEqual(seen, [['now', 'now', 'ok', 'done'], ['next', 'now', 'ok', 'done'], ['next', 'next', 'ok', 'done'], ['now', 'next', 'mismatch', 'refused']]);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'report/services.json'), 'utf8')).scenarios.length, 5);
  assert.deepEqual([r.result.run.cleanup, await leftovers(r.result.run.id)], [{ status: 'done' }, ['', '']]);
});

test('отчёт прогона подключается к книге отправителя и получателя', { skip }, async () => {
  const dir = join(root, 'book-run'), r = await run(file('book.yaml', OK), '--report-dir', dir);
  assert.equal(r.code, 0, JSON.stringify(r.diagnostics));
  const page = async (name: string) => { const to = join(root, `book-${name}`); await exec(process.execPath, [BIN, 'render', '--services', dir, '--report-dir', to], { cwd: join(root, name), maxBuffer: 1 << 26 }); return readFileSync(join(to, 'processes.html'), 'utf8'); };
  const [billing, shop] = await Promise.all([page('billing'), page('shop')]);
  assert.match(billing, /Получатель<\/strong> <code>shop<\/code>[\s\S]*по контрактам сходится[\s\S]*доставлено, команда выполнена — <code>pay\/ok/);
  assert.match(shop, /Отправитель<\/strong> <code>billing<\/code>[\s\S]*доставлено, команда выполнена — <code>pay\/ok/);
});

test('сбой виден: чужой итог, пропущенный отказ, событие без получателя до конца', { skip }, async () => {
  const wrong = OK.replace('paid: 10 }', 'paid: 11 }').replace('count: 1 }', 'count: 2 }');
  const r = await run(file('wrong.yaml', `${wrong}  - id: down
    steps:
      - { call: shop.Order.Open, actor: Clerk, args: { total: 9 }, as: order }
      - { stop: shop }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: 4 } }
  - id: refused
    steps:
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: nobody, amount: 4 } }
`, 'services:\n  billing: { dir: billing }\n  shop: { dir: shop }\n  depot: { dir: depot }\n'));
  assert.deepEqual([r.code, r.diagnostics.map(d => [d.code, d.scenario])], [1, [['e2e.failed', 'pay/ok'], ['e2e.failed', 'down'], ['e2e.failed', 'refused']]]);
  assert.match(find(r, 'pay/ok').problems.join('\n'), /depot: Parcel\.Prepare — ожидалось выполнений 2, было 1\nshop: Order .* paid — ожидалось 11, стало 10/);
  assert.match(find(r, 'down').problems.join('\n'), /^billing: PaymentTaken → shop: Order\.Receive — не дошло; последняя подтверждённая стадия: брокер \(тема billing\.payment, раздел \d, смещение 0\): shop его не обработал$/);
  assert.match(find(r, 'refused').problems.join('\n'), /отказ NotFound, а в then\.refused его нет/);
  assert.ok(find(r, 'down').diagnostics.offsets.shop.shop.length);
  assert.deepEqual(await leftovers(r.result.run.id), ['', '']);
});

// соседние числа за 2^53: ошибка в одну единицу видна, а верное значение доходит по всей цепочке — вызов, outbox, брокер, получатель, база
test('целые за 2^53: ожидание сверяется точно, значение не теряется в обмене и при повторе', { skip }, async () => {
  const A = '9007199254740992', B = '9007199254740993', MIN = '-9223372036854775808';
  writeFileSync(join(root, 'big-seed.sql'), `INSERT INTO orders (id, status, total, paid) VALUES ('o-seed', 'New', ${B}, 0);`);   // в базе — цифры SQL, без HTTP
  const exact = (id: string, sent: string, want: string) => `  - id: ${id}
    steps:
      - { call: shop.Order.Open, actor: Clerk, args: { total: ${sent} }, as: order }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: 10 }, as: payment }
    then:
      records: [{ record: shop.Order, id: $order, fields: { status: New, total: ${want} } }]
      effects: [{ command: shop.Order.Receive, count: 1 }, { command: depot.Parcel.Prepare, count: 0 }]
`, opened = (id: string, total: string) => `  - id: ${id}
    steps: [{ call: shop.Order.Open, actor: Clerk, args: { total: ${total} }, as: order }]
    then: { records: [{ record: shop.Order, id: $order, fields: { total: ${total} } }, { record: shop.Order, id: o-seed, fields: { total: ${B} } }] }
`;
  const dir = join(root, 'big-run'), r = await run(file('big.yaml', exact('wrong/number', `"${A}"`, B) + exact('wrong/text', B, `"${A}"`) + exact('right/number', `"${A}"`, A) + exact('right/text', B, `"${B}"`) + opened('low/edge', `-${B}`) + opened('low/int64', MIN) + `  - id: chain
    steps:
      - { call: shop.Order.Open, actor: Clerk, args: { total: ${B} }, as: order }
      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: $order, amount: ${B} }, as: payment }
      - { redeliver: shop }
    then:
      records: [{ record: billing.Payment, id: $payment, fields: { amount: ${B} } }, { record: shop.Order, id: $order, fields: { status: Paid, paid: ${B} } }]
      effects: [{ command: shop.Order.Receive, count: 1 }, { command: depot.Parcel.Prepare, count: 1 }]
`, 'services:\n  billing: { dir: billing-big }\n  shop: { dir: shop-big, seed: big-seed.sql }\n  depot: { dir: depot }\n'), '--report-dir', dir);
  assert.deepEqual([r.code, r.diagnostics.map(d => [d.code, d.scenario])], [1, [['e2e.failed', 'wrong/number'], ['e2e.failed', 'wrong/text']]], JSON.stringify(r.diagnostics));
  const why = (id: string) => find(r, id).problems.map((p: string) => p.replace(/Order \S+/, 'Order …'));
  assert.deepEqual([why('wrong/number'), why('wrong/text')], [[`shop: Order … total — ожидалось ${B}, стало ${A}`], [`shop: Order … total — ожидалось ${A}, стало ${B}`]]);
  assert.match(readFileSync(join(dir, 'services.json'), 'utf8'), new RegExp(`ожидалось ${B}, стало ${A}`));
});

// журнал прежней версии — исходными записями: ключи с одним номером и с отправителем, номера событий billing идут с 1
const SEED = `INSERT INTO orders (id, status, total, paid) VALUES ('o-1', 'New', 100, 1), ('o-2', 'New', 100, 2);
INSERT INTO journal (actor_id, actor_role, command, aggregate, aggregate_id, outcome, changes, events, created, request_key) VALUES
  ('kafka:payments', 'System', 'Receive', 'Order', 'o-1', 'ok', '{}', '[]', '[]', 'kafka:payments:1'),
  ('kafka:payments', 'System', 'Receive', 'Order', 'o-1', 'ok', '{}', '[]', '[]', 'kafka:payments:billing#1'),
  ('kafka:payments', 'System', 'Receive', 'Order', 'o-2', 'ok', '{}', '[]', '[]', 'kafka:payments:billing#2');`;
const take = (order: string, amount: number, as: string) => `      - { call: billing.Payment.Take, actor: Clerk, args: { orderId: ${order}, amount: ${amount} }, as: ${as} }\n`;
const paid = (id: string, n: number) => `{ record: shop.Order, id: ${id}, fields: { paid: ${n} } }`;
test('спорная доставка: решения yes, no и выбор записи остаются после перезапуска и повтора; ошибка решения видна', { skip }, async () => {
  writeFileSync(join(root, 'shop-seed.sql'), SEED);
  const r = await run(file('unclear.yaml', `  - id: unclear/decided
    steps:
${take('o-1', 10, 'first')}${take('o-2', 20, 'second')}      - { resolve: shop.payments, of: $first, repeat: yes, entry: "kafka:payments:billing#1" }
      - { redeliver: shop }
      - { resolve: shop.payments, of: $second, event: PaymentTaken, repeat: no }
      - { redeliver: shop }
      - { stop: shop }
      - { start: shop }
    then:
      records: [${paid('o-1', 1)}, ${paid('o-2', 22)}]
      effects: [{ command: shop.Order.Receive, count: 1 }]
      repeated: [{ command: shop.Order.Receive, count: 1 }]
  - id: unclear/two
    title: Прежних записей две, а какая — не сказано
    steps:
${take('o-1', 10, 'first')}      - { resolve: shop.payments, repeat: yes }
  - id: unclear/which
    steps:
${take('o-1', 10, 'first')}${take('o-2', 20, 'second')}      - { resolve: shop.payments, repeat: no }
  - id: unclear/entry
    steps:
${take('o-1', 10, 'first')}      - { resolve: shop.payments, repeat: yes, entry: "kafka:payments:9" }
  - id: unclear/none
    steps:
${take('nobody', 10, 'first')}      - { resolve: shop.payments, repeat: no }
  - id: unclear/left
    steps:
${take('o-1', 10, 'first')}`, 'services:\n  billing: { dir: billing }\n  shop: { dir: shop, seed: shop-seed.sql }\n'));
  const of = (id: string) => find(r, id).problems.join('\n');
  assert.deepEqual([find(r, 'unclear/decided').problems, find(r, 'unclear/decided').notes, r.result.scenarios.map((x: any) => x.status)], [[], [], ['passed', 'failed', 'failed', 'failed', 'failed', 'failed']], JSON.stringify(r.diagnostics));
  assert.deepEqual(find(r, 'unclear/decided').events.map((e: any) => [e.copies, e.deliveries[0].stage, e.deliveries[0].runs, e.deliveries[0].repeat?.key]), [[1, 'repeat', 0, 'kafka:payments:billing#1'], [1, 'done', 1, undefined]]);
  assert.match(of('unclear/two'), /после решения yes сообщение отложено снова — RepeatUnclear/);
  assert.match(of('unclear/which'), /отложенных сообщений 2 — уточните of или event: PaymentTaken \(of: /);
  assert.match(of('unclear/entry'), /нет выполненной команды под ключом kafka:payments:9; есть kafka:payments:1, kafka:payments:billing#1/);
  assert.match(of('unclear/none'), /сообщения с отказом RepeatUnclear нет; PaymentTaken — отказ NotFound/);
  assert.match(of('unclear/left'), /отказ RepeatUnclear, а в then\.refused его нет/);
  assert.deepEqual(await leftovers(r.result.run.id), ['', '']);
});

test('сервис прежней версии SpecScript обновлён: повтор темы спорен, решение остаётся; остановка между записью команды и закреплением места', { skip: skip || !hasOld && `нет тега ${OLD} (git fetch --tags)` }, async () => {
  const tools = join(root, 'tools-old');
  mkdirSync(tools);
  await exec('bash', ['-c', 'git -C "$1" archive "$2" tools/specscript | tar -x --strip-components=2 -C "$3"', '-', join(TOOLS, '../..'), OLD, tools]);
  symlinkSync(join(TOOLS, 'node_modules'), join(tools, 'node_modules'), 'dir');
  await project('shop-old', 'shop', SHOP, PAYMENTS, tools);
  const open = '      - { call: shop.Order.Open, actor: Clerk, args: { total: 9 }, as: order }\n';
  const r = await run(file('old.yaml', `  - id: old/upgraded
    steps:
${open}${take('$order', 4, 'first')}      - { upgrade: shop }
      - { redeliver: shop }
      - { resolve: shop.payments, of: $first, repeat: yes }
      - { redeliver: shop }
${take('$order', 5, 'second')}    then:
      records: [{ record: shop.Order, id: $order, fields: { status: Paid, paid: 9 } }]
      effects: [{ command: shop.Order.Receive, count: 2 }]
      repeated: [{ command: shop.Order.Receive }]
  - id: old/wrong
    title: Повтор назван новым сообщением — команда выполнена второй раз
    steps:
${open}${take('$order', 4, 'first')}      - { upgrade: shop }
      - { redeliver: shop }
      - { resolve: shop.payments, repeat: no }
  - id: crash
    steps:
${open}      - { upgrade: shop }
      - { stop: shop }
${take('$order', 9, 'first')}      - { crash: shop }
      - { start: shop }
      - { redeliver: shop }
    then:
      records: [{ record: shop.Order, id: $order, fields: { status: Paid, paid: 9 } }]
      effects: [{ command: shop.Order.Receive, count: 1 }]
  - id: crash/empty
    steps:
${open}      - { stop: shop }
      - { crash: shop }
`, 'services:\n  billing: { dir: billing }\n  shop: { dir: shop-old, next: shop }\n'));
  assert.deepEqual([find(r, 'old/upgraded')?.problems, find(r, 'crash')?.problems, r.result.scenarios?.map((x: any) => x.status)], [[], [], ['passed', 'failed', 'passed', 'failed']], JSON.stringify(r.diagnostics));
  const [first] = find(r, 'old/upgraded').events;
  assert.deepEqual([first.deliveries[0].stage, first.deliveries[0].runs, first.deliveries[0].version, first.deliveries[0].repeat.key], ['done', 1, 'now', 'kafka:payments:billing#1']);
  assert.match(find(r, 'old/wrong').problems.join('\n'), /команда выполнена 2 раза по одному сообщению/);
  const { crash } = find(r, 'crash').steps.find((s: any) => s.kind === 'crash');
  assert.ok(crash.committed <= crash.offset && Number(crash.journal) > 0, JSON.stringify(crash));
  assert.match(find(r, 'crash/empty').problems.join('\n'), /ни одна команда по сообщению не выполнена/);
  assert.deepEqual(await leftovers(r.result.run.id), ['', '']);
});

test('прогон прерван через команду specscript: она ждёт уборки, код — не 0, соседний прогон цел', { skip }, async () => {
  const path = file('stop.yaml', OK), neighbour = run(path), p = spawn(process.execPath, [BIN, 'e2e', '--services', path, '--json'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  p.stdout.setEncoding('utf8').on('data', b => { out += b; }); p.stderr.setEncoding('utf8').on('data', b => { err += b; });
  const done = new Promise<number | null>(r => p.on('close', r));
  for (const end = Date.now() + 60_000; !err.includes('Сборка');) { assert.ok(Date.now() < end, err); await new Promise(r => setTimeout(r, 50)); }
  p.kill('SIGTERM');
  assert.equal(await done, 1);
  const { ok, result } = JSON.parse(out);
  assert.deepEqual([ok, result.run.interrupted, result.run.cleanup, await leftovers(result.run.id)], [false, true, { status: 'done' }, ['', '']]);
  assert.equal((await neighbour).code, 0);
});

test('прогон убит: базы и брокер удаляет помощник', { skip }, async () => {
  const p = spawn(process.execPath, [join(TOOLS, 'src/e2e-services.ts'), '--services', file('kill.yaml', OK)], { cwd: root, env: { ...process.env, SPEC_TOOLS: TOOLS }, stdio: ['ignore', 'pipe', 'pipe'] });
  const mine = async () => (await exec('docker', ['ps', '-a', '--filter', `name=spec-e2e-kafka-${p.pid}-`, '--format', '{{.Names}}'])).stdout.trim();
  const bases = async () => (await exec('docker', ['exec', 'spec-pg', 'psql', '-U', 'spec', '-d', 'spec', '-tAc', `SELECT datname FROM pg_database WHERE datname LIKE 'spec\\_e2e\\_${p.pid}\\_%'`])).stdout.trim();
  const until = async (f: () => Promise<boolean>, what: string) => { for (const end = Date.now() + 60_000; !await f();) { assert.ok(Date.now() < end, what); await new Promise(r => setTimeout(r, 100)); } };
  await until(async () => await bases() !== '', 'базы созданы');
  p.kill('SIGKILL');
  await until(async () => await bases() === '' && await mine() === '', 'базы и брокер удалены');
});
});

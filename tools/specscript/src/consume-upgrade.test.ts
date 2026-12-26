// node --test: обновление получателя Kafka с журналом прежней версии (R2 плана 1.70). Сервис собран инструментами прежнего выпуска
// и берёт сообщения, потом кандидат продолжает с той же базой и той же группой. До 1.69.0 в ключе журнала нет отправителя, до
// 1.71.0 его нет у сообщений, где отправитель себя не назвал. Нужны Docker, SPEC_KAFKA_BROKERS и локальные теги выпусков.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { TOOLS, brokers, build, buildProbe, exec, post, sql, start, stop, until, type Model, type Service } from './service-stand.suite.ts';

const FORMER = ['1.68.0', '1.70.0'], hasTags = () => FORMER.every(v => spawnSync('git', ['-C', TOOLS, 'rev-parse', '-q', '--verify', `refs/tags/v${v}`]).status === 0);
const skip = !brokers ? 'нужен SPEC_KAFKA_BROKERS (scripts/kafka.sh)' : !hasTags() && `нет тегов ${FORMER.join(', ')} (git fetch --tags)`;
const run = `up${process.pid}${Date.now().toString(36)}`;
type Line = { version: string; topics: string[]; model: (more: string) => Model; group: string; old: Service; next: Service; bound: Service; order: string };
const model = (id: string) => (more: string): Model => ({ source: `${id}-shop`, events: `  consume:
    payments: { topic: ${id}.pay, group: ${id}, message: Paid, command: Order.Receive, record: orderId, format: envelope, errors: ${id}.err${more} }
    imports: { topic: ${id}.new, group: ${id}, message: Asked, command: Order.Import, format: envelope, errors: ${id}.err${more} }
`, tsp: `enum Actor { Clerk, System }
@message model Paid { orderId: string; amount: int64; }
@message model Asked { total: int64; }
@event model OrderPaid { orderId: string; }
@error model TooMuch {}
enum OrderStatus { New }
@aggregate @initial(OrderStatus.New)
@sample(#{ id: "o-1", total: 10, paid: 0 })
model Order { id: string; @status status: OrderStatus; total: int64; paid: int64; }
@commands(Order) interface OrderCommands {
  @by(Actor.Clerk) @factory(#{}) @branch(#{ set: #{ total: "input.total", paid: "0" }, emits: #[] })
  Open(total: int64): Order;
  @by(Actor.System) @factory(#{}) @branch(#{ set: #{ total: "input.total", paid: "0" }, emits: #[] })
  Import(total: int64): Order;
  @by(Actor.System) @from(OrderStatus.New) @guard("self.paid + input.amount <= self.total", TooMuch)
  @branch(#{ set: #{ paid: "self.paid + input.amount" }, emits: #["OrderPaid"] })
  Receive(amount: int64): void;
}` });

const lines: Line[] = [];
let root = '', probe: Awaited<ReturnType<typeof buildProbe>>;
before(async () => {
  if (skip) return;
  root = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-upgrade-')));
  lines.push(...await Promise.all(FORMER.map(async (version, i): Promise<Line> => {
    const tools = join(root, `tools-${version}`), id = `${run}-${i}`, dir = (n: string) => join(root, `${n}${i}`), m = model(id);
    mkdirSync(tools);
    await exec('bash', ['-c', 'git -C "$1" archive "v$2" tools/specscript | tar -x --strip-components=2 -C "$3"', '-', join(TOOLS, '../..'), version, tools]);
    symlinkSync(join(TOOLS, 'node_modules'), join(tools, 'node_modules'), 'dir');
    const old = await build(root, 'shop', m(''), { tools, dir: dir('old') });
    const [next, bound] = await Promise.all([build(root, 'shop', m(''), { dir: dir('next'), keep: true }), build(root, 'shop', m(', formerSource: A'), { dir: dir('bound'), keep: true })]);
    return { version, topics: [`${id}.pay`, `${id}.new`, `${id}.err`], model: m, group: id, old, next: { ...next, db: old.db }, bound: { ...bound, db: old.db }, order: '' };
  })));
  probe = await buildProbe(root, lines[1].next);
  await probe('create', ...lines.flatMap(l => l.topics));
});
after(async () => {
  if (skip) return;
  const all = lines.flatMap(l => [l.old, l.next, l.bound]);
  await Promise.all(all.map(stop));
  await exec('bash', [join(TOOLS, 'scripts/pg.sh'), 'drop', ...all.map(s => s.dir)]).catch(() => {});
  for (const l of lines) await probe?.('delete', l.group, ...l.topics).catch(() => {});
  if (root) rmSync(root, { recursive: true, force: true });
});

const envelope = (source: string | undefined, data: unknown, time?: string) => JSON.stringify({ ...(source ? { source } : {}), ...(time ? { time } : {}), type: 'X', data });
for (const [i, version] of FORMER.entries()) test(`обновление с ${version}: спорное сообщение отложено, а не потеряно и не выполнено дважды; оба решения; известный прежний отправитель`, { skip }, async () => {
  const l = lines[i], [pay, ask, err] = l.topics, end: Record<string, number> = { [pay]: 0, [ask]: 0 };
  const send = async (t: string, id: string, value: string, headers: Record<string, string> = {}) => { await probe('send', t, JSON.stringify({ id, ...headers }), value); if (t in end) end[t]++; };
  const caught = (s: Service) => until('темы прочитаны', async () => (await Promise.all([pay, ask].map(async t => !end[t] || (await probe('offset', l.group, t))[0] === end[t]))).every(Boolean), () => s.log.slice(-1500));
  const again = async (from: Service, to: Service) => { await stop(from); for (const t of [pay, ask]) await probe('rewind', l.group, t); await start(to); await caught(to); };
  // состояние: оплачено, заказов из темы, успешных команд системы, событий в outbox или уже отданных — по журналу
  const state = async () => { const [paid, made, ok, events] = (await sql(l.old, `SELECT (SELECT paid FROM orders WHERE id = '${l.order}') || ' ' || (SELECT count(*) FROM orders WHERE id <> '${l.order}') || ' ' || count(*) || ' ' || COALESCE(sum(jsonb_array_length(events)), 0) FROM journal WHERE outcome = 'ok' AND request_key IS NOT NULL`)).split(' ').map(Number); return { paid, made, ok, events }; };
  const errors = async () => (await probe('read', err)).map((m: any) => `${m.headers['source-topic'].split('.').at(-1)} ${m.value.source ?? '-'}#${m.id} ${m.error}`);
  const keys = async () => (await sql(l.old, "SELECT string_agg(request_key, ' ' ORDER BY request_key) FROM journal WHERE outcome = 'ok' AND request_key IS NOT NULL"));

  // прежняя версия: названный A и безымянный, обычная команда и фабрика
  await start(l.old);
  l.order = (await post(l.old, '/orders', { total: 1000 })).id;
  const paid = (amount: number) => ({ orderId: l.order, amount });
  await send(pay, '7', envelope('A', paid(1)));
  await send(ask, '7', envelope('A', { total: 5 }));
  await send(pay, '9', envelope(undefined, paid(10)));
  await caught(l.old);
  assert.deepEqual(await state(), { paid: 11, made: 1, ok: 3, events: 2 });
  assert.equal(await keys(), i ? 'kafka:imports:A#7 kafka:payments:9 kafka:payments:A#7' : 'kafka:imports:7 kafka:payments:7 kafka:payments:9');

  // кандидат, прежний отправитель не указан. Те же сообщения приходят снова: команда выполнена, а место не закреплено
  await again(l.old, l.next);
  assert.deepEqual(await state(), { paid: 11, made: 1, ok: 3, events: 2 }, 'второго эффекта нет');
  const first = i ? ['pay -#9 RepeatUnclear'] : ['new A#7 RepeatUnclear', 'pay -#9 RepeatUnclear', 'pay A#7 RepeatUnclear'];
  assert.deepEqual((await errors()).sort(), first);
  // новый отправитель с тем же номером: 1.69 и новее записали A под его именем, и спорить не о чем
  await send(pay, '7', envelope('B', paid(100)));
  await send(ask, '7', envelope('B', { total: 6 }));
  await caught(l.next);
  const doubt = i ? [] : ['new B#7 RepeatUnclear', 'pay B#7 RepeatUnclear'];
  assert.deepEqual((await errors()).sort(), [...first, ...doubt].sort());
  assert.deepEqual(await state(), i ? { paid: 111, made: 2, ok: 5, events: 3 } : { paid: 11, made: 1, ok: 3, events: 2 });

  if (!i) {
    // решение человека: сообщение из темы ошибок — снова в исходную, с прежним id. specscript-repeat: no — новое, yes — повтор
    const kept = (await probe('read', err)) as any[], resend = async (source: string, repeat: string) => { for (const m of kept.filter(m => m.value.source === source)) await send(m.headers['source-topic'], m.id, JSON.stringify(m.value), { ...m.headers, 'specscript-repeat': repeat }); };
    await resend('B', 'no');
    await resend('A', 'yes');
    await caught(l.next);
    assert.deepEqual(await state(), { paid: 111, made: 2, ok: 5, events: 3 }, 'B выполнен, A — нет');
    assert.equal((await errors()).length, 5, 'новых отложенных нет');
    // после решения сообщение B и без него узнаётся по точному ключу
    await send(pay, '7', envelope('B', paid(100)));
    await send(ask, '7', envelope('B', { total: 6 }));
    await caught(l.next);
    assert.deepEqual([await state(), (await errors()).length], [{ paid: 111, made: 2, ok: 5, events: 3 }, 5]);
  }
  // событие заведомо позже прежней записи — другое
  await send(pay, '9', envelope('C', paid(200), new Date(Date.now() + 3600_000).toISOString()));
  await caught(l.next);
  assert.equal((await state()).paid, 311);

  // прежний отправитель указан: вся тема снова. A узнан и по прежнему ключу, остальные — не A: безымянный №9 выполняется под своим
  const before = (await errors()).length;
  await again(l.next, l.bound);
  assert.deepEqual([(await state()).paid, (await state()).made, (await errors()).length], [321, 2, before]);
  await send(pay, '7', envelope('A', paid(1)));
  await send(ask, '7', envelope('D', { total: 7 }));
  await again(l.bound, l.bound);
  assert.deepEqual([(await state()).paid, (await state()).made, (await errors()).length], [321, 3, before]);
});

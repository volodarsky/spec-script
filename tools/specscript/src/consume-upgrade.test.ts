// node --test: обновление получателя Kafka с журналом прежней версии (R2 плана 1.70, R1 и R3 плана 1.78). Сервис собран
// инструментами прежнего выпуска (или нескольких подряд) и берёт сообщения, потом кандидат продолжает с той же базой и группой.
// До 1.69.0 в ключе журнала нет отправителя, до 1.71.0 его нет у сообщений, где отправитель себя не назвал, а до 1.80.0 ключ «B#7» —
// и номер 7 от B, и номер «B#7». Нужны Docker, SPEC_KAFKA_BROKERS и локальные теги выпусков.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { TOOLS, brokers, build, buildProbe, exec, post, sql, start, stop, until, type Model, type Service } from './service-stand.suite.ts';

const PATHS = [['1.68.0'], ['1.70.0'], ['1.78.0'], ['1.68.0', '1.70.0', '1.78.0']], FORMER = [...new Set(PATHS.flat())];
const hasTags = () => FORMER.every(v => spawnSync('git', ['-C', TOOLS, 'rev-parse', '-q', '--verify', `refs/tags/v${v}`]).status === 0);
const skip = !brokers ? 'нужен SPEC_KAFKA_BROKERS (scripts/kafka.sh)' : !hasTags() && `нет тегов ${FORMER.join(', ')} (git fetch --tags)`;
const run = `up${process.pid}${Date.now().toString(36)}`;
type Line = { topics: string[]; group: string; old: Service[]; next: Service; bound: Service };
const model = (id: string) => (more = '', sub = ''): Model => ({ source: `${id}-shop`, events: `  consume:
    payments: { topic: ${id}.pay, group: ${id}${sub}, message: Paid, command: Order.Receive, record: orderId, format: envelope, errors: ${id}.err${sub}${more} }
    imports: { topic: ${id}.new, group: ${id}${sub}, message: Asked, command: Order.Import, format: envelope, errors: ${id}.err${sub}${more} }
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
  const tools = Object.fromEntries(await Promise.all(FORMER.map(async v => {
    const dir = join(root, `tools-${v}`);
    mkdirSync(dir);
    await exec('bash', ['-c', 'git -C "$1" archive "v$2" tools/specscript | tar -x --strip-components=2 -C "$3"', '-', join(TOOLS, '../..'), v, dir]);
    symlinkSync(join(TOOLS, 'node_modules'), join(dir, 'node_modules'), 'dir');
    return [v, dir];
  })));
  // по пути за раз: сборок двенадцать, а машина одна
  for (const [i, path] of PATHS.entries()) {
    const id = `${run}-${i}`, m = model(id), dir = (n: string) => join(root, `${n}${i}`);
    const [next, bound, ...old] = await Promise.all([build(root, 'shop', m(), { dir: dir('next'), keep: true }), build(root, 'shop', m(', formerSource: A, formerIds: plain', '.b'), { dir: dir('bound'), keep: true }),
      ...path.map((v, k) => build(root, 'shop', m(), { tools: tools[v], dir: dir(`old${k}-`), keep: k > 0 }))]);
    lines.push({ topics: [`${id}.pay`, `${id}.new`, `${id}.err`, `${id}.err.b`], group: id, old: old.map(s => ({ ...s, db: old[0].db })), next: { ...next, db: old[0].db }, bound });
  }
  probe = await buildProbe(root, lines[0].next);
  await probe('create', ...lines.flatMap(l => l.topics));
});
after(async () => {
  if (skip) return;
  const all = lines.flatMap(l => [...l.old, l.next, l.bound]);
  await Promise.all(all.map(stop));
  await exec('bash', [join(TOOLS, 'scripts/pg.sh'), 'drop', ...all.map(s => s.dir)]).catch(() => {});
  for (const l of lines) { await probe?.('delete', `${l.group}.b`).catch(() => {}); await probe?.('delete', l.group, ...l.topics).catch(() => {}); }
  if (root) rmSync(root, { recursive: true, force: true });
});

const envelope = (source: string | undefined, data: unknown, time?: string) => JSON.stringify({ ...(source ? { source } : {}), ...(time ? { time } : {}), type: 'X', data });
for (const [i, path] of PATHS.entries()) test(`обновление с ${path.join(' → ')}: спорное сообщение отложено, а не потеряно и не выполнено дважды; решение человека остаётся; известный прежний отправитель`, { skip }, async () => {
  const l = lines[i], [pay, ask, err, errBound] = l.topics, end: Record<string, number> = { [pay]: 0, [ask]: 0 }, last = l.old.at(-1)!;
  const send = async (t: string, id: string | undefined, value: string, headers: Record<string, string> = {}) => { await probe('send', t, JSON.stringify({ ...headers, ...(id ? { id } : {}) }), value); end[t]++; };
  const caught = (s: Service, group = l.group) => until('темы прочитаны', async () => (await Promise.all([pay, ask].map(async t => !end[t] || (await probe('offset', group, t))[0] === end[t]))).every(Boolean), () => s.log.slice(-1500));
  // обе темы снова: команда выполнена, а место не закреплено
  const again = async (from: Service, to: Service, group = l.group) => { await stop(from); for (const t of [pay, ask]) await probe('rewind', group, t); await start(to); await caught(to, group); };
  // состояние: оплачено, заказов из темы, успешных команд системы, событий, подтверждённых повторов
  let order = '';
  const state = async (s: Service) => (await sql(s, `SELECT concat_ws(' ', (SELECT paid FROM orders WHERE id = '${order}'), (SELECT count(*) FROM orders WHERE id <> '${order}'), count(*) FILTER (WHERE outcome = 'ok'), COALESCE(sum(jsonb_array_length(events)) FILTER (WHERE outcome = 'ok'), 0), count(*) FILTER (WHERE outcome = 'ok:repeat')) FROM journal WHERE request_key IS NOT NULL`)).split(' ').map(Number);
  const kept = async (t = err) => (await probe('read', t)) as any[], name = (m: any) => `${m.headers['source-topic'].split('.').at(-1)} ${m.value.source ?? '-'}#${m.headers.id ?? ''} ${m.error}`;
  const paid = (amount: number) => ({ orderId: order, amount });

  // прежние версии по очереди: названный A и безымянный; первая — ещё фабрика и сообщение без номера
  await start(l.old[0]);
  order = (await post(l.old[0], '/orders', { total: 100_000 })).id;
  const want = { paid: 0, made: 1, ok: 0, events: 0 }, now = (repeats: number, w = want) => [w.paid, w.made, w.ok, w.events, repeats];
  const took = (amount: number) => { want.paid += amount; want.ok++; want.events++; };
  for (const [k, s] of l.old.entries()) {
    if (k) { await stop(l.old[k - 1]); await start(s); }
    const n = k || '';
    await send(pay, `${n}7`, envelope('A', paid(1))); took(1);
    await send(pay, `${n}9`, envelope(undefined, paid(10))); took(10);
    if (!k) {
      await send(ask, '7', envelope('A', { total: 5 })); want.ok++;
      await send(pay, undefined, envelope('A', paid(100))); took(100);
    }
    await caught(s);
  }
  assert.deepEqual(await state(last), now(0));
  const old = want.ok, place = `kafka:payments:${pay}/0/2`;
  const KEYS: Record<string, string[]> = { '1.68.0': ['imports:7', 'payments:7', 'payments:9'], '1.70.0': ['imports:A#7', 'payments:9', 'payments:A#7'], '1.78.0': ['imports:A#7', 'payments:#9', 'payments:A#7'] };
  if (path.length === 1) assert.deepEqual((await sql(last, "SELECT string_agg(request_key, ' ' ORDER BY request_key COLLATE \"C\") FROM journal WHERE outcome = 'ok' AND request_key IS NOT NULL")).split(' '), [...KEYS[path[0]].map(k => `kafka:${k}`), place].sort());

  // прошлое известно (formerSource: A, formerIds: plain): копия базы, своя группа — обе темы с начала. Всё, кроме безымянных без
  // отправителя в прежнем ключе, — повторы (безымянный здесь не от A: утверждение профиля о нём неверно, и он выполняется)
  await stop(last);
  for (const q of [`DROP DATABASE ${l.bound.db}`, `CREATE DATABASE ${l.bound.db} TEMPLATE ${last.db}`]) await exec('docker', ['exec', 'spec-pg', 'psql', '-U', 'spec', '-d', 'postgres', '-qc', q]);
  await start(l.bound); await caught(l.bound, `${l.group}.b`);
  const lost = path.filter(v => v !== '1.78.0').length, bound = now(old - lost, { paid: want.paid + 10 * lost, made: 1, ok: old + lost, events: want.events + lost });
  assert.deepEqual(await state(l.bound), bound);
  await again(l.bound, l.bound, `${l.group}.b`);
  assert.deepEqual([await state(l.bound), (await kept(errBound)).length], [bound, 0]);
  await stop(l.bound);

  // номер «B#8» без отправителя — у прежней версии; у неё же до 1.71.0 это и ключ номера 8 от B
  await start(last);
  await send(pay, 'B#8', envelope(undefined, paid(1000))); took(1000);
  await caught(last);
  // кандидат, о прошлом ничего не сказано: всё принятое прежде спорно, эффекта нет
  await again(last, l.next);
  assert.deepEqual(await state(l.next), now(0), 'второго эффекта нет');
  const first = await kept();
  assert.deepEqual(first.map(name).sort(), [...path.flatMap((_, k) => [`pay -#${k || ''}9 RepeatUnclear`, `pay A#${k || ''}7 RepeatUnclear`]), 'new A#7 RepeatUnclear', 'pay A# RepeatUnclear', 'pay -#B#8 RepeatUnclear'].sort());
  assert.match(first[0].headers['error-detail'], /запись журнала \d+ под ключом kafka:/);
  // новый отправитель: спорно только то, что прежний ключ не отличает
  await send(pay, '7', envelope('B', paid(2)));
  await send(ask, '7', envelope('B', { total: 6 }));
  await send(pay, '8', envelope('B', paid(4)));
  await caught(l.next);
  const doubt = [...(path[0] === '1.68.0' ? ['new B#7 RepeatUnclear', 'pay B#7 RepeatUnclear'] : []), ...(path.at(-1) === '1.78.0' ? [] : ['pay B#8 RepeatUnclear'])];
  if (path[0] !== '1.68.0') { took(2); want.made++; want.ok++; }
  if (path.at(-1) === '1.78.0') took(4);
  const all = await kept();
  assert.deepEqual([await state(l.next), all.slice(first.length).map(name).sort()], [now(0), doubt]);

  // решение человека: сообщение из темы ошибок — снова в исходную, с прежними заголовками. no — новое, yes — повтор
  const resend = async (which: (m: any) => boolean, repeat: string) => { for (const m of all.filter(which)) await send(m.headers['source-topic'], undefined, JSON.stringify(m.value), { ...m.headers, 'specscript-repeat': repeat }); };
  const isB = (m: any) => m.value.source === 'B', isRepeat = (m: any) => !isB(m);
  // опечатка в решении — не решение: команда не выполняется, сообщение отложено с прежним местом, и вернуть можно его
  const noId = all.findIndex(m => !m.headers.id), typo = (m: any) => m === all[noId] || m.value.source === 'A' && m.headers.id === '7' && m.headers['source-topic'] === pay;
  assert.ok(noId >= 0);
  await resend(typo, 'no:garbage');
  await caught(l.next);
  const returned = (await kept()).slice(all.length);
  assert.deepEqual([await state(l.next), returned.map(name).sort()], [now(0), ['pay A# InvalidInput', 'pay A#7 InvalidInput']]);
  for (const m of returned) {
    const i = all.findIndex(x => x.headers.id === m.headers.id && x.value.source === m.value.source && x.headers['source-topic'] === pay);
    assert.deepEqual([m.headers['specscript-repeat'], m.headers['source-offset']], [undefined, all[i].headers['source-offset']]);
    assert.match(m.headers['error-detail'], /^specscript-repeat: /);
    all[i] = m;
  }
  await resend(isB, 'no');
  await resend(isRepeat, 'yes');
  await caught(l.next);
  if (path[0] === '1.68.0') { took(2); want.made++; want.ok++; }
  if (path.at(-1) !== '1.78.0') took(4);
  assert.deepEqual([await state(l.next), (await kept()).length], [now(first.length), all.length + returned.length], 'B выполнен, остальные — нет');
  // копии с опечаткой при повторном чтении отклоняются снова, решения они не отменяют
  // решения остались: обе темы с начала — исходные сообщения без решения и возвращённые, после перезапуска, и поздний отказ от решения
  await again(l.next, l.next);
  assert.deepEqual([await state(l.next), (await kept()).length], [now(first.length), all.length + 2 * returned.length]);
  await resend(isRepeat, 'no');
  await resend(isB, 'yes');
  await caught(l.next);
  assert.deepEqual([await state(l.next), (await kept()).length], [now(first.length), all.length + 2 * returned.length]);
  // событие заведомо позже прежней записи — другое
  await send(pay, '9', envelope('C', paid(200), new Date(Date.now() + 3600_000).toISOString())); took(200);
  await caught(l.next);
  assert.deepEqual(await state(l.next), now(first.length));

  if (path.join() !== '1.78.0') return;
  // откат: группа дочитала до конца — прежняя версия продолжает; тему перечитали — она не знает новых ключей и выполняет ещё раз
  await stop(l.next); await start(last);
  await send(pay, '10', envelope('A', paid(1))); took(1);
  await caught(last);
  assert.deepEqual(await state(last), now(first.length));
  await again(last, last);
  assert.equal((await state(last))[0], want.paid + 200 + 2 + 4 + 3 * 100, 'точка невозврата: C#9, B#7, B#8 и три возвращённые копии сообщения без номера');
});

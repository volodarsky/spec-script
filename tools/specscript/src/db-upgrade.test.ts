// node --test: сервис прежнего выпуска записал данные и журнал, кандидат продолжает с той же базой (D4 плана 1.89), и обратно.
// Одна и та же программа — против кода обоих выпусков: повтор по ключу прежнего выпуска возвращает прежний итог, эффект один,
// записи и журнал читаются одинаково, схема не меняется. Обмен через Kafka — consume-upgrade.test.ts. Нужны Go, Docker и теги выпусков.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { TOOLS, build, exec, sql, type Model, type Service } from './service-stand.suite.ts';

const git = (...a: string[]) => spawnSync('git', ['-C', TOOLS, ...a], { encoding: 'utf8' });
// последний выпуск до этого кода: на самом выпуске — предыдущий
const LAST = git('tag', '-l', 'v1.*', '--sort=-v:refname', '--no-contains', 'HEAD').stdout.split('\n').find(t => /^v\d+\.\d+\.\d+$/.test(t))?.slice(1);
const FORMER = [...new Set(['1.68.0', ...(LAST ? [LAST] : [])])];
const skip = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', 'spec-pg'], { encoding: 'utf8' }).stdout.trim() !== 'true' ? 'нет контейнера spec-pg (scripts/pg.sh)'
  : (!LAST || FORMER.some(v => git('rev-parse', '-q', '--verify', `refs/tags/v${v}`).status !== 0)) && `нет тегов ${FORMER.join(', ')} (git fetch --tags)`;
const root = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-db-upgrade-'))), made: Service[] = [];
after(async () => { await exec('bash', [join(TOOLS, 'scripts/pg.sh'), 'drop', ...made.map(s => s.dir)]).catch(() => {}); rmSync(root, { recursive: true, force: true }); });

const MODEL: Model = { source: 'shop', events: '', tsp: `enum Actor { Clerk }
@event model OrderPaid { orderId: string; @bigint amount: int64; }
@error model TooMuch {}
enum OrderStatus { New, Paid }
@aggregate @initial(OrderStatus.New)
@sample(#{ id: "1", total: 10, paid: 0, due: "2026-01-02T03:04:05Z", tags: #["a"] })
model Order { id: string; @status status: OrderStatus; @bigint total: int64; @bigint paid: int64; due: utcDateTime; tags: string[]; note?: string; }
@commands(Order) interface OrderCommands {
  @by(Actor.Clerk) @factory(#{}) @branch(#{ set: #{ total: "input.total", paid: "0", due: "input.due", tags: "input.tags" }, emits: #[] })
  Open(@bigint total: int64, due: utcDateTime, tags: string[]): Order;
  @by(Actor.Clerk) @from(OrderStatus.New) @guard("self.paid + input.amount <= self.total", TooMuch)
  @branch(#{ when: "self.paid + input.amount == self.total", to: OrderStatus.Paid, set: #{ paid: "self.paid + input.amount" }, emits: #["OrderPaid"] })
  @branch(#{ when: "self.paid + input.amount < self.total", set: #{ paid: "self.paid + input.amount" }, emits: #["OrderPaid"] })
  Pay(@bigint amount: int64): void;
}` };
// команды по строке JSON на входе; ответ — строка JSON: созданное, запись, журнал или код отказа
const WORKER = String.raw`package main

import (
	"bufio"
	"context"
	"encoding/json"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/shop/domain"
	"specdev/shop/pg"
	"specdev/specscript/specrt"
)

func main() {
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Args[1])
	if err != nil {
		panic(err)
	}
	defer db.Close()
	store := pg.New(db)
	svc, actor, out := domain.NewService(store, specrt.UUIDs{}, domain.Effects{}), domain.ActorClerk, json.NewEncoder(os.Stdout)
	actor.ID = "c-1"
	for in := bufio.NewScanner(os.Stdin); in.Scan(); {
		var c struct {
			Do, Key, ID   string
			Due           string
			Total, Amount int64
			Tags          []string
		}
		if err := json.Unmarshal(in.Bytes(), &c); err != nil {
			panic(err)
		}
		k := specrt.WithRequestKey(ctx, c.Key)
		var res any
		var err error
		switch c.Do {
		case "open":
			res, err = svc.Open(k, actor, domain.OpenInput{Total: c.Total, Due: c.Due, Tags: c.Tags})
		case "pay":
			res, err = svc.Pay(k, actor, c.ID, domain.PayInput{Amount: c.Amount})
		case "journal":
			res, err = svc.JournalAfter(ctx, 0, 1000)
		}
		text := ""
		if err != nil {
			text = err.Error()
		}
		_ = out.Encode(map[string]any{"res": res, "err": text})
	}
}
`;
type Ask = { do: 'open' | 'pay' | 'journal'; key?: string; id?: string; total?: string; amount?: string; due?: string; tags?: string[] };
const run = async (s: Service, asks: Ask[], db = s.db): Promise<string[]> => {
  const p = exec(join(s.dir, 'worker'), [`postgres://spec:spec@localhost:${process.env.SPEC_PG_PORT ?? 55439}/${db}?sslmode=disable`]);
  // суммы — точными целыми: JSON.stringify их не запишет
  p.child.stdin!.end(asks.map(a => JSON.stringify(a).replace(/"(total|amount)":"(\d+)"/g, '"$1":$2')).join('\n') + '\n');
  return (await p).stdout.trim().split('\n');
};
const schema = async (s: Service) => (await exec('docker', ['exec', 'spec-pg', 'pg_dump', '-U', 'spec', '-s', '--no-owner', s.db], { maxBuffer: 1 << 26 })).stdout.replace(/^\\(un)?restrict .*$/gm, '');

test(`база и журнал прежнего выпуска (${FORMER.join(', ')}): кандидат повторяет по прежнему ключу, продолжает, прежний выпуск возвращается`, { skip, timeout: 300_000 }, async () => {
  const worker = async (s: Service) => { mkdirSync(join(s.dir, 'go/cmd/worker')); writeFileSync(join(s.dir, 'go/cmd/worker/main.go'), WORKER); await exec('go', ['build', '-o', '../worker', './cmd/worker'], { cwd: join(s.dir, 'go') }); made.push(s); return s; };
  const next = await worker(await build(root, 'shop', MODEL, { dir: join(root, 'next') }));
  await Promise.all(FORMER.map(async v => {
    const tools = join(root, `tools-${v}`);
    mkdirSync(tools);
    await exec('bash', ['-c', 'git -C "$1" archive "v$2" tools/specscript | tar -x --strip-components=2 -C "$3"', '-', join(TOOLS, '../..'), v, tools]);
    symlinkSync(join(TOOLS, 'node_modules'), join(tools, 'node_modules'), 'dir');
    const old = await worker(await build(root, 'shop', MODEL, { tools, dir: join(root, `old-${v}`) })), facts = () => sql(old, "SELECT concat_ws(' ', (SELECT count(*) FROM orders), (SELECT sum(paid) FROM orders), (SELECT count(*) FROM outbox), count(*) FILTER (WHERE outcome = 'ok'), count(*) FILTER (WHERE outcome <> 'ok')) FROM journal");
    // прежний выпуск: число больше 2^53, список, время, частичная оплата, отказ
    const open: Ask = { do: 'open', key: 'http:o1', total: '9007199254740993', due: '2026-11-10T07:00:00Z', tags: ['я', 'b,c', ''] }, [opened] = await run(old, [open]);
    const id = /"[iI][dD]":"([^"]+)"/.exec(opened)?.[1] ?? assert.fail(opened), pay: Ask = { do: 'pay', key: 'http:p1', id, amount: '9007199254740992' };
    const paid = await run(old, [pay, { ...pay, key: 'http:p2', amount: '5' }]);
    const row = () => sql(old, "SELECT total, to_char(due AT TIME ZONE 'UTC', 'HH24:MI:SS'), (SELECT string_agg(value, '|' ORDER BY pos) FROM order_tags WHERE order_id = orders.id), status, paid FROM orders");
    assert.match(paid[0], /"err":""/); assert.equal(await row(), '9007199254740993|07:00:00|я|b,c||New|9007199254740992');
    assert.match(paid[1], /TooMuch/);
    const [log] = await run(old, [{ do: 'journal' }]), was = await facts(), shape = await schema(old);
    assert.equal(was, '1 9007199254740992 1 2 1');

    // кандидат на той же базе: журнал читается так же, повтор — прежний итог без второго эффекта, чужой ключ — Conflict
    assert.deepEqual(await run(next, [{ do: 'journal' }], old.db), [log]);
    assert.deepEqual(await run(next, [open, pay], old.db), await run(old, [open, pay]));
    assert.equal(await facts(), was, 'повтор не выполняется второй раз');
    const [cross, rest] = await run(next, [{ ...open, key: 'http:p1' }, { ...pay, key: 'http:p3', amount: '1' }], old.db);
    assert.match(cross, /Conflict/); assert.match(rest, /"err":""/);
    assert.equal(await row(), '9007199254740993|07:00:00|я|b,c||Paid|9007199254740993', 'кандидат переписал строку — остальные поля прежние');

    // откат: прежний выпуск узнаёт повтор команды кандидата
    const now = await facts();
    assert.deepEqual(await run(old, [{ ...pay, key: 'http:p3', amount: '1' }]), await run(next, [{ ...pay, key: 'http:p3', amount: '1' }], old.db));
    assert.equal(await facts(), now);
    // база нового проекта той же модели — такая же, как у прежнего
    if (v === LAST) assert.equal(await schema(next), shape);
  }));
});

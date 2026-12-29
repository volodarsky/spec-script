// Повтор запроса по ключу клиента (api.idempotency). Настройка — без базы; остальное — два процесса lab на одной базе Postgres:
// одновременные запросы, обрыв до фиксации и после неё, другие данные, отнятое право чтения. node --test src/idempotency.test.ts
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { schemaSQL } from './ddl.ts';
import { planSchema } from './evolve.ts';
import { idempotentCommands } from './idempotency.ts';
import type { Rel } from './rel.ts';

const TOOLS = join(import.meta.dirname, '..'), LAB = join(TOOLS, '../lab/go');
const ir = JSON.parse(readFileSync(join(TOOLS, '../lab/out/model.ir.json'), 'utf8'));
const on = (idempotency: unknown, more: object = {}) => ({ api: { kind: 'http', idempotency }, journal: true, ...more });

test('api.idempotency: все команды или список; неверная настройка — понятный отказ', () => {
  assert.equal(idempotentCommands(ir, on(undefined)).size, 0);
  assert.equal(idempotentCommands(ir, on(false)).size, 0);
  const all = idempotentCommands(ir, on(true));
  assert.ok(all.has('Meter.Read') && all.has('Meter.InstallMeter'));
  assert.ok(!all.has('Meter.Report') && !all.has('Paper.AddPaper'), 'системная команда и команда с файлом — без него');
  assert.deepEqual([...idempotentCommands(ir, on(['Meter.Read']))], ['Meter.Read']);
  for (const [v, text] of [['Meter.Read', /список/], [[], /список/], [['Meter.Report'], /нет такой команды/], [['Paper.AddPaper'], /с файлом/], [['Meter.Read', 'Meter.Read'], /дважды/]] as const)
    assert.throws(() => idempotentCommands(ir, on(v)), text);
  assert.throws(() => idempotentCommands(ir, on(true, { journal: false })), /journal: true/);
  assert.throws(() => idempotentCommands(ir, { api: { idempotency: true }, journal: true }), /kind: http/);
});

test('журнал: колонка отпечатка появляется с настройкой и уходит без неё, записи остаются', () => {
  const on: Rel = JSON.parse(readFileSync(join(TOOLS, '../lab/migrations/snapshot.json'), 'utf8')).rel, off: Rel = { ...on, journalPrint: undefined };
  assert.equal(on.journalPrint, true);
  assert.match(schemaSQL(on), /^  request_print text,$/m);
  assert.doesNotMatch(schemaSQL(off), /request_print/);
  assert.deepEqual(planSchema(off, on, {}), { sql: ['ALTER TABLE journal ADD COLUMN request_print text;'], problems: [] });
  assert.deepEqual(planSchema(on, off, {}), { sql: ['ALTER TABLE journal DROP COLUMN request_print;'], problems: [] });
});

const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL ? 'нет SPEC_PG_URL' : false;
const pg = (...a: string[]) => spawnSync(join(TOOLS, 'scripts/pg.sh'), a, { cwd: TOOLS, encoding: 'utf8', env: { ...process.env, SPEC_PG_SUFFIX: '_idem' } });
const MAIN = `package main

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"
	"specdev/lab/api"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/specrt"
)

func main() {
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("SPEC_PG_URL"))
	check(err)
	cfg.ConnConfig.RuntimeParams["search_path"] = "lab"
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	check(err)
	if len(os.Args) > 1 {
		b, err := os.ReadFile(os.Args[1])
		check(err)
		_, err = db.Exec(ctx, "DROP SCHEMA IF EXISTS lab CASCADE; CREATE SCHEMA lab;"+string(b))
		check(err)
		return
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	check(err)
	fmt.Println(l.Addr().(*net.TCPAddr).Port)
	svc := domain.NewService(pg.New(db), pg.NewIDs(db), impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	check(http.Serve(l, api.New(svc)))
}

func check(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
`;

test('ключ запроса: один результат на двух процессах, после обрыва и перезапуска', { skip, timeout: 240_000 }, async t => {
  const work = mkdtempSync(join(tmpdir(), 'specscript-idem-')), db = pg(), url = db.stdout.trim(), bin = join(work, 'server');
  const running = new Set<ChildProcess>();
  const start = async () => {
    const p = spawn(bin, [], { env: { ...process.env, SPEC_PG_URL: url }, stdio: ['ignore', 'pipe', 'inherit'] });
    running.add(p);
    const port = await new Promise<number>((ok, no) => { p.stdout!.once('data', d => ok(Number(String(d)))); p.once('exit', c => no(new Error(`сервер завершился: ${c}`))); });
    return { port, kill: () => new Promise<void>(ok => { running.delete(p); p.once('exit', () => ok()); p.kill('SIGKILL'); }) };
  };
  const name = new URL(url).pathname.slice(1);
  const psql = (sql: string) => { const r = spawnSync('docker', ['exec', 'spec-pg', 'psql', '-U', 'spec', '-d', name, '-tAc', `SET search_path TO lab; ${sql}`], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim().split('\n').slice(1).join('\n'); };
  const post = async (port: number, path: string, key: string, body: unknown, who = '7', headers: Record<string, string> = {}) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Actor': 'Clerk', 'X-Actor-Id': who, ...(key ? { 'Idempotency-Key': key } : {}), ...headers } });
    return { status: r.status, again: r.headers.get('Idempotency-Replayed') === 'true', etag: r.headers.get('ETag'), body: await r.json() as any };
  };
  const facts = (id: string) => psql(`SELECT concat_ws(' ', (SELECT reading FROM meter WHERE id = ${id}), (SELECT count(*) FROM journal WHERE aggregate = 'Meter' AND aggregate_id = '${id}' AND outcome = 'ok'), (SELECT count(*) FROM outbox WHERE aggregate = 'Meter' AND aggregate_id = '${id}'))`);
  const until = async (what: string, f: () => boolean) => { for (const end = Date.now() + 15_000; !f(); await new Promise(ok => setTimeout(ok, 50))) assert.ok(Date.now() < end, `не дождались: ${what}`); };
  try {
    assert.equal(db.status, 0, db.stderr);
    writeFileSync(join(work, 'main.go'), MAIN);
    writeFileSync(join(work, 'overlay.json'), JSON.stringify({ Replace: { [join(LAB, 'cmd/idem/main.go')]: join(work, 'main.go') } }));
    const built = spawnSync('go', ['build', '-overlay', join(work, 'overlay.json'), '-o', bin, './cmd/idem'], { cwd: LAB, encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    const schema = spawnSync(bin, [join(LAB, 'pg/zz_schema.sql')], { encoding: 'utf8', env: { ...process.env, SPEC_PG_URL: url } });
    assert.equal(schema.status, 0, schema.stderr);
    let a = await start();
    const b = await start();
    const meter = async (serial: number) => (await post(a.port, '/meters', '', { serial: String(serial), reading: '0', tariff: '1' })).body.id as string;

    await t.test('три одновременных создания — одна запись', async () => {
      const body = { serial: '1', reading: '5', tariff: '1' };
      const got = await Promise.all([a, b, a].map(s => post(s.port, '/meters', 'create-1', body)));
      assert.deepEqual(got.map(x => x.status), [201, 201, 201]);
      assert.equal(new Set(got.map(x => x.body.id)).size, 1);
      assert.equal(got.filter(x => x.again).length, 2);
      assert.equal(psql('SELECT count(*) FROM meter'), '1');
    });
    await t.test('три одновременных изменения — одно выполнение и одно событие; без ключа — как раньше', async () => {
      const id = await meter(2);
      const got = await Promise.all([a, b, b].map(s => post(s.port, `/meters/${id}/read`, 'read-1', { delta: '3' })));
      assert.deepEqual(got.map(x => [x.status, x.body.reading]), [[200, '3'], [200, '3'], [200, '3']]);
      assert.equal(facts(id), '3 2 1');
      await post(a.port, `/meters/${id}/read`, '', { delta: '3' });
      await post(a.port, `/meters/${id}/read`, '', { delta: '3' });
      assert.equal(facts(id), '9 4 3');
      const late = await post(b.port, `/meters/${id}/read`, 'read-1', { delta: '3' });
      assert.deepEqual([late.status, late.again, late.body.reading], [200, true, '9'], 'повтор отдаёт нынешнее состояние');
    });
    await t.test('другие данные, участник, запись; отказ ключа не занимает', async () => {
      const id = await meter(3), other = await meter(4), read = `/meters/${id}/read`, made = '"0"';
      const first = await post(a.port, read, 'k', { delta: '1' }, '7', { 'If-Match': made });
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.equal((await post(b.port, read, 'k', { delta: '1' }, '7', { 'If-Match': made })).again, true, 'прежняя версия в If-Match повтору не мешает');
      for (const [body, h] of [[{ delta: '2' }, { 'If-Match': made }], [{ delta: '1' }, { 'If-Match': first.etag! }]] as const) {
        const r = await post(b.port, read, 'k', body, '7', h);
        assert.deepEqual([r.status, r.body.error], [422, 'IdempotencyKeyReused']);
      }
      assert.equal(facts(id), '1 2 1');
      assert.equal((await post(b.port, read, 'k', { delta: '1' }, '8')).again, false, 'чужой такой же ключ — другой запрос');
      assert.equal((await post(b.port, `/meters/${other}/read`, 'k', { delta: '1' })).again, false, 'другая запись — другой запрос');
      assert.equal((await post(a.port, read, 'bad', { delta: '-1' })).body.error, 'TooMuch');
      const fixed = await post(a.port, read, 'bad', { delta: '1' });
      assert.deepEqual([fixed.status, fixed.again], [200, false]);
      assert.equal((await post(a.port, read, 'a b', { delta: '1' })).status, 400);
      assert.equal((await post(a.port, read, 'k', { delta: '1' }, '')).status, 400, 'без номера участника ключ не принимается');
    });
    await t.test('право чтения проверяется заново: чужую запись повтор не отдаёт', async () => {
      const id = psql(`INSERT INTO paper (status, title, author_id, original_file_id, original_file_name, original_content_type, original_size) VALUES ('Draft', 'т', '7', 'f1', 'a.pdf', 'application/pdf', 1) RETURNING id`).split('\n')[0];
      const first = await post(a.port, `/papers/${id}/sign`, 'sign', {});
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.deepEqual([(await post(b.port, `/papers/${id}/sign`, 'sign', {}))].map(x => [x.status, x.again]), [[200, true]]);
      psql(`UPDATE paper SET author_id = '8' WHERE id = ${id}`);
      const denied = await post(b.port, `/papers/${id}/sign`, 'sign', {});
      assert.deepEqual([denied.status, denied.again, denied.body.error], [404, true, 'NotFound']);
    });
    await t.test('процесс убит до фиксации: ничего не записано, повтор выполняет', async () => {
      const id = await meter(5);
      const hold = spawn('docker', ['exec', '-i', 'spec-pg', 'psql', '-U', 'spec', '-d', name], { stdio: ['pipe', 'ignore', 'inherit'] });
      hold.stdin.write('SET search_path TO lab; BEGIN; LOCK TABLE outbox IN ACCESS EXCLUSIVE MODE;\n');
      const waits = (n: number) => () => psql(`SELECT count(*) FROM pg_locks l JOIN pg_database d ON d.oid = l.database WHERE d.datname = '${name}' AND l.relation = 'outbox'::regclass AND ${n ? 'NOT ' : ''}granted`) !== '0';
      await until('замок на outbox', waits(0));
      const lost = post(a.port, `/meters/${id}/read`, 'kill-before', { delta: '2' }).then(() => 'ответ', () => 'обрыв');
      await until('команда ждёт замок', waits(1));
      await a.kill();
      assert.equal(await lost, 'обрыв');
      hold.stdin.end('ROLLBACK;\n');
      await new Promise(ok => hold.once('exit', ok));
      const r = await post(b.port, `/meters/${id}/read`, 'kill-before', { delta: '2' });
      assert.deepEqual([r.status, r.again, facts(id)], [200, false, '2 2 1']);
      a = await start();
    });
    await t.test('процесс убит после фиксации, ответ не дошёл: повтор возвращает итог', async () => {
      const id = await meter(6), victim = a;
      // ответ доходит до посредника, но не до клиента
      let answered = () => {};
      const got = new Promise<void>(ok => { answered = ok; }), socks: Socket[] = [];
      const relay = createServer(c => { const up = connect(victim.port, '127.0.0.1'); socks.push(c, up); for (const s of [c, up]) s.on('error', () => {}); c.pipe(up); up.once('data', () => answered()); });
      await new Promise<void>(ok => relay.listen(0, '127.0.0.1', ok));
      const lost = post((relay.address() as any).port, `/meters/${id}/read`, 'kill-after', { delta: '2' }).then(() => 'ответ', () => 'обрыв');
      await got;
      await victim.kill();
      for (const s of socks) s.destroy();
      relay.close();
      assert.equal(await lost, 'обрыв');
      a = await start();
      for (const s of [a, b]) {
        const r = await post(s.port, `/meters/${id}/read`, 'kill-after', { delta: '2' });
        assert.deepEqual([r.status, r.again, r.body.reading], [200, true, '2']);
      }
      assert.equal(facts(id), '2 2 1');
    });
  } finally { for (const p of running) p.kill('SIGKILL'); rmSync(work, { recursive: true, force: true }); pg('drop', TOOLS); }
});

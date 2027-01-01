// Стенд сквозных проверок обмена: настоящие процессы сервисов, у каждого своя база, общий брокер. Нужны Docker (spec-pg) и
// SPEC_KAFKA_BROKERS из scripts/kafka.sh. Пользуются two-services.test.ts и consume-upgrade.test.ts.
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

export const TOOLS = resolve(import.meta.dirname, '..'), exec = promisify(execFile), brokers = process.env.SPEC_KAFKA_BROKERS;
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export type Model = { source: string; events: string; tsp: string };

export type Service = { name: string; dir: string; db: string; port: number; proc?: ChildProcess; log: string };
export const sql = async (s: Service, q: string) => (await exec('docker', ['exec', 'spec-pg', 'psql', '-U', 'spec', '-d', s.db, '-tAc', q])).stdout.trim();
// брокер глазами проверки: create, delete, read (сообщения темы), offset (закреплённое место группы), rewind (к началу).
// Утилита rpk в контейнере до объявленного адреса брокера не достаёт
const PROBE = String.raw`package main

import (
	"context"
	"encoding/json"
	"os"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/kmsg"
)

func must[T any](x T, err error) T {
	if err != nil {
		panic(err)
	}
	return x
}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cl := must(kgo.NewClient(kgo.SeedBrokers(os.Args[1])))
	defer cl.Close()
	out, a := json.NewEncoder(os.Stdout), os.Args[3:]
	switch os.Args[2] {
	case "create":
		r := kmsg.NewCreateTopicsRequest()
		for _, t := range a {
			x := kmsg.NewCreateTopicsRequestTopic()
			x.Topic, x.NumPartitions, x.ReplicationFactor = t, 1, 1
			r.Topics = append(r.Topics, x)
		}
		must(r.RequestWith(ctx, cl))
	case "delete":
		g := kmsg.NewDeleteGroupsRequest()
		g.Groups = a[:1]
		_, _ = g.RequestWith(ctx, cl)
		r := kmsg.NewDeleteTopicsRequest()
		r.TopicNames = a[1:]
		must(r.RequestWith(ctx, cl))
	case "read":
		l := kmsg.NewListOffsetsRequest()
		p := kmsg.NewListOffsetsRequestTopicPartition()
		p.Timestamp = -1
		l.Topics = []kmsg.ListOffsetsRequestTopic{{Topic: a[0], Partitions: []kmsg.ListOffsetsRequestTopicPartition{p}}}
		end := must(l.RequestWith(ctx, cl)).Topics[0].Partitions[0].Offset
		cl.AddConsumeTopics(a[0])
		for next := int64(0); next < end; {
			f := cl.PollFetches(ctx)
			if ctx.Err() != nil {
				panic(ctx.Err())
			}
			f.EachRecord(func(r *kgo.Record) {
				h := map[string]string{}
				for _, x := range r.Headers {
					h[x.Key] = string(x.Value)
				}
				next = r.Offset + 1
				_ = out.Encode(map[string]any{"id": h["id"], "error": h["error"], "headers": h, "key": string(r.Key), "offset": r.Offset, "value": json.RawMessage(r.Value)})
			})
		}
	case "send": // тема, заголовки JSON, значение
		var h map[string]string
		if err := json.Unmarshal([]byte(a[1]), &h); err != nil {
			panic(err)
		}
		m := &kgo.Record{Topic: a[0], Value: []byte(a[2])}
		for k, v := range h {
			m.Headers = append(m.Headers, kgo.RecordHeader{Key: k, Value: []byte(v)})
		}
		must(cl.ProduceSync(ctx, m).First())
	case "offset":
		r := kmsg.NewOffsetFetchRequest()
		r.Group = a[0]
		r.Topics = []kmsg.OffsetFetchRequestTopic{{Topic: a[1], Partitions: []int32{0}}}
		g := kmsg.NewOffsetFetchRequestGroup()
		g.Group = a[0]
		g.Topics = []kmsg.OffsetFetchRequestGroupTopic{{Topic: a[1], Partitions: []int32{0}}}
		r.Groups = append(r.Groups, g)
		x := must(r.RequestWith(ctx, cl))
		if len(x.Groups) > 0 {
			_ = out.Encode(x.Groups[0].Topics[0].Partitions[0].Offset)
		} else {
			_ = out.Encode(x.Topics[0].Partitions[0].Offset)
		}
	case "rewind":
		r := kmsg.NewOffsetCommitRequest()
		r.Group = a[0]
		r.Generation = -1
		p := kmsg.NewOffsetCommitRequestTopicPartition()
		r.Topics = []kmsg.OffsetCommitRequestTopic{{Topic: a[1], Partitions: []kmsg.OffsetCommitRequestTopicPartition{p}}}
		if x := must(r.RequestWith(ctx, cl)); x.Topics[0].Partitions[0].ErrorCode != 0 {
			panic(x.Topics[0].Partitions[0].ErrorCode)
		}
	}
}
`;
export const until = async <T>(what: string, f: () => Promise<T | undefined | false>, last: () => Promise<string> | string = () => '', ms = 30_000): Promise<T> => {
  for (const end = Date.now() + ms; ;) {
    const x = await f().catch(() => undefined);
    if (x) return x;
    if (Date.now() > end) assert.fail(`не дождались: ${what}; ${await last()}`);
    await sleep(150);
  }
};

/** Сервис из модели: проект, генерация, сборка, своя база. tools — инструменты нужной версии; keep — база уже есть (обновление). */
export async function build(root: string, name: string, m: Model, { tools = TOOLS, dir = join(root, name), keep = false } = {}): Promise<Service> {
  const node = (...a: string[]) => exec(process.execPath, [join(tools, 'bin/specscript.ts'), ...a], { cwd: dir, maxBuffer: 1 << 26 });
  await exec(process.execPath, [join(tools, 'bin/specscript.ts'), 'init', dir, name, `specdev/${name}`]);
  mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
  if (!existsSync(join(dir, 'node_modules/@specdev/specscript'))) symlinkSync(tools, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n${m.tsp}\n`);
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/source: .*\n/, `source: ${m.source}\n${m.events}`) + 'journal: true\n');
  await node('gen');
  await exec('go', ['build', '-o', '../service', `./cmd/${name}`], { cwd: join(dir, 'go') });
  const url = (await exec('bash', [join(TOOLS, 'scripts/pg.sh')], { cwd: dir })).stdout.trim(), db = new URL(url).pathname.slice(1);
  if (!keep) {
    const load = exec('docker', ['exec', '-i', 'spec-pg', 'psql', '-v', 'ON_ERROR_STOP=1', '-q', '-U', 'spec', '-d', db]);
    load.child.stdin!.end(readFileSync(join(dir, 'go/pg/zz_schema.sql')));
    await load;
  }
  return { name, dir, db, port: 0, log: '' };
}
const freePort = () => new Promise<number>(res => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); }); });
/** Утилита брокера: собирается в модуле сервиса — клиент Kafka у него уже есть. */
export async function buildProbe(root: string, s: Service) {
  mkdirSync(join(s.dir, 'go/cmd/probe'));
  writeFileSync(join(s.dir, 'go/cmd/probe/main.go'), PROBE);
  await exec('go', ['build', '-o', join(root, 'probe'), './cmd/probe'], { cwd: join(s.dir, 'go') });
  return async (...a: string[]) => (await exec(join(root, 'probe'), [brokers!.split(',')[0], ...a])).stdout.split('\n').filter(Boolean).map(l => JSON.parse(l));
}
export async function start(s: Service) {
  const P = s.name.toUpperCase(), url = `postgres://spec:spec@localhost:${process.env.SPEC_PG_PORT ?? 55439}/${s.db}?sslmode=disable`;
  for (let left = 3; ; left--) {
    // порт — перед самым запуском: выбранный заранее успевал занять кто-то другой, он же и отвечал вместо сервиса
    s.port = await freePort();
    const from = s.log.length, p = s.proc = spawn(join(s.dir, 'service'), { env: { ...process.env, [`${P}_DATABASE_URL`]: url, [`${P}_HTTP_ADDR`]: `127.0.0.1:${s.port}`, [`${P}_KAFKA_BROKERS`]: brokers } });
    for (const o of [p.stdout!, p.stderr!]) o.setEncoding('utf8').on('data', x => { s.log += x; });
    const gone = () => p.exitCode !== null || p.signalCode !== null;
    const state = await until(`${s.name} отвечает`, async () => gone() ? 'остановился' : (await fetch(`http://127.0.0.1:${s.port}/`)).status && !gone() && 'работает', () => s.log.slice(-1500));
    if (state === 'работает') return;
    await new Promise(r => setTimeout(r, 100));   // хвост журнала
    if (!left || !s.log.slice(from).includes('address already in use')) assert.fail(`${s.name} не запустился: ${s.log.slice(-1500)}`);
  }
}
export async function stop(s: Service | undefined) {
  const p = s?.proc;
  if (!p || p.exitCode !== null || p.signalCode) return;
  const done = new Promise(r => p.once('exit', r));
  p.kill();
  await done;
}
export async function post(s: Service, path: string, body: unknown): Promise<any> {
  const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Actor': 'Clerk', 'X-Actor-Id': 'c-1' }, body: JSON.stringify(body) }), text = await r.text();
  assert.ok(r.ok, `${path}: ${r.status} ${text}`);
  return JSON.parse(text);
}


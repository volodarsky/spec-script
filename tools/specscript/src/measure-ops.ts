// Цена одной операции (M5 плана 1.49): время, выделения памяти, запросы SQL и строки ответа базы — без подготовки данных.
// Операции — запросы HTTP из тестов, сгенерированных по сценариям: они у всех выпусков проходят через одну функцию обвязки.
// Код проекта не меняется: измеритель подкладывается сборке через -overlay. Время снимается отдельно от счёта: счёт идёт через
// посредника между тестами и Postgres, а он сам занимает время.
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as http } from 'node:http';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { loadIR } from './lib.ts';
import { observeGo } from './observe-go.ts';
import { placesOverlay, type Traced } from './query-places.ts';
import { sqlCounter, type SqlCount } from './quality-run.ts';

const exec = promisify(execFile), SERVE = '\th.api.ServeHTTP(rec, req)\n', TX = 'pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {\n';
export type Op = { key: string; op: string; code: number };
export type Cost = Op & { answer: number; postgres?: string; objects: number; bytes: number; sql: SqlCount; rows: number; queries: string[] };
export type Times = Map<string, number[]>;   // операция сценария -> микросекунды

// ids: у числовых ключей id выдаёт база — тестовые id её не спрашивают, и цена вышла бы меньше рабочей
const measurer = (trace: string | undefined, places?: string, ids?: string) => `package tests

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"testing"
	"time"
${trace ? `\n	"${trace}"\n` : ''}${places ?? ids ? `\n	"${places ?? ids}"\n` : ''})

${ids ? 'func init() { testIDs.Shadow = pg.NewIDs(nil) }\n\n' : ''}var measuredSteps = map[*testing.T]int{}
var measuredOut *json.Encoder

func (h *harness) measured(rec *httptest.ResponseRecorder, req *http.Request) {
	if measuredOut == nil {
		f, err := os.OpenFile(os.Getenv("MEASURE_OUT"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
		if err != nil {
			panic(err)
		}
		measuredOut = json.NewEncoder(f)
	}
	measuredSteps[h.t]++
	row := map[string]any{"test": h.t.Name(), "step": measuredSteps[h.t], "method": req.Method, "path": req.URL.Path}
	mark := func(at string) {
		if url := os.Getenv("MEASURE_MARK"); url != "" {
			resp, err := http.Get(url + at)
			if err != nil {
				panic(err)
			}
			_ = resp.Body.Close()
		}
	}
${trace ? '	r := &zzspectrace.Recorder{}\n	req = req.WithContext(zzspectrace.With(req.Context(), r))\n' : ''}	mark("/begin")
	var a, b runtime.MemStats
	count := os.Getenv("MEASURE_MARK") != ""
	if count {
		runtime.ReadMemStats(&a)
	}
${places ? '	pg.MeasureStart()\n' : ''}	from := time.Now()
	h.api.ServeHTTP(rec, req)
	row["us"] = float64(time.Since(from).Nanoseconds()) / 1000
	if count {
		runtime.ReadMemStats(&b)
		row["objects"], row["bytes"] = b.Mallocs-a.Mallocs, b.TotalAlloc-a.TotalAlloc
	}
	mark("/end")
${places ? '	if queries := pg.MeasureTake(); queries != nil {\n		row["queries"] = queries\n	}\n' : ''}${trace ? '	_ = r.Take()\n' : ''}	row["code"], row["answer"] = rec.Code, rec.Body.Len()
	if err := measuredOut.Encode(row); err != nil {
		panic(err)
	}
}
`;

/** Сборка тестов с измерителем. places — с местом каждого запроса (queryPlaces), trace — с разметкой хода исполнения, extra — с контрольным лишним запросом в каждой транзакции. */
export async function buildOps(go: string, work: string, how: { trace?: boolean; extra?: boolean; places?: boolean } = {}): Promise<string> {
  mkdirSync(work, { recursive: true });
  const harness = join(go, 'tests/zz_harness_test.go'), store = join(go, 'pg/zz_store.go'), module = (await exec('go', ['list', '-m'], { cwd: go })).stdout.trim();
  const put = (name: string, text: string) => { writeFileSync(join(work, name), text); return join(work, name); };
  const swap = (path: string, from: string, to: string) => { const s = readFileSync(path, 'utf8'); if (s.split(from).length !== 2) throw new Error(`${path}: не найдено место измерения`); return s.replace(from, () => to); };
  const replace: Record<string, string> = how.trace ? observeGo(loadIR(join(go, '../out/model.ir.json')), module, go, work) : {};
  replace[harness] = put('harness.go', swap(harness, SERVE, '\th.measured(rec, req)\n'));
  replace[join(go, 'tests/zz_measure_test.go')] = put('measure.go', measurer(how.trace ? `${module}/zzspectrace` : undefined, how.places ? `${module}/pg` : undefined, /func \(i IDs\) NewIn\(/.test(readFileSync(store, 'utf8')) ? `${module}/pg` : undefined));
  if (how.places) Object.assign(replace, placesOverlay(go, module, work));
  if (how.extra) replace[store] = put('store.go', swap(store, TX, `${TX}\t\tif _, err := tx.Exec(ctx, "SELECT 1"); err != nil {\n\t\t\treturn err\n\t\t}\n`));
  const bin = join(work, 'ops.test');
  await exec('go', ['test', '-c', '-vet=off', '-overlay', put('overlay.json', JSON.stringify({ Replace: replace })), '-o', bin, './tests'], { cwd: go, maxBuffer: 1 << 26 });
  return bin;
}

type Row = { test: string; step: number; method: string; path: string; us: number; code: number; answer: number; objects?: number; bytes?: number; queries?: Traced[] };
// адрес без ключей записей: /invoices/1/pay -> /invoices/:id/pay
const place = (p: string) => p.split('/').map(s => (/\d/.test(s) && !/^v\d+$/.test(s) ? ':id' : s)).join('/');
const run = async (bin: string, go: string, work: string, url: string, count: number, mark?: string, only?: string, places = false): Promise<Row[]> => {
  const out = join(work, 'rows.jsonl');
  mkdirSync(work, { recursive: true });   // повторный замер той же сборки идёт в своём каталоге
  rmSync(out, { force: true });
  await exec(bin, ['-test.parallel=1', `-test.count=${count}`, ...(only ? [`-test.run=${only}`] : [])], { cwd: join(go, 'tests'), maxBuffer: 1 << 26, env: { ...process.env, SPEC_VIA: 'http', SPEC_PG_URL: url, MEASURE_OUT: out, MEASURE_PLACES: places ? '1' : '', MEASURE_MARK: mark ?? '' } });
  return readFileSync(out, 'utf8').trim().split('\n').map(l => JSON.parse(l));
};
const keyOf = (r: Row) => `${r.test} · ${r.step}`;

/** Время операций, мкс: первый из rounds+1 проходов — прогрев, он не в счёт. */
export async function timeOps(bin: string, go: string, work: string, url: string, rounds: number, into: Times = new Map(), only?: string): Promise<Times> {
  const seen = new Set<string>();
  for (const r of await run(bin, go, work, url, rounds + 1, undefined, only)) {
    const k = keyOf(r);
    if (!seen.has(k)) { seen.add(k); continue; }
    (into.get(k) ?? into.set(k, []).get(k)!).push(r.us);
  }
  return into;
}

/** Запросы каждой операции со стеком вызовов (сборка с places). Отдельным проходом: трассировщик сам выделяет память. */
export async function queryPlaces(bin: string, go: string, work: string, url: string, only?: string): Promise<Map<string, Traced[]>> {
  return new Map((await run(bin, go, work, url, 1, undefined, only, true)).map(r => [keyOf(r), r.queries ?? []]));
}

// строки, которые база вернула или изменила: CommandComplete ответа («SELECT 3», «INSERT 0 1»); просмотренные базой — не они
function rowCounter(add: (n: number) => void, version: (v: string) => void) {
  let buf: Buffer = Buffer.alloc(0);
  return (chunk: Buffer) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    while (buf.length >= 5) {
      const size = 1 + buf.readUInt32BE(1);
      if (buf.length < size) return;
      const n = buf[0] === 0x43 ? /^(?:SELECT|INSERT \d+|UPDATE|DELETE|MERGE) (\d+)/.exec(buf.toString('latin1', 5, size - 1))?.[1] : undefined;
      if (n) add(Number(n));
      if (buf[0] === 0x53) { const [name, value] = buf.toString('latin1', 5, size).split('\0'); if (name === 'server_version') version(value.split(' ')[0]); }
      buf = buf.subarray(size);
    }
  };
}

/** Счёт на операцию: запросы, строки, память. Повтор даёт то же число запросов — это счёт, а не время. */
export async function countOps(bin: string, go: string, work: string, url: string, only?: string): Promise<Cost[]> {
  const zero = (): SqlCount => ({ total: 0, reads: 0, writes: 0, transactions: 0, other: 0 }), now = zero(), seen: { sql: SqlCount; rows: number; queries: string[] }[] = [], sockets = new Set<Socket>(), to = new URL(url);
  let rows = 0, queries: string[] = [], postgres: string | undefined;
  const proxy = createServer(client => {
    const db = connect({ host: to.hostname, port: Number(to.port || 5432) });
    for (const s of [client, db]) { sockets.add(s); s.setNoDelay(true); s.on('error', () => { client.destroy(); db.destroy(); }).on('close', () => sockets.delete(s)); }
    client.on('data', sqlCounter(now, q => { queries.push(q); })); db.on('data', rowCounter(n => { rows += n; }, v => { postgres = v; }));
    client.pipe(db).pipe(client);
  });
  const marks = http((req, res) => {
    if (req.url === '/begin') { Object.assign(now, zero()); rows = 0; queries = []; } else seen.push({ sql: { ...now }, rows, queries: [...queries] });
    res.end();
  });
  const listen = (s: Server | ReturnType<typeof http>) => new Promise<number>((ok, fail) => { s.once('error', fail).listen(0, '127.0.0.1', () => ok((s.address() as AddressInfo).port)); });
  try {
    const via = new URL(url), port = await listen(proxy);
    via.hostname = '127.0.0.1'; via.port = String(port); via.searchParams.set('sslmode', 'disable');
    // второй проход: на первом pgx готовит запросы, и runtime заводит свои таблицы
    const all = await run(bin, go, work, via.href, 2, `http://127.0.0.1:${await listen(marks)}`, only), half = all.length / 2;
    if (all.length !== seen.length || !Number.isInteger(half)) throw new Error(`операций ${all.length}, отметок ${seen.length}`);
    return all.slice(half).map((r, i) => ({ key: keyOf(r), op: `${r.method} ${place(r.path)}`, code: r.code, answer: r.answer, ...(postgres ? { postgres } : {}), objects: r.objects!, bytes: r.bytes!, ...seen[half + i] }));
  } finally { for (const s of sockets) s.destroy(); proxy.close(); marks.closeAllConnections(); marks.close(); }
}

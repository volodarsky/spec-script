// Рост цены с числом записей (D5 плана 1.63, D3 плана 1.70) на 1, 10, 100 и 1000 элементов: массовое создание, команда у каждой записи,
// список, добавление в конец списка записи и правка его первого элемента,
// запись со списком ссылок (@refs), создание по связи с условием.
//   SPEC_PG_URL=… node scripts/measure-scale.ts [--out <файл.json>] [--rounds N] [--sizes 1,10,100,1000] [--ops create,each,list,append,first,refs,repeat] [--n-plus-one] [--check] [--go <каталог go другой версии lab>]
// Проект — tools/lab, его файлы не меняются: измеритель подкладывается сборке через -overlay. Время снимается напрямую, запросы и
// выделения — отдельным проходом через посредника. Подготовка записей в счёт не входит. --n-plus-one — контроль: список с лишним
// чтением на каждую запись, рост запросов должен стать виден. --check — сверить число запросов с EXPECTED: вырос — код выхода 1 и место,
// которое растёт (src/query-places.ts).
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { loadIR } from '../src/lib.ts';
import { placeReader, placesOverlay, placeText, type Traced } from '../src/query-places.ts';
import { sqlCounter, type SqlCount } from '../src/quality-run.ts';

const exec = promisify(execFile), url = process.env.SPEC_PG_URL;
const { values: o } = parseArgs({ options: { out: { type: 'string' }, rounds: { type: 'string', default: '40' }, sizes: { type: 'string', default: '1,10,100,1000' }, ops: { type: 'string', default: 'create,each,list,append,first,refs,repeat' }, 'n-plus-one': { type: 'boolean' }, check: { type: 'boolean' }, go: { type: 'string', default: resolve(import.meta.dirname, '../../lab/go') } } }), LAB = resolve(o.go);
if (!url) { console.error('нужен SPEC_PG_URL (scripts/pg.sh)'); process.exit(1); }

// метка для посредника: запрос с этим текстом открывает и закрывает счёт
const TEST = String.raw`package tests

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"specdev/specscript/specrt"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
)

func TestScale(t *testing.T) {
	out, err := os.Create(os.Getenv("SCALE_OUT"))
	if err != nil {
		t.Fatal(err)
	}
	defer out.Close()
	enc, rounds := json.NewEncoder(out), 0
	rounds, _ = strconv.Atoi(os.Getenv("SCALE_ROUNDS"))
	count := os.Getenv("SCALE_COUNT") != ""
	mark, err := pgx.Connect(context.Background(), os.Getenv("SPEC_PG_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer mark.Close(context.Background())
	for _, size := range strings.Split(os.Getenv("SCALE_SIZES"), ",") {
		n, _ := strconv.Atoi(size)
		for _, op := range strings.Split(os.Getenv("SCALE_OPS"), ",") {
			for r := 0; r <= rounds; r++ { // нулевой проход — прогрев
				h := newHarness(t)
				testIDs.Start(nil)
				c := domain.SampleCase(domain.CaseStatusOpen)
				h.st.PutCase(c)
				req := httptest.NewRequest(http.MethodGet, "/tasks/views/tasks-of-case?caseId="+c.ID, nil)
				if op == "create" {
					rows := make([]string, n)
					for i := range rows {
						rows[i] = fmt.Sprintf(` + '`{"note":"n%d","dueOn":"2026-11-12"}`' + String.raw`, i)
					}
					req = httptest.NewRequest(http.MethodPost, "/cases/"+c.ID+"/plan-tasks", strings.NewReader(` + '`{"tasks":[`+strings.Join(rows, ",")+`]}`' + String.raw`))
				} else if op == "each" || op == "list" {
					seed(t, c.ID, "New", n)
				} else if op == "repeat" { // условие when: сколько записей будет, заранее неизвестно — id берутся всё большими пачками
					seed(t, c.ID, "Done", n)
					req = httptest.NewRequest(http.MethodPost, "/cases/"+c.ID+"/repeat-tasks", strings.NewReader(` + '`{"dueOn":"2026-11-12T00:00:00Z"}`' + String.raw`))
				} else if op == "refs" { // список ссылок @refs: проверка, что записи есть, и строки списка
					ids, _ := json.Marshal(units(t, n))
					req = httptest.NewRequest(http.MethodPost, "/cases", strings.NewReader(` + '`{"title":"со списком","unitIds":`+string(ids)+`,"tags":[],"kind":"Request","inChannel":"Mail"}`' + String.raw`))
				}
				m := domain.SampleMeter(domain.MeterStatusActive)
				if op == "append" || op == "first" {
					m.Marks = make([]int64, n)
					h.st.PutMeter(m)
				}
				if op == "append" {
					req = httptest.NewRequest(http.MethodPost, "/meters/"+m.ID+"/read", strings.NewReader(` + '`{"delta":"1"}`' + String.raw`))
				}
				if op == "each" {
					req = httptest.NewRequest(http.MethodPost, "/cases/"+c.ID+"/retitle", strings.NewReader(` + '`{"title":"новое"}`' + String.raw`))
				}
				// служба — как в рабочей сборке (zz_app.go): id выдаёт база, а не тестовый генератор
				db := h.st.(interface{ DB() *pgxpool.Pool }).DB()
				svc := domain.NewService(pg.New(db), pg.NewIDs(db), impl.Effects())
				svc.SetPolicy(specrt.AllowAll)
				h.api = newAPI(svc)
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("X-Actor", "Clerk")
				req.Header.Set("X-Actor-Id", "e-1")
				rec := httptest.NewRecorder()
				var a, b runtime.MemStats
				if count {
					_, _ = mark.Exec(context.Background(), "SELECT 'scale-begin'")
					runtime.ReadMemStats(&a)
				}
				pg.MeasureStart()
				from := time.Now()
				if op == "first" { // команды с такой правкой в lab нет: то же чтение и сохранение напрямую
					first(t, h, m.ID)
				} else {
					h.api.ServeHTTP(rec, req)
				}
				us := float64(time.Since(from).Nanoseconds()) / 1000
				if count {
					runtime.ReadMemStats(&b)
					_, _ = mark.Exec(context.Background(), "SELECT 'scale-end'")
				}
				queries := pg.MeasureTake()
				if rec.Code != 200 && rec.Code != 201 {
					t.Fatalf("%s %d: %d %s", op, n, rec.Code, rec.Body)
				}
				if op == "list" && strings.Count(rec.Body.String(), ` + '`"note"`' + String.raw`) != n {
					t.Fatalf("list %d: %.300s", n, rec.Body)
				}
				if r > 0 {
					_ = enc.Encode(map[string]any{"op": op, "n": n, "us": us, "objects": b.Mallocs - a.Mallocs, "queries": queries})
				}
			}
		}
	}
}

func first(t *testing.T, h *harness, id string) {
	st := h.st.(interface {
		Do(context.Context, func(domain.Store) error) error
	})
	if err := st.Do(h.ctx, func(s domain.Store) error {
		x, err := s.Meters().Get(h.ctx, id)
		if err != nil {
			return err
		}
		x.Marks[0]++
		return s.Meters().Save(h.ctx, x)
	}); err != nil {
		t.Fatal(err)
	}
}

// seed заводит n подзадач одним запросом: подготовка не часть замера
func seed(t *testing.T, caseID, status string, n int) {
	c, err := pgx.Connect(context.Background(), os.Getenv("SCALE_DB"))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close(context.Background())
	if _, err := c.Exec(context.Background(), "INSERT INTO lab.task (case_id, attrs, due_on, status) SELECT k.id, jsonb_build_object('note', 'n' || i), '2026-11-12T00:00:00Z', $3 FROM lab.kno_case k, generate_series(1, $2::int) i WHERE k.external_uuid = $1::uuid", caseID, n, status); err != nil {
		t.Fatal(err)
	}
}

func units(t *testing.T, n int) (ids []string) {
	c, err := pgx.Connect(context.Background(), os.Getenv("SCALE_DB"))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close(context.Background())
	rows, err := c.Query(context.Background(), "INSERT INTO lab.unit (status, name) SELECT 'Active', 'u' || i FROM generate_series(1, $1::int) i RETURNING id::text", n)
	if err == nil {
		ids, err = pgx.CollectRows(rows, pgx.RowTo[string])
	}
	if err != nil {
		t.Fatal(err)
	}
	return ids
}
`;
type Row = { op: string; n: number; us: number; objects: number; queries?: Traced[] };
// число запросов при n записях; меньше — тоже расхождение: поправьте здесь и в docs/operation-cost-1.66.md
const EXPECTED: Record<string, (n: number) => number> = { create: () => 15, each: n => 12 + 2 * n, list: () => 6, append: () => 12, first: () => 7, refs: () => 13,
  repeat: n => 17 + Math.floor(Math.log2(n)) };
const work = mkdtempSync(join(tmpdir(), 'specscript-scale-')), q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * p) - 1)];
try {
  const replace: Record<string, string> = {}, put = (at: string, name: string, text: string) => { writeFileSync(join(work, name), text); replace[at] = join(work, name); };
  put(join(LAB, 'tests/zz_scale_test.go'), 'scale.go', TEST);
  if (o['n-plus-one']) {
    const f = join(LAB, 'domain/task/zz_views.go'), s = readFileSync(f, 'utf8'), at = 'func (s *TaskService) TasksOfCase(', body = s.slice(s.indexOf(at)), loop = /\tfor _, (\w+) := range (\w+) \{\n/.exec(body);
    if (!loop) throw new Error('контроль: в TasksOfCase не найден цикл по записям');
    put(f, 'views.go', s.replace(body, body.replace(loop[0], `${loop[0]}\t\t\tif _, err := st.Tasks().Get(ctx, ${loop[1]}.ID); err != nil {\n\t\t\t\treturn err\n\t\t\t}\n`)));
  }
  Object.assign(replace, placesOverlay(LAB, 'specdev/lab', work));
  writeFileSync(join(work, 'overlay.json'), JSON.stringify({ Replace: replace }));
  const bin = join(work, 'scale.test');
  await exec('go', ['test', '-c', '-vet=off', '-overlay', join(work, 'overlay.json'), '-o', bin, './tests'], { cwd: LAB, maxBuffer: 1 << 26 });
  const run = async (at: string, rounds: number, count: boolean, places = false): Promise<Row[]> => {
    const out = join(work, 'rows.jsonl');
    await exec(bin, ['-test.run=^TestScale$'], { cwd: join(LAB, 'tests'), maxBuffer: 1 << 26, env: { ...process.env, SPEC_VIA: 'http', SPEC_PG_URL: at, SCALE_DB: url, SCALE_OUT: out, MEASURE_PLACES: places ? '1' : '', SCALE_ROUNDS: String(rounds), SCALE_SIZES: o.sizes, SCALE_OPS: o.ops, SCALE_COUNT: count ? '1' : '' } });
    return readFileSync(out, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  };
  // счёт: через посредника, запросы между метками
  const zero = (): SqlCount => ({ total: 0, reads: 0, writes: 0, transactions: 0, other: 0 }), now = zero(), seen: SqlCount[] = [], sockets = new Set<Socket>(), to = new URL(url);
  const proxy = createServer(client => {
    const db = connect({ host: to.hostname, port: Number(to.port || 5432) }), see = sqlCounter(now);
    for (const s of [client, db]) { sockets.add(s); s.setNoDelay(true); s.on('error', () => { client.destroy(); db.destroy(); }).on('close', () => sockets.delete(s)); }
    client.on('data', (d: Buffer) => {
      if (d.includes("SELECT 'scale-begin'")) { Object.assign(now, zero()); return; }
      if (d.includes("SELECT 'scale-end'")) { seen.push({ ...now }); return; }
      see(d);
    });
    client.pipe(db).pipe(client);
  });
  await new Promise<void>(ok => proxy.listen(0, '127.0.0.1', ok));
  const via = new URL(url);
  via.hostname = '127.0.0.1'; via.port = String((proxy.address() as AddressInfo).port); via.searchParams.set('sslmode', 'disable');
  let counted: Row[];
  try { counted = await run(via.href, 1, true); } finally { for (const s of sockets) s.destroy(); proxy.close(); }
  // прогрев тоже между метками: берём вторые проходы. pgx готовит запросы заранее — метка идёт одним или двумя сообщениями
  const step = seen.length / counted.length;
  const traced = await run(url, 1, false, true);
  const times = await run(url, Number(o.rounds), false);
  const rows = counted.map((r, i) => { const us = times.filter(t => t.op === r.op && t.n === r.n).map(t => t.us); return { op: r.op, n: r.n, sql: seen[(i + 1) * step - 1], objects: r.objects, samples: us.length, median: q(us, 0.5), p95: q(us, 0.95), us }; });
  console.log(`${cpus()[0].model}, повторов ${o.rounds}${o['n-plus-one'] ? ', контроль N+1' : ''}; отметок на операцию ${step}`);
  for (const r of rows) console.log([r.op, r.n, `SQL ${r.sql.total} (чт ${r.sql.reads}, зап ${r.sql.writes}, тр ${r.sql.transactions})`, `выделений ${r.objects}`, `медиана ${(r.median / 1000).toFixed(2)} мс`, `P95 ${(r.p95 / 1000).toFixed(2)} мс`].join('\t'));
  // что растёт: место, у которого запросов на большем размере больше, чем на меньшем
  const placeOf = placeReader(loadIR(join(LAB, '../out/model.ir.json')), 'go', f => readFileSync(replace[join(LAB, f)] ?? join(LAB, f), 'utf8'));
  const sizes = o.sizes.split(',').map(Number), low = Math.min(...sizes), high = Math.max(...sizes);
  const byPlace = (op: string, n: number) => { const m = new Map<string, { place: string; go: string; times: number }>(); for (const p of (traced.find(r => r.op === op && r.n === n)?.queries ?? []).map(placeOf)) { const k = `${placeText(p)} ${p.go}`, x = m.get(k); if (x) x.times++; else m.set(k, { place: placeText(p), go: p.go, times: 1 }); } return m; };
  const growth = low === high ? [] : o.ops.split(',').flatMap(op => { const a = byPlace(op, low); return [...byPlace(op, high)].filter(([, x]) => x.times > 1).map(([k, x]) => ({ op, place: x.place, go: x.go, perRecord: Number(((x.times - (a.get(k)?.times ?? 0)) / (high - low)).toFixed(3)) })).filter(x => x.perRecord > 0); });
  for (const g of growth) console.log(`растёт\t${g.op}\t+${g.perRecord} запроса на запись\t${g.place}; ${g.go}`);
  if (o.out) writeFileSync(o.out, JSON.stringify({ machine: cpus()[0].model, control: !!o['n-plus-one'], rows, growth }, null, 1));
  if (o.check) for (const r of rows) {
    const want = EXPECTED[r.op](r.n);
    if (r.sql.total !== want) { console.error(`✖ ${r.op}, записей ${r.n}: запросов ${r.sql.total}, ожидалось ${want}`); process.exitCode = 1; }
  }
} finally { rmSync(work, { recursive: true, force: true }); }

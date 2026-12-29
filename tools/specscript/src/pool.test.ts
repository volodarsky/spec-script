// Одновременных команд больше, чем соединений в пуле (1.78.1): служба собрана как рабочая (pg.New и pg.NewIDs на одном пуле), и ни одна
// команда не ждёт второго соединения, держа первое. Раньше id новой записи брался через пул вне транзакции — и сервис вставал навсегда.
// node --test src/pool.test.ts; нужны Go и SPEC_PG_URL, база своя.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const TOOLS = join(import.meta.dirname, '..'), LAB = join(TOOLS, '../lab/go');
const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL ? 'нет SPEC_PG_URL' : false;
const pg = (...a: string[]) => spawnSync(join(TOOLS, 'scripts/pg.sh'), a, { cwd: TOOLS, encoding: 'utf8', env: { ...process.env, SPEC_PG_SUFFIX: '_pool' } });
const TEST = `package tests

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"specdev/lab/api"
	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/specrt"
)

func free(s *domain.Service) *domain.Service { s.SetPolicy(specrt.AllowAll); return s }

func TestPool(t *testing.T) {
	h := newHarness(t)
	var ids []string
	for i := range 3 {
		c := domain.SampleCase(domain.CaseStatusOpen)
		c.ID, c.Title, c.Number = fmt.Sprintf("00000000-0000-7000-8000-0000000009%02d", i), fmt.Sprint("дело ", i), fmt.Sprint("N-", 900+i)
		h.st.PutCase(c)
		ids = append(ids, c.ID)
	}
	cfg, err := pgxpool.ParseConfig(os.Getenv("SPEC_PG_URL"))
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 2
	cfg.ConnConfig.RuntimeParams["search_path"] = pg.SchemaName
	db, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	h1 := newAPI(free(domain.NewService(pg.New(db), pg.NewIDs(db), impl.Effects())))
	codes := make(chan string, 60)
	for r := range 20 {
		for _, id := range ids {
			go func() {
				req := httptest.NewRequest(http.MethodPost, "/cases/"+id+"/plan-tasks", strings.NewReader(\`{"tasks":[\`+strings.TrimSuffix(strings.Repeat(\`{"note":"n","dueOn":"2026-11-12"},\`, r%5+1), ",")+\`]}\`))
				req.Header.Set("Content-Type", "application/json")
				req.Header.Set("X-Actor", "Clerk")
				req.Header.Set("X-Actor-Id", "e-1")
				rec := httptest.NewRecorder()
				h1.ServeHTTP(rec, req)
				codes <- fmt.Sprint(rec.Code, " ", rec.Body)
			}()
		}
	}
	for done, late := 0, time.After(20*time.Second); done < 60; done++ {
		select {
		case c := <-codes:
			if !strings.HasPrefix(c, "200 ") {
				t.Fatal(c)
			}
		case <-late:
			t.Fatalf("зависло: выполнено %d из 60, занято соединений %d из %d", done, db.Stat().AcquiredConns(), db.Stat().MaxConns())
		}
	}
	// id не повторились и не пропали: по 3 подзадачи в среднем на запрос
	var n int
	if err := db.QueryRow(context.Background(), "SELECT count(DISTINCT id) FROM task").Scan(&n); err != nil || n != 180 {
		t.Fatalf("подзадач %d, %v", n, err)
	}
	// вне команды id — отдельным запросом; пачка — одним, в порядке последовательности
	seen, take := map[string]bool{}, pg.NewIDs(db)
	if err := pg.New(db).Do(context.Background(), func(st domain.Store) error {
		for i := range 5 {
			seen[specrt.NewID(context.Background(), st, take, "Task", "", 5-i)] = true
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	seen[take.New("Task", "")] = true
	if len(seen) != 6 {
		t.Fatal(seen)
	}
	// все соединения заняты: со сроком запрос получает ответ, а не ждёт (1.81.0); освободились — снова выполняется
	limited := api.New(free(domain.NewService(pg.New(db), pg.NewIDs(db), impl.Effects())), api.WithTimeout(300*time.Millisecond))
	get := func() int {
		req := httptest.NewRequest(http.MethodGet, "/cases/"+ids[0], nil)
		req.Header.Set("X-Actor", "Clerk")
		req.Header.Set("X-Actor-Id", "e-1")
		rec := httptest.NewRecorder()
		limited.ServeHTTP(rec, req)
		return rec.Code
	}
	var held []*pgxpool.Conn
	for range 2 {
		c, err := db.Acquire(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		held = append(held, c)
	}
	start, busy := time.Now(), get()
	if took := time.Since(start); busy != http.StatusGatewayTimeout || took > 5*time.Second {
		t.Fatal("пул занят: ", busy, " за ", took)
	}
	for _, c := range held {
		c.Release()
	}
	if free := get(); free != http.StatusOK {
		t.Fatal("пул свободен: ", free)
	}
	for set, want := range map[string]string{"": "30s", "2m": "2m0s", "0": "0s", "-1s": "ошибка", "30": "ошибка"} {
		cfg, err := app.FromEnv(func(k string) string {
			switch {
			case strings.HasSuffix(k, "_REQUEST_TIMEOUT"):
				return set
			case strings.HasSuffix(k, "_DATABASE_URL"):
				return "postgres://x"
			}
			return ""
		})
		got := cfg.RequestTimeout.String()
		if err != nil {
			got = "ошибка"
		}
		if got != want {
			t.Errorf("срок %q: %s, ожидалось %s (%v)", set, got, want, err)
		}
	}
}
`;

test('команд больше, чем соединений: все выполнены, id не повторяются; занятый пул — 504 в срок', { skip, timeout: 120_000 }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'specscript-pool-')), db = pg();
  try {
    assert.equal(db.status, 0, db.stderr);
    writeFileSync(join(work, 'pool.go'), TEST);
    writeFileSync(join(work, 'overlay.json'), JSON.stringify({ Replace: { [join(LAB, 'tests/zz_pool_test.go')]: join(work, 'pool.go') } }));
    const p = spawn('go', ['test', '-count=1', '-timeout', '90s', '-overlay', join(work, 'overlay.json'), '-run', '^TestPool$', '-v', './tests'], { cwd: LAB, env: { ...process.env, SPEC_VIA: 'http', SPEC_PG_URL: db.stdout.trim() } });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', x => { out += x; });
    const code = await new Promise(ok => p.on('close', ok));
    assert.equal(code, 0, out);
    assert.match(out, /--- PASS: TestPool/);
  } finally { rmSync(work, { recursive: true, force: true }); pg('drop', TOOLS); }
});

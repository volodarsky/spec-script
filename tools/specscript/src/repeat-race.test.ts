// Повтор сообщения и решение человека на Postgres (R3 плана 1.78): две доставки одного сообщения встают на ключе вместе, потом идут
// по очереди. Как бы они ни встали, эффект один и решение одно. node --test src/repeat-race.test.ts; нужны Go и SPEC_PG_URL, база своя.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const TOOLS = join(import.meta.dirname, '..'), LAB = join(TOOLS, '../lab/go');
const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL ? 'нет SPEC_PG_URL' : false;
const pg = (...a: string[]) => spawnSync(join(TOOLS, 'scripts/pg.sh'), a, { cwd: TOOLS, encoding: 'utf8', env: { ...process.env, SPEC_PG_SUFFIX: '_repeat' } });
const TEST = `package tests

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/specrt"
)

func TestRepeatRace(t *testing.T) {
	h := newHarness(t)
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(os.Getenv("SPEC_PG_URL"))
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = pg.SchemaName
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc := domain.NewService(pg.New(db), pg.NewIDs(db), impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	count := func(sql string, a ...any) (n int) {
		t.Helper()
		if err := db.QueryRow(ctx, sql, a...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	until := func(what string, f func() bool) {
		t.Helper()
		for end := time.Now().Add(10 * time.Second); !f(); time.Sleep(5 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatal("не дождались: ", what)
			}
		}
	}
	report := func(ctx context.Context, id string) error {
		_, err := svc.Report(ctx, domain.ActorSystem, id, domain.ReportInput{Reading: 5, Marks: []int64{1}})
		return err
	}
	for i, x := range []struct {
		first, second string
		runs, repeats int    // выполнений (с прежним) и подтверждённых повторов
		errs          [2]string
	}{
		{"yes", "yes", 1, 1, [2]string{}},
		{"yes", "no", 1, 1, [2]string{}},   // первое решение остаётся
		{"no", "yes", 2, 0, [2]string{}},   // выполнено как новое — «повтор» опоздал
		{"no", "no", 2, 0, [2]string{}},
		{"yes", "", 1, 1, [2]string{}},     // обычная доставка после решения
		{"no", "", 2, 0, [2]string{}},
		{"", "yes", 1, 1, [2]string{"RepeatUnclear", ""}},
		{"", "no", 2, 0, [2]string{"RepeatUnclear", ""}},
		{"", "", 1, 0, [2]string{"RepeatUnclear", "RepeatUnclear"}},
	} {
		m := domain.SampleMeter(domain.MeterStatusActive)
		m.ID, m.Serial = fmt.Sprint(9000+i), int64(9000+i)
		h.st.PutMeter(m)
		former, key := fmt.Sprint("kafka:readings:B#", i), fmt.Sprint(specrt.MessageKeys, "readings:event:B:", i)
		if err := report(specrt.WithRequestKey(ctx, former), m.ID); err != nil {
			t.Fatal(err)
		}
		events := count("SELECT count(*) FROM outbox")
		hold, err := db.BeginTx(ctx, pgx.TxOptions{})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := hold.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext('request:' || $1))", key); err != nil {
			t.Fatal(err)
		}
		// обе встали на ключе: первая — первой, дальше Postgres пускает их по порядку
		var out [2]chan error
		for n, decided := range []string{x.first, x.second} {
			c := specrt.WithMessageKey(ctx, key)
			switch decided {
			case "yes":
				c = specrt.WithFormerKey(c, former, time.Time{})
			case "":
				c = specrt.WithUnsureKey(c, former, time.Time{})
			}
			out[n] = make(chan error, 1)
			go func() { out[n] <- report(c, m.ID) }()
			until("доставка ждёт ключ", func() bool {
				return count("SELECT count(*) FROM pg_locks l JOIN pg_database d ON d.oid = l.database WHERE d.datname = current_database() AND locktype = 'advisory' AND NOT granted") == n+1
			})
		}
		if err := hold.Rollback(ctx); err != nil {
			t.Fatal(err)
		}
		for n := range out {
			got, de := "", (*specrt.DomainError)(nil)
			if err := <-out[n]; errors.As(err, &de) {
				got = de.Code
			} else if err != nil {
				t.Fatal(err)
			}
			if got != x.errs[n] {
				t.Errorf("%q и %q: доставка %d — %q, ожидалось %q", x.first, x.second, n+1, got, x.errs[n])
			}
		}
		runs := count("SELECT count(*) FROM journal WHERE outcome = 'ok' AND aggregate = 'Meter' AND aggregate_id = $1", m.ID)
		repeats := count("SELECT count(*) FROM journal WHERE outcome = 'ok:repeat' AND aggregate = 'Meter' AND aggregate_id = $1", m.ID)
		step, more := count("SELECT step FROM meter WHERE id = $1::bigint", m.ID), count("SELECT count(*) FROM outbox")-events
		if runs != x.runs || repeats != x.repeats || step != int(m.Step)+x.runs || more != x.runs-1 {
			t.Errorf("%q и %q: выполнено %d (нужно %d), повторов %d (%d), шаг %d, новых событий %d", x.first, x.second, runs, x.runs, repeats, x.repeats, step, more)
		}
	}
}
`;

test('две доставки одного сообщения: эффект один, решение одно', { skip, timeout: 120_000 }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'specscript-repeat-')), db = pg();
  try {
    assert.equal(db.status, 0, db.stderr);
    writeFileSync(join(work, 'repeat.go'), TEST);
    writeFileSync(join(work, 'overlay.json'), JSON.stringify({ Replace: { [join(LAB, 'tests/zz_repeat_test.go')]: join(work, 'repeat.go') } }));
    const p = spawn('go', ['test', '-count=1', '-timeout', '90s', '-overlay', join(work, 'overlay.json'), '-run', '^TestRepeatRace$', '-v', './tests'], { cwd: LAB, env: { ...process.env, SPEC_PG_URL: db.stdout.trim() } });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', x => { out += x; });
    const code = await new Promise(ok => p.on('close', ok));
    assert.equal(code, 0, out);
    assert.match(out, /--- PASS: TestRepeatRace/);
  } finally { rmSync(work, { recursive: true, force: true }); pg('drop', TOOLS); }
});

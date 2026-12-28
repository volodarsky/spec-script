package pgrt

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/specscript/specrt"
)

// fakePub — запоминает отправленное; fail — следующая отправка завершится ошибкой.
type fakePub struct {
	got  [][]specrt.Envelope
	fail bool
}

func (p *fakePub) Publish(_ context.Context, es []specrt.Envelope) error {
	if p.fail {
		p.fail = false
		return errors.New("брокер недоступен")
	}
	p.got = append(p.got, es)
	return nil
}

// fixtures — отдельная схема с одной таблицей outbox (как в схеме проекта, src/ddl.ts).
type fixtures struct{ db *pgxpool.Pool }

func relayFixture(t *testing.T, n int) (*fixtures, *fakePub, *Relay) {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if _, err := db.Exec(ctx, `DROP SCHEMA IF EXISTS pgrt_test CASCADE; CREATE SCHEMA pgrt_test;`); err != nil {
		t.Fatal(err)
	}
	cfg := db.Config()
	cfg.ConnConfig.RuntimeParams["search_path"] = "pgrt_test"
	db.Close()
	if db, err = pgxpool.NewWithConfig(ctx, cfg); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if _, err := db.Exec(ctx, `CREATE TABLE outbox (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  aggregate text NOT NULL,
  aggregate_id text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
)`); err != nil {
		t.Fatal(err)
	}
	f := &fixtures{db: db}
	for i := range n {
		if _, err := f.db.Exec(context.Background(), "INSERT INTO outbox (name, aggregate, aggregate_id, data) VALUES ($1, 'Invoice', 'inv-1', $2)",
			"E"+string(rune('a'+i)), json.RawMessage(`{"invoiceId":"inv-1"}`)); err != nil {
			t.Fatal(err)
		}
	}
	pub := &fakePub{}
	return f, pub, &Relay{DB: f.db, Pub: pub, Source: "billing", Batch: 2}
}

func outboxLen(t *testing.T, f *fixtures) (n int) {
	if err := f.db.QueryRow(context.Background(), "SELECT count(*) FROM outbox").Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestRelayBatchesInOrderAndDeletes(t *testing.T) {
	f, pub, r := relayFixture(t, 3)
	ctx := context.Background()
	for _, want := range []int{2, 1, 0} {
		if n, err := r.Once(ctx); err != nil || n != want {
			t.Fatalf("Once = %d, %v; ждали %d", n, err, want)
		}
	}
	var types, ids []string
	for _, b := range pub.got {
		for _, e := range b {
			types, ids = append(types, e.Type), append(ids, e.ID)
		}
	}
	if got := len(types); got != 3 || types[0] != "Ea" || types[1] != "Eb" || types[2] != "Ec" || ids[0] != "1" || ids[2] != "3" {
		t.Fatalf("порядок: %v %v", types, ids)
	}
	e := pub.got[0][0]
	if e.Source != "billing" || e.Aggregate != "Invoice" || e.AggregateID != "inv-1" || e.Time.IsZero() || e.Time.Location().String() != "UTC" || string(e.Data) != `{"invoiceId": "inv-1"}` {
		t.Fatalf("конверт: %+v (data %s)", e, e.Data)
	}
	if outboxLen(t, f) != 0 {
		t.Fatal("отправленное не удалено из outbox")
	}
}

func TestRelayRetriesSameIDsAfterFailure(t *testing.T) {
	f, pub, r := relayFixture(t, 1)
	pub.fail = true
	if _, err := r.Once(context.Background()); err == nil {
		t.Fatal("ждали ошибку отправки")
	}
	if outboxLen(t, f) != 1 {
		t.Fatal("после ошибки событие должно остаться в outbox")
	}
	if n, err := r.Once(context.Background()); err != nil || n != 1 || pub.got[0][0].ID != "1" {
		t.Fatalf("повтор: %d, %v, %+v", n, err, pub.got)
	}
}

func TestRelaySingleActive(t *testing.T) {
	f, pub, r := relayFixture(t, 1)
	ctx := context.Background()
	tx, err := f.db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", relayLock); err != nil {
		t.Fatal(err)
	}
	if n, err := r.Once(ctx); err != nil || n != 0 || len(pub.got) != 0 {
		t.Fatalf("пока работает другой Relay, этот не отправляет: %d, %v", n, err)
	}
}

// Pub и обработчики процесса вместе (#11): обработчик получает событие после Pub, его ошибка повторяет только его,
// а следующие события в Pub не задерживает.
func TestRelayThen(t *testing.T) {
	f, pub, r := relayFixture(t, 3)
	ctx, then := context.Background(), &fakePub{fail: true}
	r.Then = then
	if n, err := r.Once(ctx); err == nil || n != 0 || len(pub.got) != 1 || outboxLen(t, f) != 3 {
		t.Fatalf("ошибка обработчика: n=%d err=%v ушло %d, в outbox %d", n, err, len(pub.got), outboxLen(t, f))
	}
	then.fail = true
	if _, err := r.Once(ctx); err == nil || len(pub.got) != 2 { // третье событие ушло, хотя первые не обработаны
		t.Fatalf("err=%v, отправок %d", err, len(pub.got))
	}
	for range 2 {
		if _, err := r.Once(ctx); err != nil {
			t.Fatal(err)
		}
	}
	names := func(p *fakePub) (s string) {
		for _, b := range p.got {
			for _, e := range b {
				s += e.Type
			}
		}
		return s
	}
	if names(pub) != "EaEbEc" || names(then) != "EaEbEc" || outboxLen(t, f) != 0 || len(r.sent) != 0 {
		t.Fatalf("в Pub %s, обработчику %s, осталось %d, помнит %d", names(pub), names(then), outboxLen(t, f), len(r.sent))
	}
}

// Pub недоступен: обработчик не получает того, что не ушло; отправленное раньше — дообрабатывает.
func TestRelayThenAfterPubFailure(t *testing.T) {
	f, pub, r := relayFixture(t, 3)
	ctx, then := context.Background(), &fakePub{fail: true}
	r.Then = then
	_, _ = r.Once(ctx)
	pub.fail = true
	if n, err := r.Once(ctx); err == nil || n != 2 || len(then.got) != 1 || outboxLen(t, f) != 1 {
		t.Fatalf("n=%d err=%v, обработано пачек %d, осталось %d", n, err, len(then.got), outboxLen(t, f))
	}
}

// @hold под потоком: команда, которая запись только держит, не обгоняет ту, что пришла раньше её менять, — иначе поток
// держателей отодвигал бы изменение без конца (1.71.0). Файл написан руками (не zz_).
package tests

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"specdev/lab/domain"
)

func TestHoldQueue(t *testing.T) {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL: в памяти команды идут по одной")
	}
	h := newHarness(t)
	u := domain.SampleUnit(domain.UnitStatusActive)
	h.st.PutUnit(u)
	ctx, stop := context.WithTimeout(h.ctx, 20*time.Second)
	defer stop()
	db, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close(context.Background()) }()
	waiting := func(n int) { // столько транзакций ждут блокировку
		t.Helper()
		for got := -1; got != n; time.Sleep(5 * time.Millisecond) {
			if err := db.QueryRow(ctx, "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").Scan(&got); err != nil {
				t.Fatalf("ждут %d, а нужно %d: %v", got, n, err)
			}
		}
	}
	order, end := make(chan string, 4), make(chan error, 4)
	run := func(name string, take func(domain.UnitRepo) error, until <-chan struct{}) {
		end <- h.st.Do(ctx, func(tx domain.Store) error {
			if err := take(tx.Units()); err != nil {
				return err
			}
			order <- name
			if until != nil {
				<-until
			}
			return nil
		})
	}
	hold := func(r domain.UnitRepo) error { _, err := r.Hold(ctx, u.ID); return err }
	change := func(r domain.UnitRepo) error { _, err := r.Get(ctx, u.ID); return err }
	next := func(want string) {
		t.Helper()
		select {
		case got := <-order:
			if got != want {
				t.Fatalf("прошёл %s, а очередь — %s", got, want)
			}
		case <-ctx.Done():
			t.Fatalf("%s не прошёл", want)
		}
	}
	first, changed := make(chan struct{}), make(chan struct{})
	go run("держатель 1", hold, first)
	next("держатель 1")
	go run("держатель 2", hold, first) // держать одну запись можно вместе
	next("держатель 2")
	go run("изменение", change, changed)
	waiting(1)
	go run("держатель 3", hold, nil)
	waiting(2)
	close(first)
	next("изменение")
	close(changed)
	next("держатель 3")
	for range 4 {
		if err := <-end; err != nil {
			t.Error(err)
		}
	}
}

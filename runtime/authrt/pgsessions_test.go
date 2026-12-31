package authrt

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Сессии в Postgres: запись, чтение, продление, истечение, удаление (SPEC_PG_URL — база для опытов; таблица временная).
func TestPgSessions(t *testing.T) {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	cfg := db.Config()
	cfg.MaxConns = 1
	one, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer one.Close()
	if _, err := one.Exec(ctx, "CREATE TEMP TABLE auth_session (key text PRIMARY KEY, data jsonb NOT NULL, until timestamptz NOT NULL)"); err != nil {
		t.Fatal(err)
	}
	s := PgSessions{DB: one}
	k := SessionKey("cookie-1")
	if x, err := s.Get(ctx, k); x != nil || err != nil {
		t.Fatalf("пусто: %v %v", x, err)
	}
	in := &Session{Scheme: "staff", Access: "a", Refresh: "r", Until: time.Now().Add(time.Hour), Claims: Claims{"sub": "u-1"}}
	if err := s.Put(ctx, k, in); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(ctx, k)
	if err != nil || got == nil || got.Refresh != "r" || got.Claims.String("sub") != "u-1" {
		t.Fatalf("чтение: %+v %v", got, err)
	}
	in.Access = "a2"
	if err := s.Put(ctx, k, in); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.Get(ctx, k); got.Access != "a2" {
		t.Errorf("обновление: %s", got.Access)
	}
	if err := s.Put(ctx, SessionKey("old"), &Session{Scheme: "staff", Until: time.Now().Add(-time.Minute)}); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.Get(ctx, SessionKey("old")); got != nil {
		t.Error("истёкшая сессия читается")
	}
	if err := s.Delete(ctx, k); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.Get(ctx, k); got != nil {
		t.Error("удалённая сессия читается")
	}
}

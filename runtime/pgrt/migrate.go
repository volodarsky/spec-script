package pgrt

// Применение миграций; список миграций — из проекта (pg/zz_migrations.go).

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Migration struct {
	Version int
	Name    string
	SQL     string
}

// Migrate применяет к базе ещё не применённые миграции — каждую в своей транзакции, по порядку.
// Одновременный запуск из нескольких процессов безопасен: миграции идут под advisory-блокировкой.
func Migrate(ctx context.Context, db *pgxpool.Pool, migrations []Migration) error {
	conn, err := db.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()
	const lock = 7_318_201 // произвольный ключ блокировки миграций
	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock($1)", lock); err != nil {
		return err
	}
	defer conn.Exec(context.WithoutCancel(ctx), "SELECT pg_advisory_unlock($1)", lock)

	if _, err := conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
  version integer PRIMARY KEY,
  name text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
)`); err != nil {
		return err
	}
	var applied int
	if err := conn.QueryRow(ctx, "SELECT coalesce(max(version), 0) FROM schema_migrations").Scan(&applied); err != nil {
		return err
	}
	for _, m := range migrations {
		if m.Version <= applied {
			continue
		}
		tx, err := conn.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, UpSQL(m.SQL)); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("миграция %04d_%s: %w", m.Version, m.Name, err)
		}
		if _, err := tx.Exec(ctx, "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)", m.Version, m.Name); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	}
	return nil
}

// UpSQL — текст миграции для применения: в разметке goose — только раздел Up (до «-- +goose Down»);
// остальная разметка goose — комментарии, Postgres их пропускает.
func UpSQL(sql string) string {
	for _, mark := range []string{"\n-- +goose Down", "\n--+goose Down"} {
		if i := strings.Index(sql, mark); i >= 0 {
			return sql[:i+1]
		}
	}
	return sql
}

// Rerunnable — миграция отмечена генератором как повторно применимая (specscript evolve, 0.17): тест выполняет её дважды.
func Rerunnable(sql string) bool {
	return strings.Contains(sql, "-- specscript: повторно применима")
}

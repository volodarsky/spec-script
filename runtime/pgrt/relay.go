// Package pgrt — общий код хранилища Postgres: доставка событий из outbox и применение миграций.
// От модели не зависит; генерируемый пакет pg проекта даёт к нему обёртки (zz_runtime.go).
package pgrt

// Relay — доставка событий из outbox.

import (
	"context"
	"encoding/json"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/specscript/specrt"
)

// relayLock — ключ advisory lock: события отправляет один Relay на базу, даже если экземпляров сервиса несколько.
const relayLock = 7_318_202

// Relay читает outbox по порядку записи, отправляет пачку и удаляет отправленное — в одной транзакции.
//
//   - Доставка «хотя бы один раз»: если отправка прошла, а транзакция не зафиксировалась,
//     события уйдут повторно с теми же ID (ID — номер строки outbox).
//   - Порядок: события одного агрегата пишутся по очереди (строка агрегата блокируется командой),
//     поэтому номер в outbox растёт вместе с версией; Relay отправляет по возрастанию номера.
//     Строка, зафиксированная позже строки с большим номером, не теряется: Relay не помнит «до какого
//     номера отправлено», а удаляет отправленное.
type Relay struct {
	DB     *pgxpool.Pool
	Pub    specrt.Publisher
	Source string          // источник в конверте (domain.Source)
	Batch  int             // событий за раз; по умолчанию 100
	OnErr  func(err error) // ошибки Run (отправка повторится); по умолчанию — молча
}

// Once отправляет одну пачку. Возвращает число отправленных (0 — пусто или работает другой Relay).
func (r *Relay) Once(ctx context.Context) (int, error) {
	tx, err := r.DB.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var locked bool
	if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock($1)", relayLock).Scan(&locked); err != nil || !locked {
		return 0, err
	}
	rows, err := tx.Query(ctx, "SELECT id, name, aggregate, aggregate_id, data, created_at FROM outbox ORDER BY id LIMIT $1", r.batch())
	if err != nil {
		return 0, err
	}
	var envs []specrt.Envelope
	var ids []int64
	for rows.Next() {
		var id int64
		var data []byte
		e := specrt.Envelope{Source: r.Source}
		if err := rows.Scan(&id, &e.Type, &e.Aggregate, &e.AggregateID, &data, &e.Time); err != nil {
			rows.Close()
			return 0, err
		}
		e.ID, e.Time, e.Data = strconv.FormatInt(id, 10), e.Time.UTC(), json.RawMessage(data)
		envs, ids = append(envs, e), append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return 0, err
	}
	if len(envs) == 0 {
		return 0, nil
	}
	if err := r.Pub.Publish(ctx, envs); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, "DELETE FROM outbox WHERE id = ANY($1)", ids); err != nil {
		return 0, err
	}
	return len(envs), tx.Commit(ctx)
}

// Run отправляет, пока не отменят ctx: полная пачка — сразу следующая, иначе пауза every.
func (r *Relay) Run(ctx context.Context, every time.Duration) error {
	for {
		n, err := r.Once(ctx)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil && r.OnErr != nil {
			r.OnErr(err)
		}
		if err == nil && n == r.batch() {
			continue
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(every):
		}
	}
}

func (r *Relay) batch() int {
	if r.Batch <= 0 {
		return 100
	}
	return r.Batch
}

// Package pgrt — общий код хранилища Postgres: доставка событий из outbox и применение миграций.
// От модели не зависит; генерируемый пакет pg проекта даёт к нему обёртки (zz_runtime.go).
package pgrt

// Relay — доставка событий из outbox.

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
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
	DB  *pgxpool.Pool
	Pub specrt.Publisher
	// Then — кому ещё отдать событие после Pub (обработчики в процессе рядом с Kafka). Ошибка Then повторяет только Then:
	// в Pub событие второй раз не уходит и следующие не задерживает. Что уже ушло, помнит процесс: после его перезапуска
	// (или когда Relay перешёл к другому экземпляру) необработанное уйдёт в Pub снова — с тем же ID.
	Then   specrt.Publisher
	Source string          // источник в конверте (domain.Source)
	Batch  int             // событий за раз; по умолчанию 100
	OnErr  func(err error) // ошибки Run (отправка повторится); по умолчанию — молча

	sent map[int64]bool // ушло в Pub, но ещё не обработано Then
}

// Once отправляет одну пачку. Возвращает число событий, с которыми закончено (0 — пусто или работает другой Relay).
func (r *Relay) Once(ctx context.Context) (int, error) {
	n, _, err := r.once(ctx)
	return n, err
}

// more — пачка была полной: следующая ждёт, пауза не нужна.
func (r *Relay) once(ctx context.Context) (n int, more bool, err error) {
	tx, err := r.DB.Begin(ctx)
	if err != nil {
		return 0, false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var locked bool
	if err := tx.QueryRow(ctx, "SELECT pg_try_advisory_xact_lock($1)", relayLock).Scan(&locked); err != nil || !locked {
		return 0, false, err
	}
	sent := make([]int64, 0, len(r.sent))
	for id := range r.sent {
		sent = append(sent, id)
	}
	envs, ids, err := r.load(ctx, tx, "WHERE id <> ALL($2)", sent)
	if err != nil {
		return 0, false, err
	}
	more = len(ids) == r.batch()
	var pubErr error
	if len(envs) > 0 {
		pubErr = r.Pub.Publish(ctx, envs)
	}
	if pubErr != nil {
		more, ids = false, nil
	}
	if r.Then != nil {
		// отправленное запоминается до обработчиков: их ошибка или откат не отправят его в Pub ещё раз
		if r.sent == nil {
			r.sent = map[int64]bool{}
		}
		for _, id := range ids {
			r.sent[id], sent = true, append(sent, id)
		}
		if envs, ids, err = r.load(ctx, tx, "WHERE id = ANY($2)", sent); err != nil {
			return 0, more, errors.Join(pubErr, err)
		}
		if len(envs) > 0 {
			if err := r.Then.Publish(ctx, envs); err != nil {
				return 0, more, errors.Join(pubErr, err)
			}
		}
	}
	if len(ids) == 0 {
		return 0, more, pubErr
	}
	if _, err := tx.Exec(ctx, "DELETE FROM outbox WHERE id = ANY($1)", ids); err != nil {
		return 0, false, errors.Join(pubErr, err)
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, false, errors.Join(pubErr, err)
	}
	for _, id := range ids {
		delete(r.sent, id)
	}
	return len(ids), more, pubErr
}

func (r *Relay) load(ctx context.Context, tx pgx.Tx, where string, known []int64) ([]specrt.Envelope, []int64, error) {
	rows, err := tx.Query(ctx, "SELECT id, name, aggregate, aggregate_id, data, created_at FROM outbox "+where+" ORDER BY id LIMIT $1", r.batch(), known)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var envs []specrt.Envelope
	var ids []int64
	for rows.Next() {
		var id int64
		var data []byte
		e := specrt.Envelope{Source: r.Source}
		if err := rows.Scan(&id, &e.Type, &e.Aggregate, &e.AggregateID, &data, &e.Time); err != nil {
			return nil, nil, err
		}
		e.ID, e.Time, e.Data = strconv.FormatInt(id, 10), e.Time.UTC(), json.RawMessage(data)
		envs, ids = append(envs, e), append(ids, id)
	}
	return envs, ids, rows.Err()
}

// Run отправляет, пока не отменят ctx: полная пачка — сразу следующая, иначе пауза every.
func (r *Relay) Run(ctx context.Context, every time.Duration) error {
	for {
		_, more, err := r.once(ctx)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil && r.OnErr != nil {
			r.OnErr(err)
		}
		if more {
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

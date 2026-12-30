package filert

// Сверка учёта с хранилищем: ничего не меняет и не удаляет, только называет расхождения.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"

	"github.com/jackc/pgx/v5"
)

// Lister — хранилище, которое умеет перечислять ключи: нужно Uploads.Unknown. Умеют s3rt и Mem.
type Lister interface {
	// List — до limit ключей по возрастанию, начиная после after.
	List(ctx context.Context, after string, limit int) ([]string, error)
}

// Виды расхождений.
const (
	Lost        = "lost"        // файла (этой версии) в хранилище нет
	Mismatch    = "mismatch"    // лежит другое: не тот размер или не та контрольная сумма
	Unavailable = "unavailable" // проверить не удалось: хранилище не ответило или отказало; о самом файле это ничего не говорит
	Unread      = "unread"      // файл больше остатка бюджета: сверены только размер и сумма, которую назвало хранилище
)

// Finding — расхождение по одной загрузке.
type Finding struct {
	Kind   string
	Upload Upload
	Err    error
}

// Audited — итог сверки. Next — с какой загрузки продолжить (пусто — дошли до конца); Read — сколько байт прочитано.
type Audited struct {
	Files, Read int64
	Findings    []Finding
	Next        string
}

// Audit сверяет до limit загрузок после after с хранилищем: есть ли версия, те ли размер и сумма. Содержимое читается, пока не
// кончится бюджет budget байт; 0 — не читается вовсе. Хранилище не ответило — сверка останавливается на этой загрузке: Next назовёт предыдущую.
func (s *Uploads) Audit(ctx context.Context, after string, limit int, budget int64) (out Audited, err error) {
	rows, err := s.DB.Query(ctx, "SELECT id FROM file_uploads WHERE id > $1 AND state IN ('stored', 'bound', 'protected') ORDER BY id LIMIT $2", after, limit)
	if err != nil {
		return out, err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return out, err
	}
	out.Next = after
	for _, id := range ids {
		u, err := s.Get(ctx, id)
		if err != nil {
			return out, err
		}
		kind, read, err := s.compare(ctx, u, budget)
		if err != nil && ctx.Err() != nil {
			return out, ctx.Err()
		}
		if kind != "" {
			if now, e := s.Get(ctx, id); e != nil || now.State == Removing || now.State == Removed { // пока сверяли, файл убрали
				kind = ""
			}
		}
		budget, out.Read = budget-read, out.Read+read
		if kind != "" {
			out.Findings = append(out.Findings, Finding{kind, u, err})
		}
		if kind == Unavailable {
			return out, nil
		}
		out.Files, out.Next = out.Files+1, id
	}
	if len(ids) < limit {
		out.Next = ""
	}
	return out, nil
}

func (s *Uploads) compare(ctx context.Context, u Upload, budget int64) (kind string, read int64, err error) {
	store, err := s.StoreOf(u)
	if err != nil {
		return Unavailable, 0, err
	}
	failed := func(err error) (string, int64, error) {
		if errors.Is(err, ErrNotFound) {
			return Lost, read, err
		}
		return Unavailable, read, err
	}
	o, err := store.Stat(ctx, u.Key, u.Version)
	if err != nil {
		return failed(err)
	}
	if o.Size != u.Size || o.SHA256 != "" && o.SHA256 != u.SHA256 {
		return Mismatch, 0, fmt.Errorf("в учёте %d байт, сумма %s; в хранилище %d байт, сумма %s", u.Size, u.SHA256, o.Size, o.SHA256)
	}
	if budget <= 0 {
		return "", 0, nil
	}
	if u.Size > budget {
		return Unread, 0, nil
	}
	body, _, err := store.Get(ctx, u.Key, u.Version)
	if err != nil {
		return failed(err)
	}
	defer func() { _ = body.Close() }()
	h := sha256.New()
	if read, err = io.Copy(h, body); err != nil {
		return failed(err)
	}
	if sum := hex.EncodeToString(h.Sum(nil)); sum != u.SHA256 {
		return Mismatch, read, fmt.Errorf("в учёте сумма %s, у содержимого %s", u.SHA256, sum)
	}
	return "", read, nil
}

// Unknown — ключи хранилища resource, о которых учёт не знает: их клали не через Uploads. Решает человек — сервис их не удаляет.
// Просматривает до limit ключей после after; next — с чего продолжить, пусто — дошли до конца.
func (s *Uploads) Unknown(ctx context.Context, resource, after string, limit int) (keys []string, next string, err error) {
	x, err := s.space(resource)
	if err != nil {
		return nil, "", err
	}
	l, ok := x.Store.(Lister)
	if !ok {
		return nil, "", errors.New("filert: хранилище не умеет перечислять файлы (Lister)")
	}
	all, err := l.List(ctx, after, limit)
	if err != nil {
		return nil, "", err
	}
	if len(all) == limit && limit > 0 {
		next = all[len(all)-1]
	}
	// список получен раньше учёта: намерение записывается до файла, поэтому свой файл неизвестным не окажется
	rows, err := s.DB.Query(ctx, "SELECT k FROM unnest($1::text[]) k WHERE NOT EXISTS (SELECT FROM file_uploads WHERE key = k AND "+s.in(resource)+") ORDER BY k COLLATE \"C\"", all)
	if err != nil {
		return nil, "", err
	}
	keys, err = pgx.CollectRows(rows, pgx.RowTo[string])
	return keys, next, err
}

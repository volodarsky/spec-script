// Package filert — файлы вне базы: договор с объектным хранилищем (Store) и порядок загрузки, при котором запись в базе
// и файл не расходятся (Uploads). От поставщика хранилища не зависит: S3 — модуль s3rt, для тестов — Mem.
package filert

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"specdev/specscript/specrt"
)

// Ошибки хранилища: проверяются errors.Is; причина поставщика — внутри (errors.As).
var (
	ErrNotFound        = errors.New("файла нет в хранилище")
	ErrDenied          = errors.New("хранилище отказало в доступе")
	ErrExists          = errors.New("под этим ключом уже лежит другой файл")
	ErrIntegrity       = errors.New("содержимое файла не совпадает с заявленным")
	ErrTooLarge  error = &problem{"файл больше допустимого", "FileTooLarge", http.StatusRequestEntityTooLarge}
	ErrLocked          = errors.New("файл под защитой от удаления")
	// ErrUnknown — ответа нет (таймаут, обрыв, 5xx): действие могло выполниться. Put и Delete в этом случае повторяют. В HTTP — 503.
	ErrUnknown = fmt.Errorf("исход обращения к хранилищу неизвестен: %w", specrt.ErrUnavailable)
)

// Content — что кладём: размер и SHA-256 (hex) известны заранее, их сверяет хранилище.
type Content struct {
	Size   int64
	SHA256 string
	Type   string // Content-Type
	// Mark — чья это запись: Put кладёт метку в сведения о файле, Stat, Get и Put её возвращают. По ней Uploads отличает свой файл от чужого
	// с тем же ключом и даже теми же байтами. Хранилище без меток возвращает пусто: такие файлы Uploads сам не удаляет.
	Mark string
}

// Describe считает размер и SHA-256 содержимого; больше max байт — ErrTooLarge.
func Describe(r io.Reader, max int64, contentType string) (Content, error) {
	h := sha256.New()
	n, err := io.Copy(h, io.LimitReader(r, max+1))
	if err != nil {
		return Content{}, err
	}
	if n > max {
		return Content{}, ErrTooLarge
	}
	return Content{Size: n, SHA256: hex.EncodeToString(h.Sum(nil)), Type: contentType}, nil
}

// Object — файл в хранилище. Version — версия объекта: чтение по ней не увидит более поздней записи под тем же ключом.
// SHA256 пуст, если файл клали не через Put (хранилище суммы не знает).
type Object struct {
	Key, Version string
	Content
}

// Store — объектное хранилище с версиями.
type Store interface {
	// Put кладёт файл под свободный ключ вместе с меткой c.Mark. Там уже лежит такой же с той же меткой — возвращает его, новой
	// версии нет: повтор после потерянного ответа безопасен. Лежит другой или с чужой меткой — ErrExists.
	Put(ctx context.Context, key string, r io.Reader, c Content) (Object, error)
	// Stat — сведения о версии; version пуста — о последней.
	Stat(ctx context.Context, key, version string) (Object, error)
	// Get открывает версию (пуста — последнюю); закрыть — вызывающему.
	Get(ctx context.Context, key, version string) (io.ReadCloser, Object, error)
	// URL — временная ссылка на чтение версии; fileName — имя при сохранении.
	URL(ctx context.Context, key, version, fileName string, ttl time.Duration) (string, error)
	// Delete удаляет версию навсегда; её уже нет — не ошибка; защищена — ErrLocked.
	Delete(ctx context.Context, key, version string) error
	// Protect запрещает удалять версию до until; повтор с тем же сроком — не ошибка.
	Protect(ctx context.Context, key, version string, until time.Time) error
}

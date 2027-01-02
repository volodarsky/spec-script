package impl

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/specscript/specrt"
)

// ReceiptsSchema — прежний, прикладной учёт повторов: хранит первый ответ целиком.
const ReceiptsSchema = `CREATE TABLE IF NOT EXISTS receipts (key text PRIMARY KEY, print text NOT NULL, code int NOT NULL, body bytea NOT NULL, at timestamptz NOT NULL DEFAULT now());`

func sum(parts ...string) string {
	h := sha256.New()
	for _, p := range parts {
		h.Write([]byte(p))
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil))
}

// Receipts — повтор POST /docs. mode:
//
//	own      — до переключения: квитанция и копия первого ответа;
//	switched — после: новые ключи ведёт SpecScript; старый ключ узнаётся по квитанции, но ответ — нынешняя запись по нынешним правам.
func Receipts(mode string, pool func() *pgxpool.Pool, next http.Handler) http.Handler {
	if mode == "" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		client := r.Header.Get(specrt.IdempotencyHeader)
		if client == "" || r.Method != http.MethodPost || r.URL.Path != "/docs" {
			next.ServeHTTP(w, r)
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err != nil {
			http.Error(w, "тело", http.StatusBadRequest)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		key := "receipt:" + sum(r.Header.Get(specrt.ActorIDHeader), "Doc.Create", client)
		print := sum(r.Header.Get(specrt.ActorHeader), string(body))
		var was string
		var code int
		var saved []byte
		err = pool().QueryRow(r.Context(), "SELECT print, code, body FROM receipts WHERE key = $1", key).Scan(&was, &code, &saved)
		switch {
		case err != nil && err != pgx.ErrNoRows:
			specrt.WriteError(w, err)
			return
		case err == nil && was != print:
			http.Error(w, `{"error":"ReceiptMismatch"}`, http.StatusConflict)
			return
		case err == nil && mode == "own": // копия первого ответа: права при этом не спрашиваются
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set(specrt.ReplayedHeader, "true")
			w.WriteHeader(code)
			_, _ = w.Write(saved)
			return
		case err == nil: // switched: команда узнает свой ключ в журнале и отдаст нынешнюю запись
			next.ServeHTTP(w, r.WithContext(specrt.WithRequestKey(r.Context(), key)))
			return
		}
		// после переключения ключ ведёт SpecScript, но квитанция пишется и прежняя: иначе после возврата старой сборки
		// повтор выполнил бы команду второй раз. Чужие ключи и сами ответы от этого не меняются.
		ctx := r.Context()
		if mode == "own" {
			ctx = specrt.WithRequestKey(ctx, key)
		} else { // команда под прежним ключом есть, а квитанции нет: с какими данными — не известно, ответ — RepeatUnclear
			ctx = specrt.WithFormerKey(ctx, key, time.Time{})
		}
		rec := &recorder{ResponseWriter: w, code: http.StatusOK}
		next.ServeHTTP(rec, r.WithContext(ctx))
		if rec.code < 300 && w.Header().Get(specrt.ReplayedHeader) == "" {
			_, _ = pool().Exec(r.Context(), "INSERT INTO receipts (key, print, code, body) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", key, print, rec.code, rec.buf.Bytes())
		}
	})
}

type recorder struct {
	http.ResponseWriter
	code int
	buf  bytes.Buffer
}

func (r *recorder) WriteHeader(c int) { r.code = c; r.ResponseWriter.WriteHeader(c) }
func (r *recorder) Write(b []byte) (int, error) {
	r.buf.Write(b)
	return r.ResponseWriter.Write(b)
}

package specrt

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// IdempotencyHeader — ключ запроса от клиента (profile: api.idempotency): повтор с тем же ключом команду второй раз не выполнит.
const IdempotencyHeader = "Idempotency-Key"

// ReplayedHeader — в ответе на повтор: команда выполнена раньше, сейчас прочитано её нынешнее состояние. Стоит и при отказе в чтении.
const ReplayedHeader = "Idempotency-Replayed"

// ErrIdempotencyKeyReused — тот же ключ с другими данными: 422, команда не выполнялась.
var ErrIdempotencyKeyReused = &DomainError{Code: "IdempotencyKeyReused"}

// printVersion — начало отпечатка: сменится правило — прежние отпечатки не сравниваются (ErrRepeatUnclear), а не «другие данные».
const printVersion = "1:"

// Idempotent ставит ключ запроса из заголовка. Область ключа — участник, команда и её цель (пусто — создание): чужой такой же ключ
// или тот же ключ у другой команды — другой запрос. Роль, If-Match и тело — в отпечатке: отличаются — ErrIdempotencyKeyReused. Заголовка нет или
// ключ уже поставил код проекта (WithRequestKey) — запрос прежний. Тело прочитано и возвращено на место.
// Сгенерированные обработчики вызывают её сами; свой обработчик — после проверки участника и до чтения тела.
func Idempotent(r *http.Request, actorID, role, command, target string) (*http.Request, error) {
	hs := r.Header.Values(IdempotencyHeader)
	if len(hs) == 0 || RequestKey(r.Context()) != "" {
		return r, nil
	}
	if len(hs) > 1 || !validKey(hs[0]) {
		return nil, Invalid(IdempotencyHeader, "idempotencyKey")
	}
	if actorID == "" { // без номера участника ключи разных людей не различить
		return nil, Invalid(IdempotencyHeader, "idempotencyActor")
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20+1)) // длиннее не примет и DecodeJSON
	if err != nil {
		return nil, Invalid("", "json", err.Error())
	}
	k := requestKey{key: "http-v1:" + digest(actorID, command, target, hs[0]),
		print: printVersion + digest(role, strings.TrimSpace(r.Header.Get("If-Match")), canonical(body))}
	r = r.WithContext(context.WithValue(r.Context(), requestKeyCtx{}, k))
	r.Body = io.NopCloser(bytes.NewReader(body))
	return r, nil
}

func validKey(s string) bool {
	return s != "" && len(s) <= 255 && !strings.ContainsFunc(s, func(c rune) bool { return c <= ' ' || c > '~' })
}

// canonical — тело без разницы в пробелах и порядке полей; не JSON — как есть (его отвергнет разбор).
func canonical(body []byte) string {
	if len(bytes.TrimSpace(body)) == 0 {
		return "{}"
	}
	d := json.NewDecoder(bytes.NewReader(body))
	d.UseNumber()
	var v any
	if d.Decode(&v) != nil || d.More() {
		return string(body)
	}
	b, err := json.Marshal(v)
	if err != nil {
		return string(body)
	}
	return string(b)
}

// digest — части с длинами: границы между ними однозначны.
func digest(parts ...string) string {
	h := sha256.New()
	for _, p := range parts {
		fmt.Fprintf(h, "%d:%s", len(p), p)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// samePrint — запись done сделал запрос с теми же данными. Сравнивать нечего (ключ без отпечатка) — да.
func (k requestKey) samePrint(done JournalEntry) error {
	switch {
	case k.print == "" || k.print == done.RequestPrint:
		return nil
	case !strings.HasPrefix(done.RequestPrint, printVersion):
		return ErrRepeatUnclear.With("команда с этим ключом выполнена, а с какими данными — не сохранено")
	}
	return ErrIdempotencyKeyReused.With("ключ запроса уже использован с другими данными")
}

// RequestPrint — отпечаток запроса из контекста; нет — пусто.
func RequestPrint(ctx context.Context) string {
	k, _ := ctx.Value(requestKeyCtx{}).(requestKey)
	return k.print
}

package specrt

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIdempotent(t *testing.T) {
	type q struct{ key, actor, role, cmd, target, match, body string }
	base := q{"k1", "7", "Clerk", "Pay", "1", "", `{"a":1,"b":"x"}`}
	do := func(x q) (*http.Request, error) {
		r := httptest.NewRequest("POST", "/", strings.NewReader(x.body))
		r.Header.Set(IdempotencyHeader, x.key)
		if x.match != "" {
			r.Header.Set("If-Match", x.match)
		}
		return Idempotent(r, x.actor, x.role, x.cmd, x.target)
	}
	first, err := do(base)
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := io.ReadAll(first.Body); string(b) != base.body {
		t.Fatalf("тело после отпечатка: %q", b)
	}
	ctx := first.Context()
	done := &JournalEntry{Command: "Pay", Aggregate: "Invoice", AggregateID: "1", Outcome: JournalOK, RequestKey: RequestKey(ctx), RequestPrint: RequestPrint(ctx)}
	for name, c := range map[string]struct {
		edit    func(*q)
		sameKey bool
		want    error
	}{
		"то же":                {func(*q) {}, true, nil},
		"порядок и пробелы":    {func(x *q) { x.body = "{ \"b\":\"x\", \"a\":1 }" }, true, nil},
		"другие данные":        {func(x *q) { x.body = `{"a":2,"b":"x"}` }, true, ErrIdempotencyKeyReused},
		"другая роль":          {func(x *q) { x.role = "Manager" }, true, ErrIdempotencyKeyReused},
		"другая версия":        {func(x *q) { x.match = `"3"` }, true, ErrIdempotencyKeyReused},
		"большие числа":        {func(x *q) { x.body = `{"a":9007199254740993,"b":"x"}` }, true, ErrIdempotencyKeyReused},
		"другой участник":      {func(x *q) { x.actor = "8" }, false, nil},
		"другая команда":       {func(x *q) { x.cmd = "Cancel" }, false, nil},
		"другая запись":        {func(x *q) { x.target = "2" }, false, nil},
		"границы частей ключа": {func(x *q) { x.target, x.key = "1k", "1" }, false, nil},
	} {
		x := base
		c.edit(&x)
		r, err := do(x)
		if err != nil {
			t.Fatal(name, err)
		}
		if got := RequestKey(r.Context()) == done.RequestKey; got != c.sameKey {
			t.Errorf("%s: ключ тот же = %v", name, got)
		}
		if !c.sameKey {
			continue
		}
		again, err := Repeated(r.Context(), done, "Pay", "Invoice", "1")
		if !errors.Is(err, c.want) || again != (c.want == nil) {
			t.Errorf("%s: %v %v", name, again, err)
		}
	}
	old := *done
	old.RequestPrint = ""
	if _, err := Repeated(ctx, &old, "Pay", "Invoice", "1"); !errors.Is(err, ErrRepeatUnclear) {
		t.Errorf("запись без отпечатка: %v", err)
	}
	if code, name := Status(ErrIdempotencyKeyReused); code != 422 || name != "IdempotencyKeyReused" {
		t.Errorf("%d %s", code, name)
	}
}

func TestIdempotentHeader(t *testing.T) {
	r := httptest.NewRequest("POST", "/", nil)
	if got, err := Idempotent(r, "", "Clerk", "Pay", "1"); err != nil || got != r {
		t.Errorf("без заголовка запрос прежний: %v", err)
	}
	for _, k := range []string{"", "a b", "ключ", strings.Repeat("x", 256)} {
		r.Header.Set(IdempotencyHeader, k)
		if _, err := Idempotent(r, "7", "Clerk", "Pay", "1"); !errors.Is(err, ErrInvalidInput) {
			t.Errorf("%q: %v", k, err)
		}
	}
	r.Header.Set(IdempotencyHeader, "k")
	if _, err := Idempotent(r, "", "Clerk", "Pay", "1"); !errors.Is(err, ErrInvalidInput) {
		t.Errorf("без номера участника: %v", err)
	}
	own := r.WithContext(WithRequestKey(t.Context(), "receipt:1"))
	if got, err := Idempotent(own, "7", "Clerk", "Pay", "1"); err != nil || got != own {
		t.Errorf("ключ проекта главнее: %v", err)
	}
}

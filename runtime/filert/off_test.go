package filert

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"specdev/specscript/specrt"
)

func TestOff(t *testing.T) {
	ctx, s := t.Context(), Off("previews")
	_, put := s.Put(ctx, "k", strings.NewReader(""), Content{})
	_, stat := s.Stat(ctx, "k", "")
	_, _, get := s.Get(ctx, "k", "")
	_, link := s.URL(ctx, "k", "", "", time.Minute)
	for op, err := range map[string]error{"put": put, "stat": stat, "get": get, "url": link, "delete": s.Delete(ctx, "k", "1"), "protect": s.Protect(ctx, "k", "1", time.Now())} {
		if code, name := specrt.Status(err); !errors.Is(err, ErrUnavailable) || code != http.StatusServiceUnavailable || name != "Unavailable" {
			t.Errorf("%s: %v, %d %s", op, err, code, name)
		}
	}
}

type checked struct {
	*Mem
	err error
}

func (c checked) Check(_ context.Context, lock bool) error {
	if lock {
		return c.err
	}
	return nil
}

func TestProblems(t *testing.T) {
	broken := errors.New("нет защиты")
	bad := Problems(t.Context(), map[string]Need{"b": {checked{&Mem{}, broken}, true}, "a": {Off("a"), false}, "ok": {checked{&Mem{}, broken}, false}, "mem": {&Mem{}, true}})
	if len(bad) != 2 || !errors.Is(bad["b"], broken) || !errors.Is(bad["a"], ErrUnavailable) {
		t.Fatal(bad)
	}
	if got := Join(bad).Error(); strings.Index(got, "хранилище a") != 0 || !strings.Contains(got, "хранилище b") {
		t.Fatal(got)
	}
	if Join(nil) != nil {
		t.Fatal("пусто — nil")
	}
}

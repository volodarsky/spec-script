package specrt

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// L-75: обрыв клиентом — 499 без ERROR в журнале; истёкший срок на сервере — 504 с ERROR; прочее — как было.
func TestStatusCanceled(t *testing.T) {
	wrapped := func(err error) error { return fmt.Errorf("запрос к базе: %w", err) }
	for _, c := range []struct {
		err  error
		code int
		name string
	}{
		{context.Canceled, 499, "ClientClosedRequest"},
		{wrapped(context.Canceled), 499, "ClientClosedRequest"},
		{abortErr(context.Canceled), 499, "ClientClosedRequest"},
		{context.DeadlineExceeded, 504, "Timeout"},
		{wrapped(context.DeadlineExceeded), 504, "Timeout"},
		{errors.New("база недоступна"), 500, "Internal"},
		{ErrNotFound, 404, "NotFound"},
	} {
		if code, name := Status(c.err); code != c.code || name != c.name {
			t.Errorf("Status(%v) = %d %s, ожидалось %d %s", c.err, code, name, c.code, c.name)
		}
	}
}

// обрыв, прерванный внутри выражения (Must/Recover) — та же ошибка
func abortErr(e error) (err error) {
	defer Recover(&err)
	Must(0, e)
	return nil
}

func TestWriteErrorLog(t *testing.T) {
	var buf bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, nil)))
	defer slog.SetDefault(prev)
	for _, c := range []struct {
		err   error
		code  int
		level string
	}{
		{context.Canceled, 499, "level=INFO"},
		{context.DeadlineExceeded, 504, "level=ERROR"},
		{errors.New("сбой"), 500, "level=ERROR"},
	} {
		buf.Reset()
		w := httptest.NewRecorder()
		WriteError(w, c.err)
		if w.Code != c.code || !strings.Contains(buf.String(), c.level) {
			t.Errorf("%v: код %d, журнал %q", c.err, w.Code, buf.String())
		}
	}
}

// Настоящий HTTP: клиент уходит, не дождавшись ответа — сервер отвечает 499 и не пишет ERROR.
func TestClientGoneHTTP(t *testing.T) {
	var buf bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, nil)))
	defer slog.SetDefault(prev)
	done := make(chan int, 1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-r.Context().Done() // «долгий запрос к базе»: прерывается вместе с запросом
		rec := &codeRecorder{ResponseWriter: w}
		WriteError(rec, fmt.Errorf("запрос к базе: %w", r.Context().Err()))
		done <- rec.code
	}))
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", srv.URL, nil)
	if _, err := http.DefaultClient.Do(req); err == nil {
		t.Fatal("клиент должен был оборвать запрос")
	}
	select {
	case code := <-done:
		if code != 499 {
			t.Errorf("код %d, ожидался 499", code)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("сервер не заметил обрыва")
	}
	if strings.Contains(buf.String(), "level=ERROR") {
		t.Errorf("в журнале ERROR: %s", buf.String())
	}
}

type codeRecorder struct {
	http.ResponseWriter
	code int
}

func (r *codeRecorder) WriteHeader(c int) { r.code = c; r.ResponseWriter.WriteHeader(c) }

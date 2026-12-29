package impl

import (
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"specdev/specscript/callrt"
)

// unsent — ошибка в обёртке callrt.NotSent.
func unsent(err error) bool { return reflect.TypeOf(err) == reflect.TypeOf(callrt.NotSent(io.EOF)) }

// Ответ лаборатории решает, кто повторит заявку: точно не ушла — сервис сам, неизвестно — человек.
func TestHTTPLabSubmit(t *testing.T) {
	type want struct {
		reply  Reply
		unsent bool // точно не ушла
		failed bool
	}
	for name, c := range map[string]struct {
		code int
		body string
		want want
	}{
		"принята":            {200, `{"number":"Л-1"}`, want{reply: Reply{Number: "Л-1"}}},
		"принята, 201":       {201, `{"number":"Л-1"}`, want{reply: Reply{Number: "Л-1"}}},
		"отказ с причиной":   {422, `{"reason":"мало материала"}`, want{reply: Reply{Refused: "мало материала"}}},
		"отказ без причины":  {422, `{}`, want{failed: true}},
		"занята":             {429, ``, want{unsent: true, failed: true}},
		"перерыв":            {503, ``, want{unsent: true, failed: true}},
		"сбой":               {500, `{"number":"Л-1"}`, want{failed: true}},
		"принята без номера": {200, `{}`, want{failed: true}},
		"ответ не JSON":      {200, `<html>`, want{failed: true}},
		"обрыв":              {0, ``, want{failed: true}},
	} {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("X-Request-Id") != "k" {
				t.Error("нет ключа заявки")
			}
			if c.code == 0 {
				panic(http.ErrAbortHandler) // заявку прочитали, ответа нет
			}
			w.WriteHeader(c.code)
			_, _ = io.WriteString(w, c.body)
		}))
		got, err := NewHTTPLab(s.URL+"/").Submit(t.Context(), "k", "1", "blood")
		s.Close()
		if w := (want{got, unsent(err), err != nil}); w != c.want {
			t.Errorf("%s: %+v (%v), ждали %+v", name, w, err, c.want)
		}
	}

	// соединения не было вовсе
	s := httptest.NewServer(http.NotFoundHandler())
	s.Close()
	if _, err := NewHTTPLab(s.URL).Submit(t.Context(), "k", "1", "blood"); !unsent(err) {
		t.Error("лаборатория недоступна — заявка точно не ушла:", err)
	}
}

// Файл результата — только из ответа 200: страница с ошибкой вместо PDF в хранилище не попадёт.
func TestHTTPLabResult(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/results/1" {
			w.WriteHeader(http.StatusNotFound)
		}
		_, _ = io.WriteString(w, "%PDF")
	}))
	defer s.Close()
	f, err := NewHTTPLab(s.URL).Result(t.Context(), "1")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = f.Close() }()
	if b, err := io.ReadAll(f); err != nil || string(b) != "%PDF" {
		t.Error(string(b), err)
	}
	if f, err := NewHTTPLab(s.URL).Result(t.Context(), "2"); err == nil {
		_ = f.Close()
		t.Error("результата нет, а файл принят")
	}
}

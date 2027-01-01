package impl_test

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"specdev/lab/api"
	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/specscript/filert"
	"specdev/specscript/specrt"
)

var memory = app.Resources{Documents: &filert.Mem{}}

// Объявленный в api.routes маршрут не зарегистрирован — сервис не стартует и называет команду.
func TestLostRoute(t *testing.T) {
	only := func(mux *http.ServeMux, _ *domain.Service, _ api.ActorFunc) {
		mux.HandleFunc("GET /healthz", func(http.ResponseWriter, *http.Request) {})
	}
	err := app.Run(t.Context(), slog.New(slog.DiscardHandler), config(t, nil), impl.Effects(), app.Options{Resources: memory, Files: keep, ActorRoutes: only, Policy: specrt.AllowAll})
	if err == nil || !strings.Contains(err.Error(), "PUT /labels/{id}/color (Label.Recolor)") || strings.Contains(err.Error(), "healthz") {
		t.Fatal("нужен отказ при запуске с названием команды:", err)
	}
}

// Маршрут обслуживает свой маршрутизатор — приложение отвечает за него само; нет обработчика @httpImpl — только предупреждение.
func TestRouteServedElsewhere(t *testing.T) {
	s := start(t, config(t, nil), app.Options{
		Resources:   memory,
		ActorRoutes: func(*http.ServeMux, *domain.Service, api.ActorFunc) {},
		ServesRoute: func(r api.ProjectRoute) bool { return r.Declared },
	})
	if err := s.stop(); err != nil && !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if !strings.Contains(s.log.String(), "POST /labels/{id}/recolor (Label.Recolor)") {
		t.Fatal("нет предупреждения о @httpImpl:", s.log)
	}
}

// Необязательный маршрут: без книги в сборке сервис работает и говорит об этом в журнале; с книгой — отвечает.
func TestOptionalRoute(t *testing.T) {
	defer func(was http.Handler) { impl.Book = was }(impl.Book)
	for _, book := range []http.Handler{nil, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })} {
		impl.Book = book
		s := start(t, config(t, nil), app.Options{Resources: memory})
		r, err := http.Get(s.url + "/docs")
		if err != nil {
			t.Fatal(err)
		}
		_ = r.Body.Close()
		if err := s.stop(); err != nil && !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
		if want := map[bool]int{true: 200, false: 404}[book != nil]; r.StatusCode != want || strings.Contains(s.log.String(), "GET /docs") != (book == nil) {
			t.Error(book != nil, r.StatusCode, s.log)
		}
	}
}

// Проект перешёл со своих ключей на api.idempotency: запрос, выполненный до перехода, второй раз не выполняется — и данные его не сравнить.
func TestFormerKey(t *testing.T) {
	p := &papers{t: t, store: &filert.Mem{}}
	p.service = start(t, config(t, nil), app.Options{Resources: memory, Wrap: func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ctx, own := r.Context(), "own:"+r.Header.Get(specrt.IdempotencyHeader)
			if r.Header.Get("If-Match") == "before" { // прежняя сборка
				r.Header.Del("If-Match")
				ctx = specrt.WithRequestKey(ctx, own)
			} else {
				ctx = specrt.WithFormerKey(ctx, own, time.Time{})
			}
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}})
	defer func() { _ = p.stop() }()
	const body = `{"name":"срочно","color":"red"}`
	if a := p.json("/labels", "k1", "before", body); a.code != 201 {
		t.Fatal(a.code, a.body)
	}
	for range 2 {
		if a := p.json("/labels", "k1", "", body); a.code != 409 || a.Error != "RepeatUnclear" {
			t.Error("повтор запроса, выполненного до перехода:", a.code, a.body)
		}
	}
	for i, replayed := range []string{"", "true"} { // новый ключ ведёт общий механизм
		if a := p.json("/labels", "k2", "", `{"name":"потом","color":"red"}`); a.code != 201 || a.Get(specrt.ReplayedHeader) != replayed {
			t.Error(i, a.code, a.body, a.Get(specrt.ReplayedHeader))
		}
	}
}

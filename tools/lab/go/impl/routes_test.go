package impl_test

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"testing"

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

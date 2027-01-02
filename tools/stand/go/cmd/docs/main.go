// Сервис docs: база, API, вход, события, таймеры — сгенерированный пакет app (по профилю, go/app/zz_app.go);
// здесь — только выбор проекта: эффекты impl/, свои маршруты и фоновые задачи (app.Options).
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/stand/app"
	"specdev/stand/domain"
	"specdev/stand/impl"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(log)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	cfg, err := app.FromEnv(os.Getenv)
	if err == nil {
		err = app.Run(ctx, log, cfg, impl.Effects(), options())
	}
	if err != nil && !errors.Is(err, context.Canceled) {
		log.Error("сервис остановлен с ошибкой", "err", err)
		os.Exit(1)
	}
}

func options() app.Options {
	var pool *pgxpool.Pool
	sub := &domain.Subscribers{}
	return app.Options{
		ActorRoutes: impl.Routes,
		Subscribers: sub,
		Setup: func(_ context.Context, db *pgxpool.Pool, svc *domain.Service) error {
			pool = db
			svc.SetPolicy(impl.Access(db))
			sub.DocApproved = append(sub.DocApproved, impl.OnApproved(svc))
			return nil
		},
		Wrap: func(next http.Handler) http.Handler {
			return hold(impl.Receipts(os.Getenv("DOCS_RECEIPTS"), func() *pgxpool.Pool { return pool }, next))
		},
	}
}

// hold — только для стенда: запрос с X-Stand-Hold выполняется, но ответ клиенту не уходит, пока процесс не остановят.
func hold(next http.Handler) http.Handler {
	if os.Getenv("DOCS_STAND") == "" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Stand-Hold") == "" {
			next.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(&silent{h: http.Header{}}, r)
		select {}
	})
}

type silent struct{ h http.Header }

func (s *silent) Header() http.Header         { return s.h }
func (s *silent) Write(b []byte) (int, error) { return len(b), nil }
func (s *silent) WriteHeader(int)             {}

// Сервис ветклиники. Всё, что одинаково у проектов (база, API, вход Keycloak, события в Kafka, таймеры записей и
// прививок), собирает сгенерированный пакет app по профилю; здесь — только выбор проекта: эффекты impl/.
//
// Настройки — переменные окружения (полный список — в go/app/zz_app.go и go/api/zz_auth.go):
//
//	VET_DATABASE_URL   строка подключения к Postgres (обязательна); схема уже создана миграциями (init-контейнер, migrations/)
//	VET_HTTP_ADDR      адрес HTTP, по умолчанию :8080
//	VET_KAFKA_BROKERS  брокеры Kafka через запятую; не заданы — события копятся в outbox
//	VET_TZ             пояс, по умолчанию Europe/Moscow
//	VET_STAFF_ISSUER, VET_STAFF_CLIENT_ID, … — вход сотрудников; VET_OWNER_ISSUER, … — владельцев; VET_DEV_HEADERS=1 — заголовки
//	VET_FILES_ENDPOINT, VET_FILES_BUCKET, VET_FILES_ACCESS_KEY, VET_FILES_SECRET_KEY — хранилище файлов к приёмам (S3); не заданы — файлы недоступны
//	VET_WEB_DIR        каталог сборки веб-кабинета (web/dist): экраны на «/», API — под /api/v1
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/specscript/filert"
	"specdev/vetclinic/api"
	"specdev/vetclinic/app"
	"specdev/vetclinic/domain"
	"specdev/vetclinic/impl"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(log)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	cfg, err := app.FromEnv(os.Getenv)
	if err == nil {
		var files impl.VisitFiles // файлы к приёмам
		opt := app.Options{
			SetupResources: func(_ context.Context, db *pgxpool.Pool, _ *domain.Service, r app.Resources) error {
				files.Up = &filert.Uploads{DB: db, Store: r.Files, OnErr: func(err error) { log.Error("файлы к приёмам", "err", err) }}
				return nil
			},
			ActorRoutes: func(mux *http.ServeMux, svc *domain.Service, actor api.ActorFunc) { files.Routes(mux, svc, actor) },
			Background:  []func(context.Context, *domain.Service) error{func(ctx context.Context, _ *domain.Service) error { return files.Up.Run(ctx, time.Minute) }},
		}
		if dir := os.Getenv("VET_WEB_DIR"); dir != "" {
			opt.Root = impl.SPA(dir) // веб-кабинет регистратуры
		}
		err = app.Run(ctx, log, cfg, impl.Effects(), opt)
	}
	if err != nil && !errors.Is(err, context.Canceled) {
		log.Error("сервис остановлен с ошибкой", "err", err)
		os.Exit(1)
	}
}

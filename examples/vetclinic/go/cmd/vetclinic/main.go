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
//	VET_CONSENTS_ENDPOINT, … — то же для согласий на операцию: корзина с Object Lock, файлы хранятся три года
//	VET_LAB_URL        адрес внешней лаборатории; не задан — направления ждут отправки. О готовых результатах она сообщает в тему lab.results
//	VET_WEB_DIR        каталог сборки веб-кабинета (web/dist): экраны на «/», API — под /api/v1
package main

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"specdev/specscript/filert"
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
		var files *filert.Uploads
		opt := app.Options{Files: func(up *filert.Uploads) { impl.Files(up); files = up }}
		if lab := os.Getenv("VET_LAB_URL"); lab != "" {
			opt.Background = append(opt.Background, func(ctx context.Context, svc *domain.Service) error {
				return impl.NewLabDesk(svc, files, impl.NewHTTPLab(lab), log).Run(ctx, 10*time.Second)
			})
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

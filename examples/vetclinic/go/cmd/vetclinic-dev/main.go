// Демо веб-кабинета без базы и входа: сервис модели в памяти, участник — заголовки X-Actor / X-Actor-Id
// (только разработка и e2e-тесты экранов), экраны — из VET_WEB_DIR. Данные — web/scripts/demo.ts через API.
//
//	go run ./cmd/vetclinic-dev                         # API на 127.0.0.1:8080/api/v1
//	VET_WEB_DIR=../web/dist go run ./cmd/vetclinic-dev  # и экраны на «/»
package main

import (
	"log/slog"
	"net/http"
	"os"

	"specdev/specscript/specrt"
	"specdev/vetclinic/api"
	"specdev/vetclinic/domain"
	"specdev/vetclinic/impl"
)

func main() {
	addr := os.Getenv("VET_HTTP_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	store := domain.NewMemStore()
	store.PutCalendar(&domain.Calendar{ID: "network", Status: domain.CalendarStatusActive}) // в базе его заводит миграция 0020
	svc := domain.NewService(store, specrt.UUIDs{}, impl.Effects())
	mux := http.NewServeMux()
	api.Routes(mux, svc) // участник — заголовки (api.HeaderActor): без проверки, только для разработки
	if dir := os.Getenv("VET_WEB_DIR"); dir != "" {
		mux.Handle("/", impl.SPA(dir))
	}
	slog.Info("демо ветклиники в памяти", "addr", "http://"+addr)
	if err := http.ListenAndServe(addr, mux); err != nil {
		slog.Error("остановлен", "err", err)
		os.Exit(1)
	}
}

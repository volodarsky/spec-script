package impl

import (
	"net/http"

	"specdev/lab/api"
	"specdev/lab/domain"
	"specdev/specscript/specrt"
)

// Book — книга модели; есть не в каждой сборке.
var Book http.Handler

// Routes — маршруты проекта: app.Options.ActorRoutes. Какую команду выполняет каждый — api.routes в profile.yaml.
func Routes(mux *http.ServeMux, svc *domain.Service, actor api.ActorFunc) {
	recolor := func(w http.ResponseWriter, r *http.Request) {
		who, err := actor(r, []domain.Role{domain.RoleClerk})
		if err == nil {
			_, err = svc.Recolor(r.Context(), who, r.PathValue("id"), domain.RecolorInput{Color: r.FormValue("color")})
		}
		if err != nil {
			specrt.WriteError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
	mux.HandleFunc("POST "+api.BasePath+"/labels/{id}/recolor", recolor) // @httpImpl
	mux.HandleFunc("PUT "+api.BasePath+"/labels/{id}/color", recolor)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	if Book != nil {
		mux.Handle("GET /docs", Book)
	}
}

package impl

import (
	"context"
	"encoding/json"
	"net/http"

	"specdev/specscript/specrt"
	"specdev/stand/api"
	"specdev/stand/domain"
)

// Routes — ручной обработчик: та же команда, что у POST /docs, со своим адресом и ответом.
func Routes(mux *http.ServeMux, svc *domain.Service, actor api.ActorFunc) {
	mux.HandleFunc("POST /import/docs", func(w http.ResponseWriter, r *http.Request) {
		who, err := actor(r, []domain.Role{domain.RoleAuthor})
		if err == nil {
			r, err = specrt.Idempotent(r, who.ID, string(who.Role), "Doc.Create", "")
		}
		var in struct {
			Title string `json:"title"`
		}
		if err == nil {
			err = specrt.DecodeJSON(r, &in)
		}
		if err != nil {
			specrt.WriteError(w, err)
			return
		}
		out, err := svc.Create(r.Context(), who, domain.CreateInput{Title: in.Title})
		if err != nil {
			specrt.WriteError(w, err)
			return
		}
		id := out.Created[0].ID
		read := svc.GetDoc
		if out.Repeat { // запись могли изменить или закрыть: повтор читает её по нынешним правам
			w.Header().Set(specrt.ReplayedHeader, "true")
			read = func(ctx context.Context, id string) (*domain.Doc, error) { return svc.ReadDoc(ctx, who, id) }
		}
		x, err := read(r.Context(), id)
		if err != nil {
			specrt.WriteError(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(map[string]string{"id": x.ID, "title": x.Title, "status": string(x.Status)})
	})
}

package impl

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"specdev/specscript/filert"
	"specdev/specscript/specrt"
	"specdev/vetclinic/api"
	"specdev/vetclinic/domain"
	"specdev/vetclinic/pg"
)

const maxVisitFile = 20 << 20 // как в модели: Visit.AttachFile, FileTooLarge

var visitFileTypes = map[string]string{"application/pdf": "", "image/jpeg": "", "image/png": ""}

var errDryRun = errors.New("проба: команда откатывается")

// VisitFiles — файлы к приёмам: содержимое в хранилище, сведения и права — в модели (Visit.AttachFile, RemoveFile, VisitWithFile).
type VisitFiles struct{ Up *filert.Uploads }

// Routes — приложить, убрать (@httpImpl) и открыть файл.
func (f VisitFiles) Routes(mux *http.ServeMux, svc *domain.Service, actor api.ActorFunc) {
	handle := func(route string, roles []domain.Role, h func(w http.ResponseWriter, r *http.Request, a domain.Actor) error) {
		mux.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) {
			a, err := actor(r, roles)
			if err == nil {
				err = h(w, r, a)
			}
			if err != nil {
				specrt.WriteError(w, err)
			}
		})
	}
	vet := []domain.Role{domain.RoleVet}
	handle("POST "+api.BasePath+"/visits/{id}/attach-file", vet, func(w http.ResponseWriter, r *http.Request, a domain.Actor) error { return f.attach(w, r, svc, a) })
	handle("POST "+api.BasePath+"/visits/{id}/remove-file", vet, func(w http.ResponseWriter, r *http.Request, a domain.Actor) error { return f.remove(w, r, svc, a) })
	handle("GET "+api.BasePath+"/visits/{id}/files/{file}", []domain.Role{domain.RoleOwner, domain.RoleReceptionist, domain.RoleVet, domain.RoleNurse, domain.RoleManager},
		func(w http.ResponseWriter, r *http.Request, a domain.Actor) error { return f.open(w, r, svc, a) })
}

func (f VisitFiles) attach(w http.ResponseWriter, r *http.Request, svc *domain.Service, a domain.Actor) error {
	id := r.PathValue("id")
	opts, err := specrt.IfMatch(r)
	if err != nil {
		return err
	}
	owner, op := string(a.Role)+":"+a.ID, r.Header.Get("Idempotency-Key")
	if op == "" {
		op = specrt.UUIDs{}.New("Upload", "")
	} else if u, err := f.Up.ByOp(r.Context(), owner, op); err == nil && u.Ref == id { // повтор выполненного запроса: приём с тех пор могли и завершить
		api.WriteVisit(w, r, svc, a, id)
		return nil
	} else if err != nil && !errors.Is(err, filert.ErrNoUpload) {
		return err
	}
	// Права и состояние — до приёма: команда выполняется с пробными данными и откатывается. Чужой запрос не займёт сервис передачей 20 МБ.
	probe := svc.WithinCommand(r.Context(), func(context.Context, domain.Store, *specrt.Outcome) error { return errDryRun })
	if _, err := svc.AttachFile(probe, a, id, domain.AttachFileInput{FileID: "?", ContentType: "application/pdf", Size: 1}, opts...); !errors.Is(err, errDryRun) {
		return err
	}
	purpose := "visits/" + id
	u, err := f.Up.Receive(r, filert.Accept{Op: op, Owner: owner, Purpose: purpose, Max: maxVisitFile, Types: visitFileTypes})
	if err != nil {
		return err
	}
	if u.Ref == "" { // иначе такой же запрос выполнился одновременно с этим
		ctx := svc.WithinCommand(r.Context(), func(ctx context.Context, st domain.Store, _ *specrt.Outcome) error {
			return filert.Bind(ctx, pg.Tx(st), u.ID, u.Owner, purpose, id)
		})
		if _, err := svc.AttachFile(ctx, a, id, domain.AttachFileInput{FileID: u.ID, FileName: u.Name, ContentType: u.Type, Size: u.Size}, opts...); err != nil {
			return err
		}
	}
	api.WriteVisit(w, r, svc, a, id)
	return nil
}

func (f VisitFiles) remove(w http.ResponseWriter, r *http.Request, svc *domain.Service, a domain.Actor) error {
	id := r.PathValue("id")
	opts, err := specrt.IfMatch(r)
	if err != nil {
		return err
	}
	var body domain.RemoveFileBody
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&body); err != nil {
		return specrt.ErrInvalidInput.With("нужен JSON с fileId")
	}
	ctx := svc.WithinCommand(r.Context(), func(ctx context.Context, st domain.Store, _ *specrt.Outcome) error {
		return filert.Release(ctx, pg.Tx(st), body.FileID, id)
	})
	if _, err := svc.RemoveFile(ctx, a, id, domain.RemoveFileInput(body), opts...); err != nil {
		return err
	}
	api.WriteVisit(w, r, svc, a, id)
	return nil
}

func (f VisitFiles) open(w http.ResponseWriter, r *http.Request, svc *domain.Service, a domain.Actor) error {
	file := r.PathValue("file")
	found, err := svc.VisitWithFile(r.Context(), a, domain.VisitWithFileInput{VisitID: r.PathValue("id"), FileID: file})
	if err != nil {
		return err
	}
	if len(found) == 0 { // нет приёма, файла или прав — ответ один
		return specrt.ErrNotFound
	}
	u, err := f.Up.Get(r.Context(), file)
	if err != nil {
		return err
	}
	return filert.Serve(w, r, f.Up.Store, u)
}

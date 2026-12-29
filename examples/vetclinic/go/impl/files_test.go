package impl

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"specdev/specscript/filert"
	"specdev/specscript/specrt"
	"specdev/vetclinic/api"
	"specdev/vetclinic/domain"
	"specdev/vetclinic/pg"
)

type clinicFiles struct {
	t     *testing.T
	st    *pg.Fixtures
	store *filert.Mem // files
	scans *filert.Mem // consents
	up    *filert.Uploads
	url   string
	visit string
}

// newClinicFiles — сервис на Postgres с приёмом врача 1001; участник — заголовками.
func newClinicFiles(t *testing.T) *clinicFiles {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	st := pg.ForTest(t, url)
	for id, p := range map[string]domain.Position{"1001": domain.PositionVet, "1002": domain.PositionVet, "3001": domain.PositionReceptionist, "2001": domain.PositionNurse, "4001": domain.PositionManager} {
		x := domain.SampleStaff(domain.StaffStatusActive)
		x.ID, x.Position = id, p
		st.PutStaff(x)
	}
	c := domain.SampleClinic(domain.ClinicStatusOpen)
	c.VetIds, c.NurseIds, c.ReceptionistIds, c.ManagerIds = []string{"1001"}, []string{"2001"}, []string{"3001"}, []string{"4001"}
	st.PutClinic(c)
	v := domain.SampleVisit(domain.VisitStatusInProgress)
	v.ClinicID = c.ID
	st.PutVisit(v)

	f := &clinicFiles{t: t, st: st, store: &filert.Mem{}, scans: &filert.Mem{}, visit: v.ID}
	f.up, f.url = f.serve(f.scans)
	return f
}

// serve — ещё один экземпляр сервиса на той же базе.
func (f *clinicFiles) serve(consents filert.Store) (*filert.Uploads, string) {
	st, t := f.st, f.t
	up := &filert.Uploads{DB: st.DB(), Spaces: map[string]*filert.Space{"files": {Store: f.store}, "consents": {Store: consents}}}
	Files(up)
	if err := up.Check(t.Context()); err != nil {
		t.Fatal(err)
	}
	svc := domain.NewService(st, pg.NewIDs(st.DB()), Effects())
	mux := http.NewServeMux()
	api.Routes(mux, svc, api.WithFiles(up))
	s := httptest.NewServer(mux)
	t.Cleanup(s.Close)
	return up, s.URL + api.BasePath + "/visits/"
}

type answer struct {
	code int
	body string
	http.Header
	Files   []struct{ FileID, FileName, ContentType string }
	Consent *struct {
		FileID, FileName string
		AddedAt          time.Time
	}
	ServiceCodes []string
	Error        string
}

func (f *clinicFiles) do(method, path, role, id, key, contentType string, body io.Reader) (a answer) {
	f.t.Helper()
	r, err := http.NewRequest(method, f.url+path, body)
	if err != nil {
		f.t.Fatal(err)
	}
	r.Header.Set(specrt.ActorHeader, role)
	r.Header.Set(specrt.ActorIDHeader, id)
	r.Header.Set("Idempotency-Key", key)
	r.Header.Set("Content-Type", contentType)
	resp, err := http.DefaultClient.Do(r)
	if err != nil {
		f.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(resp.Body)
	a.code, a.body, a.Header = resp.StatusCode, string(data), resp.Header
	_ = json.Unmarshal(data, &a)
	return a
}

func (f *clinicFiles) attach(vet, key, name, data string) answer {
	return f.send("attach-file", "Vet", vet, key, name, data)
}

func (f *clinicFiles) send(path, role, id, key, name, data string) answer {
	f.t.Helper()
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	p, _ := m.CreateFormFile("file", name)
	_, _ = io.WriteString(p, data)
	_ = m.Close()
	return f.do("POST", f.visit+"/"+path, role, id, key, m.FormDataContentType(), &b)
}

func (f *clinicFiles) sweep() {
	f.t.Helper()
	for {
		more, err := f.up.Sweep(f.t.Context())
		if err != nil {
			f.t.Fatal(err)
		}
		if !more {
			return
		}
	}
}

func (f *clinicFiles) stored(what string, files int) {
	f.t.Helper()
	if n := len(f.store.Objects()); n != files {
		f.t.Errorf("%s: файлов в хранилище %d, ждали %d", what, n, files)
	}
	if n := len(f.st.Visit(f.visit).Files); n != files {
		f.t.Errorf("%s: файлов у приёма %d, ждали %d", what, n, files)
	}
}

const analysis = "%PDF-1.7 общий анализ крови"

func TestVisitFiles(t *testing.T) {
	f := newClinicFiles(t)
	a := f.attach("1001", "k1", "анализ.pdf", analysis)
	if a.code != 200 || len(a.Files) != 1 || a.Files[0].FileName != "анализ.pdf" || a.Files[0].ContentType != "application/pdf" {
		t.Fatal(a.code, a.body)
	}
	id := a.Files[0].FileID
	if a := f.attach("1001", "k1", "анализ.pdf", analysis); a.code != 200 || len(a.Files) != 1 {
		t.Error("повтор запроса:", a.code, a.body)
	}
	f.stored("повтор", 1)

	owner := f.st.Visit(f.visit).OwnerID
	for _, c := range []struct {
		who, role, id string
		code          int
	}{{"владелец", "Owner", owner, 200}, {"регистратура", "Receptionist", "3001", 200}, {"врач филиала", "Vet", "1001", 200},
		{"чужой владелец", "Owner", owner + "9", 404}, {"врач другого филиала", "Vet", "1002", 404}, {"администратор сети", "Admin", "1", 403}, {"никто", "", "", 401}} {
		a := f.do("GET", f.visit+"/files/"+id, c.role, c.id, "", "", nil)
		if a.code != c.code || (a.body == analysis) != (c.code == 200) {
			t.Errorf("%s открывает файл: %d %s, ждали %d", c.who, a.code, a.body, c.code)
		}
	}

	for _, c := range []struct {
		what, vet, key, data, err string
		code                      int
	}{{"врач другого филиала", "1002", "k2", analysis, "NotClinicVet", 422}, {"HTML под видом PDF", "1001", "k3", "<html><script>", "FileTypeNotAllowed", 415},
		{"больше 20 МБ", "1001", "k4", analysis + strings.Repeat("x", 20<<20), "FileTooLarge", 413}} {
		if a := f.attach(c.vet, c.key, "a.pdf", c.data); a.code != c.code || a.Error != c.err {
			t.Errorf("%s: %d %s", c.what, a.code, a.body)
		}
	}
	f.stored("отказы", 1)

	remove := func(vet string) answer {
		return f.do("POST", f.visit+"/remove-file", "Vet", vet, "", "application/json", strings.NewReader(`{"fileId":"`+id+`"}`))
	}
	if a := remove("1002"); a.code != 422 || a.Error != "NotClinicVet" {
		t.Error("убирает чужой врач:", a.code, a.body)
	}
	f.sweep()
	f.stored("отказ убрать", 1)
	if a := remove("1001"); a.code != 200 || len(a.Files) != 0 {
		t.Error("убрать:", a.code, a.body)
	}
	f.sweep()
	f.stored("убран", 0)
	if a := f.do("GET", f.visit+"/files/"+id, "Vet", "1001", "", "", nil); a.code != 404 {
		t.Error("убранный файл:", a.code)
	}
	// журнал: приложил, отказ, убрал — и ни одной пробы
	var log []string
	for _, e := range f.st.Journal() {
		log = append(log, e.Command+" "+e.Outcome+" "+e.ActorID)
	}
	want := "AttachFile ok 1001, AttachFile NotClinicVet 1002, RemoveFile NotClinicVet 1002, RemoveFile ok 1001"
	if got := strings.Join(log, ", "); got != want {
		t.Errorf("журнал: %s\nждали: %s", got, want)
	}
}

// Файл загружен, а приём завершили раньше команды: у приёма файла нет, из хранилища его убирает фоновая задача.
func TestVisitFileTooLate(t *testing.T) {
	f := newClinicFiles(t)
	f.up.TTL, f.up.Grace = time.Second, time.Millisecond
	f.store.After = func(op, _ string) error {
		if op == "Put" {
			_, err := f.st.DB().Exec(context.Background(), "UPDATE visit SET status = 'Completed', examination = 'осмотрен', completed_at = now()")
			return err
		}
		return nil
	}
	if a := f.attach("1001", "k1", "a.pdf", analysis); a.code != 422 || a.Error != "VisitClosed" {
		t.Fatal(a.code, a.body)
	}
	if len(f.store.Objects()) != 1 {
		t.Fatal("файл должен был дойти до хранилища")
	}
	time.Sleep(1100 * time.Millisecond)
	f.sweep()
	f.stored("опоздал", 0)
}

// Хранилище не настроено: приём работает, файл приложить нельзя — 503.
func TestVisitFilesOff(t *testing.T) {
	f := newClinicFiles(t)
	f.up.Spaces["files"].Store = filert.Off("files")
	if a := f.attach("1001", "k1", "a.pdf", analysis); a.code != 503 || a.Error != "Unavailable" {
		t.Error(a.code, a.body)
	}
	if a := f.do("GET", f.visit, "Vet", "1001", "", "", nil); a.code != 200 {
		t.Error("приём:", a.code)
	}
}

// Прежний ключ с другим файлом того же размера: раньше сервис отвечал 200 и молча терял второй анализ.
func TestVisitFileConflict(t *testing.T) {
	f := newClinicFiles(t)
	a := f.attach("1001", "same", "a.pdf", analysis+" 1")
	if a.code != 200 {
		t.Fatal(a.code, a.body)
	}
	if b := f.attach("1001", "same", "a.pdf", analysis+" 2"); b.code != 409 || b.Error != "UploadKeyTaken" {
		t.Error(b.code, b.body)
	}
	if b := f.do("GET", f.visit+"/files/"+a.Files[0].FileID, "Vet", "1001", "", "", nil); b.body != analysis+" 1" {
		t.Error("первый файл:", b.code, b.body)
	}
	f.stored("отказ", 1)
}

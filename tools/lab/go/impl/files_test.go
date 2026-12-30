package impl_test

// Файлы модели (tsp/paper.tsp): приём вместе с командой, выдача и уборка — сгенерированы; здесь — что они делают вместе.

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/filert"
	"specdev/specscript/specrt"
)

type papers struct {
	service
	t     *testing.T
	store *filert.Mem // documents
	pics  *filert.Mem // previews
	up    *filert.Uploads
	mu    sync.Mutex // seen: запросы бывают одновременными
	seen  []string   // что дошло до FileCheck
	match string     // If-Match следующего запроса (sendIf)
}

type reply struct {
	code int
	body string
	http.Header
	ID, Title, Error, Reason string
	State, Note, Record      string // файл на проверке (UploadView)
	Original                 struct{ FileID, FileName, ContentType string }
	Preview                  *struct{ FileID, ContentType string }
	Copies                   []struct{ FileID string }
}

func newPapers(t *testing.T, policy ...specrt.Policy) *papers {
	p := &papers{t: t, store: &filert.Mem{}, pics: &filert.Mem{}}
	p.service = start(t, config(t, nil), app.Options{
		Policy:    append(policy, specrt.AllowAll)[0],
		Resources: app.Resources{Documents: p.store, Previews: p.pics},
		Files: func(up *filert.Uploads) {
			keep(up)
			up.Spaces["previews"].Scan = func(_ context.Context, _ filert.Upload, f io.Reader) (filert.Verdict, error) {
				data, err := io.ReadAll(f)
				switch text := string(data); {
				case strings.Contains(text, "плохая"):
					return filert.Bad("не картинка документа"), err
				case strings.Contains(text, "позже"):
					return filert.Later(), err
				}
				return filert.Clean(), err
			}
			p.up = up
		},
		FileCheck: func(_ context.Context, command string, f io.ReadSeeker) error {
			data, err := io.ReadAll(f)
			if strings.Contains(string(data), "вирус") {
				return specrt.ErrInvalidInput.With("файл заражён")
			}
			p.mu.Lock()
			p.seen = append(p.seen, command)
			p.mu.Unlock()
			return err
		},
	})
	return p
}

func (p *papers) send(path, who, key, input, name, data string) (a reply) {
	p.t.Helper()
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	if input != "" {
		_ = m.WriteField("input", input)
	}
	f, _ := m.CreateFormFile("file", name)
	_, _ = io.WriteString(f, data)
	_ = m.Close()
	return p.do("POST", path, who, key, m.FormDataContentType(), &b)
}

func (p *papers) sendIf(path, key, version, data string) reply {
	p.match = version
	defer func() { p.match = "" }()
	return p.send(path, "7", key, "", "1.png", data)
}

func (p *papers) do(method, path, who, key, kind string, body io.Reader) (a reply) {
	p.t.Helper()
	r, err := http.NewRequest(method, p.url+path, body)
	if err != nil {
		p.t.Fatal(err)
	}
	r.Header.Set(specrt.ActorHeader, "Clerk")
	r.Header.Set(specrt.ActorIDHeader, who)
	r.Header.Set("Content-Type", kind)
	if key != "" {
		r.Header.Set("Idempotency-Key", key)
	}
	if p.match != "" {
		r.Header.Set("If-Match", p.match)
	}
	resp, err := http.DefaultClient.Do(r)
	if err != nil {
		p.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(resp.Body)
	_ = json.Unmarshal(data, &a)
	a.code, a.body, a.Header = resp.StatusCode, string(data), resp.Header
	return a
}

func (p *papers) sweep() {
	p.t.Helper()
	for {
		more, err := p.up.Sweep(p.t.Context())
		if err != nil {
			p.t.Fatal(err)
		}
		if !more {
			return
		}
	}
}

func (p *papers) stored(what string, n int) {
	p.t.Helper()
	if got := len(p.store.Objects()); got != n {
		p.t.Errorf("%s: файлов в хранилище %d, ждали %d", what, got, n)
	}
}

const contract = "%PDF-1.7 договор"

func sheet(t *testing.T, names ...string) string {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for _, n := range names {
		w, err := z.Create(n)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = io.WriteString(w, "<x/>")
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

func TestPaperFile(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	a := p.send("/papers", "7", "k1", `{"title":" договор "}`, "договор.pdf", contract)
	if a.code != 201 || a.Title != "договор" || a.Original.FileName != "договор.pdf" || a.Get("Location") != "/papers/"+a.ID || a.Get("ETag") == "" {
		t.Fatal("создать:", a.code, a.body, a.Header)
	}
	if b := p.send("/papers", "7", "k1", `{ "title" : " договор " }`, "договор.pdf", contract); b.code != 201 || b.ID != a.ID {
		t.Error("повтор создал другую запись:", b.code, b.body)
	}
	if b := p.send("/papers/"+a.ID+"/replace-original", "7", "k1", "", "договор.pdf", contract); b.code != 409 || b.Error != "UploadKeyTaken" {
		t.Error("ключ другой операции:", b.code, b.body)
	}
	p.stored("создание и повтор", 1)

	file := "/papers/" + a.ID + "/files/" + a.Original.FileID
	if b := p.do("GET", file, "7", "", "", nil); b.code != 200 || b.body != contract {
		t.Error("автор открывает:", b.code, b.body)
	}
	if b := p.do("GET", file, "8", "", "", nil); b.code != 404 {
		t.Error("чужой открывает:", b.code, b.body)
	}

	book := sheet(t, "[Content_Types].xml", "xl/workbook.xml")
	x := p.send("/papers", "7", "", `{"title":"книга"}`, "книга.xlsx", book)
	if x.code != 201 || !strings.HasSuffix(x.Original.ContentType, "spreadsheetml.sheet") {
		t.Error("книга Excel:", x.code, x.body)
	}
	// файл другой записи через свою не открыть
	if b := p.do("GET", "/papers/"+x.ID+"/files/"+a.Original.FileID, "7", "", "", nil); b.code != 404 {
		t.Error("файл другой записи:", b.code)
	}
	for _, c := range []struct {
		what, input, data, err string
		code                   int
	}{
		{"просто архив", `{"title":"а"}`, sheet(t, "a.txt"), "FileTypeNotAllowed", 415},
		{"документ Word вместо Excel", `{"title":"а"}`, sheet(t, "[Content_Types].xml", "word/document.xml"), "FileTypeNotAllowed", 415},
		{"больше предела", `{"title":"а"}`, contract + strings.Repeat("x", 64<<10), "FileTooLarge", 413},
		{"правило смотрит на размер", `{"title":"черновик"}`, contract + strings.Repeat("x", 1024), "DraftTooLarge", 422},
		{"нет названия", `{"title":" "}`, contract, "PaperTitleEmpty", 422},
		{"нет параметров", "", contract, "InvalidInput", 400},
		{"лишний параметр", `{"title":"а","fileId":"1"}`, contract, "InvalidInput", 400},
		{"своя проверка", `{"title":"а"}`, contract + "вирус", "InvalidInput", 400},
	} {
		if b := p.send("/papers", "7", "", c.input, "a", c.data); b.code != c.code || b.Error != c.err {
			t.Errorf("%s: %d %s", c.what, b.code, b.body)
		}
	}
	p.stored("отказы до хранилища не доходят", 2)
	if small := p.send("/papers", "7", "", `{"title":"черновик"}`, "a.pdf", contract); small.code != 201 {
		t.Error("маленький черновик:", small.code, small.body)
	}
	if len(p.seen) == 0 || p.seen[0] != "AddPaper" {
		t.Error("проверка содержимого:", p.seen)
	}
}

// expire — срок хранения вышел и в учёте, и у хранилища.
func (p *papers) expire() {
	p.t.Helper()
	if _, err := p.up.DB.Exec(p.t.Context(), "UPDATE file_uploads SET keep_until = now() - interval '1 second', next_at = now()"); err != nil {
		p.t.Fatal(err)
	}
	for _, o := range p.store.Objects() {
		if err := p.store.Protect(p.t.Context(), o.Key, o.Version, time.Now().Add(-time.Second)); err != nil {
			p.t.Fatal(err)
		}
	}
	p.sweep()
}

// Файл заменили — через запись его больше не открыть, а из хранилища он уходит после срока хранения, даже если защиту ещё не ставили.
func TestPaperReplace(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	a := p.send("/papers", "7", "", `{"title":"договор"}`, "1.pdf", contract)
	path := "/papers/" + a.ID + "/replace-original"
	if b := p.send(path, "7", "", "", "2.pdf", contract+" 2"); b.code != 200 || b.Original.FileName != "2.pdf" {
		t.Fatal(b.code, b.body)
	}
	p.sweep()
	p.stored("оба под защитой", 2)
	if b := p.do("GET", "/papers/"+a.ID+"/files/"+a.Original.FileID, "7", "", "", nil); b.code != 404 {
		t.Error("прежний файл:", b.code)
	}
	if b := p.send(path, "7", "", "", "3.pdf", contract+" 3"); b.code != 200 {
		t.Fatal("замена защищённого:", b.code, b.body)
	}
	p.sweep()
	p.stored("все три под защитой", 3)
	p.expire()
	p.stored("срок вышел: остался файл записи", 1)
	if b := p.send(path, "7", "", `{"a":1}`, "3.pdf", contract); b.code != 400 {
		t.Error("параметров у команды нет:", b.code, b.body)
	}
}

// Документ стёрт (@delete("hard")): файлов через него не открыть, строк в базе нет, а из хранилища файл уходит, когда выйдет срок.
func TestPaperErase(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	a, other := p.send("/papers", "7", "", `{"title":"договор"}`, "1.pdf", contract), p.send("/papers", "7", "", `{"title":"счёт"}`, "2.pdf", contract+" 2")
	if b := p.do("POST", "/papers/"+a.ID+"/erase", "7", "e1", "application/json", nil); b.code != 204 || b.body != "" {
		t.Fatal("стереть:", b.code, b.body)
	}
	if b := p.do("POST", "/papers/"+a.ID+"/erase", "7", "e1", "application/json", nil); b.code != 204 {
		t.Error("повтор с тем же ключом:", b.code, b.body)
	}
	if b := p.do("GET", "/papers/"+a.ID+"/files/"+a.Original.FileID, "7", "", "", nil); b.code != 404 {
		t.Error("файл стёртого:", b.code)
	}
	var rows int
	if err := p.up.DB.QueryRow(t.Context(), "SELECT count(*) FROM paper WHERE id = $1::bigint", a.ID).Scan(&rows); err != nil || rows != 0 {
		t.Error("строка в базе:", rows, err)
	}
	p.sweep()
	p.stored("оба под защитой до конца срока", 2)
	p.expire()
	p.stored("срок вышел: остался файл другого документа", 1)
	if b := p.do("GET", "/papers/"+other.ID+"/files/"+other.Original.FileID, "7", "", "", nil); b.code != 200 {
		t.Error("другой документ:", b.code, b.body)
	}
}

// Картинка — в другом хранилище, без срока: сервис кладёт и выдаёт её оттуда, а заменённую удаляет сразу. Документа это не касается.
// checked отправляет картинку и ждёт, чем кончится её проверка.
func (p *papers) checked(path, key, data string) (a reply) {
	p.t.Helper()
	a = p.send(path, "7", key, "", "1.png", data)
	if a.code != 202 || a.State != filert.Waiting || a.Get("Location") != "/uploads/"+a.ID {
		p.t.Fatal("файл на проверку:", a.code, a.body)
	}
	return p.outcome(a.ID)
}

func (p *papers) outcome(id string) (a reply) {
	p.t.Helper()
	for range 200 {
		if _, err := p.up.CheckNext(p.t.Context()); err != nil {
			p.t.Fatal(err)
		}
		if a = p.do("GET", "/uploads/"+id, "7", "", "", nil); a.code != 200 || a.State != filert.Waiting && a.State != filert.Passed {
			return a
		}
		time.Sleep(20 * time.Millisecond)
	}
	p.t.Fatal("проверка не кончилась:", a.body)
	return a
}

// Картинка — в другом хранилище, с отложенной проверкой: до её конца запись прежняя.
func TestPaperPreview(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	const png = "\x89PNG\r\n\x1a\nкартинка"
	a := p.send("/papers", "7", "", `{"title":"договор"}`, "1.pdf", contract)
	at := "/papers/" + a.ID
	path := at + "/set-preview"
	read := func() reply { t.Helper(); return p.do("GET", at, "7", "", "", nil) }
	if b := p.send(path, "7", "", "", "1.pdf", contract); b.code != 415 || b.Error != "FileTypeNotAllowed" {
		t.Error("документ вместо картинки:", b.code, b.body)
	}
	if b := p.checked(path, "k1", png); b.State != filert.Applied || b.Record != a.ID {
		t.Fatal(b.body)
	}
	first := p.send(path, "7", "k1", "", "1.png", png) // повтор выполненного — как у обычной команды
	if first.code != 200 || first.Preview == nil || first.Preview.ContentType != "image/png" {
		t.Fatal(first.code, first.body)
	}
	if b := p.send(at+"/replace-original", "7", "k1", "", "1.png", png); b.code == 200 {
		t.Error("тот же ключ у другой команды:", b.body)
	}
	pics := func(what string, want int) {
		t.Helper()
		if n := len(p.pics.Objects()); n != want {
			t.Errorf("%s: картинок %d, ждали %d", what, n, want)
		}
	}
	for id, want := range map[string]string{first.Preview.FileID: png, a.Original.FileID: contract} {
		if b := p.do("GET", at+"/files/"+id, "7", "", "", nil); b.code != 200 || b.body != want {
			t.Error("выдача:", b.code, b.body)
		}
	}

	// отклонённая замена прежнюю картинку не трогает
	if b := p.checked(path, "bad", png+"плохая"); b.State != filert.Rejected || b.Note != "не картинка документа" {
		t.Error("негодная:", b.body)
	}
	if b := read(); b.Preview == nil || b.Preview.FileID != first.Preview.FileID {
		t.Error("отклонённая картинка попала в запись:", b.body)
	}

	// ждёт внешнего ответа: видит только приложивший, файл не открывается никому
	later := p.send(path, "7", "later", "", "2.png", png+"позже")
	for _, x := range []struct {
		what, url, who string
		code           int
		has            bool
	}{
		{"приложивший", "/uploads", "7", 200, true}, {"другой", "/uploads", "8", 200, false},
		{"приложивший по номеру", "/uploads/" + later.ID, "7", 200, true}, {"другой по номеру", "/uploads/" + later.ID, "8", 404, false},
		{"содержимое", at + "/files/" + later.ID, "7", 404, false},
	} {
		if b := p.do("GET", x.url, x.who, "", "", nil); b.code != x.code || strings.Contains(b.body, later.ID) != x.has {
			t.Errorf("%s: %d %s", x.what, b.code, b.body)
		}
	}
	u, err := p.up.Get(t.Context(), later.ID)
	if err != nil {
		t.Fatal(err)
	}
	// If-Match относится ко времени выполнения: запись успели изменить — команда отказывает
	stale := p.sendIf(path, "stale", `"`+strings.Trim(read().Get("ETag"), `"`)+`"`, png+"позже3")
	if err := p.up.Decide(t.Context(), later.ID, u.Version, filert.Clean()); err != nil {
		t.Fatal(err)
	}
	if b := p.outcome(later.ID); b.State != filert.Applied {
		t.Fatal(b.body)
	}
	if u, err = p.up.Get(t.Context(), stale.ID); err != nil {
		t.Fatal(stale.code, stale.body, err)
	}
	if err := p.up.Decide(t.Context(), stale.ID, u.Version, filert.Clean()); err != nil {
		t.Fatal(err)
	}
	if b := p.outcome(stale.ID); b.State != filert.Refused || b.Note != "Conflict" && b.Note != "PreconditionFailed" {
		t.Error("запись изменилась за время проверки:", b.body)
	}
	if b := read(); b.Preview == nil || b.Preview.FileID != later.ID {
		t.Error("в записи не та картинка:", b.body)
	}

	// запись подписали, пока шла проверка: правила модели — на момент выполнения
	last := p.send(path, "7", "last", "", "4.png", png+"позже4")
	if b := p.do("POST", at+"/sign", "7", "", "application/json", strings.NewReader("{}")); b.code != 200 {
		t.Fatal(b.code, b.body)
	}
	if u, err = p.up.Get(t.Context(), last.ID); err != nil {
		t.Fatal(last.code, last.body, err)
	}
	if err := p.up.Decide(t.Context(), last.ID, u.Version, filert.Clean()); err != nil {
		t.Fatal(err)
	}
	if b := p.outcome(last.ID); b.State != filert.Refused || b.Note != "PaperSigned" {
		t.Error("подписанный документ:", b.body)
	}
	p.sweep()
	pics("лишние ушли", 1)
	p.stored("документ на месте", 1)
}

// Файл создал сам сервис: impl/ кладёт и привязывает, дальше — как с любым файлом записи. Команда, которая убирает копии, о файлах не знает.
func TestPaperServiceCopy(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	a := p.send("/papers", "7", "", `{"title":"договор"}`, "1.pdf", contract)
	p.sweep()
	ctx, st := t.Context(), pg.New(p.up.DB)
	svc := domain.NewService(st, pg.NewIDs(p.up.DB), impl.Effects())
	svc.SetPolicy(specrt.AllowAll)

	body := contract + " копия"
	c, err := filert.Describe(strings.NewReader(body), 1<<20, "application/pdf")
	if err != nil {
		t.Fatal(err)
	}
	u, err := p.up.Reserve(ctx, filert.Request{Resource: "documents", Op: "copy", Owner: "service", Purpose: "copies", Name: "копия.pdf", Content: c})
	if err == nil {
		u, err = p.up.Send(ctx, u, strings.NewReader(body))
	}
	if err != nil {
		t.Fatal(err)
	}
	bind := svc.WithinCommand(ctx, func(ctx context.Context, st domain.Store, _ *specrt.Outcome) error {
		return p.up.Bind(ctx, pg.Tx(st), u.ID, u.Owner, u.Purpose, a.ID)
	})
	if _, err := svc.AddCopy(bind, domain.ActorSystem, a.ID, domain.AddCopyInput{FileID: u.ID, FileName: u.Name, ContentType: u.Type, Size: u.Size}); err != nil {
		t.Fatal(err)
	}
	if b := p.do("GET", "/papers/"+a.ID+"/files/"+u.ID, "7", "", "", nil); b.code != 200 || b.body != body {
		t.Error("копия:", b.code, b.body)
	}
	if b := p.do("POST", "/papers/"+a.ID+"/sign", "7", "", "application/json", strings.NewReader("{}")); b.code != 200 || len(b.Copies) != 0 {
		t.Fatal("подписать:", b.code, b.body)
	}
	p.sweep()
	p.stored("срок хранения идёт", 2)
	p.expire()
	p.stored("копия ушла после срока", 1)
}

func (p *papers) count(what, sql string, want int, args ...any) {
	p.t.Helper()
	var n int
	if err := p.up.DB.QueryRow(p.t.Context(), sql, args...).Scan(&n); err != nil || n != want {
		p.t.Errorf("%s: %d (%v), ждали %d", what, n, err, want)
	}
}

// Повтор с тем же ключом: тот же запрос — прежний ответ, и команда второй раз не выполняется; другой запрос — 409.
func TestPaperRepeat(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	const done = "SELECT count(*) FROM journal WHERE outcome = 'ok' AND command = $1"
	a := p.send("/papers", "7", "k1", `{"title":"договор"}`, "1.pdf", contract)
	for _, c := range []struct{ what, path, input, name, data string }{
		{"другие байты того же размера", "/papers", `{"title":"договор"}`, "1.pdf", strings.Replace(contract, "1.7", "1.6", 1)},
		{"другое имя", "/papers", `{"title":"договор"}`, "2.pdf", contract},
		{"другие параметры", "/papers", `{"title":"акт"}`, "1.pdf", contract},
		{"другая команда", "/papers/" + a.ID + "/replace-original", "", "1.pdf", contract},
	} {
		if b := p.send(c.path, "7", "k1", c.input, c.name, c.data); b.code != 409 || b.Error != "UploadKeyTaken" {
			t.Errorf("%s: %d %s", c.what, b.code, b.body)
		}
	}
	if b := p.do("GET", "/papers/"+a.ID+"/files/"+a.Original.FileID, "7", "", "", nil); b.body != contract {
		t.Error("прежний файл:", b.body)
	}
	if b := p.send("/papers", "8", "k1", `{"title":"договор"}`, "1.pdf", contract); b.code != 201 || b.ID == a.ID {
		t.Error("тот же ключ у другого участника — другая операция:", b.code, b.body)
	}
	p.count("создано", done, 2, "AddPaper")
	p.stored("после отказов", 2)

	path := "/papers/" + a.ID + "/replace-original"
	if b := p.send(path, "7", "k2", "", "2.pdf", contract+" 2"); b.code != 200 {
		t.Fatal(b.code, b.body)
	}
	if b := p.send(path, "7", "k3", "", "3.pdf", contract+" 3"); b.code != 200 {
		t.Fatal(b.code, b.body)
	}
	if b := p.do("POST", "/papers/"+a.ID+"/sign", "7", "", "application/json", strings.NewReader("{}")); b.code != 200 {
		t.Fatal(b.code, b.body)
	}
	// файл k2 уже отвязан, а подписанному файл не заменить: повтор всё равно отвечает, чем кончилось
	if b := p.send(path, "7", "k2", "", "2.pdf", contract+" 2"); b.code != 200 || b.Original.FileName != "3.pdf" {
		t.Error("точный повтор:", b.code, b.body)
	}
	if b := p.send(path, "7", "k4", "", "4.pdf", contract); b.code != 422 {
		t.Error("новая замена подписанного:", b.code, b.body)
	}
	p.count("замен", done, 2, "ReplaceOriginal")
}

// Повтор показывает запись, только если участник вправе прочитать её сейчас, а команду не запретили: право и настройка могли смениться.
func TestPaperRepeatAccess(t *testing.T) {
	rules := &setting{}
	p := newPapers(t, rules.ask)
	defer func() { _ = p.stop() }()
	const png = "\x89PNG\r\n\x1a\nкартинка"
	a := p.send("/papers", "7", "k1", `{"title":"договор"}`, "1.pdf", contract)
	at := "/papers/" + a.ID
	if b := p.send(at+"/replace-original", "7", "k2", "", "2.pdf", contract+" 2"); b.code != 200 || b.Get(specrt.ReplayedHeader) != "" {
		t.Fatal(b.code, b.body, b.Header)
	}
	if b := p.checked(at+"/set-preview", "k3", png); b.State != filert.Applied {
		t.Fatal(b.body)
	}
	const facts = "SELECT (SELECT count(*) FROM journal WHERE outcome = 'ok') + (SELECT count(*) FROM file_uploads) + (SELECT count(*) FROM outbox)"
	var was int
	if err := p.up.DB.QueryRow(t.Context(), facts).Scan(&was); err != nil {
		t.Fatal(err)
	}
	repeats := map[string]func() reply{
		"создание": func() reply { return p.send("/papers", "7", "k1", `{"title":"договор"}`, "1.pdf", contract) },
		"замена":   func() reply { return p.send(at+"/replace-original", "7", "k2", "", "2.pdf", contract+" 2") },
		"картинка": func() reply { return p.send(at+"/set-preview", "7", "k3", "", "1.png", png) },
	}
	each := func(what string, code int, e string) {
		t.Helper()
		for name, send := range repeats {
			b := send()
			want := code
			if code == 200 && name == "создание" {
				want = 201
			}
			if b.code != want || b.Error != e {
				t.Errorf("%s, %s: %d %s, ждали %d %s", what, name, b.code, b.body, want, e)
			}
			if code == 200 && (b.ID != a.ID || b.Get(specrt.ReplayedHeader) != "true") {
				t.Errorf("%s, %s: %s %v", what, name, b.body, b.Header)
			}
			if code != 200 && (b.ID != "" || strings.Contains(b.body, "изменён") || b.Get("Location") != "" || b.Get("ETag") != "") {
				t.Errorf("%s, %s: отказ раскрыл запись: %s %v", what, name, b.body, b.Header)
			}
		}
	}
	each("право есть", 200, "")
	rules.set(nil, "Paper.AddPaper", "Paper.ReplaceOriginal", "Paper.SetPreview")
	each("запрещено настройкой", 403, "OperationDisabled")
	rules.set(errors.New("настройки не отвечают"))
	each("источник запретов недоступен", 503, "Unavailable")
	rules.set(nil)
	if _, err := p.up.DB.Exec(t.Context(), "UPDATE paper SET author_id = '8', title = 'изменён' WHERE id = $1::bigint", a.ID); err != nil {
		t.Fatal(err)
	}
	each("автор сменился", 404, "NotFound")
	p.count("повторы ничего не добавили", facts, was)
	p.stored("файлы прежние", 2)
}

// Условие If-Match — часть запроса: с другим условием это другая операция. Сравнивается с записанным, а не с нынешней версией.
func TestPaperRepeatMatch(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	a := p.send("/papers", "7", "", `{"title":"договор"}`, "1.pdf", contract)
	at := "/papers/" + a.ID
	version := a.Get("ETag")
	send := func(path, key, match, name, data string) reply {
		t.Helper()
		p.match = match
		defer func() { p.match = "" }()
		return p.send(at+path, "7", key, "", name, data)
	}
	replace := func(key, match string) reply { return send("/replace-original", key, match, "2.pdf", contract+" 2") }
	first := replace("k1", version)
	if first.code != 200 {
		t.Fatal(first.code, first.body)
	}
	facts := "SELECT (SELECT count(*) FROM journal WHERE outcome = 'ok') + (SELECT count(*) FROM file_uploads)"
	var was int
	if err := p.up.DB.QueryRow(t.Context(), facts).Scan(&was); err != nil {
		t.Fatal(err)
	}
	if b := replace("k1", version); b.code != 200 || b.Get(specrt.ReplayedHeader) != "true" {
		t.Error("тот же запрос:", b.code, b.body)
	}
	for what, match := range map[string]string{"новая версия": first.Get("ETag"), "без условия": "", "любая версия": "*"} {
		if b := replace("k1", match); b.code != 409 || b.Error != "UploadKeyTaken" {
			t.Errorf("%s: %d %s", what, b.code, b.body)
		}
	}
	p.count("другое условие ничего не изменило", facts, was)
	if b := replace("k2", ""); b.code != 200 {
		t.Fatal(b.code, b.body)
	}
	// первый запрос был без условия; так же выглядит загрузка, записанная прежней версией сервиса
	if b := replace("k2", version); b.code != 409 || !strings.Contains(b.body, "условие If-Match не записано") {
		t.Error("условие появилось:", b.code, b.body)
	}

	// команда ждёт проверки файла: условие сверяется и до её конца, и после
	const png = "\x89PNG\r\n\x1a\nкартинка"
	now := p.do("GET", at, "7", "", "", nil).Get("ETag")
	preview := func(match string) reply { return send("/set-preview", "k3", match, "1.png", png+"позже") }
	wait := preview(now)
	if wait.code != 202 || preview(now).code != 202 {
		t.Fatal(wait.code, wait.body)
	}
	if b := preview(version); b.code != 409 {
		t.Error("ждёт, другое условие:", b.code, b.body)
	}
	u, err := p.up.Get(t.Context(), wait.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := p.up.Decide(t.Context(), wait.ID, u.Version, filert.Clean()); err != nil {
		t.Fatal(err)
	}
	if b := p.outcome(wait.ID); b.State != filert.Applied {
		t.Fatal(b.body)
	}
	if same, other := preview(now), preview(version); same.code != 200 || other.code != 409 {
		t.Error("выполнена:", same.code, same.body, other.code, other.body)
	}
}

// Два поля, которые попадают в одно, — отказ до приёма файла, а не выбор одного из них.
func TestPaperAmbiguousInput(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	for _, in := range []string{`{"title":"а","Title":"б"}`, `{"Title":"б","title":"а"}`, `{"title":"а","title":"б"}`} {
		if b := p.send("/papers", "7", "k1", in, "1.pdf", contract); b.code != 400 || b.Reason != "jsonRepeated" {
			t.Error(in, b.code, b.body)
		}
		if b := p.do("POST", "/labels", "7", "k1", "application/json", strings.NewReader(strings.ReplaceAll(strings.ReplaceAll(in, "title", "name"), "Title", "Name"))); b.code != 400 || b.Reason != "jsonRepeated" {
			t.Error("команда без файла:", in, b.code, b.body)
		}
	}
	p.count("ключ не занят, записей нет", "SELECT (SELECT count(*) FROM paper) + (SELECT count(*) FROM label) + (SELECT count(*) FROM file_uploads)", 0)
	if b := p.send("/papers", "7", "k1", `{"Title":"а"}`, "1.pdf", contract); b.code != 201 || b.Title != "а" {
		t.Error("одно поле в другом регистре принимается:", b.code, b.body)
	}
}

// Клиент отправил запрос дважды разом: запись и файл — одни, ответ у обоих тот же.
func TestPaperRace(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	var wg sync.WaitGroup
	got := make([]reply, 6)
	for i := range got {
		wg.Go(func() { got[i] = p.send("/papers", "7", "k1", `{"title":"договор"}`, "1.pdf", contract) })
	}
	wg.Wait()
	first := 0
	for _, a := range got {
		if a.code != 201 || a.ID != got[0].ID {
			t.Error(a.code, a.body)
		}
		if a.Get(specrt.ReplayedHeader) == "" {
			first++
		}
	}
	if first != 1 {
		t.Errorf("команду выполнил один запрос, а повтором себя не назвали %d", first)
	}
	p.count("записей", "SELECT count(*) FROM paper", 1)
	p.stored("одновременно", 1)
}

// У хранилища срок хранения, а сервису его не задали: иначе файлы остались бы без защиты молча.
func TestPaperKeepRequired(t *testing.T) {
	err := app.Run(t.Context(), slog.New(slog.DiscardHandler), config(t, nil), impl.Effects(), app.Options{Policy: specrt.AllowAll, Resources: app.Resources{Documents: &filert.Mem{}}})
	if err == nil || !strings.Contains(err.Error(), "Keep") || errors.Is(err, context.Canceled) {
		t.Error("ждали отказ при запуске:", err)
	}
}

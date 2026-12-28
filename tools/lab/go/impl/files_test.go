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
	store *filert.Mem
	up    *filert.Uploads
	seen  []string // что дошло до FileCheck
}

type reply struct {
	code int
	body string
	http.Header
	ID, Title, Error, Reason string
	Original                 struct{ FileID, FileName, ContentType string }
	Copies                   []struct{ FileID string }
}

func newPapers(t *testing.T) *papers {
	p := &papers{t: t, store: &filert.Mem{}}
	p.service = start(t, config(t, nil), app.Options{
		Resources: app.Resources{Documents: p.store},
		Files:     func(up *filert.Uploads) { up.Keep = time.Hour; p.up = up },
		FileCheck: func(_ context.Context, command string, f io.ReadSeeker) error {
			data, err := io.ReadAll(f)
			if strings.Contains(string(data), "вирус") {
				return specrt.ErrInvalidInput.With("файл заражён")
			}
			p.seen = append(p.seen, command)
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
	if b := p.send("/papers", "7", "k1", `{"title":"договор"}`, "договор.pdf", contract); b.code != 201 || b.ID != a.ID {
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

// Файл заменили — прежний убирается из хранилища; под защитой — остаётся, а команда проходит.
func TestPaperReplace(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	a := p.send("/papers", "7", "", `{"title":"договор"}`, "1.pdf", contract)
	path := "/papers/" + a.ID + "/replace-original"
	if b := p.send(path, "7", "", "", "2.pdf", contract+" 2"); b.code != 200 || b.Original.FileName != "2.pdf" {
		t.Fatal(b.code, b.body)
	}
	p.sweep() // первый убран, второй взят под защиту
	p.stored("замена", 1)
	if b := p.do("GET", "/papers/"+a.ID+"/files/"+a.Original.FileID, "7", "", "", nil); b.code != 404 {
		t.Error("прежний файл:", b.code)
	}
	if b := p.send(path, "7", "", "", "3.pdf", contract+" 3"); b.code != 200 {
		t.Fatal("замена защищённого:", b.code, b.body)
	}
	p.sweep()
	p.stored("защищённый остался", 2)
	if b := p.send(path, "7", "", `{"a":1}`, "3.pdf", contract); b.code != 400 {
		t.Error("параметров у команды нет:", b.code, b.body)
	}
}

// Файл создал сам сервис: impl/ кладёт и привязывает, дальше — как с любым файлом записи. Команда, которая убирает копии, о файлах не знает.
func TestPaperServiceCopy(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	a := p.send("/papers", "7", "", `{"title":"договор"}`, "1.pdf", contract)
	p.sweep()
	ctx, st := t.Context(), pg.New(p.up.DB)
	svc := domain.NewService(st, pg.NewIDs(p.up.DB), impl.Effects())

	body := contract + " копия"
	c, err := filert.Describe(strings.NewReader(body), 1<<20, "application/pdf")
	if err != nil {
		t.Fatal(err)
	}
	u, err := p.up.Reserve(ctx, filert.Request{Op: "copy", Owner: "service", Purpose: "copies", Name: "копия.pdf", Content: c})
	if err == nil {
		u, err = p.up.Send(ctx, u, strings.NewReader(body))
	}
	if err != nil {
		t.Fatal(err)
	}
	bind := svc.WithinCommand(ctx, func(ctx context.Context, st domain.Store, _ *specrt.Outcome) error {
		return filert.Bind(ctx, pg.Tx(st), u.ID, u.Owner, u.Purpose, a.ID)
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
	p.stored("копия убрана вместе с командой", 1)
}

// У хранилища срок хранения, а сервису его не задали: иначе файлы остались бы без защиты молча.
func TestPaperKeepRequired(t *testing.T) {
	err := app.Run(t.Context(), slog.New(slog.DiscardHandler), config(t, nil), impl.Effects(), app.Options{Resources: app.Resources{Documents: &filert.Mem{}}})
	if err == nil || !strings.Contains(err.Error(), "Keep") || errors.Is(err, context.Canceled) {
		t.Error("ждали отказ при запуске:", err)
	}
}

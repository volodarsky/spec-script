package filert

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"specdev/specscript/specrt"
)

const pdf = "%PDF-1.7 счёт"

// site — как это выглядит в сервисе: POST /files принимает файл и выполняет команду, GET /files/{id} отдаёт. Участник — заголовок.
func site(b *bench) *httptest.Server {
	mux := http.NewServeMux()
	fail := func(w http.ResponseWriter, err error) bool {
		if err != nil {
			specrt.WriteError(w, err)
		}
		return err != nil
	}
	mux.HandleFunc("POST /files", func(w http.ResponseWriter, r *http.Request) {
		u, err := b.up.Receive(r, Accept{Op: r.Header.Get("X-Request-Id"), Owner: r.Header.Get("X-Actor-Id"), Purpose: "docs", Max: 1000,
			Types: map[string]string{"application/pdf": "", "application/zip": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
			Verify: func(f io.ReadSeeker) error {
				if data, _ := io.ReadAll(f); bytes.Contains(data, []byte("вирус")) {
					return specrt.Invalid("file", "virus")
				}
				return nil
			}})
		if fail(w, err) {
			return
		}
		if u.Ref == "" {
			err = pgx.BeginFunc(r.Context(), b.up.DB, func(tx pgx.Tx) error {
				if _, err := tx.Exec(r.Context(), "INSERT INTO docs VALUES ($1, $2)", u.ID, u.Key); err != nil {
					return err
				}
				return Bind(r.Context(), tx, u.ID, u.Owner, "docs", u.ID)
			})
		}
		if !fail(w, err) {
			_, _ = io.WriteString(w, u.ID)
		}
	})
	mux.HandleFunc("GET /files/{id}", func(w http.ResponseWriter, r *http.Request) {
		u, err := b.up.Get(r.Context(), r.PathValue("id"))
		if err == nil && u.Owner != r.Header.Get("X-Actor-Id") {
			err = ErrNoUpload // чужой не узнаёт и о том, что файл есть
		}
		if err == nil {
			err = Serve(w, r, b.up.Store, u)
		}
		fail(w, err)
	})
	s := httptest.NewServer(mux)
	b.t.Cleanup(s.Close)
	return s
}

func TestHTTP(t *testing.T) {
	b := setup(t)
	s := site(b)
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	do := func(method, path, actor, op, contentType string, body io.Reader) (*http.Response, string) {
		t.Helper()
		r, err := http.NewRequest(method, s.URL+path, body)
		b.must(err)
		r.Header.Set("X-Actor-Id", actor)
		r.Header.Set("X-Request-Id", op)
		r.Header.Set("Content-Type", contentType)
		resp, err := http.DefaultClient.Do(r)
		b.must(err)
		defer func() { _ = resp.Body.Close() }()
		data, err := io.ReadAll(resp.Body)
		b.must(err)
		return resp, string(data)
	}
	send := func(op, field, name, data string) (int, string) {
		t.Helper()
		var buf bytes.Buffer
		f := multipart.NewWriter(&buf)
		b.must(f.WriteField("comment", "до файла"))
		p, err := f.CreateFormFile(field, name)
		b.must(err)
		_, _ = io.WriteString(p, data)
		b.must(f.Close())
		r, body := do("POST", "/files", "u1", op, f.FormDataContentType(), &buf)
		return r.StatusCode, body
	}

	code, id := send("op-1", "file", `C:\Документы\счёт "май".pdf`, pdf)
	if code != 200 {
		t.Fatal(code, id)
	}
	if code, again := send("op-1", "file", `C:\Документы\счёт "май".pdf`, pdf); code != 200 || again != id {
		t.Error("повтор:", code, again)
	}
	for _, c := range []struct {
		what, op, field, name, data string
		code                        int
		err                         string
	}{
		{"другой файл под тем же ключом", "op-1", "file", "a.pdf", pdf + "!", 409, "UploadKeyTaken"},
		{"HTML под видом PDF", "op-2", "file", "a.pdf", "<html><script>alert(1)</script>", 415, "FileTypeNotAllowed"},
		{"пустой файл", "op-3", "file", "a.pdf", "", 415, "FileTypeNotAllowed"},
		{"больше предела", "op-4", "file", "a.pdf", pdf + strings.Repeat("x", 1000), 413, "FileTooLarge"},
		{"намного больше предела", "op-5", "file", "a.pdf", pdf + strings.Repeat("x", 3<<20), 413, "FileTooLarge"},
		{"поле не то", "op-6", "other", "a.pdf", pdf, 400, "FileMissing"},
		{"своя проверка", "op-7", "file", "a.pdf", pdf + "вирус", 400, "InvalidInput"},
	} {
		if code, body := send(c.op, c.field, c.name, c.data); code != c.code || !strings.Contains(body, `"`+c.err+`"`) {
			t.Errorf("%s: %d %s, ждали %d %s", c.what, code, body, c.code, c.err)
		}
	}
	if r, body := do("POST", "/files", "u1", "op-8", "application/json", strings.NewReader("{}")); r.StatusCode != 400 || !strings.Contains(body, "FileMissing") {
		t.Error("не форма:", r.StatusCode, body)
	}
	b.sweep()
	b.check("отказы ничего не оставили", 1, 1)
	if left, _ := filepath.Glob(filepath.Join(tmp, "*")); len(left) != 0 {
		t.Error("временные файлы:", left)
	}

	r, body := do("GET", "/files/"+id, "u1", "", "", nil)
	if h := r.Header; r.StatusCode != 200 || body != pdf || h.Get("Content-Type") != "application/pdf" || h.Get("X-Content-Type-Options") != "nosniff" ||
		!strings.HasPrefix(h.Get("Content-Disposition"), "attachment; filename") || strings.Contains(h.Get("Content-Disposition"), "C:") || h.Get("Cache-Control") != "private, no-store" {
		t.Error("скачивание:", r.StatusCode, body, h)
	}
	if r, _ := do("GET", "/files/"+id, "u2", "", "", nil); r.StatusCode != 404 {
		t.Error("чужой файл:", r.StatusCode)
	}
	// файл привязан, а в хранилище его нет — это сбой, а не «не найдено»: в журнал с ERROR
	b.mem.Before = func(op, _ string) error {
		if op == "Get" {
			return ErrNotFound
		}
		return nil
	}
	if r, _ := do("GET", "/files/"+id, "u1", "", "", nil); r.StatusCode != 500 {
		t.Error("пропавший файл:", r.StatusCode)
	}
	// подмена после проверки: под ключом появилась ещё версия — отдаётся проверенная
	b.mem.Before = nil
	u, err := b.up.Get(b.ctx, id)
	b.must(err)
	b.mem.objs[u.Key] = append(b.mem.objs[u.Key], memObject{Object: Object{Key: u.Key, Version: "x"}, data: []byte("подмена")})
	if _, body := do("GET", "/files/"+id, "u1", "", "", nil); body != pdf {
		t.Error("отдана не проверенная версия:", body)
	}
}

func TestCleanName(t *testing.T) {
	long := cleanName(strings.Repeat("я", 300) + ".pdf")
	if n := len([]rune(long)); n != 200 || !strings.HasSuffix(long, "я.pdf") {
		t.Error("длинное имя:", n, long)
	}
	for in, want := range map[string]string{"a.pdf": "a.pdf", "../../etc/passwd": "passwd", `..\a.pdf`: "a.pdf", "a\r\nb\x00.pdf": "ab.pdf", "": "file", "..": "file", "dir/": "dir", "exe\u202efdp.exe": "exefdp.exe"} {
		if got := cleanName(in); got != want {
			t.Errorf("%q → %q, ждали %q", in, got, want)
		}
	}
}

func TestHTTPStatus(t *testing.T) {
	for err, want := range map[error]int{ErrTooLarge: 413, ErrType: 415, ErrOpTaken: 409, ErrExpired: 409, ErrNoUpload: 404, ErrUnknown: 503, ErrNotFound: 500, ErrDenied: 500} {
		if got, _ := specrt.Status(errors.Join(errors.New("место"), err)); got != want {
			t.Errorf("%v: %d, ждали %d", err, got, want)
		}
	}
}

// Замолчавший клиент получает 408, оборвавший — не ошибка сервиса; файл и запись учёта не остаются.
func TestSlow(t *testing.T) {
	b := setup(t)
	got := make(chan error, 1)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, err := b.up.Receive(r, Accept{Op: "op", Owner: "u1", Purpose: "docs", Max: 1000, Types: map[string]string{"application/pdf": ""}, Writer: w, idle: 100 * time.Millisecond})
		if err != nil {
			specrt.WriteError(w, err)
		} else { // после приёма срок снят: команда может идти дольше
			time.Sleep(250 * time.Millisecond)
			err = r.Context().Err()
		}
		got <- err
	}))
	t.Cleanup(s.Close)
	form := "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.pdf\"\r\n\r\n%PDF-1"
	for what, c := range map[string]struct {
		body string
		hang bool
		want error
	}{"замолчал": {form, true, ErrSlow}, "оборвал": {form, false, ErrCut}, "дошло": {form + "\r\n--b--\r\n", true, nil}} {
		conn, err := net.Dial("tcp", strings.TrimPrefix(s.URL, "http://"))
		b.must(err)
		size := len(c.body)
		if c.want != nil {
			size += 100
		}
		_, err = fmt.Fprintf(conn, "POST / HTTP/1.1\r\nHost: x\r\nContent-Type: multipart/form-data; boundary=b\r\nContent-Length: %d\r\n\r\n%s", size, c.body)
		b.must(err)
		if !c.hang {
			_ = conn.Close()
		}
		select {
		case err := <-got:
			if !errors.Is(err, c.want) {
				t.Errorf("%s: %v", what, err)
			}
		case <-time.After(5 * time.Second):
			_ = conn.Close() // иначе сервер теста не остановить
			t.Fatal(what, ": соединение без срока")
		}
		if c.want == ErrSlow {
			if code, name := specrt.Status(ErrSlow); code != http.StatusRequestTimeout || name != "UploadTimeout" {
				t.Error(code, name)
			}
		}
		_ = conn.Close()
	}
	b.check("из трёх дошёл один", 0, 1)
}

func TestFingerprint(t *testing.T) {
	same := Fingerprint([]byte(`{"a":12345678901234567890,"b":1.50}`))
	for in, want := range map[string]bool{` { "b" : 1.50, "a":12345678901234567890 } `: true, `{"a":12345678901234567891,"b":1.50}`: false, `{"a":12345678901234567890}`: false} {
		if got := Fingerprint([]byte(in)) == same; got != want {
			t.Errorf("%s: %v", in, got)
		}
	}
	for _, in := range []string{"", "{}", "null", " { } "} {
		if Fingerprint([]byte(in)) != "" {
			t.Errorf("%q — параметров нет", in)
		}
	}
}

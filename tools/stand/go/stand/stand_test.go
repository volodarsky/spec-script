// Package stand — права настройкой и повтор запроса: два процесса штатного сервиса, общая база, одноразовая корзина. Строка матрицы — один тест.
package stand

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"specdev/specscript/specrt"
	"specdev/stand/domain"
	"specdev/stand/impl"
	"specdev/stand/pg"
)

var bin string

func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "stand")
	if err != nil {
		panic(err)
	}
	bin = filepath.Join(dir, "docs")
	if out, err := exec.Command("go", "build", "-o", bin, "../cmd/docs").CombinedOutput(); err != nil {
		panic(string(out))
	}
	code := m.Run()
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

// published — счёт выпущенных событий: из outbox доставленное удаляется.
const published = `CREATE TABLE published (name text);
CREATE OR REPLACE FUNCTION stand_published() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO published VALUES (NEW.name); RETURN NEW; END $$;
CREATE OR REPLACE TRIGGER stand_published AFTER INSERT ON outbox FOR EACH ROW EXECUTE FUNCTION stand_published();`

type stand struct {
	t      *testing.T
	db     *pgxpool.Pool
	url    string
	s3     *minio.Client
	bucket string
	env    []string
	svc    *domain.Service // прямой вызов: тот же код и источник прав, без HTTP
}

type proc struct {
	url  string
	cmd  *exec.Cmd
	log  *bytes.Buffer
	done chan struct{}
}

func (p *proc) kill() { _ = p.cmd.Process.Kill(); <-p.done }

func newStand(t *testing.T) *stand {
	t.Helper()
	url, v := os.Getenv("SPEC_PG_URL"), strings.Fields(os.Getenv("SPEC_S3"))
	if url == "" || len(v) != 3 {
		t.Skip("нужны SPEC_PG_URL и SPEC_S3")
	}
	pg.ForTest(t, url)
	db, err := pgxpool.New(t.Context(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if _, err := db.Exec(t.Context(), "DROP TABLE IF EXISTS receipts, disabled, settings, published; "+impl.SettingsSchema+impl.ReceiptsSchema+published); err != nil {
		t.Fatal(err)
	}
	s := &stand{t: t, db: db, url: url, bucket: fmt.Sprintf("stand-%d", time.Now().UnixNano())}
	s.s3, err = minio.New(v[0], &minio.Options{Creds: credentials.NewStaticV4(v[1], v[2], ""), BucketLookup: minio.BucketLookupPath})
	if err == nil {
		err = s.s3.MakeBucket(t.Context(), s.bucket, minio.MakeBucketOptions{})
	}
	if err == nil {
		err = s.s3.EnableVersioning(t.Context(), s.bucket)
	}
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx := context.Background()
		for o := range s.s3.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Recursive: true, WithVersions: true}) {
			_ = s.s3.RemoveObject(ctx, s.bucket, o.Key, minio.RemoveObjectOptions{VersionID: o.VersionID})
		}
		_ = s.s3.RemoveBucket(ctx, s.bucket)
	})
	s.env = []string{"DOCS_DATABASE_URL=" + url, "DOCS_STAND=1", "DOCS_SCANS_ENDPOINT=" + v[0], "DOCS_SCANS_BUCKET=" + s.bucket,
		"DOCS_SCANS_ACCESS_KEY=" + v[1], "DOCS_SCANS_SECRET_KEY=" + v[2], "DOCS_SCANS_PATH_STYLE=true", "DOCS_SCANS_INSECURE=true"}
	s.svc = domain.NewService(pg.New(db), pg.NewIDs(db), impl.Effects())
	s.svc.SetPolicy(impl.Access(db))
	return s
}

// run — ещё один процесс сервиса; receipts — режим прикладных квитанций.
func (s *stand) run(receipts string) *proc {
	s.t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		s.t.Fatal(err)
	}
	addr := l.Addr().String()
	_ = l.Close()
	p := &proc{url: "http://" + addr, cmd: exec.Command(bin), log: &bytes.Buffer{}, done: make(chan struct{})}
	p.cmd.Env = append(append([]string{"PATH=" + os.Getenv("PATH"), "DOCS_HTTP_ADDR=" + addr, "DOCS_RECEIPTS=" + receipts}, s.env...), "HOME="+s.t.TempDir())
	p.cmd.Stdout, p.cmd.Stderr = p.log, p.log
	if err := p.cmd.Start(); err != nil {
		s.t.Fatal(err)
	}
	go func() { _ = p.cmd.Wait(); close(p.done) }()
	s.t.Cleanup(p.kill)
	for {
		if c, err := net.Dial("tcp", addr); err == nil {
			_ = c.Close()
			return p
		}
		select {
		case <-p.done:
			s.t.Fatal("сервис не запустился: ", p.log)
		case <-time.After(20 * time.Millisecond):
		}
	}
}

type who struct{ role, id string }

var a1, a2, b1 = who{"Author", "a1"}, who{"Author", "a2"}, who{"Chief", "b1"}

type reply struct {
	code              int
	body, etag        string
	replayed          bool
	ID, Title, Status string
	Error             string
	Allowed           []string
}

type opt func(*http.Request)

func key(k string) opt     { return func(r *http.Request) { r.Header.Set(specrt.IdempotencyHeader, k) } }
func match(v string) opt   { return func(r *http.Request) { r.Header.Set("If-Match", v) } }
func hold(r *http.Request) { r.Header.Set("X-Stand-Hold", "1") }

func (s *stand) send(p *proc, method, path string, w who, ct string, body []byte, opts ...opt) (reply, error) {
	r, err := http.NewRequestWithContext(s.t.Context(), method, p.url+path, bytes.NewReader(body))
	if err != nil {
		return reply{}, err
	}
	r.Header.Set(specrt.ActorHeader, w.role)
	r.Header.Set(specrt.ActorIDHeader, w.id)
	if ct != "" {
		r.Header.Set("Content-Type", ct)
	}
	for _, o := range opts {
		o(r)
	}
	resp, err := (&http.Client{Transport: &http.Transport{DisableKeepAlives: true}}).Do(r)
	if err != nil {
		return reply{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	b, err := io.ReadAll(resp.Body)
	out := reply{}
	_ = json.Unmarshal(b, &out)
	out.code, out.body, out.etag, out.replayed = resp.StatusCode, strings.TrimSpace(string(b)), resp.Header.Get("ETag"), resp.Header.Get(specrt.ReplayedHeader) == "true"
	return out, err
}

func (s *stand) post(p *proc, path string, w who, body string, opts ...opt) reply {
	s.t.Helper()
	r, err := s.send(p, "POST", path, w, "application/json", []byte(body), opts...)
	if err != nil {
		s.t.Fatal(path, err)
	}
	return r
}

func (s *stand) get(p *proc, id string, w who) reply {
	s.t.Helper()
	r, err := s.send(p, "GET", "/docs/"+id, w, "", nil)
	if err != nil {
		s.t.Fatal(err)
	}
	return r
}

func (s *stand) file(p *proc, id string, w who, data string, opts ...opt) reply {
	s.t.Helper()
	r, err := s.upload(p, id, w, data, opts...)
	if err != nil {
		s.t.Fatal(err)
	}
	return r
}

func (s *stand) upload(p *proc, id string, w who, data string, opts ...opt) (reply, error) {
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	f, _ := m.CreateFormFile("file", "a.pdf")
	_, _ = io.WriteString(f, data)
	_ = m.Close()
	return s.send(p, "POST", "/docs/"+id+"/attach", w, m.FormDataContentType(), b.Bytes(), opts...)
}

const pdf = "%PDF-1.4\nстенд"

func (s *stand) sql(q string, args ...any) {
	s.t.Helper()
	if _, err := s.db.Exec(s.t.Context(), q, args...); err != nil {
		s.t.Fatal(q, err)
	}
}

// facts — всё, что команда могла изменить: записи, события, успешные команды, квитанции, файлы в корзине.
type facts struct{ docs, events, done, receipts, files int }

func (s *stand) facts() (f facts) {
	s.t.Helper()
	if err := s.db.QueryRow(s.t.Context(), "SELECT (SELECT count(*) FROM docs), (SELECT count(*) FROM published), (SELECT count(*) FROM journal WHERE outcome = 'ok'), (SELECT count(*) FROM receipts)").
		Scan(&f.docs, &f.events, &f.done, &f.receipts); err != nil {
		s.t.Fatal(err)
	}
	for range s.s3.ListObjects(s.t.Context(), s.bucket, minio.ListObjectsOptions{Recursive: true}) {
		f.files++
	}
	return f
}

func (s *stand) want(what string, got reply, code int, e string) {
	s.t.Helper()
	s.t.Logf("%s: %d %s replayed=%v", what, got.code, got.body, got.replayed)
	if got.code != code || got.Error != e {
		s.t.Errorf("%s: %d %q, ждали %d %q", what, got.code, got.Error, code, e)
	}
}

// same — данные прежние плюс названное.
func (s *stand) changed(what string, was, plus facts) {
	s.t.Helper()
	now, want := s.facts(), facts{was.docs + plus.docs, was.events + plus.events, was.done + plus.done, was.receipts + plus.receipts, was.files + plus.files}
	s.t.Logf("%s: записей %+d, событий %+d, команд %+d, квитанций %+d, файлов %+d", what, now.docs-was.docs, now.events-was.events, now.done-was.done, now.receipts-was.receipts, now.files-was.files)
	if now != want {
		s.t.Errorf("%s: стало %+v, ждали %+v", what, now, want)
	}
}

func (s *stand) until(what, q string, args ...any) {
	s.t.Helper()
	for end := time.Now().Add(15 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		var ok bool
		if err := s.db.QueryRow(s.t.Context(), q, args...).Scan(&ok); err != nil {
			s.t.Fatal(what, err)
		}
		if ok {
			return
		}
		if time.Now().After(end) {
			s.t.Fatal("не дождались: ", what)
		}
	}
}

// 1. Разрешено моделью и политикой: сгенерированный маршрут, ручной обработчик, прямой вызов — один результат.
func TestAllowedEverywhere(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	one := facts{docs: 1, events: 1, done: 1}
	was := s.facts()
	g := s.post(p, "/docs", a1, `{"title":" акт "}`)
	s.want("маршрут", g, 201, "")
	s.changed("маршрут", was, one)
	was = s.facts()
	h := s.post(q, "/import/docs", a1, `{"title":" акт "}`)
	s.want("ручной", h, 201, "")
	s.changed("ручной", was, one)
	was = s.facts()
	out, err := s.svc.Create(t.Context(), domain.Actor{Role: domain.RoleAuthor, ID: "a1"}, domain.CreateInput{Title: " акт "})
	if err != nil {
		t.Fatal(err)
	}
	s.changed("прямой", was, one)
	for _, id := range []string{g.ID, h.ID, out.Created[0].ID} {
		if r := s.get(p, id, a1); r.Title != "акт" || r.Status != "Draft" {
			t.Error(id, r.body)
		}
	}
}

// 2. Модель запрещает, политика разрешает — отказ модели. 2а. То же при запрете владельцем и статусом.
func TestModelWins(t *testing.T) {
	s := newStand(t)
	p := s.run("")
	d := s.post(p, "/docs", a1, `{"title":"акт"}`)
	was := s.facts()
	s.want("роль", s.post(p, "/docs/"+d.ID+"/approve", a1, ""), 403, "ActorNotAllowed")
	s.want("чужой", s.post(p, "/docs/"+d.ID+"/rename", a2, `{"title":"x"}`), 422, "NotYourDoc")
	s.want("чужой файл", s.file(p, d.ID, a2, pdf), 422, "NotYourDoc")
	s.changed("отказы модели", was, facts{})
}

// 3. Функция отключена одной роли; другая роль и другие функции — как были. Ручная загрузка отказывает до записи файла.
func TestDisabledForRole(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	d := s.post(p, "/docs", a1, `{"title":"акт"}`)
	s.sql("INSERT INTO disabled VALUES ('Doc.Create', 'Author'), ('Doc.Attach', 'Author')")
	was := s.facts()
	for name, x := range map[string]*proc{"первый": p, "второй": q} {
		s.want(name+", маршрут", s.post(x, "/docs", a1, `{"title":"акт"}`), 403, "OperationDisabled")
		s.want(name+", ручной", s.post(x, "/import/docs", a1, `{"title":"акт"}`), 403, "OperationDisabled")
		s.want(name+", файл", s.file(x, d.ID, a1, pdf), 403, "OperationDisabled")
	}
	if _, err := s.svc.Create(t.Context(), domain.Actor{Role: domain.RoleAuthor, ID: "a1"}, domain.CreateInput{Title: "акт"}); err == nil {
		t.Error("прямой вызов выполнился")
	} else if code, e := specrt.Status(err); code != 403 || e != "OperationDisabled" {
		t.Error("прямой вызов:", code, e)
	}
	s.changed("запрещённое", was, facts{})
	if r := s.get(q, d.ID, a1); fmt.Sprint(r.Allowed) != "[Rename Erase]" {
		t.Error("allowed автора:", r.Allowed)
	}
	if r := s.get(q, d.ID, b1); fmt.Sprint(r.Allowed) != "[Approve]" {
		t.Error("allowed руководителя:", r.Allowed)
	}
	s.want("вторая роль", s.post(q, "/docs/"+d.ID+"/approve", b1, ""), 200, "")
}

// 4. Источник прав недоступен: команда — 503, чтение работает, allowed пуст; система работает.
func TestSourceDown(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	d, e := s.post(p, "/docs", a1, `{"title":"акт"}`), s.post(p, "/docs", a1, `{"title":"второй"}`)
	s.want("утвердить", s.post(p, "/docs/"+e.ID+"/approve", b1, ""), 200, "")
	s.sql("UPDATE settings SET down = true")
	s.until("событие обработано при недоступном источнике", "SELECT status = 'Registered' FROM docs WHERE id = $1::bigint", e.ID)
	was := s.facts()
	for _, x := range []*proc{p, q} {
		s.want("команда", s.post(x, "/docs/"+d.ID+"/rename", a1, `{"title":"x"}`), 503, "Unavailable")
		s.want("файл", s.file(x, d.ID, a1, pdf), 503, "Unavailable")
		r := s.get(x, d.ID, a1)
		s.want("чтение", r, 200, "")
		if len(r.Allowed) != 0 || !strings.Contains(r.body, `"allowed":[]`) {
			t.Error("allowed не пуст:", r.body)
		}
	}
	s.changed("недоступен", was, facts{})
}

// 5. Права изменились после первого успеха: повтор — по нынешним.
func TestRightsRevokedBeforeRepeat(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	d := s.post(p, "/docs", a1, `{"title":"тайна"}`, key("k5"))
	was := s.facts()
	s.sql("INSERT INTO disabled VALUES ('Doc.Create', 'Author')")
	r := s.post(q, "/docs", a1, `{"title":"тайна"}`, key("k5"))
	s.want("функция отключена", r, 403, "OperationDisabled")
	if strings.Contains(r.body, "тайна") {
		t.Error("данные выданы:", r.body)
	}
	s.sql("DELETE FROM disabled")
	s.sql("UPDATE docs SET owner_id = 'a2' WHERE id = $1::bigint", d.ID) // документ передали другому
	for name, path := range map[string]string{"маршрут": "/docs", "ручной": "/import/docs"} {
		r = s.post(q, path, a1, `{"title":"тайна"}`, key("k5"))
		s.want("запись больше не видна, "+name, r, 404, "NotFound")
		if !r.replayed || strings.Contains(r.body, "тайна") {
			t.Error(name, r.replayed, r.body)
		}
	}
	s.changed("повторы", was, facts{})
}

// 6. Три одинаковых запроса на два процесса одновременно.
func TestThreeAtOnce(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	for round := range 10 {
		was, k := s.facts(), key(fmt.Sprint("k6-", round))
		var wg sync.WaitGroup
		out := make([]reply, 3)
		for i, x := range []*proc{p, q, p} {
			wg.Go(func() {
				out[i], _ = s.send(x, "POST", "/docs", a1, "application/json", []byte(`{"title":"акт"}`), k)
			})
		}
		wg.Wait()
		replays := 0
		for _, r := range out {
			if r.code != 201 || r.ID == "" || r.ID != out[0].ID {
				t.Error(r.code, r.body)
			}
			if r.replayed {
				replays++
			}
		}
		if replays != 2 {
			t.Error("повторов", replays)
		}
		s.changed("три запроса", was, facts{docs: 1, events: 1, done: 1})
	}
}

// 7. Тот же ключ, другие данные или If-Match: обычная команда — 422, файл — 409.
func TestKeyReused(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	d := s.post(p, "/docs", a1, `{"title":"акт"}`)
	v := s.get(p, d.ID, a1).etag
	s.want("правка", s.post(p, "/docs/"+d.ID+"/rename", a1, `{"title":"два"}`, key("k7"), match(v)), 200, "")
	s.want("файл", s.file(p, d.ID, a1, pdf, key("f7")), 200, "")
	was := s.facts()
	s.want("другие данные", s.post(q, "/docs/"+d.ID+"/rename", a1, `{"title":"три"}`, key("k7"), match(v)), 422, "IdempotencyKeyReused")
	s.want("другой If-Match", s.post(q, "/docs/"+d.ID+"/rename", a1, `{"title":"два"}`, key("k7")), 422, "IdempotencyKeyReused")
	s.want("другой файл", s.file(q, d.ID, a1, pdf+"!", key("f7")), 409, "UploadKeyTaken")
	s.want("файл, другой If-Match", s.file(q, d.ID, a1, pdf, key("f7"), match(v)), 409, "UploadKeyTaken")
	r := s.post(q, "/docs/"+d.ID+"/rename", a1, `{"title":"два"}`, key("k7"), match(v))
	s.want("честный повтор", r, 200, "")
	if f := s.file(q, d.ID, a1, pdf, key("f7")); f.code != 200 || !f.replayed || !r.replayed {
		t.Error("повтор файла:", f.code, f.body, f.replayed, r.replayed)
	}
	s.changed("повторы", was, facts{})
}

// 8. Один ключ у разных участников.
func TestKeysArePersonal(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	a := s.post(p, "/docs", a1, `{"title":"акт"}`, key("k8"))
	b := s.post(q, "/docs", a2, `{"title":"акт"}`, key("k8"))
	s.want("второй участник", b, 201, "")
	if b.replayed || a.ID == b.ID {
		t.Error("чужой результат:", a.ID, b.body)
	}
	s.changed("два участника", facts{}, facts{docs: 2, events: 2, done: 2})
}

// 9. Процесс остановлен до фиксации: очередь событий заперта, команда ждёт её внутри транзакции.
func TestKilledBeforeCommit(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	d := s.post(q, "/docs", a1, `{"title":"акт"}`)
	for name, c := range map[string]struct {
		path, body string
		w          who
		code       int
		plus       facts
	}{"создание": {"/docs", `{"title":"новый"}`, a1, 201, facts{docs: 1, events: 1, done: 1}}, "утверждение": {"/docs/" + d.ID + "/approve", "", b1, 200, facts{events: 1, done: 1}}} {
		was, k := s.facts(), key("k9-"+c.path[len(c.path)-4:])
		tx, err := s.db.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(t.Context(), "LOCK TABLE outbox IN EXCLUSIVE MODE"); err != nil {
			t.Fatal(err)
		}
		gone := make(chan error, 1)
		go func() { _, err := s.send(p, "POST", c.path, c.w, "application/json", []byte(c.body), k); gone <- err }()
		s.until("команда внутри транзакции", "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'outbox'::regclass AND NOT granted AND mode = 'RowExclusiveLock')")
		p.kill()
		if err := <-gone; err == nil {
			t.Fatal(name, "процесс ответил")
		}
		if err := tx.Rollback(t.Context()); err != nil {
			t.Fatal(err)
		}
		s.until("соединения погибшего закрыты", "SELECT NOT EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'outbox'::regclass AND NOT granted)")
		s.changed(name+": после гибели", was, facts{})
		r := s.post(q, c.path, c.w, c.body, k)
		s.want(name+": повтор", r, c.code, "")
		if r.replayed {
			t.Error(name, "повтор назван выполненным ранее")
		}
		if name == "утверждение" {
			s.until("событие обработано", "SELECT status = 'Registered' FROM docs WHERE id = $1::bigint", d.ID)
			c.plus.done++ // регистрация системой
		}
		s.changed(name+": после повтора", was, c.plus)
		p = s.run("")
	}
}

// 10. Процесс остановлен после фиксации, до ответа. 11. Документ с тех пор изменился: ответ — нынешняя запись.
func TestKilledAfterCommit(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	gone := make(chan error, 1)
	go func() {
		_, err := s.send(p, "POST", "/docs", a1, "application/json", []byte(`{"title":"акт"}`), key("k10"), hold)
		gone <- err
	}()
	s.until("команда выполнена", "SELECT EXISTS (SELECT 1 FROM journal WHERE outcome = 'ok')")
	p.kill()
	if err := <-gone; err == nil {
		t.Fatal("процесс ответил")
	}
	r := s.post(q, "/docs", a1, `{"title":"акт"}`, key("k10"))
	s.want("повтор", r, 201, "")
	if !r.replayed || r.Status != "Draft" {
		t.Error(r.replayed, r.body)
	}
	s.changed("гибель и повтор", facts{}, facts{docs: 1, events: 1, done: 1})
	s.want("утвердил другой", s.post(q, "/docs/"+r.ID+"/approve", b1, ""), 200, "")
	s.until("зарегистрирован", "SELECT status = 'Registered' FROM docs WHERE id = $1::bigint", r.ID)
	was := s.facts()
	r = s.post(q, "/docs", a1, `{"title":"акт"}`, key("k10"))
	s.want("повтор после правки", r, 201, "")
	if !r.replayed || r.Status != "Registered" {
		t.Error("ждали нынешнюю запись:", r.replayed, r.body)
	}
	s.changed("повтор после правки", was, facts{})
}

// 12. id заняла другая запись: старые запросы и версия её не меняют.
func TestNewGeneration(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	d := s.post(p, "/docs", a1, `{"title":"старый"}`, key("k12"))
	v := s.get(p, d.ID, a1).etag
	s.want("правка", s.post(p, "/docs/"+d.ID+"/rename", a1, `{"title":"старый 2"}`, key("r12"), match(v)), 200, "")
	s.want("файл", s.file(p, d.ID, a1, pdf, key("f12")), 200, "")
	last := s.get(p, d.ID, a1).etag
	s.want("стёрт", s.post(p, "/docs/"+d.ID+"/erase", a1, "", key("e12")), 204, "")
	insert := func(owner string) {
		s.sql("DELETE FROM docs WHERE id = $1::bigint", d.ID)
		s.sql("INSERT INTO docs (id, status, title, owner_id) OVERRIDING SYSTEM VALUE VALUES ($1::bigint, 'Draft', 'новый', $2)", d.ID, owner)
	}
	for _, c := range []struct {
		owner string
		code  int
		e     string
	}{{"a2", 404, "NotFound"}, {"a1", 0, ""}} {
		insert(c.owner)
		fresh, was := s.get(q, d.ID, b1), s.facts()
		for name, r := range map[string]reply{
			"создание": s.post(q, "/docs", a1, `{"title":"старый"}`, key("k12")),
			"правка":   s.post(q, "/docs/"+d.ID+"/rename", a1, `{"title":"старый 2"}`, key("r12"), match(v)),
			"файл":     s.file(q, d.ID, a1, pdf, key("f12")),
		} {
			t.Logf("новый владелец %s, повтор «%s»: %d %s replayed=%v", c.owner, name, r.code, r.body, r.replayed)
			if c.code != 0 && (r.code != c.code || strings.Contains(r.body, "новый")) {
				t.Errorf("%s: чужая запись: %d %s", name, r.code, r.body)
			}
			if strings.Contains(r.body, "старый") {
				t.Errorf("%s: выданы данные стёртой записи: %s", name, r.body)
			}
		}
		if c.owner == "a1" {
			s.want("новый запрос со старой версией", s.post(q, "/docs/"+d.ID+"/rename", a1, `{"title":"x"}`, match(last)), 412, "PreconditionFailed")
			s.want("стереть со старой версией", s.post(q, "/docs/"+d.ID+"/erase", a1, "", match(last)), 412, "PreconditionFailed")
		}
		if now := s.get(q, d.ID, b1); now.etag != fresh.etag || now.Title != "новый" {
			t.Error("новая запись изменена:", now.body)
		}
		s.changed("старые запросы", was, facts{})
	}
}

// Прежние квитанции: до переключения, после него и при возврате прежней сборки.
func TestReceiptsSwitch(t *testing.T) {
	s := newStand(t)
	old := s.run("own")
	first := s.post(old, "/docs", a1, `{"title":"акт"}`, key("r1"))
	s.want("прежний учёт", first, 201, "")
	s.want("утвердил другой", s.post(old, "/docs/"+first.ID+"/approve", b1, ""), 200, "")
	s.until("зарегистрирован", "SELECT status = 'Registered' FROM docs WHERE id = $1::bigint", first.ID)
	copyOf := s.post(old, "/docs", a1, `{"title":"акт"}`, key("r1"))
	if copyOf.Status != "Draft" || !copyOf.replayed {
		t.Error("прежний учёт обещает копию первого ответа:", copyOf.body)
	}
	// погиб между командой и квитанцией
	lost := s.post(old, "/docs", a1, `{"title":"без квитанции"}`, key("r2"))
	s.sql("DELETE FROM receipts WHERE position($1 in convert_from(body, 'UTF8')) > 0", "без квитанции")
	old.kill()

	sw := s.run("switched")
	was := s.facts()
	r := s.post(sw, "/docs", a1, `{"title":"акт"}`, key("r1"))
	s.want("старый ключ", r, 201, "")
	if !r.replayed || r.ID != first.ID || r.Status != "Registered" {
		t.Error("старый ключ после переключения:", r.replayed, r.body)
	}
	s.want("старый ключ, другие данные", s.post(sw, "/docs", a1, `{"title":"другой"}`, key("r1")), 409, "ReceiptMismatch")
	s.want("результат не известен", s.post(sw, "/docs", a1, `{"title":"без квитанции"}`, key("r2")), 409, "RepeatUnclear")
	s.sql("INSERT INTO disabled VALUES ('Doc.Create', '')")
	s.want("старый ключ, право отняли", s.post(sw, "/docs", a1, `{"title":"акт"}`, key("r1")), 403, "OperationDisabled")
	s.changed("старые ключи", was, facts{})
	s.sql("DELETE FROM disabled")
	n := s.post(sw, "/docs", a1, `{"title":"новый"}`, key("r3"))
	s.want("новый ключ", n, 201, "")
	sw.kill()

	// возврат прежней сборки
	s.sql("INSERT INTO disabled VALUES ('Doc.Approve', '')")
	back := s.run("own")
	was = s.facts()
	s.want("запрет сохранился", s.post(back, "/docs/"+lost.ID+"/approve", b1, ""), 403, "OperationDisabled")
	r = s.post(back, "/docs", a1, `{"title":"акт"}`, key("r1"))
	if r.ID != first.ID || !r.replayed {
		t.Error("старый ключ после возврата:", r.body)
	}
	s.changed("возврат, старые ключи", was, facts{})
	r = s.post(back, "/docs", a1, `{"title":"новый"}`, key("r3"))
	t.Logf("возврат, ключ нового механизма: %d %s replayed=%v", r.code, r.body, r.replayed)
	if r.ID != n.ID || !r.replayed {
		t.Error("ключ, выданный после переключения, прежняя сборка выполнила второй раз")
	}
	s.changed("возврат", was, facts{})

	// граница: новая сборка погибла между командой и прежней квитанцией — прежняя о команде не узнает
	back.kill()
	s.sql("UPDATE settings SET version = version + 1")
	sw = s.run("switched")
	g := s.post(sw, "/docs", a1, `{"title":"граница"}`, key("r4"))
	s.sql("DELETE FROM receipts WHERE position($1 in convert_from(body, 'UTF8')) > 0", "граница")
	sw.kill()
	r = s.post(s.run("own"), "/docs", a1, `{"title":"граница"}`, key("r4"))
	t.Logf("ИЗВЕСТНАЯ ГРАНИЦА: %d, прежняя запись %s, теперь %s", r.code, g.ID, r.ID)
	if r.ID == g.ID {
		t.Error("граница закрыта — поправьте отчёт")
	}
}

// Право отозвали посреди команды: действует решение на её начало, следующая команда — уже отказ. Оба процесса видят перемену сразу.
func TestRevokedDuringCommand(t *testing.T) {
	s := newStand(t)
	p, q := s.run(""), s.run("")
	tx, err := s.db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(t.Context(), "LOCK TABLE outbox IN EXCLUSIVE MODE"); err != nil {
		t.Fatal(err)
	}
	got := make(chan reply, 1)
	go func() {
		r, _ := s.send(p, "POST", "/docs", a1, "application/json", []byte(`{"title":"акт"}`))
		got <- r
	}()
	s.until("команда внутри транзакции", "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'outbox'::regclass AND NOT granted AND mode = 'RowExclusiveLock')")
	s.sql("INSERT INTO disabled VALUES ('Doc.Create', '')")
	if err := tx.Rollback(t.Context()); err != nil {
		t.Fatal(err)
	}
	s.want("начатая команда", <-got, 201, "")
	s.want("следующая, первый процесс", s.post(p, "/docs", a1, `{"title":"акт"}`), 403, "OperationDisabled")
	s.want("следующая, второй процесс", s.post(q, "/docs", a1, `{"title":"акт"}`), 403, "OperationDisabled")
	s.changed("всего", facts{}, facts{docs: 1, events: 1, done: 1})
}

// Служебные реквизиты ставит сервер: прислать автора, статус или файл в теле нельзя.
func TestServerFields(t *testing.T) {
	s := newStand(t)
	p := s.run("")
	for _, body := range []string{`{"title":"акт","ownerId":"a2"}`, `{"title":"акт","status":"Approved"}`, `{"title":"акт","scan":{"fileId":"x"}}`} {
		for _, path := range []string{"/docs", "/import/docs"} {
			r := s.post(p, path, a1, body)
			t.Logf("%s %s: %d %s", path, body, r.code, r.body)
			if r.code < 300 {
				if x := s.get(p, r.ID, a1); x.Status != "Draft" || strings.Contains(x.body, `"fileId":"x"`) {
					t.Error("принято чужое значение:", x.body)
				}
			}
		}
	}
}

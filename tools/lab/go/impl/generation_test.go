package impl_test

// Файл касается той записи, которая была в начале запроса (specrt.Generation): пока он шёл или ждал проверки, документ A стёрли и под тем же
// id создали B. Где остановить запрос, решает барьер, а не время.

import (
	"context"
	"errors"
	"io"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/filert"
	"specdev/specscript/s3rt"
	"specdev/specscript/specrt"
)

// gate останавливает запрос в одной точке, пока тест меняет запись.
type gate struct {
	mu       sync.Mutex
	at       string
	in, open chan struct{}
	broken   error // следующая запись в хранилище не удастся
}

func (g *gate) set(at string) {
	g.mu.Lock()
	g.at, g.in, g.open = at, make(chan struct{}), make(chan struct{})
	g.mu.Unlock()
}

func (g *gate) pass(at string) {
	g.mu.Lock()
	hit, in, open := g.at == at, g.in, g.open
	if hit {
		g.at = ""
	}
	g.mu.Unlock()
	if hit {
		close(in)
		<-open
	}
}

type gated struct {
	filert.Store
	*gate
}

func (s gated) Put(ctx context.Context, key string, r io.Reader, c filert.Content) (filert.Object, error) {
	s.pass("до записи в хранилище")
	s.mu.Lock()
	err := s.broken
	s.broken = nil
	s.mu.Unlock()
	if err != nil {
		return filert.Object{}, err
	}
	o, err := s.Store.Put(ctx, key, r, c)
	s.pass("после записи в хранилище")
	return o, err
}

func gatedPapers(t *testing.T, g *gate, documents, previews filert.Store, keep time.Duration) *papers {
	p := &papers{t: t}
	p.service = start(t, config(t, nil), app.Options{
		Resources: app.Resources{Documents: gated{documents, g}, Previews: gated{previews, g}},
		Files: func(up *filert.Uploads) {
			up.Spaces["documents"].Keep = keep
			up.Spaces["previews"].Scan = func(context.Context, filert.Upload, io.Reader) (filert.Verdict, error) { return filert.Later(), nil }
			p.up = up
		},
		FileCheck: func(context.Context, string, io.ReadSeeker) error { g.pass("файл принят"); return nil },
	})
	return p
}

// recreate стирает документ и создаёт под его id другой — мимо модели, как при переносе данных: номер создания выдаёт база.
func (p *papers) recreate(id, owner string) {
	p.t.Helper()
	p.erase(id)
	if _, err := p.up.DB.Exec(p.t.Context(), `INSERT INTO paper (id, status, title, author_id, original_file_id, original_file_name, original_content_type, original_size)
OVERRIDING SYSTEM VALUE VALUES ($1::bigint, 'Draft', 'новый', $2, 'x', 'x', 'x', 1)`, id, owner); err != nil {
		p.t.Error(err)
	}
}

func (p *papers) erase(id string) {
	p.t.Helper()
	r := &papers{service: p.service, t: p.t, up: p.up}
	if b := r.json("/papers/"+id+"/erase", "", "", ""); b.code != 204 {
		p.t.Error("стереть:", b.code, b.body)
	}
}

// settled — у загрузок ничего не осталось недоделанным: файл отказанного запроса убран.
func (p *papers) settled() {
	p.t.Helper()
	for {
		more, err := p.up.CheckNext(p.t.Context())
		if err != nil {
			p.t.Fatal(err)
		}
		if !more {
			break
		}
	}
	if _, err := p.up.DB.Exec(p.t.Context(), "UPDATE file_uploads SET expires_at = now() - interval '1 day' WHERE ref = ''"); err != nil {
		p.t.Fatal(err)
	}
	p.sweep()
	p.count("недоделанные загрузки", "SELECT count(*) FROM file_uploads WHERE ref = '' AND state <> 'removed'", 0)
	p.count("проверки без ответа", "SELECT count(*) FROM file_checks WHERE state IN ('waiting', 'passed')", 0)
}

func TestFileKeepsRecord(t *testing.T) {
	stores := map[string]func(t *testing.T) (filert.Store, filert.Store, time.Duration){
		"память": func(*testing.T) (filert.Store, filert.Store, time.Duration) {
			return &filert.Mem{}, &filert.Mem{}, time.Hour
		},
		"MinIO": bucketPair,
	}
	const png, pdf = "\x89PNG\r\n\x1a\nкартинка", contract + " замена"
	for where, open := range stores {
		t.Run(where, func(t *testing.T) {
			g := &gate{}
			docs, pics, keep := open(t)
			p := gatedPapers(t, g, docs, pics, keep)
			defer func() { _ = p.stop() }()
			for _, at := range []string{"файл принят", "до записи в хранилище", "после записи в хранилище"} {
				for _, cmd := range []struct{ name, data, file string }{{"replace-original", pdf, "2.pdf"}, {"set-preview", png, "1.png"}} {
					for _, what := range []string{"стёрт", "другой владелец", "тот же владелец", "изменён"} {
						for _, match := range []bool{false, true} {
							name := cmd.name + ", " + at + ", " + what + map[bool]string{true: ", If-Match"}[match]
							p.t = t
							a := p.send("/papers", "7", "", `{"title":"старый"}`, "1.pdf", contract)
							if a.code != 201 {
								t.Fatal(name, a.code, a.body)
							}
							req := &papers{service: p.service, t: t, up: p.up}
							if match {
								req.match = a.Get("ETag")
							}
							send := func() reply { return req.send("/papers/"+a.ID+"/"+cmd.name, "7", "k-"+a.ID, "", cmd.file, cmd.data) }
							g.set(at)
							got := make(chan reply, 1)
							go func() { got <- send() }()
							select {
							case <-g.in:
							case b := <-got:
								t.Fatal(name, "до барьера не дошло:", b.code, b.body)
							}
							switch what {
							case "стёрт":
								p.erase(a.ID)
							case "другой владелец":
								p.recreate(a.ID, "8")
							case "тот же владелец":
								p.recreate(a.ID, "7")
							case "изменён":
								if _, err := p.up.DB.Exec(t.Context(), "UPDATE paper SET title = 'исправлен', row_version = row_version + 1 WHERE id = $1::bigint", a.ID); err != nil {
									t.Fatal(err)
								}
							}
							const state = "SELECT coalesce((SELECT row_version::text || title || original_file_id || coalesce(preview_file_id, '-') FROM paper WHERE id = $1::bigint), '')" +
								" || (SELECT count(*) FROM outbox) || '/' || (SELECT count(*) FROM journal WHERE outcome = 'ok')"
							read := func() (s string) {
								if err := p.up.DB.QueryRow(t.Context(), state, a.ID).Scan(&s); err != nil {
									t.Fatal(err)
								}
								return s
							}
							was := read()
							close(g.open)
							b := <-got
							if what == "изменён" && !match { // запись та же: команду решает нынешнее состояние
								if b.code != map[string]int{"replace-original": 200, "set-preview": 202}[cmd.name] {
									t.Error(name, b.code, b.body)
								}
								if b.code == 202 {
									if err := p.up.Decide(t.Context(), b.ID, p.version(b.ID), filert.Clean()); err != nil {
										t.Error(name, err)
									}
									if x := p.outcome(b.ID); x.State != filert.Applied {
										t.Error(name, x.body)
									}
								}
								continue
							}
							want, code := 404, "NotFound"
							if match && what != "стёрт" {
								want, code = 412, "PreconditionFailed"
							}
							// запись та же, а версия в If-Match устарела, пока файл шёл: команда ждёт проверки, откажет исполнение
							if b.code == 202 && what == "изменён" {
								if err := p.up.Decide(t.Context(), b.ID, p.version(b.ID), filert.Clean()); err != nil {
									t.Error(name, err)
								}
								if x := p.outcome(b.ID); x.State != filert.Refused || x.Note != code {
									t.Error(name, x.body)
								}
							} else {
								if b.code != want || b.Error != code {
									t.Error(name, b.code, b.body)
								}
								if b := send(); b.code != want || b.Error != code { // повтор той же попытки новой записи не касается
									t.Error(name, "повтор:", b.code, b.body)
								}
							}
							if now := read(); now != was {
								t.Errorf("%s: было %q, стало %q", name, was, now)
							}
						}
					}
				}
			}
			p.settled()
		})
	}
}

func (p *papers) version(id string) string {
	p.t.Helper()
	u, err := p.up.Get(p.t.Context(), id)
	if err != nil {
		p.t.Fatal(err)
	}
	return u.Version
}

// bucketPair — корзины MinIO: для документов — с защитой от удаления (этого требует профиль), на минуту.
func bucketPair(t *testing.T) (filert.Store, filert.Store, time.Duration) {
	at := strings.Fields(os.Getenv("SPEC_S3"))
	if len(at) != 3 {
		t.Skip("нет SPEC_S3 (scripts/minio.sh)")
	}
	cl, err := minio.New(at[0], &minio.Options{Creds: credentials.NewStaticV4(at[1], at[2], "")})
	if err != nil {
		t.Fatal(err)
	}
	var out [2]filert.Store
	for i, kind := range []string{"docs", "pics"} {
		b := "lab-gen-" + kind + "-" + strconv.FormatInt(time.Now().UnixNano(), 36)
		if err := cl.MakeBucket(t.Context(), b, minio.MakeBucketOptions{ObjectLocking: kind == "docs"}); err != nil {
			t.Fatal(err)
		}
		if kind == "pics" {
			if err := cl.EnableVersioning(t.Context(), b); err != nil {
				t.Fatal(err)
			}
		}
		t.Cleanup(func() {
			ctx := context.Background()
			for o := range cl.ListObjects(ctx, b, minio.ListObjectsOptions{Recursive: true, WithVersions: true}) {
				_ = cl.RemoveObject(ctx, b, o.Key, minio.RemoveObjectOptions{VersionID: o.VersionID, GovernanceBypass: true})
			}
			_ = cl.RemoveBucket(ctx, b)
		})
		if out[i], err = s3rt.New(s3rt.Config{Endpoint: at[0], Bucket: b, AccessKey: at[1], SecretKey: at[2], PathStyle: true, Insecure: true}); err != nil {
			t.Fatal(err)
		}
	}
	return out[0], out[1], time.Minute
}

// Первая попытка оборвалась, не записав файл; пока её не повторили, документ стёрли и создали заново. Повтор — о прежнем документе.
func TestRetryKeepsRecord(t *testing.T) {
	g := &gate{}
	p := gatedPapers(t, g, &filert.Mem{}, &filert.Mem{}, time.Hour)
	defer func() { _ = p.stop() }()
	for _, cmd := range []struct{ name, file, data string }{{"replace-original", "2.pdf", contract + " 2"}, {"set-preview", "1.png", "\x89PNG\r\n\x1a\nкартинка"}} {
		a := p.send("/papers", "7", "", `{"title":"старый"}`, "1.pdf", contract)
		send := func(key string) reply { return p.send("/papers/"+a.ID+"/"+cmd.name, "7", key, "", cmd.file, cmd.data) }
		key := "r-" + a.ID
		g.mu.Lock()
		g.broken = errors.New("хранилище оборвало запись")
		g.mu.Unlock()
		if b := send(key); b.code != 500 {
			t.Fatal(b.code, b.body)
		}
		p.recreate(a.ID, "7")
		for range 2 {
			if b := send(key); b.code != 404 || b.Error != "NotFound" {
				t.Error(cmd.name, b.code, b.body)
			}
		}
		if b := send("n-" + a.ID); b.code != 200 && b.code != 202 {
			t.Error("новый запрос — о нынешнем документе:", cmd.name, b.code, b.body)
		}
	}
}

// Проверка кончилась одновременно с удалением: либо файл успел в A, либо отказ; B его не получает, и никто никого не ждёт.
func TestApplyWhileErased(t *testing.T) {
	g := &gate{}
	p := gatedPapers(t, g, &filert.Mem{}, &filert.Mem{}, time.Hour)
	defer func() { _ = p.stop() }()
	for i := range 40 {
		a := p.send("/papers", "7", "", `{"title":"старый"}`, "1.pdf", contract)
		b := p.send("/papers/"+a.ID+"/set-preview", "7", "k"+strconv.Itoa(i), "", "1.png", "\x89PNG\r\n\x1a\nкартинка")
		if b.code != 202 {
			t.Fatal(b.code, b.body)
		}
		if err := p.up.Decide(t.Context(), b.ID, p.version(b.ID), filert.Clean()); err != nil {
			t.Fatal(err)
		}
		var wg sync.WaitGroup
		wg.Go(func() {
			if _, err := p.up.CheckNext(t.Context()); err != nil {
				t.Error(err)
			}
		})
		wg.Go(func() { p.recreate(a.ID, "8") })
		wg.Wait()
		if x := p.outcome(b.ID); x.State != filert.Applied && (x.State != filert.Refused || x.Note != "NotFound") {
			t.Error(x.body)
		}
	}
	p.count("файл у новой записи", "SELECT count(*) FROM paper WHERE preview_file_id IS NOT NULL", 0)
}

// Номера создания: часы ни при чём, строка мимо модели получает свой, а версии прежних выпусков не спутать с новыми.
func TestGenerations(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	repeated := func(st domain.UnitOfWork) (out []int64) {
		for range 3 {
			if err := st.Do(t.Context(), func(s domain.Store) error {
				x := &domain.Tag{ID: "blue", Status: domain.TagStatusActive, Title: "в памяти", Words: []string{}}
				if err := s.Tags().Create(t.Context(), x); err != nil {
					return err
				}
				out = append(out, x.Version)
				return s.Tags().Delete(t.Context(), x)
			}); err != nil {
				t.Fatal(err)
			}
		}
		return out
	}
	if v := repeated(domain.NewMemStore()); specrt.Generation(v[0]) == 0 || v[0] >= v[1] || v[1] >= v[2] {
		t.Error("в памяти:", v)
	}
	const body = `{"code":"red","title":"метка","words":["а"],"color":"#f00"}`
	seen := map[string]bool{}
	for i := range 20 { // подряд, в пределах микросекунд
		a := p.json("/tags", "c"+strconv.Itoa(i), "", body)
		if a.code != 201 || seen[a.Get("ETag")] {
			t.Fatal(a.code, a.body, a.Get("ETag"))
		}
		for was := range seen {
			if b := p.json("/tags/red/erase", "", was, ""); b.code != 412 {
				t.Fatal("версия стёртой записи подошла:", was, b.code, b.body)
			}
		}
		seen[a.Get("ETag")] = true
		if b := p.json("/tags/red/erase", "e"+strconv.Itoa(i), a.Get("ETag"), ""); b.code != 204 {
			t.Fatal("своя версия:", b.code, b.body)
		}
	}
	p.count("слов без метки", "SELECT count(*) FROM tag_words", 0)
	// записи прежнего выпуска: версия — счётчик от нуля или время в микросекундах
	for _, was := range []int64{0, 7, time.Now().UnixMicro()} {
		if specrt.Generation(was) != 0 {
			t.Error("прежняя версия принята за номер создания:", was)
		}
	}
	a := p.send("/papers", "7", "", `{"title":"старый"}`, "1.pdf", contract)
	if _, err := p.up.DB.Exec(t.Context(), "UPDATE paper SET row_version = 3 WHERE id = $1::bigint", a.ID); err != nil {
		t.Fatal(err)
	}
	if b := p.send("/papers/"+a.ID+"/replace-original", "7", "", "", "2.pdf", contract+" 2"); b.code != 200 || b.Get("ETag") != `"4"` {
		t.Error("запись прежнего выпуска правится как раньше:", b.code, b.body, b.Get("ETag"))
	}
}

// Команду запретили, пока файл ждал проверки: отказ, запись прежняя, а повтор полей не раскрывает.
func TestPolicyWhileChecked(t *testing.T) {
	rules := &setting{}
	p := newPapers(t, rules.ask)
	defer func() { _ = p.stop() }()
	a := p.send("/papers", "7", "", `{"title":"тайный"}`, "1.pdf", contract)
	path, png := "/papers/"+a.ID+"/set-preview", "\x89PNG\r\n\x1a\nпозже"
	b := p.send(path, "7", "k1", "", "1.png", png)
	if b.code != 202 {
		t.Fatal(b.code, b.body)
	}
	rules.set(nil, "Paper.SetPreview")
	if err := p.up.Decide(t.Context(), b.ID, p.version(b.ID), filert.Clean()); err != nil {
		t.Fatal(err)
	}
	if x := p.outcome(b.ID); x.State != filert.Refused || x.Note != "OperationDisabled" {
		t.Error(x.body)
	}
	if x := p.send(path, "7", "k1", "", "1.png", png); strings.Contains(x.body, "тайный") {
		t.Error("повтор раскрыл запись:", x.code, x.body)
	}
	p.count("картинки нет", "SELECT count(*) FROM paper WHERE preview_file_id IS NOT NULL", 0)
}

// Поздний итог (внешний вызов, событие, таймер) — команда с номером создания: в запись, занявшую id, он не попадёт. В памяти и в Postgres одинаково.
func TestLateResult(t *testing.T) {
	stores := map[string]domain.UnitOfWork{"память": domain.NewMemStore()}
	if url := os.Getenv("SPEC_PG_URL"); url != "" {
		stores["Postgres"] = pg.ForTest(t, url).Store
	}
	for name, uow := range stores {
		svc := domain.NewService(uow, specrt.UUIDs{}, impl.Effects())
		svc.SetPolicy(specrt.AllowAll)
		add := func() *domain.Tag {
			t.Helper()
			if _, err := svc.AddTag(t.Context(), domain.ActorClerk, domain.AddTagInput{Code: "late", Title: "метка", Words: []string{"а"}, Color: "#f00"}); err != nil {
				t.Fatal(name, err)
			}
			x, err := svc.GetTag(t.Context(), "late")
			if err != nil {
				t.Fatal(name, err)
			}
			return x
		}
		was := specrt.Generation(add().Version)
		if _, err := svc.EraseTag(t.Context(), domain.ActorClerk, "late", domain.EraseTagInput{}, specrt.IfGeneration(was)); err != nil {
			t.Fatal(name, "своя запись:", err)
		}
		add()
		if _, err := svc.EraseTag(t.Context(), domain.ActorClerk, "late", domain.EraseTagInput{}, specrt.IfGeneration(was)); !errors.Is(err, specrt.ErrNotFound) {
			t.Error(name, "запись под тем же id:", err)
		}
		if x, err := svc.GetTag(t.Context(), "late"); err != nil || len(x.Words) != 1 {
			t.Error(name, x, err)
		}
	}
}

// Метка стирается вместе с заметками, а на неё ссылается другая метка: отказ в конце команды возвращает и заметки, и события.
func TestEraseTogetherOrNotAtAll(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	for _, b := range []string{`{"code":"red","title":"а","words":["x"],"color":"#f00"}`, `{"code":"sub","title":"б","words":[],"color":"#f00","parentId":"red"}`} {
		if a := p.json("/tags", "", "", b); a.code != 201 {
			t.Fatal(a.code, a.body)
		}
	}
	for range 2 {
		if a := p.json("/notes", "", "", `{"text":"т","tagId":"red","alsoIds":[]}`); a.code != 201 {
			t.Fatal(a.code, a.body)
		}
	}
	const facts = "SELECT (SELECT count(*) FROM note) * 100 + (SELECT count(*) FROM tag) * 10 + (SELECT count(*) FROM tag_words) + 1000 * (SELECT count(*) FROM outbox)"
	if a := p.json("/tags/red/erase-tag-with-notes", "", "", ""); a.code != 422 || a.Error != "TagInUse" {
		t.Error(a.code, a.body)
	}
	p.count("всё на месте", facts, 221)
}

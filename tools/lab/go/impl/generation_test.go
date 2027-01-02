package impl_test

// Файл касается той записи, которая была в начале запроса (RecordGeneration): пока он шёл или ждал проверки, документ A стёрли и под тем же
// id создали B. Где остановить запрос, решает барьер, а не время.

import (
	"context"
	"errors"
	"io"
	"os"
	"slices"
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
	at := buckets(t)
	return connect(t, at[0]), connect(t, at[1]), time.Minute
}

func connect(t *testing.T, c s3rt.Config) filert.Store {
	t.Helper()
	s, err := s3rt.New(c)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func buckets(t *testing.T) (out [2]s3rt.Config) {
	t.Helper()
	at := strings.Fields(os.Getenv("SPEC_S3"))
	if len(at) != 3 {
		t.Skip("нет SPEC_S3 (scripts/minio.sh)")
	}
	cl, err := minio.New(at[0], &minio.Options{Creds: credentials.NewStaticV4(at[1], at[2], "")})
	if err != nil {
		t.Fatal(err)
	}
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
		out[i] = s3rt.Config{Endpoint: at[0], Bucket: b, AccessKey: at[1], SecretKey: at[2], PathStyle: true, Insecure: true}
	}
	return out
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

// Номер создания: случайный, правками не меняется; версия одной записи другой под тем же id не подходит — сколько бы правок ни было.
func TestGenerations(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	seen := map[int64]bool{}
	for name, uow := range map[string]domain.UnitOfWork{"память": domain.NewMemStore(), "Postgres": pg.New(p.up.DB)} {
		for range 20 {
			if err := uow.Do(t.Context(), func(s domain.Store) error {
				x := &domain.Tag{ID: "blue", Status: domain.TagStatusActive, Title: "синяя", Words: []string{}}
				if err := s.Tags().Create(t.Context(), x); err != nil {
					return err
				}
				was, v := x.RecordGeneration, x.Version
				for _, n := range []int64{was, v} {
					if n < specrt.FirstGeneration || seen[n] {
						t.Error(name, "повтор или малое число:", n)
					}
					seen[n] = true
				}
				x.Title = "голубая"
				if err := s.Tags().Save(t.Context(), x); err != nil {
					return err
				}
				if now, err := s.Tags().Peek(t.Context(), x.ID); err != nil || now.RecordGeneration != was || now.Version != v+1 {
					t.Error(name, "правка:", now, err)
				}
				return s.Tags().Delete(t.Context(), x)
			}); err != nil {
				t.Fatal(name, err)
			}
		}
	}
	const step = 1 << 20 // столько правок в 1.115 переводили версию в диапазон следующей записи
	for i, edits := range []int64{0, 1, step - 1, step, step + 1, 2 * step} {
		n := strconv.Itoa(i)
		a := p.tag("a" + n)
		if _, err := p.up.DB.Exec(t.Context(), "UPDATE tag SET row_version = row_version + $1 WHERE id = 'red'", edits); err != nil {
			t.Fatal(err)
		}
		if g := p.made("red"); g != a.generation {
			t.Error("правки изменили номер создания:", edits)
		}
		was := `"` + strconv.FormatInt(a.version+edits, 10) + `"`
		if b := p.json("/tags/red/erase", "e"+n, was, ""); b.code != 204 {
			t.Fatal("своя версия:", edits, b.code, b.body)
		}
		p.stranger("правок "+strconv.FormatInt(edits, 10), "b"+n, was)
	}
}

// Запись с чужим номером создания — другая запись, даже если версии совпали: хранилище не сохраняет её и не стирает, а в базе всё прежнее.
func TestSaveOtherGeneration(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	for name, uow := range map[string]domain.UnitOfWork{"память": domain.NewMemStore(), "Postgres": pg.New(p.up.DB)} {
		if err := uow.Do(t.Context(), func(s domain.Store) error {
			ctx := t.Context()
			fresh := func() *domain.Tag {
				return &domain.Tag{ID: "blue", Status: domain.TagStatusActive, Title: "синяя", Words: []string{"а", "б"}}
			}
			x := fresh()
			if err := s.Tags().Create(ctx, x); err != nil {
				return err
			}
			for what, change := range map[string]func(y *domain.Tag){
				"номер создания": func(y *domain.Tag) { y.RecordGeneration++ },
				"номера нет":     func(y *domain.Tag) { y.RecordGeneration = 0 },
				"версия":         func(y *domain.Tag) { y.Version++ },
			} {
				for op, do := range map[string]func(context.Context, *domain.Tag) error{"Save": s.Tags().Save, "Delete": s.Tags().Delete} {
					y := *x
					y.Title, y.Words = "чужая", []string{"в"}
					change(&y)
					v := y.Version
					if err := do(ctx, &y); !errors.Is(err, specrt.ErrConflict) || y.Version != v {
						t.Errorf("%s, %s, %s: %v", name, op, what, err)
					}
					now, err := s.Tags().Peek(ctx, "blue")
					if err != nil {
						return err
					}
					if now.Title != x.Title || now.Version != x.Version || now.RecordGeneration != x.RecordGeneration || !slices.Equal(now.Words, x.Words) {
						t.Errorf("%s, %s, %s изменил запись: %+v", name, op, what, now)
					}
				}
			}
			old := *x
			if err := s.Tags().Delete(ctx, x); err != nil {
				return err
			}
			if err := s.Tags().Save(ctx, &old); !errors.Is(err, specrt.ErrConflict) {
				t.Error(name, "стёртая запись:", err)
			}
			next := fresh()
			if err := s.Tags().Create(ctx, next); err != nil {
				return err
			}
			old.Version = next.Version
			if err := s.Tags().Save(ctx, &old); !errors.Is(err, specrt.ErrConflict) {
				t.Error(name, "прежняя запись под версией новой:", err)
			}
			v := next.Version
			next.Title = "голубая"
			if err := s.Tags().Save(ctx, next); err != nil || next.Version != v+1 {
				t.Error(name, "своя запись:", next.Version-v, err)
			}
			return nil
		}); err != nil {
			t.Fatal(name, err)
		}
	}
}

type tagged struct {
	etag                string
	version, generation int64
}

func (p *papers) made(id string) (g int64) {
	p.t.Helper()
	if err := p.up.DB.QueryRow(p.t.Context(), "SELECT record_generation FROM tag WHERE id = $1", id).Scan(&g); err != nil {
		p.t.Fatal(err)
	}
	return g
}

func (p *papers) tag(key string) (x tagged) {
	p.t.Helper()
	a := p.json("/tags", key, "", `{"code":"red","title":"метка","words":["а"],"color":"#f00"}`)
	if a.code != 201 {
		p.t.Fatal(a.code, a.body)
	}
	x.etag, x.generation = a.Get("ETag"), p.made("red")
	x.version, _ = strconv.ParseInt(strings.Trim(x.etag, `"`), 10, 64)
	return x
}

// stranger создаёт под id стёртой записи другую: прежние версии к ней не подходят и ничего не меняют, своя — подходит.
func (p *papers) stranger(what, key string, old ...string) {
	p.t.Helper()
	const facts = "SELECT (SELECT row_version::text || record_generation || title FROM tag WHERE id = 'red') || '/' || (SELECT count(*) FROM tag_words) || '/' || (SELECT count(*) FROM outbox) || '/' || (SELECT count(*) FROM journal WHERE outcome = 'ok')"
	read := func() (s string) {
		p.t.Helper()
		if err := p.up.DB.QueryRow(p.t.Context(), facts).Scan(&s); err != nil {
			p.t.Fatal(err)
		}
		return s
	}
	b := p.tag(key)
	was := read()
	for _, v := range old {
		if r := p.json("/tags/red/erase", "", v, ""); r.code != 412 || r.Error != "PreconditionFailed" {
			p.t.Errorf("%s: версия стёртой записи %s подошла: %d %s", what, v, r.code, r.body)
		}
	}
	if now := read(); now != was {
		p.t.Errorf("%s: отказ изменил запись: было %q, стало %q", what, was, now)
	}
	if r := p.json("/tags/red/erase", "", b.etag, ""); r.code != 204 {
		p.t.Error(what, "своя версия:", r.code, r.body)
	}
}

func migration(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile("../../migrations/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// Схема выпуска 1.115 с её строками — и переход на нынешнюю; затем @delete("hard") сняли и вернули. Прежние версии не подходят ни к чему.
func TestGenerationsMigrated(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	run := func(sql string) {
		t.Helper()
		if _, err := p.up.DB.Exec(t.Context(), sql); err != nil {
			t.Fatal(err)
		}
	}
	off := func() {
		for _, table := range []string{"paper", "note", "tag"} {
			run("ALTER TABLE " + table + " ALTER COLUMN row_version SET DEFAULT 0; ALTER TABLE " + table + " DROP COLUMN record_generation;")
		}
	}
	on := migration(t, "0040_record_generation.sql")
	defer func() { // тесты пакета работают в этой же схеме
		if _, err := p.up.DB.Exec(context.Background(), on); err != nil {
			t.Error(err)
		}
	}()
	insert := func(id, version string) { // строка прежнего выпуска; версия — от базы, если не названа
		t.Helper()
		run("WITH l AS (INSERT INTO tag_look (color, hint) VALUES ('#f00', '') RETURNING id) INSERT INTO tag (id, status, title, look_id, row_version) VALUES ('" + id + "', 'Active', '" + id + "', (SELECT id FROM l), " + version + ")")
	}
	version := func(id string) (v int64) {
		t.Helper()
		if err := p.up.DB.QueryRow(t.Context(), "SELECT row_version FROM tag WHERE id = $1", id).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	etag := func(v int64) string { return `"` + strconv.FormatInt(v, 10) + `"` }

	off()
	run(migration(t, "0039_generations.sql"))
	insert("red", "DEFAULT")
	first := version("red") // её стёрли, а следующая запись после 2^20 правок прежней получила бы ту же версию
	run("DELETE FROM tag WHERE id = 'red'")
	insert("red", "DEFAULT")
	insert("old", "7") // запись выпуска до 1.115
	second := version("red")
	run(on)
	for id, was := range map[string]int64{"red": second, "old": 7} {
		now := version(id)
		if now < specrt.FirstGeneration {
			t.Error(id, "версия прежняя:", now)
		}
		for _, v := range []int64{first, first + 1<<20, was} {
			if b := p.json("/tags/"+id+"/erase", "", etag(v), ""); b.code != 412 {
				t.Error(id, "версия, снятая до перехода:", v, b.code, b.body)
			}
		}
		if b := p.json("/tags/"+id+"/erase", "", etag(now), ""); b.code != 204 {
			t.Error(id, "перечитанная версия:", b.code, b.body)
		}
	}
	a := p.tag("t1")
	if b := p.json("/tags/red/erase", "", a.etag, ""); b.code != 204 {
		t.Fatal(b.code, b.body)
	}
	// миграцию применили ещё раз — повторно; режим сняли, вернули
	run(on)
	p.stranger("миграция повторно", "t2", a.etag, etag(first), etag(second))
	off()
	insert("red", "0")
	run("UPDATE tag SET row_version = row_version + 5; DELETE FROM tag")
	run(on)
	p.stranger("режим сняли и вернули", "t3", a.etag, etag(first), etag(second), etag(0), etag(5))
}

// Загрузка прежнего выпуска: о какой записи запрос, подтвердить нечем — его не выполняют. Новый ключ — новый запрос.
func TestUploadBeforeUpgrade(t *testing.T) {
	g := &gate{}
	p := gatedPapers(t, g, &filert.Mem{}, &filert.Mem{}, time.Hour)
	defer func() { _ = p.stop() }()
	for i, mark := range []string{"", "g2147483649:"} { // до 1.115 номера не было; в 1.115 он был частью версии
		a := p.send("/papers", "7", "", `{"title":"старый"}`, "1.pdf", contract)
		n := strconv.Itoa(i)
		forget := func(key string) {
			t.Helper()
			if tag, err := p.up.DB.Exec(t.Context(), "UPDATE file_uploads SET input = $1 || regexp_replace(input, '^g[0-9]+:', '') WHERE op = $2 AND input ~ '^g[0-9]+:'", mark, key); err != nil || tag.RowsAffected() != 1 {
				t.Fatal(err, tag)
			}
		}
		send := func(key string) reply {
			return p.send("/papers/"+a.ID+"/replace-original", "7", key, "", "2.pdf", contract+" 2")
		}
		g.mu.Lock()
		g.broken = errors.New("хранилище оборвало запись")
		g.mu.Unlock()
		if b := send("u" + n); b.code != 500 {
			t.Fatal(b.code, b.body)
		}
		forget("u" + n)
		for range 2 {
			if b := send("u" + n); b.code != 412 || b.Error != "PreconditionFailed" {
				t.Error(mark, "прервана:", b.code, b.body)
			}
		}
		if b := send("n" + n); b.code != 200 {
			t.Error(mark, "новый запрос:", b.code, b.body)
		}
		b := p.send("/papers/"+a.ID+"/set-preview", "7", "w"+n, "", "1.png", "\x89PNG\r\n\x1a\nкартинка")
		if b.code != 202 {
			t.Fatal(b.code, b.body)
		}
		forget("w" + n)
		if err := p.up.Decide(t.Context(), b.ID, p.version(b.ID), filert.Clean()); err != nil {
			t.Fatal(err)
		}
		if x := p.outcome(b.ID); x.State != filert.Refused || x.Note != "PreconditionFailed" {
			t.Error(mark, "ждала проверки:", x.body)
		}
	}
	p.count("картинок нет", "SELECT count(*) FROM paper WHERE preview_file_id IS NOT NULL", 0)
	p.settled()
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
		was := add().RecordGeneration
		if _, err := svc.EraseTag(t.Context(), domain.ActorClerk, "late", domain.EraseTagInput{}, specrt.IfGeneration(was)); err != nil {
			t.Fatal(name, "своя запись:", err)
		}
		add()
		if _, err := svc.EraseTag(t.Context(), domain.ActorClerk, "late", domain.EraseTagInput{}, specrt.IfGeneration(was)); !errors.Is(err, specrt.ErrNotFound) {
			t.Error(name, "запись под тем же id:", err)
		}
		for _, unknown := range []int64{0, 1<<31 + 7} { // номер не записан или снят прежним выпуском
			if _, err := svc.EraseTag(t.Context(), domain.ActorClerk, "late", domain.EraseTagInput{}, specrt.IfGeneration(unknown)); !errors.Is(err, specrt.ErrPreconditionFailed) {
				t.Error(name, "о какой записи речь, неизвестно:", err)
			}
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

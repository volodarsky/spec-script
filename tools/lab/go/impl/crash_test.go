package impl_test

// Процесс погиб посреди загрузки: повтор с тем же ключом приходит второму экземпляру, а запись за это время стёрли и создали заново.

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/specscript/filert"
	"specdev/specscript/s3rt"
	"specdev/specscript/specrt"
)

// doomed — чем запускается обречённый процесс; сам он — этот же тестовый файл (TestDoomedProcess).
type doomed struct {
	At, Addr, DB string
	Stores       [2]s3rt.Config
}

// dying останавливает процесс, как kill -9: без отката, ответов и отложенных вызовов.
type dying struct {
	filert.Store
	at string
}

func die(here, at string) {
	if here == at {
		p, _ := os.FindProcess(os.Getpid())
		_ = p.Kill()
		select {}
	}
}

func (s dying) Put(ctx context.Context, key string, r io.Reader, c filert.Content) (filert.Object, error) {
	die("до записи в хранилище", s.at)
	o, err := s.Store.Put(ctx, key, r, c)
	die("после записи в хранилище", s.at)
	return o, err
}

// TestDoomedProcess — не проверка, а второй процесс для TestProcessDies.
func TestDoomedProcess(t *testing.T) {
	data := os.Getenv("LAB_DOOMED")
	if data == "" {
		t.Skip("запускает TestProcessDies")
	}
	var d doomed
	if err := json.Unmarshal([]byte(data), &d); err != nil {
		t.Fatal(err)
	}
	env := map[string]string{"LAB_DATABASE_URL": d.DB, "LAB_HTTP_ADDR": d.Addr}
	cfg, err := app.FromEnv(func(k string) string { return env[k] })
	if err != nil {
		t.Fatal(err)
	}
	var stores [2]filert.Store
	for i, c := range d.Stores {
		s, err := s3rt.New(c)
		if err != nil {
			t.Fatal(err)
		}
		stores[i] = dying{s, d.At}
	}
	t.Log(app.Run(t.Context(), slog.New(slog.NewTextHandler(os.Stderr, nil)), cfg, impl.Effects(), app.Options{
		Resources:      app.Resources{Documents: stores[0], Previews: stores[1]},
		Policy:         specrt.AllowAll,
		ActorRoutes:    impl.Routes,
		SetupResources: func(context.Context, *pgxpool.Pool, *domain.Service, app.Resources) error { return nil },
		Files: func(up *filert.Uploads) {
			up.Spaces["documents"].Keep = time.Minute
			up.Spaces["previews"].Scan = func(context.Context, filert.Upload, io.Reader) (filert.Verdict, error) { return filert.Later(), nil }
		},
		FileCheck: func(context.Context, string, io.ReadSeeker) error { die("файл принят", d.At); return nil },
	}))
}

func TestProcessDies(t *testing.T) {
	at := buckets(t)
	docs, pics := connect(t, at[0]), connect(t, at[1])
	p := gatedPapers(t, &gate{}, docs, pics, time.Minute)
	defer func() { _ = p.stop() }()
	const facts = "SELECT coalesce((SELECT row_version::text || title || original_file_id || coalesce(preview_file_id, '-') FROM paper WHERE id = $1::bigint), '')" +
		" || (SELECT count(*) FROM outbox) || '/' || (SELECT count(*) FROM journal WHERE outcome = 'ok')"
	n := 0
	for _, point := range []string{"файл принят", "до записи в хранилище", "после записи в хранилище"} {
		for _, cmd := range []struct{ name, file, data string }{{"replace-original", "2.pdf", contract + " замена"}, {"set-preview", "1.png", "\x89PNG\r\n\x1a\nкартинка"}} {
			for _, what := range []string{"та же запись", "другая запись", "другая запись, If-Match"} {
				n++
				name, key := cmd.name+", "+point+", "+what, "crash-"+strings.Repeat("i", n)
				a := p.send("/papers", "7", "", `{"title":"старый"}`, "1.pdf", contract)
				if a.code != 201 {
					t.Fatal(name, a.code, a.body)
				}
				match := ""
				if strings.HasSuffix(what, "If-Match") {
					match = a.Get("ETag")
				}
				if err := lastWords(t, doomed{At: point, DB: os.Getenv("SPEC_PG_URL"), Stores: at}, "/papers/"+a.ID+"/"+cmd.name, key, match, cmd.file, cmd.data); err == nil {
					t.Fatal(name, "процесс ответил, а должен был погибнуть")
				}
				// зарегистрирована ли попытка: до этого сервис о ней ничего не знает
				known := point != "файл принят"
				p.count(name+": попытка в учёте", "SELECT count(*) FROM file_uploads WHERE op = '"+key+"'", map[bool]int{true: 1}[known])
				if what != "та же запись" {
					p.recreate(a.ID, "7")
				}
				read := func() (s string) {
					if err := p.up.DB.QueryRow(t.Context(), facts, a.ID).Scan(&s); err != nil {
						t.Fatal(err)
					}
					return s
				}
				was := read()
				again := func() reply {
					p.match = match
					defer func() { p.match = "" }()
					return p.send("/papers/"+a.ID+"/"+cmd.name, "7", key, "", cmd.file, cmd.data)
				}
				done := map[string]int{"replace-original": 200, "set-preview": 202}[cmd.name]
				want := done
				switch {
				case match != "":
					want = 412
				case what == "другая запись" && known:
					want = 404
				} // незарегистрированная попытка без If-Match — новый запрос о нынешней записи: отличить его нечем
				for range 2 {
					if b := again(); b.code != want {
						t.Errorf("%s: повтор — %d, ждали %d: %s", name, b.code, want, b.body)
					}
				}
				if now := read(); want != done && now != was {
					t.Errorf("%s: было %q, стало %q", name, was, now)
				}
				if want == 200 {
					p.count(name+": выполнена один раз", "SELECT count(*) FROM journal WHERE command = 'ReplaceOriginal' AND outcome = 'ok' AND aggregate_id = '"+a.ID+"'", 1)
				}
			}
		}
	}
	if _, err := p.up.DB.Exec(t.Context(), "UPDATE file_checks SET state = 'refused' WHERE state = 'waiting'"); err != nil {
		t.Fatal(err)
	}
	p.settled()
}

// lastWords запускает обречённый процесс и шлёт ему запрос: ошибка — соединение оборвалось.
func lastWords(t *testing.T, d doomed, path, key, match, file, data string) error {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	d.Addr = l.Addr().String()
	_ = l.Close()
	env, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	var log bytes.Buffer
	c := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestDoomedProcess$", "-test.timeout=60s")
	c.Env, c.Stdout, c.Stderr = append(os.Environ(), "LAB_DOOMED="+string(env)), &log, &log
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	gone := make(chan struct{})
	go func() { _ = c.Wait(); close(gone) }()
	defer func() {
		_ = c.Process.Kill()
		<-gone
	}()
	for up := false; !up; {
		select {
		case <-gone:
			t.Fatal("второй процесс не запустился: ", log.String())
		case <-time.After(20 * time.Millisecond):
		}
		if n, err := net.Dial("tcp", d.Addr); err == nil {
			_ = n.Close()
			up = true
		}
	}
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	f, _ := m.CreateFormFile("file", file)
	_, _ = io.WriteString(f, data)
	_ = m.Close()
	r, err := http.NewRequestWithContext(t.Context(), http.MethodPost, "http://"+d.Addr+path, &b)
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set(specrt.ActorHeader, "Clerk")
	r.Header.Set(specrt.ActorIDHeader, "7")
	r.Header.Set("Content-Type", m.FormDataContentType())
	r.Header.Set("Idempotency-Key", key)
	if match != "" {
		r.Header.Set("If-Match", match)
	}
	resp, err := http.DefaultClient.Do(r)
	if err != nil {
		return err
	}
	text, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	t.Log(resp.StatusCode, string(text))
	return nil
}

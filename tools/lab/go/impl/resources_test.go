package impl_test

// Внешние хранилища (resources в профиле): запуск и остановка сервиса с обязательным documents и необязательным previews.

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/filert"
	"specdev/specscript/specrt"
)

type service struct {
	url  string
	log  *bytes.Buffer
	stop func() error // отменить и дождаться Run
}

func config(t *testing.T, vars map[string]string) app.Config {
	t.Helper()
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	pg.ForTest(t, url)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	_ = l.Close()
	env := map[string]string{"LAB_DATABASE_URL": url, "LAB_HTTP_ADDR": addr}
	for k, v := range vars {
		env[k] = v
	}
	cfg, err := app.FromEnv(func(k string) string { return env[k] })
	if err != nil {
		t.Fatal(err)
	}
	return cfg
}

// start поднимает сервис с маршрутом на каждое хранилище и ждёт ответа HTTP.
// keep — чего требует профиль: documents — со сроком хранения, previews — с отложенной проверкой; здесь годен любой файл.
func keep(up *filert.Uploads) {
	up.Spaces["documents"].Keep = time.Hour
	up.Spaces["previews"].Scan = func(context.Context, filert.Upload, io.Reader) (filert.Verdict, error) { return filert.Clean(), nil }
}

func start(t *testing.T, cfg app.Config, opt app.Options) service {
	t.Helper()
	var res app.Resources
	opt.SetupResources = func(_ context.Context, _ *pgxpool.Pool, _ *domain.Service, r app.Resources) error {
		res = r
		return nil
	}
	opt.Routes = func(mux *http.ServeMux, _ *domain.Service) {
		show := func(s filert.Store) http.HandlerFunc {
			return func(w http.ResponseWriter, r *http.Request) {
				if _, err := s.Stat(r.Context(), "x", ""); err != nil && !errors.Is(err, filert.ErrNotFound) {
					specrt.WriteError(w, err)
				}
			}
		}
		mux.HandleFunc("GET /documents", show(res.Documents))
		mux.HandleFunc("GET /previews", show(res.Previews))
	}
	if opt.Policy == nil {
		opt.Policy = specrt.AllowAll
	}
	if opt.ActorRoutes == nil {
		opt.ActorRoutes = impl.Routes
	}
	if opt.Files == nil {
		opt.Files = keep
	}
	ctx, cancel := context.WithCancel(t.Context())
	done, log := make(chan error, 1), &bytes.Buffer{}
	go func() { done <- app.Run(ctx, slog.New(slog.NewTextHandler(log, nil)), cfg, impl.Effects(), opt) }()
	s := service{url: "http://" + cfg.HTTPAddr, log: log, stop: func() error { cancel(); return <-done }}
	for range 200 {
		select {
		case err := <-done:
			t.Fatal("сервис не запустился:", err)
		default:
		}
		if r, err := http.Get(s.url + "/documents"); err == nil {
			_ = r.Body.Close()
			return s
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatal("нет ответа HTTP")
	return s
}

func (s service) get(t *testing.T, path string) (int, string) {
	t.Helper()
	r, err := http.Get(s.url + path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = r.Body.Close() }()
	b, _ := io.ReadAll(r.Body)
	return r.StatusCode, string(b)
}

func refused(t *testing.T, cfg app.Config, want ...string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	err := app.Run(ctx, slog.New(slog.DiscardHandler), cfg, impl.Effects(), app.Options{Policy: specrt.AllowAll,
		Routes: func(*http.ServeMux, *domain.Service) {
			t.Error("маршруты не должны появиться")
		}})
	if err == nil || ctx.Err() != nil {
		t.Fatal("нужен отказ при запуске:", err)
	}
	for _, w := range want {
		if !strings.Contains(err.Error(), w) {
			t.Errorf("в ошибке нет %q: %v", w, err)
		}
	}
	if strings.Contains(err.Error(), "top-secret") {
		t.Error("ключ попал в ошибку:", err)
	}
}

func TestOptionalResourceOff(t *testing.T) {
	s := start(t, config(t, nil), app.Options{Resources: app.Resources{Documents: &filert.Mem{}}})
	if code, _ := s.get(t, "/documents"); code != 200 {
		t.Error("documents:", code)
	}
	if code, body := s.get(t, "/previews"); code != 503 || !strings.Contains(body, `"Unavailable"`) {
		t.Error("previews:", code, body)
	}
	if err := s.stop(); !errors.Is(err, context.Canceled) || errors.Is(err, specrt.ErrStopTimeout) {
		t.Error("остановка:", err)
	}
	if !strings.Contains(s.log.String(), "name=previews") {
		t.Error("нет предупреждения:", s.log)
	}
}

func TestRequiredResource(t *testing.T) {
	refused(t, config(t, nil), "documents", "LAB_DOCUMENTS_ENDPOINT")
	refused(t, config(t, map[string]string{"LAB_DOCUMENTS_ENDPOINT": "127.0.0.1:1", "LAB_DOCUMENTS_BUCKET": "b", "LAB_DOCUMENTS_ACCESS_KEY": "k"}), "LAB_DOCUMENTS_SECRET_KEY")
	refused(t, config(t, map[string]string{"LAB_DOCUMENTS_ENDPOINT": "127.0.0.1:1", "LAB_DOCUMENTS_BUCKET": "b", "LAB_DOCUMENTS_ACCESS_KEY": "k",
		"LAB_DOCUMENTS_SECRET_KEY": "top-secret", "LAB_DOCUMENTS_INSECURE": "true"}), "documents")
}

// Второе хранилище настроено неверно: первое уже открыто — сервис не стартует, а не работает наполовину.
func TestSecondResourceMisconfigured(t *testing.T) {
	refused(t, config(t, map[string]string{"LAB_DOCUMENTS_ENDPOINT": "127.0.0.1:1", "LAB_DOCUMENTS_BUCKET": "b", "LAB_DOCUMENTS_ACCESS_KEY": "k",
		"LAB_DOCUMENTS_SECRET_KEY": "top-secret", "LAB_PREVIEW_FILES_ENDPOINT": "127.0.0.1:1"}), "previews", "LAB_PREVIEW_FILES_BUCKET")
}

// Фоновая задача не слушает отмену и держит соединение с базой: Run всё равно возвращается в срок.
func TestStopTimeout(t *testing.T) {
	cfg := config(t, map[string]string{"LAB_STOP_TIMEOUT": "300ms"})
	free, busy := make(chan struct{}), make(chan struct{})
	defer close(free)
	var db *pgxpool.Pool
	s := start(t, cfg, app.Options{Resources: app.Resources{Documents: &filert.Mem{}},
		Setup: func(_ context.Context, p *pgxpool.Pool, _ *domain.Service) error { db = p; return nil },
		Background: []func(context.Context, *domain.Service) error{func(context.Context, *domain.Service) error {
			c, err := db.Acquire(context.Background())
			if err != nil {
				return err
			}
			defer c.Release()
			close(busy)
			<-free
			return nil
		}}})
	<-busy
	began := time.Now()
	if err := s.stop(); !errors.Is(err, specrt.ErrStopTimeout) || !errors.Is(err, context.Canceled) {
		t.Error("остановка:", err)
	}
	if d := time.Since(began); d > 5*time.Second {
		t.Error("остановка заняла", d)
	}
}

// Настоящий MinIO: корзина без защиты не годится для documents (retention), защищённая — годится; previews недоступно — сервис работает.
func TestResourcesMinIO(t *testing.T) {
	at := strings.Fields(os.Getenv("SPEC_S3"))
	if len(at) != 3 {
		t.Skip("нет SPEC_S3 (scripts/minio.sh)")
	}
	cl, err := minio.New(at[0], &minio.Options{Creds: credentials.NewStaticV4(at[1], at[2], "")})
	if err != nil {
		t.Fatal(err)
	}
	stamp := strconv.FormatInt(time.Now().UnixNano(), 36)
	plain, locked := "lab-plain-"+stamp, "lab-locked-"+stamp
	for _, b := range []string{plain, locked} {
		if err := cl.MakeBucket(t.Context(), b, minio.MakeBucketOptions{ObjectLocking: b == locked}); err != nil {
			t.Fatal(err)
		}
		if err := cl.EnableVersioning(t.Context(), b); err != nil && b == plain {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = cl.RemoveBucket(context.Background(), b) })
	}
	env := func(bucket string) map[string]string {
		return map[string]string{"LAB_DOCUMENTS_ENDPOINT": at[0], "LAB_DOCUMENTS_BUCKET": bucket, "LAB_DOCUMENTS_ACCESS_KEY": at[1], "LAB_DOCUMENTS_SECRET_KEY": at[2],
			"LAB_DOCUMENTS_PATH_STYLE": "true", "LAB_DOCUMENTS_INSECURE": "true",
			"LAB_PREVIEW_FILES_ENDPOINT": "127.0.0.1:1", "LAB_PREVIEW_FILES_BUCKET": "previews", "LAB_PREVIEW_FILES_ACCESS_KEY": "k", "LAB_PREVIEW_FILES_SECRET_KEY": "top-secret", "LAB_PREVIEW_FILES_INSECURE": "true"}
	}
	refused(t, config(t, env(plain)), "documents", "Object Lock")
	s := start(t, config(t, env(locked)), app.Options{})
	if code, body := s.get(t, "/documents"); code != 200 {
		t.Error("documents:", code, body)
	}
	if code, _ := s.get(t, "/previews"); code != 503 {
		t.Error("previews:", code)
	}
	if err := s.stop(); !errors.Is(err, context.Canceled) {
		t.Error("остановка:", err)
	}
	if out := s.log.String(); !strings.Contains(out, "name=previews") || strings.Contains(out, "top-secret") {
		t.Error("журнал:", out)
	}
}

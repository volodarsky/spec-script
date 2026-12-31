package s3rt

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/minio/minio-go/v7"

	"specdev/specscript/filert"
)

func TestFromEnv(t *testing.T) {
	const ok = "ENDPOINT=h:9000 BUCKET=b ACCESS_KEY=k SECRET_KEY=тайна"
	for _, c := range []struct{ env, want string }{ // want — часть ошибки; пусто — принято
		{ok, ""},
		{ok + " PATH_STYLE=true INSECURE=true PUBLIC_ENDPOINT=files.example", ""},
		{"", "не настроено"},
		{"ENDPOINT=h:9000 ACCESS_KEY=k SECRET_KEY=тайна", "DOCS_BUCKET"},
		{"ENDPOINT=h:9000 BUCKET=b ACCESS_KEY=k", "DOCS_SECRET_KEY"},
		{ok + " INSECURE=да", "DOCS_INSECURE: true или false"},
		{"ENDPOINT=http://k:тайна@h:9000 BUCKET=b ACCESS_KEY=k SECRET_KEY=тайна", "DOCS_ENDPOINT: нужен адрес"},
	} {
		vars := map[string]string{}
		for _, kv := range strings.Fields(c.env) {
			k, v, _ := strings.Cut(kv, "=")
			vars["DOCS_"+k] = v
		}
		cfg, err := FromEnv("DOCS", func(k string) string { return vars[k] })
		if (err == nil) != (c.want == "") || err != nil && !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v, ждали «%s»", c.env, err, c.want)
		}
		if s := fmt.Sprintf("%v %+v %#v %v", cfg, cfg, cfg, err); strings.Contains(s, "тайна") {
			t.Errorf("%s: ключ виден: %s", c.env, s)
		}
	}
}

// lossy — после ответа сервера на запись отдаёт обрыв: запись прошла, клиент об этом не знает.
type lossy struct {
	mu   sync.Mutex
	drop int // сколько ответов на PUT потерять
	seen int
}

func (l *lossy) RoundTrip(r *http.Request) (*http.Response, error) {
	resp, err := http.DefaultTransport.RoundTrip(r)
	l.mu.Lock()
	defer l.mu.Unlock()
	if r.Method == http.MethodPut && err == nil {
		l.seen++
		if l.drop > 0 {
			l.drop--
			_ = resp.Body.Close()
			return nil, io.ErrUnexpectedEOF
		}
	}
	return resp, err
}

// open — новая корзина на стенде (scripts/minio.sh печатает SPEC_S3); lock — с защитой от удаления.
func open(t *testing.T, lock bool, edit func(*Config)) *Store {
	t.Helper()
	v := strings.Fields(os.Getenv("SPEC_S3"))
	if len(v) != 3 {
		t.Skip("нет SPEC_S3 (scripts/minio.sh)")
	}
	var b [6]byte
	_, _ = rand.Read(b[:])
	c := Config{Endpoint: v[0], AccessKey: v[1], SecretKey: v[2], Bucket: "t-" + hex.EncodeToString(b[:]), PathStyle: true, Insecure: true}
	if edit != nil {
		edit(&c)
	}
	s, err := New(c)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err := s.client.MakeBucket(ctx, c.Bucket, minio.MakeBucketOptions{ObjectLocking: lock}); err != nil {
		t.Fatal(err)
	}
	if err := s.client.EnableVersioning(ctx, c.Bucket); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { // стенд общий и в памяти: корзину убираем вместе с защищёнными версиями
		for o := range s.client.ListObjects(ctx, c.Bucket, minio.ListObjectsOptions{Recursive: true, WithVersions: true}) {
			_ = s.client.RemoveObject(ctx, c.Bucket, o.Key, minio.RemoveObjectOptions{VersionID: o.VersionID, GovernanceBypass: true})
		}
		_ = s.client.RemoveBucket(ctx, c.Bucket)
	})
	return s
}

func versions(t *testing.T, s *Store) (n int) {
	t.Helper()
	for o := range s.client.ListObjects(context.Background(), s.c.Bucket, minio.ListObjectsOptions{Recursive: true, WithVersions: true}) {
		if o.Err != nil {
			t.Fatal(o.Err)
		}
		n++
	}
	return n
}

func content(t *testing.T, body string) filert.Content {
	t.Helper()
	c, err := filert.Describe(strings.NewReader(body), 1<<20, "text/plain")
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func want(t *testing.T, what string, err, kind error) {
	t.Helper()
	if !errors.Is(err, kind) {
		t.Errorf("%s: %v, ждали «%v»", what, err, kind)
	}
}

// Договор filert.Store: одинаков у S3 и у хранилища в памяти, на котором проверяется порядок загрузки.
func TestContract(t *testing.T) {
	for name, open := range map[string]func(*testing.T) filert.Store{
		"s3":  func(t *testing.T) filert.Store { return open(t, true, nil) },
		"mem": func(*testing.T) filert.Store { return &filert.Mem{} },
	} {
		t.Run(name, func(t *testing.T) {
			ctx, s := context.Background(), open(t)
			const key = "Заявки/2026/№ 1 + копия.txt"
			a := content(t, "один")
			o, err := s.Put(ctx, key, strings.NewReader("один"), a)
			if err != nil || o.Version == "" {
				t.Fatalf("запись: %+v, %v", o, err)
			}
			if again, err := s.Put(ctx, key, strings.NewReader("один"), a); err != nil || again.Version != o.Version {
				t.Errorf("повтор: %+v, %v — ждали ту же версию %s", again, err, o.Version)
			}
			_, err = s.Put(ctx, key, strings.NewReader("другой"), content(t, "другой"))
			want(t, "другой файл под тем же ключом", err, filert.ErrExists)
			_, err = s.Put(ctx, "подмена", strings.NewReader("двае"), a)
			want(t, "содержимое не то", err, filert.ErrIntegrity)
			_, err = s.Stat(ctx, "подмена", "")
			want(t, "подменённый файл не сохранён", err, filert.ErrNotFound)
			if _, err := s.Put(ctx, "пустой", strings.NewReader(""), content(t, "")); err != nil {
				t.Errorf("пустой файл: %v", err)
			}

			if got, err := s.Stat(ctx, key, o.Version); err != nil || got != o {
				t.Errorf("сведения: %+v, %v — ждали %+v", got, err, o)
			}
			r, got, err := s.Get(ctx, key, o.Version)
			if err != nil {
				t.Fatal(err)
			}
			body, err := io.ReadAll(r)
			_ = r.Close()
			if string(body) != "один" || err != nil || got != o {
				t.Errorf("чтение: %q %+v %v", body, got, err)
			}
			_, _, err = s.Get(ctx, "нет такого", "")
			want(t, "нет ключа", err, filert.ErrNotFound)

			if err := s.Protect(ctx, key, o.Version, time.Now().Add(time.Hour)); err != nil {
				t.Fatal(err)
			}
			if err := s.Protect(ctx, key, o.Version, time.Now().Add(time.Hour)); err != nil {
				t.Errorf("повтор защиты: %v", err)
			}
			want(t, "удаление защищённого", s.Delete(ctx, key, o.Version), filert.ErrLocked)

			o, err = s.Put(ctx, "лишний", strings.NewReader("один"), a)
			if err != nil {
				t.Fatal(err)
			}
			for range 2 {
				if err := s.Delete(ctx, "лишний", o.Version); err != nil {
					t.Errorf("удаление: %v", err)
				}
			}
			_, err = s.Stat(ctx, "лишний", "")
			want(t, "после удаления", err, filert.ErrNotFound)

			var keys []string
			for after := ""; ; after = keys[len(keys)-1] {
				page, err := s.(filert.Lister).List(ctx, after, 1)
				if err != nil {
					t.Fatal(err)
				}
				if len(page) == 0 {
					break
				}
				keys = append(keys, page...)
			}
			if !slices.Equal(keys, []string{key, "пустой"}) {
				t.Errorf("ключи по одному: %q", keys)
			}

			stop, cancel := context.WithCancel(ctx)
			cancel()
			_, err = s.Put(stop, "отмена", strings.NewReader("один"), a)
			want(t, "отмена", err, context.Canceled)
		})
	}
}

// Ответ на запись потерян: повтор — внутри клиента или вызывающим — находит свой файл, второй версии нет.
func TestLostAnswer(t *testing.T) {
	for drop, wantErr := range map[int]bool{1: false, 3: true} { // у клиента три попытки
		l := &lossy{}
		s := open(t, false, func(c *Config) { c.Transport = l })
		l.mu.Lock()
		l.drop, l.seen = drop, 0
		l.mu.Unlock()
		c := content(t, "файл")
		o, err := s.Put(context.Background(), "k", strings.NewReader("файл"), c)
		if wantErr {
			want(t, "все ответы потеряны", err, filert.ErrUnknown)
			o, err = s.Put(context.Background(), "k", strings.NewReader("файл"), c)
		}
		if err != nil || o.SHA256 != c.SHA256 {
			t.Errorf("потеряно %d: %+v, %v", drop, o, err)
		}
		if n := versions(t, s); n != 1 {
			t.Errorf("потеряно %d: версий %d, ждали одну", drop, n)
		}
	}
}

// Одновременная запись одного файла: версия одна, её получают все.
func TestSameTime(t *testing.T) {
	s := open(t, false, nil)
	c := content(t, "файл")
	got := make([]string, 8)
	var wg sync.WaitGroup
	for i := range got {
		wg.Go(func() {
			for range 5 { // «неизвестно» — законный исход гонки: повторяет вызывающий
				o, err := s.Put(context.Background(), "k", strings.NewReader("файл"), c)
				if errors.Is(err, filert.ErrUnknown) {
					continue
				}
				if err != nil {
					t.Error(err)
				}
				got[i] = o.Version
				return
			}
		})
	}
	wg.Wait()
	for _, v := range got {
		if v == "" || v != got[0] {
			t.Errorf("версии разные: %v", got)
			break
		}
	}
	if n := versions(t, s); n != 1 {
		t.Errorf("версий %d", n)
	}
}

func TestURL(t *testing.T) {
	s := open(t, false, nil)
	ctx := context.Background()
	o, err := s.Put(ctx, "k", strings.NewReader("файл"), content(t, "файл"))
	if err != nil {
		t.Fatal(err)
	}
	u, err := s.URL(ctx, "k", o.Version, "Реестр 1.txt", time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	get := func(u string) (int, string, string) {
		resp, err := http.Get(u)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(b), resp.Header.Get("Content-Disposition")
	}
	if code, body, cd := get(u); code != 200 || body != "файл" || !strings.Contains(cd, "%201.txt") {
		t.Errorf("по ссылке: %d %q %q", code, body, cd)
	}
	if code, _, _ := get(strings.Replace(u, "k?", "k2?", 1)); code != 403 {
		t.Errorf("подпись подошла к другому файлу: %d", code)
	}
	if code, _, _ := get(strings.SplitN(u, "?", 2)[0]); code != 403 {
		t.Errorf("файл виден без подписи: %d", code)
	}
	s.c.Public = "files.example"
	pub, err := New(s.c)
	if err != nil {
		t.Fatal(err)
	}
	if u, err := pub.URL(ctx, "k", o.Version, "", time.Minute); err != nil || !strings.HasPrefix(u, "http://files.example/") {
		t.Errorf("внешний адрес: %s, %v", u, err)
	}
}

func TestLimitsAndCheck(t *testing.T) {
	ctx := context.Background()
	s := open(t, true, func(c *Config) { c.MaxSize = 3 })
	_, err := s.Put(ctx, "k", strings.NewReader("1234"), content(t, "1234"))
	want(t, "предел", err, filert.ErrTooLarge)
	c := content(t, "123")
	c.Size = 2
	_, err = s.Put(ctx, "k", strings.NewReader("123"), c)
	if err == nil {
		t.Error("размер не совпал с заявленным, а файл принят")
	}
	if err := s.Check(ctx, true); err != nil {
		t.Errorf("готовая корзина: %v", err)
	}
	if err := open(t, false, nil).Check(ctx, true); err == nil || !strings.Contains(err.Error(), "без защиты") {
		t.Errorf("корзина без защиты: %v", err)
	}
	bad := s.c
	bad.Bucket = "no-such-bucket"
	x, _ := New(bad)
	if err := x.Check(ctx, false); err == nil || !strings.Contains(err.Error(), "нет") {
		t.Errorf("нет корзины: %v", err)
	}
	if _, err := x.Put(ctx, "k", bytes.NewReader([]byte("123")), content(t, "123")); err == nil || errors.Is(err, filert.ErrNotFound) {
		t.Errorf("запись без корзины: %v", err)
	}
	bad = s.c
	bad.SecretKey = "не тот"
	x, _ = New(bad)
	err = x.Check(ctx, false)
	want(t, "чужой ключ", err, filert.ErrDenied)
	down := s.c
	down.Endpoint = "127.0.0.1:1"
	x, _ = New(down)
	stop, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	_, err = x.Put(stop, "k", strings.NewReader("123"), content(t, "123"))
	want(t, "хранилище недоступно", err, filert.ErrUnknown)
}

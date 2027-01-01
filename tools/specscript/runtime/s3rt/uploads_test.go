package s3rt

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/minio/minio-go/v7"

	"specdev/specscript/filert"
)

// wire — посредник TCP перед базой или хранилищем: Cut обрывает идущие соединения и не принимает новых.
type wire struct {
	addr  string
	mu    sync.Mutex
	off   bool
	conns map[net.Conn]bool
	cuts  int // оборвано идущих соединений
}

func proxy(t *testing.T, to string) *wire {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	w := &wire{addr: l.Addr().String(), conns: map[net.Conn]bool{}}
	t.Cleanup(func() { _ = l.Close(); w.set(true) })
	go func() {
		for {
			in, err := l.Accept()
			if err != nil {
				return
			}
			out, err := net.Dial("tcp", to)
			if err != nil || !w.add(in, out) {
				_ = in.Close()
				if err == nil {
					_ = out.Close()
				}
				continue
			}
			pipe := func(a, b net.Conn) {
				_, _ = io.Copy(a, b)
				w.drop(in, out)
			}
			go pipe(in, out)
			go pipe(out, in)
		}
	}()
	return w
}

func (w *wire) add(cs ...net.Conn) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	for _, c := range cs {
		if !w.off {
			w.conns[c] = true
		}
	}
	return !w.off
}

func (w *wire) drop(cs ...net.Conn) {
	w.mu.Lock()
	defer w.mu.Unlock()
	for _, c := range cs {
		_ = c.Close()
		delete(w.conns, c)
	}
}

func (w *wire) set(off bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.off = off
	if off {
		for c := range w.conns {
			_ = c.Close()
			delete(w.conns, c)
			w.cuts++
		}
	}
}

// Два экземпляра сервиса выполняют одни и те же операции одновременно, а база и хранилище по очереди пропадают.
// Что должно остаться: по одной записи и одной защищённой версии на операцию, ничего — от брошенных загрузок.
func TestUploadsUnderOutages(t *testing.T) {
	pgURL := os.Getenv("SPEC_PG_URL")
	if pgURL == "" {
		t.Skip("нет SPEC_PG_URL (scripts/pg.sh)")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	direct := open(t, true, nil)
	u, err := url.Parse(pgURL)
	if err != nil {
		t.Fatal(err)
	}
	connect := func(host string) *pgxpool.Pool {
		v := *u
		v.Host = host
		cfg, err := pgxpool.ParseConfig(v.String())
		if err != nil {
			t.Fatal(err)
		}
		cfg.ConnConfig.RuntimeParams["search_path"] = "s3rt_test"
		cfg.ConnConfig.ConnectTimeout = time.Second
		db, err := pgxpool.NewWithConfig(ctx, cfg)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(db.Close)
		return db
	}
	admin := connect(u.Host)
	for _, q := range []string{"DROP SCHEMA IF EXISTS s3rt_test CASCADE; CREATE SCHEMA s3rt_test", filert.Schema, "CREATE TABLE docs (op text NOT NULL, file text NOT NULL)"} {
		if _, err := admin.Exec(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	toDB, toS3 := proxy(t, u.Host), proxy(t, direct.c.Endpoint)

	var failures atomic.Int64
	work, stop := context.WithCancel(ctx)
	defer stop()
	var sweeps sync.WaitGroup
	instance := func(ttl time.Duration) *filert.Uploads {
		c := direct.c
		c.Endpoint, c.Transport = toS3.addr, nil
		store, err := New(c)
		if err != nil {
			t.Fatal(err)
		}
		return &filert.Uploads{DB: connect(toDB.addr), Store: store, Keep: time.Minute, TTL: ttl, Grace: time.Second, Lease: 2 * time.Second, Tries: 1000,
			OnErr: func(error) { failures.Add(1) }}
	}
	live := []*filert.Uploads{instance(time.Minute), instance(time.Minute)}
	for _, up := range live {
		sweeps.Go(func() { _ = up.Run(work, 50*time.Millisecond) })
	}
	short := instance(time.Second) // загрузки, которые до записи не доведут

	// операция целиком, как в сервисе; повторять — с начала
	do := func(up *filert.Uploads, op string, bind bool) error {
		step, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		data := []byte(strings.Repeat(op, 20000))
		c, err := filert.Describe(bytes.NewReader(data), 1<<20, "text/plain")
		if err != nil {
			return err
		}
		f, err := up.Reserve(step, filert.Request{Op: op, Owner: "u", Purpose: "docs", Name: op, Content: c})
		if err != nil || f.Ref != "" {
			return err
		}
		if f, err = up.Send(step, f, bytes.NewReader(data)); err != nil || !bind {
			return err
		}
		return pgx.BeginFunc(step, up.DB, func(tx pgx.Tx) error {
			if _, err := tx.Exec(step, "INSERT INTO docs VALUES ($1, $2)", op, f.Key); err != nil {
				return err
			}
			return up.Bind(step, tx, f.ID, "u", "docs", rand.Text())
		})
	}

	const ops = 40
	var wg sync.WaitGroup
	outages := make(chan struct{})
	go func() { // база и хранилище пропадают по очереди
		defer close(outages)
		for i := range 16 {
			w := []*wire{toDB, toS3}[i%2]
			time.Sleep(120 * time.Millisecond)
			w.set(true)
			time.Sleep(80 * time.Millisecond)
			w.set(false)
		}
	}()
	for i := range ops {
		for _, up := range live {
			wg.Go(func() {
				time.Sleep(time.Duration(i) * 60 * time.Millisecond)
				for ctx.Err() == nil {
					err := do(up, fmt.Sprintf("op-%02d", i), true)
					if err == nil {
						return
					}
					failures.Add(1)
					time.Sleep(30 * time.Millisecond)
				}
				t.Errorf("op-%02d не выполнена", i)
			})
		}
		wg.Go(func() {
			time.Sleep(time.Duration(i) * 60 * time.Millisecond)
			_ = do(short, fmt.Sprintf("lost-%02d", i), false) // клиент ушёл: повтора не будет
		})
	}
	wg.Wait()
	<-outages

	for { // дождаться, пока Sweep закончит; просроченные ждут срока
		var left int
		if err := admin.QueryRow(ctx, "SELECT count(*) FROM file_uploads WHERE state NOT IN ('protected', 'removed')").Scan(&left); err != nil {
			t.Fatal(err)
		}
		if left == 0 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	stop()
	sweeps.Wait()

	rows, err := admin.Query(ctx, "SELECT op, file FROM docs")
	if err != nil {
		t.Fatal(err)
	}
	docs := map[string]string{} // ключ файла → операция
	var op, file string
	if _, err := pgx.ForEachRow(rows, []any{&op, &file}, func() error {
		if docs[file] != "" {
			t.Errorf("%s: вторая запись", op)
		}
		docs[file] = op
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	versions := map[string]int{}
	for o := range direct.client.ListObjects(ctx, direct.c.Bucket, minio.ListObjectsOptions{Recursive: true, WithVersions: true}) {
		if o.Err != nil {
			t.Fatal(o.Err)
		}
		if versions[o.Key]++; docs[o.Key] == "" {
			t.Errorf("лишний файл %s", o.Key)
		}
		if err := direct.Delete(ctx, o.Key, o.VersionID); !errors.Is(err, filert.ErrLocked) {
			t.Errorf("%s не защищён: %v", o.Key, err)
		}
	}
	if len(docs) != ops || len(versions) != ops {
		t.Errorf("записей %d, файлов %d, нужно по %d", len(docs), len(versions), ops)
	}
	for k, n := range versions {
		if n != 1 {
			t.Errorf("%s: версий %d", k, n)
		}
	}
	if toDB.cuts == 0 || toS3.cuts == 0 || failures.Load() == 0 {
		t.Errorf("обрывов не было: база %d, хранилище %d, отказов %d", toDB.cuts, toS3.cuts, failures.Load())
	}
	t.Logf("операций %d в двух экземплярах, брошено %d; оборвано соединений: база %d, хранилище %d; отказов %d", ops, ops, toDB.cuts, toS3.cuts, failures.Load())
}

// ledger — учёт загрузок в своей схеме.
func ledger(t *testing.T, schema string) *pgxpool.Pool {
	t.Helper()
	url, ctx := os.Getenv("SPEC_PG_URL"), t.Context()
	if url == "" {
		t.Skip("нет SPEC_PG_URL (scripts/pg.sh)")
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if _, err := db.Exec(ctx, "DROP SCHEMA IF EXISTS "+schema+" CASCADE; CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, filert.Schema); err != nil {
		t.Fatal(err)
	}
	return db
}

// Уборка на настоящем S3: удаляется ровно та версия, которую положила сама загрузка, даже если её ответ потерялся.
func TestOwnVersion(t *testing.T) {
	s, ctx := open(t, false, nil), t.Context()
	db := ledger(t, "s3rt_own")
	up := &filert.Uploads{DB: db, Store: s, Grace: time.Nanosecond}
	const body = "файл"
	put := func(key, mark, text string) filert.Object {
		t.Helper()
		c := content(t, text)
		c.Mark = mark
		o, err := s.Put(ctx, key, strings.NewReader(text), c)
		if err != nil {
			t.Fatal(err)
		}
		return o
	}
	for _, c := range []struct{ key, alien, state string }{
		{"потерян ответ", "", filert.Removed},
		{"занят другим", "чужое", filert.Orphan},
		{"занят таким же", body, filert.Orphan},
	} {
		u, err := up.Reserve(ctx, filert.Request{Op: c.key, Owner: "u", Purpose: "docs", Name: "x", Key: c.key, Content: content(t, body)})
		if err != nil {
			t.Fatal(err)
		}
		var o filert.Object
		if c.alien == "" {
			o = put(c.key, u.ID, body) // файл дошёл, а сервис об этом не узнал
			if got, err := s.Stat(ctx, c.key, ""); err != nil || got.Mark != u.ID || got.SHA256 != u.SHA256 {
				t.Fatalf("метка на файле: %+v, %v", got, err)
			}
		} else {
			o = put(c.key, "", c.alien)
			if _, err := up.Send(ctx, u, strings.NewReader(body)); !errors.Is(err, filert.ErrExists) {
				t.Errorf("%s: %v", c.key, err)
			}
		}
		if _, err := db.Exec(ctx, "UPDATE file_uploads SET expires_at = now() - interval '1 second', next_at = now()"); err != nil {
			t.Fatal(err)
		}
		for more := true; more; {
			if more, err = up.Sweep(ctx); err != nil && !strings.Contains(err.Error(), "без её метки") {
				t.Fatal(err)
			}
		}
		_, statErr := s.Stat(ctx, c.key, o.Version)
		got, err := up.Get(ctx, u.ID)
		if err != nil || got.State != c.state || errors.Is(statErr, filert.ErrNotFound) != (c.alien == "") {
			t.Errorf("%s: %s, %v; файл: %v", c.key, got.State, err, statErr)
		}
	}
	if n := versions(t, s); n != 2 {
		t.Errorf("версий %d, ждали две чужие", n)
	}
}

// У корзины свой срок по умолчанию, длиннее срока команды: привязанный файл остаётся под сроком корзины, а брошенный удалить нельзя —
// он ждёт человека и не перебирается снова; сняли защиту — Resume и Sweep его убирают.
func TestBucketRetention(t *testing.T) {
	s, ctx := open(t, true, nil), t.Context()
	db := ledger(t, "s3rt_keep")
	mode, days, unit := minio.Governance, uint(30), minio.Days
	if err := s.client.SetBucketObjectLockConfig(ctx, s.c.Bucket, &mode, &days, &unit); err != nil {
		t.Fatal(err)
	}
	up := &filert.Uploads{DB: db, Store: s, Keep: 24 * time.Hour, Grace: time.Nanosecond}
	const body = "файл"
	sweep := func() (notes int) {
		t.Helper()
		if _, err := db.Exec(ctx, "UPDATE file_uploads SET expires_at = now() - interval '1 second', next_at = now() WHERE state IN ('stored', 'bound', 'removing')"); err != nil {
			t.Fatal(err)
		}
		for more := true; more; {
			var err error
			if more, err = up.Sweep(ctx); errors.Is(err, filert.ErrLocked) || err != nil && strings.Contains(err.Error(), filert.ErrLocked.Error()) {
				notes++
			} else if err != nil {
				t.Fatal(err)
			}
		}
		return notes
	}
	ids, versions := map[string]string{}, map[string]string{}
	for _, op := range []string{"записан", "брошен"} {
		u, err := up.Reserve(ctx, filert.Request{Op: op, Owner: "u", Purpose: "docs", Name: "x", Key: op, Content: content(t, body)})
		if err == nil {
			u, err = up.Send(ctx, u, strings.NewReader(body))
		}
		if err != nil {
			t.Fatal(err)
		}
		ids[op], versions[op] = u.ID, u.Version
	}
	if err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error { return up.Bind(ctx, tx, ids["записан"], "u", "docs", "запись") }); err != nil {
		t.Fatal(err)
	}
	state := func(op, want string) {
		t.Helper()
		if u, err := up.Get(ctx, ids[op]); err != nil || u.State != want {
			t.Errorf("%s: %s, ждали %s; %v", op, u.State, want, err)
		}
	}
	if n := sweep(); n != 1 {
		t.Errorf("отказов хранилища %d, ждали один", n)
	}
	state("записан", filert.Protected)
	state("брошен", filert.Orphan)
	if _, until, err := s.client.GetObjectRetention(ctx, s.c.Bucket, "записан", versions["записан"]); err != nil || until == nil || time.Until(*until) < 29*24*time.Hour {
		t.Errorf("срок корзины сокращён: %v, %v", until, err)
	}
	if n := sweep(); n != 0 {
		t.Errorf("брошенный файл перебирается снова: %d", n)
	}
	if left, err := up.Backlog(ctx); err != nil || left.Orphans != 1 || left.Waiting+left.Stuck != 0 {
		t.Errorf("учёт: %+v, %v", left, err)
	}
	if err := s.client.PutObjectRetention(ctx, s.c.Bucket, "брошен", minio.PutObjectRetentionOptions{VersionID: versions["брошен"], GovernanceBypass: true}); err != nil {
		t.Fatal(err)
	}
	if err := up.Resume(ctx, ids["брошен"]); err != nil {
		t.Fatal(err)
	}
	sweep()
	state("брошен", filert.Removed)
}

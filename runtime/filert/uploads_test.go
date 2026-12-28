package filert

import (
	"context"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var errCrash = errors.New("сбой")

type bench struct {
	t   *testing.T
	ctx context.Context
	mem *Mem
	up  *Uploads
}

func setup(t *testing.T) *bench {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL (scripts/pg.sh)")
	}
	ctx := context.Background()
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = "filert_test" // своя схема: рядом идут тесты других пакетов
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	for _, q := range []string{"DROP SCHEMA IF EXISTS filert_test CASCADE; CREATE SCHEMA filert_test", Schema, Schema, "CREATE TABLE docs (id text PRIMARY KEY, file text NOT NULL)"} {
		if _, err := db.Exec(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	mem := &Mem{}
	return &bench{t, ctx, mem, &Uploads{DB: db, Store: mem, Keep: time.Hour, Grace: time.Nanosecond}}
}

func (b *bench) request(op string) Request {
	c, err := Describe(strings.NewReader("файл"), 100, "text/plain")
	if err != nil {
		b.t.Fatal(err)
	}
	return Request{Op: op, Owner: "u1", Purpose: "docs", Name: "Файл.txt", Content: c}
}

func (b *bench) must(err error) {
	b.t.Helper()
	if err != nil {
		b.t.Fatal(err)
	}
}

func (b *bench) want(what string, err, kind error) {
	b.t.Helper()
	if !errors.Is(err, kind) {
		b.t.Errorf("%s: %v, ждали «%v»", what, err, kind)
	}
}

// load — вся операция, как её выполняет сервис; повтор с тем же op. fail — где оборвать.
func (b *bench) load(op, doc, fail string) error {
	u, err := b.up.Reserve(b.ctx, b.request(op))
	if err != nil || u.Ref != "" {
		return err
	}
	if fail == "после намерения" {
		return errCrash
	}
	if u, err = b.up.Send(b.ctx, u, strings.NewReader("файл")); err != nil {
		return err
	}
	if fail == "после записи файла" {
		return errCrash
	}
	return pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error {
		if _, err := tx.Exec(b.ctx, "INSERT INTO docs VALUES ($1, $2)", doc, u.Key); err != nil {
			return err
		}
		if err := Bind(b.ctx, tx, u.ID, "u1", "docs", doc); err != nil {
			return err
		}
		if fail == "перед фиксацией" {
			return errCrash
		}
		return nil
	})
}

func (b *bench) expire() {
	_, err := b.up.DB.Exec(b.ctx, "UPDATE file_uploads SET expires_at = now() - interval '1 second', next_at = now()")
	b.must(err)
}

func (b *bench) sweep() {
	b.t.Helper()
	for range 50 {
		more, err := b.up.Sweep(b.ctx)
		if err != nil {
			b.t.Logf("Sweep: %v", err)
			_, err = b.up.DB.Exec(b.ctx, "UPDATE file_uploads SET next_at = now()") // не ждём паузу
			b.must(err)
		}
		if !more {
			return
		}
	}
	b.t.Fatal("Sweep не остановился")
}

func (b *bench) check(what string, docs, objects int) {
	b.t.Helper()
	var n int
	b.must(b.up.DB.QueryRow(b.ctx, "SELECT count(*) FROM docs").Scan(&n))
	objs := b.mem.Objects()
	if n != docs || len(objs) != objects {
		b.t.Errorf("%s: записей %d и файлов %d, ждали %d и %d", what, n, len(objs), docs, objects)
	}
	rows, err := b.up.DB.Query(b.ctx, "SELECT file FROM docs")
	b.must(err)
	files, err := pgx.CollectRows(rows, pgx.RowTo[string])
	b.must(err)
	for _, f := range files {
		u, err := b.up.ByKey(b.ctx, f)
		if err != nil || u.State != Protected || !b.mem.Protected(u.Key, u.Version) {
			b.t.Errorf("%s: файл записи %+v, %v — ждали защищённый", what, u, err)
		}
	}
}

// Сбой на каждой границе: повтор заканчивает операцию одной записью и одним файлом; без повтора Sweep убирает следы.
func TestCrash(t *testing.T) {
	lose := func(op string) func(b *bench) {
		return func(b *bench) {
			b.mem.After = func(o, _ string) error {
				if o == op {
					b.mem.After = nil
					return ErrUnknown
				}
				return nil
			}
		}
	}
	refuse := func(op string) func(b *bench) {
		return func(b *bench) {
			b.mem.Before = func(o, _ string) error {
				if o == op {
					b.mem.Before = nil
					return ErrUnknown
				}
				return nil
			}
		}
	}
	for _, c := range []struct {
		name, fail string
		fault      func(*bench)
	}{
		{"после намерения", "после намерения", nil},
		{"файл не записан", "", refuse("Put")},
		{"ответ на запись потерян", "", lose("Put")},
		{"после записи файла", "после записи файла", nil},
		{"перед фиксацией", "перед фиксацией", nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			for _, repeat := range []bool{true, false} {
				b := setup(t)
				if c.fault != nil {
					c.fault(b)
				}
				if err := b.load("op", "d1", c.fail); err == nil {
					t.Fatal("сбоя не было")
				}
				docs := 0
				if repeat {
					docs = 1
					b.must(b.load("op", "d1", ""))
					b.must(b.load("op", "d2", "")) // операция уже выполнена: второй записи нет
				}
				b.expire()
				b.sweep()
				b.check(c.name, docs, docs)
				if left, err := b.up.Backlog(b.ctx); err != nil || left.Waiting+left.Stuck+left.Orphans != 0 {
					t.Errorf("осталось: %+v, %v", left, err)
				}
			}
		})
	}
	// сбой внутри Sweep: ответ потерян или хранилище недоступно — следующая попытка заканчивает
	for name, c := range map[string]struct {
		fail  string
		fault func(*bench)
	}{
		"защита не прошла":          {"", refuse("Protect")},
		"ответ на защиту потерян":   {"", lose("Protect")},
		"удаление не прошло":        {"после записи файла", refuse("Delete")},
		"ответ на удаление потерян": {"после записи файла", lose("Delete")},
		"поиск версии не прошёл":    {"", refuse("Stat")},
	} {
		t.Run(name, func(t *testing.T) {
			b := setup(t)
			docs := 1
			if name == "поиск версии не прошёл" {
				lose("Put")(b)
			}
			if err := b.load("op", "d1", c.fail); err != nil {
				docs = 0
			}
			c.fault(b)
			b.expire()
			b.sweep()
			b.check(name, docs, docs)
		})
	}
}

func TestRules(t *testing.T) {
	b := setup(t)
	b.must(b.load("op", "d1", ""))
	other := b.request("op")
	other.SHA256 = strings.Repeat("0", 64)
	_, err := b.up.Reserve(b.ctx, other)
	b.want("другой файл под тем же ключом операции", err, ErrOpTaken)
	alien := b.request("op")
	alien.Owner = "u2"
	mine, err := b.up.Reserve(b.ctx, alien)
	b.must(err)
	if mine.Ref != "" || mine.State != Reserved {
		t.Errorf("чужая загрузка видна по ключу операции: %+v", mine)
	}

	bind := func(id, owner, purpose, ref string) error {
		return pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error { return Bind(b.ctx, tx, id, owner, purpose, ref) })
	}
	b.want("файл не загружен", bind(mine.ID, "u2", "docs", "d2"), ErrNotStored)
	u, err := b.up.Send(b.ctx, mine, strings.NewReader("файл"))
	b.must(err)
	b.want("чужой владелец", bind(u.ID, "u1", "docs", "d2"), ErrNoUpload)
	b.want("другое назначение", bind(u.ID, "u2", "mail", "d2"), ErrNoUpload)
	b.must(bind(u.ID, "u2", "docs", "d2"))
	b.must(bind(u.ID, "u2", "docs", "d2"))
	b.want("вторая запись", bind(u.ID, "u2", "docs", "d3"), ErrBound)

	late, err := b.up.Reserve(b.ctx, b.request("late"))
	b.must(err)
	late, err = b.up.Send(b.ctx, late, strings.NewReader("файл"))
	b.must(err)
	b.expire()
	b.want("срок истёк", bind(late.ID, "u1", "docs", "d4"), ErrExpired)
	b.sweep()
	again, err := b.up.Reserve(b.ctx, b.request("late"))
	b.must(err)
	_, err = b.up.Send(b.ctx, again, strings.NewReader("файл"))
	b.want("повтор после удаления", err, ErrExpired)
}

// Запись дошла, когда Sweep уже всё убрал: файл удаляет сам отправитель.
func TestLateWrite(t *testing.T) {
	b := setup(t)
	u, err := b.up.Reserve(b.ctx, b.request("op"))
	b.must(err)
	b.mem.Before = func(op, _ string) error {
		if op == "Put" {
			b.mem.Before = nil
			b.expire()
			b.sweep()
		}
		return nil
	}
	_, err = b.up.Send(b.ctx, u, strings.NewReader("файл"))
	b.want("поздняя запись", err, ErrExpired)
	b.check("поздняя запись", 0, 0)
}

// Одна операция, одновременно выполняемая много раз, и два Sweep рядом: запись одна, файл один.
func TestSameTime(t *testing.T) {
	b := setup(t)
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() { _ = b.load("op", "d1", "") }) // проигравшие получают отказ: запись d1 уже есть
	}
	wg.Wait()
	for range 2 {
		wg.Go(func() {
			for more := true; more; {
				var err error
				if more, err = b.up.Sweep(b.ctx); err != nil {
					t.Error(err)
				}
			}
		})
	}
	wg.Wait()
	b.check("одновременно", 1, 1)
}

func TestStuckAndOrphan(t *testing.T) {
	b := setup(t)
	b.up.Tries = 2
	b.want("сбой", b.load("op", "d1", "после записи файла"), errCrash)
	b.mem.Before = func(op, _ string) error { return ErrUnknown }
	b.expire()
	b.sweep()
	left, err := b.up.Backlog(b.ctx)
	b.must(err)
	if left.Stuck != 1 || left.Oldest <= 0 {
		t.Errorf("брошенная загрузка не видна: %+v", left)
	}
	b.mem.Before = nil
	o := b.mem.Objects()[0]
	b.must(b.mem.Protect(b.ctx, o.Key, o.Version, time.Now().Add(time.Hour))) // защитила сама корзина
	u, err := b.up.ByKey(b.ctx, o.Key)
	b.must(err)
	b.must(b.up.Resume(b.ctx, u.ID))
	b.sweep()
	if left, err = b.up.Backlog(b.ctx); err != nil || left.Orphans != 1 || left.Stuck != 0 {
		t.Errorf("защищённый файл без записи не виден: %+v, %v", left, err)
	}
	b.want("нет загрузки", b.up.Resume(b.ctx, "нет"), ErrNoUpload)
}

func TestRelease(t *testing.T) {
	b := setup(t)
	release := func(id, ref string) error {
		return pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error { return Release(b.ctx, tx, id, ref) })
	}
	b.up.Keep = 0
	b.must(b.load("op", "d1", ""))
	u, err := b.up.ByOp(b.ctx, "u1", "op")
	b.must(err)
	_, err = b.up.ByOp(b.ctx, "u2", "op")
	b.want("чужая операция", err, ErrNoUpload)
	b.want("другая запись", release(u.ID, "d2"), ErrNoUpload)
	b.sweep()
	if len(b.mem.Objects()) != 1 {
		t.Error("привязанный файл удалён")
	}
	b.must(release(u.ID, "d1"))
	b.must(release(u.ID, "d1"))
	b.sweep()
	b.must(release(u.ID, "d1"))
	if len(b.mem.Objects()) != 0 {
		t.Error("убранный файл остался")
	}
	b.up.Keep = time.Hour
	b.must(b.load("op2", "d3", ""))
	b.sweep()
	u, err = b.up.ByOp(b.ctx, "u1", "op2")
	b.must(err)
	b.want("под защитой", release(u.ID, "d3"), ErrLocked)
}

// Запись потеряла файл: ReleaseGone отвязывает только пропавшие. Под защитой и чужой журналу файл записи меняться не мешают.
func TestReleaseGone(t *testing.T) {
	b := setup(t)
	b.up.Keep = 0
	gone := func(ref string, was, now []string) error {
		return pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error { return ReleaseGone(b.ctx, tx, ref, was, now) })
	}
	b.must(b.load("op", "d1", ""))
	u, err := b.up.ByOp(b.ctx, "u1", "op")
	b.must(err)
	got, err := b.up.Of(b.ctx, "d1", u.ID)
	b.must(err)
	if got.Key != u.Key {
		t.Error("файл записи:", got)
	}
	_, err = b.up.Of(b.ctx, "d2", u.ID)
	b.want("файл другой записи", err, ErrNoUpload)
	b.must(gone("d1", []string{u.ID}, []string{"x", u.ID}))
	b.must(gone("d2", []string{u.ID}, nil))
	b.sweep()
	if len(b.mem.Objects()) != 1 {
		t.Error("оставшийся в записи или чужой файл удалён")
	}
	b.must(gone("d1", []string{"старый, не через Uploads", u.ID}, nil))
	b.sweep()
	if len(b.mem.Objects()) != 0 {
		t.Error("пропавший файл остался")
	}
	_, err = b.up.Of(b.ctx, "d1", u.ID)
	b.want("удалённый файл", err, ErrNoUpload)

	b.up.Keep = time.Hour
	b.must(b.load("op2", "d3", ""))
	b.sweep()
	u, err = b.up.ByOp(b.ctx, "u1", "op2")
	b.must(err)
	b.must(gone("d3", []string{u.ID}, nil))
	b.sweep()
	if len(b.mem.Objects()) != 1 {
		t.Error("файл под защитой удалён")
	}
	b.must(b.up.Check(b.ctx))
}

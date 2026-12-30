package filert

import (
	"context"
	"errors"
	"io"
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
	for _, q := range []string{"DROP SCHEMA IF EXISTS filert_test CASCADE; CREATE SCHEMA filert_test", Schema, Schema, ChecksSchema, ChecksSchema, "CREATE TABLE docs (id text PRIMARY KEY, file text NOT NULL)"} {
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
	b.must(release(u.ID, "d3")) // ссылку убрать можно, файл — после срока
	b.sweep()
	if len(b.mem.Objects()) != 1 {
		t.Error("файл под защитой удалён")
	}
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

func (b *bench) release(id, ref string) error {
	return pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error { return ReleaseGone(b.ctx, tx, ref, []string{id}, nil) })
}

func (b *bench) upload(op string) Upload {
	b.t.Helper()
	u, err := b.up.ByOp(b.ctx, "u1", op)
	b.must(err)
	return u
}

// later сдвигает сроки строки, будто прошло время.
func (b *bench) later(d time.Duration) {
	b.t.Helper()
	_, err := b.up.DB.Exec(b.ctx, `UPDATE file_uploads SET keep_until = keep_until - $1::interval, bound_at = bound_at - $1::interval,
  released_at = released_at - $1::interval, next_at = least(next_at - $1::interval, now())`, d)
	b.must(err)
}

func (b *bench) state(op, want string, objects int) {
	b.t.Helper()
	b.sweep()
	if u := b.upload(op); u.State != want || len(b.mem.Objects()) != objects {
		b.t.Errorf("%s: %s, файлов %d; ждали %s и %d", op, u.State, len(b.mem.Objects()), want, objects)
	}
}

// Срок хранения действует с привязки, чья бы команда и когда файл ни убрала; после срока отвязанный удаляется, нужный записи — остаётся.
func TestKeep(t *testing.T) {
	bound := func(b *bench) Upload {
		b.must(b.load("op", "d1", ""))
		return b.upload("op")
	}
	t.Run("отвязан до установки защиты", func(t *testing.T) {
		b := setup(t)
		u := bound(b)
		b.must(b.release(u.ID, "d1"))
		_, err := b.up.Of(b.ctx, "d1", u.ID)
		b.want("доступ через запись закрыт сразу", err, ErrNoUpload)
		b.state("op", Protected, 1)
		if !b.mem.Protected(u.Key, u.Version) {
			t.Error("защита не поставлена")
		}
		if left, err := b.up.Backlog(b.ctx); err != nil || left != (Backlog{}) {
			t.Errorf("ждать конца срока — не отставание: %+v, %v", left, err)
		}
		b.later(time.Hour + time.Second)
		b.must(b.mem.Protect(b.ctx, u.Key, u.Version, time.Now().Add(-time.Second))) // и у хранилища срок вышел
		b.state("op", Removed, 0)
	})
	t.Run("отвязан под защитой; другой Keep после перезапуска срок не меняет", func(t *testing.T) {
		b := setup(t)
		u := bound(b)
		b.state("op", Protected, 1)
		until := *b.upload("op").KeepUntil
		b.must(b.release(u.ID, "d1"))
		b.must(b.release(u.ID, "d1"))
		b.up.Keep = 0
		b.state("op", Protected, 1)
		b.up.Keep = time.Minute
		b.state("op", Protected, 1)
		if now := b.upload("op"); !now.KeepUntil.Equal(until) || !now.Released {
			t.Errorf("срок изменился: %v → %v", until, now.KeepUntil)
		}
	})
	t.Run("срок вышел, а файл записи нужен", func(t *testing.T) {
		b := setup(t)
		u := bound(b)
		b.state("op", Protected, 1)
		b.later(2 * time.Hour)
		b.state("op", Protected, 1)
		_, err := b.up.Of(b.ctx, "d1", u.ID)
		b.must(err)
	})
	t.Run("отвязан, пока ставилась защита", func(t *testing.T) {
		for _, lost := range []bool{false, true} { // и если ответ на неё потерян
			b := setup(t)
			u := bound(b)
			b.mem.After = func(op, _ string) error {
				if op != "Protect" {
					return nil
				}
				b.mem.After = nil
				b.must(b.release(u.ID, "d1"))
				if lost {
					return ErrUnknown
				}
				return nil
			}
			b.state("op", Protected, 1)
			if !b.upload("op").Released {
				t.Error("отвязка потеряна")
			}
		}
	})
	t.Run("попытки поставить защиту кончились", func(t *testing.T) {
		b := setup(t)
		b.up.Tries = 2
		u := bound(b)
		b.must(b.release(u.ID, "d1"))
		b.mem.Before = func(op, _ string) error {
			if op == "Protect" {
				return ErrUnknown
			}
			return nil
		}
		b.state("op", Bound, 1)
		if left, _ := b.up.Backlog(b.ctx); left.Stuck != 1 {
			t.Errorf("не видно: %+v", left)
		}
		b.mem.Before = nil
		b.must(b.up.Resume(b.ctx, u.ID))
		b.state("op", Protected, 1)
	})
	t.Run("защиту не успели поставить до конца срока", func(t *testing.T) {
		b := setup(t)
		bound(b)
		b.later(2 * time.Hour)
		if _, err := b.up.Sweep(b.ctx); err == nil || !strings.Contains(err.Error(), "вышел раньше") {
			t.Error("случай должен дойти до журнала:", err)
		}
		b.state("op", Protected, 1)
	})
	t.Run("откат команды не отвязывает", func(t *testing.T) {
		b := setup(t)
		u := bound(b)
		b.want("откат", pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error {
			return errors.Join(ReleaseGone(b.ctx, tx, "d1", []string{u.ID}, nil), errCrash)
		}), errCrash)
		_, err := b.up.Of(b.ctx, "d1", u.ID)
		b.must(err)
	})
	t.Run("без срока", func(t *testing.T) {
		b := setup(t)
		b.up.Keep = 0
		u := bound(b)
		b.state("op", Bound, 1)
		b.must(b.release(u.ID, "d1"))
		b.state("op", Removed, 0)
	})
}

// Uploads.Bind записывает срок в транзакции команды: уборщик с другой настройкой его не меняет. Второй раз операцию не привязать.
func TestBindKeep(t *testing.T) {
	b := setup(t)
	b.want("сбой", b.load("op", "d1", "после записи файла"), errCrash)
	u := b.upload("op")
	bind := func() error {
		return pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error { return b.up.Bind(b.ctx, tx, u.ID, "u1", "docs", "d1") })
	}
	b.must(bind())
	b.want("повтор", bind(), ErrBound)
	b.up.Keep = 0
	b.state("op", Protected, 1)
	if u = b.upload("op"); u.KeepUntil == nil || u.KeepUntil.Sub(*u.BoundAt) != time.Hour {
		t.Errorf("срок: %v от %v", u.KeepUntil, u.BoundAt)
	}
}

// Уборка удаляет только версию, которую положила сама загрузка: ни чужой файл под тем же ключом, ни такой же по байтам.
func TestForeign(t *testing.T) {
	alien := func(b *bench, key, body string) Object {
		c, err := Describe(strings.NewReader(body), 100, "text/plain")
		b.must(err)
		o, err := b.mem.Put(b.ctx, key, strings.NewReader(body), c)
		b.must(err)
		return o
	}
	intact := func(b *bench, o Object, body string) {
		b.t.Helper()
		r, _, err := b.mem.Get(b.ctx, o.Key, o.Version)
		b.must(err)
		if data, _ := io.ReadAll(r); string(data) != body {
			b.t.Errorf("чужой файл: %q", data)
		}
	}
	for what, body := range map[string]string{"другой файл": "чужое", "те же байты": "файл"} {
		t.Run(what, func(t *testing.T) {
			b := setup(t)
			o := alien(b, "legacy", body)
			r := b.request("op")
			r.Key = o.Key
			u, err := b.up.Reserve(b.ctx, r)
			b.must(err)
			_, err = b.up.Send(b.ctx, u, strings.NewReader("файл"))
			b.want("ключ занят", err, ErrExists)
			b.expire()
			b.sweep()
			b.must(b.up.Resume(b.ctx, u.ID)) // и по просьбе человека — не удалит
			b.state("op", Orphan, 1)
			intact(b, o, body)
			if left, err := b.up.Backlog(b.ctx); err != nil || left.Orphans != 1 {
				t.Errorf("не видно: %+v, %v", left, err)
			}
		})
	}
	t.Run("ответ потерян, затем поверх положили чужое", func(t *testing.T) {
		b := setup(t)
		b.mem.After = func(op, _ string) error { b.mem.After = nil; return ErrUnknown }
		b.want("ответ потерян", b.load("op", "d1", ""), ErrUnknown)
		u := b.upload("op")
		b.mem.objs[u.Key] = append(b.mem.objs[u.Key], memObject{Object: Object{Key: u.Key, Version: "чужая", Content: Content{Size: u.Size, SHA256: u.SHA256}}, data: []byte("файл")})
		b.expire()
		b.state("op", Orphan, 2)
	})
	t.Run("версия известна, но подмена случилась между поиском и удалением", func(t *testing.T) {
		b := setup(t)
		b.mem.After = func(op, _ string) error { b.mem.After = nil; return ErrUnknown }
		b.want("ответ потерян", b.load("op", "d1", ""), ErrUnknown)
		u := b.upload("op")
		b.mem.Before = func(op, _ string) error {
			if op == "Delete" {
				b.mem.objs[u.Key] = append(b.mem.objs[u.Key], memObject{Object: Object{Key: u.Key, Version: "чужая"}, data: []byte("x")})
			}
			return nil
		}
		b.expire()
		b.state("op", Removed, 1)
		if b.mem.Objects()[0].Version != "чужая" {
			t.Error("удалена чужая версия")
		}
	})
	t.Run("хранилище без меток", func(t *testing.T) {
		b := setup(t)
		b.up.Store = plain{b.mem}
		b.want("сбой", b.load("op", "d1", "после записи файла"), errCrash)
		b.expire()
		b.state("op", Orphan, 1)
	})
}

// plain — свой адаптер проекта, который о метках не знает.
type plain struct{ *Mem }

func (p plain) Put(ctx context.Context, key string, r io.Reader, c Content) (Object, error) {
	c.Mark = ""
	return p.Mem.Put(ctx, key, r, c)
}

// Таблица 1.97 с её строками: чужое не присвоено, срок прежних привязок — от нынешнего Keep, отвязанное до защиты сначала защищается.
func TestUpgrade(t *testing.T) {
	b := setup(t)
	for _, op := range []string{"key", "removing", "lost"} {
		b.want(op, b.load(op, op, "после записи файла"), errCrash)
	}
	_, err := b.up.DB.Exec(b.ctx, `ALTER TABLE file_uploads DROP COLUMN owned, DROP COLUMN keep_until, DROP COLUMN released_at CASCADE, DROP COLUMN lease, DROP COLUMN input;
UPDATE file_uploads SET key = 'реестр.xlsx' WHERE op = 'key';
UPDATE file_uploads SET state = 'removing', bound_at = now(), ref = 'd' WHERE op = 'removing';
UPDATE file_uploads SET state = 'reserved', version = '' WHERE op = 'lost'`)
	b.must(err)
	if err := b.up.Check(b.ctx); err == nil || !strings.Contains(err.Error(), "filert.Schema") {
		t.Error("прежняя таблица:", err)
	}
	for range 2 {
		_, err = b.up.DB.Exec(b.ctx, Schema)
		b.must(err)
	}
	b.must(b.up.Check(b.ctx))
	if !b.upload("removing").owned || b.upload("key").owned || b.upload("lost").owned {
		t.Error("чья версия, решено неверно")
	}
	for i := range b.mem.objs { // метки до 1.98 не было
		for j := range b.mem.objs[i] {
			b.mem.objs[i][j].Mark = ""
		}
	}
	b.expire()
	b.state("removing", Protected, 3)
	b.state("lost", Orphan, 3)
}

// Два уборщика: итог того, чья загрузка перешла к другому, не записывается.
func TestStaleSweep(t *testing.T) {
	b := setup(t)
	b.up.Lease = time.Hour
	b.must(b.load("op", "d1", ""))
	b.mem.After = func(op, _ string) error {
		b.mem.After = nil
		_, err := b.up.DB.Exec(b.ctx, "UPDATE file_uploads SET lease = 'другой'")
		return err
	}
	_, err := b.up.Sweep(b.ctx)
	b.must(err)
	if u := b.upload("op"); u.State != Bound {
		t.Error("записан итог прежнего уборщика:", u.State)
	}
}

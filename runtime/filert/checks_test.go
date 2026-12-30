package filert

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"specdev/specscript/specrt"
)

// desk — сервис с одной командой «заменить файл документа» и отложенной проверкой: годность решает verdict.
type desk struct {
	*bench
	verdict func(text string) (Verdict, error)
	refuse  error // отказ команды: проба его не видит, если задан позже
	seen    []string
	mu      sync.Mutex
}

func newDesk(t *testing.T) *desk {
	d := &desk{bench: setup(t), verdict: func(string) (Verdict, error) { return Clean(), nil }}
	d.up.Scan = func(_ context.Context, u Upload, f io.Reader) (Verdict, error) {
		b, err := io.ReadAll(f)
		if err != nil {
			return Verdict{}, err
		}
		d.mu.Lock()
		d.seen = append(d.seen, string(b))
		d.mu.Unlock()
		return d.verdict(string(b))
	}
	d.up.Commands = map[string]func(Held) (Attach, error){"Doc.Replace": func(h Held) (Attach, error) {
		var actor string
		err := json.Unmarshal(h.Actor, &actor)
		return d.attach(actor, h.Record), err
	}}
	d.must(d.exec("INSERT INTO docs VALUES ('d1', 'прежний'), ('d2', 'прежний')"))
	d.must(d.up.Check(d.ctx))
	return d
}

func (d *desk) exec(sql string, args ...any) error {
	_, err := d.up.DB.Exec(d.ctx, sql, args...)
	return err
}

func (d *desk) attach(actor, id string) Attach {
	return Attach{Owner: actor, Purpose: "docs/" + id, Max: 100, Types: map[string]string{"text/plain": ""}, Input: func([]byte) error { return nil },
		Run: func(ctx context.Context, u Upload, within func(context.Context, pgx.Tx, string) error) error {
			if d.refuse != nil {
				return d.refuse
			}
			return pgx.BeginFunc(ctx, d.up.DB, func(tx pgx.Tx) error {
				if _, err := tx.Exec(ctx, "UPDATE docs SET file = $2 WHERE id = $1", id, u.ID); err != nil {
					return err
				}
				return within(ctx, tx, id)
			})
		}}
}

func (d *desk) send(key, id, text string) (string, *Pending, error) {
	d.t.Helper()
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	f, _ := m.CreateFormFile("file", "файл.txt")
	_, _ = io.WriteString(f, text)
	_ = m.Close()
	r := httptest.NewRequest(http.MethodPost, "/", &b)
	r.Header.Set("Content-Type", m.FormDataContentType())
	r.Header.Set("Idempotency-Key", key)
	return d.up.AttachLater(httptest.NewRecorder(), r, d.attach("u1", id), Held{Command: "Doc.Replace", Record: id, Actor: json.RawMessage(`"u1"`)})
}

func (d *desk) sent(key, id, text string) Pending {
	d.t.Helper()
	ref, p, err := d.send(key, id, text)
	if err != nil || ref != "" || p == nil {
		d.t.Fatalf("%s: id %q, %+v, %v", text, ref, p, err)
	}
	return *p
}

func (d *desk) steps() {
	d.t.Helper()
	for {
		more, err := d.up.CheckNext(d.ctx)
		d.must(err)
		if !more {
			return
		}
	}
}

func (d *desk) sweep() {
	d.t.Helper()
	for {
		more, err := d.up.Sweep(d.ctx)
		d.must(err)
		if !more {
			return
		}
	}
}

func (d *desk) state(what, id, state, note string) {
	d.t.Helper()
	p, err := d.up.Pending(d.ctx, "u1", id)
	if err != nil || p.State != state || p.Note != note {
		d.t.Errorf("%s: %+v, %v; ждали %s %q", what, p, err, state, note)
	}
}

func (d *desk) file(what, doc, want string) {
	d.t.Helper()
	var got string
	d.must(d.up.DB.QueryRow(d.ctx, "SELECT file FROM docs WHERE id = $1", doc).Scan(&got))
	if got != want {
		d.t.Errorf("%s: в записи файл %q, ждали %q", what, got, want)
	}
}

func TestCheckFlow(t *testing.T) {
	d := newDesk(t)
	d.verdict = func(text string) (Verdict, error) {
		if strings.Contains(text, "вирус") {
			return Bad("найден вирус"), nil
		}
		return Clean(), nil
	}
	good := d.sent("k1", "d1", "договор")
	d.state("до проверки", good.ID, Waiting, "")
	d.file("до проверки", "d1", "прежний")
	if _, err := d.up.Of(d.ctx, "d1", good.ID); !errors.Is(err, ErrNoUpload) {
		t.Errorf("непроверенный файл открывается: %v", err)
	}
	if _, err := d.up.Pending(d.ctx, "u2", good.ID); !errors.Is(err, ErrNoUpload) {
		t.Errorf("чужую загрузку видно: %v", err)
	}
	d.steps()
	d.state("после", good.ID, Applied, "")
	d.file("после", "d1", good.ID)
	if ref, p, err := d.send("k1", "d1", "договор"); ref != "d1" || p != nil || err != nil {
		t.Errorf("повтор выполненного: %q %v %v", ref, p, err)
	}

	bad := d.sent("k2", "d1", "вирус")
	d.steps()
	d.state("заражён", bad.ID, Rejected, "найден вирус")
	d.file("отклонённая замена", "d1", good.ID)
	if p := d.sent("k2", "d1", "вирус"); p.State != Rejected || p.ID != bad.ID {
		t.Errorf("повтор отклонённого: %+v", p)
	}
	d.sweep()
	if p := d.sent("k2", "d1", "вирус"); p.State != Rejected {
		t.Errorf("повтор после уборки: %+v", p)
	}
	if _, _, err := d.send("k2", "d1", "другой"); !errors.Is(err, ErrOpTaken) {
		t.Errorf("тот же ключ с другим файлом: %v", err)
	}
	if n := len(d.mem.Objects()); n != 1 {
		t.Errorf("файлов в хранилище %d, ждали один — принятый", n)
	}
	list, err := d.up.PendingOf(d.ctx, "u1")
	if err != nil || len(list) != 1 || list[0].ID != bad.ID {
		t.Errorf("список приложившего: %+v, %v", list, err)
	}

	// отказ пробы файл не принимает
	d.refuse = specrt.ErrActorNotAllowed
	if _, _, err := d.send("k3", "d1", "договор"); !errors.Is(err, specrt.ErrActorNotAllowed) || len(d.mem.Objects()) != 1 {
		t.Errorf("отказ пробы: %v, файлов %d", err, len(d.mem.Objects()))
	}
}

// Права и состояние — на момент выполнения, а не приёма.
func TestCheckRefusedLater(t *testing.T) {
	d := newDesk(t)
	p := d.sent("k1", "d1", "договор")
	d.refuse = specrt.ErrActorNotAllowed
	d.steps()
	d.state("право отозвано", p.ID, Refused, "ActorNotAllowed")
	d.file("право отозвано", "d1", "прежний")
	d.sweep()
	if n := len(d.mem.Objects()); n != 0 {
		t.Errorf("файл отказанной команды остался: %d", n)
	}

	// временная недоступность — не отказ
	d.refuse = nil
	p = d.sent("k2", "d1", "договор")
	d.refuse = specrt.ErrUnavailable
	if _, err := d.up.CheckNext(d.ctx); err != nil {
		t.Fatal(err)
	}
	if more, err := d.up.CheckNext(d.ctx); !more || !errors.Is(err, specrt.ErrUnavailable) {
		t.Errorf("недоступность: %v %v", more, err)
	}
	d.state("недоступность", p.ID, Passed, "")
	d.refuse = nil
	d.must(d.up.Resume(d.ctx, p.ID))
	d.steps()
	d.state("после недоступности", p.ID, Applied, "")
}

// Ответ внешней проверки: о другой версии и о прежнем файле новый не подтверждает; замены выполняются в порядке приёма.
func TestCheckOutside(t *testing.T) {
	d := newDesk(t)
	d.verdict = func(string) (Verdict, error) { return Later(), nil }
	first, second := d.sent("k1", "d1", "первый"), d.sent("k2", "d1", "второй")
	other := d.sent("k3", "d2", "другая запись")
	d.steps()
	d.steps()
	if len(d.seen) != 3 {
		t.Errorf("проверку спрашивали %d раз, ждали 3", len(d.seen))
	}
	version := func(p Pending) string { u, err := d.up.Get(d.ctx, p.ID); d.must(err); return u.Version }

	d.want("чужая версия", d.up.Decide(d.ctx, second.ID, version(first), Clean()), ErrNoUpload)
	d.want("нет загрузки", d.up.Decide(d.ctx, "нет", version(first), Clean()), ErrNoUpload)
	d.must(d.up.Decide(d.ctx, second.ID, version(second), Clean()))
	d.must(d.up.Decide(d.ctx, other.ID, version(other), Clean()))
	d.steps()
	d.state("вторая ждёт первую", second.ID, Passed, "")
	d.state("другая запись не ждёт", other.ID, Applied, "")
	d.file("вторая ждёт первую", "d1", "прежний")
	d.must(d.up.Decide(d.ctx, first.ID, version(first), Clean()))
	d.steps()
	d.file("последняя замена — вторая", "d1", second.ID)
	d.must(d.up.Decide(d.ctx, first.ID, version(first), Clean()))
	d.want("передумали", d.up.Decide(d.ctx, first.ID, version(first), Bad("поздно")), ErrDecided)

	// первый отклонён — второй выполняется
	a, b := d.sent("k4", "d2", "а"), d.sent("k5", "d2", "б")
	d.must(d.up.Decide(d.ctx, a.ID, version(a), Bad("нет")))
	d.must(d.up.Decide(d.ctx, b.ID, version(b), Clean()))
	d.steps()
	d.file("отклонённая не держит", "d2", b.ID)
}

func TestCheckFailures(t *testing.T) {
	d := newDesk(t)
	down := errors.New("антивирус недоступен")
	d.verdict = func(string) (Verdict, error) { return Verdict{}, down }
	p := d.sent("k1", "d1", "договор")
	if _, err := d.up.CheckNext(d.ctx); !errors.Is(err, down) {
		t.Errorf("сбой проверки: %v", err)
	}
	d.state("сбой проверки", p.ID, Waiting, "")
	d.must(d.exec("UPDATE file_checks SET attempts = 10, next_at = now()"))
	if more, err := d.up.CheckNext(d.ctx); more || err != nil {
		t.Errorf("попытки кончились: %v %v", more, err)
	}
	if b, err := d.up.Backlog(d.ctx); err != nil || b.Checking != 1 || b.CheckStuck != 1 {
		t.Errorf("брошенная проверка не видна: %+v %v", b, err)
	}

	// тот же размер, но другие байты: проверяли бы не то, что приняли
	d.verdict = func(string) (Verdict, error) { return Clean(), nil }
	u, err := d.up.Get(d.ctx, p.ID)
	d.must(err)
	d.mem.objs[u.Key][0].data = []byte("ДОГОВОР")
	d.must(d.up.Resume(d.ctx, p.ID))
	if _, err := d.up.CheckNext(d.ctx); !errors.Is(err, ErrIntegrity) {
		t.Errorf("подменённое содержимое: %v", err)
	}
	d.file("подменённое содержимое", "d1", "прежний")

	// ответа не дождались
	d.must(d.exec("UPDATE file_uploads SET expires_at = now()"))
	d.steps()
	d.state("срок вышел", p.ID, Expired, "")
	d.want("ответ после срока", d.up.Decide(d.ctx, p.ID, u.Version, Clean()), ErrExpired)
	d.sweep()
	if n := len(d.mem.Objects()); n != 0 {
		t.Errorf("файл с вышедшим сроком остался: %d", n)
	}

	// база отказала после загрузки файла: повтор того же запроса продолжает, второго файла нет
	d.must(d.exec("ALTER TABLE file_checks RENAME TO gone"))
	if _, _, err := d.send("k2", "d1", "сбой базы"); err == nil {
		t.Error("отложить не удалось, а запрос принят")
	}
	d.must(d.exec("ALTER TABLE gone RENAME TO file_checks"))
	p = d.sent("k2", "d1", "сбой базы")
	d.steps()
	d.state("повтор после сбоя базы", p.ID, Applied, "")
	if n := len(d.mem.Objects()); n != 1 {
		t.Errorf("после повтора файлов %d, ждали 1", n)
	}

	// таблицы нет — сервис не запускается; без отложенной проверки она не нужна
	d.must(d.exec("DROP TABLE file_checks"))
	if err := d.up.Check(d.ctx); err == nil || !strings.Contains(err.Error(), "ChecksSchema") {
		t.Errorf("нет таблицы проверок: %v", err)
	}
	d.up.Scan = nil
	d.must(d.up.Check(d.ctx))
	if ref, p, err := d.send("k9", "d1", "сразу"); ref != "d1" || p != nil || err != nil {
		t.Errorf("без отложенной проверки: %q %v %v", ref, p, err)
	}
}

// Гибель процесса и несколько экземпляров: каждая команда выполняется один раз.
func TestCheckRace(t *testing.T) {
	d := newDesk(t)
	var ids []string
	for i := range 12 {
		ids = append(ids, d.sent(fmt.Sprint("k", i), []string{"d1", "d2"}[i%2], fmt.Sprint("файл ", i)).ID)
	}
	// один взял проверку и погиб: его срок вышел, ответ опоздал
	lost, err := d.up.takeCheck(d.ctx)
	d.must(err)
	d.must(d.exec("UPDATE file_checks SET next_at = now()"))
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			for until := time.Now().Add(20 * time.Second); time.Now().Before(until); {
				more, err := d.up.CheckNext(d.ctx)
				if err != nil {
					t.Error(err)
					return
				}
				var open int
				if !more && d.up.DB.QueryRow(d.ctx, "SELECT count(*) FROM file_checks WHERE state IN ('waiting', 'passed')").Scan(&open) == nil && open == 0 {
					return
				}
			}
			t.Error("не закончили")
		})
	}
	wg.Wait()
	d.must(d.up.look(d.ctx, lost)) // опоздавший ничего не меняет
	for i, id := range ids {
		d.state(fmt.Sprint("файл ", i), id, Applied, "")
	}
	d.file("последний в d1", "d1", ids[10])
	d.file("последний в d2", "d2", ids[11])

	// одинаковые запросы одновременно — одна команда
	var got [4]string
	for i := range got {
		wg.Go(func() { _, p, err := d.send("same", "d1", "одно и то же"); d.must(err); got[i] = p.ID })
	}
	wg.Wait()
	if len(slices.Compact(got[:])) != 1 {
		t.Errorf("загрузок больше одной: %v", got)
	}
}

func TestAudit(t *testing.T) {
	b := setup(t)
	keep := func(op string) Upload {
		u, err := b.up.Reserve(b.ctx, b.request(op))
		b.must(err)
		u, err = b.up.Send(b.ctx, u, strings.NewReader("файл"))
		b.must(err)
		return u
	}
	_, lost, changed, last := keep("a"), keep("b"), keep("c"), keep("d")
	b.must(b.mem.Delete(b.ctx, lost.Key, lost.Version))
	b.mem.objs[changed.Key][0].data = []byte("ФАЙЛ") // тот же размер, сумма в сведениях прежняя
	before := b.mem.Objects()
	run := func(limit int, budget int64) (kinds map[string]string, files int64) {
		t.Helper()
		kinds = map[string]string{}
		for after, first := "", true; first || after != ""; first = false {
			got, err := b.up.Audit(b.ctx, after, limit, budget)
			b.must(err)
			for _, f := range got.Findings {
				kinds[f.Upload.ID] = f.Kind
			}
			after, files = got.Next, files+got.Files
		}
		return kinds, files
	}
	if k, n := run(3, 1<<20); n != 4 || len(k) != 2 || k[lost.ID] != Lost || k[changed.ID] != Mismatch {
		t.Errorf("с чтением: %v, %d", k, n)
	}
	if k, _ := run(100, 0); len(k) != 1 || k[lost.ID] != Lost {
		t.Errorf("без чтения: %v", k)
	}
	if k, _ := run(100, 1); len(k) != 4 || k[last.ID] != Unread {
		t.Errorf("бюджет меньше файла: %v", k)
	}
	b.mem.Before = func(op, _ string) error {
		if op == "Stat" {
			return ErrUnknown
		}
		return nil
	}
	got, err := b.up.Audit(b.ctx, "", 100, 0)
	b.must(err)
	if got.Files != 0 || len(got.Findings) != 1 || got.Findings[0].Kind != Unavailable {
		t.Errorf("хранилище не отвечает: %+v", got)
	}
	b.mem.Before = nil
	if len(b.mem.Objects()) != len(before) {
		t.Error("сверка изменила хранилище")
	}

	c := b.request("x").Content
	_, err = b.mem.Put(b.ctx, "чужой/1", strings.NewReader("файл"), c)
	b.must(err)
	keys, next, err := b.up.Unknown(b.ctx, "", "", 100)
	if err != nil || next != "" || !slices.Equal(keys, []string{"чужой/1"}) {
		t.Errorf("неизвестные ключи: %v, %q, %v", keys, next, err)
	}
}

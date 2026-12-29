package callrt

import (
	"context"
	"errors"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type bench struct {
	t    *testing.T
	ctx  context.Context
	j    *Journal
	at   atomic.Int64
	sent atomic.Int64 // запросов у чужого сервиса
}

// both — случай на журнале в памяти и, если есть база, в Postgres: правила одни.
func both(t *testing.T, fn func(t *testing.T, setup func() *bench)) {
	bare := func(t *testing.T) *bench {
		b := &bench{t: t, ctx: context.Background()}
		b.at.Store(time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC).UnixNano())
		b.j = &Journal{Kind: "письмо", Now: func() time.Time { return time.Unix(0, b.at.Load()).UTC() }}
		return b
	}
	t.Run("память", func(t *testing.T) { fn(t, func() *bench { return bare(t) }) })
	t.Run("Postgres", func(t *testing.T) {
		url := os.Getenv("SPEC_PG_URL")
		if url == "" {
			t.Skip("нет SPEC_PG_URL (scripts/pg.sh)")
		}
		cfg, err := pgxpool.ParseConfig(url)
		if err != nil {
			t.Fatal(err)
		}
		cfg.ConnConfig.RuntimeParams["search_path"] = "callrt_test" // своя схема: рядом идут тесты других пакетов
		db, err := pgxpool.NewWithConfig(context.Background(), cfg)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(db.Close)
		fn(t, func() *bench {
			b := bare(t)
			b.j.DB = db
			for _, q := range []string{"DROP SCHEMA IF EXISTS callrt_test CASCADE; CREATE SCHEMA callrt_test", Schema, Schema} {
				if _, err := db.Exec(b.ctx, q); err != nil {
					t.Fatal(err)
				}
			}
			return b
		})
	})
}

func (b *bench) skip(d time.Duration) { b.at.Add(int64(d)) }

func (b *bench) must(err error) {
	b.t.Helper()
	if err != nil {
		b.t.Fatal(err)
	}
}

func (b *bench) tx(fn func(tx pgx.Tx) error) error {
	if b.j.DB == nil {
		return fn(nil)
	}
	return pgx.BeginFunc(b.ctx, b.j.DB, fn)
}

func (b *bench) begin(decision string) (t Ticket) {
	b.t.Helper()
	b.must(b.tx(func(tx pgx.Tx) (err error) { t, err = b.j.Begin(b.ctx, tx, "1", decision); return err }))
	return t
}

func (b *bench) run(t Ticket, answer string, err error) (Ticket, error) {
	return b.j.Run(b.ctx, t, func(context.Context) (string, error) { b.sent.Add(1); return answer, err })
}

// now — билет нынешнего состояния, как его прочитает обход Pending или Open.
func (b *bench) now(ref string) Ticket {
	b.t.Helper()
	r, _, err := b.j.Get(b.ctx, ref)
	b.must(err)
	return r.Ticket()
}

func (b *bench) ask(decision string) {
	b.t.Helper()
	t := b.now("1")
	b.must(b.tx(func(tx pgx.Tx) error { return b.j.Asked(b.ctx, tx, t, decision) }))
}

func (b *bench) step(what string, got Ticket, want Step) Ticket {
	b.t.Helper()
	if got.Step != want {
		b.t.Fatalf("%s: шаг %d (%s), ждали %d", what, got.Step, got.Reason, want)
	}
	return got
}

func (b *bench) sentOnly(n int64) {
	b.t.Helper()
	if got := b.sent.Load(); got != n {
		b.t.Fatalf("чужой сервис получил запросов %d, ждали %d", got, n)
	}
}

var (
	refused = NotSent(errors.New("550 нет такого ящика"))
	lost    = errors.New("связь оборвалась")
)

func TestAnswer(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		k := b.step("первый раз", b.begin("d1"), Send)
		b.step("второй обработчик", b.begin("d1"), Wait)
		r, err := b.run(k, "117", nil)
		b.must(err)
		if b.step("ответ", r, Answer); r.Answer != "117" {
			t.Fatal(r.Answer)
		}
		if again := b.step("сервис остановился до команды", b.begin("d1"), Answer); again.Answer != "117" {
			t.Fatal(again.Answer)
		}
		if p, err := b.j.Pending(b.ctx); err != nil || len(p) != 1 || p[0].Answer != "117" {
			t.Fatal(p, err)
		}
		answered := b.now("1")
		b.must(b.tx(func(tx pgx.Tx) error { return b.j.Done(b.ctx, tx, answered) }))
		b.step("повтор события", b.begin("d1"), Wait)
		if p, err := b.j.Pending(b.ctx); err != nil || len(p) != 0 {
			t.Fatal(p, err)
		}
		b.sentOnly(1)
		b.step("новое решение после ответа", b.begin("d2"), Send)
	})
}

// Неизвестный исход: сам не повторяет никогда; решение до передачи человеку её не заменяет; после — одна отправка.
func TestUnknown(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		r, err := b.run(b.begin("d1"), "", lost)
		b.must(err)
		b.step("связь оборвалась", r, Ask)
		b.skip(1000 * time.Hour)
		b.step("сервис остановился, не передав", b.begin("d1"), Ask)
		b.step("решение, пока человек не знал", b.begin("d2"), Ask)
		b.ask("d2")
		b.step("прежнее решение", b.begin("d2"), Ask)
		b.sentOnly(1)
		b.step("решил заново", b.begin("d3"), Send)
	})
}

// Без метки решения: запись, переданная человеку, вернулась в очередь — значит, он решил.
func TestReturnIsDecision(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		_, err := b.run(b.begin(""), "", lost)
		b.must(err)
		b.step("не передана", b.begin(""), Ask)
		b.ask("")
		b.step("вернулась", b.begin(""), Send)
		b.step("второй обработчик", b.begin(""), Wait)
	})
}

// Обработчик погиб: исход неизвестен. Ожил с ответом — ответ принят, пока обращение не взял другой.
func TestLease(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		k := b.begin("d1")
		b.skip(5*time.Minute - time.Second)
		b.step("срок не вышел", b.begin("d1"), Wait)
		b.skip(time.Second)
		b.step("срок вышел", b.begin("d1"), Ask)
		b.ask("d1")
		r, err := b.run(k, "117", nil)
		b.must(err)
		b.step("ответ опоздал", r, Answer)
		b.step("второго запроса нет", b.begin("d2"), Answer)
		b.sentOnly(1)

		b = setup()
		k = b.begin("d1")
		b.skip(time.Hour)
		b.begin("d1")
		b.ask("d1")
		b.step("взял другой", b.begin("d2"), Send)
		for _, e := range []error{nil, lost, refused} {
			if _, err := b.run(k, "117", e); !errors.Is(err, ErrSuperseded) || e == nil && !strings.Contains(err.Error(), "117") {
				t.Fatalf("прежний обработчик с итогом %v: %v", e, err)
			}
		}
		if r, _, _ := b.j.Get(b.ctx, "1"); r.State != Sending {
			t.Fatalf("итог прежнего обработчика изменил новое обращение: %s", r.State)
		}
		sending := b.now("1")
		if err := b.tx(func(tx pgx.Tx) error { return b.j.Asked(b.ctx, tx, sending, "d1") }); !errors.Is(err, ErrSuperseded) {
			t.Fatalf("передать человеку то, что уже отправляют: %v", err)
		}
	})
}

func TestRetries(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		b.j.Tries = 3
		for i, pause := range []time.Duration{time.Minute, 2 * time.Minute} {
			r, err := b.run(b.begin("d1"), "", refused)
			b.must(err)
			if b.step("отказ", r, Wait); r.Reason != "550 нет такого ящика" {
				t.Fatal(r.Reason)
			}
			b.skip(pause - time.Second)
			b.step("пауза", b.begin("d1"), Wait)
			b.skip(time.Second)
			b.sentOnly(int64(i + 1))
		}
		r, err := b.run(b.begin("d1"), "", refused)
		b.must(err)
		b.step("третий отказ", r, Ask)
		b.skip(time.Hour)
		b.step("сервис остановился, не передав", b.begin("d1"), Ask)
		b.ask("d1")
		b.sentOnly(3)
		r, err = b.run(b.begin("d2"), "", refused)
		b.must(err)
		b.step("новое решение — новый счёт", r, Wait)
		b.step("и новое решение не ждёт паузы", b.begin("d3"), Send)

		b = setup()
		b.j.Limit = 24 * time.Hour
		for n := 0; ; n++ {
			k := b.begin("d1")
			if k.Step == Ask {
				if n < 40 || n > 60 || b.sent.Load() != int64(n) {
					t.Fatalf("запросов за сутки %d", n)
				}
				break
			}
			r, err := b.run(b.step("ещё не сутки", k, Send), "", refused)
			b.must(err)
			if r.Step == Wait {
				rec, _, _ := b.j.Get(b.ctx, "1")
				b.at.Store(rec.NextAt.UnixNano())
			}
		}
	})
}

// Человек решил отправить снова, а получатель узнавать повторы не обещал: ключ всё равно прежний — вдруг узнаёт.
func TestKeyAfterAsk(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		k := b.begin("d1")
		asked, err := b.run(k, "", lost)
		b.must(err)
		b.step("ответ потерян", asked, Ask)
		b.must(b.tx(func(tx pgx.Tx) error { return b.j.Asked(b.ctx, tx, asked, "d1") }))
		again := b.step("отправить снова", b.begin("d2"), Send)
		if k.Key == "" || again.Key != k.Key {
			t.Fatalf("первый запрос мог дойти, а ключ сменился: %q, %q", k.Key, again.Key)
		}
		answered, err := b.run(again, "117", nil)
		b.must(err)
		b.must(b.tx(func(tx pgx.Tx) error { return b.j.Done(b.ctx, tx, answered) }))
		if next := b.step("решение после ответа", b.begin("d3"), Send); next.Key == k.Key {
			t.Fatal("новому запросу нужен новый ключ")
		}
	})
}

// Получатель узнаёт повтор по ключу: потерянный ответ и гибель обработчика — обычный повтор с тем же ключом.
func TestRepeatable(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		b.j.Repeatable = true
		k := b.begin("d1")
		r, err := b.run(k, "", lost)
		b.must(err)
		b.step("ответ потерян", r, Wait)
		b.skip(time.Minute)
		second := b.step("повтор", b.begin("d1"), Send)
		b.skip(time.Hour)
		third := b.step("обработчик погиб", b.begin("d1"), Send)
		if k.Key == "" || second.Key != k.Key || third.Key != k.Key {
			t.Fatalf("ключи: %q, %q, %q", k.Key, second.Key, third.Key)
		}
		_, err = b.run(third, "", refused) // эта попытка не дошла, но первая могла
		b.must(err)
		n := b.step("решение, пока ответа нет", b.begin("d2"), Send)
		if n.Key != k.Key {
			t.Fatal("первый запрос мог выполниться, а у решения другой ключ: получатель выполнит второй")
		}
		_, err = b.run(n, "117", nil)
		b.must(err)
		answered := b.now("1")
		b.must(b.tx(func(tx pgx.Tx) error { return b.j.Done(b.ctx, tx, answered) }))
		n = b.step("решение после ответа", b.begin("d3"), Send)
		if n.Key == k.Key {
			t.Fatal("новому запросу нужен новый ключ")
		}
		_, err = b.run(n, "", refused)
		b.must(err)
		if after := b.step("решение после отказа", b.begin("d4"), Send); after.Key == n.Key {
			t.Fatal("прежний запрос точно не выполнен: получатель мог запомнить отказ под прежним ключом")
		}
	})
}

// Сервис останавливают посреди запроса: итог записан.
func TestShutdown(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		k := b.begin("d1")
		ctx, stop := context.WithCancel(b.ctx)
		r, err := b.j.Run(ctx, k, func(context.Context) (string, error) { stop(); return "", ctx.Err() })
		b.must(err)
		b.step("остановка", r, Ask)
		if r, _, err := b.j.Get(b.ctx, "1"); err != nil || r.State != Unknown {
			t.Fatal(r.State, err)
		}
	})
}

func TestDrop(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		_, err := b.run(b.begin("d1"), "117", nil)
		b.must(err)
		b.must(b.j.Drop(b.ctx, b.now("1"), "запись отменена"))
		b.step("ответ не нужен", b.begin("d1"), Wait)
		if r, found, err := b.j.Get(b.ctx, "1"); err != nil || !found || r.Answer != "117" || r.Error != "запись отменена" {
			t.Fatal(r, found, err)
		}
		if _, found, err := b.j.Get(b.ctx, "2"); found || err != nil {
			t.Fatal("обращения не было:", found, err)
		}
	})
}

// Двадцать обработчиков разом, часы — базы: отправляет один, и в первый раз, и после решения человека.
func TestRace(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		b.j.Now = nil
		all := func(decision string) {
			var wg sync.WaitGroup
			for range 20 {
				wg.Go(func() {
					var k Ticket
					if err := b.tx(func(tx pgx.Tx) (err error) { k, err = b.j.Begin(b.ctx, tx, "1", decision); return err }); err != nil {
						t.Error(err)
					} else if k.Step == Send {
						if _, err := b.run(k, "", lost); err != nil {
							t.Error(err)
						}
					}
				})
			}
			wg.Wait()
		}
		all("d1")
		b.sentOnly(1)
		b.ask("d1")
		all("d2")
		b.sentOnly(2)
	})
}

// Что ждёт, сколько, почему и что дальше: Next говорит то же, что ответил бы Begin.
func TestOpen(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		add := func(ref string, answer string, err error) {
			var k Ticket
			b.must(b.tx(func(tx pgx.Tx) (e error) { k, e = b.j.Begin(b.ctx, tx, ref, "d1"); return e }))
			if ref == "в пути" {
				return
			}
			_, e := b.run(k, answer, err)
			b.must(e)
		}
		for _, c := range []struct {
			ref, answer string
			err         error
		}{{"в пути", "", nil}, {"отказ", "", refused}, {"ответ", "117", nil}, {"неясно", "", lost}, {"у человека", "", lost}, {"готово", "118", nil}} {
			add(c.ref, c.answer, c.err)
			b.skip(time.Second)
		}
		ready, human := b.now("готово"), b.now("у человека")
		b.must(b.tx(func(tx pgx.Tx) error {
			return errors.Join(b.j.Done(b.ctx, tx, ready), b.j.Asked(b.ctx, tx, human, "d1"))
		}))
		check := func(want map[string]Step) {
			t.Helper()
			open, err := b.j.Open(b.ctx, 100)
			b.must(err)
			if len(open) != len(want) || open[0].Ref != "в пути" {
				t.Fatalf("незавершённые: %+v", open)
			}
			for _, r := range open {
				next := b.j.Next(r, b.j.Now())
				var k Ticket
				rollback := errors.New("только посмотреть")
				if b.j.DB != nil {
					if err := b.tx(func(tx pgx.Tx) (e error) { k, e = b.j.Begin(b.ctx, tx, r.Ref, "d1"); return errors.Join(e, rollback) }); !errors.Is(err, rollback) {
						t.Fatal(err)
					}
				} else {
					k.Step = next
				}
				if next != want[r.Ref] || k.Step != next {
					t.Errorf("%s: Next %d, Begin %d, ждали %d", r.Ref, next, k.Step, want[r.Ref])
				}
			}
		}
		check(map[string]Step{"в пути": Wait, "отказ": Wait, "ответ": Answer, "неясно": Ask, "у человека": Ask})
		b.skip(time.Hour)
		check(map[string]Step{"в пути": Ask, "отказ": Send, "ответ": Answer, "неясно": Ask, "у человека": Ask})
		if open, err := b.j.Open(b.ctx, 2); err != nil || len(open) != 2 {
			t.Fatal(open, err)
		}
	})
}

// Контроль: журнал утрачен — второй запрос уходит. Один запрос в остальных тестах — заслуга журнала, а не стенда.
func TestLostJournal(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		_, err := b.run(b.begin("d1"), "", lost)
		b.must(err)
		b.step("журнал цел", b.begin("d1"), Ask)
		b.sentOnly(1)
		if b.j.DB == nil {
			b.j.mem = nil
		} else if _, err := b.j.DB.Exec(b.ctx, "DELETE FROM external_calls"); err != nil {
			t.Fatal(err)
		}
		_, err = b.run(b.step("журнал утрачен", b.begin("d1"), Send), "", lost)
		b.must(err)
		b.sentOnly(2)
	})
}

// Билет прежней попытки новую не закрывает, в каком бы состоянии она ни была; билет нынешней применяется ровно один раз.
func TestStale(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		for _, decisions := range [][2]string{{"A", "B"}, {"", ""}} { // во втором случае решения друг от друга не отличить
			for name, second := range map[string]error{"ответ": nil, "неизвестно": lost, "отказ": refused, "в пути": errors.New("не отправлять")} {
				b := setup()
				b.j.Repeatable = decisions[0] != "" // ключ получателя при новом решении может остаться прежним
				_, err := b.run(b.begin(decisions[0]), "ответ A", nil)
				b.must(err)
				old, _, err := b.j.Get(b.ctx, "1") // два обработчика прочитали один и тот же ответ
				b.must(err)
				b.must(b.tx(func(tx pgx.Tx) error { return b.j.Done(b.ctx, tx, old.Ticket()) }))
				if decisions[0] == "" { // запись вернул в очередь человек: в журнале — «передано ему»
					b.edit("asked")
				}
				k := b.step("новое решение", b.begin(decisions[1]), Send)
				if name != "в пути" {
					_, err = b.run(k, "ответ B", second)
					b.must(err)
				}
				before, _, err := b.j.Get(b.ctx, "1")
				b.must(err)
				for what, fn := range map[string]func(tx pgx.Tx) error{
					"Done":          func(tx pgx.Tx) error { return b.j.Done(b.ctx, tx, old.Ticket()) },
					"Asked":         func(tx pgx.Tx) error { return b.j.Asked(b.ctx, tx, old.Ticket(), decisions[0]) },
					"Drop":          func(pgx.Tx) error { return b.j.Drop(b.ctx, old.Ticket(), "устарело") },
					"без билета":    func(tx pgx.Tx) error { return b.j.Done(b.ctx, tx, Ticket{Ref: "1"}) },
					"Drop без него": func(pgx.Tx) error { return b.j.Drop(b.ctx, Ticket{Ref: "1"}, "") },
				} {
					if err := b.tx(fn); !errors.Is(err, ErrSuperseded) {
						t.Errorf("%s, вторая попытка — %s: %v", what, name, err)
					}
				}
				after, _, err := b.j.Get(b.ctx, "1")
				b.must(err)
				if before.State != after.State || before.Answer != after.Answer || before.Error != after.Error || before.Decision != after.Decision {
					t.Errorf("%s: билет прежней попытки изменил новую: %+v → %+v", name, before, after)
				}
				if name != "ответ" {
					continue
				}
				p, err := b.j.Pending(b.ctx)
				b.must(err)
				if len(p) != 1 || p[0].Answer != "ответ B" {
					t.Fatalf("ответ B не виден: %+v", p)
				}
				done := func(tx pgx.Tx) error { return b.j.Done(b.ctx, tx, p[0].Ticket()) }
				b.must(b.tx(done))
				if err := b.tx(done); !errors.Is(err, ErrSuperseded) {
					t.Errorf("ответ B принят дважды: %v", err)
				}
			}
		}
	})
}

// Обработчик взял повтор того же решения: билет предыдущей попытки не передаст человеку то, что снова отправляется.
func TestStaleAttempt(t *testing.T) {
	both(t, func(t *testing.T, setup func() *bench) {
		b := setup()
		_, err := b.run(b.begin("d1"), "", refused)
		b.must(err)
		first := b.now("1")
		b.skip(time.Minute)
		_, err = b.run(b.step("повтор", b.begin("d1"), Send), "", refused)
		b.must(err)
		if err := b.tx(func(tx pgx.Tx) error { return b.j.Asked(b.ctx, tx, first, "d1") }); !errors.Is(err, ErrSuperseded) {
			t.Fatal(err)
		}
	})
}

func (b *bench) edit(state string) {
	b.t.Helper()
	if b.j.DB == nil {
		r := b.j.mem["1"]
		r.State = state
		b.j.mem["1"] = r
		return
	}
	_, err := b.j.DB.Exec(b.ctx, "UPDATE external_calls SET state = $1", state)
	b.must(err)
}

package impl_test

// Журнал внешних обращений (callrt) вместе с командой: ответ чужого сервиса и запись меняются одной транзакцией. Пример — docs/calls.md.

import (
	"context"
	"errors"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/callrt"
	"specdev/specscript/specrt"
)

func TestCallAnswerWithCommand(t *testing.T) {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	st, ctx := pg.ForTest(t, url), t.Context()
	owner, err := pgxpool.New(ctx, url) // таблицу создаёт владелец базы, как миграция; тест работает под lab_app
	if err != nil {
		t.Fatal(err)
	}
	defer owner.Close()
	var schema string
	if err := st.DB().QueryRow(ctx, "SELECT current_schema()").Scan(&schema); err != nil {
		t.Fatal(err)
	}
	if _, err := owner.Exec(ctx, "SET search_path TO "+schema+"; DROP TABLE IF EXISTS external_calls;"+callrt.Schema+"GRANT SELECT, INSERT, UPDATE ON external_calls TO lab_app; RESET search_path"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = owner.Exec(context.Background(), "DROP TABLE "+schema+".external_calls") })

	st.PutWorkCalendar(domain.SampleWorkCalendar(domain.CalendarStatusActive))
	svc := domain.NewService(st, pg.NewIDs(st.DB()), impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	svc.SetClock(specrt.FixedClock("2026-11-02T07:00:00Z")) // календарь образца — только на 2026 год
	opened, err := svc.OpenTicket(ctx, domain.ActorClerk, domain.OpenTicketInput{Name: "АО «Лён»", Hours: 8})
	if err != nil {
		t.Fatal(err)
	}
	id := opened.Created[0].ID
	calls := &callrt.Journal{DB: st.DB(), Kind: "разнарядка"}
	begin := func() (k callrt.Ticket) {
		t.Helper()
		if err := svc.UOW.Do(ctx, func(st domain.Store) (err error) {
			if _, err = st.Tickets().Get(ctx, id); err != nil { // запись — под блокировкой
				return err
			}
			k, err = calls.Begin(ctx, pg.Tx(st), id, "")
			return err
		}); err != nil {
			t.Fatal(err)
		}
		return k
	}
	accept := func(k callrt.Ticket, fail error) error { // билет — тот, из которого взят ответ
		cctx := svc.WithinCommand(ctx, func(ctx context.Context, st domain.Store, _ *specrt.Outcome) error {
			return errors.Join(calls.Done(ctx, pg.Tx(st), k), fail)
		})
		_, err := svc.Allocate(cctx, domain.ActorClerk, id, domain.AllocateInput{})
		return err
	}

	sent := 0
	k, err := calls.Run(ctx, begin(), func(context.Context) (string, error) { sent++; return "117", nil })
	if err != nil || k.Step != callrt.Answer {
		t.Fatal(k, err)
	}
	crash := errors.New("сбой до фиксации")
	if err := accept(k, crash); !errors.Is(err, crash) {
		t.Fatal(err)
	}
	if got, _ := svc.GetTicket(ctx, id); got.Status != domain.TicketStatusNew {
		t.Fatalf("команда откатилась, а запись — %s", got.Status)
	}
	if k = begin(); k.Step != callrt.Answer || k.Answer != "117" {
		t.Fatalf("после сбоя ответ потерян: %+v", k)
	}
	if err := accept(callrt.Ticket{Ref: id}, nil); !errors.Is(err, callrt.ErrSuperseded) {
		t.Fatal("чужой билет:", err)
	}
	if got, _ := svc.GetTicket(ctx, id); got.Status != domain.TicketStatusNew {
		t.Fatal("устаревший итог изменил запись:", got.Status)
	}
	if err := accept(k, nil); err != nil {
		t.Fatal(err)
	}
	if k = begin(); k.Step != callrt.Wait || sent != 1 {
		t.Fatalf("после приёма: шаг %d, запросов %d", k.Step, sent)
	}
}

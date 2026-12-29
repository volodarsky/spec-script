package impl_test

// Хронология объекта (JournalOf): команды над ним и команда, которая его создала; объект — агрегат и id
// (при числовых ключах id заявки и подзадачи совпадают — чужие записи не попадают). В памяти и в Postgres.

import (
	"context"
	"os"
	"testing"

	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/specrt"
)

func checkJournalOf(t *testing.T, uow domain.UnitOfWork, ids specrt.IDs) {
	t.Helper()
	ctx := context.Background()
	svc := domain.NewService(uow, ids, impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	created := func(o specrt.Outcome, agg string) string {
		for _, r := range o.Created {
			if r.Aggregate == agg {
				return r.ID
			}
		}
		t.Fatalf("не создан %s: %+v", agg, o.Created)
		return ""
	}
	open := func(title string) string {
		o, err := svc.Open(ctx, domain.ActorClerk, domain.OpenInput{Title: title, UnitIds: []string{}, Tags: []string{}, Kind: domain.CaseKindRequest, InChannel: domain.InChannelMail})
		if err != nil {
			t.Fatal(err)
		}
		return created(o, "Case")
	}
	c1, c2 := open("Первая"), open("Вторая")
	o, err := svc.AddTask(ctx, domain.ActorClerk, c1, domain.AddTaskInput{Note: "позвонить", DueOn: "2026-11-20"})
	if err != nil {
		t.Fatal(err)
	}
	task := created(o, "Task")
	if _, err := svc.AddTask(ctx, domain.ActorClerk, c2, domain.AddTaskInput{Note: "чужая", DueOn: "2026-11-20"}); err != nil {
		t.Fatal(err)
	}
	commands := func(refs ...specrt.Ref) []string {
		t.Helper()
		es, err := svc.JournalOf(ctx, refs, 0, 0)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, e := range es {
			out = append(out, e.Command+" "+e.Aggregate+" "+e.AggregateID)
		}
		return out
	}
	// действие над дочерним объектом (подзадача ссылается на заявку полем @ref): id подзадачи заявке знать не нужно
	if _, err := svc.Finish(ctx, domain.ActorClerk, task, domain.FinishInput{}); err != nil {
		t.Fatal(err)
	}
	// заявка: открыта, добавлена подзадача, подзадача выполнена — в её хронологии все три (по ссылке подзадачи)
	if got := commands(specrt.Ref{Aggregate: "Case", ID: c1}); len(got) != 3 || got[0] != "Open Case "+c1 || got[1] != "AddTask Case "+c1 || got[2] != "Finish Task "+task {
		t.Errorf("хронология заявки %s: %v", c1, got)
	}
	// подзадача: создана командой заявки (created) и выполнена — не записи заявки с тем же id
	if got := commands(specrt.Ref{Aggregate: "Task", ID: task}); len(got) != 2 || got[0] != "AddTask Case "+c1 || got[1] != "Finish Task "+task {
		t.Errorf("хронология подзадачи %s: %v", task, got)
	}
	// несколько объектов сразу — по порядку журнала, без повторов
	all := commands(specrt.Ref{Aggregate: "Case", ID: c1}, specrt.Ref{Aggregate: "Task", ID: task})
	if len(all) != 3 {
		t.Errorf("заявка и подзадача вместе: %v", all)
	}
	// чужая заявка — без подзадачи первой
	if got := commands(specrt.Ref{Aggregate: "Case", ID: c2}); len(got) != 2 {
		t.Errorf("хронология второй заявки: %v", got)
	}
	es, _ := svc.JournalOf(ctx, []specrt.Ref{{Aggregate: "Case", ID: c1}}, 0, 1)
	next, _ := svc.JournalOf(ctx, []specrt.Ref{{Aggregate: "Case", ID: c1}}, es[0].ID, 0)
	if len(es) != 1 || len(next) != 2 || next[0].Command != "AddTask" {
		t.Errorf("страницы: %+v / %+v", es, next)
	}
	if got := commands(); len(got) != 0 {
		t.Errorf("без объектов — пусто: %v", got)
	}
}

func TestJournalOfMemory(t *testing.T) { checkJournalOf(t, domain.NewMemStore(), specrt.UUIDs{}) }

func TestJournalOfPostgres(t *testing.T) {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	f := pg.ForTest(t, url)
	checkJournalOf(t, f.Store, pg.NewIDs(f.DB())) // id — из базы, как в сервисе
}

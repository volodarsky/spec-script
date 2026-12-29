package impl_test

// L-52: ключ запроса (specrt.WithRequestKey) — в записи журнала: и успешной команды, и отказа; в памяти и в Postgres.
// L-60: повтор запроса по ключу — итог первого выполнения.

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"

	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/specrt"
)

func checkRequestKeys(t *testing.T, uow domain.UnitOfWork, journal func() []specrt.JournalEntry) {
	t.Helper()
	svc := domain.NewService(uow, specrt.DerivedIDs{}, impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	in := domain.CreateCaseTypeInput{Code: "tax", Title: "Налоги", SortOrder: 1}
	if _, err := svc.CreateCaseType(specrt.WithRequestKey(context.Background(), "req-1"), domain.ActorClerk, in); err != nil {
		t.Fatal(err)
	}
	// тот же код — отказ: запись об отказе с ключом своего запроса
	if _, err := svc.CreateCaseType(specrt.WithRequestKey(context.Background(), "req-2"), domain.ActorClerk, in); err == nil {
		t.Fatal("повтор кода — ожидался отказ")
	}
	// без ключа — пусто
	if _, err := svc.CreateCaseType(context.Background(), domain.ActorClerk, domain.CreateCaseTypeInput{Code: "fee", Title: "Комиссии", SortOrder: 2}); err != nil {
		t.Fatal(err)
	}
	got := journal()
	if len(got) != 3 {
		t.Fatalf("записей журнала %d, нужно 3: %+v", len(got), got)
	}
	for i, want := range []string{"req-1", "req-2", ""} {
		if got[i].RequestKey != want {
			t.Errorf("запись %d (%s, %s): ключ %q, нужен %q", i+1, got[i].Command, got[i].Outcome, got[i].RequestKey, want)
		}
	}
	// 0.17: от новых к старым — страницами по курсору (before = номер последней записи страницы)
	page1, err := svc.JournalBefore(context.Background(), 0, 2)
	if err != nil || len(page1) != 2 || page1[0].ID != got[2].ID || page1[1].ID != got[1].ID {
		t.Fatalf("первая страница от новых: %+v %v", page1, err)
	}
	page2, err := svc.JournalBefore(context.Background(), page1[1].ID, 2)
	if err != nil || len(page2) != 1 || page2[0].ID != got[0].ID {
		t.Fatalf("вторая страница: %+v %v", page2, err)
	}
}

func TestJournalRequestKeyMemory(t *testing.T) {
	st := domain.NewMemStore()
	checkRequestKeys(t, st, st.Journal)
}

func TestJournalRequestKeyPostgres(t *testing.T) {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	f := pg.ForTest(t, url)
	checkRequestKeys(t, f.Store, f.Journal)
}

// L-60: повтор запроса с тем же ключом — итог первого выполнения, команда не выполняется второй раз;
// тот же ключ у другой команды — Conflict.
func checkReplay(t *testing.T, uow domain.UnitOfWork, journal func() []specrt.JournalEntry) {
	t.Helper()
	svc := domain.NewService(uow, specrt.DerivedIDs{}, impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	ctx := specrt.WithRequestKey(context.Background(), "req-9")
	in := domain.CreateCaseTypeInput{Code: "vat", Title: "НДС", SortOrder: 3}
	first, err := svc.CreateCaseType(ctx, domain.ActorClerk, in)
	if err != nil {
		t.Fatal(err)
	}
	again, err := svc.CreateCaseType(ctx, domain.ActorClerk, in) // без ключа было бы AlreadyExists
	if err != nil {
		t.Fatalf("повтор с тем же ключом: %v", err)
	}
	if len(again.Created) != 1 || again.Created[0] != first.Created[0] {
		t.Fatalf("повтор: создано %+v, первое выполнение — %+v", again.Created, first.Created)
	}
	if _, err := svc.UpdateCaseType(ctx, domain.ActorClerk, "vat", domain.UpdateCaseTypeInput{Title: "НДС", SortOrder: 3}); !errors.Is(err, specrt.ErrConflict) {
		t.Fatalf("тот же ключ у другой команды: %v, нужен Conflict", err)
	}
	if n := countOK(journal(), "req-9"); n != 1 {
		t.Fatalf("успешных записей с ключом req-9: %d, нужна одна", n)
	}
}

func countOK(j []specrt.JournalEntry, key string) (n int) {
	for _, e := range j {
		if e.RequestKey == key && e.Outcome == specrt.JournalOK {
			n++
		}
	}
	return
}

func TestRequestReplayMemory(t *testing.T) {
	st := domain.NewMemStore()
	checkReplay(t, st, st.Journal)
}

func TestRequestReplayPostgres(t *testing.T) {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	f := pg.ForTest(t, url)
	checkReplay(t, f.Store, f.Journal)

	// два одновременных запроса с одним ключом: выполняется один, второй получает его итог (несколько экземпляров сервиса)
	svc := domain.NewService(f.Store, specrt.DerivedIDs{}, impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	ctx := specrt.WithRequestKey(context.Background(), "req-race")
	var wg sync.WaitGroup
	errs := make([]error, 8)
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, errs[i] = svc.CreateCaseType(ctx, domain.ActorClerk, domain.CreateCaseTypeInput{Code: "race", Title: "Гонка", SortOrder: 4})
		}()
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Errorf("запрос %d: %v", i, err)
		}
	}
	if n := countOK(f.Journal(), "req-race"); n != 1 {
		t.Fatalf("успешных записей с ключом req-race: %d, нужна одна", n)
	}
}

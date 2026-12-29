package impl_test

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/specscript/filert"
	"specdev/specscript/specrt"
)

// setting — запреты, которые меняют на ходу.
type setting struct {
	mu   sync.Mutex
	off  []string
	down error
	db   *pgxpool.Pool // не nil — источник читает базу тем же пулом, что и сервис
}

func (s *setting) set(down error, off ...string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.down, s.off = down, off
}

func (s *setting) ask(ctx context.Context, qs []specrt.Question) ([]bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.db != nil {
		if _, err := s.db.Exec(ctx, "SELECT 1"); err != nil {
			return nil, err
		}
	}
	if s.down != nil {
		return nil, s.down
	}
	return specrt.Disabled(s.off...)(ctx, qs)
}

// Запрещённая команда отказывает одинаково: сгенерированный маршрут, свой маршрут, файл, прямой вызов. Источник недоступен — 503.
// Соединение с базой одно: пока сервис держит транзакцию, источник запретов её не ждёт.
func TestPolicyRoutes(t *testing.T) {
	cfg := config(t, nil)
	sep := "?"
	if strings.Contains(cfg.DatabaseURL, "?") {
		sep = "&"
	}
	cfg.DatabaseURL += sep + "pool_max_conns=1"
	var svc *domain.Service
	rules, store := &setting{}, &filert.Mem{}
	p := &papers{t: t, store: store}
	p.service = start(t, cfg, app.Options{
		Resources: app.Resources{Documents: store}, Policy: rules.ask,
		Setup: func(_ context.Context, db *pgxpool.Pool, s *domain.Service) error { svc, rules.db = s, db; return nil },
	})
	defer func() { _ = p.stop() }()
	post := func(path, body string) reply {
		return p.do("POST", path, "c-1", "", "application/json", strings.NewReader(body))
	}
	label := post("/labels", `{"name":"срочно","color":"red"}`)
	meter := post("/meters", `{"serial":"77","reading":"1","tariff":"1"}`)
	if label.code != 201 || meter.code != 201 {
		t.Fatal(label.body, meter.body)
	}
	calls := map[string]func() (int, string){
		"сгенерированный": func() (int, string) { a := post("/meters/"+meter.ID+"/read", `{"delta":"1"}`); return a.code, a.Error },
		"свой": func() (int, string) {
			a := p.do("PUT", "/labels/"+label.ID+"/color?color=green", "c-1", "", "", nil)
			return a.code, a.Error
		},
		"@httpImpl": func() (int, string) {
			a := p.do("POST", "/labels/"+label.ID+"/recolor?color=green", "c-1", "", "", nil)
			return a.code, a.Error
		},
		"файл": func() (int, string) {
			a := p.send("/papers", "c-1", "", `{"title":"т"}`, "a.pdf", contract)
			return a.code, a.Error
		},
		"прямой": func() (int, string) {
			_, err := svc.Read(t.Context(), domain.Actor{Role: domain.RoleClerk, ID: "c-1"}, meter.ID, domain.ReadInput{Delta: 1})
			if err == nil {
				return 200, ""
			}
			return specrt.Status(err)
		},
	}
	facts := func() string {
		var s string
		if err := rules.db.QueryRow(t.Context(), "SELECT concat_ws(' ', (SELECT reading FROM lab.meter WHERE id = $1::bigint), (SELECT color FROM lab.label WHERE id = $2::bigint), (SELECT count(*) FROM lab.paper), (SELECT count(*) FROM lab.outbox), (SELECT count(*) FROM lab.journal WHERE outcome = 'ok'))",
			meter.ID, label.ID).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	was := facts()
	for _, c := range []struct {
		down error
		code int
		err  string
	}{{nil, 403, "OperationDisabled"}, {errors.New("настройки не отвечают"), 503, "Unavailable"}} {
		rules.set(c.down, "Meter.Read", "Label.Recolor", "Paper.AddPaper")
		for name, call := range calls {
			if code, e := call(); code != c.code || e != c.err {
				t.Errorf("%s: %d %s, нужно %d %s", name, code, e, c.code, c.err)
			}
		}
		if now := facts(); now != was || len(store.Objects()) != 0 {
			t.Errorf("запрещённое изменило данные: %s → %s, файлов %d", was, now, len(store.Objects()))
		}
		// чтение продолжается, кнопки запрещённой команды нет
		if a := p.do("GET", "/meters/"+meter.ID, "c-1", "", "", nil); a.code != 200 || strings.Contains(a.body, `"Read"`) || strings.Contains(a.body, `"Seal"`) != (c.down == nil) {
			t.Errorf("чтение: %d %s", a.code, a.body)
		}
		// система запретам не подчиняется
		rules.set(c.down, "Meter.Report")
		if _, err := svc.Report(t.Context(), domain.ActorSystem, meter.ID, domain.ReportInput{Reading: 1, Marks: []int64{}}); err != nil {
			t.Error("система:", err)
		}
		was = facts()
	}
	rules.set(nil)
	for name, call := range calls {
		if code, e := call(); code >= 300 {
			t.Errorf("%s после разрешения: %d %s", name, code, e)
		}
	}
	var refusals int
	if err := rules.db.QueryRow(t.Context(), "SELECT count(*) FROM lab.journal WHERE outcome = 'OperationDisabled'").Scan(&refusals); err != nil || refusals < 4 {
		t.Errorf("отказов в журнале %d %v", refusals, err)
	}
}

// Разрешение настройки прав не добавляет: роль, которой модель не дала команду, получает прежний отказ, и в списке команд её нет.
func TestPolicyOnlyNarrows(t *testing.T) {
	st := domain.NewMemStore()
	svc := domain.NewService(st, specrt.DerivedIDs{}, impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	m := domain.SampleMeter(domain.MeterStatusActive)
	st.PutMeter(m)
	expert := domain.Actor{Role: domain.Role("Guest"), ID: "e-1"}
	if _, err := svc.Read(t.Context(), expert, m.ID, domain.ReadInput{Delta: 1}); !errors.Is(err, specrt.ErrActorNotAllowed) {
		t.Error(err)
	}
	if al, err := svc.AllowedMeter(t.Context(), expert, m); err != nil || slices.Contains(al[0], "Read") {
		t.Error(al, err)
	}
	// источник не задан — отказ, а не разрешение
	svc.SetPolicy(nil)
	if _, err := svc.Read(t.Context(), domain.Actor{Role: domain.RoleClerk, ID: "c-1"}, m.ID, domain.ReadInput{Delta: 1}); !errors.Is(err, specrt.ErrUnavailable) {
		t.Error(err)
	}
}

func TestPolicyRequired(t *testing.T) {
	keep := func(up *filert.Uploads) { up.Spaces["documents"].Keep = time.Hour }
	err := app.Run(t.Context(), slog.New(slog.DiscardHandler), config(t, nil), impl.Effects(), app.Options{Resources: memory, Files: keep, ActorRoutes: impl.Routes})
	if err == nil || !strings.Contains(fmt.Sprint(err), "Options.Policy") {
		t.Fatal("без источника запретов сервис не должен запускаться:", err)
	}
}

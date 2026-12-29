package impl_test

// Замер скорости сводки по выражениям (0.16): 100 тыс. сделок за 10 лет, 1000 складов; сводка за год по правилу
// (остаток на складе после сделки) и цепочке связей (уровень вида склада), отбор по датам — в SQL, правило и связи — в Go.
// «Со сравнением» — два года подряд. Запуск: SPEC_LOAD=1 SPEC_PG_URL=… go test -run Load -v ./impl/

import (
	"context"
	"os"
	"strconv"
	"testing"
	"time"

	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/lab/pg"
	"specdev/specscript/specrt"
)

func TestLoadDealYear(t *testing.T) {
	url := os.Getenv("SPEC_PG_URL")
	if os.Getenv("SPEC_LOAD") == "" || url == "" {
		t.Skip("замер: SPEC_LOAD=1 и SPEC_PG_URL")
	}
	n := 100_000
	if v, err := strconv.Atoi(os.Getenv("SPEC_LOAD_DEALS")); err == nil && v > 0 {
		n = v
	}
	ctx := context.Background()
	f := pg.ForTest(t, url)
	db := f.DB()
	t0 := time.Now()
	if _, err := db.Exec(ctx, `INSERT INTO pool (status, name, free, wagons, kind)
		SELECT 'Open', 'склад ' || g, g % 20, 0, CASE WHEN g % 2 = 0 THEN 'Complaint' ELSE 'Request' END FROM generate_series(1, 1000) g`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, `INSERT INTO deal (status, a_id, b_id, qty, level, day)
		SELECT 'Open', p.min + g % 1000, p.min + (g * 7) % 1000, g % 9, 0, date '2016-01-01' + (g % 3650)
		FROM generate_series(1, $1::int) g, (SELECT min(id) AS min FROM pool) p`, n); err != nil {
		t.Fatal(err)
	}
	// доп. расходы — у каждой третьей сделки по два (обратная связь @hasMany: правило extrasTotal)
	if _, err := db.Exec(ctx, `INSERT INTO deal_extra (status, deal_id, amount)
		SELECT 'Active', d.id, (d.id % 50) * 100 FROM deal d, generate_series(1, 2) WHERE d.id % 3 = 0`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, "ANALYZE pool; ANALYZE deal; ANALYZE deal_extra"); err != nil {
		t.Fatal(err)
	}
	t.Logf("данные: %d сделок, 1000 складов — %v", n, time.Since(t0).Round(time.Millisecond))

	svc := domain.NewService(f.Store, specrt.UUIDs{}, impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	year := func(y string) ([]domain.DealYearRow, time.Duration) {
		t1 := time.Now()
		rows, err := svc.DealYear(ctx, domain.ActorSystem, domain.DealYearInput{From: y + "-01-01", To: y + "-12-31"})
		if err != nil {
			t.Fatal(err)
		}
		return rows, time.Since(t1)
	}
	year("2023") // прогрев: планы запросов, соединения
	t2 := time.Now()
	cur, d1 := year("2025")
	prev, d2 := year("2024")
	total := time.Since(t2)
	count := func(rows []domain.DealYearRow) (n int64) {
		for _, r := range rows {
			n += r.Deals
		}
		return n
	}
	var want int64
	if err := db.QueryRow(ctx, "SELECT count(*) FROM deal WHERE day BETWEEN '2025-01-01' AND '2025-12-31'").Scan(&want); err != nil {
		t.Fatal(err)
	}
	if count(cur) != want {
		t.Fatalf("сводка за 2025: %d сделок, в базе %d", count(cur), want)
	}
	t.Logf("сводка за 2025: %d сделок, %d строк — %v; за 2024: %d сделок — %v; оба года (со сравнением) — %v",
		count(cur), len(cur), d1.Round(time.Millisecond), count(prev), d2.Round(time.Millisecond), total.Round(time.Millisecond))
	if limit := 5 * time.Second; total > limit {
		t.Errorf("сводка за два года — %v, ожидалось не дольше %v", total, limit)
	}
}

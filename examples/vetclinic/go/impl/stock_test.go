package impl

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"specdev/vetclinic/domain"
)

const meloxicam = "msk_center:meloxicam"

// newStock — филиал с партиями препарата; партия с меньшим номером истекает раньше.
func newStock(t *testing.T, left ...int64) (*clinicFiles, []string) {
	f := newClinicFiles(t)
	s := domain.SampleDrugStock(domain.DrugStockStatusOpen)
	f.st.PutDrugStock(s)
	var ids []string
	for i, n := range left {
		b := domain.SampleDrugBatch(domain.DrugBatchStatusInStock)
		b.ID, b.Number, b.Received, b.Left = fmt.Sprint(i+1), fmt.Sprint("A-", i+1), n, n
		b.ExpiresOn = time.Now().AddDate(0, i+1, 0).Format(time.DateOnly)
		f.st.PutDrugBatch(b)
		ids = append(ids, b.ID)
	}
	return f, ids
}

// visits — ещё приёмы того же врача.
func (f *clinicFiles) visits(n int) (ids []string) {
	for i := range n {
		v := domain.SampleVisit(domain.VisitStatusInProgress)
		v.ID, v.AppointmentID, v.ClinicID = fmt.Sprint(100+i), fmt.Sprint(100+i), "msk_center"
		f.st.PutVisit(v)
		ids = append(ids, v.ID)
	}
	return ids
}

func (f *clinicFiles) give(visit string, quantity int64) answer {
	return f.do("POST", visit+"/give-drug", "Vet", "1001", "", "application/json", strings.NewReader(fmt.Sprintf(`{"stockId":%q,"quantity":%d}`, meloxicam, quantity)))
}

func (f *clinicFiles) takeBack(visit string) answer {
	return f.do("POST", visit+"/remove-drug", "Vet", "1001", "", "application/json", strings.NewReader(fmt.Sprintf(`{"stockId":%q}`, meloxicam)))
}

func (f *clinicFiles) one(query string) (n int64) {
	f.t.Helper()
	if err := f.st.DB().QueryRow(context.Background(), query).Scan(&n); err != nil {
		f.t.Fatal(err)
	}
	return n
}

// balanced — в партиях и у приёмов вместе ровно столько, сколько приняли.
func (f *clinicFiles) balanced(what string) {
	f.t.Helper()
	got, left := f.one(`SELECT coalesce(sum(received), 0) FROM drug_batch`), f.one(`SELECT coalesce(sum("left"), 0) FROM drug_batch`)
	issued, given := f.one(`SELECT coalesce(sum(quantity), 0) FROM drug_issue WHERE status = 'Issued'`), f.one(`SELECT coalesce(sum(quantity), 0) FROM visit_drugs`)
	if got != left+issued || issued != given {
		f.t.Fatalf("%s: принято %d, осталось %d, выдано %d, у приёмов %d", what, got, left, issued, given)
	}
}

// Приёмы двух экземпляров разом берут последнее: хватает только на часть, остальным — отказ, партии не уходят в минус.
func TestStockLastAmpoule(t *testing.T) {
	f, _ := newStock(t, 150, 250)
	other := *f
	_, other.url = f.serve(f.scans)
	visits := f.visits(8)
	codes := make([]answer, len(visits))
	var wg sync.WaitGroup
	for i, v := range visits {
		wg.Go(func() { codes[i] = []*clinicFiles{f, &other}[i%2].give(v, 100) })
	}
	wg.Wait()
	ok := 0
	for _, a := range codes {
		switch {
		case a.code == 201: // ответ — выдача из партии
			ok++
		case a.code != 422 || a.Error != "NotEnoughDrug":
			t.Error(a.code, a.body)
		}
	}
	if ok != 4 {
		t.Errorf("препарат получили %d приёмов, хватало на 4", ok)
	}
	f.balanced("после выдачи")

	// вернули все разом — партии как были
	for i, v := range visits {
		if codes[i].code == 201 {
			wg.Go(func() {
				if a := []*clinicFiles{f, &other}[i%2].takeBack(v); a.code != 200 {
					t.Error(a.code, a.body)
				}
			})
		}
	}
	wg.Wait()
	f.balanced("после возврата")
	if n := f.one(`SELECT count(*) FROM drug_batch WHERE status = 'InStock' AND "left" = received`); n != 2 {
		t.Errorf("целых партий %d, ждали 2", n)
	}
}

// Партию списывают, пока её выдают: порядок любой, но выдать из списанной нельзя, а сумма сходится.
func TestStockWriteOffRace(t *testing.T) {
	f, ids := newStock(t, 800)
	visits := f.visits(8)
	manager := *f
	manager.url = strings.Replace(f.url, "/visits/", "/drug-batches/", 1)
	var wg sync.WaitGroup
	given := make([]answer, len(visits))
	for i, v := range visits {
		wg.Go(func() { given[i] = f.give(v, 100) })
	}
	var off answer
	wg.Go(func() {
		off = manager.do("POST", ids[0]+"/write-off-batch", "Manager", "4001", "", "application/json", strings.NewReader(`{"reason":"разбита"}`))
	})
	wg.Wait()
	for _, a := range given {
		if a.code != 201 && (a.code != 422 || a.Error != "NotEnoughDrug") {
			t.Error(a.code, a.body)
		}
	}
	b := f.st.DrugBatch(ids[0])
	issued := f.one(`SELECT coalesce(sum(quantity), 0) FROM drug_issue`)
	switch {
	case off.code == 200 && b.WrittenOff != nil && b.Left == 0 && *b.WrittenOff+issued == b.Received:
	case off.code == 422 && off.Error == "BatchExhausted" && issued == b.Received:
	default:
		t.Fatalf("списание %d %s; партия %+v, выдано %d", off.code, off.body, b, issued)
	}
}

// Выдача оборвалась на любом шаге записи — ни партия, ни приём не изменились; повтор проходит.
func TestStockCutOff(t *testing.T) {
	f, _ := newStock(t, 150, 250)
	v := f.visits(1)[0]
	for _, table := range []string{"drug_batch", "drug_issue", "visit_drugs"} {
		db := f.st.DB()
		exec := func(q string) {
			if _, err := db.Exec(t.Context(), q); err != nil {
				t.Fatal(err)
			}
		}
		exec(`CREATE OR REPLACE FUNCTION test_cut() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'обрыв'; END $$`)
		exec(`CREATE TRIGGER test_cut AFTER INSERT OR UPDATE ON ` + table + ` FOR EACH ROW EXECUTE FUNCTION test_cut()`)
		a := f.give(v, 300)
		exec(`DROP TRIGGER test_cut ON ` + table)
		if a.code < 500 {
			t.Fatal(table, a.code, a.body)
		}
		if n := f.one(`SELECT sum("left") FROM drug_batch`); n != 400 {
			t.Fatalf("%s: осталось %d, ждали 400", table, n)
		}
		f.balanced(table)
	}
	if a := f.give(v, 300); a.code != 201 {
		t.Fatal(a.code, a.body)
	}
	f.balanced("после повтора")
}

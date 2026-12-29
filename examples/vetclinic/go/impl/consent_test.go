package impl

import (
	"context"
	"errors"
	"io"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"specdev/specscript/filert"
	"specdev/vetclinic/domain"
)

const scan = "%PDF-1.7 согласие на операцию"

// newConsents — приём, в котором нужна операция neutering.
func newConsents(t *testing.T) *clinicFiles {
	f := newClinicFiles(t)
	x := domain.SamplePriceItem(domain.PriceItemStatusActive)
	yes := true
	x.ID, x.NeedsConsent = "neutering", &yes
	f.st.PutPriceItem(x)
	return f
}

func (f *clinicFiles) consent(key, data string) answer {
	f.t.Helper()
	return f.send("attach-consent", "Receptionist", "3001", key, "согласие.pdf", data)
}

func (f *clinicFiles) service(command string) answer {
	f.t.Helper()
	return f.do("POST", f.visit+"/"+command, "Vet", "1001", "", "application/json", strings.NewReader(`{"serviceCode":"neutering"}`))
}

func (f *clinicFiles) scanned(what string, want int) {
	f.t.Helper()
	if n := len(f.scans.Objects()); n != want {
		f.t.Errorf("%s: сканов в хранилище %d, ждали %d", what, n, want)
	}
}

// Согласие: без него операции нет; заменённый скан не открыть, но три года он хранится, а потом удаляется.
func TestConsent(t *testing.T) {
	f := newConsents(t)
	if a := f.service("add-service"); a.code != 422 || a.Error != "ConsentMissing" {
		t.Fatal("операция без согласия:", a.code, a.body)
	}
	first := f.consent("k1", scan)
	if first.code != 200 || first.Consent == nil {
		t.Fatal(first.code, first.body)
	}
	if a := f.service("add-service"); a.code != 200 {
		t.Fatal("операция:", a.code, a.body)
	}
	if a := f.consent("k2", scan+" 2"); a.code != 422 || a.Error != "OperationStarted" {
		t.Error("замена после отметки:", a.code, a.body)
	}
	f.scanned("отказ до хранилища не дошёл", 1)

	owner := f.st.Visit(f.visit).OwnerID
	for _, c := range []struct {
		who, role, id string
		code          int
	}{{"владелец", "Owner", owner, 200}, {"регистратура", "Receptionist", "3001", 200}, {"врач филиала", "Vet", "1001", 200},
		{"медсестра", "Nurse", "2001", 404}, {"чужой владелец", "Owner", owner + "9", 404}, {"врач другого филиала", "Vet", "1002", 404}} {
		a := f.do("GET", f.visit+"/files/"+first.Consent.FileID, c.role, c.id, "", "", nil)
		if a.code != c.code || (a.body == scan) != (c.code == 200) {
			t.Errorf("%s открывает согласие: %d %s, ждали %d", c.who, a.code, a.body, c.code)
		}
	}

	if a := f.service("remove-service"); a.code != 200 {
		t.Fatal(a.code, a.body)
	}
	second := f.consent("k3", scan+" 3")
	if second.code != 200 || second.Consent.FileID == first.Consent.FileID {
		t.Fatal("замена:", second.code, second.body)
	}
	if a := f.do("GET", f.visit+"/files/"+first.Consent.FileID, "Vet", "1001", "", "", nil); a.code != 404 {
		t.Error("заменённый скан:", a.code)
	}
	f.sweep()
	f.scanned("оба под защитой", 2)
	if u, err := f.up.Get(t.Context(), first.Consent.FileID); err != nil || u.KeepUntil == nil || !u.Released {
		t.Errorf("прежний скан: %+v %v", u, err)
	} else if till := u.BoundAt.AddDate(3, 0, 0); u.KeepUntil.Before(till) || u.KeepUntil.After(till.AddDate(0, 0, 1)) {
		t.Errorf("хранить до %v, а три года — %v", u.KeepUntil, till)
	}

	// прошло три года
	if _, err := f.st.DB().Exec(t.Context(), "UPDATE file_uploads SET keep_until = now() - interval '1 second', next_at = now()"); err != nil {
		t.Fatal(err)
	}
	for _, o := range f.scans.Objects() {
		if err := f.scans.Protect(t.Context(), o.Key, o.Version, time.Now().Add(-time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	f.sweep()
	f.scanned("срок вышел: остался скан приёма", 1)
	if a := f.do("GET", f.visit+"/files/"+second.Consent.FileID, "Owner", owner, "", "", nil); a.code != 200 || a.body != scan+" 3" {
		t.Error("действующий скан:", a.code, a.body)
	}
}

// flaky — хранилище принимает файл, а ответ теряется.
type flaky struct {
	filert.Store
	lost atomic.Int32
}

func (s *flaky) Put(ctx context.Context, key string, r io.Reader, c filert.Content) (filert.Object, error) {
	o, err := s.Store.Put(ctx, key, r, c)
	if err == nil && s.lost.Add(-1) >= 0 {
		return filert.Object{}, errors.Join(filert.ErrUnavailable, errors.New("ответ потерян"))
	}
	return o, err
}

// Обрыв связи с хранилищем: согласия в приёме нет, а повтор того же запроса — уже на другом экземпляре — доводит дело до конца, и скан один.
func TestConsentLostAnswer(t *testing.T) {
	f := newConsents(t)
	bad := &flaky{Store: f.scans}
	bad.lost.Store(1)
	home := f.url
	_, f.url = f.serve(bad)
	if a := f.consent("k1", scan); a.code != 503 {
		t.Fatal("обрыв:", a.code, a.body)
	}
	f.scanned("файл дошёл", 1)
	if a := f.service("add-service"); a.code != 422 || a.Error != "ConsentMissing" {
		t.Error("согласия ещё нет:", a.code, a.body)
	}
	f.url = home
	if a := f.consent("k1", scan); a.code != 200 || a.Consent == nil {
		t.Fatal("повтор:", a.code, a.body)
	}
	f.sweep()
	f.scanned("скан один", 1)
}

// Два экземпляра разом: врач отмечает операцию, регистратура меняет скан. Прошли обе команды — значит, сначала замена: операция
// отмечена по тому согласию, что осталось в приёме.
func TestConsentRace(t *testing.T) {
	f := newConsents(t)
	other := *f
	_, other.url = f.serve(f.scans)
	was := f.consent("k0", scan)
	if was.code != 200 {
		t.Fatal(was.code, was.body)
	}
	both, late := 0, 0
	for i := range 12 {
		var add, put answer
		var wg sync.WaitGroup
		wg.Go(func() {
			time.Sleep(time.Duration(i) * 2 * time.Millisecond) // приём файла дольше команды: то раньше, то позже него
			add = f.service("add-service")
		})
		wg.Go(func() { put = other.consent("r"+string(rune('a'+i)), scan+strings.Repeat("!", i+1)) })
		wg.Wait()
		v := f.st.Visit(f.visit)
		switch {
		case add.code != 200 || len(v.ServiceCodes) != 1:
			t.Fatal("операция с согласием обязана пройти:", add.code, add.body)
		case put.code == 200:
			both++
			if v.Consent.FileID != put.Consent.FileID {
				t.Fatal("в приёме не тот скан")
			}
			was = put
		case put.code == 422 && put.Error == "OperationStarted":
			late++
			if v.Consent.FileID != was.Consent.FileID {
				t.Fatal("отказ, а скан сменился")
			}
		default:
			t.Fatal("замена:", put.code, put.body)
		}
		if a := f.service("remove-service"); a.code != 200 {
			t.Fatal(a.code, a.body)
		}
	}
	if both == 0 || late == 0 {
		t.Logf("проверен один порядок из двух: замена успела — %d, опоздала — %d", both, late)
	}
}

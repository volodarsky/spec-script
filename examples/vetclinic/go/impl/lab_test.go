package impl

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"specdev/specscript/callrt"
	"specdev/specscript/filert"
	"specdev/vetclinic/domain"
	"specdev/vetclinic/pg"
)

const bloodPDF = "%PDF-1.7 анализ крови"

// fakeLab — лаборатория: помнит принятые заявки и ведёт себя, как велит mode.
type fakeLab struct {
	*httptest.Server
	mu     sync.Mutex
	mode   string // "", lost — приняла, но связь оборвалась; refuse; busy — занята, заявку не взяла
	hold   chan struct{}
	orders []string
	keys   []string
	result string
}

func newFakeLab(t *testing.T) *fakeLab {
	l := &fakeLab{result: bloodPDF}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /orders", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Order, Test string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		l.mu.Lock()
		mode, hold := l.mode, l.hold
		if mode != "busy" {
			l.orders, l.keys = append(l.orders, in.Order+" "+in.Test), append(l.keys, r.Header.Get("X-Request-Id"))
		}
		l.mu.Unlock()
		if hold != nil {
			<-hold
		}
		switch mode {
		case "busy":
			w.WriteHeader(http.StatusServiceUnavailable)
		case "refuse":
			w.WriteHeader(http.StatusUnprocessableEntity)
			_, _ = io.WriteString(w, `{"reason":"мало материала"}`)
		case "lost":
			panic(http.ErrAbortHandler)
		default:
			_, _ = io.WriteString(w, `{"number":"L-100"}`)
		}
	})
	mux.HandleFunc("GET /results/{id}", func(w http.ResponseWriter, _ *http.Request) {
		l.mu.Lock()
		defer l.mu.Unlock()
		_, _ = io.WriteString(w, l.result)
	})
	l.Server = httptest.NewServer(mux)
	t.Cleanup(l.CloseClientConnections)
	return l
}

// waitOrder — заявка дошла и ждёт ответа.
func (c *labClinic) waitOrder() {
	c.t.Helper()
	for end := time.Now().Add(10 * time.Second); c.lab.got() == 0; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			c.t.Fatal("заявка не дошла до лаборатории")
		}
	}
}

func (l *fakeLab) set(mode string) { l.mu.Lock(); defer l.mu.Unlock(); l.mode = mode }
func (l *fakeLab) got() int        { l.mu.Lock(); defer l.mu.Unlock(); return len(l.orders) }

type labClinic struct {
	*clinicFiles
	lab  *fakeLab
	desk *LabDesk
	id   string
}

// newLabClinic — приём, на котором врач направил на анализ крови.
func newLabClinic(t *testing.T) *labClinic {
	f := newClinicFiles(t)
	x := domain.SamplePriceItem(domain.PriceItemStatusActive)
	yes := true
	x.ID, x.LabTest = "blood", &yes
	f.st.PutPriceItem(x)
	pet, owner := domain.SamplePet(domain.PetStatusAlive), domain.SampleOwner(domain.OwnerStatusActive)
	f.st.PutOwner(owner)
	f.st.PutPet(pet)
	if _, err := f.st.DB().Exec(t.Context(), callrt.Schema+"; DELETE FROM external_calls"); err != nil { // ForTest готовит только таблицы модели
		t.Fatal(err)
	}
	c := &labClinic{clinicFiles: f, lab: newFakeLab(t)}
	c.desk = c.another()
	out, err := c.desk.Svc.OrderLabTest(t.Context(), domain.Actor{Role: domain.RoleVet, ID: "1001"}, f.visit, domain.OrderLabTestInput{ServiceCode: "blood"})
	if err != nil {
		t.Fatal(err)
	}
	c.id = out.Created[0].ID
	return c
}

// another — ещё один экземпляр сервиса.
func (c *labClinic) another() *LabDesk {
	svc := domain.NewService(c.st, pg.NewIDs(c.st.DB()), Effects())
	return NewLabDesk(svc, c.up, NewHTTPLab(c.lab.URL), slog.New(slog.DiscardHandler))
}

func (c *labClinic) once() {
	c.t.Helper()
	if err := c.desk.Once(c.t.Context()); err != nil {
		c.t.Fatal(err)
	}
}

func (c *labClinic) want(what string, status domain.LabOrderStatus, sent int) *domain.LabOrder {
	c.t.Helper()
	x := c.st.LabOrder(c.id)
	if x.Status != status || c.lab.got() != sent {
		c.t.Fatalf("%s: %s, заявок в лаборатории %d; ждали %s и %d", what, x.Status, c.lab.got(), status, sent)
	}
	return x
}

func (c *labClinic) arrived(result string) error {
	_, err := c.desk.Svc.ReceiveLabResult(c.t.Context(), domain.ActorSystem, c.id, domain.ReceiveLabResultInput{ResultID: result})
	return err
}

func (c *labClinic) open(role, id string) answer {
	x := c.st.LabOrder(c.id)
	return c.do("GET", "../lab-orders/"+c.id+"/files/"+x.Result.FileID, role, id, "", "", nil)
}

// Весь путь: заявка — номер — результат — просмотр. Повторные обходы второй заявки не создают; владелец открывает файл после врача.
func TestLab(t *testing.T) {
	c := newLabClinic(t)
	c.once()
	c.once()
	if x := c.want("принята", domain.LabOrderStatusAccepted, 1); *x.LabNumber != "L-100" {
		t.Error("номер:", *x.LabNumber)
	}
	if err := c.arrived("r-1"); err != nil {
		t.Fatal(err)
	}
	c.once()
	x := c.want("результат", domain.LabOrderStatusReady, 1)
	if a := c.open("Vet", "1001"); a.code != 200 || a.body != bloodPDF {
		t.Error("врач:", a.code, a.body)
	}
	if a := c.open("Owner", x.OwnerID); a.code != 404 {
		t.Error("владелец до просмотра:", a.code)
	}
	if _, err := c.desk.Svc.ReviewLabResult(t.Context(), domain.Actor{Role: domain.RoleVet, ID: "1001"}, c.id, domain.ReviewLabResultInput{}); err != nil {
		t.Fatal(err)
	}
	if a := c.open("Owner", x.OwnerID); a.code != 200 || a.body != bloodPDF {
		t.Error("владелец после просмотра:", a.code, a.body)
	}
	if a := c.open("Vet", "1002"); a.code != 404 {
		t.Error("другой филиал:", a.code)
	}
}

// Лаборатория приняла заявку, а ответ потерян: сам сервис не повторяет, снова отправляет врач — с прежним ключом.
func TestLabLostAnswer(t *testing.T) {
	c := newLabClinic(t)
	c.lab.set("lost")
	c.once()
	c.want("связь оборвалась", domain.LabOrderStatusUnclear, 1)
	c.once()
	c.want("сам не повторяет", domain.LabOrderStatusUnclear, 1)
	c.lab.set("")
	if _, err := c.desk.Svc.ResendLabOrder(t.Context(), domain.Actor{Role: domain.RoleVet, ID: "1001"}, c.id, domain.ResendLabOrderInput{}); err != nil {
		t.Fatal(err)
	}
	c.once()
	c.want("отправлена снова", domain.LabOrderStatusAccepted, 2)
}

// Заявка точно не дошла: сервис повторит сам, врача не спрашивает.
func TestLabNotSent(t *testing.T) {
	c := newLabClinic(t)
	c.lab.set("busy")
	c.once()
	c.want("занята", domain.LabOrderStatusWaiting, 0)
	c.lab.set("")
	c.once()
	c.want("пауза не вышла", domain.LabOrderStatusWaiting, 0)
	if _, err := c.up.DB.Exec(t.Context(), "UPDATE external_calls SET next_at = now()"); err != nil {
		t.Fatal(err)
	}
	c.once()
	c.want("повтор", domain.LabOrderStatusAccepted, 1)
}

func TestLabRefused(t *testing.T) {
	c := newLabClinic(t)
	c.lab.set("refuse")
	c.once()
	if x := c.want("отказ", domain.LabOrderStatusRejected, 1); *x.RejectReason != "мало материала" {
		t.Error("причина:", *x.RejectReason)
	}
	if v := c.st.Visit(c.visit); len(v.ServiceCodes) != 0 {
		t.Error("анализ остался в услугах:", v.ServiceCodes)
	}
}

// Два экземпляра сервиса отправляют одну заявку; пока она в пути, врач успевает отменить направление.
func TestLabTwoInstancesAndCancel(t *testing.T) {
	c := newLabClinic(t)
	c.lab.hold = make(chan struct{})
	var wg sync.WaitGroup
	errs := make([]error, 4)
	for i := range errs {
		wg.Go(func() { errs[i] = c.another().Once(t.Context()) })
	}
	c.waitOrder()
	if _, err := c.desk.Svc.CancelLabOrder(t.Context(), domain.Actor{Role: domain.RoleVet, ID: "1001"}, c.id, domain.CancelLabOrderInput{}); err != nil {
		t.Fatal(err)
	}
	close(c.lab.hold)
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		t.Fatal(err)
	}
	c.once()
	c.want("отменено", domain.LabOrderStatusCancelled, 1)
	if left, err := c.desk.Calls.Open(t.Context(), 10); err != nil || len(left) != 0 {
		t.Error("обращение не закрыто:", left, err)
	}
	if err := c.arrived("r-1"); !errors.Is(err, domain.ErrOrderCancelled) {
		t.Error("результат по отменённому:", err)
	}
}

// Процесс остановился: сразу после ответа — ответ не потерян; во время запроса — исход неизвестен, второй заявки нет.
func TestLabStopped(t *testing.T) {
	c := newLabClinic(t)
	ctx, stop := context.WithCancel(t.Context())
	c.desk.Lab = stopping{c.desk.Lab, stop}
	if err := c.desk.Once(ctx); err == nil {
		t.Fatal("обход не прерван")
	}
	c.want("ответ получен, запись его не приняла", domain.LabOrderStatusWaiting, 1)
	c.desk = c.another()
	c.once()
	c.want("после перезапуска", domain.LabOrderStatusAccepted, 1)

	c = newLabClinic(t)
	c.lab.hold = make(chan struct{})
	gone := make(chan struct{})
	go func() { defer close(gone); _ = c.another().Once(t.Context()) }()
	c.waitOrder()
	if _, err := c.up.DB.Exec(t.Context(), "UPDATE external_calls SET lease_until = now()"); err != nil {
		t.Fatal(err)
	}
	c.once()
	c.want("отправитель пропал", domain.LabOrderStatusUnclear, 1)
	close(c.lab.hold) // он всё-таки дождался ответа
	<-gone
	c.once()
	c.want("опоздавший ответ принят", domain.LabOrderStatusAccepted, 1)
}

type stopping struct {
	Lab
	stop func()
}

func (s stopping) Submit(ctx context.Context, key, order, test string) (Reply, error) {
	defer s.stop()
	return s.Lab.Submit(ctx, key, order, test)
}

// Сообщение о результате принято, а файл сохранить не вышло: направление ждёт файла, следующий обход его забирает.
func TestLabResultStorage(t *testing.T) {
	c := newLabClinic(t)
	if err := c.arrived("r-1"); err != nil { // раньше ответа на заявку
		t.Fatal(err)
	}
	c.up.Spaces["files"].Store = filert.Off("files")
	if err := c.desk.Once(t.Context()); err == nil {
		t.Fatal("хранилище недоступно, а ошибки нет")
	}
	c.want("файла нет", domain.LabOrderStatusReceiving, 0)
	c.up.Spaces["files"].Store = c.store
	c.lab.result = "<html>ошибка</html>"
	if err := c.desk.Once(t.Context()); err == nil || !strings.Contains(err.Error(), "не PDF") {
		t.Fatal("не PDF:", err)
	}
	c.lab.result = bloodPDF
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			if err := c.another().Once(t.Context()); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	x := c.want("файл сохранён", domain.LabOrderStatusReady, 0)
	if n := len(c.store.Objects()); n != 1 {
		t.Error("файлов в хранилище:", n)
	}
	if err := c.arrived("r-1"); err != nil {
		t.Error("то же сообщение:", err)
	}
	if err := c.arrived("r-2"); !errors.Is(err, domain.ErrResultAlreadyReceived) {
		t.Error("другой результат:", err)
	}
	if y := c.st.LabOrder(c.id); y.Result.FileID != x.Result.FileID {
		t.Error("файл заменён")
	}
}

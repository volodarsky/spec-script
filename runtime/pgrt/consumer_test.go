package pgrt

// Обработчик с внешним эффектом при сбоях доставки: настоящие outbox и Relay, «платёжный сервис» — в памяти теста.
// Проверяется граница обещания Relay: доставка повторяется, а эффект остаётся один, если ключ — ID события.

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/specscript/specrt"
)

type chargeRequested struct {
	InvoiceID string `json:"invoiceId"`
}

// provider — внешний сервис с ключом идемпотентности: повтор с тем же ключом отвечает прежним результатом.
type provider struct {
	mu      sync.Mutex
	calls   []string // ключи всех обращений
	charges []string // выполненные списания
}

func (p *provider) charge(key string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !slices.Contains(p.calls, key) {
		p.charges = append(p.charges, key)
	}
	p.calls = append(p.calls, key)
}

func (p *provider) expect(t *testing.T, calls, charges int) {
	t.Helper()
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.calls) != calls || len(p.charges) != charges {
		t.Fatalf("обращений %v, списаний %v; ждали %d и %d", p.calls, p.charges, calls, charges)
	}
}

// consumer — экземпляр сервиса: свой пул и Relay. after — что случилось между внешним эффектом и записью результата.
type consumer struct {
	db    *pgxpool.Pool
	pay   *provider
	key   func(e specrt.Envelope) string
	after func(ctx context.Context, e specrt.Envelope) error
}

func (c *consumer) Publish(ctx context.Context, events []specrt.Envelope) error {
	for _, e := range events {
		err := specrt.Deliver(ctx, e, []func(context.Context, chargeRequested) error{func(ctx context.Context, d chargeRequested) error {
			e, _ := specrt.EventOf(ctx)
			key := e.ID
			if c.key != nil {
				key = c.key(e)
			}
			c.pay.charge(key)
			if c.after != nil {
				if err := c.after(ctx, e); err != nil {
					return err
				}
			}
			// результат — в свою таблицу, один раз на событие
			_, err := c.db.Exec(ctx, "INSERT INTO result (event_id, invoice_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", e.ID, d.InvoiceID)
			return err
		}}, nil)
		if err != nil {
			return err
		}
	}
	return nil
}

func instance(t *testing.T, f *fixtures, pay *provider) (*consumer, *Relay) {
	db, err := pgxpool.NewWithConfig(t.Context(), f.db.Config())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	c := &consumer{db: db, pay: pay}
	return c, &Relay{DB: db, Pub: c, Source: "billing"}
}

func consumerFixture(t *testing.T, events int) (*fixtures, *provider) {
	f, _, _ := relayFixture(t, events)
	if _, err := f.db.Exec(t.Context(), "CREATE TABLE result (event_id text PRIMARY KEY, invoice_id text NOT NULL)"); err != nil {
		t.Fatal(err)
	}
	return f, &provider{}
}

func results(t *testing.T, f *fixtures) (n int) {
	t.Helper()
	if err := f.db.QueryRow(t.Context(), "SELECT count(*) FROM result").Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func once(t *testing.T, r *Relay, want int) {
	t.Helper()
	if n, err := r.Once(t.Context()); err != nil || n != want {
		t.Fatalf("Once = %d, %v; ждали %d", n, err, want)
	}
}

// dropRelay рвёт соединение, на котором Relay держит транзакцию: так для базы выглядит гибель процесса или обрыв сети.
func dropRelay(t *testing.T, f *fixtures) {
	t.Helper()
	var dropped bool
	if err := f.db.QueryRow(context.Background(), `SELECT pg_terminate_backend(pid, 5000) FROM pg_locks
WHERE locktype = 'advisory' AND objid = $1 AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`, relayLock).Scan(&dropped); err != nil || !dropped {
		t.Errorf("соединение Relay не оборвано: %v, %v", dropped, err)
	}
}

func TestConsumerLostResponse(t *testing.T) {
	f, pay := consumerFixture(t, 1)
	c, r := instance(t, f, pay)
	c.after = func(context.Context, specrt.Envelope) error { return errors.New("ответ не пришёл") }
	if _, err := r.Once(t.Context()); err == nil || outboxLen(t, f) != 1 || results(t, f) != 0 {
		t.Fatalf("событие должно остаться в очереди: %v", err)
	}
	c.after = nil
	once(t, r, 1)
	pay.expect(t, 2, 1)
	if results(t, f) != 1 || outboxLen(t, f) != 0 {
		t.Fatal("результат записан не один раз или событие осталось")
	}
}

func TestConsumerRestartAfterEffect(t *testing.T) {
	f, pay := consumerFixture(t, 1)
	dying, first := instance(t, f, pay)
	ctx, die := context.WithCancel(t.Context())
	dying.after = func(ctx context.Context, _ specrt.Envelope) error { dropRelay(t, f); die(); return ctx.Err() }
	if _, err := first.Once(ctx); err == nil {
		t.Fatal("процесс остановлен до записи результата")
	}
	pay.expect(t, 1, 1)
	if results(t, f) != 0 || outboxLen(t, f) != 1 {
		t.Fatal("результата ещё нет, событие — в очереди")
	}
	_, second := instance(t, f, pay)
	once(t, second, 1)
	pay.expect(t, 2, 1)
	if results(t, f) != 1 || outboxLen(t, f) != 0 {
		t.Fatal("после перезапуска — один результат и пустая очередь")
	}
}

// Один Relay на базу — не «один обработчик»: соединение с блокировкой оборвалось, а обработчик ещё работает.
// Второй экземпляр получает то же событие одновременно с первым.
func TestConsumerTwoInstancesAtOnce(t *testing.T) {
	f, pay := consumerFixture(t, 1)
	slow, a := instance(t, f, pay)
	started, resume := make(chan struct{}), make(chan struct{})
	slow.after = func(context.Context, specrt.Envelope) error { close(started); <-resume; return nil }
	failed := make(chan error, 1)
	go func() { _, err := a.Once(t.Context()); failed <- err }()
	<-started
	_, b := instance(t, f, pay)
	once(t, b, 0) // блокировка у первого
	dropRelay(t, f)
	once(t, b, 1) // первый ещё в обработчике
	// событие, записанное позже: опоздавший первый экземпляр не должен его удалить
	if _, err := f.db.Exec(t.Context(), "INSERT INTO outbox (name, aggregate, aggregate_id, data) VALUES ('Ea', 'Invoice', 'inv-2', $1)", json.RawMessage(`{"invoiceId":"inv-2"}`)); err != nil {
		t.Fatal(err)
	}
	close(resume)
	if err := <-failed; err == nil {
		t.Fatal("первый экземпляр не мог подтвердить доставку: его транзакции нет")
	}
	pay.expect(t, 2, 1)
	if results(t, f) != 1 || outboxLen(t, f) != 1 {
		t.Fatalf("результатов %d, в очереди %d; ждали 1 и 1", results(t, f), outboxLen(t, f))
	}
}

// Сбой на втором событии пачки повторяет и первое: повтор — тот же ID, и списания остаются по одному.
func TestConsumerFailureRepeatsWholeBatch(t *testing.T) {
	f, pay := consumerFixture(t, 2)
	c, r := instance(t, f, pay)
	c.after = func(_ context.Context, e specrt.Envelope) error {
		if e.ID == "2" {
			return errors.New("ответ не пришёл")
		}
		return nil
	}
	if _, err := r.Once(t.Context()); err == nil || outboxLen(t, f) != 2 {
		t.Fatalf("пачка остаётся целиком: %v", err)
	}
	c.after = nil
	once(t, r, 2)
	pay.expect(t, 4, 2)
	if results(t, f) != 2 {
		t.Fatal("результат — один на событие")
	}
}

// Повтор доставки и новая попытка: та же запись, другое событие. Ключ из ID записи принял бы новую попытку за повтор.
func TestConsumerRedeliveryIsNotNewAttempt(t *testing.T) {
	for _, x := range []struct {
		name    string
		key     func(specrt.Envelope) string
		charges int
	}{
		{"ID события", nil, 2},
		{"ID записи — вторая попытка потеряна", func(e specrt.Envelope) string { return e.AggregateID }, 1},
	} {
		t.Run(x.name, func(t *testing.T) {
			f, pay := consumerFixture(t, 2) // обе попытки — по inv-1
			c, r := instance(t, f, pay)
			c.key, r.Batch = x.key, 1
			c.after = func(context.Context, specrt.Envelope) error { return errors.New("ответ не пришёл") }
			if _, err := r.Once(t.Context()); err == nil {
				t.Fatal("ждали ошибку")
			}
			c.after = nil
			once(t, r, 1)
			once(t, r, 1)
			pay.expect(t, 3, x.charges)
		})
	}
}

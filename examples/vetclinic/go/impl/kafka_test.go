package impl

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/kmsg"

	"specdev/specscript/kafkart"
	"specdev/specscript/specrt"
	"specdev/vetclinic/domain"
	"specdev/vetclinic/kafka"
	"specdev/vetclinic/pg"
)

// Контейнер Kafka общий: отличаем событие этого запуска по уникальному имени владельца,
// даже если другая тестовая база выдала тот же номер записи.
func TestOwnerRegisteredEndToEnd(t *testing.T) {
	url, brokers := os.Getenv("SPEC_PG_URL"), os.Getenv("SPEC_KAFKA_BROKERS")
	if url == "" || brokers == "" {
		t.Skip("нужны SPEC_PG_URL и SPEC_KAFKA_BROKERS")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	st := pg.ForTest(t, url)
	ids := specrt.NewScenarioIDs(map[string]string{"Owner": specrt.IDNumber})
	svc := domain.NewService(st, ids, Effects())
	name := "Тест " + specrt.UUIDv7()
	out, err := svc.Register(ctx, domain.Actor{Role: domain.RoleReceptionist, ID: "1003"},
		domain.RegisterInput{Name: name, Phone: "+79160000001"})
	if err != nil {
		t.Fatal(err)
	}
	if len(out.Created) != 1 {
		t.Fatalf("ожидался один владелец, создано: %v", out.Created)
	}
	id := out.Created[0].ID
	cl, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(brokers, ",")...), kgo.AllowAutoTopicCreation(),
		kgo.ConsumeTopics(kafka.Topics["Owner"]), kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()))
	if err != nil {
		t.Fatal(err)
	}
	defer cl.Close()
	relay := pg.Relay{DB: st.DB(), Pub: kafka.New(cl), Source: kafka.Source}
	if n, err := relay.Once(ctx); err != nil || n != 1 {
		t.Fatalf("отправка из outbox: n=%d, err=%v", n, err)
	}
	if n, err := relay.Once(ctx); err != nil || n != 0 {
		t.Fatalf("outbox должен быть пуст: n=%d, err=%v", n, err)
	}
	for {
		fetches := cl.PollFetches(ctx)
		if err := fetches.Err(); err != nil {
			t.Fatal(err)
		}
		for it := fetches.RecordIter(); !it.Done(); {
			r := it.Next()
			var e specrt.Envelope
			var data domain.OwnerRegistered
			if json.Unmarshal(r.Value, &e) != nil || json.Unmarshal(e.Data, &data) != nil || data.Name != name {
				continue
			}
			if string(r.Key) != id || e.AggregateID != id || data.OwnerID != id || e.Aggregate != "Owner" ||
				e.Type != "OwnerRegistered" || e.Source != kafka.Source || e.ID == "" {
				t.Fatalf("неверное событие регистрации: key=%s, value=%s", r.Key, r.Value)
			}
			return
		}
	}
}

// Сообщения лаборатории: готовый результат, повтор доставки, чужой номер, другой результат и отменённое направление.
func TestLabResultArrivedEndToEnd(t *testing.T) {
	brokers := os.Getenv("SPEC_KAFKA_BROKERS")
	if os.Getenv("SPEC_PG_URL") == "" || brokers == "" {
		t.Skip("нужны SPEC_PG_URL и SPEC_KAFKA_BROKERS")
	}
	lab := newLabClinic(t)
	lab.once()
	ctx, cancel := context.WithTimeout(t.Context(), 40*time.Second)
	defer cancel()
	c := kafka.Consumers(lab.desk.Svc)[0]
	c.Topic = "test.vet." + specrt.UUIDv7()
	c.Group, c.Errors = c.Topic, c.Topic+".errors"
	seen := make(chan error, 10)
	c.Done = func(_ *kgo.Record, err error) { seen <- err }
	cl, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(brokers, ",")...), kgo.AllowAutoTopicCreation(), kgo.ConsumeTopics(c.Errors),
		kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()))
	if err != nil {
		t.Fatal(err)
	}
	defer cl.Close()
	drop := kmsg.NewDeleteTopicsRequest()
	drop.TopicNames = []string{c.Topic, c.Errors}
	defer func() { _, _ = drop.RequestWith(context.WithoutCancel(ctx), cl) }()

	// одна запись — один раздел: порядок сообщений сохраняется
	send := func(order, result string) {
		t.Helper()
		body, _ := json.Marshal(map[string]string{"labOrderId": order, "resultId": result})
		if err := cl.ProduceSync(ctx, &kgo.Record{Topic: c.Topic, Key: []byte("lab"), Value: body}).FirstErr(); err != nil {
			t.Fatal(err)
		}
	}
	send(lab.id, "r-1")
	send(lab.id, "r-1")
	send("999999", "r-1")
	send(lab.id, "r-2")
	run, stop := context.WithCancel(ctx)
	done := make(chan error, 1)
	go func() { done <- kafkart.Consume(run, cl, slog.New(slog.DiscardHandler), c) }()
	defer func() {
		stop()
		if err := <-done; err != nil && !errors.Is(err, context.Canceled) {
			t.Error("приём:", err)
		}
	}()
	next := func() error {
		t.Helper()
		select {
		case err := <-seen:
			return err
		case <-ctx.Done():
			t.Fatal("сообщение не обработано")
			return nil
		}
	}
	for _, x := range []struct {
		what string
		want error
	}{{"результат", nil}, {"тот же ещё раз", nil}, {"неизвестное направление", specrt.ErrNotFound}, {"другой результат", domain.ErrResultAlreadyReceived}} {
		if err := next(); !errors.Is(err, x.want) {
			t.Fatalf("%s: %v; ждали %v", x.what, err, x.want)
		}
	}
	lab.once()
	if x := lab.want("файл получен", domain.LabOrderStatusReady, 1); *x.ResultID != "r-1" {
		t.Error("результат:", *x.ResultID)
	}
	for n := 0; n < 2; { // оба отложены: их разберёт человек
		f := cl.PollFetches(ctx)
		if ctx.Err() != nil {
			t.Fatalf("отложено %d из 2", n)
		}
		n += f.NumRecords()
	}
}

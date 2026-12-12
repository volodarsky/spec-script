package impl

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"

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

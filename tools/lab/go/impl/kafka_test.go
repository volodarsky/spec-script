package impl

import (
	"context"
	"io"
	"log/slog"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/kmsg"

	"specdev/lab/domain"
	"specdev/lab/kafka"
	"specdev/lab/pg"
	"specdev/specscript/kafkart"
	"specdev/specscript/specrt"
)

// Сообщение другого сервиса → команда: настоящие Kafka и Postgres. Повтор не выполняется второй раз, отказ — в тему отказов.
func TestMeterReadingEndToEnd(t *testing.T) {
	url, brokers := os.Getenv("SPEC_PG_URL"), os.Getenv("SPEC_KAFKA_BROKERS")
	if url == "" || brokers == "" {
		t.Skip("нужны SPEC_PG_URL и SPEC_KAFKA_BROKERS")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 40*time.Second)
	defer cancel()
	st := pg.ForTest(t, url)
	svc := domain.NewService(st, specrt.NewScenarioIDs(map[string]string{"Meter": specrt.IDNumber}), Effects())
	svc.SetPolicy(specrt.AllowAll)
	out, err := svc.InstallMeter(ctx, domain.Actor{Role: domain.RoleClerk, ID: "1"}, domain.InstallMeterInput{Serial: 7, Reading: 10})
	if err != nil {
		t.Fatal(err)
	}
	id := out.Created[0].ID
	cl, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(brokers, ",")...), kgo.AllowAutoTopicCreation())
	if err != nil {
		t.Fatal(err)
	}
	defer cl.Close()
	var c kafkart.Consumer
	for _, x := range kafka.Consumers(svc) {
		if x.Name == "meter-readings" {
			c = x
		}
	}
	if c.Topic != "gateway.readings" || c.Group != "lab" {
		t.Fatalf("запись из профиля: %+v", c)
	}
	// брокер общий: темы и группа этого запуска
	c.Topic = "test.lab." + specrt.UUIDv7()
	c.Group, c.Errors = c.Topic, c.Topic+".errors"
	defer func() { // у тестового брокера мало места: оставленные темы однажды не дадут создать новые
		drop := kmsg.NewDeleteTopicsRequest()
		drop.TopicNames = []string{c.Topic, c.Errors}
		dctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := drop.RequestWith(dctx, cl); err != nil {
			t.Error(err)
		}
	}()
	send := func(number, value string) {
		t.Helper()
		r := &kgo.Record{Topic: c.Topic, Key: []byte(id), Value: []byte(value), Headers: []kgo.RecordHeader{{Key: "id", Value: []byte(number)}}}
		if err := cl.ProduceSync(ctx, r).FirstErr(); err != nil {
			t.Fatal(err)
		}
	}
	send("a", `{"meterId":"`+id+`","reading":"9007199254740993","marks":[1],"gateway":"лишнее поле"}`)
	send("a", `{"meterId":"`+id+`","reading":"9007199254740993","marks":[1]}`)
	send("b", `{"meterId":"`+id+`","reading":"1","marks":[]}`)
	send("c", `{"meterId":"`+id+`","marks":[]}`)
	done := make(chan string, 10)
	c.Done = func(_ *kgo.Record, err error) {
		code := ""
		if err != nil {
			_, code = specrt.Status(err)
		}
		done <- code
	}
	rctx, stop := context.WithCancel(ctx)
	end := make(chan error, 1)
	go func() { end <- c.Run(rctx, cl, slog.New(slog.NewTextHandler(io.Discard, nil))) }()
	for i, want := range []string{"", "", "ReadingWentBack", "InvalidInput"} {
		select {
		case got := <-done:
			if got != want {
				t.Errorf("сообщение %d: %q, ожидалось %q", i, got, want)
			}
		case <-ctx.Done():
			t.Fatal("сообщение не обработано")
		}
	}
	stop()
	if err := <-end; err != nil {
		t.Error(err)
	}
	m, err := svc.GetMeter(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if m.Reading != 9007199254740993 || m.Step != 2 {
		t.Errorf("показание %d, шаг %d: сообщение выполнено не один раз", m.Reading, m.Step)
	}
}

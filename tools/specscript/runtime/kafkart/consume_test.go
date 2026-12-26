package kafkart

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/kmsg"

	"specdev/specscript/specrt"
)

func TestConsumerFields(t *testing.T) {
	c := Consumer{Name: "lab", Fields: []string{"id", "note", "big"}}
	got, err := c.fields([]byte(`{"id":"1","note":null,"extra":{"x":1},"big":9007199254740993}`))
	if err != nil || string(got) != `{"big":9007199254740993,"id":"1"}` {
		t.Errorf("лишнее и пустое не читается: %s %v", got, err)
	}
	for _, bad := range []string{``, `{`, `[]`, `null`, `"x"`} {
		if _, err := c.fields([]byte(bad)); !errors.Is(err, specrt.ErrInvalidInput) {
			t.Errorf("%q: %v", bad, err)
		}
	}
	c.Envelope = true
	if got, err = c.fields([]byte(`{"type":"X","data":{"id":"2"}}`)); err != nil || string(got) != `{"id":"2"}` {
		t.Errorf("конверт: %s %v", got, err)
	}
	if _, err = c.fields([]byte(`{"id":"2"}`)); !errors.Is(err, specrt.ErrInvalidInput) {
		t.Errorf("без data: %v", err)
	}
}

func TestRecordID(t *testing.T) {
	fields := []byte(`{"id":"7","v":"x"}`)
	if id, data, err := RecordID(fields, "id", false); err != nil || id != "7" || string(data) != `{"v":"x"}` {
		t.Error(id, string(data), err)
	}
	if id, data, err := RecordID(fields, "id", true); err != nil || id != "7" || string(data) != string(fields) {
		t.Error(id, string(data), err)
	}
	for _, bad := range []string{`{"v":"x"}`, `{"id":7}`} {
		if _, _, err := RecordID([]byte(bad), "id", false); !errors.Is(err, specrt.ErrInvalidInput) {
			t.Errorf("%s: %v", bad, err)
		}
	}
}

func TestConsumerKey(t *testing.T) {
	h := func(kv ...string) (out []kgo.RecordHeader) {
		for i := 0; i < len(kv); i += 2 {
			out = append(out, kgo.RecordHeader{Key: kv[i], Value: []byte(kv[i+1])})
		}
		return out
	}
	env := func(s string) *kgo.Record {
		return &kgo.Record{Value: []byte(s), Headers: h("id", "42", "source", "поле")}
	}
	since := time.Date(2026, 12, 26, 9, 55, 0, 0, time.UTC) // время события минус расхождение часов
	for _, x := range []struct {
		envelope bool
		r        *kgo.Record
		want     []specrt.KnownKey
	}{
		{false, &kgo.Record{Topic: "a", Partition: 2, Offset: 7}, []specrt.KnownKey{{Key: "kafka:lab:a/2/7"}}},
		{false, &kgo.Record{Headers: h("id", "42")}, []specrt.KnownKey{{Key: "kafka:lab:42"}}},
		{false, &kgo.Record{Headers: h("id", "42", "source", "a#b")}, []specrt.KnownKey{{Key: "kafka:lab:a%23b#42"}, {Key: "kafka:lab:42"}}},
		{false, &kgo.Record{Headers: h("id", "42", "source", "shop", "time", "2026-12-26T10:00:00Z")}, []specrt.KnownKey{{Key: "kafka:lab:shop#42"}, {Key: "kafka:lab:42", Since: since}}},
		// конверт: заголовок source — поле события, а не отправитель
		{true, env(`{"source":"shop","time":"2026-12-26T10:00:00Z","data":{}}`), []specrt.KnownKey{{Key: "kafka:lab:shop#42"}, {Key: "kafka:lab:42", Since: since}}},
		{true, env(`{"data":{}}`), []specrt.KnownKey{{Key: "kafka:lab:42"}}},
	} {
		ctx := Consumer{Name: "lab", Envelope: x.envelope}.keyed(t.Context(), x.r)
		if got := specrt.KnownKeys(ctx, specrt.RequestKey(ctx)); !reflect.DeepEqual(got, x.want) {
			t.Errorf("%+v, ожидалось %+v", got, x.want)
		}
	}
}

func TestConsumerPermanent(t *testing.T) {
	for err, want := range map[error]bool{
		specrt.Invalid("id", "required"): true, specrt.ErrNotFound: true, &specrt.DomainError{Code: "TooLate"}: true,
		errors.New("база недоступна"): false, context.DeadlineExceeded: false, context.Canceled: false, specrt.ErrNoBranch: false,
	} {
		if permanent(err) != want {
			t.Errorf("%v: ожидалось %v", err, want)
		}
	}
}

func TestConsumerPause(t *testing.T) {
	c := Consumer{}
	if c.pause(0) != time.Second || c.pause(2) != 4*time.Second || c.pause(100) != 30*time.Second {
		t.Error(c.pause(0), c.pause(2), c.pause(100))
	}
}

func TestConsumerPartitions(t *testing.T) {
	p, m := &partitions{}, map[string][]int32{"a": {1}}
	p.set(m, true)
	term := p.now()
	p.set(map[string][]int32{"a": {2}}, true)
	if !p.same(1, term) || p.same(2, term) || p.same(3, term) {
		t.Error("раздел своего назначения")
	}
	p.set(m, false)
	if p.same(1, p.now()) {
		t.Error("раздел отобран")
	}
	p.set(m, true)
	if p.same(1, term) || !p.same(1, p.now()) {
		t.Error("раздел вернули: прежние сообщения не берутся")
	}
}

// Настоящий брокер: сбой повторяется на месте, отказ уходит в тему ошибок, чужой тип пропускается, после перезапуска
// чтение продолжается с закреплённого места; без темы ошибок раздел ждёт.
func TestConsumerBroker(t *testing.T) {
	brokers := os.Getenv("SPEC_KAFKA_BROKERS")
	if brokers == "" {
		t.Skip("нужен SPEC_KAFKA_BROKERS")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 60*time.Second)
	defer cancel()
	cl, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(brokers, ",")...), kgo.RecordPartitioner(kgo.ManualPartitioner()))
	if err != nil {
		t.Fatal(err)
	}
	defer cl.Close()
	topic := "test.consume." + specrt.UUIDv7()
	create := kmsg.NewCreateTopicsRequest()
	for _, name := range []string{topic, topic + ".errors"} {
		x := kmsg.NewCreateTopicsRequestTopic()
		x.Topic, x.NumPartitions, x.ReplicationFactor = name, 1, 1
		create.Topics = append(create.Topics, x)
	}
	if _, err := create.RequestWith(ctx, cl); err != nil {
		t.Fatal(err)
	}
	defer func() {
		drop := kmsg.NewDeleteTopicsRequest()
		drop.TopicNames = []string{topic, topic + ".errors"}
		_, _ = drop.RequestWith(context.Background(), cl)
	}()
	send := func(typ, value string) {
		t.Helper()
		r := &kgo.Record{Topic: topic, Key: []byte("k"), Value: []byte(value), Headers: []kgo.RecordHeader{{Key: "type", Value: []byte(typ)}}}
		if err := cl.ProduceSync(ctx, r).FirstErr(); err != nil {
			t.Fatal(err)
		}
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	type done struct{ value, err string }
	start := func(errs string) (chan string, chan done, func()) {
		calls, out := make(chan string, 100), make(chan done, 100)
		down := true
		c := Consumer{Name: "lab", Topic: topic, Group: topic, Type: "Result", Fields: []string{"v"}, Errors: errs, Pause: 20 * time.Millisecond,
			Handle: func(_ context.Context, f []byte) error {
				calls <- string(f)
				if strings.Contains(string(f), "bad") {
					return &specrt.DomainError{Code: "TooLate"}
				}
				if strings.Contains(string(f), "slow") && down {
					down = false
					return errors.New("база недоступна")
				}
				return nil
			},
			Done: func(r *kgo.Record, err error) {
				d := done{value: string(r.Value)}
				if err != nil {
					_, d.err = specrt.Status(err)
				}
				out <- d
			}}
		rctx, stop := context.WithCancel(ctx)
		end := make(chan error, 1)
		go func() { end <- c.Run(rctx, cl, log) }()
		return calls, out, func() {
			stop()
			if err := <-end; err != nil {
				t.Error(err)
			}
		}
	}
	next := func(out chan done) done {
		t.Helper()
		select {
		case d := <-out:
			return d
		case <-ctx.Done():
			t.Fatal("сообщение не обработано")
			return done{}
		}
	}
	send("Result", `{"v":"slow"}`)
	send("Other", `{"v":"чужое"}`)
	send("Result", `{"v":"bad"}`)
	send("Result", `не JSON`)
	send("Result", `{"v":"ok"}`)
	calls, out, stop := start(topic + ".errors")
	for i, want := range []done{{`{"v":"slow"}`, ""}, {`{"v":"bad"}`, "TooLate"}, {`не JSON`, "InvalidInput"}, {`{"v":"ok"}`, ""}} {
		if got := next(out); got != want {
			t.Fatalf("%d: %+v, ожидалось %+v", i, got, want)
		}
	}
	stop()
	if n := len(calls); n != 4 { // slow дважды, bad и ok
		t.Errorf("вызовов: %d", n)
	}
	rd, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(brokers, ",")...), kgo.ConsumeTopics(topic+".errors"), kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()))
	if err != nil {
		t.Fatal(err)
	}
	defer rd.Close()
	var kept []*kgo.Record
	for len(kept) < 2 {
		f := rd.PollFetches(ctx)
		if err := f.Err(); err != nil {
			t.Fatal(err)
		}
		kept = append(kept, f.Records()...)
	}
	if r := kept[0]; string(r.Value) != `{"v":"bad"}` || string(r.Key) != "k" || header(r, "error") != "TooLate" || header(r, "type") != "Result" || header(r, "source-topic") != topic || header(r, "source-offset") != "2" {
		t.Errorf("отложенное сообщение: %s %+v", r.Value, r.Headers)
	}
	// перезапуск без темы ошибок: прежние сообщения не приходят, на отказе раздел ждёт, следующее не обгоняет
	send("Result", `{"v":"ok2"}`)
	send("Result", `{"v":"bad2"}`)
	send("Result", `{"v":"ok3"}`)
	calls, out, stop = start("")
	if got := next(out); got.value != `{"v":"ok2"}` {
		t.Errorf("после перезапуска: %+v", got)
	}
	for range 4 { // ok2 и повторы bad2
		select {
		case <-calls:
		case <-ctx.Done():
			t.Fatal("повторов нет")
		}
	}
	stop()
	if len(out) != 0 {
		t.Errorf("сообщение после отказа обогнало его: %+v", <-out)
	}
}

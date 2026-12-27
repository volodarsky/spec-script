package kafkart

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/url"
	"os"
	"reflect"
	"strings"
	"sync/atomic"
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

func decided(t *testing.T, r *kgo.Record) decision {
	t.Helper()
	d, err := decisionOf(r)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

// Решение о повторе: только три записи. Остальное — отказ до команды, есть у сообщения прежний ключ или нет.
func TestConsumerDecision(t *testing.T) {
	for value, want := range map[string]decision{"no": {made: true}, "yes": {made: true, repeat: true}, "yes:12": {made: true, repeat: true, entry: 12}, "yes:9223372036854775807": {made: true, repeat: true, entry: 1<<63 - 1}} {
		if got := decided(t, &kgo.Record{Headers: []kgo.RecordHeader{{Key: headerRepeat, Value: []byte(value)}}}); got != want {
			t.Errorf("%q: %+v", value, got)
		}
	}
	if got := decided(t, &kgo.Record{}); got != (decision{}) {
		t.Errorf("без заголовка: %+v", got)
	}
	bad := [][]string{{"no", "no"}, {"no", "yes"}, {"yes", ""}}
	for _, s := range []string{"", " ", "no:garbage", "no:12", "no:", "yes:", "yes:0", "yes:-1", "yes:+1", "yes:012", "yes: 1", "yes:1 ", "yes:1:2", "yes:0x1", "yes:1_0", "yes:9223372036854775808", "yes:garbage", " no", "no ", "No", "YES", "may be", "может быть", ":", ":12", "yes\x00"} {
		bad = append(bad, []string{s})
	}
	bodies := map[bool]string{false: `{"id":"m"}`, true: `{"source":"A","data":{"id":"m"}}`}
	for _, values := range bad {
		for envelope, body := range bodies {
			for _, id := range []string{"", "7"} {
				r := &kgo.Record{Topic: "a", Offset: 10, Value: []byte(body), Headers: []kgo.RecordHeader{{Key: "id", Value: []byte(id)}, {Key: "source", Value: []byte("A")},
					{Key: "source-topic", Value: []byte("a")}, {Key: "source-partition", Value: []byte("1")}, {Key: "source-offset", Value: []byte("3")}}}
				for _, v := range values {
					r.Headers = append(r.Headers, kgo.RecordHeader{Key: headerRepeat, Value: []byte(v)})
				}
				c := Consumer{Name: "readings", Errors: "e", Envelope: envelope, Fields: []string{"id"}, Handle: func(context.Context, []byte) error {
					t.Errorf("%q: команда выполнена", values)
					return nil
				}}
				err := c.once(t.Context(), r)
				if err == nil || !permanent(err) || !strings.HasPrefix(err.Error(), headerRepeat+": ") {
					t.Fatalf("%q: %v", values, err)
				}
				// исправленное решение — о том же месте
				out := c.rejected(r, err)
				if header(out, "error") != "InvalidInput" || header(out, headerRepeat) != "" || header(out, "source-partition")+"/"+header(out, "source-offset") != "1/3" {
					t.Fatalf("%q: %+v", values, out.Headers)
				}
			}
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
	at := func(kv ...string) *kgo.Record {
		return &kgo.Record{Topic: "a", Partition: 2, Offset: 7, Headers: h(kv...)}
	}
	k := func(key string, since time.Time, unsure bool) specrt.KnownKey {
		return specrt.KnownKey{Key: "kafka:lab:" + key, Since: since, Unsure: unsure}
	}
	none, never, long := (*string)(nil), time.Time{}, strings.Repeat("я", 400)
	const clock = "2026-12-26T10:00:00Z"
	type keys = []specrt.KnownKey
	for i, x := range []struct {
		envelope bool
		before   *string // FormerSource
		plain    bool    // PlainIDs
		r        *kgo.Record
		key      string
		former   keys
	}{
		// без номера — место в теме; до 1.71.0 так мог выглядеть и чей-то номер
		{false, none, false, at(), "offset:a:2:7", keys{k("a/2/7", never, true)}},
		{false, none, true, at(), "offset:a:2:7", keys{k("a/2/7", never, false)}},
		{false, none, true, at("id", ""), "offset:a:2:7", keys{k("a/2/7", never, false)}},
		{false, none, false, at("id", "42"), "event::42", keys{k("#42", never, true), k("42", never, true)}},
		{false, none, false, at("id", "42", "source", "a#b"), "event:a%23b:42", keys{k("a%23b#42", never, true), k("42", never, true)}},
		{false, none, false, at("id", "42", "source", "shop", "time", clock), "event:shop:42", keys{k("shop#42", since, true), k("42", since, true)}},
		{false, none, false, at("id", "42", "source", "shop", "time", "вчера"), "event:shop:42", keys{k("shop#42", never, true), k("42", never, true)}},
		// в номерах не было «#» и «/»: ключ с отправителем однозначен, а время, поставленное заново, его не отменяет
		{false, none, true, at("id", "42", "source", "shop", "time", clock), "event:shop:42", keys{k("shop#42", never, false), k("42", since, true)}},
		{false, none, true, at("id", "B#7", "source", "shop"), "event:shop:B%237", keys{k("shop#B#7", never, false)}},
		// конверт: заголовок source — поле события, а не отправитель
		{true, none, false, env(`{"source":"shop","time":"2026-12-26T10:00:00Z","data":{}}`), "event:shop:42", keys{k("shop#42", since, true), k("42", since, true)}},
		{true, none, false, env(`{"data":{}}`), "event::42", keys{k("#42", never, true), k("42", never, true)}},
		// прежний отправитель известен: его повтор узнаётся, чужому сообщению номер без отправителя не мешает
		{false, From("shop"), true, at("id", "42", "source", "shop", "time", clock), "event:shop:42", keys{k("shop#42", never, false), k("42", since, false)}},
		{false, From("shop"), true, at("id", "42", "source", "crm"), "event:crm:42", keys{k("crm#42", never, false)}},
		{false, From("shop"), true, at("id", "42"), "event::42", keys{k("#42", never, false)}},
		{false, From(""), true, at("id", "42"), "event::42", keys{k("#42", never, false), k("42", never, false)}},
		// номер «B#7» под ключом без отправителя мог быть и номером 7 от B
		{false, From(""), false, at("id", "B#7"), "event::B%237", keys{k("#B#7", never, true), k("B#7", never, true)}},
		// решение человека — важнее
		{false, none, false, at("id", "42", "source", "shop", headerRepeat, "no"), "event:shop:42", nil},
		{false, From("crm"), false, at("id", "42", "source", "shop", headerRepeat, "yes", "time", clock), "event:shop:42", keys{k("shop#42", never, false), k("42", never, false)}},
		// сообщение без номера вернули в тему: решение — о прежнем месте; без решения прежнее место ни при чём
		{false, none, false, at(headerRepeat, "yes", "source-topic", "a", "source-partition", "1", "source-offset", "3"), "offset:a:1:3", keys{k("a/1/3", never, false)}},
		{false, none, false, at("source-topic", "a", "source-partition", "1", "source-offset", "3"), "offset:a:2:7", keys{k("a/2/7", never, true)}},
		// длинный номер — отпечатком, а не обрезанным
		{false, none, true, at("id", long), fmt.Sprintf("event-sha256:%x", sha256.Sum256([]byte(":"+url.QueryEscape(long)))), keys{k("#"+long, never, false), k(long, never, true)}},
	} {
		ctx := Consumer{Name: "lab", Envelope: x.envelope, FormerSource: x.before, PlainIDs: x.plain}.keyed(t.Context(), x.r, decided(t, x.r))
		want := append(keys{{Key: "kafka-v2:lab:" + x.key}}, x.former...)
		if got := specrt.KnownKeys(ctx, specrt.RequestKey(ctx)); !reflect.DeepEqual(got, want) {
			t.Errorf("%d: %+v, ожидалось %+v", i, got, want)
		}
	}
}

// Общие примеры ключей: по ним же их проверяет путь события в e2e --services (src/services-trace.ts).
func TestConsumerKeyExamples(t *testing.T) {
	b, err := os.ReadFile("testdata/keys.json")
	if err != nil {
		t.Fatal(err)
	}
	var all []struct {
		Consumer, Kind, Key string
		Parts               []string
	}
	if err := json.Unmarshal(b, &all); err != nil || len(all) == 0 {
		t.Fatal(err, len(all))
	}
	for _, x := range all {
		h := func(k, v string) kgo.RecordHeader { return kgo.RecordHeader{Key: k, Value: []byte(v)} }
		r := &kgo.Record{Topic: "other"}
		if x.Kind == "event" {
			r.Headers = []kgo.RecordHeader{h("source", x.Parts[0]), h("id", x.Parts[1])}
		} else { // место — из заголовков возвращённого сообщения
			r.Headers = []kgo.RecordHeader{h("source-topic", x.Parts[0]), h("source-partition", x.Parts[1]), h("source-offset", x.Parts[2]), h(headerRepeat, "no")}
		}
		if got := specrt.RequestKey(Consumer{Name: x.Consumer}.keyed(t.Context(), r, decided(t, r))); got != x.Key {
			t.Errorf("%q: %s, ожидалось %s", x.Parts, got, x.Key)
		}
	}
}

// Составные части ключа не сливаются: у разных отправителя, номера и места в теме ключи разные.
func TestConsumerKeysDiffer(t *testing.T) {
	parts, seen := []string{"", "a", "b", "a#", "#b", "a#b", "a%23", "7", "#7", "a/2/7", "a:2:7", ":", "::", "+", " ", "%", "поле", "\x00", "\xff"}, map[string]string{}
	for _, name := range []string{"lab", "lab-event"} {
		for _, source := range parts {
			for _, id := range parts[1:] {
				r := &kgo.Record{Headers: []kgo.RecordHeader{{Key: "id", Value: []byte(id)}, {Key: "source", Value: []byte(source)}}}
				key, who := specrt.RequestKey(Consumer{Name: name}.keyed(t.Context(), r, decision{})), name+"\x00"+source+"\x00"+id
				if was, ok := seen[key]; ok {
					t.Errorf("%s: %q и %q", key, was, who)
				}
				seen[key] = who
			}
		}
		if place := specrt.RequestKey(Consumer{Name: name}.keyed(t.Context(), &kgo.Record{Topic: "a", Partition: 2, Offset: 7}, decision{})); seen[place] != "" {
			t.Errorf("место в теме совпало с номером: %s", place)
		}
	}
}

// Отложенное сообщение подали снова, и оно снова не принято: причина — новая, прежнее решение не остаётся.
func TestConsumerRejectedAgain(t *testing.T) {
	c := Consumer{Name: "lab", Errors: "e"}
	first := c.rejected(&kgo.Record{Topic: "a", Offset: 7, Headers: []kgo.RecordHeader{{Key: "id", Value: []byte("42")}}}, specrt.ErrRepeatUnclear.With("был"))
	first.Topic, first.Offset, first.Headers = "a", 9, append(first.Headers, kgo.RecordHeader{Key: "specscript-repeat", Value: []byte("no")})
	again := c.rejected(first, &specrt.DomainError{Code: "TooLate"})
	if header(first, "error") != "RepeatUnclear" || header(again, "error") != "TooLate" || header(again, "specscript-repeat") != "" || header(again, "id") != "42" || len(again.Headers) != 6 || header(again, "source-offset") != "7" {
		t.Errorf("%+v", again.Headers)
	}
}

func TestConsumerPermanent(t *testing.T) {
	for err, want := range map[error]bool{
		specrt.Invalid("id", "required"): true, specrt.ErrNotFound: true, &specrt.DomainError{Code: "TooLate"}: true, specrt.ErrRepeatUnclear.With("x"): true,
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

// lines — сколько раз в журнал записано «сообщение не обработано».
type lines struct {
	slog.Handler
	n *atomic.Int32
}

func (l lines) WithAttrs([]slog.Attr) slog.Handler { return l }
func (l lines) Handle(_ context.Context, r slog.Record) error {
	if strings.HasPrefix(r.Message, "сообщение не обработано") {
		l.n.Add(1)
	}
	return nil
}

// Настоящий брокер: решение записано с опечаткой, тема ошибок не принимает, а раздел тем временем переходит другому участнику группы.
// Команда не выполняется, сообщение не теряется, и исправленное решение — о том же месте в теме.
func TestConsumerBadDecisionMoves(t *testing.T) {
	brokers := os.Getenv("SPEC_KAFKA_BROKERS")
	if brokers == "" {
		t.Skip("нужен SPEC_KAFKA_BROKERS")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 90*time.Second)
	defer cancel()
	cl, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(brokers, ",")...), kgo.RecordPartitioner(kgo.ManualPartitioner()))
	if err != nil {
		t.Fatal(err)
	}
	defer cl.Close()
	topic := "test.moves." + specrt.UUIDv7()
	create := func(name string, partitions int32) {
		t.Helper()
		req, x := kmsg.NewCreateTopicsRequest(), kmsg.NewCreateTopicsRequestTopic()
		x.Topic, x.NumPartitions, x.ReplicationFactor = name, partitions, 1
		req.Topics = append(req.Topics, x)
		if resp, err := req.RequestWith(ctx, cl); err != nil || resp.Topics[0].ErrorCode != 0 {
			t.Fatal(name, err, resp)
		}
	}
	create(topic, 2)
	defer func() {
		drop := kmsg.NewDeleteTopicsRequest()
		drop.TopicNames = []string{topic, topic + ".errors"}
		_, _ = drop.RequestWith(context.Background(), cl)
	}()
	send := func(p int32, decision string, more ...kgo.RecordHeader) {
		t.Helper()
		r := &kgo.Record{Topic: topic, Partition: p, Value: []byte(fmt.Sprintf(`{"v":"%d"}`, p)), Headers: append(more, kgo.RecordHeader{Key: headerRepeat, Value: []byte(decision)})}
		if err := cl.ProduceSync(ctx, r).FirstErr(); err != nil {
			t.Fatal(err)
		}
	}
	until := func(what string, ok func() bool) {
		t.Helper()
		for !ok() {
			if !sleep(ctx, 20*time.Millisecond) {
				t.Fatal("не дождались: " + what)
			}
		}
	}
	var handled atomic.Int32
	done := make(chan error, 100)
	start := func() (*atomic.Int32, func()) {
		n := &atomic.Int32{}
		c := Consumer{Name: "lab", Topic: topic, Group: topic, Fields: []string{"v"}, Errors: topic + ".errors", Pause: 20 * time.Millisecond,
			Handle: func(context.Context, []byte) error { handled.Add(1); return nil }, Done: func(_ *kgo.Record, err error) { done <- err }}
		rctx, stop := context.WithCancel(ctx)
		end := make(chan error, 1)
		go func() { end <- c.Run(rctx, cl, slog.New(lines{slog.NewTextHandler(io.Discard, nil), n})) }()
		return n, func() {
			stop()
			if err := <-end; err != nil {
				t.Error(err)
			}
		}
	}
	send(0, "no:garbage")
	send(1, "no:garbage")
	first, stopFirst := start() // темы ошибок ещё нет: отложить некуда
	until("первый участник повторяет", func() bool { return first.Load() > 0 })
	second, stopSecond := start()
	defer stopSecond()
	until("раздел перешёл второму", func() bool { return second.Load() > 0 })
	if handled.Load() != 0 || len(done) != 0 {
		t.Fatalf("команд %d, закончено %d: отложить было некуда", handled.Load(), len(done))
	}
	stopFirst() // оба раздела — у второго
	create(topic+".errors", 1)
	rd, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(brokers, ",")...), kgo.ConsumeTopics(topic+".errors"), kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()))
	if err != nil {
		t.Fatal(err)
	}
	defer rd.Close()
	kept := map[string]*kgo.Record{}
	for len(kept) < 2 {
		f := rd.PollFetches(ctx)
		if ctx.Err() != nil {
			t.Fatalf("отложено %d из 2", len(kept))
		}
		for _, r := range f.Records() {
			kept[header(r, "source-partition")+"/"+header(r, "source-offset")] = r
		}
	}
	for at, r := range kept {
		if header(r, "error") != "InvalidInput" || header(r, headerRepeat) != "" || at != "0/0" && at != "1/0" {
			t.Errorf("%s: %+v", at, r.Headers)
		}
	}
	for range 2 {
		if err := <-done; !errors.Is(err, specrt.ErrInvalidInput) {
			t.Errorf("отказ: %v", err)
		}
	}
	if handled.Load() != 0 {
		t.Errorf("команда выполнена с неверным решением: %d", handled.Load())
	}
	fixed := kept["1/0"]
	send(0, "no", fixed.Headers...) // вернули в другой раздел
	select {
	case err := <-done:
		if err != nil || handled.Load() != 1 {
			t.Errorf("исправленное решение: %v, команд %d", err, handled.Load())
		}
	case <-ctx.Done():
		t.Fatal("исправленное решение не обработано")
	}
	back := &kgo.Record{Topic: topic, Partition: 0, Offset: 1, Headers: fixed.Headers}
	if a, b, c := place(back, true); a+"/"+b+"/"+c != topic+"/1/0" {
		t.Errorf("место: %s/%s/%s", a, b, c)
	}
}

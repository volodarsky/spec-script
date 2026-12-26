// Package kafkart — отправка событий в Kafka (specrt.Publisher). От модели не зависит:
// темы — из проекта (kafka/zz_topics.go), там же обёртки New и Record.
package kafkart

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"

	"specdev/specscript/specrt"
)

// Publisher — сообщение на событие: тема по агрегату (Topics), ключ — ID агрегата,
// значение — конверт JSON (specrt.Envelope), заголовки type и id — чтобы фильтровать, не разбирая тело.
// Клиент — идемпотентный продюсер franz-go (по умолчанию): повтор внутри клиента не дублирует и не переставляет сообщения.
// Своё для отдельных событий — Routes.
type Publisher struct {
	cl     *kgo.Client
	topics map[string]string
	routes Routes
}

// Route — сообщение одного события, если оно отличается от общего правила.
type Route struct {
	Topic   string   // тема; пусто — тема агрегата
	Key     string   // поле события — ключ сообщения; пусто или у события нет значения — ID агрегата
	Headers []string // поля события — заголовки с тем же именем; нет значения — нет заголовка
	Data    bool     // значение — только данные события, без конверта; номер, имя, отправитель и время события — в заголовках id, type, source и time
}

// Routes — «Агрегат.Событие» → сообщение.
type Routes map[string]Route

// New — topics: тема для событий агрегата.
func New(cl *kgo.Client, topics map[string]string) *Publisher {
	return NewRouted(cl, topics, nil)
}

// NewRouted — как New; routes — исключения для отдельных событий.
func NewRouted(cl *kgo.Client, topics map[string]string, routes Routes) *Publisher {
	return &Publisher{cl: cl, topics: topics, routes: routes}
}

// Publish ждёт подтверждения всех сообщений; ошибка — хотя бы одно не записано (Relay повторит пачку).
func (p *Publisher) Publish(ctx context.Context, events []specrt.Envelope) error {
	recs := make([]*kgo.Record, 0, len(events))
	for _, e := range events {
		r, err := p.routes.Record(e, p.topics)
		if err != nil {
			return err
		}
		recs = append(recs, r)
	}
	return p.cl.ProduceSync(ctx, recs...).FirstErr()
}

// Record — сообщение Kafka для события, без исключений.
func Record(e specrt.Envelope, topics map[string]string) (*kgo.Record, error) {
	return Routes(nil).Record(e, topics)
}

// Record — сообщение Kafka для события: исключение, если оно есть, иначе общее правило.
func (rs Routes) Record(e specrt.Envelope, topics map[string]string) (*kgo.Record, error) {
	route := rs[e.Aggregate+"."+e.Type]
	topic := route.Topic
	if topic == "" {
		topic = topics[e.Aggregate]
	}
	if topic == "" {
		return nil, fmt.Errorf("kafka: нет темы для агрегата %s (событие %s)", e.Aggregate, e.Type)
	}
	v, err := json.Marshal(e)
	if err != nil {
		return nil, err
	}
	r := &kgo.Record{
		Topic: topic, Key: []byte(e.AggregateID), Value: v, Timestamp: e.Time,
		Headers: []kgo.RecordHeader{{Key: "type", Value: []byte(e.Type)}, {Key: "id", Value: []byte(e.ID)}},
	}
	if route.Data {
		r.Value = e.Data
		r.Headers = append(r.Headers, kgo.RecordHeader{Key: "source", Value: []byte(e.Source)}, kgo.RecordHeader{Key: "time", Value: []byte(e.Time.Format(time.RFC3339Nano))})
	}
	if route.Key == "" && len(route.Headers) == 0 {
		return r, nil
	}
	var data map[string]json.RawMessage
	if err := json.Unmarshal(e.Data, &data); err != nil {
		return nil, fmt.Errorf("kafka: данные события %s: %w", e.Type, err)
	}
	if v, ok := text(data[route.Key]); ok {
		r.Key = v
	}
	for _, name := range route.Headers {
		if v, ok := text(data[name]); ok {
			r.Headers = append(r.Headers, kgo.RecordHeader{Key: name, Value: v})
		}
	}
	return r, nil
}

// text — значение поля для ключа и заголовка: строка — без кавычек, число и логическое — как в JSON; нет значения — false.
func text(raw json.RawMessage) ([]byte, bool) {
	if len(raw) == 0 || string(raw) == "null" {
		return nil, false
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return []byte(s), true
	}
	return raw, true
}

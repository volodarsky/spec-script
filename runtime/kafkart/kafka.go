// Package kafkart — отправка событий в Kafka (specrt.Publisher). От модели не зависит:
// темы — из проекта (kafka/zz_topics.go), там же обёртки New и Record.
package kafkart

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/twmb/franz-go/pkg/kgo"

	"specdev/specscript/specrt"
)

// Publisher — сообщение на событие: тема по агрегату (Topics), ключ — ID агрегата,
// значение — конверт JSON (specrt.Envelope), заголовки type и id — чтобы фильтровать, не разбирая тело.
// Клиент — идемпотентный продюсер franz-go (по умолчанию): повтор внутри клиента не дублирует и не переставляет сообщения.
type Publisher struct {
	cl     *kgo.Client
	topics map[string]string
}

// New — topics: тема для событий агрегата.
func New(cl *kgo.Client, topics map[string]string) *Publisher {
	return &Publisher{cl: cl, topics: topics}
}

// Publish ждёт подтверждения всех сообщений; ошибка — хотя бы одно не записано (Relay повторит пачку).
func (p *Publisher) Publish(ctx context.Context, events []specrt.Envelope) error {
	recs := make([]*kgo.Record, 0, len(events))
	for _, e := range events {
		r, err := Record(e, p.topics)
		if err != nil {
			return err
		}
		recs = append(recs, r)
	}
	return p.cl.ProduceSync(ctx, recs...).FirstErr()
}

// Record — сообщение Kafka для события.
func Record(e specrt.Envelope, topics map[string]string) (*kgo.Record, error) {
	topic, ok := topics[e.Aggregate]
	if !ok {
		return nil, fmt.Errorf("kafka: нет темы для агрегата %s (событие %s)", e.Aggregate, e.Type)
	}
	v, err := json.Marshal(e)
	if err != nil {
		return nil, err
	}
	return &kgo.Record{
		Topic: topic, Key: []byte(e.AggregateID), Value: v, Timestamp: e.Time,
		Headers: []kgo.RecordHeader{{Key: "type", Value: []byte(e.Type)}, {Key: "id", Value: []byte(e.ID)}},
	}, nil
}

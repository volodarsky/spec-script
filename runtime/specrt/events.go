package specrt

// Доставка событий из outbox обработчикам внутри процесса (без брокера): domain.Subscribers -> Deliver.
//
// pg.Relay читает outbox и вызывает Publisher.Publish; пачка удаляется из outbox, только если Publish вернул nil.
// Значит, доставка «хотя бы один раз»: при ошибке любого обработчика пачка придёт снова целиком.
// Поэтому обработчик:
//   - идемпотентен — читает агрегат и пропускает событие, если состояние уже не то;
//   - возвращает ошибку только когда повтор может помочь (база недоступна, конфликт записи);
//     ошибка, которую повтор не исправит, остановит доставку всех следующих событий.

import (
	"context"
	"encoding/json"
	"fmt"
)

// Deliver разбирает данные события в T и вызывает обработчики по порядку.
// Данные не разбираются — повтор не поможет: bad (если задан) и событие пропускается.
func Deliver[T any](ctx context.Context, e Envelope, handlers []func(context.Context, T) error, bad func(Envelope, error)) error {
	if len(handlers) == 0 {
		return nil
	}
	var data T
	if err := json.Unmarshal(e.Data, &data); err != nil {
		if bad != nil {
			bad(e, err)
		}
		return nil
	}
	for _, h := range handlers {
		if err := h(ctx, data); err != nil {
			return fmt.Errorf("событие %s (%s %s): %w", e.Type, e.Aggregate, e.AggregateID, err)
		}
	}
	return nil
}

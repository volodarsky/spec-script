package specrt

// Доставка событий из outbox обработчикам внутри процесса (без брокера): domain.Subscribers -> Deliver.
//
// pg.Relay читает outbox и вызывает Publisher.Publish; пачка удаляется из outbox, только если Publish вернул nil.
// Значит, доставка «хотя бы один раз»: при ошибке любого обработчика пачка придёт снова целиком.
// Поэтому обработчик:
//   - идемпотентен — читает агрегат и пропускает событие, если состояние уже не то;
//   - возвращает ошибку только когда повтор может помочь (база недоступна, конфликт записи);
//     ошибка, которую повтор не исправит, остановит доставку всех следующих событий;
//   - внешнему сервису передаёт ключ идемпотентности из EventOf(ctx).ID: у повторной доставки ID прежний, у новой
//     попытки (новая команда — новое событие) — другой. ID записи для этого не годится: он у всех попыток один.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
)

// ErrUnknownEvent — причина в Subscribers.Bad: такого события нет в модели этой версии сервиса. Его записала другая
// версия (новая — рядом при обновлении, прежняя — до удаления события из модели).
var ErrUnknownEvent = errors.New("такого события нет в модели этой версии")

type eventCtx struct{}

// EventOf — конверт события, которое сейчас обрабатывается; пусто (false) — вызов не из Deliver.
// ID — номер в outbox этой базы: один и тот же у каждой повторной доставки.
func EventOf(ctx context.Context) (Envelope, bool) {
	e, ok := ctx.Value(eventCtx{}).(Envelope)
	return e, ok
}

// Deliver разбирает данные события в T и вызывает обработчики по порядку.
// Конверт — в контексте (EventOf). Данные не разбираются — повтор не поможет: bad (если задан) и событие пропускается.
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
	ctx = context.WithValue(ctx, eventCtx{}, e)
	for _, h := range handlers {
		if err := h(ctx, data); err != nil {
			return fmt.Errorf("событие %s (%s %s): %w", e.Type, e.Aggregate, e.AggregateID, err)
		}
	}
	return nil
}

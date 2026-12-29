package specrt

import (
	"context"
	"errors"
	"math/rand/v2"
	"time"
)

// Повтор транзакции: взаимная блокировка (40P01) и конфликт сериализации (40001) — не ошибка команды, а неудачное
// совпадение по времени с другой транзакцией. Транзакция повторяется целиком (команда выполняется заново).
const RetryAttempts = 3

// Retryable — ошибка базы, после которой транзакцию стоит повторить.
func Retryable(err error) bool {
	if errors.Is(err, ErrRequestKeyRace) {
		return true
	}
	var s interface{ SQLState() string }
	if !errors.As(err, &s) {
		return false
	}
	return s.SQLState() == "40P01" || s.SQLState() == "40001"
}

// RetryPause — пауза перед повтором: 20–100 мс, случайно (две транзакции не сталкиваются снова в тот же момент).
func RetryPause(ctx context.Context) error {
	t := time.NewTimer(time.Duration(20+rand.IntN(81)) * time.Millisecond)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

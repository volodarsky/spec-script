package specrt

import (
	"context"
	"errors"
	"fmt"
	"testing"
)

type sqlErr string

func (e sqlErr) Error() string    { return "sql " + string(e) }
func (e sqlErr) SQLState() string { return string(e) }

func TestRetryable(t *testing.T) {
	if !Retryable(fmt.Errorf("доставка: %w", sqlErr("40P01"))) || !Retryable(sqlErr("40001")) {
		t.Error("взаимная блокировка и сериализация — повторяются")
	}
	if Retryable(sqlErr("23505")) || Retryable(errors.New("x")) || Retryable(ErrNotFound) {
		t.Error("остальное — не повторяется")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := RetryPause(ctx); !errors.Is(err, context.Canceled) {
		t.Errorf("пауза прерывается отменой: %v", err)
	}
}

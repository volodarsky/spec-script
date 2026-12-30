package specrt

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestRunAllFor(t *testing.T) {
	broken := errors.New("сбой")
	quick := func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }
	free := make(chan struct{})
	defer close(free)
	stuck := func(context.Context) error { <-free; return nil }
	fail := func(context.Context) error { return broken }

	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := RunAllFor(ctx, time.Minute, quick, quick); !errors.Is(err, context.Canceled) || errors.Is(err, ErrStopTimeout) {
		t.Fatal("штатная остановка:", err)
	}
	if err := RunAllFor(ctx, 20*time.Millisecond, quick, stuck); !errors.Is(err, context.Canceled) || !errors.Is(err, ErrStopTimeout) {
		t.Fatal("зависшая задача:", err)
	}
	if err := RunAllFor(t.Context(), 20*time.Millisecond, fail, stuck); !errors.Is(err, broken) || !errors.Is(err, ErrStopTimeout) {
		t.Fatal("ошибка одной и зависшая другая:", err)
	}
	if err := RunAllFor(t.Context(), time.Minute, fail, quick); !errors.Is(err, broken) || errors.Is(err, ErrStopTimeout) {
		t.Fatal("ошибка одной:", err)
	}
	if err := RunAllFor(t.Context(), time.Minute, func(context.Context) error { return nil }); err != nil {
		t.Fatal("всё закончилось:", err)
	}
}

func TestCheckEvery(t *testing.T) {
	n, broken := 0, errors.New("нет")
	check := CheckEvery(time.Hour, func(context.Context) error { n++; return broken })
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	_ = check(gone) // ушёл, не дождавшись: не запоминается
	for range 5 {
		if err := check(t.Context()); !errors.Is(err, broken) {
			t.Fatal(err)
		}
	}
	if n != 2 {
		t.Fatalf("проверок %d, нужно 2", n)
	}
}

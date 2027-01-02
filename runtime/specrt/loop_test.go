package specrt

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func TestLoopWakeAndStart(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	runs := make(chan struct{}, 10)
	l := &Loop{Every: time.Hour, Drain: func(context.Context) { runs <- struct{}{} }}
	done := make(chan error)
	go func() { done <- l.Run(ctx) }()
	<-runs // при старте
	if err := WakeOn[int](l)(ctx, 1); err != nil {
		t.Fatal(err)
	}
	select {
	case <-runs:
	case <-time.After(time.Second):
		t.Fatal("Wake не разбудил цикл")
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestDailyDue(t *testing.T) {
	loc := time.FixedZone("home", 3*3600)
	now := time.Date(2026, 11, 23, 0, 2, 0, 0, loc)
	d := &Daily{Loc: loc, Now: func() time.Time { return now }}
	if day, ok := d.Due(""); !ok || day != "2026-11-23" {
		t.Fatalf("при старте — сразу: %s %v", day, ok)
	}
	if _, ok := d.Due("2026-11-22"); ok {
		t.Fatal("до 00:05 — ещё нет")
	}
	now = now.Add(5 * time.Minute)
	if day, ok := d.Due("2026-11-22"); !ok || day != "2026-11-23" {
		t.Fatalf("после 00:05 — да: %s %v", day, ok)
	}
	if _, ok := d.Due("2026-11-23"); ok {
		t.Fatal("сегодня уже проходили")
	}
}

func TestDeliver(t *testing.T) {
	type ev struct{ N int }
	var got []int
	h := func(_ context.Context, e ev) error { got = append(got, e.N); return nil }
	data, _ := json.Marshal(ev{N: 7})
	if err := Deliver(context.Background(), Envelope{Type: "E", Data: data}, []func(context.Context, ev) error{h, h}, nil); err != nil || len(got) != 2 || got[0] != 7 {
		t.Fatalf("got %v err %v", got, err)
	}
	var bad error
	if err := Deliver(context.Background(), Envelope{Type: "E", Data: []byte("{")}, []func(context.Context, ev) error{h}, func(_ Envelope, err error) { bad = err }); err != nil || bad == nil {
		t.Fatalf("неразборное — пропустить и сообщить: err %v bad %v", err, bad)
	}
	fail := func(context.Context, ev) error { return errors.New("база недоступна") }
	if err := Deliver(context.Background(), Envelope{Type: "E", Data: data}, []func(context.Context, ev) error{fail}, nil); err == nil {
		t.Fatal("ошибка обработчика — наружу (повтор)")
	}
}

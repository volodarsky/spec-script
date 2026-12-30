package specrt

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
)

type paid struct {
	InvoiceID string `json:"invoiceId"`
}

// Ошибка второго обработчика повторяет и первый: конверт у повтора тот же, поэтому первый узнаёт его по ID.
func TestDeliverRepeatsEveryHandlerWithSameID(t *testing.T) {
	e := Envelope{ID: "7", Type: "Paid", Data: json.RawMessage(`{"invoiceId":"inv-1"}`)}
	var ids []string
	fail := true
	handlers := []func(context.Context, paid) error{
		func(ctx context.Context, d paid) error {
			got, ok := EventOf(ctx)
			if !ok || d.InvoiceID != "inv-1" {
				t.Fatalf("нет конверта или данных: %+v %+v", got, d)
			}
			ids = append(ids, got.ID)
			return nil
		},
		func(context.Context, paid) error {
			if fail {
				fail = false
				return errors.New("недоступно")
			}
			return nil
		},
	}
	if err := Deliver(t.Context(), e, handlers, nil); err == nil {
		t.Fatal("ошибка обработчика должна вернуться: пачку повторит Relay")
	}
	if err := Deliver(t.Context(), e, handlers, nil); err != nil {
		t.Fatal(err)
	}
	if len(ids) != 2 || ids[0] != "7" || ids[1] != "7" {
		t.Fatalf("первый обработчик: %v", ids)
	}
	if _, ok := EventOf(t.Context()); ok {
		t.Fatal("вне доставки события нет")
	}
}

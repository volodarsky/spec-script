package specrt

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

func TestPolicyCheck(t *testing.T) {
	q := Question{ActorID: "7", Role: "Clerk", Operation: "Invoice.Pay", Aggregate: "Invoice", ID: "1"}
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	for name, c := range map[string]struct {
		ctx  context.Context
		p    Policy
		want error
	}{
		"можно":                     {t.Context(), AllowAll, nil},
		"запрещена другая":          {t.Context(), Disabled("Invoice.Refund"), nil},
		"запрещена":                 {t.Context(), Disabled("Invoice.Pay"), ErrOperationDisabled},
		"источника нет":             {t.Context(), nil, ErrUnavailable},
		"источник отказал":          {t.Context(), func(context.Context, []Question) ([]bool, error) { return []bool{true}, errors.New("сеть") }, ErrUnavailable},
		"ошибка с чужим кодом":      {t.Context(), func(context.Context, []Question) ([]bool, error) { return nil, ErrNotFound }, ErrUnavailable},
		"свой срок источника истёк": {t.Context(), func(context.Context, []Question) ([]bool, error) { return nil, context.DeadlineExceeded }, ErrUnavailable},
		"ответов не столько":        {t.Context(), func(context.Context, []Question) ([]bool, error) { return nil, nil }, ErrUnavailable},
		"запрос отменён":            {gone, AllowAll, context.Canceled},
	} {
		err := c.p.Check(c.ctx, q)
		if !errors.Is(err, c.want) {
			t.Errorf("%s: %v", name, err)
		}
		if errors.Is(c.want, ErrUnavailable) {
			if code, _ := Status(err); code != 503 {
				t.Errorf("%s: ответ %d", name, code)
			}
		}
	}
	if code, name := Status(ErrOperationDisabled); code != 403 || name != "OperationDisabled" {
		t.Errorf("%d %s", code, name)
	}
}

func TestPolicyKeep(t *testing.T) {
	lists := func() [][]string { return [][]string{{"Pay", "Cancel"}, {}, {"Pay"}} }
	ids := []string{"1", "2", "3"}
	calls := 0
	only := func(_ context.Context, qs []Question) ([]bool, error) {
		calls++
		out := make([]bool, len(qs))
		for i, q := range qs {
			out[i] = q.ID == "1" && q.Operation == "Invoice.Pay"
		}
		return out, nil
	}
	got := lists()
	if err := Policy(only).Keep(t.Context(), "7", "Clerk", "Invoice", ids, got); err != nil || !reflect.DeepEqual(got, [][]string{{"Pay"}, {}, {}}) || calls != 1 {
		t.Errorf("%v %v, обращений %d", got, err, calls)
	}
	got = lists()
	down := func(context.Context, []Question) ([]bool, error) { return nil, errors.New("сеть") }
	if err := Policy(down).Keep(t.Context(), "7", "Clerk", "Invoice", ids, got); err != nil || !reflect.DeepEqual(got, [][]string{{}, {}, {}}) {
		t.Errorf("источник недоступен: %v %v", got, err)
	}
}

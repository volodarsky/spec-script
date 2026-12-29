package specrt

import (
	"errors"
	"reflect"
	"testing"
)

func TestJSON(t *testing.T) {
	m := map[string]any{"region": "msk", "pages": float64(3), "off": nil}
	if !JSONHas(m, "region") || JSONHas(m, "off") || JSONHas(m, "nope") || JSONHas(nil, "x") {
		t.Error("JSONHas")
	}
	if JSONString(m, "region") != "msk" || JSONString(m, "pages") != "3" || JSONString(m, "nope") != "" {
		t.Error("JSONString")
	}
	got := JSONMerge(map[string]any{"a": "1", "b": "2"}, map[string]any{"b": nil, "c": "3"})
	if !reflect.DeepEqual(got, map[string]any{"a": "1", "c": "3"}) {
		t.Errorf("JSONMerge: %v", got)
	}
}

func TestDomainErrorDetail(t *testing.T) {
	base := &DomainError{Code: "ExtraInvalid"}
	err := base.With("поле pages: ожидается число")
	if !errors.Is(err, base) || err.Error() != "ExtraInvalid: поле pages: ожидается число" {
		t.Errorf("With: %v", err)
	}
}

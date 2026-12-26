package specrt

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestResetFieldsReplacesWholeField(t *testing.T) {
	type part struct {
		A int  `json:"a"`
		B *int `json:"b"`
	}
	type rec struct {
		ID    string         `json:"id"`
		Body  map[string]any `json:"body"`
		Part  *part          `json:"part"`
		Parts []part         `json:"parts"`
		N     int            `json:"n"`
	}
	one := 1
	x := rec{ID: "s1", Body: map[string]any{"items": []any{}}, Part: &part{A: 1, B: &one}, Parts: []part{{A: 1, B: &one}}, N: 5}
	b := []byte(`{"body":{"termDays":12},"part":{"a":2},"parts":[{"a":3}],"n":null}`)
	if err := ResetFields(b, &x); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &x); err != nil {
		t.Fatal(err)
	}
	want := rec{ID: "s1", Body: map[string]any{"termDays": 12.0}, Part: &part{A: 2}, Parts: []part{{A: 3}}}
	if !reflect.DeepEqual(x, want) {
		t.Fatalf("получено %+v, нужно %+v", x, want)
	}
	if err := ResetFields([]byte("{"), &x); err == nil {
		t.Fatal("испорченный JSON — нужна ошибка")
	}
}

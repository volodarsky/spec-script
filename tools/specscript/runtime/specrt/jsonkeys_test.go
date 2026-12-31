package specrt

import (
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"
)

type jsonItem struct {
	Name string          `json:"name"`
	Raw  json.RawMessage `json:"raw"`
}

type jsonBody struct {
	Title *string        `json:"title"`
	Item  *jsonItem      `json:"item"`
	Items []jsonItem     `json:"items"`
	Extra map[string]any `json:"extra"`
}

func TestDecodeRepeated(t *testing.T) {
	for body, field := range map[string]string{
		`{"title":"a"}`: "", `{"Title":"a"}`: "", ``: "", ` `: "", `null`: "", `{}`: "",
		`{"title":"a","title":"b"}`:                        "title",
		`{"title":"a","Title":"b"}`:                        "title",
		`{"TITLE":"b","title":"a"}`:                        "title",
		`{"\u0074itle":"b","title":"a"}`:                   "title",
		`{"title":null,"title":"a"}`:                       "title",
		`{"item":{"name":"a"},"item":{"raw":1}}`:           "item",
		`{"item":{"name":"a","NAME":"b"}}`:                 "item.name",
		`{"items":[{"name":"a"},{"name":"a","Name":"b"}]}`: "items.name",
		`{"items":[{"name":"a"},{"name":"b"}]}`:            "",
		`{"extra":{"a":1,"A":2,"б":{"x":1,"X":2}}}`:        "", // ключи словаря различаются регистром
		`{"extra":{"a":1,"a":2}}`:                          "extra.a",
		`{"extra":{"a":[{"b":1,"b":2}]}}`:                  "extra.a.b",
		`{"item":{"raw":{"a":1,"A":2}}}`:                   "",
	} {
		var dst jsonBody
		err := DecodeJSON(httptest.NewRequest("POST", "/", strings.NewReader(body)), &dst)
		var in *InputError
		switch {
		case field == "" && err != nil:
			t.Errorf("%s: %v", body, err)
		case field != "" && (!errors.As(err, &in) || in.Field != field || in.Reason != "jsonRepeated"):
			t.Errorf("%s: %v, ждали поле %s", body, err, field)
		}
	}
	for _, body := range []string{`{} {}`, `{}}`, `{} x`, `{}]`, `{"title":1}`, `{"other":1}`, strings.Repeat("[", 20000), `{"title":"` + strings.Repeat("a", 1<<20) + `"}`} {
		if err := DecodeBytes([]byte(body), &jsonBody{}); err == nil {
			t.Errorf("принято: %.40s", body)
		}
	}
}

// strictBody разбирает себя сама, но поля у неё — те же, что в тегах: так устроены сгенерированные тела со строгими числами и списками.
type strictBody struct {
	Title *string    `json:"title"`
	Words []string   `json:"words"`
	Items []jsonItem `json:"items"`
}

func (*strictBody) JSONFields() {}

func (b *strictBody) UnmarshalJSON(data []byte) error {
	type plain strictBody
	return json.Unmarshal(data, (*plain)(b))
}

// ownBody разбирает себя сама и не говорит как: известно только о дословном повторе.
type ownBody struct {
	Title string `json:"title"`
}

func (b *ownBody) UnmarshalJSON([]byte) error { return nil }

func TestDecodeRepeatedStrict(t *testing.T) {
	for body, field := range map[string]string{
		`{"title":"a","Title":"b"}`: "title", `{"Title":"b","title":"a"}`: "title", `{"title":"a","\u0054itle":"b"}`: "title",
		`{"words":["a"],"WORDS":["b"]}`: "words", `{"items":[{"name":"a","Name":"b"}]}`: "items.name", `{"Title":"a","words":["x","X"]}`: "",
	} {
		var in *InputError
		err := DecodeBytes([]byte(body), &strictBody{})
		if field == "" && err != nil || field != "" && (!errors.As(err, &in) || in.Field != field || in.Reason != "jsonRepeated") {
			t.Errorf("%s: %v, ждали поле %q", body, err, field)
		}
	}
	if err := DecodeBytes([]byte(`{"title":"a","Title":"b"}`), &ownBody{}); err != nil {
		t.Error(err)
	}
	if err := DecodeBytes([]byte(`{"title":"a","title":"b"}`), &ownBody{}); err == nil {
		t.Error("дословный повтор принят")
	}
}

// Отпечаток корректных данных — прежний (записи до 1.113 сравнимы): значения справа — что давала прежняя версия.
func TestCanonicalJSON(t *testing.T) {
	for in, want := range map[string]string{
		"": "{}", " \n": "{}", "{}": "{}", "null": "null", `{ "b" : 1, "a" : [2, 1.0, 9007199254740993] }`: `{"a":[2,1.0,9007199254740993],"b":1}`,
		`{"a":"<я>","b":null}`: `{"a":"\u003cя\u003e","b":null}`, `{"a":1} x`: `{"a":1} x`, `{`: `{`,
	} {
		if got := canonical([]byte(in)); got != want {
			t.Errorf("%s: %s, ждали %s", in, got, want)
		}
	}
	// неоднозначное не приводится к одному виду: другой порядок — другие данные
	for _, p := range [][2]string{{`{"title":"a","Title":"b"}`, `{"Title":"b","title":"a"}`}, {`{"x":[{"k":1,"K":2}]}`, `{"x":[{"K":2,"k":1}]}`}, {`{"a":1,"a":2}`, `{"a":2}`}} {
		if canonical([]byte(p[0])) == canonical([]byte(p[1])) {
			t.Error("один отпечаток:", p)
		}
	}
}

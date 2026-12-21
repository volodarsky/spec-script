package specrt

import (
	"encoding/json"
	"net/http/httptest"
	"slices"
	"testing"
)

func TestInputList(t *testing.T) {
	var numbers InputList[int64]
	for _, raw := range []string{`[null]`, `[1,null]`, `["1"]`, `[9223372036854775808]`} {
		if err := json.Unmarshal([]byte(raw), &numbers); err == nil {
			t.Errorf("принят %s", raw)
		}
	}
	if err := json.Unmarshal([]byte(`[0,-1]`), &numbers); err != nil || !slices.Equal(numbers, []int64{0, -1}) {
		t.Fatal(numbers, err)
	}
	var texts InputList[string]
	if err := json.Unmarshal([]byte(`["",null]`), &texts); err == nil {
		t.Fatal("принят null вместо строки")
	}
	if err := json.Unmarshal([]byte(`[""]`), &texts); err != nil || !slices.Equal(texts, []string{""}) {
		t.Fatal(texts, err)
	}
	if err := json.Unmarshal([]byte(`[]`), &texts); err != nil || texts == nil || len(texts) != 0 {
		t.Fatal(texts, err)
	}
	if err := json.Unmarshal([]byte(`null`), &texts); err != nil || texts != nil {
		t.Fatal(texts, err)
	}
}

func TestQueryStrings(t *testing.T) {
	for _, tt := range []struct {
		query string
		want  []string
	}{
		{"ids=a,b&ids=%20c%20", []string{"a", "b", "c"}},
		{"ids%5B%5D=a%2Cb&ids%5B%5D=%20c%20&ids%5B%5D=", []string{"a,b", " c ", ""}},
	} {
		q := Query(httptest.NewRequest("GET", "/x?"+tt.query, nil))
		if got := q.Strings("ids"); !slices.Equal(got, tt.want) || q.Done() != nil {
			t.Fatalf("%s: %q, %v", tt.query, got, q.Done())
		}
	}
	q := Query(httptest.NewRequest("GET", "/x?ids=a&ids%5B%5D=b", nil))
	q.Strings("ids")
	if q.Done() == nil {
		t.Fatal("нельзя смешивать два формата одного списка")
	}
}

// Необязательный boolean представления: нет параметра — nil, есть — значение, не true/false — 400.
func TestQueryOptBool(t *testing.T) {
	q := Query(httptest.NewRequest("GET", "/x?b=false", nil))
	b, err := q.OptBool("b")
	if err != nil || b == nil || *b {
		t.Fatalf("b=false: %v %v", b, err)
	}
	if n, err := q.OptBool("none"); err != nil || n != nil {
		t.Fatalf("нет параметра: %v %v", n, err)
	}
	if err := q.Done(); err != nil {
		t.Fatal(err)
	}
	if _, err := Query(httptest.NewRequest("GET", "/x?b=да", nil)).OptBool("b"); err == nil {
		t.Fatal("b=да: ожидалась ошибка")
	}
}

func TestRequiredParam(t *testing.T) {
	for _, tt := range []struct{ query, reason string }{
		{"", "required"}, {"n=1&n=2", "single"}, {"n=01", "int"}, {"n=9223372036854775808", "int"},
	} {
		q := Query(httptest.NewRequest("GET", "/?"+tt.query, nil))
		_, err := RequiredParam("n", q.BigInt)
		if input, ok := err.(*InputError); !ok || input.Field != "n" || input.Reason != tt.reason {
			t.Errorf("%s: %v", tt.query, err)
		}
	}
	q := Query(httptest.NewRequest("GET", "/?n=01&text=&big=9223372036854775807", nil))
	n, err := RequiredParam("n", q.Int)
	if err != nil || n != 1 {
		t.Fatal(n, err)
	}
	s, err := RequiredParam("text", q.String)
	if err != nil || s != "" {
		t.Fatal(s, err)
	}
	big, err := RequiredParam("big", q.BigInt)
	if err != nil || big != 9223372036854775807 || q.Done() != nil {
		t.Fatal(big, err)
	}
}

func TestQueryPage(t *testing.T) {
	for _, tt := range []struct {
		query    string
		sortable bool
		want     Page
		field    string
		reason   string
	}{
		{"", false, Page{}, "", ""},
		{"limit=2", false, Page{Limit: 2}, "", ""},
		{"after=abc&limit=999&sort=-id", true, Page{After: "abc", Limit: 5, Sort: "-id"}, "", ""},
		{"limit=0", false, Page{}, "limit", "limitMin"},
		{"limit=-1&sort=id", false, Page{}, "limit", "limitMin"},
		{"limit=x", false, Page{}, "limit", "int"},
		{"after=a&after=b&limit=x", true, Page{}, "after", "single"},
		{"limit=2&limit=3", false, Page{}, "limit", "single"},
		{"sort=a&sort=b", true, Page{}, "sort", "single"},
		{"sort=id", false, Page{}, "sort", "unknownParam"},
	} {
		q := Query(httptest.NewRequest("GET", "/?"+tt.query, nil))
		got, err := q.Page(5, tt.sortable)
		if err == nil {
			err = q.Done()
		}
		if tt.reason == "" {
			if err != nil || got != tt.want {
				t.Errorf("%s: %+v, %v", tt.query, got, err)
			}
		} else if input, ok := err.(*InputError); !ok || input.Field != tt.field || input.Reason != tt.reason {
			t.Errorf("%s: %v", tt.query, err)
		}
	}
}

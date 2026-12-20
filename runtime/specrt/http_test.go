package specrt

import (
	"net/http/httptest"
	"slices"
	"testing"
)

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

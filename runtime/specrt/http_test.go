package specrt

import (
	"net/http/httptest"
	"testing"
)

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

package specrt

import (
	"math"
	"testing"
)

func TestKeptRows(t *testing.T) {
	type row struct {
		Pos  int
		Name *string
	}
	name := func(s string) *string { return &s }
	a, b, c := row{0, name("a")}, row{1, name("b")}, row{1, name("c")}
	for _, x := range []struct {
		title    string
		was, now []row
		keep     int
		clear    bool
	}{
		{"не менялся", []row{a, b}, []row{a, b}, 2, false},
		{"добавили в конец", []row{a}, []row{a, b}, 1, false},
		{"изменили последнюю", []row{a, b}, []row{a, c}, 1, true},
		{"убрали последнюю", []row{a, b}, []row{a}, 1, true},
		{"очистили", []row{a, b}, nil, 0, true},
		{"был пуст", nil, []row{a}, 0, false},
		{"изменили первую", []row{a, b}, []row{c, b}, 0, true},
	} {
		if keep, clear := KeptRows([][]string{RowKeys(x.was)}, [][]string{RowKeys(x.now)}, 0); keep != x.keep || clear != x.clear {
			t.Errorf("%s: %d %v, ожидалось %d %v", x.title, keep, clear, x.keep, x.clear)
		}
	}
	if keep, clear := KeptRows(nil, [][]string{RowKeys([]row{a})}, 0); keep != 0 || !clear {
		t.Error("прежние строки неизвестны — список пишется заново")
	}
	// значение изменили по указателю: отпечаток — копия
	was := [][]string{RowKeys([]row{a})}
	*a.Name = "z"
	if keep, _ := KeptRows(was, [][]string{RowKeys([]row{a})}, 0); keep != 0 {
		t.Error("изменение по указателю не замечено")
	}
	// строку не сравнить — не прежняя
	bad := [][]string{RowKeys([]float64{math.NaN()})}
	if keep, clear := KeptRows(bad, bad, 0); keep != 0 || !clear {
		t.Error("несравнимая строка принята за прежнюю")
	}
}

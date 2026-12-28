package specrt

import "testing"

func TestAvgRound(t *testing.T) {
	for _, c := range []struct {
		vs    []int64
		shift int
		want  int64
	}{
		{[]int64{6000, 551}, 0, 3276},           // 3275,5 → 3276: половина от нуля
		{[]int64{3, 2}, 1, 25},                  // 2,5 с одним знаком
		{[]int64{-3, -2}, 0, -3},                // −2,5 → −3
		{[]int64{1, 1, 2}, 0, 1},                // 1,33 → 1
		{[]int64{1, 2, 2}, 0, 2},                // 1,67 → 2
		{[]int64{1 << 62, 1 << 62}, 0, 1 << 62}, // сумма больше int64 — без переполнения
	} {
		if got := AvgRound(c.vs, c.shift); got != c.want {
			t.Errorf("AvgRound(%v, %d) = %d, ожидалось %d", c.vs, c.shift, got, c.want)
		}
	}
}

func TestWeekQuarterWeighted(t *testing.T) {
	for d, w := range map[string]string{"2026-01-01": "2026-W01", "2027-01-01": "2026-W53", "2026-12-28": "2026-W53", "2025-12-29": "2026-W01", "2026-02-02": "2026-W06"} {
		if got := ISOWeek(d); got != w {
			t.Errorf("ISOWeek(%s) = %s, ожидалось %s", d, got, w)
		}
	}
	if Quarter("2026-03-31") != "2026-Q1" || Quarter("2026-04-01") != "2026-Q2" || Quarter("2026-12-01") != "2026-Q4" {
		t.Error("Quarter")
	}
	var w Weighted
	w.Add(100, 3) // 300
	w.Add(201, 1) // 201 → 501 / 4 = 125,25
	if v, ok := w.Round(0); !ok || v != 125 {
		t.Errorf("Weighted.Round(0) = %d", v)
	}
	if v, _ := w.Round(2); v != 12525 {
		t.Errorf("Weighted.Round(2) = %d", v)
	}
	var z Weighted
	if _, ok := z.Round(0); ok {
		t.Error("без веса — значения нет")
	}
}

func TestMedian(t *testing.T) {
	for _, c := range []struct {
		vs    []int64
		shift int
		want  int64
	}{
		{[]int64{10, 1, 3}, 0, 3},                        // нечётное: 3
		{[]int64{10, 1, 2, 3}, 0, 3},                     // чётное: 2,5 → 3 (половина от нуля)
		{[]int64{10, 1, 2, 3}, 1, 25},                    // 2,5 с одним знаком
		{[]int64{1, 3}, 0, 2},                            // пустых нет: 1,3 → 2
		{[]int64{-3, -2, -1, 10}, 0, -2},                 // −1,5 → −2
		{[]int64{-3, -2, -1, 10}, 1, -15},                // −1,5 с одним знаком
		{[]int64{1 << 62, 1 << 62, 1 << 62}, 0, 1 << 62}, // без переполнения
		{[]int64{1, 2, 3, 10}, 0, 3},                     // 2,5 → 3
	} {
		if got := Median(c.vs, c.shift); got != c.want {
			t.Errorf("Median(%v, %d) = %d, ожидалось %d", c.vs, c.shift, got, c.want)
		}
	}
	if got := Median(nil, 0); got != 0 {
		t.Errorf("Median(nil) = %d", got)
	}
}

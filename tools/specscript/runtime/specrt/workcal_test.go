package specrt

import (
	"errors"
	"math"
	"testing"
	"time"
)

func cal2026() *WorkCalendar {
	return NewWorkCalendar(func(y int) (*CalendarYear, error) {
		if y != 2026 {
			return nil, ErrNotFound
		}
		// 2026-01-01…08 — праздники, 2026-01-10 (суббота) — рабочая
		return &CalendarYear{Holidays: []string{"2026-01-01", "2026-01-02", "2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"}, Workdays: []string{"2026-01-10"}}, nil
	})
}

func TestWorkDays(t *testing.T) {
	c := cal2026()
	cases := []struct {
		d    string
		n    int64
		want string
	}{
		{"2025-12-31", 0, "2025-12-31"},
		{"2026-01-08", 1, "2026-01-09"},  // пятница
		{"2026-01-09", 1, "2026-01-10"},  // рабочая суббота
		{"2026-01-10", 1, "2026-01-12"},  // воскресенье пропущено
		{"2026-01-12", -1, "2026-01-10"}, // назад
		{"2026-01-09", -1, "2025-12-31"}, // 31.12 — в 2025: календаря на этот год нет
	}
	for _, tc := range cases[:5] {
		if got := c.AddWorkDays(tc.d, tc.n); got != tc.want {
			t.Errorf("AddWorkDays(%s, %d) = %s, ожидалось %s", tc.d, tc.n, got, tc.want)
		}
	}
	if got := c.WorkDaysBetween("2026-01-09", "2026-01-12"); got != 2 {
		t.Errorf("WorkDaysBetween = %d, ожидалось 2", got)
	}
	if got := c.WorkDaysBetween("2026-01-12", "2026-01-09"); got != -2 {
		t.Errorf("WorkDaysBetween назад = %d, ожидалось -2", got)
	}
	var err error
	func() {
		defer RecoverCalendar(&err)
		c.AddWorkDays(cases[5].d, cases[5].n)
	}()
	if !errors.Is(err, ErrNoWorkCalendar) {
		t.Errorf("нет календаря 2025: %v, ожидалось ErrNoWorkCalendar", err)
	}
}

// Те же случаи — в src/workhours.test.ts (симулятор): рабочие часы в Go и симуляторе считаются одинаково.
func calHours() *WorkCalendar {
	return NewWorkCalendar(func(y int) (*CalendarYear, error) {
		switch y {
		case 2026:
			return &CalendarYear{Holidays: []string{"2026-11-04", "2026-12-31"}, Workdays: []string{"2026-11-07"}}, nil
		case 2027:
			return &CalendarYear{Holidays: []string{"2027-01-01", "2027-01-04"}}, nil
		}
		return nil, ErrNotFound
	})
}

func TestWorkHours(t *testing.T) {
	const msk = "Europe/Moscow"
	c := calHours()
	add := []struct {
		m    string
		n    int64
		want string
	}{
		{"2026-11-13T12:00:00Z", 36, "2026-11-17T00:00:00Z"},  // пт 15:00 МСК + 36: пт 9, сб и вс пропущены, пн 24, вт 03:00 МСК
		{"2026-11-13T12:00:00Z", 9, "2026-11-13T21:00:00Z"},   // ровно до конца пятницы — 24:00 пятницы, а не понедельник
		{"2026-11-14T09:00:00Z", 1, "2026-11-15T22:00:00Z"},   // старт в субботу — с 00:00 понедельника
		{"2026-11-03T12:00:00Z", 12, "2026-11-05T00:00:00Z"},  // 04.11 — праздник: вт 15:00 + 9 = конец вторника, ещё 3 — чт 03:00
		{"2026-11-06T12:00:00Z", 24, "2026-11-07T12:00:00Z"},  // рабочая суббота 07.11
		{"2026-12-30T12:00:00Z", 12, "2027-01-05T00:00:00Z"},  // через Новый год: ср 30.12 — 9; 31.12, 01.01, 04.01 — праздники, 02–03.01 — выходные; вт 05.01 — 3
		{"2026-11-17T00:00:00Z", -36, "2026-11-13T12:00:00Z"}, // назад
		{"2026-11-15T09:00:00Z", -1, "2026-11-13T20:00:00Z"},  // назад из воскресенья — от конца пятницы
		{"2026-11-14T09:00:00Z", 0, "2026-11-14T09:00:00Z"},   // 0 — тот же момент
	}
	for _, tc := range add {
		if got := c.AddWorkHours(tc.m, tc.n, msk); got != tc.want {
			t.Errorf("AddWorkHours(%s, %d) = %s, ожидалось %s", tc.m, tc.n, got, tc.want)
		}
	}
	between := []struct {
		a, b string
		want int64
	}{
		{"2026-11-13T12:00:00Z", "2026-11-17T00:00:00Z", 36},
		{"2026-11-17T00:00:00Z", "2026-11-13T12:00:00Z", -36},
		{"2026-11-13T12:00:00Z", "2026-11-16T20:59:59Z", 32}, // неполный час не считается
		{"2026-11-14T09:00:00Z", "2026-11-15T20:00:00Z", 0},  // выходные целиком
		{"2026-12-30T12:00:00Z", "2027-01-05T00:00:00Z", 12}, // 30.12 — 9, 05.01 — 3: через Новый год
	}
	for _, tc := range between {
		if got := c.WorkHoursBetween(tc.a, tc.b, msk); got != tc.want {
			t.Errorf("WorkHoursBetween(%s, %s) = %d, ожидалось %d", tc.a, tc.b, got, tc.want)
		}
	}
	var err error
	func() {
		defer RecoverCalendar(&err)
		c.AddWorkHours("2025-12-31T12:00:00Z", 1, msk) // 2025 — календаря нет
	}()
	if !errors.Is(err, ErrNoWorkCalendar) {
		t.Errorf("нет календаря 2025: %v, ожидалось ErrNoWorkCalendar", err)
	}
}

func TestReplace(t *testing.T) {
	cases := []struct{ s, re, repl, want string }{
		{"ООО «Ромашка»", "^(ООО|АО|ПАО|ОАО)[ ]*", "", "«Ромашка»"},
		{"«Ромашка»", `[«»"]`, "", "Ромашка"},
		{"a-b-c", "-", "$1", "a$1b$1c"}, // замена как есть
		{"baaac", "a*", "-", "-b-c-"},   // пустое совпадение сразу после предыдущего не заменяется
		{"жёлтый", "", "·", "·ж·ё·л·т·ы·й·"},
	}
	for _, tc := range cases {
		if got := Replace(tc.s, tc.re, tc.repl); got != tc.want {
			t.Errorf("Replace(%q, %q, %q) = %q, ожидалось %q", tc.s, tc.re, tc.repl, got, tc.want)
		}
	}
}

// Часов больше, чем умещает time.Duration (≈ 292 года): без переполнения int64 — как симулятор (1.13.1).
func TestWorkHoursBeyondDuration(t *testing.T) {
	const max = int64(math.MaxInt64 / int64(time.Hour)) // 2 562 047
	var err error
	func() {
		defer RecoverCalendar(&err)
		cal2026().AddWorkHours("2026-11-10T07:00:00Z", max+1, "UTC") // было: 1734-08-01 (переполнение)
	}()
	if !errors.Is(err, ErrNoWorkCalendar) {
		t.Errorf("max+1 часов: %v, ожидалось ErrNoWorkCalendar", err)
	}
	err = nil
	func() {
		defer RecoverCalendar(&err)
		cal2026().AddWorkHours("2026-11-10T07:00:00Z", -max-1, "UTC")
	}()
	if !errors.Is(err, ErrNoWorkCalendar) {
		t.Errorf("−(max+1) часов: %v, ожидалось ErrNoWorkCalendar", err)
	}
	// календарь на все годы: шаг за пределом Duration — то же, что тот же путь в два приёма
	all := NewWorkCalendar(func(int) (*CalendarYear, error) { return &CalendarYear{}, nil })
	for _, n := range []int64{max + 10, -max - 10} {
		part := max
		if n < 0 {
			part = -max
		}
		whole := all.AddWorkHours("2026-11-10T07:00:00Z", n, "UTC")
		split := all.AddWorkHours(all.AddWorkHours("2026-11-10T07:00:00Z", part, "UTC"), n-part, "UTC")
		if whole != split || whole == "2026-11-10T07:00:00Z" {
			t.Errorf("AddWorkHours(%d) = %s, по частям %s", n, whole, split)
		}
	}
}

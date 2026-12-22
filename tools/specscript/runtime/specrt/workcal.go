package specrt

import (
	"errors"
	"math"
	"strconv"
	"time"
)

// ErrNoWorkCalendar — нет производственного календаря на нужный год (@workCalendar): команда отказывает,
// а не считает выходными только субботу и воскресенье. HTTP 422.
var ErrNoWorkCalendar = &DomainError{Code: "NoWorkCalendar"}

// CalendarYear — производственный календарь года: нерабочие дни (праздники, переносы) и рабочие субботы и воскресенья.
// Остальные дни: понедельник–пятница — рабочие, суббота и воскресенье — нет.
type CalendarYear struct {
	Holidays []string // ГГГГ-ММ-ДД
	Workdays []string // ГГГГ-ММ-ДД
}

// WorkCalendar — рабочие дни по производственному календарю (addWorkDays, workDaysBetween в CEL).
// Год читается при первом обращении (в транзакции команды или представления); года нет — паника calendarMissing,
// её превращает в ErrNoWorkCalendar RecoverCalendar в начале команды.
type WorkCalendar struct {
	load  func(year int) (*CalendarYear, error)
	years map[int]calYear
}

const dateLayout = "2006-01-02"

type calYear struct{ off, on map[string]bool }

// calendarMissing — прерывание вычисления выражения (нет календаря, не прочитать связанный агрегат): см. Recover.
type calendarMissing = abort

// NewWorkCalendar — календарь, который читает год функцией load (NotFound — года нет).
func NewWorkCalendar(load func(year int) (*CalendarYear, error)) *WorkCalendar {
	return &WorkCalendar{load: load, years: map[int]calYear{}}
}

// RecoverCalendar — прежнее имя Recover.
func RecoverCalendar(err *error) {
	if r := recover(); r != nil {
		recovered(r, err, nil)
	}
}

func (c *WorkCalendar) year(y int) calYear {
	if cy, ok := c.years[y]; ok {
		return cy
	}
	x, err := c.load(y)
	if errors.Is(err, ErrNotFound) {
		panic(calendarMissing{ErrNoWorkCalendar})
	}
	if err != nil {
		panic(calendarMissing{err})
	}
	cy := calYear{off: map[string]bool{}, on: map[string]bool{}}
	for _, d := range x.Holidays {
		cy.off[d] = true
	}
	for _, d := range x.Workdays {
		cy.on[d] = true
	}
	c.years[y] = cy
	return cy
}

// IsWorkDay — рабочий ли день по календарю его года.
func (c *WorkCalendar) IsWorkDay(t time.Time) bool {
	cy := c.year(t.Year())
	d := t.Format(dateLayout)
	if cy.on[d] {
		return true
	}
	if cy.off[d] {
		return false
	}
	return t.Weekday() != time.Saturday && t.Weekday() != time.Sunday
}

// AddWorkDays — дата через n рабочих дней (n < 0 — раньше; 0 — та же дата). Неверная дата — как есть.
func (c *WorkCalendar) AddWorkDays(date string, n int64) string {
	t, err := time.Parse(dateLayout, date)
	if err != nil {
		return date
	}
	step := 1
	if n < 0 {
		step, n = -1, -n
	}
	for n > 0 {
		t = t.AddDate(0, 0, step)
		if c.IsWorkDay(t) {
			n--
		}
	}
	return t.Format(dateLayout)
}

// WorkDaysBetween — число рабочих дней после a до b включительно (b раньше a — со знаком минус).
func (c *WorkCalendar) WorkDaysBetween(a, b string) int64 {
	ta, err1 := time.Parse(dateLayout, a)
	tb, err2 := time.Parse(dateLayout, b)
	if err1 != nil || err2 != nil {
		return 0
	}
	sign := int64(1)
	if tb.Before(ta) {
		ta, tb, sign = tb, ta, -1
	}
	var n int64
	for t := ta.AddDate(0, 0, 1); !t.After(tb); t = t.AddDate(0, 0, 1) {
		if c.IsWorkDay(t) {
			n++
		}
	}
	return sign * n
}

// CalendarID — id агрегата календаря года (@workCalendar): год строкой.
func CalendarID(year int) string { return strconv.Itoa(year) }

// Рабочие часы (addWorkHours, workHoursBetween в CEL): рабочий день — все его сутки [00:00, 24:00) в поясе tz
// (в день перехода на летнее время — сколько их есть: 23 или 25 часов), нерабочий — ноль часов.

// dayBounds — начало дня момента t в поясе loc и начало следующего дня.
func dayBounds(t time.Time, loc *time.Location) (time.Time, time.Time) {
	l := t.In(loc)
	start := time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, loc)
	return start, time.Date(l.Year(), l.Month(), l.Day()+1, 0, 0, 0, 0, loc)
}

// AddWorkHours — момент через n рабочих часов после m (n < 0 — раньше; 0 — тот же момент). Отсчёт в нерабочий день
// начинается с начала следующего рабочего дня (назад — с конца предыдущего). Срок ровно на границе — конец рабочего
// дня (24:00 = 00:00 следующего), а не начало следующего рабочего. Неверный момент — как есть.
func (c *WorkCalendar) AddWorkHours(m string, n int64, tz string) string {
	t, err := time.Parse(MomentLayout, m)
	if err != nil || n == 0 {
		return m
	}
	loc := zone(tz)
	// rest — часть остатка, которая умещается в time.Duration; more — остальные целые часы (больше ≈ 292 лет
	// time.Duration не вмещает: n · time.Hour переполнил бы int64). Остаток подкладывается по мере расхода.
	more := n
	if n < 0 {
		more = -n
		if more < 0 { // n = MinInt64
			more = math.MaxInt64
		}
	}
	var rest time.Duration
	refill := func() {
		if k := min(more, int64((math.MaxInt64-rest)/time.Hour)); k > 0 {
			rest += time.Duration(k) * time.Hour
			more -= k
		}
	}
	refill()
	if n > 0 {
		for {
			start, end := dayBounds(t, loc)
			if c.IsWorkDay(start) {
				if avail := end.Sub(t); more == 0 && rest <= avail {
					return Moment(t.Add(rest))
				}
				rest -= end.Sub(t)
				refill()
			}
			t = end
		}
	}
	for {
		start, _ := dayBounds(t, loc)
		if start.Equal(t) { // ровно полночь: назад — это предыдущий день
			start, _ = dayBounds(t.Add(-time.Second), loc)
		}
		if c.IsWorkDay(start) {
			if avail := t.Sub(start); more == 0 && rest <= avail {
				return Moment(t.Add(-rest))
			}
			rest -= t.Sub(start)
			refill()
		}
		t = start
	}
}

// WorkHoursBetween — полных рабочих часов от момента a до b (неполный час не считается; b раньше a — со знаком минус).
func (c *WorkCalendar) WorkHoursBetween(a, b, tz string) int64 {
	ta, err1 := time.Parse(MomentLayout, a)
	tb, err2 := time.Parse(MomentLayout, b)
	if err1 != nil || err2 != nil {
		return 0
	}
	sign := int64(1)
	if tb.Before(ta) {
		ta, tb, sign = tb, ta, -1
	}
	loc := zone(tz)
	var total time.Duration
	for t := ta; t.Before(tb); {
		start, end := dayBounds(t, loc)
		if end.After(tb) {
			end = tb
		}
		if c.IsWorkDay(start) {
			total += end.Sub(t)
		}
		t = end
	}
	return sign * int64(total/time.Hour)
}

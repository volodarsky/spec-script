package specrt

import (
	"sync"
	"time"
	_ "time/tzdata" // пояса проекта (profile.yaml: project.timezone) — и там, где в системе нет tzdata
)

// Момент (utcDateTime) в домене — строка в UTC с точностью до секунды: 2026-11-03T07:00:00Z.
// Так моменты сравниваются как строки, одинаково в Go, симуляторе (src/lib.ts) и JSON; в базе — timestamptz.
const MomentLayout = "2006-01-02T15:04:05Z"

// Moment — момент времени строкой домена.
func Moment(t time.Time) string { return t.UTC().Truncate(time.Second).Format(MomentLayout) }

// MomentTime — строка домена -> time.Time (для базы).
func MomentTime(s string) time.Time {
	t, _ := time.Parse(MomentLayout, s)
	return t
}

// ParseMoment — момент из запроса (RFC 3339 с любым поясом) -> строка домена; неверный — ошибка ввода.
func ParseMoment(field, s string) (string, error) {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return "", Invalid(field, "moment")
	}
	return Moment(t), nil
}

// FixedClock — часы, которые всегда показывают момент m (тесты из сценариев: when.at).
func FixedClock(m string) func() time.Time {
	t := MomentTime(m)
	return func() time.Time { return t }
}

var (
	zonesMu sync.Mutex
	zones   = map[string]*time.Location{}
)

func zone(tz string) *time.Location {
	zonesMu.Lock()
	defer zonesMu.Unlock()
	if l, ok := zones[tz]; ok {
		return l
	}
	l, err := time.LoadLocation(tz)
	if err != nil {
		panic("specrt: часовой пояс " + tz + ": " + err.Error())
	}
	zones[tz] = l
	return l
}

// DateOf — дата момента m в поясе tz (ГГГГ-ММ-ДД).
func DateOf(m, tz string) string { return MomentTime(m).In(zone(tz)).Format(time.DateOnly) }

// MinutesBetween — полных минут от момента a до b (CEL minutesBetween): неполная минута не считается, b раньше a — отрицательное.
func MinutesBetween(a, b string) int64 { return int64(MomentTime(b).Sub(MomentTime(a)) / time.Minute) }

// AtTime — время hhmm (ЧЧ:ММ) дня d в поясе tz (CEL atTime, startOfDay — 00:00). Часы перевели: если такое время в этот
// день бывает дважды — первое; если его нет — на столько же позже (02:30 → 03:30).
func AtTime(d, hhmm, tz string) string {
	local := MomentTime(d + "T" + hhmm + ":00Z").Unix()
	offset := func(at int64) int64 {
		_, o := time.Unix(at, 0).In(zone(tz)).Zone()
		return int64(o)
	}
	const day = 24 * 60 * 60
	a, b := local-offset(local-day), local-offset(local+day)
	realA, realB := a+offset(a) == local, b+offset(b) == local
	at := max(a, b)
	switch {
	case realA && realB:
		at = min(a, b)
	case realA:
		at = a
	case realB:
		at = b
	}
	return Moment(time.Unix(at, 0))
}

var firstMoment, lastMoment = MomentTime("0001-01-01T00:00:00Z").Unix(), MomentTime("9999-12-31T23:59:59Z").Unix()

// AddMinutes — момент через n минут (CEL addMinutes); вне 0001–9999 годов момент не записать — отказ, как переполнение.
func AddMinutes(m string, n int64) string {
	at := AddInt(MomentTime(m).Unix(), MulInt(n, 60))
	if at < firstMoment || at > lastMoment {
		broken(Overflow)
	}
	return Moment(time.Unix(at, 0))
}

// EndOfDay — конец дня d (23:59:59) в поясе tz — момент.
func EndOfDay(d, tz string) string {
	t, _ := time.ParseInLocation(time.DateOnly, d, zone(tz))
	return Moment(time.Date(t.Year(), t.Month(), t.Day(), 23, 59, 59, 0, zone(tz)))
}

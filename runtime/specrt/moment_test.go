package specrt

import (
	"testing"
	"time"
)

// Те же значения проверяет src/moment.test.ts: симулятор и Go считают моменты одинаково.
func TestMoment(t *testing.T) {
	m, err := ParseMoment("at", "2026-11-03T10:00:00.700+03:00")
	if err != nil || m != "2026-11-03T07:00:00Z" {
		t.Fatalf("ParseMoment: %s %v", m, err)
	}
	if _, err := ParseMoment("at", "2026-11-03"); err == nil {
		t.Error("дата без времени — не момент")
	}
	if got := DateOf("2026-11-03T21:30:00Z", "Europe/Moscow"); got != "2026-11-04" {
		t.Errorf("DateOf: %s", got)
	}
	if got := EndOfDay("2026-11-23", "Europe/Moscow"); got != "2026-11-23T20:59:59Z" {
		t.Errorf("EndOfDay: %s", got)
	}
	if got := Moment(FixedClock("2026-01-01T06:00:00Z")().Add(time.Hour)); got != "2026-01-01T07:00:00Z" {
		t.Errorf("FixedClock: %s", got)
	}
}

func TestMinutesBetween(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want int64
	}{
		{"2026-11-05T09:00:00Z", "2026-11-05T09:01:01Z", 1}, // неполная минута не считается
		{"2026-11-05T09:00:00Z", "2026-11-05T09:00:59Z", 0},
		{"2026-11-05T09:01:01Z", "2026-11-05T09:00:00Z", -1}, // b раньше — отрицательное
		{"2026-11-04T21:00:00Z", "2026-11-05T09:00:00Z", 720},
	} {
		if got := MinutesBetween(c.a, c.b); got != c.want {
			t.Errorf("MinutesBetween(%s, %s) = %d, нужно %d", c.a, c.b, got, c.want)
		}
	}
}

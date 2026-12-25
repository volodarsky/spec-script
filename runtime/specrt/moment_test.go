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

// Та же таблица — в src/moment.test.ts: симулятор и Go считают одинаково и в сутки с переводом часов.
func TestAtTime(t *testing.T) {
	for _, c := range [][4]string{
		{"2026-11-23", "07:00", "Europe/Moscow", "2026-11-23T04:00:00Z"},
		{"2026-11-23", "00:00", "Europe/Moscow", "2026-11-22T21:00:00Z"},
		{"2026-03-08", "02:30", "America/New_York", "2026-03-08T07:30:00Z"}, // такого времени нет: 03:30
		{"2026-11-01", "01:30", "America/New_York", "2026-11-01T05:30:00Z"}, // дважды: первое
		{"2026-10-25", "02:30", "Europe/Berlin", "2026-10-25T00:30:00Z"},
		{"2018-11-04", "00:00", "America/Sao_Paulo", "2018-11-04T03:00:00Z"}, // сутки начались в 01:00
		{"2026-03-08", "23:50", "America/New_York", "2026-03-09T03:50:00Z"},
	} {
		if got := AtTime(c[0], c[1], c[2]); got != c[3] {
			t.Errorf("AtTime(%s, %s, %s) = %s, нужно %s", c[0], c[1], c[2], got, c[3])
		}
	}
}

func TestAddMinutes(t *testing.T) {
	if got := AddMinutes("2026-12-31T23:55:00Z", 10); got != "2027-01-01T00:05:00Z" {
		t.Errorf("AddMinutes: %s", got)
	}
	if got := AddMinutes("2026-01-01T00:00:00Z", -1); got != "2025-12-31T23:59:00Z" {
		t.Errorf("AddMinutes: %s", got)
	}
	for _, n := range []int64{1 << 62, 1 << 40, -(1 << 40)} {
		func() {
			defer func() {
				if recover() == nil {
					t.Errorf("AddMinutes(%d): нужен отказ", n)
				}
			}()
			AddMinutes("2026-01-01T00:00:00Z", n)
		}()
	}
}

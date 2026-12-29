package specrt

import (
	"regexp"
	"testing"
	"time"
)

// Те же правила проверяет src/ids.test.ts: симулятор и Go-тесты считают id созданных одинаково.
func TestScenarioIDs(t *testing.T) {
	ids := NewScenarioIDs(map[string]string{"Task": IDNumber, "Case": IDUUID})
	ids.Start(map[string]int64{"Task": 2})
	if a, b := ids.New("Task", "x"), ids.New("Task", "x"); a != "3" || b != "4" {
		t.Errorf("число по порядку: %s, %s", a, b)
	}
	if got := ids.New("Case", ""); got != "00000000-0000-7000-8000-000000000001" {
		t.Errorf("UUID из числа: %s", got)
	}
	if ids.New("Unit", "") != "unit-new" || ids.New("Unit", "x") != "x-r" {
		t.Error("строковый id")
	}
	back := ids.Mark()
	if ids.New("Task", "") != "5" {
		t.Error("следующий")
	}
	back()
	if ids.New("Task", "") != "5" {
		t.Error("после отката — снова он")
	}
	ids.Start(nil)
	if got := ids.New("Task", ""); got != "1" {
		t.Errorf("новый тест — с начала: %s", got)
	}
}

func TestUUIDv7(t *testing.T) {
	re := regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	a := UUIDv7()
	time.Sleep(2 * time.Millisecond)
	b := UUIDv7()
	if !re.MatchString(a) || !re.MatchString(b) || a >= b {
		t.Errorf("UUIDv7: %s, %s", a, b)
	}
}

func TestFormatNumber(t *testing.T) {
	at := time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)
	if got := FormatNumber("КНО-{yyyy}-{seq:5}", 42, at); got != "КНО-2026-00042" {
		t.Error(got)
	}
	if got := FormatNumber("N{seq}", 123456, at); got != "N123456" {
		t.Error(got)
	}
}

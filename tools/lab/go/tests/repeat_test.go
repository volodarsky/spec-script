// Повтор сообщения по журналу прежней версии: ключ → поиск → решение → запись, в памяти и на Postgres. Файл написан руками (не zz_).
package tests

import (
	"errors"
	"os"
	"sync"
	"testing"
	"time"

	"specdev/lab/domain"
	"specdev/specscript/specrt"
)

func TestFormerRequestKey(t *testing.T) {
	h := newHarness(t)
	sys := domain.Actor{Role: domain.RoleSystem}
	serial := int64(700)
	create := func(key, former string, made time.Time, unsure bool) (string, error) {
		serial++
		ctx := specrt.WithRequestKey(h.ctx, key)
		if former != "" && unsure {
			ctx = specrt.WithUnsureKey(ctx, former, made)
		} else if former != "" {
			ctx = specrt.WithFormerKey(ctx, former, made)
		}
		out, err := h.svc.ImportMeter(ctx, sys, domain.ImportMeterInput{Serial: serial, Kind: domain.MeterKindBasic, TakenAt: "2026-01-10T09:00:00Z"})
		if err != nil {
			return "", err
		}
		return out.Created[0].ID, nil
	}
	want := func(what, got string, err error, id string) string {
		t.Helper()
		if err != nil || (id != "" && got != id) {
			t.Fatalf("%s: %s %v, ожидалось %s", what, got, err, id)
		}
		return got
	}
	id, err := create("old", "", time.Time{}, false)
	first := want("прежняя версия", id, err, "")
	// чьё сообщение записано, неизвестно: ни второго эффекта, ни ложного успеха
	if _, err = create("A#1", "old", time.Time{}, true); !errors.Is(err, specrt.ErrRepeatUnclear) && specrt.ErrRepeatUnclear.Code != codeOf(err) {
		t.Fatalf("неясный повтор: %v", err)
	}
	id, err = create("A#1", "old", time.Time{}, false)
	want("подтверждённый повтор", id, err, first)
	// другой отправитель: выполняется под своим ключом, и его повтор узнаётся уже без прежнего
	id, err = create("B#1", "", time.Time{}, false)
	second := want("другой отправитель", id, err, "")
	id, err = create("B#1", "old", time.Time{}, true)
	want("точный ключ важнее прежнего", id, err, second)
	// событие заведомо позже прежней записи
	id, err = create("C#1", "old", time.Now().Add(time.Hour), true)
	if third := want("позднее событие", id, err, ""); first == second || third == first || third == second {
		t.Fatalf("записи разные: %s %s %s", first, second, third)
	}
	// одновременная доставка: один эффект. Хранилище в памяти — для последовательных тестов, одновременность — только на Postgres
	if os.Getenv("SPEC_PG_URL") == "" {
		return
	}
	var wg sync.WaitGroup
	ids := make([]string, 8)
	in := domain.ImportMeterInput{Serial: 900, Kind: domain.MeterKindBasic, TakenAt: "2026-01-10T09:00:00Z"}
	for i := range ids {
		wg.Go(func() {
			ctx := specrt.WithUnsureKey(specrt.WithRequestKey(h.ctx, "D#1"), "old-d", time.Time{})
			if out, err := h.svc.ImportMeter(ctx, sys, in); err == nil {
				ids[i] = out.Created[0].ID
			} else {
				ids[i] = err.Error()
			}
		})
	}
	wg.Wait()
	for _, x := range ids {
		if x != ids[0] {
			t.Fatalf("одновременно: %v", ids)
		}
	}
}

func codeOf(err error) string {
	_, code := specrt.Status(err)
	return code
}

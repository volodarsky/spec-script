package specrt

import (
	"errors"
	"testing"
	"time"
)

func TestRepeated(t *testing.T) {
	entry := func(key, command, id string) *JournalEntry {
		return &JournalEntry{RequestKey: key, Command: command, Aggregate: "Meter", AggregateID: id}
	}
	base := WithRequestKey(t.Context(), "new")
	sure, unsure := WithFormerKey(base, "old", time.Time{}), WithUnsureKey(base, "old", time.Time{})
	for i, x := range []struct {
		done    *JournalEntry
		factory bool
		// с подтверждённым прежним ключом и с неподтверждённым
		sure, unsure string
	}{
		{nil, false, "нет", "нет"},
		{entry("new", "Report", "m"), false, "повтор", "повтор"},
		{entry("new", "Report", "x"), false, "Conflict", "Conflict"},
		{entry("new", "Seal", "m"), false, "Conflict", "Conflict"},
		{entry("old", "Report", "m"), false, "повтор", "RepeatUnclear"},
		{entry("old", "Report", "x"), false, "нет", "нет"}, // другая запись — другое сообщение
		{entry("old", "Seal", "m"), false, "нет", "нет"},
		{entry("old", "Report", "x"), true, "повтор", "RepeatUnclear"}, // фабрика: записи ещё нет, сравнить не с чем
	} {
		id := []string{"m"}
		if x.factory {
			id = nil
		}
		for ctx, want := range map[*bool]string{new(bool): x.sure, nil: x.unsure} {
			c := unsure
			if ctx != nil {
				c = sure
			}
			again, err := Repeated(c, x.done, "Report", "Meter", id...)
			got := map[bool]string{true: "повтор", false: "нет"}[again]
			if de := (*DomainError)(nil); errors.As(err, &de) {
				got = de.Code
			}
			if got != want {
				t.Errorf("%d: %s, ожидалось %s", i, got, want)
			}
		}
	}
	if code, name := Status(ErrRepeatUnclear.With("x")); code != 409 || name != "RepeatUnclear" {
		t.Error(code, name)
	}
	// обычный ключ запроса (HTTP, таймер) прежнего не ищет
	if k := KnownKeys(base, "new"); len(k) != 1 || k[0].Unsure {
		t.Errorf("%+v", k)
	}
	if k := KnownKeys(unsure, "другой"); len(k) != 1 {
		t.Errorf("прежний ключ — только у своего запроса: %+v", k)
	}
}

package specrt

import (
	"context"
	"errors"
	"reflect"
	"slices"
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

// journalOf — журнал в памяти для Repeat.
type journalOf struct {
	list []JournalEntry
	fail error
}

func (j *journalOf) Add(ctx context.Context, e JournalEntry) error {
	if j.fail != nil {
		return j.fail
	}
	e.ID, e.RequestKey, e.At = int64(len(j.list)+1), RequestKey(ctx), time.Now()
	j.list = append(j.list, e)
	return nil
}

func (j *journalOf) Found(_ context.Context, keys []string) (out []JournalEntry, _ error) {
	for _, e := range j.list {
		if slices.Contains(keys, e.RequestKey) && (e.Outcome == JournalOK || e.Outcome == JournalRepeat) {
			out = append(out, e)
		}
	}
	return out, nil
}

func TestRepeat(t *testing.T) {
	at := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
	entry := func(id int64, key, command, record string) JournalEntry {
		return JournalEntry{ID: id, At: at, RequestKey: key, Command: command, Aggregate: "Meter", AggregateID: record, Outcome: JournalOK, Created: []Ref{{Aggregate: "Meter", ID: record}}}
	}
	base := WithMessageKey(t.Context(), MessageKeys+"x")
	sure := func(ctx context.Context, keys ...string) context.Context {
		for _, k := range keys {
			ctx = WithFormerKey(ctx, k, time.Time{})
		}
		return ctx
	}
	refused := entry(1, "a", "Report", "m")
	refused.Outcome = "TooMuch"
	for name, x := range map[string]struct {
		ctx     context.Context
		journal []JournalEntry
		factory bool
		want    string
		added   bool
	}{
		"ключа нет":                        {t.Context(), []JournalEntry{entry(1, "", "Report", "m")}, false, "новое", false},
		"журнал пуст":                      {sure(base, "a"), nil, false, "новое", false},
		"новый ключ":                       {base, []JournalEntry{entry(1, MessageKeys+"x", "Report", "m")}, false, "повтор", false},
		"новый ключ у другой записи":       {base, []JournalEntry{entry(1, MessageKeys+"x", "Report", "n")}, false, "Conflict", false},
		"новый ключ у другой команды":      {base, []JournalEntry{entry(1, MessageKeys+"x", "Seal", "m")}, false, "Conflict", false},
		"новый ключ важнее прежнего":       {WithUnsureKey(base, "a", time.Time{}), []JournalEntry{entry(1, "a", "Report", "m"), entry(2, MessageKeys+"x", "Report", "m")}, false, "повтор", false},
		"прежний ключ":                     {sure(base, "a"), []JournalEntry{entry(1, "a", "Report", "m")}, false, "повтор", true},
		"прежний ключ, фабрика":            {sure(base, "a"), []JournalEntry{entry(1, "a", "Report", "n")}, true, "повтор", true},
		"прежний ключ у другой записи":     {sure(base, "a"), []JournalEntry{entry(1, "a", "Report", "n")}, false, "новое", false},
		"прежний ключ, отказ":              {sure(base, "a"), []JournalEntry{refused}, false, "новое", false},
		"прежний ключ старше события":      {WithUnsureKey(base, "a", at.Add(time.Hour)), []JournalEntry{entry(1, "a", "Report", "m")}, false, "новое", false},
		"в пределах расхождения часов":     {WithUnsureKey(base, "a", at.Add(4*time.Minute)), []JournalEntry{entry(1, "a", "Report", "m")}, false, "RepeatUnclear", false},
		"два толкования":                   {WithUnsureKey(base, "a", time.Time{}), []JournalEntry{entry(1, "a", "Report", "m")}, false, "RepeatUnclear", false},
		"две записи":                       {sure(base, "a", "b"), []JournalEntry{entry(1, "a", "Report", "m"), entry(2, "b", "Report", "m")}, false, "RepeatUnclear", false},
		"две записи, названа вторая":       {WithRepeatOf(sure(base, "a", "b"), 2), []JournalEntry{entry(1, "a", "Report", "m"), entry(2, "b", "Report", "m")}, false, "повтор", true},
		"названной записи нет":             {WithRepeatOf(sure(base, "a"), 5), []JournalEntry{entry(1, "a", "Report", "m")}, false, "RepeatUnclear", false},
		"ключ сообщения поставил не приём": {WithRequestKey(t.Context(), MessageKeys+"x"), nil, false, "InvalidInput", false},
	} {
		j, id := &journalOf{list: slices.Clone(x.journal)}, []string{"m"}
		if x.factory {
			id = nil
		}
		done, err := Repeat(x.ctx, j, "bus", "System", "Report", "Meter", id...)
		got := "новое"
		if de := (*DomainError)(nil); errors.As(err, &de) {
			got = de.Code
		} else if err != nil {
			t.Fatal(err)
		} else if done != nil {
			got = "повтор"
		}
		if got != x.want || (len(j.list) > len(x.journal)) != x.added {
			t.Errorf("%s: %s, записей добавлено %d (%v)", name, got, len(j.list)-len(x.journal), err)
		}
		if !x.added {
			continue
		}
		// следующая доставка — уже по новому ключу, без прежних и что бы ни было в заголовке; созданное — то же
		again, err := Repeat(base, j, "bus", "System", "Report", "Meter", id...)
		if err != nil || again == nil || again.Outcome != JournalRepeat || !reflect.DeepEqual(again.Created, done.Created) || len(j.list) != len(x.journal)+1 {
			t.Errorf("%s: решение не сохранилось: %+v %v", name, again, err)
		}
	}
	// решение не записалось — и повтором сообщение не признано: транзакция команды откатится
	broken := errors.New("диск")
	if _, err := Repeat(sure(base, "a"), &journalOf{list: []JournalEntry{entry(1, "a", "Report", "m")}, fail: broken}, "bus", "System", "Report", "Meter", "m"); !errors.Is(err, broken) {
		t.Error(err)
	}
	if _, err := Repeated(WithRequestKey(t.Context(), MessageKeys+"x"), nil, "Report", "Meter"); !errors.Is(err, ErrInvalidInput) {
		t.Error("обычная команда приняла ключ сообщения:", err)
	}
}

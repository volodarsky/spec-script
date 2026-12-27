package specrt

import (
	"errors"
	"math"
	"slices"
	"testing"
)

func TestAllow(t *testing.T) {
	broken := errors.New("нет связи с базой")
	fail := func(err error) func() bool {
		return func() bool { return Must(true, err) }
	}
	for _, c := range []struct {
		name string
		cond func() bool
		want []string
		err  error
	}{
		{"истинно", func() bool { return true }, []string{"A", "B", "C"}, nil},
		{"ложно", func() bool { return false }, []string{"A"}, nil},
		{"нет связанной записи", fail(ErrNotFound), []string{"A"}, nil},
		{"нет календаря", fail(ErrNoWorkCalendar), []string{"A"}, nil},
		{"переполнение", func() bool { return AddInt(math.MaxInt64, 1) > 0 }, []string{"A"}, nil},
		{"сбой чтения", fail(broken), []string{"A"}, broken},
	} {
		got, err := Allow([]string{"A"}, c.cond, "B", "C")
		if !slices.Equal(got, c.want) || !errors.Is(err, c.err) {
			t.Errorf("%s: %v, %v", c.name, got, err)
		}
	}
}

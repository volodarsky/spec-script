package specrt

import (
	"errors"
	"testing"
)

// Номер создания и условие версии: своя запись, чужая, неизвестная; у нестираемых номера нет.
func TestCheckRecord(t *testing.T) {
	const a, b = FirstGeneration + 5, FirstGeneration + 6
	for _, c := range []struct {
		what       string
		version, g int64
		opts       []CallOpt
		want       error
	}{
		{"без условий", 1, a, nil, nil},
		{"своя", 1, a, []CallOpt{IfGeneration(a)}, nil},
		{"другая под тем же id", 1, b, []CallOpt{IfGeneration(a)}, ErrNotFound},
		{"номер не записан", 1, a, []CallOpt{IfGeneration(0)}, ErrPreconditionFailed},
		{"номер 1.115", 1, a, []CallOpt{IfGeneration(1<<31 + 3)}, ErrPreconditionFailed},
		{"своя, версия другая", 2, a, []CallOpt{IfVersion(1), IfGeneration(a)}, ErrPreconditionFailed},
		{"другая и версия другая", 2, b, []CallOpt{IfVersion(1), IfGeneration(a)}, ErrPreconditionFailed},
		{"нестираемая", 1, 0, []CallOpt{IfGeneration(0)}, nil},
	} {
		if err := CheckRecord(c.version, c.g, c.opts); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, ждали %v", c.what, err, c.want)
		}
	}
	seen := map[int64]bool{}
	for range 10000 {
		n := RandomStart()
		if n < FirstGeneration || n >= 3*FirstGeneration || seen[n] {
			t.Fatal("начало:", n)
		}
		seen[n] = true
	}
}

// Год номера — у момента команды в поясе проекта, а не на часах машины.
func TestNumberYear(t *testing.T) {
	at := MomentTime("2026-12-31T22:00:00Z")
	for tz, want := range map[string]string{"UTC": "N-2026-{seq:5}", "Europe/Moscow": "N-2027-{seq:5}"} {
		if got := NumberYear("N-{yyyy}-{seq:5}", at, tz); got != want {
			t.Error(tz, got)
		}
	}
}

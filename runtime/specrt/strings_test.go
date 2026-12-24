package specrt

import "testing"

type channel string

func TestStrings(t *testing.T) {
	if got := Strings[channel](nil); got == nil || len(got) != 0 {
		t.Fatalf("Strings(nil) = %#v, нужен пустой не nil", got)
	}
	got := FromStrings[channel](Strings([]channel{"Mail", "Email"}))
	if len(got) != 2 || got[0] != "Mail" || got[1] != "Email" {
		t.Fatalf("туда и обратно: %#v", got)
	}
	if got := FromStrings[channel](nil); got == nil {
		t.Fatal("FromStrings(nil) — пустой список, а не nil")
	}
}

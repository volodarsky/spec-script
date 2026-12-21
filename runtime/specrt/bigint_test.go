package specrt

import (
	"encoding/json"
	"testing"
)

func TestBigInts(t *testing.T) {
	b, _ := json.Marshal(BigInts{-9223372036854775808, 9007199254740993, 0})
	if string(b) != `["-9223372036854775808","9007199254740993","0"]` {
		t.Fatalf("marshal: %s", b)
	}
	var x BigInts
	if err := json.Unmarshal([]byte(`["9223372036854775807","-1"]`), &x); err != nil || x[0] != 9223372036854775807 || x[1] != -1 {
		t.Fatalf("unmarshal: %v %v", x, err)
	}
	for _, bad := range []string{`["+1"]`, `["01"]`, `["-0"]`, `[" 1"]`, `["9223372036854775808"]`, `[1]`} {
		if err := json.Unmarshal([]byte(bad), &x); err == nil {
			t.Errorf("%s: ожидалась ошибка", bad)
		}
	}
	var s struct {
		N int64 `json:"n,string"`
	}
	if err := json.Unmarshal([]byte(`{"n":"9007199254740993"}`), &s); err != nil || s.N != 9007199254740993 {
		t.Fatalf("тег ,string: %v %v", s, err)
	}
}

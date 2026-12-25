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

func TestSafeInteger(t *testing.T) {
	const max = 9007199254740991
	if !SafeIntegers(nil) || !SafeIntegers([]int64{-max, 0, max}) {
		t.Fatal("safe boundary rejected")
	}
	for _, n := range []int64{-1 << 63, -max - 1, max + 1, 1<<63 - 1} {
		if SafeInteger(n) || SafeIntegers([]int64{0, n, 1}) {
			t.Fatalf("unsafe integer accepted: %d", n)
		}
	}
}

func TestCheckedRows(t *testing.T) {
	check := func(n int) error {
		if n == 2 {
			return ErrInvalidInput
		}
		return nil
	}
	if rows, err := CheckedRows([]int{1, 2}, nil, check); rows != nil || err != ErrInvalidInput {
		t.Fatalf("partial result: %v, %v", rows, err)
	}
	if rows, err := CheckedRows([]int{2}, ErrConflict, check); rows != nil || err != ErrConflict {
		t.Fatalf("lost original error: %v, %v", rows, err)
	}
	if rows, err := CheckedRows(nil, nil, check); rows == nil || len(rows) != 0 || err != nil {
		t.Fatalf("expected empty array: %v, %v", rows, err)
	}
}

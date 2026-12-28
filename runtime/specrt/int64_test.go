package specrt

import (
	"errors"
	"math"
	"math/big"
	"testing"
)

// Все операции сверяются с точной арифметикой big.Int на границах и рядом с ними.
func TestIntOps(t *testing.T) {
	var vs []int64
	for _, c := range []int64{0, 1 << 31, 1 << 32, 3037000499, 1 << 53, 1 << 62, math.MaxInt64, math.MinInt64} {
		for d := int64(-2); d <= 2; d++ {
			vs = append(vs, c+d, -(c + d)) // выход за край здесь лишь даёт другое пробное число
		}
	}
	calc := func(f func() int64) (v int64, err error) {
		defer RecoverIn(&err, "Deal")
		return f(), nil
	}
	check := func(op string, a, b int64, want *big.Int, id string, f func(a, b int64) int64) {
		t.Helper()
		v, err := calc(func() int64 { return f(a, b) })
		if want != nil && !want.IsInt64() {
			id = Overflow
		}
		if id != "" {
			var bad *InvariantError
			if !errors.As(err, &bad) || *bad != (InvariantError{Aggregate: "Deal", ID: id}) {
				t.Errorf("%d %s %d: %d, %v; ждали %s", a, op, b, v, err, id)
			}
		} else if err != nil || v != want.Int64() {
			t.Errorf("%d %s %d = %d, %v; ждали %s", a, op, b, v, err, want)
		}
	}
	for _, a := range vs {
		x := big.NewInt(a)
		check("neg", 0, a, new(big.Int).Neg(x), "", func(_, a int64) int64 { return NegInt(a) })
		for _, b := range vs {
			y := big.NewInt(b)
			check("+", a, b, new(big.Int).Add(x, y), "", AddInt)
			check("-", a, b, new(big.Int).Sub(x, y), "", SubInt)
			check("*", a, b, new(big.Int).Mul(x, y), "", MulInt)
			if b == 0 {
				check("/", a, b, nil, DivisionByZero, DivInt)
				check("%", a, b, nil, DivisionByZero, ModInt)
				continue
			}
			check("/", a, b, new(big.Int).Quo(x, y), "", DivInt)
			check("%", a, b, new(big.Int).Rem(x, y), "", ModInt)
		}
	}
}

func TestSum(t *testing.T) {
	for _, tc := range []struct {
		xs   []int64
		want int64
		bad  bool
	}{
		{nil, 0, false},
		{[]int64{math.MaxInt64, 1, -1}, math.MaxInt64, false}, // промежуточный выход за край
		{[]int64{math.MinInt64, -1, 1}, math.MinInt64, false},
		{[]int64{math.MinInt64, math.MinInt64, math.MaxInt64, math.MaxInt64}, -2, false},
		{[]int64{math.MaxInt64, 1}, 0, true},
		{[]int64{math.MinInt64, -1}, 0, true},
		{[]int64{math.MinInt64, math.MinInt64}, 0, true}, // младшее слово — ноль
	} {
		var err error
		got := func() int64 {
			defer RecoverIn(&err, "Deal")
			return Sum(tc.xs)
		}()
		if (err != nil) != tc.bad || got != tc.want {
			t.Errorf("Sum(%v) = %d, %v", tc.xs, got, err)
		}
	}
}

// Имя агрегата даёт ближайшая функция; чужие ошибки и чужие паники не меняются.
func TestRecoverAggregate(t *testing.T) {
	inner := func() (err error) {
		defer RecoverIn(&err, "Lot")
		AddInt(math.MaxInt64, 1)
		return nil
	}
	outer := func() (err error) {
		defer RecoverIn(&err, "Deal")
		Must(0, inner())
		return nil
	}
	var bad *InvariantError
	if err := outer(); !errors.As(err, &bad) || bad.Aggregate != "Lot" {
		t.Fatalf("outer: %v", err)
	}
}

func BenchmarkAddInt(b *testing.B) {
	var s int64
	for i := 0; i < b.N; i++ {
		s = AddInt(s, int64(i&7))
	}
	_ = s
}

func BenchmarkMulInt(b *testing.B) {
	s := int64(1)
	for i := 0; i < b.N; i++ {
		s = MulInt(s&1023, int64(i&1023))
	}
	_ = s
}

func BenchmarkSum(b *testing.B) {
	xs := make([]int64, 1000)
	for i := range xs {
		xs[i] = int64(i)
	}
	for i := 0; i < b.N; i++ {
		_ = Sum(xs)
	}
}

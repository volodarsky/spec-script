package specrt

import (
	"errors"
	"math/bits"
)

// Целая арифметика выражений модели. В Go переполнение int64 молча даёт неверное число, поэтому там, где результат
// может выйти за int64 (или делитель — быть нулём), генератор вместо оператора ставит вызов: он прерывает вычисление,
// а Recover функции возвращает InvariantError — команда откатывается целиком.

// Нарушения арифметики — ID в InvariantError.
const (
	Overflow       = "int64-overflow"   // результат не помещается в int64
	DivisionByZero = "division-by-zero" // деление или остаток от деления на ноль
)

func broken(id string) { panic(abort{&InvariantError{ID: id}}) }

// ArithmeticFailed — вычисление отказало из-за арифметики.
func ArithmeticFailed(err error) bool {
	var bad *InvariantError
	return errors.As(err, &bad) && (bad.ID == Overflow || bad.ID == DivisionByZero)
}

// AddInt — a + b.
func AddInt(a, b int64) int64 {
	c := a + b
	if (a^c)&(b^c) < 0 {
		broken(Overflow)
	}
	return c
}

// SubInt — a - b.
func SubInt(a, b int64) int64 {
	c := a - b
	if (a^b)&(a^c) < 0 {
		broken(Overflow)
	}
	return c
}

// MulInt — a * b.
func MulInt(a, b int64) int64 {
	hi, lo := bits.Mul64(uint64(a), uint64(b))
	// знаковое старшее слово из беззнакового произведения
	if a < 0 {
		hi -= uint64(b)
	}
	if b < 0 {
		hi -= uint64(a)
	}
	c := int64(lo)
	if int64(hi) != c>>63 {
		broken(Overflow)
	}
	return c
}

// NegInt — -a.
func NegInt(a int64) int64 { return SubInt(0, a) }

// DivInt — a / b, к нулю (как CEL).
func DivInt(a, b int64) int64 {
	if b == 0 {
		broken(DivisionByZero)
	}
	if b == -1 {
		return NegInt(a)
	}
	return a / b
}

// ModInt — a % b, знак — делимого (как CEL).
func ModInt(a, b int64) int64 {
	if b == 0 {
		broken(DivisionByZero)
	}
	return a % b
}

// Total — накопитель суммы целых: промежуточное значение может выйти за int64 и вернуться, проверяется только итог.
type Total struct {
	hi int64
	lo uint64
}

// Add — прибавить слагаемое.
func (t *Total) Add(v int64) {
	lo, carry := bits.Add64(t.lo, uint64(v), 0)
	t.lo = lo
	t.hi += v>>63 + int64(carry)
}

// Int64 — итог; за пределами int64 — прерывание вычисления (см. Recover).
func (t *Total) Int64() int64 {
	v := int64(t.lo)
	if t.hi != v>>63 {
		broken(Overflow)
	}
	return v
}

// Sum — сумма списка (sum в CEL); порядок слагаемых на отказ не влияет.
func Sum(xs []int64) int64 {
	var t Total
	for _, x := range xs {
		t.Add(x)
	}
	return t.Int64()
}

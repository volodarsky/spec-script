package specrt

import (
	"cmp"
	"encoding/json"
	"fmt"
	"math/big"
	"slices"
	"time"
)

// Сводки представлений (@groupBy, @totals): ключ группы и год даты.

// GroupKey — ключ группы сводки (@groupBy): значения ключей (указатель — значение или пусто) одной строкой.
func GroupKey(vals ...any) string {
	b, err := json.Marshal(vals)
	if err != nil {
		panic(err)
	}
	return string(b)
}

// YearOf — год даты домена ("2026-11-30" -> 2026): ключ сводки year(…).
func YearOf(date string) int64 {
	y := int64(0)
	for _, c := range date[:min(4, len(date))] {
		y = y*10 + int64(c-'0')
	}
	return y
}

// AvgRound — среднее целых × 10^shift с округлением до ближайшего, половина — от нуля (как round() в Postgres).
// Пусто — 0 (группа без значений сюда не попадает).
func AvgRound(vs []int64, shift int) int64 {
	if len(vs) == 0 {
		return 0
	}
	sum := new(big.Int)
	for _, v := range vs {
		sum.Add(sum, big.NewInt(v))
	}
	sum.Mul(sum, new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(shift)), nil))
	n := big.NewInt(int64(len(vs)))
	neg := sum.Sign() < 0
	sum.Abs(sum)
	// (2·|s| + n) / (2n) — округление половины вверх по модулю
	q := new(big.Int).Div(new(big.Int).Add(new(big.Int).Mul(sum, big.NewInt(2)), n), new(big.Int).Mul(n, big.NewInt(2)))
	if neg {
		q.Neg(q)
	}
	return rounded(q)
}

// rounded — итог округления; за пределами int64 (сдвиг shift) — прерывание вычисления (см. Recover).
func rounded(q *big.Int) int64 {
	if !q.IsInt64() {
		broken(Overflow)
	}
	return q.Int64()
}

// ISOWeek — неделя даты ГГГГ-ММ-ДД по ISO 8601: "2026-W05" (год недели может отличаться от года даты: 2027-01-01 — 2026-W53).
func ISOWeek(date string) string {
	t, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return ""
	}
	y, w := t.ISOWeek()
	return fmt.Sprintf("%d-W%02d", y, w)
}

// Quarter — квартал даты ГГГГ-ММ-ДД: "2026-Q1".
func Quarter(date string) string {
	if len(date) < 7 {
		return ""
	}
	m := int(date[5]-'0')*10 + int(date[6]-'0')
	return fmt.Sprintf("%s-Q%d", date[:4], (m-1)/3+1)
}

// Weighted — среднее, взвешенное: Σ(значение × вес) / Σ вес (avgWeighted в @totals). Суммы — без переполнения.
type Weighted struct{ num, den big.Int }

// Add — значение с весом.
func (w *Weighted) Add(v, weight int64) {
	w.num.Add(&w.num, new(big.Int).Mul(big.NewInt(v), big.NewInt(weight)))
	w.den.Add(&w.den, big.NewInt(weight))
}

// Round — среднее × 10^shift, половина — от нуля; суммарный вес 0 — значения нет.
func (w *Weighted) Round(shift int) (int64, bool) {
	if w.den.Sign() == 0 {
		return 0, false
	}
	n := new(big.Int).Mul(&w.num, new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(shift)), nil))
	d := new(big.Int).Set(&w.den)
	neg := n.Sign()*d.Sign() < 0
	n.Abs(n)
	d.Abs(d)
	q := new(big.Int).Div(new(big.Int).Add(new(big.Int).Mul(n, big.NewInt(2)), d), new(big.Int).Mul(d, big.NewInt(2)))
	if neg {
		q.Neg(q)
	}
	return rounded(q), true
}

// CompareGroupKey — порядок строк сводки по строковому ключу: пустой ("" и нет значения) — в конце, остальные — побайтно.
func CompareGroupKey[S ~string](a, b *S) int {
	ea, eb := a == nil || *a == "", b == nil || *b == ""
	switch {
	case ea && eb:
		return 0
	case ea:
		return 1
	case eb:
		return -1
	}
	return cmp.Compare(*a, *b)
}

// Median — медиана целых × 10^shift с округлением до ближайшего, половина — от нуля (как round() в Postgres).
// Чётное число значений — среднее двух средних. Пусто — 0 (группа без значений сюда не попадает).
func Median(vs []int64, shift int) int64 {
	if len(vs) == 0 {
		return 0
	}
	x := slices.Clone(vs)
	slices.Sort(x)
	if len(x)%2 == 1 {
		return AvgRound([]int64{x[len(x)/2]}, shift)
	}
	return AvgRound([]int64{x[len(x)/2-1], x[len(x)/2]}, shift)
}

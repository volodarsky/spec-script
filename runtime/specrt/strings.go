package specrt

import (
	"strings"
	"time"
)

// Strings — список строк или значений enum для колонки-массива (text[], storage.tables.<А>.arrays).
// Всегда не nil: колонка NOT NULL, пустой список — '{}'.
func Strings[T ~string](xs []T) []string {
	out := make([]string, len(xs))
	for i, x := range xs {
		out[i] = string(x)
	}
	return out
}

// FromStrings — колонка-массив в список домена; пустой — пустой список, а не nil (как после чтения таблицы списка).
func FromStrings[T ~string](xs []string) []T {
	out := make([]T, len(xs))
	for i, x := range xs {
		out[i] = T(x)
	}
	return out
}

// Dates — список дат домена (ГГГГ-ММ-ДД) для колонки date[]; не nil.
func Dates(xs []string) []time.Time {
	out := make([]time.Time, len(xs))
	for i, x := range xs {
		out[i], _ = time.Parse(time.DateOnly, x)
	}
	return out
}

// FromDates — колонка date[] в список дат домена; пустой — пустой список, а не nil.
func FromDates(xs []time.Time) []string {
	out := make([]string, len(xs))
	for i, x := range xs {
		out[i] = x.Format(time.DateOnly)
	}
	return out
}

// Ints — список целых домена (int64) для колонки bigint[], integer[], smallint[]; диапазон проверил домен; не nil.
func Ints[T int16 | int32 | int64](xs []int64) []T {
	out := make([]T, len(xs))
	for i, x := range xs {
		out[i] = T(x)
	}
	return out
}

// FromInts — колонка целых в список домена (int64); не nil.
func FromInts[T int16 | int32 | int64](xs []T) []int64 {
	out := make([]int64, len(xs))
	for i, x := range xs {
		out[i] = int64(x)
	}
	return out
}

// Words — слова строки (между пробелами) в нижнем регистре, по Unicode: поиск «по словам» —
// words(input.q).all(w, текст.lower().contains(w)) — каждое слово запроса есть в тексте, в любом порядке.
func Words(s string) []string { return strings.Fields(strings.ToLower(s)) }

package specrt

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
)

// Целые во весь диапазон int64 (@bigint): в HTTP и событиях — десятичной строкой без «+», пробелов, ведущих нулей и
// «-0» (JSON-число в клиенте на JavaScript точно только до 2^53). Одно значение — тег `json:",string"` у поля int64;
// список — BigInts (присваивается из []int64 и в []int64 без преобразования).

var bigDecimal = regexp.MustCompile(`^(0|-?[1-9][0-9]*)$`)

// BigInt служит для строгого чтения поля запроса. Стандартный тег ,string допускает "01" и "-0".
type BigInt int64

func (b *BigInt) UnmarshalJSON(data []byte) error {
	var s string
	if err := json.Unmarshal(data, &s); err != nil {
		return err
	}
	v, err := ParseBigDecimal(s)
	if err != nil {
		return err
	}
	*b = BigInt(v)
	return nil
}

// BigInt читает параметр представления с тем же форматом, что и в теле команды.
func (q *QueryParams) BigInt(name string) (*int64, error) {
	s, err := q.String(name)
	if s == nil || err != nil {
		return nil, err
	}
	v, err := ParseBigDecimal(*s)
	if err != nil {
		return nil, Invalid(name, "int")
	}
	return &v, nil
}

// BigInts — список целых int64, в JSON — список десятичных строк.
type BigInts []int64

func (b BigInts) MarshalJSON() ([]byte, error) {
	if b == nil {
		return []byte("null"), nil
	}
	out := make([]string, len(b))
	for i, v := range b {
		out[i] = strconv.FormatInt(v, 10)
	}
	return json.Marshal(out)
}

func (b *BigInts) UnmarshalJSON(data []byte) error {
	var xs []string
	if err := json.Unmarshal(data, &xs); err != nil {
		return fmt.Errorf("список целых int64 — десятичными строками: %w", err)
	}
	if xs == nil {
		*b = nil
		return nil
	}
	out := make(BigInts, len(xs))
	for i, s := range xs {
		v, err := ParseBigDecimal(s)
		if err != nil {
			return err
		}
		out[i] = v
	}
	*b = out
	return nil
}

// ParseBigDecimal — десятичная строка целого int64 в строгой форме (^(0|-?[1-9][0-9]*)$), в пределах int64.
func ParseBigDecimal(s string) (int64, error) {
	if !bigDecimal.MatchString(s) {
		return 0, fmt.Errorf("«%s» — не целое десятичной строкой (без +, пробелов и ведущих нулей)", s)
	}
	v, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("«%s» — вне int64", s)
	}
	return v, nil
}

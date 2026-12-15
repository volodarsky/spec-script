package specrt

import (
	"encoding/base64"
	"encoding/json"
)

// Page — запрос страницы представления (@page): после какой записи (курсор из прошлого ответа) и сколько.
// Limit 0 — по умолчанию (size из @page); больше max — max.
type Page struct {
	After string
	Limit int
	Sort  string // @sortable: "deadline,-number"; пусто — порядок по умолчанию (@orderBy)
}

// PageOf — страница представления: записи по порядку и курсор следующей (пусто — дальше записей нет).
type PageOf[T any] struct {
	Items  []T
	Cursor string
}

// PageLimit — сколько записей на страницу: 0 — size, больше max — max, меньше 0 — неверный запрос.
func PageLimit(limit, size, max int) (int, error) {
	switch {
	case limit < 0:
		return 0, Invalid("limit", "limitMin")
	case limit == 0:
		return size, nil
	case limit > max:
		return max, nil
	}
	return limit, nil
}

// Cursor — курсор страницы: значения ключей порядка и id последней записи (непрозрачная строка для клиента).
func Cursor(vals ...any) string {
	b, err := json.Marshal(vals)
	if err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// FromCursor — значения курсора в поля (указатели, в том же порядке); чужой или испорченный курсор — неверный запрос.
func FromCursor(s string, into ...any) error {
	bad := Invalid("after", "cursor")
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return bad
	}
	var raw []json.RawMessage
	if json.Unmarshal(b, &raw) != nil || len(raw) != len(into) {
		return bad
	}
	for i, r := range raw {
		if json.Unmarshal(r, into[i]) != nil {
			return bad
		}
	}
	return nil
}

// CompareNumID — порядок числовых id (storage.keys: bigint): как чисел, 9 раньше 10 (как ORDER BY id в Postgres).
func CompareNumID(a, b string) int {
	if len(a) != len(b) {
		if len(a) < len(b) {
			return -1
		}
		return 1
	}
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

// Count — ответ счётчика представления (@count).
type Count struct {
	Count int `json:"count"`
}

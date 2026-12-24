package authrt

import (
	"fmt"
	"strings"
)

// Claims — содержимое проверенного токена (или ответа introspection).
type Claims map[string]any

// Get — значение по пути через точку: "realm_access.roles", "resource_access.vetclinic.roles".
func (c Claims) Get(path string) any {
	var cur any = map[string]any(c)
	for _, k := range strings.Split(path, ".") {
		m, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = m[k]
	}
	return cur
}

// String — строка по пути; число — в десятичной записи; нет — "".
func (c Claims) String(path string) string {
	switch v := c.Get(path).(type) {
	case string:
		return v
	case float64:
		return fmt.Sprintf("%.0f", v)
	case nil:
		return ""
	default:
		return fmt.Sprint(v)
	}
}

// Strings — список строк по пути: массив или строка через пробел (scope).
func (c Claims) Strings(path string) []string {
	switch v := c.Get(path).(type) {
	case []any:
		out := make([]string, 0, len(v))
		for _, x := range v {
			if s, ok := x.(string); ok {
				out = append(out, s)
			}
		}
		return out
	case string:
		return strings.Fields(v)
	}
	return nil
}

// MapRoles — роли модели по значениям из токена или базы: m — значение → роль; значения без роли пропускаются,
// порядок — как в m (ролей участника), без повторов.
func MapRoles(values []string, m map[string]string, order []string) []string {
	got := map[string]bool{}
	for _, v := range values {
		if r, ok := m[v]; ok {
			got[r] = true
		}
	}
	out := []string{}
	for _, r := range order {
		if got[r] {
			out = append(out, r)
			delete(got, r)
		}
	}
	return out
}

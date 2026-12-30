package specrt

import (
	"fmt"
	"slices"
	"strings"
)

// Порядок представления по выбору клиента (@sortable) и условие «после курсора» в SQL (Postgres).

// SortKey — ключ порядка представления (@sortable): поле модели и направление.
type SortKey struct {
	Field string
	Desc  bool
}

// ParseSort — параметр sort ("deadline,-number") в ключи; пусто — порядок по умолчанию (@orderBy);
// поле не из allowed — неверный запрос со списком допустимых.
func ParseSort(s string, allowed []string, def []SortKey) ([]SortKey, error) {
	if strings.TrimSpace(s) == "" {
		return def, nil
	}
	var out []SortKey
	seen := map[string]bool{}
	for _, p := range strings.Split(s, ",") {
		p = strings.TrimSpace(p)
		k := SortKey{Field: strings.TrimPrefix(p, "-"), Desc: strings.HasPrefix(p, "-")}
		if !slices.Contains(allowed, k.Field) || seen[k.Field] {
			return nil, Invalid("sort", "sortAllowed", strings.Join(allowed, ", "))
		}
		seen[k.Field] = true
		out = append(out, k)
	}
	return out, nil
}

// SortSpec — ключи строкой ("deadline,-number"): курсор страницы помнит, при каком порядке выдан.
func SortSpec(keys []SortKey) string {
	parts := make([]string, len(keys))
	for i, k := range keys {
		parts[i] = k.Field
		if k.Desc {
			parts[i] = "-" + k.Field
		}
	}
	return strings.Join(parts, ",")
}

// SortCol — колонка ключа порядка в SQL: выражение (строки — COLLATE "C"), параметр ("%s::bigint"), может ли быть пустой.
type SortCol struct {
	Expr     string
	Param    string
	Nullable bool
}

// Keyset — ORDER BY и условие «после курсора» по ключам и id (последний ключ): параметры курсора — с номера first,
// по одному на ключ и id. Пустые — в конце при любом направлении (как в Go). ok — все ключи есть колонками.
func Keyset(cols map[string]SortCol, id SortCol, keys []SortKey, first int) (order, after string, ok bool) {
	type k struct {
		c    SortCol
		desc bool
	}
	ks := make([]k, 0, len(keys)+1)
	for _, x := range keys {
		c, has := cols[x.Field]
		if !has {
			return "", "", false
		}
		ks = append(ks, k{c, x.Desc})
	}
	ks = append(ks, k{id, false})
	ord := make([]string, len(ks))
	for i, x := range ks {
		ord[i] = x.c.Expr
		if x.desc {
			ord[i] += " DESC"
		}
		if x.c.Nullable {
			ord[i] += " NULLS LAST"
		}
	}
	for i := len(ks) - 1; i >= 0; i-- {
		x, p := ks[i], fmt.Sprintf(ks[i].c.Param, fmt.Sprintf("$%d", first+i))
		op := ">"
		if x.desc {
			op = "<"
		}
		gt := x.c.Expr + " " + op + " " + p
		eq := x.c.Expr + " = " + p
		if x.c.Nullable {
			gt = "(" + p + " IS NOT NULL AND (" + x.c.Expr + " IS NULL OR " + gt + "))"
			eq = x.c.Expr + " IS NOT DISTINCT FROM " + p
		}
		if after == "" {
			after = gt
		} else {
			after = "(" + gt + " OR (" + eq + " AND " + after + "))"
		}
	}
	return strings.Join(ord, ", "), after, true
}

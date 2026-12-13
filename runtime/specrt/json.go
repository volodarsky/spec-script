package specrt

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strconv"
)

// Поле-набор значений (json): чтение ключа в правилах модели и слияние. Как в симуляторе (src/lib.ts).

// JSONHas — ключ есть и значение не null.
func JSONHas(m map[string]any, k string) bool {
	v, ok := m[k]
	return ok && v != nil
}

// JSONString — значение ключа строкой (число, да/нет — их запись; нет ключа — пусто).
func JSONString(m map[string]any, k string) string {
	switch v := m[k].(type) {
	case nil:
		return ""
	case string:
		return v
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64) // 1000000, а не 1e+06 — как ->> в Postgres
	default:
		return fmt.Sprint(v)
	}
}

// JSONMerge — b поверх a: новые ключи добавляются, совпавшие заменяются, null удаляет ключ.
func JSONMerge(a, b map[string]any) map[string]any {
	out := make(map[string]any, len(a)+len(b))
	for k, v := range a {
		out[k] = v
	}
	for k, v := range b {
		if v == nil {
			delete(out, k)
		} else {
			out[k] = v
		}
	}
	return out
}

// ---------- поля модели ключами в jsonb (profile.yaml: storage.tables.<Агрегат>.extra) ----------

// JSONKeys — колонка jsonb ключами, значения как есть: поле модели читается из своего ключа без потери точности чисел.
func JSONKeys(b []byte) map[string]json.RawMessage {
	m := map[string]json.RawMessage{}
	if len(b) > 0 {
		if err := json.Unmarshal(b, &m); err != nil {
			panic("jsonb: " + err.Error())
		}
	}
	return m
}

// ExtraTake — значение ключа в поле домена (dst — указатель на поле). Нет ключа: у обязательного поля — ошибка данных,
// у необязательного — поле не задано (has() ложно).
func ExtraTake(m map[string]json.RawMessage, key string, dst any, required bool) {
	v, ok := m[key]
	if !ok {
		if required {
			panic("jsonb: нет ключа «" + key + "» обязательного поля")
		}
		return
	}
	if err := json.Unmarshal(v, dst); err != nil {
		panic("jsonb: ключ «" + key + "»: " + err.Error())
	}
}

// ExtraSet — поле домена ключом в набор; необязательное без значения (nil) — ключа нет.
func ExtraSet(m map[string]any, key string, v any) {
	if rv := reflect.ValueOf(v); rv.Kind() == reflect.Pointer && rv.IsNil() {
		return
	}
	m[key] = v
}

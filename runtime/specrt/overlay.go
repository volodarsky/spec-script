package specrt

import (
	"encoding/json"
	"reflect"
	"strings"
)

// ResetFields обнуляет поля структуры x, названные ключами верхнего уровня JSON b, — перед разбором b поверх заполненной
// записи (образец, затем given). Иначе encoding/json сливает прежнее значение с новым: у карты остаются старые ключи,
// у вложенной структуры — старые поля. Симулятор заменяет поле целиком. Пустую запись обнулять незачем: b не читается, об
// испорченном JSON скажет разбор.
func ResetFields(b []byte, x any) error {
	v := reflect.ValueOf(x).Elem()
	if v.Kind() != reflect.Struct || v.IsZero() {
		return nil
	}
	keys := map[string]json.RawMessage{}
	if err := json.Unmarshal(b, &keys); err != nil {
		return err
	}
	for i := range v.NumField() {
		f := v.Type().Field(i)
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		if name == "" {
			name = f.Name
		}
		if _, ok := keys[name]; ok && f.IsExported() {
			v.Field(i).SetZero()
		}
	}
	return nil
}

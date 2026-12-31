package specrt

import (
	"bytes"
	"cmp"
	"encoding/json"
	"reflect"
	"strings"
	"unicode"
)

// Однозначность тела запроса. encoding/json кладёт в поле последнее из одноимённых значений, а имена полей сравнивает без учёта регистра:
// {"title":"a","Title":"b"} и те же поля в другом порядке — разные данные, хотя набор полей один.

// repeatedKey — путь поля, которое в объекте JSON названо дважды: одно имя повторено или два имени — одно поле структуры t. Ключи словаря
// (map) различаются регистром. data уже разобраны: глубину проверил encoding/json.
func repeatedKey(data []byte, t reflect.Type) string {
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	path, _ := (&keyWalk{Decoder: d, types: map[reflect.Type][]jsonField{}}).in(t, "")
	return path
}

type jsonField struct {
	name string
	t    reflect.Type
}

type keyWalk struct {
	*json.Decoder
	types map[reflect.Type][]jsonField // разобранные структуры: в списке из тысяч строк тип один
}

// JSONFields — структура со своим UnmarshalJSON, поля которой — те же, что в её тегах json: имена, названные дважды, ищутся и в ней. Так помечены
// сгенерированные тела команд; свою структуру пометьте тем же методом. Без пометки известно только о дословно повторённом имени.
type JSONFields interface{ JSONFields() }

var jsonFieldsType = reflect.TypeFor[JSONFields]()

var unmarshalers = [...]reflect.Type{reflect.TypeFor[json.Unmarshaler](), reflect.TypeFor[interface{ UnmarshalText([]byte) error }]()}

func (d *keyWalk) in(t reflect.Type, path string) (string, error) {
	for t != nil && t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	if t != nil && !(t.Kind() == reflect.Struct && reflect.PointerTo(t).Implements(jsonFieldsType)) { // тип, который разбирает себя сам: что внутри, известно ему
		for _, u := range unmarshalers {
			if reflect.PointerTo(t).Implements(u) {
				t = nil
				break
			}
		}
	}
	tok, err := d.Token()
	if err != nil {
		return "", err
	}
	switch tok {
	case json.Delim('['):
		var elem reflect.Type
		if t != nil && (t.Kind() == reflect.Slice || t.Kind() == reflect.Array) {
			elem = t.Elem()
		}
		for d.More() {
			if p, err := d.in(elem, path); p != "" || err != nil {
				return p, err
			}
		}
	case json.Delim('{'):
		seen := map[string]bool{}
		for d.More() {
			k, err := d.Token()
			if err != nil {
				return "", err
			}
			key, _ := k.(string)
			name, elem := d.field(t, key)
			at := strings.TrimPrefix(path+"."+name, ".")
			if seen[name] {
				return at, nil
			}
			seen[name] = true
			if p, err := d.in(elem, at); p != "" || err != nil {
				return p, err
			}
		}
	default:
		return "", nil
	}
	_, err = d.Token() // конец списка или объекта
	return "", err
}

// field — поле структуры t, в которое encoding/json положит key: точное имя, затем без учёта регистра. Не структура или поля нет — сам ключ.
func (d *keyWalk) field(t reflect.Type, key string) (string, reflect.Type) {
	if t == nil || t.Kind() != reflect.Struct {
		if t != nil && t.Kind() == reflect.Map {
			return key, t.Elem()
		}
		return key, nil
	}
	fields, ok := d.types[t]
	if !ok {
		fields = jsonFields(t)
		d.types[t] = fields
	}
	name, elem := key, reflect.Type(nil)
	for _, f := range fields {
		if f.name == key {
			return f.name, f.t
		}
		if elem == nil && strings.EqualFold(f.name, key) {
			name, elem = f.name, f.t
		}
	}
	return name, elem
}

func jsonFields(t reflect.Type) (out []jsonField) {
	for _, f := range reflect.VisibleFields(t) {
		tag := f.Tag.Get("json")
		name, _, _ := strings.Cut(tag, ",")
		if f.IsExported() && tag != "-" && (!f.Anonymous || name != "") {
			out = append(out, jsonField{cmp.Or(name, f.Name), f.Type})
		}
	}
	return out
}

// CanonicalJSON — данные запроса без разницы в пробелах и порядке полей, чтобы сравнить повтор с прежним запросом. Если имена в одном объекте совпадают с точностью до регистра, порядок полей может менять смысл — тогда данные возвращаются как есть.
// Не JSON — тоже как есть.
func CanonicalJSON(data []byte) []byte {
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	var v any
	if d.Decode(&v) != nil || d.More() || sameButCase(data) {
		return data
	}
	b, err := json.Marshal(v)
	if err != nil {
		return data
	}
	return b
}

func sameButCase(data []byte) bool {
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	var walk func() (bool, error)
	walk = func() (bool, error) {
		tok, err := d.Token()
		if err != nil {
			return false, err
		}
		if tok != json.Delim('{') && tok != json.Delim('[') {
			return false, nil
		}
		var seen []string
		for d.More() {
			if tok == json.Delim('{') {
				k, err := d.Token()
				if err != nil {
					return false, err
				}
				key, _ := k.(string)
				seen = append(seen, key)
			}
			if same, err := walk(); same || err != nil {
				return same, err
			}
		}
		if _, err := d.Token(); err != nil {
			return false, err
		}
		return anyFold(seen), nil
	}
	same, _ := walk()
	return same
}

// anyFold — есть ли среди имён одинаковые с точностью до регистра. Сравнивается то же, что strings.EqualFold, без квадратичного перебора.
func anyFold(names []string) bool {
	seen := make(map[string]bool, len(names))
	for _, n := range names {
		f := strings.Map(foldRune, n)
		if seen[f] {
			return true
		}
		seen[f] = true
	}
	return false
}

// foldRune — наименьший знак из тех, что различаются только регистром (так же сравнивает имена encoding/json).
func foldRune(r rune) rune {
	least := r
	for x := unicode.SimpleFold(r); x != r; x = unicode.SimpleFold(x) {
		least = min(least, x)
	}
	return least
}

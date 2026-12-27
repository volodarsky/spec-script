package specrt

import (
	"reflect"
	"regexp"
)

// SQLArg — значение домена параметром SQL (условия представления, src/sql-filter.ts): enum и другие именованные строки —
// string, целые — int64, указатель — значение или NULL, списки — []string, []int64, []bool.
func SQLArg(v any) any {
	r := reflect.ValueOf(v)
	if !r.IsValid() {
		return nil
	}
	for r.Kind() == reflect.Pointer || r.Kind() == reflect.Interface {
		if r.IsNil() {
			return nil
		}
		r = r.Elem()
	}
	switch r.Kind() {
	case reflect.String:
		return r.String()
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return r.Int()
	case reflect.Bool:
		return r.Bool()
	case reflect.Slice:
		switch r.Type().Elem().Kind() {
		case reflect.String:
			out := make([]string, r.Len())
			for i := range out {
				out[i] = r.Index(i).String()
			}
			return out
		case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
			out := make([]int64, r.Len())
			for i := range out {
				out[i] = r.Index(i).Int()
			}
			return out
		case reflect.Bool:
			out := make([]bool, r.Len())
			for i := range out {
				out[i] = r.Index(i).Bool()
			}
			return out
		}
	}
	return r.Interface()
}

var (
	numberKey = regexp.MustCompile(`^[0-9]{1,18}$`)
	uuidKey   = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
)

// OnlyKeys — id, похожие на ключ таблицы (bigint — число, uuid — UUID): остальных строк нет, а приведение их
// к типу ключа в запросе оборвало бы транзакцию.
func OnlyKeys(ids []string, sql string) []string {
	re := map[string]*regexp.Regexp{"bigint": numberKey, "uuid": uuidKey}[sql]
	if re == nil {
		return ids
	}
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if re.MatchString(id) {
			out = append(out, id)
		}
	}
	return out
}

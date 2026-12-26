package specrt

import "encoding/json"

// RowKeys — отпечатки строк дочерней таблицы: по ним Save узнаёт, какие строки списка не изменились. Отпечаток — копия
// значений: код impl/ мог изменить их по указателю. Пусто — строку не сравнить, она считается изменившейся.
func RowKeys[T any](rows []T) []string {
	keys := make([]string, len(rows))
	for i, r := range rows {
		if b, err := json.Marshal(r); err == nil {
			keys[i] = string(b)
		}
	}
	return keys
}

// KeptRows — сколько первых строк списка i осталось прежними и надо ли удалить остальные прежние. was — отпечатки при чтении
// с блокировкой; nil — прежние строки неизвестны: список пишется заново.
func KeptRows(was, now [][]string, i int) (keep int, clear bool) {
	if was == nil {
		return 0, true
	}
	old, rows := was[i], now[i]
	for keep < len(old) && keep < len(rows) && old[keep] != "" && old[keep] == rows[keep] {
		keep++
	}
	return keep, keep < len(old)
}

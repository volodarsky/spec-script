package specrt

import "testing"

func TestKeyset(t *testing.T) {
	cols := map[string]SortCol{
		"title": {Expr: `title COLLATE "C"`, Param: "%[1]s::text"},
		"due":   {Expr: "due", Param: "%[1]s::text::date", Nullable: true},
	}
	id := SortCol{Expr: "id", Param: "%[1]s::bigint"}
	order, after, ok := Keyset(cols, id, []SortKey{{Field: "due", Desc: true}, {Field: "title"}}, 3)
	if !ok {
		t.Fatal("ключи есть колонками")
	}
	if order != `due DESC NULLS LAST, title COLLATE "C", id` {
		t.Errorf("order: %s", order)
	}
	want := `(($3::text::date IS NOT NULL AND (due IS NULL OR due < $3::text::date)) OR (due IS NOT DISTINCT FROM $3::text::date AND (title COLLATE "C" > $4::text OR (title COLLATE "C" = $4::text AND id > $5::bigint))))`
	if after != want {
		t.Errorf("after:\n%s\nwant:\n%s", after, want)
	}
	if _, _, ok := Keyset(cols, id, []SortKey{{Field: "jsonbKey"}}, 1); ok {
		t.Error("поле не колонкой — страницу считает Go")
	}
}

func TestParseSort(t *testing.T) {
	keys, err := ParseSort("-due, title", []string{"due", "title"}, nil)
	if err != nil || SortSpec(keys) != "-due,title" {
		t.Fatalf("%v %v", keys, err)
	}
	if _, err := ParseSort("nope", []string{"due"}, nil); err == nil {
		t.Error("поле не из списка — ошибка")
	}
	if keys, _ := ParseSort("", []string{"due"}, []SortKey{{Field: "due"}}); SortSpec(keys) != "due" {
		t.Error("пусто — по умолчанию")
	}
}

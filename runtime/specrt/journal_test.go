package specrt

import (
	"reflect"
	"testing"
)

// Служебное поле узнаётся по метке, а не по имени: recordGeneration может быть и полем модели.
func TestChangesServiceFields(t *testing.T) {
	type own struct {
		RecordGeneration *string `json:"recordGeneration,omitempty"`
		Version          int64   `json:"version"`
	}
	type erasable struct {
		Title            string `json:"title"`
		RecordGeneration int64  `json:"recordGeneration" specrt:"service"`
	}
	one, two := "первое", "второе"
	for name, c := range map[string]struct {
		before map[string]any
		after  any
		want   map[string]Change
	}{
		"поле модели создано":  {nil, &own{&one, 1}, map[string]Change{"recordGeneration": {nil, one}}},
		"поле модели изменено": {Snapshot(&own{&one, 1}), &own{&two, 2}, map[string]Change{"recordGeneration": {one, two}}},
		"поле модели очищено":  {Snapshot(&own{&one, 1}), &own{nil, 2}, map[string]Change{"recordGeneration": {one, nil}}},
		"поле модели прежнее":  {Snapshot(&own{&one, 1}), &own{&one, 2}, map[string]Change{}},
		"номер создания":       {nil, &erasable{"а", 7}, map[string]Change{"title": {nil, "а"}}},
		"номер создания был":   {Snapshot(&erasable{"а", 7}), &erasable{"б", 8}, map[string]Change{"title": {"а", "б"}}},
	} {
		if got := Changes(c.before, c.after); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: %v, нужно %v", name, got, c.want)
		}
	}
}

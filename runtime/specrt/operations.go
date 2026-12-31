package specrt

import (
	"encoding/json"
	"fmt"
	"sync"
)

// OperationInfo — запись каталога операций (go/api/zz_operations.json): кому команда разрешена и чем вызывается.
type OperationInfo struct {
	ID      string                    `json:"-"` // Агрегат.Команда
	Label   string                    `json:"label"`
	Actors  []string                  `json:"actors"`
	Creates bool                      `json:"creates"`
	Public  bool                      `json:"public"` // есть маршрут HTTP и роль, кроме System
	Inputs  []OperationInput          `json:"inputs"`
	Params  map[string]OperationParam `json:"params"`
}

// OperationInput — вход команды: http (By, Method, Path), event (Name, Topic), timer или call (From). Новые виды добавляются без смены версии.
type OperationInput struct {
	Kind        string `json:"kind"`
	By          string `json:"by"` // generated, impl или manual
	Method      string `json:"method"`
	Path        string `json:"path"` // полный, с BasePath
	OperationID string `json:"operationId"`
	Name        string `json:"name"`
	Topic       string `json:"topic"`
	From        string `json:"from"`
}

// OperationParam — параметр команды и откуда его значение (docs/operations.md).
type OperationParam struct {
	Type     string `json:"type"`
	Optional bool   `json:"optional"`
	Source   string `json:"source"`
}

// OperationFinder — поиск в каталоге data. Разбирается он при первом обращении; каждый ответ — своя копия: правка одной другим не видна.
func OperationFinder(data []byte) func(id string) (OperationInfo, bool) {
	parsed := sync.OnceValue(func() map[string]json.RawMessage {
		var c struct{ Operations map[string]json.RawMessage }
		if err := json.Unmarshal(data, &c); err != nil {
			panic(fmt.Sprintf("каталог операций: %v", err)) // файл сделан вместе с кодом
		}
		return c.Operations
	})
	return func(id string) (o OperationInfo, ok bool) {
		raw, ok := parsed()[id]
		if !ok {
			return o, false
		}
		if err := json.Unmarshal(raw, &o); err != nil {
			panic(fmt.Sprintf("каталог операций: %s: %v", id, err))
		}
		o.ID = id
		return o, true
	}
}

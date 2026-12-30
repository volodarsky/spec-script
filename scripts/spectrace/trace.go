// Package zzspectrace — сборщик трассы операции для тестовой сборки: в проекте этого пакета нет, его подкладывает
// go build -overlay вместе с размеченными копиями zz_commands.go (scripts/go-observe.go).
// Собираются только адреса модели и исходы: ни значений, ни id, ни текста ошибок.
package zzspectrace

import (
	"context"
	"errors"
	"sync"
	"time"

	"specdev/specscript/specrt"
)

// Node — узел трассы: та же форма, что у симулятора (src/trace.ts).
type Node struct {
	N     int    `json:"n"`
	In    int    `json:"in,omitempty"`
	Kind  string `json:"kind"`
	At    string `json:"at"`
	OK    *bool  `json:"ok,omitempty"`
	Error string `json:"error,omitempty"`
	Batch int    `json:"batch,omitempty"` // отказ записи пачкой: сколько записей в ней было
}

// Limit — больше узлов одна операция не собирает; дальше трасса помечена неполной.
const Limit = 10000

// Recorder — операции одного запроса, прохода таймера или вызова теста: завершённые по порядку и текущая.
type Recorder struct {
	mu   sync.Mutex
	done []*Trace
	now  *Trace
}

// Take отдаёт завершённые операции и забывает их.
func (r *Recorder) Take() []*Trace {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := r.done
	r.done = nil
	if out == nil {
		return []*Trace{}
	}
	return out
}

// Trace — трасса одной операции. Attempts — сколько раз начиналась транзакция (повтор после конфликта сериализации):
// узлы — последней попытки, прежние откачены.
type Trace struct {
	Nodes      []Node `json:"nodes"`
	Attempts   int    `json:"attempts"`
	DurationUS int64  `json:"durationUs"`
	Truncated  bool   `json:"truncated,omitempty"`

	inside int
	began  time.Time
}

type key struct{}

// With — операции с этим контекстом пишут в r; без него отметки ничего не делают.
func With(ctx context.Context, r *Recorder) context.Context { return context.WithValue(ctx, key{}, r) }

// locked — текущая операция под замком; без наблюдения или вне операции do не вызывается.
func locked(ctx context.Context, do func(*Trace)) {
	r, _ := ctx.Value(key{}).(*Recorder)
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.now != nil {
		do(r.now)
	}
}

func (t *Trace) add(kind, at string, ok *bool, err string) int {
	if len(t.Nodes) >= Limit {
		t.Truncated = true
		return 0
	}
	t.Nodes = append(t.Nodes, Node{N: len(t.Nodes) + 1, In: t.inside, Kind: kind, At: at, OK: ok, Error: err})
	return len(t.Nodes)
}

func add(ctx context.Context, kind, at string, ok *bool, err string) {
	locked(ctx, func(t *Trace) { t.add(kind, at, ok, err) })
}

// code — код отказа или нарушенная гарантия; у прочих ошибок текст не берётся: в нём могут быть данные.
func code(err error) string {
	var d *specrt.DomainError
	var e *specrt.EnsuresError
	var i *specrt.InvariantError
	switch {
	case errors.As(err, &d):
		return d.Code
	case errors.As(err, &e):
		return e.Aggregate + "." + e.Command + ":" + e.ID
	case errors.As(err, &i):
		return i.Aggregate + "." + i.ID
	}
	return "error"
}

// Attempt — транзакция началась: новая операция или повтор текущей — тогда узлы прежней попытки откачены вместе с ней.
func Attempt(ctx context.Context) {
	r, _ := ctx.Value(key{}).(*Recorder)
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.now == nil {
		r.now = &Trace{Nodes: []Node{}, began: time.Now()}
	}
	r.now.Attempts++
	r.now.Nodes, r.now.inside, r.now.Truncated = []Node{}, 0, false
}

// Finish — UOW.Do вернул управление: nil — транзакция зафиксирована. Пустая трасса — до команды не дошло.
func Finish(ctx context.Context, op string, err error) {
	locked(ctx, func(t *Trace) {
		t.DurationUS = time.Since(t.began).Microseconds()
		if len(t.Nodes) == 0 {
			return
		}
		kind := "commit"
		if err != nil {
			kind = "rollback"
		}
		t.inside = 0
		t.add(kind, op, nil, "")
	})
	if r, _ := ctx.Value(key{}).(*Recorder); r != nil {
		r.mu.Lock()
		defer r.mu.Unlock()
		if r.now != nil {
			r.done, r.now = append(r.done, r.now), nil
		}
	}
}

// Command — вход в команду; результат откладывается (defer) и отмечает её исход.
func Command(ctx context.Context, op string) func(*error) {
	was, own := 0, 0
	locked(ctx, func(t *Trace) {
		was, own = t.inside, t.add("command", op, nil, "")
		if own > 0 {
			t.inside = own
		}
	})
	return func(err *error) {
		if own == 0 {
			return
		}
		locked(ctx, func(t *Trace) {
			t.inside = was
			ok := *err == nil
			t.Nodes[own-1].OK = &ok
			if !ok {
				t.Nodes[own-1].Error = code(*err)
			}
		})
	}
}

// Status — статус записи, по которому команда принята или отклонена.
func Status(ctx context.Context, aggregate, status, refused string) {
	ok := refused == ""
	add(ctx, "status", aggregate+"."+status, &ok, refused)
}

// Refused — условие отказа проверки уже вычислено; возвращается без изменений.
func Refused(ctx context.Context, at, err string, refused bool) bool {
	ok := !refused
	if ok {
		err = ""
	}
	add(ctx, "guard", at, &ok, err)
	return refused
}

// Branch — условие ветки уже вычислено; возвращается без изменений.
func Branch(ctx context.Context, at string, ok bool) bool {
	add(ctx, "branch", at, &ok, "")
	return ok
}

// Write — запись в хранилище внутри транзакции; неудачная — узел с отказом.
func Write(ctx context.Context, kind, aggregate string, err error) error {
	if err != nil {
		ok := false
		add(ctx, kind, aggregate, &ok, code(err))
		return err
	}
	add(ctx, kind, aggregate, nil, "")
	return nil
}

// Creates — n новых записей одним вызовом (createsEach); отказ — один узел: какая из них не принята, база не говорит.
func Creates(ctx context.Context, aggregate string, n int, err error) error {
	if err != nil {
		_ = Write(ctx, "create", aggregate, err)
		locked(ctx, func(t *Trace) {
			if len(t.Nodes) > 0 && n > 1 {
				t.Nodes[len(t.Nodes)-1].Batch = n
			}
		})
		return err
	}
	for range n {
		add(ctx, "create", aggregate, nil, "")
	}
	return nil
}

// Event — событие сформировано командой (ещё не сохранено).
func Event(ctx context.Context, name string) { add(ctx, "event", name, nil, "") }

// Outbox — события записаны в outbox той же транзакцией.
func Outbox(ctx context.Context, events []specrt.Event, err error) error {
	for _, e := range events {
		if err != nil {
			ok := false
			add(ctx, "outbox", e.Name, &ok, code(err))
			break
		}
		add(ctx, "outbox", e.Name, nil, "")
	}
	return err
}

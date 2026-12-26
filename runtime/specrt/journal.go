package specrt

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"time"
)

// JournalEntry — запись журнала действий (profile.yaml: journal: true): кто, в какой роли, какой командой, над каким
// объектом, с каким итогом, что было и что стало. Успешная команда пишет запись в своей транзакции — без записи
// команда не выполняется; отказ по правилу — отдельной записью после отката. Записи не меняются и не удаляются.
type JournalEntry struct {
	ID          int64             `json:"id"`
	At          time.Time         `json:"at"`
	ActorID     string            `json:"actorId"`
	ActorRole   string            `json:"actorRole"`
	Command     string            `json:"command"`
	Aggregate   string            `json:"aggregate"`
	AggregateID string            `json:"aggregateId"`
	Outcome     string            `json:"outcome"` // "ok" или код ошибки (отказ)
	Changes     map[string]Change `json:"changes,omitempty"`
	Events      []string          `json:"events,omitempty"`     // имена событий команды (и вызванных ею), по порядку
	Created     []Ref             `json:"created,omitempty"`    // созданные агрегаты
	Refs        []Ref             `json:"refs,omitempty"`       // ссылки агрегата команды (@ref, @refs) после неё: хронология родителя (JournalOf)
	RequestKey  string            `json:"requestKey,omitempty"` // ключ запроса (WithRequestKey): квитанция запроса ↔ запись журнала
}

// Change — значение поля до и после команды (нет значения — nil).
type Change struct {
	From any `json:"from"`
	To   any `json:"to"`
}

// JournalOK — итог успешной команды.
const JournalOK = "ok"

// Snapshot — поля агрегата как в JSON (до команды); nil — агрегата ещё нет.
func Snapshot(x any) map[string]any {
	if x == nil || reflect.ValueOf(x).IsNil() {
		return nil
	}
	var m map[string]any
	b, _ := json.Marshal(x)
	_ = json.Unmarshal(b, &m)
	return m
}

// Changes — изменённые поля: было → стало (служебная version не считается).
func Changes(before map[string]any, after any) map[string]Change {
	now := Snapshot(after)
	out := map[string]Change{}
	for k, v := range now {
		if k != "version" && !reflect.DeepEqual(before[k], v) {
			out[k] = Change{From: before[k], To: v}
		}
	}
	for k, v := range before {
		if _, ok := now[k]; !ok && k != "version" {
			out[k] = Change{From: v, To: nil}
		}
	}
	return out
}

// Journaled — запись об успешной команде: изменения её агрегата, события и созданные — из Outcome.
func Journaled(actorID, role, command, aggregate, id string, changes map[string]Change, out *Outcome) JournalEntry {
	e := JournalEntry{ActorID: actorID, ActorRole: role, Command: command, Aggregate: aggregate, AggregateID: id, Outcome: JournalOK, Changes: changes, Created: out.Created}
	for _, ev := range out.Events {
		e.Events = append(e.Events, ev.Name)
	}
	return e
}

// About — запись со ссылками агрегата команды (JournalRefs): по ним JournalOf находит её в хронологии родителя.
func (e JournalEntry) About(refs []Ref) JournalEntry {
	e.Refs = refs
	return e
}

// Refusal — запись об отказе по правилу (ошибка модели или встроенная); nil — не отказ (сбой: в журнал не идёт).
func Refusal(actorID, role, command, aggregate, id string, err error) *JournalEntry {
	var de *DomainError
	if !errors.As(err, &de) {
		return nil
	}
	return &JournalEntry{ActorID: actorID, ActorRole: role, Command: command, Aggregate: aggregate, AggregateID: id, Outcome: de.Code}
}

// ---------- ключ запроса ----------

type requestKeyCtx struct{}

type requestKey struct {
	key    string
	former *KnownKey
}

// WithRequestKey — ключ запроса в контексте: журнал действий пишет его в запись команды (и отказа), вызванные команды — тот же.
// Ставит код сервиса: обработчик запросов (Idempotency-Key, квитанция), таймер или фоновая работа (daily:<день>:<команда>:<id>).
func WithRequestKey(ctx context.Context, key string) context.Context {
	return context.WithValue(ctx, requestKeyCtx{}, requestKey{key: key})
}

// WithFormerKey — ключ, под которым этот же запрос записала бы прежняя версия сервиса: повтор ищется и по нему, а запись идёт под
// новым. made — когда запрос появился; журнал, записанный раньше, — о другом запросе. Не известно — нулевое время: подходит любой.
func WithFormerKey(ctx context.Context, former string, made time.Time) context.Context {
	return withFormer(ctx, former, made, false)
}

// WithUnsureKey — как WithFormerKey, но под прежним ключом мог быть записан и другой запрос. Найден — ErrRepeatUnclear: ни выполнить
// команду ещё раз, ни счесть её выполненной нельзя, решает человек.
func WithUnsureKey(ctx context.Context, former string, made time.Time) context.Context {
	return withFormer(ctx, former, made, true)
}

func withFormer(ctx context.Context, former string, made time.Time, unsure bool) context.Context {
	k, _ := ctx.Value(requestKeyCtx{}).(requestKey)
	f := KnownKey{Key: former, Unsure: unsure}
	if !made.IsZero() {
		f.Since = made.Add(-clockSkew)
	}
	k.former = &f
	return context.WithValue(ctx, requestKeyCtx{}, k)
}

// RequestKey — ключ запроса из контекста; нет — пусто.
func RequestKey(ctx context.Context) string {
	k, _ := ctx.Value(requestKeyCtx{}).(requestKey)
	return k.key
}

// clockSkew — на сколько могут расходиться часы отправителя и получателя.
const clockSkew = 5 * time.Minute

// KnownKey — ключ, под которым запрос мог быть выполнен. Since — записи журнала старше не о нём; Unsure — и более новые могут быть
// о другом запросе.
type KnownKey struct {
	Key    string
	Since  time.Time
	Unsure bool
}

// KnownKeys — где искать запрос с ключом key: под ним самим и под прежним (WithFormerKey, WithUnsureKey).
func KnownKeys(ctx context.Context, key string) []KnownKey {
	if key == "" {
		return nil
	}
	out := []KnownKey{{Key: key}}
	if k, _ := ctx.Value(requestKeyCtx{}).(requestKey); k.key == key && k.former != nil && k.former.Key != "" && k.former.Key != key {
		out = append(out, *k.former)
	}
	return out
}

// ---------- повтор запроса (ключ запроса в журнале) ----------

// ErrRequestKeyRace — тот же ключ запроса одновременно выполняет другая транзакция: она зафиксировалась первой.
// Транзакция повторяется (Retryable) — и на повторе получает итог той, первой.
var ErrRequestKeyRace = errors.New("ключ запроса: параллельная транзакция уже выполнила эту команду")

// ErrRepeatUnclear — запрос с этим номером уже выполнен прежней версией сервиса, а от того же ли он отправителя, журнал не говорит.
var ErrRepeatUnclear = &DomainError{Code: "RepeatUnclear"}

// Repeated — done (Journal.Done) — это та же команда: выполнять её второй раз не нужно. id — запись команды; фабрика его не передаёт.
// Ключ занят другой командой — Conflict. Найден только прежний ключ: другая команда или запись — другой запрос с тем же номером;
// та же, но отправитель неизвестен (WithUnsureKey), — ErrRepeatUnclear.
func Repeated(ctx context.Context, done *JournalEntry, command, aggregate string, id ...string) (bool, error) {
	if done == nil {
		return false, nil
	}
	same := done.Command == command && done.Aggregate == aggregate && (len(id) == 0 || done.AggregateID == id[0])
	k, _ := ctx.Value(requestKeyCtx{}).(requestKey)
	if exact := done.RequestKey == k.key; !exact && !same {
		return false, nil
	} else if !exact && k.former != nil && k.former.Unsure {
		return false, ErrRepeatUnclear.With("тот же номер уже выполнен под ключом " + done.RequestKey + ": " + done.Command + " " + done.AggregateID)
	}
	if same {
		return true, nil
	}
	return false, ErrConflict.With("ключ запроса уже использован: " + done.Command + " " + done.AggregateID)
}

// Replayed — итог команды, уже выполненной по этому ключу запроса: созданные агрегаты (события повторно не публикуются).
func Replayed(e JournalEntry) Outcome { return Outcome{Created: e.Created} }

// JournalAbout — запись журнала об одном из объектов: команда над ним (агрегат и id), создала его (Created)
// или выполнялась над агрегатом, который на него ссылается (Refs: расход сделки — в хронологии сделки).
func JournalAbout(e JournalEntry, refs []Ref) bool {
	for _, r := range refs {
		if e.Aggregate == r.Aggregate && e.AggregateID == r.ID {
			return true
		}
		for _, c := range e.Created {
			if c == r {
				return true
			}
		}
		for _, c := range e.Refs {
			if c == r {
				return true
			}
		}
	}
	return false
}

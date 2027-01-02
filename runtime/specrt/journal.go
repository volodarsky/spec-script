package specrt

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"time"
)

// JournalEntry — запись журнала действий (profile.yaml: journal: true): кто, в какой роли, какой командой, над каким
// объектом, с каким итогом, что было и что стало. Успешная команда пишет запись в своей транзакции — без записи
// команда не выполняется; отказ по правилу — отдельной записью после отката. Записи не меняются и не удаляются.
type JournalEntry struct {
	ID           int64             `json:"id"`
	At           time.Time         `json:"at"`
	ActorID      string            `json:"actorId"`
	ActorRole    string            `json:"actorRole"`
	Command      string            `json:"command"`
	Aggregate    string            `json:"aggregate"`
	AggregateID  string            `json:"aggregateId"`
	Outcome      string            `json:"outcome"` // "ok", "ok:repeat" (JournalRepeat) или код ошибки (отказ)
	Changes      map[string]Change `json:"changes,omitempty"`
	Events       []string          `json:"events,omitempty"`       // имена событий команды (и вызванных ею), по порядку
	Created      []Ref             `json:"created,omitempty"`      // созданные агрегаты
	Refs         []Ref             `json:"refs,omitempty"`         // ссылки агрегата команды (@ref, @refs) после неё: хронология родителя (JournalOf)
	RequestKey   string            `json:"requestKey,omitempty"`   // ключ запроса (WithRequestKey): квитанция запроса ↔ запись журнала
	RequestPrint string            `json:"requestPrint,omitempty"` // отпечаток данных запроса (Idempotent)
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

// Changes — изменённые поля: было → стало. Служебные не считаются: version и поля с меткой `specrt:"service"` (номер создания) —
// само имя recordGeneration занято не у каждого агрегата и может быть полем модели.
func Changes(before map[string]any, after any) map[string]Change {
	now, own := Snapshot(after), serviceFields(after)
	service := func(field string) bool { return field == "version" || slices.Contains(own, field) }
	out := map[string]Change{}
	for k, v := range now {
		if !service(k) && !reflect.DeepEqual(before[k], v) {
			out[k] = Change{From: before[k], To: v}
		}
	}
	for k, v := range before {
		if _, ok := now[k]; !ok && !service(k) {
			out[k] = Change{From: v, To: nil}
		}
	}
	return out
}

// serviceFields — имена в JSON полей с меткой `specrt:"service"`.
func serviceFields(x any) (names []string) {
	t := reflect.TypeOf(x)
	for t != nil && t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	if t == nil || t.Kind() != reflect.Struct {
		return nil
	}
	for i := range t.NumField() {
		if f := t.Field(i); f.Tag.Get("specrt") == "service" {
			name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
			names = append(names, name)
		}
	}
	return names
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
	key     string
	print   string // отпечаток данных запроса (Idempotent); пусто — не сверять
	known   []KnownKey
	message bool  // ключ сообщения брокера (WithMessageKey)
	entry   int64 // запись журнала, которую назвал человек (WithRepeatOf); 0 — не называл
}

// WithRequestKey — ключ запроса в контексте: журнал действий пишет его в запись команды (и отказа), вызванные команды — тот же.
// Ставит код сервиса: обработчик запросов (Idempotency-Key, квитанция), таймер или фоновая работа (daily:<день>:<команда>:<id>).
// Ключ от клиента дополните своим префиксом (http:…): начало MessageKeys занято сообщениями брокера, команда с ним не выполнится.
func WithRequestKey(ctx context.Context, key string) context.Context {
	return context.WithValue(ctx, requestKeyCtx{}, requestKey{key: key})
}

// MessageKeys — начало ключей сообщений брокера (kafkart).
const MessageKeys = "kafka-v2:"

// WithMessageKey — как WithRequestKey, для ключа сообщения брокера (MessageKeys). Ставит kafkart.
func WithMessageKey(ctx context.Context, key string) context.Context {
	return context.WithValue(ctx, requestKeyCtx{}, requestKey{key: key, message: true})
}

// WithFormerKey — ключ, под которым этот же запрос записала бы прежняя версия сервиса: повтор ищется и по нему, а запись идёт под
// новым. made — когда запрос появился; журнал, записанный раньше, — о другом запросе. Не известно — нулевое время: подходит любой.
// Прежних ключей может быть несколько.
func WithFormerKey(ctx context.Context, former string, made time.Time) context.Context {
	return withFormer(ctx, former, made, false)
}

// WithUnsureKey — как WithFormerKey, но под прежним ключом мог быть записан и другой запрос. Найден — ErrRepeatUnclear: ни выполнить
// команду ещё раз, ни счесть её выполненной нельзя, решает человек.
func WithUnsureKey(ctx context.Context, former string, made time.Time) context.Context {
	return withFormer(ctx, former, made, true)
}

// WithRepeatOf — человек назвал запись журнала, повтором которой он считает запрос. Среди прежних записей запроса её нет — ErrRepeatUnclear.
func WithRepeatOf(ctx context.Context, entry int64) context.Context {
	k, _ := ctx.Value(requestKeyCtx{}).(requestKey)
	k.entry = entry
	return context.WithValue(ctx, requestKeyCtx{}, k)
}

func withFormer(ctx context.Context, former string, made time.Time, unsure bool) context.Context {
	k, _ := ctx.Value(requestKeyCtx{}).(requestKey)
	if former == "" || former == k.key || slices.ContainsFunc(k.known, func(x KnownKey) bool { return x.Key == former }) {
		return ctx
	}
	f := KnownKey{Key: former, Unsure: unsure}
	if !made.IsZero() {
		f.Since = made.Add(-clockSkew)
	}
	k.known = append(slices.Clone(k.known), f)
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

// KnownKeys — где искать запрос с ключом key: под ним самим и под прежними (WithFormerKey, WithUnsureKey).
func KnownKeys(ctx context.Context, key string) []KnownKey {
	if key == "" {
		return nil
	}
	out := []KnownKey{{Key: key}}
	if k, _ := ctx.Value(requestKeyCtx{}).(requestKey); k.key == key {
		out = append(out, k.known...)
	}
	return out
}

// ---------- повтор запроса (ключ запроса в журнале) ----------

// ErrRequestKeyRace — тот же ключ запроса одновременно выполняет другая транзакция: она зафиксировалась первой.
// Транзакция повторяется (Retryable) — и на повторе получает итог той, первой.
var ErrRequestKeyRace = errors.New("ключ запроса: параллельная транзакция уже выполнила эту команду")

// ErrRepeatUnclear — запрос с этим номером уже выполнен прежней версией сервиса, а от того же ли он отправителя, журнал не говорит.
var ErrRepeatUnclear = &DomainError{Code: "RepeatUnclear"}

// ErrReservedKey — ключ запроса начинается с MessageKeys, а поставил его не приём сообщений: такой ключ выдал бы запрос за сообщение.
var ErrReservedKey = Invalid("requestKey", "reserved")

func reserved(k requestKey) bool { return !k.message && strings.HasPrefix(k.key, MessageKeys) }

// Repeated — done (Journal.Done) — это та же команда: выполнять её второй раз не нужно. id — запись команды; фабрика его не передаёт.
// Ключ занят другой командой — Conflict. Найден только прежний ключ: другая команда или запись — другой запрос с тем же номером;
// та же, но отправитель неизвестен (WithUnsureKey), — ErrRepeatUnclear.
func Repeated(ctx context.Context, done *JournalEntry, command, aggregate string, id ...string) (bool, error) {
	k, _ := ctx.Value(requestKeyCtx{}).(requestKey)
	if reserved(k) {
		return false, ErrReservedKey
	}
	if done == nil {
		return false, nil
	}
	same := sameCommand(*done, command, aggregate, id)
	if exact := done.RequestKey == k.key; !exact && !same {
		return false, nil
	} else if !exact && slices.ContainsFunc(k.known, func(x KnownKey) bool { return x.Key == done.RequestKey && x.Unsure }) {
		return false, ErrRepeatUnclear.With("тот же номер уже выполнен под ключом " + done.RequestKey + ": " + done.Command + " " + done.AggregateID)
	}
	if same {
		if err := k.samePrint(*done); err != nil {
			return false, err
		}
		return true, nil
	}
	return false, conflictOf(*done)
}

func sameCommand(e JournalEntry, command, aggregate string, id []string) bool {
	return e.Command == command && e.Aggregate == aggregate && (len(id) == 0 || e.AggregateID == id[0])
}

func conflictOf(e JournalEntry) error {
	return ErrConflict.With("ключ запроса уже использован: " + e.Command + " " + e.AggregateID)
}

// ---------- повтор сообщения: записи прежних версий и сохранённое решение ----------

// JournalRepeat — итог записи «это повтор»: команда не выполнялась, её сделала прежняя запись журнала (Changes: repeatOf — её
// номер). Пишется под новым ключом сообщения, поэтому следующая доставка узнаётся по нему и без решения человека.
const JournalRepeat = "ok:repeat"

// RepeatJournal — журнал команды, которую вызывает приём сообщений.
type RepeatJournal interface {
	Add(ctx context.Context, e JournalEntry) error
	// Found — записи с итогом JournalOK и JournalRepeat под этими ключами, по порядку. До конца транзакции другая с теми же ключами ждёт.
	Found(ctx context.Context, keys []string) ([]JournalEntry, error)
}

// Repeat — запись журнала, повтором которой оказалось сообщение; nil — сообщение новое, команду выполнить.
// Сначала — ключ сообщения: он решает всё, в том числе против более позднего решения человека. Потом — прежние ключи: другая
// команда или запись — другое сообщение; подошла одна запись, и она точно об этом сообщении, — повтор, и это сохраняется;
// подошло несколько или толкований два — ErrRepeatUnclear.
func Repeat(ctx context.Context, j RepeatJournal, actorID, role, command, aggregate string, id ...string) (*JournalEntry, error) {
	k, _ := ctx.Value(requestKeyCtx{}).(requestKey)
	if k.key == "" {
		return nil, nil
	}
	if reserved(k) {
		return nil, ErrReservedKey
	}
	known := KnownKeys(ctx, k.key)
	keys := make([]string, len(known))
	for i, x := range known {
		keys[i] = x.Key
	}
	found, err := j.Found(ctx, keys)
	if err != nil {
		return nil, err
	}
	var past []JournalEntry
	sure := true
	for _, e := range found {
		same := sameCommand(e, command, aggregate, id)
		if e.RequestKey == k.key {
			if !same {
				return nil, conflictOf(e)
			}
			if err := k.samePrint(e); err != nil {
				return nil, err
			}
			return &e, nil
		}
		at := slices.IndexFunc(known, func(x KnownKey) bool { return x.Key == e.RequestKey })
		if !same || at < 0 || e.Outcome != JournalOK || e.At.Before(known[at].Since) || k.entry != 0 && e.ID != k.entry {
			continue
		}
		past, sure = append(past, e), sure && !known[at].Unsure
	}
	switch {
	case k.entry != 0 && len(past) == 0:
		return nil, ErrRepeatUnclear.With("записи журнала " + strconv.FormatInt(k.entry, 10) + " среди прежних записей этого сообщения нет")
	case len(past) == 0:
		return nil, nil
	case len(past) > 1 || !sure:
		var list []string
		for _, e := range past {
			list = append(list, strings.TrimSpace("запись журнала "+strconv.FormatInt(e.ID, 10)+" под ключом "+e.RequestKey+": "+e.Command+" "+e.AggregateID))
		}
		return nil, ErrRepeatUnclear.With("тот же номер уже выполнен: " + strings.Join(list, "; "))
	}
	e := past[0]
	return &e, j.Add(ctx, JournalEntry{ActorID: actorID, ActorRole: role, Command: command, Aggregate: aggregate, AggregateID: e.AggregateID,
		Outcome: JournalRepeat, Created: e.Created, Refs: e.Refs, Changes: map[string]Change{"repeatOf": {To: e.ID}}})
}

// Replayed — итог команды, уже выполненной по этому ключу запроса: созданные агрегаты (события повторно не публикуются).
func Replayed(e JournalEntry) Outcome { return Outcome{Created: e.Created, Repeat: true} }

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

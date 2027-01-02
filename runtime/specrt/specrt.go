// Package specrt — рантайм для сгенерированного кода: ошибки, события, ID, функции для CEL.
// Пишется руками один раз и не зависит от конкретной модели.
package specrt

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ---------- ошибки ----------

// DomainError — ошибка из модели (@error). Сравнивается через errors.Is по указателю.
// DomainError — ошибка модели: код (имя @error) и, если есть, пояснение (внешнее правило: какое поле и почему).
type DomainError struct {
	Code   string
	Detail string
}

func (e *DomainError) Error() string {
	if e.Detail != "" {
		return e.Code + ": " + e.Detail
	}
	return e.Code
}

// Is — та же ошибка модели (по коду): пояснение не меняет, какая это ошибка.
func (e *DomainError) Is(target error) bool {
	t, ok := target.(*DomainError)
	return ok && t.Code == e.Code
}

// With — та же ошибка с пояснением.
func (e *DomainError) With(detail string) error { return &DomainError{Code: e.Code, Detail: detail} }

// PortMissing — ошибка команды, эффект которой модель оставила impl/, а реализации нет.
func PortMissing(port, field string) error {
	return fmt.Errorf("порт %s не реализован: задайте %s в impl/ (Effects)", port, field)
}

// ErrRulesMissing — модель вызывает внешнее правило (@externalRule), а реализации нет: Effects.Rules не задан в impl/.
var ErrRulesMissing = errors.New("внешние правила модели не реализованы: задайте Effects.Rules в impl/")

var (
	ErrNotFound        = &DomainError{Code: "NotFound"}
	ErrActorNotAllowed = &DomainError{Code: "ActorNotAllowed"}
	ErrNotDecided      = &DomainError{Code: "NotDecided"} // ячейка состояние × команда не решена в модели
	ErrNoBranch        = &DomainError{Code: "NoBranch"}
	ErrConflict        = &DomainError{Code: "Conflict"}      // агрегат изменён другой транзакцией после чтения
	ErrAlreadyExists   = &DomainError{Code: "AlreadyExists"} // фабрика: агрегат с таким id уже есть
	ErrInvalidInput    = &DomainError{Code: "InvalidInput"}  // параметр команды вне типа (например, значение enum не из списка)
	// ErrPreconditionFailed — вызывающий ожидал другую версию агрегата (If-Match): он видел устаревшие данные.
	ErrPreconditionFailed = &DomainError{Code: "PreconditionFailed"}
)

// InvariantError — после команды нарушен инвариант. Это ошибка реализации, а не пользователя.
type InvariantError struct{ Aggregate, ID string }

func (e *InvariantError) Error() string {
	return fmt.Sprintf("%s: нарушен инвариант %s", e.Aggregate, e.ID)
}

// EnsuresError — после команды нарушено её постусловие (@ensures). Как и инвариант — ошибка реализации (в том числе
// кода impl/), а не пользователя: транзакция откатывается, события и уведомления не уходят.
type EnsuresError struct{ Aggregate, Command, ID string }

func (e *EnsuresError) Error() string {
	return fmt.Sprintf("%s.%s: нарушено постусловие %s", e.Aggregate, e.Command, e.ID)
}

// ---------- события ----------

type Event struct {
	Name      string
	Aggregate string // агрегат, о котором событие
	ID        string
	Data      any // структура события из модели (domain.<Имя>)
}

// Envelope — событие для внешнего мира: конверт сообщения (Kafka и т. п.). Формат один для всех событий.
type Envelope struct {
	ID          string          `json:"id"`          // уникален в источнике; повторная доставка — тот же ID (получатель отбрасывает дубли)
	Type        string          `json:"type"`        // имя события из модели: InvoiceIssued
	Source      string          `json:"source"`      // сервис-источник: billing
	Aggregate   string          `json:"aggregate"`   // агрегат, о котором событие
	AggregateID string          `json:"aggregateId"` // ключ сообщения: события одного агрегата приходят по порядку
	Time        time.Time       `json:"time"`        // когда записано (UTC)
	Data        json.RawMessage `json:"data"`        // данные события — схема по Type (контракт: go/kafka/zz_asyncapi.json)
}

// Publisher — отправка событий из outbox во внешний мир. Команды им не пользуются.
// Возвращает nil, только если отправлены все события; иначе отправка повторится целиком
// (доставка «хотя бы один раз»: часть событий может прийти дважды — с тем же ID).
type Publisher interface {
	Publish(ctx context.Context, events []Envelope) error
}

// ---------- результат команды ----------

// Ref — ссылка на агрегат.
type Ref struct{ Aggregate, ID string }

// Outcome — что сделала команда (вместе с вызванными ею командами): события и созданные агрегаты.
type Outcome struct {
	Events  []Event
	Created []Ref
	Repeat  bool `json:"-"` // команда по этому ключу запроса выполнена раньше, сейчас — нет (Replayed)
}

func (o *Outcome) Add(other *Outcome) {
	o.Events = append(o.Events, other.Events...)
	o.Created = append(o.Created, other.Created...)
}

// CreatedOf — ID первого созданного агрегата этого типа.
func (o Outcome) CreatedOf(aggregate string) (string, bool) {
	for _, r := range o.Created {
		if r.Aggregate == aggregate {
			return r.ID, true
		}
	}
	return "", false
}

// ---------- параметры вызова ----------

// Call — необязательные условия вызова команды.
type Call struct{ IfVersion, IfGeneration *int64 }

type CallOpt func(*Call)

// IfVersion — команда выполняется, только если версия агрегата равна v (иначе ErrPreconditionFailed).
func IfVersion(v int64) CallOpt { return func(c *Call) { c.IfVersion = &v } }

// IfGeneration — команда выполняется, только если запись та же, что была с номером создания g (поле RecordGeneration): стёртую и созданную под
// тем же id она не спутает. Иначе — ErrNotFound: той записи больше нет. О какой записи речь, не известно (g — 0 или номер, снятый выпусками
// до 1.116), — ErrPreconditionFailed: запись надо перечитать.
func IfGeneration(g int64) CallOpt { return func(c *Call) { c.IfGeneration = &g } }

// CheckVersion проверяет условия вызова для прочитанной версии агрегата.
func CheckVersion(version int64, opts []CallOpt) error { return CheckRecord(version, 0, opts) }

// CheckRecord — то же для записи, которую могут стереть (@delete("hard")): generation — её номер создания; у остальных — 0.
func CheckRecord(version, generation int64, opts []CallOpt) error {
	var c Call
	for _, o := range opts {
		o(&c)
	}
	if c.IfVersion != nil && *c.IfVersion != version {
		return ErrPreconditionFailed
	}
	if g := c.IfGeneration; g != nil && *g != generation {
		if *g < FirstGeneration && generation != 0 {
			return ErrPreconditionFailed
		}
		return ErrNotFound
	}
	return nil
}

// У записи, которую могут стереть (@delete("hard")), версия начинается со случайного числа, а номер создания — отдельное случайное число: правки его
// не меняют, сколько бы их ни было. Счётчика нет, поэтому миграция, перенос или восстановление базы прежних номеров не повторят.
const (
	FirstGeneration = 1 << 61 // наименьшее начало: версии и номера прежних выпусков — меньше
	randomBits      = 62
)

// RandomStart — случайное число для номера создания и первой версии: от 2^61, до конца int64 остаётся ещё не меньше 2^61.
func RandomStart() int64 {
	var b [8]byte
	_, _ = rand.Read(b[:]) // ошибки не бывает: без случайных чисел процесс останавливается
	return FirstGeneration + int64(binary.BigEndian.Uint64(b[:])&(1<<randomBits-1))
}

// FreshVersion — первая версия записи.
//
// Deprecated: версию стираемой записи выдаёт хранилище при Create.
func FreshVersion() int64 { return RandomStart() }

// ---------- ID ----------

type IDs interface {
	// New выдаёт ID для агрегата, созданного командой над агрегатом source ("" — фабрикой).
	New(aggregate, source string) string
}

// DerivedIDs — детерминированные ID: source + "-r", для фабрики — "<агрегат в нижнем регистре>-new". Для тестов и сценариев.
type DerivedIDs struct{}

func (DerivedIDs) New(aggregate, source string) string {
	if source == "" {
		return strings.ToLower(aggregate) + "-new"
	}
	return source + "-r"
}

// NthSource — источник id для очередной записи createsEach: у первой созданной этого вида — сама запись, дальше — с номером,
// чтобы детерминированные id (DerivedIDs) не совпали.
func NthSource(source, aggregate string, made []Ref) string {
	n := 1
	for _, r := range made {
		if r.Aggregate == aggregate {
			n++
		}
	}
	if n == 1 {
		return source
	}
	return source + "-" + strconv.Itoa(n)
}

// ---------- функции для оттранслированного CEL ----------

func Map[T, R any](xs []T, f func(T) R) []R {
	out := make([]R, 0, len(xs))
	for _, x := range xs {
		out = append(out, f(x))
	}
	return out
}

func All[T any](xs []T, f func(T) bool) bool {
	for _, x := range xs {
		if !f(x) {
			return false
		}
	}
	return true
}

func Exists[T any](xs []T, f func(T) bool) bool {
	for _, x := range xs {
		if f(x) {
			return true
		}
	}
	return false
}

// Filter — элементы, для которых f истинно (новый срез).
func Filter[T any](xs []T, f func(T) bool) []T {
	out := make([]T, 0, len(xs))
	for _, x := range xs {
		if f(x) {
			out = append(out, x)
		}
	}
	return out
}

// Concat — новый срез из a и b (CEL a + b для списков).
func Concat[T any](a, b []T) []T {
	return append(append(make([]T, 0, len(a)+len(b)), a...), b...)
}

// Clone — глубокая копия через JSON.
func Clone[T any](x *T) *T {
	b, _ := json.Marshal(x)
	var c T
	_ = json.Unmarshal(b, &c)
	return &c
}

// Ptr — указатель на значение (для необязательных полей).
func Ptr[T any](v T) *T { return &v }

// Deref — значение по указателю или нулевое, если его нет.
func Deref[T any](p *T) T {
	if p == nil {
		var zero T
		return zero
	}
	return *p
}

func OneOf[T comparable](x T, allowed ...T) bool {
	for _, a := range allowed {
		if x == a {
			return true
		}
	}
	return false
}

// ---------- представления ----------

// CompareBool — порядок для @orderBy по полю да/нет: false < true.
func CompareBool(a, b bool) int {
	switch {
	case a == b:
		return 0
	case !a:
		return -1
	}
	return 1
}

// CompareOpt — порядок для @orderBy по необязательному полю: пустые — в конце, и при обратном порядке тоже.
func CompareOpt[T cmp.Ordered](a, b *T, desc bool) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return 1
	case b == nil:
		return -1
	case desc:
		return cmp.Compare(*b, *a)
	}
	return cmp.Compare(*a, *b)
}

// ---------- строки (CEL) ----------

// LowerASCII — нижний регистр только для A–Z; остальные символы (кириллица и т. п.) как есть.
func LowerASCII(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + ('a' - 'A')
		}
		return r
	}, s)
}

var (
	reMu    sync.Mutex
	reCache = map[string]*regexp.Regexp{}
)

// compiled — выражение RE2, скомпилированное один раз на процесс (выражение — литерал модели, проверено в ней).
func compiled(re string) *regexp.Regexp {
	reMu.Lock()
	defer reMu.Unlock()
	r, ok := reCache[re]
	if !ok {
		r = regexp.MustCompile(re)
		reCache[re] = r
	}
	return r
}

// Matches — есть ли совпадение с выражением RE2 в любом месте строки (CEL matches). Выражение проверено моделью.
func Matches(s, re string) bool { return compiled(re).MatchString(s) }

// Replace — все совпадения с выражением RE2 заменены строкой repl как есть: $1, ${имя} не подставляются (CEL replace).
// Пустое совпадение сразу после предыдущего не заменяется (правило Go regexp; симулятор — так же).
func Replace(s, re, repl string) string { return compiled(re).ReplaceAllLiteralString(s, repl) }

// InNone — x in [] из CEL: всегда false. x вычисляется вызывающим ровно один раз (вместе с его отказом чтения);
// тип любой — и несравнимый (список, JSON), для которого slices.Contains не собирается (R51).
func InNone[T any](x T) bool { return false }

// At — xs[i] из CEL; вне границ — нулевое значение (в модели индекс пишется под проверкой size).
func At[T any](xs []T, i int64) T {
	if i < 0 || i >= int64(len(xs)) {
		var zero T
		return zero
	}
	return xs[i]
}

// AddDays — дата ГГГГ-ММ-ДД на n дней позже (n < 0 — раньше). Неверная дата — как есть (её не пропускает DTO).
func AddDays(date string, n int64) string {
	t, err := time.Parse(time.DateOnly, date)
	if err != nil {
		return date
	}
	return t.AddDate(0, 0, int(n)).Format(time.DateOnly)
}

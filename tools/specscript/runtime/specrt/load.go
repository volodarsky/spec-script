package specrt

import (
	"context"
	"encoding/json"
	"errors"
)

// Чтение из хранилища внутри выражения CEL (связь элемента списка: t.unit.headIds; календарь рабочих дней).
// Выражение — обычное значение Go без ошибки, поэтому сбой чтения прерывает вычисление паникой abort,
// а Recover в defer функции (команда, представление, чтение, уведомления) превращает её в ошибку этой функции.

type abort struct{ err error }

func recovered(r any, err *error, aggregate string) {
	a, ok := r.(abort)
	if !ok {
		panic(r)
	}
	// арифметика (int64.go) не знает, чьё выражение считает: агрегат называет функция
	if bad, ok := a.err.(*InvariantError); ok && bad.Aggregate == "" && aggregate != "" {
		a.err = &InvariantError{Aggregate: aggregate, ID: bad.ID}
	}
	*err = a.err
}

// Recover — в defer: прерванное вычисление выражения — ошибкой функции.
func Recover(err *error) {
	if r := recover(); r != nil {
		recovered(r, err, "")
	}
}

// RecoverIn — как Recover; aggregate — чьи выражения считает функция (для ошибки арифметики).
func RecoverIn(err *error, aggregate string) {
	if r := recover(); r != nil {
		recovered(r, err, aggregate)
	}
}

// RecoverSkipNotFound — как Recover, но нет связанного агрегата (NotFound) — не ошибка: уведомление не отменяет команду.
func RecoverSkipNotFound(err *error) {
	if r := recover(); r != nil {
		recovered(r, err, "")
		skipNotFound(err)
	}
}

// RecoverSkipNotFoundIn — как RecoverSkipNotFound, с агрегатом для ошибки арифметики (см. RecoverIn).
func RecoverSkipNotFoundIn(err *error, aggregate string) {
	if r := recover(); r != nil {
		recovered(r, err, aggregate)
		skipNotFound(err)
	}
}

func skipNotFound(err *error) {
	if errors.Is(*err, ErrNotFound) {
		*err = nil
	}
}

// Must — значение или прерывание вычисления (см. Recover).
func Must[T any](v T, err error) T {
	if err != nil {
		panic(abort{err})
	}
	return v
}

// Cached — чтение по id с запоминанием: связанный агрегат читается один раз на представление.
func Cached[T any](get func(id string) (*T, error)) func(id string) (*T, error) {
	seen := map[string]*T{}
	return func(id string) (*T, error) {
		if x, ok := seen[id]; ok {
			return x, nil
		}
		x, err := get(id)
		if err != nil {
			return nil, err
		}
		seen[id] = x
		return x, nil
	}
}

// Peeker — чтение без блокировки: по одной и пачкой (каких нет — пропущены).
type Peeker[T any] interface {
	Peek(ctx context.Context, id string) (*T, error)
	PeekMany(ctx context.Context, ids []string) ([]*T, error)
}

// PeekAll — записи списка id (связь @refs) одним запросом: в порядке списка, повтор id — повтор записи. Чего пачка не вернула,
// читается отдельно: нет записи — тот же отказ, что у Peek, на первой такой по порядку.
func PeekAll[T any](ctx context.Context, repo Peeker[T], ids []string, idOf func(*T) string) ([]T, error) {
	found := make(map[string]*T, len(ids))
	if len(ids) > 1 {
		xs, err := repo.PeekMany(ctx, ids)
		if err != nil {
			return nil, err
		}
		for _, x := range xs {
			found[idOf(x)] = x
		}
	}
	list := make([]T, 0, len(ids))
	for _, id := range ids {
		x := found[id]
		if x == nil {
			var err error
			if x, err = repo.Peek(ctx, id); err != nil {
				return nil, err
			}
			found[id] = x
		}
		list = append(list, *x)
	}
	return list, nil
}

// CreateAll сохраняет новые записи по порядку (createsEach). Хранилище, которое умеет пачку (CreateMany), делает это одним запросом;
// отказ — тот же, что у Create по одной: на первой записи, которую не принять.
func CreateAll[T any](ctx context.Context, repo interface {
	Create(ctx context.Context, x *T) error
}, xs []*T) error {
	if many, ok := repo.(interface {
		CreateMany(ctx context.Context, xs []*T) error
	}); ok && len(xs) > 1 {
		return many.CreateMany(ctx, xs)
	}
	for _, x := range xs {
		if err := repo.Create(ctx, x); err != nil {
			return err
		}
	}
	return nil
}

// Loader — связанный агрегат по id для выражений: читается один раз, сбой чтения прерывает вычисление.
func Loader[T any](get func(id string) (*T, error)) func(id string) *T {
	cached := Cached(get)
	return func(id string) *T { return Must(cached(id)) }
}

// Lazy — значение, которое читается при первом обращении (связь команды): один раз; сбой чтения (нет записи — NotFound)
// прерывает вычисление (см. Recover). Непройденная ветка и непройденный операнд запись не читают.
func Lazy[T any](get func() (T, error)) func() T {
	var v T
	done := false
	return func() T {
		if !done {
			v = Must(get())
			done = true
		}
		return v
	}
}

// Allow — список доступных команд ok, дополненный cmds, если условие cond истинно. Условие прервалось тем, на чём
// отказала бы и команда (нет связанной записи, нет календаря на год, арифметика), — команд в списке нет; другой сбой
// чтения — ошибка.
func Allow(ok []string, cond func() bool, cmds ...string) ([]string, error) {
	yes, err := func() (_ bool, err error) {
		defer Recover(&err)
		return cond(), nil
	}()
	if err != nil && !errors.Is(err, ErrNotFound) && !errors.Is(err, ErrNoWorkCalendar) && !ArithmeticFailed(err) {
		return ok, err
	}
	if yes && err == nil {
		ok = append(ok, cmds...)
	}
	return ok, nil
}

// ListLoader — связанные агрегаты (по списку id или обратная связь) для выражений; сбой чтения прерывает вычисление.
// Каждый список читается один раз (как Loader): выражения команды видят записи такими, какими их прочли до вызовов (R29).
func ListLoader[K any, T any](get func(k K) ([]T, error)) func(k K) []T {
	cache := map[string][]T{}
	return func(k K) []T {
		key, _ := json.Marshal(k)
		if v, ok := cache[string(key)]; ok {
			return v
		}
		v := Must(get(k))
		cache[string(key)] = v
		return v
	}
}

// Related — связанные агрегаты для представления: каждый читается один раз (кеш по id), Prime — заранее, пачкой
// (одним запросом на таблицу вместо запроса на каждую запись).
type Related[T any] struct {
	seen map[string]*T
	get  func(id string) (*T, error)
	many func(ids []string) ([]*T, error)
	id   func(x *T) string
}

func NewRelated[T any](get func(id string) (*T, error), many func(ids []string) ([]*T, error), id func(x *T) string) *Related[T] {
	return &Related[T]{seen: map[string]*T{}, get: get, many: many, id: id}
}

// Get — из кеша или по одному.
func (l *Related[T]) Get(id string) (*T, error) {
	if x, ok := l.seen[id]; ok {
		return x, nil
	}
	x, err := l.get(id)
	if err != nil {
		return nil, err
	}
	l.seen[id] = x
	return x, nil
}

// Prime — прочитать пачкой те, которых ещё нет в кеше; отсутствующие не ошибка (Get скажет NotFound).
func (l *Related[T]) Prime(ids []string) error {
	var need []string
	asked := map[string]bool{}
	for _, id := range ids {
		if _, ok := l.seen[id]; !ok && !asked[id] {
			asked[id] = true
			need = append(need, id)
		}
	}
	if len(need) == 0 {
		return nil
	}
	xs, err := l.many(need)
	if err != nil {
		return err
	}
	for _, x := range xs {
		l.seen[l.id(x)] = x
	}
	return nil
}

// GetOpt — Get для необязательной ссылки: нет значения — нет и записи.
func GetOpt[T any, S ~string](l *Related[T], id *S) (*T, error) {
	if id == nil {
		return nil, nil
	}
	return l.Get(string(*id))
}

// PrimeOf — Prime для связи записей xs: add дописывает к ids то, на что ссылается одна запись.
func PrimeOf[T any](l interface{ Prime(ids []string) error }, xs []*T, add func(ids []string, x *T) []string) error {
	ids := make([]string, 0, len(xs))
	for _, x := range xs {
		ids = add(ids, x)
	}
	return l.Prime(ids)
}

// AppendOpt — id необязательной ссылки, если она есть.
func AppendOpt[S ~string](ids []string, id *S) []string {
	if id == nil {
		return ids
	}
	return append(ids, string(*id))
}

// Backs — обратная связь (@hasMany) для представления: записи, которые ссылаются на агрегат, — пачкой на всех кандидатов
// (Prime: один запрос на таблицу), иначе — по одному (Get). keys — на какие агрегаты ссылается запись (поле или список).
type Backs[T any] struct {
	one  func(id string) ([]T, error)
	many func(ids []string) ([]T, error)
	keys func(x *T) []string
	m    map[string][]T
}

func NewBacks[T any](one func(id string) ([]T, error), many func(ids []string) ([]T, error), keys func(x *T) []string) *Backs[T] {
	return &Backs[T]{one: one, many: many, keys: keys, m: map[string][]T{}}
}

// Prime — прочитать пачкой для тех id, которых ещё нет в кеше; без записей — пустой список.
func (b *Backs[T]) Prime(ids []string) error {
	var need []string
	for _, id := range ids {
		if _, ok := b.m[id]; !ok {
			b.m[id] = []T{}
			need = append(need, id)
		}
	}
	if len(need) == 0 {
		return nil
	}
	xs, err := b.many(need)
	if err != nil {
		for _, id := range need {
			delete(b.m, id)
		}
		return err
	}
	asked := map[string]bool{}
	for _, id := range need {
		asked[id] = true
	}
	for i := range xs {
		for _, k := range b.keys(&xs[i]) {
			if asked[k] {
				b.m[k] = append(b.m[k], xs[i])
			}
		}
	}
	return nil
}

// Get — из кеша или по одному.
func (b *Backs[T]) Get(id string) ([]T, error) {
	if xs, ok := b.m[id]; ok {
		return xs, nil
	}
	xs, err := b.one(id)
	if err != nil {
		return nil, err
	}
	b.m[id] = xs
	return xs, nil
}

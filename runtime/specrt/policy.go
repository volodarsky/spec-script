package specrt

import (
	"context"
	"errors"
	"fmt"
)

// Question — можно ли участнику выполнить команду. ID пуст — создание.
type Question struct {
	ActorID, Role string
	Operation     string // «Агрегат.Команда», как в каталоге операций
	Aggregate, ID string
}

// Policy — запрет команд настройкой (profile: policy): отвечает на все вопросы сразу, по одному ответу на вопрос, true — не запрещено.
// Прав она не добавляет: роль, статус и условия модели проверяются как всегда. Ошибка — источник недоступен: команда не выполняется.
type Policy func(ctx context.Context, qs []Question) ([]bool, error)

// ErrOperationDisabled — команду запретила настройка: 403.
var ErrOperationDisabled = &DomainError{Code: "OperationDisabled"}

// AllowAll — ничего не запрещено: тесты и сервис, где запретов пока нет.
func AllowAll(_ context.Context, qs []Question) ([]bool, error) {
	out := make([]bool, len(qs))
	for i := range out {
		out[i] = true
	}
	return out, nil
}

// Disabled — запрещены названные команды всем: тесты и простая настройка.
func Disabled(operations ...string) Policy {
	return func(_ context.Context, qs []Question) ([]bool, error) {
		out := make([]bool, len(qs))
		for i, q := range qs {
			out[i] = !OneOf(q.Operation, operations...)
		}
		return out, nil
	}
}

func (p Policy) ask(ctx context.Context, qs []Question) ([]bool, error) {
	if p == nil {
		return nil, fmt.Errorf("%w: в профиле policy: true, а источник запретов не задан (Service.SetPolicy)", ErrUnavailable)
	}
	ok, err := p(ctx, qs)
	switch {
	case ctx.Err() != nil:
		return nil, ctx.Err()
	case err != nil:
		return nil, fmt.Errorf("%w: источник запретов: %w", ErrUnavailable, hidden{err})
	case len(ok) != len(qs):
		return nil, fmt.Errorf("%w: источник запретов ответил на %d вопросов из %d", ErrUnavailable, len(ok), len(qs))
	}
	return ok, nil
}

// hidden — причина в тексте, но не в цепочке: ошибка источника (свой код, срок) не должна сменить ответ 503.
type hidden struct{ err error }

func (h hidden) Error() string { return h.err.Error() }

// Check — запрещена ли команда: ErrOperationDisabled или ErrUnavailable.
func (p Policy) Check(ctx context.Context, q Question) error {
	ok, err := p.ask(ctx, []Question{q})
	if err != nil {
		return err
	}
	if !ok[0] {
		return ErrOperationDisabled.With(q.Operation)
	}
	return nil
}

// Keep убирает из списков доступных команд запрещённые: lists[i] — команды записи ids[i]. Источник недоступен — списки пусты, а чтение
// продолжается: кнопки без разрешения показывать нельзя, но и данные скрывать не за что. Списки меняются на месте.
func (p Policy) Keep(ctx context.Context, actorID, role, aggregate string, ids []string, lists [][]string) error {
	var qs []Question
	for i, list := range lists {
		for _, c := range list {
			qs = append(qs, Question{ActorID: actorID, Role: role, Operation: aggregate + "." + c, Aggregate: aggregate, ID: ids[i]})
		}
	}
	if len(qs) == 0 {
		return nil
	}
	ok, err := p.ask(ctx, qs)
	if err != nil && !errors.Is(err, ErrUnavailable) {
		return err
	}
	n := 0
	for i, list := range lists {
		kept := []string{}
		for _, c := range list {
			if err == nil && ok[n] {
				kept = append(kept, c)
			}
			n++
		}
		lists[i] = kept
	}
	return nil
}

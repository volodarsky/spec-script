package filert

import (
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"slices"
	"sync"
	"time"

	"specdev/specscript/specrt"
)

// ErrUnavailable — хранилище к этому сервису не подключено; в HTTP — 503.
var ErrUnavailable = fmt.Errorf("хранилище файлов не подключено: %w", specrt.ErrUnavailable)

// Off — ненастроенное хранилище: каждый метод отвечает ErrUnavailable. Сервис без него работает, отказывают только его маршруты.
func Off(name string) Store { return off(name) }

type off string

func (o off) err() error { return fmt.Errorf("%s: %w", string(o), ErrUnavailable) }

func (o off) Put(context.Context, string, io.Reader, Content) (Object, error) {
	return Object{}, o.err()
}
func (o off) Stat(context.Context, string, string) (Object, error) { return Object{}, o.err() }
func (o off) Get(context.Context, string, string) (io.ReadCloser, Object, error) {
	return nil, Object{}, o.err()
}
func (o off) URL(context.Context, string, string, string, time.Duration) (string, error) {
	return "", o.err()
}
func (o off) Delete(context.Context, string, string) error             { return o.err() }
func (o off) Protect(context.Context, string, string, time.Time) error { return o.err() }
func (o off) Check(context.Context, bool) error                        { return o.err() }

// Need — хранилище и что от него нужно: Lock — умеет защищать от удаления.
type Need struct {
	Store Store
	Lock  bool
}

// Problems проверяет хранилища одновременно и возвращает недоступные. У хранилища без метода Check (Mem) проверять нечего.
func Problems(ctx context.Context, needs map[string]Need) map[string]error {
	bad := map[string]error{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for name, n := range needs {
		c, ok := n.Store.(interface {
			Check(ctx context.Context, lock bool) error
		})
		if !ok {
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := c.Check(ctx, n.Lock); err != nil {
				mu.Lock()
				bad[name] = err
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	return bad
}

// Join — недоступные хранилища одной ошибкой, по порядку имён; пусто — nil.
func Join(bad map[string]error) error {
	var all []error
	for _, name := range slices.Sorted(maps.Keys(bad)) {
		all = append(all, fmt.Errorf("хранилище %s: %w", name, bad[name]))
	}
	return errors.Join(all...)
}

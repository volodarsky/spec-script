package filert

import (
	"bytes"
	"context"
	"io"
	"maps"
	"slices"
	"strconv"
	"sync"
	"time"
)

// Mem — хранилище в памяти для тестов: версии и защита — как в S3. Before и After вызываются до и после действия
// (op — имя метода Store); их ошибка возвращается вместо результата: After — «выполнилось, но ответ потерян».
type Mem struct {
	Before, After func(op, key string) error

	mu   sync.Mutex
	n    int
	objs map[string][]memObject
}

type memObject struct {
	Object
	data  []byte
	until time.Time
}

func (m *Mem) do(ctx context.Context, op, key string, fn func() error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if m.Before != nil {
		if err := m.Before(op, key); err != nil {
			return err
		}
	}
	m.mu.Lock()
	err := fn()
	m.mu.Unlock()
	if err == nil && m.After != nil {
		err = m.After(op, key)
	}
	return err
}

func (m *Mem) find(key, version string) (*memObject, error) {
	list := m.objs[key]
	for i := len(list) - 1; i >= 0; i-- {
		if version == "" || list[i].Version == version {
			return &list[i], nil
		}
	}
	return nil, ErrNotFound
}

func (m *Mem) Put(ctx context.Context, key string, r io.Reader, c Content) (o Object, err error) {
	data, err := io.ReadAll(r)
	if err != nil {
		return Object{}, err
	}
	err = m.do(ctx, "Put", key, func() error {
		if got, _ := Describe(bytes.NewReader(data), int64(len(data)), c.Type); got.Size != c.Size || got.SHA256 != c.SHA256 {
			return ErrIntegrity
		}
		if x, err := m.find(key, ""); err == nil {
			if x.SHA256 != c.SHA256 || x.Mark != c.Mark {
				return ErrExists
			}
			o = x.Object
			return nil
		}
		m.n++
		o = Object{Key: key, Version: "v" + strconv.Itoa(m.n), Content: c}
		if m.objs == nil {
			m.objs = map[string][]memObject{}
		}
		m.objs[key] = append(m.objs[key], memObject{Object: o, data: data})
		return nil
	})
	return o, err
}

func (m *Mem) Stat(ctx context.Context, key, version string) (o Object, err error) {
	err = m.do(ctx, "Stat", key, func() error {
		x, err := m.find(key, version)
		if err == nil {
			o = x.Object
		}
		return err
	})
	return o, err
}

func (m *Mem) Get(ctx context.Context, key, version string) (r io.ReadCloser, o Object, err error) {
	err = m.do(ctx, "Get", key, func() error {
		x, err := m.find(key, version)
		if err == nil {
			o, r = x.Object, io.NopCloser(bytes.NewReader(x.data))
		}
		return err
	})
	return r, o, err
}

func (m *Mem) URL(ctx context.Context, key, version, _ string, _ time.Duration) (string, error) {
	return "mem:///" + key + "?versionId=" + version, m.do(ctx, "URL", key, func() error { return nil })
}

func (m *Mem) Delete(ctx context.Context, key, version string) error {
	return m.do(ctx, "Delete", key, func() error {
		x, err := m.find(key, version)
		if err != nil {
			return nil
		}
		if time.Now().Before(x.until) {
			return ErrLocked
		}
		m.objs[key] = slices.DeleteFunc(m.objs[key], func(o memObject) bool { return o.Version == x.Version })
		return nil
	})
}

func (m *Mem) Protect(ctx context.Context, key, version string, until time.Time) error {
	return m.do(ctx, "Protect", key, func() error {
		x, err := m.find(key, version)
		if err == nil {
			x.until = until
		}
		return err
	})
}

// List — ключи по возрастанию после after.
func (m *Mem) List(ctx context.Context, after string, limit int) (out []string, err error) {
	err = m.do(ctx, "List", after, func() error {
		for _, k := range slices.Sorted(maps.Keys(m.objs)) {
			if k > after && len(m.objs[k]) > 0 && len(out) < limit {
				out = append(out, k)
			}
		}
		return nil
	})
	return out, err
}

// Objects — все версии всех файлов: тест сверяет, что лишнего не осталось.
func (m *Mem) Objects() (out []Object) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, list := range m.objs {
		for _, x := range list {
			out = append(out, x.Object)
		}
	}
	return out
}

// Protected — под защитой ли версия сейчас.
func (m *Mem) Protected(key, version string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	x, err := m.find(key, version)
	return err == nil && time.Now().Before(x.until)
}

var (
	_ Store  = (*Mem)(nil)
	_ Lister = (*Mem)(nil)
)

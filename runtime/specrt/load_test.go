package specrt

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
)

type peekRow struct{ id string }

// peekStore — хранилище с журналом вызовов; пачка, как в Postgres, возвращает каждую запись один раз и не по порядку.
type peekStore struct {
	rows map[string]bool
	log  []string
	fail error
}

func (s *peekStore) Peek(_ context.Context, id string) (*peekRow, error) {
	s.log = append(s.log, id)
	if !s.rows[id] {
		return nil, ErrNotFound
	}
	return &peekRow{id}, nil
}

func (s *peekStore) PeekMany(_ context.Context, ids []string) (out []*peekRow, err error) {
	s.log = append(s.log, "["+strings.Join(ids, " ")+"]")
	for id := range s.rows {
		if slices.Contains(ids, id) {
			out = append(out, &peekRow{id})
		}
	}
	return out, s.fail
}

func TestPeekAll(t *testing.T) {
	down := errors.New("нет связи")
	for name, c := range map[string]struct {
		ids       string
		fail      error
		want, log string
		err       error
	}{
		"пусто":             {"", nil, "", "", nil},
		"одна":              {"a", nil, "a", "a", nil},
		"одной нет":         {"x", nil, "", "x", ErrNotFound},
		"порядок и повторы": {"b a b", nil, "b a b", "[b a b]", nil},
		"нет в середине":    {"b x a y", nil, "", "[b x a y] x", ErrNotFound},
		"сбой базы":         {"a b", down, "", "[a b]", down},
	} {
		s := &peekStore{rows: map[string]bool{"a": true, "b": true}, fail: c.fail}
		got, err := PeekAll(context.Background(), s, strings.Fields(c.ids), func(r *peekRow) string { return r.id })
		if ids := strings.Join(Map(got, func(r peekRow) string { return r.id }), " "); ids != c.want || !errors.Is(err, c.err) || strings.Join(s.log, " ") != c.log {
			t.Errorf("%s: %q, %v, запросы %q", name, ids, err, s.log)
		}
	}
}

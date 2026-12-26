// node --test: Save переписывает у списков записи только изменившиеся строки (specrt.KeptRows): содержимое — как у полной замены,
// неизменённые строки на месте. Проверка идёт в проекте lab на Postgres; тест подкладывается сборке, файлы lab не меняются.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const TOOLS = resolve(import.meta.dirname, '..'), LAB = resolve(TOOLS, '../lab/go');
// своя база: схему lab заводят заново и другие тесты
const env = { ...process.env, SPEC_PG_SUFFIX: '_rows' }, pg = (...a: string[]) => spawnSync(join(TOOLS, 'scripts/pg.sh'), a, { cwd: TOOLS, encoding: 'utf8', env });
const TEST = `package tests

import (
	"context"
	"os"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
	"specdev/lab/domain"
)

func TestListRows(t *testing.T) {
	h, ctx := newHarness(t), context.Background()
	c, err := pgx.Connect(ctx, os.Getenv("SPEC_PG_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close(ctx)
	m := domain.SampleMeter(domain.MeterStatusActive)
	m.Marks = nil
	h.st.PutMeter(m)
	st := h.st.(interface {
		Do(context.Context, func(domain.Store) error) error
	})
	// ctid меняется у каждой записанной заново строки
	rows := func() (vals []int64, at []string) {
		q, err := c.Query(ctx, "SELECT value, ctid::text FROM lab.meter_marks ORDER BY pos")
		if err != nil {
			t.Fatal(err)
		}
		for q.Next() {
			var v int64
			var s string
			if err := q.Scan(&v, &s); err != nil {
				t.Fatal(err)
			}
			vals, at = append(vals, v), append(at, s)
		}
		return vals, at
	}
	save := func(lists ...[]int64) {
		if err := st.Do(ctx, func(s domain.Store) error {
			x, err := s.Meters().Get(ctx, m.ID)
			if err != nil {
				return err
			}
			for _, l := range lists { // несколько сохранений в одной транзакции
				x.Marks = slices.Clone(l)
				if err := s.Meters().Save(ctx, x); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	for i, step := range []struct {
		lists [][]int64
		kept  int // сколько первых строк осталось нетронутыми
	}{
		{[][]int64{{1, 2, 3}}, 0}, {[][]int64{{1, 2, 3}}, 3}, {[][]int64{{1, 2, 3, 4}}, 3}, {[][]int64{{1, 9, 3, 4}}, 1},
		{[][]int64{{1, 9}}, 2}, {[][]int64{{7, 1, 9}}, 0}, {[][]int64{{7}, {7, 8}, {7, 8, 8}}, 1}, {[][]int64{{}}, 0}, {[][]int64{{5}}, 0},
	} {
		_, before := rows()
		save(step.lists...)
		got, after := rows()
		if want := step.lists[len(step.lists)-1]; !slices.Equal(got, want) {
			t.Fatalf("шаг %d: в базе %v, ожидалось %v", i, got, want)
		}
		if step.kept > 0 && !slices.Equal(before[:step.kept], after[:step.kept]) {
			t.Fatalf("шаг %d: неизменённые строки записаны заново", i)
		}
	}
	// номера с разрывом: добавление не должно столкнуться с прежним номером
	save([]int64{1, 2, 3})
	if _, err := c.Exec(ctx, "DELETE FROM lab.meter_marks WHERE pos = 1"); err != nil {
		t.Fatal(err)
	}
	save([]int64{1, 3, 4})
	if got, _ := rows(); !slices.Equal(got, []int64{1, 3, 4}) {
		t.Fatalf("после разрыва в номерах: %v", got)
	}
}
`;
test('списки записи: переписываются только изменившиеся строки, итог — как у полной замены', { skip: !process.env.SPEC_PG_URL && 'нужен SPEC_PG_URL' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-rows-'));
  const db = pg();
  assert.equal(db.status, 0, db.stderr);
  try {
    writeFileSync(join(dir, 'rows.go'), TEST);
    writeFileSync(join(dir, 'overlay.json'), JSON.stringify({ Replace: { [join(LAB, 'tests/zz_list_rows_test.go')]: join(dir, 'rows.go') } }));
    const r = spawnSync('go', ['test', '-vet=off', '-count=1', '-overlay', join(dir, 'overlay.json'), '-run', '^TestListRows$', '-v', './tests'], { cwd: LAB, encoding: 'utf8', env: { ...env, SPEC_PG_URL: db.stdout.trim() } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /--- PASS: TestListRows/);
  } finally { rmSync(dir, { recursive: true, force: true }); pg('drop', TOOLS); }
});

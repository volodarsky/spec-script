// Проверяем тот же сгенерированный Go, что включён в примеры. Дополнительные
// тесты подключаются через overlay и не попадают в проекты пользователей.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const lab = fileURLToPath(new URL('../../lab/go/', import.meta.url));
const vet = fileURLToPath(new URL('../../../examples/vetclinic/go/', import.meta.url));

function probe(pkg: string, src: string, root = lab) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-go-'));
  try {
    const file = join(dir, 'probe_test.go'), overlay = join(dir, 'overlay.json');
    writeFileSync(file, 'package ' + pkg + '\n' + src);
    writeFileSync(overlay, JSON.stringify({ Replace: { [join(root, pkg, 'probe_test.go')]: file } }));
    const r = spawnSync('go', ['test', '-overlay', overlay, '-count=1', '-v', '-run', '^TestProbe$', './' + pkg],
      { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /--- PASS: TestProbe/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('диапазон JSON в Go: элементы списков, вложенные модели и исключение @bigint', () => {
  probe('domain', `
import (
	"errors"
	"testing"

	"specdev/specscript/specrt"
)

func TestProbe(t *testing.T) {
	m := SampleMeter(MeterStatusActive)
	m.Serial, m.Marks = 1<<63-1, []int64{-1 << 63, 1<<63-1}
	if err := CheckMeter(m); err != nil { t.Fatal(err) }
	var bad *specrt.InvariantError
	c := &WorkCalendar{ShortHours: []int64{8, -9007199254740992}}
	if err := CheckWorkCalendar(c); !errors.As(err, &bad) || bad.ID != "range-shortHours" {
		t.Fatalf("list: %v", err)
	}
}
`);
  probe('domain', `
import (
	"errors"
	"testing"

	"specdev/specscript/specrt"
)

func TestProbe(t *testing.T) {
	var bad *specrt.InvariantError
	x := &Invoice{Lines: []InvoiceLine{{Price: 1}, {Price: 9007199254740993}}}
	if err := CheckInvoice(x); !errors.As(err, &bad) || bad.Aggregate != "InvoiceLine" || bad.ID != "range-price" {
		t.Fatalf("nested field: %v", err)
	}
}
`, vet);
});

test('MemStore: одна запись в транзакции, независимые копии, приоритет отказов и откат', () => {
  probe('domain', `
import (
	"context"
	"errors"
	"testing"

	"specdev/specscript/specrt"
)

func TestProbe(t *testing.T) {
	ctx := context.Background()
	db := NewMemStore()
	db.PutCase(&Case{ID: "a", Number: "1", Version: 7, Tags: []string{"old"}})
	db.PutUnit(&Unit{ID: "a"})
	abort := errors.New("rollback")
	err := db.Do(ctx, func(tx Store) error {
		repo := tx.Cases()
		if err := repo.Save(ctx, &Case{ID: "absent", Number: "1"}); err != specrt.ErrNotFound {
			t.Fatalf("Save missing: %v", err)
		}
		if err := repo.Create(ctx, &Case{ID: "a"}); err != specrt.ErrAlreadyExists {
			t.Fatalf("Create duplicate id: %v", err)
		}
		b := &Case{ID: "b", Number: "1", Version: 2}
		if err := repo.Create(ctx, b); err != ErrCaseNotOpen {
			t.Fatalf("Create duplicate number: %v", err)
		}
		b.Number = "2"
		if err := repo.Create(ctx, b); err != nil { t.Fatal(err) }
		b.Number = "changed"
		x, err := repo.Get(ctx, "a")
		if err != nil { t.Fatal(err) }
		x.Tags[0] = "dirty"
		if _, err := tx.Units().Get(ctx, "a"); err != nil { t.Fatal(err) }
		if y, err := tx.Cases().Get(ctx, "a"); err != nil || x != y { t.Fatal("Get identity") }
		copies, err := repo.PeekMany(ctx, []string{"b", "missing", "a", "a"})
		if err != nil || len(copies) != 3 || copies[0].Number != "2" || copies[0].Version != 2 || copies[1].Tags[0] != "old" {
			t.Fatalf("PeekMany: %v, %v", copies, err)
		}
		copies[1].Tags[0] = "other"
		if copies[2].Tags[0] != "old" { t.Fatal("shared slice") }
		x.Version, x.Number = 6, "2"
		if err := repo.Save(ctx, x); err != specrt.ErrConflict || x.Version != 6 { t.Fatal("version check") }
		x.Version = 7
		if err := repo.Save(ctx, x); err != ErrCaseNotOpen || x.Version != 7 { t.Fatal("uniqueness check") }
		x.Number = "1"
		if err := repo.Save(ctx, x); err != nil || x.Version != 8 { t.Fatal("version increment") }
		x.Tags[0] = "later"
		y, err := repo.Peek(ctx, "a")
		if err != nil || y.Tags[0] != "dirty" || y.Version != 8 { t.Fatal("Save copy") }
		return abort
	})
	if err != abort || db.Case("a").Version != 7 || db.Case("a").Tags[0] != "old" || db.Case("b") != nil {
		t.Fatalf("rollback: %v", err)
	}
}
`);
});

test('HTTP: список enum, дата, момент, параметры страницы и точная причина ошибки', () => {
  probe('api', `
import (
	"net/http/httptest"
	"strings"
	"testing"

	"specdev/specscript/specrt"
)

func TestProbe(t *testing.T) {
	check := func(err error, field, reason string) {
		t.Helper()
		if e, ok := err.(*specrt.InputError); !ok || e.Field != field || e.Reason != reason {
			t.Fatalf("want %s/%s, got %v", field, reason, err)
		}
	}
	_, err := (SetChannelsRequest{}).input()
	check(err, "outChannels", "required")
	for _, body := range []string{
		\`{"outChannels":["Sms",null]}\`,
		\`{"outChannels":[],"other":0}\`,
	} {
		var req SetChannelsRequest
		err := specrt.DecodeJSON(httptest.NewRequest("POST", "/", strings.NewReader(body)), &req)
		check(err, "", "json")
	}
	channels := []string{}
	empty, err := (SetChannelsRequest{OutChannels: &channels}).input()
	if err != nil || empty.OutChannels == nil { t.Fatal("empty list", err) }
	channels = []string{"Mail", "Sms"}
	input, err := (SetChannelsRequest{OutChannels: &channels}).input()
	if err != nil || len(input.OutChannels) != 2 || input.OutChannels[1] != "Sms" { t.Fatal(input, err) }
	note, date := "test", "2026-02-29"
	_, err = (AddTaskRequest{Note: &note, DueOn: &date}).input()
	check(err, "dueOn", "date")
	query := func(s string) *specrt.QueryParams {
		return specrt.Query(httptest.NewRequest("GET", "/?"+s, nil))
	}
	_, err = viewClosedSinceInput(query(""))
	check(err, "since", "required")
	_, err = viewClosedSinceInput(query("since=bad&since=bad"))
	check(err, "since", "single")
	since, err := viewClosedSinceInput(query("since=2026-01-02T03:04:05%2B02:00"))
	if err != nil || since.Since != "2026-01-02T01:04:05Z" { t.Fatal(since, err) }
	filter, page, err := viewRegistryInput(query("limit=4&after=a&sort=-id&status=Open&q="))
	if err != nil || page.Limit != 3 || page.After != "a" || page.Sort != "-id" ||
		filter.Status == nil || *filter.Status != "Open" || filter.Q == nil || *filter.Q != "" { t.Fatal(filter, page, err) }
	_, _, err = viewRegistryInput(query("limit=0&unknown=true"))
	check(err, "limit", "limitMin")
}
`);
});

// Строки списка записи вставляются одним запросом (1.76.0): колонка — массивом. Значения всех типов, пустые и ссылки возвращаются
// такими же, запись на несуществующую ссылку — отказ, а не пропавшая строка. Связанные записи по списку id (@refs, 1.77.0) читаются
// тоже одним запросом: в порядке списка, с повторами; нет записи — NotFound. node --test src/list-insert.test.ts
// Нужны Go и SPEC_PG_URL (у каждого проекта своя схема).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { project } from './support/matrix.ts';
import type { Case } from './support/corpus.ts';

const BIN = join(import.meta.dirname, '../bin/specscript.ts');
const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL ? 'нет SPEC_PG_URL' : false;
const run = (cwd: string, cmd: string, ...args: string[]) => new Promise<{ code: number | null; out: string }>(ok => {
  const p = spawn(cmd, args, { cwd });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', x => { out += x; });
  p.on('close', code => ok({ code, out }));
});

const model = `enum Actor { Clerk }
enum BS { Open, Closed }
enum Color { Red, Blue }
@aggregate @initial(BS.Open) @sample(#{ id: "p-1" }) model Part { id: string; @status status: BS; }
model Size { width: int32; on?: plainDate; }
model Line {
  partId: string; spareId?: string; text: string; memo?: string; color: Color; shade?: Color;
  ok: boolean; maybe?: boolean; qty: int32; rest?: int32; big: int64; more?: int64; day: plainDate; until?: plainDate;
  at: utcDateTime; seen?: utcDateTime; note: Record<unknown>; extra?: Record<unknown>; size?: Size;
}
@aggregate @initial(BS.Open) @terminal(BS.Closed) @sample(#{ id: "b-1", lines: #[], words: #[], days: #[], colors: #[], counts: #[], partIds: #[] })
model Bag { id: string; @status status: BS; lines: Line[]; words: string[]; days: plainDate[]; colors: Color[]; counts: int32[]; @refs(Part, "parts") partIds: string[]; }
@commands(Bag) interface BagCommands { @by(Actor.Clerk) @from(BS.Open) @to(BS.Closed) Close(): void; }
`;
const scenarios = 'title: t\nsections: { s: { title: Раздел } }\nscenarios:\n - { section: s, id: bag/close, title: закрыть, given: { Bag: { status: Open } }, when: { Close: {}, by: Clerk }, then: { Bag: { status: Closed } } }\n';
const TEST = `package pg

import (
	"context"
	"errors"
	"os"
	"reflect"
	"testing"

	"specdev/specscript/specrt"
	"specdev/t/domain"
)

func TestListInsert(t *testing.T) {
	f, ctx := ForTest(t, os.Getenv("SPEC_PG_URL")), context.Background()
	for _, id := range []string{"PART1", "PART2"} {
		p := domain.SamplePart(domain.BSOpen)
		p.ID = id
		f.PutPart(p)
	}
	s := func(v string) *string { return &v }
	n, yes, red := int64(-7), false, domain.ColorRed
	bare := domain.Line{PartID: "PART1", Text: "", Color: domain.ColorBlue, Day: "2026-02-28", At: "2026-01-02T03:04:05Z", Note: map[string]any{}}
	full := domain.Line{PartID: "PART2", SpareID: s("PART1"), Text: "а, {\\"б\\"} \\\\ 'в' NULL\\n", Memo: s("NULL"), Color: domain.ColorRed, Shade: &red, Ok: true, Maybe: &yes, Qty: -2147483648, Rest: &n,
		Big: 9223372036854775807, More: &n, Day: "0001-01-01", Until: s("2026-12-31"), At: "2026-01-02T03:04:05Z", Seen: s("2026-06-01T00:00:00Z"),
		Note: map[string]any{"x": "{\\"y\\": [1]}", "tags": []any{"a,b", "NULL"}}, Extra: map[string]any{"е": true}, Size: &domain.Size{Width: 5, On: s("2026-03-01")}}
	b := domain.SampleBag(domain.BSOpen)
	b.ID = "BAG"
	read := func() (got *domain.Bag) {
		if err := f.Do(ctx, func(st domain.Store) (err error) { got, err = st.Bags().Peek(ctx, b.ID); return err }); err != nil {
			t.Fatal(err)
		}
		return got
	}
	save := func(edit func(*domain.Bag)) error {
		return f.Do(ctx, func(st domain.Store) error {
			x, err := st.Bags().Get(ctx, b.ID)
			if err != nil {
				return err
			}
			edit(x)
			return st.Bags().Save(ctx, x)
		})
	}
	b.Lines, b.Words = []domain.Line{bare, full, bare}, []string{"", "NULL", "a,b"}
	b.Days, b.Colors, b.Counts, b.PartIds = []string{"2026-01-01", "0001-01-01"}, []domain.Color{domain.ColorBlue, domain.ColorRed}, []int64{1, -2147483648}, []string{"PART2", "PART1"}
	if err := f.Do(ctx, func(st domain.Store) error { return st.Bags().Create(ctx, b) }); err != nil {
		t.Fatal(err)
	}
	if got := read(); !reflect.DeepEqual(got, b) {
		t.Fatalf("создание: %+v\\nожидалось %+v", got, b)
	}
	// пустое — NULL, а не 'null' и не пустая строка
	var nulls int
	if err := f.db.QueryRow(ctx, "SELECT count(*) FROM bag_lines WHERE num_nulls(spare_id, memo, shade, maybe, rest, more, until, seen, size_width, size_on) = 10").Scan(&nulls); err != nil || nulls != 2 {
		t.Fatalf("строк с пустыми значениями: %d, %v", nulls, err)
	}
	lines, words := []domain.Line{full, bare, full, full}, []string{"x"}
	if err := save(func(x *domain.Bag) { x.Lines, x.Words = lines, words }); err != nil {
		t.Fatal(err)
	}
	if got := read(); !reflect.DeepEqual(got.Lines, lines) || !reflect.DeepEqual(got.Words, words) {
		t.Fatalf("сохранение: %+v", got)
	}
	err := save(func(x *domain.Bag) { x.Lines, x.PartIds = []domain.Line{full}, []string{"PART1", NOWHERE} })
	if err == nil || errors.Is(err, specrt.ErrConflict) {
		t.Fatalf("ссылка в никуда: %v", err)
	}
	if got := read(); !reflect.DeepEqual(got.Lines, lines) {
		t.Fatalf("после отказа: %+v", got)
	}
	if err := save(func(x *domain.Bag) { x.Lines, x.Words = nil, nil }); err != nil {
		t.Fatal(err)
	}
	if got := read(); len(got.Lines)+len(got.Words) != 0 {
		t.Fatalf("очистка: %+v", got)
	}
	peek := func(ids ...string) (got []string, err error) {
		err = f.Do(ctx, func(st domain.Store) error {
			xs, err := specrt.PeekAll(ctx, st.Parts(), ids, func(p *domain.Part) string { return p.ID })
			got = specrt.Map(xs, func(p domain.Part) string { return p.ID })
			return err
		})
		return got, err
	}
	want := []string{"PART2", "PART1", "PART2"}
	if got, err := peek(want...); err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("связанные: %v, %v", got, err)
	}
	for _, bad := range []string{NOWHERE, "не ключ", ""} {
		if _, err := peek("PART1", bad, "PART2"); !errors.Is(err, specrt.ErrNotFound) {
			t.Fatalf("нет записи %q: %v", bad, err)
		}
	}
}
`;
const uuid = (n: number) => `00000000-0000-7000-8000-00000000000${n}`;
// ключи записей: свой текст, число базы, UUID с суррогатным числом — функцией <таблица>_key и подзапросом (serverLogic: none)
const CASES = [
  { name: 'text', storage: '', key: '', ids: (n: number) => `id-${n}` },
  { name: 'bigint', storage: ', keys: bigint', key: '', ids: (n: number) => String(n) },
  { name: 'uuid', storage: '', key: '@idKey("uuid") ', ids: uuid },
  { name: 'surrogate', storage: ', keys: bigint', key: '@idKey("uuid", #{ surrogate: true }) ', ids: uuid },
  { name: 'subquery', storage: ', keys: bigint, serverLogic: none', key: '@idKey("uuid", #{ surrogate: true }) ', ids: uuid },
];

test('список одним запросом: все типы, пустые значения, ссылки; отказ не теряет строк', { skip, concurrency: 4 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'specscript-lists-'));
  try {
    await Promise.all(CASES.map(c => t.test(c.name, async () => {
      const dir = join(root, c.name), go = join(dir, 'go');
      project(dir, { model: model.replaceAll('@aggregate', `${c.key}@aggregate`), scenarios } as Case, `kind: postgres, schema: lists_${c.name}, refsForeignKeys: true${c.storage}`);
      const gen = await run(dir, process.execPath, BIN, 'gen');
      assert.equal(gen.code, 0, gen.out);
      const text = readFileSync(join(go, 'pg/zz_bag.go'), 'utf8');
      assert.match(text, /INSERT INTO bag_lines [^"]* FROM unnest\(/);
      writeFileSync(join(go, 'pg/list_test.go'), TEST.replaceAll('"PART1"', `"${c.ids(1)}"`).replaceAll('"PART2"', `"${c.ids(2)}"`).replaceAll('"BAG"', `"${c.ids(3)}"`).replaceAll('NOWHERE', `"${c.ids(9)}"`));
      const tidy = await run(go, 'go', 'mod', 'tidy');
      assert.equal(tidy.code, 0, tidy.out);
      const r = await run(go, 'go', 'test', '-count=1', '-run', '^TestListInsert$', '-v', './pg');
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /--- PASS: TestListInsert/);
    })));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

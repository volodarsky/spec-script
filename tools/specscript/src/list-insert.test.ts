// Строки списка записи вставляются одним запросом (1.76.0): колонка — массивом. Значения всех типов, пустые и ссылки возвращаются
// такими же, запись на несуществующую ссылку — отказ, а не пропавшая строка. Связанные записи по списку id (@refs, 1.77.0) читаются
// тоже одним запросом: в порядке списка, с повторами; нет записи — NotFound. node --test src/list-insert.test.ts
// Новые записи пачкой (CreateMany, 1.78.0): таблица и отказ — те же, что при записи по одной, какая бы строка ни подвела.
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
@error model CodeTaken {}
@error model PartClosed {}
@aggregate @initial(BS.Open) @sample(#{ id: "i-1", partId: "p-1", code: "c", color: Color.Red, ok: true, qty: 1, big: 1, day: "2026-01-01", at: "2026-01-01T00:00:00Z", note: #{} })
model Item {
  id: string; @status status: BS; @ref(Part, "part") partId: string; @ref(Part, "spare") spareId?: string; @unique(CodeTaken) code: string; memo?: string; color: Color; shade?: Color;
  ok: boolean; maybe?: boolean; qty: int32; rest?: int32; big: int64; more?: int64; day: plainDate; until?: plainDate;
  at: utcDateTime; seen?: utcDateTime; note: Record<unknown>; extra?: Record<unknown>; size?: Size;
}
@aggregate @initial(BS.Open) @sample(#{ id: "n-1", title: "t" })
model Node { id: string; @status status: BS; title: string; @ref(Node, "parent") parentId?: string; }
@commands(Part) interface PartCommands {
  @by(Actor.Clerk) @from(BS.Open) @forbidden(BS.Closed, PartClosed)
  @branch(#{ emits: #[], createsEach: #[
    #{ items: "input.names", aggregate: "Item", status: BS.Open, link: "partId", set: #{ code: "item", color: "'Red'", ok: "true", qty: "1", big: "1", day: "date(now)", at: "now" } },
    #{ items: "input.names", aggregate: "Node", status: BS.Open, set: #{ title: "item" } },
    #{ items: "input.names", aggregate: "Bag", status: BS.Open },
  ] })
  Fill(names: string[]): void;
}
@commands(Bag) interface BagCommands { @by(Actor.Clerk) @from(BS.Open) @to(BS.Closed) Close(): void; }
`;
const scenarios = 'title: t\nsections: { s: { title: Раздел } }\nscenarios:\n - { section: s, id: bag/close, title: закрыть, given: { Bag: { status: Open } }, when: { Close: {}, by: Clerk }, then: { Bag: { status: Closed } } }\n'
  + ' - { section: s, id: part/fill, title: заполнить, given: { Part: { status: Open } }, when: { Fill: { names: [a, b] }, by: Clerk }, then: { Part: { status: Open } } }\n'
  + ' - { section: s, id: part/same, title: код повторился, given: { Part: { status: Open } }, when: { Fill: { names: [a, b, a] }, by: Clerk }, then: { error: CodeTaken } }\n';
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
const MANY = `package pg

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"

	"specdev/specscript/specrt"
	"specdev/t/domain"
)

func TestCreateMany(t *testing.T) {
	ctx, f := context.Background(), ForTest(t, os.Getenv("SPEC_PG_URL"))
	s := func(v string) *string { return &v }
	item := func(id, code, part string) *domain.Item {
		return &domain.Item{ID: id, Status: domain.BSOpen, PartID: part, Code: code, Color: domain.ColorBlue, Day: "2026-02-28", At: "2026-01-02T03:04:05Z", Note: map[string]any{}}
	}
	full := func(id, code, part string) *domain.Item {
		x, n, yes, red := item(id, code, part), int64(-7), false, domain.ColorRed
		x.SpareID, x.Memo, x.Shade, x.Ok, x.Maybe, x.Qty, x.Rest, x.Big, x.More = s("PART1"), s("а, {\\"б\\"} \\\\ NULL"), &red, true, &yes, -2147483648, &n, 9223372036854775807, &n
		x.Until, x.Seen, x.Note, x.Extra, x.Size = s("0001-01-01"), s("2026-06-01T00:00:00Z"), map[string]any{"x": []any{"a,b"}}, map[string]any{"е": true}, &domain.Size{Width: 5, On: s("2026-03-01")}
		return x
	}
	type batch []*domain.Item
	// запись в хранилище и отказ: способ — по одной или пачкой
	save := func(xs batch, many bool) (dump string, err error) {
		f = ForTest(t, os.Getenv("SPEC_PG_URL"))
		for _, id := range []string{"PART1", "PART2"} {
			p := domain.SamplePart(domain.BSOpen)
			p.ID = id
			f.PutPart(p)
		}
		f.PutItem(item("BAG", "занят", "PART1"))
		err = f.Do(ctx, func(st domain.Store) error {
			if many {
				return specrt.CreateAll(ctx, st.Items(), xs)
			}
			for _, x := range xs {
				if err := st.Items().Create(ctx, x); err != nil {
					return err
				}
			}
			return nil
		})
		// без номера строки: у суррогатного ключа его выдаёт база, и откат номера не возвращает
		if e := f.db.QueryRow(ctx, "SELECT string_agg((to_jsonb(i) - 'id' - 'created_at' - 'updated_at')::text, E'\\\\n' ORDER BY code) FROM items i").Scan(&dump); e != nil {
			t.Fatal(e)
		}
		return dump, err
	}
	for name, c := range map[string]struct {
		xs   batch
		want error // nil — запись удалась; errAny — отказ без своей ошибки модели
	}{
		"годные":                      {batch{item("ID4", "a", "PART1"), full("ID5", "b", "PART2"), item("ID6", "c", "PART1")}, nil},
		"код занят в базе":            {batch{item("ID4", "a", "PART1"), item("ID5", "занят", "PART1")}, domain.ErrCodeTaken},
		"код занят в пачке":           {batch{item("ID4", "a", "PART1"), item("ID5", "a", "PART1")}, domain.ErrCodeTaken},
		"id занят":                    {batch{item("ID4", "a", "PART1"), item("BAG", "b", "PART1")}, specrt.ErrAlreadyExists},
		"сначала код, потом ссылка":   {batch{item("ID4", "занят", "PART1"), item("ID5", "b", NOWHERE)}, domain.ErrCodeTaken},
		"сначала ссылка, потом код":   {batch{item("ID4", "a", NOWHERE), item("ID5", "занят", "PART1")}, LOST},
		"сначала код, потом негодный": {batch{item("ID4", "занят", "PART1"), item("ID5", "b", "не ключ")}, domain.ErrCodeTaken},
		"ссылки нет":                  {batch{item("ID4", "a", "PART1"), item("ID5", "b", NOWHERE)}, errAny},
	} {
		one, was := save(c.xs, false)
		many, now := save(c.xs, true)
		if one != many || fmt.Sprint(was) != fmt.Sprint(now) {
			t.Errorf("%s: по одной — %v\\n%s\\nпачкой — %v\\n%s", name, was, one, now, many)
		}
		if c.want == errAny && now == nil || c.want != errAny && !errors.Is(now, c.want) {
			t.Errorf("%s: %v, ожидалось %v", name, now, c.want)
		}
	}
	if err := f.Do(ctx, func(st domain.Store) error {
		type creator[T any] interface{ CreateMany(context.Context, []*T) error }
		_, items := st.Items().(creator[domain.Item])
		_, bags := st.Bags().(creator[domain.Bag])
		_, nodes := st.Nodes().(creator[domain.Node])
		if !items || bags || nodes != NODES {
			t.Errorf("пачкой: записи %v, со списками %v, со ссылкой на свой вид %v", items, bags, nodes)
		}
		// вторая запись ссылается на первую из той же пачки
		a, b := domain.SampleNode(domain.BSOpen), domain.SampleNode(domain.BSOpen)
		a.ID, b.ID, b.ParentID = "ID4", "ID5", s("ID4")
		return specrt.CreateAll(ctx, st.Nodes(), []*domain.Node{a, b})
	}); err != nil {
		t.Error(err)
	}
}

var errAny = errors.New("любой отказ")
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
      const surrogate = ['surrogate', 'subquery'].includes(c.name);
      const many = [4, 5, 6].reduce((s, n) => s.replaceAll(`"ID${n}"`, `"${c.ids(n)}"`), MANY).replaceAll('NODES', String(!surrogate)).replaceAll('LOST', surrogate ? 'specrt.ErrNotFound' : 'domain.ErrCodeTaken');
      writeFileSync(join(go, 'pg/many_test.go'), many.replaceAll('PART1', c.ids(1)).replaceAll('PART2', c.ids(2)).replaceAll('"BAG"', `"${c.ids(3)}"`).replaceAll('NOWHERE', `"${c.ids(9)}"`));
      writeFileSync(join(go, 'pg/list_test.go'), TEST.replaceAll('"PART1"', `"${c.ids(1)}"`).replaceAll('"PART2"', `"${c.ids(2)}"`).replaceAll('"BAG"', `"${c.ids(3)}"`).replaceAll('NOWHERE', `"${c.ids(9)}"`));
      const tidy = await run(go, 'go', 'mod', 'tidy');
      assert.equal(tidy.code, 0, tidy.out);
      const r = await run(go, 'go', 'test', '-count=1', '-run', '^Test(ListInsert|CreateMany)$', '-v', './pg');
      assert.equal(r.code, 0, r.out);
      for (const name of ['TestListInsert', 'TestCreateMany']) assert.match(r.out, new RegExp(`--- PASS: ${name}`));
      // отказ пачки: ход исполнения тот же, что у модели, хотя какая запись не принята, база не говорит (1.78.1)
      if (c.name === 'text') { const p = await run(dir, process.execPath, BIN, 'parity', '--postgres', '--trace', '--cases', '0'); assert.equal(p.code, 0, p.out); }
    })));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// node --test: удаление записей (@delete) — правила модели, сценарии, миграция, симулятор против Go и гонка «ссылка × удаление».
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { planSchema } from './evolve.ts';
import { loadIR } from './lib.ts';
import { buildRel } from './rel.ts';
import { project as write } from './support/matrix.ts';

const TOOLS = join(import.meta.dirname, '..'), BIN = join(TOOLS, 'bin/specscript.ts'), root = mkdtempSync(join(tmpdir(), 'specscript-del-'));
if (!process.env.SPEC_KEEP) after(() => rmSync(root, { recursive: true, force: true }));
const run = (cwd: string, cmd: string, args: string[], env: NodeJS.ProcessEnv = {}) => new Promise<{ ok: boolean; out: string }>(done => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env } });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', x => { out += x; });
  p.on('close', code => done({ ok: code === 0, out }));
});
const cli = (dir: string, ...args: string[]) => run(dir, process.execPath, [BIN, ...args]);

const MODEL = `enum Actor { Clerk, System }
enum OS { Active }
enum PS { Active }
@error model OwnerInUse {}
@error model PhoneTaken {}
@event model OwnerDeleted { ownerId: string; name: string; }
@aggregate @hasMany("pets", Pet, "ownerId") @initial(OS.Active) @terminal() @sample(#{ id: "owner_1", name: "Анна", phone: "1" })
model Owner { id: string; @status status: OS; name: string; @unique(PhoneTaken) phone: string; }
@aggregate @initial(PS.Active) @terminal() @sample(#{ id: "pet_1", name: "Рекс", ownerId: "owner_1" })
model Pet { id: string; @status status: PS; name: string; @ref(Owner, "owner") ownerId: string; }
@commands(Owner) interface OwnerCommands {
  @by(Actor.Clerk) @factory(#{}) @branch(#{ set: #{ name: "input.name", phone: "input.phone" }, emits: #[] }) AddOwner(name: string, phone: string): void;
  @by(Actor.Clerk) @from(OS.Active) @delete("soft", OwnerInUse) @emits(OwnerDeleted) DeleteOwner(): void;
}
@commands(Pet) interface PetCommands {
  @by(Actor.Clerk) @factory(#{}) @branch(#{ set: #{ name: "input.name", ownerId: "input.ownerId" }, emits: #[] }) AddPet(name: string, @ref(Owner, "owner") ownerId: string): void;
  @by(Actor.Clerk) @from(PS.Active) @keepStatus @effect("ownerId", "input.ownerId") GivePet(@ref(Owner, "to") ownerId: string): void;
}
@views(Owner) interface OwnerViews { @by(Actor.Clerk) @orderBy("name") Owners(): Owner[]; }
`;
const SCENARIOS = `title: t
sections: { s: { title: Раздел } }
scenarios:
 - { id: s/delete, section: s, title: a, given: { Owner: { id: owner_1, status: Active } }, when: { DeleteOwner: {}, by: Clerk }, then: { deleted: { Owner: owner_1 }, events: [OwnerDeleted] } }
 - { id: s/used, section: s, title: b, given: { Owner: { id: owner_1, status: Active }, Pet: { id: pet_1, status: Active } }, when: { DeleteOwner: {}, by: Clerk }, then: { error: OwnerInUse } }
 - id: s/after
   section: s
   title: c
   given: { Owner: [{ id: owner_1, status: Active }, { id: owner_2, status: Active, phone: "2" }], Pet: { id: pet_1, status: Active, ownerId: owner_2 } }
   steps:
    - { when: { DeleteOwner: {}, on: owner_1, by: Clerk }, then: { deleted: { Owner: owner_1 }, events: [OwnerDeleted] } }
    - { query: { Owners: {}, by: Clerk }, then: { ids: [owner_2] } }
    - { when: { GivePet: { ownerId: owner_1 }, by: Clerk }, then: { error: NotFound } }
    - { when: { AddOwner: { name: Б, phone: "1" }, by: Clerk }, then: { created: { Owner: { phone: "1" } } } }
`;
let n = 0;
const make = (model = MODEL, scenarios = SCENARIOS, storage = 'kind: memory') => {
  const id = `d${n++}`, dir = join(root, id);
  write(dir, { id, model, scenarios, op: '', kind: 'command' } as any, storage);
  return dir;
};
const swap = (from: string, to: string, text = MODEL) => { assert.equal(text.split(from).length, 2, from); return text.replace(from, () => to); };
const HARD = swap('@delete("soft", OwnerInUse)', '@delete("hard", OwnerInUse)');
// владелец создаётся сразу с питомцем и ссылается на него, а питомцы стираются
const BACKLINK = swap('emits: #[] }) AddOwner', 'emits: #[], creates: #{ aggregate: "Pet", status: PS.Active, link: "ownerId", backlink: "mainId", set: #{ name: "input.name" }, emits: #[] } }) AddOwner',
  swap('@unique(PhoneTaken) phone: string; }', '@unique(PhoneTaken) phone: string; @ref(Pet, "main") mainId?: string; }',
    swap('GivePet(@ref(Owner, "to") ownerId: string): void;', 'GivePet(@ref(Owner, "to") ownerId: string): void;\n  @by(Actor.Clerk) @from(PS.Active) @delete("hard", OwnerInUse) DropPet(): void;', swap('@delete("soft", OwnerInUse)', '@keepStatus'))));

test('правила модели: отказ при ссылках назван ровно тогда, когда ссылки есть; остальные запреты — с местом', async () => {
  const cases: [string, string, RegExp][] = [
    ['ссылки есть, отказа нет', swap('@delete("soft", OwnerInUse)', '@delete'), /DeleteOwner: @delete — на Owner ссылаются Pet\.ownerId/],
    ['ссылок нет, отказ назван', swap('@ref(Owner, "owner") ownerId: string; }', 'ownerId: string; }').replace('@hasMany("pets", Pet, "ownerId") ', ''), /на Owner никто не ссылается: отказ OwnerInUse не наступит/],
    ['физически у неудаляемой', swap('@aggregate @hasMany', '@aggregate @noDelete @hasMany', HARD), /DeleteOwner: @delete\("hard"\).*@noDelete/],
    ['два способа', swap('DeleteOwner(): void;', 'DeleteOwner(): void;\n  @by(Actor.Clerk) @from(OS.Active) @delete("hard", OwnerInUse) EraseOwner(): void;'), /EraseOwner: @delete — у Owner есть и мягкое, и физическое удаление/],
    ['ссылаются мягко удаляемые', swap('GivePet(@ref(Owner, "to") ownerId: string): void;', 'GivePet(@ref(Owner, "to") ownerId: string): void;\n  @by(Actor.Clerk) @from(PS.Active) @delete DropPet(): void;', HARD), /DeleteOwner: @delete\("hard"\).*удаляются мягко \(Pet\)/],
    ['создана вместе со стираемой', BACKLINK, /AddOwner: creates\.backlink «mainId».*стираются/],
    ['у создания', swap('@factory(#{}) @branch(#{ set: #{ name: "input.name", phone', '@factory(#{}) @delete("soft", OwnerInUse) @branch(#{ set: #{ name: "input.name", phone'), /AddOwner.*@delete/],
    ['уведомление об удалённой', swap('@event model OwnerDeleted { ownerId: string; name: string; }',
      '@event @notify(#{ to: "owner.phone", text: "\'x\'" }) model OwnerDeleted { @ref(Owner, "owner") ownerId: string; name: string; }'), /уведомление читает Owner, а Owner\.DeleteOwner эту запись удаляет/],
  ];
  await Promise.all(cases.map(async ([name, model, why]) => {
    const r = await cli(make(model), 'check');
    assert.equal(r.ok, false, name);
    assert.match(r.out, why, name);
    assert.doesNotMatch(r.out, /\n\s+at .*\.ts:/, name);
  }));
  const kept = await cli(make(swap('@aggregate @hasMany', '@aggregate @noDelete @hasMany')), 'check');
  assert.ok(kept.ok, kept.out);
});

test('ссылка из вложенной структуры — тоже ссылка', async () => {
  const model = swap('model Pet { id: string;', 'model Pet { id: string; notes: Note[];').replace('enum PS', 'model Note { text: string; @ref(Owner, "by") byId?: string; }\nenum PS').replace('ownerId: "owner_1" })', 'ownerId: "owner_1", notes: #[] })');
  const used = SCENARIOS.replace('Pet: { id: pet_1, status: Active } }, when: { DeleteOwner: {}, by: Clerk }',
    'Pet: { id: pet_1, status: Active, ownerId: owner_2, notes: [{ text: x, byId: owner_1 }] } }, when: { DeleteOwner: {}, on: owner_1, by: Clerk }')
    .replace('title: b, given: { Owner: { id: owner_1, status: Active }', 'title: b, given: { Owner: [{ id: owner_1, status: Active }, { id: owner_2, status: Active, phone: "2" }]');
  const r = await cli(make(model, used), 'check');
  assert.ok(r.ok, r.out);
});

test('then.deleted: названы все удалённые и только они', async () => {
  const cases: [string, RegExp][] = [
    [SCENARIOS.replace('then: { deleted: { Owner: owner_1 }, events: [OwnerDeleted] } }\n - { id: s/used', 'then: { events: [OwnerDeleted] } }\n - { id: s/used'), /s\/delete.*Owner owner_1|s\/delete.*удал/],
    [SCENARIOS.replace('then: { deleted: { Owner: owner_1 }, events: [OwnerDeleted] } }\n - { id: s/used', 'then: { deleted: { Owner: [owner_1, owner_9] }, events: [OwnerDeleted] } }\n - { id: s/used'), /s\/delete.*owner_9/],
    [SCENARIOS.replace('then: { deleted: { Owner: owner_1 }, events: [OwnerDeleted] } }\n - { id: s/used', 'then: { Owner: { status: Active }, deleted: { Owner: owner_1 }, events: [OwnerDeleted] } }\n - { id: s/used'), /s\/delete.*Owner/],
  ];
  await Promise.all(cases.map(async ([scenarios, why]) => {
    const r = await cli(make(MODEL, scenarios), 'check');
    assert.equal(r.ok, false, String(why));
    assert.match(r.out, why);
  }));
});

test('evolve: @delete добавлен — колонка и частичный индекс; убран — только по решению', async () => {
  const pg = 'kind: postgres', plain = swap('@delete("soft", OwnerInUse)', '@keepStatus'), dirs = [make(plain, SCENARIOS, pg), make(MODEL, SCENARIOS, pg), make(HARD, SCENARIOS, pg)];
  const [was, now, hard] = await Promise.all(dirs.map(async dir => {
    const r = await cli(dir, 'ir');
    assert.ok(r.ok, r.out);
    return buildRel(loadIR(join(dir, 'out/model.ir.json')), { project: { name: 't', module: 'specdev/t' }, storage: { kind: 'postgres' } } as any);
  }));
  const add = planSchema(was, now, {});
  assert.deepEqual(add.problems, []);
  const sql = add.sql.join('\n');
  assert.match(sql, /ALTER TABLE owners ADD COLUMN deleted_at timestamptz;/);
  assert.match(sql, /DROP INDEX IF EXISTS (\w+);[\s\S]*CREATE UNIQUE INDEX \1 ON owners \(phone\) WHERE deleted_at IS NULL;/);
  assert.doesNotMatch(sql, /pets/);
  assert.match(planSchema(now, was, {}).problems.join('\n'), /drop: \[Owner\.deleted_at\]/);
  const back = planSchema(now, was, { drop: ['Owner.deleted_at'] });
  assert.match(back.sql.join('\n'), /ALTER TABLE owners DROP COLUMN deleted_at;/);
  assert.deepEqual(planSchema(now, now, {}), { sql: [], problems: [] });
  // физическое: колонки удаления нет, номер создания и начало версии — случайные; с мягкого на него — тем же решением, что и отказ от удаления
  const start = /2305843009213693952 \+ \(\('x' \|\| left\(gen_random_uuid\(\)::text, 8\) \|\| right\(gen_random_uuid\(\)::text, 8\)\)::bit\(64\)::bigint & 4611686018427387903\)/g;
  const plan = (a: typeof was, b: typeof was) => { const r = planSchema(a, b, {}); assert.deepEqual(r.problems, []); return r.sql.join('\n').replace(start, 'RANDOM').split('\n'); };
  const on = ['ALTER TABLE owners ADD COLUMN record_generation bigint NOT NULL DEFAULT RANDOM;', 'ALTER TABLE owners ALTER COLUMN version SET DEFAULT RANDOM;', 'UPDATE owners SET version = DEFAULT;'];
  assert.deepEqual(plan(was, hard), on);
  assert.deepEqual(plan(hard, was), ['ALTER TABLE owners ALTER COLUMN version SET DEFAULT 0;', 'ALTER TABLE owners DROP COLUMN record_generation;']);
  assert.deepEqual(plan(hard, hard), ['']);
  // снимок 1.115: номер выдавала последовательность, версия была его частью — прежние версии больше не подходят
  const seq = structuredClone(hard), seqOwners = seq.tables.find(x => x.name === 'owners')!;
  seqOwners.extras = [...seqOwners.extras!.filter(x => x.kind !== 'column'), { kind: 'sequence', name: 'owners_generation_seq', def: 'generation', create: '-',
    drop: 'ALTER TABLE owners ALTER COLUMN version SET DEFAULT 0;\nDROP SEQUENCE IF EXISTS owners_generation_seq;' }];
  assert.deepEqual(plan(seq, hard), ['ALTER TABLE owners ALTER COLUMN version SET DEFAULT 0;', 'DROP SEQUENCE IF EXISTS owners_generation_seq;', ...on]);
  // таблица названа иначе: номера и версии у строк прежние
  const moved = structuredClone(hard), t = moved.tables.find(x => x.name === 'owners')!;
  t.name = 'holders';
  t.extras!.find(x => x.kind === 'column')!.name = 'holders.record_generation';
  const ren = plan(hard, moved).join('\n');
  assert.match(ren, /ALTER TABLE owners RENAME TO holders;/);
  assert.doesNotMatch(ren, /record_generation|RANDOM|UPDATE/);
  assert.match(planSchema(now, hard, {}).problems.join('\n'), /drop: \[Owner\.deleted_at\]/);
});

test('evolve по двум версиям модели: @delete("hard") сняли и вернули — решений не нужно, номера и версии каждый раз новые', async () => {
  const keep = swap('@delete("soft", OwnerInUse)', '@keepStatus'), dir = make(HARD, SCENARIOS, 'kind: postgres');
  const step = async (name: string, model?: string) => {
    if (model) writeFileSync(join(dir, 'tsp/main.tsp'), readFileSync(join(dir, 'tsp/main.tsp'), 'utf8').replace(model === keep ? HARD : keep, () => model));
    const r = await cli(dir, 'evolve', '--write', name);
    assert.ok(r.ok, r.out);
    const again = await cli(dir, 'evolve');
    assert.match(again.out, /изменений нет/);
    return r.out;
  };
  await step('first');
  assert.match(await step('off', keep), /ALTER TABLE owners DROP COLUMN record_generation;/);
  const on = await step('on', HARD);
  assert.match(on, /ADD COLUMN record_generation bigint NOT NULL DEFAULT .*gen_random_uuid/);
  assert.match(on, /UPDATE owners SET version = DEFAULT;/);
  assert.doesNotMatch(on, /SEQUENCE|pets/);
});

test('таймер стираемых записей: команда — той записи, что была в списке; остальным условие не нужно', async () => {
  for (const mode of ['hard', 'soft']) {
    const model = (swap('interface OwnerCommands {', `interface OwnerCommands {
  @by(Actor.System) @from(OS.Active) @keepStatus @timer(#{ view: "Silent", every: "minute" }) @effect("name", "self.name") Ping(): void;`,
      `${swap('@delete("soft", OwnerInUse)', `@delete("${mode}", OwnerInUse)`)}@views(Pet) interface PetViews { @by(Actor.Clerk) @orderBy("name") Pets(): Pet[]; }`)
      .replace('interface OwnerViews {', 'interface OwnerViews { @by(Actor.System) @orderBy("name") Silent(): Owner[];')), dir = make(model);
    const r = await cli(dir, 'gen');
    assert.ok(r.ok, r.out);
    assert.equal(/svc\.Ping\(ctx, ActorSystem, x\.ID, PingInput\{\}, specrt\.IfGeneration\(x\.RecordGeneration\)\)/.test(readFileSync(join(dir, 'go/domain/zz_timers.go'), 'utf8')), mode === 'hard');
  }
});

// Много пар «отдать питомца хозяину × удалить хозяина» сразу: проходит ровно одна, и живой питомец не ссылается на удалённого
const RACE = `package tests

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"

	"specdev/specscript/specrt"
	"specdev/t/domain"
)

func TestRace(t *testing.T) {
	if os.Getenv("SPEC_PG_URL") == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	h, ctx := newHarness(t), context.Background()
	home := domain.SampleOwner(domain.OSActive)
	home.ID, home.Phone = "owner_1", "home"
	h.st.PutOwner(home)
	linked, removed := 0, 0
	for i := range 60 {
		o := domain.SampleOwner(domain.OSActive)
		o.ID, o.Phone = fmt.Sprintf("owner_%d", 100+i), fmt.Sprint(i)
		h.st.PutOwner(o)
		p := domain.SamplePet(domain.PSActive)
		p.ID = fmt.Sprintf("pet_%d", 100+i)
		h.st.PutPet(p)
		var add, del error
		var wg sync.WaitGroup
		wg.Go(func() { _, add = h.svc.GivePet(ctx, domain.ActorClerk, p.ID, domain.GivePetInput{OwnerID: o.ID}) })
		wg.Go(func() { _, del = h.svc.DeleteOwner(ctx, domain.ActorClerk, o.ID, domain.DeleteOwnerInput{}) })
		wg.Wait()
		switch {
		case add == nil && errors.Is(del, domain.ErrOwnerInUse) && h.st.Owner(o.ID) != nil:
			linked++
		case errors.Is(add, specrt.ErrNotFound) && del == nil && h.st.Owner(o.ID) == nil:
			removed++
		default:
			t.Fatalf("%s: питомец=%v удаление=%v", o.ID, add, del)
		}
	}
	t.Logf("ИТОГ питомец=%d удаление=%d", linked, removed)
}
`;
const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL ? 'нет SPEC_PG_URL' : false;
for (const mode of ['soft', 'hard']) test(`Postgres, @delete("${mode}"): сценарии, симулятор против Go и одновременные «сослаться» и «удалить»`, { skip }, async () => {
  const dir = make(mode === 'hard' ? HARD : MODEL, SCENARIOS, `kind: postgres, schema: del_race_${mode}`), go = join(dir, 'go');
  for (const step of ['check', 'gen']) { const r = await cli(dir, step); assert.ok(r.ok, r.out); }
  assert.equal(/deleted_at timestamptz/.test(readFileSync(join(dir, 'go/pg/zz_schema.sql'), 'utf8')), mode === 'soft');
  writeFileSync(join(go, 'tests/race_test.go'), RACE);
  const tidy = await run(go, 'go', ['mod', 'tidy']);
  assert.ok(tidy.ok, tidy.out);
  for (const via of ['', 'http']) { const r = await run(go, 'go', ['test', '-count=1', '-v', './tests'], { SPEC_VIA: via }); assert.ok(r.ok, r.out); if (!via) assert.match(r.out, /ИТОГ/); }
  // по сети: ход исполнения сервера — как в модели; повтор и вторая правка той же версии — записи уже нет
  for (const extra of [['--trace'], ['--races']]) {
    const e = await cli(dir, 'e2e', '--http', '--strict', '--scenario', 's/delete', ...extra);
    assert.ok(e.ok, e.out);
  }
  const p = await cli(dir, 'parity', '--include-reads', '--postgres', '--cases', '5', '--seed', '1');
  assert.ok(p.ok, p.out);
  assert.match(p.out, /расхождений: 0/);
});

// recordGeneration занято только у стираемых записей: у остальных это обычное поле, и его правки — в журнале
const HISTORY = `package tests

import (
	"context"
	"encoding/json"
	"testing"

	"specdev/t/domain"
)

func TestHistory(t *testing.T) {
	h, ctx := newHarness(t), context.Background()
	h.st.PutPet(domain.SamplePet(domain.PSActive))
	owner := domain.SampleOwner(domain.OSActive)
	owner.ID, owner.Phone = "owner_9", "9"
	h.st.PutOwner(owner)
	for _, v := range []*string{new("первое"), new("второе"), new("второе"), nil} {
		if _, err := h.svc.Mark(ctx, domain.ActorClerk, "pet_1", domain.MarkInput{Text: v}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.svc.DeleteOwner(ctx, domain.ActorClerk, "owner_9", domain.DeleteOwnerInput{}); err != nil {
		t.Fatal(err)
	}
	if _, err := h.svc.AddOwner(ctx, domain.ActorClerk, domain.AddOwnerInput{Name: "А", Phone: "8"}); err != nil {
		t.Fatal(err)
	}
	list, err := h.svc.JournalAfter(ctx, 0, 100)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{\`{"from":null,"to":"первое"}\`, \`{"from":"первое","to":"второе"}\`, "", \`{"from":"второе","to":null}\`, "", ""}
	if len(list) != len(want) {
		t.Fatalf("записей %d: %+v", len(list), list)
	}
	for i, e := range list {
		got := ""
		if c, ok := e.Changes["recordGeneration"]; ok {
			b, _ := json.Marshal(c)
			got = string(b)
		}
		if got != want[i] {
			t.Errorf("%s: %q, нужно %q", e.Command, got, want[i])
		}
	}
}
`;
test('журнал: поле модели recordGeneration видно, номер создания стираемой записи — нет', { skip }, async () => {
  const model = swap('model Pet { id: string;', 'model Pet { id: string; recordGeneration?: string;', HARD)
    .replace('GivePet(@ref(Owner, "to") ownerId: string): void;', 'GivePet(@ref(Owner, "to") ownerId: string): void;\n  @by(Actor.Clerk) @from(PS.Active) @keepStatus @effect("recordGeneration", "input.text") Mark(text?: string): void;');
  const dir = make(model, SCENARIOS, 'kind: postgres, schema: del_history'), go = join(dir, 'go');
  writeFileSync(join(dir, 'profile.yaml'), `${readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/^journal:.*\n/m, '')}\njournal: true\n`);
  const r = await cli(dir, 'gen');
  assert.ok(r.ok, r.out);
  writeFileSync(join(go, 'tests/history_test.go'), HISTORY);
  const tidy = await run(go, 'go', ['mod', 'tidy']);
  assert.ok(tidy.ok, tidy.out);
  for (const env of [{}, { SPEC_PG_URL: '' }] as NodeJS.ProcessEnv[]) { const g = await run(go, 'go', ['test', '-count=1', './tests'], env); assert.ok(g.ok, g.out); }
});

test('evolve: индекс @unique создаётся раньше @uniqueBy — отказ при двух нарушениях тот же, что в модели', async () => {
  const dir = make(MODEL.replace('@aggregate @hasMany', '@aggregate @uniqueBy(#["name"], OwnerInUse, "self.name != \'\'") @hasMany'), SCENARIOS, 'kind: postgres');
  const r = await cli(dir, 'ir');
  assert.ok(r.ok, r.out);
  const rel = buildRel(loadIR(join(dir, 'out/model.ir.json')), { project: { name: 't', module: 'specdev/t' }, storage: { kind: 'postgres' } } as any);
  const made = planSchema({ ...rel, tables: [] }, rel, {}).sql.filter(x => /CREATE UNIQUE INDEX.* ON owners /.test(x)).map(x => /\((\w+)\)/.exec(x)![1]);
  assert.deepEqual(made, ['phone', 'name']);
});

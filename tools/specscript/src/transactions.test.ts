// node --test: возможные конфликты одновременных команд (analyze --transactions, D4 плана 1.63) и их проверка на Postgres.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadIR } from './lib.ts';
import { transactions, transactionsText } from './transactions.ts';

const TOOLS = new URL('..', import.meta.url).pathname, BIN = join(TOOLS, 'bin/specscript.ts'), root = mkdtempSync(join(tmpdir(), 'specscript-tx-'));
if (!process.env.SPEC_KEEP) after(() => rmSync(root, { recursive: true, force: true }));
const sh = (cwd: string, cmd: string, args: string[], env = {}) => { const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } }); return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` }; };

// папку не закрыть, пока в ней есть опубликованное; в закрытой не опубликовать. publish — ветка публикации
function project(name: string, publish: string): string {
  const dir = join(root, name);
  for (const d of ['tsp', 'spec', 'go/impl', 'go/tests', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres, schema: tx_${name} }\napi: { kind: http }\n`);
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk, System }
enum FS { Open, Closed }
enum DS { Draft, Live }
@error model FolderClosed {}
@error model HasLive {}
@aggregate @hasMany("docs", Doc, "folderId") @initial(FS.Open) @terminal(FS.Closed) @sample(#{ id: "f-1", count: 0 })
model Folder { id: string; @status status: FS; count: int64; }
@commands(Folder) interface FolderCommands {
  @by(Actor.Clerk) @from(FS.Open) @guard("docs.all(d, d.status != 'Live')", HasLive) @branch(#{ to: FS.Closed, emits: #[] }) Close(): void;
  @by(Actor.System) @from(FS.Open) @forbidden(FS.Closed, FolderClosed) @branch(#{ set: #{ count: "self.count + 1" }, emits: #[] }) Touch(): void;
}
@aggregate @initial(DS.Draft) @terminal(DS.Live) @sample(#{ id: "d-1", folderId: "f-1" })
model Doc { id: string; @status status: DS; @ref(Folder, "folder") folderId: string; }
@commands(Doc) interface DocCommands { ${publish} Publish(): void; }
`);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), `title: t
sections: { s: { title: Раздел } }
scenarios:
 - { id: s/publish, section: s, title: a, given: { Folder: { status: Open }, Doc: { status: Draft } }, when: { Publish: {}, by: Clerk }, then: { Doc: { status: Live } } }
 - { id: s/closed, section: s, title: b, given: { Folder: { status: Closed }, Doc: { status: Draft } }, when: { Publish: {}, by: Clerk }, then: { error: FolderClosed } }
 - { id: s/live, section: s, title: c, given: { Folder: { status: Open }, Doc: { status: Live } }, when: { Close: {}, by: Clerk }, then: { error: HasLive } }
`);
  writeFileSync(join(dir, 'go/impl/effects.go'), 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{} }\n');
  writeFileSync(join(dir, 'go/go.mod'), `module specdev/t\n\ngo 1.24\n\nrequire specdev/specscript v0.0.0\n\nreplace specdev/specscript => ${join(TOOLS, 'runtime')}\n`);
  return dir;
}
const RISKY = `@by(Actor.Clerk) @from(DS.Draft) @guard("folder.status == 'Open'", FolderClosed) @branch(#{ to: DS.Live, emits: #[] })`;
const HELD = RISKY.replace(' @branch', ' @hold("folder") @branch');
const SAFE = `@by(Actor.Clerk) @from(DS.Draft) @branch(#{ to: DS.Live, emits: #[], invokes: #[#{ command: "folder.Touch" }] })`;

// Чередование задаёт база: таблицы заперты на запись, обе команды доходят до блокировки (вторая — может быть, до той, что держит
// первая), потом замок снимается
// closeFirst — первым до блокировки доходит закрытие
const RACE = (schema: string, closeFirst: boolean) => `package tests

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"specdev/t/domain"
)

func TestRace(t *testing.T) {
	url := os.Getenv("SPEC_PG_URL")
	if url == "" {
		t.Skip("нет SPEC_PG_URL")
	}
	h, ctx := newHarness(t), context.Background()
	f, d := domain.SampleFolder(domain.FSOpen), domain.SampleDoc(domain.DSDraft)
	h.st.PutFolder(f)
	h.st.PutDoc(d)
	c, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close(ctx)
	// ожидающих считает другое соединение: внутри транзакции pg_stat_activity не обновляется
	w, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer w.Close(ctx)
	tx, err := c.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "LOCK TABLE ${schema}.folders, ${schema}.docs IN SHARE MODE"); err != nil {
		t.Fatal(err)
	}
	pub, cls := make(chan error, 1), make(chan error, 1)
	publish := func() { _, err := h.svc.Publish(ctx, domain.ActorClerk, d.ID, domain.PublishInput{}); pub <- err }
	closing := func() { _, err := h.svc.Close(ctx, domain.ActorClerk, f.ID, domain.CloseInput{}); cls <- err }
	go ${closeFirst ? 'closing' : 'publish'}()
	wait := func(n int) {
		for range 500 {
			var got int
			if err := w.QueryRow(ctx, "WITH held AS (SELECT pid FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))) SELECT count(*) FROM pg_stat_activity WHERE pid IN (SELECT pid FROM held) OR pg_blocking_pids(pid) && ARRAY(SELECT pid FROM held)", c.PgConn().PID()).Scan(&got); err != nil {
				t.Fatal(err)
			}
			if got >= n {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		select {
		case err := <-pub:
			t.Fatalf("публикация закончилась раньше: %v", err)
		case err := <-cls:
			t.Fatalf("закрытие закончилось раньше: %v", err)
		default:
			t.Fatalf("команды не дошли до блокировки: %d", n)
		}
	}
	wait(1)
	go ${closeFirst ? 'publish' : 'closing'}()
	wait(2)
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	e1, e2 := <-pub, <-cls
	t.Logf("ИТОГ публикация=%v закрытие=%v документ=%s папка=%s", e1, e2, h.st.Doc(d.ID).Status, h.st.Folder(f.ID).Status)
}
`;

test('решение по устаревшему: анализ называет пару; на Postgres обе команды проходят, а с общей блокировкой — одна', { skip: spawnSync('go', ['version']).status !== 0 && 'нет Go' }, () => {
  const run = (name: string, publish: string, closeFirst = false) => {
    const dir = project(name, publish);
    for (const step of ['check', 'gen']) { const r = sh(dir, process.execPath, [BIN, step]); assert.ok(r.ok, r.out); }
    const x = transactions(loadIR(join(dir, 'out/model.ir.json')));
    if (!process.env.SPEC_PG_URL) return { dir, x };
    writeFileSync(join(dir, 'go/tests/race_test.go'), RACE(`tx_${name}`, closeFirst));
    const tidy = sh(join(dir, 'go'), 'go', ['mod', 'tidy']);
    assert.ok(tidy.ok, tidy.out);
    const go = sh(join(dir, 'go'), 'go', ['test', '-count=1', '-v', '-run', '^TestRace$', './tests']);
    assert.ok(go.ok, go.out);
    return { dir, x, race: /ИТОГ (.*)/.exec(go.out)?.[1] };
  };
  const risky = run('risky', RISKY), safe = run('safe', SAFE), held = run('held', HELD), heldLate = run('held_late', HELD, true);
  assert.deepEqual(risky.x.stale.map(s => [s.commands, s.reads.map(r => [...new Set(r.map(q => `${q.aggregate}.${q.field} ${q.error}`))]), s.common]),
    [[['Doc.Publish', 'Folder.Close'], [['Folder.status FolderClosed'], ['Doc.status HasLive']], []]]);
  for (const y of [safe, held]) assert.deepEqual([y.x.stale, y.x.crossed], [[], []]);
  if (process.env.SPEC_PG_URL) {
    // по очереди так не бывает: одна из двух команд получила бы отказ
    assert.equal(risky.race, 'публикация=<nil> закрытие=<nil> документ=Live папка=Closed');
    for (const y of [safe, held]) assert.equal(y.race, 'публикация=<nil> закрытие=HasLive документ=Live папка=Open');
    assert.equal(heldLate.race, 'публикация=FolderClosed закрытие=<nil> документ=Draft папка=Closed');
  }
  // командная строка: сведения, а не замечания — код 0
  const cli = (...a: string[]) => sh(risky.dir, process.execPath, [BIN, 'analyze', '--transactions', ...a]), d = JSON.parse(cli('--json').out);
  assert.deepEqual([d.ok, d.result.transactions.stale.length, d.diagnostics.filter((x: any) => /одновременн/.test(x.message))], [true, 1, []]);
  assert.match(cli().out, /Doc\.Publish и Folder\.Close\n {2}каждая читает без блокировки то, что меняет другая\n.*\n {2}Folder\.Close читает: .*Doc\.status \(отказ HasLive\)/);
});

test('lab и ветклиника: встречные записи одного вида, повтор команды над разными записями', () => {
  const of = (p: string) => transactions(loadIR(new URL(`../../${p}/out/model.ir.json`, import.meta.url).pathname));
  const lab = of('lab'), vet = of('../examples/vetclinic');
  assert.deepEqual(lab.crossed.map(c => [c.commands, c.locks[0].map(l => l.via)]), [[['Deal.CreateDeal', 'Deal.CreateDeal'], ['a', 'b']]]);
  // по одной связи — только при встречных ссылках; две новые записи друг на друга не ссылаются
  assert.deepEqual(lab.stale.map(s => [s.commands[0], s.mutual]), [['Case.Close', true], ['Period.RenamePeriod', true]]);
  assert.match(transactionsText(lab)[1], /могут решить по устаревшему — 0/);
  // запись на приём держит филиал (@hold): закрыть его в это время нельзя
  assert.deepEqual([vet.stale, vet.crossed], [[], []]);
  assert.match(transactionsText(lab).join('\n'), /Deal\.CreateDeal дважды\n {2}запирает Pool \(a\) → Pool \(b\): вторая может назвать те же записи наоборот/);
});

test('@hold: ошибки модели; разделяемые блокировки друг другу не мешают, повышение до полной — встречная', () => {
  const dir = project('errors', RISKY), file = join(dir, 'tsp/main.tsp'), text = readFileSync(file, 'utf8');
  const ir = (publish: string) => { writeFileSync(file, text.replace(RISKY, publish)); return sh(dir, process.execPath, [BIN, 'ir']); };
  const base = RISKY.replace(/ @branch.*/, ''), to = ' @branch(#{ to: DS.Live, emits: #[] })';
  for (const [hold, why] of [['@hold("file")', /@hold «file» — нет такой связи/], ['@hold("folder", "folder")', /задано дважды/], ['@hold()', /назовите связь/]] as const) {
    const r = ir(`${base} ${hold}${to}`); assert.ok(!r.ok); assert.match(r.out, why);
  }
  let r = ir(`@by(Actor.Clerk) @from(DS.Draft) @hold("folder")${to}`);
  assert.ok(!r.ok); assert.match(r.out, /эту запись не читает/);
  r = ir(HELD.replace('emits: #[]', 'emits: #[], invokes: #[#{ command: "folder.Touch" }]'));
  assert.ok(!r.ok); assert.match(r.out, /уже заперла/);
  writeFileSync(file, text.replace('@from(FS.Open) @guard("docs', '@from(FS.Open) @hold("docs") @guard("docs'));
  r = sh(dir, process.execPath, [BIN, 'ir']);
  assert.ok(!r.ok); assert.match(r.out, /это список/);
  // та же запись под двумя именами: держит, потом меняет — две такие команды ждут друг друга
  writeFileSync(file, text.replace(RISKY, `${HELD.replace('emits: #[]', 'emits: #[], invokes: #[#{ command: "target.Touch" }]')}`).replace('Publish(): void', 'Publish(@ref(Folder, "target") targetId: string): void'));
  r = sh(dir, process.execPath, [BIN, 'ir']);
  assert.ok(r.ok, r.out);
  const x = transactions(loadIR(join(dir, 'out/model.ir.json')));
  assert.deepEqual(x.crossed.map(c => [c.commands, c.aggregates]), [[['Doc.Publish', 'Doc.Publish'], ['Folder', 'Folder']]]);
  assert.match(transactionsText(x).join('\n'), /Folder \(folder, @hold\) → Folder \(target\)/);
});

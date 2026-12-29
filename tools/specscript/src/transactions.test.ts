// node --test: возможные конфликты одновременных команд (analyze --transactions, D4 плана 1.63) и их проверка на Postgres.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { loadIR } from './lib.ts';
import { folderProject, HELD, RISKY, SAFE } from './support/folder-project.ts';
import { transactions, transactionsText } from './transactions.ts';

const TOOLS = new URL('..', import.meta.url).pathname, BIN = join(TOOLS, 'bin/specscript.ts'), root = mkdtempSync(join(tmpdir(), 'specscript-tx-'));
if (!process.env.SPEC_KEEP) after(() => rmSync(root, { recursive: true, force: true }));
const sh = (cwd: string, cmd: string, args: string[], env = {}) => { const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } }); return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` }; };

const project = (name: string, publish: string) => folderProject(root, name, publish);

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
  // склад: остаток читают по партиям, но очередь держит сам препарат — все такие пары запирают общую запись; гонки — go/impl/stock_test.go
  assert.deepEqual(vet.stale.filter(s => !s.common.length).map(s => s.commands), [['Clinic.ReceiveDrug', 'Clinic.ReceiveDrug']]);
  // списание партии держит препарат, выдача идёт от препарата к партии: Postgres обрывает одну, она повторяется
  assert.deepEqual(vet.crossed.map(c => c.commands), [['DrugBatch.WriteOffBatch', 'DrugStock.TakeDrug'], ['DrugBatch.WriteOffBatch', 'Visit.GiveDrug']]);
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

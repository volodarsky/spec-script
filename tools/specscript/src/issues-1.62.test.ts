// Ошибки из GitHub Issues, исправленные в 1.62.0, — на одной маленькой модели: #28, #29, #30, #34, #37.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { compareMetrics, sourceHash, type Metrics } from './quality-metrics.ts';

const TOOLS = resolve(import.meta.dirname, '..');
const MODEL = `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Manager, Clerk }
enum BillStatus { Open, Closed }
@error model DiscountInvalid {}
@error model BillClosed {}
@aggregate @idKey("uuid") @initial(BillStatus.Open) @sample(#{ id: "bill_1", total: 100 })
model Bill { id: string; @status status: BillStatus; total: int64; discount?: int64; note?: string; @ref(Bill, "previous") previousId?: string; }
@commands(Bill) interface BillCommands {
  @by(Actor.Manager) @from(BillStatus.Open) @forbidden(BillStatus.Closed, BillClosed)
  @guard("!has(input.discount) || input.discount > 0", DiscountInvalid)
  @branch(#{ to: BillStatus.Open, set: #{ discount: "input.discount" }, emits: #[] })
  Grant(discount?: int64): void;
  @by(Actor.Manager) @from(BillStatus.Open) @forbidden(BillStatus.Closed, BillClosed)
  @branch(#{ to: BillStatus.Open, set: #{ previousId: "input.previousId", note: "input.note" }, emits: #[] })
  Follow(@ref(Bill, "previous") previousId?: string, note: string): void;
  @by(Actor.Manager) @from(BillStatus.Open) @forbidden(BillStatus.Closed, BillClosed)
  @branch(#{ to: BillStatus.Closed, emits: #[] })
  Close(): void;
}
`;
const SCENARIOS = `sections: { main: { title: Счета } }
scenarios:
  - id: bill/grant
    section: main
    title: Скидка не задана
    given: { Bill: { id: bill_1, status: Open } }
    when: { Grant: {}, by: Manager, on: bill_1 }
    then: { Bill: { status: Open } }
  - id: bill/follow
    section: main
    title: Продолжает прежний счёт
    given: { Bill: [{ id: bill_1, status: Open }, { id: bill_2, status: Closed }] }
    when: { Follow: { previousId: bill_2, note: Нужно ли продолжать? }, by: Manager, on: bill_1 }
    then: { Bill: { id: bill_1, previousId: bill_2 } }
  - id: bill/close
    section: main
    title: Закрыт
    given: { Bill: { id: bill_1, status: Open } }
    when: { Close: {}, by: Manager, on: bill_1 }
    then: { Bill: { status: Closed } }
`;
const PROFILE = 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n';

function project(model = MODEL, scenarios = SCENARIOS) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-issues-'));
  for (const d of ['tsp', 'spec', 'go', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'go/go.mod'), 'module specdev/t\n\ngo 1.27\n');
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  for (const [f, text] of [['tsp/main.tsp', model], ['spec/bill.scenarios.yaml', scenarios], ['profile.yaml', PROFILE]]) writeFileSync(join(dir, f), text);
  const run = (...args: string[]) => { const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args, '--json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SPEC_TOOLS: TOOLS } }); try { return JSON.parse(r.stdout); } catch { throw new Error(r.stdout + r.stderr); } };
  const gen = () => { const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'gen'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SPEC_TOOLS: TOOLS } }); assert.equal(r.status, 0, r.stdout + r.stderr); };
  return { dir, run, gen, [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }) };
}

test('#28: необязательный целый параметр не задан в сценарии — отказы выводятся, поиск границы не падает', () => {
  using p = project();
  p.gen();
  const d = p.run('e2e', '--refusals', '--list');
  assert.equal(d.ok, true, JSON.stringify(d.diagnostics));
  const own = d.result.refusals.filter((r: any) => /DiscountInvalid/.test(JSON.stringify(r)));
  assert.equal(own.length, 1, JSON.stringify(d.result.refusals));
});

test('#30: второй команде нужна запись, которой нет у первой, — пара не выводится, причина названа', () => {
  using p = project();
  p.gen();
  const d = p.run('e2e', '--races', '--list'), ids = d.result.races.map((r: any) => r.id);
  assert.ok(ids.includes('bill/grant~with-Close'), ids.join());
  assert.ok(!ids.includes('bill/grant~with-Follow'), ids.join());
  assert.ok(d.result.skipped.some((s: any) => s.what === 'Bill.Grant и Bill.Follow' && /нужна запись Bill, которой нет/.test(s.reason)), JSON.stringify(d.result.skipped));
  // запись есть у первой: пара выводится
  assert.ok(ids.includes('bill/follow~with-Close'), ids.join());
});

test('#29: fmt берёт в кавычки значение с «?» внутри { }; данные прежние, второй проход ничего не меняет', () => {
  using p = project();
  const f = join(p.dir, 'spec/bill.scenarios.yaml'), text = () => readFileSync(f, 'utf8');
  p.run('fmt', '--write', 'spec/bill.scenarios.yaml');
  assert.match(text(), /note: "Нужно ли продолжать\?"/);
  assert.match(text(), /title: Скидка не задана\n/);
  assert.equal(p.run('fmt', '--check', 'spec/bill.scenarios.yaml').ok, true);
  // вне { } и [ ] кавычки не нужны
  writeFileSync(f, SCENARIOS.replace('title: Закрыт', 'title: Закрыт?'));
  p.run('fmt', '--write', 'spec/bill.scenarios.yaml');
  assert.match(text(), /title: Закрыт\?\n/);
});

test('#34: одно имя команды у двух видов — одна ошибка с обоими местами', () => {
  using p = project(MODEL + `
@aggregate @idKey("uuid") @initial(BillStatus.Open) @sample(#{ id: "item_1", code: 1 })
model Item { id: string; @status status: BillStatus; code: int64; }
@commands(Item) interface ItemCommands {
  @by(Actor.Manager) @from(BillStatus.Open) @branch(#{ to: BillStatus.Open, set: #{ code: "input.code" }, emits: #[] })
  Grant(code: int64): void;
}
`);
  const errors = p.run('check').diagnostics.filter((d: any) => d.severity === 'error');
  assert.equal(errors.length, 1, JSON.stringify(errors));
  assert.match(errors[0].message, /^Item\.Grant: имя уже занято командой Bill\.Grant \(tsp\/main\.tsp:11\)/);
  assert.equal(errors[0].location.line, 26);
});

test('#37: отпечаток исходников не зависит от инструментов; по нему сравниваются измерения разных выпусков', () => {
  using p = project();
  const a = sourceHash(p.dir), metrics = (model: string, source?: string) => ({ model, ...(source && { source }), environment: { go: 'go', platform: 'p', cpu: 'c' }, parts: { domain: { files: 1, lines: model.length, bytes: 1 } }, build: { runs: [1, 1, 1], medianMs: 1 } }) as Metrics;
  assert.equal(sourceHash(p.dir), a);
  assert.deepEqual(compareMetrics(metrics('old', a), metrics('newer', a)), { changes: [{ part: 'domain', metric: 'lines', before: 3, after: 5 }] });
  for (const [f, text] of [['profile.yaml', PROFILE + '# x\n'], ['spec/bill.scenarios.yaml', SCENARIOS + '\n'], ['tsp/main.tsp', MODEL + '\n']]) { writeFileSync(join(p.dir, f), text); assert.notEqual(sourceHash(p.dir), a, f); }
  assert.match((compareMetrics(metrics('old', a), metrics('newer', 'b')) as any).skipped, /модель или профиль другие/);
  assert.match((compareMetrics(metrics('old'), metrics('newer', 'b')) as any).skipped, /нет отпечатка исходников/);
});

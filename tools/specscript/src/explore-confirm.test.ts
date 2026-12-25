// node --test: проверенные черновики мутаций команд и набор из них (explore --mutants, M1 плана 1.49).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { written } from './explore-confirm.ts';

const TOOLS = resolve(import.meta.dirname, '..');

test('значение с @scale — всегда с дробной частью: целое 1 загрузчик прочёл бы как 0,01', () => {
  assert.deepEqual([written({ scale: 2 }, 100), written({ scale: 2 }, 99), written({ scale: 2 }, -5), written({}, 100), written({ scale: 2 }, 'x')], ['1,00', '0,99', '-0,05', 100, 'x']);
});

test('lab: дробный параметр у границы и id, который задаёт код, — черновики подтверждены', async () => {
  const ids = ['cmp:CaseType.CreateCaseType.@guard.DictionaryPeriodInvalid:0', 'cmp:Lot.CreateLot.@guard.norm.TooLight:0'];
  const out = await new Promise<string>(res => { const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'explore', '--mutants', '--only', ids.join(','), '--json'], { cwd: resolve(TOOLS, '../lab') }); let s = ''; p.stdout.setEncoding('utf8').on('data', x => { s += x; }); p.on('close', () => res(s)); });
  const r = JSON.parse(out).result;
  assert.deepEqual(r.findings.map((f: any) => [f.guarantee.id, f.verified, f.problem]), ids.map(id => [id, true, undefined]));
  assert.deepEqual(r.set.flatMap((x: any) => x.kills).sort(), ids);
});

test('сценарий уже различает мутацию, а then её не проверяет: совет — усилить then, и у того сценария, который различает сам', () => {
  const root = mkdtempSync(join(tmpdir(), 'specscript-weak-')), vet = resolve(TOOLS, '../../examples/vetclinic'), dir = join(root, 'p');
  try {
    cpSync(vet, dir, { recursive: true, filter: f => !/\/(web|migrations|domain|tests)$/.test(f) });
    // сумму в событии оплаты сценарии больше не проверяют — только само событие
    const spec = join(dir, 'spec/invoice.scenarios.yaml'), text = readFileSync(spec, 'utf8'), weak = text.replace(/\{ PaymentReceived: \{(?:[^{}]|\{[^}]*\})*\} \}/g, 'PaymentReceived');
    assert.notEqual(weak, text);
    writeFileSync(spec, weak);
    const ids = ['then', 'else'].map(x => `${x}:Invoice.Pay.@eventField.PaymentReceived.amount:0`);
    const run = (...a: string[]) => spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'explore', '--mutants', '--only', ids.join(','), ...a], { cwd: dir, encoding: 'utf8', maxBuffer: 64 << 20 }).stdout;
    const doc = JSON.parse(run('--json')), r = doc.result;
    assert.ok(r, JSON.stringify(doc.diagnostics.slice(0, 3)));
    const by = (id: string) => r.findings.find((f: any) => f.guarantee.id === id);
    for (const id of ids) assert.deepEqual([by(id).weakThen, by(id).changed, by(id).sequence.length, by(id).verified], [true, [], 1, true], id);
    // «всегда внесённое» отличима только там, где внесли больше остатка: такой сценарий уже есть
    assert.match(by(ids[1]).scenario, /^inv\/pay-change/);
    assert.match(by(ids[0]).differ, /events\[\d\]\.data\.amount/);
    assert.match(run(), /исходный сценарий уже различает: усильте then — новый не нужен/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

const OWNERS = `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk }
@error model OtherOwner {}
enum OwnerStatus { Active, Blocked }
@aggregate @initial(OwnerStatus.Active) @sample(#{ id: "owner-1" })
model Owner { id: string; @status status: OwnerStatus; }
enum DocStatus { Open }
@aggregate @initial(DocStatus.Open) @sample(#{ id: "doc-1", ownerId: "owner-1", links: 0 })
model Doc { id: string; @status status: DocStatus; @ref(Owner, "owner") ownerId: string; links: int64; }
@commands(Doc) interface DocCommands {
  @by(Actor.Clerk) @from(DocStatus.Open)
  @guard("self.ownerId == previous.ownerId", OtherOwner)
  @branch(#{ to: DocStatus.Open, set: #{ links: "self.links + 1" }, emits: #[] })
  Attach(@ref(Doc, "previous") previousId: string): void;
  @by(Actor.Clerk) @from(DocStatus.Open)
  @branch(#{ to: DocStatus.Open, set: #{ links: "self.id == input.copyId ? 1 : 2" }, emits: #[] })
  Compare(@ref(Doc, "copy") copyId: string): void;
}
`;
const OWNER_SCENARIOS = `sections: { main: { title: Документы, text: Проба } }
scenarios:
  - id: doc/attach
    section: main
    title: Документ того же владельца
    given: { Owner: { status: Active }, Doc: [{ id: doc-1, status: Open }, { id: doc-2, status: Open }] }
    when: { Attach: { previousId: doc-2 }, by: Clerk, on: doc-1 }
    then: { Doc: { id: doc-1, links: 1 } }
  - id: doc/compare-self
    section: main
    title: Сравнение с самим собой
    given: { Owner: { status: Active }, Doc: { id: doc-1, status: Open } }
    when: { Compare: { copyId: doc-1 }, by: Clerk, on: doc-1 }
    then: { Doc: { id: doc-1, links: 1 } }
`;
test('смена владельца и вторая связанная запись: в сценарии владелец один — поиск добавляет другого, черновик подтверждён', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-owners-'));
  try {
    for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
    symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
    writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n');
    writeFileSync(join(dir, 'tsp/main.tsp'), OWNERS);
    writeFileSync(join(dir, 'spec/doc.scenarios.yaml'), OWNER_SCENARIOS);
    const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'explore', '--mutants', '--json'], { cwd: dir, encoding: 'utf8' }), doc = JSON.parse(r.stdout);
    assert.ok(doc.result, JSON.stringify(doc.diagnostics));
    const of = (id: string) => doc.result.findings.find((f: any) => f.guarantee.id === id);
    // владелец у обоих документов один: другого поиск добавляет сам и меняет ссылку одной записи
    const owner = of('true:Doc.Attach.@guard.OtherOwner');
    assert.deepEqual([owner?.verified, owner?.changed.length, owner?.outcome], [true, 1, ['отказ OtherOwner']], JSON.stringify(doc.result.mutants));
    assert.match(owner.draft, /id: owner-1_2/);
    // документ в сценарии один: параметр-ссылка — на его копию
    const second = doc.result.findings.find((f: any) => f.command === 'Doc.Compare');
    assert.deepEqual([second?.verified, second?.changed.map((c: any) => c.why)], [true, ['другая запись Doc']], JSON.stringify(doc.result.mutants));
    assert.match(second.draft, /copyId: doc-1_2/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

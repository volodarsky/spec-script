// Свидетельства переходов статусной модели (этап 1.27): какой сценарий и шаг подтвердили конкретную ветку
// из конкретного исходного статуса. Модели — маленькие, во временном каталоге; IR — командой ir, прогон — в процессе.
// node --test src/transitions.test.ts

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadIR, type IR } from './lib.ts';
import { reportFor } from './diagnostics.ts';
import { loadScenarioSet, scenarioEvidence } from './check.ts';
import { statusGraph } from './reading/status.ts';
import { transitionIndex, type Witness } from './reading/transitions.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
const dirs: string[] = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

function project(model: string, scenarios: string) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-transitions-'));
  dirs.push(dir);
  for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n\n${model}`);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), `title: t\nsections: { s: { title: Раздел } }\nscenarios:\n${scenarios}`);
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'ir'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return dir;
}
// прогон сценариев в каталоге проекта (профиль читается из текущего каталога)
function evidence(dir: string) {
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    const ir = loadIR('out/model.ir.json');
    const files = loadScenarioSet(reportFor('check', true), [], ir);
    return { ir, files, dir, ...scenarioEvidence(ir, files) };
  } finally { process.chdir(cwd); }
}
const show = (w: Witness[]) => w.map(x => `${x.scenario}${x.step ? '.' + x.step : ''}:${x.role ?? 'вложенный ' + x.initiator}`);

const MODEL = `
enum Actor { Clerk, Boss, System }
enum S { Draft, Open, Done }
enum B { New, Big }
@error model Nope {}
@aggregate @initial(S.Draft) @terminal(S.Done)
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk, Actor.Boss, Actor.System) @from(S.Draft, S.Open)
  @branch(#{ when: "input.fast", to: S.Done })
  @branch(#{ to: S.Done })
  Close(fast: boolean): void;
  @by(Actor.Boss) @from(S.Draft) @guard("input.ok", Nope) @to(S.Done) Finish(ok: boolean): void;
  @by(Actor.Clerk) @from(S.Draft) @to(S.Open) Submit(): void;
  @by(Actor.Clerk) @from(S.Open) @to(S.Open) Reopen(): void;
  @by(Actor.Clerk) @from(S.Open) @keepStatus Touch(): void;
}
@aggregate @initial(B.New) @terminal()
@sample(#{ id: "b-1" })
model Box { id: string; @status status: B; }
@commands(Box)
interface Boxes {
  @by(Actor.Clerk) @factory
  @branch(#{ when: "input.big", to: B.Big })
  @branch(#{ to: B.New })
  Make(big: boolean): void;
  @by(Actor.Clerk) @from(B.New)
  @branch(#{ invokes: #[#{ command: "note.Close", args: #{ fast: "true" } }],
    creates: #[#{ aggregate: "Note", status: S.Draft, id: "'n-new'", when: "input.copy" }] })
  Push(@ref(Note, "note") noteId: string, copy: boolean): void;
}
`;
const SCENARIOS = `
  - id: close/fast
    section: s
    title: быстро из черновика
    given: { Note: { id: n-1, status: Draft } }
    when: { Close: { fast: true }, by: Clerk }
    then: { Note: { status: Done }, events: [] }
  - id: close/slow
    section: s
    title: обычно из открытой
    given: { Note: { id: n-1, status: Open } }
    when: { Close: { fast: false }, by: Boss }
    then: { Note: { status: Done }, events: [] }
  - id: finish
    section: s
    title: другая команда на той же стрелке
    given: { Note: { id: n-1, status: Draft } }
    when: { Finish: { ok: true }, by: Boss }
    then: { Note: { status: Done }, events: [] }
  - id: reopen
    section: s
    title: явный переход в тот же статус
    given: { Note: { id: n-1, status: Open } }
    when: { Reopen: {}, by: Clerk }
    then: { Note: { status: Open }, events: [] }
  - id: touch
    section: s
    title: без смены статуса
    given: { Note: { id: n-1, status: Open } }
    when: { Touch: {}, by: Clerk }
    then: { Note: { status: Open }, events: [] }
  - id: close/wrong
    section: s
    title: ожидание не совпало — не свидетельство
    given: { Note: { id: n-1, status: Open } }
    when: { Close: { fast: true }, by: Clerk }
    then: { Note: { status: Open }, events: [] }
  - id: flow/refused-then-close
    section: s
    title: отказ, затем закрытие
    given: { Note: { id: n-1, status: Draft } }
    steps:
      - when: { Finish: { ok: false }, by: Boss }
        then: { error: Nope }
      - when: { Close: { fast: false }, by: Clerk }
        then: { Note: { status: Done }, events: [] }
  - id: flow/broken
    section: s
    title: последнее ожидание не совпало — шагов нет
    given: { Note: { id: n-1, status: Open } }
    steps:
      - when: { Reopen: {}, by: Clerk }
        then: { Note: { status: Open }, events: [] }
      - when: { Close: { fast: true }, by: Boss }
        then: { Note: { status: Open }, events: [] }
  - id: make/big
    section: s
    title: фабрика, первая ветка
    given: {}
    when: { Make: { big: true }, by: Clerk }
    then: { created: { Box: { status: Big } }, events: [] }
  - id: push/plain
    section: s
    title: вложенный вызов без создания
    given: { Box: { id: b-1, status: New }, Note: { id: n-1, status: Open } }
    when: { Push: { noteId: n-1, copy: false }, by: Clerk }
    then: { Note: { id: n-1, status: Done }, events: [] }
  - id: push/copy
    section: s
    title: вложенный вызов и создание
    given: { Box: { id: b-1, status: New }, Note: { id: n-1, status: Draft } }
    when: { Push: { noteId: n-1, copy: true }, by: Clerk }
    then: { Note: { id: n-1, status: Done }, created: { Note: { id: n-new, status: Draft } }, events: [] }
  - id: push/taken
    section: s
    title: создание отменено — откат вложенного вызова
    given: { Box: { id: b-1, status: New }, Note: [{ id: n-1, status: Draft }, { id: n-new, status: Draft }] }
    when: { Push: { noteId: n-1, copy: true }, by: Clerk }
    then: { error: AlreadyExists }
`;

let shared: ReturnType<typeof evidence> | undefined;
const run = () => (shared ??= evidence(project(MODEL, SCENARIOS)));

test('переход: одна комбинация исходного статуса и ветки, роли не перетекают, разные команды на одной стрелке', () => {
  const { ir, facts, files } = run();
  const g = statusGraph(ir as IR, 'Note'), ix = transitionIndex(facts, files);
  const at = (command: string, from: string, branch: number) => {
    const e = g.edges.find(x => x.command === command && x.from === from && x.branch === branch);
    assert.ok(e, `${command} ${from} #${branch}`);
    return show(ix.edge('Note', e!));
  };
  // ветки Close из двух статусов в один и тот же Done: каждая подтверждена своим примером
  assert.deepEqual(at('Close', 'Draft', 0), ['close/fast:Clerk', 'push/copy:вложенный Clerk']);
  assert.deepEqual(at('Close', 'Draft', 1), ['flow/refused-then-close.2:Clerk']);
  assert.deepEqual(at('Close', 'Open', 0), ['push/plain:вложенный Clerk']);
  assert.deepEqual(at('Close', 'Open', 1), ['close/slow:Boss']);
  // другая команда на стрелке Draft → Done; отказ первого шага её не подтверждает
  assert.deepEqual(at('Finish', 'Draft', 0), ['finish:Boss']);
  // явный самопереход — ребро; ожидание, не совпавшее в конце, снимает и прошлые шаги сценария
  assert.deepEqual(at('Reopen', 'Open', 0), ['reopen:Clerk']);
  // @keepStatus — не ребро
  assert.ok(!g.edges.some(e => e.command === 'Touch'));
  assert.ok(g.keep.includes('Touch'));
  assert.ok(!facts.some(f => f.scenario === 'close/wrong' || f.scenario === 'flow/broken' || f.scenario === 'push/taken'));
  // Touch исполнен, но рёбер у него нет
  assert.ok(facts.some(f => f.scenario === 'touch' && f.command === 'Touch'));
});

test('создание: фабрика по ветке, creates — только исполненное, given не подтверждает', () => {
  const { ir, facts, files } = run();
  const ix = transitionIndex(facts, files);
  const box = statusGraph(ir as IR, 'Box'), note = statusGraph(ir as IR, 'Note');
  assert.deepEqual(box.creation.map(c => [c.command, c.branch, c.to, show(ix.creation('Box', c))]),
    [['Make', 0, 'Big', ['make/big:Clerk']], ['Make', 1, 'New', []]]);
  assert.deepEqual(note.creation.map(c => [c.aggregate, c.command, c.branch, c.to, show(ix.creation('Note', c))]),
    [['Box', 'Push', 0, 'Draft', ['push/copy:Clerk']]]);
});

test('сценарии не утекают в следующий прогон, проверки покрываются как прежде', () => {
  const a = run(), b = evidence(a.dir);
  assert.deepEqual(b.facts, a.facts);
  const finish = a.checks.find(c => c.id === 'Note.Finish.@guard#0')!;
  assert.deepEqual([finish.passed, finish.refused], [['finish'], ['flow/refused-then-close']]);
});

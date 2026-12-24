// Свидетельства переходов статусной модели (этап 1.27): какой сценарий и шаг подтвердили конкретную ветку
// из конкретного исходного статуса. Модели — маленькие, во временном каталоге; IR — командой ir, прогон — в процессе.
// node --test src/transitions.test.ts

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadIR, type IR } from './lib.ts';
import { reportFor } from './diagnostics.ts';
import { loadScenarioSet, scenarioEvidence } from './check.ts';
import { statusGraph } from './reading/status.ts';
import { transitionIndex, type Witness } from './reading/transitions.ts';
import { statusHtml } from './reading/model-views.ts';
import { buildBook, readSpecFiles } from './reading/book.ts';
import { executionOf } from './reading/execution.ts';
import { rowsOf, type Matrix, type Observed } from './matrix.ts';
import { planE2E, type Source, type Status } from './e2e-plan.ts';
import { analyzeModel } from './analyze-model.ts';
import { reachability } from './reading/reachability.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = (p: string) => join(TOOLS, '../..', p);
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

test('книга: у ветки — свои примеры и роли, у стрелки — доля подтверждённых веток', () => {
  const { ir, facts, files, dir } = run();
  const ix = transitionIndex(facts, files);
  const book = buildBook(ir as IR, readSpecFiles(dir, ir as IR), undefined);
  const html = statusHtml(ir as IR, 'Note', book.pages.flatMap(p => p.steps ?? [p]), ix);
  const lane = (n: number) => html.split(`id="fsm-Note-edge-${n}"`)[1].split('</figure>')[0].split('<div class="witness">')[1].split('</div>')[0];
  const g = statusGraph(ir as IR, 'Note');
  const idx = (command: string, from: string, branch: number) => g.edges.findIndex(x => x.command === command && x.from === from && x.branch === branch);
  const slow = lane(idx('Close', 'Draft', 1));
  assert.match(slow, /href="scenarios.html#sc-flow-refused-then-close\.2"/);
  assert.doesNotMatch(slow, /sc-close-fast/);
  assert.match(lane(idx('Close', 'Open', 0)), /вложенный вызов/);
  // стрелка Draft → Done: Close#0, Close#1, Finish#0 — все три подтверждены; Open → Done — обе
  const arrow = /<a href="#fsm-Note-edge-\d+" data-branches="([^"]+)"[^>]*>(?:(?!<\/a>).)*<\/a>/g;
  const covered = [...html.matchAll(arrow)].map(m => [m[1].split(' ').length, /подтверждено (\d+) из (\d+)/.exec(m[0])?.slice(1).join('/')]);
  assert.ok(covered.some(([n, c]) => n === 3 && c === '3/3'), JSON.stringify(covered));
  // без данных о сценариях (старый снимок) — ни доли, ни «нет примера»
  const plain = statusHtml(ir as IR, 'Note', []);
  assert.doesNotMatch(plain, /подтверждено|Нет подтверждённого примера/);
});

// как в e2e-affected.test.ts: emit-go-tests.ts при загрузке читает проект из текущего каталога
const stepScenarios = ({ steps, given, rules, id, title, section }: any) => steps.map((s: any) => ({ id, title, section, given, rules, ...s }));
test('исполнение: ветка — по адресу, отказ стрелку не отмечает, попытки без перехода — отдельно', () => {
  const { ir, files, facts } = run(), id = (command: string, from: string, branch: number) => edges.findIndex(x => x.command === command && x.from === from && x.branch === branch);
  const edges = statusGraph(ir as IR, 'Note').edges, catalog = planE2E(ir as IR, files, stepScenarios);
  const { rows } = rowsOf(ir as IR, catalog, files);
  const step = (scenario: string, n = 1) => rows.find(r => r.id === scenario)!.steps[n - 1];
  assert.deepEqual([step('close/fast').branches, step('reopen').branches], [['edge|Note|Close|Draft|0|Done'], ['edge|Note|Reopen|Open|0|Open']]);
  assert.deepEqual([step('flow/refused-then-close').branches, step('flow/refused-then-close').refusal], [undefined, { command: 'Note.Finish', stage: 'guard', from: 'Draft', check: 'Note.Finish.@guard#0' }]);
  assert.equal(step('push/taken').refusal!.stage, 'data');
  const one = (scenario: string, step: number, status: Status, source: Source = 'database'): Observed => ({ run: 'r', scenario, step, operation: '', transport: 'network', status, effects: { [source]: status === 'failed' ? 'failed' : 'passed' } });
  const page = (...observations: Observed[]) => {
    const m = { layers: [{ layer: 'model', name: 'симулятор' }, { layer: 'http', name: 'сеть' }], runs: [{ id: 'r', layer: 'http' }], observations, scenarios: rows.map(r => ({ ...r, layers: {} })) } as unknown as Matrix;
    const html = statusHtml(ir as IR, 'Note', [], transitionIndex(facts, files), undefined, executionOf(m, new Map(), '../e2e.html'));
    return { html, lane: (n: number) => html.split(`id="fsm-Note-edge-${n}"`)[1].split('</figure>')[0].split('<div class="proof"')[1], attempts: html.split('Без смены статуса и отказы')[1] };
  };
  // отказ Finish и одна из двух веток Close между теми же статусами
  const a = page(one('flow/refused-then-close', 1, 'passed'), one('close/fast', 1, 'passed'));
  assert.match(a.lane(id('Close', 'Draft', 0)), /data-done="http"/);
  assert.match(a.lane(id('Close', 'Draft', 1)), /data-done="" .*нет данных/);
  assert.match(a.lane(id('Finish', 'Draft', 0)), /data-done="" .*нет данных/);
  assert.match(a.html, /class="run-some"[^>]*исполнено 1 из 3/);
  assert.match(a.attempts, /отказ подтверждён: 1/);
  assert.match(a.attempts, /Note\.Finish\.@guard/);
  // тот же статус: явный @to — стрелка, @keepStatus — попытка без перехода
  const b = page(one('reopen', 1, 'passed'), one('touch', 1, 'passed'));
  assert.match(b.lane(id('Reopen', 'Open', 0)), /data-done="http"/);
  assert.match(b.attempts, /выполнено, статус прежний/);
  // расхождение видно; один код ответа переход не доказывает; прежний отчёт — без отметок
  assert.match(page(one('finish', 1, 'failed')).html, /class="run-bad"[^>]*не прошло · исполнено 0 из 3/);
  assert.match(page(one('finish', 1, 'passed', 'response')).lane(id('Finish', 'Draft', 0)), /data-done=""/);
});

test('inv/pay-flow: шаги 1 и 3 — у своих переходов, отказ шага 2 — только у проверки, чтение шага 4 — не команда', () => {
  const dir = ROOT('examples/vetclinic');
  const ev = evidence(dir);
  const ix = transitionIndex(ev.facts, ev.files);
  const g = statusGraph(ev.ir as IR, 'Invoice');
  const pay = (from: string, to: string) => g.edges.filter(e => e.command === 'Pay' && e.from === from && e.to === to)
    .flatMap(e => ix.edge('Invoice', e)).filter(w => w.scenario === 'inv/pay-flow').map(w => `${w.step}:${w.role}`);
  assert.deepEqual(pay('Issued', 'PartiallyPaid'), ['1:Receptionist']);
  assert.deepEqual(pay('PartiallyPaid', 'Paid'), ['3:Receptionist']);
  assert.deepEqual(pay('Issued', 'Paid'), []);
  assert.deepEqual(pay('PartiallyPaid', 'PartiallyPaid'), []);
  assert.ok(!ev.facts.some(f => f.scenario === 'inv/pay-flow' && (f.step === 2 || f.step === 4)));
  const guard = ev.checks.find(c => c.id === 'Invoice.Pay.@guard#3')!;
  assert.ok(guard.passed.includes('inv/pay-flow') && guard.refused.includes('inv/pay-flow'));
  // HTML книги: карточка перехода Issued → Paid не ссылается на шаги оплаты по частям
  const html = readFileSync(join(dir, 'out/html/model.html'), 'utf8');
  const card = (from: string, to: string, branch: number) => {
    const i = g.edges.findIndex(e => e.command === 'Pay' && e.from === from && e.to === to && e.branch === branch);
    return html.split(`id="fsm-Invoice-edge-${i}"`)[1].split('</figure>')[0].split('<div class="witness">')[1].split('</div>')[0];
  };
  assert.doesNotMatch(card('Issued', 'Paid', 0), /sc-inv-pay-flow/);
  assert.match(card('Issued', 'PartiallyPaid', 1), /href="scenarios.html#sc-inv-pay-flow\.1"/);
  assert.match(card('PartiallyPaid', 'Paid', 0), /href="scenarios.html#sc-inv-pay-flow\.3"/);
  assert.doesNotMatch(card('PartiallyPaid', 'Paid', 0), /sc-inv-pay-flow\.1"/);
  // model.md: те же факты — строка ветки и список под таблицей
  const md = readFileSync(join(dir, 'out/model.md'), 'utf8');
  const item = (from: string, to: string, branch: number) => {
    const i = g.edges.findIndex(e => e.command === 'Pay' && e.from === from && e.to === to && e.branch === branch);
    return md.split(`<a id="transition-invoice-${i}"></a>`)[1].split('\n')[0];
  };
  assert.doesNotMatch(item('Issued', 'Paid', 0), /sc-inv-pay-flow/);
  assert.match(item('Issued', 'PartiallyPaid', 1), /\[шаг 1\]\(scenarios\.md#sc-inv-pay-flow\.1\) — администратор регистратуры/);
  assert.match(item('PartiallyPaid', 'Paid', 0), /\[шаг 3\]\(scenarios\.md#sc-inv-pay-flow\.3\)/);
  assert.doesNotMatch(item('PartiallyPaid', 'Paid', 0), /pay-flow\.1/);
});

const REACH = `
enum Actor { Clerk, System }
enum F { Start, Mid, Hidden, Stuck, Loop1, Loop2, End }
enum D { New, Done }
@error model Nope {}
@aggregate @initial(F.Start) @terminal(F.End)
@sample(#{ id: "j-1", n: 0, tag: "a" })
model Job { id: string; @status status: F; n: int64; tag: string; }
@commands(Job)
interface Jobs {
  @by(Actor.Clerk) @from(F.Start)
  @branch(#{ when: "self.n >= 0", to: F.Mid })
  @branch(#{ when: "self.n > 5", to: F.Hidden })
  @branch(#{ to: F.Stuck })
  Go(): void;
  @by(Actor.Clerk) @from(F.Mid) @to(F.Start) Undo(): void;
  @by(Actor.Clerk) @from(F.Mid) @guard("self.tag.matches('^a')", Nope) @to(F.End) Finish(): void;
  @by(Actor.Clerk) @from(F.Mid) @to(F.Loop1) Spin(): void;
  @by(Actor.Clerk) @from(F.Loop1) @to(F.Loop2) Turn(): void;
  @by(Actor.Clerk) @from(F.Loop2) @to(F.Loop1) Back(): void;
  @by(Actor.Clerk) @from(F.Hidden) @to(F.End) Leave(): void;
}
@aggregate @initial(D.New) @terminal(D.Done)
@sample(#{ id: "d-1" })
model Doc { id: string; @status status: D; }
@commands(Doc)
interface Docs {
  @by(Actor.Clerk) @factory @to(D.New) Make(): void;
  @by(Actor.Clerk) @from(D.New)
  @branch(#{ creates: #[#{ aggregate: "Job", status: F.Start }] })
  Spawn(): void;
}
`;

test('достижимость: нет пути, тупик, конечный, цикл с выходом и без, неизвестное условие, создание другим агрегатом, пример из given', () => {
  const dir = project(REACH, `
  - id: leave/hidden
    section: s
    title: из статуса без пути от создания
    given: { Job: { id: j-1, status: Hidden, n: 9, tag: a } }
    when: { Leave: {}, by: Clerk }
    then: { Job: { status: End }, events: [] }
`);
  const ev = evidence(dir), a = analyzeModel(ev.ir as IR);
  // CLI: те же коды по порядку (JSON и тексты сверены с прежним analyze.ts на этой модели)
  assert.deepEqual(a.events.filter(e => e.kind === 'finding').map(e => e.kind === 'finding' && `${e.finding.code}:${e.finding.aggregate}`),
    ['shadowed:Job', 'unreachable:Job', 'dead-end:Job', 'closed-cycle:Job', 'closed-cycle:Doc', 'unreachable:Doc']);
  const job = reachability(ev.ir as IR, a, 'Job');
  assert.deepEqual(job.roots, ['Start']);
  assert.deepEqual(job.creators, ['Doc.Spawn']);
  assert.deepEqual(job.unreachable, ['Hidden']);
  assert.deepEqual(job.deadEnds, [{ state: 'Stuck', path: ['Job.Start', 'Job.Stuck'] }]);
  // цикл Start ↔ Mid с выходом в End — не замкнутая группа; Loop1 ↔ Loop2 — замкнутая; End — конечный
  assert.deepEqual(job.closed.map(c => c.group), [['Loop1', 'Loop2']]);
  assert.deepEqual(job.excluded, [{ command: 'Go', branch: 1, kind: 'shadowed', blockers: [0] }]);
  assert.deepEqual(job.limited.map(l => [l.command, l.partial]), [['Job.Finish', true]]);
  // создание другого агрегата не даёт выхода из статуса источника: Doc.New — замкнутая группа, Done недостижим
  const doc = reachability(ev.ir as IR, a, 'Doc');
  assert.deepEqual([doc.unreachable, doc.closed.map(c => c.group)], [['Done'], [['New']]]);
  // пример из given в статусе без пути: свидетельство перехода есть, вывод анализа остаётся
  const g = statusGraph(ev.ir as IR, 'Job'), ix = transitionIndex(ev.facts, ev.files);
  assert.deepEqual(show(ix.edge('Job', g.edges.find(e => e.command === 'Leave')!)), ['leave/hidden:Clerk']);
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'render'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const md = readFileSync(join(dir, 'out/model.md'), 'utf8');
  const sec = md.split('<a id="job-reach"></a>')[1].split('<a id="job-matrix">')[0];
  assert.match(sec, /«Hidden» — нет пути от точек анализа; достижимы: «Start», «Mid», «Stuck», «Loop1», «Loop2», «End»\. Переходы из этого статуса всё же проверены сценариями с записью в given \(\[из статуса без пути от создания\]\(scenarios\.md#sc-leave-hidden\)\): это подтверждает сами переходы, но не путь от создания\./);
  assert.match(sec, /«Stuck» — тупик: статус не конечный, переходов из него нет; путь: «Start» → «Stuck»\./);
  assert.match(sec, /Замкнутая группа «Loop1», «Loop2» — из неё нет выхода в конечный статус/);
  assert.match(sec, /\[Go\]\(#go\), ветка 2: ветка всегда перекрыта веткой 1 — в графе анализа её нет\./);
  assert.match(sec, /разобраны не полностью у \[Finish\]\(#finish\)/);
  assert.match(sec, /\[Doc: Spawn\]\(#spawn\) \(создаёт другой агрегат/);
  assert.doesNotMatch(sec, /«End» — |«Mid» — /);
  // ветка, исключённая анализом, в строке перехода: «нет примера» и вывод анализа — рядом, не вместо
  assert.match(md, /\| Start \| \[Go\]\(#go\) \(ветка 2\) \|[^\n]*\| нет подтверждённого примера; анализ: ветка всегда перекрыта веткой 1 \|/);
  const html = statusHtml(ev.ir as IR, 'Job', [], ix, job);
  const lane = html.split(`id="fsm-Job-edge-${g.edges.findIndex(e => e.command === 'Go' && e.branch === 1)}"`)[1].split('</figure>')[0];
  assert.match(lane, /Анализ: ветка всегда перекрыта веткой 1/);
  assert.match(lane, /Нет подтверждённого примера/);
});

test('место отказа: нет записи, чью команду надо вызвать, — после правил, а не раньше них', async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(new URL('../../lab/', import.meta.url).pathname);   // сценарии и профиль — из текущего каталога
  const { loadScenarioSet, scenarioEvidence } = await import('./check.ts'), { reportFor } = await import('./diagnostics.ts'), { loadIR } = await import('./lib.ts');
  const ir = loadIR('out/model.ir.json'), { acts } = scenarioEvidence(ir, loadScenarioSet(reportFor('check', true), ['spec/case.scenarios.yaml'], ir));
  const stage = (id: string) => acts.find(a => a.scenario === id && a.error)?.stage;
  assert.deepEqual(['unit/create-no-case', 'unit/create-empty-case', 'unit/create-closed-case'].map(stage), ['late', 'early', 'nested']);
});

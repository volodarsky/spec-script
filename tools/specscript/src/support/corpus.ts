// Корпус матрицы поддержки (D1 плана 1.63): по маленькой модели на конструкцию языка. У каждой названо, что она делает, — и каждый
// инструмент обязан это увидеть (matrix.ts). Новая конструкция — новый случай здесь: в skip — инструменты, где ей нечего показывать.
export type Tool = 'plan' | 'check' | 'go' | 'postgres' | 'coverage' | 'impact' | 'diff' | 'routes' | 'book';
export type Case = {
  id: string; construct: string; op: string; kind: 'command' | 'view'; model: string; scenarios: string; impl?: string;
  steps: string[];                                  // виды операций плана исполнения, без которых конструкции нет (exec-plan.ts)
  events: Record<string, string[]>;                 // событие → команды, которые пишут его сами
  writes: string[];                                 // поля, которые op меняет сама
  calls?: string[];                                 // вызванные команды: их эффекты — у них, но сами они названы
  reads?: string;                                   // поле, от которого зависит op (impact Агрегат.поле)
  book: RegExp[];                                   // что сказано об op в out/model.md
  edit: { from: string; to: string; seen: RegExp }; // правка именно этой конструкции и что о ней говорит diff
  skip?: Partial<Record<Tool, string>>;
};

const HEAD = `enum Actor { Clerk, System }
enum CS { Open, Closed }
enum TS { New, Done }
@error model NotOpen {}
@error model NotYours {}
@error model EmptyNote {}
@event model TaskAdded { taskId: string; caseId: string; note: string; }
@event model CaseNoted { caseId: string; }
`;
const TASK = `@aggregate @initial(TS.New) @terminal(TS.Done) @sample(#{ id: "task_1", caseId: "case_1", note: "позвонить" })
model Task { id: string; @status status: TS; @ref(Case, "kase") caseId: string; note: string; }
@commands(Task) interface TaskCommands { @by(Actor.Clerk) @from(TS.New) @to(TS.Done) Finish(): void; }
`;
const CASE = (commands: string, fields = '') => `@aggregate @initial(CS.Open) @terminal(CS.Closed) @sample(#{ id: "case_1", ownerId: "u-1", total: 0 })
model Case { id: string; @status status: CS; ownerId: string; total: int64; ${fields}}
@commands(Case) interface CaseCommands {
  @by(Actor.Clerk) @from(CS.Open) @to(CS.Closed) Close(): void;
${commands}}
`;
const SCEN = (rows: string[]) => `title: t\nsections: { s: { title: Раздел } }\nscenarios:\n${rows.map(r => ` - { section: s, ${r} }\n`).join('')}`;
const close = 'id: case/close, title: закрыть, given: { Case: { status: Open } }, when: { Close: {}, by: Clerk }, then: { Case: { status: Closed } }';
const finish = 'id: task/finish, title: выполнить, given: { Case: { status: Open }, Task: { status: New } }, when: { Finish: {}, by: Clerk }, then: { Task: { status: Done } }';

export const CORPUS: Case[] = [
  { id: 'creates', construct: '`creates`', op: 'Case.AddTask', kind: 'command', steps: ['create', 'publish'],
    model: HEAD.replace('@event model CaseNoted { caseId: string; }\n', '') + CASE(`  @by(Actor.Clerk) @from(CS.Open) @forbidden(CS.Closed, NotOpen)
  @branch(#{ set: #{ total: "self.total + 1" }, creates: #{ aggregate: "Task", status: TS.New, link: "caseId", set: #{ note: "input.note" }, emits: #["TaskAdded"] }, emits: #[] })
  AddTask(@nonEmpty(EmptyNote) note: string): void;
`) + TASK,
    scenarios: SCEN([close, finish,
      'id: add/ok, title: добавить, given: { Case: { status: Open } }, when: { AddTask: { note: да }, by: Clerk }, then: { Case: { status: Open, total: 1 }, created: { Task: { status: New, caseId: case_1, note: да } }, events: [{ TaskAdded: { caseId: case_1, note: да } }] }',
      'id: add/closed, title: закрытая, given: { Case: { status: Closed } }, when: { AddTask: { note: да }, by: Clerk }, then: { error: NotOpen }',
      'id: add/empty, title: пустая, given: { Case: { status: Open } }, when: { AddTask: { note: "" }, by: Clerk }, then: { error: EmptyNote }']),
    events: { TaskAdded: ['Case.AddTask'] }, writes: ['Case.total', 'Task.caseId', 'Task.note', 'Task.status'], book: [/создаёт:? .*в статусе «New»/, /TaskAdded.*о созданном/],
    edit: { from: 'emits: #["TaskAdded"] }', to: 'emits: #[] }', seen: /TaskAdded/ } },

  { id: 'creates-each', construct: '`createsEach`', op: 'Case.PlanTasks', kind: 'command', steps: ['create', 'publish'],
    model: HEAD.replace('@event model CaseNoted { caseId: string; }\n', '') + 'model Row { note: string; skip: boolean; }\n' + CASE(`  @by(Actor.Clerk) @from(CS.Open) @forbidden(CS.Closed, NotOpen)
  @branch(#{ emits: #[], createsEach: #{ items: "input.rows", when: "!item.skip", aggregate: "Task", status: TS.New, link: "caseId", set: #{ note: "item.note" }, emits: #["TaskAdded"] } })
  PlanTasks(rows: Row[]): void;
`) + TASK,
    scenarios: SCEN([close, finish,
      'id: plan/none, title: пустой список, given: { Case: { status: Open } }, when: { PlanTasks: { rows: [] }, by: Clerk }, then: { Case: { status: Open }, events: [] }',
      'id: plan/one, title: одна из двух, given: { Case: { status: Open } }, when: { PlanTasks: { rows: [{ note: а, skip: true }, { note: б, skip: false }] }, by: Clerk }, then: { created: { Task: { note: б } }, events: [{ TaskAdded: { note: б } }] }',
      'id: plan/two, title: две, given: { Case: { status: Open } }, when: { PlanTasks: { rows: [{ note: а, skip: false }, { note: б, skip: false }] }, by: Clerk }, then: { created: { Task: [{ note: а }, { note: б }] }, events: [TaskAdded, TaskAdded] }',
      'id: plan/closed, title: закрытая, given: { Case: { status: Closed } }, when: { PlanTasks: { rows: [] }, by: Clerk }, then: { error: NotOpen }']),
    events: { TaskAdded: ['Case.PlanTasks'] }, writes: ['Task.caseId', 'Task.note', 'Task.status'], book: [/для каждого из \*rows\*.*создаёт/, /TaskAdded.*о созданном/],
    edit: { from: 'when: "!item.skip"', to: 'when: "item.skip"', seen: /PlanTasks/ } },

  { id: 'invokes', construct: 'вложенный вызов (`invokes`)', op: 'Task.Report', kind: 'command', steps: ['invoke'],
    model: HEAD.replace('@event model TaskAdded { taskId: string; caseId: string; note: string; }\n', '').replace('@error model EmptyNote {}\n', '') + CASE(`  @by(Actor.System) @from(CS.Open) @forbidden(CS.Closed, NotOpen) @branch(#{ set: #{ total: "self.total + input.n" }, emits: #["CaseNoted"] })
  Note(n: int64): void;
`) + TASK.replace('Finish(): void; }', `Finish(): void;
  @by(Actor.Clerk) @from(TS.New) @branch(#{ to: TS.Done, emits: #[], invokes: #[#{ command: "kase.Note", args: #{ n: "input.n" } }] }) Report(n: int64): void; }`),
    scenarios: SCEN([close, finish,
      'id: note/ok, title: заметка, given: { Case: { status: Open } }, when: { Note: { n: 1 }, by: System }, then: { Case: { total: 1 }, events: [CaseNoted] }',
      'id: note/closed, title: заметка закрытой, given: { Case: { status: Closed } }, when: { Note: { n: 1 }, by: System }, then: { error: NotOpen }',
      'id: report/ok, title: отчёт, given: { Case: { status: Open }, Task: { status: New } }, when: { Report: { n: 2 }, by: Clerk }, then: { Task: { status: Done }, Case: { total: 2 }, events: [CaseNoted] }',
      'id: report/closed, title: вложенный отказ отменяет всё, given: { Case: { status: Closed }, Task: { status: New } }, when: { Report: { n: 2 }, by: Clerk }, then: { error: NotOpen }']),
    events: { CaseNoted: ['Case.Note'] }, writes: ['Task.status'], calls: ['Case.Note'], book: [/Note/],
    edit: { from: '"input.n" } }]', to: '"input.n + 1" } }]', seen: /Task\.Report/ } },

  { id: 'guard-first', construct: '`@guardFirst`', op: 'Case.Rename', kind: 'command', steps: ['guard'],
    model: HEAD.replace(/@event .*\n/g, '') + CASE(`  @by(Actor.Clerk) @from(CS.Open) @forbidden(CS.Closed, NotOpen) @guardFirst("self.ownerId == actor.id", NotYours) @branch(#{ set: #{ title: "input.title" }, emits: #[] })
  Rename(@nonEmpty(EmptyNote) title: string): void;
`, 'title?: string; '),
    scenarios: SCEN([close,
      'id: rename/ok, title: своя, given: { Case: { status: Open } }, when: { Rename: { title: да }, by: Clerk, as: u-1 }, then: { Case: { title: да } }',
      'id: rename/closed, title: своя закрытая, given: { Case: { status: Closed } }, when: { Rename: { title: да }, by: Clerk, as: u-1 }, then: { error: NotOpen }',
      'id: rename/empty, title: своя без названия, given: { Case: { status: Open } }, when: { Rename: { title: "" }, by: Clerk, as: u-1 }, then: { error: EmptyNote }',
      'id: rename/foreign, title: чужая закрытая и без названия, given: { Case: { status: Closed } }, when: { Rename: { title: "" }, by: Clerk, as: u-2 }, then: { error: NotYours }']),
    events: {}, writes: ['Case.title'], reads: 'Case.ownerId', book: [/NotYours.*раньше статуса/],
    edit: { from: '@guardFirst(', to: '@guard(', seen: /Rename/ }, skip: { routes: 'событий нет' } },

  { id: 'calculation', construct: '`@externalRule` с результатом-моделью в `@project`', op: 'Case.Cost', kind: 'view', steps: [],
    model: HEAD.replace(/@event .*\n|@error .*\n/g, '') + 'model Quote { cost: int64; parts: int64[]; why?: string; }\n@externalRule op price(kase: Case, weight: int64): Quote;\n' + CASE('') +
      `@views(Case) interface CaseViews { @by(Actor.Clerk) @filter("self.id == input.caseId") @project("price(self, input.weight + self.total)") Cost(caseId: string, weight: int64): Quote; }\n`,
    scenarios: SCEN([close, 'id: cost/ok, title: стоимость, given: { Case: { status: Open }, rules: { price: { cost: 30, parts: [10, 20] } } }, query: { Cost: { caseId: case_1, weight: 3 }, by: Clerk }, then: { result: { cost: 30, parts: [10, 20], why: null } }']),
    impl: `package impl

import (
	"context"

	"specdev/t/domain"
)

type rules struct{}

func (rules) Price(_ context.Context, _ *domain.Case, weight int64) (domain.Quote, error) {
	return domain.Quote{Cost: weight, Parts: []int64{}}, nil
}

func Effects() domain.Effects { return domain.Effects{Rules: rules{}} }
`,
    events: {}, writes: [], reads: 'Case.total', book: [/price/], edit: { from: 'input.weight + self.total', to: 'input.weight', seen: /Case\.Cost: ответ правила price задаёт код агента/ },
    skip: { plan: 'он строится только для команд', routes: 'событий нет' } },
];

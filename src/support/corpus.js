// Корпус матрицы поддержки (D1 плана 1.63): по маленькой модели на конструкцию языка. У каждой названо, что она делает, — и каждый
// инструмент обязан это увидеть (matrix.ts). Новая конструкция — новый случай здесь: в skip — инструменты, где ей нечего показывать.
                                                                                                                                  
                    
                                                                                                                       
                                                                                                                                 
                                                                                                
                                                                                   
                                                                                                                 
                                                                                                         
                                                                                                
                                                                                                           
                                                                                       
                                                                                                              
                                       
  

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
const CASE = (commands        , fields = '') => `@aggregate @initial(CS.Open) @terminal(CS.Closed) @sample(#{ id: "case_1", ownerId: "u-1", total: 0 })
model Case { id: string; @status status: CS; ownerId: string; total: int64; ${fields}}
@commands(Case) interface CaseCommands {
  @by(Actor.Clerk) @from(CS.Open) @to(CS.Closed) Close(): void;
${commands}}
`;
const SCEN = (rows          ) => `title: t\nsections: { s: { title: Раздел } }\nscenarios:\n${rows.map(r => ` - { section: s, ${r} }\n`).join('')}`;
const close = 'id: case/close, title: закрыть, given: { Case: { status: Open } }, when: { Close: {}, by: Clerk }, then: { Case: { status: Closed } }';
const finish = 'id: task/finish, title: выполнить, given: { Case: { status: Open }, Task: { status: New } }, when: { Finish: {}, by: Clerk }, then: { Task: { status: Done } }';

export const CORPUS         = [
  { id: 'creates', construct: '`creates`', op: 'Case.AddTask', kind: 'command', steps: ['create', 'publish'],
    model: HEAD.replace('@event model CaseNoted { caseId: string; }\n', '') + CASE(`  @by(Actor.Clerk) @from(CS.Open) @forbidden(CS.Closed, NotOpen)
  @branch(#{ set: #{ total: "self.total + 1" }, creates: #{ aggregate: "Task", status: TS.New, link: "caseId", set: #{ note: "input.note" }, emits: #["TaskAdded"] }, emits: #[] })
  AddTask(@nonEmpty(EmptyNote) note: string): void;
`) + TASK,
    scenarios: SCEN([close, finish,
      'id: add/ok, title: добавить, given: { Case: { status: Open } }, when: { AddTask: { note: да }, by: Clerk }, then: { Case: { status: Open, total: 1 }, created: { Task: { status: New, caseId: case_1, note: да } }, events: [{ TaskAdded: { caseId: case_1, note: да } }] }',
      'id: add/closed, title: закрытая, given: { Case: { status: Closed } }, when: { AddTask: { note: да }, by: Clerk }, then: { error: NotOpen }',
      'id: add/empty, title: пустая, given: { Case: { status: Open } }, when: { AddTask: { note: "" }, by: Clerk }, then: { error: EmptyNote }']),
    events: { TaskAdded: ['Case.AddTask'] }, writes: ['Case.total', 'Task.caseId', 'Task.note', 'Task.status'], explain: [/Создать Task → New/, /TaskAdded/], book: [/создаёт:? .*в статусе «New»/, /TaskAdded.*о созданном/],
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
    events: { TaskAdded: ['Case.PlanTasks'] }, writes: ['Task.caseId', 'Task.note', 'Task.status'], explain: [/Для каждого из input\.rows создать Task → New/], book: [/для каждого из \*rows\*.*создаёт/, /TaskAdded.*о созданном/],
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
    events: { CaseNoted: ['Case.Note'] }, writes: ['Task.status'], calls: ['Case.Note'], explain: [/Запирает до конца: Task → Case \(kase\)/, /Через вызов Case\.Note: пишет total; события CaseNoted/], book: [/Note/],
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
    events: {}, writes: ['Case.title'], reads: 'Case.ownerId', explain: [/NotYours \(до статуса\)/], book: [/NotYours.*раньше статуса/],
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
    skip: { plan: 'он строится только для команд', explain: 'он объясняет команды', routes: 'событий нет' } },

  { id: 'hold', construct: '`@hold`', op: 'Task.Start', kind: 'command', steps: ['guard'],
    model: HEAD.replace(/@event .*\n/g, '').replace(/@error model (NotYours|EmptyNote).*\n/g, '') + CASE('') + TASK.replace('Finish(): void; }', `Finish(): void;
  @by(Actor.Clerk) @from(TS.New) @guard("kase.status == 'Open'", NotOpen) @hold("kase") @branch(#{ set: #{ note: "input.note" }, emits: #[] }) Start(note: string): void; }`),
    scenarios: SCEN([close, finish,
      'id: start/ok, title: в открытой, given: { Case: { status: Open }, Task: { status: New } }, when: { Start: { note: да }, by: Clerk }, then: { Task: { status: New, note: да } }',
      'id: start/closed, title: в закрытой, given: { Case: { status: Closed }, Task: { status: New } }, when: { Start: { note: да }, by: Clerk }, then: { error: NotOpen }']),
    events: {}, writes: ['Task.note'], reads: 'Case.status', explain: [/До конца команды не меняются \(@hold\): kase/, /Запирает до конца: .*Case \(kase, разделяемо\)/], book: [/До конца команды не меняются/],
    edit: { from: '@hold("kase") ', to: '', seen: /Task\.Start/ }, skip: { routes: 'событий нет' } },

  { id: 'has-many', construct: '`@hasMany` в проверке', op: 'Case.Archive', kind: 'command', steps: ['guard'],
    model: HEAD.replace(/@event .*\n/g, '').replace(/@error model (NotYours).*\n/g, '').replace('EmptyNote', 'HasNew') + CASE(`  @by(Actor.Clerk) @from(CS.Open) @forbidden(CS.Closed, NotOpen) @guard("tasks.all(t, t.status == 'Done')", HasNew) @branch(#{ to: CS.Closed, set: #{ total: "size(tasks)" }, emits: #[] })
  Archive(): void;
`).replace('@aggregate ', '@aggregate @hasMany("tasks", Task, "caseId") ') + TASK,
    scenarios: SCEN([close, finish,
      'id: archive/ok, title: всё сделано, given: { Case: { status: Open }, Task: { status: Done } }, when: { Archive: {}, by: Clerk }, then: { Case: { status: Closed, total: 1 } }',
      'id: archive/empty, title: задач нет, given: { Case: { status: Open } }, when: { Archive: {}, by: Clerk }, then: { Case: { status: Closed, total: 0 } }',
      'id: archive/new, title: есть новая, given: { Case: { status: Open }, Task: { status: New } }, when: { Archive: {}, by: Clerk }, then: { error: HasNew }',
      'id: archive/closed, title: закрытая, given: { Case: { status: Closed } }, when: { Archive: {}, by: Clerk }, then: { error: NotOpen }']),
    events: {}, writes: ['Case.status', 'Case.total'], reads: 'Task.status', explain: [/Читает без блокировки: tasks — Task\..*status/], book: [/HasNew/],
    edit: { from: "t.status == 'Done'", to: "t.status != 'New'", seen: /Case\.Archive/ }, skip: { routes: 'событий нет' } },

  { id: 'ensures', construct: '`@ensures`', op: 'Case.Add', kind: 'command', steps: ['ensures'],
    model: HEAD.replace(/@event .*\n/g, '').replace(/@error model (NotYours|EmptyNote).*\n/g, '') + CASE(`  @by(Actor.Clerk) @from(CS.Open) @forbidden(CS.Closed, NotOpen) @ensures("grows", "result.total == self.total + input.n") @branch(#{ set: #{ total: "self.total + input.n" }, emits: #[] })
  Add(n: int64): void;
`),
    scenarios: SCEN([close,
      'id: add/ok, title: прибавить, given: { Case: { status: Open, total: 1 } }, when: { Add: { n: 2 }, by: Clerk }, then: { Case: { total: 3 } }',
      'id: add/closed, title: закрытая, given: { Case: { status: Closed } }, when: { Add: { n: 2 }, by: Clerk }, then: { error: NotOpen }']),
    events: {}, writes: ['Case.total'], reads: 'Case.total', explain: [/Гарантирует[^]*grows: /], book: [/Гарантирует/],
    edit: { from: 'result.total == self.total + input.n', to: 'result.total >= self.total + input.n', seen: /Case\.Add/ }, skip: { routes: 'событий нет' } },

  { id: 'unique-by', construct: '`@uniqueBy` с условием', op: 'Case.Rename', kind: 'command', steps: ['save-self'], unique: 'TitleTaken',
    model: HEAD.replace(/@event .*\n/g, '').replace(/@error model (NotYours).*\n/g, '').replace('EmptyNote', 'TitleTaken') + CASE(`  @by(Actor.Clerk) @from(CS.Open) @forbidden(CS.Closed, NotOpen) @branch(#{ set: #{ title: "input.title" }, emits: #[] })
  Rename(title: string): void;
`, 'title?: string; ').replace('@aggregate ', `@aggregate @uniqueBy(#["ownerId", "title"], TitleTaken, "self.status == 'Open'") `),
    scenarios: SCEN([close,
      'id: rename/ok, title: свободное, given: { Case: { status: Open } }, when: { Rename: { title: да }, by: Clerk }, then: { Case: { title: да } }',
      'id: rename/taken, title: занятое, given: { Case: [{ status: Open }, { id: case_2, status: Open, title: да }] }, when: { Rename: { title: да }, on: case_1, by: Clerk }, then: { error: TitleTaken }',
      'id: rename/freed, title: занято закрытой, given: { Case: [{ status: Open }, { id: case_2, status: Closed, title: да }] }, when: { Rename: { title: да }, on: case_1, by: Clerk }, then: { Case: { id: case_1, title: да } }',
      'id: rename/closed, title: закрытая, given: { Case: { status: Closed } }, when: { Rename: { title: да }, by: Clerk }, then: { error: NotOpen }']),
    events: {}, writes: ['Case.title'], explain: [/Не повторяется: Case\.ownerId \+ title → отказ TitleTaken/], book: [/TitleTaken/],
    edit: { from: "TitleTaken, \"self.status == 'Open'\"", to: 'TitleTaken', seen: /uniqueBy|title/i }, skip: { routes: 'событий нет' } },

  { id: 'timer', construct: '`@timer`', op: 'Case.Expire', kind: 'command', steps: ['guard'],
    model: HEAD.replace(/@event .*\n/g, '').replace(/@error model (NotYours).*\n/g, '').replace('EmptyNote', 'TooEarly') + CASE(`  @by(Actor.System) @timer(#{ view: "Stale", every: "minute" }) @from(CS.Open) @forbidden(CS.Closed, NotOpen) @guard("self.dueAt <= now", TooEarly) @to(CS.Closed) Expire(): void;
`, 'dueAt: utcDateTime; ').replace('total: 0 }', 'total: 0, dueAt: "2026-11-10T10:00:00Z" }') +
      `@views(Case) interface CaseViews { @by(Actor.System) @filter("self.status == 'Open' && self.dueAt <= now") Stale(): Case[]; }\n`,
    scenarios: SCEN([close,
      'id: expire/ok, title: срок прошёл, given: { Case: { status: Open } }, when: { Expire: {}, by: System, at: 2026-11-10T10:00:00Z }, then: { Case: { status: Closed } }',
      'id: expire/early, title: рано, given: { Case: { status: Open } }, when: { Expire: {}, by: System, at: 2026-11-10T09:59:00Z }, then: { error: TooEarly }',
      'id: expire/closed, title: закрытая, given: { Case: { status: Closed } }, when: { Expire: {}, by: System, at: 2026-11-10T10:00:00Z }, then: { error: NotOpen }',
      'id: stale/list, title: выборка таймера, given: { Case: { status: Open } }, query: { Stale: {}, by: System, at: 2026-11-10T10:00:00Z }, then: { ids: [case_1] }']),
    events: {}, writes: ['Case.status'], reads: 'Case.dueAt', explain: [/таймер.*Stale/i], book: [/таймер/],
    edit: { from: 'every: "minute"', to: 'every: "hour"', seen: /Case\.Expire/ }, skip: { http: 'команду вызывает таймер, а не клиент', routes: 'событий нет' } },

  { id: 'external-rollback', construct: 'внешнее правило во вложенном вызове: отказ отменяет всё', op: 'Task.Submit', kind: 'command', steps: ['invoke'],
    model: 'enum Actor { Clerk, System }\nenum CS { Open, Closed }\nenum TS { New, Done }\n@error model Declined {}\n@event model CaseNoted { caseId: string; }\n@externalRule op payable(kase: Case, n: int64): boolean;\n' +
      CASE(`  @by(Actor.System) @from(CS.Open) @guard("payable(self, input.n)", Declined) @branch(#{ set: #{ total: "self.total + input.n" }, emits: #["CaseNoted"] }) Charge(n: int64): void;
`) + TASK.replace('Finish(): void; }', `Finish(): void;
  @by(Actor.Clerk) @from(TS.New) @branch(#{ to: TS.Done, set: #{ note: "'оплата'" }, emits: #[], invokes: #[#{ command: "kase.Charge", args: #{ n: "input.n" } }] }) Submit(n: int64): void; }`),
    scenarios: SCEN([close, finish,
      'id: charge/ok, title: списать, given: { Case: { status: Open }, rules: { payable: true } }, when: { Charge: { n: 1 }, by: System }, then: { Case: { total: 1 }, events: [CaseNoted] }',
      'id: charge/declined, title: отказано, given: { Case: { status: Open }, rules: { payable: false } }, when: { Charge: { n: 1 }, by: System }, then: { error: Declined }',
      'id: submit/ok, title: оплатить, given: { Case: { status: Open }, Task: { status: New }, rules: { payable: true } }, when: { Submit: { n: 2 }, by: Clerk }, then: { Task: { status: Done, note: оплата }, Case: { total: 2 }, events: [CaseNoted] }',
      'id: submit/declined, title: отказ отменяет и своё, given: { Case: { status: Open }, Task: { status: New }, rules: { payable: false } }, when: { Submit: { n: 2 }, by: Clerk }, then: { error: Declined }']),
    impl: `package impl

import (
	"context"

	"specdev/t/domain"
)

type rules struct{}

func (rules) Payable(_ context.Context, _ *domain.Case, n int64) (bool, string, error) { return n > 0, "", nil }

func Effects() domain.Effects { return domain.Effects{Rules: rules{}} }
`,
    events: { CaseNoted: ['Case.Charge'] }, writes: ['Task.status', 'Task.note'], calls: ['Case.Charge'], explain: [/Через вызов Case\.Charge: пишет total; события CaseNoted/, /По модели не видно: Case\.Charge: внешнее правило payable/], book: [/Charge/],
    edit: { from: '"input.n" } }]', to: '"input.n + 1" } }]', seen: /Task\.Submit/ } },
];

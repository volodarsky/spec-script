import "@specdev/specscript";
import "./probe.tsp";
import "./label.tsp";
import "./sim.tsp";
import "./hours.tsp";
import "./lot.tsp";
import "./meter.tsp";
import "./payment.tsp";
import "./paper.tsp";
import "./shelf.tsp";
import "./tag.tsp";

using SpecScript;

namespace Lab2;

enum Actor { Clerk, System }
enum CaseStatus { Open, Closed }
enum TaskStatus { New, Done, Cancelled }
enum UnitStatus { Active }

/** Типы заявок — ведёт сотрудник. */
@dictionary("dict_case_type", Actor.Clerk)
@codePattern("^[a-z][a-z0-9_]*$")
model CaseType {
  @label("регион") region?: string;
}

/** Виды заявок — системный справочник. */
@dictionary("dict_case_kind", Actor.Clerk, CaseKindAttrs)
enum CaseKind {
  @label("Жалоба") @dictionaryValue(#{ isExternal: true, level: 2 }) Complaint,
  @label("Запрос") @dictionaryValue(#{ isExternal: false, level: 1 }) Request,
}
model CaseKindAttrs {
  @label("внешний контроль") isExternal: boolean;
  @editable level: int16;   // L-50: ведёт приложение, значение модели — начальное
}

/** Каналы связи с заявителем. */
@label("Канал")
model Channel {}
/** Канал поступления. */
@dictionaryLabels(#{ title: "Канал связи", active: "Используется / не используется" })   // L-71
@dictionary("dict_channel", Actor.Clerk, Channel)
enum InChannel { @label("Почта") Mail, @label("Портал") Portal }
@dictionary("dict_channel", Actor.Clerk, Channel)
enum OutChannel { @label("Электронная почта") Mail, @label("СМС") Sms }

/** Заявка: её id получают другие системы. */
@aggregate
@idKey("uuid", #{ surrogate: true })
@initial(CaseStatus.Open)
@terminal(CaseStatus.Closed)
@terminalError(RecordClosed)
@hasMany("tasks", Task, "caseId")
@hasMany("reviews", Review, "caseId")
@uniqueBy(#["title", "inChannel", "kind", "unitId"], DuplicateCase, "has(self.unitId)")
@sample(#{ id: "case_1", title: "Заявка", number: "КНО-2026-00900", kind: CaseKind.Request, inChannel: InChannel.Mail, tags: #[], unitIds: #[] })
@label("Заявка")
model Case {
  id: string;
  @status status: CaseStatus;
  @label("название") title: string;
  @label("номер") @number("КНО-{yyyy}-{seq:5}") @unique(CaseNotOpen) number: string;
  @ref(Unit, "unit") unitId?: string;
  tags: string[];
  @label("каналы ответа") outChannels: OutChannel[];
  @refs(Unit, "units") unitIds: string[];
  @ref(Case, "previous") previousId?: string;
  @ref(Board, "board") boardId?: string;
  @label("закрыта") closedAt?: utcDateTime;
  @label("в архиве") archivedAt?: utcDateTime;
  @label("минут от закрытия до архива") closedMinutes?: int32;
  @label("настраиваемые поля") extra: Record<unknown>;
  @label("срок ответа") deadlineAt?: utcDateTime;
  @ref(Staff, "owner") ownerId?: string;
  @ref(CaseType, "caseType") caseTypeCode?: string;
  @ref(Task, "lastTask") lastTaskId?: string;
  @ref(CaseKind, "kindRow") kind: CaseKind;   // L-50: строка справочника по значению enum
  inChannel: InChannel;
  outChannel?: OutChannel;
}

/** Подзадача в списке при открытии заявки. */
model PlannedTask { note: string; dueOn: plainDate; }

/** Подзадача заявки. */
model TaskDue {
  note: string;
  dueOn: utcDateTime;
}

@aggregate
@initial(TaskStatus.New)
@terminal(TaskStatus.Done, TaskStatus.Cancelled)
@terminalError(RecordClosed)
@sample(#{ id: "task_11", caseId: "case_1", note: "проверить", dueOn: "2026-11-12T20:59:59Z" })
model Task {
  id: string;
  @status status: TaskStatus;
  @ref(Case, "kase") caseId: string;
  note: string;
  @ref(CaseType, "caseType") caseTypeCode?: string;
  @label("срок") dueOn: utcDateTime;
  @label("версия") versionNo?: int32;
  @ref(Task, "parentTask") parentTaskId?: string;   // L-51.1: проверка — к своей работе
  @ref(Review, "review") reviewId?: string;   // L-66: ссылка на гостя — внешний ключ на таблицу хозяина
}

@aggregate
@initial(UnitStatus.Active)
@terminal()
@sample(#{ id: "unit_5", name: "Отдел" })
@hasMany("cases", Case, "unitIds")
model Unit {
  id: string;
  @status status: UnitStatus;
  name: string;
}

/** Запись в конечном статусе больше не меняется (общая ошибка конечного статуса lab). */
@error model NotYourCase {}
@error model RecordClosed {}
@error model CaseNotOpen {}
@error model KindLevelDown {}
@error model TooEarlyToArchive {}
@error model CaseNotClosed {}
@error model LinkExists {}
/** Настраиваемые поля не соответствуют профилю своей версии. */
@error model ExtraInvalid {}

/** Значения настраиваемых полей соответствуют профилю: поля, виды, обязательность на этом этапе. */
@externalRule
op extraValid(status: CaseStatus, extra: Record<unknown>): boolean;

/** L-55: обязательные по профилю поля заполнены — правилу нужна вся заявка и список полей. */
@externalRule
op fieldsFilled(c: Case, fields: string[]): boolean;
@error model FieldsMissing {}

enum ReviewStatus { Open, Done }

/** L-66: проверка заявки — одна на заявку; хранится колонками в строке заявки (storage.tables.Review.hostedIn). */
@aggregate
@initial(ReviewStatus.Open)
@terminal(ReviewStatus.Done)
@terminalError(RecordClosed)
@sample(#{ id: "review_1", caseId: "case_1", score: 0, startedOn: "2026-11-01" })
@sampleFor(ReviewStatus.Done, #{ note: "ок" })
model Review {
  id: string;
  @status status: ReviewStatus;
  @ref(Case, "kase") @unique(ReviewExists) caseId: string;
  @label("оценка") score: int32;
  @label("начата") startedOn: plainDate;
  @label("вывод") note?: string;
  @ref(Staff, "reviewer") reviewerId?: string;
}

@error model ReviewExists {}

@commands(Review)
interface ReviewCommands {
  @by(Actor.Clerk)
  @from(ReviewStatus.Open)
  @to(ReviewStatus.Done)
  @effect("note", "input.note")
  FinishReview(note: string): void;

  @by(Actor.Clerk)
  @from(ReviewStatus.Open)
  @keepStatus
  @effect("score", "input.score")
  Rescore(score: int32): void;
}

@views(Review)
interface ReviewViews {
  // L-74: сводка по проверкам (гость hostedIn — колонками в строке заявки)
  @by(Actor.Clerk)
  @groupBy("status")
  @totals(#{ reviews: "count()", total: "sum(self.score)", best: "max(self.score)", worst: "min(self.score)", medianScore: "median(self.score)" })
  ReviewStats(): ReviewStatsRow[];

  @by(Actor.Clerk)
  @filter("self.status == 'Done'")
  @orderBy("startedOn")
  ReviewsDone(): Review[];
}

enum CalendarStatus { Active }

/** Производственный календарь года: id — год. L-61: правило с рабочими днями — и в allowed. */
@aggregate
@workCalendar
@initial(CalendarStatus.Active)
@terminal()
@sample(#{ id: "2026", holidays: #[], workdays: #[] })
@idKey("text", #{ column: "year" })
model WorkCalendar {
  id: string;
  @status status: CalendarStatus;
  holidays: plainDate[];
  workdays: plainDate[];
  @label("часы сокращённых дней") shortHours: int32[];
}

@commands(WorkCalendar)
interface CalendarCommands {
  @by(Actor.Clerk)
  @factory(#{ id: "input.year" })
  @branch(#{ set: #{ holidays: "input.holidays", workdays: "input.workdays", shortHours: "input.shortHours" }, emits: #[] })
  PublishYear(year: string, holidays: plainDate[], workdays: plainDate[], shortHours: int32[]): void;
}

@error model ExtensionTooLate {}

enum StaffStatus { Active }
enum BoardStatus { Open }

/** Сотрудник: в домене — табельный номер, в базе — суррогатный ключ. */
@aggregate
@idKey("text", #{ column: "employee_id", surrogate: true })
@initial(StaffStatus.Active)
@terminal()
@hasMany("boards", Board, "expertIds")
@sample(#{ id: "exp-1", name: "Иванов" })
@participant
model Staff {
  id: string;
  @status status: StaffStatus;
  name: string;
}

/** Совет: ключ — UUID первичным ключом. */
@aggregate
@idKey("uuid")
@initial(BoardStatus.Open)
@terminal()
@sample(#{ id: "board_1", name: "Совет", expertIds: #["exp-1"], headIds: #[] })
model Board {
  id: string;
  @status status: BoardStatus;
  name: string;
  @refs(Staff, "experts") expertIds: string[];
  @refs(Staff, "heads") headIds: string[];
}

@commands(Staff)
interface StaffCommands {
  @by(Actor.Clerk)
  @factory(#{ id: "input.code" })
  @branch(#{ set: #{ name: "input.name" }, emits: #[] })
  CreateStaff(code: string, name: string): void;
}

@commands(Board)
interface BoardCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ name: "input.name", expertIds: "[]", headIds: "[]" }, emits: #[] })
  CreateBoard(name: string): void;

  @by(Actor.Clerk)
  @from(BoardStatus.Open)
  @branch(#{ set: #{ expertIds: "self.expertIds + [input.staffId]" }, emits: #[] })
  AddExpert(@ref(Staff, "staff") staffId: string): void;
}

@views(Board)
interface BoardViews {
  @by(Actor.Clerk)
  @filter("input.staffId in self.expertIds")
  BoardsOfExpert(staffId: string): Board[];
}

enum LinkStatus { Active }

/** Связь «повтор»: новая заявка — повтор прежней. */
@aggregate
@initial(LinkStatus.Active)
@terminal()
@invariant("notSelf", "self.childCaseId != self.parentCaseId", #{ database: true })
@uniqueBy(#["childCaseId", "parentCaseId"], LinkExists)
@sample(#{ id: "link_1", childCaseId: "case_2", parentCaseId: "case_1" })
model Link {
  id: string;
  @status status: LinkStatus;
  @ref(Case, "child") childCaseId: string;
  @ref(Case, "parent") parentCaseId: string;
}
@error model DuplicateCase {}

@event model CaseOpened { caseId: string; title: string; }
@notify(#{ to: "event.caseId", text: "'Подзадача: ' + event.note", key: "'task:' + event.taskId" })
// L-77: now в правилах уведомлений — срок подзадачи меньше чем через сутки от времени команды
@notify(#{ to: "event.caseId", when: "minutesBetween(now, event.dueOn) < 1440", text: "'Срочно, до ' + event.dueOn + ': ' + event.note", key: "'urgent:' + event.taskId" })
@event model TaskAdded { taskId: string; caseId: string; note: string; dueOn: utcDateTime; }
@event model TaskCancelled { taskId: string; }
// L-72: подзадачу сразу взяли — уведомление о ней снимается, в той же команде, что и выпущено
@unnotify(#{ key: "'task:' + event.taskId" })
@event model TaskTaken { taskId: string; }
@event model CaseClosed { caseId: string; }
@event model UnitCreated { unitId: string; name: string; }
@event model UnitAttached { caseId: string; newUnitId: string; }
@error model UnitNotActive {}

@commands(Case)
interface CaseCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ title: "input.title", unitId: "input.unitId", unitIds: "input.unitIds", tags: "input.tags", previousId: "input.previousId", caseTypeCode: "input.caseTypeCode", kind: "input.kind", inChannel: "input.inChannel", outChannel: "input.outChannel" }, emits: #["CaseOpened"],
             creates: #{ aggregate: "Link", status: LinkStatus.Active, when: "has(self.previousId)", set: #{ childCaseId: "self.id", parentCaseId: "self.previousId" } } })
  Open(title: string, @ref(Unit, "unit") unitId?: string, unitIds: string[], tags: string[], previousId?: string, @ref(CaseType, "caseType") caseTypeCode?: string, kind: CaseKind, inChannel: InChannel, outChannel?: OutChannel): void;

  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @creates(Task, TaskStatus.New, #{ link: "caseId", set: #{ note: "input.note", caseTypeCode: "self.caseTypeCode", dueOn: "endOfDay(input.dueOn)" }, emits: #["TaskAdded"] })
  AddTask(note: string, dueOn: plainDate): void;

  // L-72: подзадача, которую сразу взяли, — уведомление о ней выпускается и снимается в одной команде: не отправляется
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @creates(Task, TaskStatus.New, #{ link: "caseId", set: #{ note: "input.note", dueOn: "endOfDay(input.dueOn)" }, emits: #["TaskAdded", "TaskTaken"] })
  AddTaskTaken(note: string, dueOn: plainDate): void;

  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @branch(#{ when: "input.urgent", emits: #[], creates: #{ aggregate: "Task", status: TaskStatus.New, link: "caseId", set: #{ note: "'срочно'", dueOn: "endOfDay(date(now))" } } })
  @branch(#{ emits: #[] })
  Remark(urgent: boolean, remark: string): void;

  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @guard("!has(self.previousId) || previous.status == 'Closed'", CaseNotOpen)
  @branch(#{ to: CaseStatus.Closed, emits: #["CaseClosed"], set: #{ closedAt: "now" }, invokesEach: #{ command: "tasks.Cancel", when: "item.status == 'New'" } })
  Close(): void;

  // L-51.1: созданные по имени — вторая подзадача ссылается на первую (один вид дважды — у каждого имя)
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @branch(#{ emits: #[], creates: #[
    #{ as: "work", aggregate: "Task", status: TaskStatus.New, link: "caseId", set: #{ note: "'работа'", dueOn: "endOfDay(date(now))" }, emits: #["TaskAdded"] },
    #{ as: "review", aggregate: "Task", status: TaskStatus.New, link: "caseId", set: #{ note: "'проверка'", dueOn: "endOfDay(date(now))", parentTaskId: "work.id" } }
  ] })
  Plan(): void;

  // L-59: два @creates на команде — складываются по порядку
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @creates(Task, TaskStatus.New, #{ link: "caseId", set: #{ note: "'ответвление'", dueOn: "endOfDay(date(now))" } })
  @creates(Link, LinkStatus.Active, #{ when: "has(self.previousId)", set: #{ childCaseId: "self.id", parentCaseId: "self.previousId" } })
  Fork(): void;

  // L-66: создаёт гостя — проверку заявки (одна на заявку)
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @creates(Review, ReviewStatus.Open, #{ link: "caseId", set: #{ score: "input.score", startedOn: "date(now)" } })
  StartReview(score: int32): void;

  // L-61: правило с рабочими днями — продление не позже чем за рабочий день до срока
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @guard("has(self.deadlineAt) && date(now) <= addWorkDays(date(self.deadlineAt), -1)", ExtensionTooLate)
  @branch(#{ when: "has(self.deadlineAt)", emits: #[], set: #{ deadlineAt: "endOfDay(addWorkDays(date(self.deadlineAt), 10))" } })
  RequestExtension(): void;

  // L-50: параметр-enum — строка справочника; уровень вида — из справочника (его меняет приложение)
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @guard("target.level >= kindRow.level", KindLevelDown)
  @effect("kind", "input.kind")
  SetKind(@ref(CaseKind, "target") kind: CaseKind): void;

  // L-48: список значений enum — колонкой-массивом
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @guard("fieldsFilled(self, (has(self.unitId) ? ['unitId'] : []) + ['title'])", FieldsMissing)   // L-55: агрегат и список в скобках
  @effect("outChannels", "input.outChannels")
  SetChannels(outChannels: OutChannel[]): void;

  // L-49: @creates команды — в каждой ветке, перед своими creates ветки
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @creates(Task, TaskStatus.New, #{ link: "caseId", set: #{ note: "'эскалация'", dueOn: "endOfDay(date(now))" }, emits: #["TaskAdded"] })
  @branch(#{ when: "has(self.previousId)", emits: #[], creates: #{ aggregate: "Link", status: LinkStatus.Active, set: #{ childCaseId: "self.id", parentCaseId: "self.previousId" } } })
  @branch(#{ emits: #[] })
  Escalate(): void;

  // L-49: несколько созданных в ветке — списком, по порядку, у каждого свой when
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @branch(#{ emits: #[], creates: #[
    #{ aggregate: "Task", status: TaskStatus.New, link: "caseId", set: #{ note: "'копия'", dueOn: "endOfDay(date(now))" }, emits: #["TaskAdded"] },
    #{ aggregate: "Link", status: LinkStatus.Active, when: "has(self.previousId)", set: #{ childCaseId: "self.id", parentCaseId: "self.previousId" } }
  ] })
  Split(): void;

  // L-47: now в проверке без параметров — считается и для allowed
  @by(Actor.Clerk)
  @from(CaseStatus.Closed)
  @forbidden(CaseStatus.Open, CaseNotClosed)
  @keepStatus
  @guard("has(self.closedAt) && addDays(date(self.closedAt), 30) <= date(now)", TooEarlyToArchive)
  @effect("archivedAt", "now")
  @effect("closedMinutes", "has(self.closedAt) ? minutesBetween(self.closedAt, now) : 0")   // L-51.2
  Archive(): void;

  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @effect("deadlineAt", "endOfDay(addDays(date(now), input.days))")
  SetDeadline(days: int32): void;

  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @guard("extraValid(self.status, input.extra)", ExtraInvalid)
  @effect("extra", "merge(self.extra, input.extra)")
  UpdateExtra(extra: Record<unknown>): void;

  // L-57: set и аргумент вызова — по состоянию до команды: подзадачи получают прежнее название
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @branch(#{ emits: #[], set: #{ title: "input.title" }, invokesEach: #{ command: "tasks.Annotate", when: "item.status == 'New'", args: #{ note: "'было: ' + self.title" } } })
  Retitle(title: string): void;

  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @effect("ownerId", "actor.id")
  TakeCase(): void;

  /** Заявка сразу с подзадачами: по одной на строку списка, в той же транзакции (createsEach у фабрики; без маршрута). */
  @by(Actor.System)
  @factory(#{})
  @branch(#{ set: #{ title: "input.title", unitIds: "[]", tags: "[]", kind: "'Request'", inChannel: "'Portal'" }, emits: #["CaseOpened"],
             createsEach: #{ items: "input.tasks", when: "item.note != ''", aggregate: "Task", status: TaskStatus.New, link: "caseId",
                             set: #{ note: "item.note", dueOn: "endOfDay(item.dueOn)" }, emits: #["TaskAdded"] } })
  OpenWithTasks(title: string, tasks: PlannedTask[]): void;

  /** Добавить подзадачи списком: список структур в теле запроса. */
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @forbidden(CaseStatus.Closed, CaseNotOpen)
  @branch(#{ emits: #[], createsEach: #{ items: "input.tasks", aggregate: "Task", status: TaskStatus.New, link: "caseId",
             set: #{ note: "item.note", dueOn: "endOfDay(item.dueOn)" }, emits: #["TaskAdded"] } })
  PlanTasks(tasks: PlannedTask[]): void;

  /** Повторить выполненные подзадачи: новая на каждую (createsEach по связи). */
  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @forbidden(CaseStatus.Closed, CaseNotOpen)
  @branch(#{ emits: #[], createsEach: #{ items: "tasks", when: "item.status == 'Done'", aggregate: "Task", status: TaskStatus.New, link: "caseId",
             set: #{ note: "'повтор: ' + item.note", dueOn: "input.dueOn", parentTaskId: "item.id" }, emits: #["TaskAdded"] } })
  RepeatTasks(dueOn: utcDateTime): void;

  /** Отказаться от заявки: чужой сотрудник узнаёт только то, что заявка не его, а не её статус. */
  @by(Actor.Clerk)
  @guardFirst("has(self.ownerId) && self.ownerId == actor.id", NotYourCase)
  @from(CaseStatus.Open)
  @forbidden(CaseStatus.Closed, CaseNotOpen)
  @keepStatus
  @effect("ownerId", "null")
  ReleaseCase(): void;

  // 0.12: вызывает фабрика Unit.CreateUnit — новый отдел уже записан (ключ из последовательности), связь читается из базы
  @by(Actor.System)
  @internalCommand
  @from(CaseStatus.Open)
  @forbidden(CaseStatus.Closed, CaseNotOpen)
  @guard("added.status == 'Active'", UnitNotActive)
  @hold("added")   // 1.68: отдел не закроют, пока его прикрепляют
  @branch(#{ set: #{ unitIds: "self.unitIds + [input.newUnitId]" }, emits: #["UnitAttached"] })
  AttachUnit(@ref(Unit, "added") newUnitId: string): void;

  @by(Actor.Clerk)
  @from(CaseStatus.Open)
  @keepStatus
  @effect("ownerId", "input.ownerId")
  GiveCase(ownerId: string): void;
}

@commands(Task)
interface TaskCommands {
  // L-57: вызывает Case.Retitle — заметка из прежнего названия заявки
  @by(Actor.System)
  @internalCommand
  @from(TaskStatus.New)
  @keepStatus
  @effect("note", "input.note")
  Annotate(note: string): void;

  @by(Actor.Clerk)
  @from(TaskStatus.New)
  @guard("kase.status == 'Open'", CaseNotOpen)
  @to(TaskStatus.Done)
  Finish(): void;

  @by(Actor.System) @internalCommand
  @from(TaskStatus.New)
  @to(TaskStatus.Cancelled)
  @emits(TaskCancelled)
  Cancel(): void;
}

/** Регион: ключ — код, его задаёт сотрудник. */
@aggregate
@idKey("text", #{ column: "code" })
@initial(UnitStatus.Active)
@terminal()
@sample(#{ id: "msk", name: "Москва" })
model Region {
  id: string;
  @status status: UnitStatus;
  name: string;
}

/** Отчётный период: ключ — год (колонка `year`). */
@aggregate
@idKey("number", #{ column: "year" })
@initial(UnitStatus.Active)
@terminal()
@sample(#{ id: "period_2026", note: "год", regionId: "msk" })
model Period {
  id: string;
  @status status: UnitStatus;
  note: string;
  @ref(Region, "region") regionId?: string;
  @ref(Period, "previous") previousId?: string;
}

@commands(Region)
interface RegionCommands {
  @by(Actor.Clerk)
  @factory(#{ id: "input.code" })
  @branch(#{ set: #{ name: "input.name" }, emits: #[] })
  CreateRegion(code: string, name: string): void;
}

@commands(Period)
interface PeriodCommands {
  @by(Actor.Clerk)
  @factory(#{ id: "string(input.year)" })
  @branch(#{ set: #{ note: "input.note", regionId: "input.regionId", previousId: "input.previousId" }, emits: #[] })
  OpenPeriod(year: int32, note: string, @ref(Region, "region") regionId?: string, @ref(Period, "previous") previousId?: string): void;

  @by(Actor.Clerk)
  @from(UnitStatus.Active)
  @guard("!has(self.previousId) || previous.note != ''", CaseNotOpen)
  @branch(#{ set: #{ note: "input.note" }, emits: #[] })
  RenamePeriod(note: string): void;
}

@views(Period)
interface PeriodViews {
  @by(Actor.Clerk)
  @filter("has(self.regionId) && self.regionId == input.regionId")
  PeriodsOfRegion(regionId: string): Period[];
}

@commands(Unit)
interface UnitCommands {
  // 0.12: invokes в фабрике — по связи параметра, self — новый отдел после set; события вызванной — раньше своих
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ name: "input.name" }, emits: #["UnitCreated"],
             invokes: #[#{ command: "kase.AttachUnit", when: "has(input.caseId)", args: #{ newUnitId: "self.id" } }] })
  CreateUnit(name: string, @ref(Case, "kase") caseId?: string): void;
}

@views(Task)
interface TaskViews {
  @by(Actor.Clerk)
  @filter("self.caseId == input.caseId")
  @orderBy("note")
  TasksOfCase(caseId: string): Task[];

  @by(Actor.Clerk)
  @filter("self.caseId == input.caseId")
  @orderBy("note")
  @project(#{ note: "self.note", dueOn: "self.dueOn" })
  TaskDues(caseId: string): TaskDue[];

  // 0.17.1: поиск по словам — каждое слово запроса (без учёта регистра, в любом порядке) есть в заметке или названии заявки
  @by(Actor.Clerk)
  @filter("!has(input.q) || words(input.q).all(w, (self.note + ' ' + kase.title).lower().contains(w))")
  @orderBy("note")
  @count
  FindTasks(q?: string): Task[];
}

/** L-74: строка сводки заявок — вид и месяц архива. */
/** 0.17: заявка и её ответственный (проекция через связь). */
model CaseOwnerRow { title: string; owner: string; }
model CaseFlowRow { kind: CaseKind; month?: string; cases: int64; open: int64; }

/** L-74: строка сводки проверок — по статусу. */
model ReviewStatsRow { status: ReviewStatus; reviews: int64; total: int64; best?: int64; worst?: int64; medianScore?: int64; }

@views(Case)
interface CaseViews {
  // L-74: сводка — группы по виду и месяцу архива, количество и количество открытых
  @by(Actor.Clerk)
  @filter("self.status == 'Open' || self.status == 'Closed'")
  @groupBy("kind", "month(self.archivedAt)")
  @totals(#{ cases: "count()", open: "count(self.status == 'Open')" })
  CaseFlow(): CaseFlowRow[];

  @by(Actor.Clerk)
  @filter("has(self.deadlineAt) && self.deadlineAt < now")
  Overdue(): Case[];

  @by(Actor.Clerk)
  @filter("has(self.extra.priority) && self.extra.priority == 'high'")
  HighPriority(): Case[];

  @by(Actor.Clerk)
  @filter("has(self.closedAt) && self.closedAt >= input.since")
  ClosedSince(since: utcDateTime): Case[];

  @by(Actor.Clerk)
  @filter("has(self.unitId) && self.unitId == input.unitId && unit.name != ''")
  @count   // L-67: условие не целиком в SQL — считает Go
  CasesOfUnit(unitId: string): Case[];

  // 0.17: счётчик представления с проекцией через связь — загружает только связи условия (owner — только для проекции)
  @by(Actor.Clerk)
  @filter("has(self.unitId) && self.unitId == input.unitId && unit.name != ''")
  @orderBy("title")
  @count
  @project(#{ title: "self.title", owner: "has(self.ownerId) ? owner.name : ''" })
  OwnersOfUnit(unitId: string): CaseOwnerRow[];

  // 0.17: порядок по полю связанной записи — имя ответственного (без ответственного — в конце), затем название по убыванию
  @by(Actor.Clerk)
  @orderBy("owner.name", "-title")
  ByOwnerName(): Case[];

  // L-67: реестр — страницами, необязательные фильтры и поиск по подстроке в SQL
  @by(Actor.Clerk)
  @filter("(!has(input.status) || self.status == input.status) && (!has(input.q) || self.title.contains(input.q))")
  @orderBy("-title")
  @page(2, 3)
  @count
  @sortable("title", "status", "archivedAt", "deadlineAt")   // L-73: порядок по выбору клиента; deadlineAt — ключ jsonb (страницу считает Go)
  Registry(status?: CaseStatus, q?: string): Case[];

  // L-67: страница по необязательному полю-колонке (пустые — в конце)
  @by(Actor.Clerk)
  @orderBy("-archivedAt")
  @page(2)
  ByArchived(): Case[];

  // L-69: поиск без учёта регистра, ключ настраиваемых полей, необязательная ссылка, условие только для Go — при параметре
  @by(Actor.Clerk)
  @filter("(!has(input.q) || self.title.lower().contains(input.q.lower())) && (!has(input.key) || (input.key in self.extra && (!has(input.value) || self.extra[input.key] == input.value))) && (!has(input.owner) || (has(self.ownerId) && owner.name.lower().startsWith(input.owner.lower()))) && (!has(input.dueBefore) || (has(self.deadlineAt) && self.deadlineAt < input.dueBefore))")
  @orderBy("title")
  @page(2)
  @count
  Search(q?: string, key?: string, value?: string, owner?: string, dueBefore?: utcDateTime): Case[];

  // L-68: «не равно» по ссылке на сотрудника, которого нет в таблице, — в SQL не отбрасывает строки
  @by(Actor.Clerk)
  @filter("self.status == 'Open' && (!has(self.ownerId) || self.ownerId != input.who)")
  NotOwnedBy(who: string): Case[];

  // L-67: порядок по ключу jsonb — страницу считает Go
  @by(Actor.Clerk)
  @filter("self.status == 'Open'")
  @orderBy("deadlineAt")
  @page(2)
  ByDeadline(): Case[];
}

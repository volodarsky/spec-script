<!-- Сгенерировано из модели (tsp/) и сценариев (spec/) командой node src/render-model.ts. Не редактировать. -->

# Модель системы

Как читать: поля — `так`, параметры команды — *так*, значения — «так». Рядом с названием — имя в коде. Проверки команды — условия, которые должны выполняться; если нет — команда отклоняется с указанной ошибкой. Инварианты — то, что верно всегда. Примеры к каждой команде — сценарии.

**Журнал действий.** Каждая команда записывает в журнал: кто и в какой роли её выполнил, над каким объектом, с каким итогом, какие поля изменились (было → стало), какие события произошли и что создано. Запись делается вместе с изменениями — без записи команда не выполняется. Отказ по правилу тоже записывается. Записи журнала не меняются и не удаляются.

<a id="model-relations"></a>

## Связи агрегатов

Стрелка ведёт от поля к связанному агрегату. Метка `1` означает обязательную ссылку, `0..1` — необязательную, `0..*` — список. Знак × показывает число разных ссылок между двумя агрегатами.

```mermaid
flowchart LR
  %% specscript:concepts
  a0["CaseType"]
  a1["Unit"]
  a2["Staff"]
  a3["Board"]
  a4["Review"]
  a5["Task"]
  a6["Case"]
  a7["WorkCalendar"]
  a8["Link"]
  a9["Region"]
  a10["Period"]
  a11["Probe"]
  a12["Label"]
  a13["Pool"]
  a14["DealExtra"]
  a15["Deal"]
  a16["Ticket"]
  a17["Lot"]
  a18["Meter"]
  a19["Payment"]
  a20["Paper"]
  a21["Box"]
  a22["Shelf"]
  a23["Note"]
  a24["Tag"]
  a25["DictCaseKind"]
  a26["DictChannel"]
  a3 -->|"×2"| a2
  a4 -->|"1"| a6
  a4 -->|"0..1"| a2
  a5 -->|"1"| a6
  a5 -->|"0..1"| a0
  a5 -->|"0..1"| a5
  a5 -->|"0..1"| a4
  a6 -->|"×2"| a1
  a6 -->|"0..1"| a6
  a6 -->|"0..1"| a3
  a6 -->|"0..1"| a2
  a6 -->|"0..1"| a0
  a6 -->|"0..1"| a5
  a6 -->|"1"| a25
  a8 -->|"×2"| a6
  a10 -->|"0..1"| a9
  a10 -->|"0..1"| a10
  a11 -->|"0..1"| a2
  a11 -->|"0..1"| a6
  a11 -->|"0..1"| a11
  a13 -->|"1"| a25
  a14 -->|"1"| a15
  a15 -->|"×2"| a13
  a21 -->|"×3"| a22
  a21 -->|"0..1"| a21
  a23 -->|"×2"| a24
  a24 -->|"0..1"| a24
```

<details class="concept-list"><summary>Поля связей, статусы и хранение</summary>

- <a id="links-casetype"></a>**[CaseType](#casetype)** · [Статусы](#casetype-states) · [`dict_case_type`](schema.md#t-dict_case_type)
  - Нет исходящих ссылок
- <a id="links-unit"></a>**[Unit](#unit)** · [Статусы](#unit-states) · [`unit`](schema.md#t-unit)
  - Нет исходящих ссылок
- <a id="links-staff"></a>**[Staff](#staff)** · [Статусы](#staff-states) · [`staff`](schema.md#t-staff)
  - Нет исходящих ссылок
- <a id="links-board"></a>**[Board](#board)** · [Статусы](#board-states) · [`board`](schema.md#t-board) · [`board_member`](schema.md#t-board_member) (члены) · [`board_role`](schema.md#t-board_role) (роли членов)
  - [Staff](#staff) — experts · expertIds (0..\*), heads · headIds (0..\*)
- <a id="links-review"></a>**[Review](#review)** · [Статусы](#review-states) · [`kno_case`](schema.md#t-kno_case) (поля с префиксом `review_`)
  - [Заявка](#case) — kase · caseId (1)
  - [Staff](#staff) — reviewer · reviewerId (0..1)
- <a id="links-task"></a>**[Task](#task)** · [Статусы](#task-states) · [`task`](schema.md#t-task)
  - [Заявка](#case) — kase · caseId (1)
  - [CaseType](#casetype) — caseType · caseTypeCode (0..1)
  - [Task](#task) — parentTask · parentTaskId (0..1)
  - [Review](#review) — review · reviewId (0..1)
- <a id="links-case"></a>**[Заявка](#case)** · [Статусы](#case-states) · [`kno_case`](schema.md#t-kno_case) (общая таблица) · [`case_unit_ids`](schema.md#t-case_unit_ids) (unitIds)
  - [Unit](#unit) — unit · unitId (0..1), units · unitIds (0..\*)
  - [Заявка](#case) — previous · previousId (0..1)
  - [Board](#board) — board · boardId (0..1)
  - [Staff](#staff) — owner · ownerId (0..1)
  - [CaseType](#casetype) — caseType · caseTypeCode (0..1)
  - [Task](#task) — lastTask · lastTaskId (0..1)
  - [DictCaseKind](#dictcasekind) — kindRow · kind (1)
- <a id="links-workcalendar"></a>**[WorkCalendar](#workcalendar)** · [Статусы](#workcalendar-states) · [`work_calendar`](schema.md#t-work_calendar)
  - Нет исходящих ссылок
- <a id="links-link"></a>**[Link](#link)** · [Статусы](#link-states) · [`link`](schema.md#t-link)
  - [Заявка](#case) — child · childCaseId (1), parent · parentCaseId (1)
- <a id="links-region"></a>**[Region](#region)** · [Статусы](#region-states) · [`region`](schema.md#t-region)
  - Нет исходящих ссылок
- <a id="links-period"></a>**[Period](#period)** · [Статусы](#period-states) · [`period`](schema.md#t-period)
  - [Region](#region) — region · regionId (0..1)
  - [Period](#period) — previous · previousId (0..1)
- <a id="links-probe"></a>**[Probe](#probe)** · [Статусы](#probe-states) · [`probe`](schema.md#t-probe)
  - [Staff](#staff) — owner · ownerId (0..1)
  - [Заявка](#case) — kase · caseId (0..1)
  - [Probe](#probe) — parent · parentId (0..1)
- <a id="links-label"></a>**[Label](#label)** · [Статусы](#label-states) · [`label`](schema.md#t-label)
  - Нет исходящих ссылок
- <a id="links-pool"></a>**[Pool](#pool)** · [Статусы](#pool-states) · [`pool`](schema.md#t-pool)
  - [DictCaseKind](#dictcasekind) — kindRow · kind (1)
- <a id="links-dealextra"></a>**[DealExtra](#dealextra)** · [Статусы](#dealextra-states) · [`deal_extra`](schema.md#t-deal_extra)
  - [Deal](#deal) — deal · dealId (1)
- <a id="links-deal"></a>**[Deal](#deal)** · [Статусы](#deal-states) · [`deal`](schema.md#t-deal)
  - [Pool](#pool) — a · aId (1), b · bId (1)
- <a id="links-ticket"></a>**[Обращение](#ticket)** · [Статусы](#ticket-states) · [`ticket`](schema.md#t-ticket)
  - Нет исходящих ссылок
- <a id="links-lot"></a>**[Lot](#lot)** · [Статусы](#lot-states) · [`lot`](schema.md#t-lot)
  - Нет исходящих ссылок
- <a id="links-meter"></a>**[Meter](#meter)** · [Статусы](#meter-states) · [`meter`](schema.md#t-meter) · [`meter_marks`](schema.md#t-meter_marks) (отметки)
  - Нет исходящих ссылок
- <a id="links-payment"></a>**[Payment](#payment)** · [Статусы](#payment-states) · [`payment`](schema.md#t-payment) · [`payment_history`](schema.md#t-payment_history) (прежние попытки)
  - Нет исходящих ссылок
- <a id="links-paper"></a>**[Документ](#paper)** · [Статусы](#paper-states) · [`paper`](schema.md#t-paper) · [`paper_copies`](schema.md#t-paper_copies) (copies)
  - Нет исходящих ссылок
- <a id="links-box"></a>**[Box](#box)** · [Статусы](#box-states) · [`box`](schema.md#t-box) · [`box_near_ids`](schema.md#t-box_near_ids) (соседние полки) · [`box_items`](schema.md#t-box_items) (вложения)
  - [Shelf](#shelf) — полка · shelfId (1), запасная полка · spareId (0..1), соседние полки · nearIds (0..\*)
  - [Box](#box) — внутри коробки · outerId (0..1)
- <a id="links-shelf"></a>**[Shelf](#shelf)** · [Статусы](#shelf-states) · [`shelf`](schema.md#t-shelf)
  - Нет исходящих ссылок
- <a id="links-note"></a>**[Note](#note)** · [Статусы](#note-states) · [`note`](schema.md#t-note) · [`note_also_ids`](schema.md#t-note_also_ids) (ещё метки)
  - [Tag](#tag) — метка · tagId (1), ещё метки · alsoIds (0..\*)
- <a id="links-tag"></a>**[Tag](#tag)** · [Статусы](#tag-states) · [`tag`](schema.md#t-tag) · [`tag_look`](schema.md#t-tag_look) (часть агрегата) · [`tag_words`](schema.md#t-tag_words) (слова)
  - [Tag](#tag) — входит в · parentId (0..1)
- <a id="links-dictcasekind"></a>**[DictCaseKind](#dictcasekind)** · [Статусы](#dictcasekind-states) · [`dict_case_kind`](schema.md#t-dict_case_kind)
  - Нет исходящих ссылок
- <a id="links-dictchannel"></a>**[Канал связи](#dictchannel)** · [Статусы](#dictchannel-states) · [`dict_channel`](schema.md#t-dict_channel)
  - Нет исходящих ссылок

</details>

<a id="содержание"></a>

## Содержание

- [1. CaseType](#casetype) — Типы заявок — ведёт сотрудник.
   - [1.1. Статусы](#casetype-states)
   - [1.2. Что можно в каждом статусе](#casetype-matrix)
   - [1.3. Команды](#casetype-commands): [Добавить значение](#createcasetype) · [Исправить значение](#updatecasetype) · [Действует / не действует](#setcasetypeactive)
   - [1.4. Представления](#casetype-views): [CaseTypeList](#casetypelist)
   - [1.5. Поля](#casetype-fields)
- [2. Unit](#unit)
   - [2.1. Статусы](#unit-states)
   - [2.2. Что можно в каждом статусе](#unit-matrix)
   - [2.3. Команды](#unit-commands): [CreateUnit](#createunit)
   - [2.4. Поля](#unit-fields)
- [3. Staff](#staff) — Сотрудник: в домене — табельный номер, в базе — суррогатный ключ.
   - [3.1. Статусы](#staff-states)
   - [3.2. Что можно в каждом статусе](#staff-matrix)
   - [3.3. Команды](#staff-commands): [CreateStaff](#createstaff)
   - [3.4. Поля](#staff-fields)
- [4. Board](#board) — Совет: ключ — UUID первичным ключом.
   - [4.1. Статусы](#board-states)
   - [4.2. Что можно в каждом статусе](#board-matrix)
   - [4.3. Команды](#board-commands): [CreateBoard](#createboard) · [AddExpert](#addexpert)
   - [4.4. Представления](#board-views): [BoardsOfExpert](#boardsofexpert)
   - [4.5. Поля](#board-fields)
- [5. Review](#review) — L-66: проверка заявки — одна на заявку; хранится колонками в строке заявки (storage.tables.Review.hostedIn).
   - [5.1. Статусы](#review-states)
   - [5.2. Что можно в каждом статусе](#review-matrix)
   - [5.3. Команды](#review-commands): [FinishReview](#finishreview) · [Rescore](#rescore)
   - [5.4. Представления](#review-views): [ReviewStats](#reviewstats) · [ReviewsDone](#reviewsdone)
   - [5.5. Поля](#review-fields)
- [6. Task](#task)
   - [6.1. Статусы](#task-states)
   - [6.2. Что можно в каждом статусе](#task-matrix)
   - [6.3. Команды](#task-commands): [Annotate](#annotate) · [Finish](#finish) · [Cancel](#cancel)
   - [6.4. Представления](#task-views): [TasksOfCase](#tasksofcase) · [TaskDues](#taskdues) · [FindTasks](#findtasks)
   - [6.5. Поля](#task-fields)
- [7. Заявка](#case) — Заявка: её id получают другие системы.
   - [7.1. Статусы](#case-states)
   - [7.2. Что можно в каждом статусе](#case-matrix)
   - [7.3. Команды](#case-commands): [Open](#open) · [AddTask](#addtask) · [AddTaskTaken](#addtasktaken) · [Remark](#remark) · [Close](#close) · [Plan](#plan) · [Fork](#fork) · [StartReview](#startreview) · [RequestExtension](#requestextension) · [SetKind](#setkind) · [SetChannels](#setchannels) · [Escalate](#escalate) · [Split](#split) · [Archive](#archive) · [SetDeadline](#setdeadline) · [UpdateExtra](#updateextra) · [Retitle](#retitle) · [TakeCase](#takecase) · [OpenWithTasks](#openwithtasks) · [PlanTasks](#plantasks) · [RepeatTasks](#repeattasks) · [ReleaseCase](#releasecase) · [AttachUnit](#attachunit) · [GiveCase](#givecase)
   - [7.4. Представления](#case-views): [CaseFlow](#caseflow) · [Overdue](#overdue) · [HighPriority](#highpriority) · [ClosedSince](#closedsince) · [CasesOfUnit](#casesofunit) · [OwnersOfUnit](#ownersofunit) · [ByOwnerName](#byownername) · [Registry](#registry) · [ByArchived](#byarchived) · [Search](#search) · [NotOwnedBy](#notownedby) · [ByDeadline](#bydeadline)
   - [7.5. Поля](#case-fields)
- [8. WorkCalendar](#workcalendar) — Производственный календарь года: id — год. L-61: правило с рабочими днями — и в allowed.
   - [8.1. Статусы](#workcalendar-states)
   - [8.2. Что можно в каждом статусе](#workcalendar-matrix)
   - [8.3. Команды](#workcalendar-commands): [PublishYear](#publishyear)
   - [8.4. Поля](#workcalendar-fields)
- [9. Link](#link) — Связь «повтор»: новая заявка — повтор прежней.
   - [9.1. Статусы](#link-states)
   - [9.2. Что можно в каждом статусе](#link-matrix)
   - [9.3. Команды](#link-commands) — нет
   - [9.4. Инварианты](#link-invariants)
   - [9.5. Поля](#link-fields)
- [10. Region](#region) — Регион: ключ — код, его задаёт сотрудник.
   - [10.1. Статусы](#region-states)
   - [10.2. Что можно в каждом статусе](#region-matrix)
   - [10.3. Команды](#region-commands): [CreateRegion](#createregion)
   - [10.4. Поля](#region-fields)
- [11. Period](#period) — Отчётный период: ключ — год (колонка `year`).
   - [11.1. Статусы](#period-states)
   - [11.2. Что можно в каждом статусе](#period-matrix)
   - [11.3. Команды](#period-commands): [OpenPeriod](#openperiod) · [RenamePeriod](#renameperiod)
   - [11.4. Представления](#period-views): [PeriodsOfRegion](#periodsofregion)
   - [11.5. Поля](#period-fields)
- [12. Probe](#probe)
   - [12.1. Статусы](#probe-states)
   - [12.2. Что можно в каждом статусе](#probe-matrix)
   - [12.3. Команды](#probe-commands) — нет
   - [12.4. Представления](#probe-views): [P01NoteNot](#p01notenot) · [P02NotNoteEq](#p02notnoteeq) · [P03NoMOrLe](#p03nomorle) · [P04KindIn](#p04kindin) · [P05KindNotIn](#p05kindnotin) · [P06Search](#p06search) · [P07ExtraHas](#p07extrahas) · [P08ExtraNot](#p08extranot) · [P09OwnerNot](#p09ownernot) · [P10NotOpenCase](#p10notopencase) · [P11OptParam](#p11optparam) · [P12DayFlag](#p12dayflag) · [P13Past](#p13past) · [P14NotPrefix](#p14notprefix) · [P17NotMine](#p17notmine) · [P18Mine](#p18mine) · [P19Suffix](#p19suffix) · [P20LowerStart](#p20lowerstart) · [P21Ascii](#p21ascii) · [P22WorkDays](#p22workdays) · [P23AllChildrenFlagged](#p23allchildrenflagged) · [S01Stats](#s01stats) · [S02Weeks](#s02weeks) · [S03Days](#s03days) · [S04Notes](#s04notes) · [S05Owners](#s05owners) · [P15OptFlag](#p15optflag) · [P16FlaggedChild](#p16flaggedchild)
   - [12.5. Поля](#probe-fields)
- [13. Label](#label)
   - [13.1. Статусы](#label-states)
   - [13.2. Что можно в каждом статусе](#label-matrix)
   - [13.3. Команды](#label-commands): [CreateLabel](#createlabel) · [Recolor](#recolor)
   - [13.4. Представления](#label-views): [LabelByName](#labelbyname)
   - [13.5. Поля](#label-fields)
   - [13.6. Вычисляемые поля](#label-derived)
- [14. Pool](#pool)
   - [14.1. Статусы](#pool-states)
   - [14.2. Что можно в каждом статусе](#pool-matrix)
   - [14.3. Команды](#pool-commands): [Load](#load) · [Take](#take) · [Mark](#mark)
   - [14.4. Поля](#pool-fields)
- [15. DealExtra](#dealextra) — Доп. расход сделки — обратная связь (
   - [15.1. Статусы](#dealextra-states)
   - [15.2. Что можно в каждом статусе](#dealextra-matrix)
   - [15.3. Команды](#dealextra-commands) — нет
   - [15.4. Поля](#dealextra-fields)
- [16. Deal](#deal)
   - [16.1. Статусы](#deal-states)
   - [16.2. Что можно в каждом статусе](#deal-matrix)
   - [16.3. Правила](#deal-rules)
   - [16.4. Команды](#deal-commands): [CreateDeal](#createdeal) · [Touch](#touch)
   - [16.5. Представления](#deal-views): [DealStatsByLevel](#dealstatsbylevel) · [DealYear](#dealyear)
   - [16.6. Поля](#deal-fields)
- [17. Обращение](#ticket)
   - [17.1. Статусы](#ticket-states)
   - [17.2. Что можно в каждом статусе](#ticket-matrix)
   - [17.3. Команды](#ticket-commands): [OpenTicket](#openticket) · [Allocate](#allocate) · [Remind](#remind) · [RemindLater](#remindlater) · [ShiftDeadline](#shiftdeadline) · [CloseTicket](#closeticket)
   - [17.4. Представления](#ticket-views): [StaleTickets](#staletickets) · [AllocatedOn](#allocatedon) · [DueWithin](#duewithin)
   - [17.5. Поля](#ticket-fields)
- [18. Lot](#lot) — Партия груза: числа с фиксированной точкой — вес в сотых тонны (6000 = 60,00 т), влажность в десятых процента. Хранятся и считаются целыми: вес партии — вагоны × норма вагона (норма уже в сотых).
   - [18.1. Статусы](#lot-states)
   - [18.2. Что можно в каждом статусе](#lot-matrix)
   - [18.3. Команды](#lot-commands): [CreateLot](#createlot) · [SetMoisture](#setmoisture) · [Ship](#ship)
   - [18.4. Представления](#lot-views): [HeavyLots](#heavylots) · [LotTotals](#lottotals)
   - [18.5. Поля](#lot-fields)
- [19. Meter](#meter) — Счётчик (
   - [19.1. Статусы](#meter-states)
   - [19.2. Что можно в каждом статусе](#meter-matrix)
   - [19.3. Команды](#meter-commands): [InstallMeter](#installmeter) · [Read](#read) · [Report](#report) · [ImportMeter](#importmeter) · [Seal](#seal)
   - [19.4. Представления](#meter-views): [MetersFrom](#metersfrom)
   - [19.5. Инварианты](#meter-invariants)
   - [19.6. Поля](#meter-fields)
- [20. Payment](#payment) — Платёж: действующая попытка — необязательная структура (#22), прежние — списком.
   - [20.1. Статусы](#payment-states)
   - [20.2. Что можно в каждом статусе](#payment-matrix)
   - [20.3. Команды](#payment-commands): [OpenPayment](#openpayment) · [Try](#try) · [Reject](#reject) · [Settle](#settle)
   - [20.4. Представления](#payment-views): [PaymentsFrom](#paymentsfrom) · [QuoteFee](#quotefee) · [InstallmentOf](#installmentof)
   - [20.5. Инварианты](#payment-invariants)
   - [20.6. Поля](#payment-fields)
- [21. Документ](#paper)
   - [21.1. Статусы](#paper-states)
   - [21.2. Что можно в каждом статусе](#paper-matrix)
   - [21.3. Команды](#paper-commands): [AddPaper](#addpaper) · [ReplaceOriginal](#replaceoriginal) · [SetPreview](#setpreview) · [AddCopy](#addcopy) · [SignPaper](#signpaper) · [ErasePaper](#erasepaper)
   - [21.4. Поля](#paper-fields)
- [22. Box](#box) — Коробка: ссылается на полки обычной, необязательной ссылкой, списком и из вложения; на другую коробку — внутри которой стоит.
   - [22.1. Статусы](#box-states)
   - [22.2. Что можно в каждом статусе](#box-matrix)
   - [22.3. Команды](#box-commands): [PutBox](#putbox) · [MoveBox](#movebox) · [DeleteBox](#deletebox)
   - [22.4. Представления](#box-views): [BoxesOf](#boxesof)
   - [22.5. Поля](#box-fields)
- [23. Shelf](#shelf) — Полка архива: её можно удалить, пока на ней не стоят коробки.
   - [23.1. Статусы](#shelf-states)
   - [23.2. Что можно в каждом статусе](#shelf-matrix)
   - [23.3. Команды](#shelf-commands): [PutShelf](#putshelf) · [DeleteShelf](#deleteshelf) · [ClearShelf](#clearshelf) · [CloseShelf](#closeshelf)
   - [23.4. Представления](#shelf-views): [Shelves](#shelves)
   - [23.5. Поля](#shelf-fields)
- [24. Note](#note) — Заметка: тоже стирается; ссылается на метку полем и списком.
   - [24.1. Статусы](#note-states)
   - [24.2. Что можно в каждом статусе](#note-matrix)
   - [24.3. Команды](#note-commands): [AddNote](#addnote) · [RetagNote](#retagnote) · [EraseNote](#erasenote)
   - [24.4. Поля](#note-fields)
- [25. Tag](#tag) — Метка: удаляется из базы физически. Код задаёт сотрудник — после удаления он снова свободен.
   - [25.1. Статусы](#tag-states)
   - [25.2. Что можно в каждом статусе](#tag-matrix)
   - [25.3. Команды](#tag-commands): [AddTag](#addtag) · [EraseTag](#erasetag) · [EraseTagWithNotes](#erasetagwithnotes)
   - [25.4. Представления](#tag-views): [Tags](#tags)
   - [25.5. Поля](#tag-fields)
- [26. DictCaseKind](#dictcasekind) — Виды заявок — системный справочник.
   - [26.1. Статусы](#dictcasekind-states)
   - [26.2. Что можно в каждом статусе](#dictcasekind-matrix)
   - [26.3. Команды](#dictcasekind-commands): [Исправить значение](#updatedictcasekind) · [Действует / не действует](#setdictcasekindactive)
   - [26.4. Представления](#dictcasekind-views): [DictCaseKindList](#dictcasekindlist)
   - [26.5. Поля](#dictcasekind-fields)
- [27. Канал связи](#dictchannel) — Каналы связи с заявителем.
   - [27.1. Статусы](#dictchannel-states)
   - [27.2. Что можно в каждом статусе](#dictchannel-matrix)
   - [27.3. Команды](#dictchannel-commands): [Исправить значение](#updatedictchannel) · [Используется / не используется](#setdictchannelactive)
   - [27.4. Представления](#dictchannel-views): [DictChannelList](#dictchannellist)
   - [27.5. Поля](#dictchannel-fields)
- [28. События](#события): [CaseOpened](#caseopened) · [TaskAdded](#taskadded) · [TaskCancelled](#taskcancelled) · [TaskTaken](#tasktaken) · [CaseClosed](#caseclosed) · [UnitCreated](#unitcreated) · [UnitAttached](#unitattached) · [LotShipped](#lotshipped) · [MeterRead](#meterread) · [PaymentTried](#paymenttried) · [ShelfDeleted](#shelfdeleted) · [BoxDeleted](#boxdeleted) · [TagErased](#tagerased)
- [29. Уведомления](#уведомления)
- [30. Ошибки](#ошибки)
- [31. Перечисления](#перечисления): [CaseTypeStatus](#casetypestatus) · [UnitStatus](#unitstatus) · [StaffStatus](#staffstatus) · [BoardStatus](#boardstatus) · [ReviewStatus](#reviewstatus) · [TaskStatus](#taskstatus) · [CaseStatus](#casestatus) · [OutChannel](#outchannel) · [CaseKind](#casekind) · [InChannel](#inchannel) · [CalendarStatus](#calendarstatus) · [LinkStatus](#linkstatus) · [ProbeStatus](#probestatus) · [LabelStatus](#labelstatus) · [PoolStatus](#poolstatus) · [ExtraStatus](#extrastatus) · [DealStatus](#dealstatus) · [TicketStatus](#ticketstatus) · [LotStatus](#lotstatus) · [MeterStatus](#meterstatus) · [PaymentStatus](#paymentstatus) · [PayMethod](#paymethod) · [PaperStatus](#paperstatus) · [BoxStatus](#boxstatus) · [ShelfStatus](#shelfstatus) · [NoteStatus](#notestatus) · [TagStatus](#tagstatus) · [DictCaseKindStatus](#dictcasekindstatus) · [DictChannelStatus](#dictchannelstatus) · [MeterKind](#meterkind)

<a id="casetype"></a>

## 1. CaseType

Типы заявок — ведёт сотрудник.

**Хранение** — [`dict_case_type`](schema.md#t-dict_case_type)

Статус — `действует`: начальный «действует».

<a id="read-casetype"></a>

**Кто видит по id:** Clerk (правила чтения нет).

**Справочник** (таблица `dict_case_type`): значения добавляет и ведёт участник; код значения — id, после создания не меняется.

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="casetype-states"></a>

### 1.1. Статусы

**Создание:** [Добавить значение](#createcasetype) → «действует». Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status CaseType
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active: Добавить значение
  Active --> Active: Действует / не действует
  Active --> Inactive: Действует / не действует
  Inactive --> Active: Действует / не действует
  Inactive --> Inactive: Действует / не действует
```

Не меняют статус: [Исправить значение](#updatecasetype).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Добавить значение](#createcasetype) | — | действует | сценариев: 1 · [примеры](#transition-casetype-create-casetype-createcasetype-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Действует / не действует](#setcasetypeactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Действует / не действует](#setcasetypeactive) (ветка 2) | не *active* | не действует | сценариев: 1 · [примеры](#transition-casetype-active-setcasetypeactive-inactive) |
| не действует | [Действует / не действует](#setcasetypeactive) (ветка 1) | *active* | действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setcasetypeactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-casetype-create-casetype-createcasetype-else"></a><a id="transition-casetype-create-0"></a>Создание → [Добавить значение](#createcasetype) → «действует»: [Добавить значение справочника — код задаёт сотрудник](scenarios.md#sc-dict-create): Clerk
- <a id="transition-casetype-active-setcasetypeactive-inactive"></a><a id="transition-casetype-1"></a>«действует» → [Действует / не действует](#setcasetypeactive) (ветка 2) → «не действует»: [Сделать неактивным](scenarios.md#sc-dict-deactivate): Clerk

</details>

<a id="casetype-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует»; [Добавить значение](#createcasetype) → «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Добавить значение](#createcasetype), [Исправить значение](#updatecasetype): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="casetype-matrix"></a>

### 1.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatecasetype) | [Действует / не действует](#setcasetypeactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="casetype-commands"></a>

### 1.3. Команды

<a id="createcasetype"></a>

#### Добавить значение · `CreateCaseType`

Добавить значение справочника: код задаётся один раз и не меняется.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /case-types`](api.md#op-createcasetype).
- **Параметры:** *code* (строка; без пробелов по краям), *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *region* (строка, необязательное).
- **Создаёт:** «CaseType» в статусе «действует»; id — *code*.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-casetype-createcasetype-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `регион` ← *region*.
- **Где это видно:**
   - переходы: [создание → действует](#casetype-states "fsm-CaseType-create-0")
   - колонки: [`dict_case_type.title`](schema.md#t-dict_case_type "erc-dict_case_type-title"), [`dict_case_type.sort_order`](schema.md#t-dict_case_type "erc-dict_case_type-sort_order"), [`dict_case_type.description`](schema.md#t-dict_case_type "erc-dict_case_type-description"), [`dict_case_type.valid_from`](schema.md#t-dict_case_type "erc-dict_case_type-valid_from"), [`dict_case_type.valid_to`](schema.md#t-dict_case_type "erc-dict_case_type-valid_to"), [`dict_case_type.region`](schema.md#t-dict_case_type "erc-dict_case_type-region"), [`dict_case_type.is_active`](schema.md#t-dict_case_type "erc-dict_case_type-is_active")
- **Примеры:** [Добавить значение справочника — код задаёт сотрудник](scenarios.md#sc-dict-create)
- **Отказы:** [Такой код уже есть — отказ](scenarios.md#sc-dict-create-dup) (AlreadyExists) · [Код не по формату — отказ](scenarios.md#sc-dict-bad-code) (DictionaryCodeInvalid)

<details class="check-examples op-tables" id="op-tables-casetype-createcasetype"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>dict_case_type</code> — пишет</summary>

- пишет: [`code`](schema.md#t-dict_case_type "erc-dict_case_type-code"), [`is_active`](schema.md#t-dict_case_type "erc-dict_case_type-is_active"), [`title`](schema.md#t-dict_case_type "erc-dict_case_type-title"), [`sort_order`](schema.md#t-dict_case_type "erc-dict_case_type-sort_order"), [`description`](schema.md#t-dict_case_type "erc-dict_case_type-description"), [`valid_from`](schema.md#t-dict_case_type "erc-dict_case_type-valid_from"), [`valid_to`](schema.md#t-dict_case_type "erc-dict_case_type-valid_to"), [`region`](schema.md#t-dict_case_type "erc-dict_case_type-region")
- [вся таблица](schema.md#t-dict_case_type)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-casetype-createcasetype-guard-code-dictionarycodeinvalid"></a><a id="evidence-casetype-createcasetype-guard-0"></a>**input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') → DictionaryCodeInvalid**
  - **Условие выполнено · 2**
    - [Добавить значение справочника — код задаёт сотрудник](scenarios.md#sc-dict-create)
    - [Такой код уже есть — отказ](scenarios.md#sc-dict-create-dup)
  - **Отказ на этом условии · 1**
    - [Код не по формату — отказ](scenarios.md#sc-dict-bad-code)
- <a id="evidence-casetype-createcasetype-guard-dictionaryperiodinvalid"></a><a id="evidence-casetype-createcasetype-guard-1"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 2**
    - [Добавить значение справочника — код задаёт сотрудник](scenarios.md#sc-dict-create)
    - [Такой код уже есть — отказ](scenarios.md#sc-dict-create-dup)
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 7, показаны не полностью · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') | 2: [Добавить значение справочника — код задаёт сотрудник](scenarios.md#sc-dict-create); [Такой код уже есть — отказ](scenarios.md#sc-dict-create-dup) | 1: [Код не по формату — отказ](scenarios.md#sc-dict-bad-code) |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | 2: [Добавить значение справочника — код задаёт сотрудник](scenarios.md#sc-dict-create); [Такой код уже есть — отказ](scenarios.md#sc-dict-create-dup) | — |
| ↳ \!has(input.validFrom) | 2: [Добавить значение справочника — код задаёт сотрудник](scenarios.md#sc-dict-create); [Такой код уже есть — отказ](scenarios.md#sc-dict-create-dup) | — |
| ↳ ↳ has(input.validFrom) | — | 2: [Добавить значение справочника — код задаёт сотрудник](scenarios.md#sc-dict-create); [Такой код уже есть — отказ](scenarios.md#sc-dict-create-dup) |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="updatecasetype"></a>

#### Исправить значение · `UpdateCaseType`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /case-types/{id}/update`](api.md#op-updatecasetype).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *region* (строка, необязательное).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-casetype-updatecasetype-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `регион` ← *region*.
- **Где это видно:**
   - колонки: [`dict_case_type.title`](schema.md#t-dict_case_type "erc-dict_case_type-title"), [`dict_case_type.sort_order`](schema.md#t-dict_case_type "erc-dict_case_type-sort_order"), [`dict_case_type.description`](schema.md#t-dict_case_type "erc-dict_case_type-description"), [`dict_case_type.valid_from`](schema.md#t-dict_case_type "erc-dict_case_type-valid_from"), [`dict_case_type.valid_to`](schema.md#t-dict_case_type "erc-dict_case_type-valid_to"), [`dict_case_type.region`](schema.md#t-dict_case_type "erc-dict_case_type-region")
- **Примеры:** [Изменить значение (и неактивное тоже)](scenarios.md#sc-dict-update)
- **Отказы:** [«Действует по» раньше «действует с» — отказ](scenarios.md#sc-dict-bad-period) (DictionaryPeriodInvalid)

<details class="check-examples op-tables" id="op-tables-casetype-updatecasetype"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** CaseType

<details><summary><code>dict_case_type</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_case_type "erc-dict_case_type-is_active"), [`title`](schema.md#t-dict_case_type "erc-dict_case_type-title"), [`sort_order`](schema.md#t-dict_case_type "erc-dict_case_type-sort_order"), [`description`](schema.md#t-dict_case_type "erc-dict_case_type-description"), [`valid_from`](schema.md#t-dict_case_type "erc-dict_case_type-valid_from"), [`valid_to`](schema.md#t-dict_case_type "erc-dict_case_type-valid_to"), [`region`](schema.md#t-dict_case_type "erc-dict_case_type-region")
- [вся таблица](schema.md#t-dict_case_type)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-casetype-updatecasetype-guard-dictionaryperiodinvalid"></a><a id="evidence-casetype-updatecasetype-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 1**
    - [Изменить значение (и неактивное тоже)](scenarios.md#sc-dict-update)
  - **Отказ на этом условии · 1**
    - [«Действует по» раньше «действует с» — отказ](scenarios.md#sc-dict-bad-period)

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | 1: [Изменить значение (и неактивное тоже)](scenarios.md#sc-dict-update) | 1: [«Действует по» раньше «действует с» — отказ](scenarios.md#sc-dict-bad-period) |
| ↳ \!has(input.validFrom) | — | 2: [«Действует по» раньше «действует с» — отказ](scenarios.md#sc-dict-bad-period); [Изменить значение (и неактивное тоже)](scenarios.md#sc-dict-update) |
| ↳ ↳ has(input.validFrom) | 2: [«Действует по» раньше «действует с» — отказ](scenarios.md#sc-dict-bad-period); [Изменить значение (и неактивное тоже)](scenarios.md#sc-dict-update) | — |
| ↳ \!has(input.validTo) | 1: [Изменить значение (и неактивное тоже)](scenarios.md#sc-dict-update) | 1: [«Действует по» раньше «действует с» — отказ](scenarios.md#sc-dict-bad-period) |
| ↳ ↳ has(input.validTo) | 1: [«Действует по» раньше «действует с» — отказ](scenarios.md#sc-dict-bad-period) | 1: [Изменить значение (и неактивное тоже)](scenarios.md#sc-dict-update) |
| ↳ input.validFrom &lt;= input.validTo | — | 1: [«Действует по» раньше «действует с» — отказ](scenarios.md#sc-dict-bad-period) |

</details>

<a id="setcasetypeactive"></a>

#### Действует / не действует · `SetCaseTypeActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /case-types/{id}/set-case-type-active`](api.md#op-setcasetypeactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#casetype-states "fsm-CaseType-edge-1"), [не действует → действует](#casetype-states "fsm-CaseType-edge-2")
   - колонки: [`dict_case_type.is_active`](schema.md#t-dict_case_type "erc-dict_case_type-is_active")
- **Примеры:** [Сделать неактивным](scenarios.md#sc-dict-deactivate)

<details class="check-examples op-tables" id="op-tables-casetype-setcasetypeactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** CaseType

<details><summary><code>dict_case_type</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_case_type "erc-dict_case_type-is_active")
- [вся таблица](schema.md#t-dict_case_type)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | — | 1: [Сделать неактивным](scenarios.md#sc-dict-deactivate) |
| \!input.active | 1: [Сделать неактивным](scenarios.md#sc-dict-deactivate) | не требуется |
| ↳ input.active | не требуется | 1: [Сделать неактивным](scenarios.md#sc-dict-deactivate) |

</details>

<a id="casetype-views"></a>

### 1.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="casetypelist"></a>

#### CaseTypeList

Все значения справочника — по порядку, затем по коду.

- **Кто:** Clerk, система.
- **Показывает:** casetype, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеры:** [Список значений — по порядку, затем по коду](scenarios.md#sc-dict-list)

<a id="casetype-fields"></a>

### 1.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |
| регион | `region` | строка, необязательное |  |

[↑ к содержанию](#содержание)

<a id="unit"></a>

## 2. Unit

**Хранение** — [`unit`](schema.md#t-unit)

Статус — `status`: начальный «Active».

<a id="read-unit"></a>

**Кто видит по id:** Clerk (правила чтения нет).

**Связанные (только чтение):** `cases` — заявка, у которых `unitIds` содержит id.

<a id="unit-states"></a>

### 2.1. Статусы

**Создание:** [CreateUnit](#createunit) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Unit
  state "Active" as Active
  [*] --> Active: CreateUnit
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [CreateUnit](#createunit) | — | Active | сценариев: 2 · [примеры](#transition-unit-create-unit-createunit-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-unit-create-unit-createunit-else"></a><a id="transition-unit-create-0"></a>Создание → [CreateUnit](#createunit) → «Active»: [Создать подразделение](scenarios.md#sc-unit-create): Clerk; [Новый отдел сразу в заявке — фабрика вызывает команду заявки (после записи отдела, его id — из базы)](scenarios.md#sc-unit-create-attach): Clerk

</details>

<a id="unit-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [CreateUnit](#createunit) → «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="unit-matrix"></a>

### 2.2. Что можно в каждом статусе

Команд над созданной записью нет — таблицы «статус × команда» нет; создание — выше.

<a id="unit-commands"></a>

### 2.3. Команды

<a id="createunit"></a>

#### CreateUnit

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /units`](api.md#op-createunit).
- **Параметры:** *name* (строка), *caseId* (ссылка: заявка, необязательное).
- **Создаёт:** «Unit» в статусе «Active»; id — новый.
- **Меняет:** `name` ← *name*; вызывает: [AttachUnit](#attachunit) (caseId) — если *caseId* указан.
- **События:** [UnitCreated](#unitcreated).
- **Где это видно:**
   - переходы: [создание → Active](#unit-states "fsm-Unit-create-0")
   - колонки: [`unit.name`](schema.md#t-unit "erc-unit-name"), [`unit.status`](schema.md#t-unit "erc-unit-status")
- **Примеры:** [Создать подразделение](scenarios.md#sc-unit-create) · [Новый отдел сразу в заявке — фабрика вызывает команду заявки (после записи отдела, его id — из базы)](scenarios.md#sc-unit-create-attach)
- **Отказы:** [Заявки нет — отдел не создаётся](scenarios.md#sc-unit-create-no-case) (NotFound) · [Пустой код заявки — ошибка ввода, а не «не найдено» (необязательная ссылка, 1.8.0)](scenarios.md#sc-unit-create-empty-case) (InvalidInput) · [Заявка закрыта — вызванная команда отказывает, отдел не создаётся](scenarios.md#sc-unit-create-closed-case) (CaseNotOpen)

<details class="check-examples op-tables" id="op-tables-unit-createunit"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка (`kase`) → Unit (`kase.added`, разделяемо)

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`unit_id`](schema.md#t-kno_case "erc-kno_case-unit_id") → `unit`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>unit</code> — запирает разделяемо, пишет</summary>

- пишет: [`id`](schema.md#t-unit "erc-unit-id"), [`status`](schema.md#t-unit "erc-unit-status"), [`name`](schema.md#t-unit "erc-unit-name")
- [вся таблица](schema.md#t-unit)

</details>

<details><summary><code>case_unit_ids</code> — пишет</summary>

- пишет: [`value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value")
- ссылается: [`case_id`](schema.md#t-case_unit_ids "erc-case_unit_ids-case_id") → `kno_case`, [`value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value") → `unit`
- [вся таблица](schema.md#t-case_unit_ids)

</details>

</details>

<a id="unit-fields"></a>

### 2.4. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| name | `name` | строка |  |

[↑ к содержанию](#содержание)

<a id="staff"></a>

## 3. Staff

Сотрудник: в домене — табельный номер, в базе — суррогатный ключ.

**Хранение** — [`staff`](schema.md#t-staff)

Статус — `status`: начальный «Active».

<a id="read-staff"></a>

**Кто видит по id:** Clerk (правила чтения нет).

**Связанные (только чтение):** `boards` — board, у которых `expertIds` содержит id.

<a id="staff-states"></a>

### 3.1. Статусы

**Создание:** [CreateStaff](#createstaff) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Staff
  state "Active" as Active
  [*] --> Active: CreateStaff
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [CreateStaff](#createstaff) | — | Active | сценариев: 1 · [примеры](#transition-staff-create-staff-createstaff-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-staff-create-staff-createstaff-else"></a><a id="transition-staff-create-0"></a>Создание → [CreateStaff](#createstaff) → «Active»: [Сотрудник — ключ задаёт фабрика (табельный номер)](scenarios.md#sc-key-staff-create): Clerk

</details>

<a id="staff-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [CreateStaff](#createstaff) → «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="staff-matrix"></a>

### 3.2. Что можно в каждом статусе

Команд над созданной записью нет — таблицы «статус × команда» нет; создание — выше.

<a id="staff-commands"></a>

### 3.3. Команды

<a id="createstaff"></a>

#### CreateStaff

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /staffs`](api.md#op-createstaff).
- **Параметры:** *code* (строка), *name* (строка).
- **Создаёт:** «Staff» в статусе «Active»; id — *code*.
- **Меняет:** `name` ← *name*.
- **Где это видно:**
   - переходы: [создание → Active](#staff-states "fsm-Staff-create-0")
   - колонки: [`staff.name`](schema.md#t-staff "erc-staff-name"), [`staff.status`](schema.md#t-staff "erc-staff-status")
- **Примеры:** [Сотрудник — ключ задаёт фабрика (табельный номер)](scenarios.md#sc-key-staff-create)

<details class="check-examples op-tables" id="op-tables-staff-createstaff"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>staff</code> — пишет</summary>

- пишет: [`employee_id`](schema.md#t-staff "erc-staff-employee_id"), [`status`](schema.md#t-staff "erc-staff-status"), [`name`](schema.md#t-staff "erc-staff-name")
- [вся таблица](schema.md#t-staff)

</details>

</details>

<a id="staff-fields"></a>

### 3.4. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| name | `name` | строка |  |

[↑ к содержанию](#содержание)

<a id="board"></a>

## 4. Board

Совет: ключ — UUID первичным ключом.

**Хранение** — [`board`](schema.md#t-board) · [`board_member`](schema.md#t-board_member) (члены) · [`board_role`](schema.md#t-board_role) (роли членов)

Статус — `status`: начальный «Open».

<a id="read-board"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="board-states"></a>

### 4.1. Статусы

**Создание:** [CreateBoard](#createboard) → «Open». Объявленный начальный статус (`@initial`) — «Open».

```mermaid
stateDiagram-v2
  %% specscript:status Board
  state "Open" as Open
  [*] --> Open: CreateBoard
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [CreateBoard](#createboard) | — | Open | сценариев: 1 · [примеры](#transition-board-create-board-createboard-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-board-create-board-createboard-else"></a><a id="transition-board-create-0"></a>Создание → [CreateBoard](#createboard) → «Open»: [Совет — UUID выдаёт код](scenarios.md#sc-key-board-create): Clerk

</details>

<a id="board-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Open»; [CreateBoard](#createboard) → «Open».
- От создания достижимы все статусы: «Open».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="board-matrix"></a>

### 4.2. Что можно в каждом статусе

| Статус | [AddExpert](#addexpert) |
| --- | --- |
| Open | ✓ |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="board-commands"></a>

### 4.3. Команды

<a id="createboard"></a>

#### CreateBoard

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /boards`](api.md#op-createboard).
- **Параметры:** *name* (строка).
- **Создаёт:** «Board» в статусе «Open»; id — новый.
- **Меняет:** `name` ← *name*; `expertIds` ← пусто; `headIds` ← пусто.
- **Где это видно:**
   - переходы: [создание → Open](#board-states "fsm-Board-create-0")
   - колонки: [`board.name`](schema.md#t-board "erc-board-name"), [`board_member.staff_id`](schema.md#t-board_member "erc-board_member-staff_id"), [`board_member.staff_id`](schema.md#t-board_member "erc-board_member-staff_id"), [`board.status`](schema.md#t-board "erc-board-status")
- **Примеры:** [Совет — UUID выдаёт код](scenarios.md#sc-key-board-create)

<details class="check-examples op-tables" id="op-tables-board-createboard"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>board</code> — пишет</summary>

- пишет: [`id`](schema.md#t-board "erc-board-id"), [`status`](schema.md#t-board "erc-board-status"), [`name`](schema.md#t-board "erc-board-name")
- [вся таблица](schema.md#t-board)

</details>

<details><summary><code>board_member</code> — пишет</summary>

- пишет: [`staff_id`](schema.md#t-board_member "erc-board_member-staff_id")
- ссылается: [`board_id`](schema.md#t-board_member "erc-board_member-board_id") → `board`
- [вся таблица](schema.md#t-board_member)

</details>

</details>

<a id="addexpert"></a>

#### AddExpert

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /boards/{id}/add-expert`](api.md#op-addexpert).
- **Параметры:** *staffId* (ссылка: staff).
- **Когда:** «Open» — статус не меняется.
- **Меняет:** `expertIds` ← `expertIds` + {*staffId*}.
- **Где это видно:**
   - колонки: [`board_member.staff_id`](schema.md#t-board_member "erc-board_member-staff_id")
- **Примеры:** [Эксперт совета — ссылка на сотрудника в членстве; сотрудника из образца нет в given](scenarios.md#sc-key-board-add-expert)

<details class="check-examples op-tables" id="op-tables-board-addexpert"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Board

<details><summary><code>board</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-board "erc-board-status")
- [вся таблица](schema.md#t-board)

</details>

<details><summary><code>board_member</code> — пишет</summary>

- пишет: [`staff_id`](schema.md#t-board_member "erc-board_member-staff_id")
- ссылается: [`board_id`](schema.md#t-board_member "erc-board_member-board_id") → `board`
- [вся таблица](schema.md#t-board_member)

</details>

</details>

<a id="board-views"></a>

### 4.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="boardsofexpert"></a>

#### BoardsOfExpert

- **Кто:** Clerk.
- **Параметры:** *staffId* (строка).
- **Показывает:** board, где *staffId* ∈ `expertIds`.
- **Порядок:** `id`.
- **Примеры:** [Советы эксперта](scenarios.md#sc-key-boards-of-expert)

<a id="board-fields"></a>

### 4.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| name | `name` | строка |  |
| expertIds | `expertIds` | список: ссылка: staff |  |
| headIds | `headIds` | список: ссылка: staff |  |

[↑ к содержанию](#содержание)

<a id="review"></a>

## 5. Review

L-66: проверка заявки — одна на заявку; хранится колонками в строке заявки (storage.tables.Review.hostedIn).

**Хранение** — [`kno_case`](schema.md#t-kno_case) (поля с префиксом `review_`)

Статус — `status`: начальный «Open», конечные «Done».

<a id="read-review"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="review-states"></a>

### 5.1. Статусы

**Создание:** [Заявка: StartReview](#startreview) (создаёт другой агрегат) → «Open». Объявленный начальный статус (`@initial`) — «Open».

```mermaid
stateDiagram-v2
  %% specscript:status Review
  state "Open" as Open
  state "Done" as Done
  [*] --> Open: Заявка: StartReview
  Open --> Done: FinishReview
  Done --> [*]
```

Не меняют статус: [Rescore](#rescore).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Заявка: StartReview](#startreview) (создаёт другой агрегат) | — | Open | сценариев: 1 · [примеры](#transition-review-create-case-startreview-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| Open | [FinishReview](#finishreview) | — | Done | сценариев: 1 · [примеры](#transition-review-open-finishreview-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-review-create-case-startreview-else"></a><a id="transition-review-create-0"></a>Создание → [Заявка: StartReview](#startreview) → «Open»: [Проверка заявки — одна на заявку](scenarios.md#sc-l66-start-review): Clerk
- <a id="transition-review-open-finishreview-else"></a><a id="transition-review-0"></a>«Open» → [FinishReview](#finishreview) → «Done»: [Завершить проверку](scenarios.md#sc-l66-finish-review): Clerk

</details>

<a id="review-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Open»; [Заявка: StartReview](#startreview) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «Open», «Done».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="review-matrix"></a>

### 5.2. Что можно в каждом статусе

| Статус | [FinishReview](#finishreview) | [Rescore](#rescore) |
| --- | --- | --- |
| Open | → Done | ✓ |
| Done | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="review-commands"></a>

### 5.3. Команды

<a id="finishreview"></a>

#### FinishReview

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /reviews/{id}/finish`](api.md#op-finishreview).
- **Параметры:** *note* (строка).
- **Когда:** «Open» → «Done».
- **Отказ по статусу:** «Done» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** `вывод` ← *note*.
- **Где это видно:**
   - переходы: [Open → Done](#review-states "fsm-Review-edge-0")
   - колонки: [`kno_case.review_note`](schema.md#t-kno_case "erc-kno_case-review_note"), [`kno_case.review_status`](schema.md#t-kno_case "erc-kno_case-review_status")
- **Примеры:** [Завершить проверку](scenarios.md#sc-l66-finish-review)

<details class="check-examples op-tables" id="op-tables-review-finishreview"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Review

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`review_status`](schema.md#t-kno_case "erc-kno_case-review_status"), [`review_note`](schema.md#t-kno_case "erc-kno_case-review_note")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<a id="rescore"></a>

#### Rescore

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /reviews/{id}/rescore`](api.md#op-rescore).
- **Параметры:** *score* (целое).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Done» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** `оценка` ← *score*.
- **Где это видно:**
   - колонки: [`kno_case.review_score`](schema.md#t-kno_case "erc-kno_case-review_score")
- **Примеры:** [Переоценить проверку](scenarios.md#sc-l66-rescore)

<details class="check-examples op-tables" id="op-tables-review-rescore"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Review

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`review_status`](schema.md#t-kno_case "erc-kno_case-review_status"), [`review_score`](schema.md#t-kno_case "erc-kno_case-review_score")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<a id="review-views"></a>

### 5.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="reviewstats"></a>

#### ReviewStats

- **Кто:** Clerk.
- **Показывает:** review — все.
- **Порядок:** `id`.
- **Сводка** (ReviewStatsRow) — группы:
   - status `status` ← `status`

   Итоги по группе:
   - reviews `reviews` ← сколько записей
   - total `total` ← сумма `оценка`
   - best `best` ← наибольшее `оценка`
   - worst `worst` ← наименьшее `оценка`
   - medianScore `medianScore` ← медиана `оценка`
- **Примеры:** [Сводка проверок — количество, сумма, лучшая и худшая оценка](scenarios.md#sc-l74-review-stats)

<a id="reviewsdone"></a>

#### ReviewsDone

- **Кто:** Clerk.
- **Показывает:** review, где `status` = «Done».
- **Порядок:** `начата`, `id`.
- **Примеры:** [Завершённые проверки](scenarios.md#sc-l66-reviews-done)

<a id="review-fields"></a>

### 5.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| caseId | `caseId` | ссылка: заявка, **уникально** (иначе [ReviewExists](#reviewexists)) |  |
| оценка | `score` | целое |  |
| начата | `startedOn` | дата |  |
| вывод | `note` | строка, необязательное |  |
| reviewerId | `reviewerId` | ссылка: staff, необязательное |  |

[↑ к содержанию](#содержание)

<a id="task"></a>

## 6. Task

**Хранение** — [`task`](schema.md#t-task)

Статус — `status`: начальный «New», конечные «Done», «Cancelled».

<a id="read-task"></a>

**Кто видит по id:** Clerk (правила чтения нет). **Примеры:** [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие — шаг 4](scenarios.md#sc-l112-case-flow.4)

<a id="task-states"></a>

### 6.1. Статусы

**Создание:** [Заявка: AddTask](#addtask) (создаёт другой агрегат) → «New»; [Заявка: AddTaskTaken](#addtasktaken) (создаёт другой агрегат) → «New»; [Заявка: Remark](#remark) (создаёт другой агрегат) → «New» — если *urgent*; [Заявка: Plan](#plan) (создаёт другой агрегат) → «New»; [Заявка: Plan](#plan) (создаёт другой агрегат) → «New»; [Заявка: Fork](#fork) (создаёт другой агрегат) → «New»; [Заявка: Escalate](#escalate) (создаёт другой агрегат) → «New» — если `previousId` указан; [Заявка: Escalate](#escalate) (создаёт другой агрегат) → «New» — если иначе; [Заявка: Split](#split) (создаёт другой агрегат) → «New»; [Заявка: OpenWithTasks](#openwithtasks) (создаёт другой агрегат) → «New» — если item.`note` ≠ пусто; [Заявка: PlanTasks](#plantasks) (создаёт другой агрегат) → «New»; [Заявка: RepeatTasks](#repeattasks) (создаёт другой агрегат) → «New» — если item.`status` = «Done». Объявленный начальный статус (`@initial`) — «New».

```mermaid
stateDiagram-v2
  %% specscript:status Task
  state "New" as New
  state "Done" as Done
  state "Cancelled" as Cancelled
  [*] --> New: Заявка: AddTask, Заявка: AddTaskTaken, Заявка: Remark, Заявка: Plan, Заявка: Fork, Заявка: Escalate, Заявка: Split, Заявка: OpenWithTasks, Заявка: PlanTasks, Заявка: RepeatTasks
  New --> Done: Finish
  New --> Cancelled: Cancel
  Done --> [*]
  Cancelled --> [*]
```

Не меняют статус: [Annotate](#annotate).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Заявка: AddTask](#addtask) (создаёт другой агрегат) | — | New | сценариев: 5 · [примеры](#transition-task-create-case-addtask-else) |
| [Заявка: AddTaskTaken](#addtasktaken) (создаёт другой агрегат) | — | New | сценариев: 1 · [примеры](#transition-task-create-case-addtasktaken-else) |
| [Заявка: Remark](#remark) (создаёт другой агрегат) (ветка 1) | *urgent* | New | сценариев: 1 · [примеры](#transition-task-create-case-remark-same) |
| [Заявка: Plan](#plan) (создаёт другой агрегат) | — | New | сценариев: 1 · [примеры](#transition-task-create-case-plan-else) |
| [Заявка: Plan](#plan) (создаёт другой агрегат) | — | New | сценариев: 1 · [примеры](#transition-task-create-case-plan-else-2) |
| [Заявка: Fork](#fork) (создаёт другой агрегат) | — | New | сценариев: 1 · [примеры](#transition-task-create-case-fork-else) |
| [Заявка: Escalate](#escalate) (создаёт другой агрегат) (ветка 1) | `previousId` указан | New | сценариев: 1 · [примеры](#transition-task-create-case-escalate-same) |
| [Заявка: Escalate](#escalate) (создаёт другой агрегат) (ветка 2) | иначе | New | сценариев: 1 · [примеры](#transition-task-create-case-escalate-else) |
| [Заявка: Split](#split) (создаёт другой агрегат) | — | New | сценариев: 2 · [примеры](#transition-task-create-case-split-else) |
| [Заявка: OpenWithTasks](#openwithtasks) (создаёт другой агрегат) | item.`note` ≠ пусто | New | сценариев: 1 · [примеры](#transition-task-create-case-openwithtasks-else) |
| [Заявка: PlanTasks](#plantasks) (создаёт другой агрегат) | — | New | сценариев: 1 · [примеры](#transition-task-create-case-plantasks-else) |
| [Заявка: RepeatTasks](#repeattasks) (создаёт другой агрегат) | item.`status` = «Done» | New | сценариев: 1 · [примеры](#transition-task-create-case-repeattasks-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| New | [Finish](#finish) | — | Done | сценариев: 7 · [примеры](#transition-task-new-finish-else) |
| New | [Cancel](#cancel) | — | Cancelled | сценариев: 3 · [примеры](#transition-task-new-cancel-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-task-create-case-addtask-else"></a><a id="transition-task-create-0"></a>Создание → [Заявка: AddTask](#addtask) → «New»: [Подзадача — id выдаёт база (число), ссылка на заявку — по её UUID](scenarios.md#sc-add-task-ok): Clerk; [(проверка инструмента) срок подзадачи — меньше суток от времени команды — второе уведомление «срочно» (now в @notify)](scenarios.md#sc-l77-add-task-urgent): Clerk; [Подзадача получает тип заявки — значения справочника в given нет](scenarios.md#sc-l35-dict-copy): Clerk; [Срок подзадачи — конец дня по Москве, а не дата из параметра](scenarios.md#sc-l46-create-set): Clerk; [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие](scenarios.md#sc-l112-case-flow): [шаг 1](scenarios.md#sc-l112-case-flow.1) — Clerk
- <a id="transition-task-create-case-addtasktaken-else"></a><a id="transition-task-create-1"></a>Создание → [Заявка: AddTaskTaken](#addtasktaken) → «New»: [Подзадачу сразу взяли — уведомление о ней не отправляется](scenarios.md#sc-l72-add-task-taken): Clerk
- <a id="transition-task-create-case-remark-same"></a><a id="transition-task-create-2"></a>Создание → [Заявка: Remark](#remark) (ветка 1) → «New»: [Срочное замечание создаёт подзадачу](scenarios.md#sc-l46-remark-urgent): Clerk
- <a id="transition-task-create-case-plan-else"></a><a id="transition-task-create-3"></a>Создание → [Заявка: Plan](#plan) → «New»: [Работа и её проверка — проверка ссылается на работу, созданную в той же ветке](scenarios.md#sc-l51-plan): Clerk
- <a id="transition-task-create-case-plan-else-2"></a><a id="transition-task-create-4"></a>Создание → [Заявка: Plan](#plan) → «New»: [Работа и её проверка — проверка ссылается на работу, созданную в той же ветке](scenarios.md#sc-l51-plan): Clerk
- <a id="transition-task-create-case-fork-else"></a><a id="transition-task-create-5"></a>Создание → [Заявка: Fork](#fork) → «New»: [Два @creates — создаются оба, по порядку](scenarios.md#sc-l59-fork): Clerk
- <a id="transition-task-create-case-escalate-same"></a><a id="transition-task-create-6"></a>Создание → [Заявка: Escalate](#escalate) (ветка 1) → «New»: [Эскалация связанной заявки — подзадача и связь с прежней](scenarios.md#sc-l49-escalate-linked): Clerk
- <a id="transition-task-create-case-escalate-else"></a><a id="transition-task-create-7"></a>Создание → [Заявка: Escalate](#escalate) (ветка 2) → «New»: [Эскалация без прежней заявки — только подзадача (общий @creates — в каждой ветке)](scenarios.md#sc-l49-escalate): Clerk
- <a id="transition-task-create-case-split-else"></a><a id="transition-task-create-8"></a>Создание → [Заявка: Split](#split) → «New»: [Список созданных — подзадача и связь, по порядку](scenarios.md#sc-l49-split-linked): Clerk; [Список созданных — связь по условию не создаётся](scenarios.md#sc-l49-split): Clerk
- <a id="transition-task-create-case-openwithtasks-else"></a><a id="transition-task-create-9"></a>Создание → [Заявка: OpenWithTasks](#openwithtasks) → «New»: [Заявка сразу с подзадачами — по одной на строку, пустая строка пропущена (createsEach)](scenarios.md#sc-with-tasks-ok): System
- <a id="transition-task-create-case-plantasks-else"></a><a id="transition-task-create-10"></a>Создание → [Заявка: PlanTasks](#plantasks) → «New»: [Подзадачи списком](scenarios.md#sc-plan-tasks-ok): Clerk
- <a id="transition-task-create-case-repeattasks-else"></a><a id="transition-task-create-11"></a>Создание → [Заявка: RepeatTasks](#repeattasks) → «New»: [Повторяются только выполненные подзадачи](scenarios.md#sc-repeat-tasks-ok): Clerk
- <a id="transition-task-new-finish-else"></a><a id="transition-task-0"></a>«New» → [Finish](#finish) → «Done»: [Завершить подзадачу открытой заявки](scenarios.md#sc-finish-ok): Clerk; [(проверка инструмента) нечисловой id отклоняется](scenarios.md#sc-given-bad-id): Clerk; [Заявка ссылается на подзадачу, подзадача — на заявку](scenarios.md#sc-l34-cycle): Clerk; [Две подзадачи одной заявки, сама заявка — после них](scenarios.md#sc-l34-dangling-then-given): Clerk; [Заявка ссылается на совет (UUID) и на сотрудника (суррогатный ключ)](scenarios.md#sc-key-case-refs): Clerk; [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие](scenarios.md#sc-l112-case-flow): [шаг 3](scenarios.md#sc-l112-case-flow.3) — Clerk; [(проверка инструмента) гарантии в шагах — как перед шагом; отказ с unchanged](scenarios.md#sc-l113-flow-guarantees): [шаг 1](scenarios.md#sc-l113-flow-guarantees.1) — Clerk
- <a id="transition-task-new-cancel-else"></a><a id="transition-task-1"></a>«New» → [Cancel](#cancel) → «Cancelled»: [Закрыть — новые подзадачи отменяются; момент закрытия — время команды](scenarios.md#sc-close-ok): вложенный вызов (инициатор — Clerk); [Подзадача ссылается на заявку, которой нет в given](scenarios.md#sc-l34-dangling): System; [(проверка инструмента) гарантии — порядок событий с вложенным вызовом, неизменные поля, запись целиком и остальные записи](scenarios.md#sc-l113-close-guarantees): вложенный вызов (инициатор — Clerk)

</details>

<a id="task-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «New»; [Заявка: AddTask](#addtask) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: AddTaskTaken](#addtasktaken) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: Remark](#remark) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: Plan](#plan) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: Fork](#fork) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: Escalate](#escalate) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: Split](#split) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: OpenWithTasks](#openwithtasks) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: PlanTasks](#plantasks) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: RepeatTasks](#repeattasks) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «New», «Done», «Cancelled».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Finish](#finish): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="task-matrix"></a>

### 6.2. Что можно в каждом статусе

| Статус | [Annotate](#annotate) | [Finish](#finish) | [Cancel](#cancel) |
| --- | --- | --- | --- |
| New | ✓ | → Done | → Cancelled |
| Done | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) |
| Cancelled | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="task-commands"></a>

### 6.3. Команды

<a id="annotate"></a>

#### Annotate

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Заявка: Retitle](#retitle).
- **Параметры:** *note* (строка).
- **Когда:** «New» — статус не меняется.
- **Отказ по статусу:** «Done», «Cancelled» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** `note` ← *note*.
- **Где это видно:**
   - колонки: [`task.attrs`](schema.md#t-task "erc-task-attrs")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-task-annotate"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Task

<details><summary><code>task</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-task "erc-task-status"), [`attrs`](schema.md#t-task "erc-task-attrs")
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="finish"></a>

#### Finish

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tasks/{id}/finish`](api.md#op-finish).
- **Когда:** «New» → «Done».
- **Отказ по статусу:** «Done», «Cancelled» — [RecordClosed](#recordclosed) (конечные).
- **Проверки:**
   1. `kase.status` = «Open» — иначе [CaseNotOpen](#casenotopen) · [Сценарии](#evidence-task-finish-guard-casenotopen)
- **Где это видно:**
   - переходы: [New → Done](#task-states "fsm-Task-edge-0")
   - колонки: [`task.status`](schema.md#t-task "erc-task-status")
- **Примеры:** [Завершить подзадачу открытой заявки](scenarios.md#sc-finish-ok) · [(проверка инструмента) нечисловой id отклоняется](scenarios.md#sc-given-bad-id) · [Заявка ссылается на подзадачу, подзадача — на заявку](scenarios.md#sc-l34-cycle) · [Две подзадачи одной заявки, сама заявка — после них](scenarios.md#sc-l34-dangling-then-given) · [Заявка ссылается на совет (UUID) и на сотрудника (суррогатный ключ)](scenarios.md#sc-key-case-refs) · [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие — шаг 3](scenarios.md#sc-l112-case-flow.3) · [(проверка инструмента) гарантии в шагах — как перед шагом; отказ с unchanged — шаг 1](scenarios.md#sc-l113-flow-guarantees.1)
- **Отказы:** [Заявка закрыта — отказ](scenarios.md#sc-finish-closed) (CaseNotOpen)

<details class="check-examples op-tables" id="op-tables-task-finish"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Task

<details><summary><code>task</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-task "erc-task-status")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

<details><summary><code>kno_case</code> — читает без блокировки</summary>

- читает без блокировки: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-task-finish-guard-casenotopen"></a><a id="evidence-task-finish-guard-0"></a>**kase.status == 'Open' → CaseNotOpen**
  - **Условие выполнено · 7**
    - [Завершить подзадачу открытой заявки](scenarios.md#sc-finish-ok)
    - [(проверка инструмента) нечисловой id отклоняется](scenarios.md#sc-given-bad-id)
    - [Заявка ссылается на совет (UUID) и на сотрудника (суррогатный ключ)](scenarios.md#sc-key-case-refs)
    - [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие](scenarios.md#sc-l112-case-flow) · [шаг 3](scenarios.md#sc-l112-case-flow.3)
    - [(проверка инструмента) гарантии в шагах — как перед шагом; отказ с unchanged](scenarios.md#sc-l113-flow-guarantees) · [шаг 1](scenarios.md#sc-l113-flow-guarantees.1)
    - [Заявка ссылается на подзадачу, подзадача — на заявку](scenarios.md#sc-l34-cycle)
    - [Две подзадачи одной заявки, сама заявка — после них](scenarios.md#sc-l34-dangling-then-given)
  - **Отказ на этом условии · 1**
    - [Заявка закрыта — отказ](scenarios.md#sc-finish-closed)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| kase.status == 'Open' | 7: [Завершить подзадачу открытой заявки](scenarios.md#sc-finish-ok); [(проверка инструмента) нечисловой id отклоняется](scenarios.md#sc-given-bad-id); … | 1: [Заявка закрыта — отказ](scenarios.md#sc-finish-closed) |

</details>

<a id="cancel"></a>

#### Cancel

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Заявка: Close](#close).
- **Когда:** «New» → «Cancelled».
- **Отказ по статусу:** «Done», «Cancelled» — [RecordClosed](#recordclosed) (конечные).
- **События:** [TaskCancelled](#taskcancelled).
- **Где это видно:**
   - переходы: [New → Cancelled](#task-states "fsm-Task-edge-1")
   - колонки: [`task.status`](schema.md#t-task "erc-task-status")
- **Примеры:** [Подзадача ссылается на заявку, которой нет в given](scenarios.md#sc-l34-dangling)

<details class="check-examples op-tables" id="op-tables-task-cancel"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Task

<details><summary><code>task</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-task "erc-task-status")
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="task-views"></a>

### 6.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="tasksofcase"></a>

#### TasksOfCase

- **Кто:** Clerk.
- **Параметры:** *caseId* (строка).
- **Показывает:** task, где `caseId` = *caseId*.
- **Порядок:** `note`, `id`.
- **Примеры:** [Подзадачи заявки](scenarios.md#sc-tasks-of-case) · [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие — шаг 2](scenarios.md#sc-l112-case-flow.2)

<a id="taskdues"></a>

#### TaskDues

- **Кто:** Clerk.
- **Параметры:** *caseId* (строка).
- **Показывает:** по одному на каждый «Task», где `caseId` = *caseId*.
- **Состав** (TaskDue):
   - note `note` ← `note`
   - dueOn `dueOn` ← `срок`
- **Порядок:** `note`, `id`.
- **Примеры:** [Момент в элементах проекции — в любом поясе](scenarios.md#sc-l46-items-moment)

<a id="findtasks"></a>

#### FindTasks

- **Кто:** Clerk.
- **Параметры:** *q* (строка, необязательное).
- **Показывает:** task, где *q* не указан **или** все слова *q* есть в "`note` `kase.название`" в нижнем регистре.
- **Порядок:** `note`, `id`.
- **Счётчик:** сколько записей подходит.
- **Примеры:** [(проверка инструмента) поиск по словам — все слова запроса в заметке или названии заявки, порядок и регистр не важны](scenarios.md#sc-tasks-find-words) · [(проверка инструмента) поиск по словам — слова нет нигде](scenarios.md#sc-tasks-find-words-none)

<a id="task-fields"></a>

### 6.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| caseId | `caseId` | ссылка: заявка |  |
| note | `note` | строка |  |
| caseTypeCode | `caseTypeCode` | ссылка: casetype, необязательное |  |
| срок | `dueOn` | момент (дата и время) |  |
| версия | `versionNo` | целое, необязательное |  |
| parentTaskId | `parentTaskId` | ссылка: task, необязательное |  |
| reviewId | `reviewId` | ссылка: review, необязательное |  |

[↑ к содержанию](#содержание)

<a id="case"></a>

## 7. Заявка · `Case`

Заявка: её id получают другие системы.

**Хранение** — [`kno_case`](schema.md#t-kno_case) (общая таблица) · [`case_unit_ids`](schema.md#t-case_unit_ids) (unitIds)

Статус — `status`: начальный «Open», конечные «Closed».

<a id="read-case"></a>

**Кто видит по id:** Clerk (правила чтения нет).

**Не повторяется:** `название` + `inChannel` + `kind` + `unitId` — среди тех, где `unitId` указан; иначе — [DuplicateCase](#duplicatecase).

**Связанные (только чтение):** `tasks` — task, у которых `caseId` = id; `reviews` — review, у которых `caseId` = id.

<a id="case-states"></a>

### 7.1. Статусы

**Создание:** [Open](#open) → «Open»; [OpenWithTasks](#openwithtasks) → «Open». Объявленный начальный статус (`@initial`) — «Open».

```mermaid
stateDiagram-v2
  %% specscript:status Case
  state "Open" as Open
  state "Closed" as Closed
  [*] --> Open: Open, OpenWithTasks
  Open --> Closed: Close
  Closed --> [*]
```

Не меняют статус: [AddTask](#addtask), [AddTaskTaken](#addtasktaken), [Fork](#fork), [StartReview](#startreview), [SetKind](#setkind), [SetChannels](#setchannels), [Archive](#archive), [SetDeadline](#setdeadline), [UpdateExtra](#updateextra), [TakeCase](#takecase), [ReleaseCase](#releasecase), [GiveCase](#givecase).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Open](#open) | — | Open | сценариев: 4 · [примеры](#transition-case-create-case-open-else) |
| [OpenWithTasks](#openwithtasks) | — | Open | сценариев: 2 · [примеры](#transition-case-create-case-openwithtasks-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| Open | [Close](#close) | — | Closed | сценариев: 5 · [примеры](#transition-case-open-close-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-case-create-case-open-else"></a><a id="transition-case-create-0"></a>Создание → [Open](#open) → «Open»: [Открыть заявку — id выдаёт код (UUID)](scenarios.md#sc-open-ok): Clerk; [Номера заявок из given заняты — новая получает следующий](scenarios.md#sc-l34-number-next): Clerk; [Повтор — фабрика создаёт связь, если указано предыдущее обращение](scenarios.md#sc-l36-repeat): Clerk; [Без предыдущего обращения связи нет](scenarios.md#sc-l36-no-repeat): Clerk
- <a id="transition-case-create-case-openwithtasks-else"></a><a id="transition-case-create-1"></a>Создание → [OpenWithTasks](#openwithtasks) → «Open»: [Заявка сразу с подзадачами — по одной на строку, пустая строка пропущена (createsEach)](scenarios.md#sc-with-tasks-ok): System; [Пустой список — только заявка](scenarios.md#sc-with-tasks-none): System
- <a id="transition-case-open-close-else"></a><a id="transition-case-0"></a>«Open» → [Close](#close) → «Closed»: [Закрыть — новые подзадачи отменяются; момент закрытия — время команды](scenarios.md#sc-close-ok): Clerk; [Момент закрытия — время команды (в поясе сценария)](scenarios.md#sc-time-close-at): Clerk; [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие](scenarios.md#sc-l112-case-flow): [шаг 5](scenarios.md#sc-l112-case-flow.5) — Clerk; [(проверка инструмента) гарантии — порядок событий с вложенным вызовом, неизменные поля, запись целиком и остальные записи](scenarios.md#sc-l113-close-guarantees): Clerk; [(проверка инструмента) гарантии в шагах — как перед шагом; отказ с unchanged](scenarios.md#sc-l113-flow-guarantees): [шаг 2](scenarios.md#sc-l113-flow-guarantees.2) — Clerk

</details>

<a id="case-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Open»; [Open](#open) → «Open»; [OpenWithTasks](#openwithtasks) → «Open».
- От создания достижимы все статусы: «Open», «Closed».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Close](#close), [RequestExtension](#requestextension), [SetKind](#setkind), [SetChannels](#setchannels), [Archive](#archive), [UpdateExtra](#updateextra), [ReleaseCase](#releasecase), [AttachUnit](#attachunit): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="case-matrix"></a>

### 7.2. Что можно в каждом статусе

| Статус | [AddTask](#addtask) | [AddTaskTaken](#addtasktaken) | [Remark](#remark) | [Close](#close) | [Plan](#plan) | [Fork](#fork) | [StartReview](#startreview) | [RequestExtension](#requestextension) | [SetKind](#setkind) | [SetChannels](#setchannels) | [Escalate](#escalate) | [Split](#split) | [Archive](#archive) | [SetDeadline](#setdeadline) | [UpdateExtra](#updateextra) | [Retitle](#retitle) | [TakeCase](#takecase) | [PlanTasks](#plantasks) | [RepeatTasks](#repeattasks) | [ReleaseCase](#releasecase) | [AttachUnit](#attachunit) | [GiveCase](#givecase) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Open | ✓ | ✓ | ✓ | → Closed | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ CaseNotClosed | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Closed | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✓ | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ CaseNotOpen | ✗ CaseNotOpen | ✗ CaseNotOpen | ✗ CaseNotOpen | ✗ RecordClosed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="case-commands"></a>

### 7.3. Команды

<a id="open"></a>

#### Open

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases`](api.md#op-open).
- **Параметры:** *title* (строка), *unitId* (ссылка: unit, необязательное), *unitIds* (список: строка), *tags* (список: строка), *previousId* (строка, необязательное), *caseTypeCode* (ссылка: casetype, необязательное), *kind* ([CaseKind](#casekind)), *inChannel* ([InChannel](#inchannel)), *outChannel* ([OutChannel](#outchannel), необязательное).
- **Создаёт:** «Заявка» в статусе «Open»; id — новый.
- **Меняет:** `название` ← *title*; `unitId` ← *unitId*; `unitIds` ← *unitIds*; `tags` ← *tags*; `previousId` ← *previousId*; `caseTypeCode` ← *caseTypeCode*; `kind` ← *kind*; `inChannel` ← *inChannel*; `outChannel` ← *outChannel*; создаёт: link в статусе «Active» (`childCaseId` ← `id`, `parentCaseId` ← `previousId`) — если `previousId` указан.
- **События:** [CaseOpened](#caseopened).
- **Где это видно:**
   - переходы: [создание → Open](#case-states "fsm-Case-create-0")
   - колонки: [`kno_case.title`](schema.md#t-kno_case "erc-kno_case-title"), [`kno_case.unit_id`](schema.md#t-kno_case "erc-kno_case-unit_id"), [`case_unit_ids.value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value"), [`kno_case.tags`](schema.md#t-kno_case "erc-kno_case-tags"), [`kno_case.previous_id`](schema.md#t-kno_case "erc-kno_case-previous_id"), [`kno_case.extra`](schema.md#t-kno_case "erc-kno_case-extra"), [`kno_case.kind`](schema.md#t-kno_case "erc-kno_case-kind"), [`kno_case.in_channel`](schema.md#t-kno_case "erc-kno_case-in_channel"), [`kno_case.extra`](schema.md#t-kno_case "erc-kno_case-extra"), [`kno_case.status`](schema.md#t-kno_case "erc-kno_case-status")
- **Примеры:** [Открыть заявку — id выдаёт код (UUID)](scenarios.md#sc-open-ok) · [Номера заявок из given заняты — новая получает следующий](scenarios.md#sc-l34-number-next) · [Повтор — фабрика создаёт связь, если указано предыдущее обращение](scenarios.md#sc-l36-repeat) · [Без предыдущего обращения связи нет](scenarios.md#sc-l36-no-repeat)
- **Отказы:** [Такая заявка подразделения уже есть — отказ (длинное имя индекса)](scenarios.md#sc-l34-duplicate) (DuplicateCase)

<details class="check-examples op-tables" id="op-tables-case-open"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Не повторяется:** `number` у «Заявка» — иначе `CaseNotOpen`
- **Не повторяется:** `title` + `inChannel` + `kind` + `unitId` у «Заявка» — иначе `DuplicateCase`
- **Не повторяется:** `childCaseId` + `parentCaseId` у «Link» — иначе `LinkExists`

<details><summary><code>kno_case</code> — пишет</summary>

- пишет: [`external_uuid`](schema.md#t-kno_case "erc-kno_case-external_uuid"), [`number`](schema.md#t-kno_case "erc-kno_case-number"), [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`title`](schema.md#t-kno_case "erc-kno_case-title"), [`unit_id`](schema.md#t-kno_case "erc-kno_case-unit_id"), [`tags`](schema.md#t-kno_case "erc-kno_case-tags"), [`previous_id`](schema.md#t-kno_case "erc-kno_case-previous_id"), [`extra`](schema.md#t-kno_case "erc-kno_case-extra"), [`kind`](schema.md#t-kno_case "erc-kno_case-kind"), [`in_channel`](schema.md#t-kno_case "erc-kno_case-in_channel")
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>case_unit_ids</code> — пишет</summary>

- пишет: [`value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value")
- ссылается: [`case_id`](schema.md#t-case_unit_ids "erc-case_unit_ids-case_id") → `kno_case`
- [вся таблица](schema.md#t-case_unit_ids)

</details>

<details><summary><code>link</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-link "erc-link-id"), [`status`](schema.md#t-link "erc-link-status"), [`child_case_id`](schema.md#t-link "erc-link-child_case_id"), [`parent_case_id`](schema.md#t-link "erc-link-parent_case_id")
- ссылается: [`child_case_id`](schema.md#t-link "erc-link-child_case_id") → `kno_case`, [`parent_case_id`](schema.md#t-link "erc-link-parent_case_id") → `kno_case`
- [вся таблица](schema.md#t-link)

</details>

</details>

<a id="addtask"></a>

#### AddTask

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/add-task`](api.md#op-addtask).
- **Параметры:** *note* (строка), *dueOn* (дата).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** создаёт: task в статусе «New» (ссылка `caseId`; `note` ← *note*, `caseTypeCode` ← `caseTypeCode`, `срок` ← endOfDay(*dueOn*)).
- **События:** [TaskAdded](#taskadded) (о созданном).
- **Примеры:** [Подзадача — id выдаёт база (число), ссылка на заявку — по её UUID](scenarios.md#sc-add-task-ok) · [(проверка инструмента) срок подзадачи — меньше суток от времени команды — второе уведомление «срочно» (now в @notify)](scenarios.md#sc-l77-add-task-urgent) · [Подзадача получает тип заявки — значения справочника в given нет](scenarios.md#sc-l35-dict-copy) · [Срок подзадачи — конец дня по Москве, а не дата из параметра](scenarios.md#sc-l46-create-set) · [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие — шаг 1](scenarios.md#sc-l112-case-flow.1)

<details class="check-examples op-tables" id="op-tables-case-addtask"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`case_type_code`](schema.md#t-task "erc-task-case_type_code"), [`due_on`](schema.md#t-task "erc-task-due_on")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="addtasktaken"></a>

#### AddTaskTaken

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/add-task-taken`](api.md#op-addtasktaken).
- **Параметры:** *note* (строка), *dueOn* (дата).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** создаёт: task в статусе «New» (ссылка `caseId`; `note` ← *note*, `срок` ← endOfDay(*dueOn*)).
- **События:** [TaskAdded](#taskadded) (о созданном), [TaskTaken](#tasktaken) (о созданном).
- **Примеры:** [Подзадачу сразу взяли — уведомление о ней не отправляется](scenarios.md#sc-l72-add-task-taken)

<details class="check-examples op-tables" id="op-tables-case-addtasktaken"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="remark"></a>

#### Remark

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/remark`](api.md#op-remark).
- **Параметры:** *urgent* (да/нет), *remark* (строка).
- **Когда:** «Open».
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Варианты** (первый подходящий):
   1. если *urgent* → статус не меняется: создаёт: task в статусе «New» (ссылка `caseId`; `note` ← «срочно», `срок` ← endOfDay(date(now)))
   2. иначе → статус не меняется
- **Пишет код агента** (impl): что команда делает с *remark* — модель не описывает.
- **Где это видно:**
   - код вне модели (указан в `profile.yaml`): `go/impl/effects.go` — порт вызывается, данные не меняются
- **Примеры:** [Срочное замечание создаёт подзадачу](scenarios.md#sc-l46-remark-urgent) · [Обычное замечание — без подзадачи](scenarios.md#sc-l46-remark-plain)

<details class="check-examples op-tables" id="op-tables-case-remark"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка
- **По модели не видно:** эффект impl/

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.urgent | 1: [Срочное замечание создаёт подзадачу](scenarios.md#sc-l46-remark-urgent) | 1: [Обычное замечание — без подзадачи](scenarios.md#sc-l46-remark-plain) |
| иначе | 1: [Обычное замечание — без подзадачи](scenarios.md#sc-l46-remark-plain) | не требуется |

</details>

<a id="close"></a>

#### Close

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/close`](api.md#op-close).
- **Когда:** «Open» → «Closed».
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Проверки:**
   1. `previousId` не указан **или** `previous.status` = «Closed» — иначе [CaseNotOpen](#casenotopen) · [Сценарии](#evidence-case-close-guard-casenotopen)
- **Меняет:** `закрыта` ← now; для каждого из `tasks`, где `task.status` = «New»: [Cancel](#cancel).
- **События:** [CaseClosed](#caseclosed).
- **Где это видно:**
   - переходы: [Open → Closed](#case-states "fsm-Case-edge-0")
   - колонки: [`kno_case.extra`](schema.md#t-kno_case "erc-kno_case-extra"), [`kno_case.status`](schema.md#t-kno_case "erc-kno_case-status")
- **Примеры:** [Закрыть — новые подзадачи отменяются; момент закрытия — время команды](scenarios.md#sc-close-ok) · [Момент закрытия — время команды (в поясе сценария)](scenarios.md#sc-time-close-at) · [(проверка инструмента) гарантии — порядок событий с вложенным вызовом, неизменные поля, запись целиком и остальные записи](scenarios.md#sc-l113-close-guarantees) · [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие — шаг 5](scenarios.md#sc-l112-case-flow.5) · [(проверка инструмента) гарантии в шагах — как перед шагом; отказ с unchanged — шаг 2](scenarios.md#sc-l113-flow-guarantees.2)
- **Отказы:** [Предыдущая заявка открыта — отказ](scenarios.md#sc-close-previous-open) (CaseNotOpen) · [(проверка инструмента) гарантии в шагах — как перед шагом; отказ с unchanged — шаг 3](scenarios.md#sc-l113-flow-guarantees.3) (RecordClosed)

<details class="check-examples op-tables" id="op-tables-case-close"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка → Task (`tasks`, каждая из списка)

<details><summary><code>kno_case</code> — запирает, пишет, читает без блокировки</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`extra`](schema.md#t-kno_case "erc-kno_case-extra")
- читает без блокировки: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-task "erc-task-status")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-case-close-guard-casenotopen"></a><a id="evidence-case-close-guard-0"></a>**\!has(self.previousId) \|\| previous.status == 'Closed' → CaseNotOpen**
  - **Условие выполнено · 5**
    - [Закрыть — новые подзадачи отменяются; момент закрытия — время команды](scenarios.md#sc-close-ok)
    - [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие](scenarios.md#sc-l112-case-flow) · [шаг 5](scenarios.md#sc-l112-case-flow.5)
    - [(проверка инструмента) гарантии — порядок событий с вложенным вызовом, неизменные поля, запись целиком и остальные записи](scenarios.md#sc-l113-close-guarantees)
    - [(проверка инструмента) гарантии в шагах — как перед шагом; отказ с unchanged](scenarios.md#sc-l113-flow-guarantees) · [шаг 2](scenarios.md#sc-l113-flow-guarantees.2)
    - [Момент закрытия — время команды (в поясе сценария)](scenarios.md#sc-time-close-at)
  - **Отказ на этом условии · 1**
    - [Предыдущая заявка открыта — отказ](scenarios.md#sc-close-previous-open)

</details>

<details class="check-examples"><summary>Исходы условий · 4, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(self.previousId) \|\| previous.status == 'Closed' | 5: [Закрыть — новые подзадачи отменяются; момент закрытия — время команды](scenarios.md#sc-close-ok); [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие, шаг 5](scenarios.md#sc-l112-case-flow.5); … | 1: [Предыдущая заявка открыта — отказ](scenarios.md#sc-close-previous-open) |
| ↳ \!has(self.previousId) | 5: [Закрыть — новые подзадачи отменяются; момент закрытия — время команды](scenarios.md#sc-close-ok); [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие, шаг 5](scenarios.md#sc-l112-case-flow.5); … | 1: [Предыдущая заявка открыта — отказ](scenarios.md#sc-close-previous-open) |
| ↳ ↳ has(self.previousId) | 1: [Предыдущая заявка открыта — отказ](scenarios.md#sc-close-previous-open) | 5: [Закрыть — новые подзадачи отменяются; момент закрытия — время команды](scenarios.md#sc-close-ok); [(проверка инструмента) шаги — подзадача с id от базы, запрос, другой участник и время, чтение, закрытие, шаг 5](scenarios.md#sc-l112-case-flow.5); … |
| ↳ previous.status == 'Closed' | — | 1: [Предыдущая заявка открыта — отказ](scenarios.md#sc-close-previous-open) |

</details>

<a id="plan"></a>

#### Plan

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/plan`](api.md#op-plan).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** создаёт: task в статусе «New» (ссылка `caseId`; `note` ← «работа», `срок` ← endOfDay(date(now))); создаёт: task в статусе «New» (ссылка `caseId`; `note` ← «проверка», `срок` ← endOfDay(date(now)), `parentTaskId` ← work.`id`).
- **События:** [TaskAdded](#taskadded) (о созданном).
- **Примеры:** [Работа и её проверка — проверка ссылается на работу, созданную в той же ветке](scenarios.md#sc-l51-plan)

<details class="check-examples op-tables" id="op-tables-case-plan"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on"), [`parent_task_id`](schema.md#t-task "erc-task-parent_task_id")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="fork"></a>

#### Fork

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/fork`](api.md#op-fork).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** создаёт: task в статусе «New» (ссылка `caseId`; `note` ← «ответвление», `срок` ← endOfDay(date(now))); создаёт: link в статусе «Active» (`childCaseId` ← `id`, `parentCaseId` ← `previousId`) — если `previousId` указан.
- **Примеры:** [Два @creates — создаются оба, по порядку](scenarios.md#sc-l59-fork)

<details class="check-examples op-tables" id="op-tables-case-fork"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка
- **Не повторяется:** `childCaseId` + `parentCaseId` у «Link» — иначе `LinkExists`

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

<details><summary><code>link</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-link "erc-link-id"), [`status`](schema.md#t-link "erc-link-status"), [`child_case_id`](schema.md#t-link "erc-link-child_case_id"), [`parent_case_id`](schema.md#t-link "erc-link-parent_case_id")
- ссылается: [`child_case_id`](schema.md#t-link "erc-link-child_case_id") → `kno_case`, [`parent_case_id`](schema.md#t-link "erc-link-parent_case_id") → `kno_case`
- [вся таблица](schema.md#t-link)

</details>

</details>

<a id="startreview"></a>

#### StartReview

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/start-review`](api.md#op-startreview).
- **Параметры:** *score* (целое).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** создаёт: review в статусе «Open» (ссылка `caseId`; `оценка` ← *score*, `начата` ← date(now)).
- **Примеры:** [Проверка заявки — одна на заявку](scenarios.md#sc-l66-start-review)
- **Отказы:** [Вторую проверку той же заявки не начать](scenarios.md#sc-l66-start-review-twice) (ReviewExists)

<details class="check-examples op-tables" id="op-tables-case-startreview"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка
- **Не повторяется:** `caseId` у «Review» — иначе `ReviewExists`

<details><summary><code>kno_case</code> — запирает, создаёт запись</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`review_id`](schema.md#t-kno_case "erc-kno_case-review_id"), [`review_status`](schema.md#t-kno_case "erc-kno_case-review_status"), [`id`](schema.md#t-kno_case "erc-kno_case-id"), [`review_score`](schema.md#t-kno_case "erc-kno_case-review_score"), [`review_started_on`](schema.md#t-kno_case "erc-kno_case-review_started_on")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<a id="requestextension"></a>

#### RequestExtension

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/request-extension`](api.md#op-requestextension).
- **Когда:** «Open».
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Проверки:**
   1. `срок ответа` указан **и** date(now) ≤ date(`срок ответа`) − 1 рабочих дней — иначе [ExtensionTooLate](#extensiontoolate) · [Сценарии](#evidence-case-requestextension-guard-extensiontoolate)
- **Варианты** (первый подходящий):
   1. если `срок ответа` указан → статус не меняется: `срок ответа` ← endOfDay(date(`срок ответа`) + 10 рабочих дней)
- **Где это видно:**
   - колонки: [`kno_case.extra`](schema.md#t-kno_case "erc-kno_case-extra")
- **Примеры:** [Продление — за рабочий день до срока; срок +10 рабочих дней](scenarios.md#sc-l61-extension)
- **Отказы:** [В последний рабочий день продлить нельзя](scenarios.md#sc-l61-extension-late) (ExtensionTooLate)

<details class="check-examples op-tables" id="op-tables-case-requestextension"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`extra`](schema.md#t-kno_case "erc-kno_case-extra")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-case-requestextension-guard-extensiontoolate"></a><a id="evidence-case-requestextension-guard-0"></a>**has(self.deadlineAt) && date(now) &lt;= addWorkDays(date(self.deadlineAt), -1) → ExtensionTooLate**
  - **Условие выполнено · 1**
    - [Продление — за рабочий день до срока; срок +10 рабочих дней](scenarios.md#sc-l61-extension)
  - **Отказ на этом условии · 1**
    - [В последний рабочий день продлить нельзя](scenarios.md#sc-l61-extension-late)

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| has(self.deadlineAt) && date(now) &lt;= addWorkDays(date(self.deadlineAt), -1) | 1: [Продление — за рабочий день до срока; срок +10 рабочих дней](scenarios.md#sc-l61-extension) | 1: [В последний рабочий день продлить нельзя](scenarios.md#sc-l61-extension-late) |
| ↳ has(self.deadlineAt) | 2: [Продление — за рабочий день до срока; срок +10 рабочих дней](scenarios.md#sc-l61-extension); [В последний рабочий день продлить нельзя](scenarios.md#sc-l61-extension-late) | — |
| ↳ date(now) &lt;= addWorkDays(date(self.deadlineAt), -1) | 1: [Продление — за рабочий день до срока; срок +10 рабочих дней](scenarios.md#sc-l61-extension) | 1: [В последний рабочий день продлить нельзя](scenarios.md#sc-l61-extension-late) |

</details>

<a id="setkind"></a>

#### SetKind

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/set-kind`](api.md#op-setkind).
- **Параметры:** *kind* ([CaseKind](#casekind)).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Проверки:**
   1. `kind.level` ≥ `kindRow.level` — иначе [KindLevelDown](#kindleveldown) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-case-setkind-guard-kindleveldown)
- **Меняет:** `kind` ← *kind*.
- **Где это видно:**
   - колонки: [`kno_case.kind`](schema.md#t-kno_case "erc-kno_case-kind")
- **Примеры:** [Вид заявки — только на уровень не ниже (уровни из справочника)](scenarios.md#sc-l50-kind-up) · [Уровень, изменённый администратором, действует в правилах](scenarios.md#sc-l50-kind-edited-level)
- **Отказы:** [Ниже по уровню — нельзя](scenarios.md#sc-l50-kind-down) (KindLevelDown)

<details class="check-examples op-tables" id="op-tables-case-setkind"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка
- **Не повторяется:** `title` + `inChannel` + `kind` + `unitId` у «Заявка» — иначе `DuplicateCase`

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`kind`](schema.md#t-kno_case "erc-kno_case-kind")
- ссылается: [`kind`](schema.md#t-kno_case "erc-kno_case-kind") → `dict_case_kind`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>dict_case_kind</code> — читает без блокировки</summary>

- читает без блокировки: [`level`](schema.md#t-dict_case_kind "erc-dict_case_kind-level")
- [вся таблица](schema.md#t-dict_case_kind)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-case-setkind-guard-kindleveldown"></a><a id="evidence-case-setkind-guard-0"></a>**target.level &gt;= kindRow.level → KindLevelDown**
  - **Условие выполнено · 2**
    - [Уровень, изменённый администратором, действует в правилах](scenarios.md#sc-l50-kind-edited-level)
    - [Вид заявки — только на уровень не ниже (уровни из справочника)](scenarios.md#sc-l50-kind-up)
  - **Отказ на этом условии · 1**
    - [Ниже по уровню — нельзя](scenarios.md#sc-l50-kind-down)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| target.level &gt;= kindRow.level | 2: [Уровень, изменённый администратором, действует в правилах](scenarios.md#sc-l50-kind-edited-level); [Вид заявки — только на уровень не ниже (уровни из справочника)](scenarios.md#sc-l50-kind-up) | 1: [Ниже по уровню — нельзя](scenarios.md#sc-l50-kind-down) |

</details>

<a id="setchannels"></a>

#### SetChannels

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/set-channels`](api.md#op-setchannels).
- **Параметры:** *outChannels* (список: [OutChannel](#outchannel)).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Проверки:**
   1. fieldsFilled(self, (если `unitId` указан, то {«unitId»}, иначе пусто) + {«title»}) — иначе [FieldsMissing](#fieldsmissing) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-case-setchannels-guard-fieldsmissing)
- **Меняет:** `каналы ответа` ← *outChannels*.
- **Где это видно:**
   - колонки: [`kno_case.out_channels`](schema.md#t-kno_case "erc-kno_case-out_channels")
- **Примеры:** [Каналы ответа — список значений, по порядку](scenarios.md#sc-l48-channels)
- **Отказы:** [Внешнее правило по всей заявке не выполнено — отказ](scenarios.md#sc-l55-fields-missing) (FieldsMissing)

<details class="check-examples op-tables" id="op-tables-case-setchannels"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка
- **По модели не видно:** внешнее правило fieldsFilled

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`out_channels`](schema.md#t-kno_case "erc-kno_case-out_channels")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-case-setchannels-guard-fieldsmissing"></a><a id="evidence-case-setchannels-guard-0"></a>**fieldsFilled(self, (has(self.unitId) ? \['unitId'\] : \[\]) + \['title'\]) → FieldsMissing**
  - **Условие выполнено · 1**
    - [Каналы ответа — список значений, по порядку](scenarios.md#sc-l48-channels)
  - **Отказ на этом условии · 1**
    - [Внешнее правило по всей заявке не выполнено — отказ](scenarios.md#sc-l55-fields-missing)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| fieldsFilled(self, (has(self.unitId) ? \['unitId'\] : \[\]) + \['title'\]) | 1: [Каналы ответа — список значений, по порядку](scenarios.md#sc-l48-channels) | 1: [Внешнее правило по всей заявке не выполнено — отказ](scenarios.md#sc-l55-fields-missing) |

</details>

<a id="escalate"></a>

#### Escalate

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/escalate`](api.md#op-escalate).
- **Когда:** «Open».
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Варианты** (первый подходящий):
   1. если `previousId` указан → статус не меняется: создаёт: task в статусе «New» (ссылка `caseId`; `note` ← «эскалация», `срок` ← endOfDay(date(now))); создаёт: link в статусе «Active» (`childCaseId` ← `id`, `parentCaseId` ← `previousId`); события: [TaskAdded](#taskadded) (о созданном)
   2. иначе → статус не меняется: создаёт: task в статусе «New» (ссылка `caseId`; `note` ← «эскалация», `срок` ← endOfDay(date(now))); события: [TaskAdded](#taskadded) (о созданном)
- **Примеры:** [Эскалация связанной заявки — подзадача и связь с прежней](scenarios.md#sc-l49-escalate-linked) · [Эскалация без прежней заявки — только подзадача (общий @creates — в каждой ветке)](scenarios.md#sc-l49-escalate)

<details class="check-examples op-tables" id="op-tables-case-escalate"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка
- **Не повторяется:** `childCaseId` + `parentCaseId` у «Link» — иначе `LinkExists`

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

<details><summary><code>link</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-link "erc-link-id"), [`status`](schema.md#t-link "erc-link-status"), [`child_case_id`](schema.md#t-link "erc-link-child_case_id"), [`parent_case_id`](schema.md#t-link "erc-link-parent_case_id")
- ссылается: [`child_case_id`](schema.md#t-link "erc-link-child_case_id") → `kno_case`, [`parent_case_id`](schema.md#t-link "erc-link-parent_case_id") → `kno_case`
- [вся таблица](schema.md#t-link)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| has(self.previousId) | 1: [Эскалация связанной заявки — подзадача и связь с прежней](scenarios.md#sc-l49-escalate-linked) | 1: [Эскалация без прежней заявки — только подзадача (общий @creates — в каждой ветке)](scenarios.md#sc-l49-escalate) |
| иначе | 1: [Эскалация без прежней заявки — только подзадача (общий @creates — в каждой ветке)](scenarios.md#sc-l49-escalate) | не требуется |

</details>

<a id="split"></a>

#### Split

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/split`](api.md#op-split).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** создаёт: task в статусе «New» (ссылка `caseId`; `note` ← «копия», `срок` ← endOfDay(date(now))); создаёт: link в статусе «Active» (`childCaseId` ← `id`, `parentCaseId` ← `previousId`) — если `previousId` указан.
- **События:** [TaskAdded](#taskadded) (о созданном).
- **Примеры:** [Список созданных — подзадача и связь, по порядку](scenarios.md#sc-l49-split-linked) · [Список созданных — связь по условию не создаётся](scenarios.md#sc-l49-split)

<details class="check-examples op-tables" id="op-tables-case-split"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка
- **Не повторяется:** `childCaseId` + `parentCaseId` у «Link» — иначе `LinkExists`

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

<details><summary><code>link</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-link "erc-link-id"), [`status`](schema.md#t-link "erc-link-status"), [`child_case_id`](schema.md#t-link "erc-link-child_case_id"), [`parent_case_id`](schema.md#t-link "erc-link-parent_case_id")
- ссылается: [`child_case_id`](schema.md#t-link "erc-link-child_case_id") → `kno_case`, [`parent_case_id`](schema.md#t-link "erc-link-parent_case_id") → `kno_case`
- [вся таблица](schema.md#t-link)

</details>

</details>

<a id="archive"></a>

#### Archive

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/archive`](api.md#op-archive).
- **Когда:** «Closed» — статус не меняется.
- **Отказ по статусу:** «Open» — [CaseNotClosed](#casenotclosed).
- **Проверки:**
   1. `закрыта` указан **и** date(`закрыта`) + 30 дн. ≤ date(now) — иначе [TooEarlyToArchive](#tooearlytoarchive) · [Сценарии](#evidence-case-archive-guard-tooearlytoarchive)
- **Меняет:** `в архиве` ← now; `минут от закрытия до архива` ← если `закрыта` указан, то полных минут от `закрыта` до now, иначе 0.
- **Где это видно:**
   - колонки: [`kno_case.archived_at`](schema.md#t-kno_case "erc-kno_case-archived_at"), [`kno_case.extra`](schema.md#t-kno_case "erc-kno_case-extra")
- **Примеры:** [Закрытую больше 30 дней назад заявку можно перенести в архив](scenarios.md#sc-l47-archive)
- **Отказы:** [Открытую заявку в архив не перенести](scenarios.md#sc-l47-archive-open) (CaseNotClosed) · [Раньше 30 дней после закрытия — в архив нельзя](scenarios.md#sc-l47-too-early) (TooEarlyToArchive)

<details class="check-examples op-tables" id="op-tables-case-archive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`archived_at`](schema.md#t-kno_case "erc-kno_case-archived_at"), [`extra`](schema.md#t-kno_case "erc-kno_case-extra")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-case-archive-guard-tooearlytoarchive"></a><a id="evidence-case-archive-guard-0"></a>**has(self.closedAt) && addDays(date(self.closedAt), 30) &lt;= date(now) → TooEarlyToArchive**
  - **Условие выполнено · 1**
    - [Закрытую больше 30 дней назад заявку можно перенести в архив](scenarios.md#sc-l47-archive)
  - **Отказ на этом условии · 1**
    - [Раньше 30 дней после закрытия — в архив нельзя](scenarios.md#sc-l47-too-early)

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| has(self.closedAt) && addDays(date(self.closedAt), 30) &lt;= date(now) | 1: [Закрытую больше 30 дней назад заявку можно перенести в архив](scenarios.md#sc-l47-archive) | 1: [Раньше 30 дней после закрытия — в архив нельзя](scenarios.md#sc-l47-too-early) |
| ↳ has(self.closedAt) | 2: [Закрытую больше 30 дней назад заявку можно перенести в архив](scenarios.md#sc-l47-archive); [Раньше 30 дней после закрытия — в архив нельзя](scenarios.md#sc-l47-too-early) | — |
| ↳ addDays(date(self.closedAt), 30) &lt;= date(now) | 1: [Закрытую больше 30 дней назад заявку можно перенести в архив](scenarios.md#sc-l47-archive) | 1: [Раньше 30 дней после закрытия — в архив нельзя](scenarios.md#sc-l47-too-early) |

</details>

<a id="setdeadline"></a>

#### SetDeadline

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/set-deadline`](api.md#op-setdeadline).
- **Параметры:** *days* (целое).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** `срок ответа` ← endOfDay(date(now) + *days* дн.).
- **Где это видно:**
   - колонки: [`kno_case.extra`](schema.md#t-kno_case "erc-kno_case-extra")
- **Примеры:** [Срок — конец дня через 15 дней по Москве](scenarios.md#sc-time-deadline)

<details class="check-examples op-tables" id="op-tables-case-setdeadline"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`extra`](schema.md#t-kno_case "erc-kno_case-extra")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<a id="updateextra"></a>

#### UpdateExtra

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/update-extra`](api.md#op-updateextra).
- **Параметры:** *extra* (набор значений (json)).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Проверки:**
   1. extraValid(`status`, *extra*) — иначе [ExtraInvalid](#extrainvalid) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-case-updateextra-guard-extrainvalid)
- **Меняет:** `настраиваемые поля` ← merge(`настраиваемые поля`, *extra*).
- **Где это видно:**
   - колонки: [`kno_case.extra`](schema.md#t-kno_case "erc-kno_case-extra")
- **Примеры:** [Настраиваемые поля — слияние, null удаляет ключ](scenarios.md#sc-extra-update)
- **Отказы:** [Профиль полей не выполнен — отказ (заглушка внешнего правила)](scenarios.md#sc-extra-invalid) (ExtraInvalid) · [Настраиваемое поле с ключом, занятым полем модели, — отказ](scenarios.md#sc-l56-extra-reserved) (InvalidInput)

<details class="check-examples op-tables" id="op-tables-case-updateextra"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка
- **По модели не видно:** внешнее правило extraValid

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`extra`](schema.md#t-kno_case "erc-kno_case-extra")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-case-updateextra-guard-extrainvalid"></a><a id="evidence-case-updateextra-guard-0"></a>**extraValid(self.status, input.extra) → ExtraInvalid**
  - **Условие выполнено · 1**
    - [Настраиваемые поля — слияние, null удаляет ключ](scenarios.md#sc-extra-update)
  - **Отказ на этом условии · 1**
    - [Профиль полей не выполнен — отказ (заглушка внешнего правила)](scenarios.md#sc-extra-invalid)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| extraValid(self.status, input.extra) | 1: [Настраиваемые поля — слияние, null удаляет ключ](scenarios.md#sc-extra-update) | 1: [Профиль полей не выполнен — отказ (заглушка внешнего правила)](scenarios.md#sc-extra-invalid) |

</details>

<a id="retitle"></a>

#### Retitle

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/retitle`](api.md#op-retitle).
- **Параметры:** *title* (строка).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** `название` ← *title*; для каждого из `tasks`, где `task.status` = «New»: [Annotate](#annotate).
- **Где это видно:**
   - колонки: [`kno_case.title`](schema.md#t-kno_case "erc-kno_case-title")
- **Примеры:** [Новое название — в заявку, прежнее — в заметки подзадач (всё по состоянию до команды)](scenarios.md#sc-l57-retitle)

<details class="check-examples op-tables" id="op-tables-case-retitle"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка → Task (`tasks`, каждая из списка)
- **Не повторяется:** `title` + `inChannel` + `kind` + `unitId` у «Заявка» — иначе `DuplicateCase`

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`title`](schema.md#t-kno_case "erc-kno_case-title")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-task "erc-task-status"), [`attrs`](schema.md#t-task "erc-task-attrs")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="takecase"></a>

#### TakeCase

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/take`](api.md#op-takecase).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** `ownerId` ← **тот, кто выполняет**.
- **Где это видно:**
   - колонки: [`kno_case.owner_id`](schema.md#t-kno_case "erc-kno_case-owner_id")
- **Примеры:** [Участник берёт заявку себе — сотрудника нет в given](scenarios.md#sc-l44-take)

<details class="check-examples op-tables" id="op-tables-case-takecase"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`owner_id`](schema.md#t-kno_case "erc-kno_case-owner_id")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<a id="openwithtasks"></a>

#### OpenWithTasks

Заявка сразу с подзадачами: по одной на строку списка, в той же транзакции (createsEach у фабрики; без маршрута).

- **Кто:** система.
- **Откуда вызывается:** только код проекта: по HTTP, сообщением, таймером и другими командами не вызывается.
- **Параметры:** *title* (строка), *tasks* (список: PlannedTask).
- **Создаёт:** «Заявка» в статусе «Open»; id — новый.
- **Меняет:** `название` ← *title*; `unitIds` ← пусто; `tags` ← пусто; `kind` ← «Запрос»; `inChannel` ← «Портал»; для каждого из *tasks*, где `plannedtask.note` ≠ пусто создаёт: task в статусе «New» (ссылка `caseId`; `note` ← `plannedtask.note`, `срок` ← endOfDay(`plannedtask.dueOn`)).
- **События:** [CaseOpened](#caseopened), [TaskAdded](#taskadded) (о созданном).
- **Где это видно:**
   - переходы: [создание → Open](#case-states "fsm-Case-create-1")
   - колонки: [`kno_case.title`](schema.md#t-kno_case "erc-kno_case-title"), [`case_unit_ids.value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value"), [`kno_case.tags`](schema.md#t-kno_case "erc-kno_case-tags"), [`kno_case.kind`](schema.md#t-kno_case "erc-kno_case-kind"), [`kno_case.in_channel`](schema.md#t-kno_case "erc-kno_case-in_channel"), [`kno_case.status`](schema.md#t-kno_case "erc-kno_case-status")
- **Примеры:** [Заявка сразу с подзадачами — по одной на строку, пустая строка пропущена (createsEach)](scenarios.md#sc-with-tasks-ok) · [Пустой список — только заявка](scenarios.md#sc-with-tasks-none)

<details class="check-examples op-tables" id="op-tables-case-openwithtasks"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Не повторяется:** `number` у «Заявка» — иначе `CaseNotOpen`

<details><summary><code>kno_case</code> — пишет</summary>

- пишет: [`external_uuid`](schema.md#t-kno_case "erc-kno_case-external_uuid"), [`number`](schema.md#t-kno_case "erc-kno_case-number"), [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`title`](schema.md#t-kno_case "erc-kno_case-title"), [`tags`](schema.md#t-kno_case "erc-kno_case-tags"), [`kind`](schema.md#t-kno_case "erc-kno_case-kind"), [`in_channel`](schema.md#t-kno_case "erc-kno_case-in_channel")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>case_unit_ids</code> — пишет</summary>

- пишет: [`value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value")
- ссылается: [`case_id`](schema.md#t-case_unit_ids "erc-case_unit_ids-case_id") → `kno_case`
- [вся таблица](schema.md#t-case_unit_ids)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="plantasks"></a>

#### PlanTasks

Добавить подзадачи списком: список структур в теле запроса.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/plan-tasks`](api.md#op-plantasks).
- **Параметры:** *tasks* (список: PlannedTask).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [CaseNotOpen](#casenotopen).
- **Меняет:** для каждого из *tasks* создаёт: task в статусе «New» (ссылка `caseId`; `note` ← `plannedtask.note`, `срок` ← endOfDay(`plannedtask.dueOn`)).
- **События:** [TaskAdded](#taskadded) (о созданном).
- **Примеры:** [Подзадачи списком](scenarios.md#sc-plan-tasks-ok)
- **Отказы:** [К закрытой заявке подзадачи не добавить](scenarios.md#sc-plan-tasks-closed) (CaseNotOpen)

<details class="check-examples op-tables" id="op-tables-case-plantasks"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="repeattasks"></a>

#### RepeatTasks

Повторить выполненные подзадачи: новая на каждую (createsEach по связи).

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/repeat-tasks`](api.md#op-repeattasks).
- **Параметры:** *dueOn* (момент (дата и время)).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [CaseNotOpen](#casenotopen).
- **Меняет:** для каждого из `tasks`, где `task.status` = «Done» создаёт: task в статусе «New» (ссылка `caseId`; `note` ← "повтор: `task.note`", `срок` ← *dueOn*, `parentTaskId` ← `task.id`).
- **События:** [TaskAdded](#taskadded) (о созданном).
- **Примеры:** [Повторяются только выполненные подзадачи](scenarios.md#sc-repeat-tasks-ok)
- **Отказы:** [У закрытой заявки повторять нельзя](scenarios.md#sc-repeat-tasks-closed) (CaseNotOpen)

<details class="check-examples op-tables" id="op-tables-case-repeattasks"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`last_task_id`](schema.md#t-kno_case "erc-kno_case-last_task_id") → `task`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>task</code> — создаёт запись, читает без блокировки</summary>

- пишет: [`id`](schema.md#t-task "erc-task-id"), [`status`](schema.md#t-task "erc-task-status"), [`case_id`](schema.md#t-task "erc-task-case_id"), [`attrs`](schema.md#t-task "erc-task-attrs"), [`due_on`](schema.md#t-task "erc-task-due_on"), [`parent_task_id`](schema.md#t-task "erc-task-parent_task_id")
- читает без блокировки: [`case_id`](schema.md#t-task "erc-task-case_id")
- ссылается: [`case_id`](schema.md#t-task "erc-task-case_id") → `kno_case`, [`review_id`](schema.md#t-task "erc-task-review_id") → `kno_case`
- [вся таблица](schema.md#t-task)

</details>

</details>

<a id="releasecase"></a>

#### ReleaseCase

Отказаться от заявки: чужой сотрудник узнаёт только то, что заявка не его, а не её статус.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/release`](api.md#op-releasecase).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [CaseNotOpen](#casenotopen).
- **Проверки:**
   1. `ownerId` указан **и** `ownerId` = **тот, кто выполняет** — иначе [NotYourCase](#notyourcase) *(раньше статуса)* · [Сценарии](#evidence-case-releasecase-guard-notyourcase)
- **Меняет:** `ownerId` ← нет значения.
- **Где это видно:**
   - колонки: [`kno_case.owner_id`](schema.md#t-kno_case "erc-kno_case-owner_id")
- **Примеры:** [Сотрудник отказывается от своей заявки](scenarios.md#sc-release-own)
- **Отказы:** [Своя закрытая заявка — отказ по статусу](scenarios.md#sc-release-own-closed) (CaseNotOpen) · [Чужая закрытая заявка — отказ о праве, статус не раскрывается (@guardFirst)](scenarios.md#sc-release-foreign-closed) (NotYourCase)

<details class="check-examples op-tables" id="op-tables-case-releasecase"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`owner_id`](schema.md#t-kno_case "erc-kno_case-owner_id")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-case-releasecase-guard-notyourcase"></a><a id="evidence-case-releasecase-guard-0"></a>**has(self.ownerId) && self.ownerId == actor.id → NotYourCase**
  - **Условие выполнено · 2**
    - [Сотрудник отказывается от своей заявки](scenarios.md#sc-release-own)
    - [Своя закрытая заявка — отказ по статусу](scenarios.md#sc-release-own-closed)
  - **Отказ на этом условии · 1**
    - [Чужая закрытая заявка — отказ о праве, статус не раскрывается (@guardFirst)](scenarios.md#sc-release-foreign-closed)

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| has(self.ownerId) && self.ownerId == actor.id | 2: [Сотрудник отказывается от своей заявки](scenarios.md#sc-release-own); [Своя закрытая заявка — отказ по статусу](scenarios.md#sc-release-own-closed) | 1: [Чужая закрытая заявка — отказ о праве, статус не раскрывается (@guardFirst)](scenarios.md#sc-release-foreign-closed) |
| ↳ has(self.ownerId) | 3: [Чужая закрытая заявка — отказ о праве, статус не раскрывается (@guardFirst)](scenarios.md#sc-release-foreign-closed); [Сотрудник отказывается от своей заявки](scenarios.md#sc-release-own); … | — |
| ↳ self.ownerId == actor.id | 2: [Сотрудник отказывается от своей заявки](scenarios.md#sc-release-own); [Своя закрытая заявка — отказ по статусу](scenarios.md#sc-release-own-closed) | 1: [Чужая закрытая заявка — отказ о праве, статус не раскрывается (@guardFirst)](scenarios.md#sc-release-foreign-closed) |

</details>

<a id="attachunit"></a>

#### AttachUnit

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Unit: CreateUnit](#createunit).
- **Параметры:** *newUnitId* (ссылка: unit).
- **Когда:** «Open» — статус не меняется.
- **До конца команды не меняются:** «Unit» — кто меняет эту запись, ждёт.
- **Отказ по статусу:** «Closed» — [CaseNotOpen](#casenotopen).
- **Проверки:**
   1. `newUnitId.status` = «Active» — иначе [UnitNotActive](#unitnotactive) · [Сценарии](#evidence-case-attachunit-guard-unitnotactive)
- **Меняет:** `unitIds` ← `unitIds` + {*newUnitId*}.
- **События:** [UnitAttached](#unitattached).
- **Где это видно:**
   - колонки: [`case_unit_ids.value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-case-attachunit"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка → Unit (`added`, разделяемо)

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status")
- ссылается: [`unit_id`](schema.md#t-kno_case "erc-kno_case-unit_id") → `unit`
- [вся таблица](schema.md#t-kno_case)

</details>

<details><summary><code>unit</code> — запирает разделяемо</summary>

- [вся таблица](schema.md#t-unit)

</details>

<details><summary><code>case_unit_ids</code> — пишет</summary>

- пишет: [`value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value")
- ссылается: [`case_id`](schema.md#t-case_unit_ids "erc-case_unit_ids-case_id") → `kno_case`, [`value`](schema.md#t-case_unit_ids "erc-case_unit_ids-value") → `unit`
- [вся таблица](schema.md#t-case_unit_ids)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-case-attachunit-guard-unitnotactive"></a><a id="evidence-case-attachunit-guard-0"></a>**added.status == 'Active' → UnitNotActive**
  - **Условие выполнено · 1**
    - [Новый отдел сразу в заявке — фабрика вызывает команду заявки (после записи отдела, его id — из базы)](scenarios.md#sc-unit-create-attach)
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 1, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| added.status == 'Active' | 1: [Новый отдел сразу в заявке — фабрика вызывает команду заявки (после записи отдела, его id — из базы)](scenarios.md#sc-unit-create-attach) | — |

</details>

<a id="givecase"></a>

#### GiveCase

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /cases/{id}/give`](api.md#op-givecase).
- **Параметры:** *ownerId* (строка).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Меняет:** `ownerId` ← *ownerId*.
- **Где это видно:**
   - колонки: [`kno_case.owner_id`](schema.md#t-kno_case "erc-kno_case-owner_id")
- **Примеры:** [Отдать заявку сотруднику из параметра — его нет в given](scenarios.md#sc-l44-give)

<details class="check-examples op-tables" id="op-tables-case-givecase"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Заявка

<details><summary><code>kno_case</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-kno_case "erc-kno_case-status"), [`owner_id`](schema.md#t-kno_case "erc-kno_case-owner_id")
- [вся таблица](schema.md#t-kno_case)

</details>

</details>

<a id="case-views"></a>

### 7.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="caseflow"></a>

#### CaseFlow

- **Кто:** Clerk.
- **Показывает:** заявка, где `status` = «Open» **или** `status` = «Closed».
- **Порядок:** `id`.
- **Сводка** (CaseFlowRow) — группы:
   - kind `kind` ← `kind`
   - month `month` ← месяц: `в архиве`

   Итоги по группе:
   - cases `cases` ← сколько записей
   - open `open` ← сколько записей, где `status` = «Open»
- **Примеры:** [Сводка заявок по виду и месяцу архива](scenarios.md#sc-l74-case-flow)

<a id="overdue"></a>

#### Overdue

- **Кто:** Clerk.
- **Показывает:** заявка, где `срок ответа` указан **и** `срок ответа` < now.
- **Порядок:** `id`.
- **Примеры:** [Просроченные — срок раньше времени запроса](scenarios.md#sc-time-overdue)

<a id="highpriority"></a>

#### HighPriority

- **Кто:** Clerk.
- **Показывает:** заявка, где `настраиваемые поля`.`priority` указан **и** `настраиваемые поля`.`priority` = «high».
- **Порядок:** `id`.
- **Примеры:** [Отбор по «системному» ключу настраиваемых полей](scenarios.md#sc-extra-high-priority)

<a id="closedsince"></a>

#### ClosedSince

- **Кто:** Clerk.
- **Параметры:** *since* (момент (дата и время)).
- **Показывает:** заявка, где `закрыта` указан **и** `закрыта` ≥ *since*.
- **Порядок:** `id`.
- **Примеры:** [Закрытые с момента — параметр-момент с поясом](scenarios.md#sc-time-closed-since)

<a id="casesofunit"></a>

#### CasesOfUnit

- **Кто:** Clerk.
- **Параметры:** *unitId* (строка).
- **Показывает:** заявка, где `unitId` указан **и** `unitId` = *unitId* **и** `unit.name` ≠ пусто.
- **Порядок:** `id`.
- **Счётчик:** сколько записей подходит.
- **Примеры:** [Заявки подразделения](scenarios.md#sc-cases-of-unit) · [Сколько заявок у подразделения](scenarios.md#sc-cases-of-unit-count)

<a id="ownersofunit"></a>

#### OwnersOfUnit

- **Кто:** Clerk.
- **Параметры:** *unitId* (строка).
- **Показывает:** по одному на каждый «Заявка», где `unitId` указан **и** `unitId` = *unitId* **и** `unit.name` ≠ пусто.
- **Состав** (CaseOwnerRow):
   - title `title` ← `название`
   - owner `owner` ← если `ownerId` указан, то `owner.name`, иначе пусто
- **Порядок:** `название`, `id`.
- **Счётчик:** сколько записей подходит.
- **Примеры:** [(проверка инструмента) счётчик с проекцией через связь — связь проекции счётчику не нужна](scenarios.md#sc-cases-owners-of-unit) · [(проверка инструмента) счётчик с проекцией через связь](scenarios.md#sc-cases-owners-of-unit-count)

<a id="byownername"></a>

#### ByOwnerName

- **Кто:** Clerk.
- **Показывает:** заявка — все.
- **Порядок:** `ownerId → name`, `название` по убыванию, `id`.
- **Примеры:** [(проверка инструмента) порядок по полю связанной записи — имя ответственного, без него — в конце](scenarios.md#sc-cases-by-owner-name)

<a id="registry"></a>

#### Registry

- **Кто:** Clerk.
- **Параметры:** *status* ([CaseStatus](#casestatus), необязательное), *q* (строка, необязательное).
- **Показывает:** заявка, где (*status* не указан **или** `status` = *status*) **и** (*q* не указан **или** `название` содержит *q*).
- **Порядок:** `название` по убыванию, `id`.
- **Страницами:** по 2 (не больше 3), следующая — после последней записи.
- **Счётчик:** сколько записей подходит.
- **Примеры:** [Реестр — первая страница — по названию от конца алфавита](scenarios.md#sc-l67-registry-first) · [Реестр — следующая страница — после последней записи; одинаковые названия — по id](scenarios.md#sc-l67-registry-next) · [Реестр — последняя страница](scenarios.md#sc-l67-registry-last) · [Реестр — больше наибольшего размера страницы не отдаётся](scenarios.md#sc-l67-registry-limit) · [Реестр — открытые с «альфа» в названии](scenarios.md#sc-l67-registry-filter) · [Реестр — сколько открытых](scenarios.md#sc-l67-registry-count) · [Реестр по дате архива — пустые в конце](scenarios.md#sc-l73-sort-archived) · [Реестр по дате архива — следующая страница](scenarios.md#sc-l73-sort-archived-next) · [Реестр по сроку (ключ jsonb), по убыванию](scenarios.md#sc-l73-sort-deadline-desc) · [Реестр по статусу, затем по названию от конца](scenarios.md#sc-l73-sort-two-keys)
- **Отказы:** [Реестр — сортировка по полю не из списка](scenarios.md#sc-l73-sort-unknown) (InvalidInput)

<a id="byarchived"></a>

#### ByArchived

- **Кто:** Clerk.
- **Показывает:** заявка — все.
- **Порядок:** `в архиве` по убыванию, `id`.
- **Страницами:** по 2 (не больше 500), следующая — после последней записи.
- **Примеры:** [По дате архива — пустые — в конце, страница после пустой](scenarios.md#sc-l67-archived)

<a id="search"></a>

#### Search

- **Кто:** Clerk.
- **Параметры:** *q* (строка, необязательное), *key* (строка, необязательное), *value* (строка, необязательное), *owner* (строка, необязательное), *dueBefore* (момент (дата и время), необязательное).
- **Показывает:** заявка, где (*q* не указан **или** `название` в нижнем регистре содержит *q* в нижнем регистре) **и** (*key* не указан **или** (*key* ∈ `настраиваемые поля` **и** (*value* не указан **или** `настраиваемые поля`[*key*] = *value*))) **и** (*owner* не указан **или** (`ownerId` указан **и** `owner.name` в нижнем регистре начинается с *owner* в нижнем регистре)) **и** (*dueBefore* не указан **или** (`срок ответа` указан **и** `срок ответа` < *dueBefore*)).
- **Порядок:** `название`, `id`.
- **Страницами:** по 2 (не больше 500), следующая — после последней записи.
- **Счётчик:** сколько записей подходит.
- **Примеры:** [Поиск без учёта регистра (кириллица)](scenarios.md#sc-l69-search-ci) · [Отбор по ключу настраиваемых полей](scenarios.md#sc-l69-search-key) · [Отбор по значению настраиваемого поля](scenarios.md#sc-l69-search-key-value) · [Поиск по началу имени ответственного (необязательная ссылка)](scenarios.md#sc-l69-search-owner) · [Счётчик — без условия только для Go](scenarios.md#sc-l69-count-sql) · [Счётчик — с условием только для Go (срок)](scenarios.md#sc-l69-count-go) · [Значение настраиваемого поля «да/нет» и число — строкой, как в Go и базе](scenarios.md#sc-l70-extra-bool-as-string) · [Число в настраиваемом поле — без экспоненты](scenarios.md#sc-l70-extra-number-as-string)

<a id="notownedby"></a>

#### NotOwnedBy

- **Кто:** Clerk.
- **Параметры:** *who* (строка).
- **Показывает:** заявка, где `status` = «Open» **и** (`ownerId` не указан **или** `ownerId` ≠ *who*).
- **Порядок:** `id`.
- **Примеры:** [Не принадлежащие сотруднику, которого нет, — все открытые](scenarios.md#sc-l68-not-owned-by-unknown) · [Не принадлежащие сотруднику — без его заявок](scenarios.md#sc-l68-not-owned-by)

<a id="bydeadline"></a>

#### ByDeadline

- **Кто:** Clerk.
- **Показывает:** заявка, где `status` = «Open».
- **Порядок:** `срок ответа`, `id`.
- **Страницами:** по 2 (не больше 500), следующая — после последней записи.
- **Примеры:** [По сроку (ключ jsonb) — открытые, без срока — в конце](scenarios.md#sc-l67-deadline)

<a id="case-fields"></a>

### 7.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка, **внешний идентификатор** (UUID) — выдаётся при создании |  |
| название | `title` | строка |  |
| номер | `number` | строка, **номер** по шаблону `КНО-{yyyy}-{seq:5}` — выдаётся при создании, **уникально** (иначе [CaseNotOpen](#casenotopen)) |  |
| unitId | `unitId` | ссылка: unit, необязательное |  |
| tags | `tags` | список: строка |  |
| каналы ответа | `outChannels` | список: [OutChannel](#outchannel) |  |
| unitIds | `unitIds` | список: ссылка: unit |  |
| previousId | `previousId` | ссылка: заявка, необязательное |  |
| boardId | `boardId` | ссылка: board, необязательное |  |
| закрыта | `closedAt` | момент (дата и время), необязательное |  |
| в архиве | `archivedAt` | момент (дата и время), необязательное |  |
| минут от закрытия до архива | `closedMinutes` | целое, необязательное |  |
| настраиваемые поля | `extra` | набор значений (json) |  |
| срок ответа | `deadlineAt` | момент (дата и время), необязательное |  |
| ownerId | `ownerId` | ссылка: staff, необязательное |  |
| caseTypeCode | `caseTypeCode` | ссылка: casetype, необязательное |  |
| lastTaskId | `lastTaskId` | ссылка: task, необязательное |  |
| kind | `kind` | [CaseKind](#casekind) |  |
| inChannel | `inChannel` | [InChannel](#inchannel) |  |
| outChannel | `outChannel` | [OutChannel](#outchannel), необязательное |  |

[↑ к содержанию](#содержание)

<a id="workcalendar"></a>

## 8. WorkCalendar

Производственный календарь года: id — год. L-61: правило с рабочими днями — и в allowed.

**Хранение** — [`work_calendar`](schema.md#t-work_calendar)

Статус — `status`: начальный «Active».

<a id="read-workcalendar"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="workcalendar-states"></a>

### 8.1. Статусы

**Создание:** [PublishYear](#publishyear) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status WorkCalendar
  state "Active" as Active
  [*] --> Active: PublishYear
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [PublishYear](#publishyear) | — | Active | сценариев: 1 · [примеры](#transition-workcalendar-create-workcalendar-publishyear-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-workcalendar-create-workcalendar-publishyear-else"></a><a id="transition-workcalendar-create-0"></a>Создание → [PublishYear](#publishyear) → «Active»: [Календарь года — даты и целые колонками-массивами, по порядку](scenarios.md#sc-l65-publish-year): Clerk

</details>

<a id="workcalendar-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [PublishYear](#publishyear) → «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="workcalendar-matrix"></a>

### 8.2. Что можно в каждом статусе

Команд над созданной записью нет — таблицы «статус × команда» нет; создание — выше.

<a id="workcalendar-commands"></a>

### 8.3. Команды

<a id="publishyear"></a>

#### PublishYear

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /work-calendars`](api.md#op-publishyear).
- **Параметры:** *year* (строка), *holidays* (список: дата), *workdays* (список: дата), *shortHours* (список: целое).
- **Создаёт:** «WorkCalendar» в статусе «Active»; id — *year*.
- **Меняет:** `holidays` ← *holidays*; `workdays` ← *workdays*; `часы сокращённых дней` ← *shortHours*.
- **Где это видно:**
   - переходы: [создание → Active](#workcalendar-states "fsm-WorkCalendar-create-0")
   - колонки: [`work_calendar.holidays`](schema.md#t-work_calendar "erc-work_calendar-holidays"), [`work_calendar.workdays`](schema.md#t-work_calendar "erc-work_calendar-workdays"), [`work_calendar.short_hours`](schema.md#t-work_calendar "erc-work_calendar-short_hours"), [`work_calendar.status`](schema.md#t-work_calendar "erc-work_calendar-status")
- **Примеры:** [Календарь года — даты и целые колонками-массивами, по порядку](scenarios.md#sc-l65-publish-year)

<details class="check-examples op-tables" id="op-tables-workcalendar-publishyear"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>work_calendar</code> — пишет</summary>

- пишет: [`year`](schema.md#t-work_calendar "erc-work_calendar-year"), [`status`](schema.md#t-work_calendar "erc-work_calendar-status"), [`holidays`](schema.md#t-work_calendar "erc-work_calendar-holidays"), [`workdays`](schema.md#t-work_calendar "erc-work_calendar-workdays"), [`short_hours`](schema.md#t-work_calendar "erc-work_calendar-short_hours")
- [вся таблица](schema.md#t-work_calendar)

</details>

</details>

<a id="workcalendar-fields"></a>

### 8.4. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| holidays | `holidays` | список: дата |  |
| workdays | `workdays` | список: дата |  |
| часы сокращённых дней | `shortHours` | список: целое |  |

[↑ к содержанию](#содержание)

<a id="link"></a>

## 9. Link

Связь «повтор»: новая заявка — повтор прежней.

**Хранение** — [`link`](schema.md#t-link)

Статус — `status`: начальный «Active».

<a id="read-link"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| self.childCaseId \!= self.parentCaseId | 4: [Повтор — фабрика создаёт связь, если указано предыдущее обращение](scenarios.md#sc-l36-repeat); [Эскалация связанной заявки — подзадача и связь с прежней](scenarios.md#sc-l49-escalate-linked); … | не требуется |

</details>

**Не повторяется:** `childCaseId` + `parentCaseId`; иначе — [LinkExists](#linkexists).

<a id="link-states"></a>

### 9.1. Статусы

**Создание:** [Заявка: Open](#open) (создаёт другой агрегат) → «Active» — если `previousId` указан; [Заявка: Fork](#fork) (создаёт другой агрегат) → «Active» — если `previousId` указан; [Заявка: Escalate](#escalate) (создаёт другой агрегат) → «Active» — если `previousId` указан; [Заявка: Split](#split) (создаёт другой агрегат) → «Active» — если `previousId` указан. Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Link
  state "Active" as Active
  [*] --> Active: Заявка: Open, Заявка: Fork, Заявка: Escalate, Заявка: Split
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Заявка: Open](#open) (создаёт другой агрегат) | `previousId` указан | Active | сценариев: 1 · [примеры](#transition-link-create-case-open-else) |
| [Заявка: Fork](#fork) (создаёт другой агрегат) | `previousId` указан | Active | сценариев: 1 · [примеры](#transition-link-create-case-fork-else) |
| [Заявка: Escalate](#escalate) (создаёт другой агрегат) (ветка 1) | `previousId` указан | Active | сценариев: 1 · [примеры](#transition-link-create-case-escalate-same) |
| [Заявка: Split](#split) (создаёт другой агрегат) | `previousId` указан | Active | сценариев: 1 · [примеры](#transition-link-create-case-split-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-link-create-case-open-else"></a><a id="transition-link-create-0"></a>Создание → [Заявка: Open](#open) → «Active»: [Повтор — фабрика создаёт связь, если указано предыдущее обращение](scenarios.md#sc-l36-repeat): Clerk
- <a id="transition-link-create-case-fork-else"></a><a id="transition-link-create-1"></a>Создание → [Заявка: Fork](#fork) → «Active»: [Два @creates — создаются оба, по порядку](scenarios.md#sc-l59-fork): Clerk
- <a id="transition-link-create-case-escalate-same"></a><a id="transition-link-create-2"></a>Создание → [Заявка: Escalate](#escalate) (ветка 1) → «Active»: [Эскалация связанной заявки — подзадача и связь с прежней](scenarios.md#sc-l49-escalate-linked): Clerk
- <a id="transition-link-create-case-split-else"></a><a id="transition-link-create-3"></a>Создание → [Заявка: Split](#split) → «Active»: [Список созданных — подзадача и связь, по порядку](scenarios.md#sc-l49-split-linked): Clerk

</details>

<a id="link-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [Заявка: Open](#open) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: Fork](#fork) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: Escalate](#escalate) (создаёт другой агрегат — если достижим его исходный статус); [Заявка: Split](#split) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="link-matrix"></a>

### 9.2. Что можно в каждом статусе

Команд над созданной записью нет — таблицы «статус × команда» нет; создание — выше.

<a id="link-commands"></a>

### 9.3. Команды

Своих команд нет: записи создаёт другой агрегат, после создания команды их не меняют.

<a id="link-invariants"></a>

### 9.4. Инварианты

| Всегда верно | В коде |
| --- | --- |
| `childCaseId` ≠ `parentCaseId` | `notSelf` |

<a id="link-fields"></a>

### 9.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| childCaseId | `childCaseId` | ссылка: заявка |  |
| parentCaseId | `parentCaseId` | ссылка: заявка |  |

[↑ к содержанию](#содержание)

<a id="region"></a>

## 10. Region

Регион: ключ — код, его задаёт сотрудник.

**Хранение** — [`region`](schema.md#t-region)

Статус — `status`: начальный «Active».

<a id="read-region"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="region-states"></a>

### 10.1. Статусы

**Создание:** [CreateRegion](#createregion) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Region
  state "Active" as Active
  [*] --> Active: CreateRegion
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [CreateRegion](#createregion) | — | Active | сценариев: 1 · [примеры](#transition-region-create-region-createregion-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-region-create-region-createregion-else"></a><a id="transition-region-create-0"></a>Создание → [CreateRegion](#createregion) → «Active»: [Свой ключ-строка — код задаёт сотрудник](scenarios.md#sc-own-region): Clerk

</details>

<a id="region-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [CreateRegion](#createregion) → «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="region-matrix"></a>

### 10.2. Что можно в каждом статусе

Команд над созданной записью нет — таблицы «статус × команда» нет; создание — выше.

<a id="region-commands"></a>

### 10.3. Команды

<a id="createregion"></a>

#### CreateRegion

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /regions`](api.md#op-createregion).
- **Параметры:** *code* (строка), *name* (строка).
- **Создаёт:** «Region» в статусе «Active»; id — *code*.
- **Меняет:** `name` ← *name*.
- **Где это видно:**
   - переходы: [создание → Active](#region-states "fsm-Region-create-0")
   - колонки: [`region.name`](schema.md#t-region "erc-region-name"), [`region.status`](schema.md#t-region "erc-region-status")
- **Примеры:** [Свой ключ-строка — код задаёт сотрудник](scenarios.md#sc-own-region)

<details class="check-examples op-tables" id="op-tables-region-createregion"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>region</code> — пишет</summary>

- пишет: [`code`](schema.md#t-region "erc-region-code"), [`status`](schema.md#t-region "erc-region-status"), [`name`](schema.md#t-region "erc-region-name")
- [вся таблица](schema.md#t-region)

</details>

</details>

<a id="region-fields"></a>

### 10.4. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| name | `name` | строка |  |

[↑ к содержанию](#содержание)

<a id="period"></a>

## 11. Period

Отчётный период: ключ — год (колонка `year`).

**Хранение** — [`period`](schema.md#t-period)

Статус — `status`: начальный «Active».

<a id="read-period"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="period-states"></a>

### 11.1. Статусы

**Создание:** [OpenPeriod](#openperiod) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Period
  state "Active" as Active
  [*] --> Active: OpenPeriod
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [OpenPeriod](#openperiod) | — | Active | сценариев: 1 · [примеры](#transition-period-create-period-openperiod-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-period-create-period-openperiod-else"></a><a id="transition-period-create-0"></a>Создание → [OpenPeriod](#openperiod) → «Active»: [Свой ключ-число — год; ссылки на регион и прошлый период](scenarios.md#sc-own-period): Clerk

</details>

<a id="period-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [OpenPeriod](#openperiod) → «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [RenamePeriod](#renameperiod): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="period-matrix"></a>

### 11.2. Что можно в каждом статусе

| Статус | [RenamePeriod](#renameperiod) |
| --- | --- |
| Active | ✓ |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="period-commands"></a>

### 11.3. Команды

<a id="openperiod"></a>

#### OpenPeriod

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /periods`](api.md#op-openperiod).
- **Параметры:** *year* (целое), *note* (строка), *regionId* (ссылка: region, необязательное), *previousId* (ссылка: period, необязательное).
- **Создаёт:** «Period» в статусе «Active»; id — *year*.
- **Меняет:** `note` ← *note*; `regionId` ← *regionId*; `previousId` ← *previousId*.
- **Где это видно:**
   - переходы: [создание → Active](#period-states "fsm-Period-create-0")
   - колонки: [`period.note`](schema.md#t-period "erc-period-note"), [`period.region_id`](schema.md#t-period "erc-period-region_id"), [`period.previous_id`](schema.md#t-period "erc-period-previous_id"), [`period.status`](schema.md#t-period "erc-period-status")
- **Примеры:** [Свой ключ-число — год; ссылки на регион и прошлый период](scenarios.md#sc-own-period)
- **Отказы:** [Период этого года уже есть — отказ](scenarios.md#sc-own-period-dup) (AlreadyExists)

<details class="check-examples op-tables" id="op-tables-period-openperiod"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>period</code> — пишет</summary>

- пишет: [`year`](schema.md#t-period "erc-period-year"), [`status`](schema.md#t-period "erc-period-status"), [`note`](schema.md#t-period "erc-period-note"), [`region_id`](schema.md#t-period "erc-period-region_id"), [`previous_id`](schema.md#t-period "erc-period-previous_id")
- [вся таблица](schema.md#t-period)

</details>

</details>

<a id="renameperiod"></a>

#### RenamePeriod

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /periods/{id}/rename`](api.md#op-renameperiod).
- **Параметры:** *note* (строка).
- **Когда:** «Active» — статус не меняется.
- **Проверки:**
   1. `previousId` не указан **или** `previous.note` ≠ пусто — иначе [CaseNotOpen](#casenotopen) · [Сценарии](#evidence-period-renameperiod-guard-casenotopen)
- **Меняет:** `note` ← *note*.
- **Где это видно:**
   - колонки: [`period.note`](schema.md#t-period "erc-period-note")
- **Примеры:** [Команда по своему ключу и связь на агрегат того же вида](scenarios.md#sc-own-period-rename)

<details class="check-examples op-tables" id="op-tables-period-renameperiod"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Period

<details><summary><code>period</code> — запирает, пишет, читает без блокировки</summary>

- пишет: [`status`](schema.md#t-period "erc-period-status"), [`note`](schema.md#t-period "erc-period-note")
- читает без блокировки: [`note`](schema.md#t-period "erc-period-note")
- [вся таблица](schema.md#t-period)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-period-renameperiod-guard-casenotopen"></a><a id="evidence-period-renameperiod-guard-0"></a>**\!has(self.previousId) \|\| previous.note \!= '' → CaseNotOpen**
  - **Условие выполнено · 1**
    - [Команда по своему ключу и связь на агрегат того же вида](scenarios.md#sc-own-period-rename)
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 4, показаны не полностью · 4</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(self.previousId) \|\| previous.note \!= '' | 1: [Команда по своему ключу и связь на агрегат того же вида](scenarios.md#sc-own-period-rename) | — |
| ↳ \!has(self.previousId) | — | 1: [Команда по своему ключу и связь на агрегат того же вида](scenarios.md#sc-own-period-rename) |
| ↳ ↳ has(self.previousId) | 1: [Команда по своему ключу и связь на агрегат того же вида](scenarios.md#sc-own-period-rename) | — |
| ↳ previous.note \!= '' | 1: [Команда по своему ключу и связь на агрегат того же вида](scenarios.md#sc-own-period-rename) | — |

</details>

<a id="period-views"></a>

### 11.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="periodsofregion"></a>

#### PeriodsOfRegion

- **Кто:** Clerk.
- **Параметры:** *regionId* (строка).
- **Показывает:** period, где `regionId` указан **и** `regionId` = *regionId*.
- **Порядок:** `id`.
- **Примеры:** [Периоды региона](scenarios.md#sc-own-periods-of-region)

<a id="period-fields"></a>

### 11.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| note | `note` | строка |  |
| regionId | `regionId` | ссылка: region, необязательное |  |
| previousId | `previousId` | ссылка: period, необязательное |  |

[↑ к содержанию](#содержание)

<a id="probe"></a>

## 12. Probe

**Хранение** — [`probe`](schema.md#t-probe)

Статус — `status`: начальный «Active».

<a id="read-probe"></a>

**Кто видит по id:** Clerk (правила чтения нет).

**Связанные (только чтение):** `children` — probe, у которых `parentId` = id.

<a id="probe-states"></a>

### 12.1. Статусы

**Создание:** команд создания нет. Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Probe
  state "Active" as Active
  [*] --> Active
```

<a id="probe-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="probe-matrix"></a>

### 12.2. Что можно в каждом статусе

Команд над созданной записью нет — таблицы «статус × команда» нет.

<a id="probe-commands"></a>

### 12.3. Команды

Своих команд нет.

<a id="probe-views"></a>

### 12.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="p01notenot"></a>

#### P01NoteNot

- **Кто:** Clerk.
- **Параметры:** *s* (строка).
- **Показывает:** probe, где `note` указан **и** `note` ≠ *s*.
- **Порядок:** `id`.
- **Примеры:** [P01NoteNot s = x](scenarios.md#sc-probe-p01)

<a id="p02notnoteeq"></a>

#### P02NotNoteEq

- **Кто:** Clerk.
- **Параметры:** *s* (строка).
- **Показывает:** probe, где не (`note` указан **и** `note` = *s*).
- **Порядок:** `id`.
- **Примеры:** [P02NotNoteEq s = x](scenarios.md#sc-probe-p02)

<a id="p03nomorle"></a>

#### P03NoMOrLe

- **Кто:** Clerk.
- **Параметры:** *k* (целое).
- **Показывает:** probe, где `m` не указан **или** `m` ≤ *k*.
- **Порядок:** `id`.
- **Примеры:** [P03NoMOrLe k = 4](scenarios.md#sc-probe-p03)

<a id="p04kindin"></a>

#### P04KindIn

- **Кто:** Clerk.
- **Параметры:** *kinds* (список: [CaseKind](#casekind)).
- **Показывает:** probe, где `kind` ∈ *kinds*.
- **Порядок:** `id`.
- **Примеры:** [P04KindIn kinds = [Complaint]](scenarios.md#sc-probe-p04)

<a id="p05kindnotin"></a>

#### P05KindNotIn

- **Кто:** Clerk.
- **Показывает:** probe, где не (`kind` ∈ {«Запрос»}).
- **Порядок:** `id`.
- **Примеры:** [P05KindNotIn](scenarios.md#sc-probe-p05)

<a id="p06search"></a>

#### P06Search

- **Кто:** Clerk.
- **Параметры:** *s* (строка).
- **Показывает:** probe, где `code` в нижнем регистре содержит *s* в нижнем регистре.
- **Порядок:** `id`.
- **Примеры:** [P06Search s = АЛЬФА](scenarios.md#sc-probe-p06)

<a id="p07extrahas"></a>

#### P07ExtraHas

- **Кто:** Clerk.
- **Параметры:** *s* (строка).
- **Показывает:** probe, где *s* ∈ `extra`.
- **Порядок:** `id`.
- **Примеры:** [P07ExtraHas s = tag](scenarios.md#sc-probe-p07)

<a id="p08extranot"></a>

#### P08ExtraNot

- **Кто:** Clerk.
- **Показывает:** probe, где не (`extra`.`x` = «1»).
- **Порядок:** `id`.
- **Примеры:** [P08ExtraNot](scenarios.md#sc-probe-p08)

<a id="p09ownernot"></a>

#### P09OwnerNot

- **Кто:** Clerk.
- **Параметры:** *s* (строка).
- **Показывает:** probe, где `ownerId` не указан **или** `ownerId` ≠ *s*.
- **Порядок:** `id`.
- **Примеры:** [P09OwnerNot s = exp-1](scenarios.md#sc-probe-p09a) · [P09OwnerNot s = nobody](scenarios.md#sc-probe-p09b)

<a id="p10notopencase"></a>

#### P10NotOpenCase

- **Кто:** Clerk.
- **Показывает:** probe, где не (`caseId` указан **и** `kase.status` = «Open»).
- **Порядок:** `id`.
- **Примеры:** [P10NotOpenCase](scenarios.md#sc-probe-p10)

<a id="p11optparam"></a>

#### P11OptParam

- **Кто:** Clerk.
- **Параметры:** *s* (строка, необязательное), *k* (целое).
- **Показывает:** probe, где (*s* не указан **или** `code` = *s*) **и** `n` ≥ *k*.
- **Порядок:** `id`.
- **Примеры:** [P11OptParam k = 2](scenarios.md#sc-probe-p11a) · [P11OptParam s = бета, k = 1](scenarios.md#sc-probe-p11b)

<a id="p12dayflag"></a>

#### P12DayFlag

- **Кто:** Clerk.
- **Параметры:** *d* (дата), *b* (да/нет).
- **Показывает:** probe, где `day` ≥ *d* **и** не (`flag` = *b*).
- **Порядок:** `id`.
- **Примеры:** [P12DayFlag d = 2026-11-01, b = true](scenarios.md#sc-probe-p12)

<a id="p13past"></a>

#### P13Past

- **Кто:** Clerk.
- **Показывает:** probe, где `at` указан **и** `at` < now.
- **Порядок:** `id`.
- **Примеры:** [P13Past](scenarios.md#sc-probe-p13)

<a id="p14notprefix"></a>

#### P14NotPrefix

- **Кто:** Clerk.
- **Параметры:** *s* (строка).
- **Показывает:** probe, где не (`code` начинается с *s*) **или** `n` > 3.
- **Порядок:** `id`.
- **Примеры:** [P14NotPrefix s = альфа](scenarios.md#sc-probe-p14)

<a id="p17notmine"></a>

#### P17NotMine

- **Кто:** Clerk.
- **Показывает:** probe, где `ownerId` не указан **или** **тот, кто выполняет** ≠ `ownerId`.
- **Порядок:** `id`.
- **Примеры:** [P17NotMine — участник есть в staff](scenarios.md#sc-probe-p17) · [P17NotMine — у участника нет строки staff (L-68)](scenarios.md#sc-probe-p17-nostaff)

<a id="p18mine"></a>

#### P18Mine

- **Кто:** Clerk.
- **Показывает:** probe, где `ownerId` указан **и** **тот, кто выполняет** = `ownerId`.
- **Порядок:** `id`.
- **Примеры:** [P18Mine — участник есть в staff](scenarios.md#sc-probe-p18) · [P18Mine — у участника нет строки staff (L-68)](scenarios.md#sc-probe-p18-nostaff)

<a id="p19suffix"></a>

#### P19Suffix

- **Кто:** Clerk.
- **Параметры:** *s* (строка).
- **Показывает:** probe, где `code` заканчивается на *s*.
- **Порядок:** `id`.
- **Примеры:** [P19Suffix s = -2](scenarios.md#sc-probe-p19)

<a id="p20lowerstart"></a>

#### P20LowerStart

- **Кто:** Clerk.
- **Показывает:** probe, где `code` подходит под `^[a-zа-я]`.
- **Порядок:** `id`.
- **Примеры:** [P20LowerStart](scenarios.md#sc-probe-p20)

<a id="p21ascii"></a>

#### P21Ascii

- **Кто:** Clerk.
- **Параметры:** *s* (строка).
- **Показывает:** probe, где `code` в нижнем регистре = *s*.
- **Порядок:** `id`.
- **Примеры:** [P21Ascii s = gamma](scenarios.md#sc-probe-p21)

<a id="p22workdays"></a>

#### P22WorkDays

- **Кто:** Clerk.
- **Параметры:** *k* (целое).
- **Показывает:** probe, где рабочих дней с `day` по date(now) ≥ *k*.
- **Порядок:** `id`.
- **Примеры:** [P22WorkDays k = 20 на 2026-11-30](scenarios.md#sc-probe-p22)

<a id="p23allchildrenflagged"></a>

#### P23AllChildrenFlagged

- **Кто:** Clerk.
- **Показывает:** probe, где `children` не пусто **и** для каждого из `children`: `flag`.
- **Порядок:** `id`.
- **Примеры:** [P23AllChildrenFlagged — у всех детей флаг (бездетные не в счёт)](scenarios.md#sc-probe-p23)

<a id="s01stats"></a>

#### S01Stats

- **Кто:** Clerk.
- **Параметры:** *minN* (целое).
- **Показывает:** probe, где `n` ≥ *minN* **и** `code` в нижнем регистре ≠ «zzz».
- **Порядок:** `id`.
- **Сводка** (ProbeStats) — группы:
   - kind `kind` ← `kind`
   - q `q` ← квартал: `day`

   Итоги по группе:
   - probes `probes` ← сколько записей
   - nn `nn` ← сумма `n` × 2
   - withM `withM` ← сколько записей, где `m` указан **и** `m` > 0
   - avgN `avgN` ← среднее `n`, взвешенное по `n`
   - maxM `maxM` ← наибольшее `m`
   - medianM `medianM` ← медиана `m`
   - openCases `openCases` ← сколько записей, где `caseId` указан **и** `kase.status` = «Open»
- **Примеры:** [S01Stats — ключи и итоги-выражения (Go), часть фильтра только для Go](scenarios.md#sc-probe-s01)

<a id="s02weeks"></a>

#### S02Weeks

- **Кто:** Clerk.
- **Показывает:** probe — все.
- **Порядок:** `id`.
- **Сводка** (ProbeWeeks) — группы:
   - week `week` ← неделя (ISO): `at`

   Итоги по группе:
   - probes `probes` ← сколько записей
- **Примеры:** [S02Weeks — ISO-неделя момента в поясе проекта; без момента — пустой ключ](scenarios.md#sc-probe-s02)

<a id="s03days"></a>

#### S03Days

- **Кто:** Clerk.
- **Показывает:** probe — все.
- **Порядок:** `id`.
- **Сводка** (ProbeDays) — группы:
   - w `w` ← неделя (ISO): `day`
   - q `q` ← квартал: `day`

   Итоги по группе:
   - probes `probes` ← сколько записей
- **Примеры:** [S03Days — неделя и квартал даты целиком в SQL](scenarios.md#sc-probe-s03)

<a id="s04notes"></a>

#### S04Notes

- **Кто:** Clerk.
- **Показывает:** probe — все.
- **Порядок:** `id`.
- **Сводка** (ProbeNotes) — группы:
   - note `note` ← если `note` указан, то `note`, иначе пусто
   - total `total` ← «все»

   Итоги по группе:
   - probes `probes` ← сколько записей
- **Примеры:** [S04Notes — пустой ключ ("") — последней группой; обязательный ключ в необязательном поле строки](scenarios.md#sc-probe-s04)

<a id="s05owners"></a>

#### S05Owners

- **Кто:** Clerk.
- **Показывает:** probe — все.
- **Порядок:** `id`.
- **Сводка** (ProbeOwners) — группы:
   - ownerId `ownerId` ← `ownerId`
   - caseId `caseId` ← `caseId`

   Итоги по группе:
   - probes `probes` ← сколько записей
- **Примеры:** [S05Owners — ключи-ссылки (сотрудник по табельному номеру, заявка) — сводка в базе](scenarios.md#sc-probe-s05)

<a id="p15optflag"></a>

#### P15OptFlag

- **Кто:** Clerk.
- **Параметры:** *b* (да/нет, необязательное).
- **Показывает:** probe, где *b* не указан **или** `flag` = *b*.
- **Порядок:** `id`.
- **Примеры:** [P15OptFlag b = false](scenarios.md#sc-probe-p15) · [P15OptFlag без b — все](scenarios.md#sc-probe-p15-none)

<a id="p16flaggedchild"></a>

#### P16FlaggedChild

- **Кто:** Clerk.
- **Показывает:** probe, где хотя бы для одного из `children`: `flag`.
- **Порядок:** `id`.
- **Примеры:** [P16FlaggedChild — @hasMany по необязательной ссылке (пробы без parentId ничьи)](scenarios.md#sc-probe-p16)

<a id="probe-fields"></a>

### 12.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| code | `code` | строка |  |
| note | `note` | строка, необязательное |  |
| n | `n` | целое |  |
| m | `m` | целое, необязательное |  |
| day | `day` | дата |  |
| at | `at` | момент (дата и время), необязательное |  |
| flag | `flag` | да/нет |  |
| kind | `kind` | [CaseKind](#casekind) |  |
| extra | `extra` | набор значений (json) |  |
| ownerId | `ownerId` | ссылка: staff, необязательное |  |
| caseId | `caseId` | ссылка: заявка, необязательное |  |
| parentId | `parentId` | ссылка: probe, необязательное |  |

[↑ к содержанию](#содержание)

<a id="label"></a>

## 13. Label

**Хранение** — [`label`](schema.md#t-label)

Статус — `status`: начальный «Active».

<a id="read-label"></a>

**Кто видит по id:** никто — только через представления.

<a id="label-states"></a>

### 13.1. Статусы

**Создание:** [CreateLabel](#createlabel) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Label
  state "Active" as Active
  [*] --> Active: CreateLabel
```

Не меняют статус: [Recolor](#recolor).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [CreateLabel](#createlabel) | — | Active | сценариев: 1 · [примеры](#transition-label-create-label-createlabel-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-label-create-label-createlabel-else"></a><a id="transition-label-create-0"></a>Создание → [CreateLabel](#createlabel) → «Active»: [Название — без пробелов по краям и в нижнем регистре](scenarios.md#sc-label-create): Clerk

</details>

<a id="label-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [CreateLabel](#createlabel) → «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [CreateLabel](#createlabel), [Recolor](#recolor): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="label-matrix"></a>

### 13.2. Что можно в каждом статусе

| Статус | [Recolor](#recolor) |
| --- | --- |
| Active | ✓ |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="label-commands"></a>

### 13.3. Команды

<a id="createlabel"></a>

#### CreateLabel

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /labels`](api.md#op-createlabel).
- **Параметры:**
   - *name* (строка; без пробелов по краям, латиница — строчными): не больше 20 символов — иначе [LabelNameTooLong](#labelnametoolong)
   - *color* (строка): одно из: `red`, `green` — иначе [LabelColorInvalid](#labelcolorinvalid)
- **Создаёт:** «Label» в статусе «Active»; id — новый.
- **Меняет:** `name` ← *name*; `color` ← *color*.
- **Где это видно:**
   - переходы: [создание → Active](#label-states "fsm-Label-create-0")
   - колонки: [`label.name`](schema.md#t-label "erc-label-name"), [`label.color`](schema.md#t-label "erc-label-color"), [`label.status`](schema.md#t-label "erc-label-status")
- **Примеры:** [Название — без пробелов по краям и в нижнем регистре](scenarios.md#sc-label-create)
- **Отказы:** [Название — не длиннее 20 символов](scenarios.md#sc-label-create-long) (LabelNameTooLong) · [Цвет — из списка](scenarios.md#sc-label-create-color) (LabelColorInvalid)

<details class="check-examples op-tables" id="op-tables-label-createlabel"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>label</code> — пишет</summary>

- пишет: [`id`](schema.md#t-label "erc-label-id"), [`status`](schema.md#t-label "erc-label-status"), [`name`](schema.md#t-label "erc-label-name"), [`color`](schema.md#t-label "erc-label-color")
- [вся таблица](schema.md#t-label)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-label-createlabel-guard-name-labelnametoolong"></a><a id="evidence-label-createlabel-guard-0"></a>**name · atMost → LabelNameTooLong**
  - **Условие выполнено · 2**
    - [Название — без пробелов по краям и в нижнем регистре](scenarios.md#sc-label-create)
    - [Цвет — из списка](scenarios.md#sc-label-create-color)
  - **Отказ на этом условии · 1**
    - [Название — не длиннее 20 символов](scenarios.md#sc-label-create-long)
- <a id="evidence-label-createlabel-guard-color-labelcolorinvalid"></a><a id="evidence-label-createlabel-guard-1"></a>**color · oneOf → LabelColorInvalid**
  - **Условие выполнено · 1**
    - [Название — без пробелов по краям и в нижнем регистре](scenarios.md#sc-label-create)
  - **Отказ на этом условии · 1**
    - [Цвет — из списка](scenarios.md#sc-label-create-color)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.name) &lt;= 20 | 2: [Название — без пробелов по краям и в нижнем регистре](scenarios.md#sc-label-create); [Цвет — из списка](scenarios.md#sc-label-create-color) | 1: [Название — не длиннее 20 символов](scenarios.md#sc-label-create-long) |
| input.color in \['red', 'green'\] | 1: [Название — без пробелов по краям и в нижнем регистре](scenarios.md#sc-label-create) | 1: [Цвет — из списка](scenarios.md#sc-label-create-color) |

</details>

<a id="recolor"></a>

#### Recolor

- **Кто:** Clerk (HTTP — обработчик в impl/).
- **Откуда вызывается:**
   - HTTP: [`POST /labels/{id}/recolor`](api.md#op-recolor) — обработчик в `impl/`
   - HTTP: `PUT /labels/{id}/color` — маршрут кода проекта (`api.routes`)
- **Параметры:**
   - *color* (строка): одно из: `red`, `green` — иначе [LabelColorInvalid](#labelcolorinvalid)
- **Когда:** «Active» — статус не меняется.
- **Меняет:** `color` ← *color*.
- **Где это видно:**
   - колонки: [`label.color`](schema.md#t-label "erc-label-color")
- **Примеры:** [Сменить цвет (маршрут HTTP — в impl/)](scenarios.md#sc-label-recolor)
- **Отказы:** [Цвет — из списка и при смене](scenarios.md#sc-label-recolor-color) (LabelColorInvalid)

<details class="check-examples op-tables" id="op-tables-label-recolor"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Label

<details><summary><code>label</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-label "erc-label-status"), [`color`](schema.md#t-label "erc-label-color")
- [вся таблица](schema.md#t-label)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-label-recolor-guard-color-labelcolorinvalid"></a><a id="evidence-label-recolor-guard-0"></a>**color · oneOf → LabelColorInvalid**
  - **Условие выполнено · 1**
    - [Сменить цвет (маршрут HTTP — в impl/)](scenarios.md#sc-label-recolor)
  - **Отказ на этом условии · 1**
    - [Цвет — из списка и при смене](scenarios.md#sc-label-recolor-color)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.color in \['red', 'green'\] | 1: [Сменить цвет (маршрут HTTP — в impl/)](scenarios.md#sc-label-recolor) | 1: [Цвет — из списка и при смене](scenarios.md#sc-label-recolor-color) |

</details>

<a id="label-views"></a>

### 13.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="labelbyname"></a>

#### LabelByName

- **Кто:** Clerk.
- **Параметры:** *name* (строка; латиница — строчными).
- **Показывает:** label, где `name` = *name*.
- **Порядок:** `id`.
- **Примеры:** [Поиск по названию — без учёта регистра параметра](scenarios.md#sc-label-by-name)

<a id="label-fields"></a>

### 13.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| name | `name` | строка |  |
| color | `color` | строка |  |

<a id="label-derived"></a>

### 13.6. Вычисляемые поля

| Поле | В коде | Как считается |
| --- | --- | --- |
| подпись | `display` | "`name` (`color`)" |

[↑ к содержанию](#содержание)

<a id="pool"></a>

## 14. Pool

**Хранение** — [`pool`](schema.md#t-pool)

Статус — `status`: начальный «Open».

<a id="read-pool"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="pool-states"></a>

### 14.1. Статусы

**Создание:** команд создания нет. Объявленный начальный статус (`@initial`) — «Open».

```mermaid
stateDiagram-v2
  %% specscript:status Pool
  state "Open" as Open
  [*] --> Open
```

Не меняют статус: [Load](#load), [Take](#take), [Mark](#mark).

<a id="pool-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Open».
- От создания достижимы все статусы: «Open».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="pool-matrix"></a>

### 14.2. Что можно в каждом статусе

| Статус | [Load](#load) | [Take](#take) | [Mark](#mark) |
| --- | --- | --- | --- |
| Open | ✓ | ✓ | ✓ |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="pool-commands"></a>

### 14.3. Команды

<a id="load"></a>

#### Load

Привезли вагоны — свободного больше; поле wagons параметр не трогает.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /pools/{id}/load`](api.md#op-load).
- **Параметры:** *wagons* (целое).
- **Когда:** «Open» — статус не меняется.
- **Меняет:** `free` ← `free` + *wagons*.
- **Где это видно:**
   - колонки: [`pool.free`](schema.md#t-pool "erc-pool-free")
- **Примеры:** [Параметр wagons, который читает эффект, не перезаписывает поле wagons](scenarios.md#sc-sim-param-read)

<details class="check-examples op-tables" id="op-tables-pool-load"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Pool

<details><summary><code>pool</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pool "erc-pool-status"), [`free`](schema.md#t-pool "erc-pool-free")
- [вся таблица](schema.md#t-pool)

</details>

</details>

<a id="take"></a>

#### Take

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Deal: CreateDeal](#createdeal).
- **Параметры:** *n* (целое).
- **Когда:** «Open» — статус не меняется.
- **Проверки:**
   1. *n* > 0 — иначе [NothingFree](#nothingfree) · [Сценарии](#evidence-pool-take-guard-nothingfree)
   2. *n* ≤ `free` — иначе [NotEnough](#notenough) · [Сценарии](#evidence-pool-take-guard-notenough)
- **Меняет:** `free` ← `free` − *n*.
- **Где это видно:**
   - колонки: [`pool.free`](schema.md#t-pool "erc-pool-free")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-pool-take"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Pool

<details><summary><code>pool</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pool "erc-pool-status"), [`free`](schema.md#t-pool "erc-pool-free")
- [вся таблица](schema.md#t-pool)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-pool-take-guard-nothingfree"></a><a id="evidence-pool-take-guard-0"></a>**input.n &gt; 0 → NothingFree**
  - **Условие выполнено · 2**
    - [Один склад в обеих ролях — второй вызов видит изменения первого и отказывает](scenarios.md#sc-sim-factory-same-pool)
    - [Фабрика вызывает две команды — args второй по состоянию до команды](scenarios.md#sc-sim-factory-two-invokes)
  - **Отказ на этом условии · 1**
    - [Вызванная отказала — сделки нет, склады не тронуты](scenarios.md#sc-sim-factory-invoke-refused)
- <a id="evidence-pool-take-guard-notenough"></a><a id="evidence-pool-take-guard-1"></a>**input.n &lt;= self.free → NotEnough**
  В одном сценарии проверка могла выполниться несколько раз с разными результатами.
  - **Условие выполнено · 2**
    - [Один склад в обеих ролях — второй вызов видит изменения первого и отказывает](scenarios.md#sc-sim-factory-same-pool)
    - [Фабрика вызывает две команды — args второй по состоянию до команды](scenarios.md#sc-sim-factory-two-invokes)
  - **Отказ на этом условии · 1**
    - [Один склад в обеих ролях — второй вызов видит изменения первого и отказывает](scenarios.md#sc-sim-factory-same-pool)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.n &gt; 0 | 2: [Один склад в обеих ролях — второй вызов видит изменения первого и отказывает](scenarios.md#sc-sim-factory-same-pool); [Фабрика вызывает две команды — args второй по состоянию до команды](scenarios.md#sc-sim-factory-two-invokes) | 1: [Вызванная отказала — сделки нет, склады не тронуты](scenarios.md#sc-sim-factory-invoke-refused) |
| input.n &lt;= self.free | 2: [Один склад в обеих ролях — второй вызов видит изменения первого и отказывает](scenarios.md#sc-sim-factory-same-pool); [Фабрика вызывает две команды — args второй по состоянию до команды](scenarios.md#sc-sim-factory-two-invokes) | 1: [Один склад в обеих ролях — второй вызов видит изменения первого и отказывает](scenarios.md#sc-sim-factory-same-pool) |

</details>

<a id="mark"></a>

#### Mark

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другие команды: [Deal: CreateDeal](#createdeal), [Deal: Touch](#touch).
- **Параметры:** *note* (строка, необязательное), *dealId* (строка, необязательное).
- **Когда:** «Open» — статус не меняется.
- **Меняет:** `note` ← *note*; `lastDealId` ← *dealId*.
- **Где это видно:**
   - колонки: [`pool.note`](schema.md#t-pool "erc-pool-note"), [`pool.last_deal_id`](schema.md#t-pool "erc-pool-last_deal_id")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-pool-mark"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Pool

<details><summary><code>pool</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pool "erc-pool-status"), [`note`](schema.md#t-pool "erc-pool-note"), [`last_deal_id`](schema.md#t-pool "erc-pool-last_deal_id")
- [вся таблица](schema.md#t-pool)

</details>

</details>

<a id="pool-fields"></a>

### 14.4. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| name | `name` | строка |  |
| free | `free` | целое |  |
| wagons | `wagons` | целое |  |
| note | `note` | строка, необязательное |  |
| lastDealId | `lastDealId` | строка, необязательное |  |
| kind | `kind` | [CaseKind](#casekind) | (0.13.2) поле-перечисление со строкой справочника: сделка читает его через связь — a.kindRow.level |

[↑ к содержанию](#содержание)

<a id="dealextra"></a>

## 15. DealExtra

Доп. расход сделки — обратная связь (

**Хранение** — [`deal_extra`](schema.md#t-deal_extra)

Статус — `status`: начальный «Active».

<a id="read-dealextra"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="dealextra-states"></a>

### 15.1. Статусы

**Создание:** команд создания нет. Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status DealExtra
  state "Active" as Active
  [*] --> Active
```

<a id="dealextra-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="dealextra-matrix"></a>

### 15.2. Что можно в каждом статусе

Команд над созданной записью нет — таблицы «статус × команда» нет.

<a id="dealextra-commands"></a>

### 15.3. Команды

Своих команд нет.

<a id="dealextra-fields"></a>

### 15.4. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| dealId | `dealId` | ссылка: deal |  |
| amount | `amount` | целое |  |

[↑ к содержанию](#содержание)

<a id="deal"></a>

## 16. Deal

**Хранение** — [`deal`](schema.md#t-deal)

Статус — `status`: начальный «Open».

<a id="read-deal"></a>

**Кто видит по id:** Clerk (правила чтения нет).

**Связанные (только чтение):** `extras` — dealextra, у которых `dealId` = id.

<a id="deal-states"></a>

### 16.1. Статусы

**Создание:** [CreateDeal](#createdeal) → «Open». Объявленный начальный статус (`@initial`) — «Open».

```mermaid
stateDiagram-v2
  %% specscript:status Deal
  state "Open" as Open
  [*] --> Open: CreateDeal
  Open --> Open: Touch
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [CreateDeal](#createdeal) | — | Open | сценариев: 1 · [примеры](#transition-deal-create-deal-createdeal-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| Open | [Touch](#touch) | — | Open (тот же) | сценариев: 1 · [примеры](#transition-deal-open-touch-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-deal-create-deal-createdeal-else"></a><a id="transition-deal-create-0"></a>Создание → [CreateDeal](#createdeal) → «Open»: [Фабрика вызывает две команды — args второй по состоянию до команды](scenarios.md#sc-sim-factory-two-invokes): Clerk
- <a id="transition-deal-open-touch-else"></a><a id="transition-deal-0"></a>«Open» → [Touch](#touch) → «Open (тот же)»: [Обычная команда передаёт id сделки в необязательный параметр вызванной](scenarios.md#sc-sim-invoke-optional-param): Clerk

</details>

<a id="deal-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Open»; [CreateDeal](#createdeal) → «Open».
- От создания достижимы все статусы: «Open».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="deal-matrix"></a>

### 16.2. Что можно в каждом статусе

| Статус | [Touch](#touch) |
| --- | --- |
| Open | ↻ Open |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="deal-rules"></a>

### 16.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-deal-spare"></a>сколько останется на складе «a» после сделки | `spare` | `a.free` − `qty` | [DealStatsByLevel](#dealstatsbylevel), [DealYear](#dealyear) |
| <a id="rule-deal-extrastotal"></a>доп. расходы сделки | `extrasTotal` | сумма `amount` по `extras` | [DealYear](#dealyear) |

<a id="deal-commands"></a>

### 16.4. Команды

<a id="createdeal"></a>

#### CreateDeal

Сделка берёт из обоих складов меньшее из свободного — по состоянию до сделки.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /deals`](api.md#op-createdeal).
- **Параметры:** *aId* (ссылка: pool), *bId* (ссылка: pool), *tag* (строка).
- **Создаёт:** «Deal» в статусе «Open»; id — новый.
- **Меняет:** `aId` ← *aId*; `bId` ← *bId*; `qty` ← если `aId.free` < `bId.free`, то `aId.free`, иначе `bId.free`; `level` ← `aId.kindRow`.`level`; вызывает: [Take](#take) (aId); вызывает: [Take](#take) (bId); вызывает: [Mark](#mark) (aId).
- **Где это видно:**
   - переходы: [создание → Open](#deal-states "fsm-Deal-create-0")
   - колонки: [`deal.a_id`](schema.md#t-deal "erc-deal-a_id"), [`deal.b_id`](schema.md#t-deal "erc-deal-b_id"), [`deal.qty`](schema.md#t-deal "erc-deal-qty"), [`deal.level`](schema.md#t-deal "erc-deal-level"), [`deal.status`](schema.md#t-deal "erc-deal-status")
- **Примеры:** [Фабрика вызывает две команды — args второй по состоянию до команды](scenarios.md#sc-sim-factory-two-invokes)
- **Отказы:** [Вызванная отказала — сделки нет, склады не тронуты](scenarios.md#sc-sim-factory-invoke-refused) (NothingFree) · [Один склад в обеих ролях — второй вызов видит изменения первого и отказывает](scenarios.md#sc-sim-factory-same-pool) (NotEnough)

<details class="check-examples op-tables" id="op-tables-deal-createdeal"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Pool (`a`) → Pool (`b`)

<details><summary><code>pool</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pool "erc-pool-status"), [`free`](schema.md#t-pool "erc-pool-free"), [`note`](schema.md#t-pool "erc-pool-note"), [`last_deal_id`](schema.md#t-pool "erc-pool-last_deal_id")
- [вся таблица](schema.md#t-pool)

</details>

<details><summary><code>deal</code> — пишет</summary>

- пишет: [`id`](schema.md#t-deal "erc-deal-id"), [`status`](schema.md#t-deal "erc-deal-status"), [`a_id`](schema.md#t-deal "erc-deal-a_id"), [`b_id`](schema.md#t-deal "erc-deal-b_id"), [`qty`](schema.md#t-deal "erc-deal-qty"), [`level`](schema.md#t-deal "erc-deal-level")
- ссылается: [`a_id`](schema.md#t-deal "erc-deal-a_id") → `pool`, [`b_id`](schema.md#t-deal "erc-deal-b_id") → `pool`
- [вся таблица](schema.md#t-deal)

</details>

</details>

<a id="touch"></a>

#### Touch

Обычная команда: id сделки — в необязательный параметр вызванной.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /deals/{id}/touch`](api.md#op-touch).
- **Когда:** «Open» → «Open».
- **Меняет:** вызывает: [Mark](#mark).
- **Где это видно:**
   - колонки: [`deal.status`](schema.md#t-deal "erc-deal-status")
- **Примеры:** [Обычная команда передаёт id сделки в необязательный параметр вызванной](scenarios.md#sc-sim-invoke-optional-param)

<details class="check-examples op-tables" id="op-tables-deal-touch"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Deal → Pool (`b`)

<details><summary><code>deal</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-deal "erc-deal-status")
- ссылается: [`a_id`](schema.md#t-deal "erc-deal-a_id") → `pool`, [`b_id`](schema.md#t-deal "erc-deal-b_id") → `pool`
- [вся таблица](schema.md#t-deal)

</details>

<details><summary><code>pool</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pool "erc-pool-status"), [`note`](schema.md#t-pool "erc-pool-note"), [`last_deal_id`](schema.md#t-pool "erc-pool-last_deal_id")
- [вся таблица](schema.md#t-pool)

</details>

</details>

<a id="deal-views"></a>

### 16.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="dealstatsbylevel"></a>

#### DealStatsByLevel

- **Кто:** Clerk, система.
- **Параметры:** *minQty* (целое).
- **Показывает:** deal, где `qty` ≥ *minQty* **и** (**роль того, кто выполняет** = «System» **или** `a.free` ≥ 0).
- **Порядок:** `id`.
- **Сводка** (DealStats) — группы:
   - lvl `lvl` ← `a.kindRow`.`level`
   - band `band` ← если [сколько останется на складе «a» после сделки](#rule-deal-spare) < 3, то «low», иначе «high»

   Итоги по группе:
   - deals `deals` ← сколько записей
   - qty `qty` ← сумма `qty`
   - spareTotal `spareTotal` ← сумма `qty` × [сколько останется на складе «a» после сделки](#rule-deal-spare)
   - low `low` ← сколько записей, где [сколько останется на складе «a» после сделки](#rule-deal-spare) < 3
   - avgSpare `avgSpare` ← среднее [сколько останется на складе «a» после сделки](#rule-deal-spare), взвешенное по `qty`
- **Примеры:** [Сводка по правилу и цепочке связей — уровень вида склада, остаток после сделки](scenarios.md#sc-sim-deal-stats)

<a id="dealyear"></a>

#### DealYear

Год сделок — для замера скорости (impl/load_test.go, SPEC_LOAD=1): отбор по дате в SQL, правило и связи — в Go.

- **Кто:** Clerk, система.
- **Параметры:** *from* (дата), *to* (дата).
- **Показывает:** deal, где `day` указан **и** `day` ≥ *from* **и** `day` ≤ *to* **и** (**роль того, кто выполняет** = «System» **или** `a.free` ≥ 0).
- **Порядок:** `id`.
- **Сводка** (DealYearRow) — группы:
   - lvl `lvl` ← `a.kindRow`.`level`
   - band `band` ← если [сколько останется на складе «a» после сделки](#rule-deal-spare) < 3, то «low», иначе «high»
   - q `q` ← квартал: `day`

   Итоги по группе:
   - deals `deals` ← сколько записей
   - qty `qty` ← сумма `qty`
   - spareTotal `spareTotal` ← сумма `qty` × [сколько останется на складе «a» после сделки](#rule-deal-spare)
   - low `low` ← сколько записей, где [сколько останется на складе «a» после сделки](#rule-deal-spare) < 3
   - avgSpare `avgSpare` ← среднее [сколько останется на складе «a» после сделки](#rule-deal-spare), взвешенное по `qty`
   - extras `extras` ← сумма [доп. расходы сделки](#rule-deal-extrastotal)
- **Примеры:** [Сводка за период — по кварталам](scenarios.md#sc-sim-deal-year)

<a id="deal-fields"></a>

### 16.6. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| aId | `aId` | ссылка: pool |  |
| bId | `bId` | ссылка: pool |  |
| qty | `qty` | целое |  |
| level | `level` | целое |  |
| day | `day` | дата, необязательное |  |

[↑ к содержанию](#содержание)

<a id="ticket"></a>

## 17. Обращение · `Ticket`

**Хранение** — [`ticket`](schema.md#t-ticket)

Статус — `status`: начальный «New», конечные «Closed».

<a id="read-ticket"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="ticket-states"></a>

### 17.1. Статусы

**Создание:** [OpenTicket](#openticket) → «New». Объявленный начальный статус (`@initial`) — «New».

```mermaid
stateDiagram-v2
  %% specscript:status Ticket
  state "New" as New
  state "Allocated" as Allocated
  state "Closed" as Closed
  [*] --> New: OpenTicket
  New --> Allocated: Allocate
  Allocated --> Closed: CloseTicket
  Closed --> [*]
```

Не меняют статус: [Remind](#remind), [RemindLater](#remindlater).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [OpenTicket](#openticket) | — | New | сценариев: 6 · [примеры](#transition-ticket-create-ticket-openticket-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| New | [Allocate](#allocate) | — | Allocated | сценариев: 1 · [примеры](#transition-ticket-new-allocate-else) |
| Allocated | [CloseTicket](#closeticket) | — | Closed | сценариев: 1 · [примеры](#transition-ticket-allocated-closeticket-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-ticket-create-ticket-openticket-else"></a><a id="transition-ticket-create-0"></a>Создание → [OpenTicket](#openticket) → «New»: [Срок — 36 рабочих часов с пятницы 15:00 — вторник 03:00; краткое наименование без формы собственности и кавычек](scenarios.md#sc-hours-open): Clerk; [Срок ровно на конце рабочего дня — 24:00 пятницы, а не понедельник; кавычки "…" тоже убираются](scenarios.md#sc-hours-open-end-of-day): Clerk; [Открыто в субботу — отсчёт с 00:00 понедельника](scenarios.md#sc-hours-open-weekend): Clerk; [Праздник (04.11) — ноль часов](scenarios.md#sc-hours-open-holiday): Clerk; [Рабочая суббота — сутки рабочих часов](scenarios.md#sc-hours-open-workday-saturday): Clerk; [Через Новый год — календари двух лет](scenarios.md#sc-hours-open-new-year): Clerk
- <a id="transition-ticket-new-allocate-else"></a><a id="transition-ticket-0"></a>«New» → [Allocate](#allocate) → «Allocated»: [Выделено — время команды](scenarios.md#sc-hours-allocate): Clerk
- <a id="transition-ticket-allocated-closeticket-else"></a><a id="transition-ticket-1"></a>«Allocated» → [CloseTicket](#closeticket) → «Closed»: [Закрыто — рабочих часов в работе (пятница 9 + понедельник 24 + вторник 3, неполный час не в счёт)](scenarios.md#sc-hours-close): Clerk

</details>

<a id="ticket-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «New»; [OpenTicket](#openticket) → «New».
- От создания достижимы все статусы: «New», «Allocated», «Closed».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Remind](#remind), [RemindLater](#remindlater): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="ticket-matrix"></a>

### 17.2. Что можно в каждом статусе

| Статус | [Allocate](#allocate) | [Remind](#remind) | [RemindLater](#remindlater) | [ShiftDeadline](#shiftdeadline) | [CloseTicket](#closeticket) |
| --- | --- | --- | --- | --- | --- |
| New | → Allocated | ✗ NotAllocated (по умолчанию) | ✗ NotAllocated (по умолчанию) | ✓ | ✗ NotAllocated (по умолчанию) |
| Allocated | ✗ AlreadyAllocated (по умолчанию) | ✓ | ✓ | ✓ | → Closed |
| Closed | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) | ✗ RecordClosed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="ticket-commands"></a>

### 17.3. Команды

<a id="openticket"></a>

#### OpenTicket

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tickets`](api.md#op-openticket).
- **Параметры:** *name* (строка), *hours* (целое).
- **Создаёт:** «Обращение» в статусе «New»; id — новый.
- **Меняет:** `наименование` ← *name*; `краткое наименование` ← *name* без `^(ООО|АО|ПАО|ОАО)[ ]*` без `[«»"]` без пробелов по краям; `срок` ← now + *hours* рабочих часов.
- **Где это видно:**
   - переходы: [создание → New](#ticket-states "fsm-Ticket-create-0")
   - колонки: [`ticket.name`](schema.md#t-ticket "erc-ticket-name"), [`ticket.short_name`](schema.md#t-ticket "erc-ticket-short_name"), [`ticket.deadline_at`](schema.md#t-ticket "erc-ticket-deadline_at"), [`ticket.status`](schema.md#t-ticket "erc-ticket-status")
- **Примеры:** [Срок — 36 рабочих часов с пятницы 15:00 — вторник 03:00; краткое наименование без формы собственности и кавычек](scenarios.md#sc-hours-open) · [Срок ровно на конце рабочего дня — 24:00 пятницы, а не понедельник; кавычки "…" тоже убираются](scenarios.md#sc-hours-open-end-of-day) · [Открыто в субботу — отсчёт с 00:00 понедельника](scenarios.md#sc-hours-open-weekend) · [Праздник (04.11) — ноль часов](scenarios.md#sc-hours-open-holiday) · [Рабочая суббота — сутки рабочих часов](scenarios.md#sc-hours-open-workday-saturday) · [Через Новый год — календари двух лет](scenarios.md#sc-hours-open-new-year)
- **Отказы:** [Срок уходит в год без календаря — отказ](scenarios.md#sc-hours-open-no-calendar) (NoWorkCalendar)

<details class="check-examples op-tables" id="op-tables-ticket-openticket"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>ticket</code> — пишет</summary>

- пишет: [`id`](schema.md#t-ticket "erc-ticket-id"), [`status`](schema.md#t-ticket "erc-ticket-status"), [`name`](schema.md#t-ticket "erc-ticket-name"), [`short_name`](schema.md#t-ticket "erc-ticket-short_name"), [`deadline_at`](schema.md#t-ticket "erc-ticket-deadline_at")
- [вся таблица](schema.md#t-ticket)

</details>

</details>

<a id="allocate"></a>

#### Allocate

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tickets/{id}/allocate`](api.md#op-allocate).
- **Когда:** «New» → «Allocated».
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные); в остальных статусах — [AlreadyAllocated](#alreadyallocated).
- **Меняет:** `выделено` ← now; `напомнено` ← now.
- **Где это видно:**
   - переходы: [New → Allocated](#ticket-states "fsm-Ticket-edge-0")
   - колонки: [`ticket.allocated_at`](schema.md#t-ticket "erc-ticket-allocated_at"), [`ticket.reminded_at`](schema.md#t-ticket "erc-ticket-reminded_at"), [`ticket.status`](schema.md#t-ticket "erc-ticket-status")
- **Примеры:** [Выделено — время команды](scenarios.md#sc-hours-allocate)
- **Отказы:** [Распределённую заявку не распределить снова](scenarios.md#sc-hours-allocate-twice) (AlreadyAllocated)

<details class="check-examples op-tables" id="op-tables-ticket-allocate"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Обращение

<details><summary><code>ticket</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-ticket "erc-ticket-status"), [`allocated_at`](schema.md#t-ticket "erc-ticket-allocated_at"), [`reminded_at`](schema.md#t-ticket "erc-ticket-reminded_at")
- [вся таблица](schema.md#t-ticket)

</details>

</details>

<a id="remind"></a>

#### Remind

- **Кто:** система.
- **Откуда вызывается:** только код проекта: по HTTP, сообщением, таймером и другими командами не вызывается.
- **Когда:** «Allocated» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные); в остальных статусах — [NotAllocated](#notallocated).
- **Проверки:**
   1. `напомнено` указан **и** рабочих часов с `напомнено` по now ≥ 4 — иначе [TooEarlyToRemind](#tooearlytoremind) · [Сценарии](#evidence-ticket-remind-guard-tooearlytoremind)
- **Меняет:** `напомнено` ← now.
- **Где это видно:**
   - колонки: [`ticket.reminded_at`](schema.md#t-ticket "erc-ticket-reminded_at")
- **Примеры:** [Напоминание — прошло 4 рабочих часа и больше (пятница 9 + понедельник 2)](scenarios.md#sc-hours-remind)
- **Отказы:** [Рано напоминать — выходные не в счёт (пятница 2 + понедельник 1)](scenarios.md#sc-hours-remind-early) (TooEarlyToRemind) · [Нераспределённой заявке не напоминают](scenarios.md#sc-hours-remind-new) (NotAllocated)

<details class="check-examples op-tables" id="op-tables-ticket-remind"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Обращение

<details><summary><code>ticket</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-ticket "erc-ticket-status"), [`reminded_at`](schema.md#t-ticket "erc-ticket-reminded_at")
- [вся таблица](schema.md#t-ticket)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-ticket-remind-guard-tooearlytoremind"></a><a id="evidence-ticket-remind-guard-0"></a>**has(self.remindedAt) && workHoursBetween(self.remindedAt, now) &gt;= 4 → TooEarlyToRemind**
  - **Условие выполнено · 1**
    - [Напоминание — прошло 4 рабочих часа и больше (пятница 9 + понедельник 2)](scenarios.md#sc-hours-remind)
  - **Отказ на этом условии · 1**
    - [Рано напоминать — выходные не в счёт (пятница 2 + понедельник 1)](scenarios.md#sc-hours-remind-early)

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| has(self.remindedAt) && workHoursBetween(self.remindedAt, now) &gt;= 4 | 1: [Напоминание — прошло 4 рабочих часа и больше (пятница 9 + понедельник 2)](scenarios.md#sc-hours-remind) | 1: [Рано напоминать — выходные не в счёт (пятница 2 + понедельник 1)](scenarios.md#sc-hours-remind-early) |
| ↳ has(self.remindedAt) | 2: [Напоминание — прошло 4 рабочих часа и больше (пятница 9 + понедельник 2)](scenarios.md#sc-hours-remind); [Рано напоминать — выходные не в счёт (пятница 2 + понедельник 1)](scenarios.md#sc-hours-remind-early) | — |
| ↳ workHoursBetween(self.remindedAt, now) &gt;= 4 | 1: [Напоминание — прошло 4 рабочих часа и больше (пятница 9 + понедельник 2)](scenarios.md#sc-hours-remind) | 1: [Рано напоминать — выходные не в счёт (пятница 2 + понедельник 1)](scenarios.md#sc-hours-remind-early) |

</details>

<a id="remindlater"></a>

#### RemindLater

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tickets/{id}/remind-later`](api.md#op-remindlater).
- **Параметры:**
   - *minutes* (целое): не меньше 1 — иначе [DelayInvalid](#delayinvalid); не больше 1440 — иначе [DelayInvalid](#delayinvalid)
- **Когда:** «Allocated» — статус не меняется.
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные); в остальных статусах — [NotAllocated](#notallocated).
- **Проверки:**
   1. now с 07:00 до 22:00 дня date(now) — иначе [QuietHours](#quiethours) · [Сценарии](#evidence-ticket-remindlater-guard-quiethours)
- **Меняет:** `напомнено` ← now + *minutes* мин..
- **Где это видно:**
   - колонки: [`ticket.reminded_at`](schema.md#t-ticket "erc-ticket-reminded_at")
- **Примеры:** [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later) · [Отложить можно и на минуту](scenarios.md#sc-hours-remind-later-minute) · [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day)
- **Отказы:** [В 22:00 откладывать уже нельзя](scenarios.md#sc-hours-remind-later-quiet) (QuietHours) · [Отложить на ноль минут нельзя](scenarios.md#sc-hours-remind-later-zero) (DelayInvalid) · [Отложить больше чем на сутки нельзя](scenarios.md#sc-hours-remind-later-too-far) (DelayInvalid) · [Откладывать напоминание у невыделенного обращения — отказ по умолчанию](scenarios.md#sc-hours-remind-later-new) (NotAllocated)

<details class="check-examples op-tables" id="op-tables-ticket-remindlater"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Обращение

<details><summary><code>ticket</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-ticket "erc-ticket-status"), [`reminded_at`](schema.md#t-ticket "erc-ticket-reminded_at")
- [вся таблица](schema.md#t-ticket)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-ticket-remindlater-guard-minutes-atleast-delayinvalid"></a><a id="evidence-ticket-remindlater-guard-0"></a>**minutes · atLeast → DelayInvalid**
  - **Условие выполнено · 5**
    - [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later)
    - [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day)
    - [Отложить можно и на минуту](scenarios.md#sc-hours-remind-later-minute)
    - [В 22:00 откладывать уже нельзя](scenarios.md#sc-hours-remind-later-quiet)
    - [Отложить больше чем на сутки нельзя](scenarios.md#sc-hours-remind-later-too-far)
  - **Отказ на этом условии · 1**
    - [Отложить на ноль минут нельзя](scenarios.md#sc-hours-remind-later-zero)
- <a id="evidence-ticket-remindlater-guard-minutes-atmost-delayinvalid"></a><a id="evidence-ticket-remindlater-guard-1"></a>**minutes · atMost → DelayInvalid**
  - **Условие выполнено · 4**
    - [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later)
    - [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day)
    - [Отложить можно и на минуту](scenarios.md#sc-hours-remind-later-minute)
    - [В 22:00 откладывать уже нельзя](scenarios.md#sc-hours-remind-later-quiet)
  - **Отказ на этом условии · 1**
    - [Отложить больше чем на сутки нельзя](scenarios.md#sc-hours-remind-later-too-far)
- <a id="evidence-ticket-remindlater-guard-quiethours"></a><a id="evidence-ticket-remindlater-guard-2"></a>**now &gt;= atTime(date(now), '07:00') && now &lt; atTime(date(now), '22:00') → QuietHours**
  - **Условие выполнено · 3**
    - [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later)
    - [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day)
    - [Отложить можно и на минуту](scenarios.md#sc-hours-remind-later-minute)
  - **Отказ на этом условии · 1**
    - [В 22:00 откладывать уже нельзя](scenarios.md#sc-hours-remind-later-quiet)

</details>

<details class="check-examples"><summary>Исходы условий · 5, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.minutes &gt;= 1 | 5: [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later); [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day); … | 1: [Отложить на ноль минут нельзя](scenarios.md#sc-hours-remind-later-zero) |
| input.minutes &lt;= 1440 | 4: [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later); [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day); … | 1: [Отложить больше чем на сутки нельзя](scenarios.md#sc-hours-remind-later-too-far) |
| now &gt;= atTime(date(now), '07:00') && now &lt; atTime(date(now), '22:00') | 3: [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later); [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day); … | 1: [В 22:00 откладывать уже нельзя](scenarios.md#sc-hours-remind-later-quiet) |
| ↳ now &gt;= atTime(date(now), '07:00') | 4: [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later); [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day); … | — |
| ↳ now &lt; atTime(date(now), '22:00') | 3: [Отложить напоминание на полтора часа — ровно в 07:00 уже можно](scenarios.md#sc-hours-remind-later); [Отложить можно не больше чем на сутки — ровно сутки подходят](scenarios.md#sc-hours-remind-later-day); … | 1: [В 22:00 откладывать уже нельзя](scenarios.md#sc-hours-remind-later-quiet) |

</details>

<a id="shiftdeadline"></a>

#### ShiftDeadline

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tickets/{id}/shift-deadline`](api.md#op-shiftdeadline).
- **Параметры:** *hours* (целое).
- **Когда:** «New», «Allocated».
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные).
- **Варианты** (первый подходящий):
   1. если `срок` указан → статус не меняется: `срок` ← `срок` + *hours* рабочих часов
   2. иначе → статус не меняется
- **Где это видно:**
   - колонки: [`ticket.deadline_at`](schema.md#t-ticket "erc-ticket-deadline_at")
- **Примеры:** [Срок раньше на 36 рабочих часов — через выходные назад](scenarios.md#sc-hours-shift-back) · [Без срока — переносить нечего](scenarios.md#sc-hours-shift-none)

<details class="check-examples op-tables" id="op-tables-ticket-shiftdeadline"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Обращение

<details><summary><code>ticket</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-ticket "erc-ticket-status"), [`deadline_at`](schema.md#t-ticket "erc-ticket-deadline_at")
- [вся таблица](schema.md#t-ticket)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| has(self.deadlineAt) | 1: [Срок раньше на 36 рабочих часов — через выходные назад](scenarios.md#sc-hours-shift-back) | 1: [Без срока — переносить нечего](scenarios.md#sc-hours-shift-none) |
| иначе | 1: [Без срока — переносить нечего](scenarios.md#sc-hours-shift-none) | не требуется |

</details>

<a id="closeticket"></a>

#### CloseTicket

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tickets/{id}/close`](api.md#op-closeticket).
- **Когда:** «Allocated» → «Closed».
- **Отказ по статусу:** «Closed» — [RecordClosed](#recordclosed) (конечные); в остальных статусах — [NotAllocated](#notallocated).
- **Меняет:** `рабочих часов в работе` ← если `выделено` указан, то рабочих часов с `выделено` по now, иначе 0.
- **Где это видно:**
   - переходы: [Allocated → Closed](#ticket-states "fsm-Ticket-edge-1")
   - колонки: [`ticket.hours_spent`](schema.md#t-ticket "erc-ticket-hours_spent"), [`ticket.status`](schema.md#t-ticket "erc-ticket-status")
- **Примеры:** [Закрыто — рабочих часов в работе (пятница 9 + понедельник 24 + вторник 3, неполный час не в счёт)](scenarios.md#sc-hours-close)
- **Отказы:** [Нераспределённую заявку не закрыть](scenarios.md#sc-hours-close-new) (NotAllocated)

<details class="check-examples op-tables" id="op-tables-ticket-closeticket"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Обращение

<details><summary><code>ticket</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-ticket "erc-ticket-status"), [`hours_spent`](schema.md#t-ticket "erc-ticket-hours_spent")
- [вся таблица](schema.md#t-ticket)

</details>

</details>

<a id="ticket-views"></a>

### 17.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="staletickets"></a>

#### StaleTickets

- **Кто:** Clerk.
- **Показывает:** обращение, где `status` = «Allocated» **и** `выделено` указан **и** рабочих часов с `выделено` по now ≥ 24.
- **Порядок:** `id`.
- **Примеры:** [Сигнал — сутки рабочего времени с выделения (выходные не в счёт)](scenarios.md#sc-hours-stale)
- **Отказы:** [Сигнал без календаря года — отказ](scenarios.md#sc-hours-stale-no-calendar) (NoWorkCalendar)

<a id="allocatedon"></a>

#### AllocatedOn

- **Кто:** Clerk.
- **Параметры:** *day* (дата).
- **Показывает:** обращение, где `выделено` указан **и** `выделено` ≥ начало дня *day* **и** `выделено` ≤ endOfDay(*day*).
- **Порядок:** `id`.
- **Примеры:** [Выделено за день — границы суток по поясу проекта](scenarios.md#sc-hours-allocated-on)

<a id="duewithin"></a>

#### DueWithin

- **Кто:** Clerk.
- **Параметры:** *hours* (целое).
- **Показывает:** обращение, где `срок` указан **и** `срок` ≤ now + *hours* рабочих часов.
- **Порядок:** `id`.
- **Примеры:** [Срок в ближайшие 24 рабочих часа — с пятницы 15:00 до понедельника 15:00](scenarios.md#sc-hours-due-within)

<a id="ticket-fields"></a>

### 17.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| наименование | `name` | строка |  |
| краткое наименование | `shortName` | строка |  |
| срок | `deadlineAt` | момент (дата и время), необязательное |  |
| выделено | `allocatedAt` | момент (дата и время), необязательное |  |
| напомнено | `remindedAt` | момент (дата и время), необязательное |  |
| рабочих часов в работе | `hoursSpent` | целое, необязательное |  |

[↑ к содержанию](#содержание)

<a id="lot"></a>

## 18. Lot

Партия груза: числа с фиксированной точкой — вес в сотых тонны (6000 = 60,00 т), влажность в десятых процента. Хранятся и считаются целыми: вес партии — вагоны × норма вагона (норма уже в сотых).

**Хранение** — [`lot`](schema.md#t-lot)

Статус — `status`: начальный «Open», конечные «Shipped».

<a id="read-lot"></a>

**Кто видит по id:** Clerk (правила чтения нет). **Примеры:** [Партия по id — вес и влажность](scenarios.md#sc-lot-read)

<a id="lot-states"></a>

### 18.1. Статусы

**Создание:** [CreateLot](#createlot) → «Open». Объявленный начальный статус (`@initial`) — «Open».

```mermaid
stateDiagram-v2
  %% specscript:status Lot
  state "Open" as Open
  state "Shipped" as Shipped
  [*] --> Open: CreateLot
  Open --> Shipped: Ship
  Shipped --> [*]
```

Не меняют статус: [SetMoisture](#setmoisture).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [CreateLot](#createlot) | — | Open | сценариев: 1 · [примеры](#transition-lot-create-lot-createlot-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| Open | [Ship](#ship) | — | Shipped | сценариев: 1 · [примеры](#transition-lot-open-ship-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-lot-create-lot-createlot-else"></a><a id="transition-lot-create-0"></a>Создание → [CreateLot](#createlot) → «Open»: [Создать партию — вес считается целыми (вагоны × норма в сотых тонны)](scenarios.md#sc-lot-create): Clerk
- <a id="transition-lot-open-ship-else"></a><a id="transition-lot-0"></a>«Open» → [Ship](#ship) → «Shipped»: [Отгрузить партию не легче заданного веса — событие с весом](scenarios.md#sc-lot-ship): Clerk

</details>

<a id="lot-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Open»; [CreateLot](#createlot) → «Open».
- От создания достижимы все статусы: «Open», «Shipped».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="lot-matrix"></a>

### 18.2. Что можно в каждом статусе

| Статус | [SetMoisture](#setmoisture) | [Ship](#ship) |
| --- | --- | --- |
| Open | ✓ | → Shipped |
| Shipped | ✗ LotIsShipped (конечный) | ✗ LotIsShipped (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="lot-commands"></a>

### 18.3. Команды

<a id="createlot"></a>

#### CreateLot

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /lots`](api.md#op-createlot).
- **Параметры:**
   - *wagons* (целое)
   - *norm* (число, 2 знака после запятой; хранится целым × 100, единица t): не меньше 1,00 — иначе [TooLight](#toolight)
   - *price* (целое)
- **Создаёт:** «Lot» в статусе «Open»; id — новый.
- **Расчёт** (по состоянию до команды)**:**
   - <a id="let-lot-createlot-weight"></a>вес партии (т) = *wagons* × *norm*
- **Меняет:** `вагонов` ← *wagons*; `норма вагона (т)` ← *norm*; `вес (т)` ← [вес партии (т)](#let-lot-createlot-weight); `цена за тонну (коп.)` ← *price*.
- **Гарантирует** (после команды; нарушение — ошибка реализации, всё откатывается)**:**
   - tons-from-input: `вес (т)` после = [вес партии (т)](#let-lot-createlot-weight) **и** `status` после = «Open»
- **Где это видно:**
   - переходы: [создание → Open](#lot-states "fsm-Lot-create-0")
   - колонки: [`lot.wagons`](schema.md#t-lot "erc-lot-wagons"), [`lot.norm`](schema.md#t-lot "erc-lot-norm"), [`lot.tons`](schema.md#t-lot "erc-lot-tons"), [`lot.price`](schema.md#t-lot "erc-lot-price"), [`lot.status`](schema.md#t-lot "erc-lot-status")
- **Примеры:** [Создать партию — вес считается целыми (вагоны × норма в сотых тонны)](scenarios.md#sc-lot-create)
- **Отказы:** [Норма вагона меньше 1,00 т — отказ (ограничение ввода в сотых)](scenarios.md#sc-lot-create-too-light) (TooLight)

<details class="check-examples op-tables" id="op-tables-lot-createlot"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>lot</code> — пишет</summary>

- пишет: [`id`](schema.md#t-lot "erc-lot-id"), [`status`](schema.md#t-lot "erc-lot-status"), [`wagons`](schema.md#t-lot "erc-lot-wagons"), [`norm`](schema.md#t-lot "erc-lot-norm"), [`tons`](schema.md#t-lot "erc-lot-tons"), [`price`](schema.md#t-lot "erc-lot-price")
- [вся таблица](schema.md#t-lot)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-lot-createlot-guard-norm-toolight"></a><a id="evidence-lot-createlot-guard-0"></a>**norm · atLeast → TooLight**
  - **Условие выполнено · 1**
    - [Создать партию — вес считается целыми (вагоны × норма в сотых тонны)](scenarios.md#sc-lot-create)
  - **Отказ на этом условии · 1**
    - [Норма вагона меньше 1,00 т — отказ (ограничение ввода в сотых)](scenarios.md#sc-lot-create-too-light)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.norm &gt;= 100 | 1: [Создать партию — вес считается целыми (вагоны × норма в сотых тонны)](scenarios.md#sc-lot-create) | 1: [Норма вагона меньше 1,00 т — отказ (ограничение ввода в сотых)](scenarios.md#sc-lot-create-too-light) |

</details>

<a id="setmoisture"></a>

#### SetMoisture

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /lots/{id}/set-moisture`](api.md#op-setmoisture).
- **Параметры:** *moisture* (число, 1 знак после запятой; хранится целым × 10).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Shipped» — [LotIsShipped](#lotisshipped) (конечные).
- **Меняет:** `влажность (%)` ← *moisture*.
- **Где это видно:**
   - колонки: [`lot.moisture`](schema.md#t-lot "erc-lot-moisture")
- **Примеры:** [Влажность — один знак после запятой](scenarios.md#sc-lot-moisture)
- **Отказы:** [Отгруженную партию не меняют](scenarios.md#sc-lot-shipped) (LotIsShipped)

<details class="check-examples op-tables" id="op-tables-lot-setmoisture"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Lot

<details><summary><code>lot</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lot "erc-lot-status"), [`moisture`](schema.md#t-lot "erc-lot-moisture")
- [вся таблица](schema.md#t-lot)

</details>

</details>

<a id="ship"></a>

#### Ship

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /lots/{id}/ship`](api.md#op-ship).
- **Параметры:** *minTons* (число, 2 знака после запятой; хранится целым × 100, единица t).
- **Когда:** «Open» → «Shipped».
- **Отказ по статусу:** «Shipped» — [LotIsShipped](#lotisshipped) (конечные).
- **Расчёт** (по состоянию до команды)**:**
   - <a id="let-lot-ship-enough"></a>партия не легче заданного = `вес (т)` ≥ *minTons*
   - <a id="let-lot-ship-cost"></a>стоимость (коп.) = `вес (т)` × `цена за тонну (коп.)` ÷ 100
- **Проверки:**
   1. [партия не легче заданного](#let-lot-ship-enough) — иначе [TooLight](#toolight) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-lot-ship-guard-toolight)
- **События:** [LotShipped](#lotshipped).
- **В событии:** [LotShipped](#lotshipped): cost = [стоимость (коп.)](#let-lot-ship-cost).
- **Гарантирует** (после команды; нарушение — ошибка реализации, всё откатывается)**:**
   - weight-kept: `вес (т)` после = `вес (т)` до **и** `цена за тонну (коп.)` после = `цена за тонну (коп.)` до
- **Где это видно:**
   - переходы: [Open → Shipped](#lot-states "fsm-Lot-edge-0")
   - колонки: [`lot.status`](schema.md#t-lot "erc-lot-status")
- **Примеры:** [Отгрузить партию не легче заданного веса — событие с весом](scenarios.md#sc-lot-ship)
- **Отказы:** [Партия легче заданного веса — отказ](scenarios.md#sc-lot-ship-too-light) (TooLight)

<details class="check-examples op-tables" id="op-tables-lot-ship"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Lot

<details><summary><code>lot</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lot "erc-lot-status")
- [вся таблица](schema.md#t-lot)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-lot-ship-guard-toolight"></a><a id="evidence-lot-ship-guard-0"></a>**enough → TooLight**
  - **Условие выполнено · 1**
    - [Отгрузить партию не легче заданного веса — событие с весом](scenarios.md#sc-lot-ship)
  - **Отказ на этом условии · 1**
    - [Партия легче заданного веса — отказ](scenarios.md#sc-lot-ship-too-light)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| enough | 1: [Отгрузить партию не легче заданного веса — событие с весом](scenarios.md#sc-lot-ship) | 1: [Партия легче заданного веса — отказ](scenarios.md#sc-lot-ship-too-light) |

</details>

<a id="lot-views"></a>

### 18.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="heavylots"></a>

#### HeavyLots

- **Кто:** Clerk.
- **Параметры:** *minTons* (число, 2 знака после запятой; хранится целым × 100, единица t).
- **Показывает:** по одному на каждый «Lot», где `вес (т)` ≥ *minTons*.
- **Состав** (LotWeight):
   - tons `tons` ← `вес (т)`
   - moisture `moisture` ← `влажность (%)`
- **Порядок:** `вес (т)`, `id`.
- **Примеры:** [Тяжёлые партии — параметр и элементы проекции с запятой](scenarios.md#sc-lot-heavy)

<a id="lottotals"></a>

#### LotTotals

- **Кто:** Clerk.
- **Показывает:** lot — все.
- **Порядок:** `id`.
- **Сводка** (LotTotalsRow) — группы:
   - status `status` ← `status`

   Итоги по группе:
   - lots `lots` ← сколько записей
   - tons `tons` ← сумма `вес (т)`
   - avgTons `avgTons` ← среднее `вес (т)`
   - avgWagons `avgWagons` ← среднее `вагонов`
   - avgTonsW `avgTonsW` ← среднее `вес (т)` + 0, взвешенное по `вагонов`
- **Примеры:** [Сводка партий — общий и средний вес, среднее вагонов по статусу](scenarios.md#sc-lot-totals)

<a id="lot-fields"></a>

### 18.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| вагонов | `wagons` | целое |  |
| норма вагона (т) | `norm` | число, 2 знака после запятой; хранится целым × 100, единица t |  |
| вес (т) | `tons` | число, 2 знака после запятой; хранится целым × 100, единица t |  |
| влажность (%) | `moisture` | число, 1 знак после запятой; хранится целым × 10, необязательное |  |
| цена за тонну (коп.) | `price` | целое |  |

[↑ к содержанию](#содержание)

<a id="meter"></a>

## 19. Meter

Счётчик (

**Хранение** — [`meter`](schema.md#t-meter) · [`meter_marks`](schema.md#t-meter_marks) (отметки)

Статус — `status`: начальный «Active», конечные «Sealed».

<a id="read-meter"></a>

**Кто видит по id:** Clerk (правила чтения нет). **Примеры:** [Счётчик по id — все целые точно](scenarios.md#sc-meter-by-id)

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| self.reading &gt;= 0 | 10: [Прибор из реестра другого сервиса](scenarios.md#sc-meter-import); [Простой прибор из реестра — шаг один](scenarios.md#sc-meter-import-basic); … | не требуется |

</details>

<a id="meter-states"></a>

### 19.1. Статусы

**Создание:** [InstallMeter](#installmeter) → «Active»; [ImportMeter](#importmeter) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Meter
  state "Active" as Active
  state "Sealed" as Sealed
  [*] --> Active: InstallMeter, ImportMeter
  Active --> Sealed: Seal
  Sealed --> [*]
```

Не меняют статус: [Report](#report).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [InstallMeter](#installmeter) | — | Active | сценариев: 2 · [примеры](#transition-meter-create-meter-installmeter-else) |
| [ImportMeter](#importmeter) | — | Active | сценариев: 2 · [примеры](#transition-meter-create-meter-importmeter-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| Active | [Seal](#seal) | — | Sealed | сценариев: 1 · [примеры](#transition-meter-active-seal-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-meter-create-meter-installmeter-else"></a><a id="transition-meter-create-0"></a>Создание → [InstallMeter](#installmeter) → «Active»: [Поставить счётчик — номер у верхнего предела, показание за 2^53, тариф с сотыми у предела](scenarios.md#sc-meter-install): Clerk; [Номер у нижнего предела int64](scenarios.md#sc-meter-install-min): Clerk
- <a id="transition-meter-create-meter-importmeter-else"></a><a id="transition-meter-create-1"></a>Создание → [ImportMeter](#importmeter) → «Active»: [Прибор из реестра другого сервиса](scenarios.md#sc-meter-import): System; [Простой прибор из реестра — шаг один](scenarios.md#sc-meter-import-basic): System
- <a id="transition-meter-active-seal-else"></a><a id="transition-meter-0"></a>«Active» → [Seal](#seal) → «Sealed»: [Опломбировать счётчик](scenarios.md#sc-meter-seal): Clerk

</details>

<a id="meter-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [InstallMeter](#installmeter) → «Active»; [ImportMeter](#importmeter) → «Active».
- От создания достижимы все статусы: «Active», «Sealed».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Report](#report), [ImportMeter](#importmeter): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="meter-matrix"></a>

### 19.2. Что можно в каждом статусе

| Статус | [Read](#read) | [Report](#report) | [Seal](#seal) |
| --- | --- | --- | --- |
| Active | ✓ | ✓ | → Sealed |
| Sealed | ✗ MeterIsSealed (конечный) | ✗ MeterIsSealed (конечный) | ✗ MeterIsSealed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="meter-commands"></a>

### 19.3. Команды

<a id="installmeter"></a>

#### InstallMeter

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /meters`](api.md#op-installmeter).
- **Параметры:**
   - *serial* (целое, во весь int64)
   - *reading* (целое, во весь int64): не меньше 0 — иначе [TooMuch](#toomuch)
   - *tariff* (число, 2 знака после запятой; хранится целым × 100, во весь int64)
- **Создаёт:** «Meter» в статусе «Active»; id — новый.
- **Меняет:** `номер прибора` ← *serial*; `показание` ← *reading*; `тариф (с сотыми)` ← *tariff*; `отметки` ← пусто; `шаг` ← 1.
- **Где это видно:**
   - переходы: [создание → Active](#meter-states "fsm-Meter-create-0")
   - колонки: [`meter.serial`](schema.md#t-meter "erc-meter-serial"), [`meter.reading`](schema.md#t-meter "erc-meter-reading"), [`meter.tariff`](schema.md#t-meter "erc-meter-tariff"), [`meter_marks.value`](schema.md#t-meter_marks "erc-meter_marks-value"), [`meter.step`](schema.md#t-meter "erc-meter-step"), [`meter.status`](schema.md#t-meter "erc-meter-status")
- **Примеры:** [Поставить счётчик — номер у верхнего предела, показание за 2^53, тариф с сотыми у предела](scenarios.md#sc-meter-install) · [Номер у нижнего предела int64](scenarios.md#sc-meter-install-min)
- **Отказы:** [Отрицательное показание при установке — отказ](scenarios.md#sc-meter-install-negative) (TooMuch)

<details class="check-examples op-tables" id="op-tables-meter-installmeter"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>meter</code> — пишет</summary>

- пишет: [`id`](schema.md#t-meter "erc-meter-id"), [`status`](schema.md#t-meter "erc-meter-status"), [`serial`](schema.md#t-meter "erc-meter-serial"), [`reading`](schema.md#t-meter "erc-meter-reading"), [`tariff`](schema.md#t-meter "erc-meter-tariff"), [`step`](schema.md#t-meter "erc-meter-step")
- [вся таблица](schema.md#t-meter)

</details>

<details><summary><code>meter_marks</code> — пишет</summary>

- пишет: [`value`](schema.md#t-meter_marks "erc-meter_marks-value")
- ссылается: [`meter_id`](schema.md#t-meter_marks "erc-meter_marks-meter_id") → `meter`
- [вся таблица](schema.md#t-meter_marks)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-meter-installmeter-guard-reading-toomuch"></a><a id="evidence-meter-installmeter-guard-0"></a>**reading · atLeast → TooMuch**
  - **Условие выполнено · 2**
    - [Поставить счётчик — номер у верхнего предела, показание за 2^53, тариф с сотыми у предела](scenarios.md#sc-meter-install)
    - [Номер у нижнего предела int64](scenarios.md#sc-meter-install-min)
  - **Отказ на этом условии · 1**
    - [Отрицательное показание при установке — отказ](scenarios.md#sc-meter-install-negative)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.reading &gt;= 0 | 2: [Поставить счётчик — номер у верхнего предела, показание за 2^53, тариф с сотыми у предела](scenarios.md#sc-meter-install); [Номер у нижнего предела int64](scenarios.md#sc-meter-install-min) | 1: [Отрицательное показание при установке — отказ](scenarios.md#sc-meter-install-negative) |

</details>

<a id="read"></a>

#### Read

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /meters/{id}/read`](api.md#op-read).
- **Параметры:**
   - *delta* (целое, во весь int64): не меньше 0 — иначе [TooMuch](#toomuch)
- **Когда:** «Active» — статус не меняется.
- **Отказ по статусу:** «Sealed» — [MeterIsSealed](#meterissealed) (конечные).
- **Расчёт** (по состоянию до команды)**:**
   - <a id="let-meter-read-room"></a>запас до предела = 9223372036854775807 − `показание`
   - <a id="let-meter-read-next"></a>новое показание = `показание` + *delta*
- **Проверки:**
   1. *delta* ≤ [запас до предела](#let-meter-read-room) — иначе [TooMuch](#toomuch) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-meter-read-guard-toomuch)
- **Меняет:** `показание` ← [новое показание](#let-meter-read-next); `отметки` ← `отметки` + {[новое показание](#let-meter-read-next)}; `шаг` ← `шаг` + 1.
- **События:** [MeterRead](#meterread).
- **В событии:** [MeterRead](#meterread): показание = [новое показание](#let-meter-read-next).
- **Где это видно:**
   - колонки: [`meter.reading`](schema.md#t-meter "erc-meter-reading"), [`meter_marks.value`](schema.md#t-meter_marks "erc-meter_marks-value"), [`meter.step`](schema.md#t-meter "erc-meter-step")
- **Примеры:** [Снять показание — прирост на единицу за 2^53, отметка и событие](scenarios.md#sc-meter-read) · [Нулевой прирост — можно, отметка с тем же показанием](scenarios.md#sc-meter-read-zero) · [Показание до верхнего предела — можно](scenarios.md#sc-meter-read-to-limit)
- **Отказы:** [Прирост больше запаса до предела — отказ](scenarios.md#sc-meter-read-over-limit) (TooMuch) · [Отрицательный прирост — отказ](scenarios.md#sc-meter-read-negative) (TooMuch) · [Опломбированный счётчик не снимают](scenarios.md#sc-meter-sealed) (MeterIsSealed)

<details class="check-examples op-tables" id="op-tables-meter-read"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Meter

<details><summary><code>meter</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-meter "erc-meter-status"), [`reading`](schema.md#t-meter "erc-meter-reading"), [`step`](schema.md#t-meter "erc-meter-step")
- [вся таблица](schema.md#t-meter)

</details>

<details><summary><code>meter_marks</code> — пишет</summary>

- пишет: [`value`](schema.md#t-meter_marks "erc-meter_marks-value")
- ссылается: [`meter_id`](schema.md#t-meter_marks "erc-meter_marks-meter_id") → `meter`
- [вся таблица](schema.md#t-meter_marks)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-meter-read-guard-delta-toomuch"></a><a id="evidence-meter-read-guard-0"></a>**delta · atLeast → TooMuch**
  - **Условие выполнено · 4**
    - [Снять показание — прирост на единицу за 2^53, отметка и событие](scenarios.md#sc-meter-read)
    - [Прирост больше запаса до предела — отказ](scenarios.md#sc-meter-read-over-limit)
    - [Показание до верхнего предела — можно](scenarios.md#sc-meter-read-to-limit)
    - [Нулевой прирост — можно, отметка с тем же показанием](scenarios.md#sc-meter-read-zero)
  - **Отказ на этом условии · 1**
    - [Отрицательный прирост — отказ](scenarios.md#sc-meter-read-negative)
- <a id="evidence-meter-read-guard-toomuch"></a><a id="evidence-meter-read-guard-1"></a>**input.delta &lt;= room → TooMuch**
  - **Условие выполнено · 3**
    - [Снять показание — прирост на единицу за 2^53, отметка и событие](scenarios.md#sc-meter-read)
    - [Показание до верхнего предела — можно](scenarios.md#sc-meter-read-to-limit)
    - [Нулевой прирост — можно, отметка с тем же показанием](scenarios.md#sc-meter-read-zero)
  - **Отказ на этом условии · 1**
    - [Прирост больше запаса до предела — отказ](scenarios.md#sc-meter-read-over-limit)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.delta &gt;= 0 | 4: [Снять показание — прирост на единицу за 2^53, отметка и событие](scenarios.md#sc-meter-read); [Прирост больше запаса до предела — отказ](scenarios.md#sc-meter-read-over-limit); … | 1: [Отрицательный прирост — отказ](scenarios.md#sc-meter-read-negative) |
| input.delta &lt;= room | 3: [Снять показание — прирост на единицу за 2^53, отметка и событие](scenarios.md#sc-meter-read); [Показание до верхнего предела — можно](scenarios.md#sc-meter-read-to-limit); … | 1: [Прирост больше запаса до предела — отказ](scenarios.md#sc-meter-read-over-limit) |

</details>

<a id="report"></a>

#### Report

- **Кто:** система.
- **Откуда вызывается:** сообщение темы `gateway.readings` (группа `lab`, сообщение `ReadingArrived`, отказы — в `gateway.readings.lab-errors`).
- **Параметры:** *reading* (целое, во весь int64), *marks* (список: целое), *day* (дата, необязательное).
- **Когда:** «Active» — статус не меняется.
- **Отказ по статусу:** «Sealed» — [MeterIsSealed](#meterissealed) (конечные).
- **Проверки:**
   1. *reading* ≥ `показание` — иначе [ReadingWentBack](#readingwentback) · [Сценарии](#evidence-meter-report-guard-readingwentback)
   2. размер *marks* ≤ 3 — иначе [TooManyMarks](#toomanymarks) · [Сценарии](#evidence-meter-report-guard-toomanymarks)
   3. *day* не указан **или** *day* ≤ date(now) — иначе [FromFuture](#fromfuture) · [Сценарии](#evidence-meter-report-guard-fromfuture)
- **Меняет:** `показание` ← *reading*; `шаг` ← `шаг` + размер *marks*.
- **События:** [MeterRead](#meterread).
- **В событии:** [MeterRead](#meterread): показание = *reading*.
- **Где это видно:**
   - колонки: [`meter.reading`](schema.md#t-meter "erc-meter-reading"), [`meter.step`](schema.md#t-meter "erc-meter-step")
- **Примеры:** [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report) · [Показание не изменилось — можно](scenarios.md#sc-meter-report-same)
- **Отказы:** [Показание меньше прежнего — отказ](scenarios.md#sc-meter-report-back) (ReadingWentBack) · [Отметок больше трёх — отказ](scenarios.md#sc-meter-report-many) (TooManyMarks) · [Показание за завтра — отказ](scenarios.md#sc-meter-report-future) (FromFuture) · [Показание опломбированного счётчика — отказ](scenarios.md#sc-meter-report-sealed) (MeterIsSealed)

<details class="check-examples op-tables" id="op-tables-meter-report"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Meter

<details><summary><code>meter</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-meter "erc-meter-status"), [`reading`](schema.md#t-meter "erc-meter-reading"), [`step`](schema.md#t-meter "erc-meter-step")
- [вся таблица](schema.md#t-meter)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-meter-report-guard-readingwentback"></a><a id="evidence-meter-report-guard-0"></a>**input.reading &gt;= self.reading → ReadingWentBack**
  - **Условие выполнено · 4**
    - [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report)
    - [Показание за завтра — отказ](scenarios.md#sc-meter-report-future)
    - [Отметок больше трёх — отказ](scenarios.md#sc-meter-report-many)
    - [Показание не изменилось — можно](scenarios.md#sc-meter-report-same)
  - **Отказ на этом условии · 1**
    - [Показание меньше прежнего — отказ](scenarios.md#sc-meter-report-back)
- <a id="evidence-meter-report-guard-toomanymarks"></a><a id="evidence-meter-report-guard-1"></a>**size(input.marks) &lt;= 3 → TooManyMarks**
  - **Условие выполнено · 3**
    - [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report)
    - [Показание за завтра — отказ](scenarios.md#sc-meter-report-future)
    - [Показание не изменилось — можно](scenarios.md#sc-meter-report-same)
  - **Отказ на этом условии · 1**
    - [Отметок больше трёх — отказ](scenarios.md#sc-meter-report-many)
- <a id="evidence-meter-report-guard-fromfuture"></a><a id="evidence-meter-report-guard-2"></a>**\!has(input.day) \|\| input.day &lt;= date(now) → FromFuture**
  - **Условие выполнено · 2**
    - [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report)
    - [Показание не изменилось — можно](scenarios.md#sc-meter-report-same)
  - **Отказ на этом условии · 1**
    - [Показание за завтра — отказ](scenarios.md#sc-meter-report-future)

</details>

<details class="check-examples"><summary>Исходы условий · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.reading &gt;= self.reading | 4: [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report); [Показание за завтра — отказ](scenarios.md#sc-meter-report-future); … | 1: [Показание меньше прежнего — отказ](scenarios.md#sc-meter-report-back) |
| size(input.marks) &lt;= 3 | 3: [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report); [Показание за завтра — отказ](scenarios.md#sc-meter-report-future); … | 1: [Отметок больше трёх — отказ](scenarios.md#sc-meter-report-many) |
| \!has(input.day) \|\| input.day &lt;= date(now) | 2: [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report); [Показание не изменилось — можно](scenarios.md#sc-meter-report-same) | 1: [Показание за завтра — отказ](scenarios.md#sc-meter-report-future) |
| ↳ \!has(input.day) | 1: [Показание не изменилось — можно](scenarios.md#sc-meter-report-same) | 2: [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report); [Показание за завтра — отказ](scenarios.md#sc-meter-report-future) |
| ↳ ↳ has(input.day) | 2: [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report); [Показание за завтра — отказ](scenarios.md#sc-meter-report-future) | 1: [Показание не изменилось — можно](scenarios.md#sc-meter-report-same) |
| ↳ input.day &lt;= date(now) | 1: [Показание из сообщения шлюза — целое за 2^53, список и дата](scenarios.md#sc-meter-report) | 1: [Показание за завтра — отказ](scenarios.md#sc-meter-report-future) |

</details>

<a id="importmeter"></a>

#### ImportMeter

- **Кто:** система.
- **Откуда вызывается:** сообщение темы `registry.meter` (группа `lab`, сообщение `MeterRegistered`).
- **Параметры:** *serial* (целое, во весь int64), *kind* ([MeterKind](#meterkind)), *takenAt* (момент (дата и время)).
- **Создаёт:** «Meter» в статусе «Active»; id — новый.
- **Проверки:**
   1. *takenAt* ≤ now — иначе [FromFuture](#fromfuture) · [Сценарии](#evidence-meter-importmeter-guard-fromfuture)
- **Меняет:** `номер прибора` ← *serial*; `показание` ← 0; `тариф (с сотыми)` ← 0,00; `отметки` ← пусто; `шаг` ← если *kind* = «Smart», то 10, иначе 1.
- **Где это видно:**
   - переходы: [создание → Active](#meter-states "fsm-Meter-create-1")
   - колонки: [`meter.serial`](schema.md#t-meter "erc-meter-serial"), [`meter.reading`](schema.md#t-meter "erc-meter-reading"), [`meter.tariff`](schema.md#t-meter "erc-meter-tariff"), [`meter_marks.value`](schema.md#t-meter_marks "erc-meter_marks-value"), [`meter.step`](schema.md#t-meter "erc-meter-step"), [`meter.status`](schema.md#t-meter "erc-meter-status")
- **Примеры:** [Прибор из реестра другого сервиса](scenarios.md#sc-meter-import) · [Простой прибор из реестра — шаг один](scenarios.md#sc-meter-import-basic)
- **Отказы:** [Прибор из будущего — отказ](scenarios.md#sc-meter-import-future) (FromFuture)

<details class="check-examples op-tables" id="op-tables-meter-importmeter"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>meter</code> — пишет</summary>

- пишет: [`id`](schema.md#t-meter "erc-meter-id"), [`status`](schema.md#t-meter "erc-meter-status"), [`serial`](schema.md#t-meter "erc-meter-serial"), [`reading`](schema.md#t-meter "erc-meter-reading"), [`tariff`](schema.md#t-meter "erc-meter-tariff"), [`step`](schema.md#t-meter "erc-meter-step")
- [вся таблица](schema.md#t-meter)

</details>

<details><summary><code>meter_marks</code> — пишет</summary>

- пишет: [`value`](schema.md#t-meter_marks "erc-meter_marks-value")
- ссылается: [`meter_id`](schema.md#t-meter_marks "erc-meter_marks-meter_id") → `meter`
- [вся таблица](schema.md#t-meter_marks)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-meter-importmeter-guard-fromfuture"></a><a id="evidence-meter-importmeter-guard-0"></a>**input.takenAt &lt;= now → FromFuture**
  - **Условие выполнено · 2**
    - [Прибор из реестра другого сервиса](scenarios.md#sc-meter-import)
    - [Простой прибор из реестра — шаг один](scenarios.md#sc-meter-import-basic)
  - **Отказ на этом условии · 1**
    - [Прибор из будущего — отказ](scenarios.md#sc-meter-import-future)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.takenAt &lt;= now | 2: [Прибор из реестра другого сервиса](scenarios.md#sc-meter-import); [Простой прибор из реестра — шаг один](scenarios.md#sc-meter-import-basic) | 1: [Прибор из будущего — отказ](scenarios.md#sc-meter-import-future) |

</details>

<a id="seal"></a>

#### Seal

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /meters/{id}/seal`](api.md#op-seal).
- **Когда:** «Active» → «Sealed».
- **Отказ по статусу:** «Sealed» — [MeterIsSealed](#meterissealed) (конечные).
- **Где это видно:**
   - переходы: [Active → Sealed](#meter-states "fsm-Meter-edge-0")
   - колонки: [`meter.status`](schema.md#t-meter "erc-meter-status")
- **Примеры:** [Опломбировать счётчик](scenarios.md#sc-meter-seal)

<details class="check-examples op-tables" id="op-tables-meter-seal"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Meter

<details><summary><code>meter</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-meter "erc-meter-status")
- [вся таблица](schema.md#t-meter)

</details>

</details>

<a id="meter-views"></a>

### 19.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="metersfrom"></a>

#### MetersFrom

- **Кто:** Clerk.
- **Параметры:** *from* (целое, во весь int64).
- **Показывает:** по одному на каждый «Meter», где `показание` ≥ *from*.
- **Состав** (MeterReading):
   - serial `serial` ← `номер прибора`
   - reading `reading` ← `показание`
- **Порядок:** `показание`, `id`.
- **Примеры:** [Счётчики от показания — граница за 2^53 различает соседей](scenarios.md#sc-meter-from)

<a id="meter-invariants"></a>

### 19.5. Инварианты

| Всегда верно | В коде |
| --- | --- |
| `показание` ≥ 0 | `reading-not-negative` |

<a id="meter-fields"></a>

### 19.6. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| номер прибора | `serial` | целое, во весь int64 |  |
| показание | `reading` | целое, во весь int64 |  |
| тариф (с сотыми) | `tariff` | число, 2 знака после запятой; хранится целым × 100, во весь int64 |  |
| отметки | `marks` | список: целое, во весь int64 |  |
| шаг | `step` | целое |  |

[↑ к содержанию](#содержание)

<a id="payment"></a>

## 20. Payment

Платёж: действующая попытка — необязательная структура (#22), прежние — списком.

**Хранение** — [`payment`](schema.md#t-payment) · [`payment_history`](schema.md#t-payment_history) (прежние попытки)

Статус — `status`: начальный «Open», конечные «Done».

<a id="read-payment"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<details class="check-examples"><summary>Исходы условий · 4</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(self.attempt) \|\| self.attempt.amount &gt; 0 | 6: [Завершить платёж — попытка сохраняется](scenarios.md#sc-payment-finish); [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); … | не требуется |
| ↳ \!has(self.attempt) | 2: [Открыть платёж — попытки ещё нет](scenarios.md#sc-payment-open); [Отказ банка — попытка снята и записана в историю с ответом](scenarios.md#sc-payment-reject) | 4: [Завершить платёж — попытка сохраняется](scenarios.md#sc-payment-finish); [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); … |
| ↳ ↳ has(self.attempt) | 4: [Завершить платёж — попытка сохраняется](scenarios.md#sc-payment-finish); [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); … | 2: [Открыть платёж — попытки ещё нет](scenarios.md#sc-payment-open); [Отказ банка — попытка снята и записана в историю с ответом](scenarios.md#sc-payment-reject) |
| ↳ self.attempt.amount &gt; 0 | 4: [Завершить платёж — попытка сохраняется](scenarios.md#sc-payment-finish); [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); … | не требуется |

</details>

<a id="payment-states"></a>

### 20.1. Статусы

**Создание:** [OpenPayment](#openpayment) → «Open». Объявленный начальный статус (`@initial`) — «Open».

```mermaid
stateDiagram-v2
  %% specscript:status Payment
  state "Open" as Open
  state "Done" as Done
  [*] --> Open: OpenPayment
  Open --> Done: Settle
  Done --> [*]
```

Не меняют статус: [Reject](#reject).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [OpenPayment](#openpayment) | — | Open | сценариев: 1 · [примеры](#transition-payment-create-payment-openpayment-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| Open | [Settle](#settle) | — | Done | сценариев: 1 · [примеры](#transition-payment-open-settle-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-payment-create-payment-openpayment-else"></a><a id="transition-payment-create-0"></a>Создание → [OpenPayment](#openpayment) → «Open»: [Открыть платёж — попытки ещё нет](scenarios.md#sc-payment-open): Clerk
- <a id="transition-payment-open-settle-else"></a><a id="transition-payment-0"></a>«Open» → [Settle](#settle) → «Done»: [Завершить платёж — попытка сохраняется](scenarios.md#sc-payment-finish): Clerk

</details>

<a id="payment-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Open»; [OpenPayment](#openpayment) → «Open».
- От создания достижимы все статусы: «Open», «Done».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="payment-matrix"></a>

### 20.2. Что можно в каждом статусе

| Статус | [Try](#try) | [Reject](#reject) | [Settle](#settle) |
| --- | --- | --- | --- |
| Open | ✓ | ✓ | → Done |
| Done | ✗ PaymentDone (конечный) | ✗ PaymentDone (конечный) | ✗ PaymentDone (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="payment-commands"></a>

### 20.3. Команды

<a id="openpayment"></a>

#### OpenPayment

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /payments`](api.md#op-openpayment).
- **Создаёт:** «Payment» в статусе «Open»; id — новый.
- **Меняет:** `прежние попытки` ← пусто.
- **Где это видно:**
   - переходы: [создание → Open](#payment-states "fsm-Payment-create-0")
   - колонки: [`payment_history.attempt_id`](schema.md#t-payment_history "erc-payment_history-attempt_id"), [`payment_history.fee_rate`](schema.md#t-payment_history "erc-payment_history-fee_rate"), [`payment_history.fee_amount`](schema.md#t-payment_history "erc-payment_history-fee_amount"), [`payment_history.reply_code`](schema.md#t-payment_history "erc-payment_history-reply_code"), [`payment_history.reply_at`](schema.md#t-payment_history "erc-payment_history-reply_at"), [`payment_history.reply_note`](schema.md#t-payment_history "erc-payment_history-reply_note"), [`payment.status`](schema.md#t-payment "erc-payment-status")
- **Примеры:** [Открыть платёж — попытки ещё нет](scenarios.md#sc-payment-open)

<details class="check-examples op-tables" id="op-tables-payment-openpayment"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>payment</code> — пишет</summary>

- пишет: [`id`](schema.md#t-payment "erc-payment-id"), [`status`](schema.md#t-payment "erc-payment-status")
- [вся таблица](schema.md#t-payment)

</details>

<details><summary><code>payment_history</code> — пишет</summary>

- пишет: [`attempt_id`](schema.md#t-payment_history "erc-payment_history-attempt_id"), [`fee_rate`](schema.md#t-payment_history "erc-payment_history-fee_rate"), [`fee_amount`](schema.md#t-payment_history "erc-payment_history-fee_amount"), [`reply_code`](schema.md#t-payment_history "erc-payment_history-reply_code"), [`reply_at`](schema.md#t-payment_history "erc-payment_history-reply_at"), [`reply_note`](schema.md#t-payment_history "erc-payment_history-reply_note")
- ссылается: [`payment_id`](schema.md#t-payment_history "erc-payment_history-payment_id") → `payment`
- [вся таблица](schema.md#t-payment_history)

</details>

</details>

<a id="try"></a>

#### Try

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /payments/{id}/try`](api.md#op-try).
- **Параметры:** *attemptId* (строка), *amount* (целое), *method* ([PayMethod](#paymethod)), *rate* (целое), *retries* (целое), *note* (строка), *code* (целое, необязательное).
- **Когда:** «Open».
- **Отказ по статусу:** «Done» — [PaymentDone](#paymentdone) (конечные).
- **Проверки:**
   1. `действующая попытка` не указан — иначе [AttemptExists](#attemptexists) · [Сценарии](#evidence-payment-try-guard-attemptexists)
   2. *amount* > 0 — иначе [AmountNotPositive](#amountnotpositive) · [Сценарии](#evidence-payment-try-guard-amountnotpositive)
- **Варианты** (первый подходящий):
   1. если *code* указан → статус не меняется: `действующая попытка` ← {attemptId: *attemptId*, amount: *amount*, method: *method*, day: date(now), final: да, retries: *retries*, fee: {rate: *rate*, amount: *rate* × 10}, reply: {code: *code*, at: now, note: *note*}}; события: [PaymentTried](#paymenttried)
   2. иначе → статус не меняется: `действующая попытка` ← {attemptId: *attemptId*, amount: *amount*, method: *method*, day: date(now), final: нет, fee: {rate: *rate*, amount: *rate* × 10}}; события: [PaymentTried](#paymenttried)
- **Где это видно:**
   - колонки: [`payment.attempt_attempt_id`](schema.md#t-payment "erc-payment-attempt_attempt_id"), [`payment.attempt_amount`](schema.md#t-payment "erc-payment-attempt_amount"), [`payment.attempt_method`](schema.md#t-payment "erc-payment-attempt_method"), [`payment.attempt_day`](schema.md#t-payment "erc-payment-attempt_day"), [`payment.attempt_final`](schema.md#t-payment "erc-payment-attempt_final"), [`payment.attempt_retries`](schema.md#t-payment "erc-payment-attempt_retries"), [`payment.attempt_fee_rate`](schema.md#t-payment "erc-payment-attempt_fee_rate"), [`payment.attempt_fee_amount`](schema.md#t-payment "erc-payment-attempt_fee_amount"), [`payment.attempt_reply_code`](schema.md#t-payment "erc-payment-attempt_reply_code"), [`payment.attempt_reply_at`](schema.md#t-payment "erc-payment-attempt_reply_at"), [`payment.attempt_reply_note`](schema.md#t-payment "erc-payment-attempt_reply_note")
- **Примеры:** [Попытка с ответом банка](scenarios.md#sc-payment-try-full) · [Попытка с нулевой комиссией — ответа банка ещё нет](scenarios.md#sc-payment-try) · [Попытка не мешает расчёту по частям — ответ один на весь сценарий — шаг 1](scenarios.md#sc-payment-installment-steps.1)
- **Отказы:** [Попытка на ноль у открытого платежа — отказ](scenarios.md#sc-payment-try-zero) (AmountNotPositive) · [Вторая попытка при действующей — отказ](scenarios.md#sc-payment-try-twice) (AttemptExists) · [Завершённый платёж не меняется](scenarios.md#sc-payment-done) (PaymentDone)

<details class="check-examples op-tables" id="op-tables-payment-try"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Payment

<details><summary><code>payment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-payment "erc-payment-status"), [`attempt_attempt_id`](schema.md#t-payment "erc-payment-attempt_attempt_id"), [`attempt_amount`](schema.md#t-payment "erc-payment-attempt_amount"), [`attempt_method`](schema.md#t-payment "erc-payment-attempt_method"), [`attempt_day`](schema.md#t-payment "erc-payment-attempt_day"), [`attempt_final`](schema.md#t-payment "erc-payment-attempt_final"), [`attempt_retries`](schema.md#t-payment "erc-payment-attempt_retries"), [`attempt_fee_rate`](schema.md#t-payment "erc-payment-attempt_fee_rate"), [`attempt_fee_amount`](schema.md#t-payment "erc-payment-attempt_fee_amount"), [`attempt_reply_code`](schema.md#t-payment "erc-payment-attempt_reply_code"), [`attempt_reply_at`](schema.md#t-payment "erc-payment-attempt_reply_at"), [`attempt_reply_note`](schema.md#t-payment "erc-payment-attempt_reply_note")
- [вся таблица](schema.md#t-payment)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-payment-try-guard-attemptexists"></a><a id="evidence-payment-try-guard-0"></a>**\!has(self.attempt) → AttemptExists**
  - **Условие выполнено · 4**
    - [Попытка не мешает расчёту по частям — ответ один на весь сценарий](scenarios.md#sc-payment-installment-steps) · [шаг 1](scenarios.md#sc-payment-installment-steps.1)
    - [Попытка с нулевой комиссией — ответа банка ещё нет](scenarios.md#sc-payment-try)
    - [Попытка с ответом банка](scenarios.md#sc-payment-try-full)
    - [Попытка на ноль у открытого платежа — отказ](scenarios.md#sc-payment-try-zero)
  - **Отказ на этом условии · 1**
    - [Вторая попытка при действующей — отказ](scenarios.md#sc-payment-try-twice)
- <a id="evidence-payment-try-guard-amountnotpositive"></a><a id="evidence-payment-try-guard-1"></a>**input.amount &gt; 0 → AmountNotPositive**
  - **Условие выполнено · 3**
    - [Попытка не мешает расчёту по частям — ответ один на весь сценарий](scenarios.md#sc-payment-installment-steps) · [шаг 1](scenarios.md#sc-payment-installment-steps.1)
    - [Попытка с нулевой комиссией — ответа банка ещё нет](scenarios.md#sc-payment-try)
    - [Попытка с ответом банка](scenarios.md#sc-payment-try-full)
  - **Отказ на этом условии · 1**
    - [Попытка на ноль у открытого платежа — отказ](scenarios.md#sc-payment-try-zero)

</details>

<details class="check-examples"><summary>Исходы условий · 5</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(self.attempt) | 4: [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); [Попытка с нулевой комиссией — ответа банка ещё нет](scenarios.md#sc-payment-try); … | 1: [Вторая попытка при действующей — отказ](scenarios.md#sc-payment-try-twice) |
| ↳ has(self.attempt) | 1: [Вторая попытка при действующей — отказ](scenarios.md#sc-payment-try-twice) | 4: [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); [Попытка с нулевой комиссией — ответа банка ещё нет](scenarios.md#sc-payment-try); … |
| input.amount &gt; 0 | 3: [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); [Попытка с нулевой комиссией — ответа банка ещё нет](scenarios.md#sc-payment-try); … | 1: [Попытка на ноль у открытого платежа — отказ](scenarios.md#sc-payment-try-zero) |
| has(input.code) | 1: [Попытка с ответом банка](scenarios.md#sc-payment-try-full) | 2: [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); [Попытка с нулевой комиссией — ответа банка ещё нет](scenarios.md#sc-payment-try) |
| иначе | 2: [Попытка не мешает расчёту по частям — ответ один на весь сценарий, шаг 1](scenarios.md#sc-payment-installment-steps.1); [Попытка с нулевой комиссией — ответа банка ещё нет](scenarios.md#sc-payment-try) | не требуется |

</details>

<a id="reject"></a>

#### Reject

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /payments/{id}/reject`](api.md#op-reject).
- **Параметры:** *attemptId* (строка), *rate* (целое), *code* (целое).
- **Когда:** «Open» — статус не меняется.
- **Отказ по статусу:** «Done» — [PaymentDone](#paymentdone) (конечные).
- **Проверки:**
   1. `действующая попытка` указан — иначе [NoAttempt](#noattempt) · [Сценарии](#evidence-payment-reject-guard-noattempt)
- **Меняет:** `прежние попытки` ← `прежние попытки` + {{attemptId: *attemptId*, fee: {rate: *rate*, amount: *rate* × 10}, reply: {code: *code*, at: now}}}; `действующая попытка` ← нет значения.
- **События:** [PaymentTried](#paymenttried).
- **Где это видно:**
   - колонки: [`payment_history.attempt_id`](schema.md#t-payment_history "erc-payment_history-attempt_id"), [`payment_history.fee_rate`](schema.md#t-payment_history "erc-payment_history-fee_rate"), [`payment_history.fee_amount`](schema.md#t-payment_history "erc-payment_history-fee_amount"), [`payment_history.reply_code`](schema.md#t-payment_history "erc-payment_history-reply_code"), [`payment_history.reply_at`](schema.md#t-payment_history "erc-payment_history-reply_at"), [`payment_history.reply_note`](schema.md#t-payment_history "erc-payment_history-reply_note"), [`payment.attempt_attempt_id`](schema.md#t-payment "erc-payment-attempt_attempt_id"), [`payment.attempt_amount`](schema.md#t-payment "erc-payment-attempt_amount"), [`payment.attempt_method`](schema.md#t-payment "erc-payment-attempt_method"), [`payment.attempt_day`](schema.md#t-payment "erc-payment-attempt_day"), [`payment.attempt_final`](schema.md#t-payment "erc-payment-attempt_final"), [`payment.attempt_retries`](schema.md#t-payment "erc-payment-attempt_retries"), [`payment.attempt_fee_rate`](schema.md#t-payment "erc-payment-attempt_fee_rate"), [`payment.attempt_fee_amount`](schema.md#t-payment "erc-payment-attempt_fee_amount"), [`payment.attempt_reply_code`](schema.md#t-payment "erc-payment-attempt_reply_code"), [`payment.attempt_reply_at`](schema.md#t-payment "erc-payment-attempt_reply_at"), [`payment.attempt_reply_note`](schema.md#t-payment "erc-payment-attempt_reply_note")
- **Примеры:** [Отказ банка — попытка снята и записана в историю с ответом](scenarios.md#sc-payment-reject)
- **Отказы:** [Отказ банка без попытки](scenarios.md#sc-payment-reject-empty) (NoAttempt)

<details class="check-examples op-tables" id="op-tables-payment-reject"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Payment

<details><summary><code>payment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-payment "erc-payment-status"), [`attempt_attempt_id`](schema.md#t-payment "erc-payment-attempt_attempt_id"), [`attempt_amount`](schema.md#t-payment "erc-payment-attempt_amount"), [`attempt_method`](schema.md#t-payment "erc-payment-attempt_method"), [`attempt_day`](schema.md#t-payment "erc-payment-attempt_day"), [`attempt_final`](schema.md#t-payment "erc-payment-attempt_final"), [`attempt_retries`](schema.md#t-payment "erc-payment-attempt_retries"), [`attempt_fee_rate`](schema.md#t-payment "erc-payment-attempt_fee_rate"), [`attempt_fee_amount`](schema.md#t-payment "erc-payment-attempt_fee_amount"), [`attempt_reply_code`](schema.md#t-payment "erc-payment-attempt_reply_code"), [`attempt_reply_at`](schema.md#t-payment "erc-payment-attempt_reply_at"), [`attempt_reply_note`](schema.md#t-payment "erc-payment-attempt_reply_note")
- [вся таблица](schema.md#t-payment)

</details>

<details><summary><code>payment_history</code> — пишет</summary>

- пишет: [`attempt_id`](schema.md#t-payment_history "erc-payment_history-attempt_id"), [`fee_rate`](schema.md#t-payment_history "erc-payment_history-fee_rate"), [`fee_amount`](schema.md#t-payment_history "erc-payment_history-fee_amount"), [`reply_code`](schema.md#t-payment_history "erc-payment_history-reply_code"), [`reply_at`](schema.md#t-payment_history "erc-payment_history-reply_at"), [`reply_note`](schema.md#t-payment_history "erc-payment_history-reply_note")
- ссылается: [`payment_id`](schema.md#t-payment_history "erc-payment_history-payment_id") → `payment`
- [вся таблица](schema.md#t-payment_history)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-payment-reject-guard-noattempt"></a><a id="evidence-payment-reject-guard-0"></a>**has(self.attempt) → NoAttempt**
  - **Условие выполнено · 1**
    - [Отказ банка — попытка снята и записана в историю с ответом](scenarios.md#sc-payment-reject)
  - **Отказ на этом условии · 1**
    - [Отказ банка без попытки](scenarios.md#sc-payment-reject-empty)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| has(self.attempt) | 1: [Отказ банка — попытка снята и записана в историю с ответом](scenarios.md#sc-payment-reject) | 1: [Отказ банка без попытки](scenarios.md#sc-payment-reject-empty) |

</details>

<a id="settle"></a>

#### Settle

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /payments/{id}/settle`](api.md#op-settle).
- **Когда:** «Open» → «Done».
- **Отказ по статусу:** «Done» — [PaymentDone](#paymentdone) (конечные).
- **Проверки:**
   1. `действующая попытка` указан — иначе [NoAttempt](#noattempt) · [Сценарии](#evidence-payment-settle-guard-noattempt)
- **Где это видно:**
   - переходы: [Open → Done](#payment-states "fsm-Payment-edge-0")
   - колонки: [`payment.status`](schema.md#t-payment "erc-payment-status")
- **Примеры:** [Завершить платёж — попытка сохраняется](scenarios.md#sc-payment-finish)
- **Отказы:** [Завершить платёж без попытки нельзя](scenarios.md#sc-payment-finish-empty) (NoAttempt)

<details class="check-examples op-tables" id="op-tables-payment-settle"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Payment

<details><summary><code>payment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-payment "erc-payment-status")
- [вся таблица](schema.md#t-payment)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-payment-settle-guard-noattempt"></a><a id="evidence-payment-settle-guard-0"></a>**has(self.attempt) → NoAttempt**
  - **Условие выполнено · 1**
    - [Завершить платёж — попытка сохраняется](scenarios.md#sc-payment-finish)
  - **Отказ на этом условии · 1**
    - [Завершить платёж без попытки нельзя](scenarios.md#sc-payment-finish-empty)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| has(self.attempt) | 1: [Завершить платёж — попытка сохраняется](scenarios.md#sc-payment-finish) | 1: [Завершить платёж без попытки нельзя](scenarios.md#sc-payment-finish-empty) |

</details>

<a id="payment-views"></a>

### 20.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="paymentsfrom"></a>

#### PaymentsFrom

- **Кто:** Clerk.
- **Параметры:** *from* (целое).
- **Показывает:** payment, где `действующая попытка` указан **и** `действующая попытка`.`amount` ≥ *from*.
- **Порядок:** `id`, `id`.
- **Примеры:** [Платежи с попыткой от суммы — без попытки в список не попадают](scenarios.md#sc-payment-from)

<a id="quotefee"></a>

#### QuoteFee

- **Кто:** Clerk.
- **Параметры:** *paymentId* (ссылка: payment), *amount* (целое), *rate* (целое).
- **Проверки:**
   1. *amount* > 0 — иначе [AmountNotPositive](#amountnotpositive) · [Сценарии](#evidence-payment-quotefee-guard-amountnotpositive)
- **Показывает:** один результат — по записи «Payment», где `id` = *paymentId* **и** `status` = «Open»; такой записи нет — отказ «NotFound».
- **Состав** (FeeQuote):
   - paymentId `paymentId` ← `id`
   - комиссия, коп. `fee` ← *amount* × *rate* ÷ 10000
   - к оплате, коп. `total` ← *amount* + *amount* × *rate* ÷ 10000
   - previous `previous` ← `fee` по `прежние попытки`
   - current `current` ← если `действующая попытка` указан, то `действующая попытка`.`amount`, иначе нет значения
- **Примеры:** [Рассчитать комиссию — один результат, платёж не меняется](scenarios.md#sc-payment-quote)
- **Отказы:** [Комиссия с нулевой суммы — отказ](scenarios.md#sc-payment-quote-zero) (AmountNotPositive) · [Завершённый платёж не рассчитывается — как будто его нет](scenarios.md#sc-payment-quote-done) (NotFound)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-payment-quotefee-guard-amountnotpositive"></a><a id="evidence-payment-quotefee-guard-0"></a>**input.amount &gt; 0 → AmountNotPositive**
  - **Условие выполнено · 2**
    - [Рассчитать комиссию — один результат, платёж не меняется](scenarios.md#sc-payment-quote)
    - [Завершённый платёж не рассчитывается — как будто его нет](scenarios.md#sc-payment-quote-done)
  - **Отказ на этом условии · 1**
    - [Комиссия с нулевой суммы — отказ](scenarios.md#sc-payment-quote-zero)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.amount &gt; 0 | 2: [Рассчитать комиссию — один результат, платёж не меняется](scenarios.md#sc-payment-quote); [Завершённый платёж не рассчитывается — как будто его нет](scenarios.md#sc-payment-quote-done) | 1: [Комиссия с нулевой суммы — отказ](scenarios.md#sc-payment-quote-zero) |

</details>

<a id="installmentof"></a>

#### InstallmentOf

- **Кто:** Clerk.
- **Параметры:** *paymentId* (ссылка: payment), *amount* (целое), *rate* (целое), *months* (целое).
- **Проверки:**
   1. *months* ∈ {3, 6, 12} — иначе [AmountNotPositive](#amountnotpositive) · [Сценарии](#evidence-payment-installmentof-guard-amountnotpositive)
- **Показывает:** один результат — по записи «Payment», где `id` = *paymentId* **и** `status` = «Open»; такой записи нет — отказ «NotFound».
- **Результат** (Installment) считает код проекта (impl/): installment(self, *amount*, *rate*, *months*, date(now) + 30 дн., now)
   - платёж в месяц, коп. `monthly`
   - method `method`
   - firstDay `firstDay`
   - validUntil `validUntil`
   - parts `parts`
   - note `note`
- **Примеры:** [Платёж по частям — ответ расчёта из impl/](scenarios.md#sc-payment-installment) · [Попытка не мешает расчёту по частям — ответ один на весь сценарий — шаг 2](scenarios.md#sc-payment-installment-steps.2)
- **Отказы:** [Срок не из списка — отказ до расчёта](scenarios.md#sc-payment-installment-months) (AmountNotPositive) · [Завершённый платёж не делится на части — как будто его нет](scenarios.md#sc-payment-installment-done) (NotFound)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-payment-installmentof-guard-amountnotpositive"></a><a id="evidence-payment-installmentof-guard-0"></a>**input.months in \[3, 6, 12\] → AmountNotPositive**
  - **Условие выполнено · 3**
    - [Платёж по частям — ответ расчёта из impl/](scenarios.md#sc-payment-installment)
    - [Завершённый платёж не делится на части — как будто его нет](scenarios.md#sc-payment-installment-done)
    - [Попытка не мешает расчёту по частям — ответ один на весь сценарий](scenarios.md#sc-payment-installment-steps) · [шаг 2](scenarios.md#sc-payment-installment-steps.2)
  - **Отказ на этом условии · 1**
    - [Срок не из списка — отказ до расчёта](scenarios.md#sc-payment-installment-months)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.months in \[3, 6, 12\] | 3: [Платёж по частям — ответ расчёта из impl/](scenarios.md#sc-payment-installment); [Завершённый платёж не делится на части — как будто его нет](scenarios.md#sc-payment-installment-done); … | 1: [Срок не из списка — отказ до расчёта](scenarios.md#sc-payment-installment-months) |

</details>

<a id="payment-invariants"></a>

### 20.5. Инварианты

| Всегда верно | В коде |
| --- | --- |
| `действующая попытка` не указан **или** `действующая попытка`.`amount` > 0 | `попытка — на положительную сумму` |

<a id="payment-fields"></a>

### 20.6. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| действующая попытка | `attempt` | Attempt, необязательное |  |
| прежние попытки | `history` | список: AttemptLine |  |

[↑ к содержанию](#содержание)

<a id="paper"></a>

## 21. Документ · `Paper`

**Хранение** — [`paper`](schema.md#t-paper) · [`paper_copies`](schema.md#t-paper_copies) (copies)

Статус — `status`: начальный «Draft», конечные «Signed».

<a id="read-paper"></a>

**Кто видит по id:** Clerk; условие: `authorId` = **тот, кто выполняет**. Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Автор читает документ — и может открыть файл](scenarios.md#sc-paper-read) · [Чужой документ не прочитать — и файл не открыть](scenarios.md#sc-paper-read-other) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-paper-readguard"></a><a id="evidence-paper-readguard-0"></a>**self.authorId == actor.id → NotFound**
  - **Условие выполнено · 1**
    - [Автор читает документ — и может открыть файл](scenarios.md#sc-paper-read)
  - **Отказ на этом условии · 1**
    - [Чужой документ не прочитать — и файл не открыть](scenarios.md#sc-paper-read-other)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| self.authorId == actor.id | 1: [Автор читает документ — и может открыть файл](scenarios.md#sc-paper-read) | 1: [Чужой документ не прочитать — и файл не открыть](scenarios.md#sc-paper-read-other) |

</details>

<a id="paper-states"></a>

### 21.1. Статусы

**Создание:** [AddPaper](#addpaper) → «Draft». Объявленный начальный статус (`@initial`) — «Draft».

```mermaid
stateDiagram-v2
  %% specscript:status Paper
  state "Draft" as Draft
  state "Signed" as Signed
  [*] --> Draft: AddPaper
  Draft --> Signed: SignPaper
  Signed --> [*]
```

Удаляют запись: [ErasePaper](#erasepaper).

Не меняют статус: [ReplaceOriginal](#replaceoriginal), [SetPreview](#setpreview), [AddCopy](#addcopy).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [AddPaper](#addpaper) | — | Draft | сценариев: 3 · [примеры](#transition-paper-create-paper-addpaper-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| Draft | [SignPaper](#signpaper) | — | Signed | сценариев: 1 · [примеры](#transition-paper-draft-signpaper-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-paper-create-paper-addpaper-else"></a><a id="transition-paper-create-0"></a>Создание → [AddPaper](#addpaper) → «Draft»: [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add): Clerk; [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft): Clerk; [Один байт — уже файл](scenarios.md#sc-paper-add-least): Clerk
- <a id="transition-paper-draft-signpaper-else"></a><a id="transition-paper-0"></a>«Draft» → [SignPaper](#signpaper) → «Signed»: [Подписание убирает копии](scenarios.md#sc-paper-sign): Clerk

</details>

<a id="paper-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Draft»; [AddPaper](#addpaper) → «Draft».
- От создания достижимы все статусы: «Draft», «Signed».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [AddPaper](#addpaper), [ReplaceOriginal](#replaceoriginal), [SetPreview](#setpreview): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="paper-matrix"></a>

### 21.2. Что можно в каждом статусе

| Статус | [ReplaceOriginal](#replaceoriginal) | [SetPreview](#setpreview) | [AddCopy](#addcopy) | [SignPaper](#signpaper) | [ErasePaper](#erasepaper) |
| --- | --- | --- | --- | --- | --- |
| Draft | ✓ | ✓ | ✓ | → Signed | ✕ запись удаляется |
| Signed | ✗ PaperSigned (конечный) | ✗ PaperSigned (конечный) | ✗ PaperSigned (конечный) | ✗ PaperSigned (конечный) | ✗ PaperSigned (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено. ✕ — записи после команды нет.

<a id="paper-commands"></a>

### 21.3. Команды

<a id="addpaper"></a>

#### AddPaper

- **Кто:** Clerk (вместе с файлом).
- **Откуда вызывается:** HTTP: [`POST /papers`](api.md#op-addpaper) — форма с файлом.
- **Параметры:**
   - *title* (строка; без пробелов по краям): не пусто — иначе [PaperTitleEmpty](#papertitleempty)
   - *файл* (строка)
   - *имя файла* (строка)
   - *вид* (строка): одно из: `application/pdf`, `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` — иначе [Файлы такого вида не принимаются](#filetypenotallowed)
   - *размер* (целое): не меньше 1 — иначе [Файл пустой](#fileempty); не больше 65536 — иначе [Файл больше допустимого](#filetoolarge)
- **Создаёт:** «Документ» в статусе «Draft»; id — новый.
- **Проверки:**
   1. не (*title* начинается с «черновик») **или** *размер* ≤ 1024 — иначе [Черновик — не больше килобайта](#drafttoolarge) · [Сценарии](#evidence-paper-addpaper-guard-drafttoolarge)
- **Меняет:** `title` ← *title*; `authorId` ← **тот, кто выполняет**; `original` ← {fileId: *файл*, fileName: *имя файла*, contentType: *вид*, size: *размер*}; `copies` ← пусто.
- **Где это видно:**
   - переходы: [создание → Draft](#paper-states "fsm-Paper-create-0")
   - колонки: [`paper.title`](schema.md#t-paper "erc-paper-title"), [`paper.author_id`](schema.md#t-paper "erc-paper-author_id"), [`paper.original_file_id`](schema.md#t-paper "erc-paper-original_file_id"), [`paper.original_file_name`](schema.md#t-paper "erc-paper-original_file_name"), [`paper.original_content_type`](schema.md#t-paper "erc-paper-original_content_type"), [`paper.original_size`](schema.md#t-paper "erc-paper-original_size"), [`paper_copies.file_id`](schema.md#t-paper_copies "erc-paper_copies-file_id"), [`paper_copies.file_name`](schema.md#t-paper_copies "erc-paper_copies-file_name"), [`paper_copies.content_type`](schema.md#t-paper_copies "erc-paper_copies-content_type"), [`paper_copies.size`](schema.md#t-paper_copies "erc-paper_copies-size"), [`paper_copies.made_at`](schema.md#t-paper_copies "erc-paper_copies-made_at"), [`paper.status`](schema.md#t-paper "erc-paper-status")
- **Примеры:** [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add) · [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft) · [Один байт — уже файл](scenarios.md#sc-paper-add-least)
- **Отказы:** [Без названия не принять](scenarios.md#sc-paper-add-untitled) (PaperTitleEmpty) · [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large) (Черновик — не больше килобайта) · [Картинка вместо документа](scenarios.md#sc-paper-add-type) (Файлы такого вида не принимаются) · [Файл нового документа больше предела](scenarios.md#sc-paper-add-large) (Файл больше допустимого) · [Новый документ с пустым файлом](scenarios.md#sc-paper-add-empty) (Файл пустой)

<details class="check-examples op-tables" id="op-tables-paper-addpaper"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>paper</code> — пишет</summary>

- пишет: [`id`](schema.md#t-paper "erc-paper-id"), [`status`](schema.md#t-paper "erc-paper-status"), [`title`](schema.md#t-paper "erc-paper-title"), [`author_id`](schema.md#t-paper "erc-paper-author_id"), [`original_file_id`](schema.md#t-paper "erc-paper-original_file_id"), [`original_file_name`](schema.md#t-paper "erc-paper-original_file_name"), [`original_content_type`](schema.md#t-paper "erc-paper-original_content_type"), [`original_size`](schema.md#t-paper "erc-paper-original_size")
- [вся таблица](schema.md#t-paper)

</details>

<details><summary><code>paper_copies</code> — пишет</summary>

- пишет: [`file_id`](schema.md#t-paper_copies "erc-paper_copies-file_id"), [`file_name`](schema.md#t-paper_copies "erc-paper_copies-file_name"), [`content_type`](schema.md#t-paper_copies "erc-paper_copies-content_type"), [`size`](schema.md#t-paper_copies "erc-paper_copies-size"), [`made_at`](schema.md#t-paper_copies "erc-paper_copies-made_at")
- ссылается: [`paper_id`](schema.md#t-paper_copies "erc-paper_copies-paper_id") → `paper`
- [вся таблица](schema.md#t-paper_copies)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 5</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-paper-addpaper-guard-contenttype-filetypenotallowed"></a><a id="evidence-paper-addpaper-guard-0"></a>**contentType · oneOf → FileTypeNotAllowed**
  - **Условие выполнено · 7**
    - [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add)
    - [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft)
    - [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large)
    - [Новый документ с пустым файлом](scenarios.md#sc-paper-add-empty)
    - [Файл нового документа больше предела](scenarios.md#sc-paper-add-large)
    - [Один байт — уже файл](scenarios.md#sc-paper-add-least)
    - [Без названия не принять](scenarios.md#sc-paper-add-untitled)
  - **Отказ на этом условии · 1**
    - [Картинка вместо документа](scenarios.md#sc-paper-add-type)
- <a id="evidence-paper-addpaper-guard-size-fileempty"></a><a id="evidence-paper-addpaper-guard-1"></a>**size · atLeast → FileEmpty**
  - **Условие выполнено · 6**
    - [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add)
    - [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft)
    - [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large)
    - [Файл нового документа больше предела](scenarios.md#sc-paper-add-large)
    - [Один байт — уже файл](scenarios.md#sc-paper-add-least)
    - [Без названия не принять](scenarios.md#sc-paper-add-untitled)
  - **Отказ на этом условии · 1**
    - [Новый документ с пустым файлом](scenarios.md#sc-paper-add-empty)
- <a id="evidence-paper-addpaper-guard-size-filetoolarge"></a><a id="evidence-paper-addpaper-guard-2"></a>**size · atMost → FileTooLarge**
  - **Условие выполнено · 5**
    - [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add)
    - [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft)
    - [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large)
    - [Один байт — уже файл](scenarios.md#sc-paper-add-least)
    - [Без названия не принять](scenarios.md#sc-paper-add-untitled)
  - **Отказ на этом условии · 1**
    - [Файл нового документа больше предела](scenarios.md#sc-paper-add-large)
- <a id="evidence-paper-addpaper-guard-title-papertitleempty"></a><a id="evidence-paper-addpaper-guard-3"></a>**title · nonEmpty → PaperTitleEmpty**
  - **Условие выполнено · 4**
    - [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add)
    - [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft)
    - [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large)
    - [Один байт — уже файл](scenarios.md#sc-paper-add-least)
  - **Отказ на этом условии · 1**
    - [Без названия не принять](scenarios.md#sc-paper-add-untitled)
- <a id="evidence-paper-addpaper-guard-drafttoolarge"></a><a id="evidence-paper-addpaper-guard-4"></a>**\!input.title.startsWith('черновик') \|\| input.size &lt;= 1024 → DraftTooLarge**
  - **Условие выполнено · 3**
    - [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add)
    - [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft)
    - [Один байт — уже файл](scenarios.md#sc-paper-add-least)
  - **Отказ на этом условии · 1**
    - [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large)

</details>

<details class="check-examples"><summary>Исходы условий · 8</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.contentType in \['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'\] | 7: [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add); [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft); … | 1: [Картинка вместо документа](scenarios.md#sc-paper-add-type) |
| input.size &gt;= 1 | 6: [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add); [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft); … | 1: [Новый документ с пустым файлом](scenarios.md#sc-paper-add-empty) |
| input.size &lt;= 65536 | 5: [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add); [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft); … | 1: [Файл нового документа больше предела](scenarios.md#sc-paper-add-large) |
| size(input.title) &gt; 0 | 4: [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add); [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft); … | 1: [Без названия не принять](scenarios.md#sc-paper-add-untitled) |
| \!input.title.startsWith('черновик') \|\| input.size &lt;= 1024 | 3: [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add); [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft); … | 1: [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large) |
| ↳ \!input.title.startsWith('черновик') | 2: [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add); [Один байт — уже файл](scenarios.md#sc-paper-add-least) | 2: [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft); [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large) |
| ↳ ↳ input.title.startsWith('черновик') | 2: [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft); [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large) | 2: [Документ создаётся вместе с файлом](scenarios.md#sc-paper-add); [Один байт — уже файл](scenarios.md#sc-paper-add-least) |
| ↳ input.size &lt;= 1024 | 1: [Черновик ровно в килобайт](scenarios.md#sc-paper-add-draft) | 1: [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large) |

</details>

<a id="replaceoriginal"></a>

#### ReplaceOriginal

- **Кто:** Clerk (вместе с файлом).
- **Откуда вызывается:** HTTP: [`POST /papers/{id}/replace-original`](api.md#op-replaceoriginal) — форма с файлом.
- **Параметры:**
   - *файл* (строка)
   - *имя файла* (строка)
   - *вид* (строка): одно из: `application/pdf` — иначе [Файлы такого вида не принимаются](#filetypenotallowed)
   - *размер* (целое): не меньше 1 — иначе [Файл пустой](#fileempty); не больше 65536 — иначе [Файл больше допустимого](#filetoolarge)
- **Когда:** «Draft» — статус не меняется.
- **Отказ по статусу:** «Signed» — [PaperSigned](#papersigned) (конечные).
- **Меняет:** `original` ← {fileId: *файл*, fileName: *имя файла*, contentType: *вид*, size: *размер*}.
- **Где это видно:**
   - колонки: [`paper.original_file_id`](schema.md#t-paper "erc-paper-original_file_id"), [`paper.original_file_name`](schema.md#t-paper "erc-paper-original_file_name"), [`paper.original_content_type`](schema.md#t-paper "erc-paper-original_content_type"), [`paper.original_size`](schema.md#t-paper "erc-paper-original_size")
- **Примеры:** [Заменить файл](scenarios.md#sc-paper-replace) · [Замена на файл в один байт](scenarios.md#sc-paper-replace-least)
- **Отказы:** [Файл больше предела](scenarios.md#sc-paper-replace-large) (Файл больше допустимого) · [Пустой файл](scenarios.md#sc-paper-replace-empty) (Файл пустой) · [Замена — только PDF](scenarios.md#sc-paper-replace-type) (Файлы такого вида не принимаются) · [В подписанном файл не заменить](scenarios.md#sc-paper-replace-signed) (PaperSigned)

<details class="check-examples op-tables" id="op-tables-paper-replaceoriginal"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Документ

<details><summary><code>paper</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-paper "erc-paper-status"), [`original_file_id`](schema.md#t-paper "erc-paper-original_file_id"), [`original_file_name`](schema.md#t-paper "erc-paper-original_file_name"), [`original_content_type`](schema.md#t-paper "erc-paper-original_content_type"), [`original_size`](schema.md#t-paper "erc-paper-original_size")
- [вся таблица](schema.md#t-paper)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-paper-replaceoriginal-guard-contenttype-filetypenotallowed"></a><a id="evidence-paper-replaceoriginal-guard-0"></a>**contentType · oneOf → FileTypeNotAllowed**
  - **Условие выполнено · 4**
    - [Заменить файл](scenarios.md#sc-paper-replace)
    - [Пустой файл](scenarios.md#sc-paper-replace-empty)
    - [Файл больше предела](scenarios.md#sc-paper-replace-large)
    - [Замена на файл в один байт](scenarios.md#sc-paper-replace-least)
  - **Отказ на этом условии · 1**
    - [Замена — только PDF](scenarios.md#sc-paper-replace-type)
- <a id="evidence-paper-replaceoriginal-guard-size-fileempty"></a><a id="evidence-paper-replaceoriginal-guard-1"></a>**size · atLeast → FileEmpty**
  - **Условие выполнено · 3**
    - [Заменить файл](scenarios.md#sc-paper-replace)
    - [Файл больше предела](scenarios.md#sc-paper-replace-large)
    - [Замена на файл в один байт](scenarios.md#sc-paper-replace-least)
  - **Отказ на этом условии · 1**
    - [Пустой файл](scenarios.md#sc-paper-replace-empty)
- <a id="evidence-paper-replaceoriginal-guard-size-filetoolarge"></a><a id="evidence-paper-replaceoriginal-guard-2"></a>**size · atMost → FileTooLarge**
  - **Условие выполнено · 2**
    - [Заменить файл](scenarios.md#sc-paper-replace)
    - [Замена на файл в один байт](scenarios.md#sc-paper-replace-least)
  - **Отказ на этом условии · 1**
    - [Файл больше предела](scenarios.md#sc-paper-replace-large)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.contentType in \['application/pdf'\] | 4: [Заменить файл](scenarios.md#sc-paper-replace); [Пустой файл](scenarios.md#sc-paper-replace-empty); … | 1: [Замена — только PDF](scenarios.md#sc-paper-replace-type) |
| input.size &gt;= 1 | 3: [Заменить файл](scenarios.md#sc-paper-replace); [Файл больше предела](scenarios.md#sc-paper-replace-large); … | 1: [Пустой файл](scenarios.md#sc-paper-replace-empty) |
| input.size &lt;= 65536 | 2: [Заменить файл](scenarios.md#sc-paper-replace); [Замена на файл в один байт](scenarios.md#sc-paper-replace-least) | 1: [Файл больше предела](scenarios.md#sc-paper-replace-large) |

</details>

<a id="setpreview"></a>

#### SetPreview

- **Кто:** Clerk (вместе с файлом).
- **Откуда вызывается:** HTTP: [`POST /papers/{id}/set-preview`](api.md#op-setpreview) — форма с файлом.
- **Параметры:**
   - *файл* (строка)
   - *имя файла* (строка)
   - *вид* (строка): одно из: `image/png` — иначе [Файлы такого вида не принимаются](#filetypenotallowed)
   - *размер* (целое): не меньше 1 — иначе [Файл пустой](#fileempty); не больше 16384 — иначе [Файл больше допустимого](#filetoolarge)
- **Когда:** «Draft» — статус не меняется.
- **Отказ по статусу:** «Signed» — [PaperSigned](#papersigned) (конечные).
- **Меняет:** `preview` ← {fileId: *файл*, fileName: *имя файла*, contentType: *вид*, size: *размер*}.
- **Где это видно:**
   - колонки: [`paper.preview_file_id`](schema.md#t-paper "erc-paper-preview_file_id"), [`paper.preview_file_name`](schema.md#t-paper "erc-paper-preview_file_name"), [`paper.preview_content_type`](schema.md#t-paper "erc-paper-preview_content_type"), [`paper.preview_size`](schema.md#t-paper "erc-paper-preview_size")
- **Примеры:** [Картинка первой страницы — в другом хранилище](scenarios.md#sc-paper-preview) · [Картинка в один байт](scenarios.md#sc-paper-preview-least)
- **Отказы:** [Картинка больше своего предела](scenarios.md#sc-paper-preview-large) (Файл больше допустимого) · [Пустая картинка](scenarios.md#sc-paper-preview-empty) (Файл пустой) · [Документ вместо картинки](scenarios.md#sc-paper-preview-type) (Файлы такого вида не принимаются) · [Подписанному картинку не поставить](scenarios.md#sc-paper-preview-signed) (PaperSigned)

<details class="check-examples op-tables" id="op-tables-paper-setpreview"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Документ

<details><summary><code>paper</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-paper "erc-paper-status"), [`preview_file_id`](schema.md#t-paper "erc-paper-preview_file_id"), [`preview_file_name`](schema.md#t-paper "erc-paper-preview_file_name"), [`preview_content_type`](schema.md#t-paper "erc-paper-preview_content_type"), [`preview_size`](schema.md#t-paper "erc-paper-preview_size")
- [вся таблица](schema.md#t-paper)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-paper-setpreview-guard-contenttype-filetypenotallowed"></a><a id="evidence-paper-setpreview-guard-0"></a>**contentType · oneOf → FileTypeNotAllowed**
  - **Условие выполнено · 4**
    - [Картинка первой страницы — в другом хранилище](scenarios.md#sc-paper-preview)
    - [Пустая картинка](scenarios.md#sc-paper-preview-empty)
    - [Картинка больше своего предела](scenarios.md#sc-paper-preview-large)
    - [Картинка в один байт](scenarios.md#sc-paper-preview-least)
  - **Отказ на этом условии · 1**
    - [Документ вместо картинки](scenarios.md#sc-paper-preview-type)
- <a id="evidence-paper-setpreview-guard-size-fileempty"></a><a id="evidence-paper-setpreview-guard-1"></a>**size · atLeast → FileEmpty**
  - **Условие выполнено · 3**
    - [Картинка первой страницы — в другом хранилище](scenarios.md#sc-paper-preview)
    - [Картинка больше своего предела](scenarios.md#sc-paper-preview-large)
    - [Картинка в один байт](scenarios.md#sc-paper-preview-least)
  - **Отказ на этом условии · 1**
    - [Пустая картинка](scenarios.md#sc-paper-preview-empty)
- <a id="evidence-paper-setpreview-guard-size-filetoolarge"></a><a id="evidence-paper-setpreview-guard-2"></a>**size · atMost → FileTooLarge**
  - **Условие выполнено · 2**
    - [Картинка первой страницы — в другом хранилище](scenarios.md#sc-paper-preview)
    - [Картинка в один байт](scenarios.md#sc-paper-preview-least)
  - **Отказ на этом условии · 1**
    - [Картинка больше своего предела](scenarios.md#sc-paper-preview-large)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.contentType in \['image/png'\] | 4: [Картинка первой страницы — в другом хранилище](scenarios.md#sc-paper-preview); [Пустая картинка](scenarios.md#sc-paper-preview-empty); … | 1: [Документ вместо картинки](scenarios.md#sc-paper-preview-type) |
| input.size &gt;= 1 | 3: [Картинка первой страницы — в другом хранилище](scenarios.md#sc-paper-preview); [Картинка больше своего предела](scenarios.md#sc-paper-preview-large); … | 1: [Пустая картинка](scenarios.md#sc-paper-preview-empty) |
| input.size &lt;= 16384 | 2: [Картинка первой страницы — в другом хранилище](scenarios.md#sc-paper-preview); [Картинка в один байт](scenarios.md#sc-paper-preview-least) | 1: [Картинка больше своего предела](scenarios.md#sc-paper-preview-large) |

</details>

<a id="addcopy"></a>

#### AddCopy

Копию делает сам сервис: файл кладёт и привязывает impl/.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** только код проекта: по HTTP, сообщением, таймером и другими командами не вызывается.
- **Параметры:** *файл* (строка), *имя файла* (строка), *вид* (строка), *размер* (целое).
- **Когда:** «Draft» — статус не меняется.
- **Отказ по статусу:** «Signed» — [PaperSigned](#papersigned) (конечные).
- **Меняет:** `copies` ← `copies` + {{fileId: *файл*, fileName: *имя файла*, contentType: *вид*, size: *размер*, madeAt: now}}.
- **Где это видно:**
   - колонки: [`paper_copies.file_id`](schema.md#t-paper_copies "erc-paper_copies-file_id"), [`paper_copies.file_name`](schema.md#t-paper_copies "erc-paper_copies-file_name"), [`paper_copies.content_type`](schema.md#t-paper_copies "erc-paper_copies-content_type"), [`paper_copies.size`](schema.md#t-paper_copies "erc-paper_copies-size"), [`paper_copies.made_at`](schema.md#t-paper_copies "erc-paper_copies-made_at")
- **Примеры:** [Сервис добавляет копию](scenarios.md#sc-paper-copy)
- **Отказы:** [В подписанный копию не добавить](scenarios.md#sc-paper-copy-signed) (PaperSigned)

<details class="check-examples op-tables" id="op-tables-paper-addcopy"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Документ

<details><summary><code>paper</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-paper "erc-paper-status")
- [вся таблица](schema.md#t-paper)

</details>

<details><summary><code>paper_copies</code> — пишет</summary>

- пишет: [`file_id`](schema.md#t-paper_copies "erc-paper_copies-file_id"), [`file_name`](schema.md#t-paper_copies "erc-paper_copies-file_name"), [`content_type`](schema.md#t-paper_copies "erc-paper_copies-content_type"), [`size`](schema.md#t-paper_copies "erc-paper_copies-size"), [`made_at`](schema.md#t-paper_copies "erc-paper_copies-made_at")
- ссылается: [`paper_id`](schema.md#t-paper_copies "erc-paper_copies-paper_id") → `paper`
- [вся таблица](schema.md#t-paper_copies)

</details>

</details>

<a id="signpaper"></a>

#### SignPaper

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /papers/{id}/sign`](api.md#op-signpaper).
- **Когда:** «Draft» → «Signed».
- **Отказ по статусу:** «Signed» — [PaperSigned](#papersigned) (конечные).
- **Меняет:** `copies` ← пусто.
- **Где это видно:**
   - переходы: [Draft → Signed](#paper-states "fsm-Paper-edge-0")
   - колонки: [`paper_copies.file_id`](schema.md#t-paper_copies "erc-paper_copies-file_id"), [`paper_copies.file_name`](schema.md#t-paper_copies "erc-paper_copies-file_name"), [`paper_copies.content_type`](schema.md#t-paper_copies "erc-paper_copies-content_type"), [`paper_copies.size`](schema.md#t-paper_copies "erc-paper_copies-size"), [`paper_copies.made_at`](schema.md#t-paper_copies "erc-paper_copies-made_at"), [`paper.status`](schema.md#t-paper "erc-paper-status")
- **Примеры:** [Подписание убирает копии](scenarios.md#sc-paper-sign)
- **Отказы:** [Подписать второй раз нельзя](scenarios.md#sc-paper-sign-twice) (PaperSigned)

<details class="check-examples op-tables" id="op-tables-paper-signpaper"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Документ

<details><summary><code>paper</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-paper "erc-paper-status")
- [вся таблица](schema.md#t-paper)

</details>

<details><summary><code>paper_copies</code> — пишет</summary>

- пишет: [`file_id`](schema.md#t-paper_copies "erc-paper_copies-file_id"), [`file_name`](schema.md#t-paper_copies "erc-paper_copies-file_name"), [`content_type`](schema.md#t-paper_copies "erc-paper_copies-content_type"), [`size`](schema.md#t-paper_copies "erc-paper_copies-size"), [`made_at`](schema.md#t-paper_copies "erc-paper_copies-made_at")
- ссылается: [`paper_id`](schema.md#t-paper_copies "erc-paper_copies-paper_id") → `paper`
- [вся таблица](schema.md#t-paper_copies)

</details>

</details>

<a id="erasepaper"></a>

#### ErasePaper

Черновик стирается вместе с файлами.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /papers/{id}/erase`](api.md#op-erasepaper).
- **Когда:** «Draft» — запись стирается из базы.
- **Отказ по статусу:** «Signed» — [PaperSigned](#papersigned) (конечные).
- **Примеры:** [Черновик стирается вместе с файлами](scenarios.md#sc-paper-erase)
- **Отказы:** [Подписанный документ не стереть](scenarios.md#sc-paper-erase-signed) (PaperSigned)

<details class="check-examples op-tables" id="op-tables-paper-erasepaper"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Документ

<details><summary><code>paper</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-paper "erc-paper-status")
- [вся таблица](schema.md#t-paper)

</details>

</details>

<a id="paper-fields"></a>

### 21.4. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| title | `title` | строка |  |
| authorId | `authorId` | строка |  |
| original | `original` | файл |  |
| copies | `copies` | список: PaperCopy |  |
| preview | `preview` | файл, необязательное | Картинка первой страницы — в другом хранилище, без срока хранения. |

[↑ к содержанию](#содержание)

<a id="box"></a>

## 22. Box

Коробка: ссылается на полки обычной, необязательной ссылкой, списком и из вложения; на другую коробку — внутри которой стоит.

**Хранение** — [`box`](schema.md#t-box) · [`box_near_ids`](schema.md#t-box_near_ids) (соседние полки) · [`box_items`](schema.md#t-box_items) (вложения)

Статус — `status`: начальный «Placed».

<a id="read-box"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="box-states"></a>

### 22.1. Статусы

**Создание:** [PutBox](#putbox) → «Placed». Объявленный начальный статус (`@initial`) — «Placed».

```mermaid
stateDiagram-v2
  %% specscript:status Box
  state "Placed" as Placed
  [*] --> Placed: PutBox
```

Удаляют запись: [DeleteBox](#deletebox).

Не меняют статус: [MoveBox](#movebox).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [PutBox](#putbox) | — | Placed | сценариев: 1 · [примеры](#transition-box-create-box-putbox-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-box-create-box-putbox-else"></a><a id="transition-box-create-0"></a>Создание → [PutBox](#putbox) → «Placed»: [Поставить коробку на полку](scenarios.md#sc-box-put): Clerk

</details>

<a id="box-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Placed»; [PutBox](#putbox) → «Placed».
- От создания достижимы все статусы: «Placed».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="box-matrix"></a>

### 22.2. Что можно в каждом статусе

| Статус | [MoveBox](#movebox) | [DeleteBox](#deletebox) |
| --- | --- | --- |
| Placed | ✓ | ✕ запись удаляется |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено. ✕ — записи после команды нет.

<a id="box-commands"></a>

### 22.3. Команды

<a id="putbox"></a>

#### PutBox

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /boxes`](api.md#op-putbox).
- **Параметры:** *label* (строка), *shelfId* (ссылка: shelf).
- **Создаёт:** «Box» в статусе «Placed»; id — новый.
- **Меняет:** `надпись` ← *label*; `полка` ← *shelfId*.
- **Где это видно:**
   - переходы: [создание → Placed](#box-states "fsm-Box-create-0")
   - колонки: [`box.label`](schema.md#t-box "erc-box-label"), [`box.shelf_id`](schema.md#t-box "erc-box-shelf_id"), [`box.status`](schema.md#t-box "erc-box-status")
- **Примеры:** [Поставить коробку на полку](scenarios.md#sc-box-put)
- **Отказы:** [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет — шаг 7](scenarios.md#sc-shelf-after.7) (NotFound)

<details class="check-examples op-tables" id="op-tables-box-putbox"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>box</code> — пишет</summary>

- пишет: [`id`](schema.md#t-box "erc-box-id"), [`status`](schema.md#t-box "erc-box-status"), [`label`](schema.md#t-box "erc-box-label"), [`shelf_id`](schema.md#t-box "erc-box-shelf_id")
- [вся таблица](schema.md#t-box)

</details>

</details>

<a id="movebox"></a>

#### MoveBox

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /boxes/{id}/move`](api.md#op-movebox).
- **Параметры:** *shelfId* (ссылка: shelf).
- **Когда:** «Placed» — статус не меняется.
- **Меняет:** `полка` ← *shelfId*.
- **Где это видно:**
   - колонки: [`box.shelf_id`](schema.md#t-box "erc-box-shelf_id")
- **Примеры:** [Переставить коробку — прежнюю полку можно удалить — шаг 1](scenarios.md#sc-box-move.1)
- **Отказы:** [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет — шаг 6](scenarios.md#sc-shelf-after.6) (NotFound)

<details class="check-examples op-tables" id="op-tables-box-movebox"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Box

<details><summary><code>box</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-box "erc-box-status"), [`shelf_id`](schema.md#t-box "erc-box-shelf_id")
- [вся таблица](schema.md#t-box)

</details>

</details>

<a id="deletebox"></a>

#### DeleteBox

- **Кто:** Clerk, система.
- **Откуда вызывается:**
   - HTTP: [`POST /boxes/{id}/delete`](api.md#op-deletebox)
   - другая команда: [Shelf: ClearShelf](#clearshelf)
- **Когда:** «Placed» — запись удаляется; если на неё ссылаются другие — [BoxInUse](#boxinuse).
- **События:** [BoxDeleted](#boxdeleted).
- **Примеры:** [Удалить коробку — на полке остаётся другая — шаг 1](scenarios.md#sc-box-delete.1) · [В коробке стоит другая — отказ; сама на себя коробка не мешает — шаг 2](scenarios.md#sc-box-delete-outer.2) · [В коробке стоит другая — отказ; сама на себя коробка не мешает — шаг 3](scenarios.md#sc-box-delete-outer.3)
- **Отказы:** [В коробке стоит другая — отказ; сама на себя коробка не мешает — шаг 1](scenarios.md#sc-box-delete-outer.1) (BoxInUse)

<details class="check-examples op-tables" id="op-tables-box-deletebox"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Box

<details><summary><code>box</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-box "erc-box-status")
- [вся таблица](schema.md#t-box)

</details>

</details>

<a id="box-views"></a>

### 22.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="boxesof"></a>

#### BoxesOf

- **Кто:** Clerk.
- **Параметры:** *shelfId* (ссылка: shelf).
- **Показывает:** box, где `полка` = *shelfId*.
- **Порядок:** `надпись`, `id`.
- **Примеры:** [Удалить коробку — на полке остаётся другая — шаг 2](scenarios.md#sc-box-delete.2)

<a id="box-fields"></a>

### 22.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| надпись | `label` | строка |  |
| полка | `shelfId` | ссылка: shelf |  |
| запасная полка | `spareId` | ссылка: shelf, необязательное |  |
| соседние полки | `nearIds` | список: ссылка: shelf |  |
| внутри коробки | `outerId` | ссылка: box, необязательное |  |
| вложения | `items` | список: BoxItem |  |

[↑ к содержанию](#содержание)

<a id="shelf"></a>

## 23. Shelf

Полка архива: её можно удалить, пока на ней не стоят коробки.

**Хранение** — [`shelf`](schema.md#t-shelf)

Статус — `status`: начальный «Active», конечные «Closed».

<a id="read-shelf"></a>

**Кто видит по id:** Clerk (правила чтения нет). **Примеры:** [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет — шаг 3](scenarios.md#sc-shelf-after.3) (NotFound)

**Не повторяется:** `комната` + `место` — среди тех, где `место` ≠ пусто; иначе — [RoomPlaceTaken](#roomplacetaken).

**Связанные (только чтение):** `boxes` — box, у которых `полка` = id.

<a id="shelf-states"></a>

### 23.1. Статусы

**Создание:** [PutShelf](#putshelf) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Shelf
  state "Active" as Active
  state "Closed" as Closed
  [*] --> Active: PutShelf
  Active --> Closed: CloseShelf
  Closed --> [*]
```

Удаляют запись: [DeleteShelf](#deleteshelf), [ClearShelf](#clearshelf).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [PutShelf](#putshelf) | — | Active | сценариев: 2 · [примеры](#transition-shelf-create-shelf-putshelf-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| Active | [CloseShelf](#closeshelf) | — | Closed | сценариев: 1 · [примеры](#transition-shelf-active-closeshelf-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-shelf-create-shelf-putshelf-else"></a><a id="transition-shelf-create-0"></a>Создание → [PutShelf](#putshelf) → «Active»: [Поставить полку](scenarios.md#sc-shelf-put): Clerk; [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет](scenarios.md#sc-shelf-after): [шаг 8](scenarios.md#sc-shelf-after.8) — Clerk
- <a id="transition-shelf-active-closeshelf-else"></a><a id="transition-shelf-0"></a>«Active» → [CloseShelf](#closeshelf) → «Closed»: [Закрыть полку](scenarios.md#sc-shelf-close): Clerk

</details>

<a id="shelf-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [PutShelf](#putshelf) → «Active».
- От создания достижимы все статусы: «Active», «Closed».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="shelf-matrix"></a>

### 23.2. Что можно в каждом статусе

| Статус | [DeleteShelf](#deleteshelf) | [ClearShelf](#clearshelf) | [CloseShelf](#closeshelf) |
| --- | --- | --- | --- |
| Active | ✕ запись удаляется | ✕ запись удаляется | → Closed |
| Closed | ✕ запись удаляется | ✗ ShelfClosed | ✗ ShelfClosed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено. ✕ — записи после команды нет.

<a id="shelf-commands"></a>

### 23.3. Команды

<a id="putshelf"></a>

#### PutShelf

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /shelfs`](api.md#op-putshelf).
- **Параметры:** *name* (строка), *room* (строка), *place* (строка).
- **Создаёт:** «Shelf» в статусе «Active»; id — новый.
- **Меняет:** `название` ← *name*; `комната` ← *room*; `место` ← *place*.
- **Где это видно:**
   - переходы: [создание → Active](#shelf-states "fsm-Shelf-create-0")
   - колонки: [`shelf.name`](schema.md#t-shelf "erc-shelf-name"), [`shelf.room`](schema.md#t-shelf "erc-shelf-room"), [`shelf.place`](schema.md#t-shelf "erc-shelf-place"), [`shelf.status`](schema.md#t-shelf "erc-shelf-status")
- **Примеры:** [Поставить полку](scenarios.md#sc-shelf-put) · [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет — шаг 8](scenarios.md#sc-shelf-after.8)
- **Отказы:** [Название занято другой полкой — отказ](scenarios.md#sc-shelf-put-taken) (ShelfNameTaken) · [Место в комнате занято — отказ](scenarios.md#sc-shelf-put-place-taken) (RoomPlaceTaken)

<details class="check-examples op-tables" id="op-tables-shelf-putshelf"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Не повторяется:** `name` у «Shelf» — иначе `ShelfNameTaken`
- **Не повторяется:** `room` + `place` у «Shelf» — иначе `RoomPlaceTaken`

<details><summary><code>shelf</code> — пишет</summary>

- пишет: [`id`](schema.md#t-shelf "erc-shelf-id"), [`status`](schema.md#t-shelf "erc-shelf-status"), [`name`](schema.md#t-shelf "erc-shelf-name"), [`room`](schema.md#t-shelf "erc-shelf-room"), [`place`](schema.md#t-shelf "erc-shelf-place")
- [вся таблица](schema.md#t-shelf)

</details>

</details>

<a id="deleteshelf"></a>

#### DeleteShelf

Удалить полку, на которой ничего нет.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /shelfs/{id}/delete`](api.md#op-deleteshelf).
- **Параметры:** *reason* (строка).
- **Когда:** «Active», «Closed» — запись удаляется; если на неё ссылаются другие — [ShelfInUse](#shelfinuse).
- **Проверки:**
   1. *reason* ≠ пусто — иначе [ShelfKept](#shelfkept) · [Сценарии](#evidence-shelf-deleteshelf-guard-shelfkept)
- **События:** [ShelfDeleted](#shelfdeleted).
- **Примеры:** [Удалить пустую полку — соседняя остаётся](scenarios.md#sc-shelf-delete) · [Закрытую полку тоже удаляют](scenarios.md#sc-shelf-delete-closed) · [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет — шаг 1](scenarios.md#sc-shelf-after.1) · [Переставить коробку — прежнюю полку можно удалить — шаг 2](scenarios.md#sc-box-move.2)
- **Отказы:** [Без причины полка не удаляется](scenarios.md#sc-shelf-delete-without-reason) (ShelfKept) · [На полке стоит коробка — отказ](scenarios.md#sc-shelf-delete-with-box) (ShelfInUse) · [Полка — запасная у коробки — отказ](scenarios.md#sc-shelf-delete-spare) (ShelfInUse) · [Полка — среди соседних у коробки — отказ](scenarios.md#sc-shelf-delete-near) (ShelfInUse) · [На полке лежит копия вложения — отказ](scenarios.md#sc-shelf-delete-copy) (ShelfInUse) · [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет — шаг 2](scenarios.md#sc-shelf-after.2) (NotFound)

<details class="check-examples op-tables" id="op-tables-shelf-deleteshelf"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Shelf

<details><summary><code>shelf</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-shelf "erc-shelf-status")
- [вся таблица](schema.md#t-shelf)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-shelf-deleteshelf-guard-shelfkept"></a><a id="evidence-shelf-deleteshelf-guard-0"></a>**input.reason \!= '' → ShelfKept**
  - **Условие выполнено · 8**
    - [Переставить коробку — прежнюю полку можно удалить](scenarios.md#sc-box-move) · [шаг 2](scenarios.md#sc-box-move.2)
    - [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет](scenarios.md#sc-shelf-after) · [шаг 1](scenarios.md#sc-shelf-after.1)
    - [Удалить пустую полку — соседняя остаётся](scenarios.md#sc-shelf-delete)
    - [Закрытую полку тоже удаляют](scenarios.md#sc-shelf-delete-closed)
    - [На полке лежит копия вложения — отказ](scenarios.md#sc-shelf-delete-copy)
    - [Полка — среди соседних у коробки — отказ](scenarios.md#sc-shelf-delete-near)
    - [Полка — запасная у коробки — отказ](scenarios.md#sc-shelf-delete-spare)
    - [На полке стоит коробка — отказ](scenarios.md#sc-shelf-delete-with-box)
  - **Отказ на этом условии · 1**
    - [Без причины полка не удаляется](scenarios.md#sc-shelf-delete-without-reason)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.reason \!= '' | 8: [Переставить коробку — прежнюю полку можно удалить, шаг 2](scenarios.md#sc-box-move.2); [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет, шаг 1](scenarios.md#sc-shelf-after.1); … | 1: [Без причины полка не удаляется](scenarios.md#sc-shelf-delete-without-reason) |

</details>

<a id="clearshelf"></a>

#### ClearShelf

Удалить полку вместе с её коробками: каждая — своей командой, до проверки ссылок.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /shelfs/{id}/clear`](api.md#op-clearshelf).
- **Параметры:** *reason* (строка).
- **Когда:** «Active» — запись удаляется; если на неё ссылаются другие — [ShelfInUse](#shelfinuse).
- **Отказ по статусу:** «Closed» — [ShelfClosed](#shelfclosed).
- **Меняет:** для каждого из `boxes`: [DeleteBox](#deletebox).
- **События:** [ShelfDeleted](#shelfdeleted).
- **Примеры:** [Удалить полку вместе с коробками](scenarios.md#sc-shelf-clear)
- **Отказы:** [Коробки удалены, но полка — запасная у чужой коробки — отказ целиком](scenarios.md#sc-shelf-clear-spare) (ShelfInUse) · [Закрытую полку с коробками разом не удаляют](scenarios.md#sc-shelf-clear-closed) (ShelfClosed)

<details class="check-examples op-tables" id="op-tables-shelf-clearshelf"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Shelf → Box (`boxes`, каждая из списка)

<details><summary><code>shelf</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-shelf "erc-shelf-status")
- [вся таблица](schema.md#t-shelf)

</details>

<details><summary><code>box</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-box "erc-box-status")
- ссылается: [`shelf_id`](schema.md#t-box "erc-box-shelf_id") → `shelf`, [`spare_id`](schema.md#t-box "erc-box-spare_id") → `shelf`
- [вся таблица](schema.md#t-box)

</details>

</details>

<a id="closeshelf"></a>

#### CloseShelf

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /shelfs/{id}/close`](api.md#op-closeshelf).
- **Когда:** «Active» → «Closed».
- **Отказ по статусу:** «Closed» — [ShelfClosed](#shelfclosed) (конечные).
- **Где это видно:**
   - переходы: [Active → Closed](#shelf-states "fsm-Shelf-edge-0")
   - колонки: [`shelf.status`](schema.md#t-shelf "erc-shelf-status")
- **Примеры:** [Закрыть полку](scenarios.md#sc-shelf-close)

<details class="check-examples op-tables" id="op-tables-shelf-closeshelf"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Shelf

<details><summary><code>shelf</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-shelf "erc-shelf-status")
- [вся таблица](schema.md#t-shelf)

</details>

</details>

<a id="shelf-views"></a>

### 23.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="shelves"></a>

#### Shelves

- **Кто:** Clerk.
- **Показывает:** shelf — все.
- **Порядок:** `название`, `id`.
- **Страницами:** по 2 (не больше 10), следующая — после последней записи.
- **Счётчик:** сколько записей подходит.
- **Примеры:** [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет — шаг 4](scenarios.md#sc-shelf-after.4) · [Удалённой полки нет — ни прочитать, ни удалить снова, ни сослаться; её название свободно, номер — нет — шаг 5](scenarios.md#sc-shelf-after.5)

<a id="shelf-fields"></a>

### 23.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| название | `name` | строка, **уникально** (иначе [ShelfNameTaken](#shelfnametaken)) |  |
| комната | `room` | строка |  |
| место | `place` | строка |  |

[↑ к содержанию](#содержание)

<a id="note"></a>

## 24. Note

Заметка: тоже стирается; ссылается на метку полем и списком.

**Хранение** — [`note`](schema.md#t-note) · [`note_also_ids`](schema.md#t-note_also_ids) (ещё метки)

Статус — `status`: начальный «Active».

<a id="read-note"></a>

**Кто видит по id:** Clerk (правила чтения нет).

<a id="note-states"></a>

### 24.1. Статусы

**Создание:** [AddNote](#addnote) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Note
  state "Active" as Active
  [*] --> Active: AddNote
```

Удаляют запись: [EraseNote](#erasenote).

Не меняют статус: [RetagNote](#retagnote).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [AddNote](#addnote) | — | Active | сценариев: 1 · [примеры](#transition-note-create-note-addnote-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-note-create-note-addnote-else"></a><a id="transition-note-create-0"></a>Создание → [AddNote](#addnote) → «Active»: [Заметка с двумя метками](scenarios.md#sc-note-add): Clerk

</details>

<a id="note-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [AddNote](#addnote) → «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="note-matrix"></a>

### 24.2. Что можно в каждом статусе

| Статус | [RetagNote](#retagnote) | [EraseNote](#erasenote) |
| --- | --- | --- |
| Active | ✓ | ✕ запись удаляется |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено. ✕ — записи после команды нет.

<a id="note-commands"></a>

### 24.3. Команды

<a id="addnote"></a>

#### AddNote

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /notes`](api.md#op-addnote).
- **Параметры:** *text* (строка), *tagId* (ссылка: tag), *alsoIds* (список: строка).
- **Создаёт:** «Note» в статусе «Active»; id — новый.
- **Меняет:** `текст` ← *text*; `метка` ← *tagId*; `ещё метки` ← *alsoIds*.
- **Где это видно:**
   - переходы: [создание → Active](#note-states "fsm-Note-create-0")
   - колонки: [`note.text`](schema.md#t-note "erc-note-text"), [`note.tag_id`](schema.md#t-note "erc-note-tag_id"), [`note_also_ids.value`](schema.md#t-note_also_ids "erc-note_also_ids-value"), [`note.status`](schema.md#t-note "erc-note-status")
- **Примеры:** [Заметка с двумя метками](scenarios.md#sc-note-add)
- **Отказы:** [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 6](scenarios.md#sc-tag-after.6) (NotFound)

<details class="check-examples op-tables" id="op-tables-note-addnote"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>note</code> — пишет</summary>

- пишет: [`id`](schema.md#t-note "erc-note-id"), [`status`](schema.md#t-note "erc-note-status"), [`text`](schema.md#t-note "erc-note-text"), [`tag_id`](schema.md#t-note "erc-note-tag_id")
- [вся таблица](schema.md#t-note)

</details>

<details><summary><code>note_also_ids</code> — пишет</summary>

- пишет: [`value`](schema.md#t-note_also_ids "erc-note_also_ids-value")
- ссылается: [`note_id`](schema.md#t-note_also_ids "erc-note_also_ids-note_id") → `note`
- [вся таблица](schema.md#t-note_also_ids)

</details>

</details>

<a id="retagnote"></a>

#### RetagNote

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /notes/{id}/retag`](api.md#op-retagnote).
- **Параметры:** *tagId* (ссылка: tag).
- **Когда:** «Active» — статус не меняется.
- **Меняет:** `метка` ← *tagId*.
- **Где это видно:**
   - колонки: [`note.tag_id`](schema.md#t-note "erc-note-tag_id")
- **Примеры:** [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 9](scenarios.md#sc-tag-after.9) · [Сменить метку — прежнюю можно стереть — шаг 1](scenarios.md#sc-note-retag.1)
- **Отказы:** [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 5](scenarios.md#sc-tag-after.5) (NotFound)

<details class="check-examples op-tables" id="op-tables-note-retagnote"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Note

<details><summary><code>note</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-note "erc-note-status"), [`tag_id`](schema.md#t-note "erc-note-tag_id")
- [вся таблица](schema.md#t-note)

</details>

</details>

<a id="erasenote"></a>

#### EraseNote

- **Кто:** Clerk, система.
- **Откуда вызывается:**
   - HTTP: [`POST /notes/{id}/erase`](api.md#op-erasenote)
   - другая команда: [Tag: EraseTagWithNotes](#erasetagwithnotes)
- **Когда:** «Active» — запись стирается из базы.
- **Примеры:** [Стереть заметку — другая остаётся](scenarios.md#sc-note-erase)

<details class="check-examples op-tables" id="op-tables-note-erasenote"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Note

<details><summary><code>note</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-note "erc-note-status")
- [вся таблица](schema.md#t-note)

</details>

</details>

<a id="note-fields"></a>

### 24.4. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| текст | `text` | строка |  |
| метка | `tagId` | ссылка: tag |  |
| ещё метки | `alsoIds` | список: ссылка: tag |  |

[↑ к содержанию](#содержание)

<a id="tag"></a>

## 25. Tag

Метка: удаляется из базы физически. Код задаёт сотрудник — после удаления он снова свободен.

**Хранение** — [`tag`](schema.md#t-tag) · [`tag_look`](schema.md#t-tag_look) (часть агрегата) · [`tag_words`](schema.md#t-tag_words) (слова)

Статус — `status`: начальный «Active».

<a id="read-tag"></a>

**Кто видит по id:** Clerk (правила чтения нет). **Примеры:** [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 3](scenarios.md#sc-tag-after.3) (NotFound)

**Связанные (только чтение):** `notes` — note, у которых `метка` = id.

<a id="tag-states"></a>

### 25.1. Статусы

**Создание:** [AddTag](#addtag) → «Active». Объявленный начальный статус (`@initial`) — «Active».

```mermaid
stateDiagram-v2
  %% specscript:status Tag
  state "Active" as Active
  [*] --> Active: AddTag
```

Удаляют запись: [EraseTag](#erasetag), [EraseTagWithNotes](#erasetagwithnotes).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [AddTag](#addtag) | — | Active | сценариев: 2 · [примеры](#transition-tag-create-tag-addtag-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-tag-create-tag-addtag-else"></a><a id="transition-tag-create-0"></a>Создание → [AddTag](#addtag) → «Active»: [Завести метку — без другой метки она входит сама в себя](scenarios.md#sc-tag-add): Clerk; [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются](scenarios.md#sc-tag-after): [шаг 8](scenarios.md#sc-tag-after.8) — Clerk

</details>

<a id="tag-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «Active»; [AddTag](#addtag) → «Active».
- От создания достижимы все статусы: «Active».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="tag-matrix"></a>

### 25.2. Что можно в каждом статусе

| Статус | [EraseTag](#erasetag) | [EraseTagWithNotes](#erasetagwithnotes) |
| --- | --- | --- |
| Active | ✕ запись удаляется | ✕ запись удаляется |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено. ✕ — записи после команды нет.

<a id="tag-commands"></a>

### 25.3. Команды

<a id="addtag"></a>

#### AddTag

Метка входит сама в себя, если другая не названа.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tags`](api.md#op-addtag).
- **Параметры:** *code* (строка), *title* (строка), *words* (список: строка), *color* (строка), *parentId* (ссылка: tag, необязательное).
- **Создаёт:** «Tag» в статусе «Active»; id — *code*.
- **Меняет:** `название` ← *title*; `слова` ← *words*; `цвет` ← *color*; `входит в` ← если *parentId* указан, то *parentId*, иначе *code*.
- **Где это видно:**
   - переходы: [создание → Active](#tag-states "fsm-Tag-create-0")
   - колонки: [`tag.title`](schema.md#t-tag "erc-tag-title"), [`tag_words.value`](schema.md#t-tag_words "erc-tag_words-value"), [`tag_look.color`](schema.md#t-tag_look "erc-tag_look-color"), [`tag.parent_id`](schema.md#t-tag "erc-tag-parent_id"), [`tag.status`](schema.md#t-tag "erc-tag-status")
- **Примеры:** [Завести метку — без другой метки она входит сама в себя](scenarios.md#sc-tag-add) · [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 8](scenarios.md#sc-tag-after.8)
- **Отказы:** [Код занят — отказ](scenarios.md#sc-tag-add-taken) (AlreadyExists) · [Название занято — отказ](scenarios.md#sc-tag-add-title-taken) (TagTitleTaken) · [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 7](scenarios.md#sc-tag-after.7) (NotFound)

<details class="check-examples op-tables" id="op-tables-tag-addtag"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Не повторяется:** `title` у «Tag» — иначе `TagTitleTaken`

<details><summary><code>tag</code> — пишет</summary>

- пишет: [`id`](schema.md#t-tag "erc-tag-id"), [`status`](schema.md#t-tag "erc-tag-status"), [`title`](schema.md#t-tag "erc-tag-title"), [`parent_id`](schema.md#t-tag "erc-tag-parent_id")
- ссылается: [`look_id`](schema.md#t-tag "erc-tag-look_id") → `tag_look`
- [вся таблица](schema.md#t-tag)

</details>

<details><summary><code>tag_words</code> — пишет</summary>

- пишет: [`value`](schema.md#t-tag_words "erc-tag_words-value")
- ссылается: [`tag_id`](schema.md#t-tag_words "erc-tag_words-tag_id") → `tag`
- [вся таблица](schema.md#t-tag_words)

</details>

<details><summary><code>tag_look</code> — пишет</summary>

- пишет: [`color`](schema.md#t-tag_look "erc-tag_look-color")
- [вся таблица](schema.md#t-tag_look)

</details>

</details>

<a id="erasetag"></a>

#### EraseTag

Стереть метку, которая нигде не стоит.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tags/{id}/erase`](api.md#op-erasetag).
- **Когда:** «Active» — запись стирается из базы; если на неё ссылаются другие — [TagInUse](#taginuse).
- **События:** [TagErased](#tagerased).
- **Примеры:** [Стереть метку — соседняя остаётся; сама на себя метка не мешает](scenarios.md#sc-tag-erase) · [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 1](scenarios.md#sc-tag-after.1) · [Сменить метку — прежнюю можно стереть — шаг 2](scenarios.md#sc-note-retag.2)
- **Отказы:** [В метку входит другая — отказ](scenarios.md#sc-tag-erase-parent) (TagInUse) · [Метка стоит на заметке — отказ](scenarios.md#sc-tag-erase-noted) (TagInUse) · [Метка — в списке дополнительных у чужой заметки — отказ](scenarios.md#sc-tag-erase-also) (TagInUse) · [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 2](scenarios.md#sc-tag-after.2) (NotFound) · [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 10](scenarios.md#sc-tag-after.10) (TagInUse)

<details class="check-examples op-tables" id="op-tables-tag-erasetag"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Tag

<details><summary><code>tag</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-tag "erc-tag-status")
- [вся таблица](schema.md#t-tag)

</details>

</details>

<a id="erasetagwithnotes"></a>

#### EraseTagWithNotes

Стереть метку вместе с её заметками.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /tags/{id}/erase-tag-with-notes`](api.md#op-erasetagwithnotes).
- **Когда:** «Active» — запись стирается из базы; если на неё ссылаются другие — [TagInUse](#taginuse).
- **Меняет:** для каждого из `notes`: [EraseNote](#erasenote).
- **События:** [TagErased](#tagerased).
- **Примеры:** [Стереть метку вместе с заметками](scenarios.md#sc-tag-erase-with-notes)
- **Отказы:** [Свои заметки стёрты, но метка — ещё и у чужой — отказ целиком](scenarios.md#sc-tag-erase-with-notes-also) (TagInUse)

<details class="check-examples op-tables" id="op-tables-tag-erasetagwithnotes"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Tag → Note (`notes`, каждая из списка)

<details><summary><code>tag</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-tag "erc-tag-status")
- [вся таблица](schema.md#t-tag)

</details>

<details><summary><code>note</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-note "erc-note-status")
- ссылается: [`tag_id`](schema.md#t-note "erc-note-tag_id") → `tag`
- [вся таблица](schema.md#t-note)

</details>

</details>

<a id="tag-views"></a>

### 25.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="tags"></a>

#### Tags

- **Кто:** Clerk.
- **Показывает:** tag — все.
- **Порядок:** `название`, `id`.
- **Примеры:** [Стёртой метки нет, а её код и название свободны — и на новую метку с этим кодом снова ссылаются — шаг 4](scenarios.md#sc-tag-after.4)

<a id="tag-fields"></a>

### 25.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| id | `id` | строка |  |
| название | `title` | строка, **уникально** (иначе [TagTitleTaken](#tagtitletaken)) |  |
| слова | `words` | список: строка |  |
| цвет | `color` | строка |  |
| подсказка | `hint` | строка |  |
| входит в | `parentId` | ссылка: tag, необязательное |  |

[↑ к содержанию](#содержание)

<a id="dictcasekind"></a>

## 26. DictCaseKind

Виды заявок — системный справочник.

**Хранение** — [`dict_case_kind`](schema.md#t-dict_case_kind)

Статус — `действует`: начальный «действует».

<a id="read-dictcasekind"></a>

**Кто видит по id:** Clerk (правила чтения нет).

**Системный справочник** (таблица `dict_case_kind`): коды — значения CaseKind (`Complaint` — Жалоба, `Request` — Запрос); добавить код из приложения нельзя, меняются название, порядок, описание, даты и «действует».

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="dictcasekind-states"></a>

### 26.1. Статусы

**Создание:** команд создания нет. Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status DictCaseKind
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active
  Active --> Active: Действует / не действует
  Active --> Inactive: Действует / не действует
  Inactive --> Active: Действует / не действует
  Inactive --> Inactive: Действует / не действует
```

Не меняют статус: [Исправить значение](#updatedictcasekind).

<details><summary>Переходы списком</summary>

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Действует / не действует](#setdictcasekindactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Действует / не действует](#setdictcasekindactive) (ветка 2) | не *active* | не действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setdictcasekindactive) (ветка 1) | *active* | действует | сценариев: 1 · [примеры](#transition-dictcasekind-inactive-setdictcasekindactive-active) |
| не действует | [Действует / не действует](#setdictcasekindactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-dictcasekind-inactive-setdictcasekindactive-active"></a><a id="transition-dictcasekind-2"></a>«не действует» → [Действует / не действует](#setdictcasekindactive) (ветка 1) → «действует»: [Системное значение отключается и включается](scenarios.md#sc-sysdict-deactivate): Clerk

</details>

<a id="dictcasekind-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Исправить значение](#updatedictcasekind): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="dictcasekind-matrix"></a>

### 26.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatedictcasekind) | [Действует / не действует](#setdictcasekindactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="dictcasekind-commands"></a>

### 26.3. Команды

<a id="updatedictcasekind"></a>

#### Исправить значение · `UpdateDictCaseKind`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /dict-case-kinds/{id}/update`](api.md#op-updatedictcasekind).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *level* (целое).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-dictcasekind-updatedictcasekind-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `level` ← *level*.
- **Где это видно:**
   - колонки: [`dict_case_kind.title`](schema.md#t-dict_case_kind "erc-dict_case_kind-title"), [`dict_case_kind.sort_order`](schema.md#t-dict_case_kind "erc-dict_case_kind-sort_order"), [`dict_case_kind.description`](schema.md#t-dict_case_kind "erc-dict_case_kind-description"), [`dict_case_kind.valid_from`](schema.md#t-dict_case_kind "erc-dict_case_kind-valid_from"), [`dict_case_kind.valid_to`](schema.md#t-dict_case_kind "erc-dict_case_kind-valid_to"), [`dict_case_kind.level`](schema.md#t-dict_case_kind "erc-dict_case_kind-level")
- **Примеры:** [У системного значения меняется название и порядок](scenarios.md#sc-sysdict-update)
- **Отказы:** [Уровень вне диапазона smallint — отказ ввода](scenarios.md#sc-l54-level-range) (InvalidInput)

<details class="check-examples op-tables" id="op-tables-dictcasekind-updatedictcasekind"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** DictCaseKind

<details><summary><code>dict_case_kind</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_case_kind "erc-dict_case_kind-is_active"), [`title`](schema.md#t-dict_case_kind "erc-dict_case_kind-title"), [`sort_order`](schema.md#t-dict_case_kind "erc-dict_case_kind-sort_order"), [`description`](schema.md#t-dict_case_kind "erc-dict_case_kind-description"), [`valid_from`](schema.md#t-dict_case_kind "erc-dict_case_kind-valid_from"), [`valid_to`](schema.md#t-dict_case_kind "erc-dict_case_kind-valid_to"), [`level`](schema.md#t-dict_case_kind "erc-dict_case_kind-level")
- [вся таблица](schema.md#t-dict_case_kind)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-dictcasekind-updatedictcasekind-guard-dictionaryperiodinvalid"></a><a id="evidence-dictcasekind-updatedictcasekind-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 1**
    - [У системного значения меняется название и порядок](scenarios.md#sc-sysdict-update)
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | 1: [У системного значения меняется название и порядок](scenarios.md#sc-sysdict-update) | — |
| ↳ \!has(input.validFrom) | 1: [У системного значения меняется название и порядок](scenarios.md#sc-sysdict-update) | — |
| ↳ ↳ has(input.validFrom) | — | 1: [У системного значения меняется название и порядок](scenarios.md#sc-sysdict-update) |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="setdictcasekindactive"></a>

#### Действует / не действует · `SetDictCaseKindActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /dict-case-kinds/{id}/set-dict-case-kind-active`](api.md#op-setdictcasekindactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#dictcasekind-states "fsm-DictCaseKind-edge-1"), [не действует → действует](#dictcasekind-states "fsm-DictCaseKind-edge-2")
   - колонки: [`dict_case_kind.is_active`](schema.md#t-dict_case_kind "erc-dict_case_kind-is_active")
- **Примеры:** [Системное значение отключается и включается](scenarios.md#sc-sysdict-deactivate)

<details class="check-examples op-tables" id="op-tables-dictcasekind-setdictcasekindactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** DictCaseKind

<details><summary><code>dict_case_kind</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_case_kind "erc-dict_case_kind-is_active")
- [вся таблица](schema.md#t-dict_case_kind)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | 1: [Системное значение отключается и включается](scenarios.md#sc-sysdict-deactivate) | — |
| \!input.active | — | не требуется |
| ↳ input.active | не требуется | — |

</details>

<a id="dictcasekind-views"></a>

### 26.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="dictcasekindlist"></a>

#### DictCaseKindList

Все значения справочника — по порядку, затем по коду.

- **Кто:** Clerk, система.
- **Показывает:** dictcasekind, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеры:** [Системный справочник — значения есть сразу](scenarios.md#sc-sysdict-list)

<a id="dictcasekind-fields"></a>

### 26.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |
| внешний контроль | `isExternal` | да/нет |  |
| level | `level` | целое |  |

[↑ к содержанию](#содержание)

<a id="dictchannel"></a>

## 27. Канал связи · `DictChannel`

Каналы связи с заявителем.

**Хранение** — [`dict_channel`](schema.md#t-dict_channel)

Статус — `действует`: начальный «действует».

<a id="read-dictchannel"></a>

**Кто видит по id:** Clerk (правила чтения нет).

**Системный справочник** (таблица `dict_channel`): коды — значения InChannel, OutChannel (`Mail` — Почта, `Portal` — Портал, `Sms` — СМС); добавить код из приложения нельзя, меняются название, порядок, описание, даты и «действует».

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="dictchannel-states"></a>

### 27.1. Статусы

**Создание:** команд создания нет. Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status DictChannel
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active
  Active --> Active: Используется / не используется
  Active --> Inactive: Используется / не используется
  Inactive --> Active: Используется / не используется
  Inactive --> Inactive: Используется / не используется
```

Не меняют статус: [Исправить значение](#updatedictchannel).

<details><summary>Переходы списком</summary>

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Используется / не используется](#setdictchannelactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Используется / не используется](#setdictchannelactive) (ветка 2) | не *active* | не действует | нет подтверждённого примера |
| не действует | [Используется / не используется](#setdictchannelactive) (ветка 1) | *active* | действует | нет подтверждённого примера |
| не действует | [Используется / не используется](#setdictchannelactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

</details>

<a id="dictchannel-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Исправить значение](#updatedictchannel): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="dictchannel-matrix"></a>

### 27.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatedictchannel) | [Используется / не используется](#setdictchannelactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="dictchannel-commands"></a>

### 27.3. Команды

<a id="updatedictchannel"></a>

#### Исправить значение · `UpdateDictChannel`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /dict-channels/{id}/update`](api.md#op-updatedictchannel).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-dictchannel-updatedictchannel-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*.
- **Где это видно:**
   - колонки: [`dict_channel.title`](schema.md#t-dict_channel "erc-dict_channel-title"), [`dict_channel.sort_order`](schema.md#t-dict_channel "erc-dict_channel-sort_order"), [`dict_channel.description`](schema.md#t-dict_channel "erc-dict_channel-description"), [`dict_channel.valid_from`](schema.md#t-dict_channel "erc-dict_channel-valid_from"), [`dict_channel.valid_to`](schema.md#t-dict_channel "erc-dict_channel-valid_to")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-dictchannel-updatedictchannel"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Канал связи

<details><summary><code>dict_channel</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_channel "erc-dict_channel-is_active"), [`title`](schema.md#t-dict_channel "erc-dict_channel-title"), [`sort_order`](schema.md#t-dict_channel "erc-dict_channel-sort_order"), [`description`](schema.md#t-dict_channel "erc-dict_channel-description"), [`valid_from`](schema.md#t-dict_channel "erc-dict_channel-valid_from"), [`valid_to`](schema.md#t-dict_channel "erc-dict_channel-valid_to")
- [вся таблица](schema.md#t-dict_channel)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-dictchannel-updatedictchannel-guard-dictionaryperiodinvalid"></a><a id="evidence-dictchannel-updatedictchannel-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | — | — |
| ↳ \!has(input.validFrom) | — | — |
| ↳ ↳ has(input.validFrom) | — | — |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="setdictchannelactive"></a>

#### Используется / не используется · `SetDictChannelActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** Clerk.
- **Откуда вызывается:** HTTP: [`POST /dict-channels/{id}/set-dict-channel-active`](api.md#op-setdictchannelactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#dictchannel-states "fsm-DictChannel-edge-1"), [не действует → действует](#dictchannel-states "fsm-DictChannel-edge-2")
   - колонки: [`dict_channel.is_active`](schema.md#t-dict_channel "erc-dict_channel-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-dictchannel-setdictchannelactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Канал связи

<details><summary><code>dict_channel</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_channel "erc-dict_channel-is_active")
- [вся таблица](schema.md#t-dict_channel)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | — | — |
| \!input.active | — | не требуется |
| ↳ input.active | не требуется | — |

</details>

<a id="dictchannel-views"></a>

### 27.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="dictchannellist"></a>

#### DictChannelList

Все значения справочника — по порядку, затем по коду.

- **Кто:** Clerk, система.
- **Показывает:** канал связи, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеры:** [Общий справочник каналов — объединение кодов двух перечислений](scenarios.md#sc-channel-list)

<a id="dictchannel-fields"></a>

### 27.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |

[↑ к содержанию](#содержание)

<a id="события"></a>

## 28. События

<a id="caseopened"></a>

### CaseOpened

- **Поля:** заявка — `caseId` (строка), название — `title` (строка).
- **Публикуют:** [Open](#open), [OpenWithTasks](#openwithtasks).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="taskadded"></a>

### TaskAdded

- **Поля:** task — `taskId` (строка), заявка — `caseId` (строка), вывод — `note` (строка), срок — `dueOn` (момент (дата и время)).
- **Публикуют:** [AddTask](#addtask), [AddTaskTaken](#addtasktaken), [Plan](#plan), [Escalate](#escalate), [Split](#split), [OpenWithTasks](#openwithtasks), [PlanTasks](#plantasks), [RepeatTasks](#repeattasks).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="taskcancelled"></a>

### TaskCancelled

- **Поля:** task — `taskId` (строка).
- **Публикуют:** [Cancel](#cancel).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="tasktaken"></a>

### TaskTaken

- **Поля:** task — `taskId` (строка).
- **Публикуют:** [AddTaskTaken](#addtasktaken).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="caseclosed"></a>

### CaseClosed

- **Поля:** заявка — `caseId` (строка).
- **Публикуют:** [Close](#close).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="unitcreated"></a>

### UnitCreated

- **Поля:** unit — `unitId` (строка), наименование — `name` (строка).
- **Публикуют:** [CreateUnit](#createunit).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="unitattached"></a>

### UnitAttached

- **Поля:** заявка — `caseId` (строка), newUnitId — `newUnitId` (строка).
- **Публикуют:** [AttachUnit](#attachunit).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="lotshipped"></a>

### LotShipped

Партия отгружена: вес — как у партии, в сотых тонны; стоимость — вес × цена за тонну, в копейках.

- **Поля:** lot — `lotId` (строка), вес (т) — `tons` (число, 2 знака после запятой; хранится целым × 100, единица t), cost — `cost` (целое, единица kopeck).
- **Публикуют:** [Ship](#ship).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="meterread"></a>

### MeterRead

Показание снято: номер прибора и новое показание — строкой в событии.

- **Поля:** meter — `meterId` (строка), номер прибора — `serial` (целое, во весь int64), показание — `reading` (целое, во весь int64), шаг — `step` (целое).
- **Публикуют:** [Read](#read), [Report](#report).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="paymenttried"></a>

### PaymentTried

- **Поля:** payment — `paymentId` (строка), действующая попытка — `attempt` (Attempt, необязательное).
- **Публикуют:** [Try](#try), [Reject](#reject).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="shelfdeleted"></a>

### ShelfDeleted

- **Поля:** полка — `shelfId` (строка), наименование — `name` (строка), reason — `reason` (строка).
- **Публикуют:** [DeleteShelf](#deleteshelf), [ClearShelf](#clearshelf).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="boxdeleted"></a>

### BoxDeleted

- **Поля:** box — `boxId` (строка), надпись — `label` (строка).
- **Публикуют:** [DeleteBox](#deletebox).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="tagerased"></a>

### TagErased

- **Поля:** метка — `tagId` (строка), название — `title` (строка).
- **Публикуют:** [EraseTag](#erasetag), [EraseTagWithNotes](#erasetagwithnotes).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="уведомления"></a>

## 29. Уведомления

Кому и о чём сообщить, когда произошло событие. Уведомление записывается вместе с изменениями команды (та же транзакция); значения — по состоянию после команды. Участник получает свои уведомления запросом `GET /notifications?after=<курсор>`.

| Событие | Когда | Кому | Текст | Куда ведёт | Ключ |
| --- | --- | --- | --- | --- | --- |
| [TaskAdded](#taskadded) | всегда | `заявка` | «Подзадача: {вывод}» | — | «task:{task}» |
| [TaskAdded](#taskadded) | полных минут от now до `срок` < 1440 | `заявка` | «Срочно, до {срок}: {вывод}» | — | «urgent:{task}» |

**Снятие уведомлений** (получатель увидит, что уведомление снято):
- [TaskTaken](#tasktaken) — снимает уведомления с ключом «task:{task}».

[↑ к содержанию](#содержание)

<a id="ошибки"></a>

## 30. Ошибки

| Ошибка | В коде | Описание | Где |
| --- | --- | --- | --- |
| <a id="casenotopen"></a>CaseNotOpen | `CaseNotOpen` | *пример:* [Предыдущая заявка открыта — отказ](scenarios.md#sc-close-previous-open) | [Finish](#finish), [Close](#close), [PlanTasks](#plantasks), [RepeatTasks](#repeattasks), [ReleaseCase](#releasecase), [AttachUnit](#attachunit), [RenamePeriod](#renameperiod) |
| <a id="reviewexists"></a>ReviewExists | `ReviewExists` | *пример:* [Вторую проверку той же заявки не начать](scenarios.md#sc-l66-start-review-twice) |  |
| <a id="recordclosed"></a>RecordClosed | `RecordClosed` | *пример:* [(проверка инструмента) гарантии в шагах — как перед шагом; отказ с unchanged — шаг 3](scenarios.md#sc-l113-flow-guarantees.3) | [FinishReview](#finishreview), [Rescore](#rescore), [Annotate](#annotate), [Finish](#finish), [Cancel](#cancel), [AddTask](#addtask), [AddTaskTaken](#addtasktaken), [Remark](#remark), [Close](#close), [Plan](#plan), [Fork](#fork), [StartReview](#startreview), [RequestExtension](#requestextension), [SetKind](#setkind), [SetChannels](#setchannels), [Escalate](#escalate), [Split](#split), [SetDeadline](#setdeadline), [UpdateExtra](#updateextra), [Retitle](#retitle), [TakeCase](#takecase), [GiveCase](#givecase), [Allocate](#allocate), [Remind](#remind), [RemindLater](#remindlater), [ShiftDeadline](#shiftdeadline), [CloseTicket](#closeticket) |
| <a id="duplicatecase"></a>DuplicateCase | `DuplicateCase` | *пример:* [Такая заявка подразделения уже есть — отказ (длинное имя индекса)](scenarios.md#sc-l34-duplicate) |  |
| <a id="notyourcase"></a>NotYourCase | `NotYourCase` | Запись в конечном статусе больше не меняется (общая ошибка конечного статуса lab). | [ReleaseCase](#releasecase) |
| <a id="kindleveldown"></a>KindLevelDown | `KindLevelDown` | *пример:* [Ниже по уровню — нельзя](scenarios.md#sc-l50-kind-down) | [SetKind](#setkind) |
| <a id="tooearlytoarchive"></a>TooEarlyToArchive | `TooEarlyToArchive` | *пример:* [Раньше 30 дней после закрытия — в архив нельзя](scenarios.md#sc-l47-too-early) | [Archive](#archive) |
| <a id="casenotclosed"></a>CaseNotClosed | `CaseNotClosed` | *пример:* [Открытую заявку в архив не перенести](scenarios.md#sc-l47-archive-open) | [Archive](#archive) |
| <a id="linkexists"></a>LinkExists | `LinkExists` |  |  |
| <a id="extrainvalid"></a>ExtraInvalid | `ExtraInvalid` | Настраиваемые поля не соответствуют профилю своей версии. | [UpdateExtra](#updateextra) |
| <a id="fieldsmissing"></a>FieldsMissing | `FieldsMissing` | *пример:* [Внешнее правило по всей заявке не выполнено — отказ](scenarios.md#sc-l55-fields-missing) | [SetChannels](#setchannels) |
| <a id="extensiontoolate"></a>ExtensionTooLate | `ExtensionTooLate` | *пример:* [В последний рабочий день продлить нельзя](scenarios.md#sc-l61-extension-late) | [RequestExtension](#requestextension) |
| <a id="unitnotactive"></a>UnitNotActive | `UnitNotActive` |  | [AttachUnit](#attachunit) |
| <a id="labelnametoolong"></a>LabelNameTooLong | `LabelNameTooLong` | *пример:* [Название — не длиннее 20 символов](scenarios.md#sc-label-create-long) | [CreateLabel](#createlabel) |
| <a id="labelcolorinvalid"></a>LabelColorInvalid | `LabelColorInvalid` | *пример:* [Цвет — из списка](scenarios.md#sc-label-create-color) | [CreateLabel](#createlabel), [Recolor](#recolor) |
| <a id="notenough"></a>NotEnough | `NotEnough` | *пример:* [Один склад в обеих ролях — второй вызов видит изменения первого и отказывает](scenarios.md#sc-sim-factory-same-pool) | [Take](#take) |
| <a id="nothingfree"></a>NothingFree | `NothingFree` | *пример:* [Вызванная отказала — сделки нет, склады не тронуты](scenarios.md#sc-sim-factory-invoke-refused) | [Take](#take) |
| <a id="notallocated"></a>NotAllocated | `NotAllocated` | *пример:* [Нераспределённой заявке не напоминают](scenarios.md#sc-hours-remind-new) | [Remind](#remind), [RemindLater](#remindlater), [CloseTicket](#closeticket) |
| <a id="tooearlytoremind"></a>TooEarlyToRemind | `TooEarlyToRemind` | *пример:* [Рано напоминать — выходные не в счёт (пятница 2 + понедельник 1)](scenarios.md#sc-hours-remind-early) | [Remind](#remind) |
| <a id="alreadyallocated"></a>AlreadyAllocated | `AlreadyAllocated` | *пример:* [Распределённую заявку не распределить снова](scenarios.md#sc-hours-allocate-twice) | [Allocate](#allocate) |
| <a id="quiethours"></a>QuietHours | `QuietHours` | *пример:* [В 22:00 откладывать уже нельзя](scenarios.md#sc-hours-remind-later-quiet) | [RemindLater](#remindlater) |
| <a id="delayinvalid"></a>DelayInvalid | `DelayInvalid` | *пример:* [Отложить на ноль минут нельзя](scenarios.md#sc-hours-remind-later-zero) | [RemindLater](#remindlater) |
| <a id="lotisshipped"></a>LotIsShipped | `LotIsShipped` | *пример:* [Отгруженную партию не меняют](scenarios.md#sc-lot-shipped) | [SetMoisture](#setmoisture), [Ship](#ship) |
| <a id="toolight"></a>TooLight | `TooLight` | *пример:* [Норма вагона меньше 1,00 т — отказ (ограничение ввода в сотых)](scenarios.md#sc-lot-create-too-light) | [CreateLot](#createlot), [Ship](#ship) |
| <a id="meterissealed"></a>MeterIsSealed | `MeterIsSealed` | *пример:* [Опломбированный счётчик не снимают](scenarios.md#sc-meter-sealed) | [Read](#read), [Report](#report), [Seal](#seal) |
| <a id="toomuch"></a>TooMuch | `TooMuch` | *пример:* [Отрицательное показание при установке — отказ](scenarios.md#sc-meter-install-negative) | [InstallMeter](#installmeter), [Read](#read) |
| <a id="readingwentback"></a>ReadingWentBack | `ReadingWentBack` | *пример:* [Показание меньше прежнего — отказ](scenarios.md#sc-meter-report-back) | [Report](#report) |
| <a id="toomanymarks"></a>TooManyMarks | `TooManyMarks` | *пример:* [Отметок больше трёх — отказ](scenarios.md#sc-meter-report-many) | [Report](#report) |
| <a id="fromfuture"></a>FromFuture | `FromFuture` | *пример:* [Показание за завтра — отказ](scenarios.md#sc-meter-report-future) | [Report](#report), [ImportMeter](#importmeter) |
| <a id="paymentdone"></a>PaymentDone | `PaymentDone` | *пример:* [Завершённый платёж не меняется](scenarios.md#sc-payment-done) | [Try](#try), [Reject](#reject), [Settle](#settle) |
| <a id="attemptexists"></a>AttemptExists | `AttemptExists` | *пример:* [Вторая попытка при действующей — отказ](scenarios.md#sc-payment-try-twice) | [Try](#try) |
| <a id="noattempt"></a>NoAttempt | `NoAttempt` | *пример:* [Отказ банка без попытки](scenarios.md#sc-payment-reject-empty) | [Reject](#reject), [Settle](#settle) |
| <a id="amountnotpositive"></a>AmountNotPositive | `AmountNotPositive` | *пример:* [Попытка на ноль у открытого платежа — отказ](scenarios.md#sc-payment-try-zero) | [Try](#try), [QuoteFee](#quotefee), [InstallmentOf](#installmentof) |
| <a id="papersigned"></a>PaperSigned | `PaperSigned` | *пример:* [В подписанном файл не заменить](scenarios.md#sc-paper-replace-signed) | [ReplaceOriginal](#replaceoriginal), [SetPreview](#setpreview), [AddCopy](#addcopy), [SignPaper](#signpaper), [ErasePaper](#erasepaper) |
| <a id="papertitleempty"></a>PaperTitleEmpty | `PaperTitleEmpty` | *пример:* [Без названия не принять](scenarios.md#sc-paper-add-untitled) | [AddPaper](#addpaper) |
| <a id="drafttoolarge"></a>Черновик — не больше килобайта | `DraftTooLarge` | *пример:* [Черновик — не больше килобайта](scenarios.md#sc-paper-add-draft-large) | [AddPaper](#addpaper) |
| <a id="shelfnametaken"></a>ShelfNameTaken | `ShelfNameTaken` | *пример:* [Название занято другой полкой — отказ](scenarios.md#sc-shelf-put-taken) |  |
| <a id="shelfclosed"></a>ShelfClosed | `ShelfClosed` | *пример:* [Закрытую полку с коробками разом не удаляют](scenarios.md#sc-shelf-clear-closed) | [ClearShelf](#clearshelf), [CloseShelf](#closeshelf) |
| <a id="roomplacetaken"></a>RoomPlaceTaken | `RoomPlaceTaken` | *пример:* [Место в комнате занято — отказ](scenarios.md#sc-shelf-put-place-taken) |  |
| <a id="shelfinuse"></a>ShelfInUse | `ShelfInUse` | На полке стоят коробки, или она у них запасная либо соседняя. | [DeleteShelf](#deleteshelf), [ClearShelf](#clearshelf) |
| <a id="boxinuse"></a>BoxInUse | `BoxInUse` | В коробке стоит другая. | [DeleteBox](#deletebox) |
| <a id="shelfkept"></a>ShelfKept | `ShelfKept` | *пример:* [Без причины полка не удаляется](scenarios.md#sc-shelf-delete-without-reason) | [DeleteShelf](#deleteshelf) |
| <a id="tagtitletaken"></a>TagTitleTaken | `TagTitleTaken` | *пример:* [Название занято — отказ](scenarios.md#sc-tag-add-title-taken) |  |
| <a id="taginuse"></a>TagInUse | `TagInUse` | Метка стоит на заметке, или в неё входят другие метки. | [EraseTag](#erasetag), [EraseTagWithNotes](#erasetagwithnotes) |
| <a id="dictionaryperiodinvalid"></a>DictionaryPeriodInvalid | `DictionaryPeriodInvalid` | У значения справочника «действует по» раньше, чем «действует с». | [Добавить значение](#createcasetype), [Исправить значение](#updatecasetype), [Исправить значение](#updatedictcasekind), [Исправить значение](#updatedictchannel) |
| <a id="dictionarycodeinvalid"></a>DictionaryCodeInvalid | `DictionaryCodeInvalid` | Код значения справочника не подходит под формат. | [Добавить значение](#createcasetype) |
| <a id="filetypenotallowed"></a>Файлы такого вида не принимаются | `FileTypeNotAllowed` | *пример:* [Картинка вместо документа](scenarios.md#sc-paper-add-type) | [AddPaper](#addpaper), [ReplaceOriginal](#replaceoriginal), [SetPreview](#setpreview) |
| <a id="fileempty"></a>Файл пустой | `FileEmpty` | *пример:* [Новый документ с пустым файлом](scenarios.md#sc-paper-add-empty) | [AddPaper](#addpaper), [ReplaceOriginal](#replaceoriginal), [SetPreview](#setpreview) |
| <a id="filetoolarge"></a>Файл больше допустимого | `FileTooLarge` | *пример:* [Файл нового документа больше предела](scenarios.md#sc-paper-add-large) | [AddPaper](#addpaper), [ReplaceOriginal](#replaceoriginal), [SetPreview](#setpreview) |

<a id="перечисления"></a>

## 31. Перечисления

<a id="casetypestatus"></a>

### CaseTypeStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="unitstatus"></a>

### UnitStatus

- «Active» — `Active`

<a id="staffstatus"></a>

### StaffStatus

- «Active» — `Active`

<a id="boardstatus"></a>

### BoardStatus

- «Open» — `Open`

<a id="reviewstatus"></a>

### ReviewStatus

- «Open» — `Open`
- «Done» — `Done`

<a id="taskstatus"></a>

### TaskStatus

- «New» — `New`
- «Done» — `Done`
- «Cancelled» — `Cancelled`

<a id="casestatus"></a>

### CaseStatus

- «Open» — `Open`
- «Closed» — `Closed`

<a id="outchannel"></a>

### OutChannel

- «Электронная почта» — `Mail`
- «СМС» — `Sms`

<a id="casekind"></a>

### CaseKind

Виды заявок — системный справочник.

- «Жалоба» — `Complaint`
- «Запрос» — `Request`

<a id="inchannel"></a>

### InChannel

Канал поступления.

- «Почта» — `Mail`
- «Портал» — `Portal`

<a id="calendarstatus"></a>

### CalendarStatus

- «Active» — `Active`

<a id="linkstatus"></a>

### LinkStatus

- «Active» — `Active`

<a id="probestatus"></a>

### ProbeStatus

Сверка трёх исполнителей условий (симулятор check, Go в памяти, Postgres): одно условие

- «Active» — `Active`

<a id="labelstatus"></a>

### LabelStatus

Конструкции, которых нет в примере examples/vetclinic: проверки параметров

- «Active» — `Active`

<a id="poolstatus"></a>

### PoolStatus

Сверка симулятора и Go на вызовах и параметрах (0.12): - параметр, который читает эффект (Pool.Load: input.wagons), — данные команды, а не новое значение поля wagons; - фабрика с двумя вызовами (Deal.CreateDeal → a.Take, b.Take): args второго — по состоянию до команды, хотя первый вызов уже изменил «a»; - (0.12.2) фабрика с несколькими вызовами, args которых читают input (Go копировал input как агрегат), и обязательное значение (self.id) в необязательный параметр вызванной команды (Go — без указателя): Pool.Mark.

- «Open» — `Open`

<a id="extrastatus"></a>

### ExtraStatus

- «Active» — `Active`

<a id="dealstatus"></a>

### DealStatus

- «Open» — `Open`

<a id="ticketstatus"></a>

### TicketStatus

Рабочие часы по производственному календарю (addWorkHours, workHoursBetween) и замена по выражению (replace): срок обращения в рабочих часах, сигнал «сутки работы без движения», напоминание раз в 4 рабочих часа.

- «New» — `New`
- «Allocated» — `Allocated`
- «Closed» — `Closed`

<a id="lotstatus"></a>

### LotStatus

- «Open» — `Open`
- «Shipped» — `Shipped`

<a id="meterstatus"></a>

### MeterStatus

- «Active» — `Active`
- «Sealed» — `Sealed`

<a id="paymentstatus"></a>

### PaymentStatus

- «Open» — `Open`
- «Done» — `Done`

<a id="paymethod"></a>

### PayMethod

- «Card» — `Card`
- «Cash» — `Cash`

<a id="paperstatus"></a>

### PaperStatus

Файлы (File,

- «Draft» — `Draft`
- «Signed» — `Signed`

<a id="boxstatus"></a>

### BoxStatus

- «Placed» — `Placed`

<a id="shelfstatus"></a>

### ShelfStatus

- «Active» — `Active`
- «Closed» — `Closed`

<a id="notestatus"></a>

### NoteStatus

- «Active» — `Active`

<a id="tagstatus"></a>

### TagStatus

- «Active» — `Active`

<a id="dictcasekindstatus"></a>

### DictCaseKindStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="dictchannelstatus"></a>

### DictChannelStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="meterkind"></a>

### MeterKind

- «Basic» — `Basic`
- «Smart» — `Smart`

[↑ к содержанию](#содержание)

<!-- Сгенерировано из модели (tsp/), profile.yaml и подписок в go/impl/ командой specscript render / gen. Не редактировать. -->

# Процессы через события

Путь от команды через событие к следующей команде. Это связи, возможные по модели и профилю; была ли доставка на самом деле, здесь не показано.

<a id="process-caseopened"></a>

## CaseOpened

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Case.Open`](model.md#open)
  - роли: Clerk
  - переходы: [создание → Open](model.md#case-states "step-process-caseopened|Case.Open|fsm-Case-create-0"), Link: [создание → Active](model.md#link-states "step-process-caseopened|Case.Open|fsm-Link-create-0") (при условии)
  - пишет в таблицы: [`kno_case`, `case_unit_ids`, `link`](schema.md#t-kno_case "step-process-caseopened|kno_case,case_unit_ids,link|er-map")
- [`Case.OpenWithTasks`](model.md#openwithtasks)
  - роли: System
  - переходы: [создание → Open](model.md#case-states "step-process-caseopened|Case.OpenWithTasks|fsm-Case-create-1"), Task: [создание → New](model.md#task-states "step-process-caseopened|Case.OpenWithTasks|fsm-Task-create-9") (на каждый элемент списка)
  - пишет в таблицы: [`kno_case`, `case_unit_ids`, `task`](schema.md#t-kno_case "step-process-caseopened|kno_case,case_unit_ids,task|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.case` — сообщение `CaseOpened`. Получателей в других системах показывает `specscript routes`

<a id="process-taskadded"></a>

## TaskAdded

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Case.AddTask`](model.md#addtask)
  - роли: Clerk
  - переходы: Task: [создание → New](model.md#task-states "step-process-taskadded|Case.AddTask|fsm-Task-create-0")
  - пишет в таблицы: [`task`](schema.md#t-task "step-process-taskadded|task|er-map")
- [`Case.AddTaskTaken`](model.md#addtasktaken)
  - роли: Clerk
  - переходы: Task: [создание → New](model.md#task-states "step-process-taskadded|Case.AddTaskTaken|fsm-Task-create-1")
  - пишет в таблицы: [`task`](schema.md#t-task "step-process-taskadded|task|er-map")
- [`Case.Plan`](model.md#plan)
  - роли: Clerk
  - переходы: Task: [создание → New](model.md#task-states "step-process-taskadded|Case.Plan|fsm-Task-create-3"), Task: [создание → New](model.md#task-states "step-process-taskadded|Case.Plan|fsm-Task-create-4")
  - пишет в таблицы: [`task`](schema.md#t-task "step-process-taskadded|task|er-map")
- [`Case.Escalate`](model.md#escalate)
  - роли: Clerk
  - переходы: Task: [создание → New](model.md#task-states "step-process-taskadded|Case.Escalate|fsm-Task-create-6"), Task: [создание → New](model.md#task-states "step-process-taskadded|Case.Escalate|fsm-Task-create-7"), Link: [создание → Active](model.md#link-states "step-process-taskadded|Case.Escalate|fsm-Link-create-2")
  - пишет в таблицы: [`task`, `link`](schema.md#t-task "step-process-taskadded|task,link|er-map")
- [`Case.Split`](model.md#split)
  - роли: Clerk
  - переходы: Task: [создание → New](model.md#task-states "step-process-taskadded|Case.Split|fsm-Task-create-8"), Link: [создание → Active](model.md#link-states "step-process-taskadded|Case.Split|fsm-Link-create-3") (при условии)
  - пишет в таблицы: [`task`, `link`](schema.md#t-task "step-process-taskadded|task,link|er-map")
- [`Case.OpenWithTasks`](model.md#openwithtasks)
  - роли: System
  - переходы: [создание → Open](model.md#case-states "step-process-taskadded|Case.OpenWithTasks|fsm-Case-create-1"), Task: [создание → New](model.md#task-states "step-process-taskadded|Case.OpenWithTasks|fsm-Task-create-9") (на каждый элемент списка)
  - пишет в таблицы: [`kno_case`, `case_unit_ids`, `task`](schema.md#t-kno_case "step-process-taskadded|kno_case,case_unit_ids,task|er-map")
- [`Case.PlanTasks`](model.md#plantasks)
  - роли: Clerk
  - переходы: Task: [создание → New](model.md#task-states "step-process-taskadded|Case.PlanTasks|fsm-Task-create-10") (на каждый элемент списка)
  - пишет в таблицы: [`task`](schema.md#t-task "step-process-taskadded|task|er-map")
- [`Case.RepeatTasks`](model.md#repeattasks)
  - роли: Clerk
  - переходы: Task: [создание → New](model.md#task-states "step-process-taskadded|Case.RepeatTasks|fsm-Task-create-11") (на каждый элемент списка)
  - пишет в таблицы: [`task`](schema.md#t-task "step-process-taskadded|task|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.task` — сообщение `TaskAdded`. Получателей в других системах показывает `specscript routes`

<a id="process-taskcancelled"></a>

## TaskCancelled

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Task.Cancel`](model.md#cancel)
  - вызывается из [`Case.Close`](model.md#close)
  - роли: System
  - переходы: [New → Cancelled](model.md#task-states "step-process-taskcancelled|Task.Cancel|fsm-Task-edge-1")
  - пишет в таблицы: [`task`](schema.md#t-task "step-process-taskcancelled|task|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.task` — сообщение `TaskCancelled`. Получателей в других системах показывает `specscript routes`

<a id="process-tasktaken"></a>

## TaskTaken

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Case.AddTaskTaken`](model.md#addtasktaken)
  - роли: Clerk
  - переходы: Task: [создание → New](model.md#task-states "step-process-tasktaken|Case.AddTaskTaken|fsm-Task-create-1")
  - пишет в таблицы: [`task`](schema.md#t-task "step-process-tasktaken|task|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.task` — сообщение `TaskTaken`. Получателей в других системах показывает `specscript routes`

<a id="process-caseclosed"></a>

## CaseClosed

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Case.Close`](model.md#close)
  - роли: Clerk
  - вызывает в той же транзакции: [`Task.Cancel`](model.md#cancel)
  - переходы: [Open → Closed](model.md#case-states "step-process-caseclosed|Case.Close|fsm-Case-edge-0"), Task: [New → Cancelled](model.md#task-states "step-process-caseclosed|Task.Cancel|fsm-Task-edge-1") (на каждый элемент списка)
  - пишет в таблицы: [`kno_case`, `task`](schema.md#t-kno_case "step-process-caseclosed|kno_case,task|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.case` — сообщение `CaseClosed`. Получателей в других системах показывает `specscript routes`

<a id="process-unitcreated"></a>

## UnitCreated

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Unit.CreateUnit`](model.md#createunit)
  - роли: Clerk
  - вызывает в той же транзакции: [`Case.AttachUnit`](model.md#attachunit)
  - переходы: [создание → Active](model.md#unit-states "step-process-unitcreated|Unit.CreateUnit|fsm-Unit-create-0")
  - пишет в таблицы: [`unit`, `case_unit_ids`](schema.md#t-unit "step-process-unitcreated|unit,case_unit_ids|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.unit` — сообщение `UnitCreated`. Получателей в других системах показывает `specscript routes`

<a id="process-unitattached"></a>

## UnitAttached

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Case.AttachUnit`](model.md#attachunit)
  - вызывается из [`Unit.CreateUnit`](model.md#createunit)
  - роли: System
  - пишет в таблицы: [`case_unit_ids`](schema.md#t-case_unit_ids "step-process-unitattached|case_unit_ids|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.case` — сообщение `UnitAttached`. Получателей в других системах показывает `specscript routes`

<a id="process-lotshipped"></a>

## LotShipped

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Lot.Ship`](model.md#ship)
  - роли: Clerk
  - переходы: [Open → Shipped](model.md#lot-states "step-process-lotshipped|Lot.Ship|fsm-Lot-edge-0")
  - пишет в таблицы: [`lot`](schema.md#t-lot "step-process-lotshipped|lot|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.lot` — сообщение `LotShipped`. Получателей в других системах показывает `specscript routes`

<a id="process-meterread"></a>

## MeterRead

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Meter.Read`](model.md#read)
  - роли: Clerk
  - пишет в таблицы: [`meter`, `meter_marks`](schema.md#t-meter "step-process-meterread|meter,meter_marks|er-map")
- [`Meter.Report`](model.md#report)
  - вызывается сообщением темы `gateway.readings`
  - роли: System
  - пишет в таблицы: [`meter`](schema.md#t-meter "step-process-meterread|meter|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.meter` — сообщение `MeterRead`. Получателей в других системах показывает `specscript routes`

<a id="process-paymenttried"></a>

## PaymentTried

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Payment.Try`](model.md#try)
  - роли: Clerk
  - пишет в таблицы: [`payment`](schema.md#t-payment "step-process-paymenttried|payment|er-map")
- [`Payment.Reject`](model.md#reject)
  - роли: Clerk
  - пишет в таблицы: [`payment_history`, `payment`](schema.md#t-payment_history "step-process-paymenttried|payment_history,payment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.payment` — сообщение `PaymentTried`. Получателей в других системах показывает `specscript routes`

<a id="process-shelfdeleted"></a>

## ShelfDeleted

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Shelf.DeleteShelf`](model.md#deleteshelf)
  - роли: Clerk
  - переходы: запись удаляется
  - пишет в таблицы: [`shelf`](schema.md#t-shelf "step-process-shelfdeleted|shelf|er-map")
- [`Shelf.ClearShelf`](model.md#clearshelf)
  - роли: Clerk
  - вызывает в той же транзакции: [`Box.DeleteBox`](model.md#deletebox)
  - переходы: запись удаляется, Box: запись удаляется (на каждый элемент списка)
  - пишет в таблицы: [`shelf`, `box`](schema.md#t-shelf "step-process-shelfdeleted|shelf,box|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.shelf` — сообщение `ShelfDeleted`. Получателей в других системах показывает `specscript routes`

<a id="process-boxdeleted"></a>

## BoxDeleted

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Box.DeleteBox`](model.md#deletebox)
  - вызывается из [`Shelf.ClearShelf`](model.md#clearshelf)
  - роли: Clerk, System
  - переходы: запись удаляется
  - пишет в таблицы: [`box`](schema.md#t-box "step-process-boxdeleted|box|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.box` — сообщение `BoxDeleted`. Получателей в других системах показывает `specscript routes`

<a id="process-tagerased"></a>

## TagErased

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [`Tag.EraseTag`](model.md#erasetag)
  - роли: Clerk
  - переходы: запись удаляется
  - пишет в таблицы: [`tag`](schema.md#t-tag "step-process-tagerased|tag|er-map")
- [`Tag.EraseTagWithNotes`](model.md#erasetagwithnotes)
  - роли: Clerk
  - вызывает в той же транзакции: [`Note.EraseNote`](model.md#erasenote)
  - переходы: запись удаляется, Note: запись удаляется (на каждый элемент списка)
  - пишет в таблицы: [`tag`, `note`](schema.md#t-tag "step-process-tagerased|tag,note|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `lab.tag` — сообщение `TagErased`. Получателей в других системах показывает `specscript routes`

<a id="process-incoming"></a>

## Сообщения других систем

- **Тема Kafka** `gateway.readings` — сообщение `ReadingArrived`, группа `lab`, отказы — в `gateway.readings.lab-errors`
  - выполняет [`Meter.Report`](model.md#report)
    - пишет в таблицы: [`meter`](schema.md#t-meter "step-process-incoming|meter|er-map")
    - события: [MeterRead](#process-meterread)
- **Тема Kafka** `registry.meter` — сообщение `MeterRegistered`, группа `lab`
  - выполняет [`Meter.ImportMeter`](model.md#importmeter)
    - переходы: [создание → Active](model.md#meter-states "step-process-incoming|Meter.ImportMeter|fsm-Meter-create-1")
    - пишет в таблицы: [`meter`, `meter_marks`](schema.md#t-meter "step-process-incoming|meter,meter_marks|er-map")
    - событий не записывает — путь здесь кончается

<!-- Сгенерировано из модели (tsp/) и profile.yaml командой specscript render / gen. Не редактировать. -->

# Реляционная схема (PostgreSQL)

В описании каждой таблицы модели есть ссылки на её агрегаты. Один агрегат может занимать несколько таблиц, а несколько агрегатов могут делить одну строку. SQL хранится в `go/pg/zz_schema.sql`. Все таблицы находятся в схеме БД `lab` (подключение через `pg.Open`). Изменения схемы — в миграциях `migrations/` (`specscript evolve`). Описание полей и правил — в [модели](model.md).

<a id="содержание"></a>

## Содержание

- [1. dict_case_type](#t-dict_case_type) — CaseType — `CaseType`
- [2. unit](#t-unit) — Unit — `Unit`
- [3. staff](#t-staff) — Staff — `Staff`
- [4. board](#t-board) — Board — `Board`
- [5. board_member](#t-board_member) — Board: члены — списки «expertIds», «headIds»
- [6. board_role](#t-board_role) — Board: роли членов
- [7. kno_case](#t-kno_case--review) — Review — `Review`
- [8. task](#t-task) — Task — `Task`
- [9. kno_case](#t-kno_case) — Заявка — `Case`
- [10. case_unit_ids](#t-case_unit_ids) — Заявка: список «unitIds» — `Case.unitIds`
- [11. work_calendar](#t-work_calendar) — WorkCalendar — `WorkCalendar`
- [12. link](#t-link) — Link — `Link`
- [13. region](#t-region) — Region — `Region`
- [14. period](#t-period) — Period — `Period`
- [15. probe](#t-probe) — Probe — `Probe`
- [16. label](#t-label) — Label — `Label`
- [17. pool](#t-pool) — Pool — `Pool`
- [18. deal_extra](#t-deal_extra) — DealExtra — `DealExtra`
- [19. deal](#t-deal) — Deal — `Deal`
- [20. ticket](#t-ticket) — Обращение — `Ticket`
- [21. lot](#t-lot) — Lot — `Lot`
- [22. meter](#t-meter) — Meter — `Meter`
- [23. meter_marks](#t-meter_marks) — Meter: список «отметки» — `Meter.marks`
- [24. payment](#t-payment) — Payment — `Payment`
- [25. payment_history](#t-payment_history) — Payment: список «прежние попытки» — `Payment.history`
- [26. paper](#t-paper) — Документ — `Paper`
- [27. paper_copies](#t-paper_copies) — Документ: список «copies» — `Paper.copies`
- [28. box](#t-box) — Box — `Box`
- [29. box_near_ids](#t-box_near_ids) — Box: список «соседние полки» — `Box.nearIds`
- [30. box_items](#t-box_items) — Box: список «вложения» — `Box.items`
- [31. shelf](#t-shelf) — Shelf — `Shelf`
- [32. note](#t-note) — Note — `Note`
- [33. note_also_ids](#t-note_also_ids) — Note: список «ещё метки» — `Note.alsoIds`
- [34. tag](#t-tag) — Tag — `Tag`
- [35. tag_look](#t-tag_look) — Tag: часть (поля `color`, `hint`)
- [36. tag_words](#t-tag_words) — Tag: список «слова» — `Tag.words`
- [37. dict_case_kind](#t-dict_case_kind) — DictCaseKind — `DictCaseKind`
- [38. dict_channel](#t-dict_channel) — Канал связи — `DictChannel`
- [39. outbox](#t-outbox) — служебная: события до отправки
- [journal](#t-journal) — служебная: журнал действий
- [40. notifications](#t-notifications) — служебная: уведомления участникам

**Связи:**

```mermaid
erDiagram
  %% specscript:er
  board ||--o{ board_member : "члены"
  staff ||--o{ board_member : "staff_id"
  board_member ||--o{ board_role : "роли"
  kno_case ||--o{ task : "case_id"
  dict_case_type |o--o{ task : "case_type_code"
  task |o--o{ task : "parent_task_id"
  kno_case |o--o{ task : "review_id"
  unit |o--o{ kno_case : "unit_id"
  kno_case |o--o{ kno_case : "previous_id"
  board |o--o{ kno_case : "board_id"
  staff |o--o{ kno_case : "owner_id"
  task |o--o{ kno_case : "last_task_id"
  dict_case_kind ||--o{ kno_case : "kind"
  dict_channel ||--o{ kno_case : "in_channel"
  staff |o--o{ kno_case : "review_reviewer_id"
  kno_case ||--o{ case_unit_ids : "unitIds"
  unit ||--o{ case_unit_ids : "value"
  kno_case ||--o{ link : "child_case_id"
  kno_case ||--o{ link : "parent_case_id"
  region |o--o{ period : "region_id"
  period |o--o{ period : "previous_id"
  dict_case_kind ||--o{ probe : "kind"
  staff |o--o{ probe : "owner_id"
  kno_case |o--o{ probe : "case_id"
  probe |o--o{ probe : "parent_id"
  dict_case_kind ||--o{ pool : "kind"
  deal ||--o{ deal_extra : "deal_id"
  pool ||--o{ deal : "a_id"
  pool ||--o{ deal : "b_id"
  meter ||--o{ meter_marks : "отметки"
  payment ||--o{ payment_history : "прежние попытки"
  paper ||--o{ paper_copies : "copies"
  shelf ||--o{ box : "shelf_id"
  shelf |o--o{ box : "spare_id"
  box |o--o{ box : "outer_id"
  box ||--o{ box_near_ids : "соседние полки"
  shelf ||--o{ box_near_ids : "value"
  box ||--o{ box_items : "вложения"
  tag ||--o{ note : "tag_id"
  note ||--o{ note_also_ids : "ещё метки"
  tag ||--o{ note_also_ids : "value"
  tag |o--o{ tag : "parent_id"
  tag_look ||--o| tag : "look_id"
  tag ||--o{ tag_words : "слова"
  dict_case_type {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    text region
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  unit {
    bigint id PK
    text status
    text name
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  staff {
    bigint id PK
    text employee_id UK
    text status
    text name
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  board {
    uuid id PK
    text status
    text name
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  board_member {
    bigint id PK
    uuid board_id FK
    bigint staff_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  board_role {
    bigint board_member_id PK, FK
    text role_code PK
    timestamptz created_at
    timestamptz updated_at
  }
  task {
    bigint id PK
    text status
    bigint case_id FK
    text case_type_code FK
    timestamptz due_on
    bigint parent_task_id FK
    bigint review_id FK
    jsonb attrs
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  kno_case {
    bigint id PK
    uuid external_uuid UK
    text status
    text title
    text number UK
    bigint unit_id FK
    bigint previous_id FK
    uuid board_id FK
    timestamptz archived_at
    jsonb extra
    bigint owner_id FK
    bigint last_task_id FK
    text kind FK
    text in_channel FK
    text[] tags
    text[] out_channels
    bigint row_version
    bigint review_id UK
    text review_status
    integer review_score
    date review_started_on
    text review_note
    bigint review_reviewer_id FK
    bigint review_version
    timestamptz created_at
    timestamptz updated_at
  }
  case_unit_ids {
    bigint case_id PK, FK
    integer pos PK
    bigint value FK
    timestamptz created_at
    timestamptz updated_at
  }
  work_calendar {
    text year PK
    text status
    date[] holidays
    date[] workdays
    integer[] short_hours
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  link {
    bigint id PK
    text status
    bigint child_case_id FK
    bigint parent_case_id FK
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  region {
    text code PK
    text status
    text name
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  period {
    bigint year PK
    text status
    text note
    text region_id FK
    bigint previous_id FK
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  probe {
    bigint id PK
    text status
    text code
    text note
    integer n
    integer m
    date day
    timestamptz at
    boolean flag
    text kind FK
    jsonb extra
    bigint owner_id FK
    bigint case_id FK
    bigint parent_id FK
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  label {
    bigint id PK
    text status
    text name
    text color
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  pool {
    bigint id PK
    text status
    text name
    integer free
    integer wagons
    text note
    text last_deal_id
    text kind FK
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  deal_extra {
    bigint id PK
    text status
    bigint deal_id FK
    bigint amount
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  deal {
    bigint id PK
    text status
    bigint a_id FK
    bigint b_id FK
    integer qty
    integer level
    date day
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  ticket {
    bigint id PK
    text status
    text name
    text short_name
    timestamptz deadline_at
    timestamptz allocated_at
    timestamptz reminded_at
    integer hours_spent
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  lot {
    bigint id PK
    text status
    integer wagons
    bigint norm
    bigint tons
    integer moisture
    bigint price
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  meter {
    bigint id PK
    text status
    bigint serial
    bigint reading
    bigint tariff
    bigint step
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  meter_marks {
    bigint meter_id PK, FK
    integer pos PK
    bigint value
    timestamptz created_at
    timestamptz updated_at
  }
  payment {
    bigint id PK
    text status
    text attempt_attempt_id
    bigint attempt_amount
    text attempt_method
    date attempt_day
    boolean attempt_final
    integer attempt_retries
    integer attempt_fee_rate
    bigint attempt_fee_amount
    integer attempt_reply_code
    timestamptz attempt_reply_at
    text attempt_reply_note
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  payment_history {
    bigint payment_id PK, FK
    integer pos PK
    text attempt_id
    integer fee_rate
    bigint fee_amount
    integer reply_code
    timestamptz reply_at
    text reply_note
    timestamptz created_at
    timestamptz updated_at
  }
  paper {
    bigint id PK
    text status
    text title
    text author_id
    text original_file_id
    text original_file_name
    text original_content_type
    bigint original_size
    text preview_file_id
    text preview_file_name
    text preview_content_type
    bigint preview_size
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
    bigint record_generation
  }
  paper_copies {
    bigint paper_id PK, FK
    integer pos PK
    text file_id
    text file_name
    text content_type
    bigint size
    timestamptz made_at
    timestamptz created_at
    timestamptz updated_at
  }
  box {
    bigint id PK
    text status
    text label
    bigint shelf_id FK
    bigint spare_id FK
    bigint outer_id FK
    bigint row_version
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
  box_near_ids {
    bigint box_id PK, FK
    integer pos PK
    bigint value FK
    timestamptz created_at
    timestamptz updated_at
  }
  box_items {
    bigint box_id PK, FK
    integer pos PK
    text title
    text copy_shelf_id
    timestamptz created_at
    timestamptz updated_at
  }
  shelf {
    bigint id PK
    text status
    text name
    text room
    text place
    bigint row_version
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
  note {
    bigint id PK
    text status
    text text
    text tag_id FK
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
    bigint record_generation
  }
  note_also_ids {
    bigint note_id PK, FK
    integer pos PK
    text value FK
    timestamptz created_at
    timestamptz updated_at
  }
  tag {
    text id PK
    text status
    text title UK
    text parent_id FK
    bigint look_id FK, UK
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
    bigint record_generation
  }
  tag_look {
    bigint id PK
    text color
    text hint
    timestamptz created_at
    timestamptz updated_at
  }
  tag_words {
    text tag_id PK, FK
    integer pos PK
    text value
    timestamptz created_at
    timestamptz updated_at
  }
  dict_case_kind {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    boolean is_external
    smallint level
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  dict_channel {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    bigint row_version
    timestamptz created_at
    timestamptz updated_at
  }
  journal {
    bigserial id PK
    timestamptz at
    text actor_id
    text actor_role
    text command
    text aggregate
    text aggregate_id
    text outcome
    jsonb changes
    jsonb events
    jsonb created
    text request_key
    text request_print
    jsonb refs
  }
  outbox {
    bigserial id PK
    text name
    text aggregate
    text aggregate_id
    jsonb data
    timestamptz created_at
  }
  notification {
    bigserial id PK
    bigserial seq
    text recipient
    text event
    text text
    text link
    text key
    boolean withdrawn
    timestamptz created_at
  }
```

<a id="t-dict_case_type"></a>

## 1. `dict_case_type` — CaseType — `CaseType`

Агрегат — [CaseType](model.md#casetype)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `region` | text | да | регион `region` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-unit"></a>

## 2. `unit` — Unit — `Unit`

Агрегат — [Unit](model.md#unit)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `unit_status_check` |
| `name` | text | нет | name `name` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-staff"></a>

## 3. `staff` — Staff — `Staff`

Агрегат — [Staff](model.md#staff)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | — | **первичный ключ** (суррогатный, выдаёт база) |
| `employee_id` | text | нет | id `id` |  |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `staff_status_check` |
| `name` | text | нет | name `name` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-board"></a>

## 4. `board` — Board — `Board`

Агрегат — [Board](model.md#board)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | uuid | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Open» `Open` — `board_status_check` |
| `name` | text | нет | name `name` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-board_member"></a>

## 5. `board_member` — Board: члены — списки «expertIds», «headIds»

Агрегат — [Board](model.md#board)

Строка — член агрегата ([board](#t-board)): пара «агрегат + `staff_id`» не повторяется. Член без ролей удаляется.

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | — | **первичный ключ** |
| `board_id` | uuid | нет | — | ссылка → [board](#t-board), удаление каскадом |
| `staff_id` | bigint | нет | элемент списков | ссылка → [staff](#t-staff) — `board_member_staff_id_fkey` |

<a id="t-board_role"></a>

## 6. `board_role` — Board: роли членов

Агрегат — [Board](model.md#board)

Строка — роль члена ([board_member](#t-board_member)); роль у члена — один раз. Список модели — члены с этой ролью: `Expert` — «expertIds», `Head` — «headIds».

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `board_member_id` | bigint | нет | — | **первичный ключ**, ссылка → [board_member](#t-board_member), удаление каскадом |
| `role_code` | text | нет | какой список | **первичный ключ** |

<a id="t-kno_case--review"></a>

## 7. `kno_case` — Review — `Review`

Гость (`hostedIn`): «Review» ([в модели](model.md#review)) — колонки в строке [kno_case](#t-kno_case) агрегата «Заявка», ключ строки — ключ хозяина.

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `review_id` | bigint | да | id `id` | **уникально** |
| `review_status` | text | да | status `status` | одно из: «Open» `Open`, «Done» `Done` — `kno_case_review_status_check` |
| `review_score` | integer | да | оценка `score` |  |
| `review_started_on` | date | да | начата `startedOn` |  |
| `review_note` | text | да | вывод `note` |  |
| `review_reviewer_id` | bigint | да | reviewerId `reviewerId` | ссылка → [staff](#t-staff) — `kno_case_review_reviewer_id_fkey` |
| `review_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `idx_kno_case_review_reviewer_id` — поиск по `review_reviewer_id`
- `uidx_kno_case_review_id` — **уникально** `review_id`; нарушение — ошибка «»
- `kno_case_review_score_present` — проверка: `CHECK (review_status IS NULL OR review_score IS NOT NULL)`
- `kno_case_review_started_on_present` — проверка: `CHECK (review_status IS NULL OR review_started_on IS NOT NULL)`
- `kno_case_review_id_seq` — последовательность номеров: `CREATE SEQUENCE IF NOT EXISTS kno_case_review_id_seq OWNED BY kno_case.review_id`

[↑ к содержанию](#содержание)

<a id="t-task"></a>

## 8. `task` — Task — `Task`

Агрегат — [Task](model.md#task)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «New» `New`, «Done» `Done`, «Cancelled» `Cancelled` — `task_status_check` |
| `case_id` | bigint | нет | caseId `caseId` | ссылка → [kno_case](#t-kno_case) — `task_case_id_fkey` |
| `case_type_code` | text | да | caseTypeCode `caseTypeCode` | ссылка → [dict_case_type](#t-dict_case_type) — `task_case_type_code_fkey` |
| `due_on` | timestamptz | нет | срок `dueOn` |  |
| `parent_task_id` | bigint | да | parentTaskId `parentTaskId` | ссылка → [task](#t-task) — `task_parent_task_id_fkey` |
| `review_id` | bigint | да | reviewId `reviewId` | ссылка → [kno_case](#t-kno_case) — `task_review_id_fkey` |
| `attrs` | jsonb | нет | undefined `` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `idx_task_case_id` — поиск по `case_id`
- `idx_task_case_type_code` — поиск по `case_type_code`
- `idx_task_parent_task_id` — поиск по `parent_task_id`
- `idx_task_review_id` — поиск по `review_id`

[↑ к содержанию](#содержание)

<a id="t-kno_case"></a>

## 9. `kno_case` — Заявка — `Case`

Агрегаты — [Заявка · `Case`](model.md#case) · [Review](model.md#review) ([поля с префиксом `review_`](#t-kno_case--review))

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | — | **первичный ключ** (суррогатный, выдаёт база) |
| `external_uuid` | uuid | нет | id `id` |  |
| `status` | text | нет | status `status` | одно из: «Open» `Open`, «Closed» `Closed` — `kno_case_status_check` |
| `title` | text | нет | название `title` |  |
| `number` | text | нет | номер `number` | **уникально** (иначе CaseNotOpen) |
| `unit_id` | bigint | да | unitId `unitId` | ссылка → [unit](#t-unit) — `kno_case_unit_id_fkey` |
| `previous_id` | bigint | да | previousId `previousId` | ссылка → [kno_case](#t-kno_case) — `kno_case_previous_id_fkey` |
| `board_id` | uuid | да | boardId `boardId` | ссылка → [board](#t-board) — `kno_case_board_id_fkey` |
| `archived_at` | timestamptz | да | в архиве `archivedAt` |  |
| `extra` | jsonb | нет | настраиваемые поля `extra` |  |
| `owner_id` | bigint | да | ownerId `ownerId` | ссылка → [staff](#t-staff) — `kno_case_owner_id_fkey` |
| `last_task_id` | bigint | да | lastTaskId `lastTaskId` | ссылка → [task](#t-task) — `kno_case_last_task_id_fkey` |
| `kind` | text | нет | kind `kind` | одно из: «Жалоба» `Complaint`, «Запрос» `Request` — `kno_case_kind_check`; ссылка → [dict_case_kind](#t-dict_case_kind) — `kno_case_kind_fkey` |
| `in_channel` | text | нет | inChannel `inChannel` | одно из: «Почта» `Mail`, «Портал» `Portal` — `kno_case_in_channel_check`; ссылка → [dict_channel](#t-dict_channel) — `kno_case_in_channel_fkey` |
| `tags` | text[] | нет | tags `tags` |  |
| `out_channels` | text[] | нет | каналы ответа `outChannels` | одно из: «Электронная почта» `Mail`, «СМС» `Sms` — `kno_case_out_channels_check` |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `idx_kno_case_unit_id` — поиск по `unit_id`
- `idx_kno_case_previous_id` — поиск по `previous_id`
- `idx_kno_case_board_id` — поиск по `board_id`
- `idx_kno_case_owner_id` — поиск по `owner_id`
- `idx_kno_case_last_task_id` — поиск по `last_task_id`
- `idx_kno_case_kind` — поиск по `kind`
- `idx_kno_case_in_channel` — поиск по `in_channel`
- `idx_kno_case_deadline_at` — поиск по `(extra->>'deadline_at')`
- `uidx_kno_case_number` — **уникально** `number`; нарушение — ошибка «CaseNotOpen»
- `unique_partial_index_of_the_table_kno_case_on_title_in_3273b405` — **уникально** (нарушение — ошибка «DuplicateCase»): `(title, in_channel, kind, unit_id) WHERE unit_id IS NOT NULL`
- `kno_case_number_seq` — последовательность номеров: `CREATE SEQUENCE kno_case_number_seq OWNED BY kno_case.number`

[↑ к содержанию](#содержание)

<a id="t-case_unit_ids"></a>

## 10. `case_unit_ids` — Заявка: список «unitIds» — `Case.unitIds`

Агрегат — [Заявка · `Case`](model.md#case)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([kno_case](#t-kno_case)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | bigint | нет | unitIds (значение) | ссылка → [unit](#t-unit) — `case_unit_ids_value_fkey` |
| `case_id` | bigint | нет | — | ссылка → [kno_case](#t-kno_case), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

**Индексы:**
- `idx_case_unit_ids_value` — поиск по `value`

[↑ к содержанию](#содержание)

<a id="t-work_calendar"></a>

## 11. `work_calendar` — WorkCalendar — `WorkCalendar`

Агрегат — [WorkCalendar](model.md#workcalendar)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `year` | text | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `work_calendar_status_check` |
| `holidays` | date[] | нет | holidays `holidays` |  |
| `workdays` | date[] | нет | workdays `workdays` |  |
| `short_hours` | integer[] | нет | часы сокращённых дней `shortHours` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-link"></a>

## 12. `link` — Link — `Link`

Агрегат — [Link](model.md#link)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `link_status_check` |
| `child_case_id` | bigint | нет | childCaseId `childCaseId` | ссылка → [kno_case](#t-kno_case) — `link_child_case_id_fkey` |
| `parent_case_id` | bigint | нет | parentCaseId `parentCaseId` | ссылка → [kno_case](#t-kno_case) — `link_parent_case_id_fkey` |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `idx_link_parent_case_id` — поиск по `parent_case_id`
- `uidx_link_child_case_id_parent_case_id` — **уникально** (нарушение — ошибка «LinkExists»): `(child_case_id, parent_case_id)`
- `link_not_self_check` — проверка: `CHECK (child_case_id <> parent_case_id)`

[↑ к содержанию](#содержание)

<a id="t-region"></a>

## 13. `region` — Region — `Region`

Агрегат — [Region](model.md#region)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `region_status_check` |
| `name` | text | нет | name `name` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-period"></a>

## 14. `period` — Period — `Period`

Агрегат — [Period](model.md#period)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `year` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `period_status_check` |
| `note` | text | нет | note `note` |  |
| `region_id` | text | да | regionId `regionId` | ссылка → [region](#t-region) — `period_region_id_fkey` |
| `previous_id` | bigint | да | previousId `previousId` | ссылка → [period](#t-period) — `period_previous_id_fkey` |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `idx_period_region_id` — поиск по `region_id`
- `idx_period_previous_id` — поиск по `previous_id`

[↑ к содержанию](#содержание)

<a id="t-probe"></a>

## 15. `probe` — Probe — `Probe`

Агрегат — [Probe](model.md#probe)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `probe_status_check` |
| `code` | text | нет | code `code` |  |
| `note` | text | да | note `note` |  |
| `n` | integer | нет | n `n` |  |
| `m` | integer | да | m `m` |  |
| `day` | date | нет | day `day` |  |
| `at` | timestamptz | да | at `at` |  |
| `flag` | boolean | нет | flag `flag` |  |
| `kind` | text | нет | kind `kind` | одно из: «Жалоба» `Complaint`, «Запрос» `Request` — `probe_kind_check`; ссылка → [dict_case_kind](#t-dict_case_kind) — `probe_kind_fkey` |
| `extra` | jsonb | нет | extra `extra` |  |
| `owner_id` | bigint | да | ownerId `ownerId` | ссылка → [staff](#t-staff) — `probe_owner_id_fkey` |
| `case_id` | bigint | да | caseId `caseId` | ссылка → [kno_case](#t-kno_case) — `probe_case_id_fkey` |
| `parent_id` | bigint | да | parentId `parentId` | ссылка → [probe](#t-probe) — `probe_parent_id_fkey` |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `idx_probe_kind` — поиск по `kind`
- `idx_probe_owner_id` — поиск по `owner_id`
- `idx_probe_case_id` — поиск по `case_id`
- `idx_probe_parent_id` — поиск по `parent_id`

[↑ к содержанию](#содержание)

<a id="t-label"></a>

## 16. `label` — Label — `Label`

Агрегат — [Label](model.md#label)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `label_status_check` |
| `name` | text | нет | name `name` |  |
| `color` | text | нет | color `color` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-pool"></a>

## 17. `pool` — Pool — `Pool`

Агрегат — [Pool](model.md#pool)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Open» `Open` — `pool_status_check` |
| `name` | text | нет | name `name` |  |
| `free` | integer | нет | free `free` |  |
| `wagons` | integer | нет | wagons `wagons` |  |
| `note` | text | да | note `note` |  |
| `last_deal_id` | text | да | lastDealId `lastDealId` |  |
| `kind` | text | нет | kind `kind` | одно из: «Жалоба» `Complaint`, «Запрос» `Request` — `pool_kind_check`; ссылка → [dict_case_kind](#t-dict_case_kind) — `pool_kind_fkey` |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `idx_pool_kind` — поиск по `kind`

[↑ к содержанию](#содержание)

<a id="t-deal_extra"></a>

## 18. `deal_extra` — DealExtra — `DealExtra`

Агрегат — [DealExtra](model.md#dealextra)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `deal_extra_status_check` |
| `deal_id` | bigint | нет | dealId `dealId` | ссылка → [deal](#t-deal) — `deal_extra_deal_id_fkey` |
| `amount` | bigint | нет | amount `amount` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `idx_deal_extra_deal_id` — поиск по `deal_id`

[↑ к содержанию](#содержание)

<a id="t-deal"></a>

## 19. `deal` — Deal — `Deal`

Агрегат — [Deal](model.md#deal)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Open» `Open` — `deal_status_check` |
| `a_id` | bigint | нет | aId `aId` | ссылка → [pool](#t-pool) — `deal_a_id_fkey` |
| `b_id` | bigint | нет | bId `bId` | ссылка → [pool](#t-pool) — `deal_b_id_fkey` |
| `qty` | integer | нет | qty `qty` |  |
| `level` | integer | нет | level `level` |  |
| `day` | date | да | day `day` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `idx_deal_a_id` — поиск по `a_id`
- `idx_deal_b_id` — поиск по `b_id`

[↑ к содержанию](#содержание)

<a id="t-ticket"></a>

## 20. `ticket` — Обращение — `Ticket`

Агрегат — [Обращение · `Ticket`](model.md#ticket)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «New» `New`, «Allocated» `Allocated`, «Closed» `Closed` — `ticket_status_check` |
| `name` | text | нет | наименование `name` |  |
| `short_name` | text | нет | краткое наименование `shortName` |  |
| `deadline_at` | timestamptz | да | срок `deadlineAt` |  |
| `allocated_at` | timestamptz | да | выделено `allocatedAt` |  |
| `reminded_at` | timestamptz | да | напомнено `remindedAt` |  |
| `hours_spent` | integer | да | рабочих часов в работе `hoursSpent` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-lot"></a>

## 21. `lot` — Lot — `Lot`

Агрегат — [Lot](model.md#lot)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Open» `Open`, «Shipped» `Shipped` — `lot_status_check` |
| `wagons` | integer | нет | вагонов `wagons` |  |
| `norm` | bigint | нет | норма вагона (т) `norm` |  |
| `tons` | bigint | нет | вес (т) `tons` |  |
| `moisture` | integer | да | влажность (%) `moisture` |  |
| `price` | bigint | нет | цена за тонну (коп.) `price` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-meter"></a>

## 22. `meter` — Meter — `Meter`

Агрегат — [Meter](model.md#meter)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active`, «Sealed» `Sealed` — `meter_status_check` |
| `serial` | bigint | нет | номер прибора `serial` |  |
| `reading` | bigint | нет | показание `reading` |  |
| `tariff` | bigint | нет | тариф (с сотыми) `tariff` |  |
| `step` | bigint | нет | шаг `step` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-meter_marks"></a>

## 23. `meter_marks` — Meter: список «отметки» — `Meter.marks`

Агрегат — [Meter](model.md#meter)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([meter](#t-meter)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | bigint | нет | отметки (значение) |  |
| `meter_id` | bigint | нет | — | ссылка → [meter](#t-meter), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-payment"></a>

## 24. `payment` — Payment — `Payment`

Агрегат — [Payment](model.md#payment)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Open» `Open`, «Done» `Done` — `payment_status_check` |
| `attempt_attempt_id` | text | да | действующая попытка `attempt.attemptId` |  |
| `attempt_amount` | bigint | да | действующая попытка `attempt.amount` |  |
| `attempt_method` | text | да | действующая попытка `attempt.method` | одно из: «Card» `Card`, «Cash» `Cash` — `payment_attempt_method_check` |
| `attempt_day` | date | да | действующая попытка `attempt.day` |  |
| `attempt_final` | boolean | да | действующая попытка `attempt.final` |  |
| `attempt_retries` | integer | да | действующая попытка `attempt.retries` |  |
| `attempt_fee_rate` | integer | да | действующая попытка `attempt.fee.rate` |  |
| `attempt_fee_amount` | bigint | да | действующая попытка `attempt.fee.amount` |  |
| `attempt_reply_code` | integer | да | действующая попытка `attempt.reply.code` |  |
| `attempt_reply_at` | timestamptz | да | действующая попытка `attempt.reply.at` |  |
| `attempt_reply_note` | text | да | действующая попытка `attempt.reply.note` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

[↑ к содержанию](#содержание)

<a id="t-payment_history"></a>

## 25. `payment_history` — Payment: список «прежние попытки» — `Payment.history`

Агрегат — [Payment](model.md#payment)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([payment](#t-payment)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `attempt_id` | text | нет | attemptId `attemptId` |  |
| `fee_rate` | integer | нет | fee `fee.rate` |  |
| `fee_amount` | bigint | нет | fee `fee.amount` |  |
| `reply_code` | integer | да | reply `reply.code` |  |
| `reply_at` | timestamptz | да | reply `reply.at` |  |
| `reply_note` | text | да | reply `reply.note` |  |
| `payment_id` | bigint | нет | — | ссылка → [payment](#t-payment), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-paper"></a>

## 26. `paper` — Документ — `Paper`

Агрегат — [Документ · `Paper`](model.md#paper)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Draft» `Draft`, «Signed» `Signed` — `paper_status_check` |
| `title` | text | нет | title `title` |  |
| `author_id` | text | нет | authorId `authorId` |  |
| `original_file_id` | text | нет | original `original.fileId` |  |
| `original_file_name` | text | нет | original `original.fileName` |  |
| `original_content_type` | text | нет | original `original.contentType` |  |
| `original_size` | bigint | нет | original `original.size` |  |
| `preview_file_id` | text | да | preview `preview.fileId` |  |
| `preview_file_name` | text | да | preview `preview.fileName` |  |
| `preview_content_type` | text | да | preview `preview.contentType` |  |
| `preview_size` | bigint | да | preview `preview.size` |  |
| `row_version` | bigint | нет | — | версия записи, начинается со случайного числа |
| `record_generation` | bigint | нет | — | номер создания: случайный, правки его не меняют; у занявшей id стёртой — другой |

[↑ к содержанию](#содержание)

<a id="t-paper_copies"></a>

## 27. `paper_copies` — Документ: список «copies» — `Paper.copies`

Агрегат — [Документ · `Paper`](model.md#paper)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([paper](#t-paper)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `file_id` | text | нет | файл `fileId` |  |
| `file_name` | text | нет | имя файла `fileName` |  |
| `content_type` | text | нет | вид `contentType` |  |
| `size` | bigint | нет | размер `size` |  |
| `made_at` | timestamptz | нет | madeAt `madeAt` |  |
| `paper_id` | bigint | нет | — | ссылка → [paper](#t-paper), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-box"></a>

## 28. `box` — Box — `Box`

Агрегат — [Box](model.md#box)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Placed» `Placed` — `box_status_check` |
| `label` | text | нет | надпись `label` |  |
| `shelf_id` | bigint | нет | полка `shelfId` | ссылка → [shelf](#t-shelf) — `box_shelf_id_fkey` |
| `spare_id` | bigint | да | запасная полка `spareId` | ссылка → [shelf](#t-shelf) — `box_spare_id_fkey` |
| `outer_id` | bigint | да | внутри коробки `outerId` | ссылка → [box](#t-box) — `box_outer_id_fkey` |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `idx_box_shelf_id` — поиск по `shelf_id`
- `idx_box_spare_id` — поиск по `spare_id`
- `idx_box_outer_id` — поиск по `outer_id`

[↑ к содержанию](#содержание)

<a id="t-box_near_ids"></a>

## 29. `box_near_ids` — Box: список «соседние полки» — `Box.nearIds`

Агрегат — [Box](model.md#box)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([box](#t-box)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | bigint | нет | соседние полки (значение) | ссылка → [shelf](#t-shelf) — `box_near_ids_value_fkey` |
| `box_id` | bigint | нет | — | ссылка → [box](#t-box), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

**Индексы:**
- `idx_box_near_ids_value` — поиск по `value`

[↑ к содержанию](#содержание)

<a id="t-box_items"></a>

## 30. `box_items` — Box: список «вложения» — `Box.items`

Агрегат — [Box](model.md#box)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([box](#t-box)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `title` | text | нет | что `title` |  |
| `copy_shelf_id` | text | да | полка с копией `copyShelfId` |  |
| `box_id` | bigint | нет | — | ссылка → [box](#t-box), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-shelf"></a>

## 31. `shelf` — Shelf — `Shelf`

Агрегат — [Shelf](model.md#shelf)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active`, «Closed» `Closed` — `shelf_status_check` |
| `name` | text | нет | название `name` | **уникально** (иначе ShelfNameTaken) |
| `room` | text | нет | комната `room` |  |
| `place` | text | нет | место `place` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `uidx_shelf_name` — **уникально** `name`; нарушение — ошибка «ShelfNameTaken»
- `unique_partial_index_of_the_table_shelf_on_room_place` — **уникально** (нарушение — ошибка «RoomPlaceTaken»): `(room, place) WHERE (place <> '') AND deleted_at IS NULL`

[↑ к содержанию](#содержание)

<a id="t-note"></a>

## 32. `note` — Note — `Note`

Агрегат — [Note](model.md#note)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `note_status_check` |
| `text` | text | нет | текст `text` |  |
| `tag_id` | text | нет | метка `tagId` | ссылка → [tag](#t-tag) — `note_tag_id_fkey` |
| `row_version` | bigint | нет | — | версия записи, начинается со случайного числа |
| `record_generation` | bigint | нет | — | номер создания: случайный, правки его не меняют; у занявшей id стёртой — другой |

**Индексы и ограничения:**
- `idx_note_tag_id` — поиск по `tag_id`

[↑ к содержанию](#содержание)

<a id="t-note_also_ids"></a>

## 33. `note_also_ids` — Note: список «ещё метки» — `Note.alsoIds`

Агрегат — [Note](model.md#note)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([note](#t-note)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | text | нет | ещё метки (значение) | ссылка → [tag](#t-tag) — `note_also_ids_value_fkey` |
| `note_id` | bigint | нет | — | ссылка → [note](#t-note), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

**Индексы:**
- `idx_note_also_ids_value` — поиск по `value`

[↑ к содержанию](#содержание)

<a id="t-tag"></a>

## 34. `tag` — Tag — `Tag`

Агрегат — [Tag](model.md#tag)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | text | нет | id `id` | **первичный ключ** |
| `status` | text | нет | status `status` | одно из: «Active» `Active` — `tag_status_check` |
| `title` | text | нет | название `title` | **уникально** (иначе TagTitleTaken) |
| `parent_id` | text | да | входит в `parentId` | ссылка → [tag](#t-tag) — `tag_parent_id_fkey` |
| `look_id` | bigint | нет | строка части tag_look | ссылка → [tag_look](#t-tag_look) — `tag_look_id_fkey` |
| `row_version` | bigint | нет | — | версия записи, начинается со случайного числа |
| `record_generation` | bigint | нет | — | номер создания: случайный, правки его не меняют; у занявшей id стёртой — другой |

**Индексы и ограничения:**
- `idx_tag_parent_id` — поиск по `parent_id`
- `uidx_tag_title` — **уникально** `title`; нарушение — ошибка «TagTitleTaken»
- `uidx_tag_look_id` — поиск: `(look_id)`

[↑ к содержанию](#содержание)

<a id="t-tag_look"></a>

## 35. `tag_look` — Tag: часть (поля `color`, `hint`)

Агрегат — [Tag](model.md#tag)

Строка — часть агрегата «Tag» один к одному: на неё ссылается [tag](#t-tag).`look_id`.

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | — | **первичный ключ** |
| `color` | text | нет | цвет `color` |  |
| `hint` | text | нет | подсказка `hint` |  |

<a id="t-tag_words"></a>

## 36. `tag_words` — Tag: список «слова» — `Tag.words`

Агрегат — [Tag](model.md#tag)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([tag](#t-tag)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | text | нет | слова (значение) |  |
| `tag_id` | text | нет | — | ссылка → [tag](#t-tag), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-dict_case_kind"></a>

## 37. `dict_case_kind` — DictCaseKind — `DictCaseKind`

Агрегат — [DictCaseKind](model.md#dictcasekind)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `is_external` | boolean | нет | внешний контроль `isExternal` |  |
| `level` | smallint | нет | level `level` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `dict_case_kind_seed` — строки справочника: `INSERT INTO dict_case_kind (code, title, sort_order, is_active, is_external, level) VALUES
  ('Complaint', 'Жалоба', 1, TRUE, TRUE, 2),
  ('Request', 'Запрос', 2, TRUE, FALSE, 1)
ON CONFLICT (code) DO UPDATE SET is_external = EXCLUDED.is_external`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-dict_channel"></a>

## 38. `dict_channel` — Канал связи — `DictChannel`

Агрегат — [Канал связи · `DictChannel`](model.md#dictchannel)

`row_version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `row_version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `dict_channel_seed` — строки справочника: `INSERT INTO dict_channel (code, title, sort_order, is_active) VALUES
  ('Mail', 'Почта', 1, TRUE),
  ('Portal', 'Портал', 2, TRUE),
  ('Sms', 'СМС', 3, TRUE)
ON CONFLICT (code) DO NOTHING`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-outbox"></a>

## 39. `outbox` — служебная

События команд записываются в той же транзакции, что и агрегат, и потом отправляются (outbox). Колонки: `id` bigserial, `name` — имя события, `aggregate`, `aggregate_id`, `data` jsonb, `created_at`. Ещё одна служебная — `schema_migrations` (применённые миграции). Таблицы `impl/` — в миграциях с `-- impl:`, модель их не описывает.

[↑ к содержанию](#содержание)

<a id="t-journal"></a>

## `journal` — служебная

Журнал действий (`profile.yaml: journal: true`): каждая команда в своей транзакции пишет, кто (`actor_id`, `actor_role`), какой командой (`command`), над каким объектом (`aggregate`, `aggregate_id`), с каким итогом (`outcome`: `ok` или код отказа), что изменилось (`changes`: поле → было и стало), какие события (`events`) и что создано (`created`). Отказ по правилу — отдельной записью. Триггеры запрещают UPDATE, DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-notifications"></a>

## 40. `notification` — служебная

Уведомления участникам ([правила](model.md#уведомления)) записываются в той же транзакции, что и изменения команды. Колонки: `id` bigserial — постоянный номер, `seq` — курсор (растёт при записи и при снятии), `recipient` — id участника, `event` — имя события, `text`, `link`, `key` — ключ для снятия, `withdrawn` — снято, `created_at`. Индексы: (`recipient`, `seq`) — «мои после курсора», (`key`) — снятие.

[↑ к содержанию](#содержание)

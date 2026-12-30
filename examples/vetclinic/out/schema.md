<!-- Сгенерировано из модели (tsp/) и profile.yaml командой specscript render / gen. Не редактировать. -->

# Реляционная схема (PostgreSQL)

В описании каждой таблицы модели есть ссылки на её агрегаты. Один агрегат может занимать несколько таблиц, а несколько агрегатов могут делить одну строку. SQL хранится в `go/pg/zz_schema.sql`. Изменения схемы — в миграциях `migrations/` (`specscript evolve`). Описание полей и правил — в [модели](model.md).

<a id="содержание"></a>

## Содержание

- [1. dict_breed](#t-dict_breed) — Порода — `Breed`
- [2. dict_service](#t-dict_service) — Услуга — `PriceItem`
- [3. dict_diagnosis](#t-dict_diagnosis) — Диагноз — `Diagnosis`
- [4. dict_vaccine](#t-dict_vaccine) — Вакцина — `Vaccine`
- [5. dict_drug](#t-dict_drug) — Препарат — `Drug`
- [6. staff](#t-staff) — Сотрудник — `Staff`
- [7. owner](#t-owner) — Владелец — `Owner`
- [8. invoice](#t-invoice) — Счёт — `Invoice`
- [9. invoice_lines](#t-invoice_lines) — Счёт: список «строки» — `Invoice.lines`
- [10. invoice_payments](#t-invoice_payments) — Счёт: список «платежи» — `Invoice.payments`
- [11. drug_batch](#t-drug_batch) — Партия препарата — `DrugBatch`
- [12. drug_stock](#t-drug_stock) — Препарат на складе — `DrugStock`
- [13. drug_issue](#t-drug_issue) — Выдача из партии — `DrugIssue`
- [14. visit](#t-visit) — Приём — `Visit`
- [15. visit_prescriptions](#t-visit_prescriptions) — Приём: список «назначения» — `Visit.prescriptions`
- [16. visit_service_codes](#t-visit_service_codes) — Приём: список «услуги» — `Visit.serviceCodes`
- [17. visit_drugs](#t-visit_drugs) — Приём: список «препараты» — `Visit.drugs`
- [18. visit_vaccine_codes](#t-visit_vaccine_codes) — Приём: список «прививки» — `Visit.vaccineCodes`
- [19. visit_files](#t-visit_files) — Приём: список «файлы» — `Visit.files`
- [20. vaccination](#t-vaccination) — Прививка — `Vaccination`
- [21. pet](#t-pet) — Питомец — `Pet`
- [22. appointment](#t-appointment) — Запись на приём — `Appointment`
- [23. clinic](#t-clinic) — Филиал — `Clinic`
- [24. clinic_work_holidays](#t-clinic_work_holidays) — Филиал: список «работает в праздники» — `Clinic.workHolidays`
- [25. clinic_staff](#t-clinic_staff) — Филиал: члены — списки «врачи», «медсёстры», «администраторы регистратуры», «управляющие»
- [26. clinic_staff_role](#t-clinic_staff_role) — Филиал: роли членов
- [27. calendar](#t-calendar) — Календарь сети — `Calendar`
- [28. calendar_years](#t-calendar_years) — Календарь сети: список «заполненные годы» — `Calendar.years`
- [29. calendar_holidays](#t-calendar_holidays) — Календарь сети: список «праздники» — `Calendar.holidays`
- [30. calendar_short_days](#t-calendar_short_days) — Календарь сети: список «короткие дни» — `Calendar.shortDays`
- [31. calendar_moved_workdays](#t-calendar_moved_workdays) — Календарь сети: список «рабочие по переносу» — `Calendar.movedWorkdays`
- [32. lab_order](#t-lab_order) — Направление на анализ — `LabOrder`
- [33. dict_species](#t-dict_species) — Вид животного — `DictSpecies`
- [34. outbox](#t-outbox) — служебная: события до отправки
- [journal](#t-journal) — служебная: журнал действий
- [35. notifications](#t-notifications) — служебная: уведомления участникам
- [auth_session](#t-auth_session) — служебная таблица сессий

**Связи:**

```mermaid
erDiagram
  %% specscript:er
  dict_species ||--o{ dict_breed : "species"
  visit ||--o{ invoice : "visit_id"
  clinic ||--o{ invoice : "clinic_id"
  pet ||--o{ invoice : "pet_id"
  owner ||--o{ invoice : "owner_id"
  invoice ||--o{ invoice_lines : "строки"
  invoice ||--o{ invoice_payments : "платежи"
  drug_stock ||--o{ drug_batch : "stock_id"
  clinic ||--o{ drug_batch : "clinic_id"
  dict_drug ||--o{ drug_batch : "drug_code"
  clinic ||--o{ drug_stock : "clinic_id"
  dict_drug ||--o{ drug_stock : "drug_code"
  visit ||--o{ drug_issue : "visit_id"
  clinic ||--o{ drug_issue : "clinic_id"
  drug_stock ||--o{ drug_issue : "stock_id"
  drug_batch ||--o{ drug_issue : "batch_id"
  appointment ||--o{ visit : "appointment_id"
  clinic ||--o{ visit : "clinic_id"
  pet ||--o{ visit : "pet_id"
  owner ||--o{ visit : "owner_id"
  staff ||--o{ visit : "vet_id"
  dict_diagnosis |o--o{ visit : "diagnosis_code"
  invoice |o--o{ visit : "invoice_id"
  visit ||--o{ visit_prescriptions : "назначения"
  visit ||--o{ visit_service_codes : "услуги"
  visit ||--o{ visit_drugs : "препараты"
  visit ||--o{ visit_vaccine_codes : "прививки"
  visit ||--o{ visit_files : "файлы"
  pet ||--o{ vaccination : "pet_id"
  owner ||--o{ vaccination : "owner_id"
  clinic ||--o{ vaccination : "clinic_id"
  visit ||--o{ vaccination : "visit_id"
  dict_vaccine ||--o{ vaccination : "vaccine_code"
  owner ||--o{ pet : "owner_id"
  dict_species ||--o{ pet : "species"
  dict_breed |o--o{ pet : "breed_code"
  clinic ||--o{ appointment : "clinic_id"
  pet ||--o{ appointment : "pet_id"
  owner ||--o{ appointment : "owner_id"
  staff ||--o{ appointment : "vet_id"
  visit |o--o{ appointment : "visit_id"
  calendar ||--o{ clinic : "calendar_id"
  clinic ||--o{ clinic_work_holidays : "работает в праздники"
  clinic ||--o{ clinic_staff : "члены"
  staff ||--o{ clinic_staff : "staff_id"
  clinic_staff ||--o{ clinic_staff_role : "роли"
  calendar ||--o{ calendar_years : "заполненные годы"
  calendar ||--o{ calendar_holidays : "праздники"
  calendar ||--o{ calendar_short_days : "короткие дни"
  calendar ||--o{ calendar_moved_workdays : "рабочие по переносу"
  visit ||--o{ lab_order : "visit_id"
  clinic ||--o{ lab_order : "clinic_id"
  pet ||--o{ lab_order : "pet_id"
  owner ||--o{ lab_order : "owner_id"
  staff ||--o{ lab_order : "vet_id"
  dict_service ||--o{ lab_order : "service_code"
  staff |o--o{ lab_order : "reviewed_by"
  dict_breed {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    text species FK
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  dict_service {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    bigint price
    boolean needs_consent
    boolean lab_test
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  dict_diagnosis {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  dict_vaccine {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  dict_drug {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    text unit
    bigint price
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  staff {
    bigint id PK
    text employee_id UK
    text status
    text name
    text position
    date dismissed_on
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  owner {
    bigint id PK
    text status
    text name
    text phone
    text email
    text block_reason
    bigint version
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
  invoice {
    bigint id PK
    uuid external_uuid UK
    text status
    text number UK
    bigint visit_id FK
    text clinic_id FK
    bigint pet_id FK
    bigint owner_id FK
    bigint total
    bigint paid
    timestamptz issued_at
    text insurance_policy
    text cancel_reason
    text refund_reason
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  invoice_lines {
    bigint invoice_id PK, FK
    integer pos PK
    text service_code
    text title
    bigint price
    bigint quantity
    timestamptz created_at
    timestamptz updated_at
  }
  invoice_payments {
    bigint invoice_id PK, FK
    integer pos PK
    text method
    bigint amount
    timestamptz paid_at
    timestamptz created_at
    timestamptz updated_at
  }
  drug_batch {
    bigint id PK
    text status
    text stock_id FK
    text clinic_id FK
    text drug_code FK
    text number
    date expires_on
    bigint received
    bigint left
    timestamptz received_at
    bigint written_off
    text write_off_reason
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  drug_stock {
    text code PK
    text status
    text clinic_id FK
    text drug_code FK
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  drug_issue {
    bigint id PK
    text status
    bigint visit_id FK
    text clinic_id FK
    text stock_id FK
    bigint batch_id FK
    bigint quantity
    timestamptz issued_at
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  visit {
    bigint id PK
    text status
    bigint appointment_id FK
    text clinic_id FK
    bigint pet_id FK
    bigint owner_id FK
    bigint vet_id FK
    timestamptz started_at
    text examination
    text diagnosis_code FK
    text consent_file_id
    text consent_file_name
    text consent_content_type
    bigint consent_size
    timestamptz consent_added_at
    timestamptz completed_at
    bigint invoice_id FK
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  visit_prescriptions {
    bigint visit_id PK, FK
    integer pos PK
    text drug
    text dosage
    integer days
    timestamptz created_at
    timestamptz updated_at
  }
  visit_service_codes {
    bigint visit_id PK, FK
    integer pos PK
    text value
    timestamptz created_at
    timestamptz updated_at
  }
  visit_drugs {
    bigint visit_id PK, FK
    integer pos PK
    text stock_id
    text drug_code
    text title
    bigint quantity
    bigint price
    bigint cost
    timestamptz created_at
    timestamptz updated_at
  }
  visit_vaccine_codes {
    bigint visit_id PK, FK
    integer pos PK
    text value
    timestamptz created_at
    timestamptz updated_at
  }
  visit_files {
    bigint visit_id PK, FK
    integer pos PK
    text file_id
    text file_name
    text content_type
    bigint size
    timestamptz added_at
    timestamptz created_at
    timestamptz updated_at
  }
  vaccination {
    bigint id PK
    text status
    bigint pet_id FK
    bigint owner_id FK
    text clinic_id FK
    bigint visit_id FK
    text vaccine_code FK
    date given_on
    date due_on
    timestamptz reminded_soon_at
    timestamptz reminded_due_at
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  pet {
    bigint id PK
    text status
    bigint owner_id FK
    text name
    text species FK
    text breed_code FK
    date birth_date
    text sex
    text chip_number
    jsonb extra
    date died_on
    text[] allergies
    bigint version
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
  appointment {
    bigint id PK
    text status
    text number UK
    text clinic_id FK
    bigint pet_id FK
    bigint owner_id FK
    bigint vet_id FK
    timestamptz starts_at
    text reason
    timestamptz checked_in_at
    timestamptz reminded_at
    text cancel_reason
    bigint visit_id FK
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  clinic {
    text code PK
    text status
    text name
    text address
    text phone
    text calendar_id FK
    integer opens_at
    integer closes_at
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  clinic_work_holidays {
    text clinic_id PK, FK
    integer pos PK
    date value
    timestamptz created_at
    timestamptz updated_at
  }
  clinic_staff {
    bigint id PK
    text clinic_id FK
    bigint staff_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  clinic_staff_role {
    bigint clinic_staff_id PK, FK
    text role_code PK
    timestamptz created_at
    timestamptz updated_at
  }
  calendar {
    text code PK
    text status
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  calendar_years {
    text calendar_id PK, FK
    integer pos PK
    text value
    timestamptz created_at
    timestamptz updated_at
  }
  calendar_holidays {
    text calendar_id PK, FK
    integer pos PK
    date value
    timestamptz created_at
    timestamptz updated_at
  }
  calendar_short_days {
    text calendar_id PK, FK
    integer pos PK
    date value
    timestamptz created_at
    timestamptz updated_at
  }
  calendar_moved_workdays {
    text calendar_id PK, FK
    integer pos PK
    date value
    timestamptz created_at
    timestamptz updated_at
  }
  lab_order {
    bigint id PK
    text status
    bigint visit_id FK
    text clinic_id FK
    bigint pet_id FK
    bigint owner_id FK
    bigint vet_id FK
    text service_code FK
    timestamptz submitted_at
    text unclear_reason
    text lab_number
    text reject_reason
    text result_id
    text result_file_id
    text result_file_name
    text result_content_type
    bigint result_size
    timestamptz result_added_at
    bigint reviewed_by FK
    timestamptz reviewed_at
    bigint version
    timestamptz created_at
    timestamptz updated_at
  }
  dict_species {
    text code PK
    boolean is_active
    text title
    integer sort_order
    text description
    date valid_from
    date valid_to
    integer vaccination_interval_days
    bigint version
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
  auth_session {
    text key PK
    jsonb data
    timestamptz until
  }
```

<a id="t-dict_breed"></a>

## 1. `dict_breed` — Порода — `Breed`

Агрегат — [Порода · `Breed`](model.md#breed)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `species` | text | нет | вид животного `species` | одно из: «собака» `Dog`, «кошка» `Cat`, «птица» `Bird`, «грызун» `Rodent` — `dict_breed_species_check`; ссылка → [dict_species](#t-dict_species) — `dict_breed_species_fk` |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `dict_breed_species_idx` — поиск по `species`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-dict_service"></a>

## 2. `dict_service` — Услуга — `PriceItem`

Агрегат — [Услуга · `PriceItem`](model.md#priceitem)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `price` | bigint | нет | цена, коп. `price` |  |
| `needs_consent` | boolean | да | нужно согласие `needsConsent` |  |
| `lab_test` | boolean | да | делает лаборатория `labTest` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-dict_diagnosis"></a>

## 3. `dict_diagnosis` — Диагноз — `Diagnosis`

Агрегат — [Диагноз · `Diagnosis`](model.md#diagnosis)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-dict_vaccine"></a>

## 4. `dict_vaccine` — Вакцина — `Vaccine`

Агрегат — [Вакцина · `Vaccine`](model.md#vaccine)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-dict_drug"></a>

## 5. `dict_drug` — Препарат — `Drug`

Агрегат — [Препарат · `Drug`](model.md#drug)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `unit` | text | нет | единица `unit` |  |
| `price` | bigint | нет | цена за единицу, коп. `price` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-staff"></a>

## 6. `staff` — Сотрудник — `Staff`

Агрегат — [Сотрудник · `Staff`](model.md#staff)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | — | **первичный ключ** (суррогатный, выдаёт база) |
| `employee_id` | text | нет | табельный номер `id` |  |
| `status` | text | нет | статус `status` | одно из: «работает» `Active`, «уволен» `Dismissed` — `staff_status_check` |
| `name` | text | нет | ФИО `name` |  |
| `position` | text | нет | должность `position` | одно из: «врач» `Vet`, «медсестра» `Nurse`, «администратор регистратуры» `Receptionist`, «управляющий» `Manager` — `staff_position_check` |
| `dismissed_on` | date | да | дата увольнения `dismissedOn` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-owner"></a>

## 7. `owner` — Владелец — `Owner`

Агрегат — [Владелец · `Owner`](model.md#owner)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | номер владельца `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «активен» `Active`, «заблокирован» `Blocked` — `owner_status_check` |
| `name` | text | нет | ФИО `name` |  |
| `phone` | text | нет | телефон `phone` | **уникально** (иначе PhoneTaken) |
| `email` | text | да | email `email` |  |
| `block_reason` | text | да | причина блокировки `blockReason` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `owner_phone_key` — **уникально** `phone`; нарушение — ошибка «PhoneTaken»

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-invoice"></a>

## 8. `invoice` — Счёт — `Invoice`

Агрегат — [Счёт · `Invoice`](model.md#invoice)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | — | **первичный ключ** (суррогатный, выдаёт база) |
| `external_uuid` | uuid | нет | счёт `id` |  |
| `status` | text | нет | статус `status` | одно из: «выставлен» `Issued`, «частично оплачен» `PartiallyPaid`, «оплачен» `Paid`, «отменён» `Cancelled`, «возвращён» `Refunded` — `invoice_status_check` |
| `number` | text | нет | номер `number` | **уникально** (иначе InvoiceNumberTaken) |
| `visit_id` | bigint | нет | приём `visitId` | ссылка → [visit](#t-visit) — `invoice_visit_id_fk` |
| `clinic_id` | text | нет | филиал `clinicId` | ссылка → [clinic](#t-clinic) — `invoice_clinic_id_fk` |
| `pet_id` | bigint | нет | питомец `petId` | ссылка → [pet](#t-pet) — `invoice_pet_id_fk` |
| `owner_id` | bigint | нет | владелец `ownerId` | ссылка → [owner](#t-owner) — `invoice_owner_id_fk` |
| `total` | bigint | нет | сумма, коп. `total` |  |
| `paid` | bigint | нет | оплачено, коп. `paid` |  |
| `issued_at` | timestamptz | нет | выставлен `issuedAt` |  |
| `insurance_policy` | text | да | страховой полис `insurancePolicy` |  |
| `cancel_reason` | text | да | причина отмены `cancelReason` |  |
| `refund_reason` | text | да | причина возврата `refundReason` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `invoice_visit_id_idx` — поиск по `visit_id`
- `invoice_clinic_id_idx` — поиск по `clinic_id`
- `invoice_pet_id_idx` — поиск по `pet_id`
- `invoice_owner_id_idx` — поиск по `owner_id`
- `invoice_number_key` — **уникально** `number`; нарушение — ошибка «InvoiceNumberTaken»
- `invoice_number_seq` — последовательность номеров: `CREATE SEQUENCE invoice_number_seq OWNED BY invoice.number`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-invoice_lines"></a>

## 9. `invoice_lines` — Счёт: список «строки» — `Invoice.lines`

Агрегат — [Счёт · `Invoice`](model.md#invoice)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([invoice](#t-invoice)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `service_code` | text | нет | услуга или препарат `serviceCode` |  |
| `title` | text | нет | название `title` |  |
| `price` | bigint | нет | цена, коп. `price` |  |
| `quantity` | bigint | да | количество `quantity` |  |
| `invoice_id` | bigint | нет | — | ссылка → [invoice](#t-invoice), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-invoice_payments"></a>

## 10. `invoice_payments` — Счёт: список «платежи» — `Invoice.payments`

Агрегат — [Счёт · `Invoice`](model.md#invoice)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([invoice](#t-invoice)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `method` | text | нет | способ `method` | одно из: «наличные» `Cash`, «карта» `Card`, «страховка» `Insurance` — `invoice_payments_method_check` |
| `amount` | bigint | нет | сумма, коп. `amount` |  |
| `paid_at` | timestamptz | нет | когда `paidAt` |  |
| `invoice_id` | bigint | нет | — | ссылка → [invoice](#t-invoice), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-drug_batch"></a>

## 11. `drug_batch` — Партия препарата — `DrugBatch`

Агрегат — [Партия препарата · `DrugBatch`](model.md#drugbatch)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | партия `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «в наличии» `InStock`, «израсходована» `Exhausted`, «просрочена» `Expired`, «списана» `WrittenOff` — `drug_batch_status_check` |
| `stock_id` | text | нет | препарат на складе `stockId` | ссылка → [drug_stock](#t-drug_stock) — `drug_batch_stock_id_fk` |
| `clinic_id` | text | нет | филиал `clinicId` | ссылка → [clinic](#t-clinic) — `drug_batch_clinic_id_fk` |
| `drug_code` | text | нет | препарат `drugCode` | ссылка → [dict_drug](#t-dict_drug) — `drug_batch_drug_code_fk` |
| `number` | text | нет | номер партии `number` |  |
| `expires_on` | date | нет | годна до `expiresOn` |  |
| `received` | bigint | нет | принято `received` |  |
| `left` | bigint | нет | остаток `left` |  |
| `received_at` | timestamptz | нет | принята `receivedAt` |  |
| `written_off` | bigint | да | списано `writtenOff` |  |
| `write_off_reason` | text | да | причина списания `writeOffReason` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `drug_batch_clinic_id_idx` — поиск по `clinic_id`
- `drug_batch_drug_code_idx` — поиск по `drug_code`
- `drug_batch_stock_id_number_key` — **уникально** (нарушение — ошибка «BatchAlreadyReceived»): `(stock_id, number)`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-drug_stock"></a>

## 12. `drug_stock` — Препарат на складе — `DrugStock`

Агрегат — [Препарат на складе · `DrugStock`](model.md#drugstock)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | препарат на складе `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «ведётся» `Open` — `drug_stock_status_check` |
| `clinic_id` | text | нет | филиал `clinicId` | ссылка → [clinic](#t-clinic) — `drug_stock_clinic_id_fk` |
| `drug_code` | text | нет | препарат `drugCode` | ссылка → [dict_drug](#t-dict_drug) — `drug_stock_drug_code_fk` |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `drug_stock_drug_code_idx` — поиск по `drug_code`
- `drug_stock_clinic_id_drug_code_key` — **уникально** (нарушение — ошибка «DrugStockExists»): `(clinic_id, drug_code)`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-drug_issue"></a>

## 13. `drug_issue` — Выдача из партии — `DrugIssue`

Агрегат — [Выдача из партии · `DrugIssue`](model.md#drugissue)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | выдача `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «выдано» `Issued`, «возвращено» `Returned` — `drug_issue_status_check` |
| `visit_id` | bigint | нет | приём `visitId` | ссылка → [visit](#t-visit) — `drug_issue_visit_id_fk` |
| `clinic_id` | text | нет | филиал `clinicId` | ссылка → [clinic](#t-clinic) — `drug_issue_clinic_id_fk` |
| `stock_id` | text | нет | препарат на складе `stockId` | ссылка → [drug_stock](#t-drug_stock) — `drug_issue_stock_id_fk` |
| `batch_id` | bigint | нет | партия `batchId` | ссылка → [drug_batch](#t-drug_batch) — `drug_issue_batch_id_fk` |
| `quantity` | bigint | нет | количество `quantity` |  |
| `issued_at` | timestamptz | нет | выдано `issuedAt` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `drug_issue_visit_id_idx` — поиск по `visit_id`
- `drug_issue_clinic_id_idx` — поиск по `clinic_id`
- `drug_issue_stock_id_idx` — поиск по `stock_id`
- `drug_issue_batch_id_idx` — поиск по `batch_id`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-visit"></a>

## 14. `visit` — Приём — `Visit`

Агрегат — [Приём · `Visit`](model.md#visit)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | приём `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «идёт» `InProgress`, «завершён» `Completed` — `visit_status_check` |
| `appointment_id` | bigint | нет | запись `appointmentId` | ссылка → [appointment](#t-appointment) — `visit_appointment_id_fk` |
| `clinic_id` | text | нет | филиал `clinicId` | ссылка → [clinic](#t-clinic) — `visit_clinic_id_fk` |
| `pet_id` | bigint | нет | питомец `petId` | ссылка → [pet](#t-pet) — `visit_pet_id_fk` |
| `owner_id` | bigint | нет | владелец `ownerId` | ссылка → [owner](#t-owner) — `visit_owner_id_fk` |
| `vet_id` | bigint | нет | врач `vetId` | ссылка → [staff](#t-staff) — `visit_vet_id_fk` |
| `started_at` | timestamptz | нет | начат `startedAt` |  |
| `examination` | text | да | осмотр `examination` |  |
| `diagnosis_code` | text | да | диагноз `diagnosisCode` | ссылка → [dict_diagnosis](#t-dict_diagnosis) — `visit_diagnosis_code_fk` |
| `consent_file_id` | text | да | согласие на операцию `consent.fileId` |  |
| `consent_file_name` | text | да | согласие на операцию `consent.fileName` |  |
| `consent_content_type` | text | да | согласие на операцию `consent.contentType` |  |
| `consent_size` | bigint | да | согласие на операцию `consent.size` |  |
| `consent_added_at` | timestamptz | да | согласие на операцию `consent.addedAt` |  |
| `completed_at` | timestamptz | да | завершён `completedAt` |  |
| `invoice_id` | bigint | да | счёт `invoiceId` | ссылка → [invoice](#t-invoice) — `visit_invoice_id_fk` |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `visit_appointment_id_idx` — поиск по `appointment_id`
- `visit_clinic_id_idx` — поиск по `clinic_id`
- `visit_pet_id_idx` — поиск по `pet_id`
- `visit_owner_id_idx` — поиск по `owner_id`
- `visit_vet_id_idx` — поиск по `vet_id`
- `visit_diagnosis_code_idx` — поиск по `diagnosis_code`
- `visit_invoice_id_idx` — поиск по `invoice_id`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-visit_prescriptions"></a>

## 15. `visit_prescriptions` — Приём: список «назначения» — `Visit.prescriptions`

Агрегат — [Приём · `Visit`](model.md#visit)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([visit](#t-visit)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `drug` | text | нет | препарат `drug` |  |
| `dosage` | text | нет | как принимать `dosage` |  |
| `days` | integer | нет | дней `days` |  |
| `visit_id` | bigint | нет | — | ссылка → [visit](#t-visit), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-visit_service_codes"></a>

## 16. `visit_service_codes` — Приём: список «услуги» — `Visit.serviceCodes`

Агрегат — [Приём · `Visit`](model.md#visit)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([visit](#t-visit)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | text | нет | услуги (значение) |  |
| `visit_id` | bigint | нет | — | ссылка → [visit](#t-visit), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-visit_drugs"></a>

## 17. `visit_drugs` — Приём: список «препараты» — `Visit.drugs`

Агрегат — [Приём · `Visit`](model.md#visit)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([visit](#t-visit)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `stock_id` | text | нет | препарат на складе `stockId` |  |
| `drug_code` | text | нет | код препарата `drugCode` |  |
| `title` | text | нет | препарат `title` |  |
| `quantity` | bigint | нет | количество `quantity` |  |
| `price` | bigint | нет | цена за единицу, коп. `price` |  |
| `cost` | bigint | нет | стоимость, коп. `cost` |  |
| `visit_id` | bigint | нет | — | ссылка → [visit](#t-visit), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-visit_vaccine_codes"></a>

## 18. `visit_vaccine_codes` — Приём: список «прививки» — `Visit.vaccineCodes`

Агрегат — [Приём · `Visit`](model.md#visit)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([visit](#t-visit)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | text | нет | прививки (значение) |  |
| `visit_id` | bigint | нет | — | ссылка → [visit](#t-visit), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-visit_files"></a>

## 19. `visit_files` — Приём: список «файлы» — `Visit.files`

Агрегат — [Приём · `Visit`](model.md#visit)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([visit](#t-visit)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `file_id` | text | нет | файл `fileId` |  |
| `file_name` | text | нет | имя файла `fileName` |  |
| `content_type` | text | нет | вид `contentType` |  |
| `size` | bigint | нет | размер `size` |  |
| `added_at` | timestamptz | нет | приложен `addedAt` |  |
| `visit_id` | bigint | нет | — | ссылка → [visit](#t-visit), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-vaccination"></a>

## 20. `vaccination` — Прививка — `Vaccination`

Агрегат — [Прививка · `Vaccination`](model.md#vaccination)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | прививка `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «действует» `Active`, «просрочена» `Overdue`, «заменена новой» `Renewed` — `vaccination_status_check` |
| `pet_id` | bigint | нет | питомец `petId` | ссылка → [pet](#t-pet) — `vaccination_pet_id_fk` |
| `owner_id` | bigint | нет | владелец `ownerId` | ссылка → [owner](#t-owner) — `vaccination_owner_id_fk` |
| `clinic_id` | text | нет | филиал `clinicId` | ссылка → [clinic](#t-clinic) — `vaccination_clinic_id_fk` |
| `visit_id` | bigint | нет | приём `visitId` | ссылка → [visit](#t-visit) — `vaccination_visit_id_fk` |
| `vaccine_code` | text | нет | вакцина `vaccineCode` | ссылка → [dict_vaccine](#t-dict_vaccine) — `vaccination_vaccine_code_fk` |
| `given_on` | date | нет | сделана `givenOn` |  |
| `due_on` | date | нет | срок следующей `dueOn` |  |
| `reminded_soon_at` | timestamptz | да | напомнили за неделю `remindedSoonAt` |  |
| `reminded_due_at` | timestamptz | да | напомнили в срок `remindedDueAt` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `vaccination_pet_id_idx` — поиск по `pet_id`
- `vaccination_owner_id_idx` — поиск по `owner_id`
- `vaccination_clinic_id_idx` — поиск по `clinic_id`
- `vaccination_visit_id_idx` — поиск по `visit_id`
- `vaccination_vaccine_code_idx` — поиск по `vaccine_code`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-pet"></a>

## 21. `pet` — Питомец — `Pet`

Агрегат — [Питомец · `Pet`](model.md#pet)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | номер питомца `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «жив» `Alive`, «умер» `Deceased` — `pet_status_check` |
| `owner_id` | bigint | нет | владелец `ownerId` | ссылка → [owner](#t-owner) — `pet_owner_id_fk` |
| `name` | text | нет | кличка `name` |  |
| `species` | text | нет | вид `species` | одно из: «собака» `Dog`, «кошка» `Cat`, «птица» `Bird`, «грызун» `Rodent` — `pet_species_check`; ссылка → [dict_species](#t-dict_species) — `pet_species_fk` |
| `breed_code` | text | да | порода `breedCode` | ссылка → [dict_breed](#t-dict_breed) — `pet_breed_code_fk` |
| `birth_date` | date | да | дата рождения `birthDate` |  |
| `sex` | text | нет | пол `sex` | одно из: «самец» `Male`, «самка» `Female`, «не указан» `Unknown` — `pet_sex_check` |
| `chip_number` | text | да | номер чипа `chipNumber` | **уникально** (иначе ChipTaken) |
| `extra` | jsonb | нет | дополнительные сведения `extra` |  |
| `died_on` | date | да | дата смерти `diedOn` |  |
| `allergies` | text[] | нет | аллергии `allergies` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `pet_owner_id_idx` — поиск по `owner_id`
- `pet_species_idx` — поиск по `species`
- `pet_breed_code_idx` — поиск по `breed_code`
- `pet_chip_number_key` — **уникально** `chip_number`; нарушение — ошибка «ChipTaken»

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-appointment"></a>

## 22. `appointment` — Запись на приём — `Appointment`

Агрегат — [Запись на приём · `Appointment`](model.md#appointment)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | запись `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «заявка» `Requested`, «подтверждена» `Confirmed`, «пришёл» `CheckedIn`, «завершена» `Completed`, «отменена» `Cancelled`, «не пришёл» `NoShow` — `appointment_status_check` |
| `number` | text | нет | номер `number` | **уникально** (иначе AppointmentNumberTaken) |
| `clinic_id` | text | нет | филиал `clinicId` | ссылка → [clinic](#t-clinic) — `appointment_clinic_id_fk` |
| `pet_id` | bigint | нет | питомец `petId` | ссылка → [pet](#t-pet) — `appointment_pet_id_fk` |
| `owner_id` | bigint | нет | владелец `ownerId` | ссылка → [owner](#t-owner) — `appointment_owner_id_fk` |
| `vet_id` | bigint | нет | врач `vetId` | ссылка → [staff](#t-staff) — `appointment_vet_id_fk` |
| `starts_at` | timestamptz | нет | начало `startsAt` |  |
| `reason` | text | нет | причина обращения `reason` |  |
| `checked_in_at` | timestamptz | да | пришёл в `checkedInAt` |  |
| `reminded_at` | timestamptz | да | напоминание отправлено `remindedAt` |  |
| `cancel_reason` | text | да | причина отмены `cancelReason` |  |
| `visit_id` | bigint | да | приём `visitId` | ссылка → [visit](#t-visit) — `appointment_visit_id_fk` |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `appointment_pet_id_idx` — поиск по `pet_id`
- `appointment_owner_id_idx` — поиск по `owner_id`
- `appointment_vet_id_idx` — поиск по `vet_id`
- `appointment_visit_id_idx` — поиск по `visit_id`
- `appointment_number_key` — **уникально** `number`; нарушение — ошибка «AppointmentNumberTaken»
- `appointment_vet_id_starts_at_key_partial` — **уникально** (нарушение — ошибка «SlotTaken»): `(vet_id, starts_at) WHERE status IN ('Requested', 'Confirmed', 'CheckedIn')`
- `appointment_clinic_id_starts_at_idx` — поиск: `(clinic_id, starts_at)`
- `appointment_number_seq` — последовательность номеров: `CREATE SEQUENCE appointment_number_seq OWNED BY appointment.number`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-clinic"></a>

## 23. `clinic` — Филиал — `Clinic`

Агрегат — [Филиал · `Clinic`](model.md#clinic)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код филиала `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «работает» `Open`, «временно закрыт» `Suspended` — `clinic_status_check` |
| `name` | text | нет | название `name` |  |
| `address` | text | нет | адрес `address` |  |
| `phone` | text | нет | телефон `phone` |  |
| `calendar_id` | text | нет | календарь `calendarId` | ссылка → [calendar](#t-calendar) — `clinic_calendar_id_fk` |
| `opens_at` | integer | нет | открывается, мин. от полуночи `opensAt` |  |
| `closes_at` | integer | нет | закрывается, мин. от полуночи `closesAt` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `clinic_calendar_id_idx` — поиск по `calendar_id`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-clinic_work_holidays"></a>

## 24. `clinic_work_holidays` — Филиал: список «работает в праздники» — `Clinic.workHolidays`

Агрегат — [Филиал · `Clinic`](model.md#clinic)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([clinic](#t-clinic)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | date | нет | работает в праздники (значение) |  |
| `clinic_id` | text | нет | — | ссылка → [clinic](#t-clinic), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-clinic_staff"></a>

## 25. `clinic_staff` — Филиал: члены — списки «врачи», «медсёстры», «администраторы регистратуры», «управляющие»

Агрегат — [Филиал · `Clinic`](model.md#clinic)

Строка — член агрегата ([clinic](#t-clinic)): пара «агрегат + `staff_id`» не повторяется. Член без ролей удаляется.

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | — | **первичный ключ** |
| `clinic_id` | text | нет | — | ссылка → [clinic](#t-clinic), удаление каскадом |
| `staff_id` | bigint | нет | элемент списков | ссылка → [staff](#t-staff) — `clinic_staff_staff_id_fk` |

<a id="t-clinic_staff_role"></a>

## 26. `clinic_staff_role` — Филиал: роли членов

Агрегат — [Филиал · `Clinic`](model.md#clinic)

Строка — роль члена ([clinic_staff](#t-clinic_staff)); роль у члена — один раз. Список модели — члены с этой ролью: `Vet` — «врачи», `Nurse` — «медсёстры», `Receptionist` — «администраторы регистратуры», `Manager` — «управляющие».

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `clinic_staff_id` | bigint | нет | — | **первичный ключ**, ссылка → [clinic_staff](#t-clinic_staff), удаление каскадом |
| `role_code` | text | нет | какой список | **первичный ключ** |

<a id="t-calendar"></a>

## 27. `calendar` — Календарь сети — `Calendar`

Агрегат — [Календарь сети · `Calendar`](model.md#calendar)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «действует» `Active` — `calendar_status_check` |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-calendar_years"></a>

## 28. `calendar_years` — Календарь сети: список «заполненные годы» — `Calendar.years`

Агрегат — [Календарь сети · `Calendar`](model.md#calendar)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([calendar](#t-calendar)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | text | нет | заполненные годы (значение) |  |
| `calendar_id` | text | нет | — | ссылка → [calendar](#t-calendar), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-calendar_holidays"></a>

## 29. `calendar_holidays` — Календарь сети: список «праздники» — `Calendar.holidays`

Агрегат — [Календарь сети · `Calendar`](model.md#calendar)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([calendar](#t-calendar)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | date | нет | праздники (значение) |  |
| `calendar_id` | text | нет | — | ссылка → [calendar](#t-calendar), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-calendar_short_days"></a>

## 30. `calendar_short_days` — Календарь сети: список «короткие дни» — `Calendar.shortDays`

Агрегат — [Календарь сети · `Calendar`](model.md#calendar)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([calendar](#t-calendar)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | date | нет | короткие дни (значение) |  |
| `calendar_id` | text | нет | — | ссылка → [calendar](#t-calendar), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-calendar_moved_workdays"></a>

## 31. `calendar_moved_workdays` — Календарь сети: список «рабочие по переносу» — `Calendar.movedWorkdays`

Агрегат — [Календарь сети · `Calendar`](model.md#calendar)

Строка — элемент списка, по порядку `pos`; удаляется вместе с агрегатом ([calendar](#t-calendar)).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `value` | date | нет | рабочие по переносу (значение) |  |
| `calendar_id` | text | нет | — | ссылка → [calendar](#t-calendar), удаление каскадом, **первичный ключ** вместе с `pos` |
| `pos` | integer | нет | — | порядок в списке, **первичный ключ** |

[↑ к содержанию](#содержание)

<a id="t-lab_order"></a>

## 32. `lab_order` — Направление на анализ — `LabOrder`

Агрегат — [Направление на анализ · `LabOrder`](model.md#laborder)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `id` | bigint | нет | направление `id` | **первичный ключ** |
| `status` | text | нет | статус `status` | одно из: «ждёт отправки» `Waiting`, «неизвестно, дошла ли заявка» `Unclear`, «принято лабораторией» `Accepted`, «получаем результат» `Receiving`, «результат готов» `Ready`, «просмотрен врачом» `Reviewed`, «лаборатория отказала» `Rejected`, «отменено» `Cancelled` — `lab_order_status_check` |
| `visit_id` | bigint | нет | приём `visitId` | ссылка → [visit](#t-visit) — `lab_order_visit_id_fk` |
| `clinic_id` | text | нет | филиал `clinicId` | ссылка → [clinic](#t-clinic) — `lab_order_clinic_id_fk` |
| `pet_id` | bigint | нет | питомец `petId` | ссылка → [pet](#t-pet) — `lab_order_pet_id_fk` |
| `owner_id` | bigint | нет | владелец `ownerId` | ссылка → [owner](#t-owner) — `lab_order_owner_id_fk` |
| `vet_id` | bigint | нет | врач приёма `vetId` | ссылка → [staff](#t-staff) — `lab_order_vet_id_fk` |
| `service_code` | text | нет | анализ `serviceCode` | ссылка → [dict_service](#t-dict_service) — `lab_order_service_code_fk` |
| `submitted_at` | timestamptz | нет | отправить с `submittedAt` |  |
| `unclear_reason` | text | да | почему исход неизвестен `unclearReason` |  |
| `lab_number` | text | да | номер в лаборатории `labNumber` |  |
| `reject_reason` | text | да | причина отказа `rejectReason` |  |
| `result_id` | text | да | номер результата `resultId` |  |
| `result_file_id` | text | да | результат `result.fileId` |  |
| `result_file_name` | text | да | результат `result.fileName` |  |
| `result_content_type` | text | да | результат `result.contentType` |  |
| `result_size` | bigint | да | результат `result.size` |  |
| `result_added_at` | timestamptz | да | результат `result.addedAt` |  |
| `reviewed_by` | bigint | да | просмотрел `reviewedBy` | ссылка → [staff](#t-staff) — `lab_order_reviewed_by_fk` |
| `reviewed_at` | timestamptz | да | просмотрен `reviewedAt` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы:**
- `lab_order_visit_id_idx` — поиск по `visit_id`
- `lab_order_clinic_id_idx` — поиск по `clinic_id`
- `lab_order_pet_id_idx` — поиск по `pet_id`
- `lab_order_owner_id_idx` — поиск по `owner_id`
- `lab_order_vet_id_idx` — поиск по `vet_id`
- `lab_order_service_code_idx` — поиск по `service_code`
- `lab_order_reviewed_by_idx` — поиск по `reviewed_by`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-dict_species"></a>

## 33. `dict_species` — Вид животного — `DictSpecies`

Агрегат — [Вид животного · `DictSpecies`](model.md#dictspecies)

`version` — версия для оптимистической блокировки (ETag в API).

| Колонка | Тип | Пусто | Поле модели | Ограничения |
| --- | --- | --- | --- | --- |
| `code` | text | нет | код `id` | **первичный ключ** |
| `is_active` | boolean | нет | действует `status` |  |
| `title` | text | нет | название `title` |  |
| `sort_order` | integer | нет | порядок `sortOrder` |  |
| `description` | text | да | описание `description` |  |
| `valid_from` | date | да | действует с `validFrom` |  |
| `valid_to` | date | да | действует по `validTo` |  |
| `vaccination_interval_days` | integer | нет | интервал прививок, дней `vaccinationIntervalDays` |  |
| `version` | bigint | нет | — | версия записи, `DEFAULT 0` |

**Индексы и ограничения:**
- `dict_species_seed` — строки справочника: `INSERT INTO dict_species (code, title, sort_order, is_active, vaccination_interval_days) VALUES
  ('Dog', 'собака', 1, TRUE, 365),
  ('Cat', 'кошка', 2, TRUE, 365),
  ('Bird', 'птица', 3, TRUE, 180),
  ('Rodent', 'грызун', 4, TRUE, 180)
ON CONFLICT (code) DO NOTHING`

**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-outbox"></a>

## 34. `outbox` — служебная

События команд записываются в той же транзакции, что и агрегат, и потом отправляются (outbox). Колонки: `id` bigserial, `name` — имя события, `aggregate`, `aggregate_id`, `data` jsonb, `created_at`. Ещё одна служебная — `schema_migrations` (применённые миграции). Таблицы `impl/` — в миграциях с `-- impl:`, модель их не описывает.

[↑ к содержанию](#содержание)

<a id="t-journal"></a>

## `journal` — служебная

Журнал действий (`profile.yaml: journal: true`): каждая команда в своей транзакции пишет, кто (`actor_id`, `actor_role`), какой командой (`command`), над каким объектом (`aggregate`, `aggregate_id`), с каким итогом (`outcome`: `ok` или код отказа), что изменилось (`changes`: поле → было и стало), какие события (`events`) и что создано (`created`). Отказ по правилу — отдельной записью. Триггеры запрещают UPDATE, DELETE и TRUNCATE.

[↑ к содержанию](#содержание)

<a id="t-notifications"></a>

## 35. `notification` — служебная

Уведомления участникам ([правила](model.md#уведомления)) записываются в той же транзакции, что и изменения команды. Колонки: `id` bigserial — постоянный номер, `seq` — курсор (растёт при записи и при снятии), `recipient` — id участника, `event` — имя события, `text`, `link`, `key` — ключ для снятия, `withdrawn` — снято, `created_at`. Индексы: (`recipient`, `seq`) — «мои после курсора», (`key`) — снятие.

[↑ к содержанию](#содержание)

<a id="t-auth_session"></a>

## `auth_session` — служебная таблица сессий

Ключ сессии, данные и срок действия.

[↑ к содержанию](#содержание)

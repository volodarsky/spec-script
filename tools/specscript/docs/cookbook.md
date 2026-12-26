# Кукбук SpecScript: от идеи до сервиса на примере ветклиники

Короткие рецепты для тех, кто знакомится с плагином впервые. Каждый — на настоящем коде примера
[`examples/vetclinic`](../../../examples/vetclinic): ветклиника с филиалами и персоналом, владельцами и питомцами, записью
на приём, приёмом и прививками, счетами и оплатой. Всё, что здесь показано, проходит `npm run verify` примера:
сценарии, Go в памяти и на Postgres, HTTP.

Полное описание языка — по темам в [`docs/`](.): [модель](model.md), [выражения](cel.md), [чтение](reading.md),
[события](events.md), [сервис](service.md), [хранение](storage.md); все настройки профиля — в [README](../README.md).

**Содержание:**
1. [Как работать: агент, скиллы, пять команд](#1-как-работать-агент-скиллы-пять-команд)
2. [Новый проект](#2-новый-проект)
3. [Справочник](#3-справочник)
4. [Агрегат: статусы, образец, правила](#4-агрегат-статусы-образец-правила)
5. [Команда и её сценарии](#5-команда-и-её-сценарии)
6. [Создание: фабрика и «вместе с другим»](#6-создание-фабрика-и-вместе-с-другим)
7. [Ветки: один вызов — разные исходы](#7-ветки-один-вызов--разные-исходы)
8. [Кто выполняет: роли, участник, правило](#8-кто-выполняет-роли-участник-правило)
9. [Проверки ввода](#9-проверки-ввода)
10. [Связи и вызов команд другого агрегата](#10-связи-и-вызов-команд-другого-агрегата)
11. [Представления: списки для экранов](#11-представления-списки-для-экранов)
12. [Сводка: группы и итоги](#12-сводка-группы-и-итоги)
13. [События и уведомления](#13-события-и-уведомления)
14. [Таймеры](#14-таймеры)
15. [Внешняя система: правило в impl/](#15-внешняя-система-правило-в-impl)
16. [Вход: Keycloak](#16-вход-keycloak)
17. [Запуск сервиса](#17-запуск-сервиса)
18. [Изменение требований и миграции](#18-изменение-требований-и-миграции)
19. [Поиск контрпримеров](#19-поиск-контрпримеров)
20. [Что изменилось в поведении](#20-что-изменилось-в-поведении)
21. [Строгие формы сценариев: migrate strict](#21-строгие-формы-сценариев-migrate-strict)
22. [Сценарии через сервер: от матрицы до причины](#22-сценарии-через-сервер-от-матрицы-до-причины)

---

## 1. Как работать: агент, скиллы, пять команд

Модель и сценарии пишет агент (Claude Code или OpenCode) вместе с человеком, по скиллам плагина:

- **`specscript:new`** — новый проект: замысел → вопросы к бизнесу → части (каждая — сценарии, модель, код, `verify`);
- **`specscript:change`** — изменение требований: вопросы → «как я понял» → сценарии → модель → код.

Правило одно: **бизнес-правила не придумываются**. Пустая ячейка матрицы «статус × команда» — вопрос человеку.

Человек читает и утверждает `out/model.md` и `out/scenarios.md` (содержание — `out/README.md`), а не TypeSpec и Go.

**Как читать пример** (`out/scenarios.md`, `out/html/scenarios.html`). Каждый сценарий — карточка: ситуация («Счёт invoice_1: частично
оплачен»), кто что делает, **ожидаемый** исход — это ожидание сценария, а не результат запуска. Значение до действия помечено
источником: задано в сценарии, «из образца модели» (`@sample`, `@sampleFor`), «расчёт» (`@derived`); id, не заданный в
сценарии, — тоже из образца. Суммы — из копеек («1 400,01 ₽»), время — в поясе проекта, рядом записанное в сценарии.
«Расчёт» (указано / в событии / разница) показывается, только если модель связывает параметр с полем события; «Сравнить» —
соседний пример той же операции с противоположным исходом, где различается одно число (прочие различия перечислены).
У отказа — название ошибки (`@label`, иначе описание `/** */`, иначе код) и проверки модели с этим кодом; какая сработала,
книга не утверждает. Без `@label` видно имя из кода — так понятно, чего не хватает. Путь от правила к примеру: в
`model.md` у правила — «Где применяется» → действие → «Примеры» и «Отказы»; из примера — ссылка на правило в причине.
Страницы HTML открываются из папки без сети; точные данные сценария — в раскрывающемся блоке.

Пять команд (из корня проекта):

| Команда | Что делает |
| --- | --- |
| `npm run check` | модель → IR, прогон сценариев по модели, матрица «статус × команда», вопросы |
| `npm run render` | читаемый вид: `out/model.md`, `out/scenarios.md`, `out/api.md`, `out/schema.md` |
| `npm run gen` | Go: домен, Postgres, HTTP, события, тесты из сценариев, сервис (`go/app`) |
| `npm run evolve` | разница схемы и API с последней миграцией; `-- --write <имя>` — записать |
| `npm run verify` | всё вместе: тесты Go в памяти, на Postgres (Docker) и через HTTP, детерминизм |

Руками (агентом) пишется только `go/impl/` и `main`. Всё в `out/` и `go/**/zz_*` — сгенерировано.

## 2. Новый проект

В агенте: «сделай проект ветклиники по этому описанию» — скилл `specscript:new` спросит о бизнесе и создаст проект.
Вручную:

```
npx github:volodarsky/spec-script#npm-v<версия> init vetclinic vetclinic specdev/vetclinic
```

Появятся профиль, пустая модель, Go-модуль, `AGENTS.md` с правилами для агента и `go/cmd/<имя>/main.go`. Технические
решения — в [`profile.yaml`](../../../examples/vetclinic/profile.yaml):

```yaml
project:
  name: vetclinic
  module: specdev/vetclinic
  model: tsp/main.tsp
  timezone: Europe/Moscow        # «сегодня», конец дня, сроки — по Москве
  envPrefix: VET                 # переменные окружения сервиса: VET_DATABASE_URL, …

storage:
  kind: postgres
  keys: bigint                   # id — числа из базы; наружу — UUID у счёта (@idKey("uuid"))

events: { delivery: outbox, broker: kafka, source: vetclinic }
api: { kind: http, allowed: true }   # allowed — какие кнопки показать
journal: true                    # журнал действий: кто, что, было → стало
```

Роли — одно перечисление в [`tsp/main.tsp`](../../../examples/vetclinic/tsp/main.tsp):

```tsp
@label("Роль")
enum Actor {
  @label("владелец питомца") Owner,
  @label("администратор регистратуры") Receptionist,
  @label("врач") Vet,
  …
  @label("система") System,
}
```

## 3. Справочник

Одна строка — и справочник готов: таблица, команды «добавить / исправить / действует», список, права.
[`tsp/dictionaries.tsp`](../../../examples/vetclinic/tsp/dictionaries.tsp):

```tsp
/** Позиция прейскуранта — услуга клиники: осмотр, прививка, анализ. Цена — в копейках. */
@label("Услуга")
@dictionary("dict_service", Actor.Admin)     // таблица и кто ведёт
@codePattern("^[a-z][a-z0-9_]*$")
model PriceItem {
  @label("цена, коп.") price: Money;          // свои поля — полями модели; Money — копейки с единицей
}

/** Вид животного: коды задаёт модель, интервал прививок ведёт администратор. */
@dictionary("dict_species", Actor.Admin, SpeciesAttrs)
enum Species {
  @label("собака") @dictionaryValue(#{ vaccinationIntervalDays: 365 }) Dog,
  @label("кошка") @dictionaryValue(#{ vaccinationIntervalDays: 365 }) Cat,
  …
}
```

Деньги — всегда целые (копейки), с единицей на своём типе:

```tsp
/** Деньги — целые копейки. */
@unit("kopeck")
scalar Money extends int64;
```

Хранение то же (целое в Go, базе и JSON), а `check` до генерации ловит ошибки единиц: `self.total + self.tons`,
`self.total < self.usd`, запись веса в поле денег. Сложение и сравнение — одной единицы, умножение на число и `sum()`
её сохраняют, `self.tons * self.price / 100` (величина на величину, деление) — число без единицы, его можно записать
в поле `Money`. Вес в сотых тонны — `@unit("t") @scale(2) scalar Tons extends int64;` (docs/cel.md, «Единицы величин»).

В правилах строка справочника читается через ссылку:
`@ref(Species, "speciesRow") species: Species` и `speciesRow.vaccinationIntervalDays`.

## 4. Агрегат: статусы, образец, правила

Агрегат — запись с жизненным циклом. [`tsp/appointment.tsp`](../../../examples/vetclinic/tsp/appointment.tsp):

```tsp
@label("Статус записи")
enum AppointmentStatus {
  @label("заявка") Requested, @label("подтверждена") Confirmed, @label("пришёл") CheckedIn,
  @label("завершена") Completed, @label("отменена") Cancelled, @label("не пришёл") NoShow,
}

/** Запись питомца на приём к врачу филиала. Номер — «ПР-год-номер». */
@label("Запись на приём")
@aggregate
@initial(AppointmentStatus.Requested)
@terminal(AppointmentStatus.Completed, AppointmentStatus.Cancelled, AppointmentStatus.NoShow)
@terminalError(AppointmentClosed)                 // любая команда в конечном статусе — эта ошибка
@noDelete
@uniqueBy(#["vetId", "startsAt"], SlotTaken, "self.status in ['Requested', 'Confirmed', 'CheckedIn']")
@rule("clinicStaff", "actor.id in clinic.vetIds || actor.id in clinic.receptionistIds || …", "сотрудник филиала")
@rule("canSee", "actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || clinicStaff", "своя запись или персонал филиала")
@readGuard("canSee")                              // кто видит запись по id
@sample(#{ id: "appointment_1", number: "ПР-2026-00001", clinicId: "msk_center", petId: "pet_1", ownerId: "owner_1",
  vetId: "1001", startsAt: "2026-11-10T07:00:00Z", reason: "плановый осмотр" })
@sampleFor(AppointmentStatus.Cancelled, #{ cancelReason: "владелец передумал" })
@invariant("appt-cancel-reason", "(self.status == 'Cancelled') == has(self.cancelReason)")
model Appointment {
  @label("номер") @number("ПР-{yyyy}-{seq:5}") @unique(AppointmentNumberTaken) number: string;
  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("врач") @ref(Staff, "vet") vetId: string;
  @label("начало") startsAt: utcDateTime;
  @label("причина отмены") cancelReason?: string;
  …
}
```

- **Образец** (`@sample`, `@sampleFor`) — типичная запись в каждом статусе: в сценарии пишется только то, что важно.
- **Инвариант** проверяется после каждой команды и в каждом `given`.
- **Правило** (`@rule`) — условие с названием; в читаемом виде оно так и называется («сотрудник филиала»).

## 5. Команда и её сценарии

Команда — переход между статусами с проверками и эффектами:

```tsp
@commands(Appointment)
interface AppointmentCommands {
  @label("Подтвердить")
  @by(Actor.Receptionist)                                  // кто
  @from(AppointmentStatus.Requested)                       // из какого статуса
  @forbidden(AppointmentStatus.Confirmed, AlreadyConfirmed) // где явно нельзя — какая ошибка
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @guard("clinicStaff", NotClinicStaff)                    // правило бизнеса
  @to(AppointmentStatus.Confirmed)                          // куда
  @emits(AppointmentConfirmed)                              // событие
  Confirm(): void;

  /** Отменить: владелец — свою и не позже чем за 2 часа до начала; регистратура — в любое время до прихода. */
  @label("Отменить")
  @by(Actor.Owner, Actor.Receptionist)
  @from(AppointmentStatus.Requested, AppointmentStatus.Confirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @guard("actor.role != 'Owner' || self.ownerId == actor.id", NotYourAppointment)
  @guard("actor.role != 'Owner' || minutesBetween(now, self.startsAt) >= 120", CancelTooLate)
  @to(AppointmentStatus.Cancelled)
  @effect("cancelReason", "input.reason")                   // что меняется
  @emits(AppointmentCancelled)
  Cancel(@trim @nonEmpty(ReasonEmpty) reason: string): void;
}
```

Сценарии пишутся **раньше** модели — это источник истины. [`spec/appointment.scenarios.yaml`](../../../examples/vetclinic/spec/appointment.scenarios.yaml):

```yaml
  - id: appt/confirm
    section: confirm
    title: Регистратура подтверждает заявку — владельцу уведомление
    given:
      Appointment: { id: appointment_1, status: Requested }   # остальное — из образца
      Clinic: { status: Open, receptionistIds: ["1003"] }
      Pet: { id: pet_1, name: Рекс, status: Alive }
    when:
      Confirm: {}
      by: Receptionist
      as: "1003"                                              # кто именно (actor.id)
    then:
      Appointment: { status: Confirmed }
      events: [AppointmentConfirmed]
      notified: [{ to: owner_1, text: "Запись ПР-2026-00001 подтверждена: Центральный, Рекс", link: /appointments/appointment_1 }]

  - id: appt/cancel-owner-late
    section: cancel
    title: Позже чем за 2 часа владелец не отменяет
    given:
      Clinic: { status: Open }
      Appointment: { status: Confirmed, ownerId: owner_1 }
    when:
      Cancel: { reason: уезжаем }
      by: Owner
      as: owner_1
      at: 2026-11-10T08:30:00+03:00                           # время команды (now)
    then: { error: CancelTooLate }
```

На каждое решение — сценарий успеха и сценарий отказа. `npm run check` покажет матрицу: какие ячейки «статус ×
команда» решены, какие покрыты сценариями, какие — вопрос человеку.

### Наборы данных и таблицы примеров

В [оплате счёта](../../../examples/vetclinic/spec/invoice.scenarios.yaml) несколько отказов проверяет один и тот же регистратор.
Филиал и состав регистратуры общие. Статус счёта и сумма определяют результат, поэтому их видно в каждой строке:

```yaml
title: Счёт и оплата
sections:
  pay: { title: Оплата }
fixtures:
  reception:
    Clinic: { status: Open, receptionistIds: ["1003"] }
scenarios:
  - section: pay
    given:
      Invoice: { status: { $: status } }
      use: reception
    when:
      Pay: { method: Cash, amount: { $: amount } }
      by: Receptionist
      as: "1003"
    then: { error: { $: error } }
    examples:
      - { id: inv/overpay, title: Больше остатка заплатить нельзя, status: PartiallyPaid, amount: 200000, error: Overpayment }
      - { id: inv/pay-zero, title: Сумма платежа — больше нуля, status: Issued, amount: 0, error: AmountInvalid }
```

`fixtures` и `examples` можно использовать независимо:

- Набор — непустой фрагмент `given` в том же файле. `use: reception` вставляет его на место `use`. Можно дописать другие агрегаты. Повторно задавать тот же агрегат или `rules` нельзя. Вложенных `use` нет. Если нужны только общие данные, достаточно `given: { use: reception }` в обычном сценарии.
- В шаблоне с `examples` укажите действие и результат, а в каждой строке — полный `id` и `title`. При переводе существующих сценариев сохраните их id. Перестановка строк меняет порядок чтения, но сохраняет ссылки и имена тестов. При разных ролях и предпосылках отдельный сценарий часто понятнее таблицы.
- В шаблоне `{ $: amount }` заменяется **целым значением** ячейки. Число `0`, `false`, список и объект сохраняют свой тип, а `60.00` — точную запись для `@scale`. Можно подставить результат целиком: `then: { $: result }`, в строке — `result: { error: Overpayment }` или `result: { Invoice: { status: Paid, paid: 230000 }, events: [PaymentReceived, InvoicePaid] }`. Строки текста и имена ключей не интерполируются. Ячейки — данные, повторных подстановок в них нет.
- Все столбцы, кроме `id` и `title`, должны использоваться. Пропущенная ячейка и лишний столбец — ошибки. Поддерживаются `when`, `query` и `read`. Идентификаторы должны давать разные якоря и имена тестов: например, `inv/zero` и `inv-zero` конфликтуют.

`check` проверяет каждую строку отдельно. Ошибка исполнения относится к `id` строки; ошибка формы подставленного результата — к ячейке. В `out/scenarios.md` и HTML у каждой строки своя карточка: ситуация, действие, ожидаемый исход, исходные условия и точные данные. Для `inv/pay-zero` якорь — `sc-inv-pay-zero`, тест — `TestScenario_inv_pay_zero`.

### Несколько шагов: процесс одним сценарием

Когда важна последовательность — часть оплаты, отказ, остаток, чтение — пишите шаги вместо одного действия.
`given` один на сценарий; у каждого шага своё действие (`when`, `query` или `read`) и своё ожидание `then`:

```yaml
  - id: inv/pay-flow
    section: pay
    title: Оплата по частям с отказом посередине
    given:
      Invoice: { status: Issued }
      use: reception
    steps:
      - title: Часть картой
        when: { Pay: { method: Card, amount: 100000 }, by: Receptionist, as: "1003", at: 2026-11-10T10:45:00+03:00 }
        then: { Invoice: { status: PartiallyPaid, remaining: 130000 }, events: [PaymentReceived] }
      - when: { Pay: { method: Cash, amount: 200000 }, by: Receptionist, as: "1003" }
        then: { error: Overpayment }
      - when: { Pay: { method: Cash, amount: 130000 }, by: Receptionist, as: "1003", at: 2026-11-10T10:50:00+03:00 }
        then: { Invoice: { status: Paid, paid: 230000 }, events: [PaymentReceived, InvoicePaid] }
      - read: { Invoice: invoice_1, by: Receptionist }
        then: { Invoice: { status: Paid } }
```

- Шаг видит мир после прошлого шага. Каждый шаг — отдельный вызов и отдельная транзакция, как запрос клиента.
- Ожидаемый отказ (`then: { error: … }`) не останавливает сценарий: отказ ничего не записывает, следующий шаг видит
  мир до отказа.
- Ожидание шага — о нём самом: состояние записей после шага (перечисленные поля), `created`, `events`, `notified`,
  `withdrawn` — только этого шага.
- `by` и `as` — у каждого шага: так меняется участник. `at` можно не повторять — берётся время прошлого шага; время не
  идёт назад (ошибка формы с путём `steps.<n>.when.at`).
- id созданного в прошлом шаге пишите так же, как в `then.created`: `appointment_2`, `"1001"`.
- id из базы, выданный шагом с ожидаемым отказом (отказ вызванной команды, уникальность — после выдачи id), не
  возвращается — как в Postgres: следующее создание того же вида получает следующий id, и `check` просит указать его в
  `then.created`. Номер `@number` после такого отказа не предсказать (в памяти он возвращается, в Postgres — нет):
  `check` отвергает создание записи с номером после него — вынесите отказ в отдельный сценарий.
- `given.rules`, `use`, `section`, `title`, `why` — на весь сценарий; у шага может быть `title`. Подстановки
  `examples` работают и в шагах. Шагов — не меньше двух; один шаг — обычная запись.
- Если шаг дал не то, что ожидалось, сценарий останавливается на нём: сообщение называет шаг и путь
  (`steps.2.then.Invoice.status`).

Остальные инструменты видят шаги так же:

- Go-тест — один на сценарий, шаг — подтест «шаг N: операция» в том же хранилище (память, Postgres, `SPEC_VIA=http`);
  при ожидаемом отказе хранилище целиком сравнивается с тем, что было до шага (см. «Гарантии»).
- `parity` сверяет каждый шаг с Go; расхождение — «id (стенд, шаг N операция) путь: …», повтор — файл версии 3.
- `diff --base` сравнивает шаги по номеру; шаги после разошедшегося не сравниваются — с причиной.
  `explain` и `impact` называют шаг-пример: «id (шаг N)».
- Книга (`out/scenarios.md`, HTML): сценарий одной страницей — исходные условия один раз, оглавление шагов (действие, кто,
  когда, ожидание) и карточка каждого шага (якорь `sc-<id>.<N>`); исходное шага — по ожиданиям прошлых шагов.

Шаги нужны для процесса, где важен порядок и накопленное состояние. Отдельное правило по-прежнему лучше проверять
отдельным сценарием: его легче читать и точнее покрытие.

### Гарантии: что не меняется

**Отказ ничего не записывает** — это гарантия инструментов, писать её не нужно. У каждого ожидаемого отказа (одиночного,
шага, через `SPEC_VIA=http`) Go-тест сравнивает хранилище до и после: все записи всех видов (поля модели, без номера
версии строки), события outbox, уведомления и снятия. Не входят: журнал (отказ по правилу пишется в него по замыслу),
последовательности (id из базы и `@number` после отказа не возвращаются — см. шаги), действия `impl/` во внешних системах.
Сообщение — «после отказа изменилась запись Invoice invoice_1: paid = 100001, было 100000».

У успеха два необязательных ожидания — когда это бизнес-правило, а не «для полноты»:

```yaml
    then:
      Invoice: { status: Paid }
      events: [PaymentReceived, InvoicePaid]
      eventsInOrder: true          # порядок публикации важен потребителю
      unchanged:
        Invoice: [number, total]   # оплата не меняет номер и сумму счёта
        Clinic: all                # запись целиком
        others: true               # все записи, которых нет в then
```

- `unchanged.<Вид>` — список полей или `all` (поля модели и вычисляемые `@derived`). Несколько записей вида в данных —
  по id: `Invoice: { invoice_2: all, invoice_3: [paid] }`. `others: true` — все остальные записи (из `given` и созданные
  прошлыми шагами), кроме названных в `then.<Вид>` и в `unchanged`.
- «Как до действия»: у шага — как перед этим шагом. Поле не может быть и в `then.<Вид>`, и в `unchanged`; у запроса и
  чтения `unchanged` нет — они ничего не пишут. У отказа ключ разрешён, но ничего не добавляет к гарантии выше.
- `eventsInOrder: true` — имена в `then.events` (не меньше двух) в записанном порядке совпадают с порядком публикации
  (outbox) этого действия, включая события вложенных вызовов. Без ключа порядок не проверяется. Порядок доставки Kafka
  между разными ключами не обещается.

Где видно:

- `check` — по симулятору: «then.unchanged: Invoice.total = 230001, было 230000», «then.events: порядок [B, A], ожидался
  [A, B] (eventsInOrder)»; у шага — с номером шага.
- Go-тест — то же по хранилищу: «then.unchanged: Invoice invoice_1.total = 230001, было 230000», «события в порядке
  [InvoicePaid PaymentReceived], ожидался [PaymentReceived InvoicePaid] (eventsInOrder)».
- `parity` сравнивает с симулятором всё: записи, события по порядку, уведомления — и у отказа. Запись, которую Go
  создал, но не вернул созданной (при отказе — любая новая), — расхождение `stray`: «… stray[0]: отсутствует →
  "Invoice:invoice_2"».
- `diff --base`: изменение наблюдения, нарушающее гарантию сценария в текущей модели, — строкой «нарушена гарантия
  сценария: …» (в JSON — `observations.changed[].guarantees`). `explain` — у примера «гарантии: …»
  (`scenarios[].guarantees`).
- Книга: «Не меняется» (вид, поля или «вся запись», «Остальные записи») и «События — в этом порядке» вместо «События в
  записи сценария».

## 6. Создание: фабрика и «вместе с другим»

**Фабрика** — команда создаёт агрегат своего вида (записаться из приложения):

```tsp
  @label("Записаться")
  @by(Actor.Owner)
  @factory(#{})
  @guard("input.ownerId == actor.id", NotYourRecord)       // …и ещё проверки: владелец активен, питомец жив, филиал работает
  @guard("pet.ownerId == input.ownerId", NotYourPet)       // связь по параметру: @ref(Pet, "pet") petId
  @guard("input.vetId in clinic.vetIds", NotClinicVet)
  @guard("input.startsAt > now", StartsInPast)
  @branch(#{ to: AppointmentStatus.Requested, set: #{ clinicId: "input.clinicId", petId: "input.petId", ownerId: "input.ownerId",
    vetId: "input.vetId", startsAt: "input.startsAt", reason: "input.reason" }, emits: #["AppointmentRequested"] })
  Request(@ref(Clinic, "clinic") clinicId: string, @ref(Pet, "pet") petId: string, @ref(Owner, "owner") ownerId: string,
          @ref(Staff, "vet") vetId: string, startsAt: utcDateTime, @trim @nonEmpty(ReasonEmpty) reason: string): void;
```

**Вместе с другим** — приём начинается по записи; ссылка на созданный приём пишется в запись (`backlink`):

```tsp
  @label("Начать приём")
  @by(Actor.Vet)
  @from(AppointmentStatus.CheckedIn)
  @keepStatus
  @guard("!has(self.visitId)", VisitAlreadyStarted)
  @creates(Visit, VisitStatus.InProgress, #{ backlink: "visitId", emits: #["VisitStarted"],
    set: #{ appointmentId: "self.id", petId: "self.petId", ownerId: "self.ownerId", vetId: "actor.id", startedAt: "now" } })
  StartVisit(): void;
```

**По условию** — при завершении приёма счёт выставляется, только если были услуги
([`tsp/visit.tsp`](../../../examples/vetclinic/tsp/visit.tsp)):

```tsp
  @branch(#{ to: VisitStatus.Completed, invokes: #[#{ command: "appointment.CompleteVisit" }], emits: #["VisitCompleted"],
    creates: #{ aggregate: "Invoice", status: InvoiceStatus.Issued, when: "size(self.serviceCodes) > 0", backlink: "invoiceId",
      emits: #["InvoiceIssued"],
      set: #{ visitId: "self.id", lines: "services.map(s, {'serviceCode': s.id, 'title': s.title, 'price': s.price})",
        total: "sum(services.map(s, s.price))", paid: "0", payments: "[]", issuedAt: "now" } } })
  Complete(): void;
```

В сценарии созданное — в `then.created: { Invoice: { … } }`; «ничего не создано» — `created: {}`.

## 7. Ветки: один вызов — разные исходы

Оплата счёта: вся сумма — «оплачен», часть — «частично оплачен»
([`tsp/invoice.tsp`](../../../examples/vetclinic/tsp/invoice.tsp)):

```tsp
  @label("Принять оплату")
  @by(Actor.Receptionist, Actor.Manager)
  @from(InvoiceStatus.Issued, InvoiceStatus.PartiallyPaid)
  @forbidden(InvoiceStatus.Paid, AlreadyPaid)
  @guard("clinicDesk", NotClinicStaff)
  @guard("input.method != 'Insurance'", UseInsurancePayment)
  @guard("self.paid + input.amount <= self.total", Overpayment)
  @effect("paid", "self.paid + input.amount")                 // общее для всех веток
  @effect("payments", "self.payments + [{'method': input.method, 'amount': input.amount, 'paidAt': now}]")
  @emits(PaymentReceived)
  @branch(#{ when: "self.paid + input.amount == self.total", to: InvoiceStatus.Paid, emits: #["InvoicePaid"] })
  @branch(#{ to: InvoiceStatus.PartiallyPaid })
  Pay(@label("способ") method: PaymentMethod, @label("сумма, коп.") @atLeast(1, AmountInvalid) amount: int64): void;
```

Все выражения ветки считаются по состоянию **до** команды. Каждая ветка — свой сценарий
([`spec/invoice.scenarios.yaml`](../../../examples/vetclinic/spec/invoice.scenarios.yaml): `inv/pay-part`, `inv/pay-rest`).

## 8. Кто выполняет: роли, участник, правило

- `@by(...)` — роли. Не та роль — `ActorNotAllowed` (403).
- `actor.id` — кто именно; в сценарии — `as:`. Сотрудник — запись модели, поэтому `@participant`
  ([`tsp/staff.tsp`](../../../examples/vetclinic/tsp/staff.tsp)): `@effect("ownerId", "actor.id")` пишет ссылку на него.
- Повторяющееся условие — `@rule` с названием: `clinicStaff`, `canSee`.
- Что выбрать для формулы с названием (docs/model.md, «Значение команды»):
  условие агрегата для нескольких команд и представлений — `@rule`; значение записи, которое видно в API и считается
  только по её полям, — `@derived` (`remaining`); вычисление одной команды, зависящее от ввода, — `@let`
  ([`Invoice.Pay`](../../../examples/vetclinic/tsp/invoice.tsp): `accepted` — принятая сумма для поля, платежа и события);
  внешняя система, алгоритм, запрос по многим агрегатам — `impl/`.
- Видимость записи по id — `@readBy` (роли) и `@readGuard` (условие): чужая запись для владельца — 404.

## 9. Проверки ввода

Проверки формы — на параметре, правила бизнеса — в `@guard`:

```tsp
  OpenClinic(
    @matches("^[a-z][a-z0-9_]*$", ClinicCodeInvalid) code: string,   // выражение (RE2)
    @trim @nonEmpty(NameEmpty) name: string,                        // без пробелов по краям, не пусто
    @trim address: string,
    @matches("^\\+7[0-9]{10}$", PhoneInvalid) phone: string
  ): void;

  Prescribe(                                                        // подписи параметров (@label) опущены
    @trim @nonEmpty(DrugEmpty) drug: string,
    @trim @nonEmpty(DosageEmpty) dosage: string,
    @atLeast(1, DaysInvalid) days: int32                            // число — не меньше 1
  ): void;
```

Есть ещё `@atMost`, `@oneOf`, `@lower`, `@lowerAscii`.

## 10. Связи и вызов команд другого агрегата

- `@ref(Clinic, "clinic") clinicId` — ссылка: в выражениях — `clinic.name`, `clinic.vetIds`.
- `@refs(Staff, "vets") vetIds: string[]` — список ссылок.
- `@hasMany("appointments", Appointment, "petId")` — обратная связь: все записи питомца.

Команда может вызвать команды связанных агрегатов в той же транзакции. Смерть питомца отменяет его будущие записи
([`tsp/pet.tsp`](../../../examples/vetclinic/tsp/pet.tsp)):

```tsp
  @label("Отметить смерть")
  @by(Actor.Vet, Actor.Receptionist)
  @from(PetStatus.Alive)
  @transactional
  @branch(#{ to: PetStatus.Deceased, set: #{ diedOn: "date(now)" }, emits: #["PetDied"],
    invokesEach: #{ command: "appointments.CancelForDeceased", when: "item.status in ['Requested', 'Confirmed']" } })
  MarkDeceased(): void;
```

`CancelForDeceased` — `@internalCommand` с `@by(Actor.System)`: вызванная команда выполняется от имени системы.

## 11. Представления: списки для экранов

```tsp
@views(Invoice)
interface InvoiceViews {
  /** Счета владельца, последние первыми: ему — все, регистратуре и управляющему — счета своего филиала. */
  @label("Мои счета")
  @by(Actor.Owner, Actor.Receptionist, Actor.Manager)
  @guard("actor.role != 'Owner' || input.ownerId == actor.id", NotYourRecord)   // до выборки
  @filter("self.ownerId == input.ownerId && canSee")                              // на каждую запись; canSee — то же правило, что у чтения по id
  @orderBy("-issuedAt")
  @page(20, 100)                                    // страницами: after (курсор) и limit
  @sortable("issuedAt", "total")                    // порядок по выбору клиента: ?sort=-total
  InvoicesOfOwner(ownerId: string): Invoice[];

  @label("К оплате")
  @by(Actor.Receptionist, Actor.Manager)
  @guard("clinicDesk", NotClinicStaff)                // чужому филиалу — отказ, а не пустой список
  @filter("self.clinicId == input.clinicId && self.status in ['Issued', 'PartiallyPaid']")
  @orderBy("issuedAt")
  @count                                            // счётчик: GET …/count
  UnpaidInvoices(@ref(Clinic, "clinic") clinicId: string): Invoice[];
}
```

Сценарий представления — `query` и `then: { ids: [...] }`; сортировка — `sort: "-total"`. Поля только для чтения
(`@derived("remaining", "self.total - self.paid", "к оплате, коп.")`) видны в ответе API и проверяются в `then`.

**Поиск по словам** — каждое слово запроса есть в тексте, порядок и регистр не важны («0001 иванов»); в Postgres —
целиком в базе ([`tsp/owner.tsp`](../../../examples/vetclinic/tsp/owner.tsp)):

```tsp
  @label("Поиск владельца")
  @by(Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @filter("words(input.q).all(w, (self.name + ' ' + self.phone).lower().contains(w))")
  @orderBy("name")
  @page(20, 100)
  FindOwners(@label("запрос") @trim @nonEmpty(QueryEmpty) q: string): Owner[];
```

**Порядок по полю связанной записи** — расписание дня по ФИО врача, у врача — по времени:

```tsp
  @orderBy("vet.name", "startsAt")
  @project(#{ number: "self.number", startsAt: "self.startsAt", status: "self.status", petName: "pet.name", vetName: "vet.name", ownerPhone: "owner.phone" })
  ClinicDay(@ref(Clinic, "clinic") clinicId: string, day: plainDate): AppointmentSlot[];
```

## 12. Сводка: группы и итоги

```tsp
@label("Выручка за месяц")
model RevenueRow { month: string; invoices: int64; billed: int64; collected: int64; }

  @label("Выручка филиала по месяцам")
  @by(Actor.Manager, Actor.Admin)
  @guard("actor.role == 'Admin' || clinicManager", NotClinicStaff)
  @filter("self.clinicId == input.clinicId && self.status in ['Issued', 'PartiallyPaid', 'Paid']")
  @groupBy("month(self.issuedAt)")
  @totals(#{ invoices: "count()", billed: "sum(self.total)", collected: "sum(self.paid)" })
  ClinicRevenue(@ref(Clinic, "clinic") clinicId: string): RevenueRow[];
```

Ключи и итоги могут быть выражениями над правилами и связями: `"vet=visit.vetId"`,
`"band=self.total < 100000 ? 'до 1000 ₽' : 'от 1000 ₽'"`, `sum(self.total - self.paid)`, `count(self.paid < self.total)`,
`median(self.daysToPay)`, `avgWeighted(значение, вес)`; отрезки — `day`, `week`, `month`, `quarter`, `year`. Где всё
переводится в SQL — сводку считает база, иначе Go (связи — пачкой); результат одинаковый. Сценарий — `then: { rows: [...] }`.

## 13. События и уведомления

Событие уходит наружу (outbox → Kafka); «кому и о чём сообщить» — правило модели на событии:

```tsp
@event
@label("Запись подтверждена")
@notify(#{ to: "event.ownerId", key: "'appt:' + event.appointmentId", link: "'/appointments/' + event.appointmentId",
  text: "'Запись ' + event.number + ' подтверждена: ' + clinic.name + ', ' + pet.name" })
model AppointmentConfirmed { appointmentId: string; number: string; @ref(Clinic, "clinic") clinicId: string;
  @ref(Pet, "pet") petId: string; ownerId: string; startsAt: utcDateTime; }

@event
@label("Питомец пришёл")
@unnotify(#{ key: "'appt:' + event.appointmentId" })     // напоминание больше не нужно — снять
model AppointmentCheckedIn { appointmentId: string; number: string; clinicId: string; petId: string; vetId: string; }
```

Поля события заполняются по именам из агрегата и параметров. Значение, которого нет ни в агрегате, ни в параметрах, — `@eventField`
на команде: `@eventField(PaymentReceived, "amount", "coversRest ? self.total - self.paid : input.amount")` (принятая сумма, а не внесённая).
Выражение считается как `@effect` — по состоянию до команды; только для событий о самом агрегате. В сценарии — `then.events`
(данные — `events: [{ PaymentReceived: { amount: 130000 } }]`), `then.notified`, `then.withdrawn`.
Доставка (push, SMS) — в `impl/`; список уведомлений участника — `GET /notifications`.

## 14. Таймеры

Команда-таймер и представление «кому пора» — в модели, проход генерируется:

```tsp
  @label("Напомнить")
  @by(Actor.System)
  @timer(#{ view: "DueReminders", every: "minute" })       // или every: "day", at: "10:00"
  @from(AppointmentStatus.Confirmed)
  @keepStatus
  @guard("!has(self.remindedAt)", AlreadyReminded)
  @guard("minutesBetween(now, self.startsAt) <= 1440", TooEarlyToRemind)
  @effect("remindedAt", "now")
  @emits(AppointmentReminder)
  Remind(): void;

  @label("Пора напомнить")
  @by(Actor.System)
  @filter("self.status == 'Confirmed' && !has(self.remindedAt) && minutesBetween(now, self.startsAt) <= 1440")
  @orderBy("startsAt")
  DueReminders(): Appointment[];
```

`domain.RunTimers` запускает все проходы по расписанию (его зовёт `go/app`), `domain.TimerAppointmentRemind` — один проход
(тест — [`go/impl/timers_test.go`](../../../examples/vetclinic/go/impl/timers_test.go)).

## 15. Внешняя система: правило в impl/

Страховая подтверждает сумму покрытия — правило в модели, запрос к страховой — в `impl/`:

```tsp
/** Страховая компания подтверждает, что покрывает эту сумму по полису (запрос к страховой — в impl/). */
@externalRule
op insuranceCovers(invoice: Invoice, policyNumber: string, amount: int64): boolean;

  @guard("insuranceCovers(self, input.policyNumber, input.amount)", InsuranceDenied)
  PayByInsurance(…): void;
```

```go
// go/impl/effects.go — реализация порта Rules
func (r rules) InsuranceCovers(ctx context.Context, invoice *domain.Invoice, policyNumber string, amount int64) (bool, string, error) {
	return r.ins.Covers(ctx, policyNumber, invoice.ID, amount)
}
```

В сценарии правило — заглушка: `given: { rules: { insuranceCovers: false } }` (сценарий `inv/insurance-denied`).

Нужен не ответ «да/нет», а посчитанное значение — та же `@externalRule` с результатом-моделью:
[Расчёт в impl/](model.md#расчёт-в-impl).

## 16. Вход: Keycloak

Схемы входа — в профиле; проверка токенов, вход через сервис и поиск участника генерируются:

```yaml
api:
  auth:
    staff:                                  # сотрудники: логин в Keycloak — табельный номер
      kind: oidc
      issuer: env:VET_STAFF_ISSUER
      login: { clientId: env:VET_STAFF_CLIENT_ID, clientSecret: env:VET_STAFF_CLIENT_SECRET, redirect: env:VET_STAFF_REDIRECT_URL }
      id: { claim: preferred_username }
      active: [Active]                      # уволенный — 403
      roles: { field: position, claim: realm_access.roles, map: { vetclinic-admin: Admin } }
    owners:                                 # владельцы — по телефону, свой realm
      kind: oidc
      issuer: env:VET_OWNER_ISSUER
      id: { claim: phone_number, view: Owner.OwnerByPhone }
      role: Owner
    dev: { kind: headers, enabled: env:VET_DEV_HEADERS }   # заголовки — только для разработки
```

Подробно — [docs/service.md](service.md#вход-apiauth-oidc-oauth2).

## 17. Запуск сервиса

База, миграции, API, вход, Kafka и таймеры собирает сгенерированный `go/app`; `main` выбирает только своё
([`go/cmd/vetclinic/main.go`](../../../examples/vetclinic/go/cmd/vetclinic/main.go)):

```go
cfg, err := app.FromEnv(os.Getenv)          // VET_DATABASE_URL, VET_HTTP_ADDR, VET_KAFKA_BROKERS, …
if err == nil {
	err = app.Run(ctx, log, cfg, impl.Effects(), app.Options{})
}
```

API — под префиксом `api.basePath: /api/v1` (в OpenAPI — `servers`); экраны SPA — `app.Options.Root` на «/», заголовки
безопасности — `app.Options.Wrap`.

Клиент веб-кабинета — `api.ts: { dir: web/src/api }` в профиле: типы, функция на каждую операцию, ошибки с текстом для
экрана и подписи модели ([`web/src/api`](../../../examples/vetclinic/web/src/api)); с `reactQuery: true` — хуки TanStack Query.
Подробно — [клиент TypeScript](service.md#клиент-typescript-apits). На нём — [веб-кабинет регистратуры](../../../examples/vetclinic/web) (React, TanStack Query): расписание, карточка
записи с кнопками из `allowed`, поиск владельца, запись на приём, оплата счетов; e2e — Playwright.
Свой вход, обработчики событий, свои маршруты и задачи — `app.Options{Actor, Subscribers, Routes, Background, Setup}`.
Подписи модели для выгрузок и экранов — `domain.CommandLabel`, `domain.Fields(...)`, `.Label()` у перечислений;
значение перечисления по именам строками (выгрузка, журнал) — `domain.EnumLabel("AppointmentStatus", "Requested")`, роли —
`domain.EnumLabel("Actor", "Owner")`; нет подписи — само значение.

## 18. Изменение требований и миграции

В агенте: «отменять неподтверждённую заявку, когда её время прошло» — скилл `specscript:change` задаст вопросы, перескажет,
допишет сценарии, затем модель. После модели:

```
npm run gen
npm run evolve                       # что изменилось в схеме и API
npm run evolve -- --write expire     # migrations/00NN_expire.sql + снимок
npm run verify
```

Если `evolve` спрашивает (новое обязательное поле, несовместимое изменение API), ответ — в `migrations/next.yaml`:
`backfill: { Deal.level: "0" }`, `api: { breaking: ["…"] }`. Миграции применяются init-контейнером из `migrations/`
(или из сервиса при `storage.migrations.embed`).

## 19. Поиск контрпримеров

Сценарии `Invoice.Pay` проверяют записанные суммы: часть, остаток, сдача в допуске, переплата сверх допуска. А если
регистратор внесёт сумму больше счёта на копейку? Писать сценарий на каждое число не нужно — `explore` переберёт
соседние входы сам и проверит гарантии модели (инварианты, `@ensures`, «ни одна ветка не подошла»):

```
npx specscript explore --command Invoice.Pay
```

На ветклинике находок нет. Чтобы увидеть, как выглядит находка, посеем ошибку: переплата идёт в учёт целиком
(`@let("accepted", …)` — внесённое вместо принятого) и уберём сценарии сдачи (`inv/pay-change*`) — `check` проходит:

```
✖ inv/pay-part: инвариант Invoice.inv-no-overpay: self.paid <= self.total
  отличия от сценария: сумма: 2 300,01 ₽ вместо 1 000 ₽
  действие: Pay {"method":"Card","amount":230001} — Receptionist (1003), 10.11.2026 10:45
  модель: нарушен Invoice.inv-no-overpay
  ещё входов с той же гарантией: 197
    # черновик explore: инвариант Invoice.inv-no-overpay: self.paid <= self.total
    # решение — человека: правило (сценарий отказа или успеха), ошибка модели или ошибка кода; then — по решению
    - id: inv/pay-part~explore-1
      …
      when:
        Pay: { method: Card, amount: 230001 }
        …
      then: {}
```

Сумма сокращена до ближайшей к сценарию, где инвариант нарушен (счёт 2 300 ₽ + 1 коп.). Дальше — как с пустой ячейкой
матрицы: **вопрос человеку**. Правило «сдача сверх счёта не идёт в учёт» есть — значит, ошибка модели: исправить
`accepted` и добавить черновик как сценарий с `then` по правилу. `--save pay.json` сохранит находку, `--replay pay.json`
проверит исправление тем же входом.

Ещё три вопроса к тому же действию:

- `--postgres` — работает ли так же код: те же входы, цепочки и участники — в Go (память и Postgres). Так находится,
  например, что Go принимает оплату от управляющего **чужого** филиала (участник — «посторонний»), или после возврата
  (`Pay → Refund → Pay`) отвечает не тем отказом — то, чего нет ни в одном сценарии.
- Сценарий с шагами (`inv/pay-flow`) — каждый шаг-команда ищется в мире после прошлых шагов: «шаг 2: …».
- `--mutants` — достаточно ли сценариев: для мутации, которую ни один сценарий не убил, — вход, который её отличает.
  Граница «сумма покрытия ≥ 1 коп.» (`cmp:Invoice.PayByInsurance.@guard#1:0`, `>=` → `>`): на 0,01 ₽ модель выполняет,
  мутант отказывает `AmountInvalid` — черновик `inv/insurance~mutant-1` с суммой 1 закроет пробел. Мутация, которую
  не отличил ни один вход (`cmp:Invoice.Pay.@effect.paid:0`), — кандидат в `equivalent` в `mutations.yaml`; причину
  пишет человек.

**Свойство двух видов.** Инвариант счёта не видит приёма, а инвариант записи — питомца. Проверим предположение «у умершего
питомца нет действующих записей»:

```
npx specscript explore --command Pet.MarkDeceased \
  --property "Appointment: pet.status == 'Alive' || self.status in ['Cancelled', 'Completed', 'NoShow']"
```

```
✖ appt/pet-died-in-visit: свойство Appointment: pet.status == 'Alive' || …
  исходные данные:
    Запись на приём 1: статус — пришёл, питомец — 1
    Питомец 1: статус — жив
  действие: MarkDeceased {} — Vet, 10.11.2026 10:10
  после шага 1:
    Запись на приём 1: статус — пришёл, питомец — 1
    Питомец 1: статус — умер
```

Здесь права модель: сценарий `appt/pet-died-in-visit` прямо говорит, что начатый приём не отменяется. Неверным было
предположение: в свойство нужно добавить `'CheckedIn'`. Поэтому свойство сначала согласуют с человеком, а находка —
вопрос, а не ошибка.

Согласованное свойство записывают в `spec/properties.yaml` (`id`, `title`, `property`; это — в
[ветклинике](../../../examples/vetclinic/spec/properties.yaml)) — дальше его проверяет каждый
`npm run verify`, и там нарушение — уже ошибка. На большой модели область поиска задаёт `commands` (README, «Объём и предел
времени»).

`explore` ничего не меняет в проекте и, кроме согласованных свойств, не входит в `verify`: это исследование. Находки — вопросы, сценарии по ним
пишутся только после решения человека (скилл `specscript:change`).

## 20. Что изменилось в поведении

Правило поменялось — что это значит для регистратуры? Пусть страховкой разрешили переплачивать до 50 ₽
(`PayByInsurance`: `self.paid + input.amount <= self.total + 5000`). Ни один сценарий не стоит на этой границе —
сравнение одних сценариев ответит «различий: 0». `diff` сравнивает обе версии ещё и на соседних входах (как
`explore`) и собирает всё на одной странице:

```
npx specscript diff --base HEAD --page diff.html
```

```
Соседние входы (seed 1, до 60 на сценарий, цепочки до 3): команд 1, последовательностей 720, различий: 2
  Invoice.PayByInsurance — от inv/insurance
    отличия от сценария: сумма покрытия: 2 300,01 ₽ вместо 1 500 ₽
    база: отказ Overpayment
    текущая: нарушен Invoice.inv-no-overpay
По командам: 1
  Оплатить страховкой (Invoice.PayByInsurance)
    Проверки
      было: оплачено, коп. + сумма покрытия, коп. ≤ сумма, коп. — иначе Overpayment
      стало: оплачено, коп. + сумма покрытия, коп. ≤ сумма, коп. + 5000 — иначе Overpayment
Ограничения анализа:
  Invoice.PayByInsurance: ответ правила insuranceCovers задаёт код агента (impl/) — … сравнение условное
  Соседние входы — выборка (…): «различий нет» не доказывает, что их нет
```

На странице `diff.html` — то же для человека: версии (база и рабочая копия, коммиты, ссылка на книгу), по команде
«Что изменилось» словами модели (подписи правил, суммы в рублях; выражения CEL — в раскрывающемся блоке), «Как
изменилось поведение» (сценарии и соседние входы: было → стало), затронутые сценарии и ограничения анализа. Здесь
ответ неприятный: переплата страховкой нарушает инвариант «оплачено не больше суммы» — правило надо согласовать с
инвариантом (вопрос человеку).

Чтобы увидеть и остальное — зависимости, нарушения гарантий, недостающие примеры, — соберите сводку:

```
npx specscript diff --base HEAD --report-dir artifacts/rule
```

В `artifacts/rule/report.html` у каждого числа указана команда, которая его даёт. Если сценарии после изменения не
проходят, раздел «Каких примеров нет» назовёт их, а не покажет ноль.

Чего страница `diff.html` **не** говорит:

- **почему** поменялось поведение. Если у команды изменённых частей несколько, какая дала различие, не утверждается;
  «Почему так» из сценария — слова автора, показаны отдельно от результата сравнения;
- что код агента (`impl/`) ответит на новых аргументах — правило с ответом из кода сравнивается условно;
- что различий нет вообще — соседние входы выборка (`--seed`, `--budget`), сравнивается модель, не Go.

Поменялась только подпись — страница скажет «только подписи и описания: поведение не меняется» и не будет искать
входы. Модель перестала определять результат (пустая клетка, ни одна ветка не подошла) — «Не определено: стало в
текущей версии» — это вопрос человеку, а не различие. `--inputs scenarios` — быстрый режим, только сценарии.

## 21. Строгие формы сценариев: migrate strict

До 1.17 две записи сценария были допустимы, хотя двусмысленны: момент `at: "2026-03-05"` у операции без часов (ни на
что не влияет) и пропущенное обязательное поле, которое HTTP отклонит, а прямой вызов примет нулём. С 1.17 обе —
ошибки `check` (`scenario.moment`, `scenario.http-input`). Сценарии, написанные раньше, переводит одна команда:

```bash
npx specscript migrate strict          # что изменится и проверка перехода; файлы не меняются
```

```text
Строгие формы сценариев (1.17): момент — RFC 3339 с поясом; вход — как его примет HTTP
  spec/main.scenarios.yaml:12  read-date: read.at — 2026-03-05 → 2026-03-05T00:00:00+03:00
  spec/main.scenarios.yaml:30  number: when.Mix.n — — → 0
Проверка перехода: check — пройдена: сценариев 7/7 (до правки входов 6/7)
Записать: npx specscript migrate strict --write
```

`--write` записывает только эти значения (кавычки, комментарии и форма файла — как были): дата → полночь в поясе
проекта, время без пояса → тот же час с поясом, пропущенное поле → явное нулевое значение (`n: 0`, `tag: ""`,
`ids: []`), и прямой вызов и HTTP получают одно и то же. Из `profile.yaml` убираются ключи 1.16 `adopt` и
`api.scenarioInputs`. Если нулевого значения нет (ссылка, дата, перечисление) — это вопрос человеку
(`migrate.question`): какое значение верно, решает он, и `--write` ничего не пишет, пока вопрос не закрыт.

---

Дальше — по темам: [модель](model.md) · [выражения](cel.md) · [чтение](reading.md) · [события](events.md) ·
[сервис](service.md) · [хранение](storage.md) · [журнал изменений](../CHANGELOG.md).

## 22. Сценарии через сервер: от матрицы до причины

`check` и тесты Go проверяют модель и код внутри процесса. `e2e` проверяет то, что получит пользователь: собранный сервер, сеть, базу, вход, брокер и экраны. Полное описание — в [e2e.md](e2e.md).

```bash
npx specscript e2e --events --report-dir artifacts/kafka
npx specscript e2e --auth oidc --report-dir artifacts/keycloak
npx specscript e2e --ui web/e2e/scenarios.ts --report-dir artifacts/ui
npx specscript e2e --merge artifacts/kafka --merge artifacts/keycloak --merge artifacts/ui --report-dir artifacts
```

Пример разбора. В `artifacts/e2e.html` у `inv/pay-part` в столбцах «сеть + Kafka» и «сеть + Keycloak» стоит «прошёл», а в столбце «экраны» — «не совпал».

1. Раскройте ячейку. Не совпало одно ожидание: `остаток (экран): ожидалось 1 300,00 ₽, получено 2 300,00 ₽`. Ответ сервера, база и outbox подтверждены.
2. Значит, данные верны, а ошибается экран. Там же — снимок экрана.
3. Ссылка `spec/invoice.scenarios.yaml:37` ведёт к сценарию: остаток после оплаты — 130000 копеек.
4. Исправьте экран, соберите его и повторите один сценарий командой из ячейки: `npx specscript e2e --ui web/e2e/scenarios.ts --scenario inv/pay-part`.

Если не совпала база, начните с `specscript check`. Если не совпало только чтение через API, смотрите права на чтение и вычисляемые поля.

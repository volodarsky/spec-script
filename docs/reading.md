# Чтение: время, правила, видимость, представления

Кто что видит: агрегат по id, списки для экранов, кнопки.

## Время: момент, время команды, сроки

```tsp
closedAt?: utcDateTime;                                          // момент: timestamptz в базе, RFC 3339 в API
@effect("closedAt", "now")                                       // время команды
@effect("deadlineAt", "endOfDay(addWorkDays(date(now), 15))")    // срок — конец рабочего дня по поясу проекта
@filter("has(self.deadlineAt) && self.deadlineAt < now")         // now в представлении — время запроса
```

- **Момент в домене — строка в UTC до секунды** (`2026-11-03T07:00:00Z`): так моменты сравниваются (`<`, `==`) одинаково
  в Go, симуляторе и JSON. В базе — `timestamptz`, в API — RFC 3339: на входе принимается любой пояс
  (`2026-11-03T10:00:00+03:00`) и приводится к UTC, доли секунды отбрасываются.
- **`now`** — время команды (в представлении — запроса); одно на всю команду. В Go его дают часы сервиса (`Service.SetClock`,
  по умолчанию — системные), в сценарии — `at:` рядом с `by` (`at: 2026-11-03T10:00:00+03:00`); без `at` — одно время для всех
  сценариев (2026-01-01T09:00:00+03:00). `at` — момент с поясом: дата, время (секунды и их доли — по желанию), `Z` или
  `±ЧЧ:ММ`; дата без времени, время без пояса, несуществующая дата или смещение — ошибка сценария (`when.at`, `query.at`,
  `read.at`).
- **Пояс проекта** — `profile.yaml: project.timezone: Europe/Moscow` (по умолчанию UTC): `date(момент)` — дата в этом поясе,
  `startOfDay(дата)` и `endOfDay(дата)` — моменты 00:00:00 и 23:59:59 этого дня. Момент с датой сравнивается только через `date()` — иначе ошибка модели.
- **Длительность** — `minutesBetween(a, b)`: полных минут от момента `a` до `b` (61 секунда — 1 минута; `b` раньше — отрицательное):
  `set: #{ overdueMinutes: "minutesBetween(self.deadlineAt, now)" }`.
- **Время суток** — `atTime(дата, "ЧЧ:ММ")`: это время дня в поясе проекта (с 1.42.0). Время пишется строкой прямо в выражении.
  `now >= atTime(date(now), '07:00') && now < atTime(date(now), '22:00')` в книге читается «с 07:00 до 22:00». В день перевода
  часов время, которое бывает дважды, — первое, а которого нет — на столько же позже (02:30 → 03:30).
- **Через столько-то минут** — `addMinutes(момент, n)`, `n` бывает отрицательным: `set: #{ nextTryAt: "addMinutes(now, 10)" }` (с 1.42.0).
- **Сроки в месяцах** — `addMonths(дата, n)`: календарные месяцы, `n` бывает отрицательным (с 1.53.0). День сохраняется, а если такого
  в месяце нет — последний его день: 31 января + 1 месяц = 28 (29) февраля. «Прошло меньше трёх месяцев с выдачи» —
  `date(now) < addMonths(self.begin, 3)`: ровно через три месяца срок уже прошёл. Дата вне 0001–9999 годов — отказ, как `int64-overflow`.
- **День месяца** — `dayOfMonth(дата)`, от 1 до 31: `dayOfMonth(date(now)) == self.payDay` — «сегодня день платежа» (с 1.53.0).
  Если день платежа — 31, в коротком месяце такого числа нет, и условие ложно весь месяц.
- **Отбор по сроку** в `@filter`: `self.begin <= addMonths(date(now), -3)` выполняет база, а `addMonths(self.begin, 3) <= date(now)`
  проверяется в Go после чтения. В конце месяца они могут разойтись на день-другой (30 ноября и 28 февраля) — выберите ту, что
  соответствует правилу, и закрепите сценарием.
- **В сценариях** моменты пишутся в любом поясе и сравниваются как моменты: `deadlineAt: 2026-11-23T23:59:59+03:00`.
- **Переход с дат:** поле `plainDate` → `utcDateTime` — `evolve` спросит правило перевода:
  `convert: { Vaccination.dueOn: "(due_on + time '23:59:59') AT TIME ZONE 'Europe/Moscow'" }` в `migrations/next.yaml`.
- `input.today` остаётся; переходить на `date(now)` можно постепенно.

## Настраиваемые поля (`json`) и внешние правила

```tsp
/** Дополнительные сведения о питомце соответствуют настройке полей своей версии. */
@externalRule
op extraValid(revision: string, status: PetStatus, extra: Record<unknown>): boolean;

model Pet { extra: Record<unknown>; … }

@guard("extraValid(self.fieldConfigRevisionId, self.status, input.extra)", ExtraInvalid)
@effect("extra", "merge(self.extra, input.extra)")
UpdateExtra(extra: Record<unknown>): void;
```

- **Набор значений** `Record<unknown>` — поле или параметр, состав которого задают данные: `jsonb NOT NULL` в базе,
  `map[string]any` в Go, объект в API. Пустой — `{}`. Эффекты: `"input.extra"` (заменить) или `"merge(self.extra, input.extra)"`
  (новое поверх старого, `null` удаляет ключ).
- **Ключи в правилах** — строкой: `has(self.extra.pedigree)`, `self.extra.pedigree == 'rkf'`. Это поля, которые модель знает
  по имени, — в конфигурации они должны быть «системными»; `check` перечисляет их в замечаниях.
- **Внешнее правило** — логическая функция, которую реализует `impl/`: `Effects.Rules` с методом
  `ExtraValid(ctx, revision string, status PetStatus, extra map[string]any) (ok bool, why string, err error)`.
  Вызывается только целиком в `@guard` (иное — ошибка модели); отказ — ошибкой guard с пояснением `why` (в ответе API — `detail`).
  `err` — сбой самой проверки, не отказ. Нет `Effects.Rules` — ошибка `specrt.ErrRulesMissing`.
  Ключ настраиваемых полей, занятый полем модели (`storage.tables.<А>.extra`), — отказ команды `InvalidInput`
  («ключ chip_number занят полем модели chipNumber»), в `given` — ошибка сценария: иначе в базе значение тихо пропало бы.
  Параметр — любое значение модели, в том числе агрегат целиком: `op petFieldsValid(p: Pet, fields: string[])`,
  в порте — `p *Pet` (`self` и связанные агрегаты передаются без копии); аргумент — любое выражение CEL:
  `@guard("petFieldsValid(self, (has(self.a) ? ['a'] : []) + ['b'])", FieldsMissing)`. В фабрике `self` ещё нет.
- **В сценарии** правило — заглушка: `given: { rules: { extraValid: false } }`, по умолчанию выполнено. Так же в Go-тестах
  из сценариев (`Service.SetRules`); реализацию проверяют тесты `impl/`.
- Доступность команды (`allowed`) правило не учитывает: отказ — при выполнении.

## Кто видит агрегат по id

```tsp
@readBy(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
@readGuard("actor.role != 'Owner' || self.ownerId == actor.id")
model Pet { ... }
```

- `@readBy` — роли; другая роль — `ActorNotAllowed` (403). `@readGuard` — условие на CEL: `self`, его связи
  (`@ref`, `@refs`, `@hasMany`), `actor.id`, `actor.role`; ложно — `NotFound` (404): чужой агрегат неотличим от несуществующего.
- На списки правило не действует: условие пишут и в `@filter` или `@guard` представления. Где список для роли шире чтения, `check` перечисляет
  в замечаниях (с 1.42.0).
- Без правила — читает любой внешний участник (как раньше). `@noRead` — по id не читается (только представления).
- Go: `Service.Read<Агрегат>(ctx, actor, id)` — с правилом; `Service.Get<Агрегат>(ctx, id)` — без участника, для `impl/`.
  HTTP `GET /<агрегаты>/{id}` — через `Read`. Ответ команды — агрегат после неё (без правила чтения: её выполнил сам участник).
- Сценарий: `read: { Pet: pet_1, by: Owner, as: owner_1 }` → `then: { Pet: { поля } }` или `then: { error: NotFound }`.
- `spec evolve`: правило — в OpenAPI (`x-read`); убрали роль или добавили/изменили условие — несовместимо, добавили роль — совместимо.

## Представления

Именованная выборка агрегатов только для чтения — для экранов и таймеров. Объявляется рядом с агрегатом:

```tsp
@views(Vaccination)
interface VaccinationViews {
  /** Прививки питомца — ближайший срок первым. */
  @label("Прививки питомца")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @guard("actor.role != 'Owner' || pet.ownerId == actor.id", NotYourPet)
  @filter("self.petId == input.petId && self.status != 'Renewed'")
  @orderBy("dueOn")
  VaccinationsOfPet(@ref(Pet, "pet") petId: string): Vaccination[];
}
```

(ветклиника, `examples/vetclinic/tsp/vaccination.tsp`; там же — представления «кому пора» для таймеров).

- `@guard` — до выборки: `input`, `actor` и связи по параметрам (`@ref`/`@refs` на параметре); `self` нет.
- `@filter` — на каждый агрегат: `self`, его связи (`pet.*` по `self.petId`), `input`, `actor`. Нет — все.
- `@orderBy` — простые поля, `-поле` — по убыванию; необязательное поле — пустые в конце (и при убывании); последний ключ всегда `id`; строки — побайтно.
  Поле связанной записи — `связь.поле` по ссылке `@ref`: `@orderBy("clinic.name", "-startsAt")` — записи по названию
  филиала; нет ссылки или записи — в конце. Пока без `@page`: порядок считает Go после выборки, связи — пачкой.
- Параметры — в строке запроса: `?archived=true`. `boolean` без `?` — нет параметра = `false`; необязательный
  (`archived?: boolean`) — нет параметра = нет значения: `@filter("!has(input.archived) || self.archived == input.archived")`
  (в Go — `*bool`, nil). Не `true`/`false` — 400.
- Результат — агрегаты целиком. Имя представления не совпадает с командами (общее пространство имён Go).
- `@page(50, 500)` — страницами: параметры `after` (курсор из прошлого ответа) и `limit` (по умолчанию 50, не больше 500),
  ответ `{ items, cursor }` (пустой `cursor` — дальше нет); `Service.X(ctx, actor, in, specrt.Page{After, Limit})`,
  целиком без страниц — `Service.XAll` (выгрузка в `impl/`). Курсор записи — `domain.XCursor(x)`.
- `@sortable("issuedAt", "total")` — порядок по выбору клиента (со страницами): параметр `sort=-total,issuedAt`
  (`specrt.Page.Sort`), нет — `@orderBy`, поле не из списка — 400; курсор помнит порядок (с другим — 400). В Postgres —
  `ORDER BY` и «после курсора» по выбранным колонкам; поле не колонкой (ключ jsonb) — страницу считает Go. Сценарий — `sort: "-total"`.
- **Сводка** — `@groupBy` (группы) и `@totals` (итоги), результат — список модели строки (поля — имена ключей и итогов):

  ```tsp
  // у счёта: @rule("paidShare", "self.paid * 100 / self.total", "доля оплаченного, %")
  model RevenueByVetRow { vetId?: string; invoices: int64; billed: int64; debt: int64; low: int64; avgShare?: int64; }

  @by(Actor.Manager, Actor.Vet)
  @filter("self.status != 'Cancelled' && date(self.issuedAt) >= input.from && date(self.issuedAt) <= input.to && (actor.role == 'Manager' || visit.vetId == actor.id)")
  @groupBy("visit.vetId")                                   // ключи: поле, выражение, правило, цепочка связей
  @totals(#{ invoices: "count()", billed: "sum(self.total)", debt: "sum(self.total - self.paid)",
    low: "count(paidShare < 50)", avgShare: "avgWeighted(paidShare, self.total)" })
  RevenueByVet(from: plainDate, to: plainDate): RevenueByVetRow[];
  ```

  - **Ключи:** поле (`status`), выражение над записью, её правилами и связями (`visit.vetId`, `"band=paidShare < 50 ? 'lt50' : '50+'"`,
    `"has(pet.breedCode) ? pet.breed.title : ''"`) и отрезки даты или момента в поясе проекта — `day`, `month`, `year`,
    `week` (ISO 8601: `2026-W05`), `quarter` (`2026-Q1`): `"q=quarter(self.issuedAt)"`. Имя ключа — `имя=…`; без него —
    имя поля, функции или последнего звена (`visit.vetId` → `vetId`). Пустой ключ — отдельная группа, в конце.
    Ключ-ссылка (`vetId`, `@ref(Staff)`) — в строке сводки обычной строкой (`vetId?: string`): id, как в API (табельный
    номер, число ключа или UUID у `@idKey("uuid")`); сводка по ней считается в базе.
  - **Итоги:** `count()`, `count(условие)`, `sum`, `min`, `max`, `avg`, `median` — от выражения (поля, правила, произведения),
    `avgWeighted(значение, вес)` — Σ(значение × вес) / Σ вес. Средние и медиана — с точностью поля строки (`@scale`), половина
    округляется от нуля; медиана чётного числа значений — среднее двух средних; без значений — пусто (поле строки необязательное).
    Единица итога (`@unit`) — единица значения у всех, кроме `count` (число); вес `avgWeighted` на неё не влияет.
  - **Где считается.** Ключи — поля (и отрезки дат), итоги — от полей, `@filter` целиком в SQL — сводка считается в базе
    (`GROUP BY`). Иначе отбор — в базе, насколько он переводится в SQL, связи — пачкой (запрос на таблицу, в том числе обратные
    `@hasMany`), правила, ключи, итоги и остаток условия — Go. Результат в симуляторе, в памяти и в Postgres — один.
  - **Скорость** (`tools/lab/go/impl/load_test.go`, `SPEC_LOAD=1`): 100 тыс. сделок за 10 лет, 1000 складов, у трети сделок —
    по два доп. расхода; сводка за год (≈ 10 тыс. сделок) по правилу, цепочке связей и обратной связи, с кварталами —
    50–60 мс, два года (со сравнением) — ≈ 110 мс (Postgres 16 в Docker, Apple M5 Pro). Без пакетного чтения обратной
    связи — 2,5 с на год.
  - Сценарий — `then: { rows: [{ vetId: "1001", invoices: 2, billed: 460000 }] }` (указанные поля, строки — по порядку ключей);
    в читаемом виде — ключи и итоги текстом, правила — названиями.
- `@count` — счётчик: `GET …/count` → `{ count }`, `Service.XCount`. Условие целиком в SQL — `count(*)` в базе; часть только для Go
  под необязательным параметром (`!has(input.term) || <Go>`) — в базе, когда параметр не задан (решается на каждый запрос).

Генерация: метод `VaccinationRepo.VaccinationsOfPet` (кандидаты), `Service.VaccinationsOfPet(ctx, actor, in)` — участник, проверки,
фильтр и порядок; HTTP — `GET /vaccinations/views/vaccinations-of-pet?petId=…` → `{ "items": [...] }` (только `System` — без HTTP).
Postgres проверяет `@filter` сам: сравнения полей (строки — побайтно), `has(self.поле)`, `in [...]` и `in input.список`,
`startsWith`/`endsWith`/`contains`, `lower()` (без учёта регистра, по Unicode: `self.title.lower().contains(input.q.lower())`;
в базе — ICU, `und-x-icu`), набор значений `Record<unknown>` (`self.extra.ключ`, `self.extra[input.k]` — строкой, нет ключа —
пусто; `input.k in self.extra`), `x in self.список` (массив, таблица списка, членство), условия по связанному агрегату
(ссылка, в том числе необязательная под `has` — `EXISTS`); части без `self` (`input`, `actor`, `now`, `has(input.x)`) считает Go и передаёт параметром —
необязательные фильтры `(!has(input.status) || self.status == input.status)` и права `self.vetId == actor.id` идут
в базу. Сколько переведено — в комментарии к методу в `go/pg/zz_store.go` («всё условие» / «часть условия»); остальное
(макросы `exists`, функции дат над полями) проверяет только Go. Фильтр целиком всегда проверяется в Go, поэтому в памяти
и в Postgres результат одинаковый. Страница — `ORDER BY … LIMIT` с условием «после курсора»; агрегаты выборки и связанные
с ними читаются пачкой (запрос на таблицу), а не по одному.

Сценарий запроса — `query` вместо `when`; `then` — id по порядку или отказ (страница — `limit`, `after: <id последней записи>`, `then: { ids, more }`; счётчик — `count: true`, `then: { count: N }`):

```yaml
- id: vacc/pet-list
  section: access
  title: Прививки питомца — ближайший срок первым, заменённые не видны
  given:
    Pet: { id: pet_1, status: Alive, ownerId: owner_1 }
    Vaccination:
      - { id: vaccination_1, status: Active, petId: pet_1, vaccineCode: rabies, dueOn: 2027-11-10 }
      - { id: vaccination_2, status: Active, petId: pet_1, vaccineCode: dhpp, dueOn: 2027-05-10 }
      - { id: vaccination_3, petId: pet_1, status: Renewed, vaccineCode: dhpp, givenOn: 2025-05-10, dueOn: 2026-05-10 }
  query:
    VaccinationsOfPet: { petId: pet_1 }
    by: Owner
    as: owner_1
  then:
    ids: [vaccination_2, vaccination_1]   # [] — пусто; или error: NotYourPet
```

`specscript check` предупреждает о представлениях без сценария и без сценария отказа на каждую `@guard`.
`specscript evolve`: новое представление — совместимое изменение API; удалённое, новый обязательный параметр,
удалённый параметр, смена типа — несовместимые.

## Какие команды доступны (allowed)

`api: { allowed: true }` в профиле — у представления агрегата (`GET /<агрегаты>/{id}`, ответ команды, представления
без проекции) поле `allowed`: команды этого агрегата, которые участник запроса может вызвать сейчас. Экрану не нужно
повторять матрицу (`if status === ...`): кнопка — `appointment.allowed.includes('Confirm')`; в OpenAPI — enum имён команд
(в TS — объединение строк).

- Считается в домене (`Service.Allowed<Агрегат>(ctx, actor, xs...)`) теми же проверками, что у команды: роль (`@by`),
  статус (`@from`; запрещённые и конечные — нет), `@guard` без параметров команды. Связанного агрегата нет — команды нет.
- В списке — команды с HTTP-маршрутом (и `@httpImpl`), кроме фабрик, `System`-only, внутренних и таймеров.
- Проверки с `input.*` и связью по параметру — только при вызове. Те из них, что смотрят и на состояние
  (`input.serviceCode in self.serviceCodes`), отмечены в `out/model.md`: «кнопка может показаться, а команда — отказать».
- Тесты сценариев проверяют свойство: команда прошла — она была в `allowed` до вызова; отказ по роли или статусу —
  её там не было.
- Проекции (`@project`) поля `allowed` не получают.

# Модель: агрегаты, команды, связи, справочники

Кто выполняет, что разрешено в каком статусе, как создаётся агрегат и что в нём нельзя.

## Общие правила декораторов

Нарушение — ошибка модели на месте записи (`ir`, `check`, редактор).

| Правило | Пример ошибки | Как правильно |
| --- | --- | --- |
| Одиночный декоратор пишется один раз | `@by(Actor.Vet) @by(Actor.Nurse)` | `@by(Actor.Vet, Actor.Nurse)` |
| У представления один `@filter` | `@filter("a") @filter("b")` | `@filter("a && b")` |
| Накапливаемые не повторяются для одного поля, статуса, имени или `id` | два `@effect("paid", …)`, два `@forbidden` на один статус, два `@invariant` с одним `id` | одна запись или разные `id` |
| Декоратор стоит там, где действует | `@filter` у команды, `@unique` у параметра | `@guard` у команды, `@unique` у поля агрегата |
| Ключи опций — только известные | `@branch(#{ wen: "…" })` | `@branch(#{ when: "…" })` |
| В образце — только поля агрегата | `@sample(#{ titel: "…" })` | `@sample(#{ title: "…" })` |

Складываются `@guard`, `@readGuard`, `@branch`, `@creates`, `@effect`, `@forbidden`, `@let`, `@ensures`, `@eventField`,
`@rule`, `@derived`, `@invariant`, `@hasMany`, `@uniqueBy`, `@indexBy`, `@sampleFor`, `@notify`, `@unnotify`.
На поле события можно несколько `@ref` с разными именами. Операция, объявленная через `is`, может заменить
унаследованный одиночный декоратор своим.

## Адреса проверок и веток

У каждой проверки и ветки есть адрес. На нём держатся исключения `mutations.yaml`, ссылки книги и поле `address` в `check --checks --json`. Вставка, удаление и перестановка соседей его не меняют.

| Что | Адрес |
|---|---|
| `@guard` — код ошибки | `Appointment.Book.@guard.NotYourPet` |
| ограничение параметра | `Invoice.Pay.@guard.amount.AmountInvalid` |
| у параметра два ограничения с одной ошибкой — ещё и вид (с 1.81.0) | `Invoice.Pay.@guard.hour.atLeast.AmountInvalid` |
| `@readGuard` | `Visit.@readGuard` |
| ветка — статус, в который ведёт | `Invoice.Pay.@branch.Paid` |
| ветка с условием без смены статуса | `Case.Remark.@branch.same` |
| ветка без условия | `Invoice.Pay.@branch.else` |

Если один адрес у двух проверок или веток, к нему добавляется отпечаток выражения (`….@guard.NotYourPet~3f2a91`). Он меняется вместе с выражением, поэтому `check` пишет замечание и предлагает дать имя:

```typespec
@guard("pet.ownerId == actor.id", NotYourPet, "ownPet")          // Appointment.Book.@guard.ownPet
@readGuard("self.ownerId == actor.id", "owner")                  // Visit.@readGuard.owner
@branch(#{ name: "urgent", when: "input.urgent", to: St.Open })  // ….@branch.urgent
```

Имя — латиница, цифры и `_`, своё у каждой проверки (ветки) операции и не совпадает с адресом соседней без имени. Это адрес, а не текст для читателя: на поведение, Go, схему и HTTP не влияет, `diff` показывает его смену как изменение описания. Дали имя или сменили код ошибки — адрес другой: поправьте `mutations.yaml`.

У ограничения параметра имени нет. Два ограничения одного вида с одной ошибкой (`@matches` дважды) различает только отпечаток, и `check` пишет замечание: дайте им разные ошибки.
Адреса с отпечатком, записанные до 1.81.0, переводит `specscript migrate addresses --write`.

## Кто выполняет команду

Участник команды — **роль** и, если правило зависит от того, кто именно действует, **id**.

| Где | Роль | Кто именно |
| --- | --- | --- |
| модель | `@by(Actor.Owner, Actor.Receptionist)` | `actor.id` в CEL |
| сценарий | `by: Owner` | `as: owner_1` |
| Go | `domain.Actor{Role: domain.RoleOwner, ID: "owner_1"}` | `domain.ActorSystem` — без id |
| HTTP | заголовок `X-Actor` | заголовок `X-Actor-Id` |

### Правило про конкретного участника

```tsp
@by(Actor.Owner, Actor.Receptionist)
@guard("actor.role != 'Owner' || self.ownerId == actor.id", NotYourAppointment)   // владелец — только свою запись
@guard("actor.id in clinic.vetIds", NotClinicVet)                                // врач этого филиала
```

```yaml
when:
  Cancel: { reason: уезжаем }
  by: Owner
  as: owner_1          # actor.id
```

Участник не из `@by` — встроенная ошибка `ActorNotAllowed` (403); на неё тоже пишется сценарий отказа.

### Участник — запись модели (`@participant`)

Если участник — сам агрегат модели (сотрудник), у агрегата `@participant`. Тогда `actor.id` — ссылка на него:

```tsp
@effect("ownerId", "actor.id")    // ownerId — @ref(Staff): пишется ссылка на сотрудника
```

Запись `actor.id` в ссылку на агрегат, который не `@participant`, — ошибка модели. Тесты на Postgres заводят участника
заготовкой (строкой в его таблице).

### Вид ссылки

Модель знает, на что ссылается строка, если это поле или параметр с `@ref`/`@refs`, `id` записи (`self.id`,
`pet.id`) или `actor.id` при `@participant`. Вид сохраняется через `@let`, ветки `?:`, списки и их сложение.
Ошибка модели (`check`, `ir`) — с путём от источника до назначения:

- ссылка известного вида пишется в ссылку на другой агрегат: поле (`@effect`, `set`), поле создаваемой записи
  (`creates`), поле события с `@ref`, параметр вызова (`invokes`) — `input.userId — ссылка на User, а поле teamId
  ссылается на Team`. У `?:` ошибочна любая ветка с чужим видом;
- сравниваются (`==`, `!=`, `in`) ссылки, виды которых не пересекаются, — такие значения никогда не равны.
  `actor.id` сравнивать можно с чем угодно: это id того, кто выполняет, любой роли.

Строка без `@ref` (параметр, литерал, сложение строк) вида не имеет: пишется куда угодно и сравнивается с чем угодно,
как раньше. Чтобы модель проверяла параметр, объявите его `@ref` — тогда домен и проверит, что запись есть.

### Списки участников в CEL

| Что | CEL |
| --- | --- |
| добавить | `self.vetIds + [actor.id]` |
| убрать | `self.vetIds.filter(s, s != input.staffId)` |
| проверить | `input.staffId in self.vetIds` |
| литерал перечисления | `"['Admin', 'Manager']"` в поле `roles: Actor[]` — значения проверяются по enum |
| литерал в ветке | `"input.alsoManager ? ['Admin', 'Manager'] : ['Admin']"` |

### Связь по параметру команды

`@ref` на параметре — агрегат читается в той же транзакции, при первом обращении выражения команды:

```tsp
@guard("staff.status == 'Active'", StaffNotActive)
AssignStaff(@ref(Staff, "staff") staffId: string): void;
```

- Записи нет — `NotFound` (404) в момент первого чтения: проверки `@guard` до него идут по порядку и могут отказать
  своей ошибкой; невыбранная ветка, непройденный операнд `?:`, `&&`, `||` и неиспользуемый `@let` запись не читают.
  Элементы `x in [..]` вычисляются все. В сценарии связанный агрегат — в `given`, иначе `then: { error: NotFound }`.
  Запись читается один раз за команду; связь вызова (`invokes`) — с блокировкой строки, связь из `@hold` — с разделяемой. Выражения вызовов после
  первого видят записи до команды: своя запись (`self`) — копией до первого вызова; связь, запись которой может
  изменить вызов (вызванный агрегат того же вида или вид, который меняют команды, вызванные им), читается до первого
  вызова — каждый шаг пути: `target.hits`, `self.target.hits`, `group.team.hits`, `self.members` (`@refs`,
  `@hasMany` — список целиком). Две связи могут указывать на одну запись, а вложенная команда — вернуться к этой же.
  Один `invokesEach` — тоже несколько вызовов: `when` и `args` следующей итерации и следующего цикла видят связь до
  команды.
  `item` — текущая запись итерации, после предыдущих вызовов по ней. Связь, которую читают только выражения циклов,
  читается заранее, если хотя бы один из этих циклов не пуст: при пустом списке её не читают и отсутствие записи не
  даёт `NotFound`; при непустом — читают до первого вызова, даже если `when` потом пропустит элемент. Путь через
  необязательное поле (`self.team` при `teamId?: string`) читается, только если поле задано.
  Порядок ветки до первого вызова: значения `set` → явные поля своих событий (`@eventField`) → `when` обычных
  `invokes` → создаваемые (`creates.when`, `id`, `set`) → связи, которые нужно прочитать до вызовов. Затем вызовы
  (`args` — при вызове), `invokesEach`, запись `set` и статуса, события. Значит, нет записи, которую читает поле
  события или условие второго вызова, — `NotFound`, даже если первый вызов отказал бы; аргумент второго вызова по записи
  другого вида — при вызове: первым придёт отказ первого вызова. Создаваемые записываются после вызовов: тот же id —
  `AlreadyExists` после их отказов. У фабрики `when` и `args` вызовов — при вызове, после записи нового агрегата:

  ```tsp
  @branch(#{ invokesEach: #[#{ command: "teams.Hit" }, #{ command: "teams.Put", args: #{ v: "target.hits" } }] })
  Edit(@refs(Team, "teams") teamIds: string[], @ref(Team, "target") targetId: string): void;
  // teamIds [t-1], targetId t-1, hits 0: Hit даёт hits 1, Put получает v = 0 — target до команды
  ```
- Необязательный параметр — связь только под `has()`; в Go — указатель, `nil` без параметра:

  ```tsp
  @guard("!has(input.breedCode) || breed.species == self.species", BreedOfOtherSpecies)
  ChangeBreed(@ref(Breed, "breed") breedCode?: string): void;   // без параметра — порода не указана
  ```

- По связи параметра можно вызвать команду: `invokes: "staff.JoinClinic"`.

### Вызов команд другого агрегата

Вызванная команда выполняется **от имени системы**: в её `@by` должен быть `System` (иначе — ошибка модели).
Несколько вызовов — списком, по порядку, в той же транзакции: ошибка любого откатывает всё.

```tsp
@branch(#{ invokes: #[
  #{ command: "appointment.CompleteVisit" },
  #{ command: "pet.RecordVaccination", args: #{ vaccineCode: "input.vaccineCode", visitId: "self.id", clinicId: "self.clinicId" } },
], … })
```

### Ответ команды

| Что сделала команда | Ответ |
| --- | --- |
| создала агрегат (`creates` — своя или вызванная, если тип один) | 201, `Location` созданного и его представление |
| не создала (в этот раз) | 200 и представление агрегата команды |

### Параметр, не указанный в сценарии

| Тип параметра | Значение | Тело POST по HTTP | Строка запроса GET |
| --- | --- | --- | --- |
| список | пустой | нет поля или `null` — 400 `InvalidInput` (`required`) | нет параметра — пустой |
| строка, число, дата, момент, перечисление, `@ref` | нулевое значение (как в Go) | нет поля или `null` — 400 `InvalidInput` (`required`) | нет параметра — 400 `InvalidInput` (`required`) |
| `boolean` | `false` | нет поля или `null` — `false` | нет параметра — `false` |
| `Record<unknown>` | пустой набор | нет поля или `null` — `{}` | — |
| необязательный | нет (`has(input.x)` ложно) | нет поля или `null` — нет значения | нет параметра — нет значения |

В `query` явный `null` разрешён только у параметров с `?` и означает отсутствие. Для строки `q: ""`
запрос содержит `q=`. Чтобы пропустить необязательный фильтр в SDK, не задавайте ключ или передайте `undefined`.

Список `tags=a,b` или `tags=a&tags=b` разбирается по запятым с обрезкой пробелов и пропуском пустых элементов.
Если элемент должен содержать запятую, начинаться или заканчиваться пробелом либо быть пустым, используйте
повторяемый ключ `tags[]` для **всего** списка. Например, `tags%5B%5D=a%2Cb&tags%5B%5D=` передаёт `["a,b", ""]`.
Смешивать `tags` и `tags[]` в одном запросе нельзя. SDK и HTTP-тесты выбирают формат автоматически.

Сценарий вызывает сервис напрямую, а через HTTP (`SPEC_VIA=http`) пропуск обязательного поля тела отклоняется до сервиса. Поэтому для команды со стандартным опубликованным маршрутом и внешним участником `check` сообщает об ошибке (`scenario.http-input`, путь `when.<команда>.<поле>`; до 1.17 — предупреждение), если сценарий ждёт не `InvalidInput`: передайте значение явно (`n: 0`, `tag: ""`, `ids: []`); для проверки запрета по роли — корректное тело (роль проверяется после разбора тела). Сценарий запроса без обязательного параметра (кроме `boolean` и списка) — ошибка `check`. System, `@internalCommand`, `@httpImpl` и проекты без HTTP — без этой проверки. Старые сценарии переводит `specscript migrate strict`.

Ошибка вычисления — `✖` этого сценария; остальные сценарии проверяются.

### Встроенные ошибки

В `then.error` — имя; в Go — `specrt.Err…`; остальные коды — `@error` модели (`check` проверяет имя), HTTP 422.

| Ошибка | HTTP | Когда |
| --- | --- | --- |
| `InvalidInput` | 400 | параметр не прошёл проверку формы |
| `Unauthenticated` | 401 | участник не определён (нет входа) |
| `ActorNotAllowed` | 403 | роль не из `@by` |
| `NotFound` | 404 | нет агрегата или связи по id (или правило чтения не пускает) |
| `AlreadyExists`, `Conflict` | 409 | такой уже есть; параллельное изменение |
| `RepeatUnclear` | — | только приём Kafka: повтор это или новое сообщение, журнал прежней версии не говорит ([events.md](events.md), «Журнал прежней версии») |
| `PreconditionFailed` | 412 | версия в `If-Match` устарела |
| `OperationDisabled` | 403 | команду отключила настройка приложения ([запрет настройкой](policy.md)) |
| `IdempotencyKeyReused` | 422 | тот же `Idempotency-Key` с другими данными ([повтор запроса](idempotency.md)) |
| `NoWorkCalendar` | 422 | нет производственного календаря на нужный год (`@workCalendar`) |

Подпись ошибки модели — `@label` у `@error`, встроенной — раздел `profile.yaml`:

```yaml
errors:
  builtinLabels:
    AlreadyExists: Такая запись уже есть
    NotFound: Запись не найдена
```

Подписи видны в книге сценариев, `out/model.md` и `out/api.md`, в Go — `domain.ErrorLabel("AlreadyExists")`, в клиенте
TypeScript — `errorLabel` и `ApiError.title`. Код в ответе API не меняется. Без раздела всё остаётся как было.

### Участник по HTTP

По умолчанию участника дают заголовки (`api.HeaderActor`): `X-Actor` — роль, `X-Actor-Id` — id. Заголовкам можно
доверять, только если их ставит шлюз после входа. Иначе — схемы входа `api.auth` ([вход](service.md#вход-apiauth-oidc-oauth2))
или свой способ — хук:

```go
api.Routes(mux, svc, api.WithActor(func(r *http.Request, allowed []domain.Role) (domain.Actor, error) {
	// сессия из cookie → участник; allowed — роли из @by операции (для GET /<агрегаты>/{id} — все внешние)
}))
```

- Пользователю с несколькими ролями (Admin и Manager) хук выбирает подходящую из `allowed`; роль не из `allowed` — 403
  (проверяет сервис).
- Ошибка модели из хука — как есть: `specrt.ErrUnauthenticated` — 401, `specrt.ErrActorNotAllowed` — 403; прочие
  (хранилище сессий недоступно) — 500.
- `api.New(svc, api.WithActor(…))` — то же отдельным обработчиком ([маршруты в mux проекта](service.md#маршруты-в-mux-проекта)).

### Участник в OpenAPI

Как клиент передаёт участника, OpenAPI (`go/api/zz_openapi.json`) узнаёт из профиля:

```yaml
api:
  kind: http
  actor: session                                           # по умолчанию headers
  session: { cookie: vet_session, roleHeader: X-Act-As }   # roleHeader — необязательно
```

| `api.actor` | В операциях OpenAPI |
| --- | --- |
| `headers` (по умолчанию) | заголовки `X-Actor` (обязательный) и `X-Actor-Id` |
| `session` | без заголовков участника; `securitySchemes.session` — `apiKey in: cookie` с именем `session.cookie`, глобальный `security`; с `roleHeader` — необязательный заголовок выбора роли (enum внешних ролей) |

«Кто может» и ответы 401/403 — в обоих случаях. Сгенерированный Go от `api.actor` не меняется: сессию читает хук
`api.WithActor`, тесты сценариев ходят заголовками.

## Создание без родителя (фабрика)

`@factory` — команда создаёт агрегат своего вида; существующий не нужен (self нет, нет `@from`). Пример — ветклиника
(`examples/vetclinic/tsp/appointment.tsp`):

```tsp
@commands(Appointment)
interface AppointmentCommands {
  /** Владелец оставляет заявку в приложении: её подтверждает регистратура. */
  @label("Записаться")
  @factory                                                // @factory(#{ id: "input.code" }) — id из параметров (строковые ключи)
  @by(Actor.Owner)
  @guard("pet.ownerId == input.ownerId", NotYourPet)      // связь по параметру: @ref(Pet, "pet") petId
  @guard("input.vetId in clinic.vetIds", NotClinicVet)
  @guard("input.startsAt > now", StartsInPast)
  @branch(#{ to: AppointmentStatus.Requested, set: #{ clinicId: "input.clinicId", petId: "input.petId", ownerId: "input.ownerId",
    vetId: "input.vetId", startsAt: "input.startsAt", reason: "input.reason" }, emits: #["AppointmentRequested"] })
  Request(@ref(Clinic, "clinic") clinicId: string, @ref(Pet, "pet") petId: string, @ref(Owner, "owner") ownerId: string,
          @ref(Staff, "vet") vetId: string, startsAt: utcDateTime, @trim @nonEmpty(ReasonEmpty) reason: string): void;
}
```

- В `@guard`, `when`, `set` — `input`, `actor` и связи по параметрам (`@ref(Pet, "pet") petId: string`).
  `creates` и `invokes` в ветке фабрики видят `self` — новый агрегат после `set` (`id: "self.id"` — тот же id).
- Статус — `to` ветки или `@to`, иначе `@initial`. Поля без `set` — нулевые, списки — пустые.
- id — `IDs.New` (в сценариях — следующий номер вида: `appointment_2`) или `@factory(#{ id: CEL })`; занят — `AlreadyExists` (HTTP 409).
- Go: `Service.Request(ctx, actor, in)` → `Outcome.Created` (созданный фабрикой — первый). HTTP: `POST /appointments` → 201 +
  `Location`; если фабрик с HTTP несколько (в ветклинике — `Request`, `Book`, `WalkIn`) — `POST /appointments/<имя>`
  (`/appointments/request`; смена пути — несовместимое изменение API).
- Сценарий: `given` может быть пустым; в `then.created` — все созданные: `{ Appointment: {...} }`; `created: {}` — ничего.
- Матрица: у фабрики нет строки статуса — `specscript check` показывает её отдельно («Создание Appointment»).

Создание вместе с командой другого агрегата — `creates` (в ветке) или `@creates` (на команде). Приём начинается по
пришедшему на запись; id приёма выдаёт база, поэтому ссылка на него записывается в запись (`backlink`):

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

- `creates` у любой команды: `link` (ссылка на создателя) — необязательно, `id` — CEL для id нового.
  `creates.when` — создать по условию: у обычной команды условие видит состояние до команды, у фабрики — новый агрегат
  после `set` (`when: "has(self.previousId)"`).
  `backlink: "поле"` — id нового записывается в поле создателя (`string` или `@ref`; поле-список — дополняется):
  так ссылаются на созданного, когда id выдаёт база (`storage.keys: bigint`) и собрать его выражением нельзя.
- `invokes` в ветке фабрики — команда агрегата по связи параметра (`@ref` на параметре команды; связей самого агрегата
  у фабрики нет — его ещё нет); `when` и `args` видят `input`, `actor`, связи параметров и `self` — новый агрегат после `set`:

  ```tsp
  @factory
  @by(Actor.Admin)
  @branch(#{ set: #{ name: "input.name", position: "input.position" }, emits: #["StaffHired"],
             invokes: #[#{ command: "clinic.AssignStaff", when: "has(input.clinicId)", args: #{ staffId: "self.id" } }] })
  Hire(name: string, position: Position, @ref(Clinic, "clinic") clinicId?: string): void;
  ```

  Необязательная связь — под `has(input.<параметр>)` в `when` ветки или вызова. Вызов — в той же транзакции, **после записи
  нового агрегата** (и до созданных `creates`): вызванная команда может сослаться на него (`@ref` на параметре, внешний ключ),
  `self.id` — уже настоящий id, в том числе ключ из последовательности базы (`storage.keys: bigint`). Отказ вызванной
  команды откатывает и создание. Порядок событий — как у любых `invokes`: сначала события вызванных команд, потом самого
  агрегата, потом созданных. `invokesEach` у фабрики не поддержан; записи по списку создаёт `createsEach`.

### Записи по списку (`createsEach`)

По одной записи на элемент списка, в той же транзакции (с 1.63.0). Заказ открывается со строками:

```tsp
model NewLine { code: string; amount: int64; }

@by(Actor.Client)
@factory
@branch(#{ to: OrderStatus.New, set: #{ customerId: "input.customerId" }, emits: #[],
  createsEach: #{ items: "input.lines", when: "item.amount > 0", aggregate: "OrderLine", status: LineStatus.New,
    set: #{ orderId: "self.id", code: "item.code", amount: "item.amount" }, emits: #["LineAdded"] } })
Open(customerId: string, lines: NewLine[]): void;
```

- `items` — список: параметр (`input.lines`), поле-список (`self.codes`), связь `@refs` или `@hasMany` (`tasks`; у фабрики — только
  связь параметра). `item` — текущий элемент: структура, значение или запись связи. Он виден в `when`, `set` и `id`.
- Есть у фабрики и у обычной команды. Остальные выражения видят то же, что в `creates`: у фабрики `self` — новый агрегат, у обычной
  команды — состояние до команды. Списков может быть несколько: `createsEach: #[#{ … }, #{ … }]`.
- Порядок: сначала `creates`, потом элементы по порядку списка. Пустой список не создаёт ничего. Отказ на любой записи (инвариант,
  уникальность) откатывает команду целиком.
- В сценарии — `then.created: { OrderLine: [{ code: a }, { code: b }] }` по порядку. Если `id` считается по `item`, его указывают в `then`.
- `as`, `backlink` и эффект агента (`impl/`) — только у одиночного `creates`. HTTP отвечает как команда, которая создаёт несколько
  записей: самим агрегатом, без `Location` на созданные.

Список структур принимает и тело HTTP-запроса: `lines: NewLine[]`. Поля элемента — простые значения: без списков, вложенных структур,
`Record<unknown>` и `@bigint`. Обязательность, значения enum, даты и диапазон `int32`/`int16` проверяются до команды; ответ 400 называет
место: `lines[1].amount`.

Enum ролей (`@by`) можно использовать и как тип поля (`roles: Actor[]`): в Go это `domain.Role`.

## Команды в конечном статусе

Конечный статус (`@terminal`) — из него нет переходов, и любая команда там отказывает `@terminalError`. Исключение —
команда, у которой конечный статус явно в `@from`: она в нём разрешена без смены статуса (уточнить диагноз завершённого приёма):

```tsp
@from(VisitStatus.InProgress, VisitStatus.Completed)
@keepStatus
@effect("diagnosisCode", "input.diagnosisCode")
SetDiagnosis(@ref(Diagnosis, "diagnosis") diagnosisCode: string): void;
```

Остальным командам ничего дописывать не нужно — они по-прежнему отказывают в завершённом. Переход из конечного — только
в другое конечное (архив):

```tsp
@terminal(VisitStatus.Completed, VisitStatus.Archived)
…
@from(VisitStatus.Completed)
@to(VisitStatus.Archived)
Archive(): void;
```

Вернуть из конечного в работу (в не конечный статус) — ошибка модели. Достижимы и статусы, в которых агрегат создают (`creates.status`, ветки фабрики), а не только `@initial`.

## Право на запись раньше статуса (`@guardFirst`)

Отказ по статусу проверяется раньше `@guard`. Поэтому чужой участник по ответу узнаёт, в каком статусе запись: «нельзя в этом статусе» вместо
«это не ваше». Если так быть не должно, право на запись записывают `@guardFirst` (с 1.63.0):

```typespec
@by(Actor.Owner)
@guardFirst("self.ownerId == actor.id", NotYourDoc)   // чужая запись — NotYourDoc в любом статусе
@from(DocStatus.Active)
@guard("size(self.lines) > 0", DocEmpty)              // остальные условия — после статуса, как раньше
Close(): void;
```

Порядок: роль (`@by`), форма значений (`InvalidInput`), `@guardFirst`, статус, ограничения параметров, `@guard`. В выражении — то же, что в `@guard`;
адрес тот же: `Doc.Close.@guard.NotYourDoc`. Только у команды над существующей записью: у `@factory` и представления — ошибка модели.

Перевод готового `@guard` меняет ответ для чужой записи в статусе, где команды нет: прежняя ошибка статуса становится ошибкой права.
Такие сценарии покажет `diff`. Сам отказ о праве всё равно говорит, что запись есть; скрыть и это в команде нельзя.

## Отказ по умолчанию (`@otherwise`)

С 1.42.0. Если почти во всех статусах команда отказывает одинаково, ошибку пишут один раз, а не строкой `@forbidden` на каждый статус:

```tsp
@otherwise(NotAllocated)            // на агрегате — для всех его команд
model Ticket { … }

@from(TicketStatus.New)
@otherwise(AlreadyAllocated)        // на команде — вместо общей ошибки агрегата
@to(TicketStatus.Allocated)
Allocate(): void;
```

Ошибка статуса выбирается по порядку: `@from` — команда разрешена; `@forbidden` этого статуса; в конечном — `@terminalError`;
`@otherwise` команды, затем агрегата. Если ничего не подошло, пара «статус × команда» не решена, и `check` задаёт вопрос, как раньше.

- **Новый статус** с `@otherwise` получает отказ молча, вопроса не будет. Поэтому `coverage` и матрица `check` подписывают такие ячейки
  «по умолчанию», а `diff` показывает их в новом статусе.
- **Сценарий** отказа нужен один на команду, а не на каждый статус.
- **`lint.redundant-forbidden`** — `@forbidden` с той же ошибкой, что и по умолчанию: строку можно убрать.

## Уникальность

`@unique(PhoneTaken) phone: string` — значение не повторяется среди всех агрегатов вида; иначе ошибка модели.
Проверяется при каждой записи — создании и любой команде, которая меняет поле. MemStore проверяет сам, Postgres —
уникальным индексом (`owner_phone_key`); нарушение — `PhoneTaken` (422), а не 500; две одновременные записи —
одна проходит, другая получает ошибку (`go/pg/zz_unique_test.go`). Сценарий — `given` с агрегатом с тем же значением
→ `then: { error: PhoneTaken }`. `specscript evolve`: на новой таблице индекс создаётся сразу, на таблице с данными —
только с решением `unique: [Owner.phone]` в `migrations/next.yaml` (повторы — убрать в `sql`).

## Удаление записи (`@delete`)

```typespec
@error model OwnerInUse {}

@by(Actor.Admin)
@from(OwnerStatus.Active)
@guard("input.reason != ''", ReasonRequired)
@delete("soft", OwnerInUse)
@emits(OwnerDeleted)
DeleteOwner(reason: string): void;
```

Удаляет обычная команда: роли, статусы, проверки, события и журнал — как у любой другой; `@to` и `@keepStatus` не нужны.
`"soft"` (так и без аргументов) — строка остаётся в базе с отметкой времени в `deleted_at`, но **для модели записи больше нет**:

- чтение, команда, повторное удаление и ссылка на неё — `NotFound`; из представлений, счётчиков и связей она пропадает;
- значения `@unique` и `@uniqueBy` свободны; id и номер (`@number`) второй раз не выдаются (у `"hard"` id, который задаёт
  модель, — `@factory(#{ id: "input.code" })` — снова свободен);
- прежние связи не рвутся молча: **если на запись ссылаются другие, удаление отклоняется** — отказом, который назван вторым
  аргументом. Ссылки — `@ref`, `@refs`, в том числе у полей вложенных структур; ссылка записи на саму себя не считается.
  Есть такие ссылки, а отказ не назван, или наоборот — ошибка модели.

**`@delete("hard")` стирает строку из базы** — вместе со списками и частями; для модели всё остальное — то же, что у мягкого,
и сценарии те же. Вернуть запись нельзя. Что остаётся: **журнал действий (`journal`) со значениями «было → стало»**, события в
outbox и у получателей, уведомления, копии базы. Удаляете персональные данные — позаботьтесь и о них.

- **Файлы** записи отвязываются и уходят из хранилища, как убранные из записи; файл со сроком хранения лежит до его конца.
- **`@noDelete`** и `@delete("hard")` вместе — ошибка модели.
- **Способ у агрегата один**: мягко удалённую запись физически уже не удалить. Сменить мягкое на физическое —
  решение миграции `drop: [Owner.deleted_at]`; удалённые до этого строки уберите тогда же (`sql`), иначе они снова станут обычными.
- **Ссылаться на стираемую запись может только то, что не удаляется или тоже стирается**: мягко удалённая остаётся строкой со
  ссылкой. Новая запись не может в той же команде сослаться (`backlink`) на созданную ею стираемую.

**Вместе со связанными** — их собственной командой: `invokesEach` выполняется до проверки ссылок, всё — в одной транзакции.
Осталась ссылка с другой стороны — откатывается всё:

```typespec
@by(Actor.Admin) @from(OwnerStatus.Active) @delete("soft", OwnerInUse)
@branch(#{ invokesEach: "pets.DeletePet", emits: #["OwnerDeleted"] })
DeleteOwnerWithPets(): void;
```

**Сценарий** — `then.deleted`: названы все удалённые записи и только они. Что стало потом, проверяют следующие шаги:

```yaml
steps:
  - when: { DeleteOwnerWithPets: {}, on: owner_1, by: Admin }
    then: { deleted: { Owner: owner_1, Pet: [pet_1, pet_2] }, events: [PetDeleted, PetDeleted, OwnerDeleted] }
  - read: { Owner: owner_1, by: Admin }
    then: { error: NotFound }
```

- **HTTP:** `POST /owners/{id}/delete`; успех — `204` без тела (и повтор с тем же `Idempotency-Key`).
  Нужен именно `DELETE /owners/{id}` — такой маршрут регистрирует код проекта (`api.routes`).
  Запись удалили сразу после другой успешной команды, раньше её ответа, — эта команда ответит `404`: выполнена, но показать уже нечего.
- **Событие** заполняется из записи до удаления. Уведомление (`@notify`), которому нужна сама удалённая запись, — ошибка модели:
  положите нужное в поля события.
- **Файлы** мягко удалённой записи остаются в хранилище: строка есть, и по ней их можно найти.
- **Нельзя:** у создания (`@factory`), у справочника, вместе с `@file`; восстановления и просмотра удалённых пока нет.
- **База:** [docs/storage.md](storage.md#удалённые-записи).

## Неудаляемые записи

`@noDelete` на агрегате — строки не удаляются из базы (история приёмов, журналы); мягкое удаление (`@delete`) с ним совместимо, `@delete("hard")` — ошибка модели. Запрет — в самой
базе: триггеры `specscript_no_delete` и `specscript_no_truncate` на таблице агрегата отказывают на `DELETE` и `TRUNCATE`
(и из `impl/`, и вручную). Добавили `@noDelete` — `specscript evolve` пишет миграцию с триггерами; сняли — только по решению
`allowDelete: [Агрегат]` в `migrations/next.yaml`. Тест миграций сравнивает и триггеры.

## Читаемость модели: правила, ограничения параметров, вызовы по условию

Три конструкции, чтобы исходник `.tsp` читался, а не только `out/model.md`.

**Именованное условие — `@rule`** (на агрегате). Условие, которое повторяется или длинное, пишется один раз:

```tsp
@rule("clinicVet", "actor.id in clinic.vetIds", "врач филиала")
@rule("clinicMedic", "actor.id in clinic.vetIds || actor.id in clinic.nurseIds", "врач или медсестра филиала")
model Visit { … }

@guard("clinicVet", NotClinicVet)                 // вместо выражения — имя
@guard("clinicMedic && !has(self.completedAt)", …)   // и внутри выражений
```

Имя подставляется как `(выражение)` во всех CEL агрегата (`@guard`, `when`, `set`, `@filter`, `@project`, `@readGuard`,
в других правилах); доступно то же, что в месте использования. В `out/model.md` — раздел «Правила» (со столбцом «Где применяется»: команды, представления, чтение по id), а в командах —
название правила со ссылкой. Симулятор, Go и SQL получают уже развёрнутое выражение — поведение то же, что без правила.

**Значение команды — `@let`** (на команде, с 1.5.0). Вычисление, которое нужно в нескольких местах одной команды
(сумма для поля, платежа и события), пишется один раз — с именем и подписью:

```tsp
@let("accepted", "coversRest ? self.total - self.paid : input.amount", "принятая сумма, коп.")
@effect("paid", "self.paid + accepted")
@effect("payments", "self.payments + [{'method': input.method, 'amount': accepted, 'paidAt': now}]")
@eventField(PaymentReceived, "amount", "accepted")
Pay(method: PaymentMethod, amount: int64): void;
```

Считается по состоянию до команды, как `@effect`; видно во всех выражениях команды (`@guard`, `when`, `set`,
`@eventField`, `creates`, `args`). Невыбранная ветка значение не вычисляет. `@let` может читать другие `@let` (цикл —
ошибка), `@rule` и связи; в фабрике `self` нет; внешние правила (`@externalRule`) — только в `@guard`. Тип выводится
из выражения; необязательное значение — только поле целиком (`input.note`), в месте использования — `has(имя)`.
Как и у `@rule`, имя раскрывается в выражение до симулятора, Go и SQL. Выбор: условие агрегата, нужное в нескольких
командах и представлениях, — `@rule`; хранимое и зависящее только от записи — `@derived`; вычисление одной команды,
зависящее от ввода, — `@let`; `check` замечает `@rule` со значением не bool, которое читает ровно одна команда. Правило, которое читают несколько команд, представление или другое правило, остаётся `@rule`: `@let` там не виден.

**Постусловие — `@ensures`** (на команде, с 1.5.0). Что верно после команды — проверка реализации, а не правило отказа:

```tsp
@ensures("payment-recorded", "result.paid == self.paid + accepted")
@ensures("one-payment-added", "size(result.payments) == size(self.payments) + 1")
```

`result` — запись агрегата после всей команды (эффекты, код `impl/`, статус, обратные ссылки, изменения после вызовов),
`self` — до неё (в фабрике `self` нет); видны `input`, `actor`, `now` и `@let`, связей нет: переход по связи
(`result.team.name`, `self.team.name`, в том числе через `@let`, `@rule` или переменную `map`/`exists`) — ошибка модели,
поле-ссылка (`result.teamId == self.teamId`) — можно. Проверяется там же, где
инварианты, до фиксации: нарушение — ошибка реализации (`specrt.EnsuresError`, как у инварианта), всё откатывается,
события и уведомления не уходят. `check` вычисляет постусловия на каждом сценарии: формальные эффекты модели не должны
их нарушать; у команды с кодом агента (`impl/`) — пропуск, проверка — в Go-тестах на настоящем коде. Условие для части
веток — в самом выражении (`"!coversRest || result.status == 'Paid'"`). `result` в других выражениях — ошибка. В
`out/model.md` и `explain` — раздел «Гарантирует» (поля — «до» и «после»).

**Ограничения параметров команды** — проверки ввода на самом параметре, а не в списке `@guard`
(у параметров представления — то же самое, включая нормализацию: до `@guard` и `@filter`):

```tsp
AddAttachment(
  @nonEmpty(FieldsRequired) name: string,
  @atLeast(1, EmptyFile) @atMost(5242880, FileTooLarge) size: int64,
  @oneOf(#["application/pdf", "image/png"], UnsupportedFileType) contentType: string,
  @atMost(10, TooManyLinks) @matches("^https?://[^ ]+$", BadLink) links: string[],
): void;
```

| Декоратор | Строка | Число | Список |
| --- | --- | --- | --- |
| `@nonEmpty(E)` | есть символы после `trim()` | — | есть элементы |
| `@atMost(n, E)`, `@atLeast(n, E)` | символов | значение | элементов |
| `@matches(re, E)` | RE2 (пишите `^…$`) | — | каждый элемент (строки) |
| `@oneOf(#[…], E)` | одно из значений | одно из значений | — |

`@oneOf` у параметра-перечисления сужает его значения: `@oneOf(#[Actor.Vet, Actor.Nurse], BadRole) role: Actor`.
У числа с `@scale(n)` (вес питомца в сотых килограмма) n в `@atMost`/`@atLeast` — целое: `@scale(2) @atLeast(100, TooLight)` — не меньше 1,00;
в читаемом виде — «не меньше 1,00» ([числа с фиксированной точкой](cel.md#числа-с-фиксированной-точкой-scale)).

Нарушение — указанная ошибка модели (422), как у `@guard`. Проверяются **до** `@guard` (сначала форма ввода, потом
правила бизнеса; роль и статус — ещё раньше), по порядку параметров: порядок параметров задаёт, какая ошибка будет
первой. Необязательный параметр — только если передан (`null` в сценарии — то же, что не передан).

**Нормализация параметра** — `@trim`, `@lowerAscii` (A–Z), `@lower` (по Unicode, кириллица тоже) на строковом параметре, до всех проверок: дальше (ограничения,
`@guard`, `when`, `set`, события) `input.<имя>` уже нормализованный — выражение не повторяется в проверке и в `set`:

```tsp
Register(@trim @lowerAscii @matches("^[^@ ]+@[^@ .]+[.][^@ ]+$", EmailInvalid) email: string,
         @trim @nonEmpty(NameEmpty) name: string): void;
@branch(#{ set: #{ email: "input.email", name: "input.name" } })
```

У нормализуемого параметра `pattern` и `maxLength` проверяются после нормализации: «  Petrov@Example.com » сервер примет, а
ограничение в схеме клиента остановило бы. Поэтому в OpenAPI они стоят отдельно — `x-normalized: { maxLength, pattern }` — и
названы в описании свойства рядом с тем, что делает сервер. Клиент проверяет их на уже нормализованном значении. `minLength`
остаётся ограничением поля: нормализация значение не удлиняет.
В `out/model.md` ограничения стоят у параметра, а в «Проверках» остаются правила бизнеса. В OpenAPI — ограничения
схемы запроса (`minLength`, `maximum`, `pattern`, `maxItems`, `enum`): клиент может проверить до отправки;
для `specscript evolve` это совместимое изменение («ограничения ввода изменились»), в том числе сужение перечисления через `@oneOf`.

**Вызов по условию и общие эффекты** — чтобы независимые «если» не размножали ветки:

```tsp
@branch(#{ to: AppointmentStatus.Cancelled, set: #{ cancelReason: "input.reason" }, emits: #["AppointmentCancelled"],
           invokes: #[#{ command: "vet.FreeSlot", when: "self.status == 'Confirmed'", args: #{ appointmentId: "self.id" } },
                      #{ command: "visit.Abort", when: "has(self.visitId)" }] })
```

`when` вызова считается по состоянию до команды; `has(...)` в нём разрешает необязательную связь.
Все выражения ветки — `set`, `creates.set`, `when` и `args` вызовов (`invokes`, `invokesEach`) — считаются по состоянию
до команды; новые значения записываются в агрегат после вызовов. Так считают и симулятор, и Go.
Так же — создание по условию: `creates: #{ when: "size(self.serviceCodes) > 0 && clinicVet", aggregate: "Invoice", … }`
(события `creates.emits` — только если создан). `@creates` на команде вместе с `@branch` — создаётся в каждой ветке,
перед собственными `creates` ветки.

Несколько созданных в ветке — списком, по порядку записи, в одной транзакции; у каждого свои `when`, `set`, `link`, `backlink`, `emits`:
`creates: #[#{ aggregate: "Invoice", … }, #{ when: "size(self.vaccineCodes) > 0", aggregate: "Vaccination", … }]`.
События о созданных — после событий самого агрегата, по порядку создания.

Имя у созданного — `as`: следующие `creates` ветки читают его в `set`, `id`, `when`:
`creates: #[#{ as: "invoice", aggregate: "Invoice", … }, #{ aggregate: "PaymentReminder", set: #{ invoiceId: "invoice.id" } }]`. Ссылаться можно
только на созданного раньше (в базе он вставляется первым) и без `when` (иначе его может не быть). Один вид несколько раз —
у каждого имя; в сценарии `then.created: { Vaccination: [ {…}, {…} ] }` — по порядку создания (при строковых id — `id` у каждого).
У команды с эффектом агента (порт в `impl/`) созданный — одного вида.
HTTP: команда, создающая один вид, отвечает `201` и `Location`; несколько видов — как обычная команда.
`@effect` и `@emits` вместе с `@branch` — общие для всех веток (в ветке остаётся только то, чем она отличается):

```tsp
@effect("paid", "self.paid + input.amount")
@effect("payments", "self.payments + [{'method': input.method, 'amount': input.amount, 'paidAt': now}]")
@emits(PaymentReceived)
@branch(#{ when: "self.paid + input.amount == self.total", to: InvoiceStatus.Paid, emits: #["InvoicePaid"] })
@branch(#{ to: InvoiceStatus.PartiallyPaid })
```

Большую модель делите на файлы по агрегатам (`tsp/appointment.tsp`, `tsp/pet.tsp`, в `main.tsp` — `import`): так читается diff.

# Связи между агрегатами

Ссылки, списки ссылок и обратные связи — в CEL они видны по имени связи.

## Связь «один ко многим»

`@refs(Staff, "vets") vetIds: string[]` — на поле агрегата или параметре команды.
В CEL `vets` — список агрегатов: `vets.all(v, v.status == 'Active')`,
`vets.filter(v, v.position == 'Vet').map(v, v.id)`.
`invokesEach: "vets.LeaveClinic"` в `@branch` — команда каждого из них в той же транзакции; список берётся по состоянию
до команды. С условием и параметрами — та же запись, что у вызова в `invokes` (в CEL `item` — текущий агрегат):
`invokesEach: #{ command: "appointments.Cancel", when: "item.status in ['Requested', 'Confirmed']", args: #{ … } }`.
Несколько — списком: `invokesEach: #[#{ command: "appointments.CancelForDeceased", when: … }, #{ command: "vaccinations.Renew" }]`.
Работает и по `@hasMany` (агрегаты, которые ссылаются на этот): у записи на приём остаются обычные конечные статусы, а список id
у питомца не нужен.
В хранилище — дочерняя таблица без внешнего ключа (список перезаписывается целиком; ссылки проверяет модель).

В сценарии несколько агрегатов одного вида — списком: `Appointment: [{ id: appointment_2 }, { id: appointment_3 }]`;
команда — над первым или над `on: appointment_3`; в `then` — по `id` или по порядку в `given`.
Ячейка матрицы засчитывается и тогда, когда команду вызвала другая команда; команде, которая не зависит
от статуса (из всех незавершённых, статус не меняет и не читает), достаточно одного сценария.

## Обратная связь и проекции

`@hasMany("appointments", Appointment, "petId")` у Pet — записи питомца (у которых `petId` = id; поле-список —
«содержит id»). Поле-ссылка может быть необязательным (`@ref(Clinic, "homeClinic") homeClinicId?: string` у Owner и
`@hasMany("owners", Owner, "homeClinicId")` у Clinic): запись без значения ничья — ни в одну связь не попадает
(в Go в памяти — nil не совпадает ни с каким id, в Postgres — колонка `NULL`, поиск по тому же индексу ссылки). Только для чтения: `@filter`, `@project`, `@readGuard` и команды — `@guard`, `when`, `set`, `args` у `invokes`,
`creates.set` (по состоянию до команды, в той же транзакции; в фабрике — нет: агрегата ещё нет). Менять связанные агрегаты —
их командами (`invokes`, `invokesEach`). Хранилище ищет по колонке (индекс ссылки) или по дочерней таблице списка
(индекс по значению). В сценарии связанные агрегаты — из `given`, по порядку id.

Связь читается и как поле значения — у элемента списка и у связанного агрегата; связанное подгружается по ходу вычисления
(в Go — в той же транзакции, один раз на id):

```tsp
@readGuard("appointments.exists(a, actor.id in a.clinic.vetIds)")          // запись → её филиал
@notify(#{ to: "pet.appointments.filter(a, a.status == 'Confirmed').map(a, a.vetId)", text: "…" })   // питомец события → его записи
```

Так пишутся правила чтения, проверки команд, `@filter`/`@project` и `@notify` (в `to` пустые получатели пропускаются).
В `@derived` и `@invariant` связей нет — они вычисляются без хранилища; «вычисляемое по связям» — выражением там, где оно нужно,
или `@rule`. В сценарии связанные агрегаты — в `given`.

```tsp
@hasMany("invoices", Invoice, "ownerId")
@rule("debt", "sum(invoices.filter(i, i.status in ['Issued', 'PartiallyPaid']).map(i, i.total - i.paid))")
model Owner { … }

@guard("creditLimit - debt >= input.amount", CreditLimitExceeded)   // в команде Owner
```

Проекция — представление, которое отдаёт не агрегат, а модель с полями на CEL:

```tsp
model VaccineLine { vaccine: string; dueOn: plainDate; overdue: boolean; }
model PetCard { name: string; vaccinations: VaccineLine[]; hasOverdue: boolean; }

@views(Pet)
interface PetScreens {
  @by(Actor.Owner) @guard("pet.ownerId == actor.id", NotYourPet)
  @filter("self.id == input.petId")
  @project(#{
    name: "self.name",
    vaccinations: "vaccinations.filter(v, v.status != 'Renewed').map(v, {'vaccine': v.vaccineCode, 'dueOn': v.dueOn, 'overdue': v.status == 'Overdue'})",
    hasOverdue: "vaccinations.exists(v, v.status == 'Overdue')",
  })
  OwnerPetCard(@ref(Pet, "pet") petId: string): PetCard[];
}
```

- Структура — литерал словаря `{'поле': значение}`; тип — по месту (поле проекции, элемент `map`, элемент списка в `set`,
  `args`, `eachArgs`: `prescriptions: "self.prescriptions + [{'drug': input.drug, 'dosage': input.dosage, 'days': input.days}]"`), поля проверяются.
- Списки: `xs[i]` (вне границ в Go — нулевое значение; пишите `size(xs) > i ? xs[i].name : ''`).
- Даты: `addDays(дата, n)` — на n дней позже, `-13` — раньше: «за 14 дней, включая сегодня» — `v.givenOn >= addDays(input.today, -13)`. Месяцы и число месяца — `addMonths`, `dayOfMonth` (docs/reading.md).
- Go: тип проекции в `domain`, `Service.OwnerPetCard` → `[]PetCard`; HTTP — `{ "items": [PetCardView...] }`.
- Сценарий: `then: { items: [{ поля }, ...] }` (или `rows` — то же самое, как у сводки) — по порядку; у каждого элемента сравниваются указанные поля, и в списках объектов
  внутри элемента — тоже только указанные (длина списка — строго): новое поле проекции не требует править старые ожидания.

### Один результат: расчёт по записи

Модель результата без `[]` — не список, а одно значение (1.49.0): стоимость, доля, доступность с причиной — то, что клиент видит до команды.

```tsp
model DeliveryCost { distance: int64; price: int64; }

@views(Route)
interface RouteViews {
  @by(Actor.Client)
  @filter("self.id == input.routeId && self.status == 'Open'")
  @project(#{ distance: "self.distance", price: "self.distance * self.tariff * input.weight" })
  DeliveryCostOf(routeId: string, weight: int64): DeliveryCost;
}
```

- В `@filter` обязательно условие `self.id == input.<обязательный параметр>`, остальное — через `&&`: иначе подошло бы несколько записей.
  `@orderBy`, `@page`, `@count`, `@sortable` — нельзя.
- Записи нет или она не проходит `@filter` — отказ `NotFound` (HTTP 404): снаружи эти случаи не отличить. Отказ с причиной — `@guard`.
- Go: `Service.DeliveryCostOf` → `(DeliveryCost, error)`; HTTP — сам объект, без `items`. Сценарий: `then: { result: { price: 150000 } }`.
- Состояние не меняется, событий нет. Чего нет в CEL (степень, логарифм) — [расчёт в `impl/`](#расчёт-в-impl).
- `Row[]` → `Row` у существующего представления — несовместимое изменение API: ответ другой формы.

### Расчёт в impl/

Степень, логарифм, ответ внешней системы — чего нет в CEL, считает код проекта (1.64.0). `@externalRule` с результатом-моделью — это
расчёт; вызывается он целиком в `@project`:

```tsp
/** Равные платежи с ежемесячной ставкой. */
@externalRule
op installment(payment: Payment, amount: int64, rate: int32, months: int32): Installment;

@views(Payment)
interface PaymentViews {
  @by(Actor.Clerk)
  @guard("input.months in [3, 6, 12]", TermNotOffered)
  @filter("self.id == input.paymentId")
  @project("installment(self, input.amount, input.rate, input.months)")
  InstallmentOf(paymentId: string, amount: int64, rate: int32, months: int32): Installment;
}
```

- Роли, `@guard`, отбор и `NotFound` — в модели, как у любого представления с одним результатом: до расчёта доходит только разрешённый запрос.
  Аргументы — CEL по записи, её связям, `input`, `actor` и `now`; агрегат передаётся целиком (`*domain.Payment`).
- Реализация — метод порта `Effects.Rules`: `Installment(ctx, payment, amount, rate, months) (Installment, error)`. `error` — сбой расчёта,
  а не отказ: отказ с причиной — `@guard` или поле результата. Обязательный список без строк — пустой, а не `nil`.
  Нет реализации — `specrt.ErrRulesMissing`.
- Расчёт идёт внутри транзакции чтения и при её повторе вызывается ещё раз: он ничего не меняет и отвечает быстро.
- В сценарии ответ расчёта задан: `given: { rules: { installment: { monthly: 34003, … } } }` — все обязательные поля. Без него сценарий, который
  дошёл до расчёта, — ошибка `check`. Сценарий проверяет права, отбор и отказы; саму формулу проверяют тесты `impl/`.
- Вызвать расчёт в `@guard`, в `set` или в одном поле `@project(#{ … })` нельзя — ошибка модели. Списка расчётов (`Installment[]`) тоже нет.

## Необязательная связь в ветке и `?:` с `null`

`has()` в `when` ветки, `creates` и вызова открывает необязательные связи и значения в `set`, `creates.set` и `args`:

```tsp
@branch(#{ when: "has(input.visitId)", creates: #{ …, set: #{ clinicId: "visit.clinicId" } } })
@creates(LabResult, …, #{ set: #{ clinicId: "has(input.visitId) ? visit.clinicId : null" } })   // null — поля нет
```

В `?:` ветка `null` или необязательное значение делает результат необязательным — для необязательного поля.
Другая ветка может быть и литералом значения перечисления: `@effect("coveredBy", "input.fromInsurer ? 'Insurance' : null")`.
Условия можно продолжать: `"tooEarly ? 'TOO_EARLY' : paymentDay ? 'PAYMENT_DAY' : null"` — причина отказа или пусто.

## id в сценариях и образцах: `агрегат_число`

Там, где id агрегата — число или UUID, в сценариях и образцах он пишется с префиксом: `invoice_1`, `vaccination_3`,
`period_2026`. Префикс — имя агрегата в `snake_case` или свой: `storage.idPrefix: { Appointment: appt }` → `appt_1`.

- **Число — это ключ.** У `@idKey("uuid", #{ surrogate: true })` запись та же, UUID для симулятора и тестов выводится из числа. В API, событиях
  и базе префикса нет. Число без префикса (`"17"`) тоже принимается, но без проверки вида ссылки.
- **Запись понимается и внутри текста:** `link: "/appointments/appt_1"` — это `/appointments/1`.
- **Без префикса:** id-строки (обычный агрегат без числовых ключей, `@idKey("text")`, справочник — `RUB`) и id не агрегатов
  (участники: `as:`, `createdBy`).
- **Проверка вида ссылки.** Там, где модель знает вид id (`id` в `given`, `@ref`, `@refs`, параметры-ссылки, `when.on`,
  `then.ids`), чужой префикс — ошибка `check`: «`visit_1` — это id Visit, а здесь id Invoice».
- **Созданные командой** получают следующий номер после id этого вида в `given`: есть `vaccination_1` и `vaccination_2` —
  будет `vaccination_3`, нет ни одной — `vaccination_1`. Одинаково в симуляторе и Go-тестах (`specrt.ScenarioIDs`); id можно
  писать в `then.created` и ссылаться на него в `then`.
- **Сообщения `check`** показывают id так, как они записаны в сценарии; у числа — подписью: `"1"  [1 — vaccination_1]`.

## Номер для людей из последовательности (`@number`)

```tsp
@label("номер") @number("ПР-{yyyy}-{seq:5}") @unique(AppointmentNumberTaken) number: string;   // ветклиника: ПР-2026-00001
```

Обязательное строковое поле заполняется при создании агрегата, в транзакции команды: `{seq}` — очередное число
(`{seq:5}` — с нулями), `{yyyy}` — текущий год. В Postgres — `CREATE SEQUENCE <таблица>_<колонка>_seq OWNED BY` колонке.

- **Явное значение важнее номера.** Поле, заданное в `creates` через `copy` или `set`, получает это значение, и номер на него
  не тратится: повторный документ можно создать с номером исходного. Одинаково в симуляторе и в Go (с 1.41.1).
- Откат команды номер не возвращает (в нумерации возможны пропуски), с новым годом счёт не сбрасывается. Уникальность — `@unique`.
- **В сценарии.** Поле `@number` агрегата из `given`, если значение не задано, заполняется по шаблону из числа id
  (`appointment_3` → `ПР-2026-00003`; id не число — по порядку в `given`): писать номер в каждом `given` не нужно, а номер
  из образца не повторяется. Созданный командой получает следующий после наибольшего. Одинаково в симуляторе, памяти и
  Postgres. Шаблон с `{yyyy}` в `then` привязывает сценарий к году — год лучше не проверять.
- id агрегата в тексте уведомления (`'… по счёту ' + event.invoiceId`) при числовых ключах покажет человеку ключ или UUID:
  `check` перечисляет такие правила `@notify` в замечаниях — в текст ставят номер.

## Справочники

```tsp
/** Позиция прейскуранта — услуга клиники. Цена — в копейках. */
@label("Услуга")
@dictionary("dict_service", Actor.Admin)        // таблица и кто ведёт
@codePattern("^[a-z][a-z0-9_]*$")
model PriceItem {
  @label("цена, коп.") price: int64;             // свои поля — полями модели
}

/** Вид животного — системный справочник: коды задаёт модель, интервал прививок ведёт администратор. */
@dictionary("dict_species", Actor.Admin, SpeciesAttrs)
enum Species {
  @label("собака") @dictionaryValue(#{ vaccinationIntervalDays: 365 }) Dog,
  @label("кошка") @dictionaryValue(#{ vaccinationIntervalDays: 365 }) Cat,
}
model SpeciesAttrs { @label("интервал прививок, дней") @editable vaccinationIntervalDays: int32; }
```

В правилах — строкой справочника: у питомца `@ref(Species, "speciesRow") species: Species`, срок следующей прививки —
`addDays(date(now), speciesRow.vaccinationIntervalDays)` (`examples/vetclinic/tsp/pet.tsp`).

- **Одна строка — и справочник готов.** Модель с `@dictionary` становится агрегатом (без `@aggregate`, `@status`, `@initial`)
  со стандартными полями: `id` — код значения, `status` — `Active | Inactive`, `title`, `sortOrder`, `description?`,
  `validFrom?`, `validTo?`. В базе — `code` (первичный ключ, текст при любых `storage.keys`), `is_active`, `title`,
  `sort_order`, `description`, `valid_from`, `valid_to`; `created_at`/`updated_at` — при `storage.audit`.
- **Команды и представление появляются сами** (ведёт участник из `@dictionary`): `Create<Имя>(code, …поля)` — код задаётся
  один раз, занят — `AlreadyExists`; `Update<Имя>(…поля)` — все поля, кроме кода, и у недействующего тоже;
  `Set<Имя>Active(active)`; представление `<Имя>List` — по `sortOrder`, затем по коду, для всех участников.
  Значения не удаляются (`@noDelete`). Сценарии на стандартные команды необязательны — check о них не напоминает.
- **Подписи:** у команд справочника — «Добавить значение», «Исправить значение», «Действует / не действует» (страницы прав,
  журнал, история показывают их, а не коды). Свои и название справочника — `@dictionaryLabels(#{ title: "Роль сотрудника",
  create, update, active })` на той же модели или enum (у системного справочника на enum иначе — название enum).
- **Код Go:** команды, чтение и списки справочников — в пакете `go/domain/dict` (файл на справочник), их типы — в `go/domain/core`.
- **Ссылка на значение** — обычный `@ref(Diagnosis, "diagnosis") diagnosisCode?: string`: в базе — внешний ключ на `code`.
  Правило «только действующее значение» — обычным `@guard("diagnosis.status == 'Active'", …)`: это бизнес-решение.
- **Системный справочник** — `@dictionary` на enum: агрегат назван по таблице (`dict_species` → `DictSpecies`), команды создания нет. Строки значений создаёт
  схема базы (названия — из `@label`), новое значение enum — `INSERT … ON CONFLICT DO NOTHING` в миграции; название,
  порядок, описание, даты и «действует» дальше ведёт приложение. Поля этого enum в других таблицах получают внешний ключ
  на `code`. В сценариях и тестах значения есть всегда; чтобы выполнить команду над значением, укажите его в `given`.
- **Свои поля системного справочника** — модель третьим параметром, значения — у значений enum; их задаёт модель
  (в базе обновляются миграцией), приложение не меняет: `@dictionary("dict_species", Actor.Admin, SpeciesAttrs)`,
  `@dictionaryValue(#{ vaccinationIntervalDays: 365 }) Dog`. Поля — обязательные `string`, `int`, `boolean`.
- **Поле, которое ведёт приложение** — `@editable` у поля модели (`@editable vaccinationIntervalDays: int32`): оно в команде `Update<Справочник>`,
  значение из `@dictionaryValue` — начальное (для новой строки), заполнение таблицы его правку не перезаписывает.
- **Строка справочника в правилах** — `@ref` с enum на поле или параметре команды этого enum:
  `AddPet(@ref(Species, "speciesRow") species: Species)` и в CEL `speciesRow.vaccinationIntervalDays` (агрегат справочника
  строится сам — поэтому в `@ref` enum). Тип поля или параметра остаётся enum.
- **Одна таблица на несколько enum** — тот же `@dictionary("dict_channel", …)` на каждом: один справочник
  (`DictChannel`), строки — объединение кодов, поля каждого enum ссылаются на него. Название и описание
  справочника — `@label` и описание модели полей (третий параметр; модель может быть пустой: `model Channel {}`).
  Один код с разными `@label` в разных enum — в таблице первое название, `check` об этом сообщает.
  Справочники, ставшие общим, `evolve` узнаёт по таблице: она остаётся, удалить предложит только лишние.
- **Проверки стандартных команд.** «Действует по» раньше «действует с» — отказ `DictionaryPeriodInvalid` (всегда);
  формат кода — `@codePattern("^[A-Za-z][A-Za-z0-9_]*$")` на модели, иначе `DictionaryCodeInvalid`.
- **В Postgres-тестах** значение справочника, на которое ссылается `given`, но которого в нём нет, создаётся заготовкой
  по образцу: команда может копировать код в другую запись, и внешний ключ это примет — как в памяти и в симуляторе.
  Представление по самому справочнику покажет такую заготовку — `check` пишет об этом в замечаниях.
- Справочник с явной таблицей (`storage.tsp`) не поддержан; имя таблицы и колонок можно переопределить в `storage.tables`.

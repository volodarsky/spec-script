# Сервис: вход, HTTP, таймеры, точка запуска

## Сервис целиком (`go/app`)

Всё, что одинаково у проектов, собирает сгенерированный пакет `go/app` (`zz_app.go`, при `storage.kind: postgres` и
`api.kind: http`): база (`pg.Open` при `storage.schema`), миграции (`storage.migrations.embed`), сервис модели, HTTP API,
вход (`api.auth`; без него — заголовки и предупреждение в логе), доставка событий в Kafka (`events.broker`), проходы
таймеров. `main` проекта (его пишет `specscript init`) выбирает только своё:

```go
cfg, err := app.FromEnv(os.Getenv)   // VET_DATABASE_URL, VET_HTTP_ADDR, VET_KAFKA_BROKERS, VET_TZ (project.envPrefix: VET)
if err == nil {
	err = app.Run(ctx, log, cfg, impl.Effects(), app.Options{
		Routes:      func(mux *http.ServeMux, svc *domain.Service) { /* @httpImpl, экраны, свой вход: /auth/login */ },
		ActorRoutes: func(mux *http.ServeMux, svc *domain.Service, actor api.ActorFunc) { /* свои маршруты, которым нужен участник (с 1.94.0) */ },
		Background:  []func(context.Context, *domain.Service) error{ /* внешние системы, specrt.Loop */ },
		Setup:       func(ctx context.Context, db *pgxpool.Pool, svc *domain.Service) error { /* своё хранение impl/ в той же базе */ return nil },
		Actor:       sessions.Actor,   // свой вход (api.actor: session): кто выполняет запрос; без него — api.auth или заголовки
		Subscribers: &domain.Subscribers{ /* обработчики событий impl/ */ },
	})
}
```

- **События** из outbox доставляет один `pg.Relay`: в Kafka (`events.broker: kafka` и заданы брокеры) и обработчикам
  `Options.Subscribers`, при Kafka — [после подтверждения брокера](events.md#kafka-и-обработчики-вместе); ни того ни другого — события копятся в outbox (предупреждение в логе).
- **Участник в своих маршрутах** — `Options.ActorRoutes`: `actor(r, роли)` отвечает так же, как у сгенерированных маршрутов, с любым способом входа.
- **Вход:** `Options.Actor` — свой (сессия в cookie, `api.actor: session`); нет — схемы `api.auth`; нет и их — заголовки
  X-Actor (предупреждение: сервис только за шлюзом).

Переменные окружения — с префиксом `project.envPrefix` (по умолчанию имя проекта: `VETCLINIC_DATABASE_URL`). Остановка по
`SIGTERM` — штатная: HTTP дожидается запросов, проходы и доставка завершаются. Go-зависимости сервиса (`pgx`, `franz-go`,
для `api.auth` — `go-oidc`, `x/oauth2`) `gen` сам добавляет в `go.mod` тех же версий, что у инструментов.

Своя точка запуска — `project.app: false`: `go/app` не генерируется (если был — `zz_*` удаляются), сервис собирается из
своего `main`; `verify` перестаёт проверять каталог `app`. Остальные пакеты (`domain`, `pg`, `api`, `kafka`) генерируются
как обычно.

## Подключение к Kafka

С 1.42.0 вход и шифрование задаются переменными (здесь `project.envPrefix: VET`):

| Переменная | Значение |
| --- | --- |
| `VET_KAFKA_BROKERS` | адреса через запятую |
| `VET_KAFKA_SASL_MECHANISM` | `PLAIN`, `SCRAM-SHA-256` или `SCRAM-SHA-512`; нет — без входа |
| `VET_KAFKA_SASL_USERNAME`, `VET_KAFKA_SASL_PASSWORD` | имя и пароль; обязательны вместе с механизмом |
| `VET_KAFKA_TLS` | `true` — шифрование, корневые сертификаты системные |
| `VET_KAFKA_TLS_CA` | файл PEM со своим корневым сертификатом; включает TLS |

Неверное сочетание — ошибка запуска с именем переменной, пароль в неё не попадает. `PLAIN` без TLS передаёт пароль открыто:
включайте их вместе.

Для остального (сертификат клиента, сроки, сжатие) — свой клиент. `kafkart.NewClient` берёт настройки из переменных и добавляет ваши:

```go
app.Options{
	KafkaClient: func(cfg app.Config) (*kgo.Client, error) {
		return kafkart.NewClient(cfg.Kafka, kgo.ProducerBatchCompression(kgo.ZstdCompression()))
	},
}
```

## Внешние хранилища (`resources`)

С 1.93.0. Раздел `resources` в `profile.yaml` подключает к сервису корзины S3 (AWS, MinIO). Адреса и ключи — только в переменных
окружения; модель о хранилищах не знает. Порядок загрузки файла — [storage.md](storage.md#файлы-в-объектном-хранилище).

```yaml
resources:
  documents: { kind: objectStorage, provider: s3, retention: true }   # retention: корзина должна уметь защищать от удаления
  previews:  { kind: objectStorage, provider: s3, required: false }   # по умолчанию required: true
  scans:     { kind: objectStorage, provider: s3, check: deferred }   # команда ждёт проверки файла
```

```go
app.Options{
	SetupResources: func(ctx context.Context, db *pgxpool.Pool, svc *domain.Service, r app.Resources) error {
		files = &filert.Uploads{DB: db, Store: r.Documents}   // до маршрутов и фоновых задач
		return nil
	},
}
```

Переменные — `VET_DOCUMENTS_ENDPOINT`, `_BUCKET`, `_ACCESS_KEY`, `_SECRET_KEY` и [остальные](storage.md#файлы-в-объектном-хранилище);
свой префикс — `envPrefix` хранилища. Свой источник ключей или хранилище для тестов — `Options.Resources: app.Resources{Documents: &filert.Mem{}}`.

| Что случилось | Обязательное | Необязательное |
| --- | --- | --- |
| переменных нет | сервис не стартует, названа переменная | сервис работает; методы отвечают `filert.ErrUnavailable` — 503 |
| настроено неполно или с ошибкой | не стартует | не стартует |
| недоступно при запуске; корзины нет, она без версий или без защиты | не стартует | предупреждение в журнале; вернётся — заработает без перезапуска |
| пропало во время работы | его маршруты — 503 `Unavailable`, остальные работают | то же |

- **`check: deferred`** (с 1.105.0) — команды с файлом этого хранилища выполняются после его проверки: [storage.md](storage.md#отложенная-проверка-файла).
- **Готовность.** `r.Ready(ctx)` проверяет обязательные хранилища, `r.Problems(ctx)` — все, поимённо; в хранилищах они ничего не меняют.
  Маршрут готовности — ваш: `ready := specrt.CheckEvery(10*time.Second, r.Ready)`, чтобы частый опрос не шёл в S3 каждый раз.
  В проверку живости (liveness) хранилище не включайте: перезапуск его не вернёт.
- **Проверка среды до запуска** — `r, stop, err := app.OpenResources(cfg)`, затем `r.Problems(ctx)`.
- **Остановка** ждёт запросы и фоновые задачи не дольше `VET_STOP_TIMEOUT` (30s), затем `Run` возвращает `specrt.ErrStopTimeout`.
  Передачу файла, которая не уложилась в 10 секунд, сервис обрывает.
- Нужны `storage.kind: postgres`, `api.kind: http` и `go/app`. Незнакомый ключ в разделе — ошибка. Без раздела сервис генерируется как раньше.

## Префикс API, экраны и обёртка

`api.basePath: /api/v1` — все сгенерированные маршруты (и `openapi.json`, и вход `/auth/…`) — под префиксом, `Location`
созданного — с ним же; в OpenAPI пути — без префикса, он в `servers[0].url`. `api.BasePath` — тот же префикс в Go
(свои маршруты `@httpImpl`: `api.BasePath + "/visits/{id}/add-attachment"`).

`app.Options.Root` — обработчик «/» (экраны SPA, статика): всё, что не API и не свои маршруты. `app.Options.Wrap` — обёртка
корневого обработчика (заголовки безопасности, журнал запросов, CORS):

```go
app.Options{
	Root: spa.Handler(),   // index.html на всё остальное
	Wrap: func(h http.Handler) http.Handler { return secure.Headers(h) },
}
```

## Клиент TypeScript (`api.ts`)

`api.ts: { dir: web/src/api }` — `gen` пишет клиент веб-интерфейса по OpenAPI сервиса и подписям модели; руками его не
правят (`zz_*.ts`), `verify` проверяет типы строго (`tsc --strict`).

| Файл | Что |
| --- | --- |
| `zz_api.ts` | типы всех схем (`AppointmentView`, `CancelRequest`, `OwnerList`, `ErrorBody`), `createApi()` — функция на каждую операцию (`operationId`), `ApiError`, `etagOf()` |
| `zz_labels.ts` | подписи модели: ошибки (подпись и описание), значения перечислений, команды, агрегаты, поля — те же, что в `out/model.md` |
| `zz_hooks.ts` | при `reactQuery: true` — `apiHooks(api)`: `useQuery` на чтение, `useInfiniteQuery` на страницы (`…Pages`), `useMutation` на команды |

```ts
import { createApi, etagOf, ApiError } from './api/zz_api'
import { enumLabel, commandLabel } from './api/zz_labels'

const api = createApi()                                   // адрес — api.basePath от адреса страницы; cookie сессии — same-origin
const day = await api.clinicDay({ clinicId: 'msk_center', day: '2026-11-10' })
const appt = await api.getAppointment(id)
try {
  await api.cancel(appt.id, { reason: 'уезжаем' }, { ifMatch: etagOf(appt) })   // изменилась после чтения — 412
} catch (e) {
  if (e instanceof ApiError) toast(e.title)               // «Владелец отменяет запись не позже чем за 2 часа до начала…»
}
appt.allowed.map(c => commandLabel(c))                    // кнопки: «Подтвердить», «Отменить»
enumLabel('AppointmentStatus', appt.status)               // «подтверждена»
```

- **Без зависимостей:** ядро — `fetch`. Свои заголовки (токен, участник за шлюзом) — `createApi({ headers: () => ({ Authorization: … }) })`;
  другой адрес — `baseUrl`; тесты — `fetch`.
- **Ошибка** — `ApiError`: `status`, `code` (код сервиса), `title` — текст для человека: подпись ошибки модели, нет —
  её описание, нет и его — общий текст по статусу; `field`, `reason` — у неверного запроса (400); подробности 5xx не показываются.
- **Версия:** `etagOf(ответ)` — ETag агрегата из последнего ответа; `ifMatch` команды — «только если не менялся».
- **Хуки:** `const { useClinicDay, useCancel } = apiHooks(api)` — один раз в модуле; после любой команды запросы API
  запрашиваются заново (команда меняет и связанные записи). Нужен `@tanstack/react-query` в проекте интерфейса.
- **Файлы** (`@file`): `api.attachFile(id, { file, input? }, { idempotencyKey })`, выдача — `Blob`.
- Маршруты `@httpImpl` и свои маршруты `impl/` (вход, выгрузки) — не в клиенте: их пишет проект.

## Сборка без node_modules (`specscript vendor-runtime`)

Проект ссылается на общий Go-код инструментов (`specrt`, `pgrt`, `kafkart`, `authrt`) в `node_modules`: сборке образа
нужны `npm ci` и доступ к GitHub. `specscript vendor-runtime` копирует его в `go/third_party/specscript` и меняет
`replace` в `go.mod` — каталог `go/` собирается сам по себе. Копию коммитят; `npm run gen` обновляет её вместе с версией
инструментов (руками не правят); `specscript vendor-runtime --off` — обратно на `node_modules`.

## Коды ответа при обрыве и сроке

- **499** `ClientClosedRequest` — клиент ушёл, не дождавшись ответа (контекст запроса отменён): не сбой сервиса, в журнал —
  INFO (как у nginx). Счётчики ошибок 5xx его не видят.
- **503** `Unavailable` — [внешнее хранилище](#внешние-хранилища-resources) не подключено или не отвечает: в журнал — WARN с причиной, клиенту — только код.
- **504** `Timeout` — истёк срок запроса на стороне сервера (`context.DeadlineExceeded`): сбой, в журнал — ERROR. С 1.81.0 срок ставит `app.FromEnv`: `<PREFIX>_REQUEST_TIMEOUT`,
  по умолчанию `30s`, `0` — без срока; своя точка запуска — `api.WithTimeout`. В него входит ожидание соединения с базой: под перегрузкой клиент получает 504, а не ждёт без конца.
  Команда к этому времени могла и выполниться — повторяйте её с тем же ключом запроса. На маршруты `Options.Routes`, приём Kafka и таймеры срок не действует.
- **500** — прочие ошибки, не модели: ERROR с причиной.

## Подписи модели в Go (выгрузки, журнал, экраны `impl/`)

Тексты `@label` — те же, что в читаемом виде (`domain/core/zz_labels.go`, из того же IR): `impl/` строит выгрузки и экраны
без повторения текстов.

```go
domain.AppointmentStatus("Requested").Label()       // «заявка» — у каждого перечисления; роли: domain.RoleVet.Label()
domain.CommandLabel("Request")                       // «Записаться»; журнал хранит имя команды и агрегата строками
domain.AggregateLabel("Appointment"), domain.ViewLabel("ClinicDay")
domain.FieldLabel("AppointmentSlot", "ownerPhone")   // «телефон владельца»
for _, f := range domain.Fields("AppointmentSlot") { … } // заголовки CSV: f.Name (как в JSON), f.Label, f.Scale (знаков после запятой), f.Optional
domain.ErrorLabel("CancelTooLate"), domain.ErrorDoc("CancelTooLate")   // ошибка по коду из ответа API: подпись и описание
domain.EnumLabel("AppointmentStatus", "Requested")   // значение перечисления по именам строками (выгрузка, журнал)
domain.EnumLabel("Actor", "Owner")                   // роль — по имени перечисления ролей; нет подписи — само значение
```

Нет подписи — имя (значения, команды, поля, ошибки).

**Журнал действий** (`journal: true`) для экранов: `svc.JournalAfter(ctx, after, limit)` — по порядку записи (выгрузка,
синхронизация); `svc.JournalBefore(ctx, before, limit)` — от новых к старым («последние действия»): `before = 0` — с самой
новой, следующая страница — `before` = номер последней записи страницы.
Хронология объекта для экрана (история сделки, `GET /deals/{id}/history` в `impl/`) — `svc.JournalOf(ctx, refs, after, limit)`:
записи, где команда выполнялась над одним из объектов, создала его (`created`) или выполнялась над агрегатом, который на
него ссылается (`refs` — поля `@ref`/`@refs` агрегата команды после неё; справочники — нет): расход добавлен и удалён —
обе записи в хронологии сделки, хотя id расхода экрану не известен. По порядку, страницами по `after`.
Объект — агрегат и id (`specrt.Ref{Aggregate: "Deal", ID: id}`): при числовых ключах id разных агрегатов совпадают.
В Postgres — по индексу `(aggregate, aggregate_id)` и GIN по `created` и `refs`.

## Проходы таймеров (`@timer`)

Команда-таймер — над каждой записью из представления «кому пора», от имени системы. Связка — в модели:

```tsp
/** Напоминание владельцу — за сутки до начала, один раз. */
@by(Actor.System)
@timer(#{ view: "DueReminders", every: "minute" })          // или every: "day", at: "10:00" (пояс проекта); "hour"
@from(AppointmentStatus.Confirmed)
@guard("minutesBetween(now, self.startsAt) <= 1440", TooEarlyToRemind)
Remind(): void;
```

Генерируется `domain/zz_timers.go`: `domain.Timer<Агрегат><Команда>(ctx, svc, log)` — один проход (его зовут тесты) и
`domain.RunTimers(ctx, svc, loc, log)` — все проходы по расписанию (его запускает `go/app`). Запись, которую успели
изменить между представлением и командой, отказывает проверкой — это не сбой; прочие ошибки — в лог, запись подождёт
следующего прохода. Представление — того же агрегата, с `System` в `@by` и без обязательных параметров; у команды —
`System` в `@by` и тоже без обязательных параметров. Таймер с параметром (`today`) или другим источником — `@timer` без
настроек, проход пишет `impl/` (`specrt.EachRecord`, `specrt.Daily`, `specrt.Loop`).

### Срок от входа в статус

«Клиент не ответил за трое суток» — срок считается от перехода в статус. Момент входа — обычное необязательное поле:
вход его ставит, выход очищает, инвариант следит, чтобы не забыли ни то, ни другое.

```tsp
@invariant("waiting-since", "(self.status == 'Waiting') == has(self.waitingSince)")
…
@to(S.Waiting) @effect("waitingSince", "now")  Ask(): void;
@to(S.Open)    @effect("waitingSince", "null") Answer(): void;
```

Представление и команда таймера сравнивают `minutesBetween(self.waitingSince, now)`. Напишите сценарий с шагами «вышла и
вошла снова — срок считается заново». Команда без смены статуса срок не меняет, если сама не пишет в это поле.

## Вход (`api.auth`): OIDC, OAuth2

Схемы входа описываются в профиле, проверка токенов и поиск участника генерируются (`go/api/zz_auth.go`, рантайм —
`specdev/specscript/authrt`). Сервис — сервер ресурсов: токен проверяется на каждом запросе; страницу входа показывает
провайдер (Keycloak и любой OIDC). Адреса и секреты — переменные окружения (`env:ИМЯ`): на каждом стенде свои.

```yaml
api:
  kind: http
  auth:
    staff:                                # сотрудники
      kind: oidc                          # JWT: подпись по ключам издателя (discovery, JWKS), iss, срок, aud (если задан)
      issuer: env:VET_STAFF_ISSUER        # https://kc.example/realms/clinic
      audience: env:VET_STAFF_AUDIENCE    # необязательно
      login: { clientId: env:VET_STAFF_CLIENT_ID, clientSecret: env:VET_STAFF_CLIENT_SECRET, redirect: env:VET_STAFF_REDIRECT_URL }
      id: { claim: preferred_username }   # id участника — значение claim (по умолчанию sub)
      active: [Active]                    # запись участника есть — вход только в этих статусах (уволенный — 403)
      roles:
        field: position                   # роль из поля участника в базе (перечисление или их список)
        claim: realm_access.roles         # и (или) из токена
        map: { vetclinic-admin: Admin }   # значение -> роль модели
    owners:                               # другой realm (или тот же — с roles.claim и map)
      kind: oidc
      issuer: env:VET_OWNER_ISSUER
      id: { claim: phone_number, view: Owner.OwnerByPhone }   # участник по представлению модели: один параметр, @by с System
      role: Owner                         # одна роль у всех токенов схемы
    partners:
      kind: oauth2                        # непрозрачный токен — проверка у сервера авторизации (RFC 7662)
      introspect: env:VET_INTROSPECT_URL
      clientId: env:VET_INTROSPECT_CLIENT
      clientSecret: env:VET_INTROSPECT_SECRET
      role: Admin
    dev:
      kind: headers                       # X-Actor / X-Actor-Id без проверки — только при VET_DEV_HEADERS=1
      enabled: env:VET_DEV_HEADERS
```

- **Токен** — `Authorization: Bearer`: JWT — схема oidc по издателю (`iss`), иначе — introspection схем oauth2.
- **Участник по изменяемому полю** (`id: { claim, view }`): если команда меняет это поле (телефон), значение у провайдера
  само не изменится, и участник не войдёт. Решите, кто обновляет учётную запись: сотрудник вручную или подписчик события.
- **Вход через сервис** (`login`): `GET /auth/<схема>/login?return=/путь` → провайдер (authorization code + PKCE, nonce) →
  `GET /auth/<схема>/callback` → сессия: токены на сервере (`authrt.PgSessions` — таблица `auth_session`, она появляется
  в схеме и миграции сама), у браузера — cookie (`HttpOnly`, `SameSite=Lax`); истёкший access-токен обновляется
  refresh-токеном, отозванный — сессия закрыта (401). `POST /auth/logout` — `{ logoutUrl }` для выхода у провайдера,
  `GET /auth/me` — `{ scheme, id, roles }`. Изменяющий запрос с cookie — только со своего сайта (Origin).
- **Действующий участник** (`active`): запись участника (`@participant` или агрегат `id.view`) есть — её статус из списка,
  иначе 403; записи нет (администратор, который не сотрудник) — роли только из токена.
- **Роли.** `role` — одна; `roles.claim` + `map` — из токена; `roles.field` — из записи участника (`@participant` или
  агрегат `id.view`); нет записи — только роли из токена; ни одной роли — 403. Несколько ролей — роль под операцию
  (первая из `@by` в порядке ролей модели) или заголовок `X-Actor-Role`.
- **В `main`:** `auth, err := api.Auth(svc, os.Getenv, authrt.PgSessions{DB: db})` (схема без адреса провайдера выключена —
  `auth.Skipped`; прочие пропуски переменных — ошибка), `auth.Routes(mux)`, `api.Routes(mux, svc, api.WithActor(api.AuthActor(auth)))`.
- **OpenAPI** — `securitySchemes` (`openIdConnect`, `<схема>Session` — cookie, `http bearer`, `apiKey` для заголовков) и у
  каждой операции — схемы, которые дают роль из её `@by`; `api.md` — раздел «Вход». Тесты сценариев по-прежнему ходят заголовками.
- **Зависимости Go** — `go-oidc` и `x/oauth2` (только у проектов с `api.auth`): `gen` подскажет `go get`, если их нет в `go.mod`.
`spec evolve`: смена `actor` — несовместимое изменение API («способ передать участника изменился»).


Где сгенерированное заканчивается и начинается код проекта.

## HTTP делает impl/

`@httpImpl` на команде: она есть в `Service` (матрица, сценарии, тесты — как у обычной), но сгенерированного маршрута нет.
Проект регистрирует свой обработчик на том же пути (`POST /visits/{id}/add-attachment`). Для команды с файлом он обычно не нужен: есть
[`@file`](storage.md#файлы-в-модели). В OpenAPI — операция с `x-impl: true`: путь, «Кто может», описание из модели, 401/403/404/422;
тело и ответ не описаны (их задаёт обработчик). Тесты сценариев вызывают такую команду напрямую.

Если тело — JSON, а не файл, его описывает модель: `@httpImpl(ChangeDestinationBody)`. Тогда в OpenAPI — тело
`ChangeDestinationRequest` и ответ как у обычной команды (представление агрегата, ETag), а клиент TypeScript (`api.ts`)
получает типизированный вызов и хук (`api.changeDestination(id, { destinationStationCode })`). Обработчик досчитывает
остальные параметры команды и отвечает тем же представлением:

```tsp
/** Что присылает экран: станцию; цены и сроки перевозки обработчик узнаёт у перевозчика. */
model ChangeDestinationBody { @label("станция назначения") destinationStationCode: string; }

@httpImpl(ChangeDestinationBody)
ChangeDestination(@ref(Station, "newStation") destinationStationCode: string, @scale(2) railPrice?: int64, …): void;
```

```go
var b domain.ChangeDestinationBody                     // тип тела — из модели
if err := json.NewDecoder(r.Body).Decode(&b); err != nil { … }
opts, _ := specrt.IfMatch(r)
in := domain.ChangeDestinationInput{DestinationStationCode: b.DestinationStationCode, RailPrice: quote.Rail, …}
if _, err := svc.ChangeDestination(r.Context(), actor, id, in, opts...); err != nil { specrt.WriteError(w, err); return }
api.WriteEconomics(w, r, svc, actor, id)               // 200, ETag, allowed — как сгенерированные маршруты
```

## Маршруты в mux проекта

`api.Routes(mux, svc, opts...)` регистрирует все сгенерированные маршруты точными шаблонами (метод + путь) в mux проекта —
рядом с маршрутами `impl/` и экранами; список префиксов в `main` не нужен. `api.New` — то же отдельным обработчиком
(тесты, простые проекты). Маршрут `@httpImpl` API не регистрирует; если обработчик `impl/` и сгенерированный маршрут
совпали (команда без `@httpImpl`), `http.ServeMux` падает при старте — конфликт виден сразу.

Свои маршруты запишите в `api.routes` профиля: тогда они попадут в [каталог операций](operations.md), а потерянный не даст сервису запуститься
(кроме помеченного `optional: true` — он есть не в каждой сборке).

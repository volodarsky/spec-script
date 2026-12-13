# SpecScript — инструменты

Сценарии (YAML) + модель (TypeSpec + CEL) → детерминированный Go, читаемый вид для людей, миграции и контракты.
Проект на этих инструментах — например, `examples/vetclinic/`. Что нового в каждой версии и что поправить при обновлении — [CHANGELOG.md](CHANGELOG.md); там же — [правила совместимости](CHANGELOG.md#совместимость-с-100): что считается контрактом и что меняет мажорную версию.

**Содержание.** Устройство: [проект](#проект) · [команды](#команды-из-корня-проекта-npx-specscript--или-npm-run-) · [что где](#что-где) · [плагин](#плагин-claude-code-и-opencode) · [профиль](#профиль-profileyaml-все-настройки) · [хранение в Postgres](docs/storage.md). Язык по темам:

- **Сценарии:** [Наборы данных и таблицы примеров](docs/cookbook.md#наборы-данных-и-таблицы-примеров) · [Покрытие](#полнота-и-строгий-режим) · [Диагностики](#диагностики-для-редактора-и-ci)
- **Агрегат и команды:** [Кто выполняет команду](docs/model.md#кто-выполняет-команду) · [Создание без родителя](docs/model.md#создание-без-родителя-фабрика) · [Команды в конечном статусе](docs/model.md#команды-в-конечном-статусе) · [Уникальность](docs/model.md#уникальность) · [Неудаляемые записи](docs/model.md#неудаляемые-записи) · [Читаемость модели](docs/model.md#читаемость-модели-правила-ограничения-параметров-вызовы-по-условию)
- **Связи между агрегатами:** [Связь «один ко многим»](docs/model.md#связь-один-ко-многим) · [Обратная связь и проекции](docs/model.md#обратная-связь-и-проекции) · [Необязательная связь и `null`](docs/model.md#необязательная-связь-в-ветке-и--с-null)
- **Выражения (CEL):** [Строки в CEL](docs/cel.md#строки-в-cel) · [Числа с фиксированной точкой](docs/cel.md#числа-с-фиксированной-точкой-scale) · [Рабочие дни](docs/cel.md#рабочие-дни-производственный-календарь) · [Время](docs/reading.md#время-момент-время-команды-сроки) · [Настраиваемые поля и внешние правила](docs/reading.md#настраиваемые-поля-json-и-внешние-правила)
- **Чтение:** [Кто видит агрегат по id](docs/reading.md#кто-видит-агрегат-по-id) · [Представления](docs/reading.md#представления) · [Какие команды доступны](docs/reading.md#какие-команды-доступны-allowed)
- **События и уведомления:** [Журнал действий](docs/events.md#журнал-действий) · [Уведомления участникам](docs/events.md#уведомления-участникам) · [Фоновая работа и события внутри процесса](docs/events.md#фоновая-работа-и-события-внутри-процесса) · [События во внешний мир](docs/events.md#события-во-внешний-мир)
- **Сервис:** [Сервис целиком (`go/app`)](docs/service.md#сервис-целиком-goapp) · [Подписи модели в Go](docs/service.md#подписи-модели-в-go-выгрузки-журнал-экраны-impl) · [Проходы таймеров](docs/service.md#проходы-таймеров-timer) · [Вход (`api.auth`)](docs/service.md#вход-apiauth-oidc-oauth2)
- **HTTP и хранилище в impl/:** [HTTP делает impl/](docs/service.md#http-делает-impl) · [Маршруты в mux проекта](docs/service.md#маршруты-в-mux-проекта) · [База по регламенту](docs/storage.md#база-по-регламенту-схема-имена-служебные-колонки-комментарии) · [Ключи](docs/storage.md#ключи-числовые-uuid-свой-ключ-суррогатный-ключ) · [id в сценариях](docs/model.md#id-в-сценариях-и-образцах-агрегат_число) · [Номер из последовательности](docs/model.md#номер-для-людей-из-последовательности-number) · [Переходы проекта](docs/storage.md#переходы-проекта-specscript-migrate) · [Членство](docs/storage.md#членство-несколько-списков-агрегата-в-паре-связующих-таблиц) · [Часть полей в отдельной таблице](docs/storage.md#часть-полей-агрегата--в-отдельной-таблице-один-к-одному) · [Справочники](docs/model.md#справочники) · [Ограничения и индексы](docs/storage.md#ограничения-и-индексы-базы-в-модели) · [SQL-дополнения](docs/storage.md#sql-дополнения-к-схеме-storagesql) · [Таблицы impl/](docs/storage.md#таблицы-impl)

## Проект

```
profile.yaml              project: { name, module, model } + хранилище, события, API
spec/*.scenarios.yaml     сценарии — источник истины для поведения
tsp/*.tsp                 модель; первая строка — import "@specdev/specscript";
migrations/               миграции схемы и снимок модели (specscript evolve --write); папка — storage.migrations.dir
go/go.mod                 модуль проекта; require + replace specdev/specscript => ../node_modules/@specdev/specscript/runtime (в разработке инструментов — <tools/specscript>/runtime)
go/impl/                  единственный Go-код, который пишется руками (агентом)
out/, go/**/zz_*           сгенерировано — не править
package.json              devDependencies: "@specdev/specscript": версия инструментов — "github:…#npm-vX.Y.Z" (в разработке инструментов — "file:<tools/specscript>")
```

Пояс проекта для `date()` и `endOfDay()` — `project.timezone: Europe/Moscow` (по умолчанию UTC).
Go-код — в каталоге `go/`; другой — `project.goDir: vet-service` в профиле (новый проект: `specscript init … --go-dir vet-service`).
При переносе каталога путь `replace` в `go.mod` поправьте вручную: он относительный.

## Профиль (`profile.yaml`): все настройки

Модель описывает продукт; профиль — как его хранить и отдавать. Неверное значение настройки — ошибка генерации с указанием места.

| Настройка | Что задаёт | Подробно |
|---|---|---|
| `project.name, module` | имя сервиса (заголовок OpenAPI) и Go-модуль проекта | [проект](#проект) |
| `project.model` | точка входа модели (по умолчанию `tsp/main.tsp`) | [проект](#проект) |
| `project.goDir` | каталог Go-кода (по умолчанию `go`) | [проект](#проект) |
| `project.timezone` | пояс для `date()` и `endOfDay()` (по умолчанию UTC) | [время](docs/reading.md#время-момент-время-команды-сроки) |
| `project.app` | `false` — `go/app` не генерируется: у проекта своя точка запуска (по умолчанию генерируется) | [сервис](docs/service.md#сервис-целиком-goapp) |
| `clients` | клиенты API: `[web, android]` (в корне или в `project:`). Устанавливаемый клиент обновляется не сразу — `evolve` у несовместимых изменений API пишет, что старые версии приложения перестанут работать | [команды](#команды-из-корня-проекта-npx-specscript--или-npm-run-) |
| `storage.kind` | `memory` или `postgres` | [база](docs/storage.md#база-по-регламенту-схема-имена-служебные-колонки-комментарии) |
| `storage.schema, naming, audit, versionColumn, comments, onDelete` | схема, имена объектов, служебные колонки, комментарии, ON DELETE | [база](docs/storage.md#база-по-регламенту-схема-имена-служебные-колонки-комментарии) |
| `storage.keys` | `bigint` — числовые ключи из базы | [ключи](docs/storage.md#ключи-числовые-uuid-свой-ключ-суррогатный-ключ) |
| `storage.idPrefix` | префикс id в сценариях: `{ Appointment: appt }` → `appt_1` | [id в сценариях](docs/model.md#id-в-сценариях-и-образцах-агрегат_число) |
| `render: { html: true }` | читаемый вид ещё и в HTML: `out/html/` (`index.html`, `model.html`, `scenarios.html`, `schema.html`, `api.html`) — меню документов и оглавление, светлая и тёмная тема; диаграммы — Mermaid с CDN (для них нужен интернет) | — |
| `project.lang` | язык читаемого вида (HTML: `lang`, подписи меню), по умолчанию `ru`; тексты ответов 400 — `specrt.Messages` (у ответа — `reason`: клиент показывает свой текст) | — |
| `storage.sqlDir` | папка SQL-дополнений к схеме (`*.sql`: индексы по выражению, представления, начальные строки), по умолчанию `storage` | [SQL-дополнения](docs/storage.md#sql-дополнения-к-схеме-storagesql) |
| `storage.migrations` | `{ dir: db/migrations, embed: true, format: goose }` — папка миграций (по умолчанию `migrations`), встраивать ли их в Go (`pg.Migrate`; по умолчанию нет — применяет развёртывание) и разметка goose (`-- +goose Up`, `StatementBegin/End`) | [миграции](docs/storage.md#миграции-повторно-применимы-goose) |
| `storage.serverLogic, testRole` | тонкая база: без функций и триггеров генератора, защита — правами рабочей учётной записи (выдаёт администратор: `pg/zz_grants.sql`; в миграциях ролей и прав нет) | [тонкая база](docs/storage.md#тонкая-база-без-функций-и-триггеров) |
| `storage.refsForeignKeys` | внешние ключи у списков ссылок (`@refs`) | [база](docs/storage.md#база-по-регламенту-схема-имена-служебные-колонки-комментарии) |
| `storage.models` | явные таблицы (`tsp/storage.tsp`, `SpecScript.Storage`) | [что где](#что-где) |
| <code>storage.tables.&lt;Агрегат&gt;.table, columns, indexes, comment</code> | имена таблицы и колонок, индексы, свой комментарий | [база](docs/storage.md#база-по-регламенту-схема-имена-служебные-колонки-комментарии) |
| <code>storage.tables.&lt;Агрегат&gt;.members</code> | списки агрегата в паре связующих таблиц | [членство](docs/storage.md#членство-несколько-списков-агрегата-в-паре-связующих-таблиц) |
| <code>storage.tables.&lt;Агрегат&gt;.arrays</code> | списки строк и значений enum — колонкой `text[]`, а не таблицей | [массив](docs/storage.md#список-колонкой-массивом-text) |
| <code>storage.tables.&lt;Агрегат&gt;.extra</code> | поля модели ключами в колонке `jsonb` (рядом с настраиваемыми) | [ключи в jsonb](docs/storage.md#поля-модели-ключами-в-jsonb) |
| <code>storage.tables.&lt;Агрегат&gt;.hostedIn</code> | агрегат «один к одному» — колонками с префиксом в строке хозяина, без своей таблицы | [гость](docs/storage.md#агрегат-один-к-одному--колонками-в-строке-другого-hostedin) |
| <code>storage.tables.&lt;Агрегат&gt;.part</code> | часть полей — во второй таблице «один к одному» | [часть](docs/storage.md#часть-полей-агрегата--в-отдельной-таблице-один-к-одному) |
| `events.delivery, broker, source, topics` | outbox, Kafka, источник и темы событий | [события](docs/events.md#события-во-внешний-мир) |
| `journal` | журнал действий | [журнал](docs/events.md#журнал-действий) |
| `api.kind, actor, session` | HTTP API и как клиент передаёт участника | [участник](docs/model.md#кто-выполняет-команду) |
| `api.auth` | схемы входа: OIDC (токен и вход через сервис), OAuth2 (introspection), заголовки для разработки | [вход](docs/service.md#вход-apiauth-oidc-oauth2) |
| `api.allowed` | поле `allowed` в представлениях | [allowed](docs/reading.md#какие-команды-доступны-allowed) |
| `api.basePath` | `/api/v1` — префикс всех маршрутов API и входа; в OpenAPI — `servers[0].url` | [префикс](docs/service.md#префикс-api-экраны-и-обёртка) |
| `api.ts` | `{ dir: web/src/api, reactQuery: true }` — клиент TypeScript по OpenAPI: типы, функции операций, ошибки с подписью, подписи модели; хуки TanStack Query | [клиент](docs/service.md#клиент-typescript-apits) |

Хранение в Postgres — ключи, имена, таблицы, блокировки — описано отдельно: [docs/storage.md](docs/storage.md).

## Команды (из корня проекта, `npx specscript …` или `npm run …`)

```bash
specscript ir                    # модель -> out/model.ir.json (ошибки модели — здесь)
specscript check [--strict] [--json] [файлы...]  # + проверка сценариев, матрица состояние × команда
specscript lint [--json]         # подсказки: нет @label, повторяется условие
specscript fmt [--check|--write] [--json] [файлы...]  # TypeSpec и YAML сценариев; без флагов — список отличий
specscript render                # out/README.md → model.md, scenarios.md, schema.md, api.md — читаемый вид
specscript gen                   # go/domain, go/tests, go/pg, go/api, go/kafka (zz_*)
                                 #   go/domain: core/ — типы, порты, проверки; <агрегат>/ — команды (zz_commands.go),
                                 #   представления (zz_views.go), чтение (zz_read.go); dict/ — справочники; в domain — Service и
                                 #   псевдонимы: impl/, pg и api пишут domain.Appointment, svc.CheckIn, как раньше;
                                 #   pg, api — файл на агрегат (zz_<агрегат>.go), tests — на файл сценариев (zz_spec_<файл>_test.go)
specscript evolve                # что изменилось со времени последней миграции: SQL, API, события
specscript evolve --write <имя>  # записать migrations/NNNN_<имя>.sql и снимок
                                 #   миграции применяет развёртывание (init-контейнер, свой инструмент); встроить их в Go
                                 #   (pg.Migrations, pg.Migrate) — storage.migrations: { embed: true }, по умолчанию нет
specscript seed <файл> --write <имя>  # начальные строки справочников (YAML или CSV) — миграцией INSERT … ON CONFLICT DO NOTHING
specscript vendor-runtime        # рантайм Go — копией в go/third_party/specscript: сборка сервиса без node_modules (--off — обратно)
specscript render                # читаемый вид: out/*.md; при render.html — и out/html/*.html
specscript verify [--strict|--ci] # всё: сценарии напрямую, через HTTP, на Postgres и Kafka в Docker; детерминизм
                                 #   и Go: gofmt (impl/ — отформатирован), go vet, staticcheck — если установлен
```

### Диагностики для редактора и CI

`npx specscript check --json --strict` пишет в stdout один документ, в том числе при ошибке компиляции. При запуске через npm используйте `npm run --silent check -- --json --strict`, чтобы npm не печатал заголовок. Код выхода 0 означает `ok: true`, 1 — ошибку. Пример без ошибок:

```json
{
  "version": 1, "command": "check", "ok": true, "strict": true,
  "summary": { "total": 204, "passed": 204, "gaps": 0, "errors": 0, "warnings": 0 },
  "diagnostics": []
}
```

Для обработки используйте `code`, `source` и `severity` (`error` или `warning`). `message` предназначено для человека. Когда известно место, есть `location.file`; `line` и `column` отсчитываются с единицы. В зависимости от проверки доступны `scenario`, `field`, `command`, `state`, `branch` (индекс с нуля). Ошибка структуры YAML указывает на поле, ошибка исполнения — на id сценария. Ошибки компилятора TypeSpec сохраняют его коды.

Например, `npx specscript check --json spec/invoice.scenarios.yaml` запускает только выбранные сценарии, а покрытие считает по всей модели. Каждая незакрытая ячейка даёт `coverage.cell` или `coverage.undecided`, ветка — `coverage.branch`. При `--strict` наличие пробелов добавляет ошибку `coverage.strict`. Есть также `coverage.factory`, `coverage.view`, `coverage.read`, `coverage.notification`, `coverage.effect`. Если модель не собралась, проверка сценариев не запускается.

### Подписи и форматирование

- `lint` показывает агрегаты, команды и представления без `@label` и одинаковые условия в разных операциях одного агрегата (`@guard`, `@filter`, `@branch.when`). Повторные ссылки на именованное правило допустимы. Замечания `lint.label` и `lint.repeated-condition` не меняют код выхода.
- `fmt` показывает, какие файлы изменятся. `fmt --check` подходит для CI: отличия возвращают 1. `fmt --write` записывает результат. Можно указать файлы, например `npx specscript fmt --write tsp/invoice.tsp spec/invoice.scenarios.yaml`. По умолчанию выбраны подключённые файлы TypeSpec внутри проекта и `spec/*.scenarios.yaml`.
- До записи проверяется весь выбранный набор. Форматтер повторно собирает изменённую модель в памяти и сравнивает IR без координат. У сценариев сравнивает данные с учётом порядка ключей и десятичной записи (`60.00`). Второй проход должен дать тот же текст. После записи выполните `npm run verify`, чтобы обновить координаты в `out/model.ir.json`.
- У `lint --json` и `fmt --json` тот же формат диагностик. В `summary` — `errors` и `warnings`, у `fmt` также есть список файлов `changed` на верхнем уровне.

### Полнота и строгий режим

- `npm run check` проверяет согласованность. Пробелы в покрытии и нерешённые ячейки видны отдельно от ошибок сценариев.
  `npm run check -- --strict` требует также закрыть вопросы матрицы и пробелы по командам, веткам, представлениям, чтению, уведомлениям и эффектам `impl/`.
- `*` в матрице означает, что прошёл сценарий с успешным выполнением этой команды в данном статусе или с ожидаемым отказом **по статусу**.
  Отказ по роли или предусловию не покрывает переход. При откате вложенного вызова учитывается только доказанный запрет по статусу.
  Покрытие веток считается отдельно. Для не зависящих от статуса команд по-прежнему достаточно одного успешного примера; стандартные команды справочника проверены в инструментах.
- `npm run verify` допускает отсутствие стенда или зависимостей клиента локально и в этом случае сообщает о частичной проверке.
  `npm run verify -- --strict` включает строгий `check` и требует выполнить проверки профиля. При `storage.kind: postgres` нужна тестовая база;
  при `events.broker: kafka` — ещё и брокер и хотя бы один прошедший `TestXxxEndToEnd` в Go-модуле проекта.
  Для `api.ts` нужен `typescript`, для хуков — `@tanstack/react-query` рядом с клиентом. `staticcheck` остаётся необязательным.
- `npm run verify -- --ci` дополнительно требует чистого состояния сгенерированных каталогов в Git, включая новые файлы и изменения в индексе.

Форму сценариев проверяют при чтении, до запуска симулятора или генерации. В сценарии ровно одно действие (`when`, `query` или `read`).
`then.error` — единственное ожидание при отказе. При успешном запросе нужен один вид результата (`ids`, `items`, `rows` или `count`),
`more` относится только к `ids`. При чтении в `then` указывают тот же агрегат, что в `read`. Имена служебных ключей проверяются;
в сообщении есть файл, строка и путь в сценарии. Целые числа сценария должны быть в точном диапазоне JavaScript (от −9007199254740991 до 9007199254740991).
Строковые идентификаторы, в том числе длинные номера, пишите в кавычках.

Общие предпосылки можно вынести в `fixtures`, различия — в [таблицу `examples`](docs/cookbook.md#наборы-данных-и-таблицы-примеров).
Каждая строка имеет свой `id`, результат проверки, Go-тест и ссылку в документации. `check --json` различает ошибки
набора (`scenario.fixture`), подстановки (`scenario.example`) и совпадения id, якорей и имён тестов (`scenario.duplicate`, `scenario.anchor`, `scenario.test-name`).

Postgres и Kafka для тестов: `scripts/pg.sh`, `scripts/kafka.sh` (печатают `SPEC_PG_URL`, `SPEC_KAFKA_BROKERS`; `stop` — убрать; `pg.sh clean` — удалить базы проектов, которыми никто не пользуется).
Контейнер Postgres общий, база в нём — своя у каждого проекта (по каталогу): проверки разных проектов идут одновременно.
Тесты самих инструментов: `npm test` (здесь; сессии и Relay — с `SPEC_PG_URL`, вход на Keycloak — с `SPEC_KEYCLOAK_URL`: `scripts/keycloak.sh`).

## План команды в `out/model.ir.json`

`irVersion: 1` — номер внутреннего формата, независимый от версии пакета. В `aggregates.<имя>.commands.<команда>.branches`
первая подходящая ветка определяет результат. Простая команда — одна ветка без `when`. Отсутствие `to` в ветке обычной команды означает сохранение статуса.
`creates`, `invokes`, `invokesEach` и `emits` всегда списки, в том числе пустые.

Общие `@creates` идут перед созданиями ветки. Значения `set` ветки заменяют одноимённые `@effect`. События `@emits` идут перед событиями ветки, без повторного добавления общих событий.
Для объявления `Invoice.Pay` координаты хранятся отдельно в `commandSources["Invoice.Pay"]`: путь относительно проекта, строка и столбец с единицы. Стандартные команды справочников не имеют собственного объявления.
При сравнении поведения сопоставляйте планы без координат. Снимки без версии `loadIR` приводит к этому формату в памяти; неизвестная версия требует `npx specscript ir`.

## Как определяются зависимости CEL

Симулятор и генератор Go читают зависимости из дерева выражения. Например, `owner.id` требует загрузки `owner`, а `'owner.id'` и `self.tags.exists(owner, owner == 'ok')` — нет. Вызов `owner.Approve` требует загрузки для изменения даже без аргументов. `invokesEach` получает идентификаторы до изменений и загружает элементы по очереди.

Условие и аргументы вложенного вызова читают исходные значения связей. У фабрики `self` в `creates` и `invokes` означает новый объект после `set`. В `creates.when`, `id` и `set` доступны имена ранее созданных безусловно объектов. Если объект создаётся по условию, ссылка на него отклоняется и внутри `@rule`.

В сценарии сохраняются целые в точном диапазоне `number`. [Границы вычислений и решение для полного `int64`](docs/int64.md).

## Как собирается Go

`go-plan.ts` определяет для каждого агрегата пакет, файлы и получателя методов. По `invokes` и `invokesEach` он строит список межпакетных вызовов. Внутри пакета команда вызывается напрямую, из другого пакета — через `core.Internal`. Так два агрегата могут вызывать команды друг друга без цикла импортов. Справочники используют один `DictService`.

Генератор сразу пишет методы с нужными именами и получателями. `go-domain.ts` собирает `domain.Service` и псевдонимы типов, констант и функций для `impl/`. При добавлении публичного имени в `core` регистрируйте его через `define` в месте объявления.

Перед записью `go-write.ts` передаёт заготовки за один запуск `go run` в `scripts/go-ast.go`. Он использует только стандартную библиотеку Go. По дереву объявлений генератор распределяет файлы `pg` и `api`, учитывает обращения к пакетам и `//go:embed`. Например, `strings.Len()` у параметра `strings` не добавляет импорт. Имена в комментариях и текстовых литералах не участвуют в раскладке.

## Что где

| Где | Что |
| --- | --- |
| `bin/specscript.ts` | Команда `specscript` |
| `tsp/specscript.tsp`, `tsp/storage.tsp`, `tsp/specscript.js` | Язык: `@aggregate`, `@from`, `@branch`, `@label`, …; явные таблицы `SpecScript.Storage` |
| `src/tsp-to-ir.ts`, `src/compile-model.ts`, `src/ir.ts` | Сборка IR из TypeSpec + проверки модели |
| `src/diagnostics.ts`, `src/lint.ts`, `src/fmt.ts` | Диагностики CLI, читаемость и форматирование |
| `src/command-ir.ts` | Типы и нормализация планов команд |
| `src/dependencies.ts`, `src/rules.ts` | Обход выражений, зависимости CEL, раскрытие `@rule` |
| `src/check.ts`, `src/lib.ts` | Проверка сценариев по IR, матрица состояние × команда |
| `src/scenario-yaml.ts`, `src/scenario-examples.ts`, `src/scenario-names.ts` | Чтение YAML, раскрытие примеров, координаты и проверка уникальности имён |
| `src/render.ts`, `src/render-model.ts`, `src/cel-text.ts`, `src/labels.ts` | Читаемый вид: сценарии «Дано / Когда / Тогда», модель с диаграммой и матрицей; CEL — текстом; названия — `@label` |
| `src/emit-go.ts` и части (`go-ctx.ts`, `emit-go-views.ts`, `emit-go-notify.ts`, `emit-go-memstore.ts`, `emit-go-tests.ts`), `src/cel-go.ts` | Go: типы, команды, представления, порты, уведомления, таймеры, хранилище в памяти, тесты из сценариев; CEL → Go |
| `src/go-plan.ts`, `src/go-domain.ts`, `src/go-split.ts`, `src/go-write.ts`, `scripts/go-ast.go` | Пакеты и вызовы `domain`, раскладка объявлений `pg` и `api`, импорты и запись Go |
| `src/emit-pg.ts`, `src/rel.ts`, `src/storage-ir.ts`, `src/ddl.ts`, `src/sql-filter.ts` | Postgres: реляционная модель, схема, репозитории, outbox; `@filter` → WHERE |
| `src/emit-http.ts`, `src/http.ts` | HTTP: DTO, маршруты, OpenAPI, вход (`api.auth` → `api/zz_auth.go`) |
| `src/emit-app.ts` | Сервис целиком (`go/app`): база, миграции, API, вход, Kafka, таймеры — по профилю |
| `src/emit-events.ts`, `src/events.ts`, `src/schema.ts` | События: темы Kafka, AsyncAPI; JSON Schema — общая с OpenAPI |
| `src/evolve.ts` | План миграции и изменений API и событий по разнице снимка и модели |
| `src/templates.ts`, `templates/go/` | Общий Go-код проекта, от модели не зависит: помощники тестов, обёртки над `runtime` |
| `runtime/` | Go-модуль `specdev/specscript`: `specrt` (ошибки, события, конверт, HTTP, таймеры), `pgrt` (Relay, миграции), `kafkart`, `authrt` (вход: OIDC, OAuth2, сессии) |
| `scripts/verify.sh` | `specscript verify` |

Что проверяется:

1. **TypeSpec:** ссылки на типы, статусы, ошибки, события в `@emits`.
2. **Библиотека SpecScript (`$onValidate`):** статус из чужого агрегата, `@to` вместе с `@branch`, неизвестная связь, команда или событие в `@branch`, все CEL-выражения (поля, значения enum, типы). Ошибки видны в `specscript ir` (и в редакторе с расширением TypeSpec).
3. **Сценарии:** форма файла, образцы и `given` по инвариантам, достижимость статуса, прогон команды по модели и сравнение
   с `then` — поля и вычисляемые (`@derived`), созданные (`then.created`; `created: {}` — ничего не создано). При Postgres —
   ссылки, которые команда записала, ведут на записи из `given` (иначе в базе не пройдёт внешний ключ).
4. **Полнота:** матрица состояние × команда, покрытие веток сценариями.

## Плагин Claude Code и OpenCode

`tools/specscript` — это и плагин `specscript` для двух агентов, со скиллами нового проекта и изменения требований:

- **Claude Code** (`.claude-plugin/plugin.json`): скиллы `specscript:new`, `specscript:change`. Каталог плагинов `spec-dev` —
  `.claude-plugin/marketplace.json` в корне репозитория.
- **OpenCode** (`server.ts` → `opencode/plugin.ts`): скиллы и команды `specscript-new`, `specscript-change`. Тексты — те же
  `skills/<имя>/SKILL.md`; при загрузке `opencode/skills.ts` подставляет путь к плагину и имена через дефис.

```
claude plugin marketplace add <путь к spec-script>
claude plugin install specscript@spec-dev
```

```jsonc
// OpenCode: ~/.config/opencode/opencode.jsonc
{ "plugins": ["<путь к spec-script>/tools/specscript"] }
```

Так подключается рабочая копия (разработка инструментов). Установка конкретной версии — плагина и пакета в проект, переход на новую
версию и выпуск (`scripts/release.sh`) — в [README репозитория](../../README.md#версии).

Плагин из локального каталога читается прямо из `tools/specscript`: правки скиллов действуют с новой сессии или после `/reload-plugins`
(в OpenCode — `/reload`). Новый проект (`specscript init`) получает правила `AGENTS.md` и `CLAUDE.md` со ссылкой на них — для обоих агентов.
Проекты ссылаются на ту же рабочую копию (`file:` в `package.json`, `replace` в `go.mod`).

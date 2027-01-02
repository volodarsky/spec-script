# Каталог операций

С 1.102.0. `gen` пишет `go/api/zz_operations.json`: каждая команда модели и все её входы. Каталог собран из тех же данных, что
маршруты и OpenAPI, поэтому искать маршруты в тексте Go не нужно. Формат — [operations-v1.schema.json](operations-v1.schema.json),
правила его изменения — в [контракте](compatibility.md#каталог-операций).

```json
"Label.Recolor": {
  "model": "model.html#recolor", "actors": ["Clerk"], "creates": false, "public": true,
  "inputs": [
    { "kind": "http", "by": "impl", "method": "POST", "path": "/labels/{id}/recolor", "operationId": "recolor" },
    { "kind": "http", "by": "manual", "method": "PUT", "path": "/labels/{id}/color" }
  ],
  "params": { "color": { "type": "string", "source": "project" } }
}
```

| `inputs[].kind` | Что это |
|---|---|
| `http` | `by: generated` — маршрут делает API, `impl` — `@httpImpl`, `manual` — маршрут из `api.routes`. `path` — полный, с `basePath` |
| `event` | сообщение из `events.consume`: имя записи и тема |
| `timer` | `@timer` |
| `call` | команду вызывает другая команда (`from`) |

Пустой список — команду вызывает только код `impl/`.

| `params.*.source` | Откуда значение |
|---|---|
| `client` | из запроса |
| `file` | из принятого файла ([`@file`](storage.md#файлы-в-модели)) |
| `message` | из сообщения |
| `server` | ставит код сервиса: `@serverSet` или параметр, которого нет в теле `@httpImpl(Тело)` |
| `project` | решает обработчик проекта: что он берёт из запроса, модель не знает |
| `none` | входа для клиента нет |

## Каталог в коде

**Go** (`go/api`): имена — константы `api.Op<Команда>` типа `api.Operation`, все сразу — `api.Operations()`. Роли, входы и параметры —
`api.FindOperation` (с 1.114.0); ответ — копия, её можно менять. Разбирать `zz_http.go` или читать JSON самим не нужно.

```go
op, ok := api.FindOperation(api.OpPay)   // op.Actors, op.Public, op.Inputs, op.Params["amount"].Source
```

Команда исчезла или переименована — код с её константой не соберётся. Потерянный маршрут и новую роль сборка не заметит: список того, что
открыто роли, держите тестом — пример в `examples/vetclinic/go/impl/operations_test.go`.

**TypeScript** (`api.ts`) — `zz_operations.ts`: тип `OperationId`, запись `OperationInfo` и список `operations` с ролями и маршрутами. Нужны
только имена — `import type { OperationId }`: в сборку для браузера список не попадёт.

Весь каталог — отдельный модуль `zz_operation_details.ts` (с 1.115.0): `operationDetails` и тип `OperationDetails`. Те же поля, что в JSON: подпись, `public`, `creates`, все входы, параметры
с источниками. Остальные файлы клиента его не импортируют: пока не импортируете вы, в сборке его нет. Он для отчётов, скриптов и служебных экранов; что участник может сейчас, говорит сервис (`allowed`).

```ts
import { operationDetails } from './api/zz_operation_details'
operationDetails['Invoice.Pay'].params.method.source   // 'client'
```

Пример — `examples/vetclinic/web/scripts/operations.ts`: что открыто роли и чем вызывается.

| Поле JSON | Go `FindOperation` | TS `operationDetails` | TS `operations` |
|---|---|---|---|
| `label`, `creates`, `public`, `params` | есть; нет подписи — `""` | есть; нет подписи — поля нет | — |
| `model` | — | есть | — |
| `actors` | есть | есть | есть |
| `inputs` | все; у вида нет поля — `""`; `body` нет | все | только `http`: `routes` — метод, путь, `by` |

**Переход со своего разбора.** Пока прежний способ (регулярное выражение по `zz_http.go`, свой список) ещё в проекте, сравните его с
каталогом тестом: множества имён и пар «метод + путь» должны совпасть. Разницу разберите по одной, затем прежний код удалите.

## Маршруты проекта

```yaml
api:
  kind: http
  routes:
    PUT /labels/{id}/color: Label.Recolor          # одна команда
    POST /import: [Case.Open, Case.AddTask]        # несколько
    GET /healthz: { note: проверка готовности }    # не про команду
    GET /docs: { note: книга модели, optional: true }   # есть не в каждой сборке (с 1.117.0)
```

Путь — полный, как у клиента. `@httpImpl` сюда не пишут: его маршрут известен из модели.

| Когда | Что проверяется |
|---|---|
| сборка модели | неизвестная команда, маршрут уже занят API или записан дважды — ошибка |
| сборка модели, по тексту Go | `routes.undeclared` — `Handle` или `HandleFunc` с маршрутом, которого нет в `api.routes`; `routes.absent` — объявленного пути в коде нет. Предупреждения; в `check --strict` и `verify --strict` — ошибки, кроме `@httpImpl` без обработчика |
| старт сервиса (`go/app`) | маршрут из `api.routes` не зарегистрирован — сервис не запускается и называет команду; нет обработчика `@httpImpl` — предупреждение в журнале |

Маршрут есть не в каждой сборке (страница, которую кладут в образ отдельно) — `optional: true`: без него сервис запустится и скажет об этом в журнале. Это только для маршрутов
с `note`: у маршрута команды такой записи нет — без него каталог обещал бы недоступную команду.
Прогон `e2e --routes` проверки требует и для необязательного маршрута: для сборки без него ждите 404.

Текст Go — подсказка: путь, собранный по частям, из него не прочитать. Решает проверка при старте: она спрашивает сам `http.ServeMux`,
поэтому обёртки обработчика ей не мешают. Маршрут обслуживает свой маршрутизатор (chi, `Options.Root`) — ответьте за него в
`app.Options.ServesRoute`. Без `go/app` вызовите `api.MissingRoutes(mux)` сами. Маршруты без метода, которые кончаются на `/`
(экраны, статика), не проверяются.

## Значение ставит сервер

```tsp
model ScanBody { title: string; }

@httpImpl(ScanBody)
SaveScan(title: string, @serverSet checksum: string): void;
```

`@serverSet` не меняет поведение команды. Инструменты следят, чтобы клиент не мог прислать значение: у команды со сгенерированным
маршрутом и в теле `@httpImpl(Тело)` такой параметр — ошибка. Что берёт из запроса ваш обработчик, они не видят — в каталоге у
параметра останется `source: server`, а соблюдает это код.

`lint` спрашивает о параметрах с похожими именами (`checksum`, `createdBy`): замечание `lint.server-param`. Это подсказка по имени.

## Что изменилось

`specscript diff` показывает раздел «Входы команд»: новый публичный вход, исчезнувший вход, маршрут проекта без команды, роли шире
и другой источник значения. В `--json` — `structure.operations`.

# Контракт SpecScript 1.x

При обновлении инструментов внутри 1.x проект с той же моделью, профилем и сценариями сохраняет поведение. Например, добавление новой возможности генератора не должно заставлять автора переписывать `impl/`, выпускать новую версию клиента или применять миграцию.

| Для кого | Что сохраняется | Пример совместимого расширения |
|---|---|---|
| Автор модели | Декораторы TypeSpec, операции CEL, порядок проверок и эффектов, форматы сценариев и `profile.yaml`. Одинаковый результат в симуляторе, Go и Postgres. | Новый необязательный декоратор или параметр без изменения прежних значений по умолчанию. |
| Разработчик сервиса | Экспортируемые имена и сигнатуры в `domain`, `api`, `pg`, `app`, `kafka` и пакетах Go-рантайма `specrt`, `pgrt`, `authrt`, `kafkart`. | Новая функция. Добавление обязательного метода в интерфейс, который реализует проект, несовместимо. |
| Клиент и подписчик | HTTP: пути, методы, статусы и схемы. События: темы и схемы. TypeScript: доступные импорты, типы и сигнатуры SDK, подписей и включённых хуков. | Новый экспорт, который не меняет прежние вызовы. |
| Владелец базы | Схема при той же модели и профиле, применение прежних миграций и чтение их снимков. | Новая стратегия хранения по явному выбору проекта. |
| Редактор, CI | Документированные [команды и флаги](../README.md#команды-из-корня-проекта-npx-specscript--или-npm-run-), статусы завершения и описанные ниже данные. | Новая команда, дополнительное поле, новый код предупреждения. |

Мажорной версии не будет (решение 17.12.2026). С 1.17 (решение 20.12.2026: проектов на инструментах ещё нет) несовместимое изменение возможно **в минорной версии**: журнал изменений отмечает его «⚠ при обновлении» и называет переход — команду, которая переводит проект с проверкой, что поведение сценариев не меняется (например, `specscript migrate strict`), если перевод возможен автоматически. Реестр несовместимых решений и раздел `adopt` (1.16) убраны: строгие формы действуют всегда. Исправление отклонения от документированного поведения возможно в патче. Если оно затрагивает существующие проекты, журнал описывает проверку и переход. Изменение **самой модели** проверяйте отдельно через `diff` и `evolve`.

## Машинный вывод CLI

[JSON Schema отчёта](cli-report-v1.schema.json) (Draft 7) поставляется в `node_modules/@specdev/specscript/docs/cli-report-v1.schema.json`. Она проверяет общие поля и форму результата по команде, допуская расширения. Сверяйте имя команды с вызванной: неизвестные будущие команды проверяются только по общим полям.

В режиме `--json` команды из таблицы выводят в stdout один документ, включая ошибки входных данных. При запуске через npm используйте `npm run --silent check -- --strict --json`. Код выхода `0` соответствует `ok: true`, `1` — `ok: false`. Ненулевой код без корректного документа означает сбой запуска или выполнения: считать проверку пройденной нельзя.

```json
{
  "version": 1, "command": "ir", "ok": false, "strict": false,
  "summary": { "errors": 1, "warnings": 0 },
  "diagnostics": [
    { "code": "profile.invalid", "source": "profile", "severity": "error",
      "message": "Неверный профиль", "location": { "file": "profile.yaml" } }
  ]
}
```

Читатель сначала проверяет `version: 1` и `command`. Неизвестные дополнительные поля можно игнорировать. `summary.errors` и `summary.warnings` — числа диагностик соответствующего уровня. У каждой диагностики есть строковые `source`, `code`, `severity` (`error` или `warning`) и `message`. Для автоматизации используйте источник, код и уровень: текст и порядок сообщений могут меняться. Коды SpecScript перечислены [ниже](#коды-диагностик) и сохраняют смысл. Коды самого TypeSpec передаются от компилятора. Незнакомую ошибку обрабатывайте как ошибку.

Если известны, передаются `location.file`, `location.line` и `location.column` (с единицы), `scenario`, `field`, `command`, `state`, `branch` (с нуля). Отдельные коды заполняют дополнительные поля, например `evidence` у `analysis.*` и `from`, `to`, `action`, `path` у `contexts.denied`: они указаны в [каталоге кодов](#коды-диагностик) и в схеме. Предупреждение само по себе не меняет код выхода. У `check --strict` при пробелах покрытия появляется **дополнительная** ошибка `coverage.strict`; `strict` отражает выбранный режим.

| Команда с `--json` | Данные сверх общего отчёта |
|---|---|
| `ir` | Только отчёт. При успешной компиляции записывается файл снимка. |
| `check` | В `summary`: `total`, `passed`, `gaps`. С `--checks` (с 1.5.0) — `result.checks`: покрытие проверок, по элементу на `@guard` команды и представления, ограничение параметра и `@readGuard` в порядке модели: `id` (место: `Агрегат.Команда.@guard#i`, `Агрегат.Представление.@guard#i`, `Агрегат.@readGuard#i`), `address` (с 1.25.0 — [устойчивый адрес](model.md#адреса-проверок-и-веток): от вставки соседних проверок не меняется), `kind` (`guard`, `param`, `readGuard`), `aggregate`, `command` или `view`, у ограничения — `param` и `constraint`, `error`, `expr`, `written` (как написано), `rules` (правила, на которые ссылается проверка), `location`, `passed` и `refused` — id успешных сценариев, где проверка пройдена и где отказ дала именно она. Не достигнутая проверка (раньше отказала роль, статус или другая проверка) не учитывается; откат команды позже — проход. `summary.gaps` и `--strict` флаг не меняет. |
| `quality` | `result.checks` — охват, версии и статусы проверок Go и SDK. С `--against` поле `result.comparison` содержит `added`, `removed` и `skipped`. С 1.25.0 `--metrics` добавляет `result.metrics` и, с `--against`, `result.metricsComparison` (`changes` или `skipped`). [Режимы](quality.md). |
| `lint` | Только отчёт. С 1.46.0 у замечания — `id` («вид:адрес», ключ исключения в `lint.yaml`). |
| `fmt` | `changed` — массив путей в корне отчёта. `--check` даёт ошибку при отличиях, `--write` записывает исправления. |
| `diff` | С 1.25.0 — `meaning`: `rights` (роли и условия участника), `fields` (чем вычисляется поле; `sameType`, `affects`), `moments` (когда публикуется событие), `eventFields`; у каждого изменения `removed`, `added` (с 1.27.1 — с условием ветки, если значение от неё зависит), `seen` (`level`: `scenarios`, `neighbours`, `possible`). С 1.35.0 у `behavior.differences` — `events` (что стало с событиями шага: `appeared`, `disappeared`, `count`, `data` с `field`, `order`) и `ran` (исполненные операции и ветки). С 1.25.0 в `structure`: `schema.renames`, `schema.sql`, индексы и `CHECK` среди `fields` таблиц, `artifacts` (выпущенные файлы: `changes`, `toolsOnly`, `notReleased` или `skipped`). `result`: `base`, `commit`, `changes`, `commands`, `migrations`, `observations` (`compared`, `changed`, `skipped`). Найденные изменения сами по себе не являются ошибкой. Результат команды в `observations.changed` (`before`, `after`) — состояния и события, `error` (код отказа) или, с 1.7.0, `ensures` — нарушенное постусловие «Агрегат.Команда:id» (попытка откатывается). С 1.12.0 сценарий с шагами сравнивается по шагам: у его элементов `changed` и `skipped` — `step` (номер шага с 1), `compared` считает шаги; у одиночных `step` нет. С 1.13.0 у элемента `changed` — необязательное `guarantees`: сообщения о нарушенных гарантиях сценария (`then.unchanged`, `eventsInOrder`) в текущей модели; без них ключа нет. С 1.15.0 добавлены `described` (изменения словами модели по командам: `commands` — `command`, `label`, `words`, `plan`, `single`, `descriptionOnly`, `scenarios`, `differences`; `other`; `error`, если текст старой версии не построен) и `limits` (`notCompared`, `undecided` — `appeared`, `disappeared`, `both`, `neighbours`; `impl`, `sample`, `outside`), по умолчанию — `behavior` (соседние входы: `inputs`, `seed`, `budget`, `depth`, `tried`, `commands`, `differences`, `skipped`). Прежние поля и их значения — как в 1.14: «не определено» остаётся и в `observations.skipped`. Поиск соседних входов делает `diff` медленнее (ветклиника — до 30 с); `--inputs scenarios` — прежний объём работы, без `behavior`. В тексте — новые разделы «Соседние входы», «По командам», «Ограничения анализа». `--page` пишет страницу для человека. С 1.30.0 `--report-dir` пишет сводку `report.json`: `commands` (`command`, `label`, `changes`, `sections`) и `metrics`; у раздела — `id`, `run`, `file`, `status`, `reason`, `params`, `numbers`, `items`, `notes`. С 1.23.0 добавлен `structure`: `transitions` (`statuses`, `changes`, `reordered`, `notes`), `schema` (`tables`), `http` и `events` (`operations`, `fields`, `breaking`, `compatible`); у несравнённой части — `skipped` с причиной, при общем сбое — `error`. |
| `explain` | `result`: `command`, `actors`, `params`, `from`, `decisions`, `guards`, `common`, `branches`, `lets`, `ensures`, `eventFields` и с `--checks` — `checks` (с 1.5.0), `agentParams`, `scenarios`. `common` содержит общие записи и общий префикс списков эффектов; `lets` — значения команды (`@let`): `name`, `label`, `expr` (раскрыто, как считают симулятор и Go), `written` (как написано), `location`; `ensures` — постусловия (`@ensures`): `id`, `expr`, `location`; `checks` — элементы `result.checks` у `check --checks` для этой команды, по порядку `guards`; `eventFields` — поля событий по веткам: `branch`, `event`, `field`, `about`, `created`, `source`, `automatic`, `phase`, у выражения — `expr` и `location`. |
| `impact` | С 1.25.0 цель — ещё правило, команда или колонка: `result.target`, у колонки — `fields`; `result.operations` — последствия по операциям (`uses` с адресами, `errors`, `roles`, `transitions`, `writes`, `columns`, `events`, `limits`), `result.limits` — граница анализа. `result.field` — цель, как передана; `result.affected` — возможные зависимости с `target`, `kind`, `via`, `path`, `scenarios`. С 1.12.0 у примера из сценария с шагами (`scenarios` здесь и в `explain`, `diff.commands`) — `step`: номер шага, выполняющего операцию. С 1.13.0 у примера — необязательное `guarantees`: гарантии сценария или шага (`then.unchanged`, `eventsInOrder`) кратким текстом; без них ключа нет. |
| `coverage` | С 1.65.0 у слоя пары (`layers`) — `status` (`strict`, `masking`), `restored`, `absent` и `pair`, если слой исполнил не те прогоны, что в основной паре. С 1.55.0 `--mcdc --matrix` — `result.mcdc.layers` (`layer`, `name`, `pairs`, `decisions`) и у пары `layers`: `layer`, `name`, `proof` (`decision` — решение видно в трассе, `result` — совпал итог шага), `scenarios`. С 1.51.0 `--mcdc` — `result.mcdc`: `parts` = `strict` + `masking` + `impossible` + `missing`, `excluded` (что не считалось) и `influences`: `address`, `paths`, `written`, `status`, `pair` (два прогона: `scenario`, `step`, `values`, `decision`), `reason` и `decisive` у недостающих, `restored`, `absent`. С 1.46.0 у `--suggest`: с `--mutations` — `mutations` (`survived`, `detected`, `left`) и `kills` у предложения, с `--http` — `http` (`status`, `reason`) у предложения. С 1.43.0 `--suggest` — `result.suggest`: `tried`, `seed`, `budget`, `suggestions` (`scenario`, `flowStep`, `input`, `outcome`, `shows`, `stopped`, `expected`, `verified`, `problem`, `draft`), `notFound`, `noSearch`. С 1.43.0 `--conditions` — другой результат: `result.layer` (`simulator`) и `result.conditions`: `address`, `path` (часть условия, у целого пусто), `kind`, `operation`, `written`, `name` (`@rule`, `@let`), `true`, `false`, `failed` (`scenarios`, `roles`, `times`), `missing`, `assumed` (исход не требуется), `impossible` (доказано `analyze`), `standard`; с `--base` — `result.compared.gaps` (`kind: condition`, `outcome`, `lost`, `moved`). С 1.25.0. `result.total` и `result.aggregates` — доли `covered`/`total`: `cells`, `transitions`, `creation`, `keep`, `standard`; у агрегата ещё `checks` (`total`, `passed`, `refused`) и `missing` — пробелы: `kind` (`cell`, `transition`, `creation`, `keep`, `passed`, `refused`), `operation`, `reason` (`none`, `impossible`, `unreachable`, `unknown`), при наличии `from`, `to`, `branch`, `when`, `address`, `error`, `expr`, `near` (`scenario`, `step`, `why`), `location`; с `--find` — `found` (`tried`; если вход найден — `scenario`, `step`, `flowStep`, `input`, `outcome`, `sequence`, `draft`). `processes` — команды, меняющие записи нескольких видов: `operation`, `aggregates`, `calls`, `examples` (`rollback` — только при вызовах, `steps`, `refusal`, `repeat`, `read`: `scenario`, `step` или `null`). С `--base` — `compared`: `base`, `commit`, `gaps` (как `missing` или `kind: process` с `signal`; `lost` — в базе пример был). Пробелы не попадают в `diagnostics` и не меняют код выхода. С `--suggest --mcdc` у цели `decides: true`, а `result.suggest.pairs` — сколько пар не хватало (`missing`) и сколько появится с черновиками (`closed`). |
| `routes` | С 1.65.0 `result.unchecked` — что в контрактах прочитать не удалось: `service`, `file`, `operation`, `message`, `topic`, `at`, `ref`, `reason`, `text`; у `routes[].from` и `to` — `operation` и `message` (у `to` нет `message`, если ни одно не подошло по типу). С 1.61.0 `processes` — события внутри сервиса. С 1.57.0 `manual`. С 1.51.0. `services`, `routes` (`from`, `to`, `topic`, `status`: `ok`, `mismatch`, `skipped`; `problems`, `notes`), `unfed` — приём без отправителя, `unread` — события без получателя. |
| `analyze` | `result.analyzed`, `result.unconditional`, `result.partial` (с 1.2.0), `result.limited` — список ограничений по командам (`partial` — разобраны ли остальные условия); подробности замечания в `diagnostics[].evidence`. |
| `contexts` | `result.configured`, `result.aggregates`, `result.edges` (`source`, `target`, `action`, `path`); при настроенной карте — `result.owners` и `from`, `to`, `allowed` у рёбер. |
| `mutate` | С 1.5.0. С 1.25.0 `id` мутаций модели — по адресу проверки или ветки, а не по номеру (переход — `migrate addresses`). `result`: `seed`, `limit`, `go`, `only` (если задан), `summary` (`generated`, `selected`, `killed`, `survived`, `new` — выжившие не из `mutations.yaml`, `equivalent`, `invalid`, `errors`), `mutations` — по мутации: `id`, `operator`, `by` (`check` или `go test`), `description`, `location`, `status` (`killed`, `survived`, `equivalent`, `invalid`, `error`), у обнаруженной — `scenarios` или `tests`, у выжившей из `known` — `known: true`, у эквивалентной — `why`, у `invalid` и `error` — `message`; `replay` — команда повтора. |
| `parity` | `result`: `seed`, `model`, `scenarios`, `sequences`, `steps`, `backends`, `failures`, `skipped`. `model` — непрозрачный идентификатор для повтора. С 1.7.0 в `failures` путь `ensures`: `expected: "выполнено"` — оба исполнителя нарушили постусловие (`actual` — «Агрегат.Команда:id»), контракт модели нарушен; иное `expected` — исполнители разошлись. Перед запуском стенда — сверка отметки генерации (`parity.snapshot`). С 1.10.0 при `--include-reads` — ещё `reads` (`queries`, `reads`, `steps`: запросы и чтения, по одному шагу на стенд) и `kind` (`command`, `query`, `read`) у элементов `failures` и `skipped`; без флага отчёт прежний. Файл `--save`: команда — `version: 1` (как раньше), запрос или чтение — `version: 2` с `kind`, без `args`. С 1.12.0, если в проекте есть сценарии с шагами, — ещё `flows` (`scenarios`, `steps`); их расхождение в `failures` — `kind: "flow"`, `step` (номер шага с 1), `operation` (команда, представление или «чтение Тип»); файл `--save` — `version: 3`, `kind: "flow"`. Без таких сценариев отчёт прежний. С 1.13.0 шаг команды сравнивает и `stray` — записи, которые Go создал, но не вернул созданными (у симулятора их нет): расхождение — путь `stray[i]` в `failures`; без него отчёт прежний. С 1.44.0 с `--trace` или `--trace-page` — `trace` (`steps`, `nodes` — наблюдений Go, `retried` — шагов с повтором транзакции), у элемента `failures` — `trace` (`at` — адрес модели, `expected`, `actual`); если различается только ход, `path` — `trace`. |
| `migrate` | С 1.17.0 (`migrate strict`; в 1.16 — команда `adopt`). С 1.25.0 `migrate addresses`: `changes` (`file`, `line`, `before`, `after`, `description`, `expr`), `questions`, `written`; `migrate decorators` — то же без `description` и `expr`. Для `strict` — `result`: `changes` (`file`, `line`, `scenario`, `field`, `before`, `after`), `retired` (прежние ключи профиля, которые `--write` убирает: `adopt`, `api.scenarioInputs`), `questions` (число; сами вопросы — `migrate.question`), `transition` (`ok`, `total`, `passed`, `before`, `errors`) — проверка перехода, если её можно было выполнить, `written`. Без `--write` файлы не меняются. |
| `explore` | С 1.57.0 у находки `--mutants` по команде — `weakThen: true`: мутацию различает уже сам сценарий, его `then` этого не проверяет. С 1.52.0 у находок `--mutants` — `verified` (черновик загружен, проходит на модели и падает на мутации) или `problem`, а в `result.set` — набор черновиков: `id` и `kills`. С 1.51.0 `--mutants` ищет и по представлениям и правилам чтения: у такой находки `command` — `Агрегат.Представление` или `Агрегат.@readGuard`, `read` — `input` (отличия от сценария) и `filled` (готовый файл черновика). С 1.14.0. `result`: `seed`, `budget`, `depth`, `model`, `scenarios`, `tried`, `findings`, `skipped`; с `--go`/`--postgres` — `backends`, `compared`; с `--mutants` — `mutants` (`id`, `description`, `status`: `distinguished`, `not-distinguished`, `not-searched`, `killed`, `invalid`, `error`; `tried`, `known`, `equivalent`, `reason`); с `--property` (1.26) — `properties` (`property`, `checked`, `unverified`, `reasons`, `given` — сценарии, чьи данные уже против свойства; `initial` (1.27.1) — проверки исходных данных: `checked`, `unverified`, `reasons`; так же с `--properties`) и `truncated` (сценарии, где достигнут предел цепочек), у находки — `data` (`record`, `before`, `after`: записи по видам и id). Находка: `scenario`, `command`, `guarantee` (`kind`: `invariant`, `ensures`, `undecided`, `evaluation`, `go`, `mutant`, с 1.26 `property`; `id`, `text`), `step`, `flowStep` (шаг сценария с шагами), `changed`, `sequence`, `outcome`, `go`, `backend`, `mutant`, `differ`, `also`, `draft`; с 1.17 — `given` (связанные записи: `given` сценария с изменённым полем, как в файле; в `changed` — `dim: "given"`, `key` — «Тип.id.поле»). `text`, `draft` и подписи в `changed` — для человека, их формулировки могут меняться. С `--replay` — `replay: true`, `reproduced: false`, если находка не повторилась. |
| `e2e` | С 1.50.0 `run.source` (`kind`: `project` или `files` с `name`, `hash`, `size`, `copy`) и `check` у причин общих проверок (`outcome.reasons[]`). С 1.47.0 с `--values` у `steps[].data.changes[]` — `values`: поле → `before`, `after`. С 1.28.0. `result`: `schemaVersion: 1`, `run` (`id`, `durationMs`, `interrupted`, `cleanup`, `revision`, `dirty`), `model`, `scenariosHash`, `tools`, `environment` (условия прогона), `layers.http` (сводка), с 1.29.0 при `--auth oidc` — `layers.access` и `access` (проверки входа), при `--events` — `layers.delivery` и `delivery` (аварии доставки), шаг с `transport: broker`, при `--ui` — `layers.ui` вместо `layers.http`, `scenarios[].operations`, с 1.30.0 — `run.args`, у `--list` — `constructs`; `--merge` — `runs`, `passed`, `failed`, `scenarios[].statuses`, `scenarios` — статус, `steps` с `requests` и `observations` (`expectation`, `source`, `status`, `expected`, `actual`). С `--list` — `catalog`, `selected`, `scenarios` (`applicable`, `required`, `reason`). С 1.35.0 — `schemaVersion: 2` (у `--list` прежняя): `outcome` (`status`: `passed`, `failed`, `incomplete`; `strict`, `reasons` с `code`, `phase`, `message`, `scenario`), `selection` (`full`, `ids`), `run.code`, `run.stopped`, `run.replayOf`; у `--merge` — `outcome`, `passedAll`, `failedRuns`, `absent`, `runs[].outcome`, `runs[].unsure`. С 1.37.0 с `--affected` — `affected` (у прогона — `selection.affected`): `status`, `base`, `commit`, `full`, `changes`, `ignored`, `scenarios` (`id`, `reasons` с `change`, `path`, `steps`; `layers`), `gaps`, `removed`, `notes`. С 1.38.0 — с `--tests` `layers.tests` вместо `layers.http`, `tests` (другие тесты пакета), наблюдения с `source: test`, шаги с `transport: call` и `handler`; у `--merge` — `matrix` (слои) и файл `matrix.json` (`schemaVersion: 1`): `candidate`, `layers`, `runs`, `operations`, `scenarios` (`steps`, `layers`), `observations` (`run`, `scenario`, `step`, `operation`, `transport`, `status`, `effects`). С 1.39.0 с `--refusals` — `refusals` (`id`, `kind`, `from`, `operation`, `changed`, `error`, `address`, `control`, `draft`), `environment.cases: refusals` и файл `refusals.yaml`; с `--list` — `refusals` (без `draft`, с `change`) и `skipped`; в `matrix.json` — `refusals` и `operations[].refusals`. С 1.40.0 с `--races` — `races` (`id`, `kind`, `from`, `operations`, `expected`), `environment.cases: races`; с `--list` — `races` и `skipped`; в `matrix.json` — `races`; при `--events` в `delivery` третья проверка. С 1.41.0 — у шагов команд `data`: `changes` (`aggregate`, `kind`, `fields`), при тестовом сервере `sql` (`op`, `table`, `rows`, `done`) и `refused` (`constraint`, `table`, `code`); в `matrix.json` — `observations[].data`, у шага сценария `branches` (непрозрачные адреса) и `refusal` (`command`, `stage`: `status`, `guard`, `data`, `nested`, `early`; `from`, `check`). Файлы `e2e.json` формата 1 читаются. [Описание](e2e.md). С 1.44.0 с `--trace` — `environment.trace: true` и наблюдение «ход исполнения — как в модели» с `source: model`, `reason` — адрес модели, где ход разошёлся. |

При ошибке до завершения анализа `result` может отсутствовать. При `contexts.denied` сохраняется карта с запрещёнными действиями, при `parity.mismatch` — найденные расхождения. Проверяйте `skipped` и `limited`: успешный запуск не означает, что сравнивались все сценарии или разобраны все условия.

## Коды диагностик

Код SpecScript сохраняет смысл, источник и уровень на всей линии 1.x. Новые коды добавляются в эту таблицу. Ошибки компилятора TypeSpec приходят с источником `model` и кодом компилятора как есть: например, `invalid-ref`. Ошибки проверок модели SpecScript — `specscript/model`. Их полного списка нет: незнакомый код обрабатывайте по `severity`.

Коды `*.execution`, `*.analysis`, `model.compile` и `format.failed` означают сбой самого инструмента. Ошибочные входные данные получают отдельные коды из таблицы.

| Код | Источник | Уровень | Когда | Поля сверх общих |
|---|---|---|---|---|
| `cli.option` | cli | ошибка | Неизвестная опция, лишний или недостающий аргумент, несовместимые флаги. |  |
| `profile.invalid` | profile | ошибка | `profile.yaml` не прочитан или не прошёл проверку. |  |
| `contexts.invalid` | profile | ошибка | Неверный раздел `contexts` в `profile.yaml`. |  |
| `handlers.invalid` | profile | ошибка | Неверный или устаревший раздел `handlers` в `profile.yaml`: нет события, команды, поля или файла. |  |
| `model.compile` | model | ошибка | Сбой сборки модели вне проверок TypeSpec и SpecScript. |  |
| `model.sample-id` | model | ошибка | Значение в образце модели неверно: id не того вида, момент или сумма с `@scale`. |  |
| `model.sample` | model | ошибка | Образец статуса нарушает инвариант. |  |
| `model.remark` | model | предупреждение | Замечание о модели: справочники, ключи наборов значений. |  |
| `contexts.denied` | model | ошибка | Зависимость между бизнес-контекстами не разрешена картой `contexts`. | `from`, `to`, `action`, `path` |
| `scenario.directory` | scenario | ошибка | Не прочитан каталог `spec`. |  |
| `scenario.load` | scenario | ошибка | Не прочитан файл сценариев. |  |
| `scenario.yaml` | scenario | ошибка | Синтаксическая ошибка YAML. |  |
| `scenario.structure` | scenario | ошибка | Неизвестный ключ, неверная форма или противоречивые ожидания. |  |
| `scenario.integer` | scenario | ошибка | Целое вне точного диапазона сценария (без `@bigint` — 2^53, с ним — `int64`). |  |
| `scenario.moment` | scenario | ошибка | Момент `at` (строка `examples`, шаг) не в форме RFC 3339 с поясом — у любой операции; `gen` и `render` отказывают. Ошибка — первое место файла, остальные — числом в сообщении. До 1.17 у операции, которая часы не читает, — предупреждение; перевод — `specscript migrate strict`. |  |
| `scenario.http-input` | scenario | ошибка | Вход сценария HTTP примет иначе, чем прямой вызов: на стандартном опубликованном маршруте нет обязательного поля тела POST (или `null`) — 400 `InvalidInput` до сервиса, а сценарий ждёт другой исход. Путь — `when.<команда>.<поле>`; исправление — передать значение явно (для проверки запрета по роли — корректное тело). До 1.17 — предупреждение (ошибка — только при `api.scenarioInputs: strict` или `adopt: [inputs-strict]`); перевод — `specscript migrate strict`. |  |
| `scenario.http-role` | scenario | предупреждение | Роль сценария объявлена, но ни одна операция её не разрешает: по HTTP она не принимается (401), в режиме `SPEC_VIA=http` сценарий проверяется прямым вызовом с записью в журнал теста. |  |
| `scenario.fixture` | scenario | ошибка | Ошибка в `fixtures` или `given.use`. |  |
| `scenario.example` | scenario | ошибка | Ошибка в таблице `examples`. |  |
| `scenario.duplicate` | scenario | ошибка | Id сценария повторяется. |  |
| `scenario.anchor` | scenario | ошибка | Якорь в читаемом виде совпадает с другим сценарием. |  |
| `scenario.test-name` | scenario | ошибка | Имя Go-теста совпадает с другим сценарием. |  |
| `scenario.section` | scenario | ошибка | Нет раздела, указанного в `section`. |  |
| `scenario.command` | scenario | ошибка | Нет команды из `when`. |  |
| `scenario.view` | scenario | ошибка | Нет представления из `query`. |  |
| `scenario.read` | scenario | ошибка | Нет агрегата из `read`. |  |
| `scenario.evaluation` | scenario | ошибка | Ошибка вычисления выражения при исполнении сценария. |  |
| `scenario.check` | scenario | ошибка | Результат сценария не совпал с `then` или нарушил правило модели. |  |
| `properties.invalid` | scenario | ошибка | `spec/properties.yaml` не читается: форма записи, повтор, имя или тип в условии свойства. |  |
| `check.execution` | scenario | ошибка | Сбой проверки сценариев. |  |
| `check.generator` | cli | ошибка | Сбой генератора Go при сухом прогоне check — ошибка инструментов. |  |
| `scenario.generator` | scenario | ошибка | Генерация тестов Go из сценариев отказала, а проверка сценариев — нет. |  |
| `coverage.undecided` | coverage | предупреждение | Ячейка «состояние × команда» не решена. |  |
| `coverage.cell` | coverage | предупреждение | Решённая ячейка без сценария. |  |
| `coverage.branch` | coverage | предупреждение | Ветка команды без сценария. |  |
| `coverage.factory` | coverage | предупреждение | Создание без сценария. |  |
| `coverage.view` | coverage | предупреждение | Представление или его отказ без сценария; с 1.50.0 — и `NotFound` у представления с одним результатом. |  |
| `coverage.read` | coverage | предупреждение | Чтение агрегата или его отказ без сценария. |  |
| `coverage.notification` | coverage | предупреждение | Уведомление или его снятие без сценария. |  |
| `coverage.effect` | coverage | предупреждение | Эффект агента (`impl/`) не проверен сценариями: вопрос человеку. |  |
| `coverage.strict` | coverage | ошибка | `--strict`: остались вопросы или пробелы покрытия. |  |
| `quality.baseline` | quality | ошибка | Не удалось прочитать отчёт для сравнения. |  |
| `quality.failed` | quality | ошибка | Проверка кода не пройдена. | `tool`, `rule` |
| `quality.missing` | quality | предупреждение | Не хватает инструмента или зависимости. | `tool` |
| `quality.regression` | quality | предупреждение | Измерение выросло больше согласованного порога. | `field` |
| `quality.required` | quality | ошибка | Обязательная проверка недоступна. | `tool` |
| `lint.exception` | lint | предупреждение | С 1.46.0. Исключение в `lint.yaml` больше не нужно: такого замечания нет. | `id` |
| `lint.exceptions` | lint | ошибка | С 1.46.0. `lint.yaml` не читается: нужен список `{ id, why }`. |  |
| `lint.label` | lint | предупреждение | Нет подписи `@label`. | `id` |
| `lint.open-view` | lint | предупреждение | С 1.50.0. Представление показывает записи, которые чтение по id (`@readGuard`) этой роли закрывает. | `id` |
| `lint.redundant-forbidden` | lint | предупреждение | С 1.42.0. `@forbidden` повторяет отказ по умолчанию (`@otherwise`). | `id` |
| `lint.redundant-guard` | lint | предупреждение | С 1.43.0. `@guard` не может отказать: условие уже гарантируют проверки до него. | `id` |
| `lint.repeated-condition` | lint | предупреждение | Условие повторяется в нескольких местах. | `id` |
| `lint.unshown-refusal` | lint | предупреждение | С 1.46.0, только с `--scenarios`. Отказ не показан ни одним сценарием. | `id` |
| `format.input` | format | ошибка | Файл нельзя форматировать: вне модели проекта или данные изменились бы. |  |
| `format.model` | format | ошибка | После форматирования изменился IR модели. |  |
| `format.required` | format | ошибка | `--check`: файл требует форматирования. |  |
| `format.failed` | format | ошибка | Сбой форматирования. |  |
| `diff.base` | review | ошибка | Нет ревизии, снимка модели или снимок не читается. |  |
| `explain.target` | review | ошибка | Нет команды `Агрегат.Команда`. |  |
| `impact.target` | review | ошибка | Нет такого поля, правила, команды или колонки. |  |
| `diff.meaning` | review | предупреждение | Значение поля вычисляется иначе, а его тип прежний: по таблице и API изменения не видно. |  |
| `diff.analysis` | review | ошибка | Сбой `diff`. |  |
| `explain.analysis` | review | ошибка | Сбой `explain`. |  |
| `impact.analysis` | review | ошибка | Сбой `impact`. |  |
| `contexts.analysis` | review | ошибка | Сбой `contexts`. |  |
| `routes.mismatch` | model | ошибка | С 1.51.0. `routes`: команда другого сервиса не примет это событие — формат, поля или их значения не сходятся. |  |
| `routes.unchecked` | model | ошибка | С 1.65.0. `routes`: в контракте битая, внешняя или круговая ссылка либо запись, которую сверка не знает. Маршрут не проверен: не «сошлось» и не «разошлось». |  |
| `parity.mismatch` | parity | ошибка | Симулятор и Go разошлись. |  |
| `parity.trace` | parity | ошибка | С 1.44.0, `--trace`. Результат симулятора и Go одинаков, а ход исполнения — нет. |  |
| `parity.replay` | parity | ошибка | Файл повтора не читается или не подходит к модели и стенду. |  |
| `parity.snapshot` | parity | ошибка | `out/model.ir.json` или сгенерированный Go (отметка `zz_generation.json`) не соответствует модели: нужна генерация. |  |
| `parity.execution` | parity | ошибка | Сбой сравнения. |  |
| `mutate.survived` | mutate | предупреждение | Мутация не обнаружена ни сценарием, ни тестом и не записана эквивалентной в `mutations.yaml`. |  |
| `mutate.exception` | mutate | предупреждение | Исключение в `mutations.yaml` больше не нужно: мутация обнаруживается или её нет. |  |
| `mutate.exceptions` | mutate | ошибка | `mutations.yaml` не читается: нужен список `equivalent` из `{ id, why }`. |  |
| `mutate.baseline` | mutate | ошибка | Без мутаций не проходят сценарии или `go test`. |  |
| `mutate.environment` | mutate | ошибка | Сбой при проверке мутации. |  |
| `mutate.strict` | mutate | ошибка | `--strict`: выжили мутации, которых нет в `mutations.yaml`. |  |
| `explore.finding` | explore | ошибка | Найден вход, на котором нарушена гарантия модели (инвариант, постусловие, «не решено», ошибка вычисления), Go ведёт себя иначе, чем модель (`--go`, `--postgres`), выжившая мутация отличима от модели (`--mutants`) или нарушено свойство нескольких видов (`--property`, `--properties`). |  |
| `properties.given` | explore | ошибка | Согласованное свойство (`spec/properties.yaml`) нарушено уже в исходных данных сценария. |  |
| `properties.unchecked` | explore | ошибка | Согласованное свойство ни разу не проверено: нет сценария с такими записями и связями. |  |
| `explore.replay` | explore | ошибка | Файл повтора не читается или не подходит к модели. |  |
| `explore.snapshot` | explore | ошибка | Сгенерированный Go (zz_generation.json) не соответствует модели: для `--go` нужна генерация. |  |
| `explore.execution` | explore | ошибка | Сбой поиска. |  |
| `e2e.failed` | e2e | ошибка | С 1.28.0. Поведение запущенного сервиса не совпало с ожиданием сценария. |  |
| `e2e.environment` | e2e | ошибка | С 1.28.0. Сбой прогона: стенд не собрался или не запустился, сервер не ответил, ресурсы не убраны, прогон прерван. |  |
| `e2e.incomplete` | e2e | предупреждение | С 1.28.0. Сценарий проверен не полностью: часть шагов или ожиданий осталась вне сети. |  |
| `e2e.strict` | e2e | ошибка | С 1.28.0. `--strict`: обязательные сценарии проверены не полностью или не выполнены. |  |
| `e2e.emptySelection` | e2e | ошибка | С 1.35.0. Среди выбранных сценариев нет ни одного, который можно выполнить в этих условиях. |  |
| `e2e.uncovered` | e2e | предупреждение | С 1.37.0. `--affected`: у изменённой операции или проверки нет сценария, который её подтвердит. |  |
| `e2e.staleTests` | e2e | ошибка | С 1.41.1. Сценарии изменились после генерации тестов Go или отметка генерации — от прежней версии: выполните `specscript gen`. Только с `--tests`. |  |
| `e2e.snapshot` | e2e | ошибка | С 1.28.0. IR или сгенерированный Go не соответствует модели: нужна генерация. Или отчёты для `--replay` и `--merge` сняты с другой модели, сценариев или кода; с 1.41.0 — и матрица для `render --matrix`. |  |
| `migrate.question` | migrate | предупреждение | С 1.17.0 (в 1.16 — `adopt.question`). Значение старой формы не переводится автоматически (момент с неверной датой, нулевое значение поля-ссылки, даты или перечисления, вход в сценарии с шагами или в таблице `examples`): вопрос человеку, `--write` ничего не пишет. |  |
| `migrate.write` | migrate | ошибка | С 1.17.0 (в 1.16 — `adopt.write`). `--write`: ничего не записано — есть вопросы (`migrate.question`) или проверка перехода не пройдена. |  |
| `migrate.transition` | migrate | ошибка | С 1.17.0 (в 1.16 — `adopt.transition`). Проверка перехода не пройдена: после правки `check` не проходит или набор сценариев другой; `--write` ничего не пишет. |  |
| `analysis.forbidden` | analysis | предупреждение | Состояние одновременно в `@from` и `@forbidden`. | `aggregate`, `evidence` |
| `analysis.guards` | analysis | предупреждение | Проверки команды несовместимы. | `aggregate`, `evidence` |
| `analysis.no-branch` | analysis | предупреждение | Ни одна ветка не подходит при допустимых входах. С 1.15.1 — и в частично разобранной команде, при допущении о неизвестных условиях: `evidence.assumed` (`expr`, `value`), текст «…, если … выполнено». | `aggregate`, `evidence` |
| `analysis.shadowed` | analysis | предупреждение | Ветка всегда перекрыта предыдущими. | `aggregate`, `evidence` |
| `analysis.branch` | analysis | предупреждение | Ветка невозможна с учётом проверок. | `aggregate`, `evidence` |
| `analysis.unreachable` | analysis | предупреждение | Состояние недостижимо из состояний создания. | `aggregate`, `evidence` |
| `analysis.dead-end` | analysis | предупреждение | Из неконечного состояния нет перехода. | `aggregate`, `evidence` |
| `analysis.closed-cycle` | analysis | предупреждение | Из группы состояний нет выхода в конечное. | `aggregate`, `evidence` |
| `analysis.invariants` | analysis | предупреждение | С 1.51.0. Условия команды или ветки противоречат гарантиям записи в названных статусах. | `aggregate`, `evidence` |
| `analysis.unpublished` | analysis | предупреждение | С 1.51.0. Событие публикуют только невозможные ветки. | `aggregate`, `evidence` |
| `analysis.action-without-read` | analysis | предупреждение | С 1.51.0. Роль выполняет команду над записью, которую не может прочитать по id. | `aggregate`, `evidence` |
| `analysis.execution` | analysis | ошибка | Сбой анализа. |  |

## Снимки и числа

`version` отчёта CLI, `irVersion` снимка модели и версия пакета независимы. Во всей линии 1.x инструменты читают корректные снимки `irVersion: 1` и прежние снимки без номера (0.20.0). Краткие формы команд приводятся к плану в памяти. `diff --base` читает файл из Git, не меняя базу. При неизвестной версии он возвращает `diff.base`. Используйте совместимые инструменты или пересоберите снимок из исходников соответствующей ревизии в отдельной копии. Подмена номера версии не преобразует данные.

Файлы повтора: `parity --save` — `version` 1 (команда), 2 (запрос и чтение), 3 (сценарий с шагами, 1.12), `explore --save` — `version: 4`, `kind: explore` (с 1.14.0). Внутри 1.x прежние версии читаются; повтор идёт только на той же модели (поле `model` — отпечаток снимка): после изменения модели находку ищут заново.

Так же читается снимок миграций `migrations/snapshot.json`: с `format: 1` (с 1.1.0) и без номера. Неизвестный номер останавливает `evolve` и `verify` до записи миграции. Изменение формата любого из снимков внутри 1.x сопровождается приведением прежних при чтении.

Для внешнего кода стабильны отчёты CLI. Поля `out/model.ir.json`, расположение кода внутри `zz_*`, внутренние модули компилятора, форматирование и тексты Markdown и HTML могут меняться. Не импортируйте `src/` из пакета.

Точный диапазон целых без отметки для сценариев и TypeScript — **от −9007199254740991 до 9007199254740991** включительно, после применения `@scale`. Поле с `@bigint` (с 1.19) — во весь `int64`: в IR у типа `big: true`, в HTTP и событиях — десятичная строка (`format: int64-decimal`), в TypeScript — `bigint`; в отчётах `--json` и файлах повтора такое значение — JSON-число без округления (читать — с точными целыми). [Правила](int64.md).

## Обновление с 0.29.0

1. Проверьте проект на прежней версии и сохраните в Git актуальный `out/model.ir.json`, миграции и сгенерированный код. Запомните ревизию базы для `diff`.
2. Установите пакет по точному опубликованному тегу `github:volodarsky/spec-script#npm-vX.Y.Z` через `npm install -D`. Проверьте `npx specscript version` и lock-файл. Для плагина используйте тот же выпуск.
3. До коммита выполните `npx specscript diff --base HEAD --json`, `npm run verify -- --strict` и `npx specscript parity --include-reads --cases 12 --seed 27` (добавьте `--postgres` для проекта на Postgres). Проверьте расхождения, пропуски и изменения в Git. Переход на 1.0.0 сам по себе не требует новой миграции.
4. Сохраните изменения и выполните `npm run verify -- --ci` на чистой копии. Для отката восстановите зависимости и сгенерированные файлы из исходной ревизии, выполните `npm ci`. Откат уже применённых изменений данных планируется отдельно.

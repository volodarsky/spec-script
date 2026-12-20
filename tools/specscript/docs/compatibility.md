# Контракт SpecScript 1.x

При обновлении инструментов внутри 1.x проект с той же моделью, профилем и сценариями сохраняет поведение. Например, добавление новой возможности генератора не должно заставлять автора переписывать `impl/`, выпускать новую версию клиента или применять миграцию.

| Для кого | Что сохраняется | Пример совместимого расширения |
|---|---|---|
| Автор модели | Декораторы TypeSpec, операции CEL, порядок проверок и эффектов, форматы сценариев и `profile.yaml`. Одинаковый результат в симуляторе, Go и Postgres. | Новый необязательный декоратор или параметр без изменения прежних значений по умолчанию. |
| Разработчик сервиса | Экспортируемые имена и сигнатуры в `domain`, `api`, `pg`, `app`, `kafka` и пакетах Go-рантайма `specrt`, `pgrt`, `authrt`, `kafkart`. | Новая функция. Добавление обязательного метода в интерфейс, который реализует проект, несовместимо. |
| Клиент и подписчик | HTTP: пути, методы, статусы и схемы. События: темы и схемы. TypeScript: доступные импорты, типы и сигнатуры SDK, подписей и включённых хуков. | Новый экспорт, который не меняет прежние вызовы. |
| Владелец базы | Схема при той же модели и профиле, применение прежних миграций и чтение их снимков. | Новая стратегия хранения по явному выбору проекта. |
| Редактор, CI | Документированные [команды и флаги](../README.md#команды-из-корня-проекта-npx-specscript--или-npm-run-), статусы завершения и описанные ниже данные. | Новая команда, дополнительное поле, новый код предупреждения. |

Мажорной версии не будет (решение 17.12.2026): несовместимое изменение в 1.x — **только по выбору проекта**, через [реестр несовместимых решений](breaking.md) и раздел `adopt` в `profile.yaml`; умолчание 1.x не меняется. Старая форма как минимум минорную версию до появления переключателя получает предупреждение `check` с id решения (`breaking`) и заменой; переход — `specscript adopt <id>` с проверкой, что поведение сценариев не меняется. Удалений в 1.x нет. Исправление отклонения от документированного поведения возможно в патче. Если оно затрагивает существующие проекты, журнал описывает проверку и переход. Изменение **самой модели** проверяйте отдельно через `diff` и `evolve`.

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
| `check` | В `summary`: `total`, `passed`, `gaps`. С `--checks` (с 1.5.0) — `result.checks`: покрытие проверок, по элементу на `@guard` команды и представления, ограничение параметра и `@readGuard` в порядке модели: `id` (место: `Агрегат.Команда.@guard#i`, `Агрегат.Представление.@guard#i`, `Агрегат.@readGuard#i`), `kind` (`guard`, `param`, `readGuard`), `aggregate`, `command` или `view`, у ограничения — `param` и `constraint`, `error`, `expr`, `written` (как написано), `rules` (правила, на которые ссылается проверка), `location`, `passed` и `refused` — id успешных сценариев, где проверка пройдена и где отказ дала именно она. Не достигнутая проверка (раньше отказала роль, статус или другая проверка) не учитывается; откат команды позже — проход. `summary.gaps` и `--strict` флаг не меняет. |
| `lint` | Только отчёт. |
| `fmt` | `changed` — массив путей в корне отчёта. `--check` даёт ошибку при отличиях, `--write` записывает исправления. |
| `diff` | `result`: `base`, `commit`, `changes`, `commands`, `migrations`, `observations` (`compared`, `changed`, `skipped`). Найденные изменения сами по себе не являются ошибкой. Результат команды в `observations.changed` (`before`, `after`) — состояния и события, `error` (код отказа) или, с 1.7.0, `ensures` — нарушенное постусловие «Агрегат.Команда:id» (попытка откатывается). С 1.12.0 сценарий с шагами сравнивается по шагам: у его элементов `changed` и `skipped` — `step` (номер шага с 1), `compared` считает шаги; у одиночных `step` нет. С 1.13.0 у элемента `changed` — необязательное `guarantees`: сообщения о нарушенных гарантиях сценария (`then.unchanged`, `eventsInOrder`) в текущей модели; без них ключа нет. С 1.15.0 добавлены `described` (изменения словами модели по командам: `commands` — `command`, `label`, `words`, `plan`, `single`, `descriptionOnly`, `scenarios`, `differences`; `other`; `error`, если текст старой версии не построен) и `limits` (`notCompared`, `undecided` — `appeared`, `disappeared`, `both`, `neighbours`; `impl`, `sample`, `outside`), по умолчанию — `behavior` (соседние входы: `inputs`, `seed`, `budget`, `depth`, `tried`, `commands`, `differences`, `skipped`). Прежние поля и их значения — как в 1.14: «не определено» остаётся и в `observations.skipped`. Поиск соседних входов делает `diff` медленнее (ветклиника — до 30 с); `--inputs scenarios` — прежний объём работы, без `behavior`. В тексте — новые разделы «Соседние входы», «По командам», «Ограничения анализа». `--page` пишет страницу для человека. |
| `explain` | `result`: `command`, `actors`, `params`, `from`, `decisions`, `guards`, `common`, `branches`, `lets`, `ensures`, `eventFields` и с `--checks` — `checks` (с 1.5.0), `agentParams`, `scenarios`. `common` содержит общие записи и общий префикс списков эффектов; `lets` — значения команды (`@let`): `name`, `label`, `expr` (раскрыто, как считают симулятор и Go), `written` (как написано), `location`; `ensures` — постусловия (`@ensures`): `id`, `expr`, `location`; `checks` — элементы `result.checks` у `check --checks` для этой команды, по порядку `guards`; `eventFields` — поля событий по веткам: `branch`, `event`, `field`, `about`, `created`, `source`, `automatic`, `phase`, у выражения — `expr` и `location`. |
| `impact` | `result.field`, `result.affected` — возможные зависимости с `target`, `kind`, `via`, `path`, `scenarios`. С 1.12.0 у примера из сценария с шагами (`scenarios` здесь и в `explain`, `diff.commands`) — `step`: номер шага, выполняющего операцию. С 1.13.0 у примера — необязательное `guarantees`: гарантии сценария или шага (`then.unchanged`, `eventsInOrder`) кратким текстом; без них ключа нет. |
| `analyze` | `result.analyzed`, `result.unconditional`, `result.partial` (с 1.2.0), `result.limited` — список ограничений по командам (`partial` — разобраны ли остальные условия); подробности замечания в `diagnostics[].evidence`. |
| `contexts` | `result.configured`, `result.aggregates`, `result.edges` (`source`, `target`, `action`, `path`); при настроенной карте — `result.owners` и `from`, `to`, `allowed` у рёбер. |
| `mutate` | С 1.5.0. `result`: `seed`, `limit`, `go`, `only` (если задан), `summary` (`generated`, `selected`, `killed`, `survived`, `new` — выжившие не из `mutations.yaml`, `equivalent`, `invalid`, `errors`), `mutations` — по мутации: `id`, `operator`, `by` (`check` или `go test`), `description`, `location`, `status` (`killed`, `survived`, `equivalent`, `invalid`, `error`), у обнаруженной — `scenarios` или `tests`, у выжившей из `known` — `known: true`, у эквивалентной — `why`, у `invalid` и `error` — `message`; `replay` — команда повтора. |
| `parity` | `result`: `seed`, `model`, `scenarios`, `sequences`, `steps`, `backends`, `failures`, `skipped`. `model` — непрозрачный идентификатор для повтора. С 1.7.0 в `failures` путь `ensures`: `expected: "выполнено"` — оба исполнителя нарушили постусловие (`actual` — «Агрегат.Команда:id»), контракт модели нарушен; иное `expected` — исполнители разошлись. Перед запуском стенда — сверка отметки генерации (`parity.snapshot`). С 1.10.0 при `--include-reads` — ещё `reads` (`queries`, `reads`, `steps`: запросы и чтения, по одному шагу на стенд) и `kind` (`command`, `query`, `read`) у элементов `failures` и `skipped`; без флага отчёт прежний. Файл `--save`: команда — `version: 1` (как раньше), запрос или чтение — `version: 2` с `kind`, без `args`. С 1.12.0, если в проекте есть сценарии с шагами, — ещё `flows` (`scenarios`, `steps`); их расхождение в `failures` — `kind: "flow"`, `step` (номер шага с 1), `operation` (команда, представление или «чтение Тип»); файл `--save` — `version: 3`, `kind: "flow"`. Без таких сценариев отчёт прежний. С 1.13.0 шаг команды сравнивает и `stray` — записи, которые Go создал, но не вернул созданными (у симулятора их нет): расхождение — путь `stray[i]` в `failures`; без него отчёт прежний. |
| `adopt` | С 1.16.0. `result`: `decision`, `already` (решение уже включено), `changes` (`file`, `line`, `scenario`, `field`, `before`, `after`), `questions` (число; сами вопросы — `adopt.question`), `transition` (`ok`, `total`, `passed`, `before`, `errors`) — проверка перехода, если её можно было выполнить, `written`. Без `--write` файлы не меняются. |
| `explore` | С 1.14.0. `result`: `seed`, `budget`, `depth`, `model`, `scenarios`, `tried`, `findings`, `skipped`; с `--go`/`--postgres` — `backends`, `compared`; с `--mutants` — `mutants` (`id`, `description`, `status`: `distinguished`, `not-distinguished`, `not-searched`, `killed`, `invalid`, `error`; `tried`, `known`, `equivalent`, `reason`). Находка: `scenario`, `command`, `guarantee` (`kind`: `invariant`, `ensures`, `undecided`, `evaluation`, `go`, `mutant`; `id`, `text`), `step`, `flowStep` (шаг сценария с шагами), `changed`, `sequence`, `outcome`, `go`, `backend`, `mutant`, `differ`, `also`, `draft`. `text`, `draft` и подписи в `changed` — для человека, их формулировки могут меняться. С `--replay` — `replay: true`, `reproduced: false`, если находка не повторилась. |

При ошибке до завершения анализа `result` может отсутствовать. При `contexts.denied` сохраняется карта с запрещёнными действиями, при `parity.mismatch` — найденные расхождения. Проверяйте `skipped` и `limited`: успешный запуск не означает, что сравнивались все сценарии или разобраны все условия.

## Коды диагностик

Код SpecScript сохраняет смысл, источник и уровень на всей линии 1.x. Новые коды добавляются в эту таблицу. Ошибки компилятора TypeSpec приходят с источником `model` и кодом компилятора как есть: например, `invalid-ref`. Ошибки проверок модели SpecScript — `specscript/model`. Их полного списка нет: незнакомый код обрабатывайте по `severity`.

Коды `*.execution`, `*.analysis`, `model.compile` и `format.failed` означают сбой самого инструмента. Ошибочные входные данные получают отдельные коды из таблицы.

| Код | Источник | Уровень | Когда | Поля сверх общих |
|---|---|---|---|---|
| `cli.option` | cli | ошибка | Неизвестная опция, лишний или недостающий аргумент, несовместимые флаги. |  |
| `profile.invalid` | profile | ошибка | `profile.yaml` не прочитан или не прошёл проверку. |  |
| `contexts.invalid` | profile | ошибка | Неверный раздел `contexts` в `profile.yaml`. |  |
| `model.compile` | model | ошибка | Сбой сборки модели вне проверок TypeSpec и SpecScript. |  |
| `model.sample-id` | model | ошибка | Значение в образце модели неверно: id не того вида, момент или сумма с `@scale`. |  |
| `model.sample` | model | ошибка | Образец статуса нарушает инвариант. |  |
| `model.remark` | model | предупреждение | Замечание о модели: справочники, ключи наборов значений. |  |
| `contexts.denied` | model | ошибка | Зависимость между бизнес-контекстами не разрешена картой `contexts`. | `from`, `to`, `action`, `path` |
| `scenario.directory` | scenario | ошибка | Не прочитан каталог `spec`. |  |
| `scenario.load` | scenario | ошибка | Не прочитан файл сценариев. |  |
| `scenario.yaml` | scenario | ошибка | Синтаксическая ошибка YAML. |  |
| `scenario.structure` | scenario | ошибка | Неизвестный ключ, неверная форма или противоречивые ожидания. |  |
| `scenario.integer` | scenario | ошибка | Целое вне точного диапазона сценария. |  |
| `scenario.moment` | scenario | предупреждение | Момент `at` не в форме RFC 3339 с поясом, а операция сценария часы не читает (команда с вызванными по цепочке, их `@let`, `@ensures` и `@notify`/`@unnotify` на публикуемые ими события; представление; чтение по id — `@readGuard`): момент ни на что не влияет. Если читает — ошибка. С 1.16.0 — `breaking: moment-strict` и подсказка перехода ([реестр](breaking.md)). | `breaking` |
| `scenario.moment-strict` | scenario | ошибка | Момент `at` не в форме RFC 3339 с поясом, когда проект включил `adopt: [moment-strict]` ([реестр](breaking.md)): ошибка и у операции, которая часы не читает; `gen` и `render` отказывают, как при ошибке момента. Без настройки не выдаётся. |  |
| `scenario.http-input` | scenario | предупреждение | Вход сценария HTTP примет иначе, чем прямой вызов: на стандартном опубликованном маршруте нет обязательного поля тела POST (или `null`) — 400 `InvalidInput` до сервиса, а сценарий ждёт другой исход. Путь — `when.<команда>.<поле>`; исправление — передать значение явно (для проверки запрета по роли — корректное тело). С 1.16.0 — `breaking: inputs-strict` и подсказка перехода ([реестр](breaking.md)). | `breaking` |
| `scenario.http-input-strict` | scenario | ошибка | То же, что `scenario.http-input`, когда проект выбрал строгий режим: `adopt: [inputs-strict]` или прежний `api: { scenarioInputs: strict }` в `profile.yaml`. Без настройки не выдаётся. |  |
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
| `check.execution` | scenario | ошибка | Сбой проверки сценариев. |  |
| `check.generator` | cli | ошибка | Сбой генератора Go при сухом прогоне check — ошибка инструментов. |  |
| `scenario.generator` | scenario | ошибка | Генерация тестов Go из сценариев отказала, а проверка сценариев — нет. |  |
| `coverage.undecided` | coverage | предупреждение | Ячейка «состояние × команда» не решена. |  |
| `coverage.cell` | coverage | предупреждение | Решённая ячейка без сценария. |  |
| `coverage.branch` | coverage | предупреждение | Ветка команды без сценария. |  |
| `coverage.factory` | coverage | предупреждение | Создание без сценария. |  |
| `coverage.view` | coverage | предупреждение | Представление или его отказ без сценария. |  |
| `coverage.read` | coverage | предупреждение | Чтение агрегата или его отказ без сценария. |  |
| `coverage.notification` | coverage | предупреждение | Уведомление или его снятие без сценария. |  |
| `coverage.effect` | coverage | предупреждение | Эффект агента (`impl/`) не проверен сценариями: вопрос человеку. |  |
| `coverage.strict` | coverage | ошибка | `--strict`: остались вопросы или пробелы покрытия. |  |
| `lint.label` | lint | предупреждение | Нет подписи `@label`. |  |
| `lint.repeated-condition` | lint | предупреждение | Условие повторяется в нескольких местах. |  |
| `format.input` | format | ошибка | Файл нельзя форматировать: вне модели проекта или данные изменились бы. |  |
| `format.model` | format | ошибка | После форматирования изменился IR модели. |  |
| `format.required` | format | ошибка | `--check`: файл требует форматирования. |  |
| `format.failed` | format | ошибка | Сбой форматирования. |  |
| `diff.base` | review | ошибка | Нет ревизии, снимка модели или снимок не читается. |  |
| `explain.target` | review | ошибка | Нет команды `Агрегат.Команда`. |  |
| `impact.target` | review | ошибка | Нет поля `Агрегат.поле`. |  |
| `diff.analysis` | review | ошибка | Сбой `diff`. |  |
| `explain.analysis` | review | ошибка | Сбой `explain`. |  |
| `impact.analysis` | review | ошибка | Сбой `impact`. |  |
| `contexts.analysis` | review | ошибка | Сбой `contexts`. |  |
| `parity.mismatch` | parity | ошибка | Симулятор и Go разошлись. |  |
| `parity.replay` | parity | ошибка | Файл повтора не читается или не подходит к модели и стенду. |  |
| `parity.snapshot` | parity | ошибка | `out/model.ir.json` или сгенерированный Go (отметка `zz_generation.json`) не соответствует модели: нужна генерация. |  |
| `parity.execution` | parity | ошибка | Сбой сравнения. |  |
| `mutate.survived` | mutate | предупреждение | Мутация не обнаружена ни сценарием, ни тестом и не записана эквивалентной в `mutations.yaml`. |  |
| `mutate.exception` | mutate | предупреждение | Исключение в `mutations.yaml` больше не нужно: мутация обнаруживается или её нет. |  |
| `mutate.exceptions` | mutate | ошибка | `mutations.yaml` не читается: нужен список `equivalent` из `{ id, why }`. |  |
| `mutate.baseline` | mutate | ошибка | Без мутаций не проходят сценарии или `go test`. |  |
| `mutate.environment` | mutate | ошибка | Сбой при проверке мутации. |  |
| `mutate.strict` | mutate | ошибка | `--strict`: выжили мутации, которых нет в `mutations.yaml`. |  |
| `explore.finding` | explore | ошибка | Найден вход, на котором нарушена гарантия модели (инвариант, постусловие, «не решено», ошибка вычисления), Go ведёт себя иначе, чем модель (`--go`, `--postgres`), или выжившая мутация отличима от модели (`--mutants`). |  |
| `explore.replay` | explore | ошибка | Файл повтора не читается или не подходит к модели. |  |
| `explore.snapshot` | explore | ошибка | Сгенерированный Go (zz_generation.json) не соответствует модели: для `--go` нужна генерация. |  |
| `explore.execution` | explore | ошибка | Сбой поиска. |  |
| `adopt.question` | adopt | предупреждение | С 1.16.0. Значение старой формы не переводится автоматически (момент с неверной датой, нулевое значение поля-ссылки, даты или перечисления, вход в сценарии с шагами или в таблице `examples`): вопрос человеку, `--write` ничего не пишет. |  |
| `adopt.write` | adopt | ошибка | С 1.16.0. `--write`: ничего не записано — есть вопросы (`adopt.question`) или проверка перехода не пройдена. |  |
| `adopt.transition` | adopt | ошибка | С 1.16.0. Проверка перехода не пройдена: с включённым решением `check` не проходит или проходит другой набор сценариев; `--write` ничего не пишет. |  |
| `analysis.forbidden` | analysis | предупреждение | Состояние одновременно в `@from` и `@forbidden`. | `aggregate`, `evidence` |
| `analysis.guards` | analysis | предупреждение | Проверки команды несовместимы. | `aggregate`, `evidence` |
| `analysis.no-branch` | analysis | предупреждение | Ни одна ветка не подходит при допустимых входах. С 1.15.1 — и в частично разобранной команде, при допущении о неизвестных условиях: `evidence.assumed` (`expr`, `value`), текст «…, если … выполнено». | `aggregate`, `evidence` |
| `analysis.shadowed` | analysis | предупреждение | Ветка всегда перекрыта предыдущими. | `aggregate`, `evidence` |
| `analysis.branch` | analysis | предупреждение | Ветка невозможна с учётом проверок. | `aggregate`, `evidence` |
| `analysis.unreachable` | analysis | предупреждение | Состояние недостижимо из состояний создания. | `aggregate`, `evidence` |
| `analysis.dead-end` | analysis | предупреждение | Из неконечного состояния нет перехода. | `aggregate`, `evidence` |
| `analysis.closed-cycle` | analysis | предупреждение | Из группы состояний нет выхода в конечное. | `aggregate`, `evidence` |
| `analysis.execution` | analysis | ошибка | Сбой анализа. |  |

## Снимки и числа

`version` отчёта CLI, `irVersion` снимка модели и версия пакета независимы. Во всей линии 1.x инструменты читают корректные снимки `irVersion: 1` и прежние снимки без номера (0.20.0). Краткие формы команд приводятся к плану в памяти. `diff --base` читает файл из Git, не меняя базу. При неизвестной версии он возвращает `diff.base`. Используйте совместимые инструменты или пересоберите снимок из исходников соответствующей ревизии в отдельной копии. Подмена номера версии не преобразует данные.

Файлы повтора: `parity --save` — `version` 1 (команда), 2 (запрос и чтение), 3 (сценарий с шагами, 1.12), `explore --save` — `version: 4`, `kind: explore` (с 1.14.0). Внутри 1.x прежние версии читаются; повтор идёт только на той же модели (поле `model` — отпечаток снимка): после изменения модели находку ищут заново.

Так же читается снимок миграций `migrations/snapshot.json`: с `format: 1` (с 1.1.0) и без номера. Неизвестный номер останавливает `evolve` и `verify` до записи миграции. Изменение формата любого из снимков внутри 1.x сопровождается приведением прежних при чтении.

Для внешнего кода стабильны отчёты CLI. Поля `out/model.ir.json`, расположение кода внутри `zz_*`, внутренние модули компилятора, форматирование и тексты Markdown и HTML могут меняться. Не импортируйте `src/` из пакета.

Точный диапазон целых для сценариев и TypeScript — **от −9007199254740991 до 9007199254740991** включительно, после применения `@scale`. Go `int64` и Postgres `bigint` сами по себе не расширяют его для клиента. [Переход на полный диапазон](int64.md) требует отдельной смены форматов.

## Обновление с 0.29.0

1. Проверьте проект на прежней версии и сохраните в Git актуальный `out/model.ir.json`, миграции и сгенерированный код. Запомните ревизию базы для `diff`.
2. Установите пакет по точному опубликованному тегу `github:volodarsky/spec-script#npm-vX.Y.Z` через `npm install -D`. Проверьте `npx specscript version` и lock-файл. Для плагина используйте тот же выпуск.
3. До коммита выполните `npx specscript diff --base HEAD --json`, `npm run verify -- --strict` и `npx specscript parity --include-reads --cases 12 --seed 27` (добавьте `--postgres` для проекта на Postgres). Проверьте расхождения, пропуски и изменения в Git. Переход на 1.0.0 сам по себе не требует новой миграции.
4. Сохраните изменения и выполните `npm run verify -- --ci` на чистой копии. Для отката восстановите зависимости и сгенерированные файлы из исходной ревизии, выполните `npm ci`. Откат уже применённых изменений данных планируется отдельно.

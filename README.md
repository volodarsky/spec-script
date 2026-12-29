# SpecScript → Code

Высокоуровневое описание продукта → детерминированная генерация кода → агент дописывает остальное.
Бизнес-сценарии (YAML) и модель (TypeSpec + CEL) превращаются в Go, читаемый вид для ревью и миграции.

- `tools/specscript/` — язык SpecScript, генераторы, команда `specscript`, общий Go-код; он же плагин `specscript`
  для Claude Code и для OpenCode (скиллы — общие). Подробно — [tools/specscript/README.md](tools/specscript/README.md).
- `examples/vetclinic/` — пример проекта на инструментах: ветклиника (филиалы и персонал, владельцы и питомцы, запись
  на приём, приём и прививки, счета и оплата).
- `docs/concept.md` — концепция и решения.
- [Архитектурное ревью](docs/framework-review.md) и [план выпусков](docs/release-plan.md) — приоритеты разработки инструментов и критерии готовности версий.
- [План после 1.9.0](docs/implementation-plan-1.10.md) — согласованность исполнения и книги, контракт HTTP и сверка запросов и чтений. [Задание исполнителю](docs/task-after-1.9.md) · [Контрпримеры и журналы](docs/review-1.9.0.zip).
- [План после 1.8.0](docs/implementation-plan-1.9.md) — R46–R55 и книга сценариев 1.9.0: читаемый текст, автономные диаграммы и навигация. [Прототипы, контрпримеры и журналы](docs/review-1.8.0.zip).
- [План 1.8.0](docs/implementation-plan-1.8.md) — R44–R45: время при чтении и пустые коды ссылок.
- [План доработок после 1.7.5](docs/implementation-plan-1.7.5.md) — R21–R43: совместимость, первый отказ и откат, снимки записей, диагностика и полнота плана исполнения.
- [План доработок после 1.7.0](docs/implementation-plan-1.7.md) — R01–R20, исправления 1.7.1–1.7.5 и переход на единый план исполнения команд.
- [План стабилизации после 1.6.0](docs/implementation-plan-1.6.md) — 14 замечаний ревью, контрпримеры, порядок исправлений и приёмка.
- [Ревью 1.3.0–1.4.0](docs/review-1.4.md) и [план доработок после 1.4.0](docs/implementation-plan.md) — воспроизводимые ошибки, эксперимент с `Invoice.Pay` и предложения по развитию языка.

## С чего начать

1. **[Кукбук](tools/specscript/docs/cookbook.md)** — рецепты на коде примера: справочник, агрегат со статусами, команда и
   её сценарии, создание, ветки, роли, связи, представления, сводки, события и уведомления, таймеры, внешняя система,
   вход через Keycloak, запуск сервиса, изменение требований и миграции.
2. **[Пример — ветклиника](examples/vetclinic)**: [модель](examples/vetclinic/tsp) (агрегаты, команды, представления),
   [сценарии](examples/vetclinic/spec) (источник истины для поведения), [профиль](examples/vetclinic/profile.yaml),
   [точка запуска](examples/vetclinic/go/cmd/vetclinic/main.go) и [код impl/](examples/vetclinic/go/impl) — всё, что написано
   руками, и [веб-кабинет регистратуры](examples/vetclinic/web) на сгенерированном клиенте TypeScript. Остальное
   сгенерировано; читаемый вид — после `npm run render` в `examples/vetclinic/out/`.
3. **[Язык по темам](tools/specscript/README.md)** — оглавление: модель, выражения, чтение, события, сервис, хранение;
   все настройки профиля и команды.
4. **[Журнал изменений](tools/specscript/CHANGELOG.md)** — что нового в версии и что поправить в проекте при обновлении;
   правила совместимости.

Линейка выпусков [volodarsky/spec-script](https://github.com/volodarsky/spec-script) начинается с **0.20.0**.
В командах ниже `X.Y.Z` — номер из [пары опубликованных тегов](https://github.com/volodarsky/spec-script/tags).
Для разработки используйте [рабочую копию](#разработка-инструментов).

## Версии

У инструментов одна версия на всё: плагины Claude Code и OpenCode (скиллы), генераторы с командой `specscript` и общий Go-код.
Релиз — два git-тега:

- `vX.Y.Z` — репозиторий; по нему подключается каталог плагинов Claude Code;
- `npm-vX.Y.Z` — собранный пакет `@specdev/specscript`; его ставит проект, и он же — плагин OpenCode.

Тег не переставляется: исправление — новая версия.

## Установка конкретной версии

Нужны: Node.js, Go (с `gofmt`), Docker (на нём `specscript verify` проверяет Postgres и Kafka), git и агент —
Claude Code или OpenCode. Клон репозитория не нужен.

**Плагин для Claude Code** — каталог плагинов подключается по тегу:

```
claude plugin marketplace add volodarsky/spec-script#vX.Y.Z
claude plugin install specscript@spec-dev
```

В новой сессии доступны скиллы `specscript:new` (новый проект) и `specscript:change` (изменение требований).
Автообновление сторонних каталогов в Claude Code по умолчанию выключено: версия сама не меняется.

**Плагин для OpenCode** — пакет из ветки последнего выпуска (с 1.48.0):

```
opencode plugin add github:volodarsky/spec-script#npm-latest
```

Сам он не обновляется: OpenCode отмечает в списке плагинов «update available», обновляете вы. Команда
`/specscript-version` показывает номер установленной версии и последней и предлагает обновить; о новой версии плагин
сообщает и при запуске (проверка на GitHub — не чаще раза в сутки, отключить — `"options": { "updates": false }` у
плагина). Рядом с именем плагина OpenCode пишет коммит, а не номер: так он показывает все пакеты из git. Нужна
определённая версия — `…#npm-vX.Y.Z`: тег не двигается, штатной отметки об обновлении у него не будет.

Команда ставит пакет и добавляет его в `~/.config/opencode/opencode.jsonc` (`"plugins"`). Скиллы — `specscript-new`
и `specscript-change`, команды — `/specscript-new`, `/specscript-change`. Тексты те же, что у Claude Code: при загрузке
подставляются путь к плагину и имена через дефис (`tools/specscript/opencode/skills.ts`). Плагин OpenCode — начиная с 0.3.0.

**Новый проект** — той же версии (агент делает это сам по скиллу `specscript:new` / `specscript-new`):

```
npx github:volodarsky/spec-script#npm-vX.Y.Z init <каталог> <имя> <go-модуль>
```

**Существующий проект** — версия записана в его `package.json`; после клонирования проекта достаточно `npm install`:

```json
"devDependencies": { "@specdev/specscript": "github:volodarsky/spec-script#npm-vX.Y.Z" }
```

Общий Go-код берётся из того же установленного пакета — в `go/go.mod`:

```
replace specdev/specscript => ../node_modules/@specdev/specscript/runtime
```

Так генераторы и Go-код не расходятся по версиям. `npx specscript version` — какая версия стоит в проекте.
Правила проекта для агента — `AGENTS.md` (его читает OpenCode); `CLAUDE.md` — одна строка `@AGENTS.md` для Claude Code.

## Переход на новую версию

Сначала можно попробовать в копии: `npx github:volodarsky/spec-script#npm-vX.Y.Z upgrade --try X.Y.Z` покажет, что изменится и что придётся решать
([пробное обновление](tools/specscript/docs/upgrade.md)). Команда работает с 1.106.0, проект она не меняет.

1. Проект: поменять тег в `package.json` (`…#npm-vX.Y.Z`), удалить запись `node_modules/@specdev/specscript` из
   `package-lock.json`, затем `npm install`. Со старой записью npm молча ставит прежнюю версию. Сверить:
   `npx specscript version` — новая. Затем `npm run verify`: с 1.41.1 он сам остановится, если версии разошлись.
   Генераторы изменились — изменится и сгенерированный код: он коммитится вместе со сменой версии.
2. Плагин: подключить каталог заново с новым тегом.

   ```
   claude plugin marketplace remove spec-dev
   claude plugin marketplace add volodarsky/spec-script#vX.Y.Z
   claude plugin install specscript@spec-dev
   ```

   В OpenCode — команда `/specscript-version` или `opencode plugin update`. Плагин подключён тегом — один раз перейти
   на ветку последнего выпуска:

   ```
   opencode plugin remove github:volodarsky/spec-script#npm-vX.Y.Z      # прежняя
   opencode plugin add github:volodarsky/spec-script#npm-latest
   ```

Версия плагина на машине и версия инструментов в проекте закрепляются отдельно — держите их одинаковыми:
скиллы описывают язык той версии, с которой выпущены.

## Выпуск версии

```
tools/specscript/scripts/release.sh X.Y.Z          # проверки, сборка, коммит «Релиз vX.Y.Z», теги vX.Y.Z и npm-vX.Y.Z
tools/specscript/scripts/release.sh X.Y.Z --push   # то же и отправка main с тегами
tools/specscript/scripts/release.sh X.Y.Z --push --install   # и перевести на эту версию плагины Claude Code и OpenCode на этой машине
tools/specscript/scripts/release.sh X.Y.Z --check  # только проверки (с любой ветки): выпуск этого коммита их не повторит
```

Каждый шаг проверок печатает своё время. Пройденный шаг отмечается в `.git/specscript-release/` (вне истории) для коммита,
версии, Node.js и Go: выпуск того же коммита — после `--check` на ветке разработки (`main` переходит на неё без нового
коммита) или после упавшего выпуска — пройденные шаги пропускает; новый коммит проверяется заново целиком. Сборка
пакета, коммит и теги — всегда.

Для проверки TypeScript-клиента установите также зависимости `examples/vetclinic/web` (`npm ci`).
Скрипт ставит версию в `package.json` и `.claude-plugin/plugin.json`, гоняет тесты инструментов (с проверкой типов плагина
OpenCode) и `verify` примера, собирает пакет (`scripts/build.mjs` → `dist/`) и проверяет его (`scripts/smoke.sh`): пример
ставит собранный пакет как обычный проект, проходит `verify`, сгенерированное совпадает с тем, что даёт рабочая копия,
а плагин OpenCode из пакета находит оба скилла.

Сборка нужна потому, что Node не выполняет TypeScript из `node_modules`: в пакете исходники — уже `.js`
(убраны только типы, код тот же).

## Разработка инструментов

Для правки самих инструментов — клон и ссылка на рабочую копию, без версий:

```
git clone git@github.com:volodarsky/spec-script.git ~/dev/own/spec-script
cd ~/dev/own/spec-script/tools/specscript && npm install
claude plugin marketplace add ~/dev/own/spec-script && claude plugin install specscript@spec-dev
```

OpenCode — путь к рабочей копии в `~/.config/opencode/opencode.jsonc`:

```jsonc
{ "plugins": ["~/dev/own/spec-script/tools/specscript"] }
```

Скиллы пишутся один раз — для Claude Code (`skills/<имя>/SKILL.md`, путь к плагину — `${CLAUDE_PLUGIN_ROOT}`, имена —
`specscript:<имя>`); поправки для OpenCode — `FOR_OPENCODE` в `opencode/skills.ts`, тест (`opencode/skills.test.ts`) следит,
что каждая находит свой текст и следов Claude Code в скиллах OpenCode не осталось.

Проект ссылается на клон относительным путём: `file:../spec-script/tools/specscript` в `package.json` и
`replace specdev/specscript => ../../spec-script/tools/specscript/runtime` в `go/go.mod` (так устроен `examples/vetclinic`;
`specscript init` из рабочей копии пишет именно это). Плагин читается прямо из `tools/specscript`: правки скиллов действуют
с новой сессии или после `/reload-plugins`. Проверка: `npm test` в `tools/specscript` и `npm run verify` в `examples/vetclinic` и `tools/lab`.

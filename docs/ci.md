# Проверки в CI

Готовый шаблон для GitHub Actions — `templates/project/ci.github.yml` в пакете:

```bash
mkdir -p .github/workflows
cp node_modules/@specdev/specscript/templates/project/ci.github.yml .github/workflows/specscript.yml
```

Каталог Go не `go` — поправьте `GO_DIR` в начале файла. Для другой системы CI возьмите команды из таблицы.

| Этап | Когда | Команды | Что ловит |
|---|---|---|---|
| быстрая | каждое изменение | `check --strict`, `fmt --check`, `gen` и `render` с проверкой `git status`, `go test` в памяти, `diff --base` | сценарий не проходит, нет сценария на правило, забыли перегенерировать, изменилось поведение прежних сценариев |
| полная | ночью и вручную | `verify --ci`, `mutate --strict`, `explore`, `doctor --json` | ошибки, видные только на Postgres и Kafka; правила, которые сценарии не проверяют; вход, нарушающий гарантию |
| выпуск | тег `v*` | то же и отчёты артефактом на 90 дней | что было проверено у выпущенной версии |

Быстрый этап на примере ветклиники (621 сценарий) занимает около 20 секунд без установки зависимостей.

- **Docker.** `verify --ci` поднимает Postgres и Kafka сам. Свои — `SPEC_PG_URL` и `SPEC_KAFKA_BROKERS`; база для тестов очищается, рабочую не указывайте.
- **`mutate --strict` падает на прежних пробелах.** Перед включением запишите известные: `npx specscript mutate --record` ([mutate](../README.md#контрольные-изменения-mutate)).
- **Экраны** (`e2e --ui`), вход через OIDC и файлы требуют своих сервисов — [e2e.md](e2e.md), отдельным заданием.

## Установка без SSH-ключа

В `package-lock.json` npm записывает адрес пакета как `git+ssh://git@github.com/…`, но публичный репозиторий скачивает по HTTPS:
`npm ci` проходит без ключа и с пустым кешем. Версия закреплена хешем коммита в lock-файле.

Исполнитель без доступа к GitHub: положите архив выпуска во внутреннее хранилище и сошлитесь на него — `npm pack` в распакованном
пакете даёт `.tgz`, в `devDependencies` — `file:` или адрес архива. Go-код соберётся без `node_modules` после
[`specscript vendor-runtime`](service.md#сборка-без-node_modules-specscript-vendor-runtime); модули Go — через свой `GOPROXY`.

## Если проверка упала

- «закоммитьте результат gen и render» — локально `npm run gen && npm run render` и коммит. Повторяется — сверьте версию инструментов: `npx specscript doctor`.
- Версии Node, Go, пакета, копии общего кода и отметка генерации — тоже в `doctor`; на CI — `reports/doctor.json`.

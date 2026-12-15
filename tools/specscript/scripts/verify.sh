#!/usr/bin/env bash
# Полная проверка проекта: модель -> сценарии -> генерация -> Go -> детерминизм.
# Запускается из корня проекта: specscript verify [--strict|--ci]
#   --strict — полнота и обязательные проверки профиля; --ci — ещё и совпадение с git
set -euo pipefail
T="${SPEC_TOOLS:?запускайте через specscript verify}"
[ -f profile.yaml ] || { echo "✖ нет profile.yaml: запускайте из корня проекта"; exit 1; }

step() { printf '\n== %s\n' "$1"; }
strict=0 ci=0 partial=0
for arg in "$@"; do
  case "$arg" in
    --strict) strict=1 ;;
    --ci) strict=1; ci=1 ;;
    *) echo "✖ неизвестная опция: $arg (есть --strict и --ci)"; exit 1 ;;
  esac
done
skip() {
  if [ "$strict" = 1 ]; then echo "✖ обязательная проверка: $1"; exit 1; fi
  echo "пропущено: $1"
  partial=1
}
# каталог Go-кода проекта (profile.yaml: project.goDir, по умолчанию go)
GO="$(node --input-type=module -e "const m = await import('$T/src/rel.ts'); console.log(m.goPath())")"
# клиент TypeScript (profile.yaml: api.ts.dir), если включён
TS="$(node --input-type=module -e "const m = await import('$T/src/rel.ts'); console.log(m.loadProfile().api?.ts?.dir ?? '')")"
services="$(node --input-type=module -e "const m = await import('$T/src/rel.ts'); const p = m.loadProfile(); console.log([p.storage?.kind, p.events?.broker].join(':'))")"
# сгенерированное: каталоги и отметка генерации (zz_generation.json — файл, R11)
GEN=(out "$GO/domain" "$GO/tests" "$GO/pg" "$GO/api" "$GO/kafka" "$GO/app" "$GO/third_party/specscript" ${TS:+"$TS"} "$GO/zz_generation.json")
# только существующие: find по отсутствующему каталогу (нет go/kafka) — ошибка, и pipefail молча оборвал бы verify
hash() {
  local d=() f=()
  for x in "${GEN[@]}"; do if [ -d "$x" ]; then d+=("$x"); elif [ -f "$x" ]; then f+=("$x"); fi; done
  { find "${d[@]}" -type f \( -name 'zz_*' -o -path 'out/*' -o -path '*/third_party/specscript/*' \); printf '%s\n' ${f[@]+"${f[@]}"}; } | sort | xargs cat | shasum
}
gen() { node "$T/bin/specscript.ts" steps; }   # шаги — src/steps.ts

step "Модель (TypeSpec + проверки SpecScript) -> IR и сценарии по модели"
if [ "$strict" = 1 ]; then node "$T/src/check.ts" --strict; else node "$T/src/check.ts"; fi | grep -vE '^  ✔|^$'

step "Генерация (Markdown: сценарии и модель, Go)"
gen

step "Эволюция: модель совпадает со снимком последней миграции"
node "$T/src/evolve.ts" --check

step "Go: форматирование (gofmt), vet, статический анализ (staticcheck — если установлен)"
# руками пишется impl/ — его форматирование проверяется; сгенерированное gofmt форматирует сам
unformatted="$(gofmt -l "$GO")"
[ -z "$unformatted" ] || { echo "✖ не отформатировано — gofmt -w:"; echo "$unformatted"; exit 1; }
(cd "$GO" && go vet ./...)
if command -v staticcheck >/dev/null; then (cd "$GO" && staticcheck ./...)
else echo "  staticcheck не установлен — пропущено (go install honnef.co/go/tools/cmd/staticcheck@latest)"; fi

step "Go: тесты из сценариев"
(cd "$GO" && go test -p 1 -count=1 ./...)

if [ -n "$TS" ]; then
  step "Клиент TypeScript ($TS): строгая проверка типов"
  # Клиент может жить в отдельном npm-проекте, например web/src/api.
  tsc="$(node -e 'try { console.log(require.resolve("typescript/bin/tsc", {paths: process.argv.slice(1)})) } catch {}' "$TS" "$T")"
  if [ -z "$tsc" ]; then skip "нет typescript (npm i -D typescript)"
  else
    files=("$TS/zz_api.ts" "$TS/zz_labels.ts")
    # хуки — если в проекте есть @tanstack/react-query
    if [ -f "$TS/zz_hooks.ts" ]; then
      if node -e 'require.resolve("@tanstack/react-query", { paths: [process.argv[1]] })' "$TS" 2>/dev/null; then files+=("$TS/zz_hooks.ts")
      else skip "zz_hooks.ts — @tanstack/react-query не установлен рядом с клиентом"; fi
    fi
    node "$tsc" --noEmit --strict --target es2022 --module esnext --moduleResolution bundler --lib es2022,dom --skipLibCheck "${files[@]}"
    echo "  ${#files[@]} файл(а): типы верны"
  fi
fi

step "Сценарии через HTTP (DTO, коды ответов, представления)"
(cd "$GO" && SPEC_VIA=http go test -count=1 ./tests/)

docker_ok() { command -v docker >/dev/null && docker info >/dev/null 2>&1; }

# Состав проверок — из профиля: каталог адаптера мог остаться от прошлой генерации.
url=""
if [[ "$services" == postgres:* ]]; then
  step "Postgres (Docker): сценарии напрямую и через HTTP, миграции = схема модели, тесты impl/"
  if [ -n "${SPEC_PG_URL:-}" ] || docker_ok; then
    url="${SPEC_PG_URL:-$("$T/scripts/pg.sh")}"
    # -p 1: пакеты делят одну базу и очищают таблицы. impl/ — тесты агента с базой (гонки транзакций видны только здесь)
    (cd "$GO" && SPEC_PG_URL="$url" go test -p 1 -count=1 ./tests/ ./pg/ ./impl/... && SPEC_VIA=http SPEC_PG_URL="$url" go test -count=1 ./tests/)
  else
    skip "Postgres — нет Docker и SPEC_PG_URL"
  fi
fi

if [[ "$services" == *:kafka ]]; then
  step "Kafka (Docker, Redpanda): сквозные тесты проекта (TestXxxEndToEnd)"
  if [ -z "$url" ]; then
    skip "Kafka — нет Postgres для outbox"
  elif [ -n "${SPEC_KAFKA_BROKERS:-}" ] || docker_ok; then
    brokers="${SPEC_KAFKA_BROKERS:-$("$T/scripts/kafka.sh")}"
    # go test возвращает 0 и когда фильтр не выбрал тестов или все тесты пропущены.
    log="$(cd "$GO" && SPEC_PG_URL="$url" SPEC_KAFKA_BROKERS="$brokers" go test -p 1 -count=1 -run EndToEnd -v ./...)" || { echo "$log"; exit 1; }
    if grep -q '^--- PASS: Test[^ ]*EndToEnd' <<<"$log"; then
      grep '^--- ' <<<"$log"
    else
      skip "Kafka — не прошёл ни один TestXxxEndToEnd (тестов нет или все пропущены)"
    fi
  else
    skip "Kafka — нет Docker и SPEC_KAFKA_BROKERS"
  fi
fi

step "Детерминизм: повторная генерация без изменений"
node "$T/src/vendor-runtime.ts" --check
h1=$(hash); node "$T/src/tsp-to-ir.ts" >/dev/null; gen >/dev/null; h2=$(hash)
[ "$h1" = "$h2" ] && echo "regen-diff = ∅" || { echo "✖ повторная генерация дала другой результат"; exit 1; }

if [ "$ci" = 1 ]; then
  step "CI: сгенерированное в git совпадает с моделью"
  changes="$(git status --porcelain --untracked-files=all -- "${GEN[@]}")"
  [ -z "$changes" ] || { echo "$changes"; echo "✖ сгенерированные файлы устарели: запустите specscript verify и закоммитьте"; exit 1; }
fi

if [ "$partial" = 1 ]; then printf '\n⚠ verify пройден частично: есть пропущенные проверки\n'
else printf '\n✔ verify пройден\n'; fi

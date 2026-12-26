#!/usr/bin/env bash
# Полная проверка проекта: модель -> сценарии -> генерация -> Go -> детерминизм.
# Запускается из корня проекта: specscript verify [--strict|--ci]
#   --strict — полнота и обязательные проверки профиля; --ci — ещё и совпадение с git
set -euo pipefail
T="${SPEC_TOOLS:?запускайте через specscript verify}"
[ -f profile.yaml ] || { echo "✖ нет profile.yaml: запускайте из корня проекта"; exit 1; }

node "$T/src/installed.ts"   # выпуск из package.json — тот же, что запущен (#10)

step() { printf '\n== %s\n' "$1"; }
strict=0 ci=0 partial=0
for arg in "$@"; do
  case "$arg" in
    --strict) strict=1 ;;
    --ci) strict=1; ci=1 ;;
    *) echo "✖ неизвестная опция: $arg (есть --strict и --ci)"; exit 1 ;;
  esac
done
# что не проверено или проверено частично — одним списком в итоге (сюда же пишет quality.ts)
GAPS="$(mktemp)" BEFORE="$(mktemp)" AFTER="$(mktemp)"
trap 'rm -f "$GAPS" "$BEFORE" "$AFTER"' EXIT
skip() {
  if [ "$strict" = 1 ]; then echo "✖ обязательная проверка: $1"; exit 1; fi
  echo "пропущено: $1"
  echo "$1" >> "$GAPS"
  partial=1
}
# каталог Go-кода проекта (profile.yaml: project.goDir, по умолчанию go)
GO="$(node --input-type=module -e "const m = await import('$T/src/rel.ts'); console.log(m.goPath())")"
# клиент TypeScript (profile.yaml: api.ts.dir), если включён
TS="$(node --input-type=module -e "const m = await import('$T/src/rel.ts'); console.log(m.loadProfile().api?.ts?.dir ?? '')")"
services="$(node --input-type=module -e "const m = await import('$T/src/rel.ts'); const p = m.loadProfile(); console.log([p.storage?.kind, p.events?.broker].join(':'))")"
# сгенерированное: каталоги и отметка генерации (zz_generation.json — файл, R11)
GEN=(out "$GO/domain" "$GO/tests" "$GO/pg" "$GO/api" "$GO/kafka" "$GO/app" "$GO/third_party/specscript" ${TS:+"$TS"} "$GO/zz_generation.json")
# отпечатки того, что пишет генератор (src/generated.ts): посторонние файлы в out/ не сверяются
hash() { node "$T/src/generated.ts" "${GEN[@]}"; }
gen() { node "$T/bin/specscript.ts" steps; }   # шаги — src/steps.ts

step "Модель (TypeSpec + проверки SpecScript) -> IR и сценарии по модели"
if [ "$strict" = 1 ]; then node "$T/src/check.ts" --strict; else node "$T/src/check.ts"; fi | grep -vE '^  ✔|^$'

if [ -f spec/properties.yaml ]; then
  step "Согласованные свойства (spec/properties.yaml): поиск нарушений по модели"
  # предел времени (секунды; 0 — без предела): что не успели — в списке непроверенного, а со --strict — ошибка
  SPEC_VERIFY_GAPS="$GAPS" node "$T/src/explore.ts" out/model.ir.json --properties --time-limit "${SPEC_PROPERTIES_SECONDS:-600}"
  if [ "$strict" = 1 ] && grep -q '^согласованные свойства: ' "$GAPS"; then
    echo "✖ обязательная проверка не завершена: сузьте поиск (commands в spec/properties.yaml) или дайте больше времени (SPEC_PROPERTIES_SECONDS)"; exit 1
  fi
fi

step "Генерация (Markdown: сценарии и модель, Go)"
gen

step "Эволюция: модель совпадает со снимком последней миграции"
node "$T/src/evolve.ts" --check

step "Качество Go и клиента TypeScript"
# Полный набор нужен для выпуска. Для проектов сохраняем обязательность gofmt, vet и (с --strict) tsc.
mode=normal
if [ "$strict" = 1 ]; then mode=strict; fi
export SPEC_VERIFY_GAPS="$GAPS"
if [ "${SPEC_QUALITY_STRICT:-}" = 1 ]; then
  node "$T/src/quality.ts" --strict
else
  SPEC_VERIFY_QUALITY="$mode" node "$T/src/quality.ts" || {
    status=$?
    if [ "$status" = 2 ]; then partial=1; else exit "$status"; fi
  }
fi

step "Go: тесты из сценариев"
(cd "$GO" && go test -p 1 -count=1 ./...)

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
hash > "$BEFORE"; node "$T/src/tsp-to-ir.ts" >/dev/null; gen >/dev/null; hash > "$AFTER"
node "$T/src/generated.ts" --diff "$BEFORE" "$AFTER"

if [ "$ci" = 1 ]; then
  step "CI: сгенерированное в git совпадает с моделью"
  changes="$(node "$T/src/generated.ts" --git "${GEN[@]}")"   # посторонние файлы не в счёт
  [ -z "$changes" ] || { echo "$changes"; echo "✖ сгенерированные файлы устарели: запустите specscript verify и закоммитьте"; exit 1; }
fi

if [ -s "$GAPS" ]; then
  printf '\nНе проверено или проверено частично:\n'
  sed 's/^/  - /' "$GAPS"
  if [ "${SPEC_QUALITY_STRICT:-}" != 1 ]; then echo '  Требовать все инструменты качества: SPEC_QUALITY_STRICT=1'; fi
fi
if [ "$partial" = 1 ]; then printf '\n⚠ verify пройден частично: есть пропущенные проверки\n'
elif [ -s "$GAPS" ]; then printf '\n✔ verify пройден: обязательные проверки (необязательные инструменты — в списке выше)\n'
else printf '\n✔ verify пройден\n'; fi

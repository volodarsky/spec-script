#!/usr/bin/env bash
# Сценарии через сервер (specscript e2e) на ветклинике и lab: строгий набор и, по желанию, проверка устойчивости.
#   scripts/e2e.sh [--ui | --full] [--repeat N] [каталог отчётов]
#     ветклиника — с Kafka и отдельно через Keycloak, lab — с Kafka (отправка и приём); прогоны параллельны, у каждого своя база;
#     --ui        — ещё и экраны ветклиники в Chrome (собирает web/, нужен npm ci в web/)
#     --full      — всё, что умеет e2e: ещё экраны, экраны со входом через Keycloak, отказы (--refusals) и одновременные
#                   запросы (--races) и ход исполнения (--trace) обоих проектов. Этот набор гоняет CI (.github/workflows/e2e.yml)
#     --repeat N  — затем N раз один и тот же короткий набор в двух потоках: сбои, остатки баз и процессов
# Отчёты и матрица ветклиники (vet/e2e.html) остаются в каталоге; без него — во временном. Нужны Docker, Go и Node.
set -uo pipefail
T="$(cd "$(dirname "$0")/.." && pwd)"; R="$(cd "$T/../.." && pwd)"
UI=""; FULL=""; REPEAT=0; OUT=""
while [ $# -gt 0 ]; do case "$1" in
  --ui) UI=1 ;;
  --full) UI=1; FULL=1 ;;
  --repeat) REPEAT="${2:-}"; [[ "$REPEAT" =~ ^[1-9][0-9]*$ ]] || { echo "✖ --repeat — число запусков"; exit 1; }; shift ;;
  -*) echo "✖ неизвестный аргумент $1 (есть --ui, --full, --repeat N, каталог)"; exit 1 ;;
  *) OUT="$1" ;;
esac; shift; done
[ -n "$OUT" ] || OUT="$(mktemp -d)"
mkdir -p "$OUT" && OUT="$(cd "$OUT" && pwd)" || exit 1
SPEC_PG_URL="${SPEC_PG_URL:-$("$T/scripts/pg.sh")}" && SPEC_KEYCLOAK_URL="${SPEC_KEYCLOAK_URL:-$("$T/scripts/keycloak.sh")}" \
  && SPEC_KAFKA_BROKERS="${SPEC_KAFKA_BROKERS:-$("$T/scripts/kafka.sh")}" || exit 1
export SPEC_PG_URL SPEC_KEYCLOAK_URL SPEC_KAFKA_BROKERS

# run <проект> <отчёт> <аргументы…>
run() {
  local project="$1" name="$2" s=$SECONDS code=0; shift 2
  mkdir -p "$OUT/$name"
  (cd "$R/$project" && node "$T/bin/specscript.ts" e2e --strict --report-dir "$OUT/$name" "$@") >"$OUT/$name/log.txt" 2>&1 || code=$?
  if [ "$code" = 0 ]; then echo "✔ $name: $(grep '^Сценариев:' "$OUT/$name/log.txt") ($((SECONDS - s)) с)"
  else echo "✖ $name: код $code, журнал $OUT/$name/log.txt"; grep '^✖' "$OUT/$name/log.txt" | head -5; fi
  return "$code"
}
# базы прогонов, процесса которых уже нет: имя базы — номер процесса
orphans() { docker exec spec-pg psql -U spec -d spec -tAc "SELECT datname FROM pg_database WHERE datname LIKE 'spec_e2e_%'" 2>/dev/null \
  | while IFS=_ read -r x y pid rest; do kill -0 "$pid" 2>/dev/null || echo "${x}_${y}_${pid}_$rest"; done; }
# темы таких прогонов: e2e.<база прогона>.… (видны, если брокер — контейнер scripts/kafka.sh)
topics() { docker exec spec-kafka ls /var/lib/redpanda/data/kafka 2>/dev/null | sed -n 's/^\(e2e\.spec_e2e_[0-9]*\)_.*/\1/p' | sort -u \
  | while read -r x; do kill -0 "${x##*_}" 2>/dev/null || echo "$x"; done; }
before="$(orphans)"; topicsBefore="$(topics)"
[ -z "$before" ] || echo "⚠ базы прошлых прогонов, здесь не учитываются:" $before
failed=0; pids=()
# SPEC_SERIAL=1 — прогоны по очереди: дольше, но машина свободна
started() { if [ -n "${SPEC_SERIAL:-}" ]; then wait $! || failed=1; else pids+=($!); fi; }
run examples/vetclinic vet/kafka --events & started
run examples/vetclinic vet/keycloak --auth oidc & started
run tools/lab lab --events & started
settle() { local p; for p in ${pids[@]+"${pids[@]}"}; do wait "$p" || failed=1; done; pids=(); }
settle
if [ -n "$FULL" ]; then
  run examples/vetclinic vet/refusals --refusals & started
  run examples/vetclinic vet/races --races & started
  settle
  run tools/lab lab-refusals --refusals & started
  run tools/lab lab-races --races & started
  settle
  # наблюдаемая сборка — отдельно: остальные прогоны проверяют код как есть
  run examples/vetclinic vet/trace --http --trace & started
  run tools/lab lab-trace --http --trace & started
  settle
fi
merge=(--merge "$OUT/vet/kafka" --merge "$OUT/vet/keycloak")   # отчёта нет — матрица это покажет
if [ -n "$UI" ]; then
  if (cd "$R/examples/vetclinic/web" && npm run build) >"$OUT/web.txt" 2>&1; then
    run examples/vetclinic vet/ui --ui web/e2e/scenarios.ts || failed=1
    # экраны за прокси с префиксом API: одной команды достаточно
    run examples/vetclinic vet/ui-prefix --ui web/e2e/prefixed.ts --scenario inv/pay-part --scenario inv/pay-zero || failed=1
    [ -z "$FULL" ] || run examples/vetclinic vet/ui-keycloak --ui web/e2e/scenarios.ts --auth oidc || failed=1
  else echo "✖ экраны не собраны, журнал $OUT/web.txt"; failed=1; fi
  merge+=(--merge "$OUT/vet/ui")
fi
[ -z "$FULL" ] || merge+=(--merge "$OUT/vet/ui-keycloak" --merge "$OUT/vet/refusals" --merge "$OUT/vet/races")
# матрица — и после сбоя: по ней видно, что именно не прошло. Код прогонов при этом не теряется
(cd "$R/examples/vetclinic" && node "$T/bin/specscript.ts" e2e "${merge[@]}" --strict --report-dir "$OUT/vet") || failed=1

if [ "$REPEAT" -gt 0 ]; then
  # первый сбой остаётся в своём каталоге, даже если следующие запуски прошли
  thread() { local n bad=0; for ((n = $1; n <= REPEAT; n += 2)); do
    run examples/vetclinic "repeat/$n" --events --scenario inv/pay-part --scenario inv/pay-zero --scenario inv/pay-flow --scenario appt/remind || bad=1; done; return "$bad"; }
  thread 1 & a=$!; thread 2 & b=$!
  wait "$a" || failed=1; wait "$b" || failed=1
  left="$(orphans | grep -vxF -- "${before:--}" || true)"
  if [ -n "$left" ]; then echo "✖ остались базы: $left"; failed=1; else echo "✔ баз завершённых прогонов нет"; fi
fi
# у тестового брокера предел — 128 разделов: оставленные темы однажды не дадут создать новые
left="$(topics | grep -vxF -- "${topicsBefore:--}" || true)"
[ -z "$left" ] || { echo "✖ остались темы Kafka прогонов: $left"; failed=1; }
echo "Отчёты: $OUT"
exit "$failed"

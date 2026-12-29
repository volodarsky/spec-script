#!/usr/bin/env bash
# Релиз инструментов SpecScript: одна версия у плагина Claude Code, генераторов и общего Go-кода.
#   tools/specscript/scripts/release.sh <X.Y.Z> [--push] [--install]
#   tools/specscript/scripts/release.sh <X.Y.Z> --check   — только проверки шага 3, без коммита и тегов (с любой ветки)
# Что делает:
#   1. проверяет: ветка main, рабочая копия чистая, тегов этой версии ещё нет;
#   2. ставит версию в package.json и .claude-plugin/plugin.json (без новой версии Claude Code не обновит плагин);
#   3. тесты инструментов, verify примера и проверочного проекта (tools/lab), сценарии через сервер (e2e.sh), parity, контрольные изменения (mutate --strict),
#      поиск контрпримеров (explore: находки — только принятые, детерминизм),
#      сборка пакета (build.mjs) и его проверка (smoke.sh);
#   4. коммит «Релиз vX.Y.Z» и два тега:
#        vX.Y.Z      — репозиторий: по нему подключается каталог плагинов (claude plugin marketplace add …#vX.Y.Z);
#        npm-vX.Y.Z  — собранный пакет (дерево dist/): его ставит проект (package.json: github:…#npm-vX.Y.Z);
#   5. --push — отправляет main и оба тега; без него — печатает команду;
#   6. --install (вместе с --push) — переводит на эту версию плагины на этой машине: Claude Code (каталог spec-dev по тегу)
#      и OpenCode (пакет по тегу; прежняя версия из конфига убирается).
# Выпущенные теги не переставляют: исправление — новая версия.
# Пройденный шаг проверок отмечается в .git/specscript-release/ (вне истории): ключ — коммит, версия, node и go. Повтор
# на том же коммите (после --check или упавшего выпуска) пройденные шаги не повторяет; любой новый коммит — всё заново.
# Время каждого шага — в выводе. SPEC_SERIAL=1 — внутри шагов ничего не идёт одновременно: дольше, но машина свободна
# (Go ограничивают GOMAXPROCS и GOFLAGS=-p=1).
set -euo pipefail
V="${1:-}"; PUSH=""; INSTALL=""; CHECK=""
[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "release.sh <X.Y.Z> [--push] [--install] | --check  — версия, например 0.2.0"; exit 1; }
for a in "${@:2}"; do case "$a" in --push) PUSH=1;; --install) INSTALL=1;; --check) CHECK=1;; *) echo "✖ неизвестный аргумент $a (есть --push, --install, --check)"; exit 1;; esac; done
[ -z "$INSTALL" ] || [ -n "$PUSH" ] || { echo "✖ --install — только вместе с --push: плагины ставятся с GitHub по тегу"; exit 1; }
[ -z "$CHECK" ] || [ -z "$PUSH" ] || { echo "✖ --check — только проверки: без --push и --install"; exit 1; }
T="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(node -p 'require(process.argv[1]).repository' "$T/package.json")"
[[ "$REPO" =~ ^github:[a-zA-Z0-9._-]+/[a-zA-Z0-9._-]+$ ]] || { echo "✖ package.json: нужен repository вида github:владелец/репозиторий"; exit 1; }
REPO="${REPO#github:}"
R="$(git -C "$T" rev-parse --show-toplevel)"
cd "$R"

if [ -n "$PUSH" ]; then
  remote="$(git remote get-url --push --all origin)"
  case "${remote%.git}" in
    "git@github.com:$REPO"|"https://github.com/$REPO"|"ssh://git@github.com/$REPO") ;;
    *) echo "✖ адрес отправки origin не совпадает с github:$REPO"; exit 1 ;;
  esac
fi

[ -n "$CHECK" ] || [ "$(git branch --show-current)" = "main" ] || { echo "✖ релиз — с ветки main (проверки — с любой: --check)"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "✖ рабочая копия не чистая: закоммитьте или уберите изменения"; git status --short; exit 1; }
git var GIT_AUTHOR_IDENT >/dev/null 2>&1 && git var GIT_COMMITTER_IDENT >/dev/null 2>&1 \
  || { echo "✖ git не знает автора коммита выпуска: задайте user.name и user.email или GIT_AUTHOR_NAME/EMAIL и GIT_COMMITTER_NAME/EMAIL"; exit 1; }
grep -qE "^## ${V}( |$)" "$T/CHANGELOG.md" || { echo "✖ в tools/specscript/CHANGELOG.md нет раздела «## $V» — что нового и что поправить при обновлении (⚠)"; exit 1; }
for tag in "v$V" "npm-v$V"; do
  git rev-parse -q --verify "refs/tags/$tag" >/dev/null && { echo "✖ тег $tag уже есть: выпущенную версию не меняют — возьмите следующую"; exit 1; }
done

echo "== Версия $V"
# Сбой до коммита выпуска возвращает файлы версии: повторный запуск начнётся с чистой копии.
VERSION_FILES=("$T/package.json" "$T/package-lock.json" "$T/.claude-plugin/plugin.json")
restore_version() { [ -z "${VERSION_FILES+x}" ] || { git -C "$R" restore -q --source=HEAD --staged --worktree -- "${VERSION_FILES[@]}" && echo "Файлы версии возвращены к $(git -C "$R" rev-parse --short HEAD)"; }; }
trap restore_version EXIT
(cd "$T" && npm version "$V" --no-git-tag-version --allow-same-version >/dev/null)
perl -pi -e 's/("version":\s*")[^"]*(")/${1}'"$V"'${2}/' "$T/.claude-plugin/plugin.json"
grep -q "\"version\": \"$V\"" "$T/.claude-plugin/plugin.json" && grep -q "\"version\": \"$V\"" "$T/package.json" \
  || { echo "✖ версия не записалась в package.json / plugin.json"; exit 1; }

log="$(mktemp)"   # вывод шага показывается, только если шаг упал
started=$SECONDS
STAMP_DIR="$(cd "$(git rev-parse --git-common-dir)" && pwd)/specscript-release"
STAMP="$STAMP_DIR/$(git rev-parse HEAD)-$V-$(node -v)-$(go version 2>/dev/null | awk '{print $3}')"
# step <имя> <заголовок>: тело — функция step_<имя>; пройден на этом коммите — пропуск; иначе — время и отметка
step() {
  local name="$1" title="$2" s=$SECONDS
  if [ -f "$STAMP" ] && grep -qx "$name" "$STAMP"; then echo "== $title — пройден на этом коммите, пропуск"; return; fi
  echo "== $title"
  "step_$name"
  mkdir -p "$STAMP_DIR"; echo "$name" >>"$STAMP"
  echo "   ($(( SECONDS - s )) с)"
}

# общий Go-код и e2e — на настоящих Postgres (сессии, Relay), Keycloak (вход: токен, introspection, вход через сервис) и Kafka
step_tests() {
  docker info >/dev/null 2>&1 || { echo "✖ релиз — с Docker: тесты на Postgres, Keycloak и Kafka"; exit 1; }
  local pgurl kcurl brokers secure
  pgurl="$("$T/scripts/pg.sh")" kcurl="$("$T/scripts/keycloak.sh")" brokers="$("$T/scripts/kafka.sh")" secure="$("$T/scripts/kafka.sh" secure)" s3="$("$T/scripts/minio.sh")"
  (cd "$T" && SPEC_PG_URL="$pgurl" SPEC_KEYCLOAK_URL="$kcurl" SPEC_KAFKA_BROKERS="$brokers" SPEC_KAFKA_SECURE="$secure" SPEC_S3="$s3" npm test >"$log" 2>&1) || { tail -40 "$log"; echo "✖ npm test"; exit 1; }
}
step_verify_example() {
  (cd "$R/examples/vetclinic" && SPEC_QUALITY_STRICT=1 npm run verify -- --ci >"$log" 2>&1) || { tail -40 "$log"; echo "✖ examples/vetclinic: npm run verify -- --ci"; exit 1; }
}
# проверочный проект: все конструкции языка — ключи, время, json, членство, часть, участник, заготовки — на Postgres
step_verify_lab() {
  local s3; s3="$("$T/scripts/minio.sh")"   # запуск сервиса с хранилищами (resources)
  (cd "$R/tools/lab" && SPEC_S3="$s3" SPEC_QUALITY_STRICT=1 npm run verify -- --ci >"$log" 2>&1) || { tail -40 "$log"; echo "✖ tools/lab: npm run verify -- --ci"; exit 1; }
}
# Сценарии через настоящий сервер: ветклиника с Kafka и через Keycloak, lab с Kafka — строго, около минуты
step_e2e() {
  "$T/scripts/e2e.sh" >"$log" 2>&1 || { tail -40 "$log"; echo "✖ e2e"; exit 1; }
  grep '^✔' "$log"
}
# Пропуски и расхождения сверяет scripts/parity-check.mjs — тот же список, что у compat.sh.
step_parity() {
  local project status
  for project in examples/vetclinic tools/lab; do
    status=0; (cd "$R/$project" && node "$T/bin/specscript.ts" parity --include-reads --postgres --cases 12 --seed 27 --json >"$log") || status=$?
    node "$T/scripts/parity-check.mjs" "$log" "$project" "$status" || { echo "✖ $project: parity"; exit 1; }
    # ход исполнения — отдельно: наблюдаемая копия Go, а выше — код как есть
    (cd "$R/$project" && node "$T/bin/specscript.ts" parity --trace --postgres >"$log" 2>&1) || { tail -20 "$log"; echo "✖ $project: parity --trace"; exit 1; }
    grep '^Ход исполнения' "$log"
  done
  # все исполнители на одних сценариях; пропуск обязательного — ошибка
  (cd "$R/tools/lab" && node "$T/bin/specscript.ts" parity --all --strict >"$log" 2>&1) || { tail -20 "$log"; echo "✖ tools/lab: parity --all"; exit 1; }
  sed -n '1,5p' "$log"
}
# Контрольные изменения: все мутации модели и детерминированная выборка мутаций Go (8, seed 27 — GO_LIMIT, GO_SEED
# в mutate-check.mjs: он же проверяет полноту набора и сводку по массиву мутаций). Падает только на новой
# выжившей — её нет в mutations.yaml (equivalent — с причиной, known — принятые пробелы). Отчёты — в каталоге из вывода.
step_mutate() {
  local mut project mode args rep status
  mut="$(mktemp -d)"
  for project in examples/vetclinic tools/lab; do
    for mode in model go; do
      args=(--strict --json); [ "$mode" = go ] && args+=(--go --limit 8 --seed 27)
      [ "$mode" = go ] || [ -z "${SPEC_SERIAL:-}" ] || args+=(--jobs 2)
      rep="$mut/$(basename "$project")-$mode.json"; status=0
      (cd "$R/$project" && node "$T/bin/specscript.ts" mutate "${args[@]}" >"$rep") || status=$?
      node "$T/scripts/mutate-check.mjs" "$rep" "$project" "$status" "$mode" || { echo "✖ $project: mutate ($mode) — отчёт $rep"; exit 1; }
    done
  done
  rm -rf "$mut"
}
# Поиск контрпримеров (D8 плана 1.14): explore в симуляторе с фиксированным seed — находки только принятые человеком
# (ACCEPTED в explore-check.mjs), два запуска — один JSON. Проекты — параллельно (Postgres не нужен); в проекте —
# по очереди: запуск пишет out/model.ir.json.
step_explore() {
  local exp project pids=() failed=0
  exp="$(mktemp -d)"
  for project in examples/vetclinic tools/lab; do
    (
      a="$exp/$(basename "$project")-1.json"; b="$exp/$(basename "$project")-2.json"; status=0
      (cd "$R/$project" && node "$T/bin/specscript.ts" explore --seed 7 --json >"$a") || status=$?
      (cd "$R/$project" && node "$T/bin/specscript.ts" explore --seed 7 --json >"$b") || true
      node "$T/scripts/explore-check.mjs" "$a" "$b" "$project" "$status" || { echo "✖ $project: explore — отчёты $exp"; exit 1; }
    ) &
    if [ -n "${SPEC_SERIAL:-}" ]; then wait $! || failed=1; else pids+=($!); fi
  done
  for p in ${pids[@]+"${pids[@]}"}; do wait "$p" || failed=1; done
  [ "$failed" = 0 ] || exit 1
  rm -rf "$exp"
}
step_compat() {
  (cd "$T" && scripts/smoke.sh | tail -2)
  if [[ "$V" == 1.* ]]; then bash "$T/scripts/compat.sh"; fi
}

# В node_modules/.bin нет линтеров Go после npm ci, даже при повторе на том же коммите.
(cd "$T" && npm run quality:tools)
# Пороги на сгенерированный Go (согласованы 23 декабря 2026 года): генератор не должен писать сложнее, чем сейчас.
(cd "$T" && npm run --silent quality:limits)
step tests "Тесты инструментов"
step verify_example "verify примера (рабочая копия)"
step verify_lab "verify проверочного проекта (tools/lab)"
step e2e "Сценарии через сервер: Kafka, Keycloak (e2e)"
step parity "Сравнение симулятора с Go в памяти и на Postgres"
step mutate "Контрольные изменения (mutate): новых выживших нет"
step explore "Поиск контрпримеров (explore): только принятые находки, детерминизм"
[ -z "$(git status --porcelain -- examples tools/lab)" ] || { echo "✖ verify изменил сгенерированное в examples/ или tools/lab — закоммитьте это до релиза"; exit 1; }
echo "== Сборка пакета"
(cd "$T" && node scripts/build.mjs)
step compat "Проверка пакета (smoke) и обновление с прежних выпусков (compat)"
echo "Проверки — $(( SECONDS - started )) с"
if [ -n "$CHECK" ]; then
  echo "✔ проверки выпуска $V пройдены на $(git rev-parse --short HEAD): выпуск этого коммита их не повторит"
  exit 0   # файлы версии вернёт restore_version
fi

git add "${VERSION_FILES[@]}"
git diff --cached --quiet || git commit -q -m "Релиз v$V${RELEASE_NOTE:+

$RELEASE_NOTE}"
unset VERSION_FILES   # версия в коммите выпуска — возвращать нечего
git tag -a "v$V" -m "SpecScript $V"

# тег пакета: коммит без истории, дерево — содержимое dist/ (npm ставит пакет из корня репозитория по тегу)
idx="$(mktemp -u)"
tree="$(cd "$T/dist" && GIT_DIR="$R/.git" GIT_WORK_TREE="$T/dist" GIT_INDEX_FILE="$idx" git add -A -f . \
  && GIT_DIR="$R/.git" GIT_INDEX_FILE="$idx" git write-tree)"
rm -f "$idx"
commit="$(git commit-tree "$tree" -m "@specdev/specscript $V — сборка из v$V ($(git rev-parse --short HEAD))")"
git tag "npm-v$V" "$commit"
# за этой веткой следит OpenCode («update available») и по ней плагин узнаёт о новой версии; истории у неё нет
git branch -q -f npm-latest "$commit"

echo
echo "✔ Релиз $V: коммит $(git rev-parse --short HEAD), теги v$V и npm-v$V, ветка npm-latest"
if [ -n "$PUSH" ]; then git push --atomic origin main "v$V" "npm-v$V" +npm-latest
else echo "Отправить: git push --atomic origin main v$V npm-v$V +npm-latest"; fi

if [ -n "$INSTALL" ]; then
  echo "== Плагины на этой машине -> $V"
  if command -v claude >/dev/null; then
    claude plugin marketplace remove spec-dev >/dev/null 2>&1 || true
    claude plugin marketplace add "$REPO#v$V" >/dev/null && claude plugin install specscript@spec-dev >/dev/null \
      && echo "Claude Code: specscript@spec-dev $V (новая сессия или /reload-plugins)" || echo "✖ Claude Code: плагин не установлен"
  else echo "Claude Code: команды claude нет — пропущено"; fi
  if command -v opencode >/dev/null; then
    cfg="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/opencode.jsonc"
    old="$(grep -o "github:$REPO#npm-v[0-9.]*" "$cfg" 2>/dev/null | sort -u || true)"
    if grep -q "github:$REPO#npm-latest" "$cfg" 2>/dev/null; then do=update; else do=add; fi
    (cd /tmp && opencode plugin $do "github:$REPO#npm-latest" >/dev/null) && echo "OpenCode: github:$REPO#npm-latest — $V" || echo "✖ OpenCode: плагин не установлен"
    for o in $old; do (cd /tmp && opencode plugin remove "$o" >/dev/null) && echo "OpenCode: убрана прежняя $o"; done
  else echo "OpenCode: команды opencode нет — пропущено"; fi
fi

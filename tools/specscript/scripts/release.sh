#!/usr/bin/env bash
# Релиз инструментов SpecScript: одна версия у плагина Claude Code, генераторов и общего Go-кода.
#   tools/specscript/scripts/release.sh <X.Y.Z> [--push] [--install]
# Что делает:
#   1. проверяет: ветка main, рабочая копия чистая, тегов этой версии ещё нет;
#   2. ставит версию в package.json и .claude-plugin/plugin.json (без новой версии Claude Code не обновит плагин);
#   3. тесты инструментов, verify примера и проверочного проекта (tools/lab), parity, контрольные изменения (mutate --strict),
#      поиск контрпримеров (explore: находки — только принятые, детерминизм),
#      сборка пакета (build.mjs) и его проверка (smoke.sh);
#   4. коммит «Релиз vX.Y.Z» и два тега:
#        vX.Y.Z      — репозиторий: по нему подключается каталог плагинов (claude plugin marketplace add …#vX.Y.Z);
#        npm-vX.Y.Z  — собранный пакет (дерево dist/): его ставит проект (package.json: github:…#npm-vX.Y.Z);
#   5. --push — отправляет main и оба тега; без него — печатает команду;
#   6. --install (вместе с --push) — переводит на эту версию плагины на этой машине: Claude Code (каталог spec-dev по тегу)
#      и OpenCode (пакет по тегу; прежняя версия из конфига убирается).
# Выпущенные теги не переставляют: исправление — новая версия.
set -euo pipefail
V="${1:-}"; PUSH=""; INSTALL=""
[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "release.sh <X.Y.Z> [--push] [--install]  — версия, например 0.2.0"; exit 1; }
for a in "${@:2}"; do case "$a" in --push) PUSH=1;; --install) INSTALL=1;; *) echo "✖ неизвестный аргумент $a (есть --push, --install)"; exit 1;; esac; done
[ -z "$INSTALL" ] || [ -n "$PUSH" ] || { echo "✖ --install — только вместе с --push: плагины ставятся с GitHub по тегу"; exit 1; }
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

[ "$(git branch --show-current)" = "main" ] || { echo "✖ релиз — с ветки main"; exit 1; }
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
echo "== Тесты инструментов"
# общий Go-код — и на настоящих Postgres (сессии, Relay) и Keycloak (вход: токен, introspection, вход через сервис)
docker info >/dev/null 2>&1 || { echo "✖ релиз — с Docker: тесты runtime на Postgres и Keycloak"; exit 1; }
pgurl="$("$T/scripts/pg.sh")" kcurl="$("$T/scripts/keycloak.sh")"
(cd "$T" && SPEC_PG_URL="$pgurl" SPEC_KEYCLOAK_URL="$kcurl" npm test >"$log" 2>&1) || { tail -40 "$log"; echo "✖ npm test"; exit 1; }
echo "== verify примера (рабочая копия)"
(cd "$R/examples/vetclinic" && npm run verify -- --ci >"$log" 2>&1) || { tail -40 "$log"; echo "✖ examples/vetclinic: npm run verify -- --ci"; exit 1; }
# проверочный проект: все конструкции языка — ключи, время, json, членство, часть, участник, заготовки — на Postgres
echo "== verify проверочного проекта (tools/lab)"
(cd "$R/tools/lab" && npm run verify -- --ci >"$log" 2>&1) || { tail -40 "$log"; echo "✖ tools/lab: npm run verify -- --ci"; exit 1; }
echo "== Сравнение симулятора с Go в памяти и на Postgres"
# Пропуски и расхождения сверяет scripts/parity-check.mjs — тот же список, что у compat.sh.
for project in examples/vetclinic tools/lab; do
  status=0; (cd "$R/$project" && node "$T/bin/specscript.ts" parity --include-reads --postgres --cases 12 --seed 27 --json >"$log") || status=$?
  node "$T/scripts/parity-check.mjs" "$log" "$project" "$status" || { echo "✖ $project: parity"; exit 1; }
done
rm -f "$log"
# Контрольные изменения: все мутации модели и детерминированная выборка мутаций Go (8, seed 27 — GO_LIMIT, GO_SEED
# в mutate-check.mjs: он же проверяет полноту набора и сводку по массиву мутаций). Падает только на новой
# выжившей — её нет в mutations.yaml (equivalent — с причиной, known — принятые пробелы). Отчёты — в каталоге из вывода.
echo "== Контрольные изменения (mutate): новых выживших нет"
mut="$(mktemp -d)"
for project in examples/vetclinic tools/lab; do
  for mode in model go; do
    args=(--strict --json); [ "$mode" = go ] && args+=(--go --limit 8 --seed 27)
    rep="$mut/$(basename "$project")-$mode.json"; status=0
    (cd "$R/$project" && node "$T/bin/specscript.ts" mutate "${args[@]}" >"$rep") || status=$?
    node "$T/scripts/mutate-check.mjs" "$rep" "$project" "$status" "$mode" || { echo "✖ $project: mutate ($mode) — отчёт $rep"; exit 1; }
  done
done
rm -rf "$mut"
# Поиск контрпримеров (D8 плана 1.14): explore в симуляторе с фиксированным seed — находки только принятые человеком
# (ACCEPTED в explore-check.mjs), два запуска — один JSON.
echo "== Поиск контрпримеров (explore): только принятые находки, детерминизм"
exp="$(mktemp -d)"
for project in examples/vetclinic tools/lab; do
  a="$exp/$(basename "$project")-1.json"; b="$exp/$(basename "$project")-2.json"; status=0
  (cd "$R/$project" && node "$T/bin/specscript.ts" explore --seed 7 --json >"$a") || status=$?
  (cd "$R/$project" && node "$T/bin/specscript.ts" explore --seed 7 --json >"$b") || true
  node "$T/scripts/explore-check.mjs" "$a" "$b" "$project" "$status" || { echo "✖ $project: explore — отчёты $exp"; exit 1; }
done
rm -rf "$exp"
[ -z "$(git status --porcelain -- examples tools/lab)" ] || { echo "✖ verify изменил сгенерированное в examples/ или tools/lab — закоммитьте это до релиза"; exit 1; }
echo "== Сборка и проверка пакета"
(cd "$T" && node scripts/build.mjs && scripts/smoke.sh | tail -2)
if [[ "$V" == 1.* ]]; then
  bash "$T/scripts/compat.sh"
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

echo
echo "✔ Релиз $V: коммит $(git rev-parse --short HEAD), теги v$V и npm-v$V"
if [ -n "$PUSH" ]; then git push --atomic origin main "v$V" "npm-v$V"
else echo "Отправить: git push --atomic origin main v$V npm-v$V"; fi

if [ -n "$INSTALL" ]; then
  echo "== Плагины на этой машине -> $V"
  if command -v claude >/dev/null; then
    claude plugin marketplace remove spec-dev >/dev/null 2>&1 || true
    claude plugin marketplace add "$REPO#v$V" >/dev/null && claude plugin install specscript@spec-dev >/dev/null \
      && echo "Claude Code: specscript@spec-dev $V (новая сессия или /reload-plugins)" || echo "✖ Claude Code: плагин не установлен"
  else echo "Claude Code: команды claude нет — пропущено"; fi
  if command -v opencode >/dev/null; then
    cfg="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/opencode.jsonc"
    old="$(grep -o "github:$REPO#npm-v[0-9.]*" "$cfg" 2>/dev/null | grep -v "#npm-v$V\$" | sort -u || true)"
    (cd /tmp && opencode plugin add "github:$REPO#npm-v$V" >/dev/null) && echo "OpenCode: github:$REPO#npm-v$V" || echo "✖ OpenCode: плагин не установлен"
    for o in $old; do (cd /tmp && opencode plugin remove "$o" >/dev/null) && echo "OpenCode: убрана прежняя $o"; done
  else echo "OpenCode: команды opencode нет — пропущено"; fi
fi

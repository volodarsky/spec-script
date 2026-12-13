#!/usr/bin/env bash
# Приёмка 1.x: обновление проектов с прежних выпусков на кандидата из dist/.
# Базы — последний выпуск 0.x (0.29.0) и последний опубликованный 1.x ниже кандидата.
# Проекты — ветклиника и лаборатория из тега базы, старый пакет — из тега npm-v<база>:
# ничего из рабочей копии в проверку не попадает. Нужны локальные теги баз, Go, Node.js и Docker.
#
# После обновления сохраняется контракт (docs/compatibility.md): прежние сценарии проходят,
# evolve не видит изменений схемы, OpenAPI и AsyncAPI, прежние объявления Go и экспорты
# TypeScript на месте; diff со старыми снимками без различий; verify --ci и parity проходят.
set -euo pipefail
T="$(cd "$(dirname "$0")/.." && pwd)"
R="$(git -C "$T" rev-parse --show-toplevel)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
version="$(node -p 'require(process.argv[1]).version' "$T/package.json")"
tgz="$W/$(cd "$T/dist" && npm pack --silent --pack-destination "$W")"
git_() { git -c user.name=Compat -c user.email=compat@invalid "$@"; }

# Последний 1.x ниже кандидата; для 1.0.0 его нет.
previous="$(git -C "$R" tag -l 'npm-v1.*' | node -e '
  const cand = process.argv[1].split(".").map(Number);
  const less = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
  const tags = require("fs").readFileSync(0, "utf8").split("\n").map(t => t.replace(/^npm-v/, ""))
    .filter(t => /^\d+\.\d+\.\d+$/.test(t)).map(t => t.split(".").map(Number)).filter(t => less(t, cand));
  tags.sort((a, b) => less(a, b) ? -1 : 1);
  console.log(tags.length ? tags.at(-1).join(".") : "");
' "$version")"
bases="0.29.0${previous:+ $previous}"
for b in $bases; do
  for tag in "v$b" "npm-v$b"; do
    git -C "$R" rev-parse -q --verify "refs/tags/$tag" >/dev/null || { echo "✖ нет локального тега $tag (git fetch --tags)"; exit 1; }
  done
done
echo "== Кандидат $version, базы: $bases"

# Объявления Go (сгенерированные пакеты и рантайм) и экспорты TypeScript — по строке; прежние строки должны остаться.
api_surface() {
  local out="$1" pkgs=() p
  for p in domain domain/core api pg app kafka; do [ -d "go/$p" ] && pkgs+=("$p"); done
  for p in specrt pgrt authrt kafkart; do pkgs+=("../node_modules/@specdev/specscript/runtime/$p"); done
  (cd go && go run "$T/scripts/api-go.go" "${pkgs[@]}") > "$out"
  local ts
  ts="$(node -e '
    const req = require("module").createRequire(process.cwd() + "/node_modules/@specdev/specscript/package.json");
    const p = req("yaml").parse(require("fs").readFileSync("profile.yaml", "utf8"));
    console.log(p.api?.ts?.dir ?? "");
  ')"
  if [ -n "$ts" ]; then
    local web="${ts%%/src/*}"
    (cd "$web" && node "$T/scripts/api-ts.mjs" "${ts#"$web"/}") | sed 's/^/ts: /' >> "$out"
  fi
}

# project: каталог в репозитории; skips: id сценариев, которые parity разрешено пропустить (эффекты impl/).
cli=node_modules/.bin/specscript
report() {
  local file="$W/$1.json"; shift
  "$cli" "$@" --json > "$file" || { cat "$file" >&2; exit 1; }
}
install_package() {
  npm install --loglevel=error --save-dev --no-audit --no-fund "$1" >/dev/null
  [ ! -L node_modules/@specdev/specscript ] && [ "$("$cli" version)" = "$2" ] \
    || { echo "✖ ожидалась установка пакета $2"; exit 1; }
}

upgrade() {
  local base="$1" project="$2" skips="$3" log="$W/log"
  local repo="$W/$base-$(basename "$project")"
  echo "== $project: $base → $version"
  git clone -q --shared --no-checkout "$R" "$repo"
  git -C "$repo" checkout -q --detach "v$base"
  cd "$repo/$project"

  perl -pi -e 's{^replace specdev/specscript => .*}{replace specdev/specscript => ../node_modules/\@specdev/specscript/runtime}' go/go.mod
  git -C "$R" archive --format=tar.gz --prefix=package/ "npm-v$base" > "$W/base.tgz"
  install_package "$W/base.tgz" "$base"
  [ ! -f web/package-lock.json ] || npm ci --silent --prefix web --no-audit --no-fund
  report before check --strict
  git diff --exit-code --stat -- out
  api_surface "$W/api-before.txt"
  git_ commit -qam "Пакет $base из тега"

  install_package "$tgz" "$version"
  report ir ir
  report after check --strict
  node -e '
    const assert = require("node:assert/strict");
    const [before, ir, after] = process.argv.slice(1, 4).map(path => require(path));
    assert.deepEqual([ir.version, ir.command, ir.ok], [1, "ir", true]);
    for (const doc of [before, after]) assert.deepEqual([doc.version, doc.command, doc.ok, doc.strict], [1, "check", true, true]);
    assert.deepEqual(after.summary, before.summary);
    assert.equal(after.summary.gaps, 0);
    console.log(`  check --strict: ${after.summary.passed}/${after.summary.total}, как на ${process.argv[4]}`);
  ' "$W/before.json" "$W/ir.json" "$W/after.json" "$base"
  total="$(node -p 'require(process.argv[1]).summary.total' "$W/after.json")"

  # evolve сам собирает модель и генерирует всё заново новыми инструментами.
  [ "$("$cli" evolve | tail -1)" = "изменений нет" ] || { "$cli" evolve; echo "✖ evolve видит изменения схемы или контрактов"; exit 1; }
  api_surface "$W/api-after.txt"
  lost="$(comm -23 <(sort "$W/api-before.txt") <(sort "$W/api-after.txt"))"
  [ -z "$lost" ] || { echo "✖ исчезли или изменились объявления API:"; echo "$lost" | head -40; exit 1; }
  echo "  API: $(wc -l < "$W/api-before.txt" | tr -d ' ') прежних объявлений на месте, новых: $(comm -13 <(sort "$W/api-before.txt") <(sort "$W/api-after.txt") | wc -l | tr -d ' ')"
  git diff --stat -- . | tail -1 | sed 's/^/  генерация: /'
  git diff --exit-code --stat -- go/impl spec tsp migrations
  git_ add -A . && git_ commit -qm "Обновление на $version" --allow-empty

  # Снимки модели из Git: без номера (0.20.0), первой версии IR (0.21.0) и базы.
  local snapshots="v$base"
  [ "$base" != 0.29.0 ] || snapshots="v0.20.0 v0.21.0 v0.29.0"
  for rev in $snapshots; do
    report diff diff --base "$rev"
    node -e '
      const assert = require("node:assert/strict");
      const { result: r } = require(process.argv[1]);
      assert.equal(r.commit, process.argv[2]);
      assert.deepEqual([r.changes, r.migrations, r.observations.changed, r.observations.skipped], [[], [], [], []]);
      assert.equal(r.observations.compared, Number(process.argv[3]));
      console.log(`  diff ${r.base}: сравнено ${r.observations.compared}, без расхождений`);
    ' "$W/diff.json" "$(git rev-parse "$rev^{commit}")" "$total"
  done

  local maps=false
  [ "$project" != examples/vetclinic ] || maps="false true"
  for configured in $maps; do
    if [ "$configured" = true ]; then
      git show "npm-v$base:docs/contexts.vetclinic.yaml" >> profile.yaml
      git_ commit -qam "Карта контекстов"
    fi
    report contexts contexts
    node -e 'require("node:assert/strict").equal(require(process.argv[1]).result.configured, JSON.parse(process.argv[2]))' \
      "$W/contexts.json" "$configured"
    "$cli" verify --ci > "$log" 2>&1 || { tail -40 "$log"; exit 1; }
    echo "  contexts.configured = $configured: $(tail -1 "$log")"
    report parity parity --postgres --cases 12 --seed 27
    node -e '
      const assert = require("node:assert/strict");
      const { result: r } = require(process.argv[1]);
      assert.deepEqual(r.backends, ["memory", "postgres"]);
      assert.ok(r.scenarios > 0 && r.steps >= r.scenarios);
      assert.deepEqual(r.skipped.map(s => s.scenario).sort(), process.argv[2].split(" ").filter(Boolean).sort());
      assert.deepEqual(r.failures, []);
      console.log(`  parity: ${r.steps} шагов на каждом стенде, пропущено ${r.skipped.length}`);
    ' "$W/parity.json" "$skips"
  done
}

for base in $bases; do
  upgrade "$base" examples/vetclinic ""
  upgrade "$base" tools/lab "l46/remark-urgent l46/remark-plain"
done
echo "✔ обновление с $bases проверено: сценарии, контракты, снимки IR, verify --ci и parity"

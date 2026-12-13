#!/usr/bin/env bash
# Приёмка 1.x: старый проект и пакет берём из неизменяемых локальных тегов,
# кандидат — из dist/. Ничего из рабочей копии проекта в проверку не попадает.
set -euo pipefail
T="$(cd "$(dirname "$0")/.." && pwd)"
R="$(git -C "$T" rev-parse --show-toplevel)"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
version="$(node -p 'require(process.argv[1]).version' "$T/package.json")"
tgz="$(cd "$T/dist" && npm pack --silent --pack-destination "$W")"
git -C "$R" archive --format=tar.gz --prefix=package/ npm-v0.29.0 > "$W/base.tgz"
git clone -q --shared --no-checkout "$R" "$W/repo"
git -C "$W/repo" checkout -q --detach v0.29.0
cd "$W/repo/examples/vetclinic"
cli=node_modules/.bin/specscript
install_package() {
  npm install --loglevel=error --save-dev --no-audit --no-fund "$1"
  [ ! -L node_modules/@specdev/specscript ] && [ "$("$cli" version)" = "$2" ] \
    || { echo "✖ ожидалась установка пакета $2"; exit 1; }
}
report() {
  local file="$W/$1.json"
  shift
  "$cli" "$@" --json > "$file" || { cat "$file" >&2; exit 1; }
}

echo "== Обновление ветклиники 0.29.0 → $version"
perl -pi -e 's{^replace specdev/specscript => .*}{replace specdev/specscript => ../node_modules/\@specdev/specscript/runtime}' go/go.mod
install_package "$W/base.tgz" 0.29.0
npm ci --silent --prefix web --no-audit --no-fund
report before check --strict
git diff --exit-code --stat -- out
install_package "$W/$tgz" "$version"
report ir ir
report after check --strict
node -e '
  const assert = require("node:assert/strict");
  const [before, ir, after] = process.argv.slice(1).map(path => require(path));
  assert.deepEqual([ir.version, ir.command, ir.ok], [1, "ir", true]);
  for (const doc of [before, after]) {
    assert.deepEqual([doc.version, doc.command, doc.ok, doc.strict], [1, "check", true, true]);
    const { total, passed, gaps } = doc.summary;
    assert.deepEqual([total, passed, gaps], [204, 204, 0]);
  }
' "$W/before.json" "$W/ir.json" "$W/after.json"

# Настоящие снимки без номера, первой версии IR и последнего проекта 0.x.
for base in v0.20.0 v0.21.0 v0.29.0; do
  report diff diff --base "$base"
  node -e '
    const assert = require("node:assert/strict");
    const { result: r } = require(process.argv[1]);
    assert.equal(r.commit, process.argv[2]);
    assert.deepEqual(r.changes, []);
    assert.deepEqual(r.migrations, []);
    assert.equal(r.observations.compared, 204);
    assert.deepEqual(r.observations.changed, []);
    assert.deepEqual(r.observations.skipped, []);
    console.log(`  ${r.base}: сравнено ${r.observations.compared}, без расхождений`);
  ' "$W/diff.json" "$(git rev-parse "$base^{commit}")"
done

for configured in false true; do
  echo "== Ветклиника: contexts.configured = $configured"
  if [ "$configured" = true ]; then
    git show npm-v0.29.0:docs/contexts.vetclinic.yaml >> profile.yaml
  fi
  report contexts contexts
  node -e '
    const { result } = require(process.argv[1]);
    require("node:assert/strict").equal(result.configured, JSON.parse(process.argv[2]));
  ' "$W/contexts.json" "$configured"
  # При переходе на 1.0.0 дополнительно сверяем всю генерацию с тегом 0.29.0.
  # В следующих выпусках допустимы, например, изменения оформления Markdown.
  mode=--strict
  if [[ "$version" = 1.0.0 || "$version" = 0.29.0 ]]; then mode=--ci; fi
  "$cli" verify "$mode" > "$W/verify.log" 2>&1 || { tail -40 "$W/verify.log"; exit 1; }
  tail -1 "$W/verify.log"
  report parity parity --postgres --cases 12 --seed 27
  node -e '
    const assert = require("node:assert/strict");
    const { result: r } = require(process.argv[1]);
    assert.deepEqual(r.backends, ["memory", "postgres"]);
    assert.equal(r.scenarios, 162);
    assert.ok(r.steps >= r.scenarios);
    assert.deepEqual(r.skipped, []);
    assert.deepEqual(r.failures, []);
    console.log(`  parity: ${r.steps} шагов на каждом стенде`);
  ' "$W/parity.json"
  git diff --exit-code --stat -- go/impl spec tsp migrations
done
echo "✔ обновление с 0.29.0 и чтение старых снимков проверены"

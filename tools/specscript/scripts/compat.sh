#!/usr/bin/env bash
# Приёмка 1.x: обновление проектов с прежних выпусков на кандидата из dist/.
# Базы — последний выпуск 0.x (0.29.0) и последний опубликованный 1.x ниже кандидата.
# Проекты — ветклиника и лаборатория из тега базы, старый пакет — из тега npm-v<база>:
# ничего из рабочей копии в проверку не попадает. Нужны локальные теги баз, Go, Node.js и Docker.
#
# После обновления сохраняется контракт (docs/compatibility.md): прежние сценарии проходят,
# evolve не видит изменений схемы, OpenAPI и AsyncAPI, прежние объявления Go и экспорты
# TypeScript на месте, прежние вызовы SDK совместимы с новыми сигнатурами; отчёты CLI на одних входах — с прежним смыслом
# (scripts/reports.mjs; намеренные отличия — scripts/reports-expected.json); diff со старыми снимками без различий; verify --ci и parity проходят.
#   compat.sh          — полный набор: шаг release.sh
#   compat.sh --short  — перед отправкой ветки: только последний выпуск, до сверки отчётов и diff; без verify --ci и parity
set -euo pipefail
short=""; [ "${1:-}" != --short ] || short=1
T="$(cd "$(dirname "$0")/.." && pwd)"
R="$(git -C "$T" rev-parse --show-toplevel)"
W="$(mktemp -d)"; trap '"$T/scripts/pg.sh" drop "$W"/*/*/examples/vetclinic "$W"/*/*/tools/lab || true; rm -rf "$W"' EXIT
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
bases="0.29.0${previous:+ $previous}"; [ -z "$short" ] || bases="$previous"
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
  # Пакеты рантайма — те, от которых зависит проект: описание собирает пакеты, а у неиспользуемых нет go.sum.
  local deps
  deps="$(cd go && go list -deps ./...)"
  for p in specrt pgrt authrt kafkart; do
    grep -qx "specdev/specscript/$p" <<<"$deps" && pkgs+=("../node_modules/@specdev/specscript/runtime/$p")
  done
  # Код проекта (impl/): интерфейсы, которые он реализует, сравниваются по полному составу методов.
  local impl=()
  [ -d go/impl ] && impl=(-impl ./impl/...)
  (cd go && go run "$T/scripts/api-go.go" ${impl[@]+"${impl[@]}"} "${pkgs[@]}") > "$out"
  # ts и web — и для проверки SDK в upgrade.
  ts="$(node -e '
    const req = require("module").createRequire(process.cwd() + "/node_modules/@specdev/specscript/package.json");
    const p = req("yaml").parse(require("fs").readFileSync("profile.yaml", "utf8"));
    console.log(p.api?.ts?.dir ?? "");
  ')"
  web=""
  if [ -n "$ts" ]; then
    web="${ts%%/src/*}"
    (cd "$web" && node "$T/scripts/api-ts.mjs" "${ts#"$web"/}") | sed 's/^/ts: /' >> "$out"
  fi
}

# project: каталог в репозитории; разрешённые пропуски parity — scripts/parity-check.mjs.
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
  local base="$1" project="$2" log="$W/log"
  local repo="$W/$base-$(basename "$project")"
  echo "== $project: $base → $version"
  git clone -q --shared --no-checkout "$R" "$repo"
  git -C "$repo" checkout -q --detach "v$base"
  cd "$repo/$project"

  perl -pi -e 's{^replace specdev/specscript(/\w+|) => .*}{replace specdev/specscript$1 => ../node_modules/\@specdev/specscript/runtime$1}' go/go.mod
  # Тест lab до 1.115 брал настоящие часы, а календарь образца — только на 2026 год: с 31.12.2026 он падает на любом коде.
  if [ -f go/impl/calls_test.go ] && ! grep -q SetClock go/impl/calls_test.go; then
    perl -0pi -e 's{(\tst\.PutWorkCalendar\(.*?)(\topened, err := svc\.OpenTicket\()}{$1\tsvc.SetClock(specrt.FixedClock("2026-11-02T07:00:00Z"))\n$2}s' go/impl/calls_test.go
  fi
  git -C "$R" archive --format=tar.gz --prefix=package/ "npm-v$base" > "$W/base.tgz"
  install_package "$W/base.tgz" "$base"
  # До 1.116 год в номере {yyyy} брался с часов машины, а сценарии образцов ждут 2026-й: с 2027 года прежний выпуск не прошёл бы и на своём коде.
  { grep -rl 'new Date().getFullYear()' node_modules/@specdev/specscript --include='*.js' --include='*.mjs' --include='*.ts' || true; } | xargs perl -pi -e 's/new Date\(\)\.getFullYear\(\)/2026/g'
  perl -pi -e 's/strconv\.Itoa\(at\.Year\(\)\)/"2026"/' node_modules/@specdev/specscript/runtime/specrt/number.go
  [ ! -f web/package-lock.json ] || npm ci --silent --prefix web --no-audit --no-fund
  report before check --strict
  git diff --exit-code --stat -- out
  api_surface "$W/api-before.txt"
  # Прежний SDK — для проверки направлением: прежние аргументы подходят новым параметрам.
  rm -rf "$W/sdk-before"
  [ -z "$web" ] || cp -R "$ts" "$W/sdk-before"
  git_ commit -qam "Пакет $base из тега"

  # Отчёты CLI на одних входах: здесь — прежний выпуск, после обновления — кандидат. У 0.x формат другой: контракт JSON — с 1.0
  rm -rf "$W/reports-before" "$W/reports-after"
  [[ "$base" == 0.* ]] || node "$T/scripts/reports.mjs" collect "$W/reports-before" "$project"

  install_package "$tgz" "$version"
  # Переход из «⚠ при обновлении» (CHANGELOG): с 1.17 — строгие формы сценариев и профиль без adopt,
  # с 1.25 — замены убранных декораторов (первыми: без них модель не собирается) и адреса в mutations.yaml.
  # Изменения перехода — отдельным коммитом: дальше проверяется, что сценарии после него проходят как на базе.
  local step
  for step in decorators strict addresses; do
    "$cli" migrate "$step" --write > "$log" 2>&1 || { cat "$log"; echo "✖ migrate $step не прошёл"; exit 1; }
  done
  # 1.98: то, что CHANGELOG просит сделать руками, — новая миграция учёта файлов; тесты проекта с прежним Done(id) и прежним сроком хранения
  # заменены теми, что были в 1.98.0. Остальной impl/ остаётся прежним.
  case "$base" in 1.9[2-7].*)
    local file
    for file in $(git -C "$R" ls-tree -r --name-only v1.98.0 -- "$project/migrations" "$project/go/impl" | grep -E '_file_uploads_keep\.sql$|/(files|calls)_test\.go$'); do
      git -C "$R" show "v1.98.0:$file" > "$repo/$file"
    done ;;
  esac
  # 1.116: specrt.Generation(x.Version) заменён полем RecordGeneration (CHANGELOG) — тест lab берётся нынешний
  if grep -qs 'specrt\.Generation(' go/impl/generation_test.go; then cp "$T/../lab/go/impl/generation_test.go" go/impl/; fi
  if [ -n "$(git status --porcelain -- .)" ]; then
    echo "  переход: $(git status --porcelain -- . | awk '{print $2}' | tr '\n' ' ')"
    git_ add -A . && git_ commit -qm "Переход на $version"
  fi
  # 1.116: номер создания записи с @delete("hard") — своей колонкой: миграция из CHANGELOG, и только она
  changes="$("$cli" evolve 2>&1)" || { echo "$changes"; echo "✖ evolve завершился ошибкой"; exit 1; }
  if grep -q 'record_generation' <<<"$changes"; then
    lost="$(grep '^  ' <<<"$changes" | grep -vE 'record_generation|_generation_seq|ALTER COLUMN \w+ SET DEFAULT |UPDATE \w+ SET \w+ = DEFAULT;$' || true)"
    [ -z "$lost" ] || { echo "✖ evolve видит не только номера создания:"; echo "$lost"; exit 1; }
    "$cli" evolve --write record_generation > "$log" 2>&1 || { cat "$log"; echo "✖ миграция номеров создания не записана"; exit 1; }
    echo "  переход: $(git status --porcelain -- migrations | awk '{print $2}' | tr '\n' ' ')"
    git_ add migrations && git_ commit -qm "Миграция перехода на $version"
  fi
  report ir ir
  report after check --strict
  node -e '
    const assert = require("node:assert/strict");
    const [before, ir, after] = process.argv.slice(1, 4).map(path => require(path));
    assert.deepEqual([ir.version, ir.command, ir.ok], [1, "ir", true]);
    for (const doc of [before, after]) assert.deepEqual([doc.version, doc.command, doc.ok, doc.strict], [1, "check", true, true]);
    // замечание о списках шире чтения (1.42.0) у прежних баз появляется впервые; остальные предупреждения — как были
    const wider = doc => doc.diagnostics.filter(d => d.code === "model.remark" && d.message.includes("а список участника не проверяет")).length;
    // @httpImpl без обработчика (1.102.0): у прежних баз — впервые
    const lost = doc => doc.diagnostics.filter(d => d.code === "routes.absent").length;
    const added = wider(after) - wider(before), absent = lost(after) - lost(before);
    assert.deepEqual({ ...after.summary, warnings: after.summary.warnings - added - absent }, before.summary);
    if (added) console.log(`  новых замечаний «список шире чтения»: ${added}`);
    if (absent) console.log(`  новых замечаний «маршрута нет в коде»: ${absent}`);
    assert.equal(after.summary.gaps, 0);
    console.log(`  check --strict: ${after.summary.passed}/${after.summary.total}, как на ${process.argv[4]}`);
  ' "$W/before.json" "$W/ir.json" "$W/after.json" "$base"
  total="$(node -p 'require(process.argv[1]).summary.total' "$W/after.json")"

  # evolve сам собирает модель и генерирует всё заново новыми инструментами.
  # после «изменений нет» у снимка без событий — подсказка записать их (1.26).
  changes="$("$cli" evolve)" || { echo "$changes"; echo "✖ evolve завершился ошибкой"; exit 1; }
  grep -qx "изменений нет" <<<"$changes" || { echo "$changes"; echo "✖ evolve видит изменения схемы или контрактов"; exit 1; }
  api_surface "$W/api-after.txt"
  # намеренно убрано в 1.116: номер создания по версии (в 1.115 он был её частью)
  lost="$(comm -23 <(sort "$W/api-before.txt") <(sort "$W/api-after.txt") | grep -vE '(FirstGeneration|GenerationStep|func Generation\(int64\))' || true)"
  [ -z "$lost" ] || { echo "✖ исчезли или изменились объявления API:"; echo "$lost" | head -40; exit 1; }
  echo "  API: $(wc -l < "$W/api-before.txt" | tr -d ' ') прежних объявлений на месте, новых: $(comm -13 <(sort "$W/api-before.txt") <(sort "$W/api-after.txt") | wc -l | tr -d ' ')"
  if [ -n "$web" ]; then
    (cd "$web" && node "$T/scripts/api-ts.mjs" --against "$W/sdk-before" "${ts#"$web"/}") > "$log" 2>&1 \
      || { cat "$log"; echo "✖ прежние вызовы SDK несовместимы с новым"; exit 1; }
    echo "  SDK: $(tail -1 "$log")"
  fi
  # Прежний веб-клиент (вызовы SDK в коде проекта) компилируется с новым SDK.
  if [ -n "$web" ] && [ -f "$web/tsconfig.json" ]; then
    (cd "$web" && node node_modules/typescript/bin/tsc --noEmit -p .) > "$log" 2>&1 || { tail -40 "$log"; echo "✖ прежний веб-клиент не компилируется с новым SDK"; exit 1; }
    echo "  веб-клиент: tsc --noEmit пройден"
  fi
  git diff --stat -- . | tail -1 | sed 's/^/  генерация: /'
  git diff --exit-code --stat -- go/impl spec tsp migrations
  git_ add -A . && git_ commit -qm "Обновление на $version" --allow-empty
  if [[ "$base" != 0.* ]]; then
    node "$T/scripts/reports.mjs" collect "$W/reports-after" "$project" node_modules/.bin/specscript "$W/reports-before"
    node "$T/scripts/reports.mjs" compare "$W/reports-before" "$W/reports-after" "$base" "$project"
  fi

  # Наблюдений — по сценарию и по шагу сценария с шагами (1.12): их число — из diff проекта с самим собой
  report diff diff --base HEAD
  observed="$(node -e '
    const assert = require("node:assert/strict");
    const { result: r } = require(process.argv[1]);
    assert.deepEqual([r.changes, r.migrations, r.observations.changed, r.observations.skipped], [[], [], [], []]);
    assert.ok(r.observations.compared >= Number(process.argv[2]), `наблюдений ${r.observations.compared} меньше сценариев ${process.argv[2]}`);
    console.log(r.observations.compared);
  ' "$W/diff.json" "$total")"
  # Снимки модели из Git: без номера (0.20.0), первой версии IR (0.21.0) и базы.
  local snapshots="v$base"
  [ "$base" != 0.29.0 ] || snapshots="v0.20.0 v0.21.0 v0.29.0"
  for rev in $snapshots; do
    report diff diff --base "$rev"
    node -e '
      const assert = require("node:assert/strict");
      const { result: r } = require(process.argv[1]);
      assert.equal(r.commit, process.argv[2]);
      const migrations = r.migrations.filter(m => !/_(file_uploads_keep|record_generation)\.sql$/.test(m));   // переходы на 1.98 и 1.116
      assert.deepEqual([r.changes, migrations, r.observations.changed, r.observations.skipped], [[], [], [], []]);
      assert.equal(r.observations.compared, Number(process.argv[3]));
      console.log(`  diff ${r.base}: сравнено ${r.observations.compared}, без расхождений`);
    ' "$W/diff.json" "$(git rev-parse "$rev^{commit}")" "$observed"
  done

  [ -z "$short" ] || return 0
  # Карта контекстов: с 1.1.0 она в profile.yaml ветклиники; у прежних баз — из документации пакета базы.
  local maps=false
  if grep -q '^contexts:' profile.yaml; then maps=true
  elif [ "$project" = examples/vetclinic ]; then maps="false true"; fi
  for configured in $maps; do
    if [ "$configured" = true ] && ! grep -q '^contexts:' profile.yaml; then
      git show "npm-v$base:docs/contexts.vetclinic.yaml" >> profile.yaml
      # С 1.21 карта меняет оглавление и книгу модели. Обновляем только эти
      # документы вместе с профилем. Другие изменения по-прежнему остановят CI.
      "$cli" render > "$log" 2>&1 || { tail -40 "$log"; exit 1; }
      git_ add -- profile.yaml out/README.md out/model.md out/html/index.html out/html/model.html
      git_ diff --exit-code --stat -- .
      git_ commit -qm "Карта контекстов и обновлённая книга модели"
    fi
    report contexts contexts
    node -e 'require("node:assert/strict").equal(require(process.argv[1]).result.configured, JSON.parse(process.argv[2]))' \
      "$W/contexts.json" "$configured"
    "$cli" verify --ci > "$log" 2>&1 || { tail -40 "$log"; exit 1; }
    echo "  contexts.configured = $configured: $(tail -1 "$log")"
    status=0; "$cli" parity --include-reads --postgres --cases 12 --seed 27 --json > "$W/parity.json" || status=$?
    node "$T/scripts/parity-check.mjs" "$W/parity.json" "$project" "$status" --base   # проекты базы — без сценариев с шагами
  done
}

for base in $bases; do
  # проекты — одновременно: каталоги и базы у них свои; вывод — по проекту целиком
  pids=()
  for project in examples/vetclinic tools/lab; do
    (W="$W/$(basename "$project")"; mkdir -p "$W"; upgrade "$base" "$project") > "$W/$(basename "$project").out" 2>&1 &
    pids+=($!)
  done
  failed=""
  for i in 0 1; do wait "${pids[$i]}" || failed=1; done
  cat "$W/vetclinic.out" "$W/lab.out"
  [ -z "$failed" ] || exit 1
done
echo "✔ обновление с $bases проверено: сценарии, контракты, снимки IR$([ -n "$short" ] || echo ", verify --ci и parity")"

#!/usr/bin/env bash
# Проверка собранного пакета (dist/) до релиза: пример vetclinic ставит его как проект — настоящей копией в node_modules,
# общий Go-код берёт из установленного пакета — и проходит specscript verify. Сгенерированное должно совпасть с тем,
# что даёт рабочая копия (examples/vetclinic в git): сборка меняет только упаковку, не результат.
# Запуск: scripts/smoke.sh   (после node scripts/build.mjs)
set -euo pipefail
T="$(cd "$(dirname "$0")/.." && pwd)"
EX="$T/../../examples/vetclinic"
[ -f "$T/dist/package.json" ] || { echo "✖ нет dist/: сначала node scripts/build.mjs"; exit 1; }
W="$(mktemp -d)"; trap '"$T/scripts/pg.sh" drop "$W/p" || true; rm -rf "$W"' EXIT

tgz="$(cd "$T/dist" && npm pack --silent --pack-destination "$W")"
rsync -a --exclude node_modules "$EX/" "$W/p/"
cd "$W/p"
node -e '
  const fs = require("fs"), p = JSON.parse(fs.readFileSync("package.json", "utf8"));
  p.devDependencies["@specdev/specscript"] = "file:" + process.argv[1];
  fs.writeFileSync("package.json", JSON.stringify(p, null, 2) + "\n");' "$W/$tgz"
perl -pi -e 's{^replace specdev/specscript(/\w+|) => .*}{replace specdev/specscript$1 => ../node_modules/\@specdev/specscript/runtime$1}' go/go.mod
rm -f package-lock.json
npm install --silent
[ -L node_modules/@specdev/specscript ] && { echo "✖ пакет установлен ссылкой, а не копией"; exit 1; }
npx specscript version
npm ci --prefix web --no-audit --no-fund
npx specscript verify --strict
npx specscript quality --metrics --json > "$W/quality.json"
node -e '
  const r = require(process.argv[1]);
  const ts = r.result.checks.find(c => c.name === "tsc");
  if (!r.ok || ts?.status !== "passed" || ts.scope.length !== 5 || !ts.scope.every(f => f.endsWith(".ts"))) process.exit(1);
  if (!r.result.metrics?.parts.generated?.functions) throw new Error("quality --metrics: нет измерений");
' "$W/quality.json"
# то же, что в git у примера (кроме ссылок на инструменты в package.json и go.mod)
diff -r -x node_modules -x package.json -x package-lock.json -x go.mod "$EX" "$W/p" \
  || { echo "✖ собранный пакет генерирует не то же, что рабочая копия"; exit 1; }

# lsp из пакета: сервер отвечает на initialize и завершается по exit
node -e '
  const p = require("node:child_process").spawn(process.execPath, ["node_modules/@specdev/specscript/bin/specscript.js", "lsp", "--stdio"], { stdio: ["pipe", "pipe", "inherit"] });
  const send = m => { const b = JSON.stringify({ jsonrpc: "2.0", ...m }); p.stdin.write(`Content-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`); };
  let out = "", asked = false;
  const timer = setTimeout(() => { p.kill(); console.error("✖ lsp не ответил: " + out); process.exit(1); }, 30000);
  p.stdout.on("data", d => { out += d; if (!asked && out.includes("definitionProvider")) { asked = true; send({ id: 2, method: "shutdown" }); send({ method: "exit" }); } });
  p.on("exit", () => { clearTimeout(timer); if (!asked) { console.error("✖ lsp завершился без ответа: " + out); process.exit(1); } console.log("✔ lsp"); });
  send({ id: 1, method: "initialize", params: { processId: process.pid, rootUri: null, capabilities: {} } });'
# play из пакета: страница и итог команды; сервер — свой, останавливается сразу
node -e '
  const assert = require("node:assert/strict");
  const p = require("node:child_process").spawn(process.execPath, ["node_modules/@specdev/specscript/bin/specscript.js", "play", "--no-open"], { detached: true });
  const stop = () => { try { process.kill(-p.pid); } catch {} };
  const timer = setTimeout(() => { stop(); console.error("✖ play не запустился: " + out); process.exit(1); }, 60000);
  let out = "", asked = false;
  p.stderr.on("data", d => { out += d; });
  p.stdout.on("data", async d => {
    const url = /http:\/\/127\.0\.0\.1:\d+\//.exec(out += d)?.[0];
    if (!url || asked) return;
    asked = true;
    try {
      assert.match(await (await fetch(url)).text(), /Исследование модели/);
      const { actions } = await (await fetch(url + "actions")).json(), n = actions.findIndex(a => a.scenario === "inv/pay-part");
      const r = await (await fetch(url + "run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n, edits: { args: { amount: "99999999" } } }) })).json();
      assert.equal(r.outcome.code, "Overpayment");
    } catch (e) { console.error(e); process.exitCode = 1; }
    clearTimeout(timer); stop();
  });
'

# Новые команды именно из установленного пакета. Форматируем только временную копию.
# Карта контекстов ветклиники разрешает создание счёта. Если оставить только
# ссылку, должна исчезнуть возможность создать счёт, но не хранить его id.
cp profile.yaml "$W/profile.yaml"
grep -q '^contexts:' profile.yaml || { echo "✖ в profile.yaml ветклиники нет карты контекстов"; exit 1; }
npx specscript contexts --json > "$W/contexts.json"
sed 's/Billing: \[ref, create\]/Billing: [ref]/' profile.yaml > "$W/denied.yaml"
cp "$W/denied.yaml" profile.yaml
if npx specscript contexts --json > "$W/denied.json"; then
  echo "✖ ожидался запрет Visit.Complete → Invoice"; exit 1
fi
node -e '
  const assert = require("node:assert/strict");
  const { result } = require(process.argv[1]);
  assert.ok(result.configured && result.edges.every(e => e.allowed));
  assert.deepEqual(result.edges.filter(e => e.source === "Appointment" && e.target === "Visit")
    .map(e => e.action), ["ref", "create"]);
  const { diagnostics } = require(process.argv[2]);
  assert.equal(diagnostics.length, 1);
  const [d] = diagnostics;
  assert.deepEqual([d.code, d.from, d.to, d.action, d.path],
    ["contexts.denied", "Visits", "Billing", "create", ["Visit.Complete", "Invoice"]]);
' "$W/contexts.json" "$W/denied.json"
cp "$W/profile.yaml" profile.yaml
npx specscript parity --scenario inv/pay-rest --cases 12 --seed 27 --postgres --trace --json > "$W/parity.json"
node -e '
  const assert = require("node:assert/strict");
  const { ok, result } = require(process.argv[1]);
  assert.ok(ok);
  assert.deepEqual(result.backends, ["memory", "postgres"]);
  assert.equal(result.scenarios, 1);
  assert.ok(result.steps > result.sequences && result.sequences > 1);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.failures, []);
' "$W/parity.json"
# e2e из пакета: успешная оплата и отказ через запущенный сервер, вне дерева исходников
npx specscript e2e --strict --scenario inv/pay-part --scenario inv/pay-zero --json > "$W/e2e.json"
node -e '
  const assert = require("node:assert/strict");
  const { ok, result } = require(process.argv[1]);
  assert.ok(ok);
  assert.equal(result.layers.http.statuses.passed, 2);
  assert.equal(result.run.cleanup.status, "done");
' "$W/e2e.json"
git init -q
git add -f out/model.ir.json migrations
git -c user.name=Smoke -c user.email=smoke@invalid commit -qm 'Снимок до форматирования'
npx specscript ir --json > "$W/ir.json"
npx specscript lint --json > "$W/lint.json"
npx specscript analyze --json > "$W/analyze.json"
npx specscript fmt --write --json > "$W/fmt.json"
npx specscript fmt --check --json > "$W/clean.json"
npx specscript check --strict --json > "$W/check.json"
node -e '
  const assert = require("node:assert/strict");
  for (const path of process.argv.slice(1)) {
    const result = JSON.parse(require("node:fs").readFileSync(path, "utf8"));
    assert.equal(result.version, 1);
    assert.equal(result.ok, true);
    if (result.command === "analyze") {
      assert.ok(result.result.analyzed > result.result.unconditional);
      // Проверка clinicDesk вне подмножества: условия Invoice.Pay разобраны частично.
      assert.ok(result.result.limited.some(c => c.command === "Invoice.Pay" && c.partial &&
        !c.expressions.includes("self.paid + input.amount <= self.total + 10000")));
      // Просмотренное направление принимает запоздалые сообщения лаборатории, поэтому не конечное: одно замечание и ждём.
      assert.deepEqual(result.diagnostics.map(d => [d.code, d.aggregate]), [["analysis.closed-cycle", "LabOrder"]]);
    }
    if (result.command === "check") {
      assert.ok(result.summary.total > 0);
      assert.equal(result.summary.passed, result.summary.total);
    }
  }
' "$W/lint.json" "$W/analyze.json" "$W/fmt.json" "$W/clean.json" "$W/check.json"

# Сравнение читает снимок Git и текущий TypeSpec, даже если на диске старый IR.
npx specscript diff --base HEAD --json > "$W/formatted.json"
npx specscript explain Invoice.Pay --json > "$W/pay.json"
npx specscript impact Invoice.paid --json > "$W/paid.json"
node -e '
  const fs = require("node:fs"), path = "tsp/invoice.tsp";
  // контрольный пример: строгий вариант правила переплаты (без лимита и без равенства)
  const source = fs.readFileSync(path, "utf8"), from = "\"self.paid + input.amount <= self.total + 10000\"";
  if (!source.includes(from)) throw new Error("tsp/invoice.tsp: нет правила withinChange для контрольного примера");
  fs.writeFileSync(path, source.replace(from, "\"self.paid + input.amount < self.total\""));
'
npx specscript diff --base HEAD --json > "$W/changed.json"
npx specscript analyze --json > "$W/narrowed.json"
node -e '
  const assert = require("node:assert/strict");
  const result = name => require(process.argv[1] + "/" + name + ".json").result;
  assert.deepEqual(result("formatted").changes, []);
  assert.deepEqual(result("formatted").observations.changed, []);
  assert.deepEqual(result("pay").common.emits, ["PaymentReceived"]);
  const reads = result("paid").affected.filter(e => e.kind === "command" && e.via.includes("reads"));
  // Pay читает paid и напрямую, и через вычисляемое remaining (принятая сумма — @let); примеры — 14 сценариев и 3 шага inv/pay-flow (1.12); у страховой — 10 (после 1.15.1: + 4 сценария ветклиники); 1.25: + inv/pay-second-part и две оплаты страховкой
  assert.deepEqual(reads.map(e => [e.target, e.path.length, e.scenarios.length]), [["Invoice.Pay", 2, 18], ["Invoice.PayByInsurance", 2, 12], ["Invoice.Pay", 3, 18]]);
  const { changes, migrations, observations } = result("changed");
  assert.deepEqual(changes.map(c => c.command ?? c.path), ["Invoice.Pay", "aggregates.Invoice.rules.withinChange.expr"]);
  assert.deepEqual(migrations, []);
  // сценарий с шагами (1.12): расходится шаг 3 (остаток), шаг 4 — на других данных, пропущен с причиной
  assert.deepEqual(observations.skipped, [{ scenario: "inv/pay-flow", step: 4, reason: "данные перед шагом другие: разошёлся шаг 3" }]);
  assert.deepEqual(observations.changed.map(c => [c.scenario, c.step ?? null, c.after.error]), [["inv/pay-rest", null, "Overpayment"], ["inv/pay-change", null, "Overpayment"], ["inv/pay-change-card", null, "Overpayment"], ["inv/pay-full", null, "Overpayment"], ["inv/pay-flow", 3, "Overpayment"]]);
  // Строгое правило: ветка полной оплаты (coversRest) невозможна — analyze видит это без сценариев.
  const narrowed = require(process.argv[1] + "/narrowed.json").diagnostics.filter(d => d.command === "Invoice.Pay");
  assert.deepEqual(narrowed.map(d => [d.code, d.branch]), [["analysis.branch", 0]]);
' "$W"

# Схема берётся из установленного пакета, валидатор — из devDependencies инструментов.
node -e '
  const { Ajv } = require("node:module").createRequire(process.argv[1])("ajv");
  const validate = new Ajv().compile(require("./node_modules/@specdev/specscript/docs/cli-report-v1.schema.json"));
  const commands = new Set();
  for (const name of ["ir", "check", "lint", "quality", "analyze", "clean", "pay", "paid", "changed", "narrowed", "contexts", "denied", "parity"]) {
    const doc = require(`${process.argv[2]}/${name}.json`);
    if (!validate(doc)) throw new Error(`${name}: ${JSON.stringify(validate.errors)}`);
    commands.add(doc.command);
  }
  require("node:assert/strict").deepEqual(commands,
    new Set(["ir", "check", "lint", "quality", "analyze", "fmt", "explain", "impact", "diff", "contexts", "parity"]));
' "$T/package.json" "$W"

# новый проект из собранного пакета ссылается на эту же версию
SPECSCRIPT_NO_INSTALL=1 npx specscript init "$W/new" demo specdev/demo >/dev/null
node -e '
  const { version } = require(process.argv[1]);
  const dep = require(process.argv[2]).devDependencies["@specdev/specscript"];
  require("node:assert/strict").equal(dep, `github:volodarsky/spec-script#npm-v${version}`);
' "$T/package.json" "$W/new/package.json"
grep -q 'node_modules/@specdev/specscript/runtime' "$W/new/go/go.mod" \
  || { echo "✖ specscript init из пакета не закрепил версию"; exit 1; }
[ "$(cat "$W/new/CLAUDE.md")" = "@AGENTS.md" ] && grep -q 'specscript-new' "$W/new/AGENTS.md" \
  || { echo "✖ правила нового проекта: AGENTS.md и CLAUDE.md со ссылкой на него"; exit 1; }

# плагин OpenCode из установленного пакета: скиллы с путём к пакету, без следов Claude Code
node --input-type=module -e '
  const { loadSkills } = await import(process.argv[1] + "/opencode/skills.js");
  const ss = loadSkills();
  if (ss.map(s => s.id).join() !== "specscript-change,specscript-new") throw new Error("скиллы: " + ss.map(s => s.id));
  for (const s of ss) if (/\$\{|\{\{|specscript:|CLAUDE_PLUGIN_ROOT/.test(s.content) || !s.path.includes("/node_modules/@specdev/specscript/skills/")) throw new Error("скилл " + s.id);
  const p = (await import(process.argv[1] + "/server.js")).default;
  if (p.id !== "specscript" || typeof p.setup !== "function") throw new Error("server.js: не плагин");
  const t = (await import(process.argv[1] + "/tui.js")).default;
  if (t.id !== "specscript" || typeof t.setup !== "function") throw new Error("tui.js: не плагин");
' "$W/p/node_modules/@specdev/specscript" || { echo "✖ плагин OpenCode в пакете"; exit 1; }
printf '\n✔ собранный пакет работает как рабочая копия\n'

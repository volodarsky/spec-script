#!/usr/bin/env bash
# Прогон замечает ошибку: в копии стенда испорчен один сценарий — код выхода 1, причина в отчёте, журнал на месте.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; copy="$(mktemp -d)"; trap 'rm -rf "$copy"' EXIT
(cd "$here" && tar -c --exclude node_modules --exclude out .) | tar -x -C "$copy"
sed -i.bak 's/then: { error: NotYourDoc }/then: { error: TitleEmpty }/' "$copy/spec/doc.scenarios.yaml"; rm "$copy/spec/doc.scenarios.yaml.bak"
if node "$here/run.mjs" --project "$copy" --only check --base ''; then echo "✖ испорченный сценарий не замечен"; exit 1; fi
node -e '
  const { readdirSync, readFileSync } = require("fs"), dir = `${process.argv[1]}/out/runs/`, run = dir + readdirSync(dir)[0];
  const r = JSON.parse(readFileSync(`${run}/report.json`, "utf8")), [s] = r.steps;
  if (r.ok || r.steps.length !== 1 || s.ok || !/NotYourDoc|TitleEmpty|doc\//.test(s.why) || !readFileSync(`${run}/${s.log}`, "utf8").includes("doc/rename-alien")) { console.error("✖ отчёт не называет причину", r); process.exit(1); }
' "$copy"
echo "✔ испорченный сценарий: код 1, причина и журнал в отчёте"

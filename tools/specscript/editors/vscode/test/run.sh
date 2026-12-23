#!/usr/bin/env bash
# Проверка расширения в установленном VS Code: свой профиль и свой каталог расширений, настройки пользователя не читаются.
# Расширение TypeSpec берётся копией из ~/.vscode/extensions. Открывает окно на несколько секунд.
set -euo pipefail
cd "$(dirname "$0")/.."
CODE="${VSCODE_BIN:-$(dirname "$(dirname "$(realpath "$(command -v code)")")")/../../MacOS/Code}"
[ -x "$CODE" ] || CODE="$(dirname "$CODE")/Electron"
T="$(mktemp -d /tmp/ssvs.XXXX)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/ext" "$T/user" "$T/vet"
TSP="$(ls -d "$HOME"/.vscode/extensions/typespec.typespec-vscode-* | tail -1)"
cp -R "$TSP" "$T/ext/"
V=../../../../examples/vetclinic
cp -R $V/tsp $V/spec $V/out $V/profile.yaml $V/package.json $V/AGENTS.md "$T/vet/"; mkdir -p "$T/vet/go"; cp -R $V/go/impl "$T/vet/go/"
ln -s "$(realpath $V/node_modules)" "$T/vet/node_modules"
"$CODE" "$T/vet" --extensionDevelopmentPath="$PWD" --extensionTestsPath="$PWD/test/suite.js" --user-data-dir="$T/user" --extensions-dir="$T/ext" \
  --disable-workspace-trust --skip-welcome --skip-release-notes --disable-telemetry --disable-updates

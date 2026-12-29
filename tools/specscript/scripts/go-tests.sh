#!/usr/bin/env bash
# go-tests.sh <раз> <образец> <пакет>… — тесты Go с детектором гонок, каждый — <раз>. Из каталога модуля.
# Ошибка, если образец не нашёл тестов, тест пропущен или прошёл меньше раз: сам go test во всех трёх случаях отвечает 0.
set -euo pipefail
[ $# -ge 3 ] || { sed -n 2,3p "$0"; exit 2; }
times="$1" pattern="$2"; shift 2
log="$(mktemp)"; trap 'rm -f "$log"' EXIT
total=0
for pkg in "$@"; do
  want="$(go test -race -list "$pattern" "$pkg" | grep '^Test' || true)"
  [ -n "$want" ] || { echo "✖ $pkg: по образцу «${pattern}» тестов нет"; exit 1; }
  go test -race -count="$times" -v -run "$pattern" "$pkg" > "$log" 2>&1 || { grep -v '^=== \|^ *--- PASS' "$log" | tail -60; echo "✖ $pkg: тесты не прошли"; exit 1; }
  if grep -- '--- SKIP' "$log"; then echo "✖ $pkg: есть пропущенные тесты"; exit 1; fi
  for name in $want; do
    n="$(grep -c "^--- PASS: $name " "$log" || true)"
    [ "$n" = "$times" ] || { echo "✖ $pkg: $name прошёл $n из $times"; exit 1; }
  done
  n="$(wc -w <<<"$want" | tr -d ' ')"; total=$((total + n)); echo "✔ $pkg: тестов $n, каждый — $times"
done
echo "всего тестов: $total"

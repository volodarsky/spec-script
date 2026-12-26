#!/usr/bin/env bash
# Postgres для тестов в Docker: поднимает контейнер spec-pg (данные в памяти) и печатает SPEC_PG_URL.
# У каждого проекта (каталога, из которого вызван скрипт) — своя база в контейнере: проверки разных проектов и сессий
# идут одновременно и не мешают друг другу.
#   scripts/pg.sh        — запустить (если ещё не запущен)
#   scripts/pg.sh stop   — остановить и удалить
#   scripts/pg.sh drop <каталог>… — удалить базы этих проектов (временный каталог проверки): база живёт дольше каталога;
#                         с SPEC_PG_SUFFIX — только базу с этим суффиксом, соседние остаются
#   scripts/pg.sh clean  — удалить базы проектов, которыми сейчас никто не пользуется (контейнер остаётся)
# SPEC_PG_SUFFIX (буквы, цифры, «_») — ещё одна база того же каталога: параллельные процессы тестов (шарды npm test).
set -euo pipefail
NAME=spec-pg PORT="${SPEC_PG_PORT:-55439}" IMAGE=postgres:16.10-alpine
SUFFIX="${SPEC_PG_SUFFIX:-}"
[[ "$SUFFIX" =~ ^[a-z0-9_]*$ ]] || { echo "✖ SPEC_PG_SUFFIX: только a–z, 0–9, _" >&2; exit 1; }
DB="spec_$(printf %s "$PWD" | cksum | cut -d" " -f1)$SUFFIX"
URL="postgres://spec:spec@localhost:$PORT/$DB?sslmode=disable"

if [ "${1:-}" = "stop" ]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; exit 0; fi
if [ "${1:-}" = "drop" ]; then
  [ -n "$(docker ps -q --filter "name=^${NAME}$" 2>/dev/null)" ] || exit 0
  for dir in "${@:2}"; do
    # $PWD проекта — путь как его набрали или настоящий (/var → /private/var)
    for p in "$dir" "$(cd "$dir" 2>/dev/null && pwd -P)"; do
      [ -n "$p" ] || continue
      base="spec_$(printf %s "$p" | cksum | cut -d" " -f1)"
      [ -n "$SUFFIX" ] && match="^$base$SUFFIX\$" || match="^$base(_|\$)"
      for db in $(docker exec "$NAME" psql -U spec -d spec -tAc "SELECT datname FROM pg_database WHERE datname ~ '$match'"); do
        docker exec "$NAME" dropdb -U spec --if-exists "$db" || true
      done
    done
  done
  exit 0
fi
if [ "${1:-}" = "clean" ]; then
  for db in $(docker exec "$NAME" psql -U spec -d spec -tAc "SELECT datname FROM pg_database d WHERE datname LIKE 'spec\_%' AND NOT EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.datname = d.datname)"); do
    docker exec "$NAME" dropdb -U spec "$db" && echo "удалена база $db"
  done
  exit 0
fi
if [ -z "$(docker ps -q --filter "name=^${NAME}$")" ]; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" -p "127.0.0.1:$PORT:5432" --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER=spec -e POSTGRES_PASSWORD=spec -e POSTGRES_DB=spec "$IMAGE" -c max_connections=300 >/dev/null
fi
exists() { docker exec "$NAME" psql -h 127.0.0.1 -U spec -d spec -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB'" 2>/dev/null | grep -q 1; }
# По TCP: новый контейнер сначала поднимает временный сервер только на сокете, создаёт базу spec и перезапускается.
# Адрес печатается, только когда база есть: создать её мог и параллельный запуск
for _ in $(seq 1 120); do
  if docker exec "$NAME" pg_isready -h 127.0.0.1 -U spec -d spec >/dev/null 2>&1; then
    exists || docker exec "$NAME" createdb -h 127.0.0.1 -U spec "$DB" 2>/dev/null || true
    if exists; then echo "$URL"; exit 0; fi
  fi
  sleep 0.5
done
echo "✖ Postgres не поднялся или не создалась база $DB" >&2; exit 1

#!/usr/bin/env bash
# Keycloak для проверки входа (api.auth, runtime/authrt) в Docker: поднимает контейнер spec-keycloak (режим разработки,
# администратор admin/admin) и печатает SPEC_KEYCLOAK_URL. Realm и клиентов тест заводит сам.
#   scripts/keycloak.sh        — запустить (если ещё не запущен)
#   scripts/keycloak.sh stop   — остановить и удалить
set -euo pipefail
NAME=spec-keycloak PORT="${SPEC_KEYCLOAK_PORT:-55493}" IMAGE=quay.io/keycloak/keycloak:26.0.7
URL="http://127.0.0.1:$PORT"

if [ "${1:-}" = "stop" ]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; exit 0; fi
if [ -z "$(docker ps -q --filter "name=^${NAME}$")" ]; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" -p "127.0.0.1:$PORT:8080" -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
    -e KC_HEALTH_ENABLED=true "$IMAGE" start-dev >/dev/null
fi
for _ in $(seq 1 180); do
  curl -sf "$URL/realms/master/.well-known/openid-configuration" >/dev/null 2>&1 && { echo "$URL"; exit 0; }
  sleep 1
done
echo "✖ Keycloak не поднялся" >&2; exit 1

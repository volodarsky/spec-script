#!/usr/bin/env bash
# MinIO для тестов в Docker (данные в памяти): поднимает контейнер spec-minio и печатает SPEC_S3 — «адрес ключ секрет».
# Корзины каждый тест создаёт свои.
#   scripts/minio.sh        — запустить (если ещё не запущен)
#   scripts/minio.sh stop   — остановить и удалить
# Официальные образы MinIO больше не публикуются — сборка pgsty/minio, версия закреплена.
set -euo pipefail
NAME="${SPEC_MINIO_NAME:-spec-minio}" PORT="${SPEC_MINIO_PORT:-55494}"
IMAGE=pgsty/minio@sha256:b6bfe7239bfc83fb90d31612d9704d86039dd714f7904b3f1ad68f211e602372   # RELEASE.2026-08-04T00-00-00Z
if [ "${1:-}" = "stop" ]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; exit 0; fi
if [ -z "$(docker ps -q --filter "name=^${NAME}$")" ]; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" -p "127.0.0.1:$PORT:9000" --tmpfs /data \
    -e MINIO_ROOT_USER=spec -e MINIO_ROOT_PASSWORD=spec-secret "$IMAGE" server /data >/dev/null
fi
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$PORT/minio/health/ready" >/dev/null 2>&1; then echo "127.0.0.1:$PORT spec spec-secret"; exit 0; fi
  sleep 0.5
done
echo "✖ MinIO не поднялся" >&2; exit 1

#!/usr/bin/env bash
# Kafka для тестов в Docker (Redpanda, совместим по протоколу): поднимает контейнер spec-kafka и печатает SPEC_KAFKA_BROKERS.
#   scripts/kafka.sh        — запустить (если ещё не запущен)
#   scripts/kafka.sh stop   — остановить и удалить
set -euo pipefail
NAME=spec-kafka PORT="${SPEC_KAFKA_PORT:-55492}" IMAGE=docker.redpanda.com/redpandadata/redpanda:v24.2.7
BROKERS="127.0.0.1:$PORT"

if [ "${1:-}" = "stop" ]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; exit 0; fi
if [ -z "$(docker ps -q --filter "name=^${NAME}$")" ]; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" -p "127.0.0.1:$PORT:9092" --tmpfs /var/lib/redpanda/data:uid=101,gid=101 "$IMAGE" \
    redpanda start --mode dev-container --smp 1 --memory 512M \
    --kafka-addr 0.0.0.0:9092 --advertise-kafka-addr "$BROKERS" >/dev/null
fi
for _ in $(seq 1 60); do
  docker exec "$NAME" rpk cluster health 2>/dev/null | grep -q 'Healthy:.*true' && { echo "$BROKERS"; exit 0; }
  sleep 0.5
done
echo "✖ Kafka не поднялась" >&2; exit 1

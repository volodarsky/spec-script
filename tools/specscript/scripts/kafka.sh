#!/usr/bin/env bash
# Kafka для тестов в Docker (Redpanda, совместим по протоколу): поднимает контейнер spec-kafka и печатает SPEC_KAFKA_BROKERS.
#   scripts/kafka.sh        — запустить (если ещё не запущен)
#   scripts/kafka.sh stop   — остановить и удалить
#   SPEC_KAFKA_NAME и SPEC_KAFKA_PORT — отдельный брокер: у e2e --services он свой на прогон
#   scripts/kafka.sh secure — второй брокер, со входом SCRAM и TLS: печатает «адрес имя пароль файл-сертификата» (SPEC_KAFKA_SECURE);
#                             имя с 512 на конце — SCRAM-SHA-512. secure stop — удалить
set -euo pipefail
NAME="${SPEC_KAFKA_NAME:-spec-kafka}" PORT="${SPEC_KAFKA_PORT:-55492}" IMAGE=docker.redpanda.com/redpandadata/redpanda:v24.2.7
BROKERS="127.0.0.1:$PORT"

if [ "${1:-}" = "secure" ]; then
  # порт — вне диапазона исходящих соединений Linux (32768–60999): этот брокер поднимается последним, порт мог быть занят
  NAME=spec-kafka-secure PORT="${SPEC_KAFKA_SECURE_PORT:-25498}" DIR="${TMPDIR:-/tmp}/spec-kafka-secure"
  if [ "${2:-}" = "stop" ]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; exit 0; fi
  if [ -z "$(docker ps -q --filter "name=^${NAME}$")" ] || [ ! -s "$DIR/ca.crt" ]; then
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    mkdir -p "$DIR"
    # свой издатель и сертификат брокера на адрес, по которому к нему обращаются
    openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=spec-ca" -keyout "$DIR/ca.key" -out "$DIR/ca.crt" 2>/dev/null
    openssl req -newkey rsa:2048 -nodes -subj "/CN=127.0.0.1" -keyout "$DIR/broker.key" -out "$DIR/broker.csr" 2>/dev/null
    printf 'subjectAltName=IP:127.0.0.1\n' >"$DIR/san.cnf"
    openssl x509 -req -in "$DIR/broker.csr" -CA "$DIR/ca.crt" -CAkey "$DIR/ca.key" -CAcreateserial -days 30 -extfile "$DIR/san.cnf" -out "$DIR/broker.crt" 2>/dev/null
    chmod 644 "$DIR/broker.key"   # ключ разовый; в контейнере его читает другой пользователь
    cat >"$DIR/redpanda.yaml" <<YAML
redpanda:
  data_directory: /var/lib/redpanda/data
  developer_mode: true
  kafka_api: [{ name: secure, address: 0.0.0.0, port: 9092, authentication_method: sasl }]
  advertised_kafka_api: [{ name: secure, address: 127.0.0.1, port: $PORT }]
  kafka_api_tls: [{ name: secure, enabled: true, cert_file: /etc/redpanda/broker.crt, key_file: /etc/redpanda/broker.key }]
  admin: [{ address: 127.0.0.1, port: 9644 }]
  rpc_server: { address: 127.0.0.1, port: 33145 }
YAML
    docker create --user 0 --name "$NAME" -p "127.0.0.1:$PORT:9092" --tmpfs /var/lib/redpanda/data:uid=101,gid=101 "$IMAGE" \
      redpanda start --mode dev-container --smp 1 --memory 512M >/dev/null
    for f in redpanda.yaml broker.crt broker.key; do docker cp -q "$DIR/$f" "$NAME:/etc/redpanda/$f"; done
    docker start "$NAME" >/dev/null
  fi
  for _ in $(seq 1 60); do
    if docker exec "$NAME" rpk cluster health -X admin.hosts=127.0.0.1:9644 2>/dev/null | grep -q 'Healthy:.*true'; then
      user() { docker exec "$NAME" rpk security user create "$1" -p spec-secret --mechanism "$2" -X admin.hosts=127.0.0.1:9644 >/dev/null 2>&1 || true; }   # уже есть — не ошибка
      user spec SCRAM-SHA-256; user spec512 SCRAM-SHA-512
      echo "127.0.0.1:$PORT spec spec-secret $DIR/ca.crt"; exit 0
    fi
    [ -n "$(docker ps -q --filter "name=^${NAME}$")" ] || break   # процесс завершился — ждать нечего
    sleep 0.5
  done
  docker logs --tail 20 "$NAME" >&2; echo "✖ Kafka со входом не поднялась" >&2; exit 1
fi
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

-- impl: таблицы impl/ (не модель). Пишется руками; применяется по порядку вместе с миграциями модели.
-- Только свои таблицы: таблицы модели меняет specscript evolve. Уже применённую миграцию не правят — новая: specscript evolve --impl <имя>.
-- Пишите повторно применимо: CREATE … IF NOT EXISTS, DROP … IF EXISTS, ADD COLUMN IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS external_calls (
  kind        text NOT NULL,
  ref         text NOT NULL,
  decision    text NOT NULL DEFAULT '',
  state       text NOT NULL CHECK (state IN ('sending', 'failed', 'unknown', 'asked', 'answered', 'done')),
  owner       text NOT NULL,
  lease_until timestamptz,
  answer      text NOT NULL DEFAULT '',
  error       text NOT NULL DEFAULT '',
  failures    int NOT NULL DEFAULT 0,
  key         text NOT NULL,
  unclear     boolean NOT NULL DEFAULT false,
  since       timestamptz NOT NULL,
  next_at     timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref)
);
CREATE INDEX IF NOT EXISTS external_calls_answered_idx ON external_calls (kind, ref) WHERE state = 'answered';
COMMENT ON TABLE external_calls IS 'Обращения к чужим сервисам: кто отправляет, ответ, отказ до отправки или неизвестный исход';


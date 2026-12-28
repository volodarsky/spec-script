-- impl: таблицы impl/ (не модель). Пишется руками; применяется по порядку вместе с миграциями модели.
-- Только свои таблицы: таблицы модели меняет specscript evolve. Уже применённую миграцию не правят — новая: specscript evolve --impl <имя>.
-- Пишите повторно применимо: CREATE … IF NOT EXISTS, DROP … IF EXISTS, ADD COLUMN IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS file_uploads (
  id           text PRIMARY KEY,
  op           text NOT NULL,
  owner        text NOT NULL,
  purpose      text NOT NULL,
  name         text NOT NULL,
  key          text NOT NULL UNIQUE,
  version      text NOT NULL DEFAULT '',
  size         bigint NOT NULL,
  sha256       text NOT NULL,
  content_type text NOT NULL,
  state        text NOT NULL CHECK (state IN ('reserved', 'stored', 'bound', 'protected', 'removing', 'removed', 'orphan')),
  ref          text NOT NULL DEFAULT '',
  attempts     int NOT NULL DEFAULT 0,
  next_at      timestamptz NOT NULL DEFAULT now(),
  last_error   text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  bound_at     timestamptz,
  UNIQUE (owner, op)
);
CREATE INDEX IF NOT EXISTS file_uploads_next_idx ON file_uploads (next_at) WHERE state IN ('reserved', 'stored', 'bound', 'removing');
COMMENT ON TABLE file_uploads IS 'Загрузки файлов: намерение, файл в хранилище, привязка к записи, защита или удаление';
GRANT SELECT, INSERT, UPDATE ON file_uploads TO lab_app;

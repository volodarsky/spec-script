-- impl: таблицы impl/ (не модель). Пишется руками; применяется по порядку вместе с миграциями модели.
-- Только свои таблицы: таблицы модели меняет specscript evolve. Уже применённую миграцию не правят — новая: specscript evolve --impl <имя>.
-- Пишите повторно применимо: CREATE … IF NOT EXISTS, DROP … IF EXISTS, ADD COLUMN IF NOT EXISTS.

-- filert.ChecksSchema из SpecScript 1.105.0
CREATE TABLE IF NOT EXISTS file_checks (
  upload_id    text PRIMARY KEY REFERENCES file_uploads (id),
  seq          bigint GENERATED ALWAYS AS IDENTITY,
  state        text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'passed', 'applied', 'rejected', 'refused', 'expired')),
  note         text NOT NULL DEFAULT '',
  command      text NOT NULL,
  record       text NOT NULL,
  request      jsonb NOT NULL,
  attempts     int NOT NULL DEFAULT 0,
  next_at      timestamptz NOT NULL DEFAULT now(),
  lease        text NOT NULL DEFAULT '',
  last_error   text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz
);
CREATE INDEX IF NOT EXISTS file_checks_open_idx ON file_checks (next_at) WHERE state IN ('waiting', 'passed');
COMMENT ON TABLE file_checks IS 'Отложенные проверки файлов: команда, которая выполнится, когда файл признают годным';
GRANT SELECT, INSERT, UPDATE ON file_checks TO lab_app;

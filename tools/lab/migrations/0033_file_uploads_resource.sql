-- impl: таблицы impl/ (не модель). Пишется руками; применяется по порядку вместе с миграциями модели.
-- Только свои таблицы: таблицы модели меняет specscript evolve. Уже применённую миграцию не правят — новая: specscript evolve --impl <имя>.
-- Пишите повторно применимо: CREATE … IF NOT EXISTS, DROP … IF EXISTS, ADD COLUMN IF NOT EXISTS.

-- filert.Schema из SpecScript 1.99.0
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
-- 1.98.0: чья версия, до какого срока хранить, когда отвязан, кто сейчас уборщик, отпечаток остальных параметров запроса
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS owned boolean NOT NULL DEFAULT false;
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS keep_until timestamptz;
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS released_at timestamptz;
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS lease text NOT NULL DEFAULT '';
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS input text NOT NULL DEFAULT '';
-- 1.99.0: в каком хранилище файл (Uploads.Spaces); нужно, только если хранилищ несколько
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS resource text NOT NULL DEFAULT '';
-- прежние строки: версия точно наша, если в ключе — случайный номер загрузки; отвязанные до установки защиты — сначала защитить
UPDATE file_uploads SET owned = true WHERE NOT owned AND version <> '' AND key LIKE '%/' || id;
UPDATE file_uploads SET state = 'bound', released_at = now(), attempts = 0, next_at = now() WHERE state = 'removing' AND bound_at IS NOT NULL AND released_at IS NULL;
DROP INDEX IF EXISTS file_uploads_next_idx;
CREATE INDEX IF NOT EXISTS file_uploads_due_idx ON file_uploads (next_at) WHERE state IN ('reserved', 'stored', 'bound', 'removing') OR (state = 'protected' AND released_at IS NOT NULL);
COMMENT ON TABLE file_uploads IS 'Загрузки файлов: намерение, файл в хранилище, привязка к записи, защита или удаление';

-- хранилищ стало два: прежние файлы — в documents. DEFAULT — для экземпляров прежней версии, которые ещё работают во время обновления
ALTER TABLE file_uploads ALTER COLUMN resource SET DEFAULT 'documents';
UPDATE file_uploads SET resource = 'documents' WHERE resource = '';

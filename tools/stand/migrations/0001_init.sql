-- Миграция 0001: init. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).
-- По таблицам: у каждой — комментарии, индексы, последовательности, ограничения; внешний ключ — у той из двух таблиц, что создаётся позже.

-- ===== docs =====
CREATE TABLE IF NOT EXISTS docs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT docs_status_check CHECK (status IN ('Draft', 'Approved', 'Registered')),
  title text NOT NULL,
  owner_id text NOT NULL,
  scan_file_id text,
  scan_file_name text,
  scan_content_type text,
  scan_size bigint,
  version bigint NOT NULL DEFAULT 0
);

ALTER TABLE docs ADD COLUMN IF NOT EXISTS record_generation bigint NOT NULL DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);
ALTER TABLE docs ALTER COLUMN version SET DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);

-- ===== journal =====
CREATE TABLE IF NOT EXISTS journal (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id text NOT NULL,
  actor_role text NOT NULL,
  command text NOT NULL,
  aggregate text NOT NULL,
  aggregate_id text NOT NULL,
  outcome text NOT NULL,
  changes jsonb NOT NULL,
  events jsonb NOT NULL,
  created jsonb NOT NULL,
  request_key text,
  request_print text,
  refs jsonb NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS journal_aggregate_aggregate_id_idx ON journal (aggregate, aggregate_id);
CREATE INDEX IF NOT EXISTS journal_actor_id_idx ON journal (actor_id);
CREATE INDEX IF NOT EXISTS journal_request_key_idx ON journal (request_key);
CREATE UNIQUE INDEX IF NOT EXISTS journal_request_key_ok ON journal (request_key) WHERE outcome = 'ok';
CREATE INDEX IF NOT EXISTS journal_created_idx ON journal USING gin (created jsonb_path_ops);
CREATE INDEX IF NOT EXISTS journal_refs_idx ON journal USING gin (refs jsonb_path_ops);

CREATE OR REPLACE FUNCTION specscript_journal_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'журнал действий не меняется и не удаляется' USING ERRCODE = 'restrict_violation';
END
$$;

DROP TRIGGER IF EXISTS specscript_journal_rows ON journal;

CREATE TRIGGER specscript_journal_rows BEFORE UPDATE OR DELETE ON journal FOR EACH ROW EXECUTE FUNCTION specscript_journal_immutable();

DROP TRIGGER IF EXISTS specscript_journal_truncate ON journal;

CREATE TRIGGER specscript_journal_truncate BEFORE TRUNCATE ON journal FOR EACH STATEMENT EXECUTE FUNCTION specscript_journal_immutable();

-- ===== outbox =====
CREATE TABLE IF NOT EXISTS outbox (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  aggregate text NOT NULL,
  aggregate_id text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

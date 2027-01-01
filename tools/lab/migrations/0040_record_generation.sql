-- Миграция 0040: record_generation. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

ALTER TABLE paper ALTER COLUMN row_version SET DEFAULT 0;

DROP SEQUENCE IF EXISTS paper_generation_seq;

ALTER TABLE note ALTER COLUMN row_version SET DEFAULT 0;

DROP SEQUENCE IF EXISTS note_generation_seq;

ALTER TABLE tag ALTER COLUMN row_version SET DEFAULT 0;

DROP SEQUENCE IF EXISTS tag_generation_seq;

ALTER TABLE paper ADD COLUMN IF NOT EXISTS record_generation bigint NOT NULL DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);
ALTER TABLE paper ALTER COLUMN row_version SET DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);

UPDATE paper SET row_version = DEFAULT;

ALTER TABLE note ADD COLUMN IF NOT EXISTS record_generation bigint NOT NULL DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);
ALTER TABLE note ALTER COLUMN row_version SET DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);

UPDATE note SET row_version = DEFAULT;

ALTER TABLE tag ADD COLUMN IF NOT EXISTS record_generation bigint NOT NULL DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);
ALTER TABLE tag ALTER COLUMN row_version SET DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);

UPDATE tag SET row_version = DEFAULT;

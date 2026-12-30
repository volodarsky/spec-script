-- Миграция 0021: delete_records. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

DROP INDEX IF EXISTS owner_phone_key;
DROP INDEX IF EXISTS pet_chip_number_key;

ALTER TABLE owner ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE pet ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS owner_phone_key ON owner (phone) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pet_chip_number_key ON pet (chip_number) WHERE deleted_at IS NULL;

COMMENT ON COLUMN owner.deleted_at IS 'когда запись удалена; пусто — не удалена';
COMMENT ON COLUMN pet.deleted_at IS 'когда запись удалена; пусто — не удалена';

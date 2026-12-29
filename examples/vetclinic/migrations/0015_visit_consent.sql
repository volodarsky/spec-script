-- Миграция 0015: visit_consent. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

ALTER TABLE dict_service ADD COLUMN IF NOT EXISTS needs_consent boolean;
ALTER TABLE visit ADD COLUMN IF NOT EXISTS consent_file_id text;
ALTER TABLE visit ADD COLUMN IF NOT EXISTS consent_file_name text;
ALTER TABLE visit ADD COLUMN IF NOT EXISTS consent_content_type text;
ALTER TABLE visit ADD COLUMN IF NOT EXISTS consent_size bigint;
ALTER TABLE visit ADD COLUMN IF NOT EXISTS consent_added_at timestamptz;

COMMENT ON COLUMN dict_service.needs_consent IS 'нужно согласие. Операция: без подписанного согласия владельца её в приёме не отметить. Не указано — согласие не нужно.';
COMMENT ON COLUMN visit.consent_file_id IS 'файл';
COMMENT ON COLUMN visit.consent_file_name IS 'имя файла';
COMMENT ON COLUMN visit.consent_content_type IS 'вид';
COMMENT ON COLUMN visit.consent_size IS 'размер. В байтах.';
COMMENT ON COLUMN visit.consent_added_at IS 'приложен';

-- Миграция 0034: paper_preview. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

ALTER TABLE paper ADD COLUMN IF NOT EXISTS preview_file_id text;
ALTER TABLE paper ADD COLUMN IF NOT EXISTS preview_file_name text;
ALTER TABLE paper ADD COLUMN IF NOT EXISTS preview_content_type text;
ALTER TABLE paper ADD COLUMN IF NOT EXISTS preview_size bigint;

COMMENT ON COLUMN paper.preview_file_id IS 'файл';
COMMENT ON COLUMN paper.preview_file_name IS 'имя файла';
COMMENT ON COLUMN paper.preview_content_type IS 'вид';
COMMENT ON COLUMN paper.preview_size IS 'размер. В байтах.';

-- Миграция 0011: visit_files. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE TABLE IF NOT EXISTS visit_files (
  visit_id bigint NOT NULL REFERENCES visit(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  file_id text NOT NULL,
  file_name text NOT NULL,
  content_type text NOT NULL,
  size bigint NOT NULL,
  added_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_id, pos)
);

COMMENT ON TABLE visit_files IS 'Приём: файлы';
COMMENT ON COLUMN visit_files.file_id IS 'файл';
COMMENT ON COLUMN visit_files.file_name IS 'имя файла';
COMMENT ON COLUMN visit_files.content_type IS 'вид';
COMMENT ON COLUMN visit_files.size IS 'размер. В байтах.';
COMMENT ON COLUMN visit_files.added_at IS 'приложен';
COMMENT ON COLUMN visit_files.visit_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN visit_files.pos IS 'порядок в списке';
COMMENT ON COLUMN visit_files.created_at IS 'когда строка создана';
COMMENT ON COLUMN visit_files.updated_at IS 'когда строка изменена';

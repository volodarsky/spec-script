-- Миграция 0030: paper. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE TABLE IF NOT EXISTS paper (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT paper_status_check CHECK (status IN ('Draft', 'Signed')),
  title text NOT NULL,
  author_id text NOT NULL,
  original_file_id text NOT NULL,
  original_file_name text NOT NULL,
  original_content_type text NOT NULL,
  original_size bigint NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE paper IS 'Документ';
COMMENT ON COLUMN paper.id IS 'id';
COMMENT ON COLUMN paper.status IS 'status';
COMMENT ON COLUMN paper.title IS 'title';
COMMENT ON COLUMN paper.author_id IS 'authorId';
COMMENT ON COLUMN paper.original_file_id IS 'файл';
COMMENT ON COLUMN paper.original_file_name IS 'имя файла';
COMMENT ON COLUMN paper.original_content_type IS 'вид';
COMMENT ON COLUMN paper.original_size IS 'размер. В байтах.';
COMMENT ON COLUMN paper.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN paper.created_at IS 'когда строка создана';
COMMENT ON COLUMN paper.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS paper_copies (
  paper_id bigint NOT NULL REFERENCES paper(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  file_id text NOT NULL,
  file_name text NOT NULL,
  content_type text NOT NULL,
  size bigint NOT NULL,
  made_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (paper_id, pos)
);

COMMENT ON TABLE paper_copies IS 'Документ: copies';
COMMENT ON COLUMN paper_copies.file_id IS 'файл';
COMMENT ON COLUMN paper_copies.file_name IS 'имя файла';
COMMENT ON COLUMN paper_copies.content_type IS 'вид';
COMMENT ON COLUMN paper_copies.size IS 'размер. В байтах.';
COMMENT ON COLUMN paper_copies.made_at IS 'madeAt';
COMMENT ON COLUMN paper_copies.paper_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN paper_copies.pos IS 'порядок в списке';
COMMENT ON COLUMN paper_copies.created_at IS 'когда строка создана';
COMMENT ON COLUMN paper_copies.updated_at IS 'когда строка изменена';

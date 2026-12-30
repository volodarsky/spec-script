-- Миграция 0038: tags. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE TABLE IF NOT EXISTS note (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT note_status_check CHECK (status IN ('Active')),
  text text NOT NULL,
  tag_id text NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE note IS 'Заметка: тоже стирается; ссылается на метку полем и списком.';
COMMENT ON COLUMN note.id IS 'id';
COMMENT ON COLUMN note.status IS 'status';
COMMENT ON COLUMN note.text IS 'текст';
COMMENT ON COLUMN note.tag_id IS 'метка';
COMMENT ON COLUMN note.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN note.created_at IS 'когда строка создана';
COMMENT ON COLUMN note.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS note_also_ids (
  note_id bigint NOT NULL REFERENCES note(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (note_id, pos)
);

COMMENT ON TABLE note_also_ids IS 'Note: ещё метки';
COMMENT ON COLUMN note_also_ids.value IS 'ещё метки';
COMMENT ON COLUMN note_also_ids.note_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN note_also_ids.pos IS 'порядок в списке';
COMMENT ON COLUMN note_also_ids.created_at IS 'когда строка создана';
COMMENT ON COLUMN note_also_ids.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS tag (
  id text PRIMARY KEY,
  status text NOT NULL CONSTRAINT tag_status_check CHECK (status IN ('Active')),
  title text NOT NULL,
  parent_id text,
  look_id bigint NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE tag IS 'Метка: удаляется из базы физически. Код задаёт сотрудник — после удаления он снова свободен.';
COMMENT ON COLUMN tag.id IS 'id';
COMMENT ON COLUMN tag.status IS 'status';
COMMENT ON COLUMN tag.title IS 'название';
COMMENT ON COLUMN tag.parent_id IS 'входит в';
COMMENT ON COLUMN tag.look_id IS 'строка части tag_look';
COMMENT ON COLUMN tag.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN tag.created_at IS 'когда строка создана';
COMMENT ON COLUMN tag.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS tag_look (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  color text NOT NULL,
  hint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE tag_look IS 'Tag: tag_look';
COMMENT ON COLUMN tag_look.color IS 'цвет';
COMMENT ON COLUMN tag_look.hint IS 'подсказка';
COMMENT ON COLUMN tag_look.id IS 'номер строки части';
COMMENT ON COLUMN tag_look.created_at IS 'когда строка создана';
COMMENT ON COLUMN tag_look.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS tag_words (
  tag_id text NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tag_id, pos)
);

COMMENT ON TABLE tag_words IS 'Tag: слова';
COMMENT ON COLUMN tag_words.value IS 'слова';
COMMENT ON COLUMN tag_words.tag_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN tag_words.pos IS 'порядок в списке';
COMMENT ON COLUMN tag_words.created_at IS 'когда строка создана';
COMMENT ON COLUMN tag_words.updated_at IS 'когда строка изменена';

CREATE UNIQUE INDEX IF NOT EXISTS uidx_tag_title ON tag (title);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_tag_look_id ON tag (look_id);

DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('note') AND conname = 'note_tag_id_fkey') THEN
    ALTER TABLE note ADD CONSTRAINT note_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES tag(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('note_also_ids') AND conname = 'note_also_ids_value_fkey') THEN
    ALTER TABLE note_also_ids ADD CONSTRAINT note_also_ids_value_fkey FOREIGN KEY (value) REFERENCES tag(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('tag') AND conname = 'tag_parent_id_fkey') THEN
    ALTER TABLE tag ADD CONSTRAINT tag_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES tag(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('tag') AND conname = 'tag_look_id_fkey') THEN
    ALTER TABLE tag ADD CONSTRAINT tag_look_id_fkey FOREIGN KEY (look_id) REFERENCES tag_look(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;

CREATE INDEX IF NOT EXISTS idx_note_tag_id ON note (tag_id);
CREATE INDEX IF NOT EXISTS idx_note_also_ids_value ON note_also_ids (value);
CREATE INDEX IF NOT EXISTS idx_tag_parent_id ON tag (parent_id);

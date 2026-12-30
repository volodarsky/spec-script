-- Миграция 0037: shelves. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE TABLE IF NOT EXISTS box (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT box_status_check CHECK (status IN ('Placed')),
  label text NOT NULL,
  shelf_id bigint NOT NULL,
  spare_id bigint,
  outer_id bigint,
  row_version bigint NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE box IS 'Коробка: ссылается на полки обычной, необязательной ссылкой, списком и из вложения; на другую коробку — внутри которой стоит.';
COMMENT ON COLUMN box.id IS 'id';
COMMENT ON COLUMN box.status IS 'status';
COMMENT ON COLUMN box.label IS 'надпись';
COMMENT ON COLUMN box.shelf_id IS 'полка';
COMMENT ON COLUMN box.spare_id IS 'запасная полка';
COMMENT ON COLUMN box.outer_id IS 'внутри коробки';
COMMENT ON COLUMN box.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN box.deleted_at IS 'когда запись удалена; пусто — не удалена';
COMMENT ON COLUMN box.created_at IS 'когда строка создана';
COMMENT ON COLUMN box.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS box_near_ids (
  box_id bigint NOT NULL REFERENCES box(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  value bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (box_id, pos)
);

COMMENT ON TABLE box_near_ids IS 'Box: соседние полки';
COMMENT ON COLUMN box_near_ids.value IS 'соседние полки';
COMMENT ON COLUMN box_near_ids.box_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN box_near_ids.pos IS 'порядок в списке';
COMMENT ON COLUMN box_near_ids.created_at IS 'когда строка создана';
COMMENT ON COLUMN box_near_ids.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS box_items (
  box_id bigint NOT NULL REFERENCES box(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  title text NOT NULL,
  copy_shelf_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (box_id, pos)
);

COMMENT ON TABLE box_items IS 'Box: вложения';
COMMENT ON COLUMN box_items.title IS 'что';
COMMENT ON COLUMN box_items.copy_shelf_id IS 'полка с копией';
COMMENT ON COLUMN box_items.box_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN box_items.pos IS 'порядок в списке';
COMMENT ON COLUMN box_items.created_at IS 'когда строка создана';
COMMENT ON COLUMN box_items.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS shelf (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT shelf_status_check CHECK (status IN ('Active', 'Closed')),
  name text NOT NULL,
  room text NOT NULL,
  place text NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE shelf IS 'Полка архива: её можно удалить, пока на ней не стоят коробки.';
COMMENT ON COLUMN shelf.id IS 'id';
COMMENT ON COLUMN shelf.status IS 'status';
COMMENT ON COLUMN shelf.name IS 'название';
COMMENT ON COLUMN shelf.room IS 'комната';
COMMENT ON COLUMN shelf.place IS 'место';
COMMENT ON COLUMN shelf.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN shelf.deleted_at IS 'когда запись удалена; пусто — не удалена';
COMMENT ON COLUMN shelf.created_at IS 'когда строка создана';
COMMENT ON COLUMN shelf.updated_at IS 'когда строка изменена';

CREATE UNIQUE INDEX IF NOT EXISTS unique_partial_index_of_the_table_shelf_on_room_place ON shelf (room, place) WHERE (place <> '') AND deleted_at IS NULL;

DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('box') AND conname = 'box_shelf_id_fkey') THEN
    ALTER TABLE box ADD CONSTRAINT box_shelf_id_fkey FOREIGN KEY (shelf_id) REFERENCES shelf(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('box') AND conname = 'box_spare_id_fkey') THEN
    ALTER TABLE box ADD CONSTRAINT box_spare_id_fkey FOREIGN KEY (spare_id) REFERENCES shelf(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('box') AND conname = 'box_outer_id_fkey') THEN
    ALTER TABLE box ADD CONSTRAINT box_outer_id_fkey FOREIGN KEY (outer_id) REFERENCES box(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('box_near_ids') AND conname = 'box_near_ids_value_fkey') THEN
    ALTER TABLE box_near_ids ADD CONSTRAINT box_near_ids_value_fkey FOREIGN KEY (value) REFERENCES shelf(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;

CREATE INDEX IF NOT EXISTS idx_box_shelf_id ON box (shelf_id);
CREATE INDEX IF NOT EXISTS idx_box_spare_id ON box (spare_id);
CREATE INDEX IF NOT EXISTS idx_box_outer_id ON box (outer_id);
CREATE INDEX IF NOT EXISTS idx_box_near_ids_value ON box_near_ids (value);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_shelf_name ON shelf (name) WHERE deleted_at IS NULL;

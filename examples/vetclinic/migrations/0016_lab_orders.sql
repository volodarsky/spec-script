-- Миграция 0016: lab_orders. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE TABLE IF NOT EXISTS lab_order (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT lab_order_status_check CHECK (status IN ('Waiting', 'Unclear', 'Accepted', 'Receiving', 'Ready', 'Reviewed', 'Rejected', 'Cancelled')),
  visit_id bigint NOT NULL,
  clinic_id text NOT NULL,
  pet_id bigint NOT NULL,
  owner_id bigint NOT NULL,
  vet_id bigint NOT NULL,
  service_code text NOT NULL,
  submitted_at timestamptz NOT NULL,
  unclear_reason text,
  lab_number text,
  reject_reason text,
  result_id text,
  result_file_id text,
  result_file_name text,
  result_content_type text,
  result_size bigint,
  result_added_at timestamptz,
  reviewed_by bigint,
  reviewed_at timestamptz,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE lab_order IS 'Направление на анализ. Направление на анализ, который делает внешняя лаборатория: заявка, её номер там и результат — PDF.';
COMMENT ON COLUMN lab_order.id IS 'направление';
COMMENT ON COLUMN lab_order.status IS 'статус';
COMMENT ON COLUMN lab_order.visit_id IS 'приём';
COMMENT ON COLUMN lab_order.clinic_id IS 'филиал';
COMMENT ON COLUMN lab_order.pet_id IS 'питомец';
COMMENT ON COLUMN lab_order.owner_id IS 'владелец';
COMMENT ON COLUMN lab_order.vet_id IS 'врач приёма. Врач, который ведёт приём: ему сообщают об отказе, неизвестном исходе и результате.';
COMMENT ON COLUMN lab_order.service_code IS 'анализ';
COMMENT ON COLUMN lab_order.submitted_at IS 'отправить с. Когда заявку решили отправить: направление врача или «отправить снова».';
COMMENT ON COLUMN lab_order.unclear_reason IS 'почему исход неизвестен';
COMMENT ON COLUMN lab_order.lab_number IS 'номер в лаборатории';
COMMENT ON COLUMN lab_order.reject_reason IS 'причина отказа';
COMMENT ON COLUMN lab_order.result_id IS 'номер результата';
COMMENT ON COLUMN lab_order.result_file_id IS 'файл';
COMMENT ON COLUMN lab_order.result_file_name IS 'имя файла';
COMMENT ON COLUMN lab_order.result_content_type IS 'вид';
COMMENT ON COLUMN lab_order.result_size IS 'размер. В байтах.';
COMMENT ON COLUMN lab_order.result_added_at IS 'приложен';
COMMENT ON COLUMN lab_order.reviewed_by IS 'просмотрел';
COMMENT ON COLUMN lab_order.reviewed_at IS 'просмотрен';
COMMENT ON COLUMN lab_order.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN lab_order.created_at IS 'когда строка создана';
COMMENT ON COLUMN lab_order.updated_at IS 'когда строка изменена';

ALTER TABLE dict_service ADD COLUMN IF NOT EXISTS lab_test boolean;

COMMENT ON COLUMN dict_service.lab_test IS 'делает лаборатория. Анализ, который делает внешняя лаборатория: в приёме его отмечают направлением. Не указано — обычная услуга.';

CREATE OR REPLACE FUNCTION specscript_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'записи таблицы % не удаляются (@noDelete)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;

DROP TRIGGER IF EXISTS specscript_no_delete ON lab_order;

CREATE TRIGGER specscript_no_delete BEFORE DELETE ON lab_order FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();

DROP TRIGGER IF EXISTS specscript_no_truncate ON lab_order;

CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON lab_order FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();

DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('lab_order') AND conname = 'lab_order_visit_id_fk') THEN
    ALTER TABLE lab_order ADD CONSTRAINT lab_order_visit_id_fk FOREIGN KEY (visit_id) REFERENCES visit(id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('lab_order') AND conname = 'lab_order_clinic_id_fk') THEN
    ALTER TABLE lab_order ADD CONSTRAINT lab_order_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('lab_order') AND conname = 'lab_order_pet_id_fk') THEN
    ALTER TABLE lab_order ADD CONSTRAINT lab_order_pet_id_fk FOREIGN KEY (pet_id) REFERENCES pet(id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('lab_order') AND conname = 'lab_order_owner_id_fk') THEN
    ALTER TABLE lab_order ADD CONSTRAINT lab_order_owner_id_fk FOREIGN KEY (owner_id) REFERENCES owner(id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('lab_order') AND conname = 'lab_order_vet_id_fk') THEN
    ALTER TABLE lab_order ADD CONSTRAINT lab_order_vet_id_fk FOREIGN KEY (vet_id) REFERENCES staff(id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('lab_order') AND conname = 'lab_order_service_code_fk') THEN
    ALTER TABLE lab_order ADD CONSTRAINT lab_order_service_code_fk FOREIGN KEY (service_code) REFERENCES dict_service(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('lab_order') AND conname = 'lab_order_reviewed_by_fk') THEN
    ALTER TABLE lab_order ADD CONSTRAINT lab_order_reviewed_by_fk FOREIGN KEY (reviewed_by) REFERENCES staff(id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;

CREATE INDEX IF NOT EXISTS lab_order_visit_id_idx ON lab_order (visit_id);
CREATE INDEX IF NOT EXISTS lab_order_clinic_id_idx ON lab_order (clinic_id);
CREATE INDEX IF NOT EXISTS lab_order_pet_id_idx ON lab_order (pet_id);
CREATE INDEX IF NOT EXISTS lab_order_owner_id_idx ON lab_order (owner_id);
CREATE INDEX IF NOT EXISTS lab_order_vet_id_idx ON lab_order (vet_id);
CREATE INDEX IF NOT EXISTS lab_order_service_code_idx ON lab_order (service_code);
CREATE INDEX IF NOT EXISTS lab_order_reviewed_by_idx ON lab_order (reviewed_by);

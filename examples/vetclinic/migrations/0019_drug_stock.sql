-- Миграция 0019: drug_stock. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE TABLE IF NOT EXISTS dict_drug (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  unit text NOT NULL,
  price bigint NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE dict_drug IS 'Препарат. Препарат, который дают на приёме. Цена — за единицу: мл, шт. Код — латиницей: meloxicam, ketamine.';
COMMENT ON COLUMN dict_drug.code IS 'код';
COMMENT ON COLUMN dict_drug.is_active IS 'действует';
COMMENT ON COLUMN dict_drug.title IS 'название';
COMMENT ON COLUMN dict_drug.sort_order IS 'порядок';
COMMENT ON COLUMN dict_drug.description IS 'описание';
COMMENT ON COLUMN dict_drug.valid_from IS 'действует с';
COMMENT ON COLUMN dict_drug.valid_to IS 'действует по';
COMMENT ON COLUMN dict_drug.unit IS 'единица';
COMMENT ON COLUMN dict_drug.price IS 'цена за единицу, коп.';
COMMENT ON COLUMN dict_drug.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_drug.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_drug.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS drug_batch (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT drug_batch_status_check CHECK (status IN ('InStock', 'Exhausted', 'Expired', 'WrittenOff')),
  stock_id text NOT NULL,
  clinic_id text NOT NULL,
  drug_code text NOT NULL,
  number text NOT NULL,
  expires_on date NOT NULL,
  received bigint NOT NULL,
  "left" bigint NOT NULL,
  received_at timestamptz NOT NULL,
  written_off bigint,
  write_off_reason text,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE drug_batch IS 'Партия препарата. Партия препарата: номер, срок годности и остаток. В последний день срока ещё годна, на следующий — нет.';
COMMENT ON COLUMN drug_batch.id IS 'партия';
COMMENT ON COLUMN drug_batch.status IS 'статус';
COMMENT ON COLUMN drug_batch.stock_id IS 'препарат на складе';
COMMENT ON COLUMN drug_batch.clinic_id IS 'филиал';
COMMENT ON COLUMN drug_batch.drug_code IS 'препарат';
COMMENT ON COLUMN drug_batch.number IS 'номер партии';
COMMENT ON COLUMN drug_batch.expires_on IS 'годна до';
COMMENT ON COLUMN drug_batch.received IS 'принято; хранится целым: значение × 100';
COMMENT ON COLUMN drug_batch."left" IS 'остаток; хранится целым: значение × 100';
COMMENT ON COLUMN drug_batch.received_at IS 'принята';
COMMENT ON COLUMN drug_batch.written_off IS 'списано; хранится целым: значение × 100';
COMMENT ON COLUMN drug_batch.write_off_reason IS 'причина списания';
COMMENT ON COLUMN drug_batch.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN drug_batch.created_at IS 'когда строка создана';
COMMENT ON COLUMN drug_batch.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS drug_stock (
  code text PRIMARY KEY,
  status text NOT NULL CONSTRAINT drug_stock_status_check CHECK (status IN ('Open')),
  clinic_id text NOT NULL,
  drug_code text NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE drug_stock IS 'Препарат на складе. Препарат на складе филиала. Появляется с первой партией; остаток — в партиях. Выдачи одного препарата в филиале идут по очереди через эту запись, поэтому последнюю ампулу получает только один.';
COMMENT ON COLUMN drug_stock.code IS 'препарат на складе. Код филиала и код препарата: msk_center:meloxicam.';
COMMENT ON COLUMN drug_stock.status IS 'статус';
COMMENT ON COLUMN drug_stock.clinic_id IS 'филиал';
COMMENT ON COLUMN drug_stock.drug_code IS 'препарат';
COMMENT ON COLUMN drug_stock.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN drug_stock.created_at IS 'когда строка создана';
COMMENT ON COLUMN drug_stock.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS drug_issue (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT drug_issue_status_check CHECK (status IN ('Issued', 'Returned')),
  visit_id bigint NOT NULL,
  clinic_id text NOT NULL,
  stock_id text NOT NULL,
  batch_id bigint NOT NULL,
  quantity bigint NOT NULL,
  issued_at timestamptz NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE drug_issue IS 'Выдача из партии. Сколько взято из одной партии на одном приёме: по этим записям препарат возвращают в те же партии.';
COMMENT ON COLUMN drug_issue.id IS 'выдача';
COMMENT ON COLUMN drug_issue.status IS 'статус';
COMMENT ON COLUMN drug_issue.visit_id IS 'приём';
COMMENT ON COLUMN drug_issue.clinic_id IS 'филиал';
COMMENT ON COLUMN drug_issue.stock_id IS 'препарат на складе';
COMMENT ON COLUMN drug_issue.batch_id IS 'партия';
COMMENT ON COLUMN drug_issue.quantity IS 'количество; хранится целым: значение × 100';
COMMENT ON COLUMN drug_issue.issued_at IS 'выдано';
COMMENT ON COLUMN drug_issue.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN drug_issue.created_at IS 'когда строка создана';
COMMENT ON COLUMN drug_issue.updated_at IS 'когда строка изменена';

CREATE TABLE IF NOT EXISTS visit_drugs (
  visit_id bigint NOT NULL REFERENCES visit(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  stock_id text NOT NULL,
  drug_code text NOT NULL,
  title text NOT NULL,
  quantity bigint NOT NULL,
  price bigint NOT NULL,
  cost bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_id, pos)
);

COMMENT ON TABLE visit_drugs IS 'Приём: препараты';
COMMENT ON COLUMN visit_drugs.stock_id IS 'препарат на складе';
COMMENT ON COLUMN visit_drugs.drug_code IS 'код препарата';
COMMENT ON COLUMN visit_drugs.title IS 'препарат';
COMMENT ON COLUMN visit_drugs.quantity IS 'количество; хранится целым: значение × 100';
COMMENT ON COLUMN visit_drugs.price IS 'цена за единицу, коп.';
COMMENT ON COLUMN visit_drugs.cost IS 'стоимость, коп.';
COMMENT ON COLUMN visit_drugs.visit_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN visit_drugs.pos IS 'порядок в списке';
COMMENT ON COLUMN visit_drugs.created_at IS 'когда строка создана';
COMMENT ON COLUMN visit_drugs.updated_at IS 'когда строка изменена';

ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS quantity bigint;

COMMENT ON TABLE invoice IS 'Счёт. Счёт владельцу за приём — по услугам прейскуранта и препаратам, отмеченным на приёме, без скидок. Оплачивают частями: наличными, картой, страховкой (один раз на счёт). Наличными и картой можно внести до 100 ₽ сверх остатка — в счёт идёт только остаток; страховка — не больше остатка. Номер — «СЧ-год-номер», наружу — UUID.';
COMMENT ON COLUMN invoice_lines.service_code IS 'услуга или препарат. Код услуги или препарата.';
COMMENT ON COLUMN invoice_lines.quantity IS 'количество. Сколько препарата дали; у услуги — пусто. Цена строки — за всё количество.; хранится целым: значение × 100';

CREATE OR REPLACE FUNCTION specscript_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'записи таблицы % не удаляются (@noDelete)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;

DROP TRIGGER IF EXISTS specscript_no_delete ON dict_drug;

CREATE TRIGGER specscript_no_delete BEFORE DELETE ON dict_drug FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();

DROP TRIGGER IF EXISTS specscript_no_truncate ON dict_drug;

CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON dict_drug FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();

CREATE OR REPLACE FUNCTION specscript_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'записи таблицы % не удаляются (@noDelete)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;

DROP TRIGGER IF EXISTS specscript_no_delete ON drug_batch;

CREATE TRIGGER specscript_no_delete BEFORE DELETE ON drug_batch FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();

DROP TRIGGER IF EXISTS specscript_no_truncate ON drug_batch;

CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON drug_batch FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();

CREATE OR REPLACE FUNCTION specscript_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'записи таблицы % не удаляются (@noDelete)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;

DROP TRIGGER IF EXISTS specscript_no_delete ON drug_stock;

CREATE TRIGGER specscript_no_delete BEFORE DELETE ON drug_stock FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();

DROP TRIGGER IF EXISTS specscript_no_truncate ON drug_stock;

CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON drug_stock FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();

CREATE OR REPLACE FUNCTION specscript_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'записи таблицы % не удаляются (@noDelete)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;

DROP TRIGGER IF EXISTS specscript_no_delete ON drug_issue;

CREATE TRIGGER specscript_no_delete BEFORE DELETE ON drug_issue FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();

DROP TRIGGER IF EXISTS specscript_no_truncate ON drug_issue;

CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON drug_issue FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();

CREATE UNIQUE INDEX IF NOT EXISTS drug_batch_stock_id_number_key ON drug_batch (stock_id, number);
CREATE UNIQUE INDEX IF NOT EXISTS drug_stock_clinic_id_drug_code_key ON drug_stock (clinic_id, drug_code);

DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_batch') AND conname = 'drug_batch_stock_id_fk') THEN
    ALTER TABLE drug_batch ADD CONSTRAINT drug_batch_stock_id_fk FOREIGN KEY (stock_id) REFERENCES drug_stock(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_batch') AND conname = 'drug_batch_clinic_id_fk') THEN
    ALTER TABLE drug_batch ADD CONSTRAINT drug_batch_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_batch') AND conname = 'drug_batch_drug_code_fk') THEN
    ALTER TABLE drug_batch ADD CONSTRAINT drug_batch_drug_code_fk FOREIGN KEY (drug_code) REFERENCES dict_drug(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_stock') AND conname = 'drug_stock_clinic_id_fk') THEN
    ALTER TABLE drug_stock ADD CONSTRAINT drug_stock_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_stock') AND conname = 'drug_stock_drug_code_fk') THEN
    ALTER TABLE drug_stock ADD CONSTRAINT drug_stock_drug_code_fk FOREIGN KEY (drug_code) REFERENCES dict_drug(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_issue') AND conname = 'drug_issue_visit_id_fk') THEN
    ALTER TABLE drug_issue ADD CONSTRAINT drug_issue_visit_id_fk FOREIGN KEY (visit_id) REFERENCES visit(id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_issue') AND conname = 'drug_issue_clinic_id_fk') THEN
    ALTER TABLE drug_issue ADD CONSTRAINT drug_issue_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_issue') AND conname = 'drug_issue_stock_id_fk') THEN
    ALTER TABLE drug_issue ADD CONSTRAINT drug_issue_stock_id_fk FOREIGN KEY (stock_id) REFERENCES drug_stock(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;
DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('drug_issue') AND conname = 'drug_issue_batch_id_fk') THEN
    ALTER TABLE drug_issue ADD CONSTRAINT drug_issue_batch_id_fk FOREIGN KEY (batch_id) REFERENCES drug_batch(id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;

CREATE INDEX IF NOT EXISTS drug_batch_clinic_id_idx ON drug_batch (clinic_id);
CREATE INDEX IF NOT EXISTS drug_batch_drug_code_idx ON drug_batch (drug_code);
CREATE INDEX IF NOT EXISTS drug_stock_drug_code_idx ON drug_stock (drug_code);
CREATE INDEX IF NOT EXISTS drug_issue_visit_id_idx ON drug_issue (visit_id);
CREATE INDEX IF NOT EXISTS drug_issue_clinic_id_idx ON drug_issue (clinic_id);
CREATE INDEX IF NOT EXISTS drug_issue_stock_id_idx ON drug_issue (stock_id);
CREATE INDEX IF NOT EXISTS drug_issue_batch_id_idx ON drug_issue (batch_id);

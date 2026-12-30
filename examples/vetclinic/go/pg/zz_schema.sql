-- Сгенерировано из out/model.ir.json + profile.yaml. Не редактировать.
-- Полная схема для новой базы; существующая обновляется миграциями (migrations/, specscript evolve).

CREATE TABLE dict_breed (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  species text NOT NULL CONSTRAINT dict_breed_species_check CHECK (species IN ('Dog', 'Cat', 'Bird', 'Rodent')),
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dict_breed IS 'Порода. Порода: значения добавляет администратор сети. Код — латиницей: labrador, maine_coon.';
COMMENT ON COLUMN dict_breed.code IS 'код';
COMMENT ON COLUMN dict_breed.is_active IS 'действует';
COMMENT ON COLUMN dict_breed.title IS 'название';
COMMENT ON COLUMN dict_breed.sort_order IS 'порядок';
COMMENT ON COLUMN dict_breed.description IS 'описание';
COMMENT ON COLUMN dict_breed.valid_from IS 'действует с';
COMMENT ON COLUMN dict_breed.valid_to IS 'действует по';
COMMENT ON COLUMN dict_breed.species IS 'вид животного. Для какого вида животного порода.';
COMMENT ON COLUMN dict_breed.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_breed.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_breed.updated_at IS 'когда строка изменена';
CREATE INDEX dict_breed_species_idx ON dict_breed (species);

CREATE TABLE dict_service (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  price bigint NOT NULL,
  needs_consent boolean,
  lab_test boolean,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dict_service IS 'Услуга. Позиция прейскуранта — услуга клиники: осмотр, прививка, анализ. Цена — в копейках.';
COMMENT ON COLUMN dict_service.code IS 'код';
COMMENT ON COLUMN dict_service.is_active IS 'действует';
COMMENT ON COLUMN dict_service.title IS 'название';
COMMENT ON COLUMN dict_service.sort_order IS 'порядок';
COMMENT ON COLUMN dict_service.description IS 'описание';
COMMENT ON COLUMN dict_service.valid_from IS 'действует с';
COMMENT ON COLUMN dict_service.valid_to IS 'действует по';
COMMENT ON COLUMN dict_service.price IS 'цена, коп.';
COMMENT ON COLUMN dict_service.needs_consent IS 'нужно согласие. Операция: без подписанного согласия владельца её в приёме не отметить. Не указано — согласие не нужно.';
COMMENT ON COLUMN dict_service.lab_test IS 'делает лаборатория. Анализ, который делает внешняя лаборатория: в приёме его отмечают направлением. Не указано — обычная услуга.';
COMMENT ON COLUMN dict_service.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_service.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_service.updated_at IS 'когда строка изменена';

CREATE TABLE dict_diagnosis (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dict_diagnosis IS 'Диагноз. Диагноз — значения добавляет администратор сети. Код — латиницей: otitis, dermatitis.';
COMMENT ON COLUMN dict_diagnosis.code IS 'код';
COMMENT ON COLUMN dict_diagnosis.is_active IS 'действует';
COMMENT ON COLUMN dict_diagnosis.title IS 'название';
COMMENT ON COLUMN dict_diagnosis.sort_order IS 'порядок';
COMMENT ON COLUMN dict_diagnosis.description IS 'описание';
COMMENT ON COLUMN dict_diagnosis.valid_from IS 'действует с';
COMMENT ON COLUMN dict_diagnosis.valid_to IS 'действует по';
COMMENT ON COLUMN dict_diagnosis.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_diagnosis.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_diagnosis.updated_at IS 'когда строка изменена';

CREATE TABLE dict_vaccine (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dict_vaccine IS 'Вакцина. Вакцина — значения добавляет администратор сети. Код — латиницей: rabies, dhpp.';
COMMENT ON COLUMN dict_vaccine.code IS 'код';
COMMENT ON COLUMN dict_vaccine.is_active IS 'действует';
COMMENT ON COLUMN dict_vaccine.title IS 'название';
COMMENT ON COLUMN dict_vaccine.sort_order IS 'порядок';
COMMENT ON COLUMN dict_vaccine.description IS 'описание';
COMMENT ON COLUMN dict_vaccine.valid_from IS 'действует с';
COMMENT ON COLUMN dict_vaccine.valid_to IS 'действует по';
COMMENT ON COLUMN dict_vaccine.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_vaccine.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_vaccine.updated_at IS 'когда строка изменена';

CREATE TABLE dict_drug (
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

CREATE TABLE staff (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id text NOT NULL,
  status text NOT NULL CONSTRAINT staff_status_check CHECK (status IN ('Active', 'Dismissed')),
  name text NOT NULL,
  position text NOT NULL CONSTRAINT staff_position_check CHECK (position IN ('Vet', 'Nurse', 'Receptionist', 'Manager')),
  dismissed_on date,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE staff IS 'Сотрудник. Сотрудник сети. В системе — табельный номер; он же участник, который выполняет команды персонала (actor.id).';
COMMENT ON COLUMN staff.employee_id IS 'табельный номер. Табельный номер.';
COMMENT ON COLUMN staff.status IS 'статус';
COMMENT ON COLUMN staff.name IS 'ФИО';
COMMENT ON COLUMN staff.position IS 'должность';
COMMENT ON COLUMN staff.dismissed_on IS 'дата увольнения';
COMMENT ON COLUMN staff.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN staff.created_at IS 'когда строка создана';
COMMENT ON COLUMN staff.updated_at IS 'когда строка изменена';
CREATE OR REPLACE FUNCTION staff_key(u text) RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE k bigint;
BEGIN
  IF u IS NULL THEN RETURN NULL; END IF;
  SELECT id INTO k FROM staff WHERE employee_id = u;
  IF k IS NULL THEN RAISE EXCEPTION 'нет записи staff с employee_id %', u USING ERRCODE = 'foreign_key_violation'; END IF;
  RETURN k;
END
$$;
CREATE UNIQUE INDEX staff_employee_id_key ON staff (employee_id);

CREATE TABLE owner (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT owner_status_check CHECK (status IN ('Active', 'Blocked')),
  name text NOT NULL,
  phone text NOT NULL,
  email text,
  block_reason text,
  version bigint NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE owner IS 'Владелец. Владелец питомцев: контакты для записи и напоминаний. Владелец видит и меняет только свою запись.';
COMMENT ON COLUMN owner.id IS 'номер владельца';
COMMENT ON COLUMN owner.status IS 'статус';
COMMENT ON COLUMN owner.name IS 'ФИО';
COMMENT ON COLUMN owner.phone IS 'телефон. Телефон — по нему владельца находят в регистратуре; у двух владельцев одного номера не бывает.';
COMMENT ON COLUMN owner.email IS 'email';
COMMENT ON COLUMN owner.block_reason IS 'причина блокировки';
COMMENT ON COLUMN owner.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN owner.deleted_at IS 'когда запись удалена; пусто — не удалена';
COMMENT ON COLUMN owner.created_at IS 'когда строка создана';
COMMENT ON COLUMN owner.updated_at IS 'когда строка изменена';
CREATE UNIQUE INDEX owner_phone_key ON owner (phone) WHERE deleted_at IS NULL;

CREATE TABLE invoice (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  external_uuid uuid NOT NULL,
  status text NOT NULL CONSTRAINT invoice_status_check CHECK (status IN ('Issued', 'PartiallyPaid', 'Paid', 'Cancelled', 'Refunded')),
  number text NOT NULL,
  visit_id bigint NOT NULL,
  clinic_id text NOT NULL,
  pet_id bigint NOT NULL,
  owner_id bigint NOT NULL,
  total bigint NOT NULL,
  paid bigint NOT NULL,
  issued_at timestamptz NOT NULL,
  insurance_policy text,
  cancel_reason text,
  refund_reason text,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE invoice IS 'Счёт. Счёт владельцу за приём — по услугам прейскуранта и препаратам, отмеченным на приёме, без скидок. Оплачивают частями: наличными, картой, страховкой (один раз на счёт). Наличными и картой можно внести до 100 ₽ сверх остатка — в счёт идёт только остаток; страховка — не больше остатка. Номер — «СЧ-год-номер», наружу — UUID.';
COMMENT ON COLUMN invoice.external_uuid IS 'внешний идентификатор (UUIDv7): его получают другие системы';
COMMENT ON COLUMN invoice.status IS 'статус';
COMMENT ON COLUMN invoice.number IS 'номер';
COMMENT ON COLUMN invoice.visit_id IS 'приём';
COMMENT ON COLUMN invoice.clinic_id IS 'филиал';
COMMENT ON COLUMN invoice.pet_id IS 'питомец';
COMMENT ON COLUMN invoice.owner_id IS 'владелец';
COMMENT ON COLUMN invoice.total IS 'сумма, коп.';
COMMENT ON COLUMN invoice.paid IS 'оплачено, коп.';
COMMENT ON COLUMN invoice.issued_at IS 'выставлен';
COMMENT ON COLUMN invoice.insurance_policy IS 'страховой полис';
COMMENT ON COLUMN invoice.cancel_reason IS 'причина отмены';
COMMENT ON COLUMN invoice.refund_reason IS 'причина возврата';
COMMENT ON COLUMN invoice.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN invoice.created_at IS 'когда строка создана';
COMMENT ON COLUMN invoice.updated_at IS 'когда строка изменена';
CREATE OR REPLACE FUNCTION invoice_key(u uuid) RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE k bigint;
BEGIN
  IF u IS NULL THEN RETURN NULL; END IF;
  SELECT id INTO k FROM invoice WHERE external_uuid = u;
  IF k IS NULL THEN RAISE EXCEPTION 'нет записи invoice с external_uuid %', u USING ERRCODE = 'foreign_key_violation'; END IF;
  RETURN k;
END
$$;
CREATE INDEX invoice_visit_id_idx ON invoice (visit_id);
CREATE INDEX invoice_clinic_id_idx ON invoice (clinic_id);
CREATE INDEX invoice_pet_id_idx ON invoice (pet_id);
CREATE INDEX invoice_owner_id_idx ON invoice (owner_id);
CREATE UNIQUE INDEX invoice_external_uuid_key ON invoice (external_uuid);
CREATE UNIQUE INDEX invoice_number_key ON invoice (number);
CREATE SEQUENCE invoice_number_seq OWNED BY invoice.number;

CREATE TABLE invoice_lines (
  invoice_id bigint NOT NULL REFERENCES invoice(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  service_code text NOT NULL,
  title text NOT NULL,
  price bigint NOT NULL,
  quantity bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invoice_id, pos)
);
COMMENT ON TABLE invoice_lines IS 'Счёт: строки';
COMMENT ON COLUMN invoice_lines.service_code IS 'услуга или препарат. Код услуги или препарата.';
COMMENT ON COLUMN invoice_lines.title IS 'название';
COMMENT ON COLUMN invoice_lines.price IS 'цена, коп.';
COMMENT ON COLUMN invoice_lines.quantity IS 'количество. Сколько препарата дали; у услуги — пусто. Цена строки — за всё количество.; хранится целым: значение × 100';
COMMENT ON COLUMN invoice_lines.invoice_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN invoice_lines.pos IS 'порядок в списке';
COMMENT ON COLUMN invoice_lines.created_at IS 'когда строка создана';
COMMENT ON COLUMN invoice_lines.updated_at IS 'когда строка изменена';

CREATE TABLE invoice_payments (
  invoice_id bigint NOT NULL REFERENCES invoice(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  method text NOT NULL CONSTRAINT invoice_payments_method_check CHECK (method IN ('Cash', 'Card', 'Insurance')),
  amount bigint NOT NULL,
  paid_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (invoice_id, pos)
);
COMMENT ON TABLE invoice_payments IS 'Счёт: платежи';
COMMENT ON COLUMN invoice_payments.method IS 'способ';
COMMENT ON COLUMN invoice_payments.amount IS 'сумма, коп.';
COMMENT ON COLUMN invoice_payments.paid_at IS 'когда';
COMMENT ON COLUMN invoice_payments.invoice_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN invoice_payments.pos IS 'порядок в списке';
COMMENT ON COLUMN invoice_payments.created_at IS 'когда строка создана';
COMMENT ON COLUMN invoice_payments.updated_at IS 'когда строка изменена';

CREATE TABLE drug_batch (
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
CREATE INDEX drug_batch_clinic_id_idx ON drug_batch (clinic_id);
CREATE INDEX drug_batch_drug_code_idx ON drug_batch (drug_code);
CREATE UNIQUE INDEX drug_batch_stock_id_number_key ON drug_batch (stock_id, number);

CREATE TABLE drug_stock (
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
CREATE INDEX drug_stock_drug_code_idx ON drug_stock (drug_code);
CREATE UNIQUE INDEX drug_stock_clinic_id_drug_code_key ON drug_stock (clinic_id, drug_code);

CREATE TABLE drug_issue (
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
CREATE INDEX drug_issue_visit_id_idx ON drug_issue (visit_id);
CREATE INDEX drug_issue_clinic_id_idx ON drug_issue (clinic_id);
CREATE INDEX drug_issue_stock_id_idx ON drug_issue (stock_id);
CREATE INDEX drug_issue_batch_id_idx ON drug_issue (batch_id);

CREATE TABLE visit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT visit_status_check CHECK (status IN ('InProgress', 'Completed')),
  appointment_id bigint NOT NULL,
  clinic_id text NOT NULL,
  pet_id bigint NOT NULL,
  owner_id bigint NOT NULL,
  vet_id bigint NOT NULL,
  started_at timestamptz NOT NULL,
  examination text,
  diagnosis_code text,
  consent_file_id text,
  consent_file_name text,
  consent_content_type text,
  consent_size bigint,
  consent_added_at timestamptz,
  completed_at timestamptz,
  invoice_id bigint,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE visit IS 'Приём. Приём пришедшего питомца: осмотр, диагноз, назначения, оказанные услуги и прививки. Начинает его врач филиала из записи; завершает — тоже врач филиала, после осмотра: запись на приём тогда завершается.';
COMMENT ON COLUMN visit.id IS 'приём';
COMMENT ON COLUMN visit.status IS 'статус';
COMMENT ON COLUMN visit.appointment_id IS 'запись';
COMMENT ON COLUMN visit.clinic_id IS 'филиал';
COMMENT ON COLUMN visit.pet_id IS 'питомец';
COMMENT ON COLUMN visit.owner_id IS 'владелец';
COMMENT ON COLUMN visit.vet_id IS 'врач';
COMMENT ON COLUMN visit.started_at IS 'начат';
COMMENT ON COLUMN visit.examination IS 'осмотр. Что врач увидел на осмотре — свободным текстом.';
COMMENT ON COLUMN visit.diagnosis_code IS 'диагноз';
COMMENT ON COLUMN visit.consent_file_id IS 'файл';
COMMENT ON COLUMN visit.consent_file_name IS 'имя файла';
COMMENT ON COLUMN visit.consent_content_type IS 'вид';
COMMENT ON COLUMN visit.consent_size IS 'размер. В байтах.';
COMMENT ON COLUMN visit.consent_added_at IS 'приложен';
COMMENT ON COLUMN visit.completed_at IS 'завершён';
COMMENT ON COLUMN visit.invoice_id IS 'счёт';
COMMENT ON COLUMN visit.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN visit.created_at IS 'когда строка создана';
COMMENT ON COLUMN visit.updated_at IS 'когда строка изменена';
CREATE INDEX visit_appointment_id_idx ON visit (appointment_id);
CREATE INDEX visit_clinic_id_idx ON visit (clinic_id);
CREATE INDEX visit_pet_id_idx ON visit (pet_id);
CREATE INDEX visit_owner_id_idx ON visit (owner_id);
CREATE INDEX visit_vet_id_idx ON visit (vet_id);
CREATE INDEX visit_diagnosis_code_idx ON visit (diagnosis_code);
CREATE INDEX visit_invoice_id_idx ON visit (invoice_id);

CREATE TABLE visit_prescriptions (
  visit_id bigint NOT NULL REFERENCES visit(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  drug text NOT NULL,
  dosage text NOT NULL,
  days integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_id, pos)
);
COMMENT ON TABLE visit_prescriptions IS 'Приём: назначения';
COMMENT ON COLUMN visit_prescriptions.drug IS 'препарат';
COMMENT ON COLUMN visit_prescriptions.dosage IS 'как принимать';
COMMENT ON COLUMN visit_prescriptions.days IS 'дней';
COMMENT ON COLUMN visit_prescriptions.visit_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN visit_prescriptions.pos IS 'порядок в списке';
COMMENT ON COLUMN visit_prescriptions.created_at IS 'когда строка создана';
COMMENT ON COLUMN visit_prescriptions.updated_at IS 'когда строка изменена';

CREATE TABLE visit_service_codes (
  visit_id bigint NOT NULL REFERENCES visit(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_id, pos)
);
COMMENT ON TABLE visit_service_codes IS 'Приём: услуги';
COMMENT ON COLUMN visit_service_codes.value IS 'услуги. Услуги прейскуранта, оказанные на приёме: по ним выставляется счёт.';
COMMENT ON COLUMN visit_service_codes.visit_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN visit_service_codes.pos IS 'порядок в списке';
COMMENT ON COLUMN visit_service_codes.created_at IS 'когда строка создана';
COMMENT ON COLUMN visit_service_codes.updated_at IS 'когда строка изменена';

CREATE TABLE visit_drugs (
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

CREATE TABLE visit_vaccine_codes (
  visit_id bigint NOT NULL REFERENCES visit(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_id, pos)
);
COMMENT ON TABLE visit_vaccine_codes IS 'Приём: прививки';
COMMENT ON COLUMN visit_vaccine_codes.value IS 'прививки';
COMMENT ON COLUMN visit_vaccine_codes.visit_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN visit_vaccine_codes.pos IS 'порядок в списке';
COMMENT ON COLUMN visit_vaccine_codes.created_at IS 'когда строка создана';
COMMENT ON COLUMN visit_vaccine_codes.updated_at IS 'когда строка изменена';

CREATE TABLE visit_files (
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

CREATE TABLE vaccination (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT vaccination_status_check CHECK (status IN ('Active', 'Overdue', 'Renewed')),
  pet_id bigint NOT NULL,
  owner_id bigint NOT NULL,
  clinic_id text NOT NULL,
  visit_id bigint NOT NULL,
  vaccine_code text NOT NULL,
  given_on date NOT NULL,
  due_on date NOT NULL,
  reminded_soon_at timestamptz,
  reminded_due_at timestamptz,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE vaccination IS 'Прививка. Прививка питомца, сделанная на приёме. Срок следующей — дата прививки плюс интервал по виду животного (календарные дни). Владельцу напоминают за 7 дней до срока и в день срока.';
COMMENT ON COLUMN vaccination.id IS 'прививка';
COMMENT ON COLUMN vaccination.status IS 'статус';
COMMENT ON COLUMN vaccination.pet_id IS 'питомец';
COMMENT ON COLUMN vaccination.owner_id IS 'владелец';
COMMENT ON COLUMN vaccination.clinic_id IS 'филиал';
COMMENT ON COLUMN vaccination.visit_id IS 'приём';
COMMENT ON COLUMN vaccination.vaccine_code IS 'вакцина';
COMMENT ON COLUMN vaccination.given_on IS 'сделана';
COMMENT ON COLUMN vaccination.due_on IS 'срок следующей';
COMMENT ON COLUMN vaccination.reminded_soon_at IS 'напомнили за неделю';
COMMENT ON COLUMN vaccination.reminded_due_at IS 'напомнили в срок';
COMMENT ON COLUMN vaccination.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN vaccination.created_at IS 'когда строка создана';
COMMENT ON COLUMN vaccination.updated_at IS 'когда строка изменена';
CREATE INDEX vaccination_pet_id_idx ON vaccination (pet_id);
CREATE INDEX vaccination_owner_id_idx ON vaccination (owner_id);
CREATE INDEX vaccination_clinic_id_idx ON vaccination (clinic_id);
CREATE INDEX vaccination_visit_id_idx ON vaccination (visit_id);
CREATE INDEX vaccination_vaccine_code_idx ON vaccination (vaccine_code);

CREATE TABLE pet (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT pet_status_check CHECK (status IN ('Alive', 'Deceased')),
  owner_id bigint NOT NULL,
  name text NOT NULL,
  species text NOT NULL CONSTRAINT pet_species_check CHECK (species IN ('Dog', 'Cat', 'Bird', 'Rodent')),
  breed_code text,
  birth_date date,
  sex text NOT NULL CONSTRAINT pet_sex_check CHECK (sex IN ('Male', 'Female', 'Unknown')),
  chip_number text,
  extra jsonb NOT NULL,
  died_on date,
  allergies text[] NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE pet IS 'Питомец. Питомец владельца: вид, порода, чип, аллергии. Владелец видит только своих питомцев.';
COMMENT ON COLUMN pet.id IS 'номер питомца';
COMMENT ON COLUMN pet.status IS 'статус';
COMMENT ON COLUMN pet.owner_id IS 'владелец';
COMMENT ON COLUMN pet.name IS 'кличка';
COMMENT ON COLUMN pet.species IS 'вид. Вид животного: от него зависит интервал прививок.';
COMMENT ON COLUMN pet.breed_code IS 'порода';
COMMENT ON COLUMN pet.birth_date IS 'дата рождения';
COMMENT ON COLUMN pet.sex IS 'пол';
COMMENT ON COLUMN pet.chip_number IS 'номер чипа. Номер чипа (15 цифр): у двух питомцев одного номера не бывает.';
COMMENT ON COLUMN pet.extra IS 'дополнительные сведения. Поля, которые клиника добавляет сама (настраиваемые): прививочный паспорт, кличка на выставках и т. п.';
COMMENT ON COLUMN pet.died_on IS 'дата смерти';
COMMENT ON COLUMN pet.allergies IS 'аллергии. Аллергии со слов владельца и по результатам приёмов: на что — свободным текстом.';
COMMENT ON COLUMN pet.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN pet.deleted_at IS 'когда запись удалена; пусто — не удалена';
COMMENT ON COLUMN pet.created_at IS 'когда строка создана';
COMMENT ON COLUMN pet.updated_at IS 'когда строка изменена';
CREATE INDEX pet_owner_id_idx ON pet (owner_id);
CREATE INDEX pet_species_idx ON pet (species);
CREATE INDEX pet_breed_code_idx ON pet (breed_code);
CREATE UNIQUE INDEX pet_chip_number_key ON pet (chip_number) WHERE deleted_at IS NULL;

CREATE TABLE appointment (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT appointment_status_check CHECK (status IN ('Requested', 'Confirmed', 'CheckedIn', 'Completed', 'Cancelled', 'NoShow')),
  number text NOT NULL,
  clinic_id text NOT NULL,
  pet_id bigint NOT NULL,
  owner_id bigint NOT NULL,
  vet_id bigint NOT NULL,
  starts_at timestamptz NOT NULL,
  reason text NOT NULL,
  checked_in_at timestamptz,
  reminded_at timestamptz,
  cancel_reason text,
  visit_id bigint,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE appointment IS 'Запись на приём. Запись питомца на приём к врачу филиала. Номер — «ПР-год-номер». У врача на одно время — одна действующая запись. Владелец видит свои записи, персонал — записи своего филиала.';
COMMENT ON COLUMN appointment.id IS 'запись';
COMMENT ON COLUMN appointment.status IS 'статус';
COMMENT ON COLUMN appointment.number IS 'номер';
COMMENT ON COLUMN appointment.clinic_id IS 'филиал';
COMMENT ON COLUMN appointment.pet_id IS 'питомец';
COMMENT ON COLUMN appointment.owner_id IS 'владелец';
COMMENT ON COLUMN appointment.vet_id IS 'врач';
COMMENT ON COLUMN appointment.starts_at IS 'начало';
COMMENT ON COLUMN appointment.reason IS 'причина обращения';
COMMENT ON COLUMN appointment.checked_in_at IS 'пришёл в';
COMMENT ON COLUMN appointment.reminded_at IS 'напоминание отправлено';
COMMENT ON COLUMN appointment.cancel_reason IS 'причина отмены';
COMMENT ON COLUMN appointment.visit_id IS 'приём';
COMMENT ON COLUMN appointment.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN appointment.created_at IS 'когда строка создана';
COMMENT ON COLUMN appointment.updated_at IS 'когда строка изменена';
CREATE INDEX appointment_pet_id_idx ON appointment (pet_id);
CREATE INDEX appointment_owner_id_idx ON appointment (owner_id);
CREATE INDEX appointment_vet_id_idx ON appointment (vet_id);
CREATE INDEX appointment_visit_id_idx ON appointment (visit_id);
CREATE UNIQUE INDEX appointment_number_key ON appointment (number);
CREATE UNIQUE INDEX appointment_vet_id_starts_at_key_partial ON appointment (vet_id, starts_at) WHERE status IN ('Requested', 'Confirmed', 'CheckedIn');
CREATE INDEX appointment_clinic_id_starts_at_idx ON appointment (clinic_id, starts_at);
CREATE SEQUENCE appointment_number_seq OWNED BY appointment.number;

CREATE TABLE clinic (
  code text PRIMARY KEY,
  status text NOT NULL CONSTRAINT clinic_status_check CHECK (status IN ('Open', 'Suspended')),
  name text NOT NULL,
  address text NOT NULL,
  phone text NOT NULL,
  calendar_id text NOT NULL,
  opens_at integer NOT NULL,
  closes_at integer NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE clinic IS 'Филиал. Филиал сети: адрес, телефон и персонал по ролям. Код филиала задаёт администратор сети: msk_center.';
COMMENT ON COLUMN clinic.code IS 'код филиала';
COMMENT ON COLUMN clinic.status IS 'статус';
COMMENT ON COLUMN clinic.name IS 'название';
COMMENT ON COLUMN clinic.address IS 'адрес';
COMMENT ON COLUMN clinic.phone IS 'телефон';
COMMENT ON COLUMN clinic.calendar_id IS 'календарь';
COMMENT ON COLUMN clinic.opens_at IS 'открывается, мин. от полуночи. Часы работы — одни на все дни, минуты от полуночи: 540 — 09:00.';
COMMENT ON COLUMN clinic.closes_at IS 'закрывается, мин. от полуночи';
COMMENT ON COLUMN clinic.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN clinic.created_at IS 'когда строка создана';
COMMENT ON COLUMN clinic.updated_at IS 'когда строка изменена';
CREATE INDEX clinic_calendar_id_idx ON clinic (calendar_id);

CREATE TABLE clinic_work_holidays (
  clinic_id text NOT NULL REFERENCES clinic(code) ON DELETE CASCADE,
  pos integer NOT NULL,
  value date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, pos)
);
COMMENT ON TABLE clinic_work_holidays IS 'Филиал: работает в праздники';
COMMENT ON COLUMN clinic_work_holidays.value IS 'работает в праздники. Праздники, в которые филиал всё-таки работает.';
COMMENT ON COLUMN clinic_work_holidays.clinic_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN clinic_work_holidays.pos IS 'порядок в списке';
COMMENT ON COLUMN clinic_work_holidays.created_at IS 'когда строка создана';
COMMENT ON COLUMN clinic_work_holidays.updated_at IS 'когда строка изменена';

CREATE TABLE clinic_staff (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clinic_id text NOT NULL REFERENCES clinic(code) ON DELETE CASCADE,
  staff_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinic_staff_clinic_id_staff_id_key UNIQUE (clinic_id, staff_id)
);
COMMENT ON TABLE clinic_staff IS 'Филиал: члены (врачи, медсёстры, администраторы регистратуры, управляющие)';
COMMENT ON COLUMN clinic_staff.staff_id IS 'кто член';
COMMENT ON COLUMN clinic_staff.id IS 'номер члена';
COMMENT ON COLUMN clinic_staff.clinic_id IS 'агрегат, членом которого является';
COMMENT ON COLUMN clinic_staff.created_at IS 'когда строка создана';
COMMENT ON COLUMN clinic_staff.updated_at IS 'когда строка изменена';

CREATE TABLE clinic_staff_role (
  clinic_staff_id bigint NOT NULL REFERENCES clinic_staff(id) ON DELETE CASCADE,
  role_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_staff_id, role_code)
);
COMMENT ON TABLE clinic_staff_role IS 'Филиал: роли членов';
COMMENT ON COLUMN clinic_staff_role.role_code IS 'роль: Vet, Nurse, Receptionist, Manager';
COMMENT ON COLUMN clinic_staff_role.clinic_staff_id IS 'член';
COMMENT ON COLUMN clinic_staff_role.created_at IS 'когда строка создана';
COMMENT ON COLUMN clinic_staff_role.updated_at IS 'когда строка изменена';

CREATE TABLE calendar (
  code text PRIMARY KEY,
  status text NOT NULL CONSTRAINT calendar_status_check CHECK (status IN ('Active')),
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE calendar IS 'Календарь сети. Календарь — один на всю сеть, ведёт администратор сети. День, которого нет ни в одном списке, — обычный. Года в календаре нет — записывать на него нельзя: лучше отказать, чем молча принять запись на 1 января.';
COMMENT ON COLUMN calendar.code IS 'код';
COMMENT ON COLUMN calendar.status IS 'статус';
COMMENT ON COLUMN calendar.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN calendar.created_at IS 'когда строка создана';
COMMENT ON COLUMN calendar.updated_at IS 'когда строка изменена';

CREATE TABLE calendar_years (
  calendar_id text NOT NULL REFERENCES calendar(code) ON DELETE CASCADE,
  pos integer NOT NULL,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (calendar_id, pos)
);
COMMENT ON TABLE calendar_years IS 'Календарь сети: заполненные годы';
COMMENT ON COLUMN calendar_years.value IS 'заполненные годы';
COMMENT ON COLUMN calendar_years.calendar_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN calendar_years.pos IS 'порядок в списке';
COMMENT ON COLUMN calendar_years.created_at IS 'когда строка создана';
COMMENT ON COLUMN calendar_years.updated_at IS 'когда строка изменена';

CREATE TABLE calendar_holidays (
  calendar_id text NOT NULL REFERENCES calendar(code) ON DELETE CASCADE,
  pos integer NOT NULL,
  value date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (calendar_id, pos)
);
COMMENT ON TABLE calendar_holidays IS 'Календарь сети: праздники';
COMMENT ON COLUMN calendar_holidays.value IS 'праздники';
COMMENT ON COLUMN calendar_holidays.calendar_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN calendar_holidays.pos IS 'порядок в списке';
COMMENT ON COLUMN calendar_holidays.created_at IS 'когда строка создана';
COMMENT ON COLUMN calendar_holidays.updated_at IS 'когда строка изменена';

CREATE TABLE calendar_short_days (
  calendar_id text NOT NULL REFERENCES calendar(code) ON DELETE CASCADE,
  pos integer NOT NULL,
  value date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (calendar_id, pos)
);
COMMENT ON TABLE calendar_short_days IS 'Календарь сети: короткие дни';
COMMENT ON COLUMN calendar_short_days.value IS 'короткие дни';
COMMENT ON COLUMN calendar_short_days.calendar_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN calendar_short_days.pos IS 'порядок в списке';
COMMENT ON COLUMN calendar_short_days.created_at IS 'когда строка создана';
COMMENT ON COLUMN calendar_short_days.updated_at IS 'когда строка изменена';

CREATE TABLE calendar_moved_workdays (
  calendar_id text NOT NULL REFERENCES calendar(code) ON DELETE CASCADE,
  pos integer NOT NULL,
  value date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (calendar_id, pos)
);
COMMENT ON TABLE calendar_moved_workdays IS 'Календарь сети: рабочие по переносу';
COMMENT ON COLUMN calendar_moved_workdays.value IS 'рабочие по переносу';
COMMENT ON COLUMN calendar_moved_workdays.calendar_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN calendar_moved_workdays.pos IS 'порядок в списке';
COMMENT ON COLUMN calendar_moved_workdays.created_at IS 'когда строка создана';
COMMENT ON COLUMN calendar_moved_workdays.updated_at IS 'когда строка изменена';

CREATE TABLE lab_order (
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
CREATE INDEX lab_order_visit_id_idx ON lab_order (visit_id);
CREATE INDEX lab_order_clinic_id_idx ON lab_order (clinic_id);
CREATE INDEX lab_order_pet_id_idx ON lab_order (pet_id);
CREATE INDEX lab_order_owner_id_idx ON lab_order (owner_id);
CREATE INDEX lab_order_vet_id_idx ON lab_order (vet_id);
CREATE INDEX lab_order_service_code_idx ON lab_order (service_code);
CREATE INDEX lab_order_reviewed_by_idx ON lab_order (reviewed_by);

CREATE TABLE dict_species (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  vaccination_interval_days integer NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dict_species IS 'Вид животного. Свойства вида животного.';
COMMENT ON COLUMN dict_species.code IS 'код';
COMMENT ON COLUMN dict_species.is_active IS 'действует';
COMMENT ON COLUMN dict_species.title IS 'название';
COMMENT ON COLUMN dict_species.sort_order IS 'порядок';
COMMENT ON COLUMN dict_species.description IS 'описание';
COMMENT ON COLUMN dict_species.valid_from IS 'действует с';
COMMENT ON COLUMN dict_species.valid_to IS 'действует по';
COMMENT ON COLUMN dict_species.vaccination_interval_days IS 'интервал прививок, дней. Через сколько дней после прививки делается следующая. Значение модели — начальное, дальше его меняет администратор сети.';
COMMENT ON COLUMN dict_species.version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_species.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_species.updated_at IS 'когда строка изменена';
INSERT INTO dict_species (code, title, sort_order, is_active, vaccination_interval_days) VALUES
  ('Dog', 'собака', 1, TRUE, 365),
  ('Cat', 'кошка', 2, TRUE, 365),
  ('Bird', 'птица', 3, TRUE, 180),
  ('Rodent', 'грызун', 4, TRUE, 180)
ON CONFLICT (code) DO NOTHING;

-- внешние ключи — после всех таблиц; отложенные: агрегаты в транзакции сохраняются в любом порядке
ALTER TABLE dict_breed ADD CONSTRAINT dict_breed_species_fk FOREIGN KEY (species) REFERENCES dict_species(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE invoice ADD CONSTRAINT invoice_visit_id_fk FOREIGN KEY (visit_id) REFERENCES visit(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE invoice ADD CONSTRAINT invoice_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE invoice ADD CONSTRAINT invoice_pet_id_fk FOREIGN KEY (pet_id) REFERENCES pet(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE invoice ADD CONSTRAINT invoice_owner_id_fk FOREIGN KEY (owner_id) REFERENCES owner(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_batch ADD CONSTRAINT drug_batch_stock_id_fk FOREIGN KEY (stock_id) REFERENCES drug_stock(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_batch ADD CONSTRAINT drug_batch_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_batch ADD CONSTRAINT drug_batch_drug_code_fk FOREIGN KEY (drug_code) REFERENCES dict_drug(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_stock ADD CONSTRAINT drug_stock_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_stock ADD CONSTRAINT drug_stock_drug_code_fk FOREIGN KEY (drug_code) REFERENCES dict_drug(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_issue ADD CONSTRAINT drug_issue_visit_id_fk FOREIGN KEY (visit_id) REFERENCES visit(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_issue ADD CONSTRAINT drug_issue_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_issue ADD CONSTRAINT drug_issue_stock_id_fk FOREIGN KEY (stock_id) REFERENCES drug_stock(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE drug_issue ADD CONSTRAINT drug_issue_batch_id_fk FOREIGN KEY (batch_id) REFERENCES drug_batch(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE visit ADD CONSTRAINT visit_appointment_id_fk FOREIGN KEY (appointment_id) REFERENCES appointment(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE visit ADD CONSTRAINT visit_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE visit ADD CONSTRAINT visit_pet_id_fk FOREIGN KEY (pet_id) REFERENCES pet(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE visit ADD CONSTRAINT visit_owner_id_fk FOREIGN KEY (owner_id) REFERENCES owner(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE visit ADD CONSTRAINT visit_vet_id_fk FOREIGN KEY (vet_id) REFERENCES staff(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE visit ADD CONSTRAINT visit_diagnosis_code_fk FOREIGN KEY (diagnosis_code) REFERENCES dict_diagnosis(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE visit ADD CONSTRAINT visit_invoice_id_fk FOREIGN KEY (invoice_id) REFERENCES invoice(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE vaccination ADD CONSTRAINT vaccination_pet_id_fk FOREIGN KEY (pet_id) REFERENCES pet(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE vaccination ADD CONSTRAINT vaccination_owner_id_fk FOREIGN KEY (owner_id) REFERENCES owner(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE vaccination ADD CONSTRAINT vaccination_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE vaccination ADD CONSTRAINT vaccination_visit_id_fk FOREIGN KEY (visit_id) REFERENCES visit(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE vaccination ADD CONSTRAINT vaccination_vaccine_code_fk FOREIGN KEY (vaccine_code) REFERENCES dict_vaccine(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pet ADD CONSTRAINT pet_owner_id_fk FOREIGN KEY (owner_id) REFERENCES owner(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pet ADD CONSTRAINT pet_species_fk FOREIGN KEY (species) REFERENCES dict_species(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pet ADD CONSTRAINT pet_breed_code_fk FOREIGN KEY (breed_code) REFERENCES dict_breed(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE appointment ADD CONSTRAINT appointment_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE appointment ADD CONSTRAINT appointment_pet_id_fk FOREIGN KEY (pet_id) REFERENCES pet(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE appointment ADD CONSTRAINT appointment_owner_id_fk FOREIGN KEY (owner_id) REFERENCES owner(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE appointment ADD CONSTRAINT appointment_vet_id_fk FOREIGN KEY (vet_id) REFERENCES staff(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE appointment ADD CONSTRAINT appointment_visit_id_fk FOREIGN KEY (visit_id) REFERENCES visit(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE clinic ADD CONSTRAINT clinic_calendar_id_fk FOREIGN KEY (calendar_id) REFERENCES calendar(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE clinic_staff ADD CONSTRAINT clinic_staff_staff_id_fk FOREIGN KEY (staff_id) REFERENCES staff(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE lab_order ADD CONSTRAINT lab_order_visit_id_fk FOREIGN KEY (visit_id) REFERENCES visit(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE lab_order ADD CONSTRAINT lab_order_clinic_id_fk FOREIGN KEY (clinic_id) REFERENCES clinic(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE lab_order ADD CONSTRAINT lab_order_pet_id_fk FOREIGN KEY (pet_id) REFERENCES pet(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE lab_order ADD CONSTRAINT lab_order_owner_id_fk FOREIGN KEY (owner_id) REFERENCES owner(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE lab_order ADD CONSTRAINT lab_order_vet_id_fk FOREIGN KEY (vet_id) REFERENCES staff(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE lab_order ADD CONSTRAINT lab_order_service_code_fk FOREIGN KEY (service_code) REFERENCES dict_service(code) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE lab_order ADD CONSTRAINT lab_order_reviewed_by_fk FOREIGN KEY (reviewed_by) REFERENCES staff(id) DEFERRABLE INITIALLY DEFERRED;

-- @noDelete: записи не удаляются
CREATE OR REPLACE FUNCTION specscript_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'записи таблицы % не удаляются (@noDelete)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON dict_breed FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON dict_breed FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON dict_service FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON dict_service FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON dict_diagnosis FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON dict_diagnosis FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON dict_vaccine FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON dict_vaccine FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON dict_drug FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON dict_drug FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON staff FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON staff FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON owner FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON owner FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON invoice FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON invoice FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON drug_batch FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON drug_batch FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON drug_stock FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON drug_stock FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON drug_issue FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON drug_issue FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON visit FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON visit FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON vaccination FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON vaccination FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON pet FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON pet FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON appointment FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON appointment FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON clinic FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON clinic FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON calendar FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON calendar FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON lab_order FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON lab_order FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_delete BEFORE DELETE ON dict_species FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();
CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON dict_species FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();

CREATE TABLE journal (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id text NOT NULL,
  actor_role text NOT NULL,
  command text NOT NULL,
  aggregate text NOT NULL,
  aggregate_id text NOT NULL,
  outcome text NOT NULL,
  changes jsonb NOT NULL,
  events jsonb NOT NULL,
  created jsonb NOT NULL,
  request_key text,
  request_print text,
  refs jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX journal_aggregate_aggregate_id_idx ON journal (aggregate, aggregate_id);
CREATE INDEX journal_actor_id_idx ON journal (actor_id);
CREATE INDEX journal_request_key_idx ON journal (request_key);
CREATE UNIQUE INDEX journal_request_key_ok ON journal (request_key) WHERE outcome = 'ok';
CREATE INDEX journal_created_idx ON journal USING gin (created jsonb_path_ops);
CREATE INDEX journal_refs_idx ON journal USING gin (refs jsonb_path_ops);
CREATE OR REPLACE FUNCTION specscript_journal_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'журнал действий не меняется и не удаляется' USING ERRCODE = 'restrict_violation';
END
$$;
CREATE TRIGGER specscript_journal_rows BEFORE UPDATE OR DELETE ON journal FOR EACH ROW EXECUTE FUNCTION specscript_journal_immutable();
CREATE TRIGGER specscript_journal_truncate BEFORE TRUNCATE ON journal FOR EACH STATEMENT EXECUTE FUNCTION specscript_journal_immutable();

CREATE TABLE outbox (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  aggregate text NOT NULL,
  aggregate_id text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification (
  id bigserial PRIMARY KEY,
  seq bigserial NOT NULL,
  recipient text NOT NULL,
  event text NOT NULL,
  text text NOT NULL,
  link text NOT NULL,
  key text NOT NULL,
  withdrawn boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_recipient_seq_idx ON notification (recipient, seq);
CREATE INDEX notification_key_idx ON notification (key);

CREATE TABLE auth_session (
  key text PRIMARY KEY,
  data jsonb NOT NULL,
  until timestamptz NOT NULL
);
CREATE INDEX auth_session_until_idx ON auth_session (until);

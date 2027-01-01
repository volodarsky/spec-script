-- Сгенерировано из out/model.ir.json + profile.yaml. Не редактировать.
-- Полная схема для новой базы; существующая обновляется миграциями (migrations/, specscript evolve).

CREATE TABLE dict_case_type (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  region text,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dict_case_type IS 'Типы заявок — ведёт сотрудник.';
COMMENT ON COLUMN dict_case_type.code IS 'код';
COMMENT ON COLUMN dict_case_type.is_active IS 'действует';
COMMENT ON COLUMN dict_case_type.title IS 'название';
COMMENT ON COLUMN dict_case_type.sort_order IS 'порядок';
COMMENT ON COLUMN dict_case_type.description IS 'описание';
COMMENT ON COLUMN dict_case_type.valid_from IS 'действует с';
COMMENT ON COLUMN dict_case_type.valid_to IS 'действует по';
COMMENT ON COLUMN dict_case_type.region IS 'регион';
COMMENT ON COLUMN dict_case_type.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_case_type.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_case_type.updated_at IS 'когда строка изменена';

CREATE TABLE unit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT unit_status_check CHECK (status IN ('Active')),
  name text NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE unit IS 'Unit';
COMMENT ON COLUMN unit.id IS 'id';
COMMENT ON COLUMN unit.status IS 'status';
COMMENT ON COLUMN unit.name IS 'name';
COMMENT ON COLUMN unit.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN unit.created_at IS 'когда строка создана';
COMMENT ON COLUMN unit.updated_at IS 'когда строка изменена';

CREATE TABLE staff (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id text NOT NULL,
  status text NOT NULL CONSTRAINT staff_status_check CHECK (status IN ('Active')),
  name text NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE staff IS 'Сотрудник: в домене — табельный номер, в базе — суррогатный ключ.';
COMMENT ON COLUMN staff.employee_id IS 'employee_id';
COMMENT ON COLUMN staff.status IS 'status';
COMMENT ON COLUMN staff.name IS 'name';
COMMENT ON COLUMN staff.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN staff.created_at IS 'когда строка создана';
COMMENT ON COLUMN staff.updated_at IS 'когда строка изменена';
CREATE UNIQUE INDEX uidx_staff_employee_id ON staff (employee_id);

CREATE TABLE board (
  id uuid PRIMARY KEY,
  status text NOT NULL CONSTRAINT board_status_check CHECK (status IN ('Open')),
  name text NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE board IS 'Совет: ключ — UUID первичным ключом.';
COMMENT ON COLUMN board.id IS 'id';
COMMENT ON COLUMN board.status IS 'status';
COMMENT ON COLUMN board.name IS 'name';
COMMENT ON COLUMN board.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN board.created_at IS 'когда строка создана';
COMMENT ON COLUMN board.updated_at IS 'когда строка изменена';

CREATE TABLE board_member (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  board_id uuid NOT NULL REFERENCES board(id) ON DELETE CASCADE,
  staff_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uidx_board_member_board_id_staff_id UNIQUE (board_id, staff_id)
);
COMMENT ON TABLE board_member IS 'Board: члены (expertIds, headIds)';
COMMENT ON COLUMN board_member.staff_id IS 'кто член';
COMMENT ON COLUMN board_member.id IS 'номер члена';
COMMENT ON COLUMN board_member.board_id IS 'агрегат, членом которого является';
COMMENT ON COLUMN board_member.created_at IS 'когда строка создана';
COMMENT ON COLUMN board_member.updated_at IS 'когда строка изменена';

CREATE TABLE board_role (
  board_member_id bigint NOT NULL REFERENCES board_member(id) ON DELETE CASCADE,
  role_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (board_member_id, role_code)
);
COMMENT ON TABLE board_role IS 'Board: роли членов';
COMMENT ON COLUMN board_role.role_code IS 'роль: Expert, Head';
COMMENT ON COLUMN board_role.board_member_id IS 'член';
COMMENT ON COLUMN board_role.created_at IS 'когда строка создана';
COMMENT ON COLUMN board_role.updated_at IS 'когда строка изменена';

CREATE TABLE task (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT task_status_check CHECK (status IN ('New', 'Done', 'Cancelled')),
  case_id bigint NOT NULL,
  case_type_code text,
  due_on timestamptz NOT NULL,
  parent_task_id bigint,
  review_id bigint,
  attrs jsonb NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE task IS 'Task';
COMMENT ON COLUMN task.id IS 'id';
COMMENT ON COLUMN task.status IS 'status';
COMMENT ON COLUMN task.case_id IS 'caseId';
COMMENT ON COLUMN task.case_type_code IS 'caseTypeCode';
COMMENT ON COLUMN task.due_on IS 'срок';
COMMENT ON COLUMN task.parent_task_id IS 'parentTaskId';
COMMENT ON COLUMN task.review_id IS 'reviewId';
COMMENT ON COLUMN task.attrs IS 'поля агрегата ключами (значения — как в API)';
COMMENT ON COLUMN task.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN task.created_at IS 'когда строка создана';
COMMENT ON COLUMN task.updated_at IS 'когда строка изменена';
CREATE INDEX idx_task_case_id ON task (case_id);
CREATE INDEX idx_task_case_type_code ON task (case_type_code);
CREATE INDEX idx_task_parent_task_id ON task (parent_task_id);
CREATE INDEX idx_task_review_id ON task (review_id);

CREATE TABLE kno_case (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  external_uuid uuid NOT NULL,
  status text NOT NULL CONSTRAINT kno_case_status_check CHECK (status IN ('Open', 'Closed')),
  title text NOT NULL,
  number text NOT NULL,
  unit_id bigint,
  previous_id bigint,
  board_id uuid,
  archived_at timestamptz,
  extra jsonb NOT NULL,
  owner_id bigint,
  last_task_id bigint,
  kind text NOT NULL CONSTRAINT kno_case_kind_check CHECK (kind IN ('Complaint', 'Request')),
  in_channel text NOT NULL CONSTRAINT kno_case_in_channel_check CHECK (in_channel IN ('Mail', 'Portal')),
  tags text[] NOT NULL,
  out_channels text[] NOT NULL CONSTRAINT kno_case_out_channels_check CHECK (out_channels <@ ARRAY['Mail', 'Sms']::text[]),
  row_version bigint NOT NULL DEFAULT 0,
  review_id bigint,
  review_status text CONSTRAINT kno_case_review_status_check CHECK (review_status IN ('Open', 'Done')),
  review_score integer,
  review_started_on date,
  review_note text,
  review_reviewer_id bigint,
  review_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE kno_case IS 'Заявка. Заявка: её id получают другие системы.';
COMMENT ON COLUMN kno_case.external_uuid IS 'внешний идентификатор (UUIDv7): его получают другие системы';
COMMENT ON COLUMN kno_case.status IS 'status';
COMMENT ON COLUMN kno_case.title IS 'название';
COMMENT ON COLUMN kno_case.number IS 'номер';
COMMENT ON COLUMN kno_case.unit_id IS 'unitId';
COMMENT ON COLUMN kno_case.previous_id IS 'previousId';
COMMENT ON COLUMN kno_case.board_id IS 'boardId';
COMMENT ON COLUMN kno_case.archived_at IS 'в архиве';
COMMENT ON COLUMN kno_case.extra IS 'настраиваемые поля';
COMMENT ON COLUMN kno_case.owner_id IS 'ownerId';
COMMENT ON COLUMN kno_case.last_task_id IS 'lastTaskId';
COMMENT ON COLUMN kno_case.kind IS 'kind';
COMMENT ON COLUMN kno_case.in_channel IS 'inChannel';
COMMENT ON COLUMN kno_case.tags IS 'tags';
COMMENT ON COLUMN kno_case.out_channels IS 'каналы ответа';
COMMENT ON COLUMN kno_case.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN kno_case.created_at IS 'когда строка создана';
COMMENT ON COLUMN kno_case.updated_at IS 'когда строка изменена';
COMMENT ON COLUMN kno_case.review_id IS 'id';
COMMENT ON COLUMN kno_case.review_status IS 'status';
COMMENT ON COLUMN kno_case.review_score IS 'оценка';
COMMENT ON COLUMN kno_case.review_started_on IS 'начата';
COMMENT ON COLUMN kno_case.review_note IS 'вывод';
COMMENT ON COLUMN kno_case.review_reviewer_id IS 'reviewerId';
CREATE INDEX idx_kno_case_unit_id ON kno_case (unit_id);
CREATE INDEX idx_kno_case_previous_id ON kno_case (previous_id);
CREATE INDEX idx_kno_case_board_id ON kno_case (board_id);
CREATE INDEX idx_kno_case_owner_id ON kno_case (owner_id);
CREATE INDEX idx_kno_case_last_task_id ON kno_case (last_task_id);
CREATE INDEX idx_kno_case_kind ON kno_case (kind);
CREATE INDEX idx_kno_case_in_channel ON kno_case (in_channel);
CREATE INDEX idx_kno_case_deadline_at ON kno_case ((extra->>'deadline_at'));
CREATE UNIQUE INDEX uidx_kno_case_external_uuid ON kno_case (external_uuid);
CREATE UNIQUE INDEX uidx_kno_case_number ON kno_case (number);
CREATE UNIQUE INDEX unique_partial_index_of_the_table_kno_case_on_title_in_3273b405 ON kno_case (title, in_channel, kind, unit_id) WHERE unit_id IS NOT NULL;
CREATE SEQUENCE kno_case_number_seq OWNED BY kno_case.number;

CREATE TABLE case_unit_ids (
  case_id bigint NOT NULL REFERENCES kno_case(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  value bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id, pos)
);
COMMENT ON TABLE case_unit_ids IS 'Заявка: unitIds';
COMMENT ON COLUMN case_unit_ids.value IS 'unitIds';
COMMENT ON COLUMN case_unit_ids.case_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN case_unit_ids.pos IS 'порядок в списке';
COMMENT ON COLUMN case_unit_ids.created_at IS 'когда строка создана';
COMMENT ON COLUMN case_unit_ids.updated_at IS 'когда строка изменена';
CREATE INDEX idx_case_unit_ids_value ON case_unit_ids (value);

CREATE TABLE work_calendar (
  year text PRIMARY KEY,
  status text NOT NULL CONSTRAINT work_calendar_status_check CHECK (status IN ('Active')),
  holidays date[] NOT NULL,
  workdays date[] NOT NULL,
  short_hours integer[] NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE work_calendar IS 'Производственный календарь года: id — год. L-61: правило с рабочими днями — и в allowed.';
COMMENT ON COLUMN work_calendar.year IS 'год';
COMMENT ON COLUMN work_calendar.status IS 'status';
COMMENT ON COLUMN work_calendar.holidays IS 'holidays';
COMMENT ON COLUMN work_calendar.workdays IS 'workdays';
COMMENT ON COLUMN work_calendar.short_hours IS 'часы сокращённых дней';
COMMENT ON COLUMN work_calendar.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN work_calendar.created_at IS 'когда строка создана';
COMMENT ON COLUMN work_calendar.updated_at IS 'когда строка изменена';

CREATE TABLE link (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT link_status_check CHECK (status IN ('Active')),
  child_case_id bigint NOT NULL,
  parent_case_id bigint NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE link IS 'Связь «повтор»: новая заявка — повтор прежней.';
COMMENT ON COLUMN link.id IS 'id';
COMMENT ON COLUMN link.status IS 'status';
COMMENT ON COLUMN link.child_case_id IS 'childCaseId';
COMMENT ON COLUMN link.parent_case_id IS 'parentCaseId';
COMMENT ON COLUMN link.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN link.created_at IS 'когда строка создана';
COMMENT ON COLUMN link.updated_at IS 'когда строка изменена';
CREATE INDEX idx_link_parent_case_id ON link (parent_case_id);
CREATE UNIQUE INDEX uidx_link_child_case_id_parent_case_id ON link (child_case_id, parent_case_id);
ALTER TABLE link ADD CONSTRAINT link_not_self_check CHECK (child_case_id <> parent_case_id);

CREATE TABLE region (
  code text PRIMARY KEY,
  status text NOT NULL CONSTRAINT region_status_check CHECK (status IN ('Active')),
  name text NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE region IS 'Регион: ключ — код, его задаёт сотрудник.';
COMMENT ON COLUMN region.code IS 'code';
COMMENT ON COLUMN region.status IS 'status';
COMMENT ON COLUMN region.name IS 'name';
COMMENT ON COLUMN region.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN region.created_at IS 'когда строка создана';
COMMENT ON COLUMN region.updated_at IS 'когда строка изменена';

CREATE TABLE period (
  year bigint PRIMARY KEY,
  status text NOT NULL CONSTRAINT period_status_check CHECK (status IN ('Active')),
  note text NOT NULL,
  region_id text,
  previous_id bigint,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE period IS 'Отчётный период: ключ — год (колонка `year`).';
COMMENT ON COLUMN period.year IS 'year';
COMMENT ON COLUMN period.status IS 'status';
COMMENT ON COLUMN period.note IS 'note';
COMMENT ON COLUMN period.region_id IS 'regionId';
COMMENT ON COLUMN period.previous_id IS 'previousId';
COMMENT ON COLUMN period.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN period.created_at IS 'когда строка создана';
COMMENT ON COLUMN period.updated_at IS 'когда строка изменена';
CREATE INDEX idx_period_region_id ON period (region_id);
CREATE INDEX idx_period_previous_id ON period (previous_id);

CREATE TABLE probe (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT probe_status_check CHECK (status IN ('Active')),
  code text NOT NULL,
  note text,
  n integer NOT NULL,
  m integer,
  day date NOT NULL,
  at timestamptz,
  flag boolean NOT NULL,
  kind text NOT NULL CONSTRAINT probe_kind_check CHECK (kind IN ('Complaint', 'Request')),
  extra jsonb NOT NULL,
  owner_id bigint,
  case_id bigint,
  parent_id bigint,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE probe IS 'Probe';
COMMENT ON COLUMN probe.id IS 'id';
COMMENT ON COLUMN probe.status IS 'status';
COMMENT ON COLUMN probe.code IS 'code';
COMMENT ON COLUMN probe.note IS 'note';
COMMENT ON COLUMN probe.n IS 'n';
COMMENT ON COLUMN probe.m IS 'm';
COMMENT ON COLUMN probe.day IS 'day';
COMMENT ON COLUMN probe.at IS 'at';
COMMENT ON COLUMN probe.flag IS 'flag';
COMMENT ON COLUMN probe.kind IS 'kind';
COMMENT ON COLUMN probe.extra IS 'extra';
COMMENT ON COLUMN probe.owner_id IS 'ownerId';
COMMENT ON COLUMN probe.case_id IS 'caseId';
COMMENT ON COLUMN probe.parent_id IS 'parentId';
COMMENT ON COLUMN probe.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN probe.created_at IS 'когда строка создана';
COMMENT ON COLUMN probe.updated_at IS 'когда строка изменена';
CREATE INDEX idx_probe_kind ON probe (kind);
CREATE INDEX idx_probe_owner_id ON probe (owner_id);
CREATE INDEX idx_probe_case_id ON probe (case_id);
CREATE INDEX idx_probe_parent_id ON probe (parent_id);

CREATE TABLE label (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT label_status_check CHECK (status IN ('Active')),
  name text NOT NULL,
  color text NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE label IS 'Label';
COMMENT ON COLUMN label.id IS 'id';
COMMENT ON COLUMN label.status IS 'status';
COMMENT ON COLUMN label.name IS 'name';
COMMENT ON COLUMN label.color IS 'color';
COMMENT ON COLUMN label.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN label.created_at IS 'когда строка создана';
COMMENT ON COLUMN label.updated_at IS 'когда строка изменена';

CREATE TABLE pool (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT pool_status_check CHECK (status IN ('Open')),
  name text NOT NULL,
  free integer NOT NULL,
  wagons integer NOT NULL,
  note text,
  last_deal_id text,
  kind text NOT NULL CONSTRAINT pool_kind_check CHECK (kind IN ('Complaint', 'Request')),
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE pool IS 'Pool';
COMMENT ON COLUMN pool.id IS 'id';
COMMENT ON COLUMN pool.status IS 'status';
COMMENT ON COLUMN pool.name IS 'name';
COMMENT ON COLUMN pool.free IS 'free';
COMMENT ON COLUMN pool.wagons IS 'wagons';
COMMENT ON COLUMN pool.note IS 'note';
COMMENT ON COLUMN pool.last_deal_id IS 'lastDealId';
COMMENT ON COLUMN pool.kind IS '(0.13.2) поле-перечисление со строкой справочника: сделка читает его через связь — a.kindRow.level';
COMMENT ON COLUMN pool.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN pool.created_at IS 'когда строка создана';
COMMENT ON COLUMN pool.updated_at IS 'когда строка изменена';
CREATE INDEX idx_pool_kind ON pool (kind);

CREATE TABLE deal_extra (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT deal_extra_status_check CHECK (status IN ('Active')),
  deal_id bigint NOT NULL,
  amount bigint NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE deal_extra IS 'Доп. расход сделки — обратная связь (';
COMMENT ON COLUMN deal_extra.id IS 'id';
COMMENT ON COLUMN deal_extra.status IS 'status';
COMMENT ON COLUMN deal_extra.deal_id IS 'dealId';
COMMENT ON COLUMN deal_extra.amount IS 'amount';
COMMENT ON COLUMN deal_extra.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN deal_extra.created_at IS 'когда строка создана';
COMMENT ON COLUMN deal_extra.updated_at IS 'когда строка изменена';
CREATE INDEX idx_deal_extra_deal_id ON deal_extra (deal_id);

CREATE TABLE deal (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT deal_status_check CHECK (status IN ('Open')),
  a_id bigint NOT NULL,
  b_id bigint NOT NULL,
  qty integer NOT NULL,
  level integer NOT NULL,
  day date,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE deal IS 'Deal';
COMMENT ON COLUMN deal.id IS 'id';
COMMENT ON COLUMN deal.status IS 'status';
COMMENT ON COLUMN deal.a_id IS 'aId';
COMMENT ON COLUMN deal.b_id IS 'bId';
COMMENT ON COLUMN deal.qty IS 'qty';
COMMENT ON COLUMN deal.level IS 'level';
COMMENT ON COLUMN deal.day IS 'day';
COMMENT ON COLUMN deal.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN deal.created_at IS 'когда строка создана';
COMMENT ON COLUMN deal.updated_at IS 'когда строка изменена';
CREATE INDEX idx_deal_a_id ON deal (a_id);
CREATE INDEX idx_deal_b_id ON deal (b_id);

CREATE TABLE ticket (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT ticket_status_check CHECK (status IN ('New', 'Allocated', 'Closed')),
  name text NOT NULL,
  short_name text NOT NULL,
  deadline_at timestamptz,
  allocated_at timestamptz,
  reminded_at timestamptz,
  hours_spent integer,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ticket IS 'Обращение';
COMMENT ON COLUMN ticket.id IS 'id';
COMMENT ON COLUMN ticket.status IS 'status';
COMMENT ON COLUMN ticket.name IS 'наименование';
COMMENT ON COLUMN ticket.short_name IS 'краткое наименование';
COMMENT ON COLUMN ticket.deadline_at IS 'срок';
COMMENT ON COLUMN ticket.allocated_at IS 'выделено';
COMMENT ON COLUMN ticket.reminded_at IS 'напомнено';
COMMENT ON COLUMN ticket.hours_spent IS 'рабочих часов в работе';
COMMENT ON COLUMN ticket.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN ticket.created_at IS 'когда строка создана';
COMMENT ON COLUMN ticket.updated_at IS 'когда строка изменена';

CREATE TABLE lot (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT lot_status_check CHECK (status IN ('Open', 'Shipped')),
  wagons integer NOT NULL,
  norm bigint NOT NULL,
  tons bigint NOT NULL,
  moisture integer,
  price bigint NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE lot IS 'Партия груза: числа с фиксированной точкой — вес в сотых тонны (6000 = 60,00 т), влажность в десятых процента. Хранятся и считаются целыми: вес партии — вагоны × норма вагона (норма уже в сотых).';
COMMENT ON COLUMN lot.id IS 'id';
COMMENT ON COLUMN lot.status IS 'status';
COMMENT ON COLUMN lot.wagons IS 'вагонов';
COMMENT ON COLUMN lot.norm IS 'норма вагона (т); хранится целым: значение × 100';
COMMENT ON COLUMN lot.tons IS 'вес (т); хранится целым: значение × 100';
COMMENT ON COLUMN lot.moisture IS 'влажность (%); хранится целым: значение × 10';
COMMENT ON COLUMN lot.price IS 'цена за тонну (коп.)';
COMMENT ON COLUMN lot.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN lot.created_at IS 'когда строка создана';
COMMENT ON COLUMN lot.updated_at IS 'когда строка изменена';

CREATE TABLE meter (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT meter_status_check CHECK (status IN ('Active', 'Sealed')),
  serial bigint NOT NULL,
  reading bigint NOT NULL,
  tariff bigint NOT NULL,
  step bigint NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE meter IS 'Счётчик (';
COMMENT ON COLUMN meter.id IS 'id';
COMMENT ON COLUMN meter.status IS 'status';
COMMENT ON COLUMN meter.serial IS 'номер прибора';
COMMENT ON COLUMN meter.reading IS 'показание';
COMMENT ON COLUMN meter.tariff IS 'тариф (с сотыми); хранится целым: значение × 100';
COMMENT ON COLUMN meter.step IS 'шаг';
COMMENT ON COLUMN meter.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN meter.created_at IS 'когда строка создана';
COMMENT ON COLUMN meter.updated_at IS 'когда строка изменена';

CREATE TABLE meter_marks (
  meter_id bigint NOT NULL REFERENCES meter(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  value bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (meter_id, pos)
);
COMMENT ON TABLE meter_marks IS 'Meter: отметки';
COMMENT ON COLUMN meter_marks.value IS 'отметки';
COMMENT ON COLUMN meter_marks.meter_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN meter_marks.pos IS 'порядок в списке';
COMMENT ON COLUMN meter_marks.created_at IS 'когда строка создана';
COMMENT ON COLUMN meter_marks.updated_at IS 'когда строка изменена';

CREATE TABLE payment (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT payment_status_check CHECK (status IN ('Open', 'Done')),
  attempt_attempt_id text,
  attempt_amount bigint,
  attempt_method text CONSTRAINT payment_attempt_method_check CHECK (attempt_method IN ('Card', 'Cash')),
  attempt_day date,
  attempt_final boolean,
  attempt_retries integer,
  attempt_fee_rate integer,
  attempt_fee_amount bigint,
  attempt_reply_code integer,
  attempt_reply_at timestamptz,
  attempt_reply_note text,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE payment IS 'Платёж: действующая попытка — необязательная структура (#22), прежние — списком.';
COMMENT ON COLUMN payment.id IS 'id';
COMMENT ON COLUMN payment.status IS 'status';
COMMENT ON COLUMN payment.attempt_attempt_id IS 'идентификатор';
COMMENT ON COLUMN payment.attempt_amount IS 'сумма, коп.';
COMMENT ON COLUMN payment.attempt_method IS 'method';
COMMENT ON COLUMN payment.attempt_day IS 'day';
COMMENT ON COLUMN payment.attempt_final IS 'final';
COMMENT ON COLUMN payment.attempt_retries IS 'retries';
COMMENT ON COLUMN payment.attempt_fee_rate IS 'rate';
COMMENT ON COLUMN payment.attempt_fee_amount IS 'сумма, коп.';
COMMENT ON COLUMN payment.attempt_reply_code IS 'code';
COMMENT ON COLUMN payment.attempt_reply_at IS 'at';
COMMENT ON COLUMN payment.attempt_reply_note IS 'note';
COMMENT ON COLUMN payment.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN payment.created_at IS 'когда строка создана';
COMMENT ON COLUMN payment.updated_at IS 'когда строка изменена';

CREATE TABLE payment_history (
  payment_id bigint NOT NULL REFERENCES payment(id) ON DELETE CASCADE,
  pos integer NOT NULL,
  attempt_id text NOT NULL,
  fee_rate integer NOT NULL,
  fee_amount bigint NOT NULL,
  reply_code integer,
  reply_at timestamptz,
  reply_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (payment_id, pos)
);
COMMENT ON TABLE payment_history IS 'Payment: прежние попытки';
COMMENT ON COLUMN payment_history.attempt_id IS 'attemptId';
COMMENT ON COLUMN payment_history.fee_rate IS 'rate';
COMMENT ON COLUMN payment_history.fee_amount IS 'сумма, коп.';
COMMENT ON COLUMN payment_history.reply_code IS 'code';
COMMENT ON COLUMN payment_history.reply_at IS 'at';
COMMENT ON COLUMN payment_history.reply_note IS 'note';
COMMENT ON COLUMN payment_history.payment_id IS 'агрегат, которому принадлежит строка списка';
COMMENT ON COLUMN payment_history.pos IS 'порядок в списке';
COMMENT ON COLUMN payment_history.created_at IS 'когда строка создана';
COMMENT ON COLUMN payment_history.updated_at IS 'когда строка изменена';

CREATE TABLE paper (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  status text NOT NULL CONSTRAINT paper_status_check CHECK (status IN ('Draft', 'Signed')),
  title text NOT NULL,
  author_id text NOT NULL,
  original_file_id text NOT NULL,
  original_file_name text NOT NULL,
  original_content_type text NOT NULL,
  original_size bigint NOT NULL,
  preview_file_id text,
  preview_file_name text,
  preview_content_type text,
  preview_size bigint,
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
COMMENT ON COLUMN paper.preview_file_id IS 'файл';
COMMENT ON COLUMN paper.preview_file_name IS 'имя файла';
COMMENT ON COLUMN paper.preview_content_type IS 'вид';
COMMENT ON COLUMN paper.preview_size IS 'размер. В байтах.';
COMMENT ON COLUMN paper.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN paper.created_at IS 'когда строка создана';
COMMENT ON COLUMN paper.updated_at IS 'когда строка изменена';
ALTER TABLE paper ADD COLUMN record_generation bigint NOT NULL DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);
ALTER TABLE paper ALTER COLUMN row_version SET DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);

CREATE TABLE paper_copies (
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

CREATE TABLE box (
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
CREATE INDEX idx_box_shelf_id ON box (shelf_id);
CREATE INDEX idx_box_spare_id ON box (spare_id);
CREATE INDEX idx_box_outer_id ON box (outer_id);

CREATE TABLE box_near_ids (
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
CREATE INDEX idx_box_near_ids_value ON box_near_ids (value);

CREATE TABLE box_items (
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

CREATE TABLE shelf (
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
CREATE UNIQUE INDEX uidx_shelf_name ON shelf (name) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX unique_partial_index_of_the_table_shelf_on_room_place ON shelf (room, place) WHERE (place <> '') AND deleted_at IS NULL;

CREATE TABLE note (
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
CREATE INDEX idx_note_tag_id ON note (tag_id);
ALTER TABLE note ADD COLUMN record_generation bigint NOT NULL DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);
ALTER TABLE note ALTER COLUMN row_version SET DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);

CREATE TABLE note_also_ids (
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
CREATE INDEX idx_note_also_ids_value ON note_also_ids (value);

CREATE TABLE tag (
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
CREATE INDEX idx_tag_parent_id ON tag (parent_id);
CREATE UNIQUE INDEX uidx_tag_title ON tag (title);
CREATE UNIQUE INDEX uidx_tag_look_id ON tag (look_id);
ALTER TABLE tag ADD COLUMN record_generation bigint NOT NULL DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);
ALTER TABLE tag ALTER COLUMN row_version SET DEFAULT 2305843009213693952 + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & 4611686018427387903);

CREATE TABLE tag_look (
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

CREATE TABLE tag_words (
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

CREATE TABLE dict_case_kind (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  is_external boolean NOT NULL,
  level smallint NOT NULL,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dict_case_kind IS 'Виды заявок — системный справочник.';
COMMENT ON COLUMN dict_case_kind.code IS 'код';
COMMENT ON COLUMN dict_case_kind.is_active IS 'действует';
COMMENT ON COLUMN dict_case_kind.title IS 'название';
COMMENT ON COLUMN dict_case_kind.sort_order IS 'порядок';
COMMENT ON COLUMN dict_case_kind.description IS 'описание';
COMMENT ON COLUMN dict_case_kind.valid_from IS 'действует с';
COMMENT ON COLUMN dict_case_kind.valid_to IS 'действует по';
COMMENT ON COLUMN dict_case_kind.is_external IS 'внешний контроль';
COMMENT ON COLUMN dict_case_kind.level IS 'level';
COMMENT ON COLUMN dict_case_kind.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_case_kind.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_case_kind.updated_at IS 'когда строка изменена';
INSERT INTO dict_case_kind (code, title, sort_order, is_active, is_external, level) VALUES
  ('Complaint', 'Жалоба', 1, TRUE, TRUE, 2),
  ('Request', 'Запрос', 2, TRUE, FALSE, 1)
ON CONFLICT (code) DO UPDATE SET is_external = EXCLUDED.is_external;

CREATE TABLE dict_channel (
  code text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT TRUE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  description text,
  valid_from date,
  valid_to date,
  row_version bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dict_channel IS 'Канал связи. Каналы связи с заявителем.';
COMMENT ON COLUMN dict_channel.code IS 'код';
COMMENT ON COLUMN dict_channel.is_active IS 'действует';
COMMENT ON COLUMN dict_channel.title IS 'название';
COMMENT ON COLUMN dict_channel.sort_order IS 'порядок';
COMMENT ON COLUMN dict_channel.description IS 'описание';
COMMENT ON COLUMN dict_channel.valid_from IS 'действует с';
COMMENT ON COLUMN dict_channel.valid_to IS 'действует по';
COMMENT ON COLUMN dict_channel.row_version IS 'номер изменения строки (оптимистичная блокировка)';
COMMENT ON COLUMN dict_channel.created_at IS 'когда строка создана';
COMMENT ON COLUMN dict_channel.updated_at IS 'когда строка изменена';
INSERT INTO dict_channel (code, title, sort_order, is_active) VALUES
  ('Mail', 'Почта', 1, TRUE),
  ('Portal', 'Портал', 2, TRUE),
  ('Sms', 'СМС', 3, TRUE)
ON CONFLICT (code) DO NOTHING;

CREATE INDEX idx_kno_case_review_reviewer_id ON kno_case (review_reviewer_id);
CREATE UNIQUE INDEX uidx_kno_case_review_id ON kno_case (review_id);
ALTER TABLE kno_case ADD CONSTRAINT kno_case_review_score_present CHECK (review_status IS NULL OR review_score IS NOT NULL);
ALTER TABLE kno_case ADD CONSTRAINT kno_case_review_started_on_present CHECK (review_status IS NULL OR review_started_on IS NOT NULL);
CREATE SEQUENCE IF NOT EXISTS kno_case_review_id_seq OWNED BY kno_case.review_id;

-- внешние ключи — после всех таблиц; отложенные: агрегаты в транзакции сохраняются в любом порядке
ALTER TABLE board_member ADD CONSTRAINT board_member_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE task ADD CONSTRAINT task_case_id_fkey FOREIGN KEY (case_id) REFERENCES kno_case(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE task ADD CONSTRAINT task_case_type_code_fkey FOREIGN KEY (case_type_code) REFERENCES dict_case_type(code) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE task ADD CONSTRAINT task_parent_task_id_fkey FOREIGN KEY (parent_task_id) REFERENCES task(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE task ADD CONSTRAINT task_review_id_fkey FOREIGN KEY (review_id) REFERENCES kno_case(review_id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kno_case ADD CONSTRAINT kno_case_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES unit(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kno_case ADD CONSTRAINT kno_case_previous_id_fkey FOREIGN KEY (previous_id) REFERENCES kno_case(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kno_case ADD CONSTRAINT kno_case_board_id_fkey FOREIGN KEY (board_id) REFERENCES board(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kno_case ADD CONSTRAINT kno_case_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES staff(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kno_case ADD CONSTRAINT kno_case_last_task_id_fkey FOREIGN KEY (last_task_id) REFERENCES task(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kno_case ADD CONSTRAINT kno_case_kind_fkey FOREIGN KEY (kind) REFERENCES dict_case_kind(code) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kno_case ADD CONSTRAINT kno_case_in_channel_fkey FOREIGN KEY (in_channel) REFERENCES dict_channel(code) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE case_unit_ids ADD CONSTRAINT case_unit_ids_value_fkey FOREIGN KEY (value) REFERENCES unit(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE link ADD CONSTRAINT link_child_case_id_fkey FOREIGN KEY (child_case_id) REFERENCES kno_case(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE link ADD CONSTRAINT link_parent_case_id_fkey FOREIGN KEY (parent_case_id) REFERENCES kno_case(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE period ADD CONSTRAINT period_region_id_fkey FOREIGN KEY (region_id) REFERENCES region(code) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE period ADD CONSTRAINT period_previous_id_fkey FOREIGN KEY (previous_id) REFERENCES period(year) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE probe ADD CONSTRAINT probe_kind_fkey FOREIGN KEY (kind) REFERENCES dict_case_kind(code) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE probe ADD CONSTRAINT probe_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES staff(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE probe ADD CONSTRAINT probe_case_id_fkey FOREIGN KEY (case_id) REFERENCES kno_case(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE probe ADD CONSTRAINT probe_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES probe(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pool ADD CONSTRAINT pool_kind_fkey FOREIGN KEY (kind) REFERENCES dict_case_kind(code) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE deal_extra ADD CONSTRAINT deal_extra_deal_id_fkey FOREIGN KEY (deal_id) REFERENCES deal(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE deal ADD CONSTRAINT deal_a_id_fkey FOREIGN KEY (a_id) REFERENCES pool(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE deal ADD CONSTRAINT deal_b_id_fkey FOREIGN KEY (b_id) REFERENCES pool(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE box ADD CONSTRAINT box_shelf_id_fkey FOREIGN KEY (shelf_id) REFERENCES shelf(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE box ADD CONSTRAINT box_spare_id_fkey FOREIGN KEY (spare_id) REFERENCES shelf(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE box ADD CONSTRAINT box_outer_id_fkey FOREIGN KEY (outer_id) REFERENCES box(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE box_near_ids ADD CONSTRAINT box_near_ids_value_fkey FOREIGN KEY (value) REFERENCES shelf(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE note ADD CONSTRAINT note_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES tag(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE note_also_ids ADD CONSTRAINT note_also_ids_value_fkey FOREIGN KEY (value) REFERENCES tag(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE tag ADD CONSTRAINT tag_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES tag(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE tag ADD CONSTRAINT tag_look_id_fkey FOREIGN KEY (look_id) REFERENCES tag_look(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE kno_case ADD CONSTRAINT kno_case_review_reviewer_id_fkey FOREIGN KEY (review_reviewer_id) REFERENCES staff(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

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

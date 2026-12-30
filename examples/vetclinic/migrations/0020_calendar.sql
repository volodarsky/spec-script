-- Миграция 0020: calendar. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).
-- Решения (migrations/next.yaml):
-- backfill:
--   Clinic.calendarId: "'network'"
--   Clinic.opensAt: "0"
--   Clinic.closesAt: "1440"
-- api:
--   breaking:
--     - "OpenClinicRequest.opensAt: новое обязательное поле запроса"
--     - "OpenClinicRequest.closesAt: новое обязательное поле запроса"

CREATE TABLE IF NOT EXISTS clinic_work_holidays (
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

CREATE TABLE IF NOT EXISTS calendar (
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

CREATE TABLE IF NOT EXISTS calendar_years (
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

CREATE TABLE IF NOT EXISTS calendar_holidays (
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

CREATE TABLE IF NOT EXISTS calendar_short_days (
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

CREATE TABLE IF NOT EXISTS calendar_moved_workdays (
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

-- Календарь один на сеть, команды «создать календарь» нет. Годы заполняет администратор сети (PlanYear): пока года нет, на него не записывают.
INSERT INTO calendar (code, status) VALUES ('network', 'Active') ON CONFLICT (code) DO NOTHING;

ALTER TABLE clinic ADD COLUMN IF NOT EXISTS calendar_id text;
ALTER TABLE clinic ADD COLUMN IF NOT EXISTS opens_at integer;
ALTER TABLE clinic ADD COLUMN IF NOT EXISTS closes_at integer;

UPDATE clinic SET calendar_id = 'network' WHERE calendar_id IS NULL;
-- прежние филиалы — круглосуточно, как работала запись до этой версии; настоящие часы укажет управляющий (SetHours)
UPDATE clinic SET opens_at = 0 WHERE opens_at IS NULL;
UPDATE clinic SET closes_at = 1440 WHERE closes_at IS NULL;

ALTER TABLE clinic ALTER COLUMN calendar_id SET NOT NULL;
ALTER TABLE clinic ALTER COLUMN opens_at SET NOT NULL;
ALTER TABLE clinic ALTER COLUMN closes_at SET NOT NULL;

COMMENT ON COLUMN clinic.calendar_id IS 'календарь';
COMMENT ON COLUMN clinic.opens_at IS 'открывается, мин. от полуночи. Часы работы — одни на все дни, минуты от полуночи: 540 — 09:00.';
COMMENT ON COLUMN clinic.closes_at IS 'закрывается, мин. от полуночи';

CREATE OR REPLACE FUNCTION specscript_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'записи таблицы % не удаляются (@noDelete)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$$;

DROP TRIGGER IF EXISTS specscript_no_delete ON calendar;

CREATE TRIGGER specscript_no_delete BEFORE DELETE ON calendar FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();

DROP TRIGGER IF EXISTS specscript_no_truncate ON calendar;

CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON calendar FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();

DO $m$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('clinic') AND conname = 'clinic_calendar_id_fk') THEN
    ALTER TABLE clinic ADD CONSTRAINT clinic_calendar_id_fk FOREIGN KEY (calendar_id) REFERENCES calendar(code) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $m$;

CREATE INDEX IF NOT EXISTS clinic_calendar_id_idx ON clinic (calendar_id);

-- Миграция 0028: meter. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE TABLE IF NOT EXISTS meter (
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

CREATE TABLE IF NOT EXISTS meter_marks (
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

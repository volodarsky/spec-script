-- Миграция 0029: payment. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE TABLE IF NOT EXISTS payment (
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

CREATE TABLE IF NOT EXISTS payment_history (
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

-- Миграция 0039: generations. Сгенерирована specscript evolve; после записи — исходник, можно править руками.
-- specscript: повторно применима: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).

CREATE SEQUENCE IF NOT EXISTS paper_generation_seq MINVALUE 2147483648 MAXVALUE 8589934591 OWNED BY paper.row_version;

ALTER TABLE paper ALTER COLUMN row_version SET DEFAULT nextval('paper_generation_seq') * 1048576;

CREATE SEQUENCE IF NOT EXISTS note_generation_seq MINVALUE 2147483648 MAXVALUE 8589934591 OWNED BY note.row_version;

ALTER TABLE note ALTER COLUMN row_version SET DEFAULT nextval('note_generation_seq') * 1048576;

CREATE SEQUENCE IF NOT EXISTS tag_generation_seq MINVALUE 2147483648 MAXVALUE 8589934591 OWNED BY tag.row_version;

ALTER TABLE tag ALTER COLUMN row_version SET DEFAULT nextval('tag_generation_seq') * 1048576;

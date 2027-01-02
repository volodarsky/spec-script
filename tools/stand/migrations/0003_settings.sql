-- impl: таблицы impl/ (не модель)
CREATE TABLE IF NOT EXISTS disabled (operation text NOT NULL, role text NOT NULL DEFAULT '', PRIMARY KEY (operation, role));
CREATE TABLE IF NOT EXISTS settings (one bool PRIMARY KEY DEFAULT true CHECK (one), version int NOT NULL DEFAULT 1, down bool NOT NULL DEFAULT false);
INSERT INTO settings DEFAULT VALUES ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS receipts (key text PRIMARY KEY, print text NOT NULL, code int NOT NULL, body bytea NOT NULL, at timestamptz NOT NULL DEFAULT now());

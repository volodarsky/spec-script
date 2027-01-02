package impl

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/specscript/specrt"
)

// SettingsSchema — настройки администратора: какие функции отключены у роли (пусто — у всех), их версия и рубильник «источник недоступен».
// Функция — полное имя команды или «Import» — прежнее имя из прикладного реестра.
const SettingsSchema = `CREATE TABLE IF NOT EXISTS disabled (operation text NOT NULL, role text NOT NULL DEFAULT '', PRIMARY KEY (operation, role));
CREATE TABLE IF NOT EXISTS settings (one bool PRIMARY KEY DEFAULT true CHECK (one), version int NOT NULL DEFAULT 1, down bool NOT NULL DEFAULT false);
INSERT INTO settings DEFAULT VALUES ON CONFLICT DO NOTHING;`

// Access — источник запретов: общая для всех экземпляров база, поэтому перемена видна обоим со следующей команды.
func Access(db *pgxpool.Pool) specrt.Policy {
	return func(ctx context.Context, qs []specrt.Question) ([]bool, error) {
		var down bool
		var off []string
		err := db.QueryRow(ctx, "SELECT down, ARRAY(SELECT operation || '/' || role FROM disabled) FROM settings").Scan(&down, &off)
		if err != nil {
			return nil, err
		}
		if down {
			return nil, errors.New("источник прав недоступен")
		}
		out := make([]bool, len(qs))
		for i, q := range qs {
			out[i] = !slices.Contains(off, q.Operation+"/") && !slices.Contains(off, q.Operation+"/"+string(q.Role))
		}
		return out, nil
	}
}

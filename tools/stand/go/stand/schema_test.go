package stand

import (
	"os"
	"testing"

	"specdev/specscript/filert"
	"specdev/stand/impl"
)

const mark = "-- impl: таблицы impl/ (не модель)\n"

// Миграции impl/ — те же тексты, что использует код.
func TestMigrations(t *testing.T) {
	for name, text := range map[string]string{"0002_file_uploads.sql": filert.Schema, "0003_settings.sql": impl.SettingsSchema + "\n" + impl.ReceiptsSchema} {
		path := "../../migrations/" + name
		if os.Getenv("WRITE") != "" {
			if err := os.WriteFile(path, []byte(mark+text+"\n"), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		if b, err := os.ReadFile(path); err != nil || string(b) != mark+text+"\n" {
			t.Error(name, "отличается от текста в коде", err)
		}
	}
}

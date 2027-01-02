package stand

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"specdev/specscript/specrt"
)

// Проект добавил прежний ключ в обёртке, а ключ запроса ставит штатный обработчик: прежний должен остаться.
func TestFormerKeySurvives(t *testing.T) {
	r := httptest.NewRequest("POST", "/docs", strings.NewReader(`{}`))
	r.Header.Set(specrt.IdempotencyHeader, "k")
	r = r.WithContext(specrt.WithFormerKey(r.Context(), "receipt:k", time.Time{}))
	r, err := specrt.Idempotent(r, "a1", "Author", "Doc.Create", "")
	if err != nil {
		t.Fatal(err)
	}
	if known := specrt.KnownKeys(r.Context(), specrt.RequestKey(r.Context())); len(known) != 2 {
		t.Fatalf("прежний ключ потерян, остались %+v", known)
	}
}

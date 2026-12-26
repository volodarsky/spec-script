package specrt

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var seqRe = regexp.MustCompile(`\{seq(?::(\d+))?\}`)

// FormatNumber — номер по шаблону @number: {seq} — число n, {seq:5} — с нулями до 5 знаков, {yyyy} — год.
func FormatNumber(template string, n int64, at time.Time) string {
	s := strings.ReplaceAll(template, "{yyyy}", strconv.Itoa(at.Year()))
	return seqRe.ReplaceAllStringFunc(s, func(m string) string {
		w := seqRe.FindStringSubmatch(m)[1]
		if w == "" {
			return strconv.FormatInt(n, 10)
		}
		width, _ := strconv.Atoi(w)
		return fmt.Sprintf("%0*d", width, n)
	})
}

// NumberNow — номер по шаблону с текущим годом: для given в тестах из сценариев (то же считает симулятор).
func NumberNow(template string, n int64) string { return FormatNumber(template, n, time.Now()) }

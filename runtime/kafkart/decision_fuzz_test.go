package kafkart

import (
	"strconv"
	"testing"

	"github.com/twmb/franz-go/pkg/kgo"
)

// Решение читается одним способом: разобранное, записанное обратно, — та же строка. Никакой хвост не превращает ошибку в no или yes.
func FuzzDecision(f *testing.F) {
	for _, s := range []string{"no", "yes", "yes:12", "no:garbage", "no:", "yes:", "yes:012", "yes:+1", "yes:9223372036854775808", " no", ""} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		d, err := decisionOf(&kgo.Record{Headers: []kgo.RecordHeader{{Key: headerRepeat, Value: []byte(s)}}})
		written := "no"
		if d.repeat {
			written = "yes"
		}
		if d.entry != 0 {
			written += ":" + strconv.FormatInt(d.entry, 10)
		}
		if known := err == nil; known && written != s || !known && (d != decision{} || s == "no" || s == "yes") {
			t.Fatalf("%q: %+v, %v", s, d, err)
		}
	})
}

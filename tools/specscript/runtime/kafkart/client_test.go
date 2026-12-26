package kafkart

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"

	"specdev/specscript/specrt"
)

func TestFromEnv(t *testing.T) {
	for _, c := range []struct{ env, want string }{ // want — часть ошибки; пусто — принято
		{"BROKERS=a:1,b:2", ""},
		{"BROKERS=a:1 SASL_MECHANISM=scram-sha-512 SASL_USERNAME=u SASL_PASSWORD=p TLS=true", ""},
		{"SASL_MECHANISM=PLAIN SASL_USERNAME=u", "имя или пароль — нет"},
		{"SASL_USERNAME=u SASL_PASSWORD=p", "механизм — нет"},
		{"SASL_MECHANISM=GSSAPI SASL_USERNAME=u SASL_PASSWORD=p", "есть PLAIN"},
		{"TLS=да", "VET_KAFKA_TLS: true или false"},
		{"TLS=false TLS_CA=/ca.pem", "VET_KAFKA_TLS_CA задан"},
	} {
		vars := map[string]string{}
		for _, kv := range strings.Fields(c.env) {
			k, v, _ := strings.Cut(kv, "=")
			vars["VET_KAFKA_"+k] = v
		}
		_, err := FromEnv("VET", func(k string) string { return vars[k] })
		if (err == nil) != (c.want == "") || err != nil && !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v, ждали «%s»", c.env, err, c.want)
		}
		if err != nil && strings.Contains(err.Error(), "=p") {
			t.Errorf("%s: пароль в ошибке", c.env)
		}
	}
}

func TestNewClientCA(t *testing.T) {
	bad := filepath.Join(t.TempDir(), "ca.pem")
	if err := os.WriteFile(bad, []byte("не сертификат"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{bad, bad + ".нет"} {
		if _, err := NewClient(Config{Brokers: []string{"127.0.0.1:1"}, CAFile: f}); err == nil {
			t.Errorf("%s: нужна ошибка", f)
		}
	}
}

// Брокер со входом и TLS: scripts/kafka.sh secure печатает адрес, имя, пароль и файл сертификата.
func TestSecureBroker(t *testing.T) {
	v := strings.Fields(os.Getenv("SPEC_KAFKA_SECURE"))
	if len(v) != 4 {
		t.Skip("нет SPEC_KAFKA_SECURE (scripts/kafka.sh secure)")
	}
	ping := func(c Config) error {
		cl, err := NewClient(c)
		if err != nil {
			return err
		}
		defer cl.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return cl.Ping(ctx)
	}
	good := Config{Brokers: v[:1], Username: v[1], Password: v[2], CAFile: v[3]}
	for m, suffix := range map[string]string{"SCRAM-SHA-256": "", "SCRAM-SHA-512": "512"} { // у учётной записи механизм один
		c := good
		c.Mechanism, c.Username = m, good.Username+suffix
		if err := ping(c); err != nil {
			t.Errorf("%s: %v", m, err)
		}
		c.Password += "x"
		if ping(c) == nil {
			t.Errorf("%s: принят неверный пароль", m)
		}
		c.Password, c.CAFile, c.TLS = v[2], "", true
		if ping(c) == nil {
			t.Errorf("%s: принят сертификат неизвестного издателя", m)
		}
	}
}

func TestRecordRoutes(t *testing.T) {
	topics := map[string]string{"Invoice": "app.invoice"}
	routes := Routes{
		"Invoice.Paid":  {Topic: "app.payments", Key: "owner", Headers: []string{"amount", "note", "card"}, Data: true},
		"Invoice.Moved": {Key: "owner"},
	}
	e := func(typ, data string) specrt.Envelope {
		return specrt.Envelope{ID: "7", Type: typ, Source: "app", Aggregate: "Invoice", AggregateID: "i-1", Time: time.Date(2026, 12, 26, 10, 0, 0, 5e8, time.UTC), Data: json.RawMessage(data)}
	}
	headers := func(r *kgo.Record) string {
		var out []string
		for _, h := range r.Headers {
			out = append(out, h.Key+"="+string(h.Value))
		}
		return strings.Join(out, " ")
	}
	data := `{"owner":"кошка \"М\"","amount":9007199254740993,"note":null}`
	r, err := routes.Record(e("Paid", data), topics)
	if err != nil {
		t.Fatal(err)
	}
	if r.Topic != "app.payments" || string(r.Key) != `кошка "М"` || string(r.Value) != data || headers(r) != "type=Paid id=7 source=app time=2026-12-26T10:00:00.5Z amount=9007199254740993" {
		t.Errorf("своё сообщение: %s %s %s %s", r.Topic, r.Key, r.Value, headers(r))
	}
	// тема — агрегата, конверт на месте; поля-ключа в старом событии нет — ключ прежний, доставка не останавливается
	for data, key := range map[string]string{`{"owner":5}`: "5", `{}`: "i-1"} {
		r, err = routes.Record(e("Moved", data), topics)
		if err != nil || r.Topic != "app.invoice" || string(r.Key) != key || !strings.Contains(string(r.Value), `"aggregateId":"i-1"`) {
			t.Errorf("%s: %v %+v", data, err, r)
		}
	}
	// без исключений — общее правило
	r, err = Record(e("Paid", data), topics)
	if err != nil || r.Topic != "app.invoice" || string(r.Key) != "i-1" || headers(r) != "type=Paid id=7" {
		t.Errorf("общее правило: %v %+v", err, r)
	}
	if _, err = routes.Record(specrt.Envelope{Aggregate: "Other", Type: "X"}, topics); err == nil {
		t.Error("нет темы — нужна ошибка")
	}
}

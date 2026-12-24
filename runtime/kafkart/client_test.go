package kafkart

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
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

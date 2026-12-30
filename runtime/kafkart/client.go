package kafkart

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/twmb/franz-go/pkg/kgo"
	"github.com/twmb/franz-go/pkg/sasl"
	"github.com/twmb/franz-go/pkg/sasl/plain"
	"github.com/twmb/franz-go/pkg/sasl/scram"
)

// Config — подключение к брокерам.
type Config struct {
	Brokers []string
	// Mechanism — PLAIN, SCRAM-SHA-256 или SCRAM-SHA-512; пусто — без входа.
	Mechanism, Username, Password string
	TLS                           bool   // шифрование; корневые сертификаты — системные
	CAFile                        string // файл PEM с корневым сертификатом вместо системных; включает TLS
}

// FromEnv — настройки из переменных <prefix>_KAFKA_BROKERS (через запятую), _KAFKA_SASL_MECHANISM, _KAFKA_SASL_USERNAME,
// _KAFKA_SASL_PASSWORD, _KAFKA_TLS (true, false) и _KAFKA_TLS_CA (файл PEM). Неверное сочетание — ошибка с именем переменной.
func FromEnv(prefix string, env func(string) string) (Config, error) {
	v := func(k string) string { return env(prefix + "_KAFKA_" + k) }
	c := Config{Mechanism: strings.ToUpper(v("SASL_MECHANISM")), Username: v("SASL_USERNAME"), Password: v("SASL_PASSWORD"), CAFile: v("TLS_CA")}
	if b := v("BROKERS"); b != "" {
		c.Brokers = strings.Split(b, ",")
	}
	switch v("TLS") {
	case "true":
		c.TLS = true
	case "", "false":
		if v("TLS") == "false" && c.CAFile != "" {
			return c, fmt.Errorf("%s_KAFKA_TLS: false, а %s_KAFKA_TLS_CA задан", prefix, prefix)
		}
	default:
		return c, fmt.Errorf("%s_KAFKA_TLS: true или false", prefix)
	}
	if _, err := c.mechanism(); err != nil {
		return c, fmt.Errorf("%s_KAFKA_SASL_*: %w", prefix, err)
	}
	return c, nil
}

// NewClient — клиент с входом и шифрованием из c; opts — ещё настройки franz-go (сроки, сжатие, свой набор сертификатов).
func NewClient(c Config, opts ...kgo.Opt) (*kgo.Client, error) {
	all := []kgo.Opt{kgo.SeedBrokers(c.Brokers...)}
	m, err := c.mechanism()
	if err != nil {
		return nil, err
	}
	if m != nil {
		all = append(all, kgo.SASL(m))
	}
	if c.TLS || c.CAFile != "" {
		t := &tls.Config{MinVersion: tls.VersionTLS12}
		if c.CAFile != "" {
			pem, err := os.ReadFile(c.CAFile)
			if err != nil {
				return nil, fmt.Errorf("корневой сертификат: %w", err)
			}
			t.RootCAs = x509.NewCertPool()
			if !t.RootCAs.AppendCertsFromPEM(pem) {
				return nil, fmt.Errorf("корневой сертификат %s: в файле нет сертификата PEM", c.CAFile)
			}
		}
		all = append(all, kgo.DialTLSConfig(t))
	}
	return kgo.NewClient(append(all, opts...)...)
}

func (c Config) mechanism() (sasl.Mechanism, error) {
	if c.Mechanism == "" {
		if c.Username != "" || c.Password != "" {
			return nil, errors.New("имя или пароль заданы, а механизм — нет")
		}
		return nil, nil
	}
	if c.Username == "" || c.Password == "" {
		return nil, errors.New("механизм задан, а имя или пароль — нет")
	}
	switch c.Mechanism {
	case "PLAIN":
		return plain.Auth{User: c.Username, Pass: c.Password}.AsMechanism(), nil
	case "SCRAM-SHA-256":
		return scram.Auth{User: c.Username, Pass: c.Password}.AsSha256Mechanism(), nil
	case "SCRAM-SHA-512":
		return scram.Auth{User: c.Username, Pass: c.Password}.AsSha512Mechanism(), nil
	}
	return nil, fmt.Errorf("механизм %s: есть PLAIN, SCRAM-SHA-256 и SCRAM-SHA-512", c.Mechanism)
}

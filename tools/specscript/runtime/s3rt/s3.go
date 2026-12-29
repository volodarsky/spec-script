// Package s3rt — объектное хранилище S3 (AWS, MinIO) для filert.Store. Отдельный модуль Go: SDK попадает в зависимости
// только тех проектов, которые его подключили.
package s3rt

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"specdev/specscript/filert"
)

// Config — подключение к корзине.
type Config struct {
	Endpoint   string // host[:port], без схемы
	Public     string // адрес для ссылок (URL), если снаружи он другой; пуст — Endpoint
	Region     string // по умолчанию us-east-1
	Bucket     string
	PathStyle  bool // корзина — в пути, а не в имени хоста (MinIO)
	Insecure   bool // HTTP без TLS — только для локального стенда
	AccessKey  string
	SecretKey  string
	Creds      *credentials.Credentials // свой источник ключей (роль сервера и т. п.) вместо AccessKey и SecretKey
	MaxSize    int64                    // предел файла: пишется одним запросом; по умолчанию 100 МБ
	Compliance bool                     // защита в режиме COMPLIANCE: срок не снимет никто; иначе GOVERNANCE
	Transport  http.RoundTripper        // свой транспорт (тесты, прокси)
}

func (c Config) String() string {
	return fmt.Sprintf("s3 %s/%s", c.Endpoint, c.Bucket) // без ключей: Config попадает в журнал
}

// GoString — то же для %#v.
func (c Config) GoString() string { return c.String() }

// ErrNotConfigured — не задан ни один из адресов: хранилища у этого запуска нет.
var ErrNotConfigured = errors.New("s3: хранилище не настроено")

// FromEnv читает <prefix>_ENDPOINT, _PUBLIC_ENDPOINT, _REGION, _BUCKET, _PATH_STYLE, _INSECURE, _ACCESS_KEY, _SECRET_KEY.
// Нет ни ENDPOINT, ни BUCKET — ErrNotConfigured. Значения ключей в ошибки не попадают.
func FromEnv(prefix string, env func(string) string) (Config, error) {
	get := func(k string) string { return strings.TrimSpace(env(prefix + "_" + k)) }
	c := Config{Endpoint: get("ENDPOINT"), Public: get("PUBLIC_ENDPOINT"), Region: get("REGION"), Bucket: get("BUCKET"),
		AccessKey: get("ACCESS_KEY"), SecretKey: get("SECRET_KEY")}
	if c.Endpoint == "" && c.Bucket == "" {
		return Config{}, ErrNotConfigured
	}
	for _, f := range []struct {
		k  string
		to *bool
	}{{"PATH_STYLE", &c.PathStyle}, {"INSECURE", &c.Insecure}} {
		if v := get(f.k); v != "" {
			b, err := strconv.ParseBool(v)
			if err != nil {
				return Config{}, fmt.Errorf("s3: %s_%s: true или false", prefix, f.k)
			}
			*f.to = b
		}
	}
	for _, f := range []struct{ k, v string }{{"ENDPOINT", c.Endpoint}, {"BUCKET", c.Bucket}, {"ACCESS_KEY", c.AccessKey}, {"SECRET_KEY", c.SecretKey}} {
		if f.v == "" {
			return Config{}, fmt.Errorf("s3: не задан %s_%s", prefix, f.k)
		}
	}
	for _, f := range []struct{ k, v string }{{"ENDPOINT", c.Endpoint}, {"PUBLIC_ENDPOINT", c.Public}} {
		if strings.ContainsAny(f.v, "/@") {
			return Config{}, fmt.Errorf("s3: %s_%s: нужен адрес host:port без схемы и пути", prefix, f.k)
		}
	}
	return c, nil
}

// Store — корзина S3.
type Store struct {
	c      Config
	client *minio.Client
	public *minio.Client
	idle   func() // закрыть свободные соединения; nil — транспорт чужой
}

var (
	_ filert.Store  = (*Store)(nil)
	_ filert.Lister = (*Store)(nil)
)

// New готовит клиента; в сеть не ходит (проверка корзины — Check).
func New(c Config) (*Store, error) {
	if c.Region == "" {
		c.Region = "us-east-1"
	}
	if c.MaxSize == 0 {
		c.MaxSize = 100 << 20
	}
	creds := c.Creds
	if creds == nil {
		creds = credentials.NewStaticV4(c.AccessKey, c.SecretKey, "")
	}
	lookup := minio.BucketLookupDNS
	if c.PathStyle {
		lookup = minio.BucketLookupPath
	}
	var idle func()
	if c.Transport == nil {
		t, err := minio.DefaultTransport(!c.Insecure)
		if err != nil {
			return nil, fmt.Errorf("s3: %w", err)
		}
		c.Transport, idle = t, t.CloseIdleConnections
	}
	open := func(endpoint string) (*minio.Client, error) {
		cl, err := minio.New(endpoint, &minio.Options{Creds: creds, Secure: !c.Insecure, Region: c.Region, BucketLookup: lookup, Transport: c.Transport, MaxRetries: 3,
			TrailingHeaders: true})
		if err != nil {
			return nil, fmt.Errorf("s3: адрес %s: %w", endpoint, err)
		}
		return cl, nil
	}
	cl, err := open(c.Endpoint)
	if err != nil {
		return nil, err
	}
	s := &Store{c: c, client: cl, public: cl, idle: idle}
	if c.Public != "" {
		if s.public, err = open(c.Public); err != nil {
			return nil, err
		}
	}
	return s, nil
}

// Close закрывает свободные соединения; идущие запросы не обрывает (их срок — у ctx). Повторный вызов безвреден.
func (s *Store) Close() {
	if s.idle != nil {
		s.idle()
	}
}

// Check — готовность корзины: есть, доступна, хранит версии; lock — ещё и умеет защищать от удаления. Ничего не меняет.
func (s *Store) Check(ctx context.Context, lock bool) error {
	ok, err := s.client.BucketExists(ctx, s.c.Bucket)
	if err != nil {
		return fmt.Errorf("s3: корзина %s: %w", s.c.Bucket, wrap(err))
	}
	if !ok {
		return fmt.Errorf("s3: корзины %s нет", s.c.Bucket)
	}
	v, err := s.client.GetBucketVersioning(ctx, s.c.Bucket)
	if err != nil {
		return fmt.Errorf("s3: версии корзины %s: %w", s.c.Bucket, wrap(err))
	}
	if !v.Enabled() {
		return fmt.Errorf("s3: корзина %s не хранит версии", s.c.Bucket)
	}
	if !lock {
		return nil
	}
	mode, _, _, _, err := s.client.GetObjectLockConfig(ctx, s.c.Bucket)
	if minio.ToErrorResponse(err).Code == "ObjectLockConfigurationNotFoundError" || err == nil && mode != "Enabled" {
		return fmt.Errorf("s3: корзина %s создана без защиты от удаления (Object Lock)", s.c.Bucket)
	}
	if err != nil {
		return fmt.Errorf("s3: защита корзины %s: %w", s.c.Bucket, wrap(err))
	}
	return nil
}

func (s *Store) Put(ctx context.Context, key string, r io.Reader, c filert.Content) (filert.Object, error) {
	sum, err := hex.DecodeString(c.SHA256)
	if err != nil || len(sum) != 32 {
		return filert.Object{}, fmt.Errorf("s3: %s: SHA-256 не задан", key)
	}
	if c.Size > s.c.MaxSize {
		return filert.Object{}, fmt.Errorf("s3: %s: %w", key, filert.ErrTooLarge)
	}
	opts := minio.PutObjectOptions{ContentType: c.Type, DisableMultipart: true,
		UserMetadata: map[string]string{"x-amz-checksum-sha256": base64.StdEncoding.EncodeToString(sum)}}
	if c.Mark != "" {
		opts.UserMetadata[markKey] = c.Mark
	}
	opts.SetMatchETagExcept("*") // только под свободный ключ
	info, err := s.client.PutObject(ctx, s.c.Bucket, key, r, c.Size, opts)
	if err == nil {
		return filert.Object{Key: key, Version: info.VersionID, Content: c}, nil
	}
	err = wrap(err)
	if !errors.Is(err, filert.ErrExists) {
		return filert.Object{}, fmt.Errorf("s3: сохранить %s: %w", key, err)
	}
	// ключ занят: возможно, нашей же записью, ответ на которую потерялся
	have, statErr := s.Stat(ctx, key, "")
	if statErr != nil {
		return filert.Object{}, statErr
	}
	if have.Size != c.Size || have.SHA256 != c.SHA256 || have.Mark != c.Mark {
		return filert.Object{}, fmt.Errorf("s3: сохранить %s: %w", key, err)
	}
	return have, nil
}

func (s *Store) Stat(ctx context.Context, key, version string) (filert.Object, error) {
	info, err := s.client.StatObject(ctx, s.c.Bucket, key, minio.StatObjectOptions{VersionID: version, Checksum: true})
	if err != nil {
		return filert.Object{}, fmt.Errorf("s3: %s: %w", key, wrap(err))
	}
	return object(key, info), nil
}

// List — ключи корзины по возрастанию после after; спрятанные удалением без версии сюда не входят. Нужно право s3:ListBucket.
func (s *Store) List(ctx context.Context, after string, limit int) (out []string, err error) {
	ctx, cancel := context.WithCancel(ctx) // остановить перечисление на limit
	defer cancel()
	for info := range s.client.ListObjects(ctx, s.c.Bucket, minio.ListObjectsOptions{Recursive: true, StartAfter: after, MaxKeys: min(limit, 1000)}) {
		if info.Err != nil {
			return nil, fmt.Errorf("s3: перечислить файлы: %w", wrap(info.Err))
		}
		if out = append(out, info.Key); len(out) >= limit {
			break
		}
	}
	return out, nil
}

// markKey — метка загрузки (filert.Content.Mark) в сведениях о файле: x-amz-meta-specscript-upload.
const markKey = "Specscript-Upload"

func object(key string, info minio.ObjectInfo) filert.Object {
	o := filert.Object{Key: key, Version: info.VersionID, Content: filert.Content{Size: info.Size, Type: info.ContentType, Mark: info.UserMetadata[markKey]}}
	if b, err := base64.StdEncoding.DecodeString(info.ChecksumSHA256); err == nil && len(b) == 32 { // у составных файлов — сумма сумм, не наша
		o.SHA256 = hex.EncodeToString(b)
	}
	return o
}

func (s *Store) Get(ctx context.Context, key, version string) (io.ReadCloser, filert.Object, error) {
	obj, err := s.client.GetObject(ctx, s.c.Bucket, key, minio.GetObjectOptions{VersionID: version, Checksum: true})
	if err != nil {
		return nil, filert.Object{}, fmt.Errorf("s3: открыть %s: %w", key, wrap(err))
	}
	info, err := obj.Stat()
	if err != nil {
		_ = obj.Close()
		return nil, filert.Object{}, fmt.Errorf("s3: открыть %s: %w", key, wrap(err))
	}
	return obj, object(key, info), nil
}

// URL не проверяет, есть ли файл и вправе ли его видеть получатель: это делает вызывающий до выдачи ссылки.
func (s *Store) URL(ctx context.Context, key, version, fileName string, ttl time.Duration) (string, error) {
	q := url.Values{}
	if version != "" {
		q.Set("versionId", version)
	}
	if fileName != "" {
		q.Set("response-content-disposition", "attachment; filename*=UTF-8''"+url.PathEscape(fileName))
	}
	u, err := s.public.PresignedGetObject(ctx, s.c.Bucket, key, ttl, q)
	if err != nil {
		return "", fmt.Errorf("s3: ссылка на %s: %w", key, wrap(err))
	}
	return u.String(), nil
}

func (s *Store) Delete(ctx context.Context, key, version string) error {
	if version == "" {
		return fmt.Errorf("s3: удалить %s: нужна версия", key) // без неё S3 только прячет файл
	}
	err := wrap(s.client.RemoveObject(ctx, s.c.Bucket, key, minio.RemoveObjectOptions{VersionID: version}))
	if err == nil || errors.Is(err, filert.ErrNotFound) {
		return nil
	}
	// отказ в правах и защита отвечают одним кодом: различает их срок защиты самой версии
	if _, until, e := s.client.GetObjectRetention(ctx, s.c.Bucket, key, version); e == nil && until != nil && until.After(time.Now()) {
		err = errors.Join(filert.ErrLocked, err)
	}
	return fmt.Errorf("s3: удалить %s: %w", key, err)
}

func (s *Store) Protect(ctx context.Context, key, version string, until time.Time) error {
	mode := minio.Governance
	if s.c.Compliance {
		mode = minio.Compliance
	}
	until = until.UTC().Truncate(time.Second)
	// корзина могла защитить версию сама и на больший срок: сокращать его не пытаемся
	if _, have, err := s.client.GetObjectRetention(ctx, s.c.Bucket, key, version); err == nil && have != nil && !have.Before(until) {
		return nil
	}
	err := s.client.PutObjectRetention(ctx, s.c.Bucket, key, minio.PutObjectRetentionOptions{VersionID: version, Mode: &mode, RetainUntilDate: &until})
	if err != nil {
		return fmt.Errorf("s3: защитить %s: %w", key, wrap(err))
	}
	return nil
}

// wrap — вид ошибки по ответу S3; исходная остаётся внутри.
func wrap(err error) error {
	if err == nil {
		return nil
	}
	var r minio.ErrorResponse
	kind := filert.ErrUnknown
	if errors.As(err, &r) {
		switch {
		case r.Code == "BadDigest", r.Code == "InvalidDigest", r.Code == "XAmzContentChecksumMismatch", r.Code == "XAmzContentSHA256Mismatch", r.Code == "IncompleteBody":
			kind = filert.ErrIntegrity
		case r.Code == "EntityTooLarge":
			kind = filert.ErrTooLarge
		case r.StatusCode == http.StatusPreconditionFailed:
			kind = filert.ErrExists
		case r.StatusCode == http.StatusNotFound && r.Code != "NoSuchBucket", r.StatusCode == http.StatusMethodNotAllowed: // 405 — отметка об удалении
			kind = filert.ErrNotFound
		case r.StatusCode == http.StatusForbidden:
			kind = filert.ErrDenied
		case r.StatusCode >= 400 && r.StatusCode < 500 && r.StatusCode != http.StatusConflict && r.StatusCode != http.StatusRequestTimeout && r.StatusCode != http.StatusTooManyRequests:
			return err // ошибка запроса или настройки: повтор не поможет
		}
	}
	return fmt.Errorf("%w: %w", kind, err)
}

package filert

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Schema — таблица учёта загрузок: проект кладёт её в свою миграцию impl/ (specscript evolve --impl <имя>). Повторно применима и
// переводит таблицу прежней версии: после обновления этот же текст кладут в новую миграцию (docs/storage.md, «Обновление учёта»).
const Schema = `CREATE TABLE IF NOT EXISTS file_uploads (
  id           text PRIMARY KEY,
  op           text NOT NULL,
  owner        text NOT NULL,
  purpose      text NOT NULL,
  name         text NOT NULL,
  key          text NOT NULL UNIQUE,
  version      text NOT NULL DEFAULT '',
  size         bigint NOT NULL,
  sha256       text NOT NULL,
  content_type text NOT NULL,
  state        text NOT NULL CHECK (state IN ('reserved', 'stored', 'bound', 'protected', 'removing', 'removed', 'orphan')),
  ref          text NOT NULL DEFAULT '',
  attempts     int NOT NULL DEFAULT 0,
  next_at      timestamptz NOT NULL DEFAULT now(),
  last_error   text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  bound_at     timestamptz,
  UNIQUE (owner, op)
);
-- 1.98.0: чья версия, до какого срока хранить, когда отвязан, кто сейчас уборщик, отпечаток остальных параметров запроса
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS owned boolean NOT NULL DEFAULT false;
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS keep_until timestamptz;
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS released_at timestamptz;
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS lease text NOT NULL DEFAULT '';
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS input text NOT NULL DEFAULT '';
-- 1.99.0: в каком хранилище файл (Uploads.Spaces); нужно, только если хранилищ несколько
ALTER TABLE file_uploads ADD COLUMN IF NOT EXISTS resource text NOT NULL DEFAULT '';
-- прежние строки: версия точно наша, если в ключе — случайный номер загрузки; отвязанные до установки защиты — сначала защитить
UPDATE file_uploads SET owned = true WHERE NOT owned AND version <> '' AND key LIKE '%/' || id;
UPDATE file_uploads SET state = 'bound', released_at = now(), attempts = 0, next_at = now() WHERE state = 'removing' AND bound_at IS NOT NULL AND released_at IS NULL;
DROP INDEX IF EXISTS file_uploads_next_idx;
CREATE INDEX IF NOT EXISTS file_uploads_due_idx ON file_uploads (next_at) WHERE state IN ('reserved', 'stored', 'bound', 'removing') OR (state = 'protected' AND released_at IS NOT NULL);
COMMENT ON TABLE file_uploads IS 'Загрузки файлов: намерение, файл в хранилище, привязка к записи, защита или удаление';
`

// Состояния загрузки: reserved → stored → bound → protected; не привязанная к сроку — removing → removed. Есть ли на файл ссылка,
// состояние не говорит: отвязанный (released_at) остаётся bound или protected до конца срока хранения, затем — removing → removed.
// orphan — сам сервис удалить не вправе: под ключом чужой файл или хранилище не отпускает; разбирает человек.
const (
	Reserved  = "reserved"
	Stored    = "stored"
	Bound     = "bound"
	Protected = "protected"
	Removing  = "removing"
	Removed   = "removed"
	Orphan    = "orphan"
)

// Ошибки порядка загрузки.
var (
	ErrOpTaken   error = &problem{"под этим ключом операции уже загружали другой файл", "UploadKeyTaken", http.StatusConflict}
	ErrNotStored       = errors.New("файл ещё не загружен")
	ErrExpired   error = &problem{"срок загрузки истёк", "UploadExpired", http.StatusConflict}
	ErrBound           = errors.New("файл уже привязан к другой записи")
	ErrNoUpload  error = &problem{"загрузки нет", "NotFound", http.StatusNotFound}
)

// explained — ошибка с пояснением для клиента: код и статус — у error.
type explained struct {
	error
	detail string
}

func (e *explained) Unwrap() error      { return e.error }
func (e *explained) HTTPDetail() string { return e.detail }

var errNoMatch error = &explained{ErrOpTaken, "у загрузки с этим ключом условие If-Match не записано: прочитайте запись и, если команда не выполнена, повторите с новым ключом"}

// Upload — загрузка файла.
type Upload struct {
	ID, Op, Owner, Purpose, Name string
	Object
	State, Ref string
	Resource   string        // хранилище из Uploads.Spaces; хранилище одно — пусто
	Left       time.Duration // сколько осталось до срока (часы базы)
	BoundAt    *time.Time
	KeepUntil  *time.Time // до какого времени файл нельзя удалить; nil — срока нет
	Released   bool       // записи файл больше не нужен
	Generation int64      // номер создания записи, которой касался запрос (specrt.Generation); 0 — не записан
	input      string     // отпечаток остальных параметров запроса
	owned      bool       // версия — наша: по метке или по случайному ключу
	lease      string
	keepLeft   *float64 // секунд до KeepUntil по часам базы
}

// Request — намерение загрузить файл. Op — ключ операции: повтор с ним возвращает ту же загрузку (чужую — никогда).
type Request struct {
	Op, Owner, Purpose, Name string
	Key                      string // ключ в хранилище; пуст — <purpose>/ГГГГ/ММ/ДД/<id>
	Resource                 string // хранилище из Uploads.Spaces; хранилище одно — не нужно
	Input                    string // отпечаток остальных параметров запроса (Fingerprint): с другими параметрами повтор — ErrOpTaken
	Match                    string // условие If-Match запроса; с другим условием повтор — ErrOpTaken
	Generation               int64  // номер создания записи (specrt.Generation): остаётся у загрузки, повтор его не меняет
	Content
}

// Uploads ведёт загрузки. Сеть — всегда вне транзакции базы, намерение записано до обращения к хранилищу, поэтому
// после сбоя на любом шаге остаётся либо привязанный файл, либо строка, по которой Sweep закончит дело.
type Uploads struct {
	DB    *pgxpool.Pool
	Store Store
	TTL   time.Duration // срок от Reserve до Bind; по умолчанию час
	Grace time.Duration // сколько ждать после срока, прежде чем удалять: запись могла ещё идти; по умолчанию 10 минут
	Keep  time.Duration // защита от удаления после привязки; 0 — не нужна
	Tries int           // попыток Sweep на одну загрузку, затем — Stuck; по умолчанию 10
	Lease time.Duration // на сколько Sweep забирает загрузку; по умолчанию 5 минут
	OnErr func(error)   // ошибки Run; по умолчанию — молча
	// Spaces — хранилища по именам, если их несколько: у каждого свой срок. Store и Keep тогда пусты. Таблица учёта общая, ключ операции — тоже.
	Spaces map[string]*Space
	// Scan — отложенная проверка файлов (AttachLater); nil — команда выполняется сразу. Wait — сколько ждать ответа, по умолчанию сутки.
	Scan Scan
	Wait time.Duration
	// Commands — как собрать отложенную команду, по имени «Агрегат.Команда»; заполняют сгенерированные маршруты.
	Commands map[string]func(Held) (Attach, error)
}

// Space — одно из хранилищ Uploads.
type Space struct {
	Store Store
	Keep  time.Duration // защита от удаления после привязки; 0 — не нужна
	Scan  Scan          // отложенная проверка; nil — команда выполняется сразу
	Wait  time.Duration // сколько ждать ответа проверки; по умолчанию сутки
}

// names — имена хранилищ; одно, без имени — [""].
func (s *Uploads) names() []string {
	if len(s.Spaces) == 0 {
		return []string{""}
	}
	return slices.Sorted(maps.Keys(s.Spaces))
}

func (s *Uploads) space(name string) (*Space, error) {
	if len(s.Spaces) == 0 {
		return &Space{Store: s.Store, Keep: s.Keep}, nil
	}
	if x := s.Spaces[name]; x != nil {
		return x, nil
	}
	return nil, fmt.Errorf("filert: хранилища «%s» у сервиса нет, есть: %s", name, strings.Join(s.names(), ", "))
}

// StoreOf — хранилище, где лежит файл загрузки.
func (s *Uploads) StoreOf(u Upload) (Store, error) {
	x, err := s.space(u.Resource)
	if err != nil {
		return nil, err
	}
	return x.Store, nil
}

// cols — столбцы загрузки. resource читается, только если хранилищ несколько: таблице 1.98 с одним хранилищем новая миграция не нужна.
func (s *Uploads) cols() string {
	if len(s.Spaces) == 0 {
		return cols
	}
	return strings.TrimSuffix(cols, "''") + "resource"
}

// in — условие «строка этого хранилища».
func (s *Uploads) in(name string) string {
	if len(s.Spaces) == 0 {
		return "true"
	}
	return "resource = '" + strings.ReplaceAll(name, "'", "''") + "'"
}

func or[T comparable](v, def T) T {
	var zero T
	if v == zero {
		return def
	}
	return v
}

const cols = `id, op, owner, purpose, name, key, version, size, sha256, content_type, state, ref,
  extract(epoch FROM expires_at - now())::float8, bound_at, keep_until, released_at IS NOT NULL, input, owned, lease,
  extract(epoch FROM keep_until - now())::float8, ''`

type querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func one(ctx context.Context, q querier, sql string, args ...any) (Upload, error) {
	var u Upload
	var left float64
	err := q.QueryRow(ctx, sql, args...).Scan(&u.ID, &u.Op, &u.Owner, &u.Purpose, &u.Name, &u.Key, &u.Version, &u.Size, &u.SHA256,
		&u.Type, &u.State, &u.Ref, &left, &u.BoundAt, &u.KeepUntil, &u.Released, &u.input, &u.owned, &u.lease, &u.keepLeft, &u.Resource)
	u.Left = time.Duration(left * float64(time.Second))
	u.Generation, u.input = cutGeneration(u.input)
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrNoUpload
	}
	return u, err
}

func token() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// Reserve записывает намерение. Тот же Op того же владельца — та же загрузка в её нынешнем состоянии (Bound — Ref уже
// известен, команду повторять не нужно); с другим файлом — ErrOpTaken.
func (s *Uploads) Reserve(ctx context.Context, r Request) (Upload, error) {
	if r.Op == "" || r.Owner == "" || r.SHA256 == "" {
		return Upload{}, errors.New("filert: нужны Op, Owner и SHA256")
	}
	if _, err := s.space(r.Resource); err != nil {
		return Upload{}, err
	}
	column, value := "", ""
	args := []any{}
	if len(s.Spaces) == 0 {
		r.Resource = ""
	} else {
		column, value, args = ", resource", ", $12", append(args, r.Resource)
	}
	r.Mark = ""
	plain := r.Input
	r.Input = withMatch(r.Input, r.Match)
	id := token()
	key := or(r.Key, r.Purpose+"/"+time.Now().UTC().Format("2006/01/02")+"/"+id)
	u, err := one(ctx, s.DB, `INSERT INTO file_uploads (id, op, owner, purpose, name, key, size, sha256, content_type, input, state, expires_at`+column+`)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $11, 'reserved', now() + make_interval(secs => $10)`+value+`)
ON CONFLICT (owner, op) DO NOTHING RETURNING `+s.cols(),
		append([]any{id, r.Op, r.Owner, r.Purpose, r.Name, key, r.Size, r.SHA256, r.Type, or(s.TTL, time.Hour).Seconds(), withGeneration(r.Input, r.Generation)}, args...)...)
	if !errors.Is(err, ErrNoUpload) {
		return u, err
	}
	u, err = one(ctx, s.DB, "SELECT "+s.cols()+" FROM file_uploads WHERE owner = $1 AND op = $2", r.Owner, r.Op)
	if err == nil && (u.Content != r.Content || u.Purpose != r.Purpose || u.Name != r.Name || u.input != r.Input || u.Resource != r.Resource) {
		if r.Match != "" && u.input == plain { // либо загрузка записана до 1.113, либо первый запрос был без If-Match: какой версии он касался, неизвестно
			return Upload{}, errNoMatch
		}
		return Upload{}, ErrOpTaken
	}
	return u, err
}

// Send кладёт файл в хранилище и записывает его версию. Уже загружен — ничего не делает. Повторять можно сколько угодно.
func (s *Uploads) Send(ctx context.Context, u Upload, r io.Reader) (Upload, error) {
	switch u.State {
	case Stored, Bound, Protected:
		return u, nil
	case Removing, Removed, Orphan:
		return u, ErrExpired
	}
	if u.Left <= 0 {
		return u, ErrExpired
	}
	store, err := s.StoreOf(u)
	if err != nil {
		return u, err
	}
	put, cancel := context.WithTimeout(ctx, u.Left)
	defer cancel()
	c := u.Content
	c.Mark = u.ID
	o, err := store.Put(put, u.Key, r, c)
	if errors.Is(err, ErrExists) { // под ключом чужое: уборка его не тронет
		_, dbErr := s.DB.Exec(context.WithoutCancel(ctx), "UPDATE file_uploads SET state = 'orphan', last_error = $2 WHERE id = $1 AND state = 'reserved'", u.ID, err.Error())
		return u, errors.Join(err, dbErr)
	}
	if err != nil {
		return u, err
	}
	got, err := one(ctx, s.DB, `UPDATE file_uploads SET state = 'stored', version = $2, owned = $3
WHERE id = $1 AND state = 'reserved' AND expires_at > now() RETURNING `+s.cols(), u.ID, o.Version, o.Mark == u.ID)
	if !errors.Is(err, ErrNoUpload) {
		return got, err
	}
	// строку изменил кто-то другой: одновременный повтор уже записал ту же версию либо срок истёк, и файл уберёт Sweep
	got, err = s.Get(ctx, u.ID)
	if err != nil {
		return u, err
	}
	switch got.State {
	case Stored, Bound, Protected:
		return got, nil
	case Removed: // Sweep закончил раньше, чем дошла запись: больше убрать некому
		if o.Mark != u.ID {
			_, err = s.DB.Exec(ctx, "UPDATE file_uploads SET state = 'orphan', version = $2, last_error = $3 WHERE id = $1 AND state = 'removed'", u.ID, o.Version, errForeign.Error())
			return got, errors.Join(ErrExpired, err)
		}
		return got, errors.Join(ErrExpired, store.Delete(ctx, u.Key, o.Version))
	}
	return got, ErrExpired
}

// Bind привязывает загруженный файл к записи — в транзакции команды tx: откат команды вернёт файл в «загружен». Срок хранения (Keep)
// записывается здесь же, по часам базы, и от настройки следующего запуска уже не зависит. ref — id записи: его увидит повтор той же
// операции. Файл уже привязан — ErrBound, даже к той же записи: операция выполнена, второй раз её не применяют.
func (s *Uploads) Bind(ctx context.Context, tx pgx.Tx, id, owner, purpose, ref string) error {
	u, err := one(ctx, tx, "SELECT "+s.cols()+" FROM file_uploads WHERE id = $1", id)
	if err != nil {
		return err
	}
	x, err := s.space(u.Resource)
	if err != nil {
		return err
	}
	return bind(ctx, tx, id, owner, purpose, ref, x.Keep, false)
}

// Bind — привязка без срока хранения в строке: его добавит Sweep, если у Uploads задан Keep. Повтор с тем же ref — не ошибка.
// В новом коде — Uploads.Bind.
func Bind(ctx context.Context, tx pgx.Tx, id, owner, purpose, ref string) error {
	return bind(ctx, tx, id, owner, purpose, ref, 0, true)
}

func bind(ctx context.Context, tx pgx.Tx, id, owner, purpose, ref string, keep time.Duration, again bool) error {
	u, err := one(ctx, tx, "SELECT "+cols+" FROM file_uploads WHERE id = $1 AND owner = $2 AND purpose = $3 FOR UPDATE", id, owner, purpose)
	if err != nil {
		return err
	}
	switch u.State {
	case Stored:
		if u.Left <= 0 {
			return ErrExpired
		}
	case Reserved:
		return ErrNotStored
	case Bound, Protected:
		if again && u.Ref == ref && !u.Released {
			return nil
		}
		return ErrBound
	default:
		return ErrExpired
	}
	_, err = tx.Exec(ctx, `UPDATE file_uploads SET state = 'bound', ref = $2, bound_at = now(), next_at = now(), attempts = 0,
  keep_until = CASE WHEN $3::float8 > 0 THEN now() + make_interval(secs => $3) END WHERE id = $1`, id, ref, keep.Seconds())
	return err
}

// Release отвязывает файл от записи ref — в транзакции команды, которая его убирает. Of его больше не отдаст, а из хранилища его удалит
// Sweep: сразу, а если задан срок хранения — когда он выйдет. Повтор — не ошибка.
func Release(ctx context.Context, tx pgx.Tx, id, ref string) error {
	u, err := one(ctx, tx, "SELECT "+cols+" FROM file_uploads WHERE id = $1 AND ref = $2 FOR UPDATE", id, ref)
	if err != nil || u.Released {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE file_uploads SET released_at = now(), attempts = 0,
  next_at = CASE WHEN state = 'protected' THEN greatest(now(), keep_until) ELSE now() END WHERE id = $1 AND state IN ('bound', 'protected')`, id)
	return err
}

// ReleaseGone отвязывает от записи ref файлы, которых в ней больше нет: были was, стали now. Файл со сроком хранения остаётся в хранилище до
// его конца; файл, который клали не через Uploads, сервис не трогает. Вызывает сгенерированное хранилище при записи (Save).
func ReleaseGone(ctx context.Context, tx pgx.Tx, ref string, was, now []string) error {
	for _, id := range was {
		if slices.Contains(now, id) {
			continue
		}
		if err := Release(ctx, tx, id, ref); err != nil && !errors.Is(err, ErrNoUpload) {
			return fmt.Errorf("файл %s: %w", id, err)
		}
	}
	return nil
}

// Of — файл, привязанный к записи ref; другой записи, не привязан или отвязан — ErrNoUpload, даже если срок хранения ещё идёт.
func (s *Uploads) Of(ctx context.Context, ref, id string) (Upload, error) {
	return one(ctx, s.DB, "SELECT "+s.cols()+" FROM file_uploads WHERE id = $1 AND ref = $2 AND state IN ('bound', 'protected') AND released_at IS NULL", id, ref)
}

// Check — есть ли таблица учёта и та ли она: без неё сервис с файлами не запускают.
func (s *Uploads) Check(ctx context.Context) error {
	if len(s.Spaces) > 0 && (s.Store != nil || s.Keep != 0 || s.Scan != nil) {
		return fmt.Errorf("хранилищ несколько (%s): Store, Keep и Scan — у каждого своё, Uploads.Spaces", strings.Join(s.names(), ", "))
	}
	if _, err := s.DB.Exec(ctx, "SELECT "+s.cols()+" FROM file_uploads LIMIT 0"); err != nil {
		return fmt.Errorf("таблица file_uploads: нужна миграция с текстом filert.Schema (specscript evolve --impl <имя>), и после обновления SpecScript — новая: %w", err)
	}
	if err := s.checkSchema(ctx); err != nil {
		return err
	}
	if len(s.Spaces) == 0 {
		return s.checkOne(ctx)
	}
	var lost string
	err := s.DB.QueryRow(ctx, "SELECT resource FROM file_uploads WHERE state <> 'removed' AND resource <> ALL($1) LIMIT 1", s.names()).Scan(&lost)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil
	case err != nil:
		return err
	case lost == "": // прежде хранилище было одно, и имени у строк нет
		return fmt.Errorf("file_uploads: у прежних загрузок не названо хранилище; файлы лежат в одном из: %s — назовите его миграцией: UPDATE file_uploads SET resource = '<имя>' WHERE resource = ''", strings.Join(s.names(), ", "))
	}
	return fmt.Errorf("file_uploads: есть файлы хранилища «%s», а у сервиса его нет (есть: %s)", lost, strings.Join(s.names(), ", "))
}

// checkOne — хранилище теперь одно, а было несколько: файлы остальных нельзя ни отдавать, ни убирать из него.
func (s *Uploads) checkOne(ctx context.Context) error {
	var named bool
	if err := s.DB.QueryRow(ctx, "SELECT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'file_uploads'::regclass AND attname = 'resource' AND NOT attisdropped)").Scan(&named); err != nil || !named {
		return err
	}
	var from, to *string
	if err := s.DB.QueryRow(ctx, "SELECT min(resource), max(resource) FROM file_uploads WHERE state <> 'removed' AND resource <> ''").Scan(&from, &to); err != nil {
		return err
	}
	if from != nil && *from != *to {
		return fmt.Errorf("file_uploads: файлы лежат в разных хранилищах («%s», «%s»), а у сервиса оно одно: перечислите все в Uploads.Spaces", *from, *to)
	}
	return nil
}

// Get — загрузка по id.
func (s *Uploads) Get(ctx context.Context, id string) (Upload, error) {
	return one(ctx, s.DB, "SELECT "+s.cols()+" FROM file_uploads WHERE id = $1", id)
}

// ByOp — загрузка по ключу операции её владельца: выполнен ли уже этот запрос (Ref). Нет — ErrNoUpload.
func (s *Uploads) ByOp(ctx context.Context, owner, op string) (Upload, error) {
	return one(ctx, s.DB, "SELECT "+s.cols()+" FROM file_uploads WHERE owner = $1 AND op = $2", owner, op)
}

// ByKey — загрузка по ключу файла; ErrNoUpload — файл клали не через Uploads (прежние записи): читать последнюю версию.
func (s *Uploads) ByKey(ctx context.Context, key string) (Upload, error) {
	return one(ctx, s.DB, "SELECT "+s.cols()+" FROM file_uploads WHERE key = $1", key)
}

// until — конец срока хранения строки: записанный при привязке, а у прежних строк и у Bind без Uploads — от нынешнего Keep ($1, секунды).
const until = "coalesce(keep_until, CASE WHEN $1::float8 > 0 THEN bound_at + make_interval(secs => $1) END)"

// due — за что берётся Sweep ($2 — Grace). Отвязанный файл под защитой, срок которой неизвестен, не трогает никто: он в Backlog.Orphans.
const due = `(state = 'removing' OR (state IN ('reserved', 'stored') AND expires_at + make_interval(secs => $2) <= now())
  OR (state = 'bound' AND (released_at IS NOT NULL OR ` + until + ` IS NOT NULL))
  OR (state = 'protected' AND released_at IS NOT NULL AND ` + until + ` <= now()))`

// Sweep доводит до конца одну загрузку: привязанную защищает; удаляет просроченную без привязки и отвязанную, срок хранения которой вышел.
// false — нечего делать. Экземпляров сервиса может быть несколько: загрузку забирает один, на срок Lease; итог опоздавшего не запишется.
func (s *Uploads) Sweep(ctx context.Context) (bool, error) {
	for _, name := range s.names() {
		if more, err := s.sweep(ctx, name); more || err != nil {
			return more, err
		}
	}
	return false, nil
}

func (s *Uploads) sweep(ctx context.Context, name string) (bool, error) {
	x, err := s.space(name)
	if err != nil {
		return false, err
	}
	u, err := one(ctx, s.DB, `UPDATE file_uploads SET attempts = attempts + 1, next_at = now() + make_interval(secs => $3), lease = $4, keep_until = `+until+`,
  state = CASE WHEN state = 'bound' AND (released_at IS NULL OR `+until+` > now()) THEN state ELSE 'removing' END
WHERE id = (SELECT id FROM file_uploads WHERE next_at <= now() AND attempts < $5 AND `+s.in(name)+` AND `+due+`
  ORDER BY next_at LIMIT 1 FOR UPDATE SKIP LOCKED)
RETURNING `+s.cols(), x.Keep.Seconds(), or(s.Grace, 10*time.Minute).Seconds(), or(s.Lease, 5*time.Minute).Seconds(), token(), or(s.Tries, 10))
	if errors.Is(err, ErrNoUpload) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	step, cancel := context.WithTimeout(ctx, or(s.Lease, 5*time.Minute)/2)
	defer cancel()
	state, note := Protected, ""
	switch {
	case u.State == Bound && *u.keepLeft <= 0: // так долго не удавалось: защищать поздно, а файл записи нужен
		note = "срок хранения вышел раньше, чем удалось поставить защиту"
	case u.State == Bound:
		err = x.Store.Protect(step, u.Key, u.Version, *u.KeepUntil)
	default:
		state, err = Removed, s.remove(step, x.Store, u)
		if errors.Is(err, ErrLocked) || errors.Is(err, errForeign) {
			state, note, err = Orphan, err.Error(), nil
		}
	}
	if errors.Is(err, errLease) {
		return true, nil
	}
	if err != nil {
		// следующая попытка — через 10 с, 20 с, 40 с… не реже раза в час
		_, dbErr := s.DB.Exec(ctx, `UPDATE file_uploads SET last_error = $2,
  next_at = now() + make_interval(secs => least(3600, 5 * 2 ^ least(attempts, 10))) WHERE id = $1 AND lease = $3`, u.ID, err.Error(), u.lease)
		return true, errors.Join(fmt.Errorf("загрузка %s: %w", u.ID, err), dbErr)
	}
	// отвязали, пока ставилась защита, — срок ждёт следующий Sweep
	_, err = s.DB.Exec(ctx, `UPDATE file_uploads SET state = $2, last_error = $3, attempts = 0, next_at = coalesce(keep_until, now())
WHERE id = $1 AND state = $4 AND lease = $5`, u.ID, state, note, u.State, u.lease)
	if note != "" {
		err = errors.Join(fmt.Errorf("загрузка %s: %s", u.ID, note), err)
	}
	return true, err
}

var (
	errForeign = errors.New("под ключом загрузки лежит файл без её метки: удалить его сервис не вправе")
	errLease   = errors.New("загрузку взял другой уборщик")
)

// remove удаляет версию, которую положила эта загрузка. Версия неизвестна (сбой между записью файла и отметкой) или не подтверждена —
// решает метка на файле: сначала найденная версия записывается в учёт, затем удаляется именно она.
func (s *Uploads) remove(ctx context.Context, store Store, u Upload) error {
	if !u.owned {
		o, err := store.Stat(ctx, u.Key, u.Version)
		if errors.Is(err, ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if o.Mark != u.ID || o.Size != u.Size || o.SHA256 != u.SHA256 || o.Version == "" {
			return errForeign
		}
		tag, err := s.DB.Exec(ctx, "UPDATE file_uploads SET version = $2, owned = true WHERE id = $1 AND lease = $3", u.ID, o.Version, u.lease)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return errLease
		}
		u.Version = o.Version
	}
	return store.Delete(ctx, u.Key, u.Version)
}

// Run — фоновая задача (app.Options.Background): Sweep, пока есть работа, затем пауза every.
func (s *Uploads) Run(ctx context.Context, every time.Duration) error {
	return s.loop(ctx, every, s.Sweep)
}

func (s *Uploads) loop(ctx context.Context, every time.Duration, step func(context.Context) (bool, error)) error {
	for {
		more, err := step(ctx)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil && s.OnErr != nil {
			s.OnErr(err)
		}
		if more {
			continue
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(every):
		}
	}
}

// Backlog — что не доведено до конца: сколько ждут Sweep, сколько он бросил (Stuck), сколько ждут человека (Orphans: чужой файл под ключом,
// хранилище не отпускает, срок защиты неизвестен) и возраст самой старой. Отвязанные файлы, чей срок хранения ещё идёт, сюда не входят.
type Backlog struct {
	Waiting, Stuck, Orphans int
	Oldest                  time.Duration
	// Checking — сколько файлов ждут отложенной проверки или своей команды; CheckStuck — из них брошено: попытки кончились.
	Checking, CheckStuck int
}

func (s *Uploads) Backlog(ctx context.Context) (all Backlog, err error) {
	for _, name := range s.names() {
		b, err := s.backlog(ctx, name)
		if err != nil {
			return all, err
		}
		all.Waiting, all.Stuck, all.Orphans, all.Oldest = all.Waiting+b.Waiting, all.Stuck+b.Stuck, all.Orphans+b.Orphans, max(all.Oldest, b.Oldest)
	}
	if s.Deferred() {
		err = s.DB.QueryRow(ctx, "SELECT count(*), count(*) FILTER (WHERE attempts >= $1 AND next_at <= now()) FROM file_checks WHERE state IN ('waiting', 'passed')", or(s.Tries, 10)).Scan(&all.Checking, &all.CheckStuck)
	}
	return all, err
}

func (s *Uploads) backlog(ctx context.Context, name string) (b Backlog, err error) {
	x, err := s.space(name)
	if err != nil {
		return b, err
	}
	var age float64
	err = s.DB.QueryRow(ctx, `SELECT count(*) FILTER (WHERE due AND attempts < $3), count(*) FILTER (WHERE due AND attempts >= $3), count(*) FILTER (WHERE NOT due),
  coalesce(extract(epoch FROM now() - min(at)), 0)::float8
FROM (SELECT attempts, `+due+` AS due, state, released_at, `+until+` AS until, coalesce(released_at, bound_at, expires_at) AS at FROM file_uploads WHERE `+s.in(name)+`) x
WHERE due OR state = 'orphan' OR (state = 'protected' AND released_at IS NOT NULL AND until IS NULL)`, x.Keep.Seconds(), 0.0, or(s.Tries, 10)).Scan(&b.Waiting, &b.Stuck, &b.Orphans, &age)
	b.Oldest = time.Duration(age * float64(time.Second))
	return b, err
}

// Resume возвращает брошенную загрузку в работу: Sweep или CheckNext возьмётся за неё сразу.
func (s *Uploads) Resume(ctx context.Context, id string) error {
	if s.Deferred() {
		tag, err := s.DB.Exec(ctx, "UPDATE file_checks SET attempts = 0, next_at = now() WHERE upload_id = $1 AND state IN ('waiting', 'passed')", id)
		if err != nil || tag.RowsAffected() > 0 {
			return err
		}
	}
	tag, err := s.DB.Exec(ctx, `UPDATE file_uploads SET attempts = 0, next_at = now(), state = CASE WHEN state = 'orphan' THEN 'removing' ELSE state END
WHERE id = $1 AND state IN ('bound', 'removing', 'orphan')`, id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoUpload
	}
	return err
}

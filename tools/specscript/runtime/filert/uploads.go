package filert

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Schema — таблица учёта загрузок: проект кладёт её в свою миграцию impl/ (specscript evolve --impl <имя>).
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
CREATE INDEX IF NOT EXISTS file_uploads_next_idx ON file_uploads (next_at) WHERE state IN ('reserved', 'stored', 'bound', 'removing');
COMMENT ON TABLE file_uploads IS 'Загрузки файлов: намерение, файл в хранилище, привязка к записи, защита или удаление';
`

// Состояния загрузки: reserved → stored → bound → protected; не привязанная к сроку — removing → removed
// (файл под защитой, удалить нельзя — orphan: разбирает человек).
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

// Upload — загрузка файла.
type Upload struct {
	ID, Op, Owner, Purpose, Name string
	Object
	State, Ref string
	Left       time.Duration // сколько осталось до срока (часы базы)
	BoundAt    *time.Time
}

// Request — намерение загрузить файл. Op — ключ операции: повтор с ним возвращает ту же загрузку (чужую — никогда).
type Request struct {
	Op, Owner, Purpose, Name string
	Key                      string // ключ в хранилище; пуст — <purpose>/ГГГГ/ММ/ДД/<id>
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
}

func or[T comparable](v, def T) T {
	var zero T
	if v == zero {
		return def
	}
	return v
}

const cols = `id, op, owner, purpose, name, key, version, size, sha256, content_type, state, ref,
  extract(epoch FROM expires_at - now())::float8, bound_at`

type querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func one(ctx context.Context, q querier, sql string, args ...any) (Upload, error) {
	var u Upload
	var left float64
	err := q.QueryRow(ctx, sql, args...).Scan(&u.ID, &u.Op, &u.Owner, &u.Purpose, &u.Name, &u.Key, &u.Version, &u.Size, &u.SHA256,
		&u.Type, &u.State, &u.Ref, &left, &u.BoundAt)
	u.Left = time.Duration(left * float64(time.Second))
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrNoUpload
	}
	return u, err
}

// Reserve записывает намерение. Тот же Op того же владельца — та же загрузка в её нынешнем состоянии (Bound — Ref уже
// известен, команду повторять не нужно); с другим файлом — ErrOpTaken.
func (s *Uploads) Reserve(ctx context.Context, r Request) (Upload, error) {
	if r.Op == "" || r.Owner == "" || r.SHA256 == "" {
		return Upload{}, errors.New("filert: нужны Op, Owner и SHA256")
	}
	var b [16]byte
	_, _ = rand.Read(b[:])
	id := hex.EncodeToString(b[:])
	key := or(r.Key, r.Purpose+"/"+time.Now().UTC().Format("2006/01/02")+"/"+id)
	u, err := one(ctx, s.DB, `INSERT INTO file_uploads (id, op, owner, purpose, name, key, size, sha256, content_type, state, expires_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'reserved', now() + make_interval(secs => $10))
ON CONFLICT (owner, op) DO NOTHING RETURNING `+cols,
		id, r.Op, r.Owner, r.Purpose, r.Name, key, r.Size, r.SHA256, r.Type, or(s.TTL, time.Hour).Seconds())
	if !errors.Is(err, ErrNoUpload) {
		return u, err
	}
	u, err = one(ctx, s.DB, "SELECT "+cols+" FROM file_uploads WHERE owner = $1 AND op = $2", r.Owner, r.Op)
	if err == nil && (u.Content != r.Content || u.Purpose != r.Purpose || u.Name != r.Name) {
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
	put, cancel := context.WithTimeout(ctx, u.Left)
	defer cancel()
	o, err := s.Store.Put(put, u.Key, r, u.Content)
	if err != nil {
		return u, err
	}
	got, err := one(ctx, s.DB, `UPDATE file_uploads SET state = 'stored', version = $2
WHERE id = $1 AND state = 'reserved' AND expires_at > now() RETURNING `+cols, u.ID, o.Version)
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
		return got, errors.Join(ErrExpired, s.Store.Delete(ctx, u.Key, o.Version))
	}
	return got, ErrExpired
}

// Bind привязывает загруженный файл к записи — в транзакции команды tx: откат команды вернёт файл в «загружен».
// ref — id записи: его увидит повтор той же операции. Повтор с тем же ref — не ошибка.
func Bind(ctx context.Context, tx pgx.Tx, id, owner, purpose, ref string) error {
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
		if u.Ref == ref {
			return nil
		}
		return ErrBound
	default:
		return ErrExpired
	}
	_, err = tx.Exec(ctx, "UPDATE file_uploads SET state = 'bound', ref = $2, bound_at = now(), next_at = now(), attempts = 0 WHERE id = $1", id, ref)
	return err
}

// Release отвязывает файл от записи ref — в транзакции команды, которая его убирает: из хранилища файл удалит Sweep уже после неё.
// Под защитой (Keep) — ErrLocked: такой файл не убирают. Повтор — не ошибка.
func Release(ctx context.Context, tx pgx.Tx, id, ref string) error {
	u, err := one(ctx, tx, "SELECT "+cols+" FROM file_uploads WHERE id = $1 AND ref = $2 FOR UPDATE", id, ref)
	if err != nil {
		return err
	}
	switch u.State {
	case Bound:
	case Removing, Removed:
		return nil
	default:
		return ErrLocked
	}
	_, err = tx.Exec(ctx, "UPDATE file_uploads SET state = 'removing', next_at = now(), attempts = 0 WHERE id = $1", id)
	return err
}

// ReleaseGone отвязывает от записи ref файлы, которых в ней больше нет: были was, стали now. Файл под защитой остаётся в хранилище до
// конца срока; файл, который клали не через Uploads, сервис не трогает. Вызывает сгенерированное хранилище при записи (Save).
func ReleaseGone(ctx context.Context, tx pgx.Tx, ref string, was, now []string) error {
	for _, id := range was {
		if slices.Contains(now, id) {
			continue
		}
		if err := Release(ctx, tx, id, ref); err != nil && !errors.Is(err, ErrNoUpload) && !errors.Is(err, ErrLocked) {
			return fmt.Errorf("файл %s: %w", id, err)
		}
	}
	return nil
}

// Of — файл, привязанный к записи ref; другой записи, не привязан или удалён — ErrNoUpload.
func (s *Uploads) Of(ctx context.Context, ref, id string) (Upload, error) {
	return one(ctx, s.DB, "SELECT "+cols+" FROM file_uploads WHERE id = $1 AND ref = $2 AND state IN ('bound', 'protected')", id, ref)
}

// Check — есть ли таблица учёта: без неё сервис с файлами не запускают.
func (s *Uploads) Check(ctx context.Context) error {
	if _, err := s.DB.Exec(ctx, "SELECT id FROM file_uploads LIMIT 0"); err != nil {
		return fmt.Errorf("таблица file_uploads (filert.Schema, миграция specscript evolve --impl): %w", err)
	}
	return nil
}

// Get — загрузка по id.
func (s *Uploads) Get(ctx context.Context, id string) (Upload, error) {
	return one(ctx, s.DB, "SELECT "+cols+" FROM file_uploads WHERE id = $1", id)
}

// ByOp — загрузка по ключу операции её владельца: выполнен ли уже этот запрос (Ref). Нет — ErrNoUpload.
func (s *Uploads) ByOp(ctx context.Context, owner, op string) (Upload, error) {
	return one(ctx, s.DB, "SELECT "+cols+" FROM file_uploads WHERE owner = $1 AND op = $2", owner, op)
}

// ByKey — загрузка по ключу файла; ErrNoUpload — файл клали не через Uploads (прежние записи): читать последнюю версию.
func (s *Uploads) ByKey(ctx context.Context, key string) (Upload, error) {
	return one(ctx, s.DB, "SELECT "+cols+" FROM file_uploads WHERE key = $1", key)
}

// Sweep доводит до конца одну загрузку: привязанную защищает, просроченную без привязки удаляет. false — нечего делать.
// Экземпляров сервиса может быть несколько: загрузку забирает один, на срок Lease.
func (s *Uploads) Sweep(ctx context.Context) (bool, error) {
	u, err := one(ctx, s.DB, `UPDATE file_uploads SET attempts = attempts + 1, next_at = now() + make_interval(secs => $1),
  state = CASE WHEN state = 'bound' THEN state ELSE 'removing' END
WHERE id = (SELECT id FROM file_uploads WHERE next_at <= now() AND attempts < $2 AND (
    state = 'removing' OR (state = 'bound' AND $3)
    OR (state IN ('reserved', 'stored') AND expires_at + make_interval(secs => $4) <= now()))
  ORDER BY next_at LIMIT 1 FOR UPDATE SKIP LOCKED)
RETURNING `+cols, or(s.Lease, 5*time.Minute).Seconds(), or(s.Tries, 10), s.Keep > 0, or(s.Grace, 10*time.Minute).Seconds())
	if errors.Is(err, ErrNoUpload) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	step, cancel := context.WithTimeout(ctx, or(s.Lease, 5*time.Minute)/2)
	defer cancel()
	state := Protected
	if u.State == Bound {
		err = s.Store.Protect(step, u.Key, u.Version, u.BoundAt.Add(s.Keep))
	} else {
		state, err = Removed, s.remove(step, u)
		if errors.Is(err, ErrLocked) {
			state, err = Orphan, nil
		}
	}
	if err != nil {
		// следующая попытка — через 10 с, 20 с, 40 с… не реже раза в час
		_, dbErr := s.DB.Exec(ctx, `UPDATE file_uploads SET last_error = $2,
  next_at = now() + make_interval(secs => least(3600, 5 * 2 ^ least(attempts, 10))) WHERE id = $1`, u.ID, err.Error())
		return true, errors.Join(fmt.Errorf("загрузка %s: %w", u.ID, err), dbErr)
	}
	_, err = s.DB.Exec(ctx, "UPDATE file_uploads SET state = $2, last_error = '' WHERE id = $1 AND state = $3", u.ID, state, u.State)
	return true, err
}

// remove удаляет файл загрузки. Версия неизвестна (сбой между записью файла и отметкой) — ту, что лежит под ключом:
// ключ у загрузки свой, чужого файла там не бывает.
func (s *Uploads) remove(ctx context.Context, u Upload) error {
	version := u.Version
	if version == "" {
		o, err := s.Store.Stat(ctx, u.Key, "")
		if errors.Is(err, ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		version = o.Version
	}
	return s.Store.Delete(ctx, u.Key, version)
}

// Run — фоновая задача (app.Options.Background): Sweep, пока есть работа, затем пауза every.
func (s *Uploads) Run(ctx context.Context, every time.Duration) error {
	for {
		more, err := s.Sweep(ctx)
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

// Backlog — что не доведено до конца: сколько ждут Sweep, сколько он бросил (Stuck, Orphan) и возраст самой старой.
type Backlog struct {
	Waiting, Stuck, Orphans int
	Oldest                  time.Duration
}

func (s *Uploads) Backlog(ctx context.Context) (b Backlog, err error) {
	var age float64
	err = s.DB.QueryRow(ctx, `SELECT count(*) FILTER (WHERE state <> 'orphan' AND attempts < $1), count(*) FILTER (WHERE state <> 'orphan' AND attempts >= $1),
  count(*) FILTER (WHERE state = 'orphan'), coalesce(extract(epoch FROM now() - min(coalesce(bound_at, expires_at))), 0)::float8
FROM file_uploads WHERE state IN ('removing', 'orphan') OR (state = 'bound' AND $2)
  OR (state IN ('reserved', 'stored') AND expires_at <= now())`, or(s.Tries, 10), s.Keep > 0).Scan(&b.Waiting, &b.Stuck, &b.Orphans, &age)
	b.Oldest = time.Duration(age * float64(time.Second))
	return b, err
}

// Resume возвращает брошенную загрузку в работу: Sweep возьмётся за неё сразу.
func (s *Uploads) Resume(ctx context.Context, id string) error {
	tag, err := s.DB.Exec(ctx, `UPDATE file_uploads SET attempts = 0, next_at = now(), state = CASE WHEN state = 'orphan' THEN 'removing' ELSE state END
WHERE id = $1 AND state IN ('bound', 'removing', 'orphan')`, id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNoUpload
	}
	return err
}

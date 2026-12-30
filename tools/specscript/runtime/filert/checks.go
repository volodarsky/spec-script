package filert

// Отложенная проверка: файл уже в хранилище, а команда ждёт решения о нём (антивирус, распознавание) и выполняется только после «годен».
// До этого запись не меняется, файл никому не выдаётся, а приложивший видит загрузку как «проверяется».

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"specdev/specscript/specrt"
)

// ChecksSchema — таблица отложенных проверок: в миграцию impl/ после Schema (specscript evolve --impl file_checks). Повторно применима.
const ChecksSchema = `CREATE TABLE IF NOT EXISTS file_checks (
  upload_id    text PRIMARY KEY REFERENCES file_uploads (id),
  seq          bigint GENERATED ALWAYS AS IDENTITY,
  state        text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'passed', 'applied', 'rejected', 'refused', 'expired')),
  note         text NOT NULL DEFAULT '',
  command      text NOT NULL,
  record       text NOT NULL,
  request      jsonb NOT NULL,
  attempts     int NOT NULL DEFAULT 0,
  next_at      timestamptz NOT NULL DEFAULT now(),
  lease        text NOT NULL DEFAULT '',
  last_error   text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz
);
CREATE INDEX IF NOT EXISTS file_checks_open_idx ON file_checks (next_at) WHERE state IN ('waiting', 'passed');
COMMENT ON TABLE file_checks IS 'Отложенные проверки файлов: команда, которая выполнится, когда файл признают годным';
`

// Состояния проверки: waiting → passed → applied; rejected — файл не годен, refused — годен, но команда уже недопустима, expired — ответа
// не дождались. Во всех случаях, кроме applied, запись не менялась, а файл уберёт Sweep.
const (
	Waiting  = "waiting"
	Passed   = "passed"
	Applied  = "applied"
	Rejected = "rejected"
	Refused  = "refused"
	Expired  = "expired"
)

// ErrDecided — о файле уже решено иначе: второе решение первое не меняет.
var ErrDecided error = &problem{"о файле уже принято другое решение", "UploadDecided", http.StatusConflict}

// Verdict — что ответила проверка.
type Verdict struct {
	state, note string
}

// Clean — файл годен. Bad — нет, note увидит приложивший. Later — ответ придёт позже отдельным вызовом Uploads.Decide.
func Clean() Verdict          { return Verdict{state: Passed} }
func Bad(note string) Verdict { return Verdict{state: Rejected, note: note} }
func Later() Verdict          { return Verdict{state: Waiting} }

// Scan проверяет файл загрузки; содержимое f — той версии, что в учёте. Ошибка — проверка не удалась, её повторят. Вызов может повториться
// (сбой, гибель процесса), поэтому внешнему сервису передавайте u.ID и u.Version: с ними же придёт ответ в Uploads.Decide.
type Scan func(ctx context.Context, u Upload, f io.Reader) (Verdict, error)

// Held — команда, которая ждёт проверки файла: всё, что нужно, чтобы выполнить её потом.
type Held struct {
	Command    string          `json:"-"`
	Record     string          `json:"-"` // id записи; пусто — команда создаёт новую
	Actor      json.RawMessage `json:"actor"`
	Input      json.RawMessage `json:"input,omitempty"`
	IfMatch    string          `json:"ifMatch,omitempty"`
	RequestKey string          `json:"requestKey,omitempty"`
	upload     string
}

// Pending — загрузка с отложенной проверкой, как её видит приложивший.
type Pending struct {
	ID          string    `json:"id"`
	State       string    `json:"state"` // waiting (и passed) — проверяется, applied, rejected, refused, expired
	Note        string    `json:"note"`  // причина: ответ проверки или код отказа команды
	Command     string    `json:"command"`
	Record      string    `json:"record"` // запись команды; у создающей — появится, когда команда выполнится
	FileName    string    `json:"fileName"`
	ContentType string    `json:"contentType"`
	Size        int64     `json:"size"`
	CreatedAt   time.Time `json:"createdAt"`
}

func (s *Uploads) scan(name string) (Scan, time.Duration) {
	if len(s.Spaces) == 0 {
		return s.Scan, or(s.Wait, 24*time.Hour)
	}
	if x := s.Spaces[name]; x != nil {
		return x.Scan, or(x.Wait, 24*time.Hour)
	}
	return nil, 0
}

// Deferred — есть ли у сервиса хранилища с отложенной проверкой.
func (s *Uploads) Deferred() bool {
	for _, name := range s.names() {
		if f, _ := s.scan(name); f != nil {
			return true
		}
	}
	return false
}

// hold откладывает команду с файлом u. Повтор — не ошибка: команда ждёт одна.
func (s *Uploads) hold(ctx context.Context, u Upload, h Held) error {
	_, wait := s.scan(u.Resource)
	data, err := json.Marshal(h)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		// сначала загрузка: её строку держит и уборка, поэтому ждать проверки начнёт только файл, который не убирают
		tag, err := tx.Exec(ctx, "UPDATE file_uploads SET expires_at = CASE WHEN EXISTS (SELECT FROM file_checks WHERE upload_id = $1) THEN expires_at ELSE now() + make_interval(secs => $2) END WHERE id = $1 AND state = 'stored' AND expires_at > now()", u.ID, wait.Seconds())
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrExpired
		}
		_, err = tx.Exec(ctx, "INSERT INTO file_checks (upload_id, command, record, request) VALUES ($1, $2, $3, $4) ON CONFLICT (upload_id) DO NOTHING", u.ID, h.Command, h.Record, data)
		return err
	})
}

const pendingSQL = `SELECT c.upload_id, c.state, c.note, c.command, CASE WHEN c.record = '' THEN u.ref ELSE c.record END, u.name, u.content_type, u.size, c.created_at
FROM file_checks c JOIN file_uploads u ON u.id = c.upload_id WHERE u.owner = $1`

func scanPending(r pgx.Row) (p Pending, err error) {
	err = r.Scan(&p.ID, &p.State, &p.Note, &p.Command, &p.Record, &p.FileName, &p.ContentType, &p.Size, &p.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrNoUpload
	}
	return p, err
}

// Pending — загрузка owner с отложенной проверкой; чужая или без проверки — ErrNoUpload.
func (s *Uploads) Pending(ctx context.Context, owner, id string) (Pending, error) {
	if s == nil {
		return Pending{}, ErrUnavailable
	}
	return scanPending(s.DB.QueryRow(ctx, pendingSQL+" AND c.upload_id = $2", owner, id))
}

// PendingOf — последние загрузки owner с отложенной проверкой, за 30 дней, до сотни, от новых к старым. Выполненных среди них нет: их файл уже в записи.
func (s *Uploads) PendingOf(ctx context.Context, owner string) ([]Pending, error) {
	if s == nil {
		return nil, ErrUnavailable
	}
	rows, err := s.DB.Query(ctx, pendingSQL+" AND c.state <> 'applied' AND c.created_at > now() - interval '30 days' ORDER BY c.seq DESC LIMIT 100", owner)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (Pending, error) { return scanPending(r) })
	if out == nil {
		out = []Pending{}
	}
	return out, err
}

// Decide записывает ответ внешней проверки о версии version загрузки id. Каждая загрузка — отдельный файл со своим id, поэтому запоздалый ответ
// о прежнем файле новый не подтвердит. Другая версия — ErrNoUpload; решено иначе — ErrDecided; повтор того же ответа — не ошибка.
func (s *Uploads) Decide(ctx context.Context, id, version string, v Verdict) error {
	if v.state == Waiting || v.state == "" || version == "" {
		return errors.New("filert: решение — Clean или Bad, с версией файла")
	}
	ok, err := s.decide(ctx, id, version, v, "")
	if err != nil || ok {
		return err
	}
	var state string
	err = s.DB.QueryRow(ctx, "SELECT c.state FROM file_checks c JOIN file_uploads u ON u.id = c.upload_id WHERE c.upload_id = $1 AND u.version = $2", id, version).Scan(&state)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return ErrNoUpload
	case err != nil:
		return err
	case state == Expired:
		return ErrExpired
	case (state == Rejected) != (v.state == Rejected):
		return ErrDecided
	}
	return nil
}

// decide меняет ещё не решённое; lease — только если проверка всё ещё за этим исполнителем.
func (s *Uploads) decide(ctx context.Context, id, version string, v Verdict, lease string) (ok bool, err error) {
	err = pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE file_checks c SET state = $3, note = $4, attempts = 0, next_at = now(), lease = '', last_error = '', decided_at = now()
FROM file_uploads u WHERE u.id = c.upload_id AND c.upload_id = $1 AND u.version = $2 AND u.state = 'stored' AND u.expires_at > now() AND c.state = 'waiting' AND ($5 = '' OR c.lease = $5)`,
			id, version, v.state, v.note, lease)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		ok = true
		if v.state != Rejected {
			return nil
		}
		return drop(ctx, tx, id)
	})
	return ok, err
}

// drop отдаёт ненужный файл уборке.
func drop(ctx context.Context, tx pgx.Tx, id string) error {
	_, err := tx.Exec(ctx, "UPDATE file_uploads SET state = 'removing', attempts = 0, next_at = now() WHERE id = $1 AND state = 'stored'", id)
	return err
}

// DropHeld отклоняет команды, которые ждут проверки файла для стираемой записи id: запись с тем же id может появиться снова, и файл достался бы
// ей. Вызывает сгенерированное хранилище (@delete("hard")) в транзакции удаления. Таблицы проверок может и не быть — тогда ждать нечему.
func DropHeld(ctx context.Context, tx pgx.Tx, aggregate, id string) error {
	var has bool
	if err := tx.QueryRow(ctx, "SELECT to_regclass('file_checks') IS NOT NULL").Scan(&has); err != nil || !has {
		return err
	}
	_, err := tx.Exec(ctx, `WITH gone AS (UPDATE file_checks SET state = 'refused', note = 'NotFound', lease = '', decided_at = coalesce(decided_at, now())
  WHERE record = $2 AND split_part(command, '.', 1) = $1 AND state IN ('waiting', 'passed') RETURNING upload_id)
UPDATE file_uploads SET state = 'removing', attempts = 0, next_at = now() WHERE state = 'stored' AND id IN (SELECT upload_id FROM gone)`, aggregate, id)
	return err
}

type check struct {
	Held
	state, lease string
	Upload
}

// takeCheck забирает одну проверку. Команды одного вида над одной записью выполняются в том порядке, в каком приняты файлы: иначе замена, проверенная
// позже, вернула бы прежний файл. Запись, которой ещё нет, никого не ждёт.
func (s *Uploads) takeCheck(ctx context.Context) (c check, err error) {
	var data []byte
	var id string
	err = s.DB.QueryRow(ctx, `UPDATE file_checks SET attempts = attempts + 1, next_at = now() + make_interval(secs => $1), lease = $2
WHERE upload_id = (SELECT c.upload_id FROM file_checks c JOIN file_uploads u ON u.id = c.upload_id
  WHERE c.state IN ('waiting', 'passed') AND c.next_at <= now() AND c.attempts < $3 AND u.state = 'stored'
    AND (c.state = 'waiting' OR c.record = '' OR NOT EXISTS (SELECT FROM file_checks e WHERE e.record = c.record AND e.command = c.command AND e.seq < c.seq AND e.state IN ('waiting', 'passed')))
  ORDER BY c.next_at, c.seq LIMIT 1 FOR UPDATE OF c SKIP LOCKED)
RETURNING upload_id, state, lease, command, record, request`, or(s.Lease, 5*time.Minute).Seconds(), token(), or(s.Tries, 10)).
		Scan(&id, &c.state, &c.lease, &c.Command, &c.Record, &data)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, ErrNoUpload
	}
	if err != nil {
		return c, err
	}
	if err := json.Unmarshal(data, &c.Held); err != nil {
		return c, err
	}
	c.Upload, err = s.Get(ctx, id)
	return c, err
}

// CheckNext делает один шаг: проверяет файл либо выполняет команду, файл которой уже признан годным. false — делать нечего. Экземпляров сервиса
// может быть несколько: шаг делает один.
func (s *Uploads) CheckNext(ctx context.Context) (bool, error) {
	if _, err := s.DB.Exec(ctx, `WITH late AS (UPDATE file_checks c SET state = 'expired', decided_at = now() FROM file_uploads u
  WHERE u.id = c.upload_id AND c.state IN ('waiting', 'passed') AND (u.expires_at <= now() OR u.state IN ('removing', 'removed', 'orphan')) RETURNING c.upload_id)
UPDATE file_uploads SET state = 'removing', attempts = 0, next_at = now() WHERE state = 'stored' AND id IN (SELECT upload_id FROM late)`); err != nil {
		return false, err
	}
	c, err := s.takeCheck(ctx)
	if errors.Is(err, ErrNoUpload) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	step, cancel := context.WithTimeout(ctx, or(s.Lease, 5*time.Minute)/2)
	defer cancel()
	if c.state == Waiting {
		err = s.look(step, c)
	} else {
		err = s.apply(step, c)
	}
	if err == nil {
		return true, nil
	}
	_, dbErr := s.DB.Exec(context.WithoutCancel(ctx), `UPDATE file_checks SET last_error = $2,
  next_at = now() + make_interval(secs => least(3600, 5 * 2 ^ least(attempts, 10))) WHERE upload_id = $1 AND lease = $3 AND state = $4`, c.ID, err.Error(), c.lease, c.state)
	return true, errors.Join(fmt.Errorf("проверка файла %s: %w", c.ID, err), dbErr)
}

// look отдаёт файл проверке. Она видит ровно те байты, что приняты: сумма сверяется, даже если проверка дочитала не всё.
func (s *Uploads) look(ctx context.Context, c check) error {
	scan, _ := s.scan(c.Resource)
	if scan == nil {
		return fmt.Errorf("у хранилища «%s» больше нет проверки (Scan), а файлы её ждут", c.Resource)
	}
	store, err := s.StoreOf(c.Upload)
	if err != nil {
		return err
	}
	body, _, err := store.Get(ctx, c.Key, c.Version)
	if err != nil {
		return err
	}
	defer func() { _ = body.Close() }()
	h := sha256.New()
	in := io.TeeReader(body, h)
	v, err := scan(ctx, c.Upload, in)
	if err != nil {
		return err
	}
	if _, err := io.Copy(io.Discard, in); err != nil {
		return err
	}
	if hex.EncodeToString(h.Sum(nil)) != c.SHA256 {
		return ErrIntegrity
	}
	switch v.state {
	case Waiting: // ответ придёт в Decide; если уже пришёл — здесь менять нечего
		_, err = s.DB.Exec(ctx, "UPDATE file_checks SET attempts = 0, next_at = 'infinity', last_error = '' WHERE upload_id = $1 AND lease = $2 AND state = 'waiting'", c.ID, c.lease)
		return err
	case Passed, Rejected:
		_, err = s.decide(ctx, c.ID, c.Version, v, c.lease)
		return err
	}
	return errors.New("проверка не дала ответа: нужен Clean, Bad или Later")
}

var errMoved = errors.New("команду с этим файлом выполняет другой экземпляр")

// apply выполняет отложенную команду от имени того, кто приложил файл: права, состояние и правила проверяются заново.
func (s *Uploads) apply(ctx context.Context, c check) error {
	build := s.Commands[c.Command]
	if build == nil {
		return fmt.Errorf("команды %s у сервиса нет", c.Command)
	}
	if c.RequestKey != "" {
		ctx = specrt.WithRequestKey(ctx, c.RequestKey)
	}
	a, err := build(c.Held)
	if err == nil {
		err = a.Input(c.Input)
	}
	done := false
	if err == nil {
		if a.Timeout > 0 {
			var cancel context.CancelFunc
			ctx, cancel = context.WithTimeout(ctx, a.Timeout)
			defer cancel()
		}
		err = a.Run(ctx, c.Upload, func(ctx context.Context, tx pgx.Tx, ref string) error {
			tag, err := tx.Exec(ctx, "UPDATE file_checks SET state = 'applied', attempts = 0, last_error = '' WHERE upload_id = $1 AND lease = $2 AND state = 'passed'", c.ID, c.lease)
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				return errMoved
			}
			done = true
			return s.Bind(ctx, tx, c.ID, c.Owner, c.Purpose, ref)
		})
	}
	if errors.Is(err, errMoved) || err == nil && done {
		return nil
	}
	if err == nil { // по этому ключу запроса команда уже выполнена без этого файла
		err = ErrOpTaken
	}
	status, code := specrt.Status(err)
	if status >= 500 || status == specrt.StatusClientClosedRequest || errors.Is(err, specrt.ErrConflict) && c.IfMatch == "" {
		return err
	}
	return pgx.BeginFunc(context.WithoutCancel(ctx), s.DB, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "UPDATE file_checks SET state = 'refused', note = $3 WHERE upload_id = $1 AND lease = $2 AND state = 'passed'", c.ID, c.lease, code)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		return drop(ctx, tx, c.ID)
	})
}

// RunChecks — фоновая задача: CheckNext, пока есть работа, затем пауза every.
func (s *Uploads) RunChecks(ctx context.Context, every time.Duration) error {
	return s.loop(ctx, every, s.CheckNext)
}

// checkSchema — есть ли таблица проверок, если они нужны.
func (s *Uploads) checkSchema(ctx context.Context) error {
	if !s.Deferred() {
		return nil
	}
	if _, err := s.DB.Exec(ctx, "SELECT upload_id, seq, state, note, command, record, request, lease FROM file_checks LIMIT 0"); err != nil {
		return fmt.Errorf("таблица file_checks: нужна миграция с текстом filert.ChecksSchema (specscript evolve --impl file_checks): %w", err)
	}
	return nil
}

// AttachLater — как Attach, но если у хранилища есть Scan, команда только проверяется пробой, а выполнится после проверки файла: тогда
// ответ — Pending, а id пуст. Повтор того же запроса возвращает нынешнее состояние; команда выполнена — id записи.
func (s *Uploads) AttachLater(w http.ResponseWriter, r *http.Request, a Attach, h Held) (string, *Pending, error) {
	out, err := s.Accept(w, r, a, &h)
	return out.ID, out.Pending, err
}

func (s *Uploads) acceptLater(w http.ResponseWriter, r *http.Request, a Attach, h Held) (Accepted, error) {
	h.IfMatch, h.RequestKey = strings.TrimSpace(r.Header.Get("If-Match")), specrt.RequestKey(r.Context())
	take := a.Input
	a.Input = func(data []byte) error { h.Input = data; return take(data) }
	a.held = &h
	out, err := s.attach(w, r, a)
	if !errors.Is(err, errHeld) {
		return out, err
	}
	p, err := s.Pending(r.Context(), a.Owner, h.upload)
	return Accepted{Pending: &p}, err
}

var errHeld = errors.New("команда ждёт проверки файла")

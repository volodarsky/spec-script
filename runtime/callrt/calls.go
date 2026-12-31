// Package callrt — журнал обращений к чужим сервисам: отчёт регулятору, письмо, платёж. Нужен там, где повтор запроса — второй
// отчёт или второе письмо. Журнал отвечает на вопрос «что можно делать сейчас»: отправлять, ждать, принять сохранённый ответ
// или спросить человека, потому что исход неизвестен.
//
// Порядок: Begin — в короткой транзакции, под блокировкой записи модели; Run — сеть, вне транзакции; Done или Asked — в
// транзакции команды, которая меняет запись (svc.WithinCommand): запись и журнал не расходятся при сбое.
package callrt

import (
	"cmp"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Schema — таблица журнала: проект кладёт её в свою миграцию impl/ (specscript evolve --impl <имя>).
const Schema = `CREATE TABLE IF NOT EXISTS external_calls (
  kind        text NOT NULL,
  ref         text NOT NULL,
  decision    text NOT NULL DEFAULT '',
  state       text NOT NULL CHECK (state IN ('sending', 'failed', 'unknown', 'asked', 'answered', 'done')),
  owner       text NOT NULL,
  lease_until timestamptz,
  answer      text NOT NULL DEFAULT '',
  error       text NOT NULL DEFAULT '',
  failures    int NOT NULL DEFAULT 0,
  key         text NOT NULL,
  unclear     boolean NOT NULL DEFAULT false,
  since       timestamptz NOT NULL,
  next_at     timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref)
);
CREATE INDEX IF NOT EXISTS external_calls_answered_idx ON external_calls (kind, ref) WHERE state = 'answered';
COMMENT ON TABLE external_calls IS 'Обращения к чужим сервисам: кто отправляет, ответ, отказ до отправки или неизвестный исход';
`

// Состояния обращения.
const (
	Sending  = "sending"  // запрос взят обработчиком owner до lease_until
	Failed   = "failed"   // чужой сервис точно ничего не сделал: можно повторить
	Unknown  = "unknown"  // запрос мог дойти: повторять нельзя
	AskedFor = "asked"    // передано человеку
	Answered = "answered" // ответ есть, запись модели его ещё не приняла
	Finished = "done"     // ответ принят
)

// Step — что делать вызывающему.
type Step int

const (
	Wait   Step = iota // ничего: запрос у другого обработчика, пауза не вышла или всё уже сделано
	Send               // отправлять: Run
	Answer             // ответ есть — передать его команде и отметить Done
	Ask                // решает человек — передать запись ему и отметить Asked
)

var (
	// ErrSuperseded — с тех пор обращение ушло дальше: им занят другой обработчик, итог уже принят или началась новая попытка. В журнале
	// ничего не изменилось; команду, в транзакции которой это случилось, ошибка откатывает.
	ErrSuperseded = errors.New("обращение ушло дальше: этот итог устарел")
	errNotSent    = errors.New("запрос не дошёл")
)

// NotSent — чужой сервис точно ничего не сделал: нет связи до отправки, отказ с ошибкой. Любую другую ошибку Run считает
// неизвестным исходом: забытая обёртка даёт лишний вопрос человеку, а не второй запрос.
func NotSent(err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%w%w", quiet{}, err)
}

type quiet struct{}

func (quiet) Error() string        { return "" }
func (quiet) Is(target error) bool { return target == errNotSent }

// Journal ведёт обращения одного вида.
type Journal struct {
	DB   *pgxpool.Pool // nil — журнал в памяти, tx тогда не нужен: только для тестов без базы
	Kind string        // «письмо поставщику»: ключ в таблице, после выпуска не меняется

	Lease time.Duration           // сколько ждать обработчика; больше срока самого запроса. По умолчанию 5 минут
	Pause func(int) time.Duration // пауза после n-го отказа подряд; по умолчанию минута, две, четыре… до получаса
	Tries int                     // отказов подряд, затем — Ask; 0 — без предела
	Limit time.Duration           // срок своих повторов с первого запроса, затем — Ask; 0 — без предела
	// Repeatable — получатель узнаёт повтор по Ticket.Key и второй раз не выполняет: неизвестный исход повторяется, как отказ.
	Repeatable bool
	Now        func() time.Time // для тестов; по умолчанию — часы базы, они у всех экземпляров одни

	mu  sync.Mutex
	mem map[string]Record
}

// Ticket — обращение и разрешённый шаг. Помнит попытку, из которой взят: Done, Drop и Asked с билетом прежней попытки новую не закроют.
// Билет не собирают руками: его дают Begin, Run и Record.Ticket.
type Ticket struct {
	Step     Step
	Ref      string
	Decision string
	Key      string // ключ повтора для получателя: прежний, пока прежний запрос мог выполниться, даже если человек решил заново
	Answer   string
	Reason   string // последняя ошибка: для Ask и Wait
	owner    string // случайный номер попытки: новый при каждом Send, в том числе при повторе того же решения
}

// Record — строка журнала.
type Record struct {
	Ref, Decision, State, Answer, Error string
	Failures                            int
	Since                               time.Time
	NextAt                              *time.Time
	key                                 string
	unclear                             bool // запрос с этим ключом мог дойти, а ответа ещё нет
	owner                               string
	lease                               *time.Time
}

// Ticket — билет обращения, прочитанного из журнала (Pending, Open, Get): им закрывают именно то, что прочитали.
func (r Record) Ticket() Ticket {
	step := map[string]Step{Answered: Answer, Unknown: Ask, AskedFor: Ask}[r.State]
	return Ticket{Step: step, Ref: r.Ref, Decision: r.Decision, Key: r.key, Answer: r.Answer, Reason: r.Error, owner: r.owner}
}

// stale — билет не от нынешней попытки.
func (r *Record) stale(t Ticket) bool { return t.owner == "" || r.owner != t.owner }

const cols = "ref, decision, state, answer, error, failures, since, next_at, owner, lease_until, key, unclear"

func scan(row pgx.CollectableRow) (r Record, err error) {
	err = row.Scan(&r.Ref, &r.Decision, &r.State, &r.Answer, &r.Error, &r.Failures, &r.Since, &r.NextAt, &r.owner, &r.lease, &r.key, &r.unclear)
	return r, err
}

type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

func (j *Journal) load(ctx context.Context, q querier, ref, tail string) (Record, bool, error) {
	rows, _ := q.Query(ctx, "SELECT "+cols+" FROM external_calls WHERE kind = $1 AND ref = $2"+tail, j.Kind, ref)
	r, err := pgx.CollectExactlyOneRow(rows, scan)
	if errors.Is(err, pgx.ErrNoRows) {
		return Record{Ref: ref}, false, nil
	}
	return r, err == nil, err
}

// change — прочитать строку под блокировкой, изменить и записать; ошибка fn ничего не меняет.
func (j *Journal) change(ctx context.Context, tx pgx.Tx, ref string, fn func(r *Record, found bool, now time.Time) error) error {
	if j.DB == nil {
		j.mu.Lock()
		defer j.mu.Unlock()
		r, found := j.mem[ref]
		r.Ref = ref
		if err := fn(&r, found, orNow(j.Now)()); err != nil {
			return err
		}
		if j.mem == nil {
			j.mem = map[string]Record{}
		}
		j.mem[ref] = r
		return nil
	}
	// строки ещё может не быть: блокировка — по имени
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", "callrt:"+j.Kind+":"+ref); err != nil {
		return err
	}
	now, err := j.now(ctx, tx)
	if err != nil {
		return err
	}
	r, found, err := j.load(ctx, tx, ref, " FOR UPDATE")
	if err != nil {
		return err
	}
	if err := fn(&r, found, now); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO external_calls (kind, `+cols+`) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
		ON CONFLICT (kind, ref) DO UPDATE SET decision = $3, state = $4, answer = $5, error = $6, failures = $7, since = $8,
		next_at = $9, owner = $10, lease_until = $11, key = $12, unclear = $13, updated_at = now()`,
		j.Kind, r.Ref, r.Decision, r.State, r.Answer, r.Error, r.Failures, r.Since, r.NextAt, r.owner, r.lease, r.key, r.unclear)
	return err
}

func orNow(f func() time.Time) func() time.Time {
	if f == nil {
		return time.Now
	}
	return f
}

// own — изменение своей транзакцией.
func (j *Journal) own(ctx context.Context, ref string, fn func(r *Record, found bool, now time.Time) error) error {
	if j.DB == nil {
		return j.change(ctx, nil, ref, fn)
	}
	return pgx.BeginFunc(ctx, j.DB, func(tx pgx.Tx) error { return j.change(ctx, tx, ref, fn) })
}

func (j *Journal) now(ctx context.Context, q querier) (t time.Time, err error) {
	if j.Now != nil {
		return j.Now(), nil
	}
	rows, _ := q.Query(ctx, "SELECT clock_timestamp()")
	return pgx.CollectExactlyOneRow(rows, pgx.RowTo[time.Time])
}

func (j *Journal) pause(n int) time.Duration {
	if j.Pause != nil {
		return j.Pause(n)
	}
	return min(time.Minute<<min(max(n-1, 0), 5), 30*time.Minute)
}

// Begin — разрешённый шаг для записи ref. Вызывается в транзакции, где запись модели уже заблокирована и перечитана: список,
// прочитанный раньше, мог устареть. decision — что меняется, когда человек решает заново, и не меняется при повторе события:
// время последнего «Отправить снова», номер решения. Сравнивается на равенство. Пусто — если переданная человеку запись
// возвращается в очередь только его решением: тогда само её появление здесь и есть решение.
func (j *Journal) Begin(ctx context.Context, tx pgx.Tx, ref, decision string) (t Ticket, err error) {
	err = j.change(ctx, tx, ref, func(r *Record, found bool, now time.Time) error {
		step := j.decide(r, found, decision, now)
		if step == Send {
			until := now.Add(orDefault(j.Lease, 5*time.Minute))
			r.State, r.owner, r.lease, r.Answer = Sending, rand.Text(), &until, ""
		}
		t = Ticket{Step: step, Ref: ref, Decision: r.Decision, Key: r.key, Answer: r.Answer, Reason: r.Error, owner: r.owner}
		return nil
	})
	if err != nil {
		return Ticket{}, err
	}
	return t, nil
}

func (j *Journal) decide(r *Record, found bool, decision string, now time.Time) Step {
	fresh := func() Step { // новое решение: счёт отказов и срок — заново
		r.Decision, r.Failures, r.Since, r.NextAt, r.Error = decision, 0, now, nil, ""
		if !r.unclear { // прежний запрос мог дойти — ключ тот же и для получателя, который повторов узнавать не обещал
			r.key = rand.Text()
		}
		return Send
	}
	if !found {
		return fresh()
	}
	decided := r.Decision != decision
	switch r.State {
	case Sending:
		if r.lease != nil && now.Before(*r.lease) {
			return Wait
		}
		r.unclear = true
		if j.Repeatable && !j.spent(*r, now) {
			return Send
		}
		r.State, r.Error, r.lease = Unknown, "нет ответа: обработчик не завершил отправку в срок", nil
		return Ask
	case Failed:
		switch {
		case decided:
			return fresh()
		case j.spent(*r, now):
			return Ask
		case r.NextAt != nil && now.Before(*r.NextAt):
			return Wait
		}
		return Send
	case Unknown: // решение, принятое до передачи человеку, её не заменяет: он ещё не знал, что исход неизвестен
		return Ask
	case AskedFor:
		if decided || decision == "" {
			return fresh()
		}
		return Ask
	case Answered:
		return Answer
	case Finished:
		if decided {
			return fresh()
		}
	}
	return Wait
}

// spent — свои повторы исчерпаны.
func (j *Journal) spent(r Record, now time.Time) bool {
	return j.Tries > 0 && r.Failures >= j.Tries || j.Limit > 0 && now.Sub(r.Since) >= j.Limit
}

func orDefault(v, def time.Duration) time.Duration {
	if v == 0 {
		return def
	}
	return v
}

// Run — отправка, разрешённая Begin (Step == Send), и её итог в журнале. Транзакция Begin к этому времени зафиксирована.
// send возвращает ответ чужого сервиса; отказ до отправки — в обёртке NotSent. Результат — то же обращение со следующим
// шагом: Answer, Ask или Wait (отказ: причина — в Reason, повтор — сам). Итог пишется и тогда, когда ctx уже отменён.
func (j *Journal) Run(ctx context.Context, t Ticket, send func(ctx context.Context) (string, error)) (Ticket, error) {
	answer, err := send(ctx)
	mctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	out := t
	merr := j.own(mctx, t.Ref, func(r *Record, found bool, now time.Time) error {
		late := r.State == Unknown || r.State == AskedFor // не дождались; ответ известнее «неизвестного исхода»
		if !found || r.stale(t) || r.State != Sending && !(late && err == nil) {
			return ErrSuperseded
		}
		r.lease = nil
		switch {
		case err == nil:
			r.State, r.Answer, r.Error, r.unclear, out.Step = Answered, answer, "", false, Answer
		case errors.Is(err, errNotSent) || j.Repeatable:
			next := now.Add(j.pause(r.Failures + 1))
			r.State, r.Error, r.Failures, r.NextAt, out.Step = Failed, err.Error(), r.Failures+1, &next, Wait
			r.unclear = r.unclear || !errors.Is(err, errNotSent)
			if j.spent(*r, now) {
				out.Step = Ask
			}
		default:
			r.State, r.Error, r.unclear, out.Step = Unknown, err.Error(), true, Ask
		}
		out.Answer, out.Reason = r.Answer, r.Error
		return nil
	})
	switch {
	case errors.Is(merr, ErrSuperseded) && err == nil:
		return Ticket{Ref: t.Ref}, fmt.Errorf("%w; опоздавший ответ: %s", merr, answer)
	case merr != nil: // итог не записан: по истечении Lease обращение станет «неизвестным исходом»
		return Ticket{Ref: t.Ref}, merr
	}
	return out, nil
}

// Done — ответ t.Answer принят записью модели; в транзакции этой команды. t — билет, из которого взят ответ.
func (j *Journal) Done(ctx context.Context, tx pgx.Tx, t Ticket) error {
	return j.change(ctx, tx, t.Ref, func(r *Record, _ bool, _ time.Time) error {
		if r.stale(t) || r.State != Answered {
			return ErrSuperseded
		}
		r.State = Finished
		return nil
	})
}

// Asked — запись передана человеку; в транзакции этой команды. decision — нынешнее решение записи: другое будет новым.
func (j *Journal) Asked(ctx context.Context, tx pgx.Tx, t Ticket, decision string) error {
	return j.change(ctx, tx, t.Ref, func(r *Record, _ bool, _ time.Time) error {
		if r.stale(t) || r.State != Unknown && r.State != Failed && r.State != AskedFor {
			return ErrSuperseded
		}
		r.State, r.Decision = AskedFor, decision
		return nil
	})
}

// Drop — ответ больше не нужен: команда его не приняла (запись изменилась). Причина остаётся в журнале.
func (j *Journal) Drop(ctx context.Context, t Ticket, why string) error {
	return j.own(ctx, t.Ref, func(r *Record, _ bool, _ time.Time) error {
		if r.stale(t) || r.State != Answered {
			return ErrSuperseded
		}
		r.State, r.Error = Finished, why
		return nil
	})
}

// Pending — ответы, которые запись модели ещё не приняла: сервис остановился между ответом и командой или ответ опоздал.
// Закрывают их билетом этой же строки (Record.Ticket): прочитать запись заново перед Done — значит закрыть то, чего не применяли.
func (j *Journal) Pending(ctx context.Context) ([]Record, error) {
	if j.DB == nil {
		j.mu.Lock()
		defer j.mu.Unlock()
		var out []Record
		for _, ref := range slices.Sorted(maps.Keys(j.mem)) {
			if r := j.mem[ref]; r.State == Answered {
				out = append(out, r)
			}
		}
		return out, nil
	}
	rows, _ := j.DB.Query(ctx, "SELECT "+cols+" FROM external_calls WHERE kind = $1 AND state = 'answered' ORDER BY updated_at, ref LIMIT 100", j.Kind)
	return pgx.CollectRows(rows, scan)
}

// Open — незавершённые обращения, старые — первыми: для экрана поддержки и метрик. Причина — Error, возраст — от Since,
// следующий шаг — Next.
func (j *Journal) Open(ctx context.Context, limit int) ([]Record, error) {
	if j.DB == nil {
		j.mu.Lock()
		defer j.mu.Unlock()
		var out []Record
		for _, r := range j.mem {
			if r.State != Finished {
				out = append(out, r)
			}
		}
		slices.SortFunc(out, func(a, b Record) int { return cmp.Or(a.Since.Compare(b.Since), cmp.Compare(a.Ref, b.Ref)) })
		return out[:min(limit, len(out))], nil
	}
	rows, _ := j.DB.Query(ctx, "SELECT "+cols+" FROM external_calls WHERE kind = $1 AND state <> 'done' ORDER BY since, ref LIMIT $2", j.Kind, limit)
	return pgx.CollectRows(rows, scan)
}

// Next — что с обращением можно сделать в момент now, если человек ничего не решал заново: то же, что ответил бы Begin.
func (j *Journal) Next(r Record, now time.Time) Step {
	if r.State == AskedFor {
		return Ask
	}
	return j.decide(&r, true, r.Decision, now)
}

// Get — обращение: для экрана и разбора. false — его не было.
func (j *Journal) Get(ctx context.Context, ref string) (Record, bool, error) {
	if j.DB == nil {
		j.mu.Lock()
		defer j.mu.Unlock()
		r, found := j.mem[ref]
		return r, found, nil
	}
	return j.load(ctx, j.DB, ref, "")
}

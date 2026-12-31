package filert

import (
	"context"
	"errors"
	"io"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"specdev/specscript/specrt"
)

// Attach — команда, которая принимает файл (@file): что принять и как её выполнить. Собирает сгенерированный маршрут.
type Attach struct {
	Owner, Purpose string
	Resource       string // хранилище из Uploads.Spaces; хранилище одно — пусто
	Max            int64
	Types          map[string]string
	Exact          bool          // правила команды смотрят на вид или размер: проба — когда файл уже принят
	Timeout        time.Duration // срок каждого выполнения команды; передача файла в него не входит; 0 — без срока
	// Input разбирает остальные параметры команды (поле формы input; нет — пусто).
	Input func(data []byte) error
	// Verify — своя проверка содержимого до записи в хранилище; nil — не нужна.
	Verify func(f io.ReadSeeker) error
	// Run выполняет команду с файлом u; within обязана вызвать её транзакция, передав id записи. Вызывается дважды: сначала проба — within
	// вернёт ошибку, и транзакция откатится, — затем по-настоящему. Обращаться наружу внутри команды поэтому нельзя.
	Run func(ctx context.Context, u Upload, within func(ctx context.Context, tx pgx.Tx, id string) error) error

	// Generation читает номер создания записи, которой касается команда (specrt.Generation); nil — записи ещё нет или она не стирается. Читается
	// до приёма файла и остаётся у загрузки: Run получает его в u.Generation и передаёт команде (specrt.IfGeneration). Поэтому файл, который
	// долго шёл или ждал проверки, не достанется записи, созданной тем временем под тем же id.
	Generation func(ctx context.Context) (int64, error)

	held *Held // AttachLater: команду отложить до проверки файла
}

var errTrial = errors.New("проба: команда откатывается")

// Attach принимает файл запроса и выполняет с ним команду; ответ — id записи. Права, состояние и правила проверяет проба: отказ не доводит
// файл до хранилища. Ключ операции — заголовок Idempotency-Key, нет его — ключ запроса (specrt.WithRequestKey): повтор с тем же файлом и
// параметрами команду не выполняет и возвращает прежний id, с другими — ErrOpTaken. Повтор ли это, говорит Accept: от него зависит, можно ли
// показать запись.
func (s *Uploads) Attach(w http.ResponseWriter, r *http.Request, a Attach) (string, error) {
	out, err := s.Accept(w, r, a, nil)
	return out.ID, err
}

// Accepted — чем кончился приём файла с командой.
type Accepted struct {
	ID string // запись команды; пусто — команда ждёт проверки файла (Pending)
	// Repeat — команду выполнил прежний запрос, этот её не выполнял: права с тех пор могли отнять. Проверьте запрет (svc.Permit) и отдавайте
	// запись через svc.Read<Агрегат>, а не svc.Get<Агрегат>. Истина и тогда, когда ответ базы на фиксацию потерялся.
	Repeat  bool
	Pending *Pending
}

// Accept — как Attach, а с later — как AttachLater, но говорит и о том, повтор ли это.
func (s *Uploads) Accept(w http.ResponseWriter, r *http.Request, a Attach, later *Held) (Accepted, error) {
	if s == nil {
		return Accepted{}, ErrUnavailable
	}
	if later != nil {
		if f, _ := s.scan(a.Resource); f != nil {
			return s.acceptLater(w, r, a, *later)
		}
	}
	return s.attach(w, r, a)
}

func (s *Uploads) attach(w http.ResponseWriter, r *http.Request, a Attach) (Accepted, error) {
	fail := func(err error) (Accepted, error) { return Accepted{}, err }
	before := func(ref string) (Accepted, error) { return Accepted{ID: ref, Repeat: true}, nil }
	op := or(or(r.Header.Get("Idempotency-Key"), specrt.RequestKey(r.Context())), token())
	was, err := s.ByOp(r.Context(), a.Owner, op)
	if err != nil && !errors.Is(err, ErrNoUpload) {
		return fail(err)
	}
	generation := was.Generation
	if was.ID == "" && a.Generation != nil {
		if generation, err = readGeneration(r.Context(), a); err != nil {
			return fail(err)
		}
	}
	run := func(u Upload, within func(ctx context.Context, tx pgx.Tx, id string) error) (called bool, err error) {
		ctx, cancel := r.Context(), context.CancelFunc(func() {})
		if a.Timeout > 0 {
			ctx, cancel = context.WithTimeout(ctx, a.Timeout)
		}
		defer cancel()
		err = a.Run(ctx, u, func(ctx context.Context, tx pgx.Tx, id string) error { called = true; return within(ctx, tx, id) })
		return called, err
	}
	try := func(u Upload) error {
		u.ID, u.Generation = "?", generation
		called, err := run(u, func(context.Context, pgx.Tx, string) error { return errTrial })
		switch {
		case errors.Is(err, errTrial):
			return nil
		case err == nil && !called: // по этому ключу запроса команда уже выполнена, а загрузки с ним нет: с чем — неизвестно
			return ErrOpTaken
		case err == nil:
			return errTrial
		}
		return err
	}
	in := Accept{Resource: a.Resource, Op: op, Owner: a.Owner, Purpose: a.Purpose, Max: a.Max, Types: a.Types, Writer: w, Match: r.Header.Get("If-Match"), Generation: generation}
	repeat := was.Ref != "" // операция выполнена: осталось сверить файл и параметры, правила она уже прошла
	known := false          // или уже ждёт проверки файла (в том числе отклонена)
	if a.held != nil && was.ID != "" {
		_, err := s.Pending(r.Context(), a.Owner, was.ID)
		if err != nil && !errors.Is(err, ErrNoUpload) {
			return fail(err)
		}
		known = err == nil
		repeat = repeat || known
	}
	in.Begin = func(input []byte, name string) error {
		if err := a.Input(input); err != nil || a.Exact || repeat {
			return err
		}
		for kind, keep := range a.Types {
			return try(Upload{Name: name, Object: Object{Content: Content{Type: or(keep, kind), Size: 1}}})
		}
		return nil
	}
	if !repeat {
		in.Verify = a.Verify
		if a.Exact {
			in.Ready = try
		}
	}
	u, err := s.Receive(r, in)
	if known && errors.Is(err, ErrExpired) { // файл отклонён, и его уже убирают: ответ — чем кончилось
		err = nil
	}
	if err != nil {
		return fail(err)
	}
	if u.Ref != "" {
		return before(u.Ref)
	}
	if a.held != nil {
		if a.held.upload = u.ID; !known {
			if a.Generation != nil { // запись стёрли, пока файл шёл: ждать проверки незачем, а файл уберёт Sweep
				g, err := readGeneration(r.Context(), a)
				if err != nil {
					return fail(err)
				}
				if g != u.Generation {
					return fail(or(try(u), error(specrt.ErrNotFound)))
				}
			}
			if err := s.hold(r.Context(), u, *a.held); err != nil {
				// такой же запрос пришёл одновременно, и по нему уже решено
				if x, e := s.Get(r.Context(), u.ID); e == nil && x.Ref != "" {
					return before(x.Ref)
				}
				if _, e := s.Pending(r.Context(), a.Owner, u.ID); e != nil {
					return fail(err)
				}
			}
		}
		return fail(errHeld)
	}
	id := ""
	_, err = run(u, func(ctx context.Context, tx pgx.Tx, ref string) error {
		id = ref
		return s.Bind(ctx, tx, u.ID, u.Owner, u.Purpose, ref)
	})
	if err == nil && id != "" {
		return Accepted{ID: id}, nil
	}
	// такой же запрос выполнился одновременно с этим, либо ответ базы на фиксацию потерялся
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
	defer cancel()
	if x, e := s.Get(ctx, u.ID); e == nil && x.Ref != "" {
		return before(x.Ref)
	}
	if err == nil {
		err = ErrOpTaken
	}
	return fail(err)
}

func readGeneration(ctx context.Context, a Attach) (int64, error) {
	if a.Timeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, a.Timeout)
		defer cancel()
	}
	g, err := a.Generation(ctx)
	if errors.Is(err, specrt.ErrNotFound) { // отказ — за командой: она проверит и права
		return 0, nil
	}
	return g, err
}

// ServeFile отдаёт файл записи ref: только тот, что в ней есть (has — номера её файлов) и к ней привязан; иначе — 404. Права на запись
// проверяет вызывающий.
func (s *Uploads) ServeFile(w http.ResponseWriter, r *http.Request, ref, id string, has []string) error {
	if !slices.Contains(has, id) {
		return ErrNoUpload
	}
	if s == nil {
		return ErrUnavailable
	}
	u, err := s.Of(r.Context(), ref, id)
	if err != nil {
		return err
	}
	store, err := s.StoreOf(u)
	if err != nil {
		return err
	}
	return Serve(w, r, store, u)
}

package stand

import (
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/specscript/filert"
	"specdev/stand/impl"
)

// TestUpgrade — прежний выпуск (STAND_OLD_BIN) → миграция → нынешний → снова прежний → снова нынешний. Проект один и тот же, база одна.
// Готовит run.mjs. У Doc.Create нет уникального поля: второй раз её остановит только ключ запроса.
func TestUpgrade(t *testing.T) {
	oldBin, was, next := os.Getenv("STAND_OLD_BIN"), os.Getenv("STAND_OLD_SQL"), os.Getenv("STAND_NEXT_SQL")
	if oldBin == "" {
		t.Skip("запускает run.mjs")
	}
	s := newStand(t)
	clean := s.schema()
	s.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
	s.exec(read(t, was))
	s.exec(filert.Schema + own)
	newBin := bin
	old := func() *proc { bin = oldBin; defer func() { bin = newBin }(); return s.run("") }
	now := func() *proc { return s.run("") }

	type sent struct {
		path, body, match string
		k                 string
		file              bool
		id                string
	}
	send := func(p *proc, x sent) reply {
		opts := []opt{key(x.k)}
		if x.match != "" {
			opts = append(opts, match(x.match))
		}
		if x.file {
			return s.file(p, x.id, a1, pdf, opts...)
		}
		return s.post(p, x.path, a1, x.body, opts...)
	}
	// work — создание, правка по версии и файл; возвращает запросы для повтора и версию документа
	work := func(p *proc, tag string) ([]sent, string) {
		t.Helper()
		c := sent{path: "/docs", body: `{"title":"акт"}`, k: "c-" + tag}
		d := send(p, c)
		s.want(tag+": создание", d, 201, "")
		r := sent{path: "/docs/" + d.ID + "/rename", body: `{"title":"` + tag + `"}`, k: "r-" + tag, match: s.get(p, d.ID, a1).etag}
		s.want(tag+": правка", send(p, r), 200, "")
		f := sent{id: d.ID, k: "f-" + tag, file: true}
		s.want(tag+": файл", send(p, f), 200, "")
		return []sent{c, r, f}, s.get(p, d.ID, a1).etag
	}
	// repeat — всё отправленное раньше: команды не выполняются, новых записей, событий и файлов нет
	repeat := func(p *proc, what string, list []sent) {
		t.Helper()
		was := s.facts()
		for _, x := range list {
			if r := send(p, x); r.code >= 300 || !r.replayed {
				t.Errorf("%s: %s: %d %s replayed=%v", what, x.k, r.code, r.body, r.replayed)
			}
		}
		s.changed(what, was, facts{})
	}

	o := old()
	a, version := work(o, "old")
	gone := s.post(o, "/docs", a1, `{"title":"на удаление"}`)
	goneVersion := s.get(o, gone.ID, a1).etag
	// Загрузка не закончена. Остановок две: на пробе (команда с откатом, файла в хранилище ещё нет) и с принятым файлом, до фиксации команды.
	probed, stored := sent{id: gone.ID, k: "f-probed", file: true}, sent{id: gone.ID, k: "f-stored", file: true}
	files := s.facts().files
	s.interrupt(o, probed.k, false, func() { _, _ = s.upload(o, gone.ID, a1, pdf, key(probed.k)) })
	if f := s.facts().files; f != files {
		t.Error("проба записала файл:", f-files)
	}
	o = old()
	s.interrupt(o, stored.k, true, func() { _, _ = s.upload(o, gone.ID, a1, pdf, key(stored.k)) })
	if f := s.facts().files; f != files+1 {
		t.Error("файл должен быть уже записан:", f-files)
	}
	s.sql("INSERT INTO docs (status, title, owner_id) SELECT 'Draft', 'строка ' || n, 'a1' FROM generate_series(1, $1::int) n", rows)

	if next != "" {
		at := time.Now()
		s.exec(read(t, next))
		t.Logf("миграция с %s: %d мс на %d строк docs; столько же таблица закрыта", os.Getenv("STAND_OLD"), time.Since(at).Milliseconds(), rows)
	}
	if got := s.schema(); got != clean {
		t.Errorf("схема после миграции не та, что чистая:\n%s\n--- чистая\n%s", got, clean)
	}
	// 1.115 и раньше: версии стираемых записей при переходе выданы заново
	reissued := next != "" && strings.Contains(read(t, next), "version = DEFAULT")
	n := now()
	for what, c := range map[string]struct {
		sent
		plus facts
	}{"остановлена на пробе": {probed, facts{done: 1, files: 1}}, "остановлена с принятым файлом": {stored, facts{done: 1}}} {
		was := s.facts()
		r := send(n, c.sent)
		if reissued && c.k == stored.k { // номер создания у принятого файла прежний, а та же ли это запись, уже не проверить: отказ, затем новый ключ
			s.want(what, r, 412, "PreconditionFailed")
			s.changed(what, was, facts{})
			c.k, c.plus.files = "f-again", 1
			what += ", новый ключ"
			r = send(n, c.sent)
		}
		s.want(what, r, 200, "")
		if r.replayed {
			t.Error(what, "— не выполнялась, а названа повтором")
		}
		s.changed(what, was, c.plus)
	}
	repeat(n, "нынешний повторяет сделанное прежним", a)
	path := a[1].path
	r := s.post(n, path, a1, `{"title":"по прежней версии"}`, match(version))
	if reissued {
		s.want("версия до перехода", r, 412, "PreconditionFailed")
		s.want("стереть по версии до перехода", s.post(n, "/docs/"+gone.ID+"/erase", a1, "", match(goneVersion)), 412, "PreconditionFailed")
	} else {
		s.want("версия до перехода", r, 200, "")
	}
	s.want("стереть", s.post(n, "/docs/"+gone.ID+"/erase", a1, "", match(s.get(n, gone.ID, a1).etag)), 204, "")
	b, _ := work(n, "new")

	// Файлы стёртой записи убирает фоновая уборка: она проходит при старте процесса. Ждём её, чтобы не попала в счёт, и видим, что живых файлов она не тронула.
	var released int
	if err := s.db.QueryRow(t.Context(), "SELECT count(*) FROM file_uploads WHERE released_at IS NOT NULL AND state <> 'removed'").Scan(&released); err != nil {
		t.Fatal(err)
	}
	before := s.facts()
	o = old()
	s.until("файлы стёртой записи убраны", "SELECT NOT EXISTS (SELECT 1 FROM file_uploads WHERE released_at IS NOT NULL AND state <> 'removed')")
	s.changed("уборка", before, facts{files: -released})
	if released == 0 {
		t.Error("у стёртой записи были файлы, а убирать нечего")
	}

	// оба выпуска на одной базе: один ключ — одна запись
	before = s.facts()
	var wg sync.WaitGroup
	ids := make([]string, 4)
	for i := range ids {
		p := []*proc{o, n}[i%2]
		wg.Go(func() {
			r, err := s.send(p, "POST", "/docs", a1, "application/json", []byte(`{"title":"одновременно"}`), key("both"))
			if err != nil || r.code != 201 {
				t.Error("одновременно:", r.code, r.body, err)
			}
			ids[i] = r.ID
		})
	}
	wg.Wait()
	for _, id := range ids {
		if id != ids[0] {
			t.Error("записи разные:", ids)
		}
	}
	s.changed("одновременно", before, facts{docs: 1, events: 1, done: 1})
	n.kill()

	repeat(o, "прежний повторяет сделанное нынешним", b)
	c, _ := work(o, "back")
	x := s.post(o, "/docs", a1, `{"title":"стереть прежним"}`)
	v := s.get(o, x.ID, a1).etag
	s.want("прежний стирает", s.post(o, "/docs/"+x.ID+"/erase", a1, "", match(v)), 204, "")
	o.kill()
	repeat(now(), "нынешний — после возврата", append(append(a[:1:1], b...), c...))
}

// own — таблицы impl/ и счёт событий, как в newStand.
var own = impl.SettingsSchema + impl.ReceiptsSchema + published

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

const rows = 100_000 // на них меряется миграция

// schema — столбцы, индексы и ограничения таблиц; порядок столбцов не важен.
func (s *stand) schema() string {
	s.t.Helper()
	var out string
	if err := s.db.QueryRow(s.t.Context(), `SELECT string_agg(x, E'\n' ORDER BY x) FROM (
		SELECT concat_ws(' ', table_name, column_name, data_type, is_nullable, column_default, is_identity) FROM information_schema.columns WHERE table_schema = 'public'
		UNION ALL SELECT indexdef FROM pg_indexes WHERE schemaname = 'public'
		UNION ALL SELECT conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace) AS q(x)`).Scan(&out); err != nil {
		s.t.Fatal(err)
	}
	return out
}

// interrupt — остановить процесс внутри команды загрузки op, на записи в журнал: при пробе или, если stored, когда файл уже принят.
func (s *stand) interrupt(p *proc, op string, stored bool, send func()) {
	s.t.Helper()
	const lock = "4117"
	s.exec(`CREATE OR REPLACE FUNCTION stand_hold() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
		IF EXISTS (SELECT 1 FROM file_uploads WHERE op = TG_ARGV[0] AND state = 'stored') = TG_ARGV[1]::bool THEN PERFORM pg_advisory_xact_lock(` + lock + `); END IF; RETURN NEW; END $$;
		CREATE TRIGGER stand_hold BEFORE INSERT ON journal FOR EACH ROW EXECUTE FUNCTION stand_hold('` + op + `', '` + strconv.FormatBool(stored) + `')`)
	tx, err := s.db.Begin(s.t.Context())
	if err == nil {
		_, err = tx.Exec(s.t.Context(), "SELECT pg_advisory_xact_lock("+lock+")")
	}
	if err != nil {
		s.t.Fatal(err)
	}
	done := make(chan struct{})
	go func() { send(); close(done) }()
	const waits = "EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = " + lock + " AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database()))"
	s.until("команда ждёт внутри транзакции", "SELECT "+waits)
	p.kill()
	<-done
	if err := tx.Rollback(s.t.Context()); err != nil {
		s.t.Fatal(err)
	}
	s.until("соединения погибшего закрыты", "SELECT NOT "+waits)
	s.exec("DROP TRIGGER stand_hold ON journal; DROP FUNCTION stand_hold()")
}

// exec — в новом соединении: схема сменилась, запомненные запросы пула к ней не подходят.
func (s *stand) exec(sql string) {
	s.t.Helper()
	if _, err := s.db.Exec(s.t.Context(), sql); err != nil {
		s.t.Fatal(err)
	}
	s.db.Close()
	db, err := pgxpool.New(s.t.Context(), s.url)
	if err != nil {
		s.t.Fatal(err)
	}
	s.db = db
	s.t.Cleanup(db.Close)
}

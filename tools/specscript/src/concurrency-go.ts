// Стенд двух одновременных команд (explore --concurrency, D3 плана 1.89): порядок запросов задаёт трассировщик pgx, а не паузы по времени.
// Команда останавливается перед запросом с заданным номером; вторая идёт, пока не закончит или не встанет на блокировке (это видно в
// pg_stat_activity); затем первая продолжает. Код проекта и рантайм — как есть: трассировщик живёт в пуле соединений стенда.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseJsonExact } from './bigint.ts';
import { ir, POLICY, JOURNAL, MOD, NOTIFY, q } from './go-ctx.ts';
import { rulesGo } from './calc.ts';
import { idKinds, type Dict } from './lib.ts';
import { exploreSource, standSource, type Fixture } from './parity-go.ts';
import { goPath, RUNTIME } from './rel.ts';

/** pause — номер запроса первой команды, перед которым она ждёт; −1 — по очереди. first — кто начинает: 0 или 1. */
export type Schedule = { first: 0 | 1; pause: number };
export type RaceStep = { command: string; role: string; as: string; at: string; on: string; args: Dict };
/** schedules пуст — все: оба порядка подряд, затем пауза перед каждым запросом каждой команды. */
export type RaceRun = { fixture: number; steps: [RaceStep, RaceStep]; schedules: Schedule[] };
export type Observed = Schedule & { run: number; executed: boolean; timeout?: string; blocked: boolean; errors: [string, string]; retried: [number, number]; statements: [string[], string[]];
  states: Dict; created: Dict[]; events: Dict[]; notified: Dict[]; journal: Dict[] };

const MAX_PAUSE = 60;
function source(fixtures: Fixture[]): string {
  const kinds = Object.entries(idKinds(ir)).filter(([, k]) => k !== 'text');
  return `package tests

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"${MOD}/domain"
	"${MOD}/impl"
	"${MOD}/pg"
	"${RUNTIME}/specrt"
)

${standSource()}
${exploreSource(fixtures)}
func raceRules(svc *domain.Service, index int) {
	switch index {
	${Object.keys((ir as any).rules ?? {}).length ? fixtures.map(({ sc }, i) => `case ${i}:\n\t\tsvc.SetRules(testRules{${rulesGo(ir, sc.rules)}})`).join('\n\t') : ''}
	}
}

type raceKey struct{}

// raceActor — одна команда: перед каждым запросом сообщает о нём и ждёт разрешения; free — дальше без остановок
type raceActor struct {
	arrive, grant chan struct{}
	free          chan struct{}
	done          chan error
	mu            sync.Mutex
	pid           uint32
	log           []string
	retried       int
}

func newRaceActor() *raceActor {
	return &raceActor{arrive: make(chan struct{}), grant: make(chan struct{}), free: make(chan struct{}), done: make(chan error, 1)}
}

func (a *raceActor) at(pid uint32, sql string) {
	a.mu.Lock()
	a.pid = pid
	a.log = append(a.log, sql)
	a.mu.Unlock()
	select {
	case a.arrive <- struct{}{}:
	case <-a.free:
		return
	}
	select {
	case <-a.grant:
	case <-a.free:
	}
}

type raceTracer struct{}

func (raceTracer) TraceQueryStart(ctx context.Context, c *pgx.Conn, d pgx.TraceQueryStartData) context.Context {
	if a, ok := ctx.Value(raceKey{}).(*raceActor); ok {
		a.at(c.PgConn().PID(), d.SQL)
	}
	return ctx
}
func (raceTracer) TraceQueryEnd(ctx context.Context, _ *pgx.Conn, d pgx.TraceQueryEndData) { raceErr(ctx, d.Err) }

// raceErr — базу попросили повторить транзакцию: взаимная блокировка или конфликт сериализации
func raceErr(ctx context.Context, err error) {
	var pe *pgconn.PgError
	if a, ok := ctx.Value(raceKey{}).(*raceActor); ok && errors.As(err, &pe) && (pe.Code == "40P01" || pe.Code == "40001") {
		a.mu.Lock()
		a.retried++
		a.mu.Unlock()
	}
}
func (raceTracer) TraceBatchStart(ctx context.Context, c *pgx.Conn, d pgx.TraceBatchStartData) context.Context {
	if a, ok := ctx.Value(raceKey{}).(*raceActor); ok {
		sql := ""
		if d.Batch != nil && len(d.Batch.QueuedQueries) > 0 {
			sql = d.Batch.QueuedQueries[0].SQL
		}
		a.at(c.PgConn().PID(), sql)
	}
	return ctx
}
func (raceTracer) TraceBatchQuery(context.Context, *pgx.Conn, pgx.TraceBatchQueryData) {}
func (raceTracer) TraceBatchEnd(ctx context.Context, _ *pgx.Conn, d pgx.TraceBatchEndData) { raceErr(ctx, d.Err) }

type raceStep struct {
	Command, Role, As, At, On string
	Args                      json.RawMessage
}
type raceSchedule struct {
	First int \`json:"first"\`
	Pause int \`json:"pause"\`
}

// wait — что с командой: ждёт разрешения, закончила, стоит на блокировке
func (a *raceActor) wait(t *testing.T, watch *pgx.Conn, limit time.Duration) (string, error) {
	for end := time.Now().Add(limit); ; {
		select {
		case <-a.arrive:
			return "arrived", nil
		case err := <-a.done:
			return "done", err
		case <-time.After(2 * time.Millisecond):
		}
		a.mu.Lock()
		pid := a.pid
		a.mu.Unlock()
		var locked bool
		if pid != 0 {
			if err := watch.QueryRow(context.Background(), "SELECT coalesce((SELECT wait_event_type = 'Lock' FROM pg_stat_activity WHERE pid = $1), false)", int32(pid)).Scan(&locked); err != nil {
				t.Fatal(err)
			}
		}
		if locked {
			return "blocked", nil
		}
		if time.Now().After(end) {
			return "timeout", nil
		}
	}
}

func TestSpecScriptRace(t *testing.T) {
	var runs []struct {
		Fixture   int
		Steps     [2]raceStep
		Schedules []raceSchedule
	}
	if err := json.NewDecoder(os.Stdin).Decode(&runs); err != nil {
		t.Fatal(err)
	}
	file, err := os.Create(os.Getenv("SPEC_PARITY_OUTPUT"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	enc := json.NewEncoder(file)
	h := newHarness(t)
	fx, ok := h.st.(*pg.Fixtures)
	if !ok {
		t.Fatal("стенд использует другое хранилище, выполните specscript gen")
	}
	cfg := fx.DB().Config()
	watch, err := pgx.ConnectConfig(context.Background(), cfg.ConnConfig.Copy())
	if err != nil {
		t.Fatal(err)
	}
	defer watch.Close(context.Background())
	cfg.ConnConfig.Tracer = raceTracer{}
	db, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	one := func(run int, fixture int, steps [2]raceStep, s raceSchedule) bool {
		h := newHarness(t)
		refs := parityGiven(h, fixture)
		offset := len(h.st.Events())
		${NOTIFY ? 'notes := len(h.st.Notifications())' : ''}
		${JOURNAL ? `var written int64
		if err := watch.QueryRow(h.ctx, "SELECT coalesce(max(id), 0) FROM journal").Scan(&written); err != nil {
			t.Fatal(err)
		}` : ''}
		var actors [2]*raceActor
		var outs [2]specrt.Outcome
		start := func(i int) {
			a := newRaceActor()
			actors[i] = a
			${kinds.length ? `ids := specrt.NewScenarioIDs(map[string]string{${kinds.map(([a, k]) => `${q(a)}: specrt.${k === 'number' ? 'IDNumber' : 'IDUUID'}`).join(', ')}})
			// созданное каждой командой — в своём диапазоне: по id видно, чьё оно, и от порядка он не зависит
			ids.Start(map[string]int64{${kinds.map(([a]) => `${q(a)}: int64(i+1) * 100000`).join(', ')}})` : 'ids := specrt.DerivedIDs{}'}
			svc := domain.NewService(pg.New(db), ids, impl.Effects())${POLICY ? '\n\t\t\tsvc.SetPolicy(specrt.AllowAll)' : ''}
			svc.SetClock(specrt.FixedClock(steps[i].At))
			raceRules(svc, fixture)
			own := *h
			own.svc, own.ctx = svc, context.WithValue(h.ctx, raceKey{}, a)
			go func() {
				x := steps[i]
				out, err := parityCall(&own, x.Command, domain.Actor{Role: domain.Role(x.Role), ID: x.As}, x.On, x.Args)
				outs[i] = out
				a.done <- err
			}()
		}
		x, y := s.First, 1-s.First
		executed, blocked, late := true, false, ""
		var errs [2]error
		ended := [2]bool{}
		start(x)
		for n := 0; ; n++ {
			st, err := actors[x].wait(t, watch, 20*time.Second)
			if st == "done" {
				errs[x], ended[x] = err, true
				executed = s.Pause < 0
				break
			}
			if st != "arrived" {
				late = "первая команда: " + st
				break
			}
			if n == s.Pause {
				break
			}
			actors[x].grant <- struct{}{}
		}
		start(y)
		for late == "" {
			st, err := actors[y].wait(t, watch, 20*time.Second)
			if st == "arrived" {
				actors[y].grant <- struct{}{}
				continue
			}
			if st == "done" {
				errs[y], ended[y] = err, true
			} else if st == "blocked" {
				blocked = true
			} else {
				late = "вторая команда: " + st
			}
			break
		}
		close(actors[x].free)
		close(actors[y].free)
		for _, i := range []int{x, y} {
			if ended[i] {
				continue
			}
			select {
			case errs[i] = <-actors[i].done:
			case <-time.After(30 * time.Second):
				t.Fatalf("команда %s не закончилась за 30 с", steps[i].Command)
			}
		}
		out := map[string]any{"run": run, "first": s.First, "pause": s.Pause, "executed": executed, "blocked": blocked}
		if late != "" {
			out["timeout"] = late
		}
		codes, retried, logs := [2]string{}, [2]int{}, [2][]string{}
		created := []any{}
		for i := range errs {
			var ee *specrt.EnsuresError
			var de *specrt.DomainError
			switch {
			case errs[i] == nil:
			case errors.As(errs[i], &ee):
				codes[i] = "!нарушено постусловие " + ee.Aggregate + "." + ee.Command
			case errors.As(errs[i], &de):
				codes[i] = de.Code
			default:
				codes[i] = "!" + errs[i].Error()
			}
			logs[i] = actors[i].log
			retried[i] = actors[i].retried
			for _, ref := range outs[i].Created {
				created = append(created, map[string]any{"by": i, "type": ref.Aggregate, "id": ref.ID, "state": parityRead(h, ref)})
			}
		}
		states := map[string]map[string]any{}
		for _, ref := range refs {
			if states[ref.Aggregate] == nil {
				states[ref.Aggregate] = map[string]any{}
			}
			states[ref.Aggregate][ref.ID] = parityRead(h, ref)
		}
		events, notified, journal := []any{}, []any{}, []json.RawMessage{}
		for _, e := range h.st.Events()[offset:] {
			events = append(events, map[string]any{"name": e.Name, "data": e.Data})
		}
		${NOTIFY ? `for _, n := range h.st.Notifications()[notes:] {
			notified = append(notified, map[string]any{"to": n.To, "text": n.Text, "key": n.Key, "withdrawn": n.Withdrawn})
		}` : ''}
		${JOURNAL ? `rows, err := watch.Query(h.ctx, "SELECT to_jsonb(j) - 'id' - 'at' FROM journal j WHERE id > $1 ORDER BY id", written)
		if err == nil {
			journal, err = pgx.CollectRows(rows, pgx.RowTo[json.RawMessage])
		}
		if err != nil {
			t.Fatal(err)
		}` : ''}
		out["errors"], out["retried"], out["statements"], out["states"] = codes, retried, logs, states
		out["created"], out["events"], out["notified"], out["journal"] = created, events, notified, journal
		if err := enc.Encode(out); err != nil {
			t.Fatal(err)
		}
		return executed
	}
	for n, r := range runs {
		if len(r.Schedules) > 0 {
			for _, s := range r.Schedules {
				one(n, r.Fixture, r.Steps, s)
			}
			continue
		}
		one(n, r.Fixture, r.Steps, raceSchedule{0, -1})
		one(n, r.Fixture, r.Steps, raceSchedule{1, -1})
		for first := range 2 {
			// запрос 0 — begin: пауза перед ним и перед первым запросом после него — это порядок «по очереди»
			for pause := 2; pause <= ${MAX_PAUSE} && one(n, r.Fixture, r.Steps, raceSchedule{first, pause}); pause++ {
			}
		}
	}
}
`;
}

export function compileRace(dir: string, fixtures: Fixture[], url: string) {
  const cwd = resolve(goPath()), overlay = join(dir, 'race-overlay.json'), file = join(dir, 'race_test.go'), binary = join(dir, 'race-tests'), output = join(dir, 'race.jsonl');
  writeFileSync(file, source(fixtures));
  writeFileSync(overlay, JSON.stringify({ Replace: { [join(cwd, 'tests', 'zz_specscript_race_test.go')]: file } }));
  const env = { ...process.env, SPEC_VIA: '', SPEC_PG_URL: url, SPEC_PARITY_OUTPUT: output }, say = (e: any) => `${e.stdout ?? ''}${e.stderr ?? ''}`.trim() || e.message;
  try { execFileSync('go', ['test', '-overlay', overlay, '-c', '-o', binary, './tests'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] }); }
  catch (e) { throw new Error(`стенд Go не собрался: ${say(e).split('\n').slice(0, 12).join('\n')}`); }
  return (runs: RaceRun[]): Observed[][] => {
    if (!runs.length) return [];
    try { execFileSync(binary, ['-test.run=^TestSpecScriptRace$', '-test.timeout=30m'], { cwd: join(cwd, 'tests'), input: JSON.stringify(runs), env, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 28 }); }
    catch (e) { throw new Error(`стенд Go: ${say(e)}`); }
    const out: Observed[][] = runs.map(() => []);
    if (process.env.SPEC_RACE_RAW) writeFileSync(process.env.SPEC_RACE_RAW, readFileSync(output));   // сырые наблюдения стенда — для разбора
    for (const l of readFileSync(output, 'utf8').trim().split('\n')) { const x = parseJsonExact(l) as Observed; out[x.run].push(x); }
    return out;
  };
}

// Go-программы сетевого прогона (e2e). Обе собираются через -overlay: в каталоге проекта временных файлов нет.
//   стенд  — тестовый пакет проекта: своя база, исходные данные сценария, наблюдение записей и outbox до и после действия;
//   сервер — отдельный процесс с тем же API, сервисом и хранилищем: часы, id и внешние правила задаёт прогон.
// Команды обоим — строками JSON в stdin. Закрытый stdin — конец работы: так процессы не переживают прогон, даже убитый.
import { calcResults, rulesGo } from './calc.js';
import { join, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { commandSetup, ensureGo, flowSetup, givenGo, idsStub, lastIds, rulesStub, stepScenarios } from './emit-go-tests.js';
import { BROKER, INTAKE } from './e2e-go-kafka.js';
import { consumers, eventMessages } from './events-contract.js';
import { goEnum } from './cel-go.js';
import { bq, ir, MOD, POLICY, q } from './go-ctx.js';
import { filePlan } from './files.js';
import { goPath, loadProfile, RUNTIME } from './rel.js';
import { commandCall, readCall, standSource } from './parity-go.js';
import { DEFAULT_AT, ownerOf, viewOwnerOf,           } from './lib.js';
import { authSchemes } from './http.js';
                                                 
import { observeGo } from './observe-go.js';

const RULES = Object.keys((ir       ).rules ?? {}).length > 0, CALC = Object.keys(calcResults(ir)).length > 0;
const schema = !!loadProfile().storage?.schema;
const KAFKA = loadProfile().events?.broker === 'kafka';
const INTAKES = () => consumers(ir       , loadProfile()).length > 0;
export const TIMERS = Object.entries(ir.aggregates).flatMap(([t, a]) => Object.entries     (a.commands).filter(([, c]) => c.timerRun).map(([c]) => [t, c]));
const AUTH = !!authSchemes(loadProfile(), ir);
const FILES = filePlan(ir, loadProfile()), WITH = FILES ? 'api.WithFiles(files), ' : '';
// Файлы сценариев — в памяти сервера, учёт — в базе прогона. Номер файла там — ключ операции: в сценарии он известен заранее, а сервис выдал бы случайный
// и записи с файлом: команда выполняется дважды — проба с откатом, затем настоящая, и номера проба уже взяла. Перед настоящей (файл кладут между ними) счётчики возвращаются.
export const FILE_NUMBERS = `if _, err := db.Exec(ctx, \`CREATE OR REPLACE FUNCTION specscript_e2e_file() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN NEW.id := NEW.op; RETURN NEW; END';
CREATE OR REPLACE TRIGGER specscript_e2e_file BEFORE INSERT ON file_uploads FOR EACH ROW EXECUTE FUNCTION specscript_e2e_file()\`); err != nil { return fmt.Errorf("учёт файлов: %w", err) }`;
const FILES_GO = !FILES ? '' : `files, restore := &filert.Uploads{DB: db}, func() error { return nil }
  again := func() error { mu.Lock(); defer mu.Unlock(); return restore() }
  emptied := func() { ${FILES.resources.length > 1 ? `files.Spaces = map[string]*filert.Space{${FILES.resources.map(r => `${q(r.name)}: {Store: &e2eFiles{before: again}, Keep: ${r.retention ? 'time.Hour' : '0'}}`).join(', ')}}` : `files.Store${FILES.resources[0].retention ? ', files.Keep' : ''} = &e2eFiles{before: again}${FILES.resources[0].retention ? ', time.Hour' : ''}`} }
  emptied()
  if err := files.Check(ctx); err != nil { return err }
  ${FILE_NUMBERS}
  `;
// ids — id записей выдаёт прогон: их счётчики возвращаются вместе со счётчиками базы
export const COUNTERS = (ids         ) => `// e2eCounters запоминает счётчики базы и тестовых id; вызов результата возвращает к ним
func e2eCounters(ctx context.Context, db *pgxpool.Pool) (func() error, error) {
  var names []string
  var last []int64
  var called []bool
  err := db.QueryRow(ctx, "SELECT coalesce(array_agg(format('%I.%I', schemaname, sequencename)), '{}'), coalesce(array_agg(coalesce(last_value, start_value)), '{}'), coalesce(array_agg(last_value IS NOT NULL), '{}') FROM pg_sequences").Scan(&names, &last, &called)
  ${ids ? 'ids := testIDs.Mark()' : ''}
  return func() error {
    ${ids ? 'ids()' : ''}
    _, err := db.Exec(ctx, "SELECT setval(n::regclass, v, c) FROM unnest($1::text[], $2::bigint[], $3::bool[]) x(n, v, c)", names, last, called)
    return err
  }, err
}
`;
const open = schema ? 'pg.Open' : 'pgxpool.New';

export const STAND = 'zz_specscript_e2e_test.go', SERVER = 'zz_specscript_e2e';

function setupOf(x             ) {
  if (x.flow) return flowSetup(x.flow, x.raw, q);
  const sc      = x.steps[0].sc;
  if (!sc.when) return givenGo(sc, q);
  const setup = commandSetup(sc, x.raw, ownerOf(ir, sc.when.command) , q), second      = x.race && x.steps[1].sc;
  // записи, на которые ссылается только второй запрос
  if (second && second !== sc) setup.code += ensureGo(second, x.race .raw, ownerOf(ir, second.when.command) ).split('\n').filter(l => l && !setup.code.includes(l)).map(l => l + '\n').join('');
  return setup;
}
// счётчики id тестового сервера: те же, что у стенда
export const countersOf = (x             ) => lastIds(setupOf(x).vars);

function standCase(x             , i        ) {
  const { code, vars } = setupOf(x);
  const refs = Object.entries(vars).flatMap(([t, xs]) => xs.map(v => `{Aggregate:${q(t)}, ID:${v.v}.ID}`));
  const rules = rulesGo(ir, (x.flow ?? x.steps[0].sc       ).rules);
  return `case ${i}:
      ${RULES ? `h.svc.SetRules(testRules{${rules}})` : ''}
      ${code}
      return []specrt.Ref{${refs.join(',')}}`;
}

// шаги многошагового, которые по сети не вызвать (таймер, внутренняя команда): выполняет стенд тем же сервисом
function directCases(xs               ) {
  const commands           = [], reads           = [];
  xs.forEach((x, i) => {
    if (!x.flow) return;
    const { vars } = setupOf(x), scs = stepScenarios(x.flow);
    x.steps.forEach((s, n) => {
      if (s.net || s.timer || s.message) return;
      const op = scs[n].when ?? scs[n].query ?? scs[n].read;
      const clock = `h.svc.SetClock(specrt.FixedClock(${q(op.at ?? DEFAULT_AT)}))`;
      if (scs[n].when) commands.push(`case "${i}.${n}":\n      ${clock}\n      ${commandCall(scs[n], vars, bq(JSON.stringify(scs[n].when.args)))}`);
      else reads.push(`case "${i}.${n}":\n      ${clock}\n      ${readCall(scs[n])}`);
    });
  });
  return { commands, reads };
}

// курсор страницы «после записи» знает только сервис
function cursorCases(xs               ) {
  return xs.flatMap((x, i) => x.steps.flatMap((s, n) => {
    const qv = (s.sc       ).query;
    if (!qv || qv.after === undefined || qv.count) return [];
    const T = viewOwnerOf(ir, qv.view) ;
    return [`case "${i}.${n}":
      x, err := h.svc.Get${T}(h.ctx, ${q(qv.after)})
      if err != nil { return "", err }
      return domain.${qv.view}Cursor(x${(ir.aggregates[T].views [qv.view]       ).sortable ? `, ${q(qv.sort ?? '')}` : ''}), nil`];
  }));
}

function standFile(xs               )         {
  const direct = directCases(xs), cursors = cursorCases(xs);
  return `package tests

import (
  "bufio"
  "context"
  "encoding/json"
  "errors"
  "os"
  "slices"
  ${KAFKA ? '"fmt"\n  "math/rand/v2"\n  "strings"' : ''}
  "testing"
  "time"

  ${KAFKA ? `"github.com/twmb/franz-go/pkg/kerr"\n  "github.com/twmb/franz-go/pkg/kgo"\n  "github.com/twmb/franz-go/pkg/kmsg"\n  "${MOD}/kafka"` : ''}
  "github.com/jackc/pgx/v5"
  "github.com/jackc/pgx/v5/pgxpool"
  "${MOD}/domain"
  "${MOD}/pg"
  "${RUNTIME}/pgrt"
  "${RUNTIME}/specrt"
)

${standSource()}

var _ = pg.New
var _ = pgxpool.New

type e2eMsg struct {
  Op string
  Index int
  Step string
  Withdraw []string
  All, Read, Direct bool
  Error string
  Created []specrt.Ref
  Migrations []pgrt.Migration
  Extras []struct { Type, ID, Status string; Patch json.RawMessage }
  Brokers string
  Events []e2eEvent
  WaitMs int
  Table string
  Sequences []struct { Table, Name string; Last int64 }
}

// e2eEvent — строка outbox: событие, принятое на отправку
type e2eEvent struct {
  ID string \`json:"id"\`
  Type string \`json:"type"\`
  Aggregate string \`json:"aggregate"\`
  AggregateID string \`json:"aggregateId"\`
  Data json.RawMessage \`json:"data"\`
  Time time.Time \`json:"time"\`
}

func e2eOutbox(ctx context.Context, db *pgxpool.Pool) ([]e2eEvent, error) {
  rows, err := db.Query(ctx, "SELECT id::text, name, aggregate, aggregate_id, data, created_at FROM outbox ORDER BY id")
  if err != nil { return nil, err }
  out := []e2eEvent{}
  for rows.Next() {
    var e e2eEvent
    if err := rows.Scan(&e.ID, &e.Type, &e.Aggregate, &e.AggregateID, &e.Data, &e.Time); err != nil { return nil, err }
    e.Time = e.Time.UTC()
    out = append(out, e)
  }
  return out, rows.Err()
}
${KAFKA ? `var e2eTopics = []string{${[...new Set(eventMessages(ir       , loadProfile()).map(m => m.topic))].map(q).join(', ')}}\n${BROKER}` : ''}
func e2eGiven(h *harness, index int) []specrt.Ref {
  switch index {
    ${xs.map(standCase).join('\n    ')}
  }
  panic("нет сценария")
}

// e2ePut — запись участника, которой нет в given: по ней сервис узнаёт того, кто вошёл
func e2ePut(h *harness, aggregate, id, status, patch string) {
  switch aggregate {
    ${Object.entries(ir.aggregates).filter(([, a]) => a.stateField).map(([t, a]) => `case ${q(t)}:
      x := domain.Sample${t}(domain.${goEnum(ir, (a.fields[a.stateField]       ).enum)}(status))
      x.ID = id
      h.patch(x, patch)
      h.st.Put${t}(x)`).join('\n    ')}
  }
}

func e2eCommand(h *harness, step string) (specrt.Outcome, error) {
  switch step {
    ${direct.commands.join('\n    ')}
  }
  panic("нет шага " + step)
}

func e2eRead(h *harness, step string) map[string]any {
  switch step {
    ${direct.reads.join('\n    ')}
  }
  panic("нет шага " + step)
}

func e2eCursor(h *harness, step string) (string, error) {
  switch step {
    ${cursors.join('\n    ')}
  }
  return "", errors.New("нет курсора шага " + step)
}

// e2eChanges — чем записи отличаются от того, что было до шага: появилась, пропала, какие поля изменились
func e2eChanges(before, after snapshot) []any {
  out := []any{}
  for t := range mergeKeys(before.recs, after.recs) {
    for id := range mergeKeys(before.recs[t], after.recs[t]) {
      was, okWas := before.recs[t][id]
      now, okNow := after.recs[t][id]
      c := map[string]any{"type": t, "id": id}
      switch {
      case !okWas:
        set := []string{}
        for k, v := range now { if !slices.Contains([]string{"null", "[]", "{}", \`""\`}, jsonText(v)) { set = append(set, k) } }
        slices.Sort(set)
        c["kind"], c["set"] = "added", set
      case !okNow:
        c["kind"] = "removed"
      default:
        fields := []string{}
        for k := range mergeKeys(was, now) {
          if jsonText(was[k]) != jsonText(now[k]) { fields = append(fields, k) }
        }
        if len(fields) == 0 { continue }
        slices.Sort(fields)
        c["kind"], c["fields"] = "changed", fields
      }
      out = append(out, c)
    }
  }
  return out
}

func TestSpecScriptE2E(t *testing.T) {
  ctx := context.Background()
  dec := json.NewDecoder(bufio.NewReader(os.Stdin))
  pipe := os.NewFile(3, "ответы")
  enc := json.NewEncoder(pipe)
  emit := func(v any) { if err := enc.Encode(v); err != nil { t.Fatal(err) } }
  admin, err := pgxpool.New(ctx, os.Getenv("SPEC_E2E_ADMIN"))
  if err != nil { t.Fatal(err) }
  defer admin.Close()
  name := pgx.Identifier{os.Getenv("SPEC_E2E_DB")}.Sanitize()
  if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil { t.Fatal(err) }
  // база — своя у прогона: удаляется и когда прогон убит (закрытый stdin)
  dropped := false
  drop := func() error {
    if dropped { return nil }
    dropped = true
    _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
    return err
  }
  // прогон убит — убрать и временный каталог: больше некому
  defer func() { if !dropped { _ = drop(); _ = os.RemoveAll(os.Getenv("SPEC_E2E_DIR")) } }()

  var seqs *pgxpool.Pool   // соединение прогона к своей базе
  defer func() { if seqs != nil { seqs.Close() } }()
  ${KAFKA ? 'var broker *e2eBroker' : ''}
  // темы у параллельных прогонов общие, а микросекунда записи может совпасть: событие отличает номер
  ${KAFKA ? 'eventBase := 700_000 + rand.Int64N(1<<40)' : ''}
  var pending *e2eMsg
  recv := func() (e2eMsg, bool) {
    if pending != nil { m := *pending; pending = nil; return m, true }
    var m e2eMsg
    if err := dec.Decode(&m); err != nil { return e2eMsg{Op: "stop"}, false }
    return m, true
  }
  for {
    m, ok := recv()
    if !ok { return }
    switch m.Op {
    case "stop":
      if err := drop(); err != nil { emit(map[string]any{"failed": err.Error()}); return }
      emit(map[string]any{"ok": true})
      return
    case "init":
      // схема — миграциями проекта; стенд тестов создаёт свою при первом подключении, её заменяет цепочка
      newHarness(t)
      db, err := ${open}(ctx, os.Getenv("SPEC_PG_URL"))
      if err != nil { t.Fatal(err) }
      if len(m.Migrations) > 0 {
        ${schema ? `if _, err := db.Exec(ctx, "DROP SCHEMA ${loadProfile().storage .schema} CASCADE; CREATE SCHEMA ${loadProfile().storage .schema}"); err != nil { t.Fatal(err) }`
          : `if _, err := db.Exec(ctx, "DROP SCHEMA public CASCADE; CREATE SCHEMA public"); err != nil { t.Fatal(err) }`}
        if err := pgrt.Migrate(ctx, db, m.Migrations); err != nil {
          db.Close()
          emit(map[string]any{"failed": "миграции: " + err.Error()})
          continue
        }
      }
      seqs = db
      emit(map[string]any{"ok": true})
    ${KAFKA ? `case "watch":
      b, err := e2eWatch(m.Brokers)
      if err != nil { emit(map[string]any{"failed": "брокер: " + err.Error()}); continue }
      broker = b
      defer b.cl.Close()
      emit(map[string]any{"ok": true})` : ''}
    case "given":
      t.Run("сценарий", func(t *testing.T) {
        h := newHarness(t)
        if _, memory := h.st.(*domain.MemStore); memory { t.Fatal("стенд без Postgres, выполните specscript gen") }
        refs := e2eGiven(h, m.Index)
        ${KAFKA ? `if broker != nil { // номера событий — не как номера записей: перепутанные ключ и id были бы не видны; у прогона — свои
          if _, err := seqs.Exec(ctx, "SELECT setval(pg_get_serial_sequence('outbox', 'id'), $1)", eventBase); err != nil { t.Fatal(err) }
        }` : ''}
        for _, x := range m.Extras { e2ePut(h, x.Type, x.ID, x.Status, string(x.Patch)) }
        // записи given — со своими id: последовательности базы продолжают их, как после обычных вставок
        for _, s := range m.Sequences {
          if _, err := seqs.Exec(ctx, "SELECT setval(coalesce(nullif($2, '')::regclass, pg_get_serial_sequence($1, 'id')::regclass), $3, true)", s.Table, s.Name, s.Last); err != nil { t.Fatal(err) }
        }
        put := map[string]map[string]any{}
        for _, ref := range refs {
          if put[ref.Aggregate] == nil { put[ref.Aggregate] = map[string]any{} }
          put[ref.Aggregate][ref.ID] = parityRead(h, ref)
        }
        emit(map[string]any{"ok": true, "records": put})
        for {
          m, _ := recv()
          switch m.Op {
          case "outbox":
            rows, err := e2eOutbox(ctx, seqs)
            if err != nil { emit(map[string]any{"failed": err.Error()}); continue }
            emit(map[string]any{"events": rows})
          ${KAFKA ? `case "messages":
            got, err := broker.find(m.Events, time.Duration(m.WaitMs)*time.Millisecond)
            if err != nil { emit(map[string]any{"failed": err.Error()}); continue }
            emit(map[string]any{"messages": got, "source": kafka.Source})` : ''}
          case "cursor":
            c, err := e2eCursor(h, m.Step)
            if err != nil { emit(map[string]any{"failed": err.Error()}); continue }
            emit(map[string]any{"cursor": c})
          case "step":
            before := h.snapshot()
            was := map[string]map[string]any{}
            for _, ref := range refs {
              if was[ref.Aggregate] == nil { was[ref.Aggregate] = map[string]any{} }
              was[ref.Aggregate][ref.ID] = parityRead(h, ref)
            }
            raw, _ := json.Marshal(was)
            // действие выполняет прогон по сети: стенд ждёт его итог и смотрит, что изменилось
            var done e2eMsg
            wait := func() {
              emit(map[string]any{"ready": true})
              // hold — запись в таблицу заперта, читать можно: оба запроса доходят до записи и ждут; release — идут дальше
              var hold pgx.Tx
              defer func() { if hold != nil { _ = hold.Rollback(ctx) } }()
              for {
                done, _ = recv()
                var err error
                n := 0
                switch done.Op {
                case "hold":
                  if hold, err = seqs.Begin(ctx); err == nil { _, err = hold.Exec(ctx, "LOCK TABLE "+pgx.Identifier{done.Table}.Sanitize()+" IN SHARE MODE") }
                case "waiting":
                  err = seqs.QueryRow(ctx, "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").Scan(&n)
                case "release":
                  err = hold.Commit(ctx)
                  hold = nil
                default:
                  return
                }
                if err != nil { emit(map[string]any{"failed": err.Error()}); continue }
                emit(map[string]any{"waiting": n})
              }
            }
            var r map[string]any
            if m.Read {
              r = parityReadStep(h, refs, func() map[string]any {
                if m.Direct { return e2eRead(h, m.Step) }
                wait()
                return map[string]any{}
              })
            } else {
              r, refs = parityStep(h, refs, m.Withdraw, m.All, func() (specrt.Outcome, error) {
                if m.Direct { return e2eCommand(h, m.Step) }
                wait()
                if done.Error != "" { return specrt.Outcome{}, &specrt.DomainError{Code: done.Error} }
                return specrt.Outcome{Created: done.Created}, nil
              })
            }
            r["before"], r["changes"] = json.RawMessage(raw), e2eChanges(before, h.snapshot())
            if m.Error != "" { r["wantStatus"], _ = specrt.Status(&specrt.DomainError{Code: m.Error}) }
            emit(r)
          default:
            pending = &m
            return
          }
        }
      })
      // подтест оборвался (t.Fatal): прогон ждёт ответа
      if pending == nil { emit(map[string]any{"failed": "подготовка или наблюдение оборвались"}) }
    default:
      t.Fatal("неизвестная команда " + m.Op)
    }
  }
}
`;
}

function serverFile(observe         )         {
  // команда запроса или таймера: её SQL и — с наблюдением — ход исполнения
  const marked = (c        ) => { const sql = `context.WithValue(${c}, traceOn{}, true)`; return observe ? `zzspectrace.With(${sql}, operations)` : sql; };
  return `// Тестовый сервер сетевого прогона specscript e2e: участник — заголовки, фоновых задач нет.
package main

import (
  "bufio"
  "context"
  "encoding/json"
  "errors"
  "fmt"
  ${FILES ? '"io"' : ''}
  "net/http"
  "os"
  "path"
  "path/filepath"
  "sync"
  "time"

  "github.com/jackc/pgx/v5"
  "github.com/jackc/pgx/v5/pgconn"
  "github.com/jackc/pgx/v5/pgxpool"
  "log/slog"
  "strings"
  ${KAFKA ? `"github.com/twmb/franz-go/pkg/kgo"\n  "${MOD}/kafka"` : ''}
  ${INTAKES() ? `"github.com/twmb/franz-go/pkg/kerr"\n  "github.com/twmb/franz-go/pkg/kmsg"\n  "${RUNTIME}/kafkart"` : ''}
  "${MOD}/api"
  "${MOD}/domain"
  "${MOD}/impl"
  "${MOD}/pg"
  ${AUTH ? `"${RUNTIME}/authrt"` : ''}
  ${FILES ? `"${RUNTIME}/filert"` : ''}
  "${RUNTIME}/specrt"${observe ? `\n  "${MOD}/zzspectrace"` : ''}
)

${observe ? `// ход исполнения операций (e2e --trace): запрос за запросом, забирает прогон
var operations = &zzspectrace.Recorder{}
` : ''}
var _ context.Context
var _ domain.Role

${idsStub()}
${rulesStub()}

${KAFKA ? `// publisher — настоящая отправка; crash — процесс умирает, когда брокер события уже принял, а outbox ещё не очищен
type publisher struct {
  specrt.Publisher
  crash bool
}

func (p *publisher) Publish(ctx context.Context, es []specrt.Envelope) error {
  err := p.Publisher.Publish(ctx, es)
  if err == nil && p.crash { os.Exit(3) }
  return err
}
` : ''}
${INTAKES() ? INTAKE : ''}
// e2eTracer — какой SQL выполнила команда шага: текст запроса (в нём имена, значения идут параметрами), строки, ограничение.
// Пишет только запросы с меткой в контексте: фоновая доставка и чтения экранов сюда не попадают.
type traceOn struct{}
type traceText struct{}
type e2eQuery struct {
  Conn uint32 \`json:"conn"\`
  SQL string \`json:"sql"\`
  Rows int64 \`json:"rows"\`
  Failed bool \`json:"failed,omitempty"\`
  Code string \`json:"code,omitempty"\`
  Constraint string \`json:"constraint,omitempty"\`
  Table string \`json:"table,omitempty"\`
}
type e2eTracer struct { mu sync.Mutex; list []e2eQuery }

func (t *e2eTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, d pgx.TraceQueryStartData) context.Context {
  if ctx.Value(traceOn{}) == nil { return ctx }
  return context.WithValue(ctx, traceText{}, d.SQL)
}

func (t *e2eTracer) TraceQueryEnd(ctx context.Context, c *pgx.Conn, d pgx.TraceQueryEndData) {
  text, ok := ctx.Value(traceText{}).(string)
  if !ok { return }
  q := e2eQuery{Conn: c.PgConn().PID(), SQL: text, Rows: d.CommandTag.RowsAffected(), Failed: d.Err != nil}
  if pe := (*pgconn.PgError)(nil); errors.As(d.Err, &pe) { q.Code, q.Constraint, q.Table = pe.Code, pe.ConstraintName, pe.TableName }
  t.mu.Lock()
  defer t.mu.Unlock()
  t.list = append(t.list, q)
}

func (t *e2eTracer) take() []e2eQuery {
  t.mu.Lock()
  defer t.mu.Unlock()
  out := t.list
  t.list = nil
  if out == nil { return []e2eQuery{} }
  return out
}

${FILES ? `// e2eFiles — хранилище в памяти; before — перед каждой записью файла
type e2eFiles struct { filert.Mem; before func() error }

func (s *e2eFiles) Put(ctx context.Context, key string, r io.Reader, c filert.Content) (filert.Object, error) {
  if err := s.before(); err != nil { return filert.Object{}, err }
  return s.Mem.Put(ctx, key, r, c)
}

${COUNTERS(idsStub().includes('NewScenarioIDs'))}
` : ''}
func main() {
  if err := run(); err != nil {
    fmt.Fprintln(os.Stderr, err)
    os.Exit(1)
  }
}

func run() error {
  ctx := context.Background()
  plain, err := ${open}(ctx, os.Getenv("SPEC_E2E_URL"))
  if err != nil { return fmt.Errorf("база: %w", err) }
  tracer, conf := &e2eTracer{}, plain.Config()
  plain.Close()
  conf.ConnConfig.Tracer = tracer
  db, err := pgxpool.NewWithConfig(ctx, conf)
  if err != nil { return fmt.Errorf("база: %w", err) }
  defer db.Close()
  if err := db.Ping(ctx); err != nil { return fmt.Errorf("база: %w", err) }
  svc := domain.NewService(pg.New(db), testIDs, impl.Effects())
  ${POLICY ? 'svc.SetPolicy(specrt.AllowAll)' : ''}
  var mu sync.Mutex
  now := time.Now()
  svc.SetClock(func() time.Time { mu.Lock(); defer mu.Unlock(); return now })
  mux := http.NewServeMux()
  ${FILES_GO}${AUTH ? `if os.Getenv("SPEC_E2E_AUTH") == "oidc" {
    a, err := api.Auth(svc, os.Getenv, authrt.PgSessions{DB: db})
    if err != nil { return err }
    a.Routes(mux)
    api.Routes(mux, svc, ${WITH}api.WithActor(api.AuthActor(a)))
  } else {
    api.Routes(mux, svc${FILES ? ', api.WithFiles(files)' : ''})
  }` : `api.Routes(mux, svc${FILES ? ', api.WithFiles(files)' : ''})`}
  // доставка — тем же Relay, что у сервиса; включает прогон, когда запись в outbox уже проверена
  relay, crash := func(on bool) {}, func() {}
  _ = crash
  ${INTAKES() ? 'intakes := &e2eIntakes{}' : ''}
  ${KAFKA ? `if b := os.Getenv("SPEC_E2E_BROKERS"); b != "" {
    cl, err := kgo.NewClient(kgo.SeedBrokers(strings.Split(b, ",")...))
    if err != nil { return fmt.Errorf("kafka: %w", err) }
    defer cl.Close()
    r := &pg.Relay{DB: db, Pub: &publisher{Publisher: kafka.New(cl)}, Source: kafka.Source, OnErr: func(err error) { fmt.Fprintln(os.Stderr, "события не доставлены:", err) }}
    ${INTAKES() ? `ictx, end := context.WithCancel(ctx)
    defer end()
    intakes = &e2eIntakes{ctx: ictx, cl: cl, list: kafka.Consumers(svc), run: map[string]*e2eIntake{}, mark: func(c context.Context) context.Context { return ${marked('c')} }}
    defer intakes.drop()` : ''}
    var stop func()
    crash = func() { r.Pub.(*publisher).crash = true }
    relay = func(on bool) {
      if stop != nil { stop(); stop = nil }
      if !on { return }
      rctx, cancel := context.WithCancel(ctx)
      done := make(chan struct{})
      go func() { defer close(done); _ = r.Run(rctx, 100*time.Millisecond) }()
      stop = func() { cancel(); <-done }
    }
  }` : ''}
  // экраны проекта — собранные файлы; незнакомый путь — index.html, маршрут разберёт приложение
  if web := os.Getenv("SPEC_E2E_WEB"); web != "" {
    files := http.FileServer(http.Dir(web))
    mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
      if st, err := os.Stat(filepath.Join(web, filepath.FromSlash(path.Clean("/"+r.URL.Path)))); err != nil || st.IsDir() { r.URL.Path = "/" }
      files.ServeHTTP(w, r)
    })
  }
  // ключ запроса ставит код проекта (квитанция, Idempotency-Key): здесь — заголовок прогона
  keyed := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
    if k := r.Header.Get("X-Spec-Request-Key"); k != "" { r = r.WithContext(specrt.WithRequestKey(r.Context(), k)) }
    if r.Method != http.MethodGet && r.Method != http.MethodHead { r = r.WithContext(${marked('r.Context()')}) }
    mux.ServeHTTP(w, r)
  })
  srv := &http.Server{Addr: os.Getenv("SPEC_E2E_ADDR"), Handler: keyed, ReadHeaderTimeout: 10 * time.Second}
  go func() {
    dec := json.NewDecoder(bufio.NewReader(os.Stdin))
    enc := json.NewEncoder(os.NewFile(3, "ответы"))
    for {
      var m struct { At *time.Time; Rules map[string]${CALC ? 'any' : 'bool'}; Last map[string]int64; Start bool; Relay *bool; Crash bool; Timer string; Trace bool${INTAKES() ? '; Message *struct{ Name, Key, ID, Type, Value string }' : ''} }
      if err := dec.Decode(&m); err != nil {
        sctx, cancel := context.WithTimeout(ctx, 5*time.Second)
        defer cancel()
        _ = srv.Shutdown(sctx)
        return
      }
      ${INTAKES() ? 'if m.Message != nil { x := m.Message; _ = enc.Encode(intakes.take(x.Name, x.Key, x.ID, x.Type, x.Value)); continue }' : ''}
      if m.Trace { _ = enc.Encode(map[string]any{"queries": tracer.take()${observe ? ', "operations": operations.Take()' : ''}}); continue }
      if m.At != nil {
        ${FILES ? `back, err := e2eCounters(ctx, db)
        if err != nil { fmt.Fprintln(os.Stderr, "счётчики базы:", err) }` : ''}
        mu.Lock(); now = *m.At${FILES ? '; restore = back' : ''}; mu.Unlock()
      }
      if m.Start {
        ${FILES ? 'emptied()' : ''}
        ${idsStub().includes('NewScenarioIDs') ? 'testIDs.Start(m.Last)' : ''}
        ${RULES ? 'svc.SetRules(testRules(m.Rules))' : ''}
      }
      if m.Timer != "" {
        // один проход, как его начинает domain.RunTimers; ошибки, кроме отказов модели, проход пишет в журнал
        var problems strings.Builder
        tlog := slog.New(slog.NewTextHandler(&problems, nil))
        switch m.Timer {
        ${TIMERS.map(([t, c]) => `case ${q(`${t}.${c}`)}: domain.Timer${t}${c}(${marked('ctx')}, svc, tlog)`).join('\n        ')}
        default: tlog.Error("нет прохода " + m.Timer)
        }
        _ = enc.Encode(map[string]string{"problems": problems.String()})
        continue
      }
      if m.Crash { // сначала ответ: доставка завершит процесс, и ответа прогон уже не получил бы
        _ = enc.Encode(map[string]bool{"ok": true})
        crash()
        relay(true)
        continue
      }
      if m.Relay != nil { relay(*m.Relay) }
      _ = enc.Encode(map[string]bool{"ok": true})
    }
  }()
  if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) { return err }
  return nil
}

var _ specrt.Event
`;
}

// Файлы и overlay прогона; сборка — в e2e-env.ts
// Временная база для go test (e2e --tests): создаёт, проверяет, что адрес ведёт в неё, и удаляет — в том числе когда прогон убит
export const DATABASE = 'zz_specscript_database';
export const databaseFile = () => `package main

import (
  "bufio"
  "context"
  "encoding/json"
  "errors"
  "fmt"
  "os"
  "os/signal"
  "syscall"

  "github.com/jackc/pgx/v5"
  "github.com/jackc/pgx/v5/pgconn"
)

func check(ctx context.Context, name string) error {
  own, err := pgx.Connect(ctx, os.Getenv("SPEC_E2E_URL"))
  if err != nil { return err }
  defer func() { _ = own.Close(ctx) }()
  var got string
  if err := own.QueryRow(ctx, "SELECT current_database()").Scan(&got); err != nil { return err }
  if got != name { return fmt.Errorf("адрес ведёт в базу %s, а создана %s", got, name) }
  return nil
}

func main() {
  signal.Ignore(syscall.SIGINT)
  ctx, name, enc := context.Background(), os.Getenv("SPEC_E2E_DB"), json.NewEncoder(os.NewFile(3, "ответы"))
  id, created := pgx.Identifier{name}.Sanitize(), false
  exec := func(sql string) error {
    admin, err := pgx.Connect(ctx, os.Getenv("SPEC_E2E_ADMIN"))
    if err != nil { return err }
    defer func() { _ = admin.Close(ctx) }()
    _, err = admin.Exec(ctx, sql)
    return err
  }
  drop := func() error {
    if !created { return nil }
    err := exec("DROP DATABASE IF EXISTS " + id + " WITH (FORCE)")
    if err == nil { created = false }
    return err
  }
  in := bufio.NewScanner(os.Stdin)
  for in.Scan() {
    var m struct{ Op string }
    err := json.Unmarshal(in.Bytes(), &m)
    switch {
    case err != nil:
    case m.Op == "create":
      if err = exec("CREATE DATABASE " + id); err != nil {
        if pe := (*pgconn.PgError)(nil); errors.As(err, &pe) && pe.Code == "42501" {
          err = errors.New("нет права создать базу прогона: дайте учётной записи из SPEC_PG_URL право CREATEDB или запустите Docker без SPEC_PG_URL. Исходная база не изменена")
        }
        break
      }
      created = true
      if err = check(ctx, name); err != nil { err = errors.Join(err, drop()) }
    case m.Op == "drop":
      err = drop()
    default:
      err = errors.New("неизвестная команда")
    }
    if err != nil { _ = enc.Encode(map[string]string{"failed": err.Error()}) } else { _ = enc.Encode(map[string]bool{"ok": true}) }
  }
  // прогон убит: убрать и базу, и временный каталог больше некому
  if created { _ = drop(); _ = os.RemoveAll(os.Getenv("SPEC_E2E_DIR")) }
}
`;

export function writeSources(dir        , xs               , observe = false, own                         = {})       {
  const cwd = resolve(goPath()), overlay = join(dir, 'overlay.json');
  const stand = join(dir, 'stand_test.go'), server = join(dir, 'server.go');
  writeFileSync(stand, standFile(xs));
  writeFileSync(server, serverFile(observe));
  writeFileSync(overlay, JSON.stringify({ Replace: { [join(cwd, 'tests', STAND)]: stand, [join(cwd, 'cmd', SERVER, 'main.go')]: server, ...(observe ? observeGo(ir, MOD, cwd, dir) : {}), ...own } }));
  return { cwd, overlay };
}

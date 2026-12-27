// Помощник межсервисного прогона (e2e --services): базы сервисов, журнал изменений в них и брокер. Одна программа Go, собирается в модуле
// первого сервиса через -overlay: в каталоге проекта временных файлов нет. Команды — строками JSON в stdin; закрытый stdin — убрать всё созданное.
import { RUNTIME } from './rel.ts';

export const HELPER = 'zz_specscript_services';
// Журнал наблюдений: каждая изменённая строка с номером транзакции. Триггеры есть только в базах прогона
const WATCH = `CREATE SCHEMA IF NOT EXISTS specscript_e2e;
CREATE TABLE IF NOT EXISTS specscript_e2e.log (n bigserial PRIMARY KEY, tx text NOT NULL, tbl text NOT NULL, op text NOT NULL, row jsonb NOT NULL);
CREATE OR REPLACE FUNCTION specscript_e2e.note() RETURNS trigger LANGUAGE plpgsql AS $note$
BEGIN
  INSERT INTO specscript_e2e.log (tx, tbl, op, row) VALUES (pg_current_xact_id()::text, TG_TABLE_NAME, TG_OP, to_jsonb(CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END));
  RETURN NULL;
END $note$;
DO $watch$
DECLARE t record;
BEGIN
  FOR t IN SELECT c.oid::regclass AS name FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition AND s.nspname NOT IN ('pg_catalog', 'information_schema', 'specscript_e2e') AND c.relname <> 'schema_migrations'
      AND NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = c.oid AND g.tgname = 'specscript_e2e_note')
  LOOP
    EXECUTE format('CREATE TRIGGER specscript_e2e_note AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION specscript_e2e.note()', t.name);
  END LOOP;
END $watch$;`;

export const helperFile = () => `package main

import (
  "bufio"
  "context"
  "encoding/json"
  "errors"
  "fmt"
  "net/url"
  "os"
  "os/exec"
  "os/signal"
  "slices"
  "syscall"
  "time"

  "github.com/jackc/pgx/v5"
  "github.com/jackc/pgx/v5/pgconn"
  "github.com/jackc/pgx/v5/pgxpool"
  "github.com/twmb/franz-go/pkg/kerr"
  "github.com/twmb/franz-go/pkg/kgo"
  "github.com/twmb/franz-go/pkg/kmsg"
  "${RUNTIME}/pgrt"
)

const watch = ${'`'}${WATCH}${'`'}

type base struct {
  Key, Name, Schema, SQL, Seed string
  Migrations []pgrt.Migration
}

type request struct {
  Op, Key, Group, Brokers, Topic, Decision string
  Partition int32
  Offset int64
  DBs []base
  Topics, Groups []string
  Partitions int32
}

type row struct {
  N int64 ${'`json:"n"`'}
  Tx string ${'`json:"tx"`'}
  Table string ${'`json:"table"`'}
  Op string ${'`json:"op"`'}
  Row json.RawMessage ${'`json:"row"`'}
}

type message struct {
  Topic string ${'`json:"topic"`'}
  Partition int32 ${'`json:"partition"`'}
  Offset int64 ${'`json:"offset"`'}
  ID string ${'`json:"id"`'}
  Type string ${'`json:"type"`'}
  Source string ${'`json:"source"`'}
  Error string ${'`json:"error,omitempty"`'}
  From string ${'`json:"from,omitempty"`'}
  Repeat *string ${'`json:"repeat,omitempty"`'}
}

type helper struct {
  admin string
  pools map[string]*pgxpool.Pool
  names map[string]bool // базы, созданные этим прогоном
  cl *kgo.Client
  reader *kgo.Client
  parked map[string]*kgo.Record // отложенные сообщения целиком: их возвращают в исходную тему
  held pgx.Tx
}

func (h *helper) sql(ctx context.Context, text string) error {
  c, err := pgx.Connect(ctx, h.admin)
  if err != nil { return err }
  defer func() { _ = c.Close(ctx) }()
  _, err = c.Exec(ctx, text)
  if pe := (*pgconn.PgError)(nil); errors.As(err, &pe) && pe.Code == "42501" {
    return errors.New("нет права создать базу прогона: дайте учётной записи из SPEC_PG_URL право CREATEDB или запустите Docker без SPEC_PG_URL")
  }
  return err
}

func (h *helper) drop(ctx context.Context) error {
  var all []error
  h.free(ctx)
  for k, p := range h.pools { p.Close(); delete(h.pools, k) }
  for name := range h.names {
    if err := h.sql(ctx, "DROP DATABASE IF EXISTS "+pgx.Identifier{name}.Sanitize()+" WITH (FORCE)"); err != nil { all = append(all, fmt.Errorf("база %s: %w", name, err)); continue }
    delete(h.names, name)
  }
  return errors.Join(all...)
}

func (h *helper) open(ctx context.Context, b base) (*pgxpool.Pool, error) {
  u, err := url.Parse(h.admin)
  if err != nil { return nil, err }
  u.Path = "/" + b.Name
  cfg, err := pgxpool.ParseConfig(u.String())
  if err != nil { return nil, err }
  cfg.MaxConns = 2
  if b.Schema != "" { cfg.ConnConfig.RuntimeParams["search_path"] = b.Schema }
  return pgxpool.NewWithConfig(ctx, cfg)
}

func (h *helper) create(ctx context.Context, b base) error {
  h.names[b.Name] = true
  if err := h.sql(ctx, "CREATE DATABASE "+pgx.Identifier{b.Name}.Sanitize()); err != nil { return err }
  p, err := h.open(ctx, b)
  if err != nil { return err }
  h.pools[b.Key] = p
  if b.Schema != "" {
    if _, err := p.Exec(ctx, "CREATE SCHEMA IF NOT EXISTS "+pgx.Identifier{b.Schema}.Sanitize()); err != nil { return err }
  }
  if len(b.Migrations) > 0 {
    if err := pgrt.Migrate(ctx, p, b.Migrations); err != nil { return err }
  } else if _, err := p.Exec(ctx, b.SQL); err != nil { return fmt.Errorf("схема: %w", err) }
  // исходные записи — уже под наблюдением: по ним сверяется итог
  if _, err := p.Exec(ctx, watch); err != nil { return err }
  if b.Seed != "" {
    if _, err := p.Exec(ctx, b.Seed); err != nil { return fmt.Errorf("seed: %w", err) }
  }
  return nil
}

// topics — темы заново: сообщений прошлого сценария в них нет. Брокер удаляет тему не сразу
func (h *helper) topics(ctx context.Context, m request) error {
  if h.reader != nil { h.reader.Close(); h.reader = nil }
  h.parked = map[string]*kgo.Record{}
  for _, g := range m.Groups {
    if err := retry(ctx, func() error {
      r := kmsg.NewDeleteGroupsRequest()
      r.Groups = []string{g}
      x, err := r.RequestWith(ctx, h.cl)
      if err != nil { return err }
      for _, y := range x.Groups { if err := kerr.ErrorForCode(y.ErrorCode); err != nil && !errors.Is(err, kerr.GroupIDNotFound) { return fmt.Errorf("группа %s: %w", g, err) } }
      return nil
    }); err != nil { return err }
  }
  if err := retry(ctx, func() error {
    r := kmsg.NewDeleteTopicsRequest()
    r.TopicNames = m.Topics
    for _, t := range m.Topics { y := kmsg.NewDeleteTopicsRequestTopic(); y.Topic = kmsg.StringPtr(t); r.Topics = append(r.Topics, y) }
    x, err := r.RequestWith(ctx, h.cl)
    if err != nil { return err }
    for _, y := range x.Topics { if err := kerr.ErrorForCode(y.ErrorCode); err != nil && !errors.Is(err, kerr.UnknownTopicOrPartition) { return err } }
    return nil
  }); err != nil { return fmt.Errorf("темы: %w", err) }
  left := slices.Clone(m.Topics)
  if err := retry(ctx, func() error {
    r := kmsg.NewCreateTopicsRequest()
    for _, t := range left { y := kmsg.NewCreateTopicsRequestTopic(); y.Topic, y.NumPartitions, y.ReplicationFactor = t, m.Partitions, 1; r.Topics = append(r.Topics, y) }
    x, err := r.RequestWith(ctx, h.cl)
    if err != nil { return err }
    left = nil
    var last error
    for _, y := range x.Topics { if err := kerr.ErrorForCode(y.ErrorCode); err != nil { left, last = append(left, y.Topic), fmt.Errorf("%s: %w", y.Topic, err) } }
    return last
  }); err != nil { return fmt.Errorf("темы: %w", err) }
  reader, err := kgo.NewClient(append(h.cl.Opts(), kgo.ConsumeTopics(m.Topics...), kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()), kgo.FetchMaxWait(200*time.Millisecond), kgo.MetadataMinAge(200*time.Millisecond))...)
  h.reader = reader
  return err
}

func retry(ctx context.Context, f func() error) error {
  for end := time.Now().Add(20 * time.Second); ; {
    err := f()
    if err == nil || time.Now().After(end) { return err }
    select { case <-ctx.Done(): return err; case <-time.After(200 * time.Millisecond): }
  }
}

func (h *helper) logs(ctx context.Context) (map[string][]row, error) {
  out := map[string][]row{}
  for k, p := range h.pools {
    rows, err := p.Query(ctx, "SELECT n, tx, tbl, op, row FROM specscript_e2e.log ORDER BY n")
    if err != nil { return nil, err }
    out[k], err = pgx.AppendRows([]row{}, rows, func(r pgx.CollectableRow) (x row, err error) { err = r.Scan(&x.N, &x.Tx, &x.Table, &x.Op, &x.Row); return })
    if err != nil { return nil, err }
  }
  return out, nil
}

// messages — что появилось в темах с прошлого раза
func (h *helper) messages(ctx context.Context) []message {
  ctx, cancel := context.WithTimeout(ctx, 100*time.Millisecond)
  defer cancel()
  out := []message{}
  h.reader.PollFetches(ctx).EachRecord(func(r *kgo.Record) {
    head := map[string]string{}
    for _, x := range r.Headers { head[x.Key] = string(x.Value) }
    m := message{Topic: r.Topic, Partition: r.Partition, Offset: r.Offset, ID: head["id"], Type: head["type"], Source: head["source"], Error: head["error"]}
    // отправитель — в конверте, а без конверта — в заголовке
    var e struct{ Source any }
    if _ = json.Unmarshal(r.Value, &e); m.Source == "" { m.Source, _ = e.Source.(string) }
    if v, ok := head["specscript-repeat"]; ok { m.Repeat = &v }
    if head["error"] != "" { h.parked[fmt.Sprint(r.Topic, "/", r.Partition, "/", r.Offset)] = r }
    if head["source-topic"] != "" { m.From = head["source-topic"] + "/" + head["source-partition"] + "/" + head["source-offset"] }
    out = append(out, m)
  })
  return out
}

type place struct {
  Topic string ${'`json:"topic"`'}
  Partition int32 ${'`json:"partition"`'}
  Committed int64 ${'`json:"committed"`'}
  End int64 ${'`json:"end"`'}
}

func (h *helper) offsets(ctx context.Context, group string, topics []string) ([]place, error) {
  l := kmsg.NewListOffsetsRequest()
  meta := kmsg.NewMetadataRequest()
  for _, t := range topics { y := kmsg.NewMetadataRequestTopic(); y.Topic = kmsg.StringPtr(t); meta.Topics = append(meta.Topics, y) }
  md, err := meta.RequestWith(ctx, h.cl)
  if err != nil { return nil, err }
  f := kmsg.NewOffsetFetchRequest()
  f.Group = group
  g := kmsg.NewOffsetFetchRequestGroup()
  g.Group = group
  for _, t := range md.Topics {
    if err := kerr.ErrorForCode(t.ErrorCode); err != nil { return nil, err }
    a, b, c := kmsg.NewListOffsetsRequestTopic(), kmsg.NewOffsetFetchRequestTopic(), kmsg.NewOffsetFetchRequestGroupTopic()
    a.Topic, b.Topic, c.Topic = *t.Topic, *t.Topic, *t.Topic
    for _, p := range t.Partitions {
      x := kmsg.NewListOffsetsRequestTopicPartition()
      x.Partition, x.Timestamp = p.Partition, -1
      a.Partitions, b.Partitions, c.Partitions = append(a.Partitions, x), append(b.Partitions, p.Partition), append(c.Partitions, p.Partition)
    }
    l.Topics, f.Topics, g.Topics = append(l.Topics, a), append(f.Topics, b), append(g.Topics, c)
  }
  f.Groups = append(f.Groups, g)
  ends := map[string]int64{}
  for _, s := range h.cl.RequestSharded(ctx, &l) {
    if s.Err != nil { return nil, s.Err }
    for _, t := range s.Resp.(*kmsg.ListOffsetsResponse).Topics { for _, p := range t.Partitions {
      if err := kerr.ErrorForCode(p.ErrorCode); err != nil { return nil, err }
      ends[fmt.Sprint(t.Topic, "/", p.Partition)] = p.Offset
    } }
  }
  x, err := f.RequestWith(ctx, h.cl)
  if err != nil { return nil, err }
  out := []place{}
  add := func(t string, p int32, at int64) { out = append(out, place{t, p, max(at, 0), ends[fmt.Sprint(t, "/", p)]}) }
  if len(x.Groups) > 0 { for _, t := range x.Groups[0].Topics { for _, p := range t.Partitions { add(t.Topic, p.Partition, p.Offset) } }
  } else { for _, t := range x.Topics { for _, p := range t.Partitions { add(t.Topic, p.Partition, p.Offset) } } }
  return out, nil
}

// rewind — место группы в начало: брокер подаст всё ещё раз. Группа должна быть пуста
func (h *helper) rewind(ctx context.Context, group string, topics []string) error {
  return retry(ctx, func() error {
    now, err := h.offsets(ctx, group, topics)
    if err != nil { return err }
    r := kmsg.NewOffsetCommitRequest()
    r.Group, r.Generation = group, -1
    for _, t := range topics {
      y := kmsg.NewOffsetCommitRequestTopic()
      y.Topic = t
      for _, p := range now { if p.Topic == t { z := kmsg.NewOffsetCommitRequestTopicPartition(); z.Partition = p.Partition; y.Partitions = append(y.Partitions, z) } }
      r.Topics = append(r.Topics, y)
    }
    x, err := r.RequestWith(ctx, h.cl)
    if err != nil { return err }
    for _, t := range x.Topics { for _, p := range t.Partitions { if err := kerr.ErrorForCode(p.ErrorCode); err != nil { return err } } }
    return nil
  })
}

// resend — отложенное сообщение снова в исходную тему: ключ, значение и заголовки те же, добавлено решение
func (h *helper) resend(ctx context.Context, m request) (map[string]any, error) {
  r := h.parked[fmt.Sprint(m.Topic, "/", m.Partition, "/", m.Offset)]
  if r == nil { return nil, errors.New("отложенного сообщения нет") }
  to := ""
  for _, x := range r.Headers { if x.Key == "source-topic" { to = string(x.Value) } }
  if to == "" { return nil, errors.New("у отложенного сообщения нет source-topic") }
  got, err := h.cl.ProduceSync(ctx, &kgo.Record{Topic: to, Key: r.Key, Value: r.Value, Headers: append(slices.Clone(r.Headers), kgo.RecordHeader{Key: "specscript-repeat", Value: []byte(m.Decision)})}).First()
  if err != nil { return nil, err }
  return map[string]any{"topic": got.Topic, "partition": got.Partition, "offset": got.Offset}, nil
}

// Остановка между записью команды и закреплением места. COMMIT команды из сообщения ждёт в отложенном триггере, пока прогон держит
// блокировку: за это время процесс сервиса замораживается, потом база завершает транзакцию сама, а сервис уже ничего не отправит.
const holdKey = 7305441
const hold = ${'`'}CREATE OR REPLACE FUNCTION specscript_e2e.hold() RETURNS trigger LANGUAGE plpgsql AS $hold$
BEGIN PERFORM pg_advisory_xact_lock_shared(7305441); RETURN NULL; END $hold$;
CREATE CONSTRAINT TRIGGER specscript_e2e_hold AFTER INSERT ON journal DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.outcome = 'ok' AND NEW.request_key LIKE 'kafka%') EXECUTE FUNCTION specscript_e2e.hold();${'`'}

func (h *helper) hold(ctx context.Context, key string) error {
  if _, err := h.pools[key].Exec(ctx, hold); err != nil { return err }
  tx, err := h.pools[key].Begin(context.WithoutCancel(ctx))
  if err != nil { return err }
  h.held = tx
  _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", holdKey)
  return err
}

func (h *helper) free(ctx context.Context) {
  if h.held != nil { _ = h.held.Rollback(ctx); h.held = nil }
}

// waiting — сколько транзакций этой базы ждут в своём COMMIT
func (h *helper) waiting(ctx context.Context, key string) (n int, err error) {
  err = h.pools[key].QueryRow(ctx, "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND objid = $1 AND database = (SELECT oid FROM pg_database WHERE datname = current_database())", holdKey).Scan(&n)
  return
}

// release — пустить ждущие транзакции и дождаться их конца
func (h *helper) release(ctx context.Context, key string) error {
  h.free(ctx)
  if err := retry(ctx, func() error {
    var n int
    if err := h.pools[key].QueryRow(ctx, "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND backend_type = 'client backend' AND state = 'active' AND pid <> pg_backend_pid()").Scan(&n); err != nil { return err }
    if n > 0 { return errors.New("транзакция сервиса не завершилась") }
    return nil
  }); err != nil { return err }
  return nil
}

// forget — убитый процесс выведен из группы: иначе брокер ждал бы его до 45 секунд
func (h *helper) forget(ctx context.Context, group string) error {
  d := kmsg.NewDescribeGroupsRequest()
  d.Groups = []string{group}
  for _, s := range h.cl.RequestSharded(ctx, &d) {
    if s.Err != nil { return s.Err }
    for _, g := range s.Resp.(*kmsg.DescribeGroupsResponse).Groups { for _, m := range g.Members {
      r := kmsg.NewLeaveGroupRequest()
      r.Group, r.MemberID = group, m.MemberID
      x := kmsg.NewLeaveGroupRequestMember()
      x.MemberID = m.MemberID
      r.Members = append(r.Members, x)
      y, err := r.RequestWith(ctx, h.cl)
      if err != nil { return err }
      if err := kerr.ErrorForCode(y.ErrorCode); err != nil { return err }
    } }
  }
  return nil
}

func (h *helper) do(ctx context.Context, m request) (map[string]any, error) {
  ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
  defer cancel()
  switch m.Op {
  case "broker":
    cl, err := kgo.NewClient(kgo.SeedBrokers(m.Brokers))
    h.cl = cl
    return nil, err
  case "reset":
    if err := h.drop(ctx); err != nil { return nil, err }
    for _, b := range m.DBs { if err := h.create(ctx, b); err != nil { return nil, fmt.Errorf("%s: %w", b.Key, err) } }
    return nil, h.topics(ctx, m)
  case "migrate":
    b := m.DBs[0]
    if err := pgrt.Migrate(ctx, h.pools[b.Key], b.Migrations); err != nil { return nil, err }
    _, err := h.pools[b.Key].Exec(ctx, watch)
    return nil, err
  case "observe":
    // сначала темы, потом базы: сообщение, которое видно, уже записано в outbox
    got := h.messages(ctx)
    logs, err := h.logs(ctx)
    return map[string]any{"messages": got, "logs": logs}, err
  case "offsets":
    x, err := h.offsets(ctx, m.Group, m.Topics)
    return map[string]any{"offsets": x}, err
  case "resend":
    return h.resend(ctx, m)
  case "hold":
    return nil, h.hold(ctx, m.Key)
  case "waiting":
    n, err := h.waiting(ctx, m.Key)
    return map[string]any{"waiting": n}, err
  case "release":
    return nil, h.release(ctx, m.Key)
  case "unhold":
    h.free(ctx)
    _, err := h.pools[m.Key].Exec(ctx, "DROP TRIGGER IF EXISTS specscript_e2e_hold ON journal")
    return nil, err
  case "forget":
    return nil, h.forget(ctx, m.Group)
  case "rewind":
    return nil, h.rewind(ctx, m.Group, m.Topics)
  }
  return nil, fmt.Errorf("неизвестная команда %s", m.Op)
}

func main() {
  signal.Ignore(syscall.SIGINT)
  ctx, enc := context.Background(), json.NewEncoder(os.NewFile(3, "ответы"))
  h := &helper{admin: os.Getenv("SPEC_E2E_ADMIN"), pools: map[string]*pgxpool.Pool{}, names: map[string]bool{}, parked: map[string]*kgo.Record{}}
  clean := func() error {
    if h.reader != nil { h.reader.Close() }
    if h.cl != nil { h.cl.Close() }
    err := h.drop(ctx)
    // брокер создан для этого прогона
    if name := os.Getenv("SPEC_E2E_BROKER"); name != "" {
      if out, e := exec.Command("docker", "rm", "-f", name).CombinedOutput(); e != nil { err = errors.Join(err, fmt.Errorf("контейнер %s: %s", name, out)) }
    }
    return err
  }
  in := bufio.NewScanner(os.Stdin)
  in.Buffer(nil, 64<<20)
  for in.Scan() {
    var m request
    err := json.Unmarshal(in.Bytes(), &m)
    out := map[string]any{}
    if err == nil && m.Op == "stop" {
      if err = clean(); err != nil { _ = enc.Encode(map[string]any{"failed": err.Error()}) } else { _ = enc.Encode(map[string]any{"ok": true}) }
      return
    }
    if err == nil { out, err = h.do(ctx, m) }
    if err != nil { _ = enc.Encode(map[string]any{"failed": err.Error()}); continue }
    if out == nil { out = map[string]any{"ok": true} }
    _ = enc.Encode(out)
  }
  // прогон убит: убрать за ним, больше некому
  _ = clean()
  _ = os.RemoveAll(os.Getenv("SPEC_E2E_DIR"))
}
`;

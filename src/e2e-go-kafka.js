// Приём сообщений тестовым сервером (events.consume): тот же код, что у сервиса, но темы и группа — свои у каждого запуска
export const INTAKE = String.raw`
type e2eIntake struct {
  topic, errors string
  done chan error
}

type e2eIntakes struct {
  ctx context.Context
  cl *kgo.Client
  list []kafkart.Consumer
  mark func(context.Context) context.Context
  run map[string]*e2eIntake
}

func (x *e2eIntakes) find(name string) (kafkart.Consumer, bool) {
  for _, c := range x.list { if c.Name == name { return c, true } }
  return kafkart.Consumer{}, false
}

// open — первое сообщение записи: темы созданы, приём начат
func (x *e2eIntakes) open(c kafkart.Consumer) (*e2eIntake, error) {
  if in := x.run[c.Name]; in != nil { return in, nil }
  topic := e2eRunTopics() + c.Name + "." + specrt.UUIDv7()
  in := &e2eIntake{topic: topic, errors: topic + ".errors", done: make(chan error, 16)}
  req := kmsg.NewPtrCreateTopicsRequest()
  req.TimeoutMillis = 10000
  for _, name := range []string{in.topic, in.errors} { t := kmsg.NewCreateTopicsRequestTopic(); t.Topic, t.NumPartitions, t.ReplicationFactor = name, 1, 1; req.Topics = append(req.Topics, t) }
  resp, err := req.RequestWith(x.ctx, x.cl)
  if err != nil { return nil, err }
  for _, t := range resp.Topics { if err := kerr.ErrorForCode(t.ErrorCode); err != nil { return nil, fmt.Errorf("%s: %w", t.Topic, err) } }
  handle := c.Handle
  c.Topic, c.Group, c.Errors = in.topic, in.topic, in.errors
  c.Handle = func(ctx context.Context, fields []byte) error { return handle(x.mark(ctx), fields) }
  c.Done = func(_ *kgo.Record, err error) { in.done <- err }
  go func() { if err := c.Run(x.ctx, x.cl, slog.Default()); err != nil { fmt.Fprintln(os.Stderr, "приём остановлен:", err) } }()
  x.run[c.Name] = in
  return in, nil
}

// take — сообщение в тему и итог его обработки
func (x *e2eIntakes) take(name, key, id, typ, value string) map[string]any {
  c, ok := x.find(name)
  if !ok { return map[string]any{"error": "нет записи events.consume " + name} }
  out := map[string]any{"topic": c.Topic, "group": c.Group, "errors": c.Errors, "error": ""}
  in, err := x.open(c)
  if err == nil {
    err = x.cl.ProduceSync(x.ctx, &kgo.Record{Topic: in.topic, Key: []byte(key), Value: []byte(value), Headers: []kgo.RecordHeader{{Key: "id", Value: []byte(id)}, {Key: "type", Value: []byte(typ)}}}).FirstErr()
  }
  if err != nil { out["error"] = "сообщение не отправлено: " + err.Error(); return out }
  select {
  case err := <-in.done:
    if err != nil { _, out["error"] = specrt.Status(err) }
  case <-time.After(30 * time.Second):
    out["error"] = "сообщение не обработано за 30 с"
  }
  return out
}

// темы прогона начинаются одинаково: по этому их находят и после сервера, который убили
func e2eRunTopics() string { return "e2e." + os.Getenv("SPEC_E2E_RUN") + "." }

// drop — все темы прогона, а не только свои: прежний сервер прогон мог убить (проверка сбоя). Оставленные темы однажды
// упрутся в предел брокера
func (x *e2eIntakes) drop() {
  ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
  defer cancel()
  all, err := kmsg.NewPtrMetadataRequest().RequestWith(ctx, x.cl)
  if err != nil { return }
  req := kmsg.NewDeleteTopicsRequest()
  for _, t := range all.Topics { if t.Topic != nil && strings.HasPrefix(*t.Topic, e2eRunTopics()) { req.TopicNames = append(req.TopicNames, *t.Topic) } }
  if len(req.TopicNames) == 0 { return }
  _, _ = req.RequestWith(ctx, x.cl)
}
`;

// Наблюдение тем Kafka стендом сетевого прогона (e2e --events): часть тестового файла Go, см. e2e-go.ts
export const BROKER = String.raw`
// ---------- брокер: что дошло до тем проекта с начала прогона ----------
type e2eMessage struct {
  Topic string ${"`"}json:"topic"${"`"}
  Key string ${"`"}json:"key"${"`"}
  Type string ${"`"}json:"type"${"`"}
  ID string ${"`"}json:"id"${"`"}
  Value json.RawMessage ${"`"}json:"value"${"`"}
  Headers map[string]string ${"`"}json:"headers"${"`"}
  time time.Time
}

type e2eBroker struct {
  cl *kgo.Client
  next map[string]map[int32]int64
  got []e2eMessage
}

// ends — концы разделов тем; тему, которой ещё нет, создаёт
func e2eEnds(ctx context.Context, cl *kgo.Client) (map[string]map[int32]int64, error) {
  meta := func() (*kmsg.MetadataResponse, []string, error) {
    req := kmsg.NewPtrMetadataRequest()
    for _, name := range e2eTopics { t := kmsg.NewMetadataRequestTopic(); t.Topic = kmsg.StringPtr(name); req.Topics = append(req.Topics, t) }
    resp, err := req.RequestWith(ctx, cl)
    if err != nil { return nil, nil, err }
    var missing []string
    for _, t := range resp.Topics { if t.ErrorCode != 0 || len(t.Partitions) == 0 { missing = append(missing, *t.Topic) } }
    return resp, missing, nil
  }
  resp, missing, err := meta()
  if err != nil { return nil, err }
  if len(missing) > 0 {
    req := kmsg.NewPtrCreateTopicsRequest()
    req.TimeoutMillis = 10000
    for _, name := range missing { t := kmsg.NewCreateTopicsRequestTopic(); t.Topic, t.NumPartitions, t.ReplicationFactor = name, 1, 1; req.Topics = append(req.Topics, t) }
    if _, err := req.RequestWith(ctx, cl); err != nil { return nil, err }
    for len(missing) > 0 {
      if resp, missing, err = meta(); err != nil { return nil, err }
      if len(missing) > 0 { select { case <-ctx.Done(): return nil, fmt.Errorf("темы не созданы: %v", missing); case <-time.After(100 * time.Millisecond): } }
    }
  }
  req := kmsg.NewPtrListOffsetsRequest()
  req.ReplicaID = -1
  for _, t := range resp.Topics {
    rt := kmsg.NewListOffsetsRequestTopic(); rt.Topic = *t.Topic
    for _, p := range t.Partitions { rp := kmsg.NewListOffsetsRequestTopicPartition(); rp.Partition, rp.Timestamp = p.Partition, -1; rt.Partitions = append(rt.Partitions, rp) }
    req.Topics = append(req.Topics, rt)
  }
  lr, err := req.RequestWith(ctx, cl)
  if err != nil { return nil, err }
  out := map[string]map[int32]int64{}
  for _, t := range lr.Topics {
    out[t.Topic] = map[int32]int64{}
    for _, p := range t.Partitions {
      if err := kerr.ErrorForCode(p.ErrorCode); err != nil { return nil, fmt.Errorf("%s: %w", t.Topic, err) }
      out[t.Topic][p.Partition] = p.Offset
    }
  }
  return out, nil
}

// e2eWatch — начало наблюдения: сообщения, записанные раньше, прогон не увидит
func e2eWatch(brokers string) (*e2eBroker, error) {
  ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
  defer cancel()
  seeds := kgo.SeedBrokers(strings.Split(brokers, ",")...)
  admin, err := kgo.NewClient(seeds)
  if err != nil { return nil, err }
  defer admin.Close()
  ends, err := e2eEnds(ctx, admin)
  if err != nil { return nil, err }
  from := map[string]map[int32]kgo.Offset{}
  for t, ps := range ends { from[t] = map[int32]kgo.Offset{}; for p, n := range ps { from[t][p] = kgo.NewOffset().At(n) } }
  cl, err := kgo.NewClient(seeds, kgo.ConsumePartitions(from))
  if err != nil { return nil, err }
  return &e2eBroker{cl: cl, next: ends}, nil
}

func (b *e2eBroker) poll(ctx context.Context) {
  fs := b.cl.PollFetches(ctx)
  fs.EachRecord(func(r *kgo.Record) {
    m := e2eMessage{Topic: r.Topic, Key: string(r.Key), Value: json.RawMessage("null"), Headers: map[string]string{}, time: r.Timestamp}
    if json.Valid(r.Value) { m.Value = r.Value }
    for _, h := range r.Headers { switch h.Key { case "type": m.Type = string(h.Value); case "id": m.ID = string(h.Value); default: m.Headers[h.Key] = string(h.Value) } }
    b.got = append(b.got, m)
    b.next[r.Topic][r.Partition] = r.Offset + 1
  })
}

// find — сообщения о событиях outbox: номера у каждого прогона свои (eventBase), время — у каждого сценария.
// Ждёт, пока найдутся все (или срок), затем дочитывает темы до конца — чтобы увидеть и повторы.
func (b *e2eBroker) find(events []e2eEvent, wait time.Duration) ([]e2eMessage, error) {
  mine := func() (out []e2eMessage, all bool) {
    seen := map[string]bool{}
    for _, m := range b.got {
      // номер — из заголовка: в значении его может не быть (format: data); время сообщения — с точностью до миллисекунды
      for _, x := range events { if m.ID == x.ID && m.time.Equal(x.Time.Truncate(time.Millisecond)) { out = append(out, m); seen[x.ID] = true; break } }
    }
    return out, len(seen) == len(events)
  }
  ctx, cancel := context.WithTimeout(context.Background(), wait)
  defer cancel()
  for ctx.Err() == nil { if _, all := mine(); all { break }; b.poll(ctx) }
  ectx, stop := context.WithTimeout(context.Background(), 20*time.Second)
  defer stop()
  ends, err := e2eEnds(ectx, b.cl)
  if err != nil { return nil, err }
  behind := func() bool { for t, ps := range ends { for p, n := range ps { if b.next[t][p] < n { return true } } }; return false }
  for behind() { if ectx.Err() != nil { return nil, errors.New("темы не дочитаны до конца") }; b.poll(ectx) }
  out, _ := mine()
  if out == nil { out = []e2eMessage{} }
  return out, nil
}
`;

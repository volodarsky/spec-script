// go/domain/zz_memstore.go — хранилище в памяти с транзакциями (тесты и прототип).

import { ir, RT, NOTIFY, JOURNAL, NUMBERS, plural, files, aggs, backFields, cg, q } from './go-ctx.ts';
import { pascal } from './cel-go.ts';

export function emitMemstore(): void {
  let s = `package domain\n\n`;
  s += `type memData struct {\n` +
    `${aggs.map(([n]) => `\t${plural(n)} map[string]*${n}`).join('\n')}\n` +
    `\tEvents_ []${RT}.Event\n` +
    `${NOTIFY ? `\tNotes_  []${RT}.Notification\n\tNoteSeq_ int64\n` : ''}${JOURNAL ? `\tJournal_ []${RT}.JournalEntry\n` : ''}${NUMBERS.length ? '\tNumbers_ map[string]int64\n' : ''}}\n\n`;
  s += `// MemStore — UnitOfWork в памяти: транзакция работает с копией и применяется только без ошибок.\ntype MemStore struct{ d memData }\n\n`;
  // системные справочники (@dictionary на enum): значения есть сразу — как строки, которые создаёт схема базы
  const seeds = aggs.filter(([, a]) => a.dictionary?.enum).flatMap(([n, a]) => a.dictionary.values.map((v: any) =>
    `\tm.d.${plural(n)}[${JSON.stringify(v.id)}] = &${n}{ID: ${JSON.stringify(v.id)}, Status: ${n}StatusActive, Title: ${JSON.stringify(v.title)}, SortOrder: ${v.sortOrder}${[...(a.dictionary.system ?? []), ...(a.dictionary.editable ?? [])].map((f: string) => `, ${pascal(f)}: ${JSON.stringify(v[f])}`).join('')}}\n`));
  s += seeds.length ? `func NewMemStore() *MemStore {\n\tm := &MemStore{d: memData{${aggs.map(([n]) => `${plural(n)}: map[string]*${n}{}`).join(', ')}}}\n${seeds.join('')}\treturn m\n}\n\n`
    : `func NewMemStore() *MemStore {\n\treturn &MemStore{d: memData{${aggs.map(([n]) => `${plural(n)}: map[string]*${n}{}`).join(', ')}}}\n}\n\n`;
  s += `func (m *MemStore) Do(_ context.Context, fn func(Store) error) error {\n` +
    `\ttx := *${RT}.Clone(&m.d)\n` +
    `\tif err := fn(&memTx{d: &tx, seen: map[string]any{}}); err != nil {\n` +
    `\t\treturn err\n` +
    `\t}\n` +
    `\tm.d = tx\n` +
    `\treturn nil\n` +
    `}\n\n`;
  // seen — агрегаты, взятые в транзакции для изменения (Get): одна запись — один объект, даже по двум связям (как в симуляторе)
  s += `type memTx struct {\n\td    *memData\n\tseen map[string]any\n}\n\n`;
  s += `func (t *memTx) Outbox() Outbox { return memOutbox{t.d} }\n\n`;
  s += `type memOutbox struct{ d *memData }\n\n`;
  s += `func (o memOutbox) Add(_ context.Context, events []${RT}.Event) error {\n\to.d.Events_ = append(o.d.Events_, events...)\n\treturn nil\n}\n\n`;
  s += `// Events — события из outbox (только зафиксированные транзакции).\nfunc (m *MemStore) Events() []${RT}.Event { return m.d.Events_ }\n\n`;
  if (NOTIFY) s += `func (t *memTx) Notifications() Notifications { return memNotes{t.d} }\n\ntype memNotes struct{ d *memData }\n\n` +
    `func (n memNotes) Add(_ context.Context, notes []${RT}.Notification) error {\n` +
      `\tfor _, x := range notes {\n` +
      `\t\tn.d.NoteSeq_++\n` +
      `\t\tx.ID, x.Seq, x.At = int64(len(n.d.Notes_)+1), n.d.NoteSeq_, time.Now().UTC()\n` +
      `\t\tn.d.Notes_ = append(n.d.Notes_, x)\n` +
      `\t}\n` +
      `\treturn nil\n` +
      `}\n\n` +
    `func (n memNotes) Withdraw(_ context.Context, keys []string) error {\n` +
      `\tfor i := range n.d.Notes_ {\n` +
      `\t\tif x := &n.d.Notes_[i]; x.Key != "" && !x.Withdrawn && slices.Contains(keys, x.Key) {\n` +
      `\t\t\tn.d.NoteSeq_++\n` +
      `\t\t\tx.Withdrawn, x.Seq = true, n.d.NoteSeq_\n` +
      `\t\t}\n` +
      `\t}\n` +
      `\treturn nil\n` +
      `}\n\n` +
    `func (n memNotes) After(_ context.Context, to string, after int64, limit int) ([]${RT}.Notification, error) {\n` +
      `\tvar out []${RT}.Notification\n` +
      `\tfor _, x := range n.d.Notes_ {\n` +
      `\t\tif x.To == to && x.Seq > after {\n` +
      `\t\t\tout = append(out, x)\n` +
      `\t\t}\n` +
      `\t}\n` +
    `\tslices.SortFunc(out, func(a, b ${RT}.Notification) int { return cmp.Compare(a.Seq, b.Seq) })\n\tif len(out) > limit {\n\t\tout = out[:limit]\n\t}\n\treturn out, nil\n}\n\n` +
    `func (n memNotes) Before(_ context.Context, to string, before int64, limit int) ([]${RT}.Notification, error) {\n` +
      `\tvar out []${RT}.Notification\n` +
      `\tfor _, x := range n.d.Notes_ {\n` +
      `\t\tif x.To == to && (before <= 0 || x.Seq < before) {\n` +
      `\t\t\tout = append(out, x)\n` +
      `\t\t}\n` +
      `\t}\n` +
    `\tslices.SortFunc(out, func(a, b ${RT}.Notification) int { return cmp.Compare(b.Seq, a.Seq) })\n\tif len(out) > limit {\n\t\tout = out[:limit]\n\t}\n\treturn out, nil\n}\n\n` +
    `// Notifications — все уведомления в порядке записи (только зафиксированные транзакции).\nfunc (m *MemStore) Notifications() []${RT}.Notification { return m.d.Notes_ }\n\n`;
  if (NUMBERS.length) s += `func (t *memTx) Numbers() Numbers { return memNumbers{t.d} }\n\ntype memNumbers struct{ d *memData }\n\n` +
    `func (n memNumbers) Next(_ context.Context, key, template string) (string, error) {\n` +
      `\tif n.d.Numbers_ == nil {\n` +
      `\t\tn.d.Numbers_ = map[string]int64{}\n` +
      `\t}\n` +
      `\tn.d.Numbers_[key]++\n` +
      `\treturn ${RT}.FormatNumber(template, n.d.Numbers_[key], time.Now()), nil\n` +
      `}\n\n`;
  if (NUMBERS.length) s += `// SeedNumber: последний выданный номер поля (для тестов: номера из given уже заняты).\n` +
    `func (m *MemStore) SeedNumber(key string, n int64) {\n` +
    `\tif m.d.Numbers_ == nil {\n` +
    `\t\tm.d.Numbers_ = map[string]int64{}\n` +
    `\t}\n` +
    `\tm.d.Numbers_[key] = n\n` +
    `}\n\n`;
  if (JOURNAL) s += `func (t *memTx) Journal() Journal { return memJournal{t.d} }\n\ntype memJournal struct{ d *memData }\n\n` +
    `func (j memJournal) Add(ctx context.Context, e ${RT}.JournalEntry) error {\n` +
      `\te.ID, e.At = int64(len(j.d.Journal_)+1), time.Now().UTC()\n` +
      `\tif e.RequestKey == "" {\n\t\te.RequestKey = ${RT}.RequestKey(ctx) // ключ запроса (WithRequestKey)\n\t}\n` +
      `\tj.d.Journal_ = append(j.d.Journal_, e)\n` +
      `\treturn nil\n` +
      `}\n\n` +
    `func (j memJournal) Done(_ context.Context, key string) (*${RT}.JournalEntry, error) {\n` +
      `\tif key == "" {\n\t\treturn nil, nil\n\t}\n` +
      `\tfor i := range j.d.Journal_ {\n\t\tif e := j.d.Journal_[i]; e.RequestKey == key && e.Outcome == ${RT}.JournalOK {\n\t\t\treturn &e, nil\n\t\t}\n\t}\n` +
      `\treturn nil, nil\n}\n\n` +
    `func (j memJournal) Of(_ context.Context, refs []${RT}.Ref, after int64, limit int) ([]${RT}.JournalEntry, error) {\n` +
      `\tvar out []${RT}.JournalEntry\n` +
      `\tfor _, e := range j.d.Journal_ {\n` +
      `\t\tif e.ID > after && (limit <= 0 || len(out) < limit) && ${RT}.JournalAbout(e, refs) {\n` +
      `\t\t\tout = append(out, e)\n` +
      `\t\t}\n` +
      `\t}\n` +
      `\treturn out, nil\n` +
      `}\n\n` +
    `func (j memJournal) Before(_ context.Context, before int64, limit int) ([]${RT}.JournalEntry, error) {\n` +
      `\tvar out []${RT}.JournalEntry\n` +
      `\tfor i := len(j.d.Journal_) - 1; i >= 0; i-- {\n` +
      `\t\tif e := j.d.Journal_[i]; (before <= 0 || e.ID < before) && (limit <= 0 || len(out) < limit) {\n` +
      `\t\t\tout = append(out, e)\n` +
      `\t\t}\n` +
      `\t}\n` +
      `\treturn out, nil\n` +
      `}\n\n` +
    `func (j memJournal) After(_ context.Context, after int64, limit int) ([]${RT}.JournalEntry, error) {\n` +
      `\tvar out []${RT}.JournalEntry\n` +
      `\tfor _, e := range j.d.Journal_ {\n` +
      `\t\tif e.ID > after && (limit <= 0 || len(out) < limit) {\n` +
      `\t\t\tout = append(out, e)\n` +
      `\t\t}\n` +
      `\t}\n` +
      `\treturn out, nil\n` +
      `}\n\n` +
    `// Journal — журнал действий в порядке записи (только зафиксированные транзакции).\nfunc (m *MemStore) Journal() []${RT}.JournalEntry { return m.d.Journal_ }\n\n`;
  for (const [n] of aggs) {
    s += `func (t *memTx) ${plural(n)}() ${n}Repo { return mem${n}Repo{t.d.${plural(n)}, t.seen} }\n\n`;
    s += `type mem${n}Repo struct {\n\tm    map[string]*${n}\n\tseen map[string]any\n}\n\n`;
    s += `func (r mem${n}Repo) Peek(_ context.Context, id string) (*${n}, error) {\n\tx, ok := r.m[id]\n\tif !ok {\n\t\treturn nil, ${RT}.ErrNotFound\n\t}\n\treturn ${RT}.Clone(x), nil\n}\n\n`;
    s += `func (r mem${n}Repo) PeekMany(ctx context.Context, ids []string) ([]*${n}, error) {\n\tout := []*${n}{}\n\tfor _, id := range ids {\n` +
      `\t\tif x, err := r.Peek(ctx, id); err == nil {\n\t\t\tout = append(out, x)\n\t\t}\n\t}\n\treturn out, nil\n}\n\n`;
    s += `// Get — для изменения: в транзакции одна запись — один объект (вторая связь на ту же запись видит изменения первой).\n` +
      `func (r mem${n}Repo) Get(ctx context.Context, id string) (*${n}, error) {\n\tif x, ok := r.seen[${q(n + ':')}+id].(*${n}); ok {\n\t\treturn x, nil\n\t}\n` +
      `\tx, err := r.Peek(ctx, id)\n\tif err == nil {\n\t\tr.seen[${q(n + ':')}+id] = x\n\t}\n\treturn x, err\n}\n\n`;
    const uq = ir.aggregates[n].unique ?? [], ub = ir.aggregates[n].uniqueBy ?? [];
    const uqCheck = uq.length || ub.length ? `\tif err := r.unique(x); err != nil {\n\t\treturn err\n\t}\n` : '';
    s += `// Save записывает, только если версия не менялась с чтения, и увеличивает её.\n` +
      `func (r mem${n}Repo) Save(_ context.Context, x *${n}) error {\n` +
      `\tcur, ok := r.m[x.ID]\n` +
      `\tif !ok {\n` +
      `\t\treturn ${RT}.ErrNotFound\n` +
      `\t}\n` +
      `\tif cur.Version != x.Version {\n` +
      `\t\treturn ${RT}.ErrConflict\n` +
      `\t}\n` +
      `${uqCheck}\tx.Version++\n` +
      `\tr.m[x.ID] = ${RT}.Clone(x)\n` +
      `\treturn nil\n` +
      `}\n\n`;
    s += `func (r mem${n}Repo) Create(_ context.Context, x *${n}) error {\n` +
      `\tif _, ok := r.m[x.ID]; ok {\n` +
      `\t\treturn ${RT}.ErrAlreadyExists\n` +
      `\t}\n` +
      `${uqCheck}\tr.m[x.ID] = ${RT}.Clone(x)\n` +
      `\treturn nil\n` +
      `}\n\n`;
    if (uq.length || ub.length) {
      // @unique, @uniqueBy — как уникальный индекс в Postgres: среди остальных агрегатов вида значение не повторяется
      s += `func (r mem${n}Repo) unique(x *${n}) error {\n\tfor id, o := range r.m {\n\t\tif id == x.ID {\n\t\t\tcontinue\n\t\t}\n`;
      for (const u of uq) {
        const F = pascal(u.field), opt = ir.aggregates[n].fields[u.field].optional;
        s += `\t\tif ${opt ? `x.${F} != nil && o.${F} != nil && *x.${F} == *o.${F}` : `x.${F} == o.${F}`} {\n\t\t\treturn Err${u.error}\n\t\t}\n`;
      }
      // @uniqueBy: совпали все поля (пустое значение ни с чем не совпадает, как NULL в индексе) и оба подходят под условие
      for (const u of ub) {
        const eq = u.fields.map((f: string) => { const F = pascal(f); return ir.aggregates[n].fields[f].optional ? `x.${F} != nil && o.${F} != nil && *x.${F} == *o.${F}` : `x.${F} == o.${F}`; });
        const when = (v: string) => (u.when ? [`(${cg.translate(u.when, { self: { go: v, type: { k: 'model', name: n } } }).code})`] : []);
        // условие вида has(self.поле) у поля из ключа уже проверено сравнением — второй раз не пишется (go vet: redundant and)
        const atoms = new Set(eq.flatMap((e: string) => e.split(' && ')));
        const conds = [...eq, ...[...when('x'), ...when('o')].filter(w => !atoms.has(w.slice(1, -1)))];
        s += `\t\tif ${conds.join(' && ')} { // ${u.fields.join(', ')}${u.when ? `, если ${u.when}` : ''}\n\t\t\treturn Err${u.error}\n\t\t}\n`;
      }
      s += `\t}\n\treturn nil\n}\n\n`;
    }
    for (const vn of Object.keys(ir.aggregates[n].views ?? {}))
      s += `// ${vn}: в памяти — все (фильтр, порядок и страница — в Service).\nfunc (r mem${n}Repo) ${vn}(_ context.Context, _ ${vn}Query) ([]*${n}, bool, error) {\n\treturn r.all(), false, nil\n}\n\n` +
        (ir.aggregates[n].views[vn].summary ? `func (r mem${n}Repo) ${vn}Summary(_ context.Context, _ ${vn}Query) ([]${ir.aggregates[n].views[vn].summary.model}, bool, error) {\n\treturn nil, false, nil // считает Service\n}\n\n` : '') +
        (ir.aggregates[n].views[vn].count ? `func (r mem${n}Repo) ${vn}Count(_ context.Context, _ ${vn}Query) (int, bool, error) {\n\treturn 0, false, nil // считает Service\n}\n\n` : '');
    for (const f of backFields(n)) {
      const list = ir.aggregates[n].fields[f].type === 'list', opt = ir.aggregates[n].fields[f].optional;   // необязательная ссылка: nil — ничья
      s += `func (r mem${n}Repo) By${pascal(f)}Many(ctx context.Context, ids []string) ([]${n}, error) {\n\tout := []${n}{}\n\tfor _, id := range ids {\n` +
        `\t\txs, _ := r.By${pascal(f)}(ctx, id)\n\t\tout = append(out, xs...)\n\t}\n\treturn out, nil\n}\n\n`;
      s += `func (r mem${n}Repo) By${pascal(f)}(_ context.Context, id string) ([]${n}, error) {\n` +
        `\tout := []${n}{}\n` +
        `\tfor _, x := range r.all() {\n` +
        `\t\tif ${list ? `slices.Contains(x.${pascal(f)}, id)` : opt ? `x.${pascal(f)} != nil && *x.${pascal(f)} == id` : `x.${pascal(f)} == id`} {\n` +
        `\t\t\tout = append(out, *x)\n` +
        `\t\t}\n` +
        `\t}\n` +
        `\treturn out, nil\n` +
        `}\n\n`;
    }
    if (Object.keys(ir.aggregates[n].views).length || backFields(n).length)
      s += `func (r mem${n}Repo) all() []*${n} {\n` +
        `\tout := make([]*${n}, 0, len(r.m))\n` +
        `\tfor _, id := range slices.Sorted(maps.Keys(r.m)) {\n` +
        `\t\tout = append(out, ${RT}.Clone(r.m[id]))\n` +
        `\t}\n` +
        `\treturn out\n` +
        `}\n\n`;
    s += `// Put${n} кладёт агрегат напрямую (для тестов). ${n} читает его обратно.\nfunc (m *MemStore) Put${n}(x *${n}) { m.d.${plural(n)}[x.ID] = ${RT}.Clone(x) }\n\n`;
    s += `func (m *MemStore) ${n}(id string) *${n} { return m.d.${plural(n)}[id] }\n\n`;
  }
  // IDs — id всех записей вида по возрастанию: снимок хранилища в тестах (гарантии F02)
  s += `// IDs — id всех записей вида по возрастанию (тесты: снимок хранилища до и после действия).\nfunc (m *MemStore) IDs(aggregate string) []string {\n\tswitch aggregate {\n` +
    aggs.map(([n]) => `\tcase ${q(n)}:\n\t\treturn slices.Sorted(maps.Keys(m.d.${plural(n)}))\n`).join('') + `\t}\n\treturn nil\n}\n\n`;
  files['domain/zz_memstore.go'] = s;
}

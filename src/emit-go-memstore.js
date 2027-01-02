// go/domain/zz_memstore.go — хранилище в памяти с транзакциями (тесты и прототип).

import { ir, RT, NOTIFY, JOURNAL, KEYED, NUMBERS, plural, files, aggs, backFields, cg, q } from './go-ctx.js';
import { pascal } from './cel-go.js';
import { heldAggregates } from './lib.js';
import { consumers } from './events-contract.js';
import { loadProfile } from './rel.js';
import { deletable, deleteCommands, erasable, refPaths, refsTo } from './deletes.js';

const CONSUMES = consumers(ir, loadProfile()).length > 0;   // нужен Journal.Found


export function emitMemstore()       {
  const GONE = deletable(ir), ERASED = erasable(ir), REFS = new Set(aggs.map(([n]) => n).filter(n => refPaths(ir, n, GONE).length));
  const ALIVE = GONE.size ? '\tif err := r.alive(x); err != nil {\n\t\treturn err\n\t}\n' : '';
  const USED = new Set(deleteCommands(ir).filter(d => d.inUse).map(d => d.aggregate));
  const gone0 = GONE.size ? ', Gone_: map[string]bool{}' : '';
  let s = `package domain\n\n`;
  s += `type memData struct {\n` +
    `${aggs.map(([n]) => `\t${plural(n)} map[string]*${n}`).join('\n')}\n` +
    `\tEvents_ []${RT}.Event\n` +
    `${NOTIFY ? `\tNotes_  []${RT}.Notification\n\tNoteSeq_ int64\n` : ''}${JOURNAL ? `\tJournal_ []${RT}.JournalEntry\n` : ''}${NUMBERS.length ? '\tNumbers_ map[string]int64\n' : ''}${GONE.size ? '\tGone_ map[string]bool // удалённые записи (@delete): Агрегат:id\n' : ''}}\n\n`;
  s += `// MemStore — UnitOfWork в памяти: транзакция работает с копией и применяется только без ошибок.\ntype MemStore struct{ d memData }\n\n`;
  // системные справочники (@dictionary на enum): значения есть сразу — как строки, которые создаёт схема базы
  const seeds = aggs.filter(([, a]) => a.dictionary?.enum).flatMap(([n, a]) => a.dictionary.values.map((v     ) =>
    `\tm.d.${plural(n)}[${JSON.stringify(v.id)}] = &${n}{ID: ${JSON.stringify(v.id)}, Status: ${n}StatusActive, Title: ${JSON.stringify(v.title)}, SortOrder: ${v.sortOrder}${[...(a.dictionary.system ?? []), ...(a.dictionary.editable ?? [])].map((f        ) => `, ${pascal(f)}: ${JSON.stringify(v[f])}`).join('')}}\n`));
  s += `// NewMemStore создаёт хранилище в памяти для тестов и прототипов.\n`;
  s += seeds.length ? `func NewMemStore() *MemStore {\n\tm := &MemStore{d: memData{${aggs.map(([n]) => `${plural(n)}: map[string]*${n}{}`).join(', ')}${gone0}}}\n${seeds.join('')}\treturn m\n}\n\n`
    : `func NewMemStore() *MemStore {\n\treturn &MemStore{d: memData{${aggs.map(([n]) => `${plural(n)}: map[string]*${n}{}`).join(', ')}${gone0}}}\n}\n\n`;
  s += `// Do фиксирует изменения только при успешном завершении fn.\nfunc (m *MemStore) Do(_ context.Context, fn func(Store) error) (err error) {\n` +
    `\tdefer ${RT}.Recover(&err) // прерванное вычисление в коде impl/\n` +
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
      `\tif e.RequestKey == "" {\n\t\te.RequestKey = ${RT}.RequestKey(ctx) // ключ запроса (WithRequestKey)\n\t}\n${KEYED ? `\te.RequestPrint = ${RT}.RequestPrint(ctx)\n` : ''}` +
      `\tj.d.Journal_ = append(j.d.Journal_, e)\n` +
      `\treturn nil\n` +
      `}\n\n` +
    `func (j memJournal) Done(ctx context.Context, key string) (*${RT}.JournalEntry, error) {\n` +
      `\tfor _, k := range ${RT}.KnownKeys(ctx, key) {\n\t\tfor i := range j.d.Journal_ {\n` +
      `\t\t\tif e := j.d.Journal_[i]; e.RequestKey == k.Key && e.Outcome == ${RT}.JournalOK && !e.At.Before(k.Since) {\n\t\t\t\treturn &e, nil\n\t\t\t}\n\t\t}\n\t}\n` +
      `\treturn nil, nil\n}\n\n` +
    (CONSUMES ? `func (j memJournal) Found(_ context.Context, keys []string) ([]${RT}.JournalEntry, error) {\n\tvar out []${RT}.JournalEntry\n` +
      `\tfor _, e := range j.d.Journal_ {\n\t\tif slices.Contains(keys, e.RequestKey) && (e.Outcome == ${RT}.JournalOK || e.Outcome == ${RT}.JournalRepeat) {\n` +
      `\t\t\tout = append(out, e)\n\t\t}\n\t}\n\treturn out, nil\n}\n\n` : '') +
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
  // Все агрегаты используют одинаковые правила чтения, версий и копирования.
  // Доступ к ID и Version типизирован при создании репозитория.
  if (aggs.length) s += `// memRows хранит записи одного вида в текущей транзакции.
type memRows[T any] struct {
	rows map[string]*T
	seen map[string]any
	prefix string
	identity func(*T) (string, *int64)
	unique func(map[string]*T, *T) error
${GONE.size ? `	gone map[string]bool // удалённые записи всех видов
	refs func(*T) []${RT}.Ref // ссылки на удаляемые виды
${ERASED.size ? "\tmade func(*T) *int64 // номер создания: удаление стирает строку (@delete(\"hard\")), и id снова свободен\n" : ''}` : ''}}

// Peek возвращает независимую копию последней сохранённой записи.
func (r memRows[T]) Peek(_ context.Context, id string) (*T, error) {
	x, ok := r.rows[id]
	if !ok {
		return nil, ${RT}.ErrNotFound
	}
	return ${RT}.Clone(x), nil
}

${heldAggregates(ir).size ? `// Hold: в памяти команды идут по одной, держать нечего.
func (r memRows[T]) Hold(ctx context.Context, id string) (*T, error) { return r.Peek(ctx, id) }

` : ''}// PeekMany сохраняет порядок запрошенных id и пропускает отсутствующие записи.
func (r memRows[T]) PeekMany(_ context.Context, ids []string) ([]*T, error) {
	out := make([]*T, 0, len(ids))
	for _, id := range ids {
		if x, ok := r.rows[id]; ok {
			out = append(out, ${RT}.Clone(x))
		}
	}
	return out, nil
}

// Get возвращает один и тот же объект для изменения по всем ссылкам в транзакции.
func (r memRows[T]) Get(ctx context.Context, id string) (*T, error) {
	key := r.prefix + id
	if x, ok := r.seen[key].(*T); ok {
		return x, nil
	}
	x, err := r.Peek(ctx, id)
	if err == nil {
		r.seen[key] = x
	}
	return x, err
}

${GONE.size ? `// alive: запись не ссылается на удалённую — для модели такой записи нет.
func (r memRows[T]) alive(x *T) error {
	if r.refs == nil {
		return nil
	}
	for _, ref := range r.refs(x) {
		if r.gone[ref.Aggregate+":"+ref.ID] {
			return ${RT}.ErrNotFound
		}
	}
	return nil
}

// remove — последняя запись и удаление: id занят навсегда${ERASED.size ? ', а у стёртой — свободен' : ''}.
func (r memRows[T]) remove(ctx context.Context, x *T) error {
	if err := r.Save(ctx, x); err != nil {
		return err
	}
	id, _ := r.identity(x)
	delete(r.rows, id)
	delete(r.seen, r.prefix+id)
	r.gone[r.prefix+id] = true
	return nil
}

` : ''}// Save увеличивает версию только после проверки конфликта${ERASED.size ? ' (версия и номер создания — те же, что при чтении)' : ''} и уникальности.
func (r memRows[T]) Save(_ context.Context, x *T) error {
	id, version := r.identity(x)
	current, ok := r.rows[id]
	if !ok {
${ERASED.size ? `		if r.made != nil { // прочитанную запись стёрли
			return ${RT}.ErrConflict
		}
` : ''}		return ${RT}.ErrNotFound
	}
	_, stored := r.identity(current)
	if *stored != *version${ERASED.size ? ` || r.made != nil && *r.made(current) != *r.made(x)` : ''} {
		return ${RT}.ErrConflict
	}
${ALIVE}	if r.unique != nil {
		if err := r.unique(r.rows, x); err != nil {
			return err
		}
	}
	(*version)++
	r.rows[id] = ${RT}.Clone(x)
	return nil
}

// Create сохраняет начальную версию записи.
func (r memRows[T]) Create(_ context.Context, x *T) error {
${ERASED.size ? `	id, version := r.identity(x)
	if r.made != nil { // раньше ссылок: новая запись может указывать на саму себя
		delete(r.gone, r.prefix+id)
	}
${ALIVE}` : `${ALIVE}	id, _ := r.identity(x)
`}	if _, ok := r.rows[id]; ok${GONE.size ? ` || r.gone[r.prefix+id]` : ''} {
		return ${RT}.ErrAlreadyExists
	}
	if r.unique != nil {
		if err := r.unique(r.rows, x); err != nil {
			return err
		}
	}
${ERASED.size ? `	if r.made != nil {
		*version, *r.made(x) = ${RT}.RandomStart(), ${RT}.RandomStart()
	}
` : ''}	r.rows[id] = ${RT}.Clone(x)
	return nil
}

`;
  if (aggs.some(([n, a]) => Object.keys(a.views).length || backFields(n).length))
    s += `func (r memRows[T]) all() []*T {
	out := make([]*T, 0, len(r.rows))
	for _, id := range slices.Sorted(maps.Keys(r.rows)) {
		out = append(out, ${RT}.Clone(r.rows[id]))
	}
	return out
}

`;
  for (const [n] of aggs) {
    const uq = ir.aggregates[n].unique ?? [], ub = ir.aggregates[n].uniqueBy ?? [];
    s += `type mem${n}Repo struct {${USED.has(n) ? `\n\tmemRows[${n}]\n\td *memData\n` : ` memRows[${n}] `}}

func (t *memTx) ${plural(n)}() ${n}Repo {
	return mem${n}Repo{memRows[${n}]{
		rows: t.d.${plural(n)},
		seen: t.seen,
		prefix: ${q(n + ':')},
		identity: func(x *${n}) (string, *int64) { return x.ID, &x.Version },
${uq.length || ub.length ? `\t\tunique: unique${n},\n` : ''}${GONE.size ? `\t\tgone: t.d.Gone_,\n` : ''}${ERASED.has(n) ? `\t\tmade: func(x *${n}) *int64 { return &x.RecordGeneration },\n` : ''}${REFS.has(n) ? `\t\trefs: (*${n}).DeletableRefs,\n` : ''}	}${USED.has(n) ? ', t.d' : ''}}
}

`;
    if (GONE.has(n)) s += `func (r mem${n}Repo) Delete(ctx context.Context, x *${n}) error { return r.remove(ctx, x) }\n\n`;
    if (USED.has(n)) s += `// InUse: ссылка записи на саму себя — не в счёт.\nfunc (r mem${n}Repo) InUse(_ context.Context, id string) (bool, error) {\n\tref := ${RT}.Ref{Aggregate: ${q(n)}, ID: id}\n` +
      [...new Set(refsTo(ir, n).map(x => x.aggregate))].map(A => `\tfor ${A === n ? 'own' : '_'}, x := range r.d.${plural(A)} {\n\t\tif ${A === n ? 'own != id && ' : ''}slices.Contains(x.DeletableRefs(), ref) {\n\t\t\treturn true, nil\n\t\t}\n\t}\n`).join('') +
      `\treturn false, nil\n}\n\n`;
    if (uq.length || ub.length) {
      // @unique, @uniqueBy — как уникальный индекс в Postgres: среди остальных агрегатов вида значение не повторяется
      s += `func unique${n}(rows map[string]*${n}, x *${n}) error {\n\tfor id, o := range rows {\n\t\tif id == x.ID {\n\t\t\tcontinue\n\t\t}\n`;
      for (const u of uq) {
        const F = pascal(u.field), opt = ir.aggregates[n].fields[u.field].optional;
        s += `\t\tif ${opt ? `x.${F} != nil && o.${F} != nil && *x.${F} == *o.${F}` : `x.${F} == o.${F}`} {\n\t\t\treturn Err${u.error}\n\t\t}\n`;
      }
      // @uniqueBy: совпали все поля (пустое значение ни с чем не совпадает, как NULL в индексе) и оба подходят под условие
      for (const u of ub) {
        const eq = u.fields.map((f        ) => { const F = pascal(f); return ir.aggregates[n].fields[f].optional ? `x.${F} != nil && o.${F} != nil && *x.${F} == *o.${F}` : `x.${F} == o.${F}`; });
        const when = (v        ) => (u.when ? [`(${cg.translate(u.when, { self: { go: v, type: { k: 'model', name: n } } }).code})`] : []);
        // условие вида has(self.поле) у поля из ключа уже проверено сравнением — второй раз не пишется (go vet: redundant and)
        const atoms = new Set(eq.flatMap((e        ) => e.split(' && ')));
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
    s += `// Put${n} кладёт агрегат напрямую для тестов.\nfunc (m *MemStore) Put${n}(x *${n}) { m.d.${plural(n)}[x.ID] = ${RT}.Clone(x) }\n\n`;
    s += `// ${n} возвращает запись по id для проверки результата в тестах.\nfunc (m *MemStore) ${n}(id string) *${n} { return m.d.${plural(n)}[id] }\n\n`;
  }
  // IDs — id всех записей вида по возрастанию: снимок хранилища в тестах (гарантии F02)
  s += `// IDs — id всех записей вида по возрастанию (тесты: снимок хранилища до и после действия).\nfunc (m *MemStore) IDs(aggregate string) []string {\n\tswitch aggregate {\n` +
    aggs.map(([n]) => `\tcase ${q(n)}:\n\t\treturn slices.Sorted(maps.Keys(m.d.${plural(n)}))\n`).join('') + `\t}\n\treturn nil\n}\n\n`;
  files['domain/zz_memstore.go'] = s;
}

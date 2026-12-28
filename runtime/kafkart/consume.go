package kafkart

// Приём сообщений: тема → команда модели от имени системы (профиль: events.consume). «Хотя бы один раз»: смещение
// закрепляется после обработки, поэтому сообщение может прийти ещё раз. Повтор узнаёт журнал действий по ключу запроса.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"

	"specdev/specscript/specrt"
)

// Consumer — одна запись events.consume.
type Consumer struct {
	Name     string   // имя записи в профиле; входит в ключ запроса
	Topic    string   // откуда читать
	Group    string   // группа: её участники делят разделы темы
	Type     string   // только сообщения с этим заголовком type; пусто — все
	Envelope bool     // данные — в поле data конверта (так отправляет события SpecScript)
	Fields   []string // поля сообщения; остальные отправитель добавил сам, они не читаются
	Errors   string   // тема для сообщений, которые принять нельзя; пусто — раздел ждёт на таком сообщении
	// FormerSource — единственный отправитель темы до 1.71.0 (From; пустой — он себя не называл). nil — неизвестно: сообщение, номер
	// которого есть в журнале прежней версии, откладывается с RepeatUnclear.
	FormerSource *string
	// PlainIDs — до 1.71.0 ни у одного сообщения в номере (заголовок id) не было «#» и «/»: прежний ключ с отправителем или местом в
	// теме тогда однозначен. false — неизвестно: совпадение с ним откладывается с RepeatUnclear.
	PlainIDs bool
	// Handle выполняет команду; fields — только поля из Fields.
	Handle func(ctx context.Context, fields []byte) error
	// Done — сообщение обработано, err — отказ, с которым оно ушло в Errors. Для метрик и тестов; можно не задавать.
	Done func(r *kgo.Record, err error)
	// Pause — первая пауза перед повтором, дальше вдвое дольше, но не больше 30 с; по умолчанию 1 с.
	Pause time.Duration
}

// Consume — приём по всем записям, пока не отменят ctx. cl — настройки подключения: у каждой записи свой клиент группы.
func Consume(ctx context.Context, cl *kgo.Client, log *slog.Logger, list ...Consumer) error {
	parts := make([]func(context.Context) error, len(list))
	for i, c := range list {
		parts[i] = func(ctx context.Context) error { return c.Run(ctx, cl, log) }
	}
	return specrt.RunAll(ctx, parts...)
}

// Run — приём по одной записи, пока не отменят ctx.
func (c Consumer) Run(ctx context.Context, base *kgo.Client, log *slog.Logger) error {
	log = log.With("consumer", c.Name, "topic", c.Topic)
	owned := &partitions{}
	opts := append(append([]kgo.Opt{}, base.Opts()...), kgo.ConsumerGroup(c.Group), kgo.ConsumeTopics(c.Topic), kgo.DisableAutoCommit(),
		// новая группа читает тему с начала: сообщения до первого запуска сервиса не теряются
		kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()),
		kgo.OnPartitionsAssigned(func(_ context.Context, _ *kgo.Client, m map[string][]int32) { owned.set(m, true) }),
		kgo.OnPartitionsRevoked(func(_ context.Context, _ *kgo.Client, m map[string][]int32) { owned.set(m, false) }),
		kgo.OnPartitionsLost(func(_ context.Context, _ *kgo.Client, m map[string][]int32) { owned.set(m, false) }))
	cl, err := kgo.NewClient(opts...)
	if err != nil {
		return fmt.Errorf("kafka: приём %s: %w", c.Name, err)
	}
	defer cl.Close()
	for {
		fetches := cl.PollRecords(ctx, 100)
		if ctx.Err() != nil {
			return nil
		}
		term := owned.now()
		failed := false
		fetches.EachError(func(topic string, p int32, err error) {
			failed = true
			log.Error("сообщения не читаются, повторю", "partition", p, "err", err)
		})
		for it := fetches.RecordIter(); !it.Done(); {
			r := it.Next()
			// раздел перешёл другому участнику группы: сообщение обработает он
			if !owned.same(r.Partition, term) {
				continue
			}
			if !c.process(ctx, cl, log, r, func() bool { return owned.same(r.Partition, term) }) {
				if ctx.Err() != nil {
					return nil
				}
				continue
			}
			if err := commit(ctx, cl, r); err != nil {
				log.Error("смещение не закреплено: сообщение может прийти ещё раз", "partition", r.Partition, "offset", r.Offset, "err", err)
			}
		}
		if failed && !sleep(ctx, c.pause(0)) {
			return nil
		}
	}
}

// commit — и при остановке: иначе обработанное сообщение пришло бы после перезапуска ещё раз.
func commit(ctx context.Context, cl *kgo.Client, r *kgo.Record) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	return cl.CommitRecords(ctx, r)
}

// process — одно сообщение до результата: выполнено, пропущено или отложено в Errors. false — остановка или раздел отобран.
func (c Consumer) process(ctx context.Context, cl *kgo.Client, log *slog.Logger, r *kgo.Record, owned func() bool) bool {
	if c.Type != "" && header(r, "type") != c.Type {
		return true
	}
	for n := 0; ; n++ {
		err := c.once(ctx, r)
		if ctx.Err() != nil {
			return false
		}
		refused := err
		if err != nil && permanent(err) && c.Errors != "" {
			if err = cl.ProduceSync(ctx, c.rejected(r, err)).FirstErr(); err != nil {
				err = fmt.Errorf("сообщение не отложено в %s: %w", c.Errors, err)
			}
		}
		if err == nil {
			if refused != nil {
				log.Warn("сообщение не принято и отложено", "errors", c.Errors, "partition", r.Partition, "offset", r.Offset, "err", refused)
			}
			if c.Done != nil {
				c.Done(r, refused)
			}
			return true
		}
		if ctx.Err() != nil {
			return false
		}
		log.Error("сообщение не обработано, повторю", "partition", r.Partition, "offset", r.Offset, "err", err)
		if !sleep(ctx, c.pause(n)) || !owned() {
			return false
		}
	}
}

func (c Consumer) once(ctx context.Context, r *kgo.Record) error {
	d, err := decisionOf(r)
	if err != nil {
		return err
	}
	fields, err := c.fields(r.Value)
	if err != nil {
		return err
	}
	return c.Handle(c.keyed(ctx, r, d), fields)
}

// headerRepeat — решение человека о сообщении, отложенном с RepeatUnclear: no — это новое сообщение, yes — повтор выполненного,
// yes:<номер> — повтор именно этой записи журнала.
const headerRepeat = "specscript-repeat"

// decision — разобранное решение; нулевое — его нет.
type decision struct {
	made, repeat bool
	entry        int64 // запись журнала, которую назвал человек; 0 — не называл
}

// decisionOf — решение из заголовка. Записано иначе, чем no, yes или yes:<номер>, — отказ: опечатка не должна ни выполнить команду
// ещё раз, ни отменить решение. Второй такой же заголовок — тоже отказ: какое из решений верное, не видно.
func decisionOf(r *kgo.Record) (d decision, err error) {
	for _, h := range r.Headers {
		if h.Key != headerRepeat {
			continue
		}
		if d.made {
			return decision{}, specrt.Invalid(headerRepeat, "single")
		}
		d.made = true
		word, entry, named := strings.Cut(string(h.Value), ":")
		d.repeat = word == "yes"
		if named {
			d.entry, err = strconv.ParseInt(entry, 10, 64)
		}
		// номер — как его пишет журнал: без знака, пробелов и нулей впереди
		if word != "yes" && string(h.Value) != "no" || named && (err != nil || d.entry <= 0 || strconv.FormatInt(d.entry, 10) != entry) {
			return decision{}, specrt.Invalid(headerRepeat, "oneOf", "no, yes, yes:<номер записи журнала>")
		}
	}
	return d, nil
}

// From — для Consumer.FormerSource.
func From(source string) *string { return &source }

// maxKey — длиннее ключ в индекс журнала может не поместиться: вместо него — отпечаток.
const maxKey = 1000

// messageKey — ключ сообщения. Каждая часть закодирована отдельно, поэтому разные части не дают одинакового ключа.
func messageKey(consumer, kind string, parts ...string) string {
	for i, p := range parts {
		parts[i] = url.QueryEscape(p)
	}
	key := strings.Join(parts, ":")
	if len(key) > maxKey {
		kind, key = kind+"-sha256", fmt.Sprintf("%x", sha256.Sum256([]byte(key)))
	}
	return specrt.MessageKeys + consumer + ":" + kind + ":" + key
}

// keyed — ключ запроса: отправитель и номер сообщения у него, а без номера (заголовок id) — место в теме. Номера у каждого
// отправителя свои, поэтому одного номера мало: два сервиса в одной теме совпали бы.
//
// Прежние ключи: до 1.69.0 — «id»; 1.69–1.70 — «отправитель#id», а без отправителя — «id»; 1.71–1.78 — «отправитель#id» и «#id»;
// без номера — «тема/раздел/смещение». В них «B#7» — и сообщение 7 от B, и сообщение с номером «B#7»: что из двух, журнал не говорит.
// Известно это из FormerSource, PlainIDs или из решения человека, иначе сообщение откладывается.
func (c Consumer) keyed(ctx context.Context, r *kgo.Record, d decision) context.Context {
	id, former := header(r, "id"), "kafka:"+c.Name+":"
	add := func(key string, sure bool, made time.Time) {
		switch {
		case d.made && !d.repeat:
		case d.repeat:
			ctx = specrt.WithFormerKey(ctx, former+key, time.Time{})
		case sure:
			ctx = specrt.WithFormerKey(ctx, former+key, made)
		default:
			ctx = specrt.WithUnsureKey(ctx, former+key, made)
		}
	}
	if id == "" {
		topic, partition, offset := place(r, d.made)
		ctx = specrt.WithMessageKey(ctx, messageKey(c.Name, "offset", topic, partition, offset))
		add(topic+"/"+partition+"/"+offset, c.PlainIDs, time.Time{})
	} else {
		source, made := c.origin(r)
		ctx = specrt.WithMessageKey(ctx, messageKey(c.Name, "event", source, id))
		since := made
		if c.PlainIDs { // запись точно об этом сообщении: время, которое отправитель мог поставить заново, её не отменяет
			since = time.Time{}
		}
		add(url.QueryEscape(source)+"#"+id, c.PlainIDs, since)
		// под одним номером — любой отправитель; номер с «#» или «/» выглядит и как ключ с отправителем или место в теме
		plain := !strings.ContainsAny(id, "#/")
		if d.repeat || (plain || !c.PlainIDs) && (c.FormerSource == nil || *c.FormerSource == source) {
			add(id, c.FormerSource != nil && plain, made)
		}
	}
	if d.entry != 0 {
		ctx = specrt.WithRepeatOf(ctx, d.entry)
	}
	return ctx
}

// place — место сообщения в теме. У сообщения, которое человек вернул с решением, — прежнее, из заголовков отказа: решение о нём.
func place(r *kgo.Record, decided bool) (topic, partition, offset string) {
	if topic, partition, offset = header(r, "source-topic"), header(r, "source-partition"), header(r, "source-offset"); decided && topic != "" && partition != "" && offset != "" {
		return topic, partition, offset
	}
	return r.Topic, strconv.Itoa(int(r.Partition)), strconv.FormatInt(r.Offset, 10)
}

// origin — отправитель и время события: из конверта, а без него — из заголовков source и time. Время прочитать нельзя — нулевое.
func (c Consumer) origin(r *kgo.Record) (string, time.Time) {
	var e struct{ Source, Time any }
	if !c.Envelope {
		e.Source, e.Time = header(r, "source"), header(r, "time")
	} else if json.Unmarshal(r.Value, &e) != nil {
		return "", time.Time{}
	}
	source, _ := e.Source.(string)
	at, _ := e.Time.(string)
	made, _ := time.Parse(time.RFC3339Nano, at)
	return source, made
}

// fields — поля сообщения, которые знает сервис.
func (c Consumer) fields(value []byte) ([]byte, error) {
	if c.Envelope {
		var e struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(value, &e); err != nil {
			return nil, specrt.Invalid("", "json", err.Error())
		}
		if value = e.Data; len(value) == 0 {
			return nil, specrt.Invalid("data", "required")
		}
	}
	var all map[string]json.RawMessage
	if err := json.Unmarshal(value, &all); err != nil {
		return nil, specrt.Invalid("", "json", err.Error())
	}
	if all == nil { // null вместо объекта: так выглядит и сообщение об удалении ключа
		return nil, specrt.Invalid("", "json", "нужен объект")
	}
	own := map[string]json.RawMessage{}
	for _, f := range c.Fields {
		// нет значения и null — одно и то же
		if v, ok := all[f]; ok && !bytes.Equal(v, []byte("null")) {
			own[f] = v
		}
	}
	return json.Marshal(own)
}

// RecordID — id записи из поля сообщения и данные команды: без этого поля, если такого параметра у команды нет.
func RecordID(fields []byte, name string, param bool) (id string, data []byte, err error) {
	var all map[string]json.RawMessage
	if err = json.Unmarshal(fields, &all); err != nil {
		return "", nil, specrt.Invalid("", "json", err.Error())
	}
	if raw, ok := all[name]; !ok {
		return "", nil, specrt.Invalid(name, "required")
	} else if err = json.Unmarshal(raw, &id); err != nil {
		return "", nil, specrt.Invalid(name, "json", err.Error())
	}
	if param {
		return id, fields, nil
	}
	delete(all, name)
	data, err = json.Marshal(all)
	return id, data, err
}

var ownHeaders = []string{"error", "error-detail", "source-topic", "source-partition", "source-offset", headerRepeat}

// rejected — исходное сообщение с причиной отказа в заголовках. У возвращённого с решением — верным или нет — место остаётся прежним:
// сообщение без номера узнаётся по нему, и следующее решение должно быть о том же месте.
func (c Consumer) rejected(r *kgo.Record, err error) *kgo.Record {
	_, code := specrt.Status(err)
	returned := slices.ContainsFunc(r.Headers, func(h kgo.RecordHeader) bool { return h.Key == headerRepeat })
	topic, partition, offset := place(r, returned)
	// сообщение могли подать повторно: прежние причина и решение к новому отказу не относятся
	h := slices.DeleteFunc(slices.Clone(r.Headers), func(h kgo.RecordHeader) bool { return slices.Contains(ownHeaders, h.Key) })
	h = append(h,
		kgo.RecordHeader{Key: "error", Value: []byte(code)}, kgo.RecordHeader{Key: "error-detail", Value: []byte(err.Error())},
		kgo.RecordHeader{Key: "source-topic", Value: []byte(topic)},
		kgo.RecordHeader{Key: "source-partition", Value: []byte(partition)},
		kgo.RecordHeader{Key: "source-offset", Value: []byte(offset)})
	return &kgo.Record{Topic: c.Errors, Key: r.Key, Value: r.Value, Headers: h}
}

// permanent — повтор не поможет: сообщение не разобрать или модель отказала. Остальное (база, сеть) — подождать.
func permanent(err error) bool {
	code, _ := specrt.Status(err)
	return code < 500 && !errors.Is(err, context.Canceled)
}

func (c Consumer) pause(n int) time.Duration {
	d := c.Pause
	if d <= 0 {
		d = time.Second
	}
	return min(d<<min(n, 10), 30*time.Second)
}

func sleep(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

func header(r *kgo.Record, key string) string {
	for _, h := range r.Headers {
		if h.Key == key {
			return string(h.Value)
		}
	}
	return ""
}

// partitions — разделы темы, которые сейчас читает этот участник группы. term — которое по счёту назначение: раздел могли
// отобрать и вернуть, тогда он читается заново с закреплённого места, а сообщения прежнего назначения брать нельзя.
type partitions struct {
	mu   sync.Mutex
	last int
	own  map[int32]int
}

func (p *partitions) set(m map[string][]int32, on bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.own == nil {
		p.own = map[int32]int{}
	}
	p.last++
	for _, list := range m {
		for _, n := range list {
			if on {
				p.own[n] = p.last
			} else {
				delete(p.own, n)
			}
		}
	}
}

func (p *partitions) now() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.last
}

// same — раздел наш и с назначения term его не отбирали.
func (p *partitions) same(n int32, term int) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	t, ok := p.own[n]
	return ok && t <= term
}

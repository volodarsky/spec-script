package specrt

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"maps"
	"strconv"
	"sync"
	"time"
)

// Виды идентификатора агрегата (профиль storage.keys и @idKey("uuid") в модели).
const (
	IDText   = "text"   // строка, которую выдаёт IDs (по умолчанию)
	IDNumber = "number" // число из базы (storage.keys: bigint): тот же bigint — первичный ключ
	IDUUID   = "uuid"   // UUIDv7 (@idKey("uuid")): его видят другие системы; в базе — рядом с числовым ключом
)

// UUIDv7 — идентификатор, упорядоченный по времени (RFC 9562): 48 бит времени в миллисекундах и случайные биты.
func UUIDv7() string {
	var b [16]byte
	ms := uint64(time.Now().UnixMilli())
	binary.BigEndian.PutUint64(b[:8], ms<<16)
	if _, err := rand.Read(b[6:]); err != nil {
		panic(abort{err})
	}
	b[6] = b[6]&0x0f | 0x70 // версия 7
	b[8] = b[8]&0x3f | 0x80 // вариант RFC
	return formatUUID(b)
}

func formatUUID(b [16]byte) string {
	h := hex.EncodeToString(b[:])
	return h[0:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:32]
}

// ScenarioIDs — id созданных в тестах из сценариев при числовых ключах: число по порядку — следующее после id
// этого вида из given (в given kno_case_1 и kno_case_2 — созданная будет 3); у @idKey("uuid") — UUID из того же числа.
// То же правило — в симуляторе (src/lib.ts: nextId). Строковые id — как у DerivedIDs.
type ScenarioIDs struct {
	Shadow TxIDs // замер цены: настоящая выдача id — ради её запросов; сами id остаются тестовыми
	kinds  map[string]string
	mu     sync.Mutex
	last   map[string]int64
}

// NewScenarioIDs: kinds — вид id агрегата (IDNumber, IDUUID); нет в списке — строка.
func NewScenarioIDs(kinds map[string]string) *ScenarioIDs {
	return &ScenarioIDs{kinds: kinds, last: map[string]int64{}}
}

// Start — начало теста: last — наибольшее число среди id агрегатов вида в given.
func (s *ScenarioIDs) Start(last map[string]int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.last = map[string]int64{}
	for k, v := range last {
		s.last[k] = v
	}
}

// Mark запоминает счётчики; вызов результата возвращает к ним: команду с файлом сначала пробуют и откатывают.
func (s *ScenarioIDs) Mark() (restore func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	was := maps.Clone(s.last)
	return func() { s.Start(was) }
}

func (s *ScenarioIDs) New(aggregate, source string) string {
	kind := s.kinds[aggregate]
	if kind != IDNumber && kind != IDUUID {
		return DerivedIDs{}.New(aggregate, source)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.last[aggregate]++
	if kind == IDUUID {
		return ScenarioUUID(s.last[aggregate])
	}
	return strconv.FormatInt(s.last[aggregate], 10)
}

// NewIn — id теста; при Shadow рядом выполняется и рабочая выдача.
func (s *ScenarioIDs) NewIn(ctx context.Context, st any, aggregate, source string, need int) string {
	if s.Shadow != nil {
		s.Shadow.NewIn(ctx, st, aggregate, source, need)
	}
	return s.New(aggregate, source)
}

// TxIDs — выдача id в транзакции команды: st — её хранилище, need — сколько id этого вида понадобится ей подряд, считая этот
// (их можно взять из базы одним запросом). Второе соединение из пула, пока команда держит своё, — взаимная блокировка:
// когда все соединения у таких команд, свободного не дождётся никто.
type TxIDs interface {
	NewIn(ctx context.Context, st any, aggregate, source string, need int) string
}

// NewID — id новой записи: в транзакции команды, если ids это умеет (TxIDs), иначе — IDs.New.
func NewID(ctx context.Context, st any, ids IDs, aggregate, source string, need int) string {
	if in, ok := ids.(TxIDs); ok {
		return in.NewIn(ctx, st, aggregate, source, need)
	}
	return ids.New(aggregate, source)
}

// ScenarioUUID — UUID агрегата с @idKey("uuid") в сценариях и тестах: запись kno_case_7 — это ScenarioUUID(7).
func ScenarioUUID(n int64) string { return fmt.Sprintf("00000000-0000-7000-8000-%012d", n) }

// UUIDs — id новых агрегатов при строковых ключах (без storage.keys: bigint): UUIDv7, упорядоченный по времени.
type UUIDs struct{}

func (UUIDs) New(string, string) string { return UUIDv7() }

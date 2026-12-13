package specrt

import "time"

// Notification — уведомление участнику (@notify в модели). Пишется в той же транзакции, что и изменения команды.
// ID — постоянный номер уведомления; Seq — курсор: растёт при записи и при снятии (@unnotify), поэтому клиент,
// который спрашивает «что нового после Seq», узнаёт и о новых, и о снятых.
type Notification struct {
	ID        int64     `json:"id"`
	Seq       int64     `json:"seq"`
	To        string    `json:"to"` // получатель: id участника (actor.id)
	Event     string    `json:"event"`
	Text      string    `json:"text"`
	Link      string    `json:"link,omitempty"`
	Key       string    `json:"key,omitempty"`
	Class     string    `json:"class,omitempty"` // класс (@notify class): по нему доставка выбирает каналы
	Withdrawn bool      `json:"withdrawn"`
	At        time.Time `json:"at"`
}

// Notes — уведомления одного правила: по одному на получателя (пустой id и повторы пропускаются).
func Notes(event string, to []string, text, link, key string) []Notification {
	out := make([]Notification, 0, len(to))
	seen := map[string]bool{}
	for _, id := range to {
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, Notification{To: id, Event: event, Text: text, Link: link, Key: key})
	}
	return out
}

// WithClass — класс уведомлениям одного правила (@notify class).
func WithClass(list []Notification, class string) []Notification {
	for i := range list {
		list[i].Class = class
	}
	return list
}

// Opt — необязательный получатель списком: нет значения — нет получателя.
func Opt(id *string) []string {
	if id == nil {
		return nil
	}
	return []string{*id}
}

// Present — получатели из списка необязательных значений: без пустых.
func Present(ids []*string) []string {
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if id != nil {
			out = append(out, *id)
		}
	}
	return out
}

// NotificationsLimit — сколько уведомлений отдаётся за один запрос: по умолчанию и самое большее.
const (
	NotificationsDefault = 100
	NotificationsMax     = 500
)

// NotificationsPage — limit запроса в допустимых границах (0 — по умолчанию).
func NotificationsPage(limit int) int {
	if limit <= 0 {
		return NotificationsDefault
	}
	return min(limit, NotificationsMax)
}

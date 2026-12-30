package specrt

import "fmt"

// Messages — тексты ответа 400 (неверный запрос) по причине (InputError.Reason, в ответе — поле reason): клиент может
// показать свой текст по reason, а проект — заменить тексты целиком (язык интерфейса): specrt.Messages["required"] = "…".
// %s — подстановки (список полей сортировки и т. п.).
var Messages = map[string]string{
	"required":         "обязательное поле",
	"date":             "ожидается дата ГГГГ-ММ-ДД",
	"moment":           "ожидается момент RFC 3339, например 2026-11-03T10:00:00+03:00",
	"json":             "%s",
	"jsonRepeated":     "поле названо дважды (имена, которые отличаются только регистром, — одно поле)",
	"jsonTrailing":     "после JSON-объекта есть лишние данные",
	"ifMatch":          `ожидается одна версия в кавычках, например "3"`,
	"idempotencyKey":   "ожидается один ключ: до 255 знаков латиницы, цифр и знаков без пробелов",
	"idempotencyActor": "ключ принимается только от участника с номером",
	"single":           "ожидается одно значение",
	"int":              "ожидается целое число",
	"integerRange":     "ожидается целое от -9007199254740991 до 9007199254740991",
	"bool":             "ожидается true или false",
	"unknownParam":     "неизвестный параметр",
	"oneOf":            "ожидается одно из: %s",
	"range":            "вне диапазона %s",
	"limitMin":         "не меньше 1",
	"notNegative":      "after, before и limit — не меньше 0",
	"oneOrder":         "after и before — только одно: порядок выбирается одним курсором",
	"cursor":           "курсор не из этого представления",
	"cursorOrder":      "курсор от другого порядка или не из этого представления — начните с первой страницы",
	"sortAllowed":      "сортировка по: %s (через запятую, «-» — по убыванию)",
	"sortFixed":        "у этого представления порядок не выбирается",
}

// Invalid — неверный запрос: поле, причина (ключ Messages) и подстановки в текст.
func Invalid(field, reason string, args ...any) *InputError {
	text, ok := Messages[reason]
	if !ok {
		text = reason
	}
	if len(args) > 0 {
		text = fmt.Sprintf(text, args...)
	}
	return &InputError{Field: field, Reason: reason, Detail: text}
}

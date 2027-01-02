package specrt

// HTTP: разбор запроса, участник, ошибки -> коды ответа. От модели не зависит.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/url"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"time"
)

// InputError — тело запроса не соответствует DTO: не JSON, лишнее поле, нет обязательного, неверный формат.
// InputError — неверный запрос (400): поле, причина (ключ Messages: клиент переводит по ней) и текст.
type InputError struct{ Field, Reason, Detail string }

// Unwrap — неверный запрос это и ошибка модели InvalidInput (errors.Is, проверки сценариев без HTTP).
func (e *InputError) Unwrap() error { return ErrInvalidInput }

func (e *InputError) Error() string {
	if e.Field == "" {
		return e.Detail
	}
	return e.Field + ": " + e.Detail
}

// Required — обязательное поле DTO (nil = поля нет в запросе или оно null).
func Required[T any](field string, p *T) (T, error) {
	if p == nil {
		var zero T
		return zero, Invalid(field, "required")
	}
	return *p, nil
}

// Date — дата в формате ГГГГ-ММ-ДД.
func Date(field, s string) error {
	if _, err := time.Parse(time.DateOnly, s); err != nil {
		return Invalid(field, "date")
	}
	return nil
}

// InputList читает списки простых значений в теле команды. Стандартный
// декодер Go молча подставляет 0 или пустую строку вместо элемента null.
type InputList[T string | int64] []T

// UnmarshalJSON сохраняет различие между пустым списком и отсутствующим полем.
func (xs *InputList[T]) UnmarshalJSON(data []byte) error {
	var values []*T
	if err := json.Unmarshal(data, &values); err != nil {
		return err
	}
	if values == nil {
		*xs = nil
		return nil
	}
	out := make(InputList[T], len(values))
	for i, value := range values {
		if value == nil {
			return fmt.Errorf("элемент списка [%d]: null недопустим", i)
		}
		out[i] = *value
	}
	*xs = out
	return nil
}

const maxJSON = 1 << 20 // тело команды и поле input рядом с файлом

// DecodeJSON читает тело в dst; пустое тело — пустой объект, неизвестные поля и поле, названное дважды (title и Title — одно поле), — ошибка.
func DecodeJSON(r *http.Request, dst any) error {
	data, err := io.ReadAll(io.LimitReader(r.Body, maxJSON+1))
	if err != nil {
		return Invalid("", "json", err.Error())
	}
	return DecodeBytes(data, dst)
}

// DecodeBytes — как DecodeJSON, но данные уже прочитаны (поле формы рядом с файлом); пусто — нет ни одного поля.
func DecodeBytes(data []byte, dst any) error {
	if len(data) > maxJSON {
		return Invalid("", "json", "данные больше мегабайта")
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if err := d.Decode(dst); errors.Is(err, io.EOF) {
		return nil // пустое тело
	} else if err != nil {
		return Invalid("", "json", err.Error())
	}
	if _, err := d.Token(); !errors.Is(err, io.EOF) {
		return Invalid("", "jsonTrailing")
	}
	if at := repeatedKey(data, reflect.TypeOf(dst)); at != "" {
		return Invalid(at, "jsonRepeated")
	}
	return nil
}

// ErrUnauthenticated — в запросе нет участника или он неизвестен.
var ErrUnauthenticated = &DomainError{Code: "Unauthenticated"}

// ActorHeader — заголовок с участником. Прототип доверяет клиенту; в продакшене его ставит шлюз после аутентификации.
const ActorHeader = "X-Actor"

// ActorIDHeader — кто именно выполняет команду (actor.id в модели). Как и ActorHeader, в продакшене — от шлюза.
const ActorIDHeader = "X-Actor-Id"

// Actor — участник из заголовка; допустимы только внешние (System через HTTP не принимается).
func Actor[A ~string](r *http.Request, external ...A) (A, error) {
	h := A(r.Header.Get(ActorHeader))
	if OneOf(h, external...) {
		return h, nil
	}
	return "", ErrUnauthenticated
}

// StatusClientClosedRequest — клиент закрыл соединение, не дождавшись ответа (код nginx; в net/http его нет).
const StatusClientClosedRequest = 499

// ErrUnavailable — внешний ресурс не подключён или не отвечает: 503, остальные маршруты работают.
var ErrUnavailable = errors.New("внешний ресурс недоступен")

// Status — код ответа для ошибки.
//
//	400 InvalidInput      — запрос не соответствует DTO или типу параметра
//	401 Unauthenticated   — нет участника
//	403 ActorNotAllowed   — участнику команда не разрешена
//	403 OperationDisabled — команду запретила настройка (Policy)
//	404 NotFound
//	409 Conflict          — агрегат изменён одновременно другим запросом
//	412 PreconditionFailed — If-Match не совпал с версией: клиент видел устаревшие данные
//	422 <ошибка модели>   — бизнес-правило отказало (@error)
//	499 ClientClosedRequest — клиент оборвал запрос (ушёл со страницы): не сбой сервиса, в журнал — без ERROR (как у nginx)
//	500                   — ячейка не решена, нет ветки, нарушен инвариант: ошибка модели или реализации
//	503 Unavailable       — внешний ресурс не подключён или не отвечает (ErrUnavailable): сбой не сервиса, в журнал — WARN
//	504 Timeout           — истёк срок запроса на стороне сервера (context.DeadlineExceeded): сбой, в журнал — ERROR
func Status(err error) (int, string) {
	switch {
	case errors.Is(err, context.Canceled):
		return StatusClientClosedRequest, "ClientClosedRequest"
	case errors.Is(err, context.DeadlineExceeded):
		return http.StatusGatewayTimeout, "Timeout"
	case errors.Is(err, ErrUnavailable):
		return http.StatusServiceUnavailable, "Unavailable"
	}
	var in *InputError
	if errors.As(err, &in) {
		return http.StatusBadRequest, ErrInvalidInput.Code
	}
	var own interface{ HTTPStatus() (int, string) } // ошибка пакета рантайма, который знает свой код (filert)
	if errors.As(err, &own) {
		return own.HTTPStatus()
	}
	var de *DomainError
	if !errors.As(err, &de) {
		return http.StatusInternalServerError, "Internal"
	}
	switch de.Code { // по коду, а не указателю: ошибка могла прийти по сети
	case ErrInvalidInput.Code:
		return http.StatusBadRequest, de.Code
	case ErrUnauthenticated.Code:
		return http.StatusUnauthorized, de.Code
	case ErrActorNotAllowed.Code, ErrOperationDisabled.Code:
		return http.StatusForbidden, de.Code
	case ErrNotFound.Code:
		return http.StatusNotFound, de.Code
	case ErrConflict.Code, ErrAlreadyExists.Code, ErrRepeatUnclear.Code:
		return http.StatusConflict, de.Code
	case ErrPreconditionFailed.Code:
		return http.StatusPreconditionFailed, de.Code
	case ErrNotDecided.Code, ErrNoBranch.Code:
		return http.StatusInternalServerError, de.Code
	}
	return http.StatusUnprocessableEntity, de.Code
}

// ErrorBody — тело ответа с ошибкой.
type ErrorBody struct {
	Error  string `json:"error"`
	Field  string `json:"field,omitempty"`
	Reason string `json:"reason,omitempty"` // причина неверного запроса (specrt.Messages): клиент показывает свой текст
	Detail string `json:"detail,omitempty"`
}

func WriteError(w http.ResponseWriter, err error) {
	code, name := Status(err)
	body := ErrorBody{Error: name}
	var why interface{ HTTPDetail() string } // ошибка пакета рантайма с пояснением для клиента (filert)
	if errors.As(err, &why) {
		body.Detail = why.HTTPDetail()
	}
	if de := (*DomainError)(nil); errors.As(err, &de) {
		body.Detail = de.Detail
	}
	var in *InputError
	if errors.As(err, &in) {
		body.Field, body.Reason, body.Detail = in.Field, in.Reason, in.Detail
	}
	switch code {
	case http.StatusInternalServerError:
		body.Detail = fmt.Sprint(err)          // прототип: внутренняя ошибка видна клиенту
		slog.Error("ответ 500", "ошибка", err) // причина — в журнал сервиса (и у чтений)
	case http.StatusGatewayTimeout:
		slog.Error("ответ 504: истёк срок запроса", "ошибка", err)
	case http.StatusServiceUnavailable:
		slog.Warn("ответ 503: внешний ресурс недоступен", "ошибка", err)
	case StatusClientClosedRequest:
		slog.Info("запрос оборван клиентом (499)", "ошибка", err) // ушёл со страницы: не сбой сервиса
	}
	w.Header().Del("Location") // запись прочитать не дали: её адрес — тоже ответ
	WriteJSON(w, code, body)
}

func WriteJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

// ---------- версии: ETag / If-Match ----------

// ETag — версия агрегата как сильный ETag: "3".
func ETag(version int64) string { return `"` + strconv.FormatInt(version, 10) + `"` }

// IfMatch — условие из заголовка If-Match. Нет заголовка или "*" — без условия.
func IfMatch(r *http.Request) ([]CallOpt, error) {
	h := strings.TrimSpace(r.Header.Get("If-Match"))
	if h == "" || h == "*" {
		return nil, nil
	}
	s, ok := strings.CutPrefix(h, `"`)
	s, ok2 := strings.CutSuffix(s, `"`)
	v, err := strconv.ParseInt(s, 10, 64)
	if !ok || !ok2 || err != nil {
		return nil, Invalid("If-Match", "ifMatch")
	}
	return []CallOpt{IfVersion(v)}, nil
}

// QueryParams — параметры представления из строки запроса: каждое по одному разу, неизвестные — ошибка.
type QueryParams struct {
	v    url.Values
	used map[string]bool
}

// Query начинает разбор параметров запроса. После чтения вызовите Done.
func Query(r *http.Request) *QueryParams {
	return &QueryParams{v: r.URL.Query(), used: map[string]bool{}}
}

// RequiredParam читает обязательный параметр и сохраняет ошибку формата или повтора.
func RequiredParam[T any](name string, read func(string) (*T, error)) (T, error) {
	value, err := read(name)
	if err != nil {
		var zero T
		return zero, err
	}
	return Required(name, value)
}

// Page читает курсор и размер страницы. Сортировку принимает только для @sortable.
// Отсутствующий limit оставляет выбор размера сервису, явный ноль недопустим.
func (q *QueryParams) Page(maxSize int64, sortable bool) (Page, error) {
	var page Page
	after, err := q.String("after")
	if err != nil {
		return page, err
	}
	page.After = Deref(after)
	limit, err := q.Int("limit")
	if err != nil {
		return page, err
	}
	if limit != nil {
		if *limit < 1 {
			return page, Invalid("limit", "limitMin")
		}
		page.Limit = int(min(*limit, maxSize))
	}
	if sortable {
		order, err := q.String("sort")
		if err != nil {
			return page, err
		}
		page.Sort = Deref(order)
	}
	return page, nil
}

// String — значение параметра; nil — его нет.
func (q *QueryParams) String(name string) (*string, error) {
	q.used[name] = true
	vs, ok := q.v[name]
	if !ok {
		return nil, nil
	}
	if len(vs) != 1 {
		return nil, Invalid(name, "single")
	}
	return &vs[0], nil
}

// Strings — список через запятую и/или повтором. name[] — повтором без разбора
// значений (включая запятые, пробелы и пустые строки). Смешение отклонит Done.
func (q *QueryParams) Strings(name string) []string {
	if _, csv := q.v[name]; !csv {
		if values, exact := q.v[name+"[]"]; exact {
			q.used[name+"[]"] = true
			return values
		}
	}
	q.used[name] = true
	var out []string
	for _, v := range q.v[name] {
		for _, x := range strings.Split(v, ",") {
			if x = strings.TrimSpace(x); x != "" {
				out = append(out, x)
			}
		}
	}
	return out
}

// Int читает одно целое число, при отсутствии параметра возвращает nil.
func (q *QueryParams) Int(name string) (*int64, error) {
	s, err := q.String(name)
	if s == nil || err != nil {
		return nil, err
	}
	n, err := strconv.ParseInt(*s, 10, 64)
	if err != nil {
		return nil, Invalid(name, "int")
	}
	return &n, nil
}

// Bool — true/false; нет параметра — false.
func (q *QueryParams) Bool(name string) (bool, error) {
	s, err := q.String(name)
	if s == nil || err != nil {
		return false, err
	}
	b, err := strconv.ParseBool(*s)
	if err != nil {
		return false, Invalid(name, "bool")
	}
	return b, nil
}

// OptBool — необязательный true/false: нет параметра — nil (в CEL — has(input.x) ложно).
func (q *QueryParams) OptBool(name string) (*bool, error) {
	s, err := q.String(name)
	if s == nil || err != nil {
		return nil, err
	}
	b, err := strconv.ParseBool(*s)
	if err != nil {
		return nil, Invalid(name, "bool")
	}
	return &b, nil
}

// Done — ошибка, если в запросе есть параметры, которых нет у представления.
func (q *QueryParams) Done() error {
	for _, k := range slices.Sorted(maps.Keys(q.v)) {
		if !q.used[k] {
			return Invalid(k, "unknownParam")
		}
	}
	return nil
}

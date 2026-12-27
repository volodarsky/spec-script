// Package authrt — вход в сервис по схемам профиля (api.auth): кто выполняет запрос.
//
//   - oidc — токен JWT в заголовке Authorization: Bearer: подпись по ключам издателя (OpenID Connect discovery, JWKS),
//     издатель, аудитория, срок. С login — ещё и вход через сервис: /auth/<схема>/login → провайдер → /auth/<схема>/callback,
//     токены хранятся на сервере (SessionStore), браузер держит только cookie сессии; истёкший токен обновляется.
//   - oauth2 — непрозрачный токен: проверка у сервера авторизации (introspection, RFC 7662).
//   - headers — роль и id из заголовков X-Actor / X-Actor-Id без проверки: только для разработки.
//
// Кто это в модели (id участника и роли) по claims решает Resolve схемы — его генерирует specscript по профилю
// (claim, представление модели, поле участника) или задаёт проект.
package authrt

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"specdev/specscript/specrt"
)

// Kind — вид схемы входа.
const (
	OIDC    = "oidc"
	OAuth2  = "oauth2"
	Headers = "headers"
)

// Identity — кто выполняет запрос: схема, id участника модели и его роли (одна выбирается под операцию).
type Identity struct {
	Scheme string   `json:"scheme"`
	ID     string   `json:"id"`
	Roles  []string `json:"roles"`
}

// Resolve — участник по claims проверенного токена (или ответа introspection). Нет такого участника — ошибка
// (specrt.ErrUnauthenticated — 401; specrt.ErrActorNotAllowed — 403).
type Resolve func(ctx context.Context, c Claims) (Identity, error)

// Login — вход через сервис (authorization code + PKCE): клиент OIDC у провайдера.
type Login struct {
	ClientID     string
	ClientSecret string        // пусто — публичный клиент (только PKCE)
	RedirectURL  string        // https://<сервис>/auth/<схема>/callback — как зарегистрирован у провайдера
	Scopes       []string      // по умолчанию openid profile email
	Cookie       string        // имя cookie сессии; по умолчанию <схема>_session
	TTL          time.Duration // сколько живёт сессия без повторного входа; по умолчанию 12 ч
}

// Scheme — одна схема входа.
type Scheme struct {
	Name string
	Kind string

	Issuer   string // oidc: https://kc.example/realms/clinic
	Audience string // oidc: ожидаемый aud токена; пусто — не проверяется
	Login    *Login // oidc: вход через сервис (сессия в cookie)

	IntrospectURL string // oauth2: адрес introspection
	ClientID      string // oauth2: учётная запись сервиса для introspection
	ClientSecret  string

	Roles []string // headers: какие роли можно указать в X-Actor

	Resolve Resolve
}

// Authenticator — все схемы сервиса. Actor — для api.WithActor; Routes — маршруты входа (если у схем есть Login).
type Authenticator struct {
	Schemes    []*Scheme
	Sessions   SessionStore     // нужен, если у схемы есть Login; по умолчанию — в памяти процесса
	HTTP       *http.Client     // запросы к провайдеру; по умолчанию http.DefaultClient
	RoleHeader string           // заголовок выбора роли у участника с несколькими ролями; по умолчанию X-Actor-Role
	Now        func() time.Time // для тестов
	Skipped    []string         // схемы профиля, выключенные при сборке (не задан адрес провайдера) — для лога
	Base       string           // префикс маршрутов /auth/… (api.basePath): /api/v1/auth/staff/login

	once      sync.Once
	mu        sync.Mutex
	providers map[string]*provider
}

// Actor — участник запроса и роль под операцию: allowed — роли, которым она разрешена (@by).
// Несколько ролей — выбирает заголовок RoleHeader, иначе первая разрешённая в порядке ролей участника.
func (a *Authenticator) Actor(r *http.Request, allowed []string) (role, id string, err error) {
	who, err := a.Identify(r)
	if err != nil {
		return "", "", err
	}
	if want := r.Header.Get(a.roleHeader()); want != "" {
		if !slices.Contains(who.Roles, want) {
			return "", "", &specrt.DomainError{Code: specrt.ErrActorNotAllowed.Code, Detail: "у участника нет роли " + want}
		}
		return want, who.ID, nil
	}
	for _, r := range who.Roles {
		if len(allowed) == 0 || slices.Contains(allowed, r) {
			return r, who.ID, nil
		}
	}
	if len(who.Roles) == 0 {
		return "", "", &specrt.DomainError{Code: specrt.ErrActorNotAllowed.Code, Detail: "у участника нет ролей"}
	}
	return who.Roles[0], who.ID, nil // роль не из allowed — отказ 403 даст сервис по @by
}

// Identify — кто выполняет запрос: Bearer-токен, cookie сессии или (схема headers) заголовки.
func (a *Authenticator) Identify(r *http.Request) (Identity, error) {
	a.init()
	ctx := r.Context()
	if tok, ok := bearer(r); ok {
		return a.bearer(ctx, tok)
	}
	for _, s := range a.Schemes {
		if s.Kind != OIDC || s.Login == nil {
			continue
		}
		c, err := r.Cookie(s.Login.Cookie)
		if err != nil || c.Value == "" {
			continue
		}
		if !sameOrigin(r) {
			return Identity{}, unauth("запрос с другого сайта с cookie сессии")
		}
		return a.session(ctx, s, c.Value)
	}
	for _, s := range a.Schemes {
		if s.Kind == Headers && r.Header.Get(specrt.ActorHeader) != "" {
			role := r.Header.Get(specrt.ActorHeader)
			if !slices.Contains(s.Roles, role) {
				return Identity{}, unauth("роль " + role + " не из " + strings.Join(s.Roles, ", "))
			}
			return Identity{Scheme: s.Name, ID: r.Header.Get(specrt.ActorIDHeader), Roles: []string{role}}, nil
		}
	}
	return Identity{}, specrt.ErrUnauthenticated
}

// bearer: JWT — схема oidc по издателю (iss); иначе — introspection у схем oauth2 по очереди.
func (a *Authenticator) bearer(ctx context.Context, tok string) (Identity, error) {
	if iss := unverifiedIssuer(tok); iss != "" {
		for _, s := range a.Schemes {
			if s.Kind == OIDC && strings.TrimRight(s.Issuer, "/") == strings.TrimRight(iss, "/") {
				c, err := a.verify(ctx, s, tok, s.Audience)
				if err != nil {
					return Identity{}, err
				}
				return a.resolve(ctx, s, c)
			}
		}
	}
	for _, s := range a.Schemes {
		if s.Kind != OAuth2 {
			continue
		}
		c, active, err := a.introspect(ctx, s, tok)
		if err != nil {
			return Identity{}, err
		}
		if active {
			return a.resolve(ctx, s, c)
		}
	}
	return Identity{}, unauth("токен не принят ни одной схемой")
}

func (a *Authenticator) resolve(ctx context.Context, s *Scheme, c Claims) (Identity, error) {
	if s.Resolve == nil {
		return Identity{}, errors.New("authrt: у схемы " + s.Name + " нет Resolve")
	}
	who, err := s.Resolve(ctx, c)
	if err != nil {
		return Identity{}, err
	}
	who.Scheme = s.Name
	if who.ID == "" {
		return Identity{}, unauth("в токене нет id участника")
	}
	return who, nil
}

func (a *Authenticator) init() {
	a.once.Do(func() {
		if a.Sessions == nil {
			a.Sessions = NewMemSessions()
		}
		for _, s := range a.Schemes {
			if s.Login != nil && s.Login.Cookie == "" {
				s.Login.Cookie = s.Name + "_session"
			}
		}
	})
}

func (a *Authenticator) client() *http.Client {
	if a.HTTP != nil {
		return a.HTTP
	}
	return http.DefaultClient
}

func (a *Authenticator) now() time.Time {
	if a.Now != nil {
		return a.Now()
	}
	return time.Now()
}

func (a *Authenticator) roleHeader() string {
	if a.RoleHeader != "" {
		return a.RoleHeader
	}
	return "X-Actor-Role"
}

func unauth(why string) error { return Unauthenticated(why) }

// Unauthenticated — нет участника (401) с пояснением: для Resolve.
func Unauthenticated(why string) error {
	return &specrt.DomainError{Code: specrt.ErrUnauthenticated.Code, Detail: why}
}

// Forbidden — участник есть, но в сервисе ему нельзя ничего (403) с пояснением: для Resolve.
func Forbidden(why string) error {
	return &specrt.DomainError{Code: specrt.ErrActorNotAllowed.Code, Detail: why}
}

// Ordered — роли без повторов в порядке ролей модели (order): от него зависит роль по умолчанию (Actor).
func Ordered(roles, order []string) []string {
	out := []string{}
	for _, r := range order {
		if slices.Contains(roles, r) {
			out = append(out, r)
		}
	}
	return out
}

// Unique — без повторов, в прежнем порядке.
func Unique(xs []string) []string {
	out := make([]string, 0, len(xs))
	for _, x := range xs {
		if !slices.Contains(out, x) {
			out = append(out, x)
		}
	}
	return out
}

func bearer(r *http.Request) (string, bool) {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
		return strings.TrimSpace(h[7:]), true
	}
	return "", false
}

// издатель из JWT без проверки — только чтобы выбрать схему; проверяет затем verify
func unverifiedIssuer(tok string) string {
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return ""
	}
	b, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return ""
	}
	var c struct {
		Iss string `json:"iss"`
	}
	if json.Unmarshal(b, &c) != nil {
		return ""
	}
	return c.Iss
}

// cookie сессии отправляется браузером и с чужих сайтов: изменяющий запрос — только со своего (Origin/Referer = Host)
func sameOrigin(r *http.Request) bool {
	if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
		return true
	}
	src := r.Header.Get("Origin")
	if src == "" {
		src = r.Header.Get("Referer")
	}
	if src == "" {
		return r.Header.Get("Sec-Fetch-Site") != "cross-site"
	}
	u, err := url.Parse(src)
	return err == nil && u.Host == r.Host
}

package authrt

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"

	"specdev/specscript/specrt"
)

// fakeIdP — провайдер OIDC для тестов: discovery, JWKS, token (code и refresh), introspection, выход.
type fakeIdP struct {
	*httptest.Server
	key     *rsa.PrivateKey
	now     func() time.Time
	mu      sync.Mutex
	codes   map[string]string // код -> nonce
	refresh map[string]bool   // действующие refresh-токены
	roles   []string
	refused int // сколько раз провайдер отказал в обновлении
}

func newIdP(t *testing.T, now func() time.Time) *fakeIdP {
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	p := &fakeIdP{key: k, now: now, codes: map[string]string{}, refresh: map[string]bool{}, roles: []string{"vet"}}
	mux := http.NewServeMux()
	p.Server = httptest.NewServer(mux)
	t.Cleanup(p.Close)
	mux.HandleFunc("GET /.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"issuer": p.URL, "authorization_endpoint": p.URL + "/auth", "token_endpoint": p.URL + "/token",
			"jwks_uri": p.URL + "/keys", "end_session_endpoint": p.URL + "/logout", "id_token_signing_alg_values_supported": []string{"RS256"}})
	})
	mux.HandleFunc("GET /keys", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: &p.key.PublicKey, KeyID: "k1", Algorithm: "RS256", Use: "sig"}}})
	})
	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		p.mu.Lock()
		defer p.mu.Unlock()
		var nonce string
		switch r.Form.Get("grant_type") {
		case "authorization_code":
			n, ok := p.codes[r.Form.Get("code")]
			if !ok || r.Form.Get("code_verifier") == "" {
				w.WriteHeader(http.StatusBadRequest)
				_, _ = w.Write([]byte(`{"error":"invalid_grant"}`))
				return
			}
			delete(p.codes, r.Form.Get("code"))
			nonce = n
		case "refresh_token":
			if !p.refresh[r.Form.Get("refresh_token")] {
				p.refused++
				w.WriteHeader(http.StatusBadRequest)
				_, _ = w.Write([]byte(`{"error":"invalid_grant"}`))
				return
			}
		}
		rt := "r-" + random()
		p.refresh[rt] = true
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"access_token": p.token(t, map[string]any{"aud": "account", "realm_access": map[string]any{"roles": p.roles}}, 5*time.Minute),
			"id_token": p.token(t, map[string]any{"aud": "web", "nonce": nonce}, 5*time.Minute), "refresh_token": rt, "token_type": "Bearer", "expires_in": 300})
	})
	mux.HandleFunc("POST /introspect", func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		if u, pw, _ := r.BasicAuth(); u != "api" || pw != "secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		active := r.Form.Get("token") == "opaque-ok"
		_ = json.NewEncoder(w).Encode(map[string]any{"active": active, "client_id": "billing", "scope": "events"})
	})
	return p
}

// token — подписанный JWT этого провайдера: sub e-1, срок ttl от p.now.
func (p *fakeIdP) token(t *testing.T, extra map[string]any, ttl time.Duration) string {
	return p.sign(t, p.key, extra, ttl)
}

func (p *fakeIdP) sign(t *testing.T, key *rsa.PrivateKey, extra map[string]any, ttl time.Duration) string {
	sig, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: key}, (&jose.SignerOptions{}).WithHeader("kid", "k1").WithType("JWT"))
	if err != nil {
		t.Fatal(err)
	}
	c := map[string]any{"iss": p.URL, "sub": "u-1", "preferred_username": "1001", "iat": p.now().Unix(), "exp": p.now().Add(ttl).Unix()}
	for k, v := range extra {
		c[k] = v
	}
	b, _ := json.Marshal(c)
	o, err := sig.Sign(b)
	if err != nil {
		t.Fatal(err)
	}
	s, _ := o.CompactSerialize()
	return s
}

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func setup(t *testing.T) (*Authenticator, *fakeIdP, *clock) {
	ck := &clock{t: time.Now()}
	p := newIdP(t, ck.now)
	staff := func(_ context.Context, c Claims) (Identity, error) {
		roles := MapRoles(c.Strings("realm_access.roles"), map[string]string{"vet": "Vet", "admin": "Admin"}, []string{"Vet", "Admin"})
		return Identity{ID: c.String("preferred_username"), Roles: roles}, nil
	}
	a := &Authenticator{Now: ck.now, Schemes: []*Scheme{
		{Name: "staff", Kind: OIDC, Issuer: p.URL, Audience: "vetclinic", Resolve: staff,
			Login: &Login{ClientID: "web", RedirectURL: "http://svc/auth/staff/callback"}},
		{Name: "service", Kind: OAuth2, IntrospectURL: p.URL + "/introspect", ClientID: "api", ClientSecret: "secret",
			Resolve: func(_ context.Context, c Claims) (Identity, error) {
				return Identity{ID: c.String("client_id"), Roles: []string{"System"}}, nil
			}},
		{Name: "dev", Kind: Headers, Roles: []string{"Owner", "Vet"}},
	}}
	return a, p, ck
}

func req(method, target string, h map[string]string) *http.Request {
	r := httptest.NewRequest(method, target, nil)
	for k, v := range h {
		r.Header.Set(k, v)
	}
	return r
}

func code(err error) string {
	var de *specrt.DomainError
	if errors.As(err, &de) {
		return de.Code
	}
	if err == nil {
		return ""
	}
	return "error: " + err.Error()
}

func TestBearer(t *testing.T) {
	a, p, ck := setup(t)
	auth := func(tok string) (Identity, error) {
		return a.Identify(req("GET", "/x", map[string]string{"Authorization": "Bearer " + tok}))
	}
	ok := p.token(t, map[string]any{"aud": "vetclinic", "realm_access": map[string]any{"roles": []string{"vet", "admin", "other"}}}, time.Minute)
	who, err := auth(ok)
	if err != nil || who.ID != "1001" || strings.Join(who.Roles, ",") != "Vet,Admin" || who.Scheme != "staff" {
		t.Fatalf("верный токен: %+v %v", who, err)
	}
	if _, err := auth(p.token(t, map[string]any{"aud": "other"}, time.Minute)); code(err) != "Unauthenticated" {
		t.Errorf("чужая аудитория: %v", err)
	}
	other, _ := rsa.GenerateKey(rand.Reader, 2048)
	if _, err := auth(p.sign(t, other, map[string]any{"aud": "vetclinic"}, time.Minute)); code(err) != "Unauthenticated" {
		t.Errorf("подпись чужим ключом: %v", err)
	}
	ck.t = ck.t.Add(2 * time.Minute)
	if _, err := auth(ok); code(err) != "Unauthenticated" || !strings.Contains(err.Error(), "срок") {
		t.Errorf("истёкший токен: %v", err)
	}
	if _, err := auth("opaque-bad"); code(err) != "Unauthenticated" {
		t.Errorf("неактивный непрозрачный токен: %v", err)
	}
	if who, err := auth("opaque-ok"); err != nil || who.ID != "billing" || who.Roles[0] != "System" || who.Scheme != "service" {
		t.Errorf("introspection: %+v %v", who, err)
	}
	if _, err := a.Identify(req("GET", "/x", nil)); code(err) != "Unauthenticated" {
		t.Errorf("без входа: %v", err)
	}
}

func TestHeadersAndRole(t *testing.T) {
	a, p, _ := setup(t)
	if role, id, err := a.Actor(req("GET", "/x", map[string]string{"X-Actor": "Owner", "X-Actor-Id": "owner_1"}), nil); err != nil || role != "Owner" || id != "owner_1" {
		t.Errorf("заголовки: %s %s %v", role, id, err)
	}
	if _, err := a.Identify(req("GET", "/x", map[string]string{"X-Actor": "Admin"})); code(err) != "Unauthenticated" {
		t.Errorf("роль не из схемы headers: %v", err)
	}
	h := map[string]string{"Authorization": "Bearer " + p.token(t, map[string]any{"aud": "vetclinic", "realm_access": map[string]any{"roles": []string{"vet", "admin"}}}, time.Minute)}
	if role, _, _ := a.Actor(req("GET", "/x", h), []string{"Admin"}); role != "Admin" {
		t.Errorf("роль под операцию: %s", role)
	}
	if role, _, _ := a.Actor(req("GET", "/x", h), nil); role != "Vet" {
		t.Errorf("первая роль: %s", role)
	}
	h["X-Actor-Role"] = "Admin"
	if role, _, _ := a.Actor(req("GET", "/x", h), []string{"Vet", "Admin"}); role != "Admin" {
		t.Errorf("роль из заголовка: %s", role)
	}
	h["X-Actor-Role"] = "Owner"
	if _, _, err := a.Actor(req("GET", "/x", h), nil); code(err) != "ActorNotAllowed" {
		t.Errorf("чужая роль в заголовке: %v", err)
	}
}

func TestLoginFlow(t *testing.T) {
	a, p, ck := setup(t)
	mux := http.NewServeMux()
	a.Routes(mux)
	do := func(r *http.Request, cookies ...*http.Cookie) *httptest.ResponseRecorder {
		for _, c := range cookies {
			r.AddCookie(c)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		return w
	}
	cookieOf := func(w *httptest.ResponseRecorder, name string) *http.Cookie {
		for _, c := range w.Result().Cookies() {
			if c.Name == name {
				return c
			}
		}
		return nil
	}

	// 1. вход: на провайдера с state, PKCE и nonce; return — только свой путь
	w := do(req("GET", "/auth/staff/login?return=//evil.example/x", nil))
	if w.Code != http.StatusFound {
		t.Fatalf("login: %d %s", w.Code, w.Body)
	}
	loc, _ := url.Parse(w.Header().Get("Location"))
	q := loc.Query()
	if !strings.HasPrefix(loc.String(), p.URL+"/auth") || q.Get("code_challenge") == "" || q.Get("code_challenge_method") != "S256" || q.Get("nonce") == "" {
		t.Fatalf("адрес входа: %s", loc)
	}
	st := cookieOf(w, "staff_session_state")
	p.codes["c-1"] = q.Get("nonce")

	// 2. чужой state — отказ
	if w := do(req("GET", "/auth/staff/callback?code=c-1&state=bad", nil), st); w.Code != http.StatusBadRequest {
		t.Errorf("подменённый state: %d", w.Code)
	}
	// 3. callback: сессия и переход на "/" (return был чужим)
	w = do(req("GET", "/auth/staff/callback?code=c-1&state="+q.Get("state"), nil), st)
	if w.Code != http.StatusFound || w.Header().Get("Location") != "/" {
		t.Fatalf("callback: %d %s %s", w.Code, w.Header().Get("Location"), w.Body)
	}
	sc := cookieOf(w, "staff_session")
	if sc == nil || !sc.HttpOnly || sc.SameSite != http.SameSiteLaxMode {
		t.Fatalf("cookie сессии: %+v", sc)
	}

	// 4. запрос с cookie — участник из токенов сессии
	who := func() (Identity, error) { r := req("GET", "/x", nil); r.AddCookie(sc); return a.Identify(r) }
	if got, err := who(); err != nil || got.ID != "1001" || got.Roles[0] != "Vet" {
		t.Fatalf("сессия: %+v %v", got, err)
	}
	// изменяющий запрос с чужого сайта с cookie — отказ
	r := req("POST", "http://svc/x", map[string]string{"Origin": "https://evil.example"})
	r.AddCookie(sc)
	if _, err := a.Identify(r); code(err) != "Unauthenticated" {
		t.Errorf("POST с чужого сайта: %v", err)
	}

	// 5. access-токен истёк — обновляется refresh-токеном, роли — новые
	p.roles = []string{"admin"}
	ck.t = ck.t.Add(10 * time.Minute)
	if got, err := who(); err != nil || got.Roles[0] != "Admin" {
		t.Fatalf("после обновления: %+v %v", got, err)
	}
	// провайдер отозвал вход — сессия закрыта
	p.mu.Lock()
	p.refresh = map[string]bool{}
	p.mu.Unlock()
	ck.t = ck.t.Add(10 * time.Minute)
	if _, err := who(); code(err) != "Unauthenticated" || p.refused == 0 {
		t.Fatalf("отозванный вход: %v (отказов %d)", err, p.refused)
	}

	// 6. новый вход и выход: сессии нет, ссылка на выход у провайдера
	w = do(req("GET", "/auth/staff/login?return=/visits", nil))
	loc, _ = url.Parse(w.Header().Get("Location"))
	st, q = cookieOf(w, "staff_session_state"), loc.Query()
	p.codes["c-2"] = q.Get("nonce")
	w = do(req("GET", "/auth/staff/callback?code=c-2&state="+q.Get("state"), nil), st)
	if w.Header().Get("Location") != "/visits" {
		t.Fatalf("return: %s", w.Header().Get("Location"))
	}
	sc = cookieOf(w, "staff_session")
	w = do(req("GET", "/auth/me", nil), sc)
	if !strings.Contains(w.Body.String(), `"id":"1001"`) {
		t.Errorf("/auth/me: %s", w.Body)
	}
	w = do(req("POST", "http://svc/auth/logout", map[string]string{"Origin": "http://svc"}), sc)
	if !strings.Contains(w.Body.String(), p.URL+"/logout?") {
		t.Errorf("logout: %d %s", w.Code, w.Body)
	}
	if _, err := who(); code(err) != "Unauthenticated" {
		t.Errorf("после выхода: %v", err)
	}
	// код использован повторно — провайдер отказывает
	if w := do(req("GET", "/auth/staff/callback?code=c-2&state="+q.Get("state"), nil), st); w.Code < 400 {
		t.Errorf("повторный callback: %d", w.Code)
	}
}

func TestClaims(t *testing.T) {
	c := Claims{"realm_access": map[string]any{"roles": []any{"vet", 1}}, "scope": "a b", "n": float64(42)}
	if got := c.Strings("realm_access.roles"); len(got) != 1 || got[0] != "vet" {
		t.Errorf("roles: %v", got)
	}
	if got := c.Strings("scope"); len(got) != 2 {
		t.Errorf("scope: %v", got)
	}
	if c.String("n") != "42" || c.String("missing.x") != "" {
		t.Errorf("String: %q", c.String("n"))
	}
	if got := MapRoles([]string{"admin", "vet", "x", "vet"}, map[string]string{"vet": "Vet", "admin": "Admin"}, []string{"Vet", "Admin"}); strings.Join(got, ",") != "Vet,Admin" {
		t.Errorf("MapRoles: %v", got)
	}
	if safeReturn("https://evil") != "/" || safeReturn("/\\evil") != "/" || safeReturn("/a?b=1") != "/a?b=1" {
		t.Error("safeReturn")
	}
}

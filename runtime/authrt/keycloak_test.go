package authrt

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"
)

// Настоящий Keycloak (scripts/keycloak.sh → SPEC_KEYCLOAK_URL): realm, клиент, пользователь с ролью realm — и вход по
// трём путям: токен (oidc), introspection (oauth2), вход через сервис с формой логина Keycloak и обновлением токена.
func TestKeycloak(t *testing.T) {
	base := os.Getenv("SPEC_KEYCLOAK_URL")
	if base == "" {
		t.Skip("нет SPEC_KEYCLOAK_URL (scripts/keycloak.sh)")
	}
	ctx := context.Background()
	realm := fmt.Sprintf("spec%d", time.Now().UnixNano())
	kc := &keycloak{t: t, base: base}
	kc.admin()
	kc.do("POST", "/admin/realms", map[string]any{"realm": realm, "enabled": true, "accessTokenLifespan": 60}, nil)
	t.Cleanup(func() { kc.admin(); kc.do("DELETE", "/admin/realms/"+realm, nil, nil) })
	kc.do("POST", "/admin/realms/"+realm+"/roles", map[string]any{"name": "vetclinic-admin"}, nil)
	const redirect = "http://svc.test/auth/staff/callback"
	kc.do("POST", "/admin/realms/"+realm+"/clients", map[string]any{"clientId": "web", "publicClient": false, "secret": "s3cret",
		"directAccessGrantsEnabled": true, "standardFlowEnabled": true, "redirectUris": []string{redirect}}, nil)
	loc := kc.do("POST", "/admin/realms/"+realm+"/users", map[string]any{"username": "1001", "enabled": true, "email": "anna@example.com",
		"emailVerified": true, "firstName": "Анна", "lastName": "Иванова",
		"credentials": []map[string]any{{"type": "password", "value": "pw", "temporary": false}}}, nil)
	var role map[string]any
	kc.do("GET", "/admin/realms/"+realm+"/roles/vetclinic-admin", nil, &role)
	kc.do("POST", loc[strings.Index(loc, "/admin/"):]+"/role-mappings/realm", []any{role}, nil)

	issuer := base + "/realms/" + realm
	resolve := func(_ context.Context, c Claims) (Identity, error) {
		roles := MapRoles(c.Strings("realm_access.roles"), map[string]string{"vetclinic-admin": "Admin"}, []string{"Admin"})
		return Identity{ID: c.String("preferred_username"), Roles: roles}, nil
	}

	// 1. токен (password grant — только для теста) → схема oidc по издателю
	tok := kc.token(issuer, url.Values{"grant_type": {"password"}, "client_id": {"web"}, "client_secret": {"s3cret"},
		"username": {"1001"}, "password": {"pw"}, "scope": {"openid"}})
	a := &Authenticator{Schemes: []*Scheme{{Name: "staff", Kind: OIDC, Issuer: issuer, Resolve: resolve}}}
	r := httptest.NewRequest("GET", "/x", nil)
	r.Header.Set("Authorization", "Bearer "+tok)
	if who, err := a.Identify(r); err != nil || who.ID != "1001" || len(who.Roles) != 1 || who.Roles[0] != "Admin" {
		t.Fatalf("токен Keycloak: %+v %v", who, err)
	}
	// чужая аудитория (Keycloak по умолчанию ставит aud: account)
	a2 := &Authenticator{Schemes: []*Scheme{{Name: "staff", Kind: OIDC, Issuer: issuer, Audience: "vetclinic-api", Resolve: resolve}}}
	if _, err := a2.Identify(r); code(err) != "Unauthenticated" {
		t.Errorf("чужая аудитория: %v", err)
	}

	// 2. тот же токен — через introspection (схема oauth2)
	a3 := &Authenticator{Schemes: []*Scheme{{Name: "svc", Kind: OAuth2, IntrospectURL: issuer + "/protocol/openid-connect/token/introspect",
		ClientID: "web", ClientSecret: "s3cret", Resolve: resolve}}}
	if who, err := a3.Identify(r); err != nil || who.ID != "1001" {
		t.Fatalf("introspection: %+v %v", who, err)
	}
	r.Header.Set("Authorization", "Bearer not-a-token")
	if _, err := a3.Identify(r); code(err) != "Unauthenticated" {
		t.Errorf("неверный токен через introspection: %v", err)
	}

	// 3. вход через сервис: /auth/staff/login → форма Keycloak → callback → сессия; обновление токена
	svc := &Authenticator{Schemes: []*Scheme{{Name: "staff", Kind: OIDC, Issuer: issuer, Resolve: resolve,
		Login: &Login{ClientID: "web", ClientSecret: "s3cret", RedirectURL: redirect}}}}
	mux := http.NewServeMux()
	svc.Routes(mux)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, httptest.NewRequest("GET", "/auth/staff/login?return=/visits", nil))
	if w.Code != http.StatusFound {
		t.Fatalf("login: %d", w.Code)
	}
	var state *http.Cookie
	for _, c := range w.Result().Cookies() {
		if c.Name == "staff_session_state" {
			state = c
		}
	}
	callback := kc.browserLogin(w.Header().Get("Location"), "1001", "pw")
	cr := httptest.NewRequest("GET", callback, nil)
	cr.AddCookie(state)
	w = httptest.NewRecorder()
	mux.ServeHTTP(w, cr)
	if w.Code != http.StatusFound || w.Header().Get("Location") != "/visits" {
		t.Fatalf("callback: %d %s %s", w.Code, w.Header().Get("Location"), w.Body)
	}
	var sess *http.Cookie
	for _, c := range w.Result().Cookies() {
		if c.Name == "staff_session" {
			sess = c
		}
	}
	who := func() (Identity, error) {
		r := httptest.NewRequest("GET", "/x", nil)
		r.AddCookie(sess)
		return svc.Identify(ctx2(r))
	}
	if got, err := who(); err != nil || got.ID != "1001" || got.Roles[0] != "Admin" {
		t.Fatalf("сессия: %+v %v", got, err)
	}
	// access-токен истёк — сессия обновляет его refresh-токеном у Keycloak (новый токен, та же сессия)
	key := SessionKey(sess.Value)
	st, _ := svc.Sessions.Get(ctx, key)
	old := st.Access
	st.Expiry = time.Now().Add(-time.Minute)
	_ = svc.Sessions.Put(ctx, key, st)
	if got, err := who(); err != nil || got.ID != "1001" {
		t.Fatalf("после обновления токена: %+v %v", got, err)
	}
	if st, _ = svc.Sessions.Get(ctx, key); st.Access == old || !st.Expiry.After(time.Now()) {
		t.Errorf("токен не обновился: %v", st.Expiry)
	}
}

func ctx2(r *http.Request) *http.Request { return r }

type keycloak struct {
	t        *testing.T
	base     string
	adminTok string
}

func (k *keycloak) admin() {
	k.adminTok = k.token(k.base+"/realms/master", url.Values{"grant_type": {"password"}, "client_id": {"admin-cli"}, "username": {"admin"}, "password": {"admin"}})
}

func (k *keycloak) token(issuer string, form url.Values) string {
	k.t.Helper()
	resp, err := http.PostForm(issuer+"/protocol/openid-connect/token", form)
	if err != nil {
		k.t.Fatal(err)
	}
	defer resp.Body.Close()
	var out struct {
		AccessToken string `json:"access_token"`
	}
	b, _ := io.ReadAll(resp.Body)
	if json.Unmarshal(b, &out) != nil || out.AccessToken == "" {
		k.t.Fatalf("токен %s: %d %s", issuer, resp.StatusCode, b)
	}
	return out.AccessToken
}

// do — запрос к Admin API; ответ — Location (для созданного) и JSON в out.
func (k *keycloak) do(method, path string, body, out any) string {
	k.t.Helper()
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, k.base+path, rd)
	req.Header.Set("Authorization", "Bearer "+k.adminTok)
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		k.t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		k.t.Fatalf("%s %s: %d %s", method, path, resp.StatusCode, b)
	}
	if out != nil {
		_ = json.Unmarshal(b, out)
	}
	return resp.Header.Get("Location")
}

var formAction = regexp.MustCompile(`<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"`)

// browserLogin — как браузер: страница входа Keycloak, логин и пароль; результат — адрес callback с кодом.
func (k *keycloak) browserLogin(authURL, user, pass string) string {
	k.t.Helper()
	jar, _ := cookiejar.New(nil)
	cl := &http.Client{Jar: jar, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := cl.Get(authURL)
	if err != nil {
		k.t.Fatal(err)
	}
	page, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	m := formAction.FindSubmatch(page)
	if m == nil {
		k.t.Fatalf("нет формы входа Keycloak: %d %.300s", resp.StatusCode, page)
	}
	resp, err = cl.PostForm(html.UnescapeString(string(m[1])), url.Values{"username": {user}, "password": {pass}})
	if err != nil {
		k.t.Fatal(err)
	}
	resp.Body.Close()
	loc := resp.Header.Get("Location")
	if resp.StatusCode != http.StatusFound || !strings.Contains(loc, "code=") {
		k.t.Fatalf("вход Keycloak: %d %s", resp.StatusCode, loc)
	}
	u, _ := url.Parse(loc)
	return u.RequestURI()
}

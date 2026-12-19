package authrt

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"golang.org/x/oauth2"

	"specdev/specscript/specrt"
)

const pendingTTL = 10 * time.Minute

// Routes — маршруты входа через сервис (у схем oidc с Login):
//
//	GET  /auth/{схема}/login?return=/путь — на страницу входа провайдера (authorization code + PKCE)
//	GET  /auth/{схема}/callback          — провайдер вернул код: сессия, cookie, переход на return
//	POST /auth/logout                    — сессия удалена; ответ { logoutUrl } — выход у провайдера, если он его даёт
//	GET  /auth/me                        — кто вошёл: { scheme, id, roles }
func (a *Authenticator) Routes(mux *http.ServeMux) {
	a.init()
	for _, s := range a.Schemes {
		if s.Kind != OIDC || s.Login == nil {
			continue
		}
		mux.HandleFunc("GET "+a.Base+"/auth/"+s.Name+"/login", func(w http.ResponseWriter, r *http.Request) { a.login(w, r, s) })
		mux.HandleFunc("GET "+a.Base+"/auth/"+s.Name+"/callback", func(w http.ResponseWriter, r *http.Request) { a.callback(w, r, s) })
	}
	mux.HandleFunc("POST "+a.Base+"/auth/logout", a.logout)
	mux.HandleFunc("GET "+a.Base+"/auth/me", func(w http.ResponseWriter, r *http.Request) {
		who, err := a.Identify(r)
		if err != nil {
			specrt.WriteError(w, err)
			return
		}
		specrt.WriteJSON(w, http.StatusOK, who)
	})
}

func (a *Authenticator) login(w http.ResponseWriter, r *http.Request, s *Scheme) {
	pv, err := a.provider(r.Context(), s)
	if err != nil {
		http.Error(w, "провайдер входа недоступен", http.StatusBadGateway)
		return
	}
	state, p := random(), &Pending{Verifier: oauth2.GenerateVerifier(), Nonce: random(), Return: safeReturn(r.URL.Query().Get("return"))}
	if err := a.Sessions.Put(r.Context(), SessionKey(state), &Session{Scheme: s.Name, Until: a.now().Add(pendingTTL), Pending: p}); err != nil {
		specrt.WriteError(w, err)
		return
	}
	http.SetCookie(w, a.cookie(r, s.Login.Cookie+"_state", state, pendingTTL))
	u := a.oauth2Config(pv, s).AuthCodeURL(state, oauth2.S256ChallengeOption(p.Verifier), oauth2.SetAuthURLParam("nonce", p.Nonce))
	http.Redirect(w, r, u, http.StatusFound)
}

func (a *Authenticator) callback(w http.ResponseWriter, r *http.Request, s *Scheme) {
	q := r.URL.Query()
	fail := func(code int, why string) { http.Error(w, "вход не выполнен: "+why, code) }
	if e := q.Get("error"); e != "" {
		fail(http.StatusUnauthorized, e+" "+q.Get("error_description"))
		return
	}
	sc, err := r.Cookie(s.Login.Cookie + "_state")
	state := q.Get("state")
	if err != nil || state == "" || sc.Value != state { // state из cookie — вход начат в этом браузере (защита от подмены)
		fail(http.StatusBadRequest, "state не совпал — начните вход заново")
		return
	}
	http.SetCookie(w, a.cookie(r, s.Login.Cookie+"_state", "", -1))
	pend, err := a.Sessions.Get(r.Context(), SessionKey(state))
	if err != nil || pend == nil || pend.Pending == nil || pend.Scheme != s.Name {
		fail(http.StatusBadRequest, "вход устарел — начните заново")
		return
	}
	_ = a.Sessions.Delete(r.Context(), SessionKey(state))
	pv, err := a.provider(r.Context(), s)
	if err != nil {
		fail(http.StatusBadGateway, "провайдер входа недоступен")
		return
	}
	hc := context.WithValue(r.Context(), oauth2.HTTPClient, a.client())
	tok, err := a.oauth2Config(pv, s).Exchange(hc, q.Get("code"), oauth2.VerifierOption(pend.Pending.Verifier))
	if err != nil {
		fail(http.StatusUnauthorized, "код не принят провайдером")
		return
	}
	c, err := a.tokenClaims(r.Context(), s, tok, nil, pend.Pending.Nonce)
	if err != nil {
		fail(http.StatusUnauthorized, err.Error())
		return
	}
	if _, err := a.resolve(r.Context(), s, c); err != nil { // участника нет — сессию не заводим
		code, _ := specrt.Status(err)
		fail(code, err.Error())
		return
	}
	id, ttl := random(), s.Login.TTL
	if ttl <= 0 {
		ttl = 12 * time.Hour
	}
	sess := &Session{Scheme: s.Name, Access: tok.AccessToken, Refresh: tok.RefreshToken, Expiry: tok.Expiry, Until: a.now().Add(ttl), Claims: c}
	if raw, ok := tok.Extra("id_token").(string); ok {
		sess.IDToken = raw
	}
	if err := a.Sessions.Put(r.Context(), SessionKey(id), sess); err != nil {
		specrt.WriteError(w, err)
		return
	}
	http.SetCookie(w, a.cookie(r, s.Login.Cookie, id, ttl))
	http.Redirect(w, r, pend.Pending.Return, http.StatusFound)
}

// session — участник по cookie: истёкший access-токен обновляется refresh-токеном; не вышло — сессия закрыта (401).
func (a *Authenticator) session(ctx context.Context, s *Scheme, id string) (Identity, error) {
	key := SessionKey(id)
	sess, err := a.Sessions.Get(ctx, key)
	if err != nil {
		return Identity{}, err
	}
	if sess == nil || sess.Pending != nil || sess.Scheme != s.Name {
		return Identity{}, unauth("сессии нет или она истекла — войдите заново")
	}
	if !sess.Expiry.IsZero() && a.now().Add(30*time.Second).After(sess.Expiry) {
		if err := a.refresh(ctx, s, key, sess); err != nil {
			return Identity{}, err
		}
	}
	return a.resolve(ctx, s, sess.Claims)
}

func (a *Authenticator) refresh(ctx context.Context, s *Scheme, key string, sess *Session) error {
	if sess.Refresh == "" {
		_ = a.Sessions.Delete(ctx, key)
		return unauth("срок входа истёк — войдите заново")
	}
	pv, err := a.provider(ctx, s)
	if err != nil {
		return err
	}
	hc := context.WithValue(ctx, oauth2.HTTPClient, a.client())
	tok, err := a.oauth2Config(pv, s).TokenSource(hc, &oauth2.Token{RefreshToken: sess.Refresh, Expiry: time.Unix(1, 0)}).Token()
	if err != nil {
		var re *oauth2.RetrieveError
		if asRetrieve(err, &re) { // провайдер отказал (отозван, истёк) — сессии больше нет
			_ = a.Sessions.Delete(ctx, key)
			return unauth("вход отозван или истёк — войдите заново")
		}
		return err // провайдер недоступен — 500, сессия остаётся
	}
	c, err := a.tokenClaims(ctx, s, tok, sess.Claims, "")
	if err != nil {
		_ = a.Sessions.Delete(ctx, key)
		return err
	}
	sess.Access, sess.Expiry, sess.Claims = tok.AccessToken, tok.Expiry, c
	if tok.RefreshToken != "" {
		sess.Refresh = tok.RefreshToken
	}
	if raw, ok := tok.Extra("id_token").(string); ok {
		sess.IDToken = raw
	}
	return a.Sessions.Put(ctx, key, sess)
}

// tokenClaims — claims сессии: id_token (аудитория — клиент, nonce при входе) и access-токен, если он JWT (в нём роли
// Keycloak: realm_access, resource_access). Токены получены сервисом от провайдера напрямую; подпись всё равно проверяется.
func (a *Authenticator) tokenClaims(ctx context.Context, s *Scheme, tok *oauth2.Token, prev Claims, nonce string) (Claims, error) {
	c := Claims{}
	for k, v := range prev {
		c[k] = v
	}
	if raw, ok := tok.Extra("id_token").(string); ok && raw != "" {
		ic, err := a.verify(ctx, s, raw, s.Login.ClientID)
		if err != nil {
			return nil, err
		}
		if nonce != "" && ic.String("nonce") != nonce {
			return nil, unauth("nonce не совпал")
		}
		for k, v := range ic {
			c[k] = v
		}
	} else if prev == nil {
		return nil, unauth("провайдер не вернул id_token (нужен scope openid)")
	}
	if unverifiedIssuer(tok.AccessToken) != "" {
		ac, err := a.verify(ctx, s, tok.AccessToken, "")
		if err != nil {
			return nil, err
		}
		for k, v := range ac {
			c[k] = v
		}
	}
	return c, nil
}

func (a *Authenticator) logout(w http.ResponseWriter, r *http.Request) {
	a.init()
	out := map[string]string{}
	for _, s := range a.Schemes {
		if s.Kind != OIDC || s.Login == nil {
			continue
		}
		c, err := r.Cookie(s.Login.Cookie)
		if err != nil || c.Value == "" {
			continue
		}
		if !sameOrigin(r) {
			specrt.WriteError(w, unauth("выход с другого сайта"))
			return
		}
		key := SessionKey(c.Value)
		if sess, _ := a.Sessions.Get(r.Context(), key); sess != nil {
			if pv, err := a.provider(r.Context(), s); err == nil && pv.end != "" {
				u := pv.end + "?" + url.Values{"id_token_hint": {sess.IDToken}, "client_id": {s.Login.ClientID}}.Encode()
				out["logoutUrl"] = u
			}
		}
		_ = a.Sessions.Delete(r.Context(), key)
		http.SetCookie(w, a.cookie(r, s.Login.Cookie, "", -1))
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(out)
}

func asRetrieve(err error, re **oauth2.RetrieveError) bool { return errors.As(err, re) }

func (a *Authenticator) cookie(r *http.Request, name, value string, ttl time.Duration) *http.Cookie {
	c := &http.Cookie{Name: name, Value: value, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode,
		Secure: r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"}
	if ttl < 0 {
		c.MaxAge = -1
	} else {
		c.MaxAge = int(ttl.Seconds())
	}
	return c
}

// куда вернуть после входа — только путь этого сервиса (не //чужой.сайт и не https://…): защита от открытого редиректа
func safeReturn(p string) string {
	if p == "" || !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") || strings.HasPrefix(p, "/\\") {
		return "/"
	}
	return p
}

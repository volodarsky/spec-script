package authrt

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

// provider — издатель OIDC: discovery один раз (ключи подписи go-oidc обновляет сам при смене kid).
type provider struct {
	p   *oidc.Provider
	end string // end_session_endpoint — выход у провайдера
	at  time.Time
}

// после неудачного discovery (провайдер недоступен) — повтор не чаще раза в 30 секунд
const retryDiscovery = 30 * time.Second

func (a *Authenticator) provider(ctx context.Context, s *Scheme) (*provider, error) {
	a.mu.Lock()
	if a.providers == nil {
		a.providers = map[string]*provider{}
	}
	pv := a.providers[s.Name]
	a.mu.Unlock()
	if pv != nil && pv.p != nil {
		return pv, nil
	}
	if pv != nil && a.now().Sub(pv.at) < retryDiscovery {
		return nil, fmt.Errorf("authrt: провайдер %s недоступен", s.Issuer)
	}
	p, err := oidc.NewProvider(oidc.ClientContext(context.WithoutCancel(ctx), a.client()), s.Issuer)
	var meta struct {
		End string `json:"end_session_endpoint"`
	}
	if err == nil {
		_ = p.Claims(&meta)
	}
	pv = &provider{p: p, end: meta.End, at: a.now()}
	a.mu.Lock()
	a.providers[s.Name] = pv
	a.mu.Unlock()
	if err != nil {
		return nil, fmt.Errorf("authrt: discovery %s: %w", s.Issuer, err)
	}
	return pv, nil
}

// verify — подпись, издатель, срок и (если задана) аудитория JWT; claims токена.
// Сбой провайдера (не ответил) — ошибка 500, а не 401: токен, может быть, верный.
func (a *Authenticator) verify(ctx context.Context, s *Scheme, tok, audience string) (Claims, error) {
	pv, err := a.provider(ctx, s)
	if err != nil {
		return nil, err
	}
	v := pv.p.Verifier(&oidc.Config{ClientID: audience, SkipClientIDCheck: audience == "", Now: a.now})
	t, err := v.Verify(oidc.ClientContext(ctx, a.client()), tok)
	if err != nil {
		var exp *oidc.TokenExpiredError
		if errors.As(err, &exp) {
			return nil, unauth("срок токена истёк")
		}
		return nil, unauth("токен не прошёл проверку: " + err.Error())
	}
	var c Claims
	if err := t.Claims(&c); err != nil {
		return nil, unauth("claims токена не читаются")
	}
	return c, nil
}

// introspect — RFC 7662: active и claims; неактивный токен — не ошибка (попробовать другую схему).
func (a *Authenticator) introspect(ctx context.Context, s *Scheme, tok string) (Claims, bool, error) {
	form := url.Values{"token": {tok}, "token_type_hint": {"access_token"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.IntrospectURL, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, false, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	if s.ClientID != "" {
		req.SetBasicAuth(url.QueryEscape(s.ClientID), url.QueryEscape(s.ClientSecret))
	}
	resp, err := a.client().Do(req)
	if err != nil {
		return nil, false, fmt.Errorf("authrt: introspection %s: %w", s.Name, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, false, fmt.Errorf("authrt: introspection %s: ответ %d", s.Name, resp.StatusCode)
	}
	var c Claims
	if err := json.NewDecoder(resp.Body).Decode(&c); err != nil {
		return nil, false, fmt.Errorf("authrt: introspection %s: %w", s.Name, err)
	}
	if active, _ := c["active"].(bool); !active {
		return nil, false, nil
	}
	if exp, ok := c["exp"].(float64); ok && a.now().After(time.Unix(int64(exp), 0)) {
		return nil, false, nil
	}
	return c, true, nil
}

// oauth2Config — клиент для входа через сервис.
func (a *Authenticator) oauth2Config(pv *provider, s *Scheme) *oauth2.Config {
	scopes := s.Login.Scopes
	if len(scopes) == 0 {
		scopes = []string{oidc.ScopeOpenID, "profile", "email"}
	}
	return &oauth2.Config{ClientID: s.Login.ClientID, ClientSecret: s.Login.ClientSecret, RedirectURL: s.Login.RedirectURL,
		Endpoint: pv.p.Endpoint(), Scopes: scopes}
}

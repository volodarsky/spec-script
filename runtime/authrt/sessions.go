package authrt

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"sync"
	"time"
)

// Session — вход через сервис: токены провайдера хранятся на сервере, у браузера — только id в cookie.
// Ожидание входа (до callback) — тоже Session: Pending с state, PKCE и nonce.
type Session struct {
	Scheme  string    `json:"scheme"`
	Access  string    `json:"access,omitempty"`
	Refresh string    `json:"refresh,omitempty"`
	IDToken string    `json:"idToken,omitempty"`
	Expiry  time.Time `json:"expiry"` // срок access-токена
	Until   time.Time `json:"until"`  // срок самой сессии (Login.TTL)
	Claims  Claims    `json:"claims,omitempty"`
	Pending *Pending  `json:"pending,omitempty"`
}

// Pending — вход начат, провайдер ещё не вернул код.
type Pending struct {
	Verifier string `json:"verifier"`
	Nonce    string `json:"nonce"`
	Return   string `json:"return"`
}

// SessionStore — где лежат сессии. Ключ — хеш id из cookie (утечка хранилища не даёт войти чужой cookie).
// Get: нет или истекла — nil без ошибки.
type SessionStore interface {
	Get(ctx context.Context, key string) (*Session, error)
	Put(ctx context.Context, key string, s *Session) error
	Delete(ctx context.Context, key string) error
}

// NewMemSessions — сессии в памяти процесса: тесты и один экземпляр сервиса. Несколько экземпляров — pgrt.Sessions.
func NewMemSessions() *MemSessions { return &MemSessions{m: map[string]Session{}} }

type MemSessions struct {
	mu sync.Mutex
	m  map[string]Session
}

func (m *MemSessions) Get(_ context.Context, key string) (*Session, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.m[key]
	if !ok || time.Now().After(s.Until) {
		delete(m.m, key)
		return nil, nil
	}
	return &s, nil
}

func (m *MemSessions) Put(_ context.Context, key string, s *Session) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.m[key] = *s
	return nil
}

func (m *MemSessions) Delete(_ context.Context, key string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.m, key)
	return nil
}

// SessionKey — ключ хранилища по id из cookie.
func SessionKey(id string) string {
	h := sha256.Sum256([]byte(id))
	return hex.EncodeToString(h[:])
}

// случайная строка: 32 байта, base64url
func random() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

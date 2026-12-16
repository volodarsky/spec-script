package authrt

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PgSessions — сессии входа через сервис (SessionStore) в таблице auth_session: общие для всех экземпляров
// сервиса. Ключ — хеш id из cookie; истёкшие строки удаляются при записи.
type PgSessions struct{ DB *pgxpool.Pool }

func (s PgSessions) Get(ctx context.Context, key string) (*Session, error) {
	var data []byte
	err := s.DB.QueryRow(ctx, "SELECT data FROM auth_session WHERE key = $1 AND until > now()", key).Scan(&data)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var x Session
	if err := json.Unmarshal(data, &x); err != nil {
		return nil, err
	}
	return &x, nil
}

func (s PgSessions) Put(ctx context.Context, key string, x *Session) error {
	data, err := json.Marshal(x)
	if err != nil {
		return err
	}
	if _, err := s.DB.Exec(ctx, "DELETE FROM auth_session WHERE until <= now()"); err != nil {
		return err
	}
	_, err = s.DB.Exec(ctx, "INSERT INTO auth_session (key, data, until) VALUES ($1, $2, $3) "+
		"ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, until = EXCLUDED.until", key, data, x.Until)
	return err
}

func (s PgSessions) Delete(ctx context.Context, key string) error {
	_, err := s.DB.Exec(ctx, "DELETE FROM auth_session WHERE key = $1", key)
	return err
}

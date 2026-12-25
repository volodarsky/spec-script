package pgrt

import (
	"errors"

	"github.com/jackc/pgx/v5/pgconn"

	"specdev/specscript/specrt"
)

// Overflow — число вне диапазона в запросе (22003: итог сводки не помещается в bigint) — тем же отказом, что и
// арифметика в Go; остальные ошибки — как есть.
func Overflow(err error, aggregate string) error {
	var pe *pgconn.PgError
	if errors.As(err, &pe) && pe.Code == "22003" {
		return &specrt.InvariantError{Aggregate: aggregate, ID: specrt.Overflow}
	}
	return err
}

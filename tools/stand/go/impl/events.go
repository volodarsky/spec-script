package impl

import (
	"context"
	"errors"

	"specdev/stand/domain"
)

// OnApproved — обработчик события: утверждённый документ регистрирует система. Доставка — хотя бы один раз, второй раз — не сбой.
func OnApproved(svc *domain.Service) func(context.Context, domain.DocApproved) error {
	return func(ctx context.Context, e domain.DocApproved) error {
		_, err := svc.Register(ctx, domain.ActorSystem, e.DocID, domain.RegisterInput{})
		if errors.Is(err, domain.ErrAlreadyRegistered) {
			return nil
		}
		return err
	}
}

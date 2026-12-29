package impl_test

// Расчёт в impl/ (@externalRule с результатом-моделью): степень и округление считает код проекта, представление
// отдаёт его ответ; сбой расчёта — ошибка запроса, без реализации — ErrRulesMissing.

import (
	"context"
	"errors"
	"math"
	"testing"

	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/specscript/specrt"
)

// installments — равные платежи с ежемесячной ставкой в сотых процента; остальные правила здесь не нужны.
type installments struct {
	domain.Rules
	fail error
}

func (r installments) Installment(_ context.Context, p *domain.Payment, amount, rate, months int64, day, at string) (domain.Installment, error) {
	if r.fail != nil {
		return domain.Installment{}, r.fail
	}
	k := float64(rate) / 10000
	monthly := int64(math.Ceil(float64(amount) * k / (1 - math.Pow(1+k, -float64(months)))))
	out := domain.Installment{Monthly: monthly, Method: domain.PayMethodCard, FirstDay: day, ValidUntil: at, Note: &p.ID}
	for n := range months {
		out.Parts = append(out.Parts, domain.InstallmentPart{Number: n + 1, Amount: monthly})
	}
	return out, nil
}

func TestInstallmentCalculatedByImpl(t *testing.T) {
	svc := domain.NewService(domain.NewMemStore(), specrt.DerivedIDs{}, impl.Effects())
	svc.SetPolicy(specrt.AllowAll)
	svc.SetClock(specrt.FixedClock("2026-11-01T10:00:00Z"))
	ctx := context.Background()
	opened, err := svc.OpenPayment(ctx, domain.ActorClerk, domain.OpenPaymentInput{})
	if err != nil {
		t.Fatal(err)
	}
	in := domain.InstallmentOfInput{PaymentID: opened.Created[0].ID, Amount: 100000, Rate: 100, Months: 3}
	if _, err := svc.InstallmentOf(ctx, domain.ActorClerk, in); !errors.Is(err, specrt.ErrRulesMissing) {
		t.Fatalf("нет реализации: %v, нужен ErrRulesMissing", err)
	}
	svc.SetRules(installments{})
	got, err := svc.InstallmentOf(ctx, domain.ActorClerk, in)
	if err != nil {
		t.Fatal(err)
	}
	if got.Monthly != 34003 || len(got.Parts) != 3 || got.FirstDay != "2026-12-01" || got.Note == nil || *got.Note != in.PaymentID {
		t.Fatalf("расчёт: %+v", got)
	}
	down := errors.New("нет связи")
	svc.SetRules(installments{fail: down})
	if _, err := svc.InstallmentOf(ctx, domain.ActorClerk, in); !errors.Is(err, down) {
		t.Fatalf("сбой расчёта: %v", err)
	}
}

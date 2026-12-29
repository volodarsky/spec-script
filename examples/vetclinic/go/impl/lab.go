package impl

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"specdev/specscript/callrt"
	"specdev/specscript/filert"
	"specdev/specscript/specrt"
	"specdev/vetclinic/domain"
	"specdev/vetclinic/pg"
)

// ResultMax — самый большой PDF, который сервис заберёт у лаборатории.
const ResultMax = 20 << 20

// Lab — внешняя лаборатория.
type Lab interface {
	// Submit отправляет заявку. Лаборатория отказала — Reply.Refused, это ответ, а не ошибка. Ошибка до отправки — в обёртке callrt.NotSent;
	// любая другая значит, что заявка могла дойти.
	Submit(ctx context.Context, key, order, test string) (Reply, error)
	// Result — PDF результата; читать можно сколько угодно раз.
	Result(ctx context.Context, id string) (io.ReadCloser, error)
}

// Reply — ответ лаборатории на заявку: номер или причина отказа.
type Reply struct {
	Number  string `json:"number,omitempty"`
	Refused string `json:"refused,omitempty"`
}

// LabDesk отправляет направления в лабораторию и забирает результаты. Экземпляров может быть несколько: заявку отправит один.
type LabDesk struct {
	Svc   *domain.Service
	Files *filert.Uploads
	Lab   Lab
	Calls *callrt.Journal
	Log   *slog.Logger
}

// NewLabDesk: точно не дошедшую заявку сервис повторяет сутки, затем спрашивает врача.
func NewLabDesk(svc *domain.Service, files *filert.Uploads, lab Lab, log *slog.Logger) *LabDesk {
	return &LabDesk{Svc: svc, Files: files, Lab: lab, Log: log, Calls: &callrt.Journal{DB: files.DB, Kind: "lab-order", Limit: 24 * time.Hour}}
}

// Run — обход раз в every, пока не отменят ctx.
func (d *LabDesk) Run(ctx context.Context, every time.Duration) error {
	for {
		if err := d.Once(ctx); err != nil && ctx.Err() == nil {
			d.Log.Error("лаборатория", "err", err)
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(every):
		}
	}
}

// Once — один обход: ответы, которые запись ещё не приняла, новые заявки, готовые результаты. Сбой одной записи остальным не мешает.
func (d *LabDesk) Once(ctx context.Context) error {
	pending, err := d.Calls.Pending(ctx)
	errs := []error{err}
	for _, r := range pending {
		errs = append(errs, d.finish(ctx, r.Ticket()))
	}
	send, err := d.Svc.LabOrdersToSend(ctx, domain.ActorSystem, domain.LabOrdersToSendInput{})
	errs = append(errs, err)
	for _, x := range send {
		if err := d.send(ctx, x.ID); err != nil {
			errs = append(errs, fmt.Errorf("заявка %s: %w", x.ID, err))
		}
	}
	fetch, err := d.Svc.LabResultsToFetch(ctx, domain.ActorSystem, domain.LabResultsToFetchInput{})
	errs = append(errs, err)
	for _, x := range fetch {
		if err := d.fetch(ctx, x.ID, *x.ResultID); err != nil {
			errs = append(errs, fmt.Errorf("результат %s: %w", x.ID, err))
		}
	}
	return errors.Join(errs...)
}

func (d *LabDesk) send(ctx context.Context, id string) error {
	var t callrt.Ticket
	var test string
	err := d.Svc.UOW.Do(ctx, func(st domain.Store) error {
		x, err := st.LabOrders().Get(ctx, id)
		if err != nil || x.Status != domain.LabOrderStatusWaiting { // отменили, пока шёл обход
			return err
		}
		test = x.ServiceCode
		t, err = d.Calls.Begin(ctx, pg.Tx(st), id, "") // «неизвестно» снова становится «ждёт отправки» только решением человека: само оно и есть решение
		return err
	})
	if err == nil && t.Step == callrt.Send {
		t, err = d.Calls.Run(ctx, t, func(ctx context.Context) (string, error) {
			r, err := d.Lab.Submit(ctx, t.Key, id, test)
			if err != nil {
				return "", err
			}
			b, err := json.Marshal(r)
			return string(b), err
		})
	}
	if errors.Is(err, callrt.ErrSuperseded) {
		return nil // обращением занят другой экземпляр
	}
	if err != nil {
		return err
	}
	return d.finish(ctx, t)
}

// finish передаёт итог обращения записи; журнал закрывается в той же транзакции.
func (d *LabDesk) finish(ctx context.Context, t callrt.Ticket) error {
	done := d.Svc.WithinCommand(ctx, func(ctx context.Context, st domain.Store, _ *specrt.Outcome) error {
		return d.Calls.Done(ctx, pg.Tx(st), t)
	})
	var err error
	switch t.Step {
	case callrt.Answer:
		var r Reply
		if err := json.Unmarshal([]byte(t.Answer), &r); err != nil {
			return err
		}
		if r.Refused != "" {
			_, err = d.Svc.RejectLabOrder(done, domain.ActorSystem, t.Ref, domain.RejectLabOrderInput{Reason: r.Refused})
		} else {
			_, err = d.Svc.AcceptLabOrder(done, domain.ActorSystem, t.Ref, domain.AcceptLabOrderInput{LabNumber: r.Number})
		}
		if refused(err) { // направление отменили, пока заявка была в пути: лаборатории об этом сообщает человек
			d.Log.Warn("ответ лаборатории не нужен", "order", t.Ref, "number", r.Number, "why", err)
			err = d.Calls.Drop(ctx, t, err.Error())
		}
	case callrt.Ask:
		asked := d.Svc.WithinCommand(ctx, func(ctx context.Context, st domain.Store, _ *specrt.Outcome) error {
			return d.Calls.Asked(ctx, pg.Tx(st), t, "")
		})
		_, err = d.Svc.MarkLabOrderUnclear(asked, domain.ActorSystem, t.Ref, domain.MarkLabOrderUnclearInput{Reason: t.Reason})
		if refused(err) { // отменено или результат уже пришёл; обращение остаётся в журнале незавершённым — его видит поддержка
			err = nil
		}
	}
	if errors.Is(err, callrt.ErrSuperseded) {
		return nil
	}
	return err
}

// refused — запись изменилась, и команда к ней больше не подходит.
func refused(err error) bool {
	return errors.Is(err, domain.ErrOrderCancelled) || errors.Is(err, domain.ErrOrderRejected) || errors.Is(err, domain.ErrOrderNotWaiting)
}

// fetch забирает PDF и прикладывает его к направлению. Сбой на любом шаге — повтор в следующем обходе: брошенный файл уберёт filert.
func (d *LabDesk) fetch(ctx context.Context, id, result string) error {
	body, err := d.Lab.Result(ctx, result)
	if err != nil {
		return err
	}
	data, err := io.ReadAll(io.LimitReader(body, ResultMax+1))
	if err := errors.Join(err, body.Close()); err != nil {
		return err
	}
	if http.DetectContentType(data) != "application/pdf" {
		return errors.New("лаборатория прислала не PDF")
	}
	c, err := filert.Describe(bytes.NewReader(data), ResultMax, "application/pdf")
	if err != nil {
		return err
	}
	// ключ меняется каждые полчаса: загрузка, которую за час не привязали, сгорает, и повтор с её ключом не прошёл бы никогда
	op := result + "/" + time.Now().UTC().Truncate(30*time.Minute).Format(time.RFC3339)
	u, err := d.Files.Reserve(ctx, filert.Request{Resource: "files", Op: op, Owner: "lab-order:" + id, Purpose: "lab-results", Name: "analysis.pdf", Content: c})
	if err == nil {
		u, err = d.Files.Send(ctx, u, bytes.NewReader(data))
	}
	if err != nil {
		return err
	}
	bind := d.Svc.WithinCommand(ctx, func(ctx context.Context, st domain.Store, _ *specrt.Outcome) error {
		return d.Files.Bind(ctx, pg.Tx(st), u.ID, u.Owner, u.Purpose, id)
	})
	_, err = d.Svc.SaveLabResult(bind, domain.ActorSystem, id, domain.SaveLabResultInput{FileID: u.ID, FileName: u.Name, ContentType: u.Type, Size: u.Size})
	if errors.Is(err, domain.ErrResultNotExpected) || errors.Is(err, filert.ErrBound) {
		return nil // другой экземпляр успел раньше
	}
	return err
}

// HTTPLab — лаборатория с HTTP API: POST /orders и GET /results/{id}.
type HTTPLab struct {
	URL    string
	Client *http.Client // срок запроса должен быть меньше callrt.Journal.Lease
}

// NewHTTPLab — срок одного запроса — минута.
func NewHTTPLab(url string) HTTPLab {
	return HTTPLab{URL: strings.TrimRight(url, "/"), Client: &http.Client{Timeout: time.Minute}}
}

func (l HTTPLab) Submit(ctx context.Context, key, order, test string) (Reply, error) {
	b, err := json.Marshal(map[string]string{"order": order, "test": test})
	if err != nil {
		return Reply{}, callrt.NotSent(err)
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodPost, l.URL+"/orders", bytes.NewReader(b))
	if err != nil {
		return Reply{}, callrt.NotSent(err)
	}
	r.GetBody = nil // повтор решает журнал, а не клиент HTTP
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("X-Request-Id", key)
	resp, err := l.Client.Do(r)
	if op := (*net.OpError)(nil); errors.As(err, &op) && op.Op == "dial" {
		return Reply{}, callrt.NotSent(err)
	}
	if err != nil {
		return Reply{}, err
	}
	defer func() { _ = resp.Body.Close() }()
	var out struct{ Number, Reason string }
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
	if err == nil {
		err = json.Unmarshal(data, &out)
	}
	switch {
	case resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable:
		return Reply{}, callrt.NotSent(fmt.Errorf("лаборатория занята: %s", resp.Status))
	case resp.StatusCode == http.StatusUnprocessableEntity && err == nil && out.Reason != "":
		return Reply{Refused: out.Reason}, nil
	case resp.StatusCode/100 == 2 && err == nil && out.Number != "":
		return Reply{Number: out.Number}, nil
	}
	return Reply{}, fmt.Errorf("непонятный ответ лаборатории: %s", resp.Status)
}

func (l HTTPLab) Result(ctx context.Context, id string) (io.ReadCloser, error) {
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, l.URL+"/results/"+url.PathEscape(id), nil)
	if err != nil {
		return nil, err
	}
	resp, err := l.Client.Do(r)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, errors.Join(fmt.Errorf("результат %s: %s", id, resp.Status), resp.Body.Close())
	}
	return resp.Body, nil
}

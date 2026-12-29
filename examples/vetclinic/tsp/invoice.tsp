import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Счёт и оплата ======================

/** Деньги — целые копейки. */
@unit("kopeck")
scalar Money extends int64;

/** Счёт выставлен → оплачивается частями → оплачен; неоплаченный можно отменить, оплаченный — вернуть целиком. */
@label("Статус счёта")
enum InvoiceStatus {
  @label("выставлен") Issued,
  @label("частично оплачен") PartiallyPaid,
  @label("оплачен") Paid,
  @label("отменён") Cancelled,
  @label("возвращён") Refunded,
}

@label("Способ оплаты")
enum PaymentMethod {
  @label("наличные") Cash,
  @label("карта") Card,
  @label("страховка") Insurance,
}

/** Строка счёта — услуга прейскуранта по цене на момент выставления или препарат по стоимости на момент выдачи. */
@label("Строка счёта")
model InvoiceLine {
  /** Код услуги или препарата. */
  @label("услуга или препарат") serviceCode: string;

  @label("название") title: string;
  @label("цена, коп.") price: Money;

  /** Сколько препарата дали; у услуги — пусто. Цена строки — за всё количество. */
  @label("количество") quantity?: Quantity;
}

@label("Платёж")
model Payment {
  @label("способ") method: PaymentMethod;
  @label("сумма, коп.") amount: Money;
  @label("когда") paidAt: utcDateTime;
}

/** Страховая компания подтверждает, что покрывает эту сумму по полису (запрос к страховой — в impl/). */
@externalRule
op insuranceCovers(invoice: Invoice, policyNumber: string, amount: Money): boolean;

/**
 * Счёт владельцу за приём — по услугам прейскуранта и препаратам, отмеченным на приёме, без скидок. Оплачивают частями: наличными,
 * картой, страховкой (один раз на счёт). Наличными и картой можно внести до 100 ₽ сверх остатка — в счёт идёт только
 * остаток; страховка — не больше остатка. Номер — «СЧ-год-номер», наружу — UUID.
 */
@label("Счёт")
@aggregate
@idKey("uuid", #{ surrogate: true })
@initial(InvoiceStatus.Issued)
@terminal(InvoiceStatus.Cancelled, InvoiceStatus.Refunded)
@terminalError(InvoiceClosed)
@noDelete
@rule(
  "clinicDesk",
  "actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",
  "регистратура или управляющий филиала"
)
@rule(
  "withinChange",
  "self.paid + input.amount <= self.total + 10000",
  "переплата не больше 100 ₽ — излишек отдают сдачей"
)
@rule("coversRest", "self.paid + input.amount >= self.total", "платёж закрывает остаток")
@rule("clinicManager", "actor.id in clinic.managerIds", "управляющий филиала")
@rule(
  "canSee",
  "actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || clinicDesk",
  "свой счёт или регистратура и управляющий филиала"
)
@readBy(Actor.Owner, Actor.Receptionist, Actor.Manager, Actor.Admin)
@readGuard("canSee")
@sample(#{
  id: "invoice_1",
  number: "СЧ-2026-00001",
  visitId: "visit_1",
  clinicId: "msk_center",
  petId: "pet_1",
  ownerId: "owner_1",
  lines: #[
    #{ serviceCode: "exam", title: "Осмотр", price: 150000 },
    #{ serviceCode: "ear_cleaning", title: "Чистка ушей", price: 80000 }
  ],
  total: 230000,
  paid: 0,
  payments: #[],
  issuedAt: "2026-11-10T07:40:00Z",
})
@sampleFor(
  InvoiceStatus.PartiallyPaid,
  #{ paid: 100000, payments: #[#{ method: PaymentMethod.Card, amount: 100000, paidAt: "2026-11-10T07:45:00Z" }] }
)
@sampleFor(
  InvoiceStatus.Paid,
  #{ paid: 230000, payments: #[#{ method: PaymentMethod.Card, amount: 230000, paidAt: "2026-11-10T07:45:00Z" }] }
)
@sampleFor(InvoiceStatus.Cancelled, #{ cancelReason: "услуги отмечены ошибочно" })
@sampleFor(
  InvoiceStatus.Refunded,
  #{
    paid: 230000,
    payments: #[#{ method: PaymentMethod.Card, amount: 230000, paidAt: "2026-11-10T07:45:00Z" }],
    refundReason: "жалоба владельца",
  }
)
@derived("remaining", "self.total - self.paid", "к оплате, коп.")
@invariant("inv-total", "self.total == sum(self.lines.map(l, l.price))")
@invariant("inv-paid", "self.paid == sum(self.payments.map(p, p.amount))")
@invariant("inv-no-overpay", "self.paid <= self.total")
@invariant("inv-issued-unpaid", "!(self.status in ['Issued', 'Cancelled']) || self.paid == 0")
@invariant("inv-partial", "self.status != 'PartiallyPaid' || (self.paid > 0 && self.paid < self.total)")
@invariant("inv-paid-full", "self.status != 'Paid' || self.paid == self.total")
@invariant("inv-cancel-reason", "(self.status == 'Cancelled') == has(self.cancelReason)")
@invariant("inv-refund-reason", "(self.status == 'Refunded') == has(self.refundReason)")
model Invoice {
  @label("счёт") id: string;
  @label("статус") @status status: InvoiceStatus;

  @label("номер")
  @number("СЧ-{yyyy}-{seq:5}")
  @unique(InvoiceNumberTaken)
  number: string;

  @label("приём") @ref(Visit, "visit") visitId: string;
  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("питомец") @ref(Pet, "pet") petId: string;
  @label("владелец") @ref(Owner, "owner") ownerId: string;
  @label("строки") lines: InvoiceLine[];
  @label("сумма, коп.") total: Money;
  @label("оплачено, коп.") paid: Money;
  @label("платежи") payments: Payment[];
  @label("выставлен") issuedAt: utcDateTime;
  @label("страховой полис") insurancePolicy?: string;
  @label("причина отмены") cancelReason?: string;
  @label("причина возврата") refundReason?: string;
}

/** Счёт отменён или возвращён — он больше не меняется. */
@error
model InvoiceClosed {}
@error
model InvoiceNumberTaken {}
/** Сумма оплаты — больше нуля. */
@error
model AmountInvalid {}
/** Сумма больше остатка по счёту: наличными и картой допустима переплата до 100 ₽ (сдача), страховкой — не больше остатка. */
@error
model Overpayment {}
/** Страховкой платят отдельной командой — с номером полиса. */
@error
model UseInsurancePayment {}
@error
model PolicyEmpty {}
/** Страховку по счёту применяют один раз. */
@error
model InsuranceAlreadyUsed {}
/** Страховая не подтвердила покрытие этой суммы. */
@error
model InsuranceDenied {}
/** Счёт уже оплачен полностью. */
@error
model AlreadyPaid {}
/** Счёт с платежами не отменяют — по нему делают возврат. */
@error
model HasPayments {}
/** По счёту ничего не заплачено — его отменяют, а не возвращают. */
@error
model NothingToRefund {}

@commands(Invoice)
interface InvoiceCommands {
  /** Принять оплату наличными или картой — всю сумму или часть; переплату до 100 ₽ отдают сдачей, в учёт идёт остаток. */
  @label("Принять оплату")
  @by(Actor.Receptionist, Actor.Manager)
  @from(InvoiceStatus.Issued, InvoiceStatus.PartiallyPaid)
  @forbidden(InvoiceStatus.Paid, AlreadyPaid)
  @guard("clinicDesk", NotClinicStaff)
  @guard("input.method != 'Insurance'", UseInsurancePayment)
  @guard("withinChange", Overpayment)
  @let("accepted", "coversRest ? self.remaining : input.amount", "принятая сумма, коп.")
  @ensures("payment-recorded", "result.paid == self.paid + accepted")
  @ensures("one-payment-added", "size(result.payments) == size(self.payments) + 1")
  @effect("paid", "self.paid + accepted")
  @effect("payments", "self.payments + [{'method': input.method, 'amount': accepted, 'paidAt': now}]")
  @emits(PaymentReceived)
  @eventField(PaymentReceived, "amount", "accepted")
  @branch(#{ when: "coversRest", to: InvoiceStatus.Paid, emits: #["InvoicePaid"] })
  @branch(#{ to: InvoiceStatus.PartiallyPaid })
  Pay(@label("способ") method: PaymentMethod, @label("сумма, коп.") @atLeast(1, AmountInvalid) amount: Money): void;

  /** Оплата страховкой: страховая подтверждает сумму покрытия, остаток платит владелец. */
  @label("Оплатить страховкой")
  @by(Actor.Receptionist, Actor.Manager)
  @from(InvoiceStatus.Issued, InvoiceStatus.PartiallyPaid)
  @forbidden(InvoiceStatus.Paid, AlreadyPaid)
  @guard("clinicDesk", NotClinicStaff)
  @guard("!has(self.insurancePolicy)", InsuranceAlreadyUsed)
  @guard("self.paid + input.amount <= self.total", Overpayment)
  @guard("insuranceCovers(self, input.policyNumber, input.amount)", InsuranceDenied)
  @effect("paid", "self.paid + input.amount")
  @effect("payments", "self.payments + [{'method': 'Insurance', 'amount': input.amount, 'paidAt': now}]")
  @effect("insurancePolicy", "input.policyNumber")
  @emits(InsurancePaymentReceived)
  @branch(#{ when: "self.paid + input.amount == self.total", to: InvoiceStatus.Paid, emits: #["InvoicePaid"] })
  @branch(#{ to: InvoiceStatus.PartiallyPaid })
  PayByInsurance(
    @label("номер полиса")
    @trim
    @nonEmpty(PolicyEmpty)
    policyNumber: string,

    @label("сумма покрытия, коп.") @atLeast(1, AmountInvalid) amount: Money,
  ): void;

  /** Отменить неоплаченный счёт — управляющий филиала. */
  @label("Отменить счёт")
  @by(Actor.Manager)
  @from(InvoiceStatus.Issued)
  @forbidden(InvoiceStatus.PartiallyPaid, HasPayments)
  @forbidden(InvoiceStatus.Paid, HasPayments)
  @guard("clinicManager", NotClinicStaff)
  @to(InvoiceStatus.Cancelled)
  @effect("cancelReason", "input.reason")
  @emits(InvoiceCancelled)
  CancelInvoice(
    @label("причина")
    @trim
    @nonEmpty(ReasonEmpty)
    reason: string,
  ): void;

  /** Вернуть всё оплаченное (только целиком) — управляющий филиала. */
  @label("Вернуть оплату")
  @by(Actor.Manager)
  @from(InvoiceStatus.Paid, InvoiceStatus.PartiallyPaid)
  @forbidden(InvoiceStatus.Issued, NothingToRefund)
  @guard("clinicManager", NotClinicStaff)
  @to(InvoiceStatus.Refunded)
  @effect("refundReason", "input.reason")
  @emits(InvoiceRefunded)
  Refund(
    @label("причина")
    @trim
    @nonEmpty(ReasonEmpty)
    reason: string,
  ): void;
}

/** Выручка филиала за месяц: сколько выставлено и сколько оплачено (без отменённых и возвращённых). */
@label("Выручка за месяц")
model RevenueRow {
  @label("месяц") month: string;
  @label("счетов") invoices: int64;
  @label("выставлено, коп.") billed: Money;
  @label("оплачено, коп.") collected: Money;
}

@views(Invoice)
interface InvoiceViews {
  /** Счета владельца, последние первыми: ему в приложении — все, регистратуре и управляющему — счета своего филиала. */
  @label("Мои счета")
  @by(Actor.Owner, Actor.Receptionist, Actor.Manager)
  @guard("actor.role != 'Owner' || input.ownerId == actor.id", NotYourRecord)
  @filter("self.ownerId == input.ownerId && canSee")
  @orderBy("-issuedAt")
  @page(20, 100)
  @sortable("issuedAt", "total")
  InvoicesOfOwner(ownerId: string): Invoice[];

  /** Неоплаченные счета филиала — для его регистратуры и управляющего. */
  @label("К оплате")
  @by(Actor.Receptionist, Actor.Manager)
  @guard("clinicDesk", NotClinicStaff)
  @filter("self.clinicId == input.clinicId && self.status in ['Issued', 'PartiallyPaid']")
  @orderBy("issuedAt")
  @count
  UnpaidInvoices(@ref(Clinic, "clinic") clinicId: string): Invoice[];

  /** Выручка филиала — его управляющему и администратору сети. */
  @label("Выручка филиала по месяцам")
  @by(Actor.Manager, Actor.Admin)
  @guard("actor.role == 'Admin' || clinicManager", NotClinicStaff)
  @filter("self.clinicId == input.clinicId && self.status in ['Issued', 'PartiallyPaid', 'Paid']")
  @groupBy("month(self.issuedAt)")
  @totals(#{ invoices: "count()", billed: "sum(self.total)", collected: "sum(self.paid)" })
  ClinicRevenue(@ref(Clinic, "clinic") clinicId: string): RevenueRow[];
}

// ---------- события (бухгалтерия получает их через Kafka) и уведомления владельцу ----------

@event
@label("Счёт выставлен")
@notify(#{
  to: "event.ownerId",
  key: "'inv:' + event.invoiceId",
  link: "'/invoices/' + event.invoiceId",
  text: "'Выставлен счёт ' + event.number + ' за приём питомца ' + pet.name",
})
model InvoiceIssued {
  invoiceId: string;
  number: string;
  clinicId: string;
  @ref(Pet, "pet") petId: string;
  ownerId: string;
  total: Money;
}

@event
@label("Платёж принят")
model PaymentReceived {
  invoiceId: string;
  number: string;
  clinicId: string;
  method: PaymentMethod;
  amount: Money;
}

@event
@label("Оплата страховкой")
model InsurancePaymentReceived {
  invoiceId: string;
  number: string;
  clinicId: string;
  policyNumber: string;
  amount: Money;
}

@event
@label("Счёт оплачен")
@unnotify(#{ key: "'inv:' + event.invoiceId" })
model InvoicePaid {
  invoiceId: string;
  number: string;
  clinicId: string;
  total: Money;
}

@event
@label("Счёт отменён")
@unnotify(#{ key: "'inv:' + event.invoiceId" })
model InvoiceCancelled {
  invoiceId: string;
  number: string;
  clinicId: string;
  cancelReason: string;
}

@event
@label("Оплата возвращена")
@notify(#{ to: "event.ownerId", text: "'Оплата по счёту ' + event.number + ' возвращена'" })
model InvoiceRefunded {
  invoiceId: string;
  number: string;
  clinicId: string;
  ownerId: string;
  paid: Money;
  refundReason: string;
}

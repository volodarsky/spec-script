import "@specdev/specscript";

using SpecScript;

namespace Lab2;

enum PaymentStatus {
  Open,
  Done,
}

enum PayMethod {
  Card,
  Cash,
}

/** Комиссия: ставка в сотых процента и сумма. */
model Fee {
  rate: int32;
  @label("сумма, коп.") amount: int64;
}

/** Ответ банка — появляется после попытки. */
model BankReply {
  code: int32;
  at: utcDateTime;
  note?: string;
}

/** Попытка оплаты: чем, сколько, на какой день; комиссия есть всегда, ответ банка — не сразу. */
model Attempt {
  @label("идентификатор") attemptId: string;
  @label("сумма, коп.") amount: int64;
  method: PayMethod;
  day: plainDate;
  final: boolean;
  retries?: int32;
  fee: Fee;
  reply?: BankReply;
}

/** Строка истории: вложенная структура есть всегда, ответ — если был. */
model AttemptLine {
  attemptId: string;
  fee: Fee;
  reply?: BankReply;
}

/** Платёж: действующая попытка — необязательная структура (#22), прежние — списком. */
@aggregate
@initial(PaymentStatus.Open)
@terminal(PaymentStatus.Done)
@terminalError(PaymentDone)
@sample(#{ id: "payment_1", history: #[] })
@invariant("попытка — на положительную сумму", "!has(self.attempt) || self.attempt.amount > 0")
model Payment {
  id: string;
  @status status: PaymentStatus;
  @label("действующая попытка") attempt?: Attempt;
  @label("прежние попытки") history: AttemptLine[];
}

@error
model PaymentDone {}
@error
model AttemptExists {}
@error
model NoAttempt {}
@error
model AmountNotPositive {}

@event
model PaymentTried {
  paymentId: string;
  attempt?: Attempt;
}

@commands(Payment)
interface PaymentCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ history: "[]" }, emits: #[] })
  OpenPayment(): void;

  // ответ банка известен сразу или придёт потом
  @by(Actor.Clerk)
  @from(PaymentStatus.Open)
  @guard("!has(self.attempt)", AttemptExists)
  @guard("input.amount > 0", AmountNotPositive)
  @branch(#{
    when: "has(input.code)",
    set: #{
      attempt: "{'attemptId': input.attemptId, 'amount': input.amount, 'method': input.method, 'day': date(now), 'final': true, 'retries': input.retries, 'fee': {'rate': input.rate, 'amount': input.rate * 10}, 'reply': {'code': input.code, 'at': now, 'note': input.note}}",
    },
    emits: #["PaymentTried"],
  })
  @branch(#{
    set: #{
      attempt: "{'attemptId': input.attemptId, 'amount': input.amount, 'method': input.method, 'day': date(now), 'final': false, 'fee': {'rate': input.rate, 'amount': input.rate * 10}}",
    },
    emits: #["PaymentTried"],
  })
  Try(
    attemptId: string,
    amount: int64,
    method: PayMethod,
    rate: int32,
    retries: int32,
    note: string,
    code?: int32,
  ): void;

  // попытка снимается, в историю — строка с ответом банка
  @by(Actor.Clerk)
  @from(PaymentStatus.Open)
  @keepStatus
  @guard("has(self.attempt)", NoAttempt)
  @effect(
    "history",
    "self.history + [{'attemptId': input.attemptId, 'fee': {'rate': input.rate, 'amount': input.rate * 10}, 'reply': {'code': input.code, 'at': now}}]"
  )
  @effect("attempt", "null")
  @emits(PaymentTried)
  Reject(attemptId: string, rate: int32, code: int32): void;

  @by(Actor.Clerk)
  @from(PaymentStatus.Open)
  @guard("has(self.attempt)", NoAttempt)
  @to(PaymentStatus.Done)
  Settle(): void;
}

/** Расчёт комиссии: что клиент видит до попытки. */
model FeeQuote {
  paymentId: string;
  @label("комиссия, коп.") fee: int64;
  @label("к оплате, коп.") total: int64;
  previous: Fee[];
  current?: int64;
}

/** Платёж по частям: ставка в степени — такого в CEL нет, считает код проекта. */
model Installment {
  @label("платёж в месяц, коп.") monthly: int64;
  method: PayMethod;
  firstDay: plainDate;
  validUntil: utcDateTime;
  parts: InstallmentPart[];
  note?: string;
}
model InstallmentPart {
  number: int32;
  @label("сумма, коп.") amount: int64;
}

/** Платёж по частям: равные суммы с ежемесячной ставкой (аннуитет). */
@externalRule
op installment(payment: Payment, amount: int64, rate: int32, months: int32, day: plainDate, at: utcDateTime): Installment;

@views(Payment)
interface PaymentViews {
  @by(Actor.Clerk)
  @filter("has(self.attempt) && self.attempt.amount >= input.from")
  @orderBy("id")
  PaymentsFrom(from: int64): Payment[];

  // один результат, а не список (#25): завершённый платёж не считаем — как будто его нет
  @by(Actor.Clerk)
  @guard("input.amount > 0", AmountNotPositive)
  @filter("self.id == input.paymentId && self.status == 'Open'")
  @project(#{
    paymentId: "self.id",
    fee: "input.amount * input.rate / 10000",
    total: "input.amount + input.amount * input.rate / 10000",
    previous: "self.history.map(h, h.fee)",
    current: "has(self.attempt) ? self.attempt.amount : null",
  })
  QuoteFee(@ref(Payment, "payment") paymentId: string, amount: int64, rate: int32): FeeQuote;

  // результат считает impl/ целиком: расчёт — @externalRule с результатом-моделью
  @by(Actor.Clerk)
  @guard("input.months in [3, 6, 12]", AmountNotPositive)
  @filter("self.id == input.paymentId && self.status == 'Open'")
  @project("installment(self, input.amount, input.rate, input.months, addDays(date(now), 30), now)")
  InstallmentOf(@ref(Payment, "payment") paymentId: string, amount: int64, rate: int32, months: int32): Installment;
}

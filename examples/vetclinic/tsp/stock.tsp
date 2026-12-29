import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Склад препаратов ======================

/** Количество препарата в его единицах (мл, шт.) — до сотых: 2,50 хранится как 250. */
@unit("drugUnit")
@scale(2)
scalar Quantity extends int64;

@label("Статус препарата в филиале")
enum DrugStockStatus {
  @label("ведётся") Open,
}

/**
 * Препарат на складе филиала. Появляется с первой партией; остаток — в партиях. Выдачи одного препарата в филиале идут
 * по очереди через эту запись, поэтому последнюю ампулу получает только один.
 */
@label("Препарат на складе")
@aggregate
@idKey("text", #{ column: "code" })
@initial(DrugStockStatus.Open)
@terminal
@noDelete
@hasMany("batches", DrugBatch, "stockId")
@rule(
  "clinicTeam",
  "actor.role == 'Admin' || actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",
  "персонал филиала"
)
@readBy(Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
@readGuard("clinicTeam")
@uniqueBy(#["clinicId", "drugCode"], DrugStockExists)
@sample(#{ id: "msk_center:meloxicam", clinicId: "msk_center", drugCode: "meloxicam" })
model DrugStock {
  /** Код филиала и код препарата: msk_center:meloxicam. */
  @label("препарат на складе") id: string;

  @label("статус") @status status: DrugStockStatus;
  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("препарат") @ref(Drug, "drug") drugCode: string;
}

/** Партия в наличии → израсходована; в наличии или израсходованная → просрочена; негодную списывает управляющий. */
@label("Статус партии")
enum DrugBatchStatus {
  @label("в наличии") InStock,
  @label("израсходована") Exhausted,
  @label("просрочена") Expired,
  @label("списана") WrittenOff,
}

/** Партия препарата: номер, срок годности и остаток. В последний день срока ещё годна, на следующий — нет. */
@label("Партия препарата")
@aggregate
@initial(DrugBatchStatus.InStock)
@noDelete
@rule(
  "clinicTeam",
  "actor.role == 'Admin' || actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",
  "персонал филиала"
)
@rule("fresh", "self.expiresOn >= date(now)", "срок годности не прошёл")
@readBy(Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
@readGuard("clinicTeam")
@uniqueBy(#["stockId", "number"], BatchAlreadyReceived)
@sample(#{
  id: "drug_batch_1",
  stockId: "msk_center:meloxicam",
  clinicId: "msk_center",
  drugCode: "meloxicam",
  number: "A-1",
  expiresOn: "2027-03-31",
  received: "10,00",
  left: "10,00",
  receivedAt: "2026-11-01T07:00:00Z",
})
@sampleFor(DrugBatchStatus.Exhausted, #{ left: "0,00" })
@sampleFor(DrugBatchStatus.WrittenOff, #{ left: "0,00", writtenOff: "10,00", writeOffReason: "вскрыта упаковка" })
@invariant("batch-left", "self.left >= 0 && self.left <= self.received")
@invariant("batch-exhausted", "self.status != 'InStock' || self.left > 0")
@invariant("batch-empty", "!(self.status in ['Exhausted', 'WrittenOff']) || self.left == 0")
@invariant("batch-written-off", "(self.status == 'WrittenOff') == (has(self.writeOffReason) && has(self.writtenOff))")
model DrugBatch {
  @label("партия") id: string;
  @label("статус") @status status: DrugBatchStatus;
  @label("препарат на складе") @ref(DrugStock, "stock") stockId: string;
  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("препарат") @ref(Drug, "drug") drugCode: string;
  @label("номер партии") number: string;
  @label("годна до") expiresOn: plainDate;
  @label("принято") received: Quantity;
  @label("остаток") left: Quantity;
  @label("принята") receivedAt: utcDateTime;
  @label("списано") writtenOff?: Quantity;
  @label("причина списания") writeOffReason?: string;
}

@label("Статус выдачи")
enum DrugIssueStatus {
  @label("выдано") Issued,
  @label("возвращено") Returned,
}

/** Сколько взято из одной партии на одном приёме: по этим записям препарат возвращают в те же партии. */
@label("Выдача из партии")
@aggregate
@initial(DrugIssueStatus.Issued)
@terminal(DrugIssueStatus.Returned)
@terminalError(DrugAlreadyReturned)
@noDelete
@rule(
  "clinicTeam",
  "actor.role == 'Admin' || actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",
  "персонал филиала"
)
@readBy(Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
@readGuard("clinicTeam")
@sample(#{
  id: "drug_issue_1",
  visitId: "visit_1",
  clinicId: "msk_center",
  stockId: "msk_center:meloxicam",
  batchId: "drug_batch_1",
  quantity: "2,50",
  issuedAt: "2026-11-10T07:20:00Z",
})
@invariant("issue-positive", "self.quantity > 0")
model DrugIssue {
  @label("выдача") id: string;
  @label("статус") @status status: DrugIssueStatus;
  @label("приём") @ref(Visit, "visit") visitId: string;
  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("препарат на складе") @ref(DrugStock, "stock") stockId: string;
  @label("партия") @ref(DrugBatch, "batch") batchId: string;
  @label("количество") quantity: Quantity;
  @label("выдано") issuedAt: utcDateTime;
}

@error
model DrugInactive {}
@error
model DrugStockExists {}
@error
model BatchNumberEmpty {}
/** Партия с этим номером уже принята в филиале. */
@error
model BatchAlreadyReceived {}
/** Срок годности уже прошёл. */
@error
model BatchTooOld {}
/** Количество — больше нуля. */
@error
model QuantityInvalid {}
/** Больше миллиона единиц за раз — опечатка: и стоимость такого количества не посчитать. */
@error
model QuantityTooBig {}
/** Препарат берут со склада своего филиала. */
@error
model DrugOfOtherClinic {}
/** На складе меньше, чем нужно. */
@error
model NotEnoughDrug {}
/** Этот препарат на приёме уже дали: другое количество — убрать и дать заново. */
@error
model DrugAlreadyGiven {}
@error
model DrugNotGiven {}
@error
model BatchNotExpired {}
@error
model BatchAlreadyExpired {}
@error
model BatchExhausted {}
@error
model BatchWrittenOff {}
@error
model WriteOffReasonEmpty {}
/** Негодную партию списывает управляющий филиала. */
@error
model NotClinicManager {}
@error
model DrugAlreadyReturned {}

@commands(DrugStock)
interface DrugStockCommands {
  /**
   * Выдать препарат на приём: из партии, которая истекает раньше; не хватило — из следующей. Просроченную не выдают, даже если её
   * ещё не отметили просроченной. Не хватает всего остатка — отказ, и ни одна партия не меняется.
   */
  @label("Выдать со склада")
  @by(Actor.System)
  @internalCommand
  @from(DrugStockStatus.Open)
  @guard(
    "sum(batches.filter(b, b.status == 'InStock' && b.expiresOn >= date(now)).map(b, b.left)) >= input.quantity",
    NotEnoughDrug
  )
  @branch(#{
    invokesEach: #{
      command: "batches.DispenseDrug",
      when: "item.status == 'InStock' && item.expiresOn >= date(now) && sum(batches.filter(b, b.status == 'InStock' && b.expiresOn >= date(now) && (b.expiresOn < item.expiresOn || b.expiresOn == item.expiresOn && b.number < item.number)).map(b, b.left)) < input.quantity",
      args: #{
        visitId: "input.visitId",
        quantity: "input.quantity - sum(batches.filter(b, b.status == 'InStock' && b.expiresOn >= date(now) && (b.expiresOn < item.expiresOn || b.expiresOn == item.expiresOn && b.number < item.number)).map(b, b.left)) < item.left ? input.quantity - sum(batches.filter(b, b.status == 'InStock' && b.expiresOn >= date(now) && (b.expiresOn < item.expiresOn || b.expiresOn == item.expiresOn && b.number < item.number)).map(b, b.left)) : item.left",
      },
    },
  })
  TakeDrug(visitId: string, quantity: Quantity): void;
}

@commands(DrugBatch)
interface DrugBatchCommands {
  @label("Взять из партии")
  @by(Actor.System)
  @internalCommand
  @from(DrugBatchStatus.InStock)
  @forbidden(DrugBatchStatus.Expired, BatchAlreadyExpired)
  @forbidden(DrugBatchStatus.WrittenOff, BatchWrittenOff)
  @forbidden(DrugBatchStatus.Exhausted, BatchExhausted)
  @guard("input.quantity <= self.left", NotEnoughDrug)
  @effect("left", "self.left - input.quantity")
  @creates(
    DrugIssue,
    DrugIssueStatus.Issued,
    #{
      set: #{
        visitId: "input.visitId",
        clinicId: "self.clinicId",
        stockId: "self.stockId",
        batchId: "self.id",
        quantity: "input.quantity",
        issuedAt: "now",
      },
    }
  )
  @branch(#{ when: "input.quantity == self.left", to: DrugBatchStatus.Exhausted })
  @branch(#{ name: "rest" })
  DispenseDrug(visitId: string, @atLeast(1, QuantityInvalid) quantity: Quantity): void;

  /** Препарат убрали с приёма: взятое возвращается в эту же партию. */
  @label("Вернуть в партию")
  @by(Actor.System)
  @internalCommand
  @from(DrugBatchStatus.InStock, DrugBatchStatus.Exhausted, DrugBatchStatus.Expired, DrugBatchStatus.WrittenOff)
  @branch(#{
    when: "self.status == 'Exhausted' && fresh",
    to: DrugBatchStatus.InStock,
    set: #{ left: "self.left + input.quantity" },
  })
  @branch(#{
    when: "self.status == 'Exhausted'",
    to: DrugBatchStatus.Expired,
    set: #{ left: "self.left + input.quantity" },
    emits: #["DrugBatchExpired"],
  })
  @branch(#{
    name: "writtenOff",
    when: "self.status == 'WrittenOff' && has(self.writtenOff)",
    set: #{ writtenOff: "self.writtenOff + input.quantity" },
  })
  @branch(#{ name: "rest", set: #{ left: "self.left + input.quantity" } })
  TakeBackDrug(quantity: Quantity): void;

  /** На следующий день после срока партия просрочена. Запускает таймер. */
  @label("Отметить просрочку партии")
  @by(Actor.System)
  @timer(#{ view: "DrugBatchesToExpire", every: "day", at: "00:05" })
  @from(DrugBatchStatus.InStock)
  @forbidden(DrugBatchStatus.Expired, BatchAlreadyExpired)
  @forbidden(DrugBatchStatus.WrittenOff, BatchWrittenOff)
  @forbidden(DrugBatchStatus.Exhausted, BatchExhausted)
  @guard("!fresh", BatchNotExpired)
  @to(DrugBatchStatus.Expired)
  @emits(DrugBatchExpired)
  ExpireBatch(): void;

  /** Списать негодную партию целиком: просроченную или испорченную. */
  @label("Списать партию")
  @by(Actor.Manager)
  @from(DrugBatchStatus.InStock, DrugBatchStatus.Expired)
  @forbidden(DrugBatchStatus.WrittenOff, BatchWrittenOff)
  @forbidden(DrugBatchStatus.Exhausted, BatchExhausted)
  @guard("actor.id in stock.clinic.managerIds", NotClinicManager)
  @hold("stock")
  @to(DrugBatchStatus.WrittenOff)
  @effect("writtenOff", "self.left")
  @effect("left", "0")
  @effect("writeOffReason", "input.reason")
  WriteOffBatch(
    @label("причина")
    @trim
    @nonEmpty(WriteOffReasonEmpty)
    reason: string,
  ): void;
}

@commands(DrugIssue)
interface DrugIssueCommands {
  @label("Вернуть выдачу")
  @by(Actor.System)
  @internalCommand
  @from(DrugIssueStatus.Issued)
  @branch(#{
    to: DrugIssueStatus.Returned,
    invokes: #[#{ command: "batch.TakeBackDrug", args: #{ quantity: "self.quantity" } }],
  })
  ReturnDrug(): void;
}

/** Остаток препарата в филиале: только годные партии. */
@label("Остаток препарата")
model DrugLeft {
  /** Его передают команде «Дать препарат». */
  @label("препарат на складе") stockId: string;

  @label("препарат") title: string;
  @label("единица") unit: string;
  @label("остаток") left: Quantity;
  @label("цена за единицу, коп.") price: Money;

  /** Ближайший срок годности; годных партий нет — пусто. */
  @label("ближайший срок") expiresOn?: plainDate;
}

@views(DrugStock)
interface DrugStockViews {
  /** Остатки филиала по препаратам — персоналу этого филиала. */
  @label("Остатки филиала")
  @by(Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
  @filter("self.clinicId == input.clinicId && clinicTeam")
  @orderBy("drugCode")
  @project(#{
    stockId: "self.id",
    title: "drug.title",
    unit: "drug.unit",
    left: "sum(batches.filter(b, b.status == 'InStock' && b.expiresOn >= date(now)).map(b, b.left))",
    price: "drug.price",
    expiresOn: "batches.exists(b, b.status == 'InStock' && b.expiresOn >= date(now)) ? batches.filter(b, b.status == 'InStock' && b.expiresOn >= date(now) && !batches.exists(c, c.status == 'InStock' && c.expiresOn >= date(now) && c.expiresOn < b.expiresOn))[0].expiresOn : null",
  })
  DrugsLeft(@ref(Clinic, "clinic") clinicId: string): DrugLeft[];
}

@views(DrugBatch)
interface DrugBatchViews {
  /** Партии, срок которых истекает в ближайшие 30 дней. */
  @label("Скоро истекает срок")
  @by(Actor.Manager)
  @filter("self.clinicId == input.clinicId && self.status == 'InStock' && self.expiresOn >= date(now) && self.expiresOn <= addDays(date(now), 30) && actor.id in clinic.managerIds")
  @orderBy("expiresOn")
  DrugsExpiringSoon(@ref(Clinic, "clinic") clinicId: string): DrugBatch[];

  /** Просроченные и ещё не списанные партии. */
  @label("Списать")
  @by(Actor.Manager)
  @filter("self.clinicId == input.clinicId && self.status == 'Expired' && actor.id in clinic.managerIds")
  @orderBy("expiresOn")
  ExpiredBatches(@ref(Clinic, "clinic") clinicId: string): DrugBatch[];

  @label("Прошёл срок годности")
  @by(Actor.System)
  @filter("self.status == 'InStock' && self.expiresOn < date(now)")
  @orderBy("expiresOn")
  DrugBatchesToExpire(): DrugBatch[];
}

@event
@label("Партия просрочена")
@notify(#{
  to: "clinic.managerIds",
  text: "'Партия просрочена: ' + drug.title + ', ' + event.number + ', остаток ' + string(event.left / 100) + ',' + (event.left % 100 < 10 ? '0' : '') + string(event.left % 100) + ' ' + drug.unit",
  link: "'/stock/' + event.clinicId",
})
model DrugBatchExpired {
  drugBatchId: string;
  @ref(Clinic, "clinic") clinicId: string;
  @ref(Drug, "drug") drugCode: string;
  number: string;
  left: Quantity;
}

import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Анализы во внешней лаборатории ======================

/** Заявку сервис отправляет сам. Оборвалась связь — неизвестно, дошла ли заявка: второй раз её отправляет только человек. */
@label("Статус направления")
enum LabOrderStatus {
  @label("ждёт отправки") Waiting,
  @label("неизвестно, дошла ли заявка") Unclear,
  @label("принято лабораторией") Accepted,
  @label("получаем результат") Receiving,
  @label("результат готов") Ready,
  @label("просмотрен врачом") Reviewed,
  @label("лаборатория отказала") Rejected,
  @label("отменено") Cancelled,
}

/** Направление на анализ, который делает внешняя лаборатория: заявка, её номер там и результат — PDF. */
@label("Направление на анализ")
@aggregate
@initial(LabOrderStatus.Waiting)
@terminal(LabOrderStatus.Rejected, LabOrderStatus.Cancelled)
@noDelete
@rule("clinicVet", "actor.id in clinic.vetIds", "врач филиала")
@rule("orderVet", "actor.id == self.vetId || actor.id in clinic.managerIds", "врач приёма или управляющий филиала")
@rule(
  "canSee",
  "actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",
  "свой питомец или персонал филиала"
)
@rule("visitOpen", "visit.status == 'InProgress'", "приём ещё идёт")
@readBy(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
@readGuard("canSee")
@sample(#{
  id: "lab_order_1",
  visitId: "visit_1",
  clinicId: "msk_center",
  petId: "pet_1",
  ownerId: "owner_1",
  vetId: "1001",
  serviceCode: "blood",
  submittedAt: "2026-11-10T07:15:00Z",
})
@sampleFor(LabOrderStatus.Unclear, #{ unclearReason: "связь оборвалась" })
@sampleFor(LabOrderStatus.Accepted, #{ labNumber: "L-100" })
@sampleFor(LabOrderStatus.Receiving, #{ labNumber: "L-100", resultId: "r-1" })
@sampleFor(
  LabOrderStatus.Ready,
  #{
    labNumber: "L-100",
    resultId: "r-1",
    result: #{
      fileId: "lab_file_1",
      fileName: "blood.pdf",
      contentType: "application/pdf",
      size: 1000,
      addedAt: "2026-11-11T09:00:00Z",
    },
  }
)
@sampleFor(
  LabOrderStatus.Reviewed,
  #{
    labNumber: "L-100",
    resultId: "r-1",
    result: #{
      fileId: "lab_file_1",
      fileName: "blood.pdf",
      contentType: "application/pdf",
      size: 1000,
      addedAt: "2026-11-11T09:00:00Z",
    },
    reviewedBy: "1001",
    reviewedAt: "2026-11-11T10:00:00Z",
  }
)
@sampleFor(LabOrderStatus.Rejected, #{ rejectReason: "мало материала" })
@invariant("lab-result", "(self.status in ['Ready', 'Reviewed']) == has(self.result)")
@invariant("lab-result-id", "(self.status in ['Receiving', 'Ready', 'Reviewed']) == has(self.resultId)")
@invariant("lab-reviewed", "(self.status == 'Reviewed') == has(self.reviewedAt)")
@invariant("lab-reject-reason", "(self.status == 'Rejected') == has(self.rejectReason)")
model LabOrder {
  @label("направление") id: string;
  @label("статус") @status status: LabOrderStatus;
  @label("приём") @ref(Visit, "visit") visitId: string;
  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("питомец") @ref(Pet, "pet") petId: string;
  @label("владелец") @ref(Owner, "owner") ownerId: string;

  /** Врач, который ведёт приём: ему сообщают об отказе, неизвестном исходе и результате. */
  @label("врач приёма") @ref(Staff, "vet") vetId: string;

  @label("анализ") @ref(PriceItem, "service") serviceCode: string;

  /** Когда заявку решили отправить: направление врача или «отправить снова». */
  @label("отправить с") submittedAt: utcDateTime;

  @label("почему исход неизвестен") unclearReason?: string;
  @label("номер в лаборатории") labNumber?: string;
  @label("причина отказа") rejectReason?: string;
  @label("номер результата") resultId?: string;
  @label("результат") result?: VisitFile;
  @label("просмотрел") @ref(Staff, "reviewer") reviewedBy?: string;
  @label("просмотрен") reviewedAt?: utcDateTime;
}

/** Снова отправляет и отменяет врач приёма или управляющий филиала. */
@error
model NotOrderVet {}
/** Снова отправляют, только когда неизвестно, дошла ли заявка. */
@error
model OrderNotUnclear {}
/** Лаборатория уже ответила на заявку. */
@error
model OrderNotWaiting {}
/** Лаборатория приняла заявку — отменить направление нельзя. */
@error
model OrderAccepted {}
@error
model OrderCancelled {}
/** Лаборатория отказала по этому направлению. */
@error
model OrderRejected {}
/** Другой результат по тому же направлению: первый он не заменяет. */
@error
model ResultAlreadyReceived {}
/** Файл результата не ждут: он уже получен или лаборатория его не присылала. */
@error
model ResultNotExpected {}
@error
model ResultNotReady {}
@error
model AlreadyReviewed {}

@commands(LabOrder)
interface LabOrderCommands {
  /** Лаборатория приняла заявку. Результат мог прийти раньше этого ответа — тогда записывается только номер. */
  @label("Заявка принята")
  @by(Actor.System)
  @internalCommand
  @from(
    LabOrderStatus.Waiting,
    LabOrderStatus.Unclear,
    LabOrderStatus.Receiving,
    LabOrderStatus.Ready,
    LabOrderStatus.Reviewed
  )
  @forbidden(LabOrderStatus.Accepted, OrderNotWaiting)
  @forbidden(LabOrderStatus.Cancelled, OrderCancelled)
  @forbidden(LabOrderStatus.Rejected, OrderRejected)
  @effect("labNumber", "input.labNumber")
  @branch(#{
    when: "self.status in ['Waiting', 'Unclear']",
    to: LabOrderStatus.Accepted,
    set: #{ unclearReason: "null" },
  })
  @branch(#{ name: "afterResult" })
  AcceptLabOrder(labNumber: string): void;

  /** Лаборатория отказала: анализ убирается из услуг, пока приём идёт; выставленный счёт не меняется. */
  @label("Лаборатория отказала")
  @by(Actor.System)
  @internalCommand
  @from(LabOrderStatus.Waiting, LabOrderStatus.Unclear)
  @forbidden(LabOrderStatus.Cancelled, OrderCancelled)
  @forbidden(LabOrderStatus.Rejected, OrderRejected)
  @otherwise(OrderNotWaiting)
  @branch(#{
    to: LabOrderStatus.Rejected,
    set: #{ rejectReason: "input.reason", unclearReason: "null" },
    invokes: #[#{ command: "visit.DropLabTest", when: "visitOpen", args: #{ serviceCode: "self.serviceCode" } }],
    emits: #["LabOrderRejected"],
  })
  RejectLabOrder(reason: string): void;

  /** Связь оборвалась после отправки: сама заявка не повторяется, решает человек. */
  @label("Исход неизвестен")
  @by(Actor.System)
  @internalCommand
  @from(LabOrderStatus.Waiting)
  @forbidden(LabOrderStatus.Cancelled, OrderCancelled)
  @forbidden(LabOrderStatus.Rejected, OrderRejected)
  @otherwise(OrderNotWaiting)
  @to(LabOrderStatus.Unclear)
  @effect("unclearReason", "input.reason")
  @emits(LabOrderUnclear)
  MarkLabOrderUnclear(reason: string): void;

  @label("Отправить снова")
  @by(Actor.Vet, Actor.Manager)
  @from(LabOrderStatus.Unclear)
  @otherwise(OrderNotUnclear)
  @guard("orderVet", NotOrderVet)
  @to(LabOrderStatus.Waiting)
  @effect("submittedAt", "now")
  @effect("unclearReason", "null")
  ResendLabOrder(): void;

  /** Отменить, пока лаборатория не приняла заявку: анализ убирается из услуг. Лаборатории об отмене сервис не сообщает. */
  @label("Отменить направление")
  @by(Actor.Vet, Actor.Manager)
  @from(LabOrderStatus.Waiting, LabOrderStatus.Unclear)
  @otherwise(OrderAccepted)
  @forbidden(LabOrderStatus.Cancelled, OrderCancelled)
  @forbidden(LabOrderStatus.Rejected, OrderRejected)
  @guard("orderVet", NotOrderVet)
  @branch(#{
    to: LabOrderStatus.Cancelled,
    set: #{ unclearReason: "null" },
    invokes: #[#{ command: "visit.DropLabTest", when: "visitOpen", args: #{ serviceCode: "self.serviceCode" } }],
  })
  CancelLabOrder(): void;

  /** Лаборатория сообщила, что результат готов: сервис забирает файл. То же сообщение ещё раз ничего не меняет. */
  @label("Пришёл результат")
  @by(Actor.System)
  @from(
    LabOrderStatus.Waiting,
    LabOrderStatus.Unclear,
    LabOrderStatus.Accepted,
    LabOrderStatus.Receiving,
    LabOrderStatus.Ready,
    LabOrderStatus.Reviewed
  )
  @forbidden(LabOrderStatus.Cancelled, OrderCancelled)
  @forbidden(LabOrderStatus.Rejected, OrderRejected)
  @guard("!has(self.resultId) || self.resultId == input.resultId", ResultAlreadyReceived)
  @branch(#{
    when: "self.status in ['Waiting', 'Unclear', 'Accepted']",
    to: LabOrderStatus.Receiving,
    set: #{ resultId: "input.resultId", unclearReason: "null" },
  })
  @branch(#{ name: "again" })
  ReceiveLabResult(resultId: string): void;

  /** Файл результата получен и сохранён. */
  @label("Сохранить результат")
  @by(Actor.System)
  @internalCommand
  @from(LabOrderStatus.Receiving)
  @otherwise(ResultNotExpected)
  @to(LabOrderStatus.Ready)
  @effect(
    "result",
    "{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size, 'addedAt': now}"
  )
  @emits(LabResultReady)
  SaveLabResult(@file(#{ open: "LabOrderWithResult" }) file: File): void;

  /** Врач посмотрел результат: теперь его видит владелец. */
  @label("Отметить просмотр")
  @by(Actor.Vet)
  @from(LabOrderStatus.Ready)
  @otherwise(ResultNotReady)
  @forbidden(LabOrderStatus.Reviewed, AlreadyReviewed)
  @forbidden(LabOrderStatus.Cancelled, OrderCancelled)
  @forbidden(LabOrderStatus.Rejected, OrderRejected)
  @guard("clinicVet", NotClinicVet)
  @to(LabOrderStatus.Reviewed)
  @effect("reviewedBy", "actor.id")
  @effect("reviewedAt", "now")
  @emits(LabResultReviewed)
  ReviewLabResult(): void;
}

@views(LabOrder)
interface LabOrderViews {
  @label("Анализы приёма")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @filter("self.visitId == input.visitId && canSee")
  @orderBy("submittedAt")
  LabOrdersOfVisit(visitId: string): LabOrder[];

  /** Направление, если участнику можно открыть его результат: персоналу филиала — сразу, владельцу — когда врач посмотрел. */
  @label("Направление с результатом")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @filter("self.id == input.labOrderId && has(self.result) && self.result.fileId == input.fileId && canSee && (actor.role != 'Owner' || self.status == 'Reviewed')")
  LabOrderWithResult(labOrderId: string, @label("файл") fileId: string): LabOrder[];

  /** Что отправить в лабораторию. */
  @label("Ждут отправки")
  @by(Actor.System)
  @filter("self.status == 'Waiting'")
  @orderBy("submittedAt")
  LabOrdersToSend(): LabOrder[];

  /** Чьи результаты надо забрать. */
  @label("Ждут файла результата")
  @by(Actor.System)
  @filter("self.status == 'Receiving'")
  @orderBy("submittedAt")
  LabResultsToFetch(): LabOrder[];
}

/** Лаборатория сообщает, что анализ готов; файл сервис забирает у неё сам. */
@message
model LabResultArrived {
  labOrderId: string;
  resultId: string;
}

@event
@label("Направили на анализ")
model LabTestOrdered {
  labOrderId: string;
  visitId: string;
  vetId: string;
  serviceCode: string;
}

@event
@label("Лаборатория отказала")
@notify(#{
  to: "event.vetId",
  text: "'Лаборатория отказала: ' + service.title + ', ' + pet.name + '. ' + event.rejectReason",
  link: "'/visits/' + event.visitId",
})
model LabOrderRejected {
  labOrderId: string;
  visitId: string;
  vetId: string;
  @ref(Pet, "pet") petId: string;
  @ref(PriceItem, "service") serviceCode: string;
  rejectReason: string;
}

@event
@label("Неизвестно, дошла ли заявка")
@notify(#{
  to: "event.vetId",
  text: "'Неизвестно, дошла ли заявка в лабораторию: ' + service.title + ', ' + pet.name + '. Отправьте снова или отмените'",
  link: "'/visits/' + event.visitId",
})
model LabOrderUnclear {
  labOrderId: string;
  visitId: string;
  vetId: string;
  @ref(Pet, "pet") petId: string;
  @ref(PriceItem, "service") serviceCode: string;
}

@event
@label("Результат анализа готов")
@notify(#{
  to: "event.vetId",
  text: "'Готов результат: ' + service.title + ', ' + pet.name",
  link: "'/visits/' + event.visitId",
})
model LabResultReady {
  labOrderId: string;
  visitId: string;
  vetId: string;
  @ref(Pet, "pet") petId: string;
  @ref(PriceItem, "service") serviceCode: string;
}

@event
@label("Врач посмотрел результат")
@notify(#{
  to: "event.ownerId",
  text: "'Готов анализ: ' + service.title + ', ' + pet.name",
  link: "'/visits/' + event.visitId",
})
model LabResultReviewed {
  labOrderId: string;
  visitId: string;
  ownerId: string;
  @ref(Pet, "pet") petId: string;
  @ref(PriceItem, "service") serviceCode: string;
}

import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Приём ======================

/** Приём идёт, пока врач его не завершит; завершённый приём не меняется. */
@label("Статус приёма")
enum VisitStatus {
  @label("идёт") InProgress,
  @label("завершён") Completed,
}

/** Назначение врача: препарат, как принимать, сколько дней. */
@label("Назначение")
model Prescription {
  @label("препарат") drug: string;
  @label("как принимать") dosage: string;
  @label("дней") days: int32;
}

/** Препарат, который дали на приёме: цена — на этот момент, стоимость округляется до копейки. */
@label("Препарат на приёме")
model VisitDrug {
  @label("препарат на складе") stockId: string;
  @label("код препарата") drugCode: string;
  @label("препарат") title: string;
  @label("количество") quantity: Quantity;
  @label("цена за единицу, коп.") price: Money;
  @label("стоимость, коп.") cost: Money;
}

/** Файл к приёму: анализ, снимок. Содержимое — в хранилище файлов, здесь — сведения о нём. */
@label("Файл")
model VisitFile {
  ...File;
  @label("приложен") addedAt: utcDateTime;
}

/**
 * Приём пришедшего питомца: осмотр, диагноз, назначения, оказанные услуги и прививки. Начинает его врач филиала
 * из записи; завершает — тоже врач филиала, после осмотра: запись на приём тогда завершается.
 */
@label("Приём")
@aggregate
@initial(VisitStatus.InProgress)
@terminal(VisitStatus.Completed)
@terminalError(VisitClosed)
@noDelete
@hasMany("drugIssues", DrugIssue, "visitId")
@rule("clinicVet", "actor.id in clinic.vetIds", "врач филиала")
@rule("clinicMedic", "actor.id in clinic.vetIds || actor.id in clinic.nurseIds", "врач или медсестра филиала")
@rule(
  "canSee",
  "actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || clinicMedic || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",
  "свой питомец или персонал филиала"
)
@rule("operationStarted", "services.exists(s, has(s.needsConsent) && s.needsConsent)", "в приёме отмечена операция")
@readBy(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
@readGuard("canSee")
@sample(#{
  id: "visit_1",
  appointmentId: "appointment_1",
  clinicId: "msk_center",
  petId: "pet_1",
  ownerId: "owner_1",
  vetId: "1001",
  startedAt: "2026-11-10T07:05:00Z",
  prescriptions: #[],
  serviceCodes: #[],
  drugs: #[],
  vaccineCodes: #[],
  files: #[],
})
@sampleFor(VisitStatus.Completed, #{ examination: "состояние удовлетворительное", completedAt: "2026-11-10T07:40:00Z" })
@invariant("visit-completed", "(self.status == 'Completed') == has(self.completedAt)")
@invariant("visit-completed-exam", "self.status != 'Completed' || has(self.examination)")
model Visit {
  @label("приём") id: string;
  @label("статус") @status status: VisitStatus;
  @label("запись") @ref(Appointment, "appointment") appointmentId: string;
  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("питомец") @ref(Pet, "pet") petId: string;
  @label("владелец") @ref(Owner, "owner") ownerId: string;
  @label("врач") @ref(Staff, "vet") vetId: string;
  @label("начат") startedAt: utcDateTime;

  /** Что врач увидел на осмотре — свободным текстом. */
  @label("осмотр") examination?: string;

  @label("диагноз") @ref(Diagnosis, "diagnosis") diagnosisCode?: string;
  @label("назначения") prescriptions: Prescription[];

  /** Услуги прейскуранта, оказанные на приёме: по ним выставляется счёт. */
  @label("услуги") @refs(PriceItem, "services") serviceCodes: string[];

  /** Препараты со склада филиала: тоже попадают в счёт. */
  @label("препараты") drugs: VisitDrug[];

  @label("прививки") vaccineCodes: string[];

  /** Анализы и снимки: до 10 файлов. */
  @label("файлы") files: VisitFile[];

  /** Скан подписанного согласия на операцию — один на приём; хранится три года. */
  @label("согласие на операцию") consent?: VisitFile;

  @label("завершён") completedAt?: utcDateTime;
  @label("счёт") @ref(Invoice, "invoice") invoiceId?: string;
}

/** Приём завершён — он больше не меняется. */
@error
model VisitClosed {}
@error
model VisitAlreadyStarted {}
@error
model NotCheckedIn {}
@error
model ExamEmpty {}
/** Завершить приём можно только после осмотра. */
@error
model ExamMissing {}
@error
model DiagnosisInactive {}
@error
model DrugEmpty {}
@error
model DosageEmpty {}
@error
model DaysInvalid {}
@error
model ServiceInactive {}
@error
model ServiceAlreadyAdded {}
@error
model ServiceNotAdded {}
@error
model VaccineInactive {}
/** Эту прививку на приёме уже сделали. */
@error
model AlreadyVaccinated {}
/** К приёму прикладывают PDF, JPEG и PNG. */
@error
model FileTypeNotAllowed {}
/** Файл — до 20 МБ. */
@error
model FileTooLarge {}
@error
model FileEmpty {}
/** К приёму — не больше 10 файлов. */
@error
model TooManyFiles {}
@error
model FileAlreadyAttached {}
@error
model FileNotAttached {}
/** Операцию отмечают только с подписанным согласием владельца. */
@error
model ConsentMissing {}
/** Эту услугу делает не лаборатория. */
@error
model NotLabTest {}
/** Анализ отмечают направлением в лабораторию, а убирают отменой направления. */
@error
model LabTestNeedsOrder {}
/** Операция отмечена — согласие, по которому её начали, уже не заменить. */
@error
model OperationStarted {}

@commands(Visit)
interface VisitCommands {
  /** Записать осмотр и диагноз; повторная запись заменяет прежнюю. */
  @label("Записать осмотр")
  @by(Actor.Vet)
  @from(VisitStatus.InProgress)
  @keepStatus
  @guard("clinicVet", NotClinicVet)
  @guard("!has(input.diagnosisCode) || diagnosis.status == 'Active'", DiagnosisInactive)
  @effect("examination", "input.examination")
  @effect("diagnosisCode", "input.diagnosisCode")
  RecordExam(
    @label("осмотр")
    @trim
    @nonEmpty(ExamEmpty)
    examination: string,

    @label("диагноз") @ref(Diagnosis, "diagnosis") diagnosisCode?: string,
  ): void;

  @label("Назначить лечение")
  @by(Actor.Vet)
  @from(VisitStatus.InProgress)
  @keepStatus
  @guard("clinicVet", NotClinicVet)
  @effect("prescriptions", "self.prescriptions + [{'drug': input.drug, 'dosage': input.dosage, 'days': input.days}]")
  Prescribe(
    @label("препарат")
    @trim
    @nonEmpty(DrugEmpty)
    drug: string,

    @label("как принимать")
    @trim
    @nonEmpty(DosageEmpty)
    dosage: string,

    @label("дней") @atLeast(1, DaysInvalid) days: int32,
  ): void;

  /** Отметить оказанную услугу прейскуранта — она попадёт в счёт. */
  @label("Добавить услугу")
  @by(Actor.Vet, Actor.Nurse)
  @from(VisitStatus.InProgress)
  @keepStatus
  @guard("clinicMedic", NotClinicStaff)
  @guard("service.status == 'Active'", ServiceInactive)
  @guard("!(input.serviceCode in self.serviceCodes)", ServiceAlreadyAdded)
  @guard("!has(service.labTest) || !service.labTest", LabTestNeedsOrder)
  @guard("!has(service.needsConsent) || !service.needsConsent || has(self.consent)", ConsentMissing)
  @effect("serviceCodes", "self.serviceCodes + [input.serviceCode]")
  AddService(@label("услуга") @ref(PriceItem, "service") serviceCode: string): void;

  @label("Убрать услугу")
  @by(Actor.Vet, Actor.Nurse)
  @from(VisitStatus.InProgress)
  @keepStatus
  @guard("clinicMedic", NotClinicStaff)
  @guard("input.serviceCode in self.serviceCodes", ServiceNotAdded)
  @guard("!services.exists(s, s.id == input.serviceCode && has(s.labTest) && s.labTest)", LabTestNeedsOrder)
  @effect("serviceCodes", "self.serviceCodes.filter(c, c != input.serviceCode)")
  RemoveService(@label("услуга") serviceCode: string): void;

  /**
   * Дать препарат: он списывается со склада филиала из партии, которая истекает раньше, и попадает в счёт. Просроченный не выдаётся;
   * не хватает остатка — отказ.
   */
  @label("Дать препарат")
  @by(Actor.Vet, Actor.Nurse)
  @from(VisitStatus.InProgress)
  @guard("clinicMedic", NotClinicStaff)
  @guard("stock.clinicId == self.clinicId", DrugOfOtherClinic)
  @guard("!self.drugs.exists(d, d.stockId == input.stockId)", DrugAlreadyGiven)
  @effect(
    "drugs",
    "self.drugs + [{'stockId': input.stockId, 'drugCode': stock.drugCode, 'title': stock.drug.title, 'quantity': input.quantity, 'price': stock.drug.price, 'cost': (stock.drug.price * input.quantity + 50) / 100}]"
  )
  @branch(#{
    to: VisitStatus.InProgress,
    invokes: #[#{ command: "stock.TakeDrug", args: #{ visitId: "self.id", quantity: "input.quantity" } }],
  })
  GiveDrug(
    @label("препарат на складе") @ref(DrugStock, "stock") stockId: string,

    @label("количество")
    @atLeast(1, QuantityInvalid)
    @atMost(100000000, QuantityTooBig)
    quantity: Quantity,
  ): void;

  /** Убрать препарат с приёма: всё взятое возвращается в те же партии. Вернуть часть нельзя — убирают и дают заново. */
  @label("Убрать препарат")
  @by(Actor.Vet, Actor.Nurse)
  @from(VisitStatus.InProgress)
  @guard("clinicMedic", NotClinicStaff)
  @guard("self.drugs.exists(d, d.stockId == input.stockId)", DrugNotGiven)
  @effect("drugs", "self.drugs.filter(d, d.stockId != input.stockId)")
  @branch(#{
    to: VisitStatus.InProgress,
    invokesEach: #{
      command: "drugIssues.ReturnDrug",
      when: "item.status == 'Issued' && item.stockId == input.stockId",
    },
  })
  RemoveDrug(@label("препарат на складе") stockId: string): void;

  /** Направить на анализ во внешнюю лабораторию: анализ — среди услуг приёма, заявку отправляет сервис. */
  @label("Направить на анализ")
  @by(Actor.Vet)
  @from(VisitStatus.InProgress)
  @guard("clinicVet", NotClinicVet)
  @guard("service.status == 'Active'", ServiceInactive)
  @guard("has(service.labTest) && service.labTest", NotLabTest)
  @guard("!(input.serviceCode in self.serviceCodes)", ServiceAlreadyAdded)
  @effect("serviceCodes", "self.serviceCodes + [input.serviceCode]")
  @branch(#{
    to: VisitStatus.InProgress,
    creates: #{
      aggregate: "LabOrder",
      status: LabOrderStatus.Waiting,
      set: #{
        visitId: "self.id",
        clinicId: "self.clinicId",
        petId: "self.petId",
        ownerId: "self.ownerId",
        vetId: "self.vetId",
        serviceCode: "input.serviceCode",
        submittedAt: "now",
      },
      emits: #["LabTestOrdered"],
    },
  })
  OrderLabTest(@label("анализ") @ref(PriceItem, "service") serviceCode: string): void;

  /** Направление отменено или лаборатория отказала — анализа в услугах больше нет. */
  @label("Убрать анализ")
  @by(Actor.System)
  @internalCommand
  @from(VisitStatus.InProgress)
  @keepStatus
  @effect("serviceCodes", "self.serviceCodes.filter(c, c != input.serviceCode)")
  DropLabTest(serviceCode: string): void;

  /**
   * Сделать прививку: у питомца появляется прививка со сроком следующей (интервал — по виду животного),
   * прежняя прививка той же вакциной заменяется новой.
   */
  @label("Сделать прививку")
  @by(Actor.Vet, Actor.Nurse)
  @from(VisitStatus.InProgress)
  @guard("clinicMedic", NotClinicStaff)
  @guard("vaccine.status == 'Active'", VaccineInactive)
  @guard("!(input.vaccineCode in self.vaccineCodes)", AlreadyVaccinated)
  @effect("vaccineCodes", "self.vaccineCodes + [input.vaccineCode]")
  @branch(#{
    to: VisitStatus.InProgress,
    invokes: #[
      #{
        command: "pet.RecordVaccination",
        args: #{ vaccineCode: "input.vaccineCode", visitId: "self.id", clinicId: "self.clinicId" },
      }
    ],
  })
  Vaccinate(@label("вакцина") @ref(Vaccine, "vaccine") vaccineCode: string): void;

  /** Приложить анализ или снимок. Файл приходит вместе с запросом; вид — по содержимому, а не по имени. */
  @label("Приложить файл")
  @by(Actor.Vet)
  @from(VisitStatus.InProgress)
  @keepStatus
  @guard("clinicVet", NotClinicVet)
  @guard("!self.files.exists(f, f.fileId == input.fileId)", FileAlreadyAttached)
  @guard("size(self.files) < 10", TooManyFiles)
  @effect(
    "files",
    "self.files + [{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size, 'addedAt': now}]"
  )
  AttachFile(
    @file(#{
      resource: "files",
      max: "20MB",
      types: #["application/pdf", "image/jpeg", "image/png"],
      open: "VisitWithFile",
    })
    file: File,
  ): void;

  /** Убрать ошибочно приложенный файл: он удаляется из хранилища, запись о нём остаётся в журнале. */
  @label("Убрать файл")
  @by(Actor.Vet)
  @from(VisitStatus.InProgress)
  @keepStatus
  @guard("clinicVet", NotClinicVet)
  @guard("self.files.exists(f, f.fileId == input.fileId)", FileNotAttached)
  @effect("files", "self.files.filter(f, f.fileId != input.fileId)")
  RemoveFile(@label("файл") fileId: string): void;

  /** Приложить скан подписанного согласия на операцию. Пока операция не отмечена, новый скан заменяет прежний. */
  @label("Приложить согласие")
  @by(Actor.Receptionist, Actor.Vet)
  @from(VisitStatus.InProgress)
  @keepStatus
  @guard("clinicVet || actor.id in clinic.receptionistIds", NotClinicStaff)
  @guard("!has(self.consent) || !operationStarted", OperationStarted)
  @effect(
    "consent",
    "{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size, 'addedAt': now}"
  )
  AttachConsent(
    @file(#{
      resource: "consents",
      max: "20MB",
      types: #["application/pdf", "image/jpeg", "image/png"],
      open: "VisitWithFile",
    })
    file: File,
  ): void;

  /** Завершить приём после осмотра: запись на приём завершается, по оказанным услугам и препаратам выставляется счёт. */
  @label("Завершить приём")
  @by(Actor.Vet)
  @from(VisitStatus.InProgress)
  @guard("clinicVet", NotClinicVet)
  @guard("has(self.examination)", ExamMissing)
  @effect("completedAt", "now")
  @branch(#{
    to: VisitStatus.Completed,
    invokes: #[#{ command: "appointment.CompleteVisit" }],
    emits: #["VisitCompleted"],
    creates: #{
      aggregate: "Invoice",
      status: InvoiceStatus.Issued,
      when: "size(self.serviceCodes) > 0 || size(self.drugs) > 0",
      backlink: "invoiceId",
      emits: #["InvoiceIssued"],
      set: #{
        visitId: "self.id",
        clinicId: "self.clinicId",
        petId: "self.petId",
        ownerId: "self.ownerId",
        lines: "services.map(s, {'serviceCode': s.id, 'title': s.title, 'price': s.price}) + self.drugs.map(d, {'serviceCode': d.drugCode, 'title': d.title, 'quantity': d.quantity, 'price': d.cost})",
        total: "sum(services.map(s, s.price)) + sum(self.drugs.map(d, d.cost))",
        paid: "0",
        payments: "[]",
        issuedAt: "now",
      },
    },
  })
  Complete(): void;
}

@views(Visit)
interface VisitViews {
  /** История приёмов питомца — от последнего: владельцу — вся, персоналу — приёмы своего филиала. */
  @label("Приёмы питомца")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @guard("actor.role != 'Owner' || pet.ownerId == actor.id", NotYourPet)
  @filter("self.petId == input.petId && canSee")
  @orderBy("-startedAt")
  VisitsOfPet(@ref(Pet, "pet") petId: string): Visit[];

  /** Приём с этим файлом, если участнику можно его открыть: персоналу филиала и владельцу питомца; согласие — кроме медсестры. */
  @label("Приём с файлом")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @filter("self.id == input.visitId && canSee && (self.files.exists(f, f.fileId == input.fileId) || has(self.consent) && self.consent.fileId == input.fileId && actor.role != 'Nurse')")
  VisitWithFile(visitId: string, @label("файл") fileId: string): Visit[];
}

@event
@label("Приём начат")
model VisitStarted {
  visitId: string;
  appointmentId: string;
  clinicId: string;
  petId: string;
  vetId: string;
}

@event
@label("Приём завершён")
model VisitCompleted {
  visitId: string;
  appointmentId: string;
  clinicId: string;
  petId: string;
  ownerId: string;
  serviceCodes: string[];
}

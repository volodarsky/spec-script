import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Запись на приём ======================

/** Запись: заявка владельца → подтверждена регистратурой → питомец пришёл → приём завершён; или отменена, или не пришёл. */
@label("Статус записи")
enum AppointmentStatus {
  @label("заявка") Requested,
  @label("подтверждена") Confirmed,
  @label("пришёл") CheckedIn,
  @label("завершена") Completed,
  @label("отменена") Cancelled,
  @label("не пришёл") NoShow,
}

/**
 * Запись питомца на приём к врачу филиала. Номер — «ПР-год-номер». У врача на одно время — одна действующая запись.
 * Владелец видит свои записи, персонал — записи своего филиала.
 */
@label("Запись на приём")
@aggregate
@initial(AppointmentStatus.Requested)
@terminal(AppointmentStatus.Completed, AppointmentStatus.Cancelled, AppointmentStatus.NoShow)
@terminalError(AppointmentClosed)
@noDelete
@uniqueBy(#["vetId", "startsAt"], SlotTaken, "self.status in ['Requested', 'Confirmed', 'CheckedIn']")
@indexBy(#["clinicId", "startsAt"])
@rule(
  "clinicStaff",
  "actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",
  "сотрудник филиала"
)
@rule(
  "clinicDesk",
  "actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",
  "регистратура или управляющий филиала"
)
@rule(
  "canSee",
  "actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || clinicStaff",
  "своя запись или персонал филиала"
)
@rule(
  "yearPlanned",
  "clinic.calendar.years.exists(y, date(input.startsAt).startsWith(y))",
  "год приёма есть в календаре сети"
)
@rule(
  "clinicClosed",
  "date(input.startsAt) in clinic.calendar.holidays && !(date(input.startsAt) in clinic.workHolidays)",
  "филиал закрыт в день приёма"
)
@rule(
  "inShortDay",
  "!(date(input.startsAt) in clinic.calendar.shortDays) || minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) <= clinic.closesAt - 120",
  "в короткий день (филиал закрывается на час раньше) приём начинается не позже чем за час до закрытия"
)
@readBy(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
@readGuard("canSee")
@sample(#{
  id: "appointment_1",
  number: "ПР-2026-00001",
  clinicId: "msk_center",
  petId: "pet_1",
  ownerId: "owner_1",
  vetId: "1001",
  startsAt: "2026-11-10T07:00:00Z",
  reason: "плановый осмотр",
})
@sampleFor(AppointmentStatus.CheckedIn, #{ checkedInAt: "2026-11-10T06:55:00Z" })
@sampleFor(AppointmentStatus.Completed, #{ checkedInAt: "2026-11-10T06:55:00Z" })
@sampleFor(AppointmentStatus.Cancelled, #{ cancelReason: "владелец передумал" })
@invariant("appt-cancel-reason", "(self.status == 'Cancelled') == has(self.cancelReason)")
@invariant("appt-checked-in", "!(self.status in ['CheckedIn', 'Completed']) || has(self.checkedInAt)")
model Appointment {
  @label("запись") id: string;
  @label("статус") @status status: AppointmentStatus;

  @label("номер")
  @number("ПР-{yyyy}-{seq:5}")
  @unique(AppointmentNumberTaken)
  number: string;

  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("питомец") @ref(Pet, "pet") petId: string;
  @label("владелец") @ref(Owner, "owner") ownerId: string;
  @label("врач") @ref(Staff, "vet") vetId: string;
  @label("начало") startsAt: utcDateTime;
  @label("причина обращения") reason: string;
  @label("пришёл в") checkedInAt?: utcDateTime;
  @label("напоминание отправлено") remindedAt?: utcDateTime;
  @label("причина отмены") cancelReason?: string;
  @label("приём") @ref(Visit, "visit") visitId?: string;
}

/** Строка расписания филиала на день. */
@label("Строка расписания")
model AppointmentSlot {
  @label("запись") id: string; // переход из расписания в карточку записи
  @label("номер") number: string;
  @label("начало") startsAt: utcDateTime;
  @label("статус") status: AppointmentStatus;
  @label("питомец") petName: string;
  @label("врач") vetName: string;
  @label("телефон владельца") ownerPhone: string;
}

/** Запись завершена, отменена или питомец не пришёл — она больше не меняется. */
@error
model AppointmentClosed {}
/** У врача на это время уже есть запись. */
@error
model SlotTaken {}
@error
model AppointmentNumberTaken {}
/** Время приёма уже прошло — выберите будущее время. */
@error
model StartsInPast {}
/** В этот праздник филиал закрыт — выберите другой день. */
@error
model ClinicClosedThatDay {}
/** Филиал в это время ещё закрыт. */
@error
model BeforeOpening {}
/** Филиал в это время уже закрыт. */
@error
model AfterClosing {}
/** День короткий: последний приём начинается не позже чем за час до закрытия, а закрывается филиал на час раньше. */
@error
model ShortDayTooLate {}
/** Врач не работает в этом филиале. */
@error
model NotClinicVet {}
/** Сотрудник не в персонале этого филиала. */
@error
model NotClinicStaff {}
@error
model NotYourAppointment {}
/** Запись уже подтверждена. */
@error
model AlreadyConfirmed {}
/** Запись ещё не подтверждена. */
@error
model NotConfirmed {}
/** Питомец уже пришёл на приём. */
@error
model AlreadyCheckedIn {}
/** Владелец отменяет запись не позже чем за 2 часа до начала; позже — только регистратура. */
@error
model CancelTooLate {}
@error
model AlreadyReminded {}
@error
model TooEarlyToRemind {}
@error
model TooEarlyForNoShow {}
@error
model HasFutureAppointments {}
/** Время приёма ещё не наступило — заявку можно подтвердить. */
@error
model TooEarlyToExpire {}

@commands(Appointment)
interface AppointmentCommands {
  /** Владелец оставляет заявку в приложении: её подтверждает регистратура. */
  @label("Записаться")
  @by(Actor.Owner)
  @factory(#{})
  @guard("input.ownerId == actor.id", NotYourRecord)
  @guard("pet.ownerId == input.ownerId", NotYourPet)
  @guard("owner.status == 'Active'", OwnerBlocked)
  @guard("pet.status == 'Alive'", PetDeceased)
  @guard("clinic.status == 'Open'", ClinicSuspended)
  @hold("clinic")
  @guard("input.vetId in clinic.vetIds", NotClinicVet)
  @guard("input.startsAt > now", StartsInPast)
  @guard("yearPlanned", YearNotPlanned)
  @guard("!clinicClosed", ClinicClosedThatDay)
  @guard("minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) >= clinic.opensAt", BeforeOpening)
  @guard("minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) < clinic.closesAt", AfterClosing)
  @guard("inShortDay", ShortDayTooLate)
  @branch(#{
    to: AppointmentStatus.Requested,
    set: #{
      clinicId: "input.clinicId",
      petId: "input.petId",
      ownerId: "input.ownerId",
      vetId: "input.vetId",
      startsAt: "input.startsAt",
      reason: "input.reason",
    },
    emits: #["AppointmentRequested"],
  })
  Request(
    @ref(Clinic, "clinic") clinicId: string,
    @ref(Pet, "pet") petId: string,
    @ref(Owner, "owner") ownerId: string,
    @ref(Staff, "vet") vetId: string,
    startsAt: utcDateTime,
    @trim @nonEmpty(ReasonEmpty) reason: string,
  ): void;

  /** Регистратура записывает по телефону: запись сразу подтверждена. */
  @label("Записать")
  @by(Actor.Receptionist)
  @factory(#{})
  @guard("actor.id in clinic.receptionistIds", NotClinicStaff)
  @guard("pet.ownerId == input.ownerId", NotYourPet)
  @guard("owner.status == 'Active'", OwnerBlocked)
  @guard("pet.status == 'Alive'", PetDeceased)
  @guard("clinic.status == 'Open'", ClinicSuspended)
  @hold("clinic")
  @guard("input.vetId in clinic.vetIds", NotClinicVet)
  @guard("input.startsAt > now", StartsInPast)
  @guard("yearPlanned", YearNotPlanned)
  @guard("!clinicClosed", ClinicClosedThatDay)
  @guard("minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) >= clinic.opensAt", BeforeOpening)
  @guard("minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) < clinic.closesAt", AfterClosing)
  @guard("inShortDay", ShortDayTooLate)
  @branch(#{
    to: AppointmentStatus.Confirmed,
    set: #{
      clinicId: "input.clinicId",
      petId: "input.petId",
      ownerId: "input.ownerId",
      vetId: "input.vetId",
      startsAt: "input.startsAt",
      reason: "input.reason",
    },
    emits: #["AppointmentConfirmed"],
  })
  Book(
    @ref(Clinic, "clinic") clinicId: string,
    @ref(Pet, "pet") petId: string,
    @ref(Owner, "owner") ownerId: string,
    @ref(Staff, "vet") vetId: string,
    startsAt: utcDateTime,
    @trim @nonEmpty(ReasonEmpty) reason: string,
  ): void;

  /** Пришли без записи: регистратура оформляет запись на сейчас — питомец уже пришёл. */
  @label("Принять без записи")
  @by(Actor.Receptionist)
  @factory(#{})
  @guard("actor.id in clinic.receptionistIds", NotClinicStaff)
  @guard("pet.ownerId == input.ownerId", NotYourPet)
  @guard("owner.status == 'Active'", OwnerBlocked)
  @guard("pet.status == 'Alive'", PetDeceased)
  @guard("clinic.status == 'Open'", ClinicSuspended)
  @hold("clinic")
  @guard("input.vetId in clinic.vetIds", NotClinicVet)
  @branch(#{
    to: AppointmentStatus.CheckedIn,
    set: #{
      clinicId: "input.clinicId",
      petId: "input.petId",
      ownerId: "input.ownerId",
      vetId: "input.vetId",
      startsAt: "now",
      checkedInAt: "now",
      reason: "input.reason",
    },
    emits: #["AppointmentCheckedIn"],
  })
  WalkIn(
    @ref(Clinic, "clinic") clinicId: string,
    @ref(Pet, "pet") petId: string,
    @ref(Owner, "owner") ownerId: string,
    @ref(Staff, "vet") vetId: string,
    @trim @nonEmpty(ReasonEmpty) reason: string,
  ): void;

  @label("Подтвердить")
  @by(Actor.Receptionist, Actor.Manager)
  @from(AppointmentStatus.Requested)
  @forbidden(AppointmentStatus.Confirmed, AlreadyConfirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @guard("clinicDesk", NotClinicStaff)
  @to(AppointmentStatus.Confirmed)
  @emits(AppointmentConfirmed)
  Confirm(): void;

  /** Отменить: владелец — свою и не позже чем за 2 часа до начала; регистратура или управляющий филиала — в любое время до прихода. */
  @label("Отменить")
  @by(Actor.Owner, Actor.Receptionist, Actor.Manager)
  @from(AppointmentStatus.Requested, AppointmentStatus.Confirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @guard("actor.role != 'Owner' || self.ownerId == actor.id", NotYourAppointment)
  @guard("actor.role != 'Owner' || minutesBetween(now, self.startsAt) >= 120", CancelTooLate)
  @guard("actor.role == 'Owner' || clinicDesk", NotClinicStaff)
  @to(AppointmentStatus.Cancelled)
  @effect("cancelReason", "input.reason")
  @emits(AppointmentCancelled)
  Cancel(@trim @nonEmpty(ReasonEmpty) reason: string): void;

  @label("Отметить приход")
  @by(Actor.Receptionist, Actor.Manager)
  @from(AppointmentStatus.Confirmed)
  @forbidden(AppointmentStatus.Requested, NotConfirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @guard("clinicDesk", NotClinicStaff)
  @to(AppointmentStatus.CheckedIn)
  @effect("checkedInAt", "now")
  @emits(AppointmentCheckedIn)
  CheckIn(): void;

  /** Перенести на другое время или к другому врачу того же филиала. */
  @label("Перенести")
  @by(Actor.Receptionist, Actor.Manager)
  @from(AppointmentStatus.Requested, AppointmentStatus.Confirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @keepStatus
  @guard("clinicDesk", NotClinicStaff)
  @hold("clinic")
  @guard("input.vetId in clinic.vetIds", NotClinicVet)
  @guard("input.startsAt > now", StartsInPast)
  @guard("yearPlanned", YearNotPlanned)
  @guard("!clinicClosed", ClinicClosedThatDay)
  @guard("minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) >= clinic.opensAt", BeforeOpening)
  @guard("minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) < clinic.closesAt", AfterClosing)
  @guard("inShortDay", ShortDayTooLate)
  @effect("startsAt", "input.startsAt")
  @effect("vetId", "input.vetId")
  @effect("remindedAt", "null")
  Reschedule(startsAt: utcDateTime, vetId: string): void;

  /** Напоминание владельцу — за сутки до начала, один раз. Запускает таймер. */
  @label("Напомнить")
  @by(Actor.System)
  @timer(#{ view: "DueReminders", every: "minute" })
  @from(AppointmentStatus.Confirmed)
  @forbidden(AppointmentStatus.Requested, NotConfirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @keepStatus
  @guard("!has(self.remindedAt)", AlreadyReminded)
  @guard("minutesBetween(now, self.startsAt) <= 1440", TooEarlyToRemind)
  @effect("remindedAt", "now")
  @emits(AppointmentReminder)
  Remind(): void;

  /** Не пришёл: через 30 минут после начала подтверждённой записи. Запускает таймер. */
  @label("Отметить неявку")
  @by(Actor.System)
  @timer(#{ view: "NoShowCandidates", every: "minute" })
  @from(AppointmentStatus.Confirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @guard("minutesBetween(self.startsAt, now) >= 30", TooEarlyForNoShow)
  @to(AppointmentStatus.NoShow)
  @emits(AppointmentMissed)
  MarkNoShow(): void;

  /** Заявку не подтвердили до начала приёма — она отменяется сама, владельцу приходит сообщение. Запускает таймер. */
  @label("Отменить неподтверждённую")
  @by(Actor.System)
  @timer(#{ view: "ExpiredRequests", every: "minute" })
  @from(AppointmentStatus.Requested)
  @forbidden(AppointmentStatus.Confirmed, AlreadyConfirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @guard("minutesBetween(self.startsAt, now) >= 0", TooEarlyToExpire)
  @to(AppointmentStatus.Cancelled)
  @effect("cancelReason", "'не подтверждена'")
  @emits(AppointmentCancelled)
  ExpireRequest(): void;

  /** Врач филиала начинает приём пришедшего питомца — один приём на запись. */
  @label("Начать приём")
  @by(Actor.Vet)
  @from(AppointmentStatus.CheckedIn)
  @forbidden(AppointmentStatus.Requested, NotCheckedIn)
  @forbidden(AppointmentStatus.Confirmed, NotCheckedIn)
  @keepStatus
  @guard("actor.id in clinic.vetIds", NotClinicVet)
  @guard("!has(self.visitId)", VisitAlreadyStarted)
  @creates(
    Visit,
    VisitStatus.InProgress,
    #{
      backlink: "visitId",
      emits: #["VisitStarted"],
      set: #{
        appointmentId: "self.id",
        clinicId: "self.clinicId",
        petId: "self.petId",
        ownerId: "self.ownerId",
        vetId: "actor.id",
        startedAt: "now",
      },
    }
  )
  StartVisit(): void;

  /** Приём завершён — запись завершается (вызывает «Завершить приём»). */
  @label("Завершить: приём окончен")
  @by(Actor.System)
  @internalCommand
  @from(AppointmentStatus.CheckedIn)
  @forbidden(AppointmentStatus.Requested, NotCheckedIn)
  @forbidden(AppointmentStatus.Confirmed, NotCheckedIn)
  @to(AppointmentStatus.Completed)
  CompleteVisit(): void;

  /** Питомец умер — его будущие записи отменяются (вызывает «Отметить смерть»). */
  @label("Отменить: питомец умер")
  @by(Actor.System)
  @internalCommand
  @from(AppointmentStatus.Requested, AppointmentStatus.Confirmed)
  @forbidden(AppointmentStatus.CheckedIn, AlreadyCheckedIn)
  @to(AppointmentStatus.Cancelled)
  @effect("cancelReason", "'питомец умер'")
  @emits(AppointmentCancelled)
  CancelForDeceased(): void;
}

@views(Appointment)
interface AppointmentViews {
  /** Записи владельца: ему в приложении — все, регистратуре — записи своего филиала. */
  @label("Мои записи")
  @by(Actor.Owner, Actor.Receptionist)
  @guard("actor.role != 'Owner' || input.ownerId == actor.id", NotYourRecord)
  @filter("self.ownerId == input.ownerId && canSee")
  @orderBy("startsAt")
  AppointmentsOfOwner(ownerId: string): Appointment[];

  /** Расписание филиала на день: по врачам (ФИО), у врача — по времени; питомец, врач, телефон владельца. Видит персонал филиала. */
  @label("Расписание филиала на день")
  @by(Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @guard("clinicStaff", NotClinicStaff)
  @filter("self.clinicId == input.clinicId && date(self.startsAt) == input.day && self.status != 'Cancelled'")
  @orderBy("vet.name", "startsAt")
  @project(#{
    id: "self.id",
    number: "self.number",
    startsAt: "self.startsAt",
    status: "self.status",
    petName: "pet.name",
    vetName: "vet.name",
    ownerPhone: "owner.phone",
  })
  ClinicDay(@ref(Clinic, "clinic") clinicId: string, day: plainDate): AppointmentSlot[];

  /** Будущие записи филиала на дни, в которые он закрыт: их переносят или отменяют. */
  @label("Записи на закрытые дни")
  @by(Actor.Receptionist, Actor.Manager)
  @guard("clinicDesk", NotClinicStaff)
  @filter("self.clinicId == input.clinicId && self.status in ['Requested', 'Confirmed'] && self.startsAt > now && date(self.startsAt) in clinic.calendar.holidays && !(date(self.startsAt) in clinic.workHolidays)")
  @orderBy("startsAt")
  @project(#{
    id: "self.id",
    number: "self.number",
    startsAt: "self.startsAt",
    status: "self.status",
    petName: "pet.name",
    vetName: "vet.name",
    ownerPhone: "owner.phone",
  })
  AppointmentsOnClosedDays(@ref(Clinic, "clinic") clinicId: string): AppointmentSlot[];

  /** Кому пора напомнить: подтверждённые записи, до начала которых меньше суток. */
  @label("Пора напомнить")
  @by(Actor.System)
  @filter("self.status == 'Confirmed' && !has(self.remindedAt) && minutesBetween(now, self.startsAt) <= 1440")
  @orderBy("startsAt")
  DueReminders(): Appointment[];

  /** Подтверждённые записи, по которым питомец не пришёл за 30 минут. */
  @label("Кандидаты в неявку")
  @by(Actor.System)
  @filter("self.status == 'Confirmed' && minutesBetween(self.startsAt, now) >= 30")
  @orderBy("startsAt")
  NoShowCandidates(): Appointment[];
  /** Заявки, время которых наступило, а их не подтвердили. */
  @label("Просроченные заявки")
  @by(Actor.System)
  @filter("self.status == 'Requested' && minutesBetween(self.startsAt, now) >= 0")
  @orderBy("startsAt")
  ExpiredRequests(): Appointment[];
}

// ---------- события и уведомления владельцу ----------

@event
@label("Заявка на приём")
model AppointmentRequested {
  appointmentId: string;
  number: string;
  clinicId: string;
  petId: string;
  ownerId: string;
  startsAt: utcDateTime;
}

@event
@label("Запись подтверждена")
@notify(#{
  to: "event.ownerId",
  key: "'appt:' + event.appointmentId",
  link: "'/appointments/' + event.appointmentId",
  text: "'Запись ' + event.number + ' подтверждена: ' + clinic.name + ', ' + pet.name",
})
model AppointmentConfirmed {
  appointmentId: string;
  number: string;
  @ref(Clinic, "clinic") clinicId: string;
  @ref(Pet, "pet") petId: string;
  ownerId: string;
  startsAt: utcDateTime;
}

@event
@label("Напоминание о приёме")
@notify(#{
  to: "event.ownerId",
  key: "'appt:' + event.appointmentId",
  link: "'/appointments/' + event.appointmentId",
  text: "'Напоминание: приём по записи ' + event.number + ' — в течение суток, ' + clinic.name",
})
model AppointmentReminder {
  appointmentId: string;
  number: string;
  @ref(Clinic, "clinic") clinicId: string;
  ownerId: string;
  startsAt: utcDateTime;
}

@event
@label("Запись отменена")
@unnotify(#{ key: "'appt:' + event.appointmentId" })
@notify(#{
  to: "event.ownerId",
  link: "'/appointments/' + event.appointmentId",
  text: "'Запись ' + event.number + ' отменена: ' + event.cancelReason",
})
model AppointmentCancelled {
  appointmentId: string;
  number: string;
  ownerId: string;
  cancelReason: string;
}

@event
@label("Питомец пришёл")
@unnotify(#{ key: "'appt:' + event.appointmentId" })
model AppointmentCheckedIn {
  appointmentId: string;
  number: string;
  clinicId: string;
  petId: string;
  vetId: string;
}

@event
@label("Питомец не пришёл")
@notify(#{
  to: "event.ownerId",
  text: "'Вы пропустили приём по записи ' + event.number + ' — запишитесь снова в приложении'",
})
model AppointmentMissed {
  appointmentId: string;
  number: string;
  ownerId: string;
}

import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Филиал ======================

/** Филиал работает или временно закрыт (ремонт, санитарный день): в закрытый не записывают. */
@label("Статус филиала")
enum ClinicStatus {
  @label("работает") Open,
  @label("временно закрыт") Suspended,
}

/** Филиал сети: адрес, телефон и персонал по ролям. Код филиала задаёт администратор сети: msk_center. */
@label("Филиал")
@aggregate
@idKey("text", #{ column: "code" })
@initial(ClinicStatus.Open)
@terminal
@noDelete
@hasMany("appointments", Appointment, "clinicId")
@hasMany("drugStocks", DrugStock, "clinicId")
@rule(
  "onStaff",
  "input.staffId in self.vetIds || input.staffId in self.nurseIds || input.staffId in self.receptionistIds || input.staffId in self.managerIds",
  "сотрудник в персонале филиала"
)
@sample(#{
  id: "msk_center",
  name: "Центральный",
  address: "Москва, ул. Лесная, 1",
  phone: "+74950000001",
  vetIds: #["1001"],
  nurseIds: #[],
  receptionistIds: #[],
  managerIds: #[],
  calendarId: "network",
  opensAt: 540,
  closesAt: 1260,
  workHolidays: #[],
})
@invariant("clinic-hours", "self.opensAt < self.closesAt")
model Clinic {
  @label("код филиала") id: string;
  @label("статус") @status status: ClinicStatus;
  @label("название") name: string;
  @label("адрес") address: string;
  @label("телефон") phone: string;
  @label("врачи") @refs(Staff, "vets") vetIds: string[];
  @label("медсёстры") @refs(Staff, "nurses") nurseIds: string[];
  @label("администраторы регистратуры") @refs(Staff, "receptionists") receptionistIds: string[];
  @label("управляющие") @refs(Staff, "managers") managerIds: string[];
  @label("календарь") @ref(Calendar, "calendar") calendarId: string;

  /** Часы работы — одни на все дни, минуты от полуночи: 540 — 09:00. */
  @label("открывается, мин. от полуночи") opensAt: int32;

  @label("закрывается, мин. от полуночи") closesAt: int32;

  /** Праздники, в которые филиал всё-таки работает. */
  @label("работает в праздники") workHolidays: plainDate[];
}

@error
model ClinicCodeInvalid {}
@error
model StaffNotActive {}
@error
model AlreadyOnStaff {}
@error
model NotOnStaff {}
/** Телефон — в формате +7 и 10 цифр. */
@error
model PhoneInvalid {}
/** Филиал временно закрыт — записи не принимаются. */
@error
model ClinicSuspended {}
@error
model ClinicNotSuspended {}
/** Филиал открывается раньше, чем закрывается, в пределах одних суток. */
@error
model HoursInvalid {}
/** Этот день в календаре сети не праздник. */
@error
model NotHoliday {}
/** Филиал уже работает в этот праздник. */
@error
model AlreadyWorkingHoliday {}
/** Филиал и так не работает в этот праздник. */
@error
model NotWorkingHoliday {}

@commands(Clinic)
interface ClinicCommands {
  @label("Открыть филиал")
  @by(Actor.Admin)
  @factory(#{ id: "input.code" })
  @guard("input.opensAt < input.closesAt", HoursInvalid)
  @branch(#{
    set: #{
      name: "input.name",
      address: "input.address",
      phone: "input.phone",
      vetIds: "[]",
      nurseIds: "[]",
      receptionistIds: "[]",
      managerIds: "[]",
      calendarId: "'network'",
      opensAt: "input.opensAt",
      closesAt: "input.closesAt",
      workHolidays: "[]",
    },
    emits: #[],
  })
  OpenClinic(
    @matches("^[a-z][a-z0-9_]*$", ClinicCodeInvalid) code: string,
    @trim @nonEmpty(NameEmpty) name: string,
    @trim address: string,
    @matches("^\\+7[0-9]{10}$", PhoneInvalid) phone: string,
    @label("открывается, мин. от полуночи") @atLeast(0, HoursInvalid) opensAt: int32,
    @label("закрывается, мин. от полуночи") @atMost(1440, HoursInvalid) closesAt: int32,
  ): void;

  /** Часы работы — одни на все дни. Уже сделанные записи остаются. */
  @label("Изменить часы работы")
  @by(Actor.Admin, Actor.Manager)
  @from(ClinicStatus.Open, ClinicStatus.Suspended)
  @keepStatus
  @guard("actor.role == 'Admin' || actor.id in self.managerIds", NotClinicStaff)
  @guard("input.opensAt < input.closesAt", HoursInvalid)
  @effect("opensAt", "input.opensAt")
  @effect("closesAt", "input.closesAt")
  SetHours(
    @label("открывается, мин. от полуночи") @atLeast(0, HoursInvalid) opensAt: int32,
    @label("закрывается, мин. от полуночи") @atMost(1440, HoursInvalid) closesAt: int32,
  ): void;

  /** Филиал работает в праздник: в этот день снова можно записывать. */
  @label("Работать в праздник")
  @by(Actor.Manager)
  @from(ClinicStatus.Open, ClinicStatus.Suspended)
  @keepStatus
  @guard("actor.id in self.managerIds", NotClinicStaff)
  @guard("input.day in calendar.holidays", NotHoliday)
  @guard("input.day >= date(now)", DayInPast)
  @guard("!(input.day in self.workHolidays)", AlreadyWorkingHoliday)
  @effect("workHolidays", "self.workHolidays + [input.day]")
  WorkOnHoliday(@label("день") day: plainDate): void;

  /** Снять отметку «работаем в праздник». Записи на этот день остаются, регистратура получает уведомление. */
  @label("Не работать в праздник")
  @by(Actor.Manager)
  @from(ClinicStatus.Open, ClinicStatus.Suspended)
  @guard("actor.id in self.managerIds", NotClinicStaff)
  @guard("input.day in self.workHolidays", NotWorkingHoliday)
  @guard("input.day >= date(now)", DayInPast)
  @branch(#{
    when: "input.day in calendar.holidays && appointments.exists(a, a.status in ['Requested', 'Confirmed'] && date(a.startsAt) == input.day)",
    set: #{ workHolidays: "self.workHolidays.filter(d, d != input.day)" },
    emits: #["ClinicDayClosed"],
  })
  @branch(#{ set: #{ workHolidays: "self.workHolidays.filter(d, d != input.day)" }, emits: #[] })
  CloseOnHoliday(@label("день") day: plainDate): void;

  /** На этот день есть записи, а он стал праздником (вызывает «Изменить день»). */
  @label("Сообщить о закрытом дне")
  @by(Actor.System)
  @internalCommand
  @from(ClinicStatus.Open, ClinicStatus.Suspended)
  @keepStatus
  @emits(ClinicDayClosed)
  NoticeClosedDay(day: plainDate): void;

  @label("Изменить сведения")
  @by(Actor.Admin, Actor.Manager)
  @from(ClinicStatus.Open, ClinicStatus.Suspended)
  @keepStatus
  @effect("name", "input.name")
  @effect("address", "input.address")
  @effect("phone", "input.phone")
  UpdateInfo(
    @trim @nonEmpty(NameEmpty) name: string,
    @trim address: string,
    @matches("^\\+7[0-9]{10}$", PhoneInvalid) phone: string,
  ): void;

  /** Включить сотрудника в персонал: список — по его должности. */
  @label("Включить в персонал")
  @by(Actor.Admin, Actor.Manager)
  @from(ClinicStatus.Open, ClinicStatus.Suspended)
  @keepStatus
  @guard("staff.status == 'Active'", StaffNotActive)
  @guard("!onStaff", AlreadyOnStaff)
  @effect("vetIds", "staff.position == 'Vet' ? self.vetIds + [input.staffId] : self.vetIds")
  @effect("nurseIds", "staff.position == 'Nurse' ? self.nurseIds + [input.staffId] : self.nurseIds")
  @effect(
    "receptionistIds",
    "staff.position == 'Receptionist' ? self.receptionistIds + [input.staffId] : self.receptionistIds"
  )
  @effect("managerIds", "staff.position == 'Manager' ? self.managerIds + [input.staffId] : self.managerIds")
  AssignStaff(@ref(Staff, "staff") staffId: string): void;

  @label("Исключить из персонала")
  @by(Actor.Admin, Actor.Manager)
  @from(ClinicStatus.Open, ClinicStatus.Suspended)
  @keepStatus
  @guard("onStaff", NotOnStaff)
  @effect("vetIds", "self.vetIds.filter(s, s != input.staffId)")
  @effect("nurseIds", "self.nurseIds.filter(s, s != input.staffId)")
  @effect("receptionistIds", "self.receptionistIds.filter(s, s != input.staffId)")
  @effect("managerIds", "self.managerIds.filter(s, s != input.staffId)")
  UnassignStaff(staffId: string): void;

  /** Принять партию препарата на склад филиала. Первая партия препарата заводит его на складе. */
  @label("Принять партию")
  @by(Actor.Receptionist, Actor.Manager)
  @from(ClinicStatus.Open, ClinicStatus.Suspended)
  @guard("actor.id in self.receptionistIds || actor.id in self.managerIds", NotClinicStaff)
  @guard("drug.status == 'Active'", DrugInactive)
  @guard("input.expiresOn >= date(now)", BatchTooOld)
  @branch(#{
    creates: #[
      #{
        when: "!drugStocks.exists(s, s.drugCode == input.drugCode)",
        aggregate: "DrugStock",
        status: DrugStockStatus.Open,
        id: "self.id + ':' + input.drugCode",
        set: #{ clinicId: "self.id", drugCode: "input.drugCode" },
      },
      #{
        aggregate: "DrugBatch",
        status: DrugBatchStatus.InStock,
        set: #{
          stockId: "self.id + ':' + input.drugCode",
          clinicId: "self.id",
          drugCode: "input.drugCode",
          number: "input.number",
          expiresOn: "input.expiresOn",
          received: "input.quantity",
          left: "input.quantity",
          receivedAt: "now",
        },
      }
    ],
  })
  ReceiveDrug(
    @label("препарат") @ref(Drug, "drug") drugCode: string,

    @label("номер партии")
    @trim
    @nonEmpty(BatchNumberEmpty)
    number: string,

    @label("годна до") expiresOn: plainDate,

    @label("количество")
    @atLeast(1, QuantityInvalid)
    @atMost(100000000, QuantityTooBig)
    quantity: Quantity,
  ): void;

  /** Временно закрыть: только если на будущее нет записей — их сначала переносят или отменяют. */
  @label("Временно закрыть")
  @by(Actor.Admin, Actor.Manager)
  @from(ClinicStatus.Open)
  @forbidden(ClinicStatus.Suspended, ClinicSuspended)
  @guard("!appointments.exists(a, a.status in ['Requested', 'Confirmed'] && a.startsAt > now)", HasFutureAppointments)
  @to(ClinicStatus.Suspended)
  Suspend(): void;

  @label("Открыть снова")
  @by(Actor.Admin, Actor.Manager)
  @from(ClinicStatus.Suspended)
  @forbidden(ClinicStatus.Open, ClinicNotSuspended)
  @to(ClinicStatus.Open)
  Resume(): void;
}

@views(Clinic)
interface ClinicViews {
  /** Работающие филиалы — для записи на приём. */
  @label("Работающие филиалы")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
  @filter("self.status == 'Open'")
  @orderBy("name")
  OpenClinics(): Clinic[];

  /** Филиалы, где работает сотрудник. */
  @label("Филиалы сотрудника")
  @by(Actor.Admin, Actor.Manager)
  @filter("input.staffId in self.vetIds || input.staffId in self.nurseIds || input.staffId in self.receptionistIds || input.staffId in self.managerIds")
  @orderBy("name")
  ClinicsOfStaff(staffId: string): Clinic[];
}

// ---------- события и уведомления регистратуре ----------

@event
@label("На закрытый день есть записи")
@notify(#{
  to: "clinic.receptionistIds",
  link: "'/closed-days'",
  text: "clinic.name + ': ' + event.day + ' филиал закрыт, а записи на этот день есть — перенесите их или отмените'",
})
model ClinicDayClosed {
  @ref(Clinic, "clinic") clinicId: string;
  day: plainDate;
}

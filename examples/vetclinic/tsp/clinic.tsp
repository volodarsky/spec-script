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
})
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

@commands(Clinic)
interface ClinicCommands {
  @label("Открыть филиал")
  @by(Actor.Admin)
  @factory(#{ id: "input.code" })
  @branch(#{
    set: #{
      name: "input.name",
      address: "input.address",
      phone: "input.phone",
      vetIds: "[]",
      nurseIds: "[]",
      receptionistIds: "[]",
      managerIds: "[]",
    },
    emits: #[],
  })
  OpenClinic(
    @matches("^[a-z][a-z0-9_]*$", ClinicCodeInvalid) code: string,
    @trim @nonEmpty(NameEmpty) name: string,
    @trim address: string,
    @matches("^\\+7[0-9]{10}$", PhoneInvalid) phone: string,
  ): void;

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

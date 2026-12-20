import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Сотрудник ======================

/** Сотрудник работает или уволен; уволенного не вернуть — принимают заново с новым табельным номером. */
@label("Статус сотрудника")
enum StaffStatus {
  @label("работает") Active,
  @label("уволен") Dismissed,
}

/** Должность сотрудника: от неё зависит, в какой список персонала филиала он попадает. */
@label("Должность")
enum Position {
  @label("врач") Vet,
  @label("медсестра") Nurse,
  @label("администратор регистратуры") Receptionist,
  @label("управляющий") Manager,
}

/** Сотрудник сети. В системе — табельный номер; он же участник, который выполняет команды персонала (actor.id). */
@label("Сотрудник")
@aggregate
@participant
@idKey("text", #{ column: "employee_id", surrogate: true })
@initial(StaffStatus.Active)
@terminal(StaffStatus.Dismissed)
@noDelete
@terminalError(StaffIsDismissed)
@sample(#{ id: "1001", name: "Иванова Анна", position: Position.Vet })
@sampleFor(StaffStatus.Dismissed, #{ dismissedOn: "2026-10-01" })
@invariant("staff-dismissed-date", "(self.status == 'Dismissed') == has(self.dismissedOn)")
model Staff {
  /** Табельный номер. */
  @label("табельный номер") id: string;

  @label("статус") @status status: StaffStatus;
  @label("ФИО") name: string;
  @label("должность") position: Position;
  @label("дата увольнения") dismissedOn?: plainDate;
}

@error
model EmployeeIdInvalid {}
/** Имя не указано. */
@error
model NameEmpty {}
/** Уволенного не меняют: если человек вернулся — его принимают заново. */
@error
model StaffIsDismissed {}

@commands(Staff)
interface StaffCommands {
  /** Принять на работу: табельный номер — из кадровой системы. */
  @label("Принять на работу")
  @by(Actor.Admin)
  @factory(#{ id: "input.employeeId" })
  @branch(#{ set: #{ name: "input.name", position: "input.position" }, emits: #["StaffHired"] })
  Hire(
    @matches("^[0-9]{4,8}$", EmployeeIdInvalid) employeeId: string,
    @trim @nonEmpty(NameEmpty) name: string,
    position: Position,
  ): void;

  /** Перевести на другую должность. В списках персонала филиала сотрудник остаётся прежним — его переназначает управляющий. */
  @label("Сменить должность")
  @by(Actor.Admin)
  @from(StaffStatus.Active)
  @keepStatus
  @effect("position", "input.position")
  ChangePosition(position: Position): void;

  /** Уволить: дата увольнения — сегодня. */
  @label("Уволить")
  @by(Actor.Admin)
  @from(StaffStatus.Active)
  @to(StaffStatus.Dismissed)
  @effect("dismissedOn", "date(now)")
  @emits(StaffDismissed)
  Dismiss(): void;
}

@views(Staff)
interface StaffViews {
  /** Действующие сотрудники по должности — для назначения в филиал. */
  @label("Сотрудники по должности")
  @by(Actor.Admin, Actor.Manager)
  @filter("self.status == 'Active' && self.position == input.position")
  @orderBy("name")
  StaffByPosition(position: Position): Staff[];
}

@event
@label("Сотрудник принят")
model StaffHired {
  staffId: string;
  name: string;
  position: Position;
}

@event
@label("Сотрудник уволен")
model StaffDismissed {
  staffId: string;
}

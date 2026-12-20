import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Прививка ======================

/** Прививка действует до срока следующей; на следующий день после срока — просрочена; новая той же вакциной её заменяет. */
@label("Статус прививки")
enum VaccinationStatus {
  @label("действует") Active,
  @label("просрочена") Overdue,
  @label("заменена новой") Renewed,
}

/**
 * Прививка питомца, сделанная на приёме. Срок следующей — дата прививки плюс интервал по виду животного (календарные дни).
 * Владельцу напоминают за 7 дней до срока и в день срока.
 */
@label("Прививка")
@aggregate
@initial(VaccinationStatus.Active)
@terminal(VaccinationStatus.Renewed)
@terminalError(VaccinationRenewed)
@noDelete
@rule("canSee", "actor.role != 'Owner' || self.ownerId == actor.id", "свой питомец")
@readBy(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.Admin)
@readGuard("canSee")
@sample(#{
  id: "vaccination_1",
  petId: "pet_1",
  ownerId: "owner_1",
  clinicId: "msk_center",
  visitId: "visit_1",
  vaccineCode: "rabies",
  givenOn: "2026-11-10",
  dueOn: "2027-11-10",
})
@invariant("vacc-due-after-given", "self.dueOn > self.givenOn")
model Vaccination {
  @label("прививка") id: string;
  @label("статус") @status status: VaccinationStatus;
  @label("питомец") @ref(Pet, "pet") petId: string;
  @label("владелец") @ref(Owner, "owner") ownerId: string;
  @label("филиал") @ref(Clinic, "clinic") clinicId: string;
  @label("приём") @ref(Visit, "visit") visitId: string;
  @label("вакцина") @ref(Vaccine, "vaccine") vaccineCode: string;
  @label("сделана") givenOn: plainDate;
  @label("срок следующей") dueOn: plainDate;
  @label("напомнили за неделю") remindedSoonAt?: utcDateTime;
  @label("напомнили в срок") remindedDueAt?: utcDateTime;
}

/** Прививку заменила новая — она больше не меняется. */
@error
model VaccinationRenewed {}
@error
model NotDueSoon {}
@error
model NotDueYet {}
@error
model NotOverdueYet {}
@error
model AlreadyRemindedSoon {}
@error
model AlreadyRemindedDue {}
@error
model AlreadyOverdue {}

@commands(Vaccination)
interface VaccinationCommands {
  /** Напоминание за 7 дней до срока следующей прививки — один раз. Запускает таймер. */
  @label("Напомнить за неделю")
  @by(Actor.System)
  @timer(#{ view: "DueSoonVaccinations", every: "day", at: "10:00" })
  @from(VaccinationStatus.Active)
  @forbidden(VaccinationStatus.Overdue, AlreadyOverdue)
  @keepStatus
  @guard("date(now) >= addDays(self.dueOn, -7)", NotDueSoon)
  @guard("!has(self.remindedSoonAt)", AlreadyRemindedSoon)
  @effect("remindedSoonAt", "now")
  @emits(VaccinationDueSoon)
  RemindSoon(): void;

  /** Напоминание в день срока — один раз. Запускает таймер. */
  @label("Напомнить в срок")
  @by(Actor.System)
  @timer(#{ view: "DueVaccinations", every: "day", at: "10:00" })
  @from(VaccinationStatus.Active)
  @forbidden(VaccinationStatus.Overdue, AlreadyOverdue)
  @keepStatus
  @guard("date(now) >= self.dueOn", NotDueYet)
  @guard("!has(self.remindedDueAt)", AlreadyRemindedDue)
  @effect("remindedDueAt", "now")
  @emits(VaccinationDue)
  RemindDue(): void;

  /** На следующий день после срока прививка просрочена. Запускает таймер. */
  @label("Отметить просрочку")
  @by(Actor.System)
  @timer(#{ view: "OverdueVaccinations", every: "day", at: "10:00" })
  @from(VaccinationStatus.Active)
  @forbidden(VaccinationStatus.Overdue, AlreadyOverdue)
  @guard("date(now) > self.dueOn", NotOverdueYet)
  @to(VaccinationStatus.Overdue)
  @emits(VaccinationOverdue)
  MarkOverdue(): void;

  /** Сделали новую прививку той же вакциной — прежняя заменена (вызывает «Сделать прививку»). */
  @label("Заменить новой")
  @by(Actor.System)
  @internalCommand
  @from(VaccinationStatus.Active, VaccinationStatus.Overdue)
  @to(VaccinationStatus.Renewed)
  @emits(VaccinationReplaced)
  Renew(): void;
}

@views(Vaccination)
interface VaccinationViews {
  /** Прививки питомца — ближайший срок первым. */
  @label("Прививки питомца")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @guard("actor.role != 'Owner' || pet.ownerId == actor.id", NotYourPet)
  @filter("self.petId == input.petId && self.status != 'Renewed'")
  @orderBy("dueOn")
  VaccinationsOfPet(@ref(Pet, "pet") petId: string): Vaccination[];

  /** Кому напомнить за неделю. */
  @label("Скоро срок прививки")
  @by(Actor.System)
  @filter("self.status == 'Active' && !has(self.remindedSoonAt) && date(now) >= addDays(self.dueOn, -7)")
  @orderBy("dueOn")
  DueSoonVaccinations(): Vaccination[];

  /** Кому напомнить в день срока. */
  @label("Срок прививки")
  @by(Actor.System)
  @filter("self.status == 'Active' && !has(self.remindedDueAt) && date(now) >= self.dueOn")
  @orderBy("dueOn")
  DueVaccinations(): Vaccination[];

  /** Срок прошёл — пора отметить просрочку. */
  @label("Просроченные прививки")
  @by(Actor.System)
  @filter("self.status == 'Active' && date(now) > self.dueOn")
  @orderBy("dueOn")
  OverdueVaccinations(): Vaccination[];
}

@event
@label("Прививка сделана")
model VaccinationGiven {
  vaccinationId: string;
  petId: string;
  ownerId: string;
  vaccineCode: string;
  dueOn: plainDate;
}

@event
@label("Скоро срок прививки")
@notify(#{
  to: "event.ownerId",
  key: "'vacc:' + event.vaccinationId",
  link: "'/pets/' + event.petId",
  text: "'Через неделю срок прививки «' + vaccine.title + '» у питомца ' + pet.name",
})
model VaccinationDueSoon {
  vaccinationId: string;
  @ref(Pet, "pet") petId: string;
  ownerId: string;
  @ref(Vaccine, "vaccine") vaccineCode: string;
  dueOn: plainDate;
}

@event
@label("Срок прививки")
@notify(#{
  to: "event.ownerId",
  key: "'vacc:' + event.vaccinationId",
  link: "'/pets/' + event.petId",
  text: "'Сегодня срок прививки «' + vaccine.title + '» у питомца ' + pet.name + ' — запишитесь на приём'",
})
model VaccinationDue {
  vaccinationId: string;
  @ref(Pet, "pet") petId: string;
  ownerId: string;
  @ref(Vaccine, "vaccine") vaccineCode: string;
  dueOn: plainDate;
}

@event
@label("Прививка просрочена")
model VaccinationOverdue {
  vaccinationId: string;
  petId: string;
  ownerId: string;
  vaccineCode: string;
}

@event
@label("Прививка заменена новой")
@unnotify(#{ key: "'vacc:' + event.vaccinationId" })
model VaccinationReplaced {
  vaccinationId: string;
  petId: string;
}

import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Питомец ======================

/** Питомец жив или умер; умерший остаётся в истории клиники. */
@label("Статус питомца")
enum PetStatus {
  @label("жив") Alive,
  @label("умер") Deceased,
}

@label("Пол")
enum PetSex {
  @label("самец") Male,
  @label("самка") Female,
  @label("не указан") Unknown,
}

/** Питомец владельца: вид, порода, чип, аллергии. Владелец видит только своих питомцев. */
@label("Питомец")
@aggregate
@initial(PetStatus.Alive)
@terminal(PetStatus.Deceased)
@noDelete
@terminalError(PetDeceased)
@hasMany("appointments", Appointment, "petId")
@hasMany("vaccinations", Vaccination, "petId")
@rule("ownPet", "actor.role != 'Owner' || self.ownerId == actor.id", "свой питомец")
@readBy(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
@readGuard("ownPet")
@sample(#{
  id: "pet_1",
  ownerId: "owner_1",
  name: "Рекс",
  species: Species.Dog,
  sex: PetSex.Male,
  allergies: #[],
  extra: #{},
})
@sampleFor(PetStatus.Deceased, #{ diedOn: "2026-10-01" })
@invariant("pet-died-date", "(self.status == 'Deceased') == has(self.diedOn)")
model Pet {
  @label("номер питомца") id: string;
  @label("статус") @status status: PetStatus;
  @label("владелец") @ref(Owner, "owner") ownerId: string;
  @label("кличка") name: string;

  /** Вид животного: от него зависит интервал прививок. */
  @label("вид") @ref(Species, "speciesRow") species: Species;

  @label("порода") @ref(Breed, "breed") breedCode?: string;
  @label("дата рождения") birthDate?: plainDate;
  @label("пол") sex: PetSex;

  /** Номер чипа (15 цифр): у двух питомцев одного номера не бывает. */
  @label("номер чипа") @unique(ChipTaken) chipNumber?: string;

  /** Аллергии со слов владельца и по результатам приёмов: на что — свободным текстом. */
  @label("аллергии") allergies: string[];

  @label("окрас") color?: string;
  @label("особые приметы") specialMarks?: string;

  /** Поля, которые клиника добавляет сама (настраиваемые): прививочный паспорт, кличка на выставках и т. п. */
  @label("дополнительные сведения") extra: Record<unknown>;

  @label("дата смерти") diedOn?: plainDate;
}

@error
model ChipTaken {}
@error
model ChipInvalid {}
/** Это питомец другого владельца. */
@error
model NotYourPet {}
@error
model AllergyKnown {}
@error
model AllergyUnknown {}
/** Питомец умер — записать на приём нельзя. */
@error
model PetDeceased {}
/** У питомца есть история: запись на приём (даже отменённая), приём, прививка, анализ или счёт. */
@error
model PetHasHistory {}

@commands(Pet)
interface PetCommands {
  @label("Изменить сведения")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet)
  @from(PetStatus.Alive)
  @keepStatus
  @guard("ownPet", NotYourPet)
  @effect("name", "input.name")
  @effect("birthDate", "input.birthDate")
  @effect("color", "input.color")
  @effect("specialMarks", "input.specialMarks")
  UpdatePet(
    @trim @nonEmpty(NameEmpty) name: string,
    birthDate?: plainDate,
    @trim color?: string,
    @trim specialMarks?: string,
  ): void;

  /** Записать номер чипа после чипирования. */
  @label("Записать чип")
  @by(Actor.Vet, Actor.Nurse)
  @from(PetStatus.Alive)
  @keepStatus
  @effect("chipNumber", "input.chipNumber")
  SetChip(@matches("^[0-9]{15}$", ChipInvalid) chipNumber: string): void;

  @label("Добавить аллергию")
  @by(Actor.Vet, Actor.Nurse)
  @from(PetStatus.Alive)
  @keepStatus
  @guard("!(input.allergy in self.allergies)", AllergyKnown)
  @effect("allergies", "self.allergies + [input.allergy]")
  AddAllergy(@trim @nonEmpty(NameEmpty) allergy: string): void;

  @label("Убрать аллергию")
  @by(Actor.Vet)
  @from(PetStatus.Alive)
  @keepStatus
  @guard("input.allergy in self.allergies", AllergyUnknown)
  @effect("allergies", "self.allergies.filter(a, a != input.allergy)")
  RemoveAllergy(@trim allergy: string): void;

  /** Настраиваемые поля клиники: новое — поверх прежнего, пустое значение (null) удаляет поле. */
  @label("Изменить дополнительные сведения")
  @by(Actor.Receptionist, Actor.Vet)
  @from(PetStatus.Alive)
  @keepStatus
  @effect("extra", "merge(self.extra, input.extra)")
  UpdateExtra(extra: Record<unknown>): void;

  /** Прививка сделана на приёме (вызывает «Сделать прививку»): срок следующей — через интервал вида животного; прежняя той же вакциной заменяется. */
  @label("Записать прививку")
  @by(Actor.System)
  @internalCommand
  @from(PetStatus.Alive)
  @branch(#{
    to: PetStatus.Alive,
    invokesEach: #{
      command: "vaccinations.Renew",
      when: "item.vaccineCode == input.vaccineCode && item.status in ['Active', 'Overdue']",
    },
    creates: #{
      aggregate: "Vaccination",
      status: VaccinationStatus.Active,
      emits: #["VaccinationGiven"],
      set: #{
        petId: "self.id",
        ownerId: "self.ownerId",
        clinicId: "input.clinicId",
        visitId: "input.visitId",
        vaccineCode: "input.vaccineCode",
        givenOn: "date(now)",
        dueOn: "addDays(date(now), speciesRow.vaccinationIntervalDays)",
      },
    },
  })
  RecordVaccination(vaccineCode: string, visitId: string, clinicId: string): void;

  /** Отметить смерть: будущие записи питомца отменяются в той же транзакции. */
  @label("Отметить смерть")
  @by(Actor.Vet, Actor.Receptionist)
  @from(PetStatus.Alive)
  @transactional
  @branch(#{
    to: PetStatus.Deceased,
    set: #{ diedOn: "date(now)" },
    emits: #["PetDied"],
    invokesEach: #{ command: "appointments.CancelForDeceased", when: "item.status in ['Requested', 'Confirmed']" },
  })
  MarkDeceased(): void;

  /** Удалить питомца, заведённого по ошибке: пока у него нет истории. Строка остаётся в базе с отметкой об удалении; номер чипа снова свободен. */
  @label("Удалить питомца")
  @by(Actor.Receptionist, Actor.Manager, Actor.System)
  @from(PetStatus.Alive)
  @delete("soft", PetHasHistory)
  @emits(PetDeleted)
  DeletePet(@trim @nonEmpty(ReasonEmpty) reason: string): void;
}

@views(Pet)
interface PetViews {
  /** Питомцы владельца: владелец — только свои. */
  @label("Питомцы владельца")
  @by(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @guard("actor.role != 'Owner' || input.ownerId == actor.id", NotYourRecord)
  @filter("self.ownerId == input.ownerId")
  @orderBy("name")
  PetsOfOwner(ownerId: string): Pet[];

  /** Найти питомца по номеру чипа (потерявшееся животное). */
  @label("Питомец по чипу")
  @by(Actor.Receptionist, Actor.Vet, Actor.Nurse)
  @filter("has(self.chipNumber) && self.chipNumber == input.chipNumber")
  PetByChip(chipNumber: string): Pet[];
}

@event
@label("Питомец заведён")
model PetRegistered {
  petId: string;
  ownerId: string;
  name: string;
  species: Species;
}

@event
@label("Питомец умер")
model PetDied {
  petId: string;
  ownerId: string;
}

@event
@label("Питомец удалён")
model PetDeleted {
  petId: string;
  ownerId: string;
  name: string;
  reason: string;
}

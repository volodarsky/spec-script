import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Владелец ======================

/** Владелец активен или заблокирован управляющим (например, за неоплаченные счета): заблокированный не записывается и не заводит питомцев. */
@label("Статус владельца")
enum OwnerStatus {
  @label("активен") Active,
  @label("заблокирован") Blocked,
}

/** Владелец питомцев: контакты для записи и напоминаний. Владелец видит и меняет только свою запись. */
@label("Владелец")
@aggregate
@initial(OwnerStatus.Active)
@terminal
@noDelete
@hasMany("pets", Pet, "ownerId")
@rule("ownRecord", "actor.role != 'Owner' || self.id == actor.id", "своя запись владельца")
@readBy(Actor.Owner, Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
@readGuard("ownRecord")
@sample(#{ id: "owner_1", name: "Петров Иван", phone: "+79160000001", email: "petrov@example.com" })
@sampleFor(OwnerStatus.Blocked, #{ blockReason: "долг за приём" })
@invariant("owner-block-reason", "(self.status == 'Blocked') == has(self.blockReason)")
model Owner {
  @label("номер владельца") id: string;
  @label("статус") @status status: OwnerStatus;
  @label("ФИО") name: string;

  /** Телефон — по нему владельца находят в регистратуре; у двух владельцев одного номера не бывает. */
  @label("телефон") @unique(PhoneTaken) phone: string;

  @label("email") email?: string;
  @label("причина блокировки") blockReason?: string;
}

/** Владелец с таким телефоном уже зарегистрирован. */
@error
model PhoneTaken {}
/** Некорректный e-mail. */
@error
model EmailInvalid {}
@error
model NotYourRecord {}
/** Причина не указана. */
@error
model ReasonEmpty {}
/** Пустой запрос поиска: ищут хотя бы по одному слову. */
@error
model QueryEmpty {}
/** На владельца записаны приёмы, прививки, анализы или счета — запись остаётся. */
@error
model OwnerHasHistory {}
/** Порода относится к другому виду животного. */
@error
model BreedOfOtherSpecies {}

@commands(Owner)
interface OwnerCommands {
  /** Зарегистрировать владельца: в регистратуре или при входе в приложение (система). */
  @label("Зарегистрировать владельца")
  @by(Actor.Receptionist, Actor.System)
  @factory(#{})
  @branch(#{ set: #{ name: "input.name", phone: "input.phone", email: "input.email" }, emits: #["OwnerRegistered"] })
  Register(
    @trim @nonEmpty(NameEmpty) name: string,
    @matches("^\\+7[0-9]{10}$", PhoneInvalid) phone: string,

    @trim
    @lowerAscii
    @matches("^[^@ ]+@[^@ .]+[.][^@ ]+$", EmailInvalid)
    email?: string,
  ): void;

  /**
   * Новый телефон — и новый вход: владельца узнают по номеру из учётной записи Keycloak. Номер там сотрудник клиники
   * меняет вручную сразу после этой команды; до этого владелец войти не сможет.
   */
  @label("Изменить контакты")
  @by(Actor.Owner, Actor.Receptionist)
  @from(OwnerStatus.Active, OwnerStatus.Blocked)
  @keepStatus
  @guard("ownRecord", NotYourRecord)
  @effect("name", "input.name")
  @effect("phone", "input.phone")
  @effect("email", "input.email")
  UpdateContacts(
    @trim @nonEmpty(NameEmpty) name: string,
    @matches("^\\+7[0-9]{10}$", PhoneInvalid) phone: string,

    @trim
    @lowerAscii
    @matches("^[^@ ]+@[^@ .]+[.][^@ ]+$", EmailInvalid)
    email?: string,
  ): void;

  /** Завести питомца: порода — того же вида. */
  @label("Завести питомца")
  @by(Actor.Owner, Actor.Receptionist)
  @from(OwnerStatus.Active)
  @forbidden(OwnerStatus.Blocked, OwnerBlocked)
  @keepStatus
  @guard("ownRecord", NotYourRecord)
  @guard("!has(input.breedCode) || breed.species == input.species", BreedOfOtherSpecies)
  @creates(
    Pet,
    PetStatus.Alive,
    #{
      link: "ownerId",
      set: #{
        name: "input.name",
        species: "input.species",
        breedCode: "input.breedCode",
        birthDate: "input.birthDate",
        sex: "input.sex",
      },
      emits: #["PetRegistered"],
    }
  )
  AddPet(
    @trim @nonEmpty(NameEmpty) name: string,
    species: Species,
    @ref(Breed, "breed") breedCode?: string,
    birthDate?: plainDate,
    sex: PetSex,
  ): void;

  @label("Заблокировать")
  @by(Actor.Manager)
  @from(OwnerStatus.Active)
  @forbidden(OwnerStatus.Blocked, OwnerBlocked)
  @to(OwnerStatus.Blocked)
  @effect("blockReason", "input.reason")
  Block(@trim @nonEmpty(ReasonEmpty) reason: string): void;

  @label("Разблокировать")
  @by(Actor.Manager)
  @from(OwnerStatus.Blocked)
  @forbidden(OwnerStatus.Active, OwnerNotBlocked)
  @to(OwnerStatus.Active)
  @effect("blockReason", "null")
  Unblock(): void;

  /**
   * Удалить владельца, заведённого по ошибке, вместе с питомцами. Мешает хоть один питомец (история или умер) — не
   * удаляется никто. Строка остаётся в базе с отметкой об удалении; телефон снова свободен.
   */
  @label("Удалить владельца")
  @by(Actor.Receptionist, Actor.Manager)
  @from(OwnerStatus.Active)
  @forbidden(OwnerStatus.Blocked, OwnerBlocked)
  @transactional
  @delete("soft", OwnerHasHistory)
  @branch(#{ invokesEach: #{ command: "pets.DeletePet", args: #{ reason: "input.reason" } }, emits: #["OwnerDeleted"] })
  DeleteOwner(@trim @nonEmpty(ReasonEmpty) reason: string): void;
}

/** Владелец заблокирован — записать на приём нельзя. */
@error
model OwnerBlocked {}
@error
model OwnerNotBlocked {}

@views(Owner)
interface OwnerViews {
  /** Найти владельца по телефону — в регистратуре; по нему же система находит владельца при входе. */
  @label("Владелец по телефону")
  @by(Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager, Actor.System)
  @filter("self.phone == input.phone")
  OwnerByPhone(phone: string): Owner[];

  /** Поиск владельца в регистратуре по словам: часть ФИО и телефона, в любом порядке и регистре («иванов 0001»). */
  @label("Поиск владельца")
  @by(Actor.Receptionist, Actor.Vet, Actor.Nurse, Actor.Manager)
  @filter("words(input.q).all(w, (self.name + ' ' + self.phone).lower().contains(w))")
  @orderBy("name")
  @page(20, 100)
  FindOwners(
    @label("запрос")
    @trim
    @nonEmpty(QueryEmpty)
    q: string,
  ): Owner[];
}

@event
@label("Владелец зарегистрирован")
model OwnerRegistered {
  ownerId: string;
  name: string;
}

@event
@label("Владелец удалён")
model OwnerDeleted {
  ownerId: string;
  reason: string;
}

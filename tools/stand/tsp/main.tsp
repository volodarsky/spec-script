import "@specdev/specscript";

using SpecScript;

namespace Docs;

/** Стенд: права настройкой, повтор запроса, файлы. Данные и правила вымышлены. */
enum Actor {
  @label("автор") Author,
  @label("руководитель") Chief,
  System,
}

enum DocStatus {
  @label("черновик") Draft,
  @label("утверждён") Approved,
  @label("зарегистрирован") Registered,
}

/** Документ: автор видит и правит только свои, руководитель видит все. */
@label("Документ")
@aggregate
@initial(DocStatus.Draft)
@terminal()
@readBy(Actor.Author, Actor.Chief)
@readGuard("actor.role == 'Chief' || self.ownerId == actor.id")
@sample(#{ id: "1", title: "договор", ownerId: "a1" })
model Doc {
  id: string;
  @status status: DocStatus;
  @label("название") title: string;
  @label("автор") ownerId: string;
  @label("файл") scan?: File;
}

@error @label("Название не заполнено") model TitleEmpty {}
@error @label("Документ уже утверждён") model AlreadyApproved {}
@error @label("Документ не утверждён") model NotApproved {}
@error @label("Документ уже зарегистрирован") model AlreadyRegistered {}
@error @label("Это документ другого автора") model NotYourDoc {}

@event model DocCreated { docId: string; title: string; }
@event model DocApproved { docId: string; }

@commands(Doc)
interface DocCommands {
  @label("Создать")
  @by(Actor.Author)
  @factory(#{})
  @branch(#{ set: #{ title: "input.title", ownerId: "actor.id" }, emits: #["DocCreated"] })
  Create(@trim @nonEmpty(TitleEmpty) title: string): void;

  @label("Переименовать")
  @by(Actor.Author)
  @from(DocStatus.Draft)
  @forbidden(DocStatus.Approved, AlreadyApproved)
  @forbidden(DocStatus.Registered, AlreadyApproved)
  @guard("self.ownerId == actor.id", NotYourDoc)
  @keepStatus
  @effect("title", "input.title")
  Rename(@trim @nonEmpty(TitleEmpty) title: string): void;

  @label("Приложить файл")
  @by(Actor.Author)
  @from(DocStatus.Draft)
  @forbidden(DocStatus.Approved, AlreadyApproved)
  @forbidden(DocStatus.Registered, AlreadyApproved)
  @guard("self.ownerId == actor.id", NotYourDoc)
  @keepStatus
  @effect("scan", "{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size}")
  Attach(@file(#{ resource: "scans", max: "64KB", types: #["application/pdf"] }) scan: File): void;

  @label("Утвердить")
  @by(Actor.Chief)
  @from(DocStatus.Draft)
  @to(DocStatus.Approved)
  @forbidden(DocStatus.Approved, AlreadyApproved)
  @forbidden(DocStatus.Registered, AlreadyApproved)
  @emits(DocApproved)
  Approve(): void;

  /** Обработчик события «утверждён»: команду выполняет система. */
  @label("Зарегистрировать")
  @by(Actor.System)
  @from(DocStatus.Approved)
  @to(DocStatus.Registered)
  @forbidden(DocStatus.Draft, NotApproved)
  @forbidden(DocStatus.Registered, AlreadyRegistered)
  Register(): void;

  @label("Стереть черновик")
  @by(Actor.Author)
  @from(DocStatus.Draft)
  @forbidden(DocStatus.Approved, AlreadyApproved)
  @forbidden(DocStatus.Registered, AlreadyApproved)
  @guard("self.ownerId == actor.id", NotYourDoc)
  @delete("hard")
  Erase(): void;
}

import "@specdev/specscript";

using SpecScript;

namespace Lab2;

/**
 * Файлы (File, @file), чего нет в examples/vetclinic: запись создаётся вместе с файлом, рядом с ним — другие параметры, правило смотрит
 * на размер, файл — одним полем, открывает его тот, кто может прочитать запись, а копию кладёт сам сервис.
 */
enum PaperStatus {
  Draft,
  Signed,
}

@label("Документ")
@aggregate
@initial(PaperStatus.Draft)
@terminal(PaperStatus.Signed)
@terminalError(PaperSigned)
@readBy(Actor.Clerk)
@readGuard("self.authorId == actor.id")
@sample(#{
  id: "paper_1",
  title: "договор",
  authorId: "7",
  original: #{ fileId: "f1", fileName: "договор.pdf", contentType: "application/pdf", size: 100 },
  copies: #[],
})
model Paper {
  id: string;
  @status status: PaperStatus;
  title: string;
  authorId: string;
  original: File;
  copies: PaperCopy[];
  /** Картинка первой страницы — в другом хранилище, без срока хранения. */
  preview?: File;
}

model PaperCopy {
  ...File;
  madeAt: utcDateTime;
}

@error
model PaperSigned {}
@error
model PaperTitleEmpty {}
@error
@label("Черновик — не больше килобайта")
model DraftTooLarge {}

@commands(Paper)
interface PaperCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @guard("!input.title.startsWith('черновик') || input.size <= 1024", DraftTooLarge)
  @branch(#{
    set: #{
      title: "input.title",
      authorId: "actor.id",
      original: "{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size}",
      copies: "[]",
    },
    emits: #[],
  })
  AddPaper(
    @trim @nonEmpty(PaperTitleEmpty) title: string,

    @file(#{
      resource: "documents",
      max: "64KB",
      types: #["application/pdf", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    })
    original: File,
  ): void;

  @by(Actor.Clerk)
  @from(PaperStatus.Draft)
  @keepStatus
  @effect(
    "original",
    "{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size}"
  )
  ReplaceOriginal(@file(#{ resource: "documents", max: "64KB", types: #["application/pdf"] }) original: File): void;

  @by(Actor.Clerk)
  @from(PaperStatus.Draft)
  @keepStatus
  @effect(
    "preview",
    "{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size}"
  )
  SetPreview(@file(#{ resource: "previews", max: "16KB", types: #["image/png"] }) preview: File): void;

  /** Копию делает сам сервис: файл кладёт и привязывает impl/. */
  @by(Actor.System)
  @internalCommand
  @from(PaperStatus.Draft)
  @keepStatus
  @effect(
    "copies",
    "self.copies + [{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size, 'madeAt': now}]"
  )
  AddCopy(copy: File): void;

  @by(Actor.Clerk)
  @from(PaperStatus.Draft)
  @to(PaperStatus.Signed)
  @effect("copies", "[]")
  SignPaper(): void;

  /** Черновик стирается вместе с файлами. */
  @by(Actor.Clerk)
  @from(PaperStatus.Draft)
  @delete("hard")
  ErasePaper(): void;
}

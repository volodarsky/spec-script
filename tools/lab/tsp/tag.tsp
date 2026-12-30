import "@specdev/specscript";

using SpecScript;

namespace Lab2;

enum TagStatus { Active }
enum NoteStatus { Active }

/** Метка: удаляется из базы физически. Код задаёт сотрудник — после удаления он снова свободен. */
@aggregate
@idKey("text")
@initial(TagStatus.Active)
@terminal()
@hasMany("notes", Note, "tagId")
@sample(#{ id: "red", title: "Срочно", words: #["сегодня"], color: "#f00", hint: "" })
model Tag {
  id: string;
  @status status: TagStatus;
  @label("название") @unique(TagTitleTaken) title: string;
  @label("слова") words: string[];
  @label("цвет") color: string;
  @label("подсказка") hint: string;
  @label("входит в") @ref(Tag, "parent") parentId?: string;
}

/** Заметка: тоже стирается; ссылается на метку полем и списком. */
@aggregate
@initial(NoteStatus.Active)
@terminal()
@sample(#{ id: "note_1", text: "позвонить", tagId: "red", alsoIds: #[] })
model Note {
  id: string;
  @status status: NoteStatus;
  @label("текст") text: string;
  @label("метка") @ref(Tag, "tag") tagId: string;
  @label("ещё метки") @refs(Tag, "also") alsoIds: string[];
}

@error model TagTitleTaken {}
/** Метка стоит на заметке, или в неё входят другие метки. */
@error model TagInUse {}

@event model TagErased { tagId: string; title: string; }

@commands(Tag)
interface TagCommands {
  /** Метка входит сама в себя, если другая не названа. */
  @by(Actor.Clerk)
  @factory(#{ id: "input.code" })
  @branch(#{ set: #{ title: "input.title", words: "input.words", color: "input.color", parentId: "has(input.parentId) ? input.parentId : input.code" }, emits: #[] })
  AddTag(code: string, title: string, words: string[], color: string, @ref(Tag, "into") parentId?: string): void;

  /** Стереть метку, которая нигде не стоит. */
  @by(Actor.Clerk)
  @from(TagStatus.Active)
  @delete("hard", TagInUse)
  @emits(TagErased)
  EraseTag(): void;

  /** Стереть метку вместе с её заметками. */
  @by(Actor.Clerk)
  @from(TagStatus.Active)
  @delete("hard", TagInUse)
  @branch(#{ invokesEach: "notes.EraseNote", emits: #["TagErased"] })
  EraseTagWithNotes(): void;
}

@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ text: "input.text", tagId: "input.tagId", alsoIds: "input.alsoIds" }, emits: #[] })
  AddNote(text: string, @ref(Tag, "tag") tagId: string, @refs(Tag, "also") alsoIds: string[]): void;

  @by(Actor.Clerk)
  @from(NoteStatus.Active)
  @keepStatus
  @effect("tagId", "input.tagId")
  RetagNote(@ref(Tag, "to") tagId: string): void;

  @by(Actor.Clerk, Actor.System)
  @from(NoteStatus.Active)
  @delete("hard")
  EraseNote(): void;
}

@views(Tag)
interface TagViews {
  @by(Actor.Clerk)
  @orderBy("title")
  Tags(): Tag[];
}

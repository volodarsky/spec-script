import "@specdev/specscript";

using SpecScript;

namespace Lab2;

enum ShelfStatus { Active, Closed }
enum BoxStatus { Placed }

/** Полка архива: её можно удалить, пока на ней не стоят коробки. */
@aggregate
@initial(ShelfStatus.Active)
@terminal(ShelfStatus.Closed)
@terminalError(ShelfClosed)
@hasMany("boxes", Box, "shelfId")
@uniqueBy(#["room", "place"], RoomPlaceTaken, "self.place != ''")
@sample(#{ id: "shelf_1", name: "А-1", room: "101", place: "" })
model Shelf {
  id: string;
  @status status: ShelfStatus;
  @label("название") @unique(ShelfNameTaken) name: string;
  @label("комната") room: string;
  @label("место") place: string;
}

/** Вложение коробки: где лежит копия. */
model BoxItem {
  @label("что") title: string;
  @label("полка с копией") @ref(Shelf, "copyShelf") copyShelfId?: string;
}

/** Коробка: ссылается на полки обычной, необязательной ссылкой, списком и из вложения; на другую коробку — внутри которой стоит. */
@aggregate
@initial(BoxStatus.Placed)
@terminal()
@sample(#{ id: "box_1", label: "Договоры", shelfId: "shelf_1", nearIds: #[], items: #[] })
model Box {
  id: string;
  @status status: BoxStatus;
  @label("надпись") label: string;
  @label("полка") @ref(Shelf, "shelf") shelfId: string;
  @label("запасная полка") @ref(Shelf, "spare") spareId?: string;
  @label("соседние полки") @refs(Shelf, "near") nearIds: string[];
  @label("внутри коробки") @ref(Box, "outer") outerId?: string;
  @label("вложения") items: BoxItem[];
}

@error model ShelfClosed {}
@error model ShelfNameTaken {}
@error model RoomPlaceTaken {}
/** На полке стоят коробки, или она у них запасная либо соседняя. */
@error model ShelfInUse {}
/** В коробке стоит другая. */
@error model BoxInUse {}
@error model ShelfKept {}

@event model ShelfDeleted { shelfId: string; name: string; reason: string; }
@event model BoxDeleted { boxId: string; label: string; }

@commands(Shelf)
interface ShelfCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ name: "input.name", room: "input.room", place: "input.place" }, emits: #[] })
  PutShelf(name: string, room: string, place: string): void;

  /** Удалить полку, на которой ничего нет. */
  @by(Actor.Clerk)
  @from(ShelfStatus.Active, ShelfStatus.Closed)
  @guard("input.reason != ''", ShelfKept)
  @delete("soft", ShelfInUse)
  @emits(ShelfDeleted)
  DeleteShelf(reason: string): void;

  /** Удалить полку вместе с её коробками: каждая — своей командой, до проверки ссылок. */
  @by(Actor.Clerk)
  @from(ShelfStatus.Active)
  @forbidden(ShelfStatus.Closed, ShelfClosed)
  @delete("soft", ShelfInUse)
  @branch(#{ invokesEach: "boxes.DeleteBox", emits: #["ShelfDeleted"] })
  ClearShelf(reason: string): void;

  @by(Actor.Clerk)
  @from(ShelfStatus.Active)
  @to(ShelfStatus.Closed)
  CloseShelf(): void;
}

@commands(Box)
interface BoxCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ label: "input.label", shelfId: "input.shelfId" }, emits: #[] })
  PutBox(label: string, @ref(Shelf, "shelf") shelfId: string): void;

  @by(Actor.Clerk)
  @from(BoxStatus.Placed)
  @keepStatus
  @effect("shelfId", "input.shelfId")
  MoveBox(@ref(Shelf, "to") shelfId: string): void;

  @by(Actor.Clerk, Actor.System)
  @from(BoxStatus.Placed)
  @delete("soft", BoxInUse)
  @emits(BoxDeleted)
  DeleteBox(): void;
}

@views(Shelf)
interface ShelfViews {
  @by(Actor.Clerk)
  @orderBy("name")
  @page(2, 10)
  @count
  Shelves(): Shelf[];
}

@views(Box)
interface BoxViews {
  @by(Actor.Clerk)
  @filter("self.shelfId == input.shelfId")
  @orderBy("label")
  BoxesOf(@ref(Shelf, "shelf") shelfId: string): Box[];
}

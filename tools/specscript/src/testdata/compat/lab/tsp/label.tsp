import "@specdev/specscript";

using SpecScript;

namespace Lab2;

/**
 * Конструкции, которых нет в примере examples/vetclinic: проверки параметров @atMost, @oneOf, нормализация @lower,
 * агрегат без чтения по id (@noRead), команда с маршрутом в impl/ (@httpImpl).
 */
enum LabelStatus { Active }

@aggregate
@initial(LabelStatus.Active)
@terminal()
@noRead
@derived("display", "self.name + ' (' + self.color + ')'", "подпись")
@sample(#{ id: "label_1", name: "срочно", color: "red" })
model Label {
  id: string;
  @status status: LabelStatus;
  name: string;
  color: string;
}

@error model LabelNameTooLong {}
@error model LabelColorInvalid {}

@commands(Label)
interface LabelCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ name: "input.name", color: "input.color" }, emits: #[] })
  CreateLabel(@trim @lower @atMost(20, LabelNameTooLong) name: string, @oneOf(#["red", "green"], LabelColorInvalid) color: string): void;

  @by(Actor.Clerk)
  @from(LabelStatus.Active)
  @keepStatus
  @httpImpl
  @effect("color", "input.color")
  Recolor(@oneOf(#["red", "green"], LabelColorInvalid) color: string): void;
}

@views(Label)
interface LabelViews {
  @by(Actor.Clerk) @filter("self.name == input.name") LabelByName(@lower name: string): Label[];
}

import "@specdev/specscript";

using SpecScript;

namespace Lab2;

enum LotStatus { Open, Shipped }

/**
 * Партия груза: числа с фиксированной точкой — вес в сотых тонны (6000 = 60,00 т), влажность в десятых процента.
 * Хранятся и считаются целыми: вес партии — вагоны × норма вагона (норма уже в сотых).
 */
@aggregate
@initial(LotStatus.Open)
@terminal(LotStatus.Shipped)
@terminalError(LotIsShipped)
@sample(#{ id: "lot_1", wagons: 1, norm: "60,00", tons: 6000, price: 150000 })
model Lot {
  id: string;
  @status status: LotStatus;
  @label("вагонов") wagons: int32;
  @label("норма вагона (т)") @scale(2) norm: int64;
  @label("вес (т)") @scale(2) tons: int64;
  @label("влажность (%)") @scale(1) moisture?: int32;
  @label("цена за тонну (коп.)") price: int64;
}

@error model TooLight {}
@error model LotIsShipped {}

/** Партия отгружена: вес — как у партии, в сотых тонны; стоимость — вес × цена за тонну, в копейках. */
@event model LotShipped { lotId: string; @scale(2) tons: int64; cost: int64; }

@commands(Lot)
interface LotCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @let("weight", "input.wagons * input.norm", "вес партии (т)")   // фабрика: self нет — только ввод
  @ensures("tons-from-input", "result.tons == weight && result.status == 'Open'")
  @branch(#{ set: #{ wagons: "input.wagons", norm: "input.norm", tons: "weight", price: "input.price" }, emits: #[] })
  CreateLot(wagons: int32, @scale(2) @atLeast(100, TooLight) norm: int64, price: int64): void;

  @by(Actor.Clerk)
  @from(LotStatus.Open)
  @keepStatus
  @effect("moisture", "input.moisture")
  SetMoisture(@scale(1) moisture: int32): void;

  @by(Actor.Clerk)
  @from(LotStatus.Open)
  @to(LotStatus.Shipped)
  @let("enough", "self.tons >= input.minTons", "партия не легче заданного")
  @let("cost", "self.tons * self.price / 100", "стоимость (коп.)")
  @ensures("weight-kept", "result.tons == self.tons && result.price == self.price")
  @guard("enough", TooLight)
  @emits(LotShipped)
  @eventField(LotShipped, "cost", "cost")
  Ship(@scale(2) minTons: int64): void;
}

/** Вес и влажность партии. */
model LotWeight { @scale(2) tons: int64; @scale(1) moisture?: int32; }

/** Сводка партий по статусу: количество, общий и средний вес, среднее вагонов (avg — с точностью поля строки). */
model LotTotalsRow { status: LotStatus; lots: int64; @scale(2) tons: int64; @scale(2) avgTons?: int64; @scale(1) avgWagons?: int64; @scale(2) avgTonsW?: int64; }

@views(Lot)
interface LotViews {
  @by(Actor.Clerk)
  @filter("self.tons >= input.minTons")
  @orderBy("tons")
  @project(#{ tons: "self.tons", moisture: "self.moisture" })
  HeavyLots(@scale(2) minTons: int64): LotWeight[];

  @by(Actor.Clerk)
  @groupBy("status")
  @totals(#{ lots: "count()", tons: "sum(self.tons)", avgTons: "avg(self.tons)", avgWagons: "avg(self.wagons)",
    avgTonsW: "avgWeighted(self.tons + 0, self.wagons)" })
  LotTotals(): LotTotalsRow[];
}

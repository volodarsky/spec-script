import "@specdev/specscript";

using SpecScript;

namespace Lab2;

/**
 * Сверка симулятора и Go на вызовах и параметрах (0.12):
 * - параметр, который читает эффект (Pool.Load: input.wagons), — данные команды, а не новое значение поля wagons;
 * - фабрика с двумя вызовами (Deal.CreateDeal → a.Take, b.Take): args второго — по состоянию до команды, хотя первый
 *   вызов уже изменил «a»;
 * - (0.12.2) фабрика с несколькими вызовами, args которых читают input (Go копировал input как агрегат), и обязательное
 *   значение (self.id) в необязательный параметр вызванной команды (Go — без указателя): Pool.Mark.
 */
enum PoolStatus { Open }

@aggregate
@initial(PoolStatus.Open)
@terminal()
@sample(#{ id: "pool_1", name: "склад", free: 10, wagons: 0, kind: CaseKind.Request })
model Pool {
  id: string;
  @status status: PoolStatus;
  name: string;
  free: int32;
  wagons: int32;
  note?: string;
  lastDealId?: string;
  /** (0.13.2) поле-перечисление со строкой справочника: сделка читает его через связь — a.kindRow.level */
  @ref(CaseKind, "kindRow") kind: CaseKind;
}

@error model NotEnough {}
@error model NothingFree {}

@commands(Pool)
interface PoolCommands {
  /** Привезли вагоны — свободного больше; поле wagons параметр не трогает. */
  @by(Actor.Clerk)
  @from(PoolStatus.Open)
  @keepStatus
  @effect("free", "self.free + input.wagons")
  Load(wagons: int32): void;

  @by(Actor.System)
  @internalCommand
  @from(PoolStatus.Open)
  @keepStatus
  @guard("input.n > 0", NothingFree)
  @guard("input.n <= self.free", NotEnough)
  @effect("free", "self.free - input.n")
  Take(n: int32): void;

  @by(Actor.System)
  @internalCommand
  @from(PoolStatus.Open)
  @keepStatus
  @effect("note", "input.note")
  @effect("lastDealId", "input.dealId")
  Mark(note?: string, dealId?: string): void;
}

enum DealStatus { Open }

@aggregate
@initial(DealStatus.Open)
@terminal()
@rule("spare", "a.free - self.qty", "сколько останется на складе «a» после сделки")
@hasMany("extras", DealExtra, "dealId")
@rule("extrasTotal", "sum(extras.map(e, e.amount))", "доп. расходы сделки")
@sample(#{ id: "deal_1", aId: "pool_1", bId: "pool_2", qty: 0, level: 0 })
model Deal {
  id: string;
  @status status: DealStatus;
  @ref(Pool, "a") aId: string;
  @ref(Pool, "b") bId: string;
  qty: int32;
  level: int32;
  day?: plainDate;
}

enum ExtraStatus { Active }

/** Доп. расход сделки — обратная связь (@hasMany): в сводке читается пачкой. */
@aggregate
@initial(ExtraStatus.Active)
@terminal()
@sample(#{ id: "deal_extra_1", dealId: "deal_1", amount: 0 })
model DealExtra {
  id: string;
  @status status: ExtraStatus;
  @ref(Deal, "deal") dealId: string;
  amount: int64;
}

/** Сводка по правилу и цепочке связей (0.16): как «маржа по покупателям» potok. */
model DealYearRow { lvl: int64; band: string; q?: string; deals: int64; qty: int64; spareTotal: int64; low: int64; avgSpare?: int64; extras: int64; }
model DealStats { lvl: int64; band: string; deals: int64; qty: int64; spareTotal: int64; low: int64; avgSpare?: int64; }

@views(Deal)
interface DealViews {
  @by(Actor.Clerk, Actor.System)
  @filter("self.qty >= input.minQty && (actor.role == 'System' || a.free >= 0)")
  @groupBy("lvl=a.kindRow.level", "band=spare < 3 ? 'low' : 'high'")
  @totals(#{ deals: "count()", qty: "sum(self.qty)", spareTotal: "sum(self.qty * spare)", low: "count(spare < 3)", avgSpare: "avgWeighted(spare, self.qty)" })
  DealStatsByLevel(minQty: int32): DealStats[];

  /** Год сделок — для замера скорости (impl/load_test.go, SPEC_LOAD=1): отбор по дате в SQL, правило и связи — в Go. */
  @by(Actor.Clerk, Actor.System)
  @filter("has(self.day) && self.day >= input.from && self.day <= input.to && (actor.role == 'System' || a.free >= 0)")
  @groupBy("lvl=a.kindRow.level", "band=spare < 3 ? 'low' : 'high'", "q=quarter(self.day)")
  @totals(#{ deals: "count()", qty: "sum(self.qty)", spareTotal: "sum(self.qty * spare)", low: "count(spare < 3)", avgSpare: "avgWeighted(spare, self.qty)",
    extras: "sum(extrasTotal)" })
  DealYear(from: plainDate, to: plainDate): DealYearRow[];
}

@commands(Deal)
interface DealCommands {
  /** Сделка берёт из обоих складов меньшее из свободного — по состоянию до сделки. */
  @by(Actor.Clerk)
  @factory
  @branch(#{ set: #{ aId: "input.aId", bId: "input.bId", qty: "a.free < b.free ? a.free : b.free", level: "a.kindRow.level" }, emits: #[],
    invokes: #[#{ command: "a.Take", args: #{ n: "a.free < b.free ? a.free : b.free" } },
               #{ command: "b.Take", args: #{ n: "a.free < b.free ? a.free : b.free" } },
               #{ command: "a.Mark", args: #{ note: "input.tag", dealId: "self.id" } }] })
  CreateDeal(@ref(Pool, "a") aId: string, @ref(Pool, "b") bId: string, tag: string): void;

  /** Обычная команда: id сделки — в необязательный параметр вызванной. */
  @by(Actor.Clerk)
  @from(DealStatus.Open)
  @branch(#{ to: DealStatus.Open, invokes: #[#{ command: "b.Mark", args: #{ dealId: "self.id" } }] })
  Touch(): void;
}

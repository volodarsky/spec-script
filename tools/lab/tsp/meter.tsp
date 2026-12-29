import "@specdev/specscript";

using SpecScript;

namespace Lab2;

enum MeterStatus { Active, Sealed }

/** Заводской номер прибора — во весь диапазон int64: тип с отметкой, у каждого поля этого типа. */
@bigint
scalar SerialNo extends int64;

/**
 * Счётчик (@bigint): номер прибора, показание, тариф и отметки — целые во весь диапазон int64 (в HTTP и событиях —
 * строкой, в TypeScript — bigint); шаг — обычное целое рядом. Показание не убывает и не выходит за int64: прирост —
 * не больше запаса до предела (проверка до сложения).
 */
@aggregate
@initial(MeterStatus.Active)
@terminal(MeterStatus.Sealed)
@terminalError(MeterIsSealed)
@sample(#{ id: "meter_1", serial: 1, reading: 0, tariff: 0, marks: #[], step: 1 })
@invariant("reading-not-negative", "self.reading >= 0")
model Meter {
  id: string;
  @status status: MeterStatus;
  @label("номер прибора") serial: SerialNo;
  @label("показание") @bigint reading: int64;
  @label("тариф (с сотыми)") @bigint @scale(2) tariff: int64;
  @label("отметки") @bigint marks: int64[];
  @label("шаг") step: int64;
}

@error model MeterIsSealed {}
@error model TooMuch {}

/** Показание снято: номер прибора и новое показание — строкой в событии. */
@event model MeterRead { meterId: string; serial: SerialNo; @bigint reading: int64; step: int64; }

/** Показание от шлюза: сообщение другого сервиса. */
@message model ReadingArrived { meterId: string; @bigint reading: int64; marks: int32[]; day?: plainDate; }

/** Прибор появился в реестре: событие другого сервиса в конверте. */
@message model MeterRegistered { serial: SerialNo; kind: MeterKind; takenAt: utcDateTime; }

enum MeterKind { Basic, Smart }

@error model ReadingWentBack {}
@error model TooManyMarks {}
@error model FromFuture {}

@commands(Meter)
interface MeterCommands {
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ set: #{ serial: "input.serial", reading: "input.reading", tariff: "input.tariff", marks: "[]", step: "1" }, emits: #[] })
  InstallMeter(serial: SerialNo, @bigint @atLeast(0, TooMuch) reading: int64, @bigint @scale(2) tariff: int64): void;

  @by(Actor.Clerk)
  @from(MeterStatus.Active)
  @let("room", "9223372036854775807 - self.reading", "запас до предела")
  @guard("input.delta <= room", TooMuch)
  @let("next", "self.reading + input.delta", "новое показание")
  @branch(#{ set: #{ reading: "next", marks: "self.marks + [next]", step: "self.step + 1" }, emits: #["MeterRead"] })
  @eventField(MeterRead, "reading", "next")
  Read(@bigint @atLeast(0, TooMuch) delta: int64): void;

  // вызывает сообщение темы gateway.readings
  @by(Actor.System)
  @from(MeterStatus.Active)
  @keepStatus
  @guard("input.reading >= self.reading", ReadingWentBack)
  @guard("size(input.marks) <= 3", TooManyMarks)
  @guard("!has(input.day) || input.day <= date(now)", FromFuture)
  @effect("reading", "input.reading")
  @effect("step", "self.step + size(input.marks)")
  @emits(MeterRead)
  @eventField(MeterRead, "reading", "input.reading")
  Report(@bigint reading: int64, marks: int32[], day?: plainDate): void;

  // вызывает сообщение темы registry.meter
  @by(Actor.System)
  @factory(#{})
  @guard("input.takenAt <= now", FromFuture)
  @branch(#{ set: #{ serial: "input.serial", reading: "0", tariff: "0", marks: "[]", step: "input.kind == 'Smart' ? 10 : 1" }, emits: #[] })
  ImportMeter(serial: SerialNo, kind: MeterKind, @serverSet takenAt: utcDateTime): void;

  @by(Actor.Clerk)
  @from(MeterStatus.Active)
  @to(MeterStatus.Sealed)
  Seal(): void;
}

/** Номер и показание. */
model MeterReading { serial: SerialNo; @bigint reading: int64; }

@views(Meter)
interface MeterViews {
  @by(Actor.Clerk)
  @filter("self.reading >= input.from")
  @orderBy("reading")
  @project(#{ serial: "self.serial", reading: "self.reading" })
  MetersFrom(@bigint from: int64): MeterReading[];
}

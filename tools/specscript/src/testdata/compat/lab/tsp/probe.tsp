import "@specdev/specscript";

using SpecScript;

namespace Lab2;

/**
 * Сверка трёх исполнителей условий (симулятор check, Go в памяти, Postgres): одно условие @filter — одно представление,
 * ожидаемые id сценариев (spec/probe.scenarios.yaml) — из симулятора; тесты Go в памяти, на Postgres и через HTTP обязаны
 * дать то же. Условия — на пустых значениях (NULL), отрицаниях, ключах, наборах значений, связях.
 */
enum ProbeStatus { Active }

@aggregate
@hasMany("children", Probe, "parentId")   // 0.12: по необязательной ссылке — проба без parentId ничья
@initial(ProbeStatus.Active)
@terminal()
@sample(#{ id: "probe_1", code: "Альфа", n: 1, day: "2026-11-01", flag: true, kind: CaseKind.Request, extra: #{} })
model Probe {
  id: string;
  @status status: ProbeStatus;
  code: string;
  note?: string;
  n: int32;
  m?: int32;
  day: plainDate;
  at?: utcDateTime;
  flag: boolean;
  kind: CaseKind;
  extra: Record<unknown>;
  @ref(Staff, "owner") ownerId?: string;
  @ref(Case, "kase") caseId?: string;
  @ref(Probe, "parent") parentId?: string;
}

/** Сводка по выражениям (0.16): ключи и итоги — выражения над записью и связями; считает Go. */
model ProbeStats { kind: CaseKind; q: string; probes: int64; nn: int64; withM: int64; avgN?: int64; maxM?: int32; medianM?: int32; openCases: int64; }
/** Неделя по необязательному моменту (в поясе проекта); без момента — пустой ключ. */
model ProbeWeeks { week?: string; probes: int64; }
/** Неделя и квартал по дате — целиком в SQL (GROUP BY в базе). */
model ProbeDays { w: string; q: string; probes: int64; }
/** Пустой ключ ("") — в конце; необязательное поле строки под обязательным ключом. */
model ProbeNotes { note: string; total?: string; probes: int64; }
/** L-76: ключ — ссылка: в строке обычной строкой (id как в API); сводка — в базе. */
model ProbeOwners { ownerId?: string; caseId?: string; probes: int64; }

@views(Probe)
interface ProbeViews {
  @by(Actor.Clerk) @filter("has(self.note) && self.note != input.s") P01NoteNot(s: string): Probe[];
  @by(Actor.Clerk) @filter("!(has(self.note) && self.note == input.s)") P02NotNoteEq(s: string): Probe[];
  @by(Actor.Clerk) @filter("!has(self.m) || self.m <= input.k") P03NoMOrLe(k: int32): Probe[];
  @by(Actor.Clerk) @filter("self.kind in input.kinds") P04KindIn(kinds: CaseKind[]): Probe[];
  @by(Actor.Clerk) @filter("!(self.kind in ['Request'])") P05KindNotIn(): Probe[];
  @by(Actor.Clerk) @filter("self.code.lower().contains(input.s.lower())") P06Search(s: string): Probe[];
  @by(Actor.Clerk) @filter("input.s in self.extra") P07ExtraHas(s: string): Probe[];
  @by(Actor.Clerk) @filter("!(self.extra.x == '1')") P08ExtraNot(): Probe[];
  @by(Actor.Clerk) @filter("!has(self.ownerId) || self.ownerId != input.s") P09OwnerNot(s: string): Probe[];
  @by(Actor.Clerk) @filter("!(has(self.caseId) && kase.status == 'Open')") P10NotOpenCase(): Probe[];
  @by(Actor.Clerk) @filter("(!has(input.s) || self.code == input.s) && self.n >= input.k") P11OptParam(s?: string, k: int32): Probe[];
  @by(Actor.Clerk) @filter("self.day >= input.d && !(self.flag == input.b)") P12DayFlag(d: plainDate, b: boolean): Probe[];
  @by(Actor.Clerk) @filter("has(self.at) && self.at < now") P13Past(): Probe[];
  @by(Actor.Clerk) @filter("!(self.code.startsWith(input.s)) || self.n > 3") P14NotPrefix(s: string): Probe[];
  // L-68: участник сравнивается со ссылкой на сотрудника (суррогатный ключ); у участника может не быть строки staff
  @by(Actor.Clerk) @filter("!has(self.ownerId) || actor.id != self.ownerId") P17NotMine(): Probe[];
  @by(Actor.Clerk) @filter("has(self.ownerId) && actor.id == self.ownerId") P18Mine(): Probe[];
  // функции CEL, которых нет в примере: окончание строки, выражение, нижний регистр ASCII, рабочие дни
  @by(Actor.Clerk) @filter("self.code.endsWith(input.s)") P19Suffix(s: string): Probe[];
  @by(Actor.Clerk) @filter("self.code.matches('^[a-zа-я]')") P20LowerStart(): Probe[];
  @by(Actor.Clerk) @filter("self.code.lowerAscii() == input.s") P21Ascii(s: string): Probe[];
  @by(Actor.Clerk) @filter("workDaysBetween(self.day, date(now)) >= input.k") P22WorkDays(k: int32): Probe[];
  @by(Actor.Clerk) @filter("size(children) > 0 && children.all(c, c.flag)") P23AllChildrenFlagged(): Probe[];
  @by(Actor.Clerk)
  @filter("self.n >= input.minN && self.code.lowerAscii() != 'zzz'")
  @groupBy("kind", "q=quarter(self.day)")
  @totals(#{ probes: "count()", nn: "sum(self.n * 2)", withM: "count(has(self.m) && self.m > 0)", avgN: "avgWeighted(self.n, self.n)",
    maxM: "max(self.m)", medianM: "median(self.m)", openCases: "count(has(self.caseId) && kase.status == 'Open')" })
  S01Stats(minN: int32): ProbeStats[];
  @by(Actor.Clerk) @groupBy("week=week(self.at)") @totals(#{ probes: "count()" }) S02Weeks(): ProbeWeeks[];
  @by(Actor.Clerk) @groupBy("w=week(self.day)", "q=quarter(self.day)") @totals(#{ probes: "count()" }) S03Days(): ProbeDays[];
  @by(Actor.Clerk) @groupBy("note=has(self.note) ? self.note : ''", "total='все'") @totals(#{ probes: "count()" }) S04Notes(): ProbeNotes[];
  @by(Actor.Clerk) @groupBy("ownerId", "caseId") @totals(#{ probes: "count()" }) S05Owners(): ProbeOwners[];
  @by(Actor.Clerk) @filter("!has(input.b) || self.flag == input.b") P15OptFlag(b?: boolean): Probe[];   // 0.12: необязательный boolean
  @by(Actor.Clerk) @filter("children.exists(c, c.flag)") P16FlaggedChild(): Probe[];   // 0.12: @hasMany по необязательной ссылке
}

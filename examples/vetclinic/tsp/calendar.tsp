import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Календарь сети ======================

@label("Статус календаря")
enum CalendarStatus {
  @label("действует") Active,
}

/** Каким бывает день. Обычные выходные клиника работает, поэтому закрыта она только в праздник. */
@label("Вид дня")
enum DayKind {
  @label("обычный") Ordinary,
  @label("праздник") Holiday,
  @label("короткий") Short,
  @label("рабочий по переносу") MovedWorkday,
}

/**
 * Календарь — один на всю сеть, ведёт администратор сети. День, которого нет ни в одном списке, — обычный.
 * Года в календаре нет — записывать на него нельзя: лучше отказать, чем молча принять запись на 1 января.
 */
@label("Календарь сети")
@aggregate
@idKey("text", #{ column: "code" })
@initial(CalendarStatus.Active)
@terminal
@noDelete
@readBy(Actor.Receptionist, Actor.Manager, Actor.Admin)
@hasMany("clinics", Clinic, "calendarId")
@rule("yearPlanned", "self.years.exists(y, input.day.startsWith(y))", "год дня заполнен")
@sample(#{ id: "network", years: #["2026", "2027"], holidays: #[], shortDays: #[], movedWorkdays: #[] })
model Calendar {
  @label("код") id: string;
  @label("статус") @status status: CalendarStatus;
  @label("заполненные годы") years: string[];
  @label("праздники") holidays: plainDate[];
  @label("короткие дни") shortDays: plainDate[];
  @label("рабочие по переносу") movedWorkdays: plainDate[];
}

@error
model YearInvalid {}
/** Год в календаре уже заполнен — меняйте отдельные дни. */
@error
model YearAlreadyPlanned {}
/** Календаря на этот год ещё нет: его заполняет администратор сети. */
@error
model YearNotPlanned {}
/** День не из этого года. */
@error
model DayOutOfYear {}
/** День указан дважды: он либо праздник, либо короткий, либо рабочий по переносу. */
@error
model DayKindConflict {}
/** Прошедший день не меняют. */
@error
model DayInPast {}

@commands(Calendar)
interface CalendarCommands {
  /** Заполнить год: праздники, короткие дни и рабочие дни по переносу. */
  @label("Заполнить год")
  @by(Actor.Admin)
  @from(CalendarStatus.Active)
  @keepStatus
  @guard("!(input.year in self.years)", YearAlreadyPlanned)
  @guard(
    "input.holidays.all(d, d.startsWith(input.year)) && input.shortDays.all(d, d.startsWith(input.year)) && input.movedWorkdays.all(d, d.startsWith(input.year))",
    DayOutOfYear
  )
  @guard(
    "!input.holidays.exists(d, d in input.shortDays || d in input.movedWorkdays) && !input.shortDays.exists(d, d in input.movedWorkdays)",
    DayKindConflict
  )
  @effect("years", "self.years + [input.year]")
  @effect("holidays", "self.holidays + input.holidays")
  @effect("shortDays", "self.shortDays + input.shortDays")
  @effect("movedWorkdays", "self.movedWorkdays + input.movedWorkdays")
  PlanYear(
    @label("год") @matches("^20[0-9]{2}$", YearInvalid) year: string,
    @label("праздники") holidays: plainDate[],
    @label("короткие дни") shortDays: plainDate[],
    @label("рабочие по переносу") movedWorkdays: plainDate[],
  ): void;

  /** Изменить один день. День стал праздником — записи на него остаются, а регистратура филиалов, где они есть, получает уведомление. */
  @label("Изменить день")
  @by(Actor.Admin)
  @from(CalendarStatus.Active)
  @guard("yearPlanned", YearNotPlanned)
  @guard("input.day >= date(now)", DayInPast)
  @branch(#{
    set: #{
      holidays: "self.holidays.filter(d, d != input.day) + (input.kind == 'Holiday' ? [input.day] : [])",
      shortDays: "self.shortDays.filter(d, d != input.day) + (input.kind == 'Short' ? [input.day] : [])",
      movedWorkdays: "self.movedWorkdays.filter(d, d != input.day) + (input.kind == 'MovedWorkday' ? [input.day] : [])",
    },
    invokesEach: #{
      command: "clinics.NoticeClosedDay",
      when: "input.kind == 'Holiday' && !(input.day in self.holidays) && !(input.day in item.workHolidays) && item.appointments.exists(a, a.status in ['Requested', 'Confirmed'] && date(a.startsAt) == input.day)",
      args: #{ day: "input.day" },
    },
  })
  SetDay(@label("день") day: plainDate, @label("вид дня") kind: DayKind): void;
}

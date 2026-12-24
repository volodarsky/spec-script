import "@specdev/specscript";

using SpecScript;

namespace Lab2;

/**
 * Рабочие часы по производственному календарю (addWorkHours, workHoursBetween) и замена по выражению (replace):
 * срок обращения в рабочих часах, сигнал «сутки работы без движения», напоминание раз в 4 рабочих часа.
 */
enum TicketStatus { New, Allocated, Closed }

@aggregate
@initial(TicketStatus.New)
@terminal(TicketStatus.Closed)
@terminalError(RecordClosed)
@otherwise(NotAllocated)   // команды не из своего статуса; у Allocate — своя ошибка
@sample(#{ id: "ticket_1", name: "ООО «Ромашка»", shortName: "Ромашка" })
@label("Обращение")
model Ticket {
  id: string;
  @status status: TicketStatus;
  @label("наименование") name: string;
  @label("краткое наименование") shortName: string;
  @label("срок") deadlineAt?: utcDateTime;
  @label("выделено") allocatedAt?: utcDateTime;
  @label("напомнено") remindedAt?: utcDateTime;
  @label("рабочих часов в работе") hoursSpent?: int32;
}

@error model TooEarlyToRemind {}
@error model AlreadyAllocated {}
@error model NotAllocated {}
@error model QuietHours {}
@error model DelayInvalid {}

@commands(Ticket)
interface TicketCommands {
  // краткое наименование — без формы собственности и кавычек; срок — 36 рабочих часов
  @by(Actor.Clerk)
  @factory(#{})
  @branch(#{ emits: #[], set: #{
    name: "input.name",
    shortName: "input.name.replace('^(ООО|АО|ПАО|ОАО)[ ]*', '').replace('[«»\"]', '').trim()",
    deadlineAt: "addWorkHours(now, input.hours)"
  } })
  OpenTicket(name: string, hours: int32): void;

  @by(Actor.Clerk)
  @from(TicketStatus.New)
  @otherwise(AlreadyAllocated)
  @to(TicketStatus.Allocated)
  @effect("allocatedAt", "now")
  @effect("remindedAt", "now")
  Allocate(): void;

  // напоминание — не чаще раза в 4 рабочих часа
  @by(Actor.System)
  @from(TicketStatus.Allocated)
  @keepStatus
  @guard("has(self.remindedAt) && workHoursBetween(self.remindedAt, now) >= 4", TooEarlyToRemind)
  @effect("remindedAt", "now")
  Remind(): void;

  // отложить напоминание на n минут, не больше суток — только с 07:00 до 22:00 по поясу проекта
  @by(Actor.Clerk)
  @from(TicketStatus.Allocated)
  @keepStatus
  @guard("now >= atTime(date(now), '07:00') && now < atTime(date(now), '22:00')", QuietHours)
  @effect("remindedAt", "addMinutes(now, input.minutes)")
  RemindLater(@atLeast(1, DelayInvalid) @atMost(1440, DelayInvalid) minutes: int32): void;

  // срок переносится на n рабочих часов (n < 0 — раньше)
  @by(Actor.Clerk)
  @from(TicketStatus.New, TicketStatus.Allocated)
  @branch(#{ when: "has(self.deadlineAt)", emits: #[], set: #{ deadlineAt: "addWorkHours(self.deadlineAt, input.hours)" } })
  @branch(#{ emits: #[] })
  ShiftDeadline(hours: int32): void;

  @by(Actor.Clerk)
  @from(TicketStatus.Allocated)
  @to(TicketStatus.Closed)
  @effect("hoursSpent", "has(self.allocatedAt) ? workHoursBetween(self.allocatedAt, now) : 0")
  CloseTicket(): void;
}

@views(Ticket)
interface TicketViews {
  // сигнал: выделено сутки рабочего времени назад и больше
  @by(Actor.Clerk)
  @filter("self.status == 'Allocated' && has(self.allocatedAt) && workHoursBetween(self.allocatedAt, now) >= 24")
  StaleTickets(): Ticket[];

  // выделено в этот день по поясу проекта
  @by(Actor.Clerk)
  @filter("has(self.allocatedAt) && self.allocatedAt >= startOfDay(input.day) && self.allocatedAt <= endOfDay(input.day)")
  AllocatedOn(day: plainDate): Ticket[];

  // срок наступит в ближайшие h рабочих часов (или прошёл)
  @by(Actor.Clerk)
  @filter("has(self.deadlineAt) && self.deadlineAt <= addWorkHours(now, input.hours)")
  DueWithin(hours: int32): Ticket[];
}

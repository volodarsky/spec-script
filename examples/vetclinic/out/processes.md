<!-- Сгенерировано из модели (tsp/), profile.yaml и подписок в go/impl/ командой specscript render / gen. Не редактировать. -->

# Процессы через события

Путь от команды через событие к следующей команде. Это связи, возможные по модели и профилю; была ли доставка на самом деле, здесь не показано.

<a id="process-staffdismissed"></a>

## Сотрудник уволен · `StaffDismissed`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Уволить · `Staff.Dismiss`](model.md#dismiss)
  - роли: администратор сети
  - переходы: [работает → уволен](model.md#staff-states "step-process-staffdismissed|Staff.Dismiss|fsm-Staff-edge-0")
  - пишет в таблицы: [`staff`](schema.md#t-staff "step-process-staffdismissed|staff|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.staff` — сообщение `StaffDismissed`. Получателей в других системах показывает `specscript routes`

<a id="process-staffhired"></a>

## Сотрудник принят · `StaffHired`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Принять на работу · `Staff.Hire`](model.md#hire)
  - роли: администратор сети
  - переходы: [создание → работает](model.md#staff-states "step-process-staffhired|Staff.Hire|fsm-Staff-create-0")
  - пишет в таблицы: [`staff`](schema.md#t-staff "step-process-staffhired|staff|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.staff` — сообщение `StaffHired`. Получателей в других системах показывает `specscript routes`

<a id="process-clinicdayclosed"></a>

## На закрытый день есть записи · `ClinicDayClosed`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Не работать в праздник · `Clinic.CloseOnHoliday`](model.md#closeonholiday)
  - роли: управляющий филиалом
  - пишет в таблицы: [`clinic_work_holidays`](schema.md#t-clinic_work_holidays "step-process-clinicdayclosed|clinic_work_holidays|er-map")
- [Сообщить о закрытом дне · `Clinic.NoticeClosedDay`](model.md#noticeclosedday)
  - вызывается из [Изменить день · `Calendar.SetDay`](model.md#setday)
  - роли: система

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.clinic` — сообщение `ClinicDayClosed`. Получателей в других системах показывает `specscript routes`

<a id="process-ownerregistered"></a>

## Владелец зарегистрирован · `OwnerRegistered`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Зарегистрировать владельца · `Owner.Register`](model.md#register)
  - роли: администратор регистратуры, система
  - переходы: [создание → активен](model.md#owner-states "step-process-ownerregistered|Owner.Register|fsm-Owner-create-0")
  - пишет в таблицы: [`owner`](schema.md#t-owner "step-process-ownerregistered|owner|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.owner` — сообщение `OwnerRegistered`. Получателей в других системах показывает `specscript routes`

<a id="process-ownerdeleted"></a>

## Владелец удалён · `OwnerDeleted`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Удалить владельца · `Owner.DeleteOwner`](model.md#deleteowner)
  - роли: администратор регистратуры, управляющий филиалом
  - вызывает в той же транзакции: [Удалить питомца · `Pet.DeletePet`](model.md#deletepet)
  - переходы: запись удаляется, Питомец: запись удаляется (на каждый элемент списка)
  - пишет в таблицы: [`owner`, `pet`](schema.md#t-owner "step-process-ownerdeleted|owner,pet|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.owner` — сообщение `OwnerDeleted`. Получателей в других системах показывает `specscript routes`

<a id="process-petdeleted"></a>

## Питомец удалён · `PetDeleted`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Удалить питомца · `Pet.DeletePet`](model.md#deletepet)
  - вызывается из [Удалить владельца · `Owner.DeleteOwner`](model.md#deleteowner)
  - роли: администратор регистратуры, управляющий филиалом, система
  - переходы: запись удаляется
  - пишет в таблицы: [`pet`](schema.md#t-pet "step-process-petdeleted|pet|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.pet` — сообщение `PetDeleted`. Получателей в других системах показывает `specscript routes`

<a id="process-petregistered"></a>

## Питомец заведён · `PetRegistered`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Завести питомца · `Owner.AddPet`](model.md#addpet)
  - роли: владелец питомца, администратор регистратуры
  - переходы: Питомец: [создание → жив](model.md#pet-states "step-process-petregistered|Owner.AddPet|fsm-Pet-create-0")
  - пишет в таблицы: [`pet`](schema.md#t-pet "step-process-petregistered|pet|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.pet` — сообщение `PetRegistered`. Получателей в других системах показывает `specscript routes`

<a id="process-petdied"></a>

## Питомец умер · `PetDied`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Отметить смерть · `Pet.MarkDeceased`](model.md#markdeceased)
  - роли: врач, администратор регистратуры
  - вызывает в той же транзакции: [Отменить: питомец умер · `Appointment.CancelForDeceased`](model.md#cancelfordeceased)
  - переходы: [жив → умер](model.md#pet-states "step-process-petdied|Pet.MarkDeceased|fsm-Pet-edge-1"), Запись на приём: [заявка → отменена](model.md#appointment-states "step-process-petdied|Appointment.CancelForDeceased|fsm-Appointment-edge-3") (на каждый элемент списка), Запись на приём: [подтверждена → отменена](model.md#appointment-states "step-process-petdied|Appointment.CancelForDeceased|fsm-Appointment-edge-7") (на каждый элемент списка)
  - пишет в таблицы: [`pet`, `appointment`](schema.md#t-pet "step-process-petdied|pet,appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.pet` — сообщение `PetDied`. Получателей в других системах показывает `specscript routes`

<a id="process-appointmentconfirmed"></a>

## Запись подтверждена · `AppointmentConfirmed`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Записать · `Appointment.Book`](model.md#book)
  - роли: администратор регистратуры
  - переходы: [создание → подтверждена](model.md#appointment-states "step-process-appointmentconfirmed|Appointment.Book|fsm-Appointment-create-1")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentconfirmed|appointment|er-map")
- [Подтвердить · `Appointment.Confirm`](model.md#confirm)
  - роли: администратор регистратуры, управляющий филиалом
  - переходы: [заявка → подтверждена](model.md#appointment-states "step-process-appointmentconfirmed|Appointment.Confirm|fsm-Appointment-edge-0")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentconfirmed|appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.appointment` — сообщение `AppointmentConfirmed`. Получателей в других системах показывает `specscript routes`

<a id="process-appointmentcancelled"></a>

## Запись отменена · `AppointmentCancelled`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Отменить · `Appointment.Cancel`](model.md#cancel)
  - роли: владелец питомца, администратор регистратуры, управляющий филиалом
  - переходы: [заявка → отменена](model.md#appointment-states "step-process-appointmentcancelled|Appointment.Cancel|fsm-Appointment-edge-1"), [подтверждена → отменена](model.md#appointment-states "step-process-appointmentcancelled|Appointment.Cancel|fsm-Appointment-edge-4")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentcancelled|appointment|er-map")
- [Отменить неподтверждённую · `Appointment.ExpireRequest`](model.md#expirerequest)
  - запускается по расписанию
  - роли: система
  - переходы: [заявка → отменена](model.md#appointment-states "step-process-appointmentcancelled|Appointment.ExpireRequest|fsm-Appointment-edge-2")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentcancelled|appointment|er-map")
- [Отменить: питомец умер · `Appointment.CancelForDeceased`](model.md#cancelfordeceased)
  - вызывается из [Отметить смерть · `Pet.MarkDeceased`](model.md#markdeceased)
  - роли: система
  - переходы: [заявка → отменена](model.md#appointment-states "step-process-appointmentcancelled|Appointment.CancelForDeceased|fsm-Appointment-edge-3"), [подтверждена → отменена](model.md#appointment-states "step-process-appointmentcancelled|Appointment.CancelForDeceased|fsm-Appointment-edge-7")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentcancelled|appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.appointment` — сообщение `AppointmentCancelled`. Получателей в других системах показывает `specscript routes`

<a id="process-appointmentcheckedin"></a>

## Питомец пришёл · `AppointmentCheckedIn`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Принять без записи · `Appointment.WalkIn`](model.md#walkin)
  - роли: администратор регистратуры
  - переходы: [создание → пришёл](model.md#appointment-states "step-process-appointmentcheckedin|Appointment.WalkIn|fsm-Appointment-create-2")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentcheckedin|appointment|er-map")
- [Отметить приход · `Appointment.CheckIn`](model.md#checkin)
  - роли: администратор регистратуры, управляющий филиалом
  - переходы: [подтверждена → пришёл](model.md#appointment-states "step-process-appointmentcheckedin|Appointment.CheckIn|fsm-Appointment-edge-5")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentcheckedin|appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.appointment` — сообщение `AppointmentCheckedIn`. Получателей в других системах показывает `specscript routes`

<a id="process-appointmentreminder"></a>

## Напоминание о приёме · `AppointmentReminder`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Напомнить · `Appointment.Remind`](model.md#remind)
  - запускается по расписанию
  - роли: система
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentreminder|appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.appointment` — сообщение `AppointmentReminder`. Получателей в других системах показывает `specscript routes`

<a id="process-appointmentmissed"></a>

## Питомец не пришёл · `AppointmentMissed`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Отметить неявку · `Appointment.MarkNoShow`](model.md#marknoshow)
  - запускается по расписанию
  - роли: система
  - переходы: [подтверждена → не пришёл](model.md#appointment-states "step-process-appointmentmissed|Appointment.MarkNoShow|fsm-Appointment-edge-6")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentmissed|appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.appointment` — сообщение `AppointmentMissed`. Получателей в других системах показывает `specscript routes`

<a id="process-appointmentrequested"></a>

## Заявка на приём · `AppointmentRequested`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Записаться · `Appointment.Request`](model.md#request)
  - роли: владелец питомца
  - переходы: [создание → заявка](model.md#appointment-states "step-process-appointmentrequested|Appointment.Request|fsm-Appointment-create-0")
  - пишет в таблицы: [`appointment`](schema.md#t-appointment "step-process-appointmentrequested|appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.appointment` — сообщение `AppointmentRequested`. Получателей в других системах показывает `specscript routes`

<a id="process-visitstarted"></a>

## Приём начат · `VisitStarted`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Начать приём · `Appointment.StartVisit`](model.md#startvisit)
  - роли: врач
  - переходы: Приём: [создание → идёт](model.md#visit-states "step-process-visitstarted|Appointment.StartVisit|fsm-Visit-create-0")
  - пишет в таблицы: [`visit`, `appointment`](schema.md#t-visit "step-process-visitstarted|visit,appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.visit` — сообщение `VisitStarted`. Получателей в других системах показывает `specscript routes`

<a id="process-visitcompleted"></a>

## Приём завершён · `VisitCompleted`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Завершить приём · `Visit.Complete`](model.md#complete)
  - роли: врач
  - вызывает в той же транзакции: [Завершить: приём окончен · `Appointment.CompleteVisit`](model.md#completevisit)
  - переходы: [идёт → завершён](model.md#visit-states "step-process-visitcompleted|Visit.Complete|fsm-Visit-edge-4"), Счёт: [создание → выставлен](model.md#invoice-states "step-process-visitcompleted|Visit.Complete|fsm-Invoice-create-0") (при условии), Запись на приём: [пришёл → завершена](model.md#appointment-states "step-process-visitcompleted|Appointment.CompleteVisit|fsm-Appointment-edge-8")
  - пишет в таблицы: [`visit`, `invoice`, `invoice_lines`, `invoice_payments`, `appointment`](schema.md#t-visit "step-process-visitcompleted|visit,invoice,invoice_lines,invoice_payments,appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.visit` — сообщение `VisitCompleted`. Получателей в других системах показывает `specscript routes`

<a id="process-laborderunclear"></a>

## Неизвестно, дошла ли заявка · `LabOrderUnclear`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Исход неизвестен · `LabOrder.MarkLabOrderUnclear`](model.md#marklaborderunclear)
  - роли: система
  - переходы: [ждёт отправки → неизвестно, дошла ли заявка](model.md#laborder-states "step-process-laborderunclear|LabOrder.MarkLabOrderUnclear|fsm-LabOrder-edge-2")
  - пишет в таблицы: [`lab_order`](schema.md#t-lab_order "step-process-laborderunclear|lab_order|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.lab_order` — сообщение `LabOrderUnclear`. Получателей в других системах показывает `specscript routes`

<a id="process-labresultready"></a>

## Результат анализа готов · `LabResultReady`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Сохранить результат · `LabOrder.SaveLabResult`](model.md#savelabresult)
  - роли: система
  - переходы: [получаем результат → результат готов](model.md#laborder-states "step-process-labresultready|LabOrder.SaveLabResult|fsm-LabOrder-edge-11")
  - пишет в таблицы: [`lab_order`](schema.md#t-lab_order "step-process-labresultready|lab_order|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.lab_order` — сообщение `LabResultReady`. Получателей в других системах показывает `specscript routes`

<a id="process-labresultreviewed"></a>

## Врач посмотрел результат · `LabResultReviewed`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Отметить просмотр · `LabOrder.ReviewLabResult`](model.md#reviewlabresult)
  - роли: врач
  - переходы: [результат готов → просмотрен врачом](model.md#laborder-states "step-process-labresultreviewed|LabOrder.ReviewLabResult|fsm-LabOrder-edge-12")
  - пишет в таблицы: [`lab_order`](schema.md#t-lab_order "step-process-labresultreviewed|lab_order|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.lab_order` — сообщение `LabResultReviewed`. Получателей в других системах показывает `specscript routes`

<a id="process-labtestordered"></a>

## Направили на анализ · `LabTestOrdered`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Направить на анализ · `Visit.OrderLabTest`](model.md#orderlabtest)
  - роли: врач
  - переходы: Направление на анализ: [создание → ждёт отправки](model.md#laborder-states "step-process-labtestordered|Visit.OrderLabTest|fsm-LabOrder-create-0")
  - пишет в таблицы: [`visit`, `visit_service_codes`, `lab_order`](schema.md#t-visit "step-process-labtestordered|visit,visit_service_codes,lab_order|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Код проекта** `go/impl/lab.go` — отправляет заявку; отправлять ли её снова, если связь оборвалась, решает человек; выбирает записи представлением `LabOrdersToSend`
  - **обращается к чужому сервису:** внешняя лаборатория
    - есть ответ: [Заявка принята · `LabOrder.AcceptLabOrder`](model.md#acceptlaborder), [Лаборатория отказала · `LabOrder.RejectLabOrder`](model.md#rejectlaborder)
    - точно не дошло: код повторяет сам — сутки, если заявка точно не дошла
    - исход неизвестен: [Исход неизвестен · `LabOrder.MarkLabOrderUnclear`](model.md#marklaborderunclear); сам код запрос не повторяет
    - отправить снова: [Отправить снова · `LabOrder.ResendLabOrder`](model.md#resendlaborder) — врач, управляющий филиалом
  - выполняет [Заявка принята · `LabOrder.AcceptLabOrder`](model.md#acceptlaborder)
    - переходы: [ждёт отправки → принято лабораторией](model.md#laborder-states "step-process-labtestordered|LabOrder.AcceptLabOrder|fsm-LabOrder-edge-0"), [неизвестно, дошла ли заявка → принято лабораторией](model.md#laborder-states "step-process-labtestordered|LabOrder.AcceptLabOrder|fsm-LabOrder-edge-5")
    - пишет в таблицы: [`lab_order`](schema.md#t-lab_order "step-process-labtestordered|lab_order|er-map")
    - событий не записывает — путь здесь кончается
  - выполняет [Лаборатория отказала · `LabOrder.RejectLabOrder`](model.md#rejectlaborder)
    - вызывает в той же транзакции: [Убрать анализ · `Visit.DropLabTest`](model.md#droplabtest)
    - переходы: [ждёт отправки → лаборатория отказала](model.md#laborder-states "step-process-labtestordered|LabOrder.RejectLabOrder|fsm-LabOrder-edge-1"), [неизвестно, дошла ли заявка → лаборатория отказала](model.md#laborder-states "step-process-labtestordered|LabOrder.RejectLabOrder|fsm-LabOrder-edge-6")
    - пишет в таблицы: [`lab_order`, `visit_service_codes`](schema.md#t-lab_order "step-process-labtestordered|lab_order,visit_service_codes|er-map")
    - события: [Лаборатория отказала](#process-laborderrejected)
  - выполняет [Исход неизвестен · `LabOrder.MarkLabOrderUnclear`](model.md#marklaborderunclear)
    - переходы: [ждёт отправки → неизвестно, дошла ли заявка](model.md#laborder-states "step-process-labtestordered|LabOrder.MarkLabOrderUnclear|fsm-LabOrder-edge-2")
    - пишет в таблицы: [`lab_order`](schema.md#t-lab_order "step-process-labtestordered|lab_order|er-map")
    - события: [Неизвестно, дошла ли заявка](#process-laborderunclear)
- **Тема Kafka** `vetclinic.lab_order` — сообщение `LabTestOrdered`. Получателей в других системах показывает `specscript routes`

<a id="process-laborderrejected"></a>

## Лаборатория отказала · `LabOrderRejected`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Лаборатория отказала · `LabOrder.RejectLabOrder`](model.md#rejectlaborder)
  - роли: система
  - вызывает в той же транзакции: [Убрать анализ · `Visit.DropLabTest`](model.md#droplabtest)
  - переходы: [ждёт отправки → лаборатория отказала](model.md#laborder-states "step-process-laborderrejected|LabOrder.RejectLabOrder|fsm-LabOrder-edge-1"), [неизвестно, дошла ли заявка → лаборатория отказала](model.md#laborder-states "step-process-laborderrejected|LabOrder.RejectLabOrder|fsm-LabOrder-edge-6")
  - пишет в таблицы: [`lab_order`, `visit_service_codes`](schema.md#t-lab_order "step-process-laborderrejected|lab_order,visit_service_codes|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.lab_order` — сообщение `LabOrderRejected`. Получателей в других системах показывает `specscript routes`

<a id="process-drugbatchexpired"></a>

## Партия просрочена · `DrugBatchExpired`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Вернуть в партию · `DrugBatch.TakeBackDrug`](model.md#takebackdrug)
  - вызывается из [Вернуть выдачу · `DrugIssue.ReturnDrug`](model.md#returndrug), [Убрать препарат · `Visit.RemoveDrug`](model.md#removedrug)
  - роли: система
  - переходы: [израсходована → в наличии](model.md#drugbatch-states "step-process-drugbatchexpired|DrugBatch.TakeBackDrug|fsm-DrugBatch-edge-3"), [израсходована → просрочена](model.md#drugbatch-states "step-process-drugbatchexpired|DrugBatch.TakeBackDrug|fsm-DrugBatch-edge-4")
  - пишет в таблицы: [`drug_batch`](schema.md#t-drug_batch "step-process-drugbatchexpired|drug_batch|er-map")
- [Отметить просрочку партии · `DrugBatch.ExpireBatch`](model.md#expirebatch)
  - запускается по расписанию
  - роли: система
  - переходы: [в наличии → просрочена](model.md#drugbatch-states "step-process-drugbatchexpired|DrugBatch.ExpireBatch|fsm-DrugBatch-edge-1")
  - пишет в таблицы: [`drug_batch`](schema.md#t-drug_batch "step-process-drugbatchexpired|drug_batch|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.drug_batch` — сообщение `DrugBatchExpired`. Получателей в других системах показывает `specscript routes`

<a id="process-vaccinationduesoon"></a>

## Скоро срок прививки · `VaccinationDueSoon`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Напомнить за неделю · `Vaccination.RemindSoon`](model.md#remindsoon)
  - запускается по расписанию
  - роли: система
  - пишет в таблицы: [`vaccination`](schema.md#t-vaccination "step-process-vaccinationduesoon|vaccination|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.vaccination` — сообщение `VaccinationDueSoon`. Получателей в других системах показывает `specscript routes`

<a id="process-vaccinationdue"></a>

## Срок прививки · `VaccinationDue`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Напомнить в срок · `Vaccination.RemindDue`](model.md#reminddue)
  - запускается по расписанию
  - роли: система
  - пишет в таблицы: [`vaccination`](schema.md#t-vaccination "step-process-vaccinationdue|vaccination|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.vaccination` — сообщение `VaccinationDue`. Получателей в других системах показывает `specscript routes`

<a id="process-vaccinationoverdue"></a>

## Прививка просрочена · `VaccinationOverdue`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Отметить просрочку · `Vaccination.MarkOverdue`](model.md#markoverdue)
  - запускается по расписанию
  - роли: система
  - переходы: [действует → просрочена](model.md#vaccination-states "step-process-vaccinationoverdue|Vaccination.MarkOverdue|fsm-Vaccination-edge-0")
  - пишет в таблицы: [`vaccination`](schema.md#t-vaccination "step-process-vaccinationoverdue|vaccination|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.vaccination` — сообщение `VaccinationOverdue`. Получателей в других системах показывает `specscript routes`

<a id="process-vaccinationreplaced"></a>

## Прививка заменена новой · `VaccinationReplaced`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Заменить новой · `Vaccination.Renew`](model.md#renew)
  - вызывается из [Сделать прививку · `Visit.Vaccinate`](model.md#vaccinate), [Записать прививку · `Pet.RecordVaccination`](model.md#recordvaccination)
  - роли: система
  - переходы: [действует → заменена новой](model.md#vaccination-states "step-process-vaccinationreplaced|Vaccination.Renew|fsm-Vaccination-edge-1"), [просрочена → заменена новой](model.md#vaccination-states "step-process-vaccinationreplaced|Vaccination.Renew|fsm-Vaccination-edge-2")
  - пишет в таблицы: [`vaccination`](schema.md#t-vaccination "step-process-vaccinationreplaced|vaccination|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.vaccination` — сообщение `VaccinationReplaced`. Получателей в других системах показывает `specscript routes`

<a id="process-vaccinationgiven"></a>

## Прививка сделана · `VaccinationGiven`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Записать прививку · `Pet.RecordVaccination`](model.md#recordvaccination)
  - вызывается из [Сделать прививку · `Visit.Vaccinate`](model.md#vaccinate)
  - роли: система
  - вызывает в той же транзакции: [Заменить новой · `Vaccination.Renew`](model.md#renew)
  - переходы: Прививка: [создание → действует](model.md#vaccination-states "step-process-vaccinationgiven|Pet.RecordVaccination|fsm-Vaccination-create-0"), Прививка: [действует → заменена новой](model.md#vaccination-states "step-process-vaccinationgiven|Vaccination.Renew|fsm-Vaccination-edge-1") (на каждый элемент списка), Прививка: [просрочена → заменена новой](model.md#vaccination-states "step-process-vaccinationgiven|Vaccination.Renew|fsm-Vaccination-edge-2") (на каждый элемент списка)
  - пишет в таблицы: [`pet`, `vaccination`](schema.md#t-pet "step-process-vaccinationgiven|pet,vaccination|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.vaccination` — сообщение `VaccinationGiven`. Получателей в других системах показывает `specscript routes`

<a id="process-paymentreceived"></a>

## Платёж принят · `PaymentReceived`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Принять оплату · `Invoice.Pay`](model.md#pay)
  - роли: администратор регистратуры, управляющий филиалом
  - переходы: [выставлен → оплачен](model.md#invoice-states "step-process-paymentreceived|Invoice.Pay|fsm-Invoice-edge-0"), [выставлен → частично оплачен](model.md#invoice-states "step-process-paymentreceived|Invoice.Pay|fsm-Invoice-edge-1"), [частично оплачен → оплачен](model.md#invoice-states "step-process-paymentreceived|Invoice.Pay|fsm-Invoice-edge-5")
  - пишет в таблицы: [`invoice`, `invoice_payments`](schema.md#t-invoice "step-process-paymentreceived|invoice,invoice_payments|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.payments` — сообщение `PaymentReceived`. Получателей в других системах показывает `specscript routes`

<a id="process-insurancepaymentreceived"></a>

## Оплата страховкой · `InsurancePaymentReceived`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Оплатить страховкой · `Invoice.PayByInsurance`](model.md#paybyinsurance)
  - роли: администратор регистратуры, управляющий филиалом
  - переходы: [выставлен → оплачен](model.md#invoice-states "step-process-insurancepaymentreceived|Invoice.PayByInsurance|fsm-Invoice-edge-2"), [выставлен → частично оплачен](model.md#invoice-states "step-process-insurancepaymentreceived|Invoice.PayByInsurance|fsm-Invoice-edge-3"), [частично оплачен → оплачен](model.md#invoice-states "step-process-insurancepaymentreceived|Invoice.PayByInsurance|fsm-Invoice-edge-7")
  - пишет в таблицы: [`invoice`, `invoice_payments`](schema.md#t-invoice "step-process-insurancepaymentreceived|invoice,invoice_payments|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.invoice` — сообщение `InsurancePaymentReceived`. Получателей в других системах показывает `specscript routes`

<a id="process-invoicecancelled"></a>

## Счёт отменён · `InvoiceCancelled`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Отменить счёт · `Invoice.CancelInvoice`](model.md#cancelinvoice)
  - роли: управляющий филиалом
  - переходы: [выставлен → отменён](model.md#invoice-states "step-process-invoicecancelled|Invoice.CancelInvoice|fsm-Invoice-edge-4")
  - пишет в таблицы: [`invoice`](schema.md#t-invoice "step-process-invoicecancelled|invoice|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.invoice` — сообщение `InvoiceCancelled`. Получателей в других системах показывает `specscript routes`

<a id="process-invoicerefunded"></a>

## Оплата возвращена · `InvoiceRefunded`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Вернуть оплату · `Invoice.Refund`](model.md#refund)
  - роли: управляющий филиалом
  - переходы: [частично оплачен → возвращён](model.md#invoice-states "step-process-invoicerefunded|Invoice.Refund|fsm-Invoice-edge-9"), [оплачен → возвращён](model.md#invoice-states "step-process-invoicerefunded|Invoice.Refund|fsm-Invoice-edge-10")
  - пишет в таблицы: [`invoice`](schema.md#t-invoice "step-process-invoicerefunded|invoice|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.invoice` — сообщение `InvoiceRefunded`. Получателей в других системах показывает `specscript routes`

<a id="process-invoiceissued"></a>

## Счёт выставлен · `InvoiceIssued`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Завершить приём · `Visit.Complete`](model.md#complete)
  - роли: врач
  - вызывает в той же транзакции: [Завершить: приём окончен · `Appointment.CompleteVisit`](model.md#completevisit)
  - переходы: [идёт → завершён](model.md#visit-states "step-process-invoiceissued|Visit.Complete|fsm-Visit-edge-4"), Счёт: [создание → выставлен](model.md#invoice-states "step-process-invoiceissued|Visit.Complete|fsm-Invoice-create-0") (при условии), Запись на приём: [пришёл → завершена](model.md#appointment-states "step-process-invoiceissued|Appointment.CompleteVisit|fsm-Appointment-edge-8")
  - пишет в таблицы: [`visit`, `invoice`, `invoice_lines`, `invoice_payments`, `appointment`](schema.md#t-visit "step-process-invoiceissued|visit,invoice,invoice_lines,invoice_payments,appointment|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.invoice` — сообщение `InvoiceIssued`. Получателей в других системах показывает `specscript routes`

<a id="process-invoicepaid"></a>

## Счёт оплачен · `InvoicePaid`

**Записывает.** Команда и событие — одна транзакция: событие есть, только если изменения сохранены.

- [Принять оплату · `Invoice.Pay`](model.md#pay)
  - роли: администратор регистратуры, управляющий филиалом
  - переходы: [выставлен → оплачен](model.md#invoice-states "step-process-invoicepaid|Invoice.Pay|fsm-Invoice-edge-0"), [выставлен → частично оплачен](model.md#invoice-states "step-process-invoicepaid|Invoice.Pay|fsm-Invoice-edge-1"), [частично оплачен → оплачен](model.md#invoice-states "step-process-invoicepaid|Invoice.Pay|fsm-Invoice-edge-5")
  - пишет в таблицы: [`invoice`, `invoice_payments`](schema.md#t-invoice "step-process-invoicepaid|invoice,invoice_payments|er-map")
- [Оплатить страховкой · `Invoice.PayByInsurance`](model.md#paybyinsurance)
  - роли: администратор регистратуры, управляющий филиалом
  - переходы: [выставлен → оплачен](model.md#invoice-states "step-process-invoicepaid|Invoice.PayByInsurance|fsm-Invoice-edge-2"), [выставлен → частично оплачен](model.md#invoice-states "step-process-invoicepaid|Invoice.PayByInsurance|fsm-Invoice-edge-3"), [частично оплачен → оплачен](model.md#invoice-states "step-process-invoicepaid|Invoice.PayByInsurance|fsm-Invoice-edge-7")
  - пишет в таблицы: [`invoice`, `invoice_payments`](schema.md#t-invoice "step-process-invoicepaid|invoice,invoice_payments|er-map")

**Дальше.** Уже после сохранения, отдельно от команды; событие может прийти ещё раз.

- **Тема Kafka** `vetclinic.invoice` — сообщение `InvoicePaid`. Получателей в других системах показывает `specscript routes`

<a id="process-incoming"></a>

## Сообщения других систем

- **Тема Kafka** `lab.results` — сообщение `LabResultArrived`, группа `vetclinic`, отказы — в `lab.results.vetclinic-errors`
  - выполняет [Пришёл результат · `LabOrder.ReceiveLabResult`](model.md#receivelabresult)
    - переходы: [ждёт отправки → получаем результат](model.md#laborder-states "step-process-incoming|LabOrder.ReceiveLabResult|fsm-LabOrder-edge-4"), [неизвестно, дошла ли заявка → получаем результат](model.md#laborder-states "step-process-incoming|LabOrder.ReceiveLabResult|fsm-LabOrder-edge-9"), [принято лабораторией → получаем результат](model.md#laborder-states "step-process-incoming|LabOrder.ReceiveLabResult|fsm-LabOrder-edge-10")
    - пишет в таблицы: [`lab_order`](schema.md#t-lab_order "step-process-incoming|lab_order|er-map")
    - событий не записывает — путь здесь кончается

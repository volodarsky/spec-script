<!-- Сгенерировано из модели (tsp/) и сценариев (spec/) командой node src/render-model.ts. Не редактировать. -->

# Модель системы

Как читать: поля — `так`, параметры команды — *так*, значения — «так». Рядом с названием — имя в коде. Проверки команды — условия, которые должны выполняться; если нет — команда отклоняется с указанной ошибкой. Инварианты — то, что верно всегда. Примеры к каждой команде — сценарии.

**Журнал действий.** Каждая команда записывает в журнал: кто и в какой роли её выполнил, над каким объектом, с каким итогом, какие поля изменились (было → стало), какие события произошли и что создано. Запись делается вместе с изменениями — без записи команда не выполняется. Отказ по правилу тоже записывается. Записи журнала не меняются и не удаляются.

<a id="model-contexts"></a>

## Агрегаты по контекстам

- **Booking**
  - [Запись на приём](#appointment)
- **Stock**
  - [Препарат на складе](#drugstock)
  - [Партия препарата](#drugbatch)
  - [Выдача из партии](#drugissue)
  - [Препарат](#drug)
- **Visits**
  - [Приём](#visit)
  - [Прививка](#vaccination)
  - [Направление на анализ](#laborder)
- **Billing**
  - [Счёт](#invoice)
- **Registry**
  - [Филиал](#clinic)
  - [Календарь сети](#calendar)
  - [Сотрудник](#staff)
  - [Владелец](#owner)
  - [Питомец](#pet)
  - [Порода](#breed)
  - [Вид животного](#dictspecies)
  - [Услуга](#priceitem)
  - [Диагноз](#diagnosis)
  - [Вакцина](#vaccine)

<a id="model-relations"></a>

## Связи агрегатов

Стрелка ведёт от поля к связанному агрегату. Метка `1` означает обязательную ссылку, `0..1` — необязательную, `0..*` — список. Знак × показывает число разных ссылок между двумя агрегатами.

```mermaid
flowchart LR
  %% specscript:concepts
  a0["Breed"]
  a1["PriceItem"]
  a2["Diagnosis"]
  a3["Vaccine"]
  a4["Drug"]
  a5["Staff"]
  a6["Owner"]
  a7["Invoice"]
  a8["DrugBatch"]
  a9["DrugStock"]
  a10["DrugIssue"]
  a11["Visit"]
  a12["Vaccination"]
  a13["Pet"]
  a14["Appointment"]
  a15["Clinic"]
  a16["Calendar"]
  a17["LabOrder"]
  a18["DictSpecies"]
  a7 -->|"1"| a11
  a7 -->|"1"| a15
  a7 -->|"1"| a13
  a7 -->|"1"| a6
  a8 -->|"1"| a9
  a8 -->|"1"| a15
  a8 -->|"1"| a4
  a9 -->|"1"| a15
  a9 -->|"1"| a4
  a10 -->|"1"| a11
  a10 -->|"1"| a15
  a10 -->|"1"| a9
  a10 -->|"1"| a8
  a11 -->|"1"| a14
  a11 -->|"1"| a15
  a11 -->|"1"| a13
  a11 -->|"1"| a6
  a11 -->|"1"| a5
  a11 -->|"0..1"| a2
  a11 -->|"0..*"| a1
  a11 -->|"0..1"| a7
  a12 -->|"1"| a13
  a12 -->|"1"| a6
  a12 -->|"1"| a15
  a12 -->|"1"| a11
  a12 -->|"1"| a3
  a13 -->|"1"| a6
  a13 -->|"1"| a18
  a13 -->|"0..1"| a0
  a14 -->|"1"| a15
  a14 -->|"1"| a13
  a14 -->|"1"| a6
  a14 -->|"1"| a5
  a14 -->|"0..1"| a11
  a15 -->|"×4"| a5
  a15 -->|"1"| a16
  a17 -->|"1"| a11
  a17 -->|"1"| a15
  a17 -->|"1"| a13
  a17 -->|"1"| a6
  a17 -->|"×2"| a5
  a17 -->|"1"| a1
```

<details class="concept-list"><summary>Поля связей, статусы и хранение</summary>

- <a id="links-breed"></a>**[Порода](#breed)** · [Статусы](#breed-states) · [`dict_breed`](schema.md#t-dict_breed)
  - Нет исходящих ссылок
- <a id="links-priceitem"></a>**[Услуга](#priceitem)** · [Статусы](#priceitem-states) · [`dict_service`](schema.md#t-dict_service)
  - Нет исходящих ссылок
- <a id="links-diagnosis"></a>**[Диагноз](#diagnosis)** · [Статусы](#diagnosis-states) · [`dict_diagnosis`](schema.md#t-dict_diagnosis)
  - Нет исходящих ссылок
- <a id="links-vaccine"></a>**[Вакцина](#vaccine)** · [Статусы](#vaccine-states) · [`dict_vaccine`](schema.md#t-dict_vaccine)
  - Нет исходящих ссылок
- <a id="links-drug"></a>**[Препарат](#drug)** · [Статусы](#drug-states) · [`dict_drug`](schema.md#t-dict_drug)
  - Нет исходящих ссылок
- <a id="links-staff"></a>**[Сотрудник](#staff)** · [Статусы](#staff-states) · [`staff`](schema.md#t-staff)
  - Нет исходящих ссылок
- <a id="links-owner"></a>**[Владелец](#owner)** · [Статусы](#owner-states) · [`owner`](schema.md#t-owner)
  - Нет исходящих ссылок
- <a id="links-invoice"></a>**[Счёт](#invoice)** · [Статусы](#invoice-states) · [`invoice`](schema.md#t-invoice) · [`invoice_lines`](schema.md#t-invoice_lines) (строки) · [`invoice_payments`](schema.md#t-invoice_payments) (платежи)
  - [Приём](#visit) — приём · visitId (1)
  - [Филиал](#clinic) — филиал · clinicId (1)
  - [Питомец](#pet) — питомец · petId (1)
  - [Владелец](#owner) — владелец · ownerId (1)
- <a id="links-drugbatch"></a>**[Партия препарата](#drugbatch)** · [Статусы](#drugbatch-states) · [`drug_batch`](schema.md#t-drug_batch)
  - [Препарат на складе](#drugstock) — препарат на складе · stockId (1)
  - [Филиал](#clinic) — филиал · clinicId (1)
  - [Препарат](#drug) — препарат · drugCode (1)
- <a id="links-drugstock"></a>**[Препарат на складе](#drugstock)** · [Статусы](#drugstock-states) · [`drug_stock`](schema.md#t-drug_stock)
  - [Филиал](#clinic) — филиал · clinicId (1)
  - [Препарат](#drug) — препарат · drugCode (1)
- <a id="links-drugissue"></a>**[Выдача из партии](#drugissue)** · [Статусы](#drugissue-states) · [`drug_issue`](schema.md#t-drug_issue)
  - [Приём](#visit) — приём · visitId (1)
  - [Филиал](#clinic) — филиал · clinicId (1)
  - [Препарат на складе](#drugstock) — препарат на складе · stockId (1)
  - [Партия препарата](#drugbatch) — партия · batchId (1)
- <a id="links-visit"></a>**[Приём](#visit)** · [Статусы](#visit-states) · [`visit`](schema.md#t-visit) · [`visit_prescriptions`](schema.md#t-visit_prescriptions) (назначения) · [`visit_service_codes`](schema.md#t-visit_service_codes) (услуги) · [`visit_drugs`](schema.md#t-visit_drugs) (препараты) · [`visit_vaccine_codes`](schema.md#t-visit_vaccine_codes) (прививки) · [`visit_files`](schema.md#t-visit_files) (файлы)
  - [Запись на приём](#appointment) — запись · appointmentId (1)
  - [Филиал](#clinic) — филиал · clinicId (1)
  - [Питомец](#pet) — питомец · petId (1)
  - [Владелец](#owner) — владелец · ownerId (1)
  - [Сотрудник](#staff) — врач · vetId (1)
  - [Диагноз](#diagnosis) — диагноз · diagnosisCode (0..1)
  - [Услуга](#priceitem) — услуги · serviceCodes (0..\*)
  - [Счёт](#invoice) — счёт · invoiceId (0..1)
- <a id="links-vaccination"></a>**[Прививка](#vaccination)** · [Статусы](#vaccination-states) · [`vaccination`](schema.md#t-vaccination)
  - [Питомец](#pet) — питомец · petId (1)
  - [Владелец](#owner) — владелец · ownerId (1)
  - [Филиал](#clinic) — филиал · clinicId (1)
  - [Приём](#visit) — приём · visitId (1)
  - [Вакцина](#vaccine) — вакцина · vaccineCode (1)
- <a id="links-pet"></a>**[Питомец](#pet)** · [Статусы](#pet-states) · [`pet`](schema.md#t-pet)
  - [Владелец](#owner) — владелец · ownerId (1)
  - [Вид животного](#dictspecies) — вид · species (1)
  - [Порода](#breed) — порода · breedCode (0..1)
- <a id="links-appointment"></a>**[Запись на приём](#appointment)** · [Статусы](#appointment-states) · [`appointment`](schema.md#t-appointment)
  - [Филиал](#clinic) — филиал · clinicId (1)
  - [Питомец](#pet) — питомец · petId (1)
  - [Владелец](#owner) — владелец · ownerId (1)
  - [Сотрудник](#staff) — врач · vetId (1)
  - [Приём](#visit) — приём · visitId (0..1)
- <a id="links-clinic"></a>**[Филиал](#clinic)** · [Статусы](#clinic-states) · [`clinic`](schema.md#t-clinic) · [`clinic_work_holidays`](schema.md#t-clinic_work_holidays) (работает в праздники) · [`clinic_staff`](schema.md#t-clinic_staff) (члены) · [`clinic_staff_role`](schema.md#t-clinic_staff_role) (роли членов)
  - [Сотрудник](#staff) — врачи · vetIds (0..\*), медсёстры · nurseIds (0..\*), администраторы регистратуры · receptionistIds (0..\*), управляющие · managerIds (0..\*)
  - [Календарь сети](#calendar) — календарь · calendarId (1)
- <a id="links-calendar"></a>**[Календарь сети](#calendar)** · [Статусы](#calendar-states) · [`calendar`](schema.md#t-calendar) · [`calendar_years`](schema.md#t-calendar_years) (заполненные годы) · [`calendar_holidays`](schema.md#t-calendar_holidays) (праздники) · [`calendar_short_days`](schema.md#t-calendar_short_days) (короткие дни) · [`calendar_moved_workdays`](schema.md#t-calendar_moved_workdays) (рабочие по переносу)
  - Нет исходящих ссылок
- <a id="links-laborder"></a>**[Направление на анализ](#laborder)** · [Статусы](#laborder-states) · [`lab_order`](schema.md#t-lab_order)
  - [Приём](#visit) — приём · visitId (1)
  - [Филиал](#clinic) — филиал · clinicId (1)
  - [Питомец](#pet) — питомец · petId (1)
  - [Владелец](#owner) — владелец · ownerId (1)
  - [Сотрудник](#staff) — врач приёма · vetId (1), просмотрел · reviewedBy (0..1)
  - [Услуга](#priceitem) — анализ · serviceCode (1)
- <a id="links-dictspecies"></a>**[Вид животного](#dictspecies)** · [Статусы](#dictspecies-states) · [`dict_species`](schema.md#t-dict_species)
  - Нет исходящих ссылок

</details>

<a id="содержание"></a>

## Содержание

- [1. Порода](#breed) — Порода: значения добавляет администратор сети. Код — латиницей: labrador, maine_coon.
   - [1.1. Статусы](#breed-states)
   - [1.2. Что можно в каждом статусе](#breed-matrix)
   - [1.3. Команды](#breed-commands): [Добавить значение](#createbreed) · [Исправить значение](#updatebreed) · [Действует / не действует](#setbreedactive)
   - [1.4. Представления](#breed-views): [BreedList](#breedlist)
   - [1.5. Поля](#breed-fields)
- [2. Услуга](#priceitem) — Позиция прейскуранта — услуга клиники: осмотр, прививка, анализ. Цена — в копейках.
   - [2.1. Статусы](#priceitem-states)
   - [2.2. Что можно в каждом статусе](#priceitem-matrix)
   - [2.3. Команды](#priceitem-commands): [Добавить значение](#createpriceitem) · [Исправить значение](#updatepriceitem) · [Действует / не действует](#setpriceitemactive)
   - [2.4. Представления](#priceitem-views): [PriceItemList](#priceitemlist)
   - [2.5. Поля](#priceitem-fields)
- [3. Диагноз](#diagnosis) — Диагноз — значения добавляет администратор сети. Код — латиницей: otitis, dermatitis.
   - [3.1. Статусы](#diagnosis-states)
   - [3.2. Что можно в каждом статусе](#diagnosis-matrix)
   - [3.3. Команды](#diagnosis-commands): [Добавить значение](#creatediagnosis) · [Исправить значение](#updatediagnosis) · [Действует / не действует](#setdiagnosisactive)
   - [3.4. Представления](#diagnosis-views): [DiagnosisList](#diagnosislist)
   - [3.5. Поля](#diagnosis-fields)
- [4. Вакцина](#vaccine) — Вакцина — значения добавляет администратор сети. Код — латиницей: rabies, dhpp.
   - [4.1. Статусы](#vaccine-states)
   - [4.2. Что можно в каждом статусе](#vaccine-matrix)
   - [4.3. Команды](#vaccine-commands): [Добавить значение](#createvaccine) · [Исправить значение](#updatevaccine) · [Действует / не действует](#setvaccineactive)
   - [4.4. Представления](#vaccine-views): [VaccineList](#vaccinelist)
   - [4.5. Поля](#vaccine-fields)
- [5. Препарат](#drug) — Препарат, который дают на приёме. Цена — за единицу: мл, шт. Код — латиницей: meloxicam, ketamine.
   - [5.1. Статусы](#drug-states)
   - [5.2. Что можно в каждом статусе](#drug-matrix)
   - [5.3. Команды](#drug-commands): [Добавить значение](#createdrug) · [Исправить значение](#updatedrug) · [Действует / не действует](#setdrugactive)
   - [5.4. Представления](#drug-views): [DrugList](#druglist)
   - [5.5. Поля](#drug-fields)
- [6. Сотрудник](#staff) — Сотрудник сети. В системе — табельный номер; он же участник, который выполняет команды персонала (actor.id).
   - [6.1. Статусы](#staff-states)
   - [6.2. Что можно в каждом статусе](#staff-matrix)
   - [6.3. Команды](#staff-commands): [Принять на работу](#hire) · [Сменить должность](#changeposition) · [Уволить](#dismiss)
   - [6.4. Представления](#staff-views): [Сотрудники по должности](#staffbyposition)
   - [6.5. Инварианты](#staff-invariants)
   - [6.6. Поля](#staff-fields)
- [7. Владелец](#owner) — Владелец питомцев: контакты для записи и напоминаний. Владелец видит и меняет только свою запись.
   - [7.1. Статусы](#owner-states)
   - [7.2. Что можно в каждом статусе](#owner-matrix)
   - [7.3. Правила](#owner-rules)
   - [7.4. Команды](#owner-commands): [Зарегистрировать владельца](#register) · [Изменить контакты](#updatecontacts) · [Завести питомца](#addpet) · [Заблокировать](#block) · [Разблокировать](#unblock) · [Удалить владельца](#deleteowner)
   - [7.5. Представления](#owner-views): [Владелец по телефону](#ownerbyphone) · [Поиск владельца](#findowners)
   - [7.6. Инварианты](#owner-invariants)
   - [7.7. Поля](#owner-fields)
- [8. Счёт](#invoice) — Счёт владельцу за приём — по услугам прейскуранта и препаратам, отмеченным на приёме, без скидок. Оплачивают частями: наличными, картой, страховкой (один раз на счёт). Наличными и картой можно внести до 100 ₽ сверх остатка — в счёт идёт только остаток; страховка — не больше остатка. Номер — «СЧ-год-номер», наружу — UUID.
   - [8.1. Статусы](#invoice-states)
   - [8.2. Что можно в каждом статусе](#invoice-matrix)
   - [8.3. Правила](#invoice-rules)
   - [8.4. Команды](#invoice-commands): [Принять оплату](#pay) · [Оплатить страховкой](#paybyinsurance) · [Отменить счёт](#cancelinvoice) · [Вернуть оплату](#refund)
   - [8.5. Представления](#invoice-views): [Мои счета](#invoicesofowner) · [К оплате](#unpaidinvoices) · [Выручка филиала по месяцам](#clinicrevenue)
   - [8.6. Инварианты](#invoice-invariants)
   - [8.7. Поля](#invoice-fields)
   - [8.8. Вычисляемые поля](#invoice-derived)
- [9. Партия препарата](#drugbatch) — Партия препарата: номер, срок годности и остаток. В последний день срока ещё годна, на следующий — нет.
   - [9.1. Статусы](#drugbatch-states)
   - [9.2. Что можно в каждом статусе](#drugbatch-matrix)
   - [9.3. Правила](#drugbatch-rules)
   - [9.4. Команды](#drugbatch-commands): [Взять из партии](#dispensedrug) · [Вернуть в партию](#takebackdrug) · [Отметить просрочку партии](#expirebatch) · [Списать партию](#writeoffbatch)
   - [9.5. Представления](#drugbatch-views): [Скоро истекает срок](#drugsexpiringsoon) · [Списать](#expiredbatches) · [Прошёл срок годности](#drugbatchestoexpire)
   - [9.6. Инварианты](#drugbatch-invariants)
   - [9.7. Поля](#drugbatch-fields)
- [10. Препарат на складе](#drugstock) — Препарат на складе филиала. Появляется с первой партией; остаток — в партиях. Выдачи одного препарата в филиале идут по очереди через эту запись, поэтому последнюю ампулу получает только один.
   - [10.1. Статусы](#drugstock-states)
   - [10.2. Что можно в каждом статусе](#drugstock-matrix)
   - [10.3. Правила](#drugstock-rules)
   - [10.4. Команды](#drugstock-commands): [Выдать со склада](#takedrug)
   - [10.5. Представления](#drugstock-views): [Остатки филиала](#drugsleft)
   - [10.6. Поля](#drugstock-fields)
- [11. Выдача из партии](#drugissue) — Сколько взято из одной партии на одном приёме: по этим записям препарат возвращают в те же партии.
   - [11.1. Статусы](#drugissue-states)
   - [11.2. Что можно в каждом статусе](#drugissue-matrix)
   - [11.3. Правила](#drugissue-rules)
   - [11.4. Команды](#drugissue-commands): [Вернуть выдачу](#returndrug)
   - [11.5. Инварианты](#drugissue-invariants)
   - [11.6. Поля](#drugissue-fields)
- [12. Приём](#visit) — Приём пришедшего питомца: осмотр, диагноз, назначения, оказанные услуги и прививки. Начинает его врач филиала из записи; завершает — тоже врач филиала, после осмотра: запись на приём тогда завершается.
   - [12.1. Статусы](#visit-states)
   - [12.2. Что можно в каждом статусе](#visit-matrix)
   - [12.3. Правила](#visit-rules)
   - [12.4. Команды](#visit-commands): [Записать осмотр](#recordexam) · [Назначить лечение](#prescribe) · [Добавить услугу](#addservice) · [Убрать услугу](#removeservice) · [Дать препарат](#givedrug) · [Убрать препарат](#removedrug) · [Направить на анализ](#orderlabtest) · [Убрать анализ](#droplabtest) · [Сделать прививку](#vaccinate) · [Приложить файл](#attachfile) · [Убрать файл](#removefile) · [Приложить согласие](#attachconsent) · [Завершить приём](#complete)
   - [12.5. Представления](#visit-views): [Приёмы питомца](#visitsofpet) · [Приём с файлом](#visitwithfile)
   - [12.6. Инварианты](#visit-invariants)
   - [12.7. Поля](#visit-fields)
- [13. Прививка](#vaccination) — Прививка питомца, сделанная на приёме. Срок следующей — дата прививки плюс интервал по виду животного (календарные дни). Владельцу напоминают за 7 дней до срока и в день срока.
   - [13.1. Статусы](#vaccination-states)
   - [13.2. Что можно в каждом статусе](#vaccination-matrix)
   - [13.3. Правила](#vaccination-rules)
   - [13.4. Команды](#vaccination-commands): [Напомнить за неделю](#remindsoon) · [Напомнить в срок](#reminddue) · [Отметить просрочку](#markoverdue) · [Заменить новой](#renew)
   - [13.5. Представления](#vaccination-views): [Прививки питомца](#vaccinationsofpet) · [Скоро срок прививки](#duesoonvaccinations) · [Срок прививки](#duevaccinations) · [Просроченные прививки](#overduevaccinations)
   - [13.6. Инварианты](#vaccination-invariants)
   - [13.7. Поля](#vaccination-fields)
- [14. Питомец](#pet) — Питомец владельца: вид, порода, чип, аллергии. Владелец видит только своих питомцев.
   - [14.1. Статусы](#pet-states)
   - [14.2. Что можно в каждом статусе](#pet-matrix)
   - [14.3. Правила](#pet-rules)
   - [14.4. Команды](#pet-commands): [Изменить сведения](#updatepet) · [Записать чип](#setchip) · [Добавить аллергию](#addallergy) · [Убрать аллергию](#removeallergy) · [Изменить дополнительные сведения](#updateextra) · [Записать прививку](#recordvaccination) · [Отметить смерть](#markdeceased) · [Удалить питомца](#deletepet)
   - [14.5. Представления](#pet-views): [Питомцы владельца](#petsofowner) · [Питомец по чипу](#petbychip)
   - [14.6. Инварианты](#pet-invariants)
   - [14.7. Поля](#pet-fields)
- [15. Запись на приём](#appointment) — Запись питомца на приём к врачу филиала. Номер — «ПР-год-номер». У врача на одно время — одна действующая запись. Владелец видит свои записи, персонал — записи своего филиала.
   - [15.1. Статусы](#appointment-states)
   - [15.2. Что можно в каждом статусе](#appointment-matrix)
   - [15.3. Правила](#appointment-rules)
   - [15.4. Команды](#appointment-commands): [Записаться](#request) · [Записать](#book) · [Принять без записи](#walkin) · [Подтвердить](#confirm) · [Отменить](#cancel) · [Отметить приход](#checkin) · [Перенести](#reschedule) · [Напомнить](#remind) · [Отметить неявку](#marknoshow) · [Отменить неподтверждённую](#expirerequest) · [Начать приём](#startvisit) · [Завершить: приём окончен](#completevisit) · [Отменить: питомец умер](#cancelfordeceased)
   - [15.5. Представления](#appointment-views): [Мои записи](#appointmentsofowner) · [Расписание филиала на день](#clinicday) · [Записи на закрытые дни](#appointmentsoncloseddays) · [Пора напомнить](#duereminders) · [Кандидаты в неявку](#noshowcandidates) · [Просроченные заявки](#expiredrequests)
   - [15.6. Инварианты](#appointment-invariants)
   - [15.7. Поля](#appointment-fields)
- [16. Филиал](#clinic) — Филиал сети: адрес, телефон и персонал по ролям. Код филиала задаёт администратор сети: msk_center.
   - [16.1. Статусы](#clinic-states)
   - [16.2. Что можно в каждом статусе](#clinic-matrix)
   - [16.3. Правила](#clinic-rules)
   - [16.4. Команды](#clinic-commands): [Открыть филиал](#openclinic) · [Изменить часы работы](#sethours) · [Работать в праздник](#workonholiday) · [Не работать в праздник](#closeonholiday) · [Сообщить о закрытом дне](#noticeclosedday) · [Изменить сведения](#updateinfo) · [Включить в персонал](#assignstaff) · [Исключить из персонала](#unassignstaff) · [Принять партию](#receivedrug) · [Временно закрыть](#suspend) · [Открыть снова](#resume)
   - [16.5. Представления](#clinic-views): [Работающие филиалы](#openclinics) · [Филиалы сотрудника](#clinicsofstaff)
   - [16.6. Инварианты](#clinic-invariants)
   - [16.7. Поля](#clinic-fields)
- [17. Календарь сети](#calendar) — Календарь — один на всю сеть, ведёт администратор сети. День, которого нет ни в одном списке, — обычный. Года в календаре нет — записывать на него нельзя: лучше отказать, чем молча принять запись на 1 января.
   - [17.1. Статусы](#calendar-states)
   - [17.2. Что можно в каждом статусе](#calendar-matrix)
   - [17.3. Правила](#calendar-rules)
   - [17.4. Команды](#calendar-commands): [Заполнить год](#planyear) · [Изменить день](#setday)
   - [17.5. Поля](#calendar-fields)
- [18. Направление на анализ](#laborder) — Направление на анализ, который делает внешняя лаборатория: заявка, её номер там и результат — PDF.
   - [18.1. Статусы](#laborder-states)
   - [18.2. Что можно в каждом статусе](#laborder-matrix)
   - [18.3. Правила](#laborder-rules)
   - [18.4. Команды](#laborder-commands): [Заявка принята](#acceptlaborder) · [Лаборатория отказала](#rejectlaborder) · [Исход неизвестен](#marklaborderunclear) · [Отправить снова](#resendlaborder) · [Отменить направление](#cancellaborder) · [Пришёл результат](#receivelabresult) · [Сохранить результат](#savelabresult) · [Отметить просмотр](#reviewlabresult)
   - [18.5. Представления](#laborder-views): [Анализы приёма](#labordersofvisit) · [Направление с результатом](#laborderwithresult) · [Ждут отправки](#laborderstosend) · [Ждут файла результата](#labresultstofetch)
   - [18.6. Инварианты](#laborder-invariants)
   - [18.7. Поля](#laborder-fields)
- [19. Вид животного](#dictspecies) — Свойства вида животного.
   - [19.1. Статусы](#dictspecies-states)
   - [19.2. Что можно в каждом статусе](#dictspecies-matrix)
   - [19.3. Команды](#dictspecies-commands): [Исправить значение](#updatedictspecies) · [Действует / не действует](#setdictspeciesactive)
   - [19.4. Представления](#dictspecies-views): [DictSpeciesList](#dictspecieslist)
   - [19.5. Поля](#dictspecies-fields)
- [20. События](#события): [Сотрудник уволен](#staffdismissed) · [Сотрудник принят](#staffhired) · [На закрытый день есть записи](#clinicdayclosed) · [Владелец зарегистрирован](#ownerregistered) · [Владелец удалён](#ownerdeleted) · [Питомец удалён](#petdeleted) · [Питомец заведён](#petregistered) · [Питомец умер](#petdied) · [Запись подтверждена](#appointmentconfirmed) · [Запись отменена](#appointmentcancelled) · [Питомец пришёл](#appointmentcheckedin) · [Напоминание о приёме](#appointmentreminder) · [Питомец не пришёл](#appointmentmissed) · [Заявка на приём](#appointmentrequested) · [Приём начат](#visitstarted) · [Приём завершён](#visitcompleted) · [Неизвестно, дошла ли заявка](#laborderunclear) · [Результат анализа готов](#labresultready) · [Врач посмотрел результат](#labresultreviewed) · [Направили на анализ](#labtestordered) · [Лаборатория отказала](#laborderrejected) · [Партия просрочена](#drugbatchexpired) · [Скоро срок прививки](#vaccinationduesoon) · [Срок прививки](#vaccinationdue) · [Прививка просрочена](#vaccinationoverdue) · [Прививка заменена новой](#vaccinationreplaced) · [Прививка сделана](#vaccinationgiven) · [Платёж принят](#paymentreceived) · [Оплата страховкой](#insurancepaymentreceived) · [Счёт отменён](#invoicecancelled) · [Оплата возвращена](#invoicerefunded) · [Счёт выставлен](#invoiceissued) · [Счёт оплачен](#invoicepaid)
- [21. Уведомления](#уведомления)
- [22. Ошибки](#ошибки)
- [23. Перечисления](#перечисления): [BreedStatus](#breedstatus) · [Вид животного](#species) · [PriceItemStatus](#priceitemstatus) · [DiagnosisStatus](#diagnosisstatus) · [VaccineStatus](#vaccinestatus) · [DrugStatus](#drugstatus) · [Статус сотрудника](#staffstatus) · [Должность](#position) · [Статус владельца](#ownerstatus) · [Статус счёта](#invoicestatus) · [Способ оплаты](#paymentmethod) · [Статус партии](#drugbatchstatus) · [Статус препарата в филиале](#drugstockstatus) · [Статус выдачи](#drugissuestatus) · [Статус приёма](#visitstatus) · [Статус прививки](#vaccinationstatus) · [Статус питомца](#petstatus) · [Пол](#petsex) · [Статус записи](#appointmentstatus) · [Статус филиала](#clinicstatus) · [Статус календаря](#calendarstatus) · [Статус направления](#laborderstatus) · [DictSpeciesStatus](#dictspeciesstatus) · [Вид дня](#daykind)

<a id="breed"></a>

## 1. Порода · `Breed`

Порода: значения добавляет администратор сети. Код — латиницей: labrador, maine_coon.

**Хранение** — [`dict_breed`](schema.md#t-dict_breed)

Статус — `действует`: начальный «действует».

<a id="read-breed"></a>

**Кто видит по id:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом (правила чтения нет).

**Справочник** (таблица `dict_breed`): значения добавляет и ведёт участник; код значения — id, после создания не меняется.

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="breed-states"></a>

### 1.1. Статусы

**Создание:** [Добавить значение](#createbreed) → «действует». Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status Breed
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active: Добавить значение
  Active --> Active: Действует / не действует
  Active --> Inactive: Действует / не действует
  Inactive --> Active: Действует / не действует
  Inactive --> Inactive: Действует / не действует
```

Не меняют статус: [Исправить значение](#updatebreed).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Добавить значение](#createbreed) | — | действует | сценариев: 2 · [примеры](#transition-breed-create-breed-createbreed-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Действует / не действует](#setbreedactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Действует / не действует](#setbreedactive) (ветка 2) | не *active* | не действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setbreedactive) (ветка 1) | *active* | действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setbreedactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-breed-create-breed-createbreed-else"></a><a id="transition-breed-create-0"></a>Создание → [Добавить значение](#createbreed) → «действует»: [Администратор добавляет породу](scenarios.md#sc-dict-breed-create): администратор сети; [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day): администратор сети

</details>

<a id="breed-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует»; [Добавить значение](#createbreed) → «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Добавить значение](#createbreed), [Исправить значение](#updatebreed): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="breed-matrix"></a>

### 1.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatebreed) | [Действует / не действует](#setbreedactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="breed-commands"></a>

### 1.3. Команды

<a id="createbreed"></a>

#### Добавить значение · `CreateBreed`

Добавить значение справочника: код задаётся один раз и не меняется.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/breeds`](api.md#op-createbreed).
- **Параметры:** *code* (строка; без пробелов по краям), *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *species* ([Вид животного](#species)).
- **Создаёт:** «Порода» в статусе «действует»; id — *code*.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-breed-createbreed-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `вид животного` ← *species*.
- **Где это видно:**
   - переходы: [создание → действует](#breed-states "fsm-Breed-create-0")
   - колонки: [`dict_breed.title`](schema.md#t-dict_breed "erc-dict_breed-title"), [`dict_breed.sort_order`](schema.md#t-dict_breed "erc-dict_breed-sort_order"), [`dict_breed.description`](schema.md#t-dict_breed "erc-dict_breed-description"), [`dict_breed.valid_from`](schema.md#t-dict_breed "erc-dict_breed-valid_from"), [`dict_breed.valid_to`](schema.md#t-dict_breed "erc-dict_breed-valid_to"), [`dict_breed.species`](schema.md#t-dict_breed "erc-dict_breed-species"), [`dict_breed.is_active`](schema.md#t-dict_breed "erc-dict_breed-is_active")
- **Примеры:** [Администратор добавляет породу](scenarios.md#sc-dict-breed-create) · [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day)
- **Отказы:** [Код породы — латиницей](scenarios.md#sc-dict-breed-code) (DictionaryCodeInvalid) · [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed) (DictionaryPeriodInvalid)

<details class="check-examples op-tables" id="op-tables-breed-createbreed"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>dict_breed</code> — пишет</summary>

- пишет: [`code`](schema.md#t-dict_breed "erc-dict_breed-code"), [`is_active`](schema.md#t-dict_breed "erc-dict_breed-is_active"), [`title`](schema.md#t-dict_breed "erc-dict_breed-title"), [`sort_order`](schema.md#t-dict_breed "erc-dict_breed-sort_order"), [`description`](schema.md#t-dict_breed "erc-dict_breed-description"), [`valid_from`](schema.md#t-dict_breed "erc-dict_breed-valid_from"), [`valid_to`](schema.md#t-dict_breed "erc-dict_breed-valid_to"), [`species`](schema.md#t-dict_breed "erc-dict_breed-species")
- [вся таблица](schema.md#t-dict_breed)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-breed-createbreed-guard-code-dictionarycodeinvalid"></a><a id="evidence-breed-createbreed-guard-0"></a>**input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') → DictionaryCodeInvalid**
  - **Условие выполнено · 3**
    - [Администратор добавляет породу](scenarios.md#sc-dict-breed-create)
    - [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day)
    - [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed)
  - **Отказ на этом условии · 1**
    - [Код породы — латиницей](scenarios.md#sc-dict-breed-code)
- <a id="evidence-breed-createbreed-guard-dictionaryperiodinvalid"></a><a id="evidence-breed-createbreed-guard-1"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 2**
    - [Администратор добавляет породу](scenarios.md#sc-dict-breed-create)
    - [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day)
  - **Отказ на этом условии · 1**
    - [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed)

</details>

<details class="check-examples"><summary>Исходы условий · 7, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') | 3: [Администратор добавляет породу](scenarios.md#sc-dict-breed-create); [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day); … | 1: [Код породы — латиницей](scenarios.md#sc-dict-breed-code) |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | 2: [Администратор добавляет породу](scenarios.md#sc-dict-breed-create); [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day) | 1: [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed) |
| ↳ \!has(input.validFrom) | 1: [Администратор добавляет породу](scenarios.md#sc-dict-breed-create) | 2: [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day); [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed) |
| ↳ ↳ has(input.validFrom) | 2: [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day); [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed) | 1: [Администратор добавляет породу](scenarios.md#sc-dict-breed-create) |
| ↳ \!has(input.validTo) | — | 2: [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day); [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed) |
| ↳ ↳ has(input.validTo) | 2: [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day); [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed) | — |
| ↳ input.validFrom &lt;= input.validTo | 1: [Порода может действовать ровно один день](scenarios.md#sc-dict-breed-one-day) | 1: [Порода — «действует по» не раньше «действует с»](scenarios.md#sc-dict-breed-period-reversed) |

</details>

<a id="updatebreed"></a>

#### Исправить значение · `UpdateBreed`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/breeds/{id}/update`](api.md#op-updatebreed).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *species* ([Вид животного](#species)).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-breed-updatebreed-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `вид животного` ← *species*.
- **Где это видно:**
   - колонки: [`dict_breed.title`](schema.md#t-dict_breed "erc-dict_breed-title"), [`dict_breed.sort_order`](schema.md#t-dict_breed "erc-dict_breed-sort_order"), [`dict_breed.description`](schema.md#t-dict_breed "erc-dict_breed-description"), [`dict_breed.valid_from`](schema.md#t-dict_breed "erc-dict_breed-valid_from"), [`dict_breed.valid_to`](schema.md#t-dict_breed "erc-dict_breed-valid_to"), [`dict_breed.species`](schema.md#t-dict_breed "erc-dict_breed-species")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-breed-updatebreed"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Порода

<details><summary><code>dict_breed</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_breed "erc-dict_breed-is_active"), [`title`](schema.md#t-dict_breed "erc-dict_breed-title"), [`sort_order`](schema.md#t-dict_breed "erc-dict_breed-sort_order"), [`description`](schema.md#t-dict_breed "erc-dict_breed-description"), [`valid_from`](schema.md#t-dict_breed "erc-dict_breed-valid_from"), [`valid_to`](schema.md#t-dict_breed "erc-dict_breed-valid_to"), [`species`](schema.md#t-dict_breed "erc-dict_breed-species")
- [вся таблица](schema.md#t-dict_breed)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-breed-updatebreed-guard-dictionaryperiodinvalid"></a><a id="evidence-breed-updatebreed-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | — | — |
| ↳ \!has(input.validFrom) | — | — |
| ↳ ↳ has(input.validFrom) | — | — |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="setbreedactive"></a>

#### Действует / не действует · `SetBreedActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/breeds/{id}/set-breed-active`](api.md#op-setbreedactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#breed-states "fsm-Breed-edge-1"), [не действует → действует](#breed-states "fsm-Breed-edge-2")
   - колонки: [`dict_breed.is_active`](schema.md#t-dict_breed "erc-dict_breed-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-breed-setbreedactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Порода

<details><summary><code>dict_breed</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_breed "erc-dict_breed-is_active")
- [вся таблица](schema.md#t-dict_breed)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | — | — |
| \!input.active | — | не требуется |
| ↳ input.active | не требуется | — |

</details>

<a id="breed-views"></a>

### 1.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="breedlist"></a>

#### BreedList

Все значения справочника — по порядку, затем по коду.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети, система.
- **Показывает:** порода, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеров нет.**

<a id="breed-fields"></a>

### 1.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |
| вид животного | `species` | [Вид животного](#species) | Для какого вида животного порода. |

[↑ к содержанию](#содержание)

<a id="priceitem"></a>

## 2. Услуга · `PriceItem`

Позиция прейскуранта — услуга клиники: осмотр, прививка, анализ. Цена — в копейках.

**Хранение** — [`dict_service`](schema.md#t-dict_service)

Статус — `действует`: начальный «действует».

<a id="read-priceitem"></a>

**Кто видит по id:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом (правила чтения нет).

**Справочник** (таблица `dict_service`): значения добавляет и ведёт участник; код значения — id, после создания не меняется.

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="priceitem-states"></a>

### 2.1. Статусы

**Создание:** [Добавить значение](#createpriceitem) → «действует». Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status PriceItem
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active: Добавить значение
  Active --> Active: Действует / не действует
  Active --> Inactive: Действует / не действует
  Inactive --> Active: Действует / не действует
  Inactive --> Inactive: Действует / не действует
```

Не меняют статус: [Исправить значение](#updatepriceitem).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Добавить значение](#createpriceitem) | — | действует | сценариев: 2 · [примеры](#transition-priceitem-create-priceitem-createpriceitem-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Действует / не действует](#setpriceitemactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Действует / не действует](#setpriceitemactive) (ветка 2) | не *active* | не действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setpriceitemactive) (ветка 1) | *active* | действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setpriceitemactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-priceitem-create-priceitem-createpriceitem-else"></a><a id="transition-priceitem-create-0"></a>Создание → [Добавить значение](#createpriceitem) → «действует»: [Услуга прейскуранта — с ценой в копейках](scenarios.md#sc-dict-service-price): администратор сети; [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day): администратор сети

</details>

<a id="priceitem-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует»; [Добавить значение](#createpriceitem) → «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Добавить значение](#createpriceitem), [Исправить значение](#updatepriceitem): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="priceitem-matrix"></a>

### 2.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatepriceitem) | [Действует / не действует](#setpriceitemactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="priceitem-commands"></a>

### 2.3. Команды

<a id="createpriceitem"></a>

#### Добавить значение · `CreatePriceItem`

Добавить значение справочника: код задаётся один раз и не меняется.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/price-items`](api.md#op-createpriceitem).
- **Параметры:** *code* (строка; без пробелов по краям), *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *price* (целое, единица kopeck), *needsConsent* (да/нет, необязательное), *labTest* (да/нет, необязательное).
- **Создаёт:** «Услуга» в статусе «действует»; id — *code*.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-priceitem-createpriceitem-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `цена, коп.` ← *price*; `нужно согласие` ← *needsConsent*; `делает лаборатория` ← *labTest*.
- **Где это видно:**
   - переходы: [создание → действует](#priceitem-states "fsm-PriceItem-create-0")
   - колонки: [`dict_service.title`](schema.md#t-dict_service "erc-dict_service-title"), [`dict_service.sort_order`](schema.md#t-dict_service "erc-dict_service-sort_order"), [`dict_service.description`](schema.md#t-dict_service "erc-dict_service-description"), [`dict_service.valid_from`](schema.md#t-dict_service "erc-dict_service-valid_from"), [`dict_service.valid_to`](schema.md#t-dict_service "erc-dict_service-valid_to"), [`dict_service.price`](schema.md#t-dict_service "erc-dict_service-price"), [`dict_service.needs_consent`](schema.md#t-dict_service "erc-dict_service-needs_consent"), [`dict_service.lab_test`](schema.md#t-dict_service "erc-dict_service-lab_test"), [`dict_service.is_active`](schema.md#t-dict_service "erc-dict_service-is_active")
- **Примеры:** [Услуга прейскуранта — с ценой в копейках](scenarios.md#sc-dict-service-price) · [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day)
- **Отказы:** [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed) (DictionaryPeriodInvalid) · [Код услуги — строчные латинские буквы, цифры и подчёркивание](scenarios.md#sc-dict-service-price-code-invalid) (DictionaryCodeInvalid)

<details class="check-examples op-tables" id="op-tables-priceitem-createpriceitem"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>dict_service</code> — пишет</summary>

- пишет: [`code`](schema.md#t-dict_service "erc-dict_service-code"), [`is_active`](schema.md#t-dict_service "erc-dict_service-is_active"), [`title`](schema.md#t-dict_service "erc-dict_service-title"), [`sort_order`](schema.md#t-dict_service "erc-dict_service-sort_order"), [`description`](schema.md#t-dict_service "erc-dict_service-description"), [`valid_from`](schema.md#t-dict_service "erc-dict_service-valid_from"), [`valid_to`](schema.md#t-dict_service "erc-dict_service-valid_to"), [`price`](schema.md#t-dict_service "erc-dict_service-price"), [`needs_consent`](schema.md#t-dict_service "erc-dict_service-needs_consent"), [`lab_test`](schema.md#t-dict_service "erc-dict_service-lab_test")
- [вся таблица](schema.md#t-dict_service)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-priceitem-createpriceitem-guard-code-dictionarycodeinvalid"></a><a id="evidence-priceitem-createpriceitem-guard-0"></a>**input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') → DictionaryCodeInvalid**
  - **Условие выполнено · 3**
    - [Услуга прейскуранта — с ценой в копейках](scenarios.md#sc-dict-service-price)
    - [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day)
    - [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed)
  - **Отказ на этом условии · 1**
    - [Код услуги — строчные латинские буквы, цифры и подчёркивание](scenarios.md#sc-dict-service-price-code-invalid)
- <a id="evidence-priceitem-createpriceitem-guard-dictionaryperiodinvalid"></a><a id="evidence-priceitem-createpriceitem-guard-1"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 2**
    - [Услуга прейскуранта — с ценой в копейках](scenarios.md#sc-dict-service-price)
    - [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day)
  - **Отказ на этом условии · 1**
    - [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed)

</details>

<details class="check-examples"><summary>Исходы условий · 7, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') | 3: [Услуга прейскуранта — с ценой в копейках](scenarios.md#sc-dict-service-price); [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day); … | 1: [Код услуги — строчные латинские буквы, цифры и подчёркивание](scenarios.md#sc-dict-service-price-code-invalid) |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | 2: [Услуга прейскуранта — с ценой в копейках](scenarios.md#sc-dict-service-price); [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day) | 1: [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed) |
| ↳ \!has(input.validFrom) | 1: [Услуга прейскуранта — с ценой в копейках](scenarios.md#sc-dict-service-price) | 2: [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day); [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed) |
| ↳ ↳ has(input.validFrom) | 2: [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day); [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed) | 1: [Услуга прейскуранта — с ценой в копейках](scenarios.md#sc-dict-service-price) |
| ↳ \!has(input.validTo) | — | 2: [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day); [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed) |
| ↳ ↳ has(input.validTo) | 2: [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day); [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed) | — |
| ↳ input.validFrom &lt;= input.validTo | 1: [Услуга прейскуранта может действовать ровно один день](scenarios.md#sc-dict-service-price-one-day) | 1: [Услуга прейскуранта — «действует по» не раньше «действует с»](scenarios.md#sc-dict-service-price-period-reversed) |

</details>

<a id="updatepriceitem"></a>

#### Исправить значение · `UpdatePriceItem`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/price-items/{id}/update`](api.md#op-updatepriceitem).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *price* (целое, единица kopeck), *needsConsent* (да/нет, необязательное), *labTest* (да/нет, необязательное).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-priceitem-updatepriceitem-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `цена, коп.` ← *price*; `нужно согласие` ← *needsConsent*; `делает лаборатория` ← *labTest*.
- **Где это видно:**
   - колонки: [`dict_service.title`](schema.md#t-dict_service "erc-dict_service-title"), [`dict_service.sort_order`](schema.md#t-dict_service "erc-dict_service-sort_order"), [`dict_service.description`](schema.md#t-dict_service "erc-dict_service-description"), [`dict_service.valid_from`](schema.md#t-dict_service "erc-dict_service-valid_from"), [`dict_service.valid_to`](schema.md#t-dict_service "erc-dict_service-valid_to"), [`dict_service.price`](schema.md#t-dict_service "erc-dict_service-price"), [`dict_service.needs_consent`](schema.md#t-dict_service "erc-dict_service-needs_consent"), [`dict_service.lab_test`](schema.md#t-dict_service "erc-dict_service-lab_test")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-priceitem-updatepriceitem"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Услуга

<details><summary><code>dict_service</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_service "erc-dict_service-is_active"), [`title`](schema.md#t-dict_service "erc-dict_service-title"), [`sort_order`](schema.md#t-dict_service "erc-dict_service-sort_order"), [`description`](schema.md#t-dict_service "erc-dict_service-description"), [`valid_from`](schema.md#t-dict_service "erc-dict_service-valid_from"), [`valid_to`](schema.md#t-dict_service "erc-dict_service-valid_to"), [`price`](schema.md#t-dict_service "erc-dict_service-price"), [`needs_consent`](schema.md#t-dict_service "erc-dict_service-needs_consent"), [`lab_test`](schema.md#t-dict_service "erc-dict_service-lab_test")
- [вся таблица](schema.md#t-dict_service)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-priceitem-updatepriceitem-guard-dictionaryperiodinvalid"></a><a id="evidence-priceitem-updatepriceitem-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | — | — |
| ↳ \!has(input.validFrom) | — | — |
| ↳ ↳ has(input.validFrom) | — | — |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="setpriceitemactive"></a>

#### Действует / не действует · `SetPriceItemActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/price-items/{id}/set-price-item-active`](api.md#op-setpriceitemactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#priceitem-states "fsm-PriceItem-edge-1"), [не действует → действует](#priceitem-states "fsm-PriceItem-edge-2")
   - колонки: [`dict_service.is_active`](schema.md#t-dict_service "erc-dict_service-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-priceitem-setpriceitemactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Услуга

<details><summary><code>dict_service</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_service "erc-dict_service-is_active")
- [вся таблица](schema.md#t-dict_service)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | — | — |
| \!input.active | — | не требуется |
| ↳ input.active | не требуется | — |

</details>

<a id="priceitem-views"></a>

### 2.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="priceitemlist"></a>

#### PriceItemList

Все значения справочника — по порядку, затем по коду.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети, система.
- **Показывает:** услуга, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеров нет.**

<a id="priceitem-fields"></a>

### 2.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |
| цена, коп. | `price` | целое, единица kopeck |  |
| нужно согласие | `needsConsent` | да/нет, необязательное | Операция: без подписанного согласия владельца её в приёме не отметить. Не указано — согласие не нужно. |
| делает лаборатория | `labTest` | да/нет, необязательное | Анализ, который делает внешняя лаборатория: в приёме его отмечают направлением. Не указано — обычная услуга. |

[↑ к содержанию](#содержание)

<a id="diagnosis"></a>

## 3. Диагноз · `Diagnosis`

Диагноз — значения добавляет администратор сети. Код — латиницей: otitis, dermatitis.

**Хранение** — [`dict_diagnosis`](schema.md#t-dict_diagnosis)

Статус — `действует`: начальный «действует».

<a id="read-diagnosis"></a>

**Кто видит по id:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом (правила чтения нет).

**Справочник** (таблица `dict_diagnosis`): значения добавляет и ведёт участник; код значения — id, после создания не меняется.

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="diagnosis-states"></a>

### 3.1. Статусы

**Создание:** [Добавить значение](#creatediagnosis) → «действует». Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status Diagnosis
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active: Добавить значение
  Active --> Active: Действует / не действует
  Active --> Inactive: Действует / не действует
  Inactive --> Active: Действует / не действует
  Inactive --> Inactive: Действует / не действует
```

Не меняют статус: [Исправить значение](#updatediagnosis).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Добавить значение](#creatediagnosis) | — | действует | нет подтверждённого примера |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Действует / не действует](#setdiagnosisactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Действует / не действует](#setdiagnosisactive) (ветка 2) | не *active* | не действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setdiagnosisactive) (ветка 1) | *active* | действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setdiagnosisactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

</details>

<a id="diagnosis-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует»; [Добавить значение](#creatediagnosis) → «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Добавить значение](#creatediagnosis), [Исправить значение](#updatediagnosis): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="diagnosis-matrix"></a>

### 3.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatediagnosis) | [Действует / не действует](#setdiagnosisactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="diagnosis-commands"></a>

### 3.3. Команды

<a id="creatediagnosis"></a>

#### Добавить значение · `CreateDiagnosis`

Добавить значение справочника: код задаётся один раз и не меняется.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/diagnosises`](api.md#op-creatediagnosis).
- **Параметры:** *code* (строка; без пробелов по краям), *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное).
- **Создаёт:** «Диагноз» в статусе «действует»; id — *code*.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-diagnosis-creatediagnosis-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*.
- **Где это видно:**
   - переходы: [создание → действует](#diagnosis-states "fsm-Diagnosis-create-0")
   - колонки: [`dict_diagnosis.title`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-title"), [`dict_diagnosis.sort_order`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-sort_order"), [`dict_diagnosis.description`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-description"), [`dict_diagnosis.valid_from`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-valid_from"), [`dict_diagnosis.valid_to`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-valid_to"), [`dict_diagnosis.is_active`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-diagnosis-creatediagnosis"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>dict_diagnosis</code> — пишет</summary>

- пишет: [`code`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-code"), [`is_active`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-is_active"), [`title`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-title"), [`sort_order`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-sort_order"), [`description`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-description"), [`valid_from`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-valid_from"), [`valid_to`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-valid_to")
- [вся таблица](schema.md#t-dict_diagnosis)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-diagnosis-creatediagnosis-guard-code-dictionarycodeinvalid"></a><a id="evidence-diagnosis-creatediagnosis-guard-0"></a>**input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') → DictionaryCodeInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера
- <a id="evidence-diagnosis-creatediagnosis-guard-dictionaryperiodinvalid"></a><a id="evidence-diagnosis-creatediagnosis-guard-1"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 7, показаны не полностью · 7</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') | — | — |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | — | — |
| ↳ \!has(input.validFrom) | — | — |
| ↳ ↳ has(input.validFrom) | — | — |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="updatediagnosis"></a>

#### Исправить значение · `UpdateDiagnosis`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/diagnosises/{id}/update`](api.md#op-updatediagnosis).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-diagnosis-updatediagnosis-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*.
- **Где это видно:**
   - колонки: [`dict_diagnosis.title`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-title"), [`dict_diagnosis.sort_order`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-sort_order"), [`dict_diagnosis.description`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-description"), [`dict_diagnosis.valid_from`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-valid_from"), [`dict_diagnosis.valid_to`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-valid_to")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-diagnosis-updatediagnosis"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Диагноз

<details><summary><code>dict_diagnosis</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-is_active"), [`title`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-title"), [`sort_order`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-sort_order"), [`description`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-description"), [`valid_from`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-valid_from"), [`valid_to`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-valid_to")
- [вся таблица](schema.md#t-dict_diagnosis)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-diagnosis-updatediagnosis-guard-dictionaryperiodinvalid"></a><a id="evidence-diagnosis-updatediagnosis-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | — | — |
| ↳ \!has(input.validFrom) | — | — |
| ↳ ↳ has(input.validFrom) | — | — |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="setdiagnosisactive"></a>

#### Действует / не действует · `SetDiagnosisActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/diagnosises/{id}/set-diagnosis-active`](api.md#op-setdiagnosisactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#diagnosis-states "fsm-Diagnosis-edge-1"), [не действует → действует](#diagnosis-states "fsm-Diagnosis-edge-2")
   - колонки: [`dict_diagnosis.is_active`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-diagnosis-setdiagnosisactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Диагноз

<details><summary><code>dict_diagnosis</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-is_active")
- [вся таблица](schema.md#t-dict_diagnosis)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | — | — |
| \!input.active | — | не требуется |
| ↳ input.active | не требуется | — |

</details>

<a id="diagnosis-views"></a>

### 3.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="diagnosislist"></a>

#### DiagnosisList

Все значения справочника — по порядку, затем по коду.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети, система.
- **Показывает:** диагноз, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеров нет.**

<a id="diagnosis-fields"></a>

### 3.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |

[↑ к содержанию](#содержание)

<a id="vaccine"></a>

## 4. Вакцина · `Vaccine`

Вакцина — значения добавляет администратор сети. Код — латиницей: rabies, dhpp.

**Хранение** — [`dict_vaccine`](schema.md#t-dict_vaccine)

Статус — `действует`: начальный «действует».

<a id="read-vaccine"></a>

**Кто видит по id:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом (правила чтения нет).

**Справочник** (таблица `dict_vaccine`): значения добавляет и ведёт участник; код значения — id, после создания не меняется.

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="vaccine-states"></a>

### 4.1. Статусы

**Создание:** [Добавить значение](#createvaccine) → «действует». Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status Vaccine
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active: Добавить значение
  Active --> Active: Действует / не действует
  Active --> Inactive: Действует / не действует
  Inactive --> Active: Действует / не действует
  Inactive --> Inactive: Действует / не действует
```

Не меняют статус: [Исправить значение](#updatevaccine).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Добавить значение](#createvaccine) | — | действует | нет подтверждённого примера |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Действует / не действует](#setvaccineactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Действует / не действует](#setvaccineactive) (ветка 2) | не *active* | не действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setvaccineactive) (ветка 1) | *active* | действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setvaccineactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

</details>

<a id="vaccine-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует»; [Добавить значение](#createvaccine) → «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Добавить значение](#createvaccine), [Исправить значение](#updatevaccine): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="vaccine-matrix"></a>

### 4.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatevaccine) | [Действует / не действует](#setvaccineactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="vaccine-commands"></a>

### 4.3. Команды

<a id="createvaccine"></a>

#### Добавить значение · `CreateVaccine`

Добавить значение справочника: код задаётся один раз и не меняется.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/vaccines`](api.md#op-createvaccine).
- **Параметры:** *code* (строка; без пробелов по краям), *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное).
- **Создаёт:** «Вакцина» в статусе «действует»; id — *code*.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-vaccine-createvaccine-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*.
- **Где это видно:**
   - переходы: [создание → действует](#vaccine-states "fsm-Vaccine-create-0")
   - колонки: [`dict_vaccine.title`](schema.md#t-dict_vaccine "erc-dict_vaccine-title"), [`dict_vaccine.sort_order`](schema.md#t-dict_vaccine "erc-dict_vaccine-sort_order"), [`dict_vaccine.description`](schema.md#t-dict_vaccine "erc-dict_vaccine-description"), [`dict_vaccine.valid_from`](schema.md#t-dict_vaccine "erc-dict_vaccine-valid_from"), [`dict_vaccine.valid_to`](schema.md#t-dict_vaccine "erc-dict_vaccine-valid_to"), [`dict_vaccine.is_active`](schema.md#t-dict_vaccine "erc-dict_vaccine-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-vaccine-createvaccine"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>dict_vaccine</code> — пишет</summary>

- пишет: [`code`](schema.md#t-dict_vaccine "erc-dict_vaccine-code"), [`is_active`](schema.md#t-dict_vaccine "erc-dict_vaccine-is_active"), [`title`](schema.md#t-dict_vaccine "erc-dict_vaccine-title"), [`sort_order`](schema.md#t-dict_vaccine "erc-dict_vaccine-sort_order"), [`description`](schema.md#t-dict_vaccine "erc-dict_vaccine-description"), [`valid_from`](schema.md#t-dict_vaccine "erc-dict_vaccine-valid_from"), [`valid_to`](schema.md#t-dict_vaccine "erc-dict_vaccine-valid_to")
- [вся таблица](schema.md#t-dict_vaccine)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-vaccine-createvaccine-guard-code-dictionarycodeinvalid"></a><a id="evidence-vaccine-createvaccine-guard-0"></a>**input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') → DictionaryCodeInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера
- <a id="evidence-vaccine-createvaccine-guard-dictionaryperiodinvalid"></a><a id="evidence-vaccine-createvaccine-guard-1"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 7, показаны не полностью · 7</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') | — | — |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | — | — |
| ↳ \!has(input.validFrom) | — | — |
| ↳ ↳ has(input.validFrom) | — | — |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="updatevaccine"></a>

#### Исправить значение · `UpdateVaccine`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/vaccines/{id}/update`](api.md#op-updatevaccine).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-vaccine-updatevaccine-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*.
- **Где это видно:**
   - колонки: [`dict_vaccine.title`](schema.md#t-dict_vaccine "erc-dict_vaccine-title"), [`dict_vaccine.sort_order`](schema.md#t-dict_vaccine "erc-dict_vaccine-sort_order"), [`dict_vaccine.description`](schema.md#t-dict_vaccine "erc-dict_vaccine-description"), [`dict_vaccine.valid_from`](schema.md#t-dict_vaccine "erc-dict_vaccine-valid_from"), [`dict_vaccine.valid_to`](schema.md#t-dict_vaccine "erc-dict_vaccine-valid_to")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-vaccine-updatevaccine"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Вакцина

<details><summary><code>dict_vaccine</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_vaccine "erc-dict_vaccine-is_active"), [`title`](schema.md#t-dict_vaccine "erc-dict_vaccine-title"), [`sort_order`](schema.md#t-dict_vaccine "erc-dict_vaccine-sort_order"), [`description`](schema.md#t-dict_vaccine "erc-dict_vaccine-description"), [`valid_from`](schema.md#t-dict_vaccine "erc-dict_vaccine-valid_from"), [`valid_to`](schema.md#t-dict_vaccine "erc-dict_vaccine-valid_to")
- [вся таблица](schema.md#t-dict_vaccine)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-vaccine-updatevaccine-guard-dictionaryperiodinvalid"></a><a id="evidence-vaccine-updatevaccine-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 0** — нет примера
  - **Отказ на этом условии · 0** — нет примера

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | — | — |
| ↳ \!has(input.validFrom) | — | — |
| ↳ ↳ has(input.validFrom) | — | — |
| ↳ \!has(input.validTo) | — | — |
| ↳ ↳ has(input.validTo) | — | — |
| ↳ input.validFrom &lt;= input.validTo | — | — |

</details>

<a id="setvaccineactive"></a>

#### Действует / не действует · `SetVaccineActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/vaccines/{id}/set-vaccine-active`](api.md#op-setvaccineactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#vaccine-states "fsm-Vaccine-edge-1"), [не действует → действует](#vaccine-states "fsm-Vaccine-edge-2")
   - колонки: [`dict_vaccine.is_active`](schema.md#t-dict_vaccine "erc-dict_vaccine-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-vaccine-setvaccineactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Вакцина

<details><summary><code>dict_vaccine</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_vaccine "erc-dict_vaccine-is_active")
- [вся таблица](schema.md#t-dict_vaccine)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | — | — |
| \!input.active | — | не требуется |
| ↳ input.active | не требуется | — |

</details>

<a id="vaccine-views"></a>

### 4.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="vaccinelist"></a>

#### VaccineList

Все значения справочника — по порядку, затем по коду.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети, система.
- **Показывает:** вакцина, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеров нет.**

<a id="vaccine-fields"></a>

### 4.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |

[↑ к содержанию](#содержание)

<a id="drug"></a>

## 5. Препарат · `Drug`

Препарат, который дают на приёме. Цена — за единицу: мл, шт. Код — латиницей: meloxicam, ketamine.

**Хранение** — [`dict_drug`](schema.md#t-dict_drug)

Статус — `действует`: начальный «действует».

<a id="read-drug"></a>

**Кто видит по id:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом (правила чтения нет).

**Справочник** (таблица `dict_drug`): значения добавляет и ведёт участник; код значения — id, после создания не меняется.

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="drug-states"></a>

### 5.1. Статусы

**Создание:** [Добавить значение](#createdrug) → «действует». Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status Drug
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active: Добавить значение
  Active --> Active: Действует / не действует
  Active --> Inactive: Действует / не действует
  Inactive --> Active: Действует / не действует
  Inactive --> Inactive: Действует / не действует
```

Не меняют статус: [Исправить значение](#updatedrug).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Добавить значение](#createdrug) | — | действует | сценариев: 1 · [примеры](#transition-drug-create-drug-createdrug-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Действует / не действует](#setdrugactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Действует / не действует](#setdrugactive) (ветка 2) | не *active* | не действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setdrugactive) (ветка 1) | *active* | действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setdrugactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-drug-create-drug-createdrug-else"></a><a id="transition-drug-create-0"></a>Создание → [Добавить значение](#createdrug) → «действует»: [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create): администратор сети

</details>

<a id="drug-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует»; [Добавить значение](#createdrug) → «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Добавить значение](#createdrug), [Исправить значение](#updatedrug): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="drug-matrix"></a>

### 5.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatedrug) | [Действует / не действует](#setdrugactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="drug-commands"></a>

### 5.3. Команды

<a id="createdrug"></a>

#### Добавить значение · `CreateDrug`

Добавить значение справочника: код задаётся один раз и не меняется.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/drugs`](api.md#op-createdrug).
- **Параметры:** *code* (строка; без пробелов по краям), *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *unit* (строка), *price* (целое, единица kopeck).
- **Создаёт:** «Препарат» в статусе «действует»; id — *code*.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-drug-createdrug-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `единица` ← *unit*; `цена за единицу, коп.` ← *price*.
- **Где это видно:**
   - переходы: [создание → действует](#drug-states "fsm-Drug-create-0")
   - колонки: [`dict_drug.title`](schema.md#t-dict_drug "erc-dict_drug-title"), [`dict_drug.sort_order`](schema.md#t-dict_drug "erc-dict_drug-sort_order"), [`dict_drug.description`](schema.md#t-dict_drug "erc-dict_drug-description"), [`dict_drug.valid_from`](schema.md#t-dict_drug "erc-dict_drug-valid_from"), [`dict_drug.valid_to`](schema.md#t-dict_drug "erc-dict_drug-valid_to"), [`dict_drug.unit`](schema.md#t-dict_drug "erc-dict_drug-unit"), [`dict_drug.price`](schema.md#t-dict_drug "erc-dict_drug-price"), [`dict_drug.is_active`](schema.md#t-dict_drug "erc-dict_drug-is_active")
- **Примеры:** [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create)
- **Отказы:** [Код препарата — латиницей](scenarios.md#sc-stock-drug-code) (DictionaryCodeInvalid) · [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed) (DictionaryPeriodInvalid)

<details class="check-examples op-tables" id="op-tables-drug-createdrug"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>dict_drug</code> — пишет</summary>

- пишет: [`code`](schema.md#t-dict_drug "erc-dict_drug-code"), [`is_active`](schema.md#t-dict_drug "erc-dict_drug-is_active"), [`title`](schema.md#t-dict_drug "erc-dict_drug-title"), [`sort_order`](schema.md#t-dict_drug "erc-dict_drug-sort_order"), [`description`](schema.md#t-dict_drug "erc-dict_drug-description"), [`valid_from`](schema.md#t-dict_drug "erc-dict_drug-valid_from"), [`valid_to`](schema.md#t-dict_drug "erc-dict_drug-valid_to"), [`unit`](schema.md#t-dict_drug "erc-dict_drug-unit"), [`price`](schema.md#t-dict_drug "erc-dict_drug-price")
- [вся таблица](schema.md#t-dict_drug)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drug-createdrug-guard-code-dictionarycodeinvalid"></a><a id="evidence-drug-createdrug-guard-0"></a>**input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') → DictionaryCodeInvalid**
  - **Условие выполнено · 2**
    - [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create)
    - [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed)
  - **Отказ на этом условии · 1**
    - [Код препарата — латиницей](scenarios.md#sc-stock-drug-code)
- <a id="evidence-drug-createdrug-guard-dictionaryperiodinvalid"></a><a id="evidence-drug-createdrug-guard-1"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 1**
    - [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create)
  - **Отказ на этом условии · 1**
    - [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed)

</details>

<details class="check-examples"><summary>Исходы условий · 7, показаны не полностью · 4</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.code.matches('^\[a-z\]\[a-z0-9\_\]\*$') | 2: [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create); [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed) | 1: [Код препарата — латиницей](scenarios.md#sc-stock-drug-code) |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | 1: [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create) | 1: [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed) |
| ↳ \!has(input.validFrom) | — | 2: [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create); [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed) |
| ↳ ↳ has(input.validFrom) | 2: [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create); [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed) | — |
| ↳ \!has(input.validTo) | — | 2: [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create); [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed) |
| ↳ ↳ has(input.validTo) | 2: [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create); [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed) | — |
| ↳ input.validFrom &lt;= input.validTo | 1: [Администратор заводит препарат; действовать он может и один день](scenarios.md#sc-stock-drug-create) | 1: [Препарат — «действует по» не раньше «действует с»](scenarios.md#sc-stock-drug-period-reversed) |

</details>

<a id="updatedrug"></a>

#### Исправить значение · `UpdateDrug`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/drugs/{id}/update`](api.md#op-updatedrug).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *unit* (строка), *price* (целое, единица kopeck).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-drug-updatedrug-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `единица` ← *unit*; `цена за единицу, коп.` ← *price*.
- **Где это видно:**
   - колонки: [`dict_drug.title`](schema.md#t-dict_drug "erc-dict_drug-title"), [`dict_drug.sort_order`](schema.md#t-dict_drug "erc-dict_drug-sort_order"), [`dict_drug.description`](schema.md#t-dict_drug "erc-dict_drug-description"), [`dict_drug.valid_from`](schema.md#t-dict_drug "erc-dict_drug-valid_from"), [`dict_drug.valid_to`](schema.md#t-dict_drug "erc-dict_drug-valid_to"), [`dict_drug.unit`](schema.md#t-dict_drug "erc-dict_drug-unit"), [`dict_drug.price`](schema.md#t-dict_drug "erc-dict_drug-price")
- **Примеры:** [Администратор меняет цену препарата](scenarios.md#sc-stock-drug-update)
- **Отказы:** [При изменении препарата «действует по» тоже не раньше «действует с»](scenarios.md#sc-stock-drug-update-period-reversed) (DictionaryPeriodInvalid)

<details class="check-examples op-tables" id="op-tables-drug-updatedrug"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Препарат

<details><summary><code>dict_drug</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_drug "erc-dict_drug-is_active"), [`title`](schema.md#t-dict_drug "erc-dict_drug-title"), [`sort_order`](schema.md#t-dict_drug "erc-dict_drug-sort_order"), [`description`](schema.md#t-dict_drug "erc-dict_drug-description"), [`valid_from`](schema.md#t-dict_drug "erc-dict_drug-valid_from"), [`valid_to`](schema.md#t-dict_drug "erc-dict_drug-valid_to"), [`unit`](schema.md#t-dict_drug "erc-dict_drug-unit"), [`price`](schema.md#t-dict_drug "erc-dict_drug-price")
- [вся таблица](schema.md#t-dict_drug)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drug-updatedrug-guard-dictionaryperiodinvalid"></a><a id="evidence-drug-updatedrug-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 1**
    - [Администратор меняет цену препарата](scenarios.md#sc-stock-drug-update)
  - **Отказ на этом условии · 1**
    - [При изменении препарата «действует по» тоже не раньше «действует с»](scenarios.md#sc-stock-drug-update-period-reversed)

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 4</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | 1: [Администратор меняет цену препарата](scenarios.md#sc-stock-drug-update) | 1: [При изменении препарата «действует по» тоже не раньше «действует с»](scenarios.md#sc-stock-drug-update-period-reversed) |
| ↳ \!has(input.validFrom) | — | 2: [Администратор меняет цену препарата](scenarios.md#sc-stock-drug-update); [При изменении препарата «действует по» тоже не раньше «действует с»](scenarios.md#sc-stock-drug-update-period-reversed) |
| ↳ ↳ has(input.validFrom) | 2: [Администратор меняет цену препарата](scenarios.md#sc-stock-drug-update); [При изменении препарата «действует по» тоже не раньше «действует с»](scenarios.md#sc-stock-drug-update-period-reversed) | — |
| ↳ \!has(input.validTo) | — | 2: [Администратор меняет цену препарата](scenarios.md#sc-stock-drug-update); [При изменении препарата «действует по» тоже не раньше «действует с»](scenarios.md#sc-stock-drug-update-period-reversed) |
| ↳ ↳ has(input.validTo) | 2: [Администратор меняет цену препарата](scenarios.md#sc-stock-drug-update); [При изменении препарата «действует по» тоже не раньше «действует с»](scenarios.md#sc-stock-drug-update-period-reversed) | — |
| ↳ input.validFrom &lt;= input.validTo | 1: [Администратор меняет цену препарата](scenarios.md#sc-stock-drug-update) | 1: [При изменении препарата «действует по» тоже не раньше «действует с»](scenarios.md#sc-stock-drug-update-period-reversed) |

</details>

<a id="setdrugactive"></a>

#### Действует / не действует · `SetDrugActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/drugs/{id}/set-drug-active`](api.md#op-setdrugactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#drug-states "fsm-Drug-edge-1"), [не действует → действует](#drug-states "fsm-Drug-edge-2")
   - колонки: [`dict_drug.is_active`](schema.md#t-dict_drug "erc-dict_drug-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-drug-setdrugactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Препарат

<details><summary><code>dict_drug</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_drug "erc-dict_drug-is_active")
- [вся таблица](schema.md#t-dict_drug)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | — | — |
| \!input.active | — | не требуется |
| ↳ input.active | не требуется | — |

</details>

<a id="drug-views"></a>

### 5.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="druglist"></a>

#### DrugList

Все значения справочника — по порядку, затем по коду.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети, система.
- **Показывает:** препарат, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеров нет.**

<a id="drug-fields"></a>

### 5.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |
| единица | `unit` | строка |  |
| цена за единицу, коп. | `price` | целое, единица kopeck |  |

[↑ к содержанию](#содержание)

<a id="staff"></a>

## 6. Сотрудник · `Staff`

Сотрудник сети. В системе — табельный номер; он же участник, который выполняет команды персонала (actor.id).

**Хранение** — [`staff`](schema.md#t-staff)

Статус — `статус`: начальный «работает», конечные «уволен».

<a id="read-staff"></a>

**Кто видит по id:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом (правила чтения нет).

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| self.status == 'Dismissed') == has(self.dismissedOn) | 45: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="staff-states"></a>

### 6.1. Статусы

**Создание:** [Принять на работу](#hire) → «работает». Объявленный начальный статус (`@initial`) — «работает».

```mermaid
stateDiagram-v2
  %% specscript:status Staff
  state "работает" as Active
  state "уволен" as Dismissed
  [*] --> Active: Принять на работу
  Active --> Dismissed: Уволить
  Dismissed --> [*]
```

Не меняют статус: [Сменить должность](#changeposition).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Принять на работу](#hire) | — | работает | сценариев: 1 · [примеры](#transition-staff-create-staff-hire-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| работает | [Уволить](#dismiss) | — | уволен | сценариев: 1 · [примеры](#transition-staff-active-dismiss-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-staff-create-staff-hire-else"></a><a id="transition-staff-create-0"></a>Создание → [Принять на работу](#hire) → «работает»: [Принять врача на работу](scenarios.md#sc-staff-hire): администратор сети
- <a id="transition-staff-active-dismiss-else"></a><a id="transition-staff-0"></a>«работает» → [Уволить](#dismiss) → «уволен»: [Уволить — дата увольнения сегодня](scenarios.md#sc-staff-dismiss): администратор сети

</details>

<a id="staff-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «работает»; [Принять на работу](#hire) → «работает».
- От создания достижимы все статусы: «работает», «уволен».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Принять на работу](#hire): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="staff-matrix"></a>

### 6.2. Что можно в каждом статусе

| Статус | [Сменить должность](#changeposition) | [Уволить](#dismiss) |
| --- | --- | --- |
| работает | ✓ | → уволен |
| уволен | ✗ StaffIsDismissed (конечный) | ✗ StaffIsDismissed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="staff-commands"></a>

### 6.3. Команды

<a id="hire"></a>

#### Принять на работу · `Hire`

Принять на работу: табельный номер — из кадровой системы.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/staffs`](api.md#op-hire).
- **Параметры:**
   - *employeeId* (строка): по образцу `^[0-9]{4,8}$` — иначе [EmployeeIdInvalid](#employeeidinvalid)
   - *name* (строка; без пробелов по краям): не пусто — иначе [NameEmpty](#nameempty)
   - *position* ([Должность](#position))
- **Создаёт:** «Сотрудник» в статусе «работает»; id — *employeeId*.
- **Меняет:** `ФИО` ← *name*; `должность` ← *position*.
- **События:** [Сотрудник принят](#staffhired).
- **Где это видно:**
   - переходы: [создание → работает](#staff-states "fsm-Staff-create-0")
   - колонки: [`staff.name`](schema.md#t-staff "erc-staff-name"), [`staff.position`](schema.md#t-staff "erc-staff-position"), [`staff.status`](schema.md#t-staff "erc-staff-status")
- **Примеры:** [Принять врача на работу](scenarios.md#sc-staff-hire)
- **Отказы:** [Табельный номер — 4–8 цифр](scenarios.md#sc-staff-hire-id) (EmployeeIdInvalid) · [Табельный номер занят](scenarios.md#sc-staff-hire-twice) (AlreadyExists) · [Без имени сотрудника на работу не принимают](scenarios.md#sc-staff-hire-name-empty) (NameEmpty)

<details class="check-examples op-tables" id="op-tables-staff-hire"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>staff</code> — пишет</summary>

- пишет: [`employee_id`](schema.md#t-staff "erc-staff-employee_id"), [`status`](schema.md#t-staff "erc-staff-status"), [`name`](schema.md#t-staff "erc-staff-name"), [`position`](schema.md#t-staff "erc-staff-position")
- [вся таблица](schema.md#t-staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-staff-hire-guard-employeeid-employeeidinvalid"></a><a id="evidence-staff-hire-guard-0"></a>**employeeId · matches → EmployeeIdInvalid**
  - **Условие выполнено · 3**
    - [Принять врача на работу](scenarios.md#sc-staff-hire)
    - [Без имени сотрудника на работу не принимают](scenarios.md#sc-staff-hire-name-empty)
    - [Табельный номер занят](scenarios.md#sc-staff-hire-twice)
  - **Отказ на этом условии · 1**
    - [Табельный номер — 4–8 цифр](scenarios.md#sc-staff-hire-id)
- <a id="evidence-staff-hire-guard-name-nameempty"></a><a id="evidence-staff-hire-guard-1"></a>**name · nonEmpty → NameEmpty**
  - **Условие выполнено · 2**
    - [Принять врача на работу](scenarios.md#sc-staff-hire)
    - [Табельный номер занят](scenarios.md#sc-staff-hire-twice)
  - **Отказ на этом условии · 1**
    - [Без имени сотрудника на работу не принимают](scenarios.md#sc-staff-hire-name-empty)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.employeeId.matches("^\[0-9\]{4,8}$") | 3: [Принять врача на работу](scenarios.md#sc-staff-hire); [Без имени сотрудника на работу не принимают](scenarios.md#sc-staff-hire-name-empty); … | 1: [Табельный номер — 4–8 цифр](scenarios.md#sc-staff-hire-id) |
| size(input.name) &gt; 0 | 2: [Принять врача на работу](scenarios.md#sc-staff-hire); [Табельный номер занят](scenarios.md#sc-staff-hire-twice) | 1: [Без имени сотрудника на работу не принимают](scenarios.md#sc-staff-hire-name-empty) |

</details>

<a id="changeposition"></a>

#### Сменить должность · `ChangePosition`

Перевести на другую должность. В списках персонала филиала сотрудник остаётся прежним — его переназначает управляющий.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/staffs/{id}/change-position`](api.md#op-changeposition).
- **Параметры:** *position* ([Должность](#position)).
- **Когда:** «работает» — статус не меняется.
- **Отказ по статусу:** «уволен» — [StaffIsDismissed](#staffisdismissed) (конечные).
- **Меняет:** `должность` ← *position*.
- **Где это видно:**
   - колонки: [`staff.position`](schema.md#t-staff "erc-staff-position")
- **Примеры:** [Сменить должность](scenarios.md#sc-staff-position)
- **Отказы:** [Уволенному должность не меняют](scenarios.md#sc-staff-dismissed-position) (StaffIsDismissed)

<details class="check-examples op-tables" id="op-tables-staff-changeposition"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Сотрудник

<details><summary><code>staff</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-staff "erc-staff-status"), [`position`](schema.md#t-staff "erc-staff-position")
- [вся таблица](schema.md#t-staff)

</details>

</details>

<a id="dismiss"></a>

#### Уволить · `Dismiss`

Уволить: дата увольнения — сегодня.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/staffs/{id}/dismiss`](api.md#op-dismiss).
- **Когда:** «работает» → «уволен».
- **Отказ по статусу:** «уволен» — [StaffIsDismissed](#staffisdismissed) (конечные).
- **Меняет:** `дата увольнения` ← date(now).
- **События:** [Сотрудник уволен](#staffdismissed).
- **Где это видно:**
   - переходы: [работает → уволен](#staff-states "fsm-Staff-edge-0")
   - колонки: [`staff.dismissed_on`](schema.md#t-staff "erc-staff-dismissed_on"), [`staff.status`](schema.md#t-staff "erc-staff-status")
- **Примеры:** [Уволить — дата увольнения сегодня](scenarios.md#sc-staff-dismiss)
- **Отказы:** [Уволенного не уволить снова](scenarios.md#sc-staff-dismissed-again) (StaffIsDismissed)

<details class="check-examples op-tables" id="op-tables-staff-dismiss"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Сотрудник

<details><summary><code>staff</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-staff "erc-staff-status"), [`dismissed_on`](schema.md#t-staff "erc-staff-dismissed_on")
- [вся таблица](schema.md#t-staff)

</details>

</details>

<a id="staff-views"></a>

### 6.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="staffbyposition"></a>

#### Сотрудники по должности · `StaffByPosition`

Действующие сотрудники по должности — для назначения в филиал.

- **Кто:** администратор сети, управляющий филиалом.
- **Параметры:** *position* ([Должность](#position)).
- **Показывает:** сотрудник, где `статус` = «работает» **и** `должность` = *position*.
- **Порядок:** `ФИО`, `табельный номер`.
- **Примеры:** [Действующие врачи — по алфавиту](scenarios.md#sc-staff-by-position)

<a id="staff-invariants"></a>

### 6.5. Инварианты

| Всегда верно | В коде |
| --- | --- |
| (`статус` = «уволен») ⇔ (`дата увольнения` указан) | `staff-dismissed-date` |

<a id="staff-fields"></a>

### 6.6. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| табельный номер | `id` | строка | Табельный номер. |
| ФИО | `name` | строка |  |
| должность | `position` | [Должность](#position) |  |
| дата увольнения | `dismissedOn` | дата, необязательное |  |

[↑ к содержанию](#содержание)

<a id="owner"></a>

## 7. Владелец · `Owner`

Владелец питомцев: контакты для записи и напоминаний. Владелец видит и меняет только свою запись.

**Хранение** — [`owner`](schema.md#t-owner)

Статус — `статус`: начальный «активен».

<a id="read-owner"></a>

**Кто видит по id:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом; условие: [своя запись владельца](#rule-owner-ownrecord). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Владелец открывает свою запись](scenarios.md#sc-owner-read-self) · [Чужая запись владельца для него не существует](scenarios.md#sc-owner-read-other) (NotFound) · [Удалённого владельца нет в поиске, а на его телефон регистрируют заново — шаг 2](scenarios.md#sc-owner-deleted-after.2) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-owner-readguard"></a><a id="evidence-owner-readguard-0"></a>**ownRecord → NotFound**
  - **Условие выполнено · 1**
    - [Владелец открывает свою запись](scenarios.md#sc-owner-read-self)
  - **Отказ на этом условии · 1**
    - [Чужая запись владельца для него не существует](scenarios.md#sc-owner-read-other)

</details>

<details class="check-examples"><summary>Исходы условий · 4, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| ownRecord | 1: [Владелец открывает свою запись](scenarios.md#sc-owner-read-self) | 1: [Чужая запись владельца для него не существует](scenarios.md#sc-owner-read-other) |
| ↳ actor.role \!= 'Owner' | — | 2: [Чужая запись владельца для него не существует](scenarios.md#sc-owner-read-other); [Владелец открывает свою запись](scenarios.md#sc-owner-read-self) |
| ↳ self.id == actor.id | 1: [Владелец открывает свою запись](scenarios.md#sc-owner-read-self) | 1: [Чужая запись владельца для него не существует](scenarios.md#sc-owner-read-other) |
| self.status == 'Blocked') == has(self.blockReason) | 62: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

**Связанные (только чтение):** `pets` — питомец, у которых `владелец` = id.

<a id="owner-states"></a>

### 7.1. Статусы

**Создание:** [Зарегистрировать владельца](#register) → «активен». Объявленный начальный статус (`@initial`) — «активен».

```mermaid
stateDiagram-v2
  %% specscript:status Owner
  state "активен" as Active
  state "заблокирован" as Blocked
  [*] --> Active: Зарегистрировать владельца
  Active --> Blocked: Заблокировать
  Blocked --> Active: Разблокировать
```

Удаляют запись: [Удалить владельца](#deleteowner).

Не меняют статус: [Изменить контакты](#updatecontacts), [Завести питомца](#addpet).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Зарегистрировать владельца](#register) | — | активен | сценариев: 3 · [примеры](#transition-owner-create-owner-register-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| активен | [Заблокировать](#block) | — | заблокирован | сценариев: 1 · [примеры](#transition-owner-active-block-else) |
| заблокирован | [Разблокировать](#unblock) | — | активен | сценариев: 1 · [примеры](#transition-owner-blocked-unblock-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-owner-create-owner-register-else"></a><a id="transition-owner-create-0"></a>Создание → [Зарегистрировать владельца](#register) → «активен»: [Зарегистрировать владельца](scenarios.md#sc-owner-register): администратор регистратуры; [Email — по желанию](scenarios.md#sc-owner-register-no-email): система; [Удалённого владельца нет в поиске, а на его телефон регистрируют заново](scenarios.md#sc-owner-deleted-after): [шаг 5](scenarios.md#sc-owner-deleted-after.5) — администратор регистратуры
- <a id="transition-owner-active-block-else"></a><a id="transition-owner-0"></a>«активен» → [Заблокировать](#block) → «заблокирован»: [Управляющий блокирует владельца](scenarios.md#sc-owner-block): управляющий филиалом
- <a id="transition-owner-blocked-unblock-else"></a><a id="transition-owner-1"></a>«заблокирован» → [Разблокировать](#unblock) → «активен»: [Разблокировать — причина снимается](scenarios.md#sc-owner-unblock): управляющий филиалом

</details>

<a id="owner-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «активен»; [Зарегистрировать владельца](#register) → «активен».
- От создания достижимы все статусы: «активен», «заблокирован».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Зарегистрировать владельца](#register), [Изменить контакты](#updatecontacts), [Завести питомца](#addpet), [Заблокировать](#block), [Удалить владельца](#deleteowner): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="owner-matrix"></a>

### 7.2. Что можно в каждом статусе

| Статус | [Изменить контакты](#updatecontacts) | [Завести питомца](#addpet) | [Заблокировать](#block) | [Разблокировать](#unblock) | [Удалить владельца](#deleteowner) |
| --- | --- | --- | --- | --- | --- |
| активен | ✓ | ✓ | → заблокирован | ✗ OwnerNotBlocked | ✕ запись удаляется |
| заблокирован | ✓ | ✗ OwnerBlocked | ✗ OwnerBlocked | → активен | ✗ OwnerBlocked |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено. ✕ — записи после команды нет.

<a id="owner-rules"></a>

### 7.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-owner-ownrecord"></a>своя запись владельца | `ownRecord` | **роль того, кто выполняет** ≠ «владелец питомца» **или** `номер владельца` = **тот, кто выполняет** | [Изменить контакты](#updatecontacts), [Завести питомца](#addpet), [кто видит по id](#read-owner) |

<a id="owner-commands"></a>

### 7.4. Команды

<a id="register"></a>

#### Зарегистрировать владельца · `Register`

Зарегистрировать владельца: в регистратуре или при входе в приложение (система).

- **Кто:** администратор регистратуры, система.
- **Откуда вызывается:** HTTP: [`POST /api/v1/owners`](api.md#op-register).
- **Параметры:**
   - *name* (строка; без пробелов по краям): не пусто — иначе [NameEmpty](#nameempty)
   - *phone* (строка): по образцу `^\+7[0-9]{10}$` — иначе [PhoneInvalid](#phoneinvalid)
   - *email* (строка, необязательное; без пробелов по краям, латиница — строчными): по образцу `^[^@ ]+@[^@ .]+[.][^@ ]+$` — иначе [EmailInvalid](#emailinvalid)
- **Создаёт:** «Владелец» в статусе «активен»; id — новый.
- **Меняет:** `ФИО` ← *name*; `телефон` ← *phone*; `email` ← *email*.
- **События:** [Владелец зарегистрирован](#ownerregistered).
- **Где это видно:**
   - переходы: [создание → активен](#owner-states "fsm-Owner-create-0")
   - колонки: [`owner.name`](schema.md#t-owner "erc-owner-name"), [`owner.phone`](schema.md#t-owner "erc-owner-phone"), [`owner.email`](schema.md#t-owner "erc-owner-email"), [`owner.status`](schema.md#t-owner "erc-owner-status")
- **Примеры:** [Зарегистрировать владельца](scenarios.md#sc-owner-register) · [Email — по желанию](scenarios.md#sc-owner-register-no-email) · [Удалённого владельца нет в поиске, а на его телефон регистрируют заново — шаг 5](scenarios.md#sc-owner-deleted-after.5)
- **Отказы:** [Регистрация владельца без имени — отказ](scenarios.md#sc-owner-register-empty-name) (NameEmpty) · [Телефон уже у другого владельца](scenarios.md#sc-owner-register-phone-taken) (PhoneTaken) · [Email — с @ и доменом](scenarios.md#sc-owner-register-email) (EmailInvalid) · [Телефон владельца — в формате +7XXXXXXXXXX](scenarios.md#sc-owner-register-phone-invalid) (PhoneInvalid)

<details class="check-examples op-tables" id="op-tables-owner-register"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Не повторяется:** `phone` у «Владелец» — иначе `PhoneTaken`

<details><summary><code>owner</code> — пишет</summary>

- пишет: [`id`](schema.md#t-owner "erc-owner-id"), [`status`](schema.md#t-owner "erc-owner-status"), [`name`](schema.md#t-owner "erc-owner-name"), [`phone`](schema.md#t-owner "erc-owner-phone"), [`email`](schema.md#t-owner "erc-owner-email")
- [вся таблица](schema.md#t-owner)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-owner-register-guard-name-nameempty"></a><a id="evidence-owner-register-guard-0"></a>**name · nonEmpty → NameEmpty**
  - **Условие выполнено · 6**
    - [Удалённого владельца нет в поиске, а на его телефон регистрируют заново](scenarios.md#sc-owner-deleted-after) · [шаг 5](scenarios.md#sc-owner-deleted-after.5)
    - [Зарегистрировать владельца](scenarios.md#sc-owner-register)
    - [Email — с @ и доменом](scenarios.md#sc-owner-register-email)
    - [Email — по желанию](scenarios.md#sc-owner-register-no-email)
    - [Телефон владельца — в формате +7XXXXXXXXXX](scenarios.md#sc-owner-register-phone-invalid)
    - [Телефон уже у другого владельца](scenarios.md#sc-owner-register-phone-taken)
  - **Отказ на этом условии · 1**
    - [Регистрация владельца без имени — отказ](scenarios.md#sc-owner-register-empty-name)
- <a id="evidence-owner-register-guard-phone-phoneinvalid"></a><a id="evidence-owner-register-guard-1"></a>**phone · matches → PhoneInvalid**
  - **Условие выполнено · 5**
    - [Удалённого владельца нет в поиске, а на его телефон регистрируют заново](scenarios.md#sc-owner-deleted-after) · [шаг 5](scenarios.md#sc-owner-deleted-after.5)
    - [Зарегистрировать владельца](scenarios.md#sc-owner-register)
    - [Email — с @ и доменом](scenarios.md#sc-owner-register-email)
    - [Email — по желанию](scenarios.md#sc-owner-register-no-email)
    - [Телефон уже у другого владельца](scenarios.md#sc-owner-register-phone-taken)
  - **Отказ на этом условии · 1**
    - [Телефон владельца — в формате +7XXXXXXXXXX](scenarios.md#sc-owner-register-phone-invalid)
- <a id="evidence-owner-register-guard-email-emailinvalid"></a><a id="evidence-owner-register-guard-2"></a>**email · matches → EmailInvalid**
  - **Условие выполнено · 4**
    - [Удалённого владельца нет в поиске, а на его телефон регистрируют заново](scenarios.md#sc-owner-deleted-after) · [шаг 5](scenarios.md#sc-owner-deleted-after.5)
    - [Зарегистрировать владельца](scenarios.md#sc-owner-register)
    - [Email — по желанию](scenarios.md#sc-owner-register-no-email)
    - [Телефон уже у другого владельца](scenarios.md#sc-owner-register-phone-taken)
  - **Отказ на этом условии · 1**
    - [Email — с @ и доменом](scenarios.md#sc-owner-register-email)

</details>

<details class="check-examples"><summary>Исходы условий · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.name) &gt; 0 | 6: [Удалённого владельца нет в поиске, а на его телефон регистрируют заново, шаг 5](scenarios.md#sc-owner-deleted-after.5); [Зарегистрировать владельца](scenarios.md#sc-owner-register); … | 1: [Регистрация владельца без имени — отказ](scenarios.md#sc-owner-register-empty-name) |
| input.phone.matches("^\\\\+7\[0-9\]{10}$") | 5: [Удалённого владельца нет в поиске, а на его телефон регистрируют заново, шаг 5](scenarios.md#sc-owner-deleted-after.5); [Зарегистрировать владельца](scenarios.md#sc-owner-register); … | 1: [Телефон владельца — в формате +7XXXXXXXXXX](scenarios.md#sc-owner-register-phone-invalid) |
| \!has(input.email) \|\| input.email.matches("^\[^@ \]+@\[^@ .\]+\[.\]\[^@ \]+$") | 4: [Удалённого владельца нет в поиске, а на его телефон регистрируют заново, шаг 5](scenarios.md#sc-owner-deleted-after.5); [Зарегистрировать владельца](scenarios.md#sc-owner-register); … | 1: [Email — с @ и доменом](scenarios.md#sc-owner-register-email) |
| ↳ \!has(input.email) | 3: [Удалённого владельца нет в поиске, а на его телефон регистрируют заново, шаг 5](scenarios.md#sc-owner-deleted-after.5); [Email — по желанию](scenarios.md#sc-owner-register-no-email); … | 2: [Зарегистрировать владельца](scenarios.md#sc-owner-register); [Email — с @ и доменом](scenarios.md#sc-owner-register-email) |
| ↳ ↳ has(input.email) | 2: [Зарегистрировать владельца](scenarios.md#sc-owner-register); [Email — с @ и доменом](scenarios.md#sc-owner-register-email) | 3: [Удалённого владельца нет в поиске, а на его телефон регистрируют заново, шаг 5](scenarios.md#sc-owner-deleted-after.5); [Email — по желанию](scenarios.md#sc-owner-register-no-email); … |
| ↳ input.email.matches("^\[^@ \]+@\[^@ .\]+\[.\]\[^@ \]+$") | 1: [Зарегистрировать владельца](scenarios.md#sc-owner-register) | 1: [Email — с @ и доменом](scenarios.md#sc-owner-register-email) |

</details>

<a id="updatecontacts"></a>

#### Изменить контакты · `UpdateContacts`

Новый телефон — и новый вход: владельца узнают по номеру из учётной записи Keycloak. Номер там сотрудник клиники меняет вручную сразу после этой команды; до этого владелец войти не сможет.

- **Кто:** владелец питомца, администратор регистратуры.
- **Откуда вызывается:** HTTP: [`POST /api/v1/owners/{id}/update-contacts`](api.md#op-updatecontacts).
- **Параметры:**
   - *name* (строка; без пробелов по краям): не пусто — иначе [NameEmpty](#nameempty)
   - *phone* (строка): по образцу `^\+7[0-9]{10}$` — иначе [PhoneInvalid](#phoneinvalid)
   - *email* (строка, необязательное; без пробелов по краям, латиница — строчными): по образцу `^[^@ ]+@[^@ .]+[.][^@ ]+$` — иначе [EmailInvalid](#emailinvalid)
- **Когда:** «активен», «заблокирован» — статус не меняется.
- **Проверки:**
   1. [своя запись владельца](#rule-owner-ownrecord) — иначе [NotYourRecord](#notyourrecord) · [Сценарии](#evidence-owner-updatecontacts-guard-notyourrecord)
- **Меняет:** `ФИО` ← *name*; `телефон` ← *phone*; `email` ← *email*.
- **Где это видно:**
   - колонки: [`owner.name`](schema.md#t-owner "erc-owner-name"), [`owner.phone`](schema.md#t-owner "erc-owner-phone"), [`owner.email`](schema.md#t-owner "erc-owner-email")
- **Примеры:** [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked) · [Владелец меняет свои контакты](scenarios.md#sc-owner-contacts-self)
- **Отказы:** [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other) (NotYourRecord) · [Имя владельца не стирают](scenarios.md#sc-owner-contacts-name-empty) (NameEmpty) · [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid) (EmailInvalid) · [Новый телефон владельца — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-owner-contacts-phone-invalid) (PhoneInvalid)

<details class="check-examples op-tables" id="op-tables-owner-updatecontacts"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Владелец
- **Не повторяется:** `phone` у «Владелец» — иначе `PhoneTaken`

<details><summary><code>owner</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-owner "erc-owner-status"), [`name`](schema.md#t-owner "erc-owner-name"), [`phone`](schema.md#t-owner "erc-owner-phone"), [`email`](schema.md#t-owner "erc-owner-email")
- [вся таблица](schema.md#t-owner)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 4</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-owner-updatecontacts-guard-name-nameempty"></a><a id="evidence-owner-updatecontacts-guard-0"></a>**name · nonEmpty → NameEmpty**
  - **Условие выполнено · 5**
    - [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked)
    - [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid)
    - [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other)
    - [Новый телефон владельца — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-owner-contacts-phone-invalid)
    - [Владелец меняет свои контакты](scenarios.md#sc-owner-contacts-self)
  - **Отказ на этом условии · 1**
    - [Имя владельца не стирают](scenarios.md#sc-owner-contacts-name-empty)
- <a id="evidence-owner-updatecontacts-guard-phone-phoneinvalid"></a><a id="evidence-owner-updatecontacts-guard-1"></a>**phone · matches → PhoneInvalid**
  - **Условие выполнено · 4**
    - [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked)
    - [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid)
    - [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other)
    - [Владелец меняет свои контакты](scenarios.md#sc-owner-contacts-self)
  - **Отказ на этом условии · 1**
    - [Новый телефон владельца — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-owner-contacts-phone-invalid)
- <a id="evidence-owner-updatecontacts-guard-email-emailinvalid"></a><a id="evidence-owner-updatecontacts-guard-2"></a>**email · matches → EmailInvalid**
  - **Условие выполнено · 3**
    - [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked)
    - [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other)
    - [Владелец меняет свои контакты](scenarios.md#sc-owner-contacts-self)
  - **Отказ на этом условии · 1**
    - [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid)
- <a id="evidence-owner-updatecontacts-guard-notyourrecord"></a><a id="evidence-owner-updatecontacts-guard-3"></a>**ownRecord → NotYourRecord**
  - **Условие выполнено · 2**
    - [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked)
    - [Владелец меняет свои контакты](scenarios.md#sc-owner-contacts-self)
  - **Отказ на этом условии · 1**
    - [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other)

</details>

<details class="check-examples"><summary>Исходы условий · 9, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.name) &gt; 0 | 5: [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked); [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid); … | 1: [Имя владельца не стирают](scenarios.md#sc-owner-contacts-name-empty) |
| input.phone.matches("^\\\\+7\[0-9\]{10}$") | 4: [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked); [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid); … | 1: [Новый телефон владельца — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-owner-contacts-phone-invalid) |
| \!has(input.email) \|\| input.email.matches("^\[^@ \]+@\[^@ .\]+\[.\]\[^@ \]+$") | 3: [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked); [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other); … | 1: [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid) |
| ↳ \!has(input.email) | 3: [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked); [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other); … | 1: [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid) |
| ↳ ↳ has(input.email) | 1: [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid) | 3: [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked); [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other); … |
| ↳ input.email.matches("^\[^@ \]+@\[^@ .\]+\[.\]\[^@ \]+$") | — | 1: [Email без «@» владелец не сохраняет](scenarios.md#sc-owner-contacts-email-invalid) |
| ownRecord | 2: [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked); [Владелец меняет свои контакты](scenarios.md#sc-owner-contacts-self) | 1: [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other) |
| ↳ actor.role \!= 'Owner' | — | 3: [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked); [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other); … |
| ↳ self.id == actor.id | 2: [Заблокированный владелец меняет свои контакты](scenarios.md#sc-owner-contacts-blocked); [Владелец меняет свои контакты](scenarios.md#sc-owner-contacts-self) | 1: [Чужие контакты владелец не меняет](scenarios.md#sc-owner-contacts-other) |

</details>

<a id="addpet"></a>

#### Завести питомца · `AddPet`

Завести питомца: порода — того же вида.

- **Кто:** владелец питомца, администратор регистратуры.
- **Откуда вызывается:** HTTP: [`POST /api/v1/owners/{id}/add-pet`](api.md#op-addpet).
- **Параметры:**
   - *name* (строка; без пробелов по краям): не пусто — иначе [NameEmpty](#nameempty)
   - *species* ([Вид животного](#species))
   - *breedCode* (ссылка: порода, необязательное)
   - *birthDate* (дата, необязательное)
   - *sex* ([Пол](#petsex))
- **Когда:** «активен» — статус не меняется.
- **Отказ по статусу:** «заблокирован» — [OwnerBlocked](#ownerblocked).
- **Проверки:**
   1. [своя запись владельца](#rule-owner-ownrecord) — иначе [NotYourRecord](#notyourrecord) · [Сценарии](#evidence-owner-addpet-guard-notyourrecord)
   2. *breedCode* не указан **или** `breedCode.вид животного` = *species* — иначе [BreedOfOtherSpecies](#breedofotherspecies) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-owner-addpet-guard-breedofotherspecies)
- **Меняет:** создаёт: питомец в статусе «жив» (ссылка `владелец`; `кличка` ← *name*, `вид` ← *species*, `порода` ← *breedCode*, `дата рождения` ← *birthDate*, `пол` ← *sex*).
- **События:** [Питомец заведён](#petregistered) (о созданном).
- **Примеры:** [Владелец заводит питомца](scenarios.md#sc-pet-add)
- **Отказы:** [Порода — того же вида](scenarios.md#sc-pet-add-breed-species) (BreedOfOtherSpecies) · [Заблокированный владелец питомцев не заводит](scenarios.md#sc-pet-add-blocked) (OwnerBlocked) · [Владелец не заводит питомца другому](scenarios.md#sc-pet-add-other) (NotYourRecord) · [Питомца без клички не добавляют](scenarios.md#sc-pet-add-name-empty) (NameEmpty) · [Удалённого владельца нет в поиске, а на его телефон регистрируют заново — шаг 4](scenarios.md#sc-owner-deleted-after.4) (NotFound)

<details class="check-examples op-tables" id="op-tables-owner-addpet"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Владелец

<details><summary><code>owner</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-owner "erc-owner-status")
- [вся таблица](schema.md#t-owner)

</details>

<details><summary><code>pet</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-pet "erc-pet-id"), [`status`](schema.md#t-pet "erc-pet-status"), [`owner_id`](schema.md#t-pet "erc-pet-owner_id"), [`name`](schema.md#t-pet "erc-pet-name"), [`species`](schema.md#t-pet "erc-pet-species"), [`breed_code`](schema.md#t-pet "erc-pet-breed_code"), [`birth_date`](schema.md#t-pet "erc-pet-birth_date"), [`sex`](schema.md#t-pet "erc-pet-sex")
- ссылается: [`owner_id`](schema.md#t-pet "erc-pet-owner_id") → `owner`, [`breed_code`](schema.md#t-pet "erc-pet-breed_code") → `dict_breed`
- [вся таблица](schema.md#t-pet)

</details>

<details><summary><code>dict_breed</code> — читает без блокировки</summary>

- читает без блокировки: [`species`](schema.md#t-dict_breed "erc-dict_breed-species")
- [вся таблица](schema.md#t-dict_breed)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-owner-addpet-guard-name-nameempty"></a><a id="evidence-owner-addpet-guard-0"></a>**name · nonEmpty → NameEmpty**
  - **Условие выполнено · 3**
    - [Владелец заводит питомца](scenarios.md#sc-pet-add)
    - [Порода — того же вида](scenarios.md#sc-pet-add-breed-species)
    - [Владелец не заводит питомца другому](scenarios.md#sc-pet-add-other)
  - **Отказ на этом условии · 1**
    - [Питомца без клички не добавляют](scenarios.md#sc-pet-add-name-empty)
- <a id="evidence-owner-addpet-guard-notyourrecord"></a><a id="evidence-owner-addpet-guard-1"></a>**ownRecord → NotYourRecord**
  - **Условие выполнено · 2**
    - [Владелец заводит питомца](scenarios.md#sc-pet-add)
    - [Порода — того же вида](scenarios.md#sc-pet-add-breed-species)
  - **Отказ на этом условии · 1**
    - [Владелец не заводит питомца другому](scenarios.md#sc-pet-add-other)
- <a id="evidence-owner-addpet-guard-breedofotherspecies"></a><a id="evidence-owner-addpet-guard-2"></a>**\!has(input.breedCode) \|\| breed.species == input.species → BreedOfOtherSpecies**
  - **Условие выполнено · 1**
    - [Владелец заводит питомца](scenarios.md#sc-pet-add)
  - **Отказ на этом условии · 1**
    - [Порода — того же вида](scenarios.md#sc-pet-add-breed-species)

</details>

<details class="check-examples"><summary>Исходы условий · 8, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.name) &gt; 0 | 3: [Владелец заводит питомца](scenarios.md#sc-pet-add); [Порода — того же вида](scenarios.md#sc-pet-add-breed-species); … | 1: [Питомца без клички не добавляют](scenarios.md#sc-pet-add-name-empty) |
| ownRecord | 2: [Владелец заводит питомца](scenarios.md#sc-pet-add); [Порода — того же вида](scenarios.md#sc-pet-add-breed-species) | 1: [Владелец не заводит питомца другому](scenarios.md#sc-pet-add-other) |
| ↳ actor.role \!= 'Owner' | 1: [Порода — того же вида](scenarios.md#sc-pet-add-breed-species) | 2: [Владелец заводит питомца](scenarios.md#sc-pet-add); [Владелец не заводит питомца другому](scenarios.md#sc-pet-add-other) |
| ↳ self.id == actor.id | 1: [Владелец заводит питомца](scenarios.md#sc-pet-add) | 1: [Владелец не заводит питомца другому](scenarios.md#sc-pet-add-other) |
| \!has(input.breedCode) \|\| breed.species == input.species | 1: [Владелец заводит питомца](scenarios.md#sc-pet-add) | 1: [Порода — того же вида](scenarios.md#sc-pet-add-breed-species) |
| ↳ \!has(input.breedCode) | — | 2: [Владелец заводит питомца](scenarios.md#sc-pet-add); [Порода — того же вида](scenarios.md#sc-pet-add-breed-species) |
| ↳ ↳ has(input.breedCode) | 2: [Владелец заводит питомца](scenarios.md#sc-pet-add); [Порода — того же вида](scenarios.md#sc-pet-add-breed-species) | — |
| ↳ breed.species == input.species | 1: [Владелец заводит питомца](scenarios.md#sc-pet-add) | 1: [Порода — того же вида](scenarios.md#sc-pet-add-breed-species) |

</details>

<a id="block"></a>

#### Заблокировать · `Block`

- **Кто:** управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/owners/{id}/block`](api.md#op-block).
- **Параметры:**
   - *reason* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Когда:** «активен» → «заблокирован».
- **Отказ по статусу:** «заблокирован» — [OwnerBlocked](#ownerblocked).
- **Меняет:** `причина блокировки` ← *reason*.
- **Где это видно:**
   - переходы: [активен → заблокирован](#owner-states "fsm-Owner-edge-0")
   - колонки: [`owner.block_reason`](schema.md#t-owner "erc-owner-block_reason"), [`owner.status`](schema.md#t-owner "erc-owner-status")
- **Примеры:** [Управляющий блокирует владельца](scenarios.md#sc-owner-block)
- **Отказы:** [Заблокированного не заблокировать снова](scenarios.md#sc-owner-block-twice) (OwnerBlocked) · [Владельца блокируют только с причиной](scenarios.md#sc-owner-block-reason-empty) (ReasonEmpty)

<details class="check-examples op-tables" id="op-tables-owner-block"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Владелец

<details><summary><code>owner</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-owner "erc-owner-status"), [`block_reason`](schema.md#t-owner "erc-owner-block_reason")
- [вся таблица](schema.md#t-owner)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-owner-block-guard-reason-reasonempty"></a><a id="evidence-owner-block-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 1**
    - [Управляющий блокирует владельца](scenarios.md#sc-owner-block)
  - **Отказ на этом условии · 1**
    - [Владельца блокируют только с причиной](scenarios.md#sc-owner-block-reason-empty)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 1: [Управляющий блокирует владельца](scenarios.md#sc-owner-block) | 1: [Владельца блокируют только с причиной](scenarios.md#sc-owner-block-reason-empty) |

</details>

<a id="unblock"></a>

#### Разблокировать · `Unblock`

- **Кто:** управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/owners/{id}/unblock`](api.md#op-unblock).
- **Когда:** «заблокирован» → «активен».
- **Отказ по статусу:** «активен» — [OwnerNotBlocked](#ownernotblocked).
- **Меняет:** `причина блокировки` ← нет значения.
- **Где это видно:**
   - переходы: [заблокирован → активен](#owner-states "fsm-Owner-edge-1")
   - колонки: [`owner.block_reason`](schema.md#t-owner "erc-owner-block_reason"), [`owner.status`](schema.md#t-owner "erc-owner-status")
- **Примеры:** [Разблокировать — причина снимается](scenarios.md#sc-owner-unblock)
- **Отказы:** [Активного не разблокировать](scenarios.md#sc-owner-unblock-active) (OwnerNotBlocked)

<details class="check-examples op-tables" id="op-tables-owner-unblock"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Владелец

<details><summary><code>owner</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-owner "erc-owner-status"), [`block_reason`](schema.md#t-owner "erc-owner-block_reason")
- [вся таблица](schema.md#t-owner)

</details>

</details>

<a id="deleteowner"></a>

#### Удалить владельца · `DeleteOwner`

Удалить владельца, заведённого по ошибке, вместе с питомцами. Мешает хоть один питомец (история или умер) — не удаляется никто. Строка остаётся в базе с отметкой об удалении; телефон снова свободен.

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/owners/{id}/delete`](api.md#op-deleteowner).
- **Параметры:**
   - *reason* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Когда:** «активен» — запись удаляется; если на неё ссылаются другие — [OwnerHasHistory](#ownerhashistory).
- **Отказ по статусу:** «заблокирован» — [OwnerBlocked](#ownerblocked).
- **Меняет:** для каждого из `pets`: [Удалить питомца](#deletepet).
- **События:** [Владелец удалён](#ownerdeleted).
- **Примеры:** [Владельца завели дважды — лишнюю запись удаляют](scenarios.md#sc-owner-delete) · [Владелец удаляется вместе с питомцами без истории](scenarios.md#sc-owner-delete-with-pets) · [Удалённого владельца нет в поиске, а на его телефон регистрируют заново — шаг 1](scenarios.md#sc-owner-deleted-after.1)
- **Отказы:** [У одного из питомцев есть история — не удаляется никто](scenarios.md#sc-owner-delete-pet-with-history) (PetHasHistory) · [Питомец умер — он остаётся в истории, и владелец вместе с ним](scenarios.md#sc-owner-delete-pet-deceased) (PetDeceased) · [На самого владельца записан счёт — не удаляется, хотя питомцев у него нет](scenarios.md#sc-owner-delete-own-history) (OwnerHasHistory) · [Без причины владельца не удаляют](scenarios.md#sc-owner-delete-no-reason) (ReasonEmpty) · [Заблокированного владельца сначала разблокируют](scenarios.md#sc-owner-delete-blocked) (OwnerBlocked) · [Сам владелец свою запись не удаляет](scenarios.md#sc-owner-delete-by-owner) (ActorNotAllowed)

<details class="check-examples op-tables" id="op-tables-owner-deleteowner"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Владелец → Питомец (`pets`, каждая из списка)

<details><summary><code>owner</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-owner "erc-owner-status")
- [вся таблица](schema.md#t-owner)

</details>

<details><summary><code>pet</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status")
- ссылается: [`owner_id`](schema.md#t-pet "erc-pet-owner_id") → `owner`
- [вся таблица](schema.md#t-pet)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-owner-deleteowner-guard-reason-reasonempty"></a><a id="evidence-owner-deleteowner-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 6**
    - [Владельца завели дважды — лишнюю запись удаляют](scenarios.md#sc-owner-delete)
    - [На самого владельца записан счёт — не удаляется, хотя питомцев у него нет](scenarios.md#sc-owner-delete-own-history)
    - [Питомец умер — он остаётся в истории, и владелец вместе с ним](scenarios.md#sc-owner-delete-pet-deceased)
    - [У одного из питомцев есть история — не удаляется никто](scenarios.md#sc-owner-delete-pet-with-history)
    - [Владелец удаляется вместе с питомцами без истории](scenarios.md#sc-owner-delete-with-pets)
    - [Удалённого владельца нет в поиске, а на его телефон регистрируют заново](scenarios.md#sc-owner-deleted-after) · [шаг 1](scenarios.md#sc-owner-deleted-after.1)
  - **Отказ на этом условии · 1**
    - [Без причины владельца не удаляют](scenarios.md#sc-owner-delete-no-reason)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 6: [Владельца завели дважды — лишнюю запись удаляют](scenarios.md#sc-owner-delete); [На самого владельца записан счёт — не удаляется, хотя питомцев у него нет](scenarios.md#sc-owner-delete-own-history); … | 1: [Без причины владельца не удаляют](scenarios.md#sc-owner-delete-no-reason) |

</details>

<a id="owner-views"></a>

### 7.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="ownerbyphone"></a>

#### Владелец по телефону · `OwnerByPhone`

Найти владельца по телефону — в регистратуре; по нему же система находит владельца при входе.

- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом, система.
- **Параметры:** *phone* (строка).
- **Показывает:** владелец, где `телефон` = *phone*.
- **Порядок:** `номер владельца`.
- **Примеры:** [Регистратура находит владельца по телефону](scenarios.md#sc-owner-by-phone)

<a id="findowners"></a>

#### Поиск владельца · `FindOwners`

Поиск владельца в регистратуре по словам: часть ФИО и телефона, в любом порядке и регистре («иванов 0001»).

- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Параметры:**
   - *запрос* (строка; без пробелов по краям): не пусто — иначе [QueryEmpty](#queryempty)
- **Показывает:** владелец, где все слова *запрос* есть в "`ФИО` `телефон`" в нижнем регистре.
- **Порядок:** `ФИО`, `номер владельца`.
- **Страницами:** по 20 (не больше 100), следующая — после последней записи.
- **Примеры:** [Регистратура находит владельца по части ФИО и телефона — в любом порядке и регистре](scenarios.md#sc-owner-find-words) · [Поиск по фамилии — все подходящие, по ФИО](scenarios.md#sc-owner-find-words-many) · [Удалённого владельца нет в поиске, а на его телефон регистрируют заново — шаг 3](scenarios.md#sc-owner-deleted-after.3)
- **Отказы:** [Пустой запрос — ошибка](scenarios.md#sc-owner-find-empty) (QueryEmpty)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-owner-findowners-guard-q-queryempty"></a><a id="evidence-owner-findowners-guard-0"></a>**q · nonEmpty → QueryEmpty**
  - **Условие выполнено · 3**
    - [Удалённого владельца нет в поиске, а на его телефон регистрируют заново](scenarios.md#sc-owner-deleted-after) · [шаг 3](scenarios.md#sc-owner-deleted-after.3)
    - [Регистратура находит владельца по части ФИО и телефона — в любом порядке и регистре](scenarios.md#sc-owner-find-words)
    - [Поиск по фамилии — все подходящие, по ФИО](scenarios.md#sc-owner-find-words-many)
  - **Отказ на этом условии · 1**
    - [Пустой запрос — ошибка](scenarios.md#sc-owner-find-empty)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.q) &gt; 0 | 3: [Удалённого владельца нет в поиске, а на его телефон регистрируют заново, шаг 3](scenarios.md#sc-owner-deleted-after.3); [Регистратура находит владельца по части ФИО и телефона — в любом порядке и регистре](scenarios.md#sc-owner-find-words); … | 1: [Пустой запрос — ошибка](scenarios.md#sc-owner-find-empty) |

</details>

<a id="owner-invariants"></a>

### 7.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| (`статус` = «заблокирован») ⇔ (`причина блокировки` указан) | `owner-block-reason` |

<a id="owner-fields"></a>

### 7.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| номер владельца | `id` | строка |  |
| ФИО | `name` | строка |  |
| телефон | `phone` | строка, **уникально** (иначе [PhoneTaken](#phonetaken)) | Телефон — по нему владельца находят в регистратуре; у двух владельцев одного номера не бывает. |
| email | `email` | строка, необязательное |  |
| причина блокировки | `blockReason` | строка, необязательное |  |

[↑ к содержанию](#содержание)

<a id="invoice"></a>

## 8. Счёт · `Invoice`

Счёт владельцу за приём — по услугам прейскуранта и препаратам, отмеченным на приёме, без скидок. Оплачивают частями: наличными, картой, страховкой (один раз на счёт). Наличными и картой можно внести до 100 ₽ сверх остатка — в счёт идёт только остаток; страховка — не больше остатка. Номер — «СЧ-год-номер», наружу — UUID.

**Хранение** — [`invoice`](schema.md#t-invoice) · [`invoice_lines`](schema.md#t-invoice_lines) (строки) · [`invoice_payments`](schema.md#t-invoice_payments) (платежи)

Статус — `статус`: начальный «выставлен», конечные «отменён», «возвращён».

<a id="read-invoice"></a>

**Кто видит по id:** владелец питомца, администратор регистратуры, управляющий филиалом, администратор сети; условие: [свой счёт или регистратура и управляющий филиала](#rule-invoice-cansee). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Владелец открывает свой счёт](scenarios.md#sc-inv-read-owner) · [Чужой счёт для владельца не существует](scenarios.md#sc-inv-read-other-owner) (NotFound) · [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic) (NotFound) · [Оплата по частям с отказом посередине — счёт оплачен — шаг 4](scenarios.md#sc-inv-pay-flow.4)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-invoice-readguard"></a><a id="evidence-invoice-readguard-0"></a>**canSee → NotFound**
  - **Условие выполнено · 2**
    - [Оплата по частям с отказом посередине — счёт оплачен](scenarios.md#sc-inv-pay-flow) · [шаг 4](scenarios.md#sc-inv-pay-flow.4)
    - [Владелец открывает свой счёт](scenarios.md#sc-inv-read-owner)
  - **Отказ на этом условии · 2**
    - [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic)
    - [Чужой счёт для владельца не существует](scenarios.md#sc-inv-read-other-owner)

</details>

<details class="check-examples"><summary>Исходы условий · 25, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| canSee | 2: [Оплата по частям с отказом посередине — счёт оплачен, шаг 4](scenarios.md#sc-inv-pay-flow.4); [Владелец открывает свой счёт](scenarios.md#sc-inv-read-owner) | 2: [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic); [Чужой счёт для владельца не существует](scenarios.md#sc-inv-read-other-owner) |
| ↳ actor.role == 'Owner' | 2: [Чужой счёт для владельца не существует](scenarios.md#sc-inv-read-other-owner); [Владелец открывает свой счёт](scenarios.md#sc-inv-read-owner) | 2: [Оплата по частям с отказом посередине — счёт оплачен, шаг 4](scenarios.md#sc-inv-pay-flow.4); [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic) |
| ↳ self.ownerId == actor.id | 1: [Владелец открывает свой счёт](scenarios.md#sc-inv-read-owner) | 1: [Чужой счёт для владельца не существует](scenarios.md#sc-inv-read-other-owner) |
| ↳ actor.role == 'Admin' \|\| clinicDesk | 1: [Оплата по частям с отказом посередине — счёт оплачен, шаг 4](scenarios.md#sc-inv-pay-flow.4) | 1: [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic) |
| ↳ ↳ actor.role == 'Admin' | — | 2: [Оплата по частям с отказом посередине — счёт оплачен, шаг 4](scenarios.md#sc-inv-pay-flow.4); [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic) |
| ↳ ↳ clinicDesk | 1: [Оплата по частям с отказом посередине — счёт оплачен, шаг 4](scenarios.md#sc-inv-pay-flow.4) | 1: [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic) |
| ↳ ↳ ↳ actor.id in clinic.receptionistIds | 1: [Оплата по частям с отказом посередине — счёт оплачен, шаг 4](scenarios.md#sc-inv-pay-flow.4) | 1: [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic) |
| ↳ ↳ ↳ actor.id in clinic.managerIds | — | 1: [Регистратор другого филиала не видит счёт](scenarios.md#sc-inv-read-other-clinic) |
| self.total == sum(self.lines.map(l, l.price)) | 20: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | не требуется |
| self.paid == sum(self.payments.map(p, p.amount)) | 20: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | не требуется |
| self.paid &lt;= self.total | 20: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | не требуется |
| \!(self.status in \['Issued', 'Cancelled'\]) \|\| self.paid == 0 | 20: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | не требуется |
| ↳ \!(self.status in \['Issued', 'Cancelled'\] | 16: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full); … | 4: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both); … |
| ↳ ↳ self.status in \['Issued', 'Cancelled'\] | 4: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both); … | 16: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full); … |
| ↳ self.paid == 0 | 4: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both); … | не требуется |
| self.status \!= 'PartiallyPaid' \|\| (self.paid &gt; 0 && self.paid &lt; self.total | 20: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | не требуется |
| ↳ self.status \!= 'PartiallyPaid' | 13: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full); … | 7: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck); … |
| ↳ self.paid &gt; 0 && self.paid &lt; self.total | 7: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck); … | не требуется |
| ↳ ↳ self.paid &gt; 0 | 7: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck); … | не требуется |
| ↳ ↳ self.paid &lt; self.total | 7: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck); … | не требуется |
| self.status \!= 'Paid' \|\| self.paid == self.total | 20: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | не требуется |
| ↳ self.status \!= 'Paid' | 13: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | 7: [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full); [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole); … |
| ↳ self.paid == self.total | 7: [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full); [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole); … | не требуется |
| self.status == 'Cancelled') == has(self.cancelReason) | 20: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | не требуется |
| self.status == 'Refunded') == has(self.refundReason) | 20: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="invoice-states"></a>

### 8.1. Статусы

**Создание:** [Приём: Завершить приём](#complete) (создаёт другой агрегат) → «выставлен» — если `услуги` не пусто **или** `препараты` не пусто. Объявленный начальный статус (`@initial`) — «выставлен».

```mermaid
stateDiagram-v2
  %% specscript:status Invoice
  state "выставлен" as Issued
  state "частично оплачен" as PartiallyPaid
  state "оплачен" as Paid
  state "отменён" as Cancelled
  state "возвращён" as Refunded
  [*] --> Issued: Приём: Завершить приём
  Issued --> Paid: Принять оплату, Оплатить страховкой
  Issued --> PartiallyPaid: Принять оплату, Оплатить страховкой
  Issued --> Cancelled: Отменить счёт
  PartiallyPaid --> Paid: Принять оплату, Оплатить страховкой
  PartiallyPaid --> PartiallyPaid: Принять оплату, Оплатить страховкой
  PartiallyPaid --> Refunded: Вернуть оплату
  Paid --> Refunded: Вернуть оплату
  Cancelled --> [*]
  Refunded --> [*]
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Приём: Завершить приём](#complete) (создаёт другой агрегат) | `услуги` не пусто **или** `препараты` не пусто | выставлен | сценариев: 3 · [примеры](#transition-invoice-create-visit-complete-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| выставлен | [Принять оплату](#pay) (ветка 1) | [платёж закрывает остаток](#rule-invoice-coversrest) | оплачен | сценариев: 1 · [примеры](#transition-invoice-issued-pay-paid) |
| выставлен | [Принять оплату](#pay) (ветка 2) | иначе | частично оплачен | сценариев: 3 · [примеры](#transition-invoice-issued-pay-else) |
| выставлен | [Оплатить страховкой](#paybyinsurance) (ветка 1) | `оплачено, коп.` + *сумма покрытия, коп.* = `сумма, коп.` | оплачен | сценариев: 1 · [примеры](#transition-invoice-issued-paybyinsurance-paid) |
| выставлен | [Оплатить страховкой](#paybyinsurance) (ветка 2) | иначе | частично оплачен | сценариев: 2 · [примеры](#transition-invoice-issued-paybyinsurance-else) |
| выставлен | [Отменить счёт](#cancelinvoice) | — | отменён | сценариев: 1 · [примеры](#transition-invoice-issued-cancelinvoice-else) |
| частично оплачен | [Принять оплату](#pay) (ветка 1) | [платёж закрывает остаток](#rule-invoice-coversrest) | оплачен | сценариев: 4 · [примеры](#transition-invoice-partiallypaid-pay-paid) |
| частично оплачен | [Принять оплату](#pay) (ветка 2) | иначе | частично оплачен (тот же) | сценариев: 1 · [примеры](#transition-invoice-partiallypaid-pay-else) |
| частично оплачен | [Оплатить страховкой](#paybyinsurance) (ветка 1) | `оплачено, коп.` + *сумма покрытия, коп.* = `сумма, коп.` | оплачен | сценариев: 1 · [примеры](#transition-invoice-partiallypaid-paybyinsurance-paid) |
| частично оплачен | [Оплатить страховкой](#paybyinsurance) (ветка 2) | иначе | частично оплачен (тот же) | сценариев: 1 · [примеры](#transition-invoice-partiallypaid-paybyinsurance-else) |
| частично оплачен | [Вернуть оплату](#refund) | — | возвращён | сценариев: 1 · [примеры](#transition-invoice-partiallypaid-refund-else) |
| оплачен | [Вернуть оплату](#refund) | — | возвращён | сценариев: 1 · [примеры](#transition-invoice-paid-refund-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-invoice-create-visit-complete-else"></a><a id="transition-invoice-create-0"></a>Создание → [Приём: Завершить приём](#complete) → «выставлен»: [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both): врач; [Услуг не было — счёт только за препарат](scenarios.md#sc-stock-invoice-drug-only): врач; [Врач завершает приём — запись завершена, выставлен счёт по услугам](scenarios.md#sc-visit-complete): врач
- <a id="transition-invoice-issued-pay-paid"></a><a id="transition-invoice-0"></a>«выставлен» → [Принять оплату](#pay) (ветка 1) → «оплачен»: [Вся сумма сразу — счёт оплачен](scenarios.md#sc-inv-pay-full): управляющий филиалом
- <a id="transition-invoice-issued-pay-else"></a><a id="transition-invoice-1"></a>«выставлен» → [Принять оплату](#pay) (ветка 2) → «частично оплачен»: [Часть суммы картой — счёт частично оплачен](scenarios.md#sc-inv-pay-part): администратор регистратуры; [Оплата в 1 копейку принимается — счёт частично оплачен](scenarios.md#sc-inv-pay-min): администратор регистратуры; [Оплата по частям с отказом посередине — счёт оплачен](scenarios.md#sc-inv-pay-flow): [шаг 1](scenarios.md#sc-inv-pay-flow.1) — администратор регистратуры
- <a id="transition-invoice-issued-paybyinsurance-paid"></a><a id="transition-invoice-2"></a>«выставлен» → [Оплатить страховкой](#paybyinsurance) (ветка 1) → «оплачен»: [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole): администратор регистратуры
- <a id="transition-invoice-issued-paybyinsurance-else"></a><a id="transition-invoice-3"></a>«выставлен» → [Оплатить страховкой](#paybyinsurance) (ветка 2) → «частично оплачен»: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance): администратор регистратуры; [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck): администратор регистратуры
- <a id="transition-invoice-issued-cancelinvoice-else"></a><a id="transition-invoice-4"></a>«выставлен» → [Отменить счёт](#cancelinvoice) → «отменён»: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel): управляющий филиалом
- <a id="transition-invoice-partiallypaid-pay-paid"></a><a id="transition-invoice-5"></a>«частично оплачен» → [Принять оплату](#pay) (ветка 1) → «оплачен»: [Остаток наличными — счёт оплачен](scenarios.md#sc-inv-pay-rest): администратор регистратуры; [Переплата до 100 ₽ наличными — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change): администратор регистратуры; [Переплата до 100 ₽ картой — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change-card): администратор регистратуры; [Оплата по частям с отказом посередине — счёт оплачен](scenarios.md#sc-inv-pay-flow): [шаг 3](scenarios.md#sc-inv-pay-flow.3) — администратор регистратуры
- <a id="transition-invoice-partiallypaid-pay-else"></a><a id="transition-invoice-6"></a>«частично оплачен» → [Принять оплату](#pay) (ветка 2) → «частично оплачен (тот же)»: [Ещё одна часть суммы — счёт остаётся частично оплаченным](scenarios.md#sc-inv-pay-second-part): администратор регистратуры
- <a id="transition-invoice-partiallypaid-paybyinsurance-paid"></a><a id="transition-invoice-7"></a>«частично оплачен» → [Оплатить страховкой](#paybyinsurance) (ветка 1) → «оплачен»: [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full): администратор регистратуры
- <a id="transition-invoice-partiallypaid-paybyinsurance-else"></a><a id="transition-invoice-8"></a>«частично оплачен» → [Оплатить страховкой](#paybyinsurance) (ветка 2) → «частично оплачен (тот же)»: [После оплаты картой страховая покрывает часть остатка — счёт остаётся частично оплаченным](scenarios.md#sc-inv-insurance-second-part): администратор регистратуры
- <a id="transition-invoice-partiallypaid-refund-else"></a><a id="transition-invoice-9"></a>«частично оплачен» → [Вернуть оплату](#refund) → «возвращён»: [Частично оплаченный — возвращается всё оплаченное](scenarios.md#sc-inv-refund-partly-paid): управляющий филиалом
- <a id="transition-invoice-paid-refund-else"></a><a id="transition-invoice-10"></a>«оплачен» → [Вернуть оплату](#refund) → «возвращён»: [Возврат оплаченного счёта — целиком](scenarios.md#sc-inv-refund): управляющий филиалом

</details>

<a id="invoice-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «выставлен»; [Приём: Завершить приём](#complete) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «выставлен», «частично оплачен», «оплачен», «отменён», «возвращён».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Принять оплату](#pay), [Оплатить страховкой](#paybyinsurance), [Отменить счёт](#cancelinvoice), [Вернуть оплату](#refund), [Приём: Завершить приём](#complete): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="invoice-matrix"></a>

### 8.2. Что можно в каждом статусе

| Статус | [Принять оплату](#pay) | [Оплатить страховкой](#paybyinsurance) | [Отменить счёт](#cancelinvoice) | [Вернуть оплату](#refund) |
| --- | --- | --- | --- | --- |
| выставлен | → оплачен / частично оплачен | → оплачен / частично оплачен | → отменён | ✗ NothingToRefund |
| частично оплачен | → оплачен / частично оплачен | → оплачен / частично оплачен | ✗ HasPayments | → возвращён |
| оплачен | ✗ AlreadyPaid | ✗ AlreadyPaid | ✗ HasPayments | → возвращён |
| отменён | ✗ InvoiceClosed (конечный) | ✗ InvoiceClosed (конечный) | ✗ InvoiceClosed (конечный) | ✗ InvoiceClosed (конечный) |
| возвращён | ✗ InvoiceClosed (конечный) | ✗ InvoiceClosed (конечный) | ✗ InvoiceClosed (конечный) | ✗ InvoiceClosed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="invoice-rules"></a>

### 8.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-invoice-clinicdesk"></a>регистратура или управляющий филиала | `clinicDesk` | **тот, кто выполняет** ∈ `филиал.администраторы регистратуры` **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [Принять оплату](#pay), [Оплатить страховкой](#paybyinsurance), [К оплате](#unpaidinvoices), правило [свой счёт или регистратура и управляющий филиала](#rule-invoice-cansee) |
| <a id="rule-invoice-withinchange"></a>переплата не больше 100 ₽ — излишек отдают сдачей | `withinChange` | `оплачено, коп.` + *amount* ≤ `сумма, коп.` + 10000 | [Принять оплату](#pay) |
| <a id="rule-invoice-coversrest"></a>платёж закрывает остаток | `coversRest` | `оплачено, коп.` + *amount* ≥ `сумма, коп.` | [Принять оплату](#pay) |
| <a id="rule-invoice-clinicmanager"></a>управляющий филиала | `clinicManager` | **тот, кто выполняет** ∈ `филиал.управляющие` | [Отменить счёт](#cancelinvoice), [Вернуть оплату](#refund), [Выручка филиала по месяцам](#clinicrevenue) |
| <a id="rule-invoice-cansee"></a>свой счёт или регистратура и управляющий филиала | `canSee` | если **роль того, кто выполняет** = «владелец питомца», то `владелец` = **тот, кто выполняет**, иначе **роль того, кто выполняет** = «администратор сети» **или** [регистратура или управляющий филиала](#rule-invoice-clinicdesk) | [Мои счета](#invoicesofowner), [кто видит по id](#read-invoice) |

<a id="invoice-commands"></a>

### 8.4. Команды

<a id="pay"></a>

#### Принять оплату · `Pay`

Принять оплату наличными или картой — всю сумму или часть; переплату до 100 ₽ отдают сдачей, в учёт идёт остаток.

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/invoices/{id}/pay`](api.md#op-pay).
- **Параметры:**
   - *способ* ([Способ оплаты](#paymentmethod))
   - *сумма, коп.* (целое, единица kopeck): не меньше 1 — иначе [AmountInvalid](#amountinvalid)
- **Когда:** «выставлен», «частично оплачен».
- **Отказ по статусу:** «оплачен» — [AlreadyPaid](#alreadypaid); «отменён», «возвращён» — [InvoiceClosed](#invoiceclosed) (конечные).
- **Расчёт** (по состоянию до команды)**:**
   - <a id="let-invoice-pay-accepted"></a>принятая сумма, коп. = если [платёж закрывает остаток](#rule-invoice-coversrest), то `к оплате, коп.`, иначе *сумма, коп.*
- **Проверки:**
   1. [регистратура или управляющий филиала](#rule-invoice-clinicdesk) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-invoice-pay-guard-notclinicstaff)
   2. *способ* ≠ «страховка» — иначе [UseInsurancePayment](#useinsurancepayment) · [Сценарии](#evidence-invoice-pay-guard-useinsurancepayment)
   3. [переплата не больше 100 ₽ — излишек отдают сдачей](#rule-invoice-withinchange) — иначе [Overpayment](#overpayment) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-invoice-pay-guard-overpayment)
- **Варианты** (первый подходящий):
   1. если [платёж закрывает остаток](#rule-invoice-coversrest) → «оплачен»: `оплачено, коп.` ← `оплачено, коп.` + [принятая сумма, коп.](#let-invoice-pay-accepted); `платежи` ← `платежи` + {{method: *способ*, amount: [принятая сумма, коп.](#let-invoice-pay-accepted), paidAt: now}}; события: [Платёж принят](#paymentreceived), [Счёт оплачен](#invoicepaid)
   2. иначе → «частично оплачен»: `оплачено, коп.` ← `оплачено, коп.` + [принятая сумма, коп.](#let-invoice-pay-accepted); `платежи` ← `платежи` + {{method: *способ*, amount: [принятая сумма, коп.](#let-invoice-pay-accepted), paidAt: now}}; события: [Платёж принят](#paymentreceived)
- **В событии:** [Платёж принят](#paymentreceived): сумма, коп. = [принятая сумма, коп.](#let-invoice-pay-accepted).
- **Гарантирует** (после команды; нарушение — ошибка реализации, всё откатывается)**:**
   - payment-recorded: `оплачено, коп.` после = `оплачено, коп.` до + [принятая сумма, коп.](#let-invoice-pay-accepted)
   - one-payment-added: размер `платежи` после = размер `платежи` до + 1
- **Где это видно:**
   - переходы: [выставлен → оплачен](#invoice-states "fsm-Invoice-edge-0"), [выставлен → частично оплачен](#invoice-states "fsm-Invoice-edge-1"), [частично оплачен → оплачен](#invoice-states "fsm-Invoice-edge-5")
   - колонки: [`invoice.paid`](schema.md#t-invoice "erc-invoice-paid"), [`invoice_payments.method`](schema.md#t-invoice_payments "erc-invoice_payments-method"), [`invoice_payments.amount`](schema.md#t-invoice_payments "erc-invoice_payments-amount"), [`invoice_payments.paid_at`](schema.md#t-invoice_payments "erc-invoice_payments-paid_at"), [`invoice.status`](schema.md#t-invoice "erc-invoice-status")
- **Примеры:** [Часть суммы картой — счёт частично оплачен](scenarios.md#sc-inv-pay-part) · [Оплата в 1 копейку принимается — счёт частично оплачен](scenarios.md#sc-inv-pay-min) · [Остаток наличными — счёт оплачен](scenarios.md#sc-inv-pay-rest) · [Переплата до 100 ₽ наличными — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change) · [Переплата до 100 ₽ картой — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change-card) · [Вся сумма сразу — счёт оплачен](scenarios.md#sc-inv-pay-full) · [Ещё одна часть суммы — счёт остаётся частично оплаченным](scenarios.md#sc-inv-pay-second-part) · [Оплата по частям с отказом посередине — счёт оплачен — шаг 1](scenarios.md#sc-inv-pay-flow.1) · [Оплата по частям с отказом посередине — счёт оплачен — шаг 3](scenarios.md#sc-inv-pay-flow.3)
- **Отказы:** [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay) (Overpayment) · [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit) (Overpayment) · [Переплата картой больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit-card) (Overpayment) · [Сумма платежа — больше нуля](scenarios.md#sc-inv-pay-zero) (AmountInvalid) · [Страховкой — отдельной командой, с полисом](scenarios.md#sc-inv-pay-insurance-method) (UseInsurancePayment) · [Оплаченный счёт больше не оплачивают](scenarios.md#sc-inv-pay-paid) (AlreadyPaid) · [Регистратура другого филиала оплату не принимает](scenarios.md#sc-inv-pay-other-clinic) (NotClinicStaff) · [Отменённый счёт не оплачивают](scenarios.md#sc-inv-closed) (InvoiceClosed) · [Оплата по частям с отказом посередине — счёт оплачен — шаг 2](scenarios.md#sc-inv-pay-flow.2) (Overpayment)

<details class="check-examples op-tables" id="op-tables-invoice-pay"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Счёт

<details><summary><code>invoice</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-invoice "erc-invoice-status"), [`paid`](schema.md#t-invoice "erc-invoice-paid")
- [вся таблица](schema.md#t-invoice)

</details>

<details><summary><code>invoice_payments</code> — пишет</summary>

- пишет: [`method`](schema.md#t-invoice_payments "erc-invoice_payments-method"), [`amount`](schema.md#t-invoice_payments "erc-invoice_payments-amount"), [`paid_at`](schema.md#t-invoice_payments "erc-invoice_payments-paid_at")
- ссылается: [`invoice_id`](schema.md#t-invoice_payments "erc-invoice_payments-invoice_id") → `invoice`
- [вся таблица](schema.md#t-invoice_payments)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 4</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-invoice-pay-guard-amount-amountinvalid"></a><a id="evidence-invoice-pay-guard-0"></a>**amount · atLeast → AmountInvalid**
  - **Условие выполнено · 13**
    - [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay)
    - [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit)
    - [Переплата картой больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit-card)
    - [Переплата до 100 ₽ наличными — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change)
    - [Переплата до 100 ₽ картой — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change-card)
    - [Оплата по частям с отказом посередине — счёт оплачен](scenarios.md#sc-inv-pay-flow) · [шаг 1](scenarios.md#sc-inv-pay-flow.1) · [шаг 2](scenarios.md#sc-inv-pay-flow.2) · [шаг 3](scenarios.md#sc-inv-pay-flow.3)
    - [Вся сумма сразу — счёт оплачен](scenarios.md#sc-inv-pay-full)
    - [Страховкой — отдельной командой, с полисом](scenarios.md#sc-inv-pay-insurance-method)
    - [Оплата в 1 копейку принимается — счёт частично оплачен](scenarios.md#sc-inv-pay-min)
    - [Регистратура другого филиала оплату не принимает](scenarios.md#sc-inv-pay-other-clinic)
    - [Часть суммы картой — счёт частично оплачен](scenarios.md#sc-inv-pay-part)
    - [Остаток наличными — счёт оплачен](scenarios.md#sc-inv-pay-rest)
    - [Ещё одна часть суммы — счёт остаётся частично оплаченным](scenarios.md#sc-inv-pay-second-part)
  - **Отказ на этом условии · 1**
    - [Сумма платежа — больше нуля](scenarios.md#sc-inv-pay-zero)
- <a id="evidence-invoice-pay-guard-notclinicstaff"></a><a id="evidence-invoice-pay-guard-1"></a>**clinicDesk → NotClinicStaff**
  - **Условие выполнено · 12**
    - [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay)
    - [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit)
    - [Переплата картой больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit-card)
    - [Переплата до 100 ₽ наличными — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change)
    - [Переплата до 100 ₽ картой — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change-card)
    - [Оплата по частям с отказом посередине — счёт оплачен](scenarios.md#sc-inv-pay-flow) · [шаг 1](scenarios.md#sc-inv-pay-flow.1) · [шаг 2](scenarios.md#sc-inv-pay-flow.2) · [шаг 3](scenarios.md#sc-inv-pay-flow.3)
    - [Вся сумма сразу — счёт оплачен](scenarios.md#sc-inv-pay-full)
    - [Страховкой — отдельной командой, с полисом](scenarios.md#sc-inv-pay-insurance-method)
    - [Оплата в 1 копейку принимается — счёт частично оплачен](scenarios.md#sc-inv-pay-min)
    - [Часть суммы картой — счёт частично оплачен](scenarios.md#sc-inv-pay-part)
    - [Остаток наличными — счёт оплачен](scenarios.md#sc-inv-pay-rest)
    - [Ещё одна часть суммы — счёт остаётся частично оплаченным](scenarios.md#sc-inv-pay-second-part)
  - **Отказ на этом условии · 1**
    - [Регистратура другого филиала оплату не принимает](scenarios.md#sc-inv-pay-other-clinic)
- <a id="evidence-invoice-pay-guard-useinsurancepayment"></a><a id="evidence-invoice-pay-guard-2"></a>**input.method \!= 'Insurance' → UseInsurancePayment**
  - **Условие выполнено · 11**
    - [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay)
    - [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit)
    - [Переплата картой больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit-card)
    - [Переплата до 100 ₽ наличными — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change)
    - [Переплата до 100 ₽ картой — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change-card)
    - [Оплата по частям с отказом посередине — счёт оплачен](scenarios.md#sc-inv-pay-flow) · [шаг 1](scenarios.md#sc-inv-pay-flow.1) · [шаг 2](scenarios.md#sc-inv-pay-flow.2) · [шаг 3](scenarios.md#sc-inv-pay-flow.3)
    - [Вся сумма сразу — счёт оплачен](scenarios.md#sc-inv-pay-full)
    - [Оплата в 1 копейку принимается — счёт частично оплачен](scenarios.md#sc-inv-pay-min)
    - [Часть суммы картой — счёт частично оплачен](scenarios.md#sc-inv-pay-part)
    - [Остаток наличными — счёт оплачен](scenarios.md#sc-inv-pay-rest)
    - [Ещё одна часть суммы — счёт остаётся частично оплаченным](scenarios.md#sc-inv-pay-second-part)
  - **Отказ на этом условии · 1**
    - [Страховкой — отдельной командой, с полисом](scenarios.md#sc-inv-pay-insurance-method)
- <a id="evidence-invoice-pay-guard-overpayment"></a><a id="evidence-invoice-pay-guard-3"></a>**withinChange → Overpayment**
  В одном сценарии проверка могла выполниться несколько раз с разными результатами.
  - **Условие выполнено · 8**
    - [Переплата до 100 ₽ наличными — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change)
    - [Переплата до 100 ₽ картой — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change-card)
    - [Оплата по частям с отказом посередине — счёт оплачен](scenarios.md#sc-inv-pay-flow) · [шаг 1](scenarios.md#sc-inv-pay-flow.1) · [шаг 3](scenarios.md#sc-inv-pay-flow.3)
    - [Вся сумма сразу — счёт оплачен](scenarios.md#sc-inv-pay-full)
    - [Оплата в 1 копейку принимается — счёт частично оплачен](scenarios.md#sc-inv-pay-min)
    - [Часть суммы картой — счёт частично оплачен](scenarios.md#sc-inv-pay-part)
    - [Остаток наличными — счёт оплачен](scenarios.md#sc-inv-pay-rest)
    - [Ещё одна часть суммы — счёт остаётся частично оплаченным](scenarios.md#sc-inv-pay-second-part)
  - **Отказ на этом условии · 4**
    - [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay)
    - [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit)
    - [Переплата картой больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit-card)
    - [Оплата по частям с отказом посередине — счёт оплачен](scenarios.md#sc-inv-pay-flow) · [шаг 2](scenarios.md#sc-inv-pay-flow.2)

</details>

<details class="check-examples"><summary>Исходы условий · 8</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.amount &gt;= 1 | 15: [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay); [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit); … | 1: [Сумма платежа — больше нуля](scenarios.md#sc-inv-pay-zero) |
| clinicDesk | 14: [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay); [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit); … | 1: [Регистратура другого филиала оплату не принимает](scenarios.md#sc-inv-pay-other-clinic) |
| ↳ actor.id in clinic.receptionistIds | 13: [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay); [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit); … | 2: [Вся сумма сразу — счёт оплачен](scenarios.md#sc-inv-pay-full); [Регистратура другого филиала оплату не принимает](scenarios.md#sc-inv-pay-other-clinic) |
| ↳ actor.id in clinic.managerIds | 1: [Вся сумма сразу — счёт оплачен](scenarios.md#sc-inv-pay-full) | 1: [Регистратура другого филиала оплату не принимает](scenarios.md#sc-inv-pay-other-clinic) |
| input.method \!= 'Insurance' | 13: [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay); [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit); … | 1: [Страховкой — отдельной командой, с полисом](scenarios.md#sc-inv-pay-insurance-method) |
| withinChange | 9: [Переплата до 100 ₽ наличными — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change); [Переплата до 100 ₽ картой — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change-card); … | 4: [Больше остатка заплатить нельзя](scenarios.md#sc-inv-overpay); [Переплата наличными больше 100 ₽ — отказ](scenarios.md#sc-inv-overpay-limit); … |
| coversRest | 5: [Переплата до 100 ₽ наличными — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change); [Переплата до 100 ₽ картой — сдача, в учёт идёт остаток](scenarios.md#sc-inv-pay-change-card); … | 4: [Оплата по частям с отказом посередине — счёт оплачен, шаг 1](scenarios.md#sc-inv-pay-flow.1); [Оплата в 1 копейку принимается — счёт частично оплачен](scenarios.md#sc-inv-pay-min); … |
| иначе | 4: [Оплата по частям с отказом посередине — счёт оплачен, шаг 1](scenarios.md#sc-inv-pay-flow.1); [Оплата в 1 копейку принимается — счёт частично оплачен](scenarios.md#sc-inv-pay-min); … | не требуется |

</details>

<a id="paybyinsurance"></a>

#### Оплатить страховкой · `PayByInsurance`

Оплата страховкой: страховая подтверждает сумму покрытия, остаток платит владелец.

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/invoices/{id}/pay-by-insurance`](api.md#op-paybyinsurance).
- **Параметры:**
   - *номер полиса* (строка; без пробелов по краям): не пусто — иначе [PolicyEmpty](#policyempty)
   - *сумма покрытия, коп.* (целое, единица kopeck): не меньше 1 — иначе [AmountInvalid](#amountinvalid)
- **Когда:** «выставлен», «частично оплачен».
- **Отказ по статусу:** «оплачен» — [AlreadyPaid](#alreadypaid); «отменён», «возвращён» — [InvoiceClosed](#invoiceclosed) (конечные).
- **Проверки:**
   1. [регистратура или управляющий филиала](#rule-invoice-clinicdesk) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-invoice-paybyinsurance-guard-notclinicstaff)
   2. `страховой полис` не указан — иначе [InsuranceAlreadyUsed](#insurancealreadyused) · [Сценарии](#evidence-invoice-paybyinsurance-guard-insurancealreadyused)
   3. `оплачено, коп.` + *сумма покрытия, коп.* ≤ `сумма, коп.` — иначе [Overpayment](#overpayment) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-invoice-paybyinsurance-guard-overpayment)
   4. insuranceCovers(self, *номер полиса*, *сумма покрытия, коп.*) — иначе [InsuranceDenied](#insurancedenied) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-invoice-paybyinsurance-guard-insurancedenied)
- **Варианты** (первый подходящий):
   1. если `оплачено, коп.` + *сумма покрытия, коп.* = `сумма, коп.` → «оплачен»: `оплачено, коп.` ← `оплачено, коп.` + *сумма покрытия, коп.*; `платежи` ← `платежи` + {{method: «Insurance», amount: *сумма покрытия, коп.*, paidAt: now}}; `страховой полис` ← *номер полиса*; события: [Оплата страховкой](#insurancepaymentreceived), [Счёт оплачен](#invoicepaid)
   2. иначе → «частично оплачен»: `оплачено, коп.` ← `оплачено, коп.` + *сумма покрытия, коп.*; `платежи` ← `платежи` + {{method: «Insurance», amount: *сумма покрытия, коп.*, paidAt: now}}; `страховой полис` ← *номер полиса*; события: [Оплата страховкой](#insurancepaymentreceived)
- **Где это видно:**
   - переходы: [выставлен → оплачен](#invoice-states "fsm-Invoice-edge-2"), [выставлен → частично оплачен](#invoice-states "fsm-Invoice-edge-3"), [частично оплачен → оплачен](#invoice-states "fsm-Invoice-edge-7")
   - колонки: [`invoice.paid`](schema.md#t-invoice "erc-invoice-paid"), [`invoice_payments.method`](schema.md#t-invoice_payments "erc-invoice_payments-method"), [`invoice_payments.amount`](schema.md#t-invoice_payments "erc-invoice_payments-amount"), [`invoice_payments.paid_at`](schema.md#t-invoice_payments "erc-invoice_payments-paid_at"), [`invoice.insurance_policy`](schema.md#t-invoice "erc-invoice-insurance_policy"), [`invoice.status`](schema.md#t-invoice "erc-invoice-status")
   - код вне модели (указан в `profile.yaml`): `go/impl/effects.go` — спрашивает страховую, покрывает ли полис сумму; данные не меняет
- **Примеры:** [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance) · [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole) · [После оплаты картой страховая покрывает часть остатка — счёт остаётся частично оплаченным](scenarios.md#sc-inv-insurance-second-part) · [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full) · [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck)
- **Отказы:** [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied) (InsuranceDenied) · [Страховку по счёту применяют один раз](scenarios.md#sc-inv-insurance-twice) (InsuranceAlreadyUsed) · [Страховкой — не больше остатка](scenarios.md#sc-inv-insurance-overpay) (Overpayment) · [Оплаченный счёт страховкой не оплачивают](scenarios.md#sc-inv-insurance-paid) (AlreadyPaid) · [Страховая оплата — только с номером полиса](scenarios.md#sc-inv-insurance-policy-empty) (PolicyEmpty) · [Страховую оплату на 0 ₽ не принимают](scenarios.md#sc-inv-insurance-zero) (AmountInvalid) · [Страховую оплату проводит регистратура своего филиала](scenarios.md#sc-inv-insurance-other-clinic) (NotClinicStaff)

<details class="check-examples op-tables" id="op-tables-invoice-paybyinsurance"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Счёт
- **По модели не видно:** внешнее правило insuranceCovers

<details><summary><code>invoice</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-invoice "erc-invoice-status"), [`paid`](schema.md#t-invoice "erc-invoice-paid"), [`insurance_policy`](schema.md#t-invoice "erc-invoice-insurance_policy")
- [вся таблица](schema.md#t-invoice)

</details>

<details><summary><code>invoice_payments</code> — пишет</summary>

- пишет: [`method`](schema.md#t-invoice_payments "erc-invoice_payments-method"), [`amount`](schema.md#t-invoice_payments "erc-invoice_payments-amount"), [`paid_at`](schema.md#t-invoice_payments "erc-invoice_payments-paid_at")
- ссылается: [`invoice_id`](schema.md#t-invoice_payments "erc-invoice_payments-invoice_id") → `invoice`
- [вся таблица](schema.md#t-invoice_payments)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 6</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-invoice-paybyinsurance-guard-policynumber-policyempty"></a><a id="evidence-invoice-paybyinsurance-guard-0"></a>**policyNumber · nonEmpty → PolicyEmpty**
  - **Условие выполнено · 10**
    - [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance)
    - [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied)
    - [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full)
    - [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck)
    - [Страховую оплату проводит регистратура своего филиала](scenarios.md#sc-inv-insurance-other-clinic)
    - [Страховкой — не больше остатка](scenarios.md#sc-inv-insurance-overpay)
    - [После оплаты картой страховая покрывает часть остатка — счёт остаётся частично оплаченным](scenarios.md#sc-inv-insurance-second-part)
    - [Страховку по счёту применяют один раз](scenarios.md#sc-inv-insurance-twice)
    - [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole)
    - [Страховую оплату на 0 ₽ не принимают](scenarios.md#sc-inv-insurance-zero)
  - **Отказ на этом условии · 1**
    - [Страховая оплата — только с номером полиса](scenarios.md#sc-inv-insurance-policy-empty)
- <a id="evidence-invoice-paybyinsurance-guard-amount-amountinvalid"></a><a id="evidence-invoice-paybyinsurance-guard-1"></a>**amount · atLeast → AmountInvalid**
  - **Условие выполнено · 9**
    - [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance)
    - [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied)
    - [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full)
    - [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck)
    - [Страховую оплату проводит регистратура своего филиала](scenarios.md#sc-inv-insurance-other-clinic)
    - [Страховкой — не больше остатка](scenarios.md#sc-inv-insurance-overpay)
    - [После оплаты картой страховая покрывает часть остатка — счёт остаётся частично оплаченным](scenarios.md#sc-inv-insurance-second-part)
    - [Страховку по счёту применяют один раз](scenarios.md#sc-inv-insurance-twice)
    - [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole)
  - **Отказ на этом условии · 1**
    - [Страховую оплату на 0 ₽ не принимают](scenarios.md#sc-inv-insurance-zero)
- <a id="evidence-invoice-paybyinsurance-guard-notclinicstaff"></a><a id="evidence-invoice-paybyinsurance-guard-2"></a>**clinicDesk → NotClinicStaff**
  - **Условие выполнено · 8**
    - [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance)
    - [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied)
    - [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full)
    - [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck)
    - [Страховкой — не больше остатка](scenarios.md#sc-inv-insurance-overpay)
    - [После оплаты картой страховая покрывает часть остатка — счёт остаётся частично оплаченным](scenarios.md#sc-inv-insurance-second-part)
    - [Страховку по счёту применяют один раз](scenarios.md#sc-inv-insurance-twice)
    - [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole)
  - **Отказ на этом условии · 1**
    - [Страховую оплату проводит регистратура своего филиала](scenarios.md#sc-inv-insurance-other-clinic)
- <a id="evidence-invoice-paybyinsurance-guard-insurancealreadyused"></a><a id="evidence-invoice-paybyinsurance-guard-3"></a>**\!has(self.insurancePolicy) → InsuranceAlreadyUsed**
  - **Условие выполнено · 7**
    - [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance)
    - [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied)
    - [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full)
    - [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck)
    - [Страховкой — не больше остатка](scenarios.md#sc-inv-insurance-overpay)
    - [После оплаты картой страховая покрывает часть остатка — счёт остаётся частично оплаченным](scenarios.md#sc-inv-insurance-second-part)
    - [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole)
  - **Отказ на этом условии · 1**
    - [Страховку по счёту применяют один раз](scenarios.md#sc-inv-insurance-twice)
- <a id="evidence-invoice-paybyinsurance-guard-overpayment"></a><a id="evidence-invoice-paybyinsurance-guard-4"></a>**self.paid + input.amount &lt;= self.total → Overpayment**
  - **Условие выполнено · 6**
    - [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance)
    - [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied)
    - [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full)
    - [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck)
    - [После оплаты картой страховая покрывает часть остатка — счёт остаётся частично оплаченным](scenarios.md#sc-inv-insurance-second-part)
    - [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole)
  - **Отказ на этом условии · 1**
    - [Страховкой — не больше остатка](scenarios.md#sc-inv-insurance-overpay)
- <a id="evidence-invoice-paybyinsurance-guard-insurancedenied"></a><a id="evidence-invoice-paybyinsurance-guard-5"></a>**insuranceCovers(self, input.policyNumber, input.amount) → InsuranceDenied**
  - **Условие выполнено · 5**
    - [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance)
    - [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full)
    - [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck)
    - [После оплаты картой страховая покрывает часть остатка — счёт остаётся частично оплаченным](scenarios.md#sc-inv-insurance-second-part)
    - [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole)
  - **Отказ на этом условии · 1**
    - [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied)

</details>

<details class="check-examples"><summary>Исходы условий · 11, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.policyNumber) &gt; 0 | 10: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied); … | 1: [Страховая оплата — только с номером полиса](scenarios.md#sc-inv-insurance-policy-empty) |
| input.amount &gt;= 1 | 9: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied); … | 1: [Страховую оплату на 0 ₽ не принимают](scenarios.md#sc-inv-insurance-zero) |
| clinicDesk | 8: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied); … | 1: [Страховую оплату проводит регистратура своего филиала](scenarios.md#sc-inv-insurance-other-clinic) |
| ↳ actor.id in clinic.receptionistIds | 8: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied); … | 1: [Страховую оплату проводит регистратура своего филиала](scenarios.md#sc-inv-insurance-other-clinic) |
| ↳ actor.id in clinic.managerIds | — | 1: [Страховую оплату проводит регистратура своего филиала](scenarios.md#sc-inv-insurance-other-clinic) |
| \!has(self.insurancePolicy) | 7: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied); … | 1: [Страховку по счёту применяют один раз](scenarios.md#sc-inv-insurance-twice) |
| ↳ has(self.insurancePolicy) | 1: [Страховку по счёту применяют один раз](scenarios.md#sc-inv-insurance-twice) | 7: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied); … |
| self.paid + input.amount &lt;= self.total | 6: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied); … | 1: [Страховкой — не больше остатка](scenarios.md#sc-inv-insurance-overpay) |
| insuranceCovers(self, input.policyNumber, input.amount) | 5: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full); … | 1: [Страховая не подтвердила сумму — платежа нет](scenarios.md#sc-inv-insurance-denied) |
| self.paid + input.amount == self.total | 2: [Страховая покрывает остаток — счёт оплачен](scenarios.md#sc-inv-insurance-full); [Страховая покрывает весь счёт — он сразу оплачен](scenarios.md#sc-inv-insurance-whole) | 3: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck); … |
| иначе | 3: [Страховая покрывает часть — остаток платит владелец](scenarios.md#sc-inv-insurance); [Страховая может покрыть и одну копейку](scenarios.md#sc-inv-insurance-one-kopeck); … | не требуется |

</details>

<a id="cancelinvoice"></a>

#### Отменить счёт · `CancelInvoice`

Отменить неоплаченный счёт — управляющий филиала.

- **Кто:** управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/invoices/{id}/cancel`](api.md#op-cancelinvoice).
- **Параметры:**
   - *причина* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Когда:** «выставлен» → «отменён».
- **Отказ по статусу:** «частично оплачен» — [HasPayments](#haspayments); «оплачен» — [HasPayments](#haspayments); «отменён», «возвращён» — [InvoiceClosed](#invoiceclosed) (конечные).
- **Проверки:**
   1. [управляющий филиала](#rule-invoice-clinicmanager) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-invoice-cancelinvoice-guard-notclinicstaff)
- **Меняет:** `причина отмены` ← *причина*.
- **События:** [Счёт отменён](#invoicecancelled).
- **Где это видно:**
   - переходы: [выставлен → отменён](#invoice-states "fsm-Invoice-edge-4")
   - колонки: [`invoice.cancel_reason`](schema.md#t-invoice "erc-invoice-cancel_reason"), [`invoice.status`](schema.md#t-invoice "erc-invoice-status")
- **Примеры:** [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel)
- **Отказы:** [Счёт с платежами не отменяют](scenarios.md#sc-inv-cancel-partly-paid) (HasPayments) · [Оплаченный счёт не отменяют — только возврат](scenarios.md#sc-inv-cancel-paid) (HasPayments) · [Управляющий другого филиала счёт не отменит](scenarios.md#sc-inv-cancel-other-clinic) (NotClinicStaff) · [Счёт отменяют только с причиной](scenarios.md#sc-inv-cancel-reason-empty) (ReasonEmpty)

<details class="check-examples op-tables" id="op-tables-invoice-cancelinvoice"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Счёт

<details><summary><code>invoice</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-invoice "erc-invoice-status"), [`cancel_reason`](schema.md#t-invoice "erc-invoice-cancel_reason")
- [вся таблица](schema.md#t-invoice)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-invoice-cancelinvoice-guard-reason-reasonempty"></a><a id="evidence-invoice-cancelinvoice-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 2**
    - [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel)
    - [Управляющий другого филиала счёт не отменит](scenarios.md#sc-inv-cancel-other-clinic)
  - **Отказ на этом условии · 1**
    - [Счёт отменяют только с причиной](scenarios.md#sc-inv-cancel-reason-empty)
- <a id="evidence-invoice-cancelinvoice-guard-notclinicstaff"></a><a id="evidence-invoice-cancelinvoice-guard-1"></a>**clinicManager → NotClinicStaff**
  - **Условие выполнено · 1**
    - [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel)
  - **Отказ на этом условии · 1**
    - [Управляющий другого филиала счёт не отменит](scenarios.md#sc-inv-cancel-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 2: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel); [Управляющий другого филиала счёт не отменит](scenarios.md#sc-inv-cancel-other-clinic) | 1: [Счёт отменяют только с причиной](scenarios.md#sc-inv-cancel-reason-empty) |
| clinicManager | 1: [Управляющий отменяет неоплаченный счёт](scenarios.md#sc-inv-cancel) | 1: [Управляющий другого филиала счёт не отменит](scenarios.md#sc-inv-cancel-other-clinic) |

</details>

<a id="refund"></a>

#### Вернуть оплату · `Refund`

Вернуть всё оплаченное (только целиком) — управляющий филиала.

- **Кто:** управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/invoices/{id}/refund`](api.md#op-refund).
- **Параметры:**
   - *причина* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Когда:** «оплачен», «частично оплачен» → «возвращён».
- **Отказ по статусу:** «выставлен» — [NothingToRefund](#nothingtorefund); «отменён», «возвращён» — [InvoiceClosed](#invoiceclosed) (конечные).
- **Проверки:**
   1. [управляющий филиала](#rule-invoice-clinicmanager) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-invoice-refund-guard-notclinicstaff)
- **Меняет:** `причина возврата` ← *причина*.
- **События:** [Оплата возвращена](#invoicerefunded).
- **Где это видно:**
   - переходы: [частично оплачен → возвращён](#invoice-states "fsm-Invoice-edge-9"), [оплачен → возвращён](#invoice-states "fsm-Invoice-edge-10")
   - колонки: [`invoice.refund_reason`](schema.md#t-invoice "erc-invoice-refund_reason"), [`invoice.status`](schema.md#t-invoice "erc-invoice-status")
- **Примеры:** [Возврат оплаченного счёта — целиком](scenarios.md#sc-inv-refund) · [Частично оплаченный — возвращается всё оплаченное](scenarios.md#sc-inv-refund-partly-paid)
- **Отказы:** [Возврат без причины — отказ](scenarios.md#sc-inv-refund-empty-reason) (ReasonEmpty) · [Без платежей возвращать нечего](scenarios.md#sc-inv-refund-unpaid) (NothingToRefund) · [Управляющий другого филиала возврат не делает](scenarios.md#sc-inv-refund-other-clinic) (NotClinicStaff)

<details class="check-examples op-tables" id="op-tables-invoice-refund"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Счёт

<details><summary><code>invoice</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-invoice "erc-invoice-status"), [`refund_reason`](schema.md#t-invoice "erc-invoice-refund_reason")
- [вся таблица](schema.md#t-invoice)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-invoice-refund-guard-reason-reasonempty"></a><a id="evidence-invoice-refund-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 3**
    - [Возврат оплаченного счёта — целиком](scenarios.md#sc-inv-refund)
    - [Управляющий другого филиала возврат не делает](scenarios.md#sc-inv-refund-other-clinic)
    - [Частично оплаченный — возвращается всё оплаченное](scenarios.md#sc-inv-refund-partly-paid)
  - **Отказ на этом условии · 1**
    - [Возврат без причины — отказ](scenarios.md#sc-inv-refund-empty-reason)
- <a id="evidence-invoice-refund-guard-notclinicstaff"></a><a id="evidence-invoice-refund-guard-1"></a>**clinicManager → NotClinicStaff**
  - **Условие выполнено · 2**
    - [Возврат оплаченного счёта — целиком](scenarios.md#sc-inv-refund)
    - [Частично оплаченный — возвращается всё оплаченное](scenarios.md#sc-inv-refund-partly-paid)
  - **Отказ на этом условии · 1**
    - [Управляющий другого филиала возврат не делает](scenarios.md#sc-inv-refund-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 3: [Возврат оплаченного счёта — целиком](scenarios.md#sc-inv-refund); [Управляющий другого филиала возврат не делает](scenarios.md#sc-inv-refund-other-clinic); … | 1: [Возврат без причины — отказ](scenarios.md#sc-inv-refund-empty-reason) |
| clinicManager | 2: [Возврат оплаченного счёта — целиком](scenarios.md#sc-inv-refund); [Частично оплаченный — возвращается всё оплаченное](scenarios.md#sc-inv-refund-partly-paid) | 1: [Управляющий другого филиала возврат не делает](scenarios.md#sc-inv-refund-other-clinic) |

</details>

<a id="invoice-views"></a>

### 8.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="invoicesofowner"></a>

#### Мои счета · `InvoicesOfOwner`

Счета владельца, последние первыми: ему в приложении — все, регистратуре и управляющему — счета своего филиала.

- **Кто:** владелец питомца, администратор регистратуры, управляющий филиалом.
- **Параметры:** *ownerId* (строка).
- **Проверки:**
   1. **роль того, кто выполняет** ≠ «владелец питомца» **или** *ownerId* = **тот, кто выполняет** — иначе [NotYourRecord](#notyourrecord) · [Сценарии](#evidence-invoice-invoicesofowner-guard-notyourrecord)
- **Показывает:** счёт, где `владелец` = *ownerId* **и** [свой счёт или регистратура и управляющий филиала](#rule-invoice-cansee).
- **Порядок:** `выставлен` по убыванию, `счёт`.
- **Страницами:** по 20 (не больше 100), следующая — после последней записи.
- **Примеры:** [Владелец видит свои счета — последние первыми](scenarios.md#sc-inv-of-owner) · [Регистратура видит у владельца только счета своего филиала](scenarios.md#sc-inv-of-owner-staff) · [Счета можно упорядочить по сумме — крупные первыми](scenarios.md#sc-inv-of-owner-by-sum)
- **Отказы:** [Чужие счета владелец не видит](scenarios.md#sc-inv-of-owner-other) (NotYourRecord)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-invoice-invoicesofowner-guard-notyourrecord"></a><a id="evidence-invoice-invoicesofowner-guard-0"></a>**actor.role \!= 'Owner' \|\| input.ownerId == actor.id → NotYourRecord**
  - **Условие выполнено · 3**
    - [Владелец видит свои счета — последние первыми](scenarios.md#sc-inv-of-owner)
    - [Счета можно упорядочить по сумме — крупные первыми](scenarios.md#sc-inv-of-owner-by-sum)
    - [Регистратура видит у владельца только счета своего филиала](scenarios.md#sc-inv-of-owner-staff)
  - **Отказ на этом условии · 1**
    - [Чужие счета владелец не видит](scenarios.md#sc-inv-of-owner-other)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.role \!= 'Owner' \|\| input.ownerId == actor.id | 3: [Владелец видит свои счета — последние первыми](scenarios.md#sc-inv-of-owner); [Счета можно упорядочить по сумме — крупные первыми](scenarios.md#sc-inv-of-owner-by-sum); … | 1: [Чужие счета владелец не видит](scenarios.md#sc-inv-of-owner-other) |
| ↳ actor.role \!= 'Owner' | 1: [Регистратура видит у владельца только счета своего филиала](scenarios.md#sc-inv-of-owner-staff) | 3: [Владелец видит свои счета — последние первыми](scenarios.md#sc-inv-of-owner); [Счета можно упорядочить по сумме — крупные первыми](scenarios.md#sc-inv-of-owner-by-sum); … |
| ↳ input.ownerId == actor.id | 2: [Владелец видит свои счета — последние первыми](scenarios.md#sc-inv-of-owner); [Счета можно упорядочить по сумме — крупные первыми](scenarios.md#sc-inv-of-owner-by-sum) | 1: [Чужие счета владелец не видит](scenarios.md#sc-inv-of-owner-other) |

</details>

<a id="unpaidinvoices"></a>

#### К оплате · `UnpaidInvoices`

Неоплаченные счета филиала — для его регистратуры и управляющего.

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Параметры:** *clinicId* (ссылка: филиал).
- **Проверки:**
   1. [регистратура или управляющий филиала](#rule-invoice-clinicdesk) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-invoice-unpaidinvoices-guard-notclinicstaff)
- **Показывает:** счёт, где `филиал` = *clinicId* **и** `статус` ∈ {«выставлен», «частично оплачен»}.
- **Порядок:** `выставлен`, `счёт`.
- **Счётчик:** сколько записей подходит.
- **Примеры:** [Неоплаченные счета филиала](scenarios.md#sc-inv-unpaid)
- **Отказы:** [Неоплаченные счета чужого филиала регистратура не видит](scenarios.md#sc-inv-unpaid-other-clinic) (NotClinicStaff)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-invoice-unpaidinvoices-guard-notclinicstaff"></a><a id="evidence-invoice-unpaidinvoices-guard-0"></a>**clinicDesk → NotClinicStaff**
  - **Условие выполнено · 1**
    - [Неоплаченные счета филиала](scenarios.md#sc-inv-unpaid)
  - **Отказ на этом условии · 1**
    - [Неоплаченные счета чужого филиала регистратура не видит](scenarios.md#sc-inv-unpaid-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicDesk | 1: [Неоплаченные счета филиала](scenarios.md#sc-inv-unpaid) | 1: [Неоплаченные счета чужого филиала регистратура не видит](scenarios.md#sc-inv-unpaid-other-clinic) |
| ↳ actor.id in clinic.receptionistIds | 1: [Неоплаченные счета филиала](scenarios.md#sc-inv-unpaid) | 1: [Неоплаченные счета чужого филиала регистратура не видит](scenarios.md#sc-inv-unpaid-other-clinic) |
| ↳ actor.id in clinic.managerIds | — | 1: [Неоплаченные счета чужого филиала регистратура не видит](scenarios.md#sc-inv-unpaid-other-clinic) |

</details>

<a id="clinicrevenue"></a>

#### Выручка филиала по месяцам · `ClinicRevenue`

Выручка филиала — его управляющему и администратору сети.

- **Кто:** управляющий филиалом, администратор сети.
- **Параметры:** *clinicId* (ссылка: филиал).
- **Проверки:**
   1. **роль того, кто выполняет** = «администратор сети» **или** [управляющий филиала](#rule-invoice-clinicmanager) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-invoice-clinicrevenue-guard-notclinicstaff)
- **Показывает:** счёт, где `филиал` = *clinicId* **и** `статус` ∈ {«выставлен», «частично оплачен», «оплачен»}.
- **Порядок:** `счёт`.
- **Сводка** (Выручка за месяц) — группы:
   - месяц `month` ← месяц: `выставлен`

   Итоги по группе:
   - счетов `invoices` ← сколько записей
   - выставлено, коп. `billed` ← сумма `сумма, коп.`
   - оплачено, коп. `collected` ← сумма `оплачено, коп.`
- **Примеры:** [Выручка филиала по месяцам](scenarios.md#sc-inv-revenue) · [Администратор сети видит выручку любого филиала](scenarios.md#sc-inv-revenue-admin)
- **Отказы:** [Выручку чужого филиала управляющий не видит](scenarios.md#sc-inv-revenue-other-clinic) (NotClinicStaff)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-invoice-clinicrevenue-guard-notclinicstaff"></a><a id="evidence-invoice-clinicrevenue-guard-0"></a>**actor.role == 'Admin' \|\| clinicManager → NotClinicStaff**
  - **Условие выполнено · 2**
    - [Выручка филиала по месяцам](scenarios.md#sc-inv-revenue)
    - [Администратор сети видит выручку любого филиала](scenarios.md#sc-inv-revenue-admin)
  - **Отказ на этом условии · 1**
    - [Выручку чужого филиала управляющий не видит](scenarios.md#sc-inv-revenue-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.role == 'Admin' \|\| clinicManager | 2: [Выручка филиала по месяцам](scenarios.md#sc-inv-revenue); [Администратор сети видит выручку любого филиала](scenarios.md#sc-inv-revenue-admin) | 1: [Выручку чужого филиала управляющий не видит](scenarios.md#sc-inv-revenue-other-clinic) |
| ↳ actor.role == 'Admin' | 1: [Администратор сети видит выручку любого филиала](scenarios.md#sc-inv-revenue-admin) | 2: [Выручка филиала по месяцам](scenarios.md#sc-inv-revenue); [Выручку чужого филиала управляющий не видит](scenarios.md#sc-inv-revenue-other-clinic) |
| ↳ clinicManager | 1: [Выручка филиала по месяцам](scenarios.md#sc-inv-revenue) | 1: [Выручку чужого филиала управляющий не видит](scenarios.md#sc-inv-revenue-other-clinic) |

</details>

<a id="invoice-invariants"></a>

### 8.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| `сумма, коп.` = сумма `цена, коп.` по `строки` | `inv-total` |
| `оплачено, коп.` = сумма `сумма, коп.` по `платежи` | `inv-paid` |
| `оплачено, коп.` ≤ `сумма, коп.` | `inv-no-overpay` |
| не (`статус` ∈ {«выставлен», «отменён»}) **или** `оплачено, коп.` = 0 | `inv-issued-unpaid` |
| `статус` ≠ «частично оплачен» **или** (`оплачено, коп.` > 0 **и** `оплачено, коп.` < `сумма, коп.`) | `inv-partial` |
| `статус` ≠ «оплачен» **или** `оплачено, коп.` = `сумма, коп.` | `inv-paid-full` |
| (`статус` = «отменён») ⇔ (`причина отмены` указан) | `inv-cancel-reason` |
| (`статус` = «возвращён») ⇔ (`причина возврата` указан) | `inv-refund-reason` |

<a id="invoice-fields"></a>

### 8.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| счёт | `id` | строка, **внешний идентификатор** (UUID) — выдаётся при создании |  |
| номер | `number` | строка, **номер** по шаблону `СЧ-{yyyy}-{seq:5}` — выдаётся при создании, **уникально** (иначе [InvoiceNumberTaken](#invoicenumbertaken)) |  |
| приём | `visitId` | ссылка: приём |  |
| филиал | `clinicId` | ссылка: филиал |  |
| питомец | `petId` | ссылка: питомец |  |
| владелец | `ownerId` | ссылка: владелец |  |
| строки | `lines` | список: Строка счёта |  |
| сумма, коп. | `total` | целое, единица kopeck |  |
| оплачено, коп. | `paid` | целое, единица kopeck |  |
| платежи | `payments` | список: Платёж |  |
| выставлен | `issuedAt` | момент (дата и время) |  |
| страховой полис | `insurancePolicy` | строка, необязательное |  |
| причина отмены | `cancelReason` | строка, необязательное |  |
| причина возврата | `refundReason` | строка, необязательное |  |

<a id="invoice-derived"></a>

### 8.8. Вычисляемые поля

| Поле | В коде | Как считается |
| --- | --- | --- |
| к оплате, коп. | `remaining` | `сумма, коп.` − `оплачено, коп.` |

[↑ к содержанию](#содержание)

<a id="drugbatch"></a>

## 9. Партия препарата · `DrugBatch`

Партия препарата: номер, срок годности и остаток. В последний день срока ещё годна, на следующий — нет.

**Хранение** — [`drug_batch`](schema.md#t-drug_batch)

Статус — `статус`: начальный «в наличии».

<a id="read-drugbatch"></a>

**Кто видит по id:** администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети; условие: [персонал филиала](#rule-drugbatch-clinicteam). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Врач филиала видит партию](scenarios.md#sc-stock-read-batch-vet) · [Медсестра филиала видит партию](scenarios.md#sc-stock-read-batch-nurse) · [Регистратура филиала видит партию](scenarios.md#sc-stock-read-batch-receptionist) · [Управляющий филиала видит партию](scenarios.md#sc-stock-read-batch-manager) · [Администратор сети видит партию](scenarios.md#sc-stock-read-batch-admin) · [Врач другого филиала не видит партию](scenarios.md#sc-stock-read-batch-stranger) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drugbatch-readguard"></a><a id="evidence-drugbatch-readguard-0"></a>**clinicTeam → NotFound**
  - **Условие выполнено · 5**
    - [Администратор сети видит партию](scenarios.md#sc-stock-read-batch-admin)
    - [Управляющий филиала видит партию](scenarios.md#sc-stock-read-batch-manager)
    - [Медсестра филиала видит партию](scenarios.md#sc-stock-read-batch-nurse)
    - [Регистратура филиала видит партию](scenarios.md#sc-stock-read-batch-receptionist)
    - [Врач филиала видит партию](scenarios.md#sc-stock-read-batch-vet)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала не видит партию](scenarios.md#sc-stock-read-batch-stranger)

</details>

<details class="check-examples"><summary>Исходы условий · 17</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicTeam | 5: [Администратор сети видит партию](scenarios.md#sc-stock-read-batch-admin); [Управляющий филиала видит партию](scenarios.md#sc-stock-read-batch-manager); … | 1: [Врач другого филиала не видит партию](scenarios.md#sc-stock-read-batch-stranger) |
| ↳ actor.role == 'Admin' | 1: [Администратор сети видит партию](scenarios.md#sc-stock-read-batch-admin) | 5: [Управляющий филиала видит партию](scenarios.md#sc-stock-read-batch-manager); [Медсестра филиала видит партию](scenarios.md#sc-stock-read-batch-nurse); … |
| ↳ actor.id in clinic.vetIds | 1: [Врач филиала видит партию](scenarios.md#sc-stock-read-batch-vet) | 4: [Управляющий филиала видит партию](scenarios.md#sc-stock-read-batch-manager); [Медсестра филиала видит партию](scenarios.md#sc-stock-read-batch-nurse); … |
| ↳ actor.id in clinic.nurseIds | 1: [Медсестра филиала видит партию](scenarios.md#sc-stock-read-batch-nurse) | 3: [Управляющий филиала видит партию](scenarios.md#sc-stock-read-batch-manager); [Регистратура филиала видит партию](scenarios.md#sc-stock-read-batch-receptionist); … |
| ↳ actor.id in clinic.receptionistIds | 1: [Регистратура филиала видит партию](scenarios.md#sc-stock-read-batch-receptionist) | 2: [Управляющий филиала видит партию](scenarios.md#sc-stock-read-batch-manager); [Врач другого филиала не видит партию](scenarios.md#sc-stock-read-batch-stranger) |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала видит партию](scenarios.md#sc-stock-read-batch-manager) | 1: [Врач другого филиала не видит партию](scenarios.md#sc-stock-read-batch-stranger) |
| self.left &gt;= 0 && self.left &lt;= self.received | 25: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |
| ↳ self.left &gt;= 0 | 25: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |
| ↳ self.left &lt;= self.received | 25: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |
| self.status \!= 'InStock' \|\| self.left &gt; 0 | 25: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |
| ↳ self.status \!= 'InStock' | 10: [На следующий день после срока партия просрочена, управляющий получает уведомление](scenarios.md#sc-stock-expire); [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all); … | 18: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … |
| ↳ self.left &gt; 0 | 18: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |
| \!(self.status in \['Exhausted', 'WrittenOff'\]) \|\| self.left == 0 | 25: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |
| ↳ \!(self.status in \['Exhausted', 'WrittenOff'\] | 20: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 7: [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all); [Последнюю ампулу получает первый приём, второму — отказ, шаг 1](scenarios.md#sc-stock-give-last-ampoule.1); … |
| ↳ ↳ self.status in \['Exhausted', 'WrittenOff'\] | 7: [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all); [Последнюю ампулу получает первый приём, второму — отказ, шаг 1](scenarios.md#sc-stock-give-last-ampoule.1); … | 20: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … |
| ↳ self.left == 0 | 7: [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all); [Последнюю ампулу получает первый приём, второму — отказ, шаг 1](scenarios.md#sc-stock-give-last-ampoule.1); … | не требуется |
| self.status == 'WrittenOff') == (has(self.writeOffReason) && has(self.writtenOff) | 25: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

**Не повторяется:** `препарат на складе` + `номер партии`; иначе — [BatchAlreadyReceived](#batchalreadyreceived).

<a id="drugbatch-states"></a>

### 9.1. Статусы

**Создание:** [Филиал: Принять партию](#receivedrug) (создаёт другой агрегат) → «в наличии». Объявленный начальный статус (`@initial`) — «в наличии».

```mermaid
stateDiagram-v2
  %% specscript:status DrugBatch
  state "в наличии" as InStock
  state "израсходована" as Exhausted
  state "просрочена" as Expired
  state "списана" as WrittenOff
  [*] --> InStock: Филиал: Принять партию
  InStock --> Exhausted: Взять из партии
  InStock --> Expired: Отметить просрочку партии
  InStock --> WrittenOff: Списать партию
  Exhausted --> InStock: Вернуть в партию
  Exhausted --> Expired: Вернуть в партию
  Expired --> WrittenOff: Списать партию
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Филиал: Принять партию](#receivedrug) (создаёт другой агрегат) | — | в наличии | сценариев: 4 · [примеры](#transition-drugbatch-create-clinic-receivedrug-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| в наличии | [Взять из партии](#dispensedrug) (ветка 1) | *quantity* = `остаток` | израсходована | сценариев: 4 · [примеры](#transition-drugbatch-instock-dispensedrug-exhausted) |
| в наличии | [Отметить просрочку партии](#expirebatch) | — | просрочена | сценариев: 1 · [примеры](#transition-drugbatch-instock-expirebatch-else) |
| в наличии | [Списать партию](#writeoffbatch) | — | списана | сценариев: 1 · [примеры](#transition-drugbatch-instock-writeoffbatch-else) |
| израсходована | [Вернуть в партию](#takebackdrug) (ветка 1) | `статус` = «израсходована» **и** [срок годности не прошёл](#rule-drugbatch-fresh) | в наличии | сценариев: 2 · [примеры](#transition-drugbatch-exhausted-takebackdrug-instock) |
| израсходована | [Вернуть в партию](#takebackdrug) (ветка 2) | `статус` = «израсходована» | просрочена | сценариев: 1 · [примеры](#transition-drugbatch-exhausted-takebackdrug-expired) |
| просрочена | [Списать партию](#writeoffbatch) | — | списана | сценариев: 1 · [примеры](#transition-drugbatch-expired-writeoffbatch-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-drugbatch-create-clinic-receivedrug-else"></a><a id="transition-drugbatch-create-0"></a>Создание → [Филиал: Принять партию](#receivedrug) → «в наличии»: [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first): управляющий филиалом; [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next): администратор регистратуры; [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day): управляющий филиалом; [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most): управляющий филиалом
- <a id="transition-drugbatch-instock-dispensedrug-exhausted"></a><a id="transition-drugbatch-0"></a>«в наличии» → [Взять из партии](#dispensedrug) (ветка 1) → «израсходована»: [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches): вложенный вызов (инициатор — врач); [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches): вложенный вызов (инициатор — врач); [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all): вложенный вызов (инициатор — врач); [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule): [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1) — вложенный вызов (инициатор — врач)
- <a id="transition-drugbatch-instock-expirebatch-else"></a><a id="transition-drugbatch-1"></a>«в наличии» → [Отметить просрочку партии](#expirebatch) → «просрочена»: [На следующий день после срока партия просрочена, управляющий получает уведомление](scenarios.md#sc-stock-expire): система
- <a id="transition-drugbatch-instock-writeoffbatch-else"></a><a id="transition-drugbatch-2"></a>«в наличии» → [Списать партию](#writeoffbatch) → «списана»: [Управляющий списывает испорченную партию с причиной](scenarios.md#sc-stock-write-off-in-stock): управляющий филиалом
- <a id="transition-drugbatch-exhausted-takebackdrug-instock"></a><a id="transition-drugbatch-3"></a>«израсходована» → [Вернуть в партию](#takebackdrug) (ветка 1) → «в наличии»: [Взятое из двух партий вернулось в обе, израсходованная снова в наличии](scenarios.md#sc-stock-remove-two-batches): вложенный вызов (инициатор — врач); [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day): вложенный вызов (инициатор — врач)
- <a id="transition-drugbatch-exhausted-takebackdrug-expired"></a><a id="transition-drugbatch-4"></a>«израсходована» → [Вернуть в партию](#takebackdrug) (ветка 2) → «просрочена»: [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired): вложенный вызов (инициатор — врач)
- <a id="transition-drugbatch-expired-writeoffbatch-else"></a><a id="transition-drugbatch-5"></a>«просрочена» → [Списать партию](#writeoffbatch) → «списана»: [Управляющий списывает просроченную партию](scenarios.md#sc-stock-write-off-expired): управляющий филиалом

</details>

<a id="drugbatch-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «в наличии»; [Филиал: Принять партию](#receivedrug) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «в наличии», «израсходована», «просрочена», «списана».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Вернуть в партию](#takebackdrug), [Отметить просрочку партии](#expirebatch), [Списать партию](#writeoffbatch), [Филиал: Принять партию](#receivedrug): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="drugbatch-matrix"></a>

### 9.2. Что можно в каждом статусе

| Статус | [Взять из партии](#dispensedrug) | [Вернуть в партию](#takebackdrug) | [Отметить просрочку партии](#expirebatch) | [Списать партию](#writeoffbatch) |
| --- | --- | --- | --- | --- |
| в наличии | → израсходована / в наличии | ✓ | → просрочена | → списана |
| израсходована | ✗ BatchExhausted | → в наличии / просрочена | ✗ BatchExhausted | ✗ BatchExhausted |
| просрочена | ✗ BatchAlreadyExpired | ✓ | ✗ BatchAlreadyExpired | → списана |
| списана | ✗ BatchWrittenOff | ✓ | ✗ BatchWrittenOff | ✗ BatchWrittenOff |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="drugbatch-rules"></a>

### 9.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-drugbatch-clinicteam"></a>персонал филиала | `clinicTeam` | (((**роль того, кто выполняет** = «администратор сети» **или** **тот, кто выполняет** ∈ `филиал.врачи`) **или** **тот, кто выполняет** ∈ `филиал.медсёстры`) **или** **тот, кто выполняет** ∈ `филиал.администраторы регистратуры`) **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [кто видит по id](#read-drugbatch) |
| <a id="rule-drugbatch-fresh"></a>срок годности не прошёл | `fresh` | `годна до` ≥ date(now) | [Вернуть в партию](#takebackdrug), [Отметить просрочку партии](#expirebatch) |

<a id="drugbatch-commands"></a>

### 9.4. Команды

<a id="dispensedrug"></a>

#### Взять из партии · `DispenseDrug`

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Препарат на складе: Выдать со склада](#takedrug).
- **Параметры:**
   - *visitId* (строка)
   - *quantity* (число, 2 знака после запятой; хранится целым × 100, единица drugUnit): не меньше 0,01 — иначе [QuantityInvalid](#quantityinvalid)
- **Когда:** «в наличии».
- **Отказ по статусу:** «просрочена» — [BatchAlreadyExpired](#batchalreadyexpired); «списана» — [BatchWrittenOff](#batchwrittenoff); «израсходована» — [BatchExhausted](#batchexhausted).
- **Проверки:**
   1. *quantity* ≤ `остаток` — иначе [NotEnoughDrug](#notenoughdrug) · [Сценарии](#evidence-drugbatch-dispensedrug-guard-notenoughdrug)
- **Варианты** (первый подходящий):
   1. если *quantity* = `остаток` → «израсходована»: `остаток` ← `остаток` − *quantity*; создаёт: выдача из партии в статусе «выдано» (`приём` ← *visitId*, `филиал` ← `филиал`, `препарат на складе` ← `препарат на складе`, `партия` ← `партия`, `количество` ← *quantity*, `выдано` ← now)
   2. иначе → статус не меняется: `остаток` ← `остаток` − *quantity*; создаёт: выдача из партии в статусе «выдано» (`приём` ← *visitId*, `филиал` ← `филиал`, `препарат на складе` ← `препарат на складе`, `партия` ← `партия`, `количество` ← *quantity*, `выдано` ← now)
- **Где это видно:**
   - переходы: [в наличии → израсходована](#drugbatch-states "fsm-DrugBatch-edge-0")
   - колонки: [`drug_batch.left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`drug_batch.status`](schema.md#t-drug_batch "erc-drug_batch-status")
- **Отказы:** [Из израсходованной партии не взять](scenarios.md#sc-stock-dispense-exhausted) (BatchExhausted) · [Из просроченной партии не взять](scenarios.md#sc-stock-dispense-expired) (BatchAlreadyExpired) · [Из списанной партии не взять](scenarios.md#sc-stock-dispense-written-off) (BatchWrittenOff) · [Из партии не взять больше, чем в ней есть](scenarios.md#sc-stock-dispense-too-much) (NotEnoughDrug) · [Из партии не взять ноль](scenarios.md#sc-stock-dispense-zero) (QuantityInvalid)

<details class="check-examples op-tables" id="op-tables-drugbatch-dispensedrug"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Партия препарата

<details><summary><code>drug_batch</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left")
- [вся таблица](schema.md#t-drug_batch)

</details>

<details><summary><code>drug_issue</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-drug_issue "erc-drug_issue-id"), [`status`](schema.md#t-drug_issue "erc-drug_issue-status"), [`visit_id`](schema.md#t-drug_issue "erc-drug_issue-visit_id"), [`clinic_id`](schema.md#t-drug_issue "erc-drug_issue-clinic_id"), [`stock_id`](schema.md#t-drug_issue "erc-drug_issue-stock_id"), [`batch_id`](schema.md#t-drug_issue "erc-drug_issue-batch_id"), [`quantity`](schema.md#t-drug_issue "erc-drug_issue-quantity"), [`issued_at`](schema.md#t-drug_issue "erc-drug_issue-issued_at")
- ссылается: [`batch_id`](schema.md#t-drug_issue "erc-drug_issue-batch_id") → `drug_batch`
- [вся таблица](schema.md#t-drug_issue)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drugbatch-dispensedrug-guard-quantity-quantityinvalid"></a><a id="evidence-drugbatch-dispensedrug-guard-0"></a>**quantity · atLeast → QuantityInvalid**
  - **Условие выполнено · 13**
    - [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down)
    - [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half)
    - [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up)
    - [Из партии не взять больше, чем в ней есть](scenarios.md#sc-stock-dispense-too-much)
    - [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give)
    - [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all)
    - [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1)
    - [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day)
    - [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least)
    - [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches)
    - [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old)
    - [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches)
  - **Отказ на этом условии · 1**
    - [Из партии не взять ноль](scenarios.md#sc-stock-dispense-zero)
- <a id="evidence-drugbatch-dispensedrug-guard-notenoughdrug"></a><a id="evidence-drugbatch-dispensedrug-guard-1"></a>**input.quantity &lt;= self.left → NotEnoughDrug**
  - **Условие выполнено · 12**
    - [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down)
    - [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half)
    - [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up)
    - [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give)
    - [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all)
    - [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1)
    - [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day)
    - [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least)
    - [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches)
    - [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old)
    - [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches)
  - **Отказ на этом условии · 1**
    - [Из партии не взять больше, чем в ней есть](scenarios.md#sc-stock-dispense-too-much)

</details>

<details class="check-examples"><summary>Исходы условий · 4</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.quantity &gt;= 1 | 13: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 1: [Из партии не взять ноль](scenarios.md#sc-stock-dispense-zero) |
| input.quantity &lt;= self.left | 12: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 1: [Из партии не взять больше, чем в ней есть](scenarios.md#sc-stock-dispense-too-much) |
| input.quantity == self.left | 4: [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all); [Последнюю ампулу получает первый приём, второму — отказ, шаг 1](scenarios.md#sc-stock-give-last-ampoule.1); … | 10: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … |
| иначе | 10: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |

</details>

<a id="takebackdrug"></a>

#### Вернуть в партию · `TakeBackDrug`

Препарат убрали с приёма: взятое возвращается в эту же партию.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Выдача из партии: Вернуть выдачу](#returndrug).
- **Параметры:** *quantity* (число, 2 знака после запятой; хранится целым × 100, единица drugUnit).
- **Когда:** «в наличии», «израсходована», «просрочена», «списана».
- **Варианты** (первый подходящий):
   1. если `статус` = «израсходована» **и** [срок годности не прошёл](#rule-drugbatch-fresh) → «в наличии»: `остаток` ← `остаток` + *quantity*
   2. если `статус` = «израсходована» → «просрочена»: `остаток` ← `остаток` + *quantity*; события: [Партия просрочена](#drugbatchexpired)
   3. если `статус` = «списана» **и** `списано` указан → статус не меняется: `списано` ← `списано` + *quantity*
   4. иначе → статус не меняется: `остаток` ← `остаток` + *quantity*
- **Где это видно:**
   - переходы: [израсходована → в наличии](#drugbatch-states "fsm-DrugBatch-edge-3"), [израсходована → просрочена](#drugbatch-states "fsm-DrugBatch-edge-4")
   - колонки: [`drug_batch.left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`drug_batch.status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`drug_batch.written_off`](schema.md#t-drug_batch "erc-drug_batch-written_off")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-drugbatch-takebackdrug"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Партия препарата

<details><summary><code>drug_batch</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`written_off`](schema.md#t-drug_batch "erc-drug_batch-written_off")
- [вся таблица](schema.md#t-drug_batch)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 8, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| self.status == 'Exhausted' && fresh | 2: [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day); [Взятое из двух партий вернулось в обе, израсходованная снова в наличии](scenarios.md#sc-stock-remove-two-batches) | 4: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); … |
| ↳ self.status == 'Exhausted' | 3: [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day); … | 4: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); … |
| ↳ fresh | 2: [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day); [Взятое из двух партий вернулось в обе, израсходованная снова в наличии](scenarios.md#sc-stock-remove-two-batches) | 1: [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired) |
| self.status == 'Exhausted' | 1: [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired) | 4: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); … |
| self.status == 'WrittenOff' && has(self.writtenOff) | 1: [Партию за время приёма списали — возвращённое тоже списано](scenarios.md#sc-stock-remove-written-off) | 3: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); … |
| ↳ self.status == 'WrittenOff' | 1: [Партию за время приёма списали — возвращённое тоже списано](scenarios.md#sc-stock-remove-written-off) | 3: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); … |
| ↳ has(self.writtenOff) | 1: [Партию за время приёма списали — возвращённое тоже списано](scenarios.md#sc-stock-remove-written-off) | — |
| иначе | 3: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); … | не требуется |

</details>

<a id="expirebatch"></a>

#### Отметить просрочку партии · `ExpireBatch`

На следующий день после срока партия просрочена. Запускает таймер.

- **Кто:** система (по таймеру).
- **Откуда вызывается:** таймер.
- **Когда:** «в наличии» → «просрочена».
- **Отказ по статусу:** «просрочена» — [BatchAlreadyExpired](#batchalreadyexpired); «списана» — [BatchWrittenOff](#batchwrittenoff); «израсходована» — [BatchExhausted](#batchexhausted).
- **Проверки:**
   1. не [срок годности не прошёл](#rule-drugbatch-fresh) — иначе [BatchNotExpired](#batchnotexpired) · [Сценарии](#evidence-drugbatch-expirebatch-guard-batchnotexpired)
- **События:** [Партия просрочена](#drugbatchexpired).
- **Где это видно:**
   - переходы: [в наличии → просрочена](#drugbatch-states "fsm-DrugBatch-edge-1")
   - колонки: [`drug_batch.status`](schema.md#t-drug_batch "erc-drug_batch-status")
- **Примеры:** [На следующий день после срока партия просрочена, управляющий получает уведомление](scenarios.md#sc-stock-expire)
- **Отказы:** [В последний день срока партия ещё годна](scenarios.md#sc-stock-expire-early) (BatchNotExpired) · [Израсходованная партия просроченной не становится](scenarios.md#sc-stock-expire-exhausted) (BatchExhausted) · [Просроченную второй раз не отмечают](scenarios.md#sc-stock-expire-again) (BatchAlreadyExpired) · [Списанную просроченной не отмечают](scenarios.md#sc-stock-expire-written-off) (BatchWrittenOff)

<details class="check-examples op-tables" id="op-tables-drugbatch-expirebatch"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Партия препарата

<details><summary><code>drug_batch</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_batch "erc-drug_batch-status")
- [вся таблица](schema.md#t-drug_batch)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drugbatch-expirebatch-guard-batchnotexpired"></a><a id="evidence-drugbatch-expirebatch-guard-0"></a>**\!fresh → BatchNotExpired**
  - **Условие выполнено · 1**
    - [На следующий день после срока партия просрочена, управляющий получает уведомление](scenarios.md#sc-stock-expire)
  - **Отказ на этом условии · 1**
    - [В последний день срока партия ещё годна](scenarios.md#sc-stock-expire-early)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!fresh | 1: [На следующий день после срока партия просрочена, управляющий получает уведомление](scenarios.md#sc-stock-expire) | 1: [В последний день срока партия ещё годна](scenarios.md#sc-stock-expire-early) |
| ↳ fresh | 1: [В последний день срока партия ещё годна](scenarios.md#sc-stock-expire-early) | 1: [На следующий день после срока партия просрочена, управляющий получает уведомление](scenarios.md#sc-stock-expire) |

</details>

<a id="writeoffbatch"></a>

#### Списать партию · `WriteOffBatch`

Списать негодную партию целиком: просроченную или испорченную.

- **Кто:** управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/drug-batches/{id}/write-off-batch`](api.md#op-writeoffbatch).
- **Параметры:**
   - *причина* (строка; без пробелов по краям): не пусто — иначе [WriteOffReasonEmpty](#writeoffreasonempty)
- **Когда:** «в наличии», «просрочена» → «списана».
- **До конца команды не меняются:** «препарат на складе» — кто меняет эту запись, ждёт.
- **Отказ по статусу:** «списана» — [BatchWrittenOff](#batchwrittenoff); «израсходована» — [BatchExhausted](#batchexhausted).
- **Проверки:**
   1. **тот, кто выполняет** ∈ `препарат на складе.clinic`.`managerIds` — иначе [NotClinicManager](#notclinicmanager) · [Сценарии](#evidence-drugbatch-writeoffbatch-guard-notclinicmanager)
- **Меняет:** `списано` ← `остаток`; `остаток` ← 0,00; `причина списания` ← *причина*.
- **Где это видно:**
   - переходы: [в наличии → списана](#drugbatch-states "fsm-DrugBatch-edge-2"), [просрочена → списана](#drugbatch-states "fsm-DrugBatch-edge-5")
   - колонки: [`drug_batch.written_off`](schema.md#t-drug_batch "erc-drug_batch-written_off"), [`drug_batch.left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`drug_batch.write_off_reason`](schema.md#t-drug_batch "erc-drug_batch-write_off_reason"), [`drug_batch.status`](schema.md#t-drug_batch "erc-drug_batch-status")
- **Примеры:** [Управляющий списывает испорченную партию с причиной](scenarios.md#sc-stock-write-off-in-stock) · [Управляющий списывает просроченную партию](scenarios.md#sc-stock-write-off-expired)
- **Отказы:** [Без причины партию не списать](scenarios.md#sc-stock-write-off-no-reason) (WriteOffReasonEmpty) · [Управляющий другого филиала партию не списывает](scenarios.md#sc-stock-write-off-stranger) (NotClinicManager) · [В израсходованной партии списывать нечего](scenarios.md#sc-stock-write-off-exhausted) (BatchExhausted) · [Списанную партию второй раз не списать](scenarios.md#sc-stock-write-off-again) (BatchWrittenOff) · [Врач партию не списывает](scenarios.md#sc-stock-write-off-vet) (ActorNotAllowed)

<details class="check-examples op-tables" id="op-tables-drugbatch-writeoffbatch"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Партия препарата → Препарат на складе (`stock`, разделяемо)

<details><summary><code>drug_batch</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`written_off`](schema.md#t-drug_batch "erc-drug_batch-written_off"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`write_off_reason`](schema.md#t-drug_batch "erc-drug_batch-write_off_reason")
- ссылается: [`stock_id`](schema.md#t-drug_batch "erc-drug_batch-stock_id") → `drug_stock`
- [вся таблица](schema.md#t-drug_batch)

</details>

<details><summary><code>drug_stock</code> — запирает разделяемо</summary>

- [вся таблица](schema.md#t-drug_stock)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drugbatch-writeoffbatch-guard-reason-writeoffreasonempty"></a><a id="evidence-drugbatch-writeoffbatch-guard-0"></a>**reason · nonEmpty → WriteOffReasonEmpty**
  - **Условие выполнено · 3**
    - [Управляющий списывает просроченную партию](scenarios.md#sc-stock-write-off-expired)
    - [Управляющий списывает испорченную партию с причиной](scenarios.md#sc-stock-write-off-in-stock)
    - [Управляющий другого филиала партию не списывает](scenarios.md#sc-stock-write-off-stranger)
  - **Отказ на этом условии · 1**
    - [Без причины партию не списать](scenarios.md#sc-stock-write-off-no-reason)
- <a id="evidence-drugbatch-writeoffbatch-guard-notclinicmanager"></a><a id="evidence-drugbatch-writeoffbatch-guard-1"></a>**actor.id in stock.clinic.managerIds → NotClinicManager**
  - **Условие выполнено · 2**
    - [Управляющий списывает просроченную партию](scenarios.md#sc-stock-write-off-expired)
    - [Управляющий списывает испорченную партию с причиной](scenarios.md#sc-stock-write-off-in-stock)
  - **Отказ на этом условии · 1**
    - [Управляющий другого филиала партию не списывает](scenarios.md#sc-stock-write-off-stranger)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 3: [Управляющий списывает просроченную партию](scenarios.md#sc-stock-write-off-expired); [Управляющий списывает испорченную партию с причиной](scenarios.md#sc-stock-write-off-in-stock); … | 1: [Без причины партию не списать](scenarios.md#sc-stock-write-off-no-reason) |
| actor.id in stock.clinic.managerIds | 2: [Управляющий списывает просроченную партию](scenarios.md#sc-stock-write-off-expired); [Управляющий списывает испорченную партию с причиной](scenarios.md#sc-stock-write-off-in-stock) | 1: [Управляющий другого филиала партию не списывает](scenarios.md#sc-stock-write-off-stranger) |

</details>

<a id="drugbatch-views"></a>

### 9.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="drugsexpiringsoon"></a>

#### Скоро истекает срок · `DrugsExpiringSoon`

Партии, срок которых истекает в ближайшие 30 дней.

- **Кто:** управляющий филиалом.
- **Параметры:** *clinicId* (ссылка: филиал).
- **Показывает:** партия препарата, где `филиал` = *clinicId* **и** `статус` = «в наличии» **и** `годна до` ≥ date(now) **и** `годна до` ≤ date(now) + 30 дн. **и** **тот, кто выполняет** ∈ `филиал.управляющие`.
- **Порядок:** `годна до`, `партия`.
- **Примеры:** [Управляющий видит партии, срок которых истекает за 30 дней](scenarios.md#sc-stock-expiring) · [Управляющий другого филиала этих партий не видит](scenarios.md#sc-stock-expiring-stranger)

<a id="expiredbatches"></a>

#### Списать · `ExpiredBatches`

Просроченные и ещё не списанные партии.

- **Кто:** управляющий филиалом.
- **Параметры:** *clinicId* (ссылка: филиал).
- **Показывает:** партия препарата, где `филиал` = *clinicId* **и** `статус` = «просрочена» **и** **тот, кто выполняет** ∈ `филиал.управляющие`.
- **Порядок:** `годна до`, `партия`.
- **Примеры:** [Управляющий видит просроченные партии, которые пора списать](scenarios.md#sc-stock-to-write-off) · [Управляющему другого филиала просроченные партии не показываются](scenarios.md#sc-stock-to-write-off-stranger)

<a id="drugbatchestoexpire"></a>

#### Прошёл срок годности · `DrugBatchesToExpire`

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** партия препарата, где `статус` = «в наличии» **и** `годна до` < date(now).
- **Порядок:** `годна до`, `партия`.
- **Примеры:** [Проход берёт только партии в наличии, срок которых прошёл](scenarios.md#sc-stock-to-expire)

<a id="drugbatch-invariants"></a>

### 9.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| `остаток` ≥ 0,00 **и** `остаток` ≤ `принято` | `batch-left` |
| `статус` ≠ «в наличии» **или** `остаток` > 0,00 | `batch-exhausted` |
| не (`статус` ∈ {«израсходована», «списана»}) **или** `остаток` = 0,00 | `batch-empty` |
| (`статус` = «списана») ⇔ (`причина списания` указан **и** `списано` указан) | `batch-written-off` |

<a id="drugbatch-fields"></a>

### 9.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| партия | `id` | строка |  |
| препарат на складе | `stockId` | ссылка: препарат на складе |  |
| филиал | `clinicId` | ссылка: филиал |  |
| препарат | `drugCode` | ссылка: препарат |  |
| номер партии | `number` | строка |  |
| годна до | `expiresOn` | дата |  |
| принято | `received` | число, 2 знака после запятой; хранится целым × 100, единица drugUnit |  |
| остаток | `left` | число, 2 знака после запятой; хранится целым × 100, единица drugUnit |  |
| принята | `receivedAt` | момент (дата и время) |  |
| списано | `writtenOff` | число, 2 знака после запятой; хранится целым × 100, единица drugUnit, необязательное |  |
| причина списания | `writeOffReason` | строка, необязательное |  |

[↑ к содержанию](#содержание)

<a id="drugstock"></a>

## 10. Препарат на складе · `DrugStock`

Препарат на складе филиала. Появляется с первой партией; остаток — в партиях. Выдачи одного препарата в филиале идут по очереди через эту запись, поэтому последнюю ампулу получает только один.

**Хранение** — [`drug_stock`](schema.md#t-drug_stock)

Статус — `статус`: начальный «ведётся».

<a id="read-drugstock"></a>

**Кто видит по id:** администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети; условие: [персонал филиала](#rule-drugstock-clinicteam). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Врач филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-vet) · [Медсестра филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-nurse) · [Регистратура филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-receptionist) · [Управляющий филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-manager) · [Администратор сети видит препарат на складе](scenarios.md#sc-stock-read-stock-card-admin) · [Врач другого филиала не видит препарат на складе](scenarios.md#sc-stock-read-stock-card-stranger) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drugstock-readguard"></a><a id="evidence-drugstock-readguard-0"></a>**clinicTeam → NotFound**
  - **Условие выполнено · 5**
    - [Администратор сети видит препарат на складе](scenarios.md#sc-stock-read-stock-card-admin)
    - [Управляющий филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-manager)
    - [Медсестра филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-nurse)
    - [Регистратура филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-receptionist)
    - [Врач филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-vet)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала не видит препарат на складе](scenarios.md#sc-stock-read-stock-card-stranger)

</details>

<details class="check-examples"><summary>Исходы условий · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicTeam | 5: [Администратор сети видит препарат на складе](scenarios.md#sc-stock-read-stock-card-admin); [Управляющий филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-manager); … | 1: [Врач другого филиала не видит препарат на складе](scenarios.md#sc-stock-read-stock-card-stranger) |
| ↳ actor.role == 'Admin' | 1: [Администратор сети видит препарат на складе](scenarios.md#sc-stock-read-stock-card-admin) | 5: [Управляющий филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-manager); [Медсестра филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-nurse); … |
| ↳ actor.id in clinic.vetIds | 1: [Врач филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-vet) | 4: [Управляющий филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-manager); [Медсестра филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-nurse); … |
| ↳ actor.id in clinic.nurseIds | 1: [Медсестра филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-nurse) | 3: [Управляющий филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-manager); [Регистратура филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-receptionist); … |
| ↳ actor.id in clinic.receptionistIds | 1: [Регистратура филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-receptionist) | 2: [Управляющий филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-manager); [Врач другого филиала не видит препарат на складе](scenarios.md#sc-stock-read-stock-card-stranger) |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала видит препарат на складе](scenarios.md#sc-stock-read-stock-card-manager) | 1: [Врач другого филиала не видит препарат на складе](scenarios.md#sc-stock-read-stock-card-stranger) |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

**Не повторяется:** `филиал` + `препарат`; иначе — [DrugStockExists](#drugstockexists).

**Связанные (только чтение):** `batches` — партия препарата, у которых `препарат на складе` = id.

<a id="drugstock-states"></a>

### 10.1. Статусы

**Создание:** [Филиал: Принять партию](#receivedrug) (создаёт другой агрегат) → «ведётся» — если не хотя бы для одного из `drugStocks`: `препарат` = *препарат*. Объявленный начальный статус (`@initial`) — «ведётся».

```mermaid
stateDiagram-v2
  %% specscript:status DrugStock
  state "ведётся" as Open
  [*] --> Open: Филиал: Принять партию
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Филиал: Принять партию](#receivedrug) (создаёт другой агрегат) | не хотя бы для одного из `drugStocks`: `препарат` = *препарат* | ведётся | сценариев: 3 · [примеры](#transition-drugstock-create-clinic-receivedrug-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-drugstock-create-clinic-receivedrug-else"></a><a id="transition-drugstock-create-0"></a>Создание → [Филиал: Принять партию](#receivedrug) → «ведётся»: [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first): управляющий филиалом; [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day): управляющий филиалом; [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most): управляющий филиалом

</details>

<a id="drugstock-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «ведётся»; [Филиал: Принять партию](#receivedrug) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «ведётся».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Выдать со склада](#takedrug), [Филиал: Принять партию](#receivedrug): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="drugstock-matrix"></a>

### 10.2. Что можно в каждом статусе

| Статус | [Выдать со склада](#takedrug) |
| --- | --- |
| ведётся | ✓ |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="drugstock-rules"></a>

### 10.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-drugstock-clinicteam"></a>персонал филиала | `clinicTeam` | (((**роль того, кто выполняет** = «администратор сети» **или** **тот, кто выполняет** ∈ `филиал.врачи`) **или** **тот, кто выполняет** ∈ `филиал.медсёстры`) **или** **тот, кто выполняет** ∈ `филиал.администраторы регистратуры`) **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [Остатки филиала](#drugsleft), [кто видит по id](#read-drugstock) |

<a id="drugstock-commands"></a>

### 10.4. Команды

<a id="takedrug"></a>

#### Выдать со склада · `TakeDrug`

Выдать препарат на приём: из партии, которая истекает раньше; не хватило — из следующей. Просроченную не выдают, даже если её ещё не отметили просроченной. Не хватает всего остатка — отказ, и ни одна партия не меняется.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Приём: Дать препарат](#givedrug).
- **Параметры:** *visitId* (строка), *quantity* (число, 2 знака после запятой; хранится целым × 100, единица drugUnit).
- **Когда:** «ведётся» — статус не меняется.
- **Проверки:**
   1. сумма *b*.`остаток` по *b* из (*b* из `batches`, где *b*.`статус` = «в наличии» **и** *b*.`годна до` ≥ date(now)) ≥ *quantity* — иначе [NotEnoughDrug](#notenoughdrug) · [Сценарии](#evidence-drugstock-takedrug-guard-notenoughdrug)
- **Меняет:** для каждого из `batches`, где `партия препарата.статус` = «в наличии» **и** `партия препарата.годна до` ≥ date(now) **и** сумма *b*.`остаток` по *b* из (*b* из `batches`, где *b*.`статус` = «в наличии» **и** *b*.`годна до` ≥ date(now) **и** (*b*.`годна до` < `партия препарата.годна до` **или** (*b*.`годна до` = `партия препарата.годна до` **и** *b*.`номер партии` < `партия препарата.номер партии`))) < *quantity*: [Взять из партии](#dispensedrug).
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-drugstock-takedrug"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Препарат на складе → Партия препарата (`batches`, каждая из списка)

<details><summary><code>drug_stock</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_stock "erc-drug_stock-status")
- [вся таблица](schema.md#t-drug_stock)

</details>

<details><summary><code>drug_batch</code> — запирает, пишет, читает без блокировки</summary>

- пишет: [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left")
- читает без блокировки: [`stock_id`](schema.md#t-drug_batch "erc-drug_batch-stock_id"), [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`expires_on`](schema.md#t-drug_batch "erc-drug_batch-expires_on"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`number`](schema.md#t-drug_batch "erc-drug_batch-number")
- ссылается: [`stock_id`](schema.md#t-drug_batch "erc-drug_batch-stock_id") → `drug_stock`
- [вся таблица](schema.md#t-drug_batch)

</details>

<details><summary><code>drug_issue</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-drug_issue "erc-drug_issue-id"), [`status`](schema.md#t-drug_issue "erc-drug_issue-status"), [`visit_id`](schema.md#t-drug_issue "erc-drug_issue-visit_id"), [`clinic_id`](schema.md#t-drug_issue "erc-drug_issue-clinic_id"), [`stock_id`](schema.md#t-drug_issue "erc-drug_issue-stock_id"), [`batch_id`](schema.md#t-drug_issue "erc-drug_issue-batch_id"), [`quantity`](schema.md#t-drug_issue "erc-drug_issue-quantity"), [`issued_at`](schema.md#t-drug_issue "erc-drug_issue-issued_at")
- ссылается: [`stock_id`](schema.md#t-drug_issue "erc-drug_issue-stock_id") → `drug_stock`, [`batch_id`](schema.md#t-drug_issue "erc-drug_issue-batch_id") → `drug_batch`
- [вся таблица](schema.md#t-drug_issue)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drugstock-takedrug-guard-notenoughdrug"></a><a id="evidence-drugstock-takedrug-guard-0"></a>**sum(batches.filter(b, b.status == 'InStock' && b.expiresOn &gt;= date(now)).map(b, b.left)) &gt;= input.quantity → NotEnoughDrug**
  В одном сценарии проверка могла выполниться несколько раз с разными результатами.
  - **Условие выполнено · 12**
    - [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down)
    - [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half)
    - [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up)
    - [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give)
    - [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all)
    - [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1)
    - [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day)
    - [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least)
    - [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches)
    - [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old)
    - [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches)
  - **Отказ на этом условии · 4**
    - [Партия, срок которой прошёл, нехватку не закрывает](scenarios.md#sc-stock-give-expired-does-not-count)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 2](scenarios.md#sc-stock-give-last-ampoule.2)
    - [Миллион единиц — ещё допустимое количество, но на складе столько нет](scenarios.md#sc-stock-give-most)
    - [На складе меньше, чем нужно, — отказ, партии не меняются](scenarios.md#sc-stock-give-not-enough)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| sum(batches.filter(b, b.status == 'InStock' && b.expiresOn &gt;= date(now)).map(b, b.left)) &gt;= input.quantity | 12: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 4: [Партия, срок которой прошёл, нехватку не закрывает](scenarios.md#sc-stock-give-expired-does-not-count); [Последнюю ампулу получает первый приём, второму — отказ, шаг 2](scenarios.md#sc-stock-give-last-ampoule.2); … |

</details>

<a id="drugstock-views"></a>

### 10.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="drugsleft"></a>

#### Остатки филиала · `DrugsLeft`

Остатки филиала по препаратам — персоналу этого филиала.

- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Параметры:** *clinicId* (ссылка: филиал).
- **Показывает:** по одному на каждый «Препарат на складе», где `филиал` = *clinicId* **и** [персонал филиала](#rule-drugstock-clinicteam).
- **Состав** (Остаток препарата):
   - препарат на складе `stockId` ← `препарат на складе`
   - препарат `title` ← `препарат.название`
   - единица `unit` ← `препарат.единица`
   - остаток `left` ← сумма *b*.`остаток` по *b* из (*b* из `batches`, где *b*.`статус` = «в наличии» **и** *b*.`годна до` ≥ date(now))
   - цена за единицу, коп. `price` ← `препарат.цена за единицу, коп.`
   - ближайший срок `expiresOn` ← если хотя бы для одного *b* из `batches`: *b*.`статус` = «в наличии» **и** *b*.`годна до` ≥ date(now), то (*b* из `batches`, где *b*.`статус` = «в наличии» **и** *b*.`годна до` ≥ date(now) **и** не хотя бы для одного *c* из `batches`: *c*.`статус` = «в наличии» **и** *c*.`годна до` ≥ date(now) **и** *c*.`годна до` < *b*.`годна до`)[0].`expiresOn`, иначе нет значения
- **Порядок:** `препарат`, `препарат на складе`.
- **Примеры:** [Остаток — только годные партии, с ближайшим сроком](scenarios.md#sc-stock-left) · [Персонал другого филиала остатков не видит](scenarios.md#sc-stock-left-stranger) · [Врач филиала видит остатки](scenarios.md#sc-stock-left-vet) · [Регистратура филиала видит остатки](scenarios.md#sc-stock-left-receptionist) · [Управляющий филиала видит остатки](scenarios.md#sc-stock-left-manager) · [Администратор сети видит остатки](scenarios.md#sc-stock-left-admin)

<a id="drugstock-fields"></a>

### 10.6. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| препарат на складе | `id` | строка | Код филиала и код препарата: msk_center:meloxicam. |
| филиал | `clinicId` | ссылка: филиал |  |
| препарат | `drugCode` | ссылка: препарат |  |

[↑ к содержанию](#содержание)

<a id="drugissue"></a>

## 11. Выдача из партии · `DrugIssue`

Сколько взято из одной партии на одном приёме: по этим записям препарат возвращают в те же партии.

**Хранение** — [`drug_issue`](schema.md#t-drug_issue)

Статус — `статус`: начальный «выдано», конечные «возвращено».

<a id="read-drugissue"></a>

**Кто видит по id:** администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети; условие: [персонал филиала](#rule-drugissue-clinicteam). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Врач филиала видит выдачу](scenarios.md#sc-stock-read-issue-vet) · [Медсестра филиала видит выдачу](scenarios.md#sc-stock-read-issue-nurse) · [Регистратура филиала видит выдачу](scenarios.md#sc-stock-read-issue-receptionist) · [Управляющий филиала видит выдачу](scenarios.md#sc-stock-read-issue-manager) · [Администратор сети видит выдачу](scenarios.md#sc-stock-read-issue-admin) · [Врач другого филиала не видит выдачу](scenarios.md#sc-stock-read-issue-stranger) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-drugissue-readguard"></a><a id="evidence-drugissue-readguard-0"></a>**clinicTeam → NotFound**
  - **Условие выполнено · 5**
    - [Администратор сети видит выдачу](scenarios.md#sc-stock-read-issue-admin)
    - [Управляющий филиала видит выдачу](scenarios.md#sc-stock-read-issue-manager)
    - [Медсестра филиала видит выдачу](scenarios.md#sc-stock-read-issue-nurse)
    - [Регистратура филиала видит выдачу](scenarios.md#sc-stock-read-issue-receptionist)
    - [Врач филиала видит выдачу](scenarios.md#sc-stock-read-issue-vet)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала не видит выдачу](scenarios.md#sc-stock-read-issue-stranger)

</details>

<details class="check-examples"><summary>Исходы условий · 7</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicTeam | 5: [Администратор сети видит выдачу](scenarios.md#sc-stock-read-issue-admin); [Управляющий филиала видит выдачу](scenarios.md#sc-stock-read-issue-manager); … | 1: [Врач другого филиала не видит выдачу](scenarios.md#sc-stock-read-issue-stranger) |
| ↳ actor.role == 'Admin' | 1: [Администратор сети видит выдачу](scenarios.md#sc-stock-read-issue-admin) | 5: [Управляющий филиала видит выдачу](scenarios.md#sc-stock-read-issue-manager); [Медсестра филиала видит выдачу](scenarios.md#sc-stock-read-issue-nurse); … |
| ↳ actor.id in clinic.vetIds | 1: [Врач филиала видит выдачу](scenarios.md#sc-stock-read-issue-vet) | 4: [Управляющий филиала видит выдачу](scenarios.md#sc-stock-read-issue-manager); [Медсестра филиала видит выдачу](scenarios.md#sc-stock-read-issue-nurse); … |
| ↳ actor.id in clinic.nurseIds | 1: [Медсестра филиала видит выдачу](scenarios.md#sc-stock-read-issue-nurse) | 3: [Управляющий филиала видит выдачу](scenarios.md#sc-stock-read-issue-manager); [Регистратура филиала видит выдачу](scenarios.md#sc-stock-read-issue-receptionist); … |
| ↳ actor.id in clinic.receptionistIds | 1: [Регистратура филиала видит выдачу](scenarios.md#sc-stock-read-issue-receptionist) | 2: [Управляющий филиала видит выдачу](scenarios.md#sc-stock-read-issue-manager); [Врач другого филиала не видит выдачу](scenarios.md#sc-stock-read-issue-stranger) |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала видит выдачу](scenarios.md#sc-stock-read-issue-manager) | 1: [Врач другого филиала не видит выдачу](scenarios.md#sc-stock-read-issue-stranger) |
| self.quantity &gt; 0 | 17: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="drugissue-states"></a>

### 11.1. Статусы

**Создание:** [Партия препарата: Взять из партии](#dispensedrug) (создаёт другой агрегат) → «выдано» — если *quantity* = `остаток`; [Партия препарата: Взять из партии](#dispensedrug) (создаёт другой агрегат) → «выдано» — если иначе. Объявленный начальный статус (`@initial`) — «выдано».

```mermaid
stateDiagram-v2
  %% specscript:status DrugIssue
  state "выдано" as Issued
  state "возвращено" as Returned
  [*] --> Issued: Партия препарата: Взять из партии
  Issued --> Returned: Вернуть выдачу
  Returned --> [*]
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Партия препарата: Взять из партии](#dispensedrug) (создаёт другой агрегат) (ветка 1) | *quantity* = `остаток` | выдано | сценариев: 4 · [примеры](#transition-drugissue-create-drugbatch-dispensedrug-exhausted) |
| [Партия препарата: Взять из партии](#dispensedrug) (создаёт другой агрегат) (ветка 2) | иначе | выдано | сценариев: 10 · [примеры](#transition-drugissue-create-drugbatch-dispensedrug-rest) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| выдано | [Вернуть выдачу](#returndrug) | — | возвращено | сценариев: 5 · [примеры](#transition-drugissue-issued-returndrug-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-drugissue-create-drugbatch-dispensedrug-exhausted"></a><a id="transition-drugissue-create-0"></a>Создание → [Партия препарата: Взять из партии](#dispensedrug) (ветка 1) → «выдано»: [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches): вложенный вызов (инициатор — врач); [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches): вложенный вызов (инициатор — врач); [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all): вложенный вызов (инициатор — врач); [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule): [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1) — вложенный вызов (инициатор — врач)
- <a id="transition-drugissue-create-drugbatch-dispensedrug-rest"></a><a id="transition-drugissue-create-1"></a>Создание → [Партия препарата: Взять из партии](#dispensedrug) (ветка 2) → «выдано»: [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give): вложенный вызов (инициатор — медсестра); [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest): вложенный вызов (инициатор — врач); [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old): вложенный вызов (инициатор — врач); [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day): вложенный вызов (инициатор — врач); [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches): вложенный вызов (инициатор — врач); [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches): вложенный вызов (инициатор — врач); [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up): вложенный вызов (инициатор — врач); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half): вложенный вызов (инициатор — врач); [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down): вложенный вызов (инициатор — врач); [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least): вложенный вызов (инициатор — врач)
- <a id="transition-drugissue-issued-returndrug-else"></a><a id="transition-drugissue-0"></a>«выдано» → [Вернуть выдачу](#returndrug) → «возвращено»: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove): вложенный вызов (инициатор — медсестра); [Взятое из двух партий вернулось в обе, израсходованная снова в наличии](scenarios.md#sc-stock-remove-two-batches): вложенный вызов (инициатор — врач); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired): вложенный вызов (инициатор — врач); [Партию за время приёма списали — возвращённое тоже списано](scenarios.md#sc-stock-remove-written-off): вложенный вызов (инициатор — врач); [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day): вложенный вызов (инициатор — врач)

</details>

<a id="drugissue-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «выдано»; [Партия препарата: Взять из партии](#dispensedrug) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «выдано», «возвращено».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="drugissue-matrix"></a>

### 11.2. Что можно в каждом статусе

| Статус | [Вернуть выдачу](#returndrug) |
| --- | --- |
| выдано | → возвращено |
| возвращено | ✗ DrugAlreadyReturned (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="drugissue-rules"></a>

### 11.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-drugissue-clinicteam"></a>персонал филиала | `clinicTeam` | (((**роль того, кто выполняет** = «администратор сети» **или** **тот, кто выполняет** ∈ `филиал.врачи`) **или** **тот, кто выполняет** ∈ `филиал.медсёстры`) **или** **тот, кто выполняет** ∈ `филиал.администраторы регистратуры`) **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [кто видит по id](#read-drugissue) |

<a id="drugissue-commands"></a>

### 11.4. Команды

<a id="returndrug"></a>

#### Вернуть выдачу · `ReturnDrug`

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Приём: Убрать препарат](#removedrug).
- **Когда:** «выдано» → «возвращено».
- **Отказ по статусу:** «возвращено» — [DrugAlreadyReturned](#drugalreadyreturned) (конечные).
- **Меняет:** вызывает: [Вернуть в партию](#takebackdrug).
- **Где это видно:**
   - переходы: [выдано → возвращено](#drugissue-states "fsm-DrugIssue-edge-0")
   - колонки: [`drug_issue.status`](schema.md#t-drug_issue "erc-drug_issue-status")
- **Отказы:** [Возвращённое второй раз не вернуть](scenarios.md#sc-stock-return-again) (DrugAlreadyReturned)

<details class="check-examples op-tables" id="op-tables-drugissue-returndrug"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Выдача из партии → Партия препарата (`batch`)

<details><summary><code>drug_issue</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_issue "erc-drug_issue-status")
- ссылается: [`batch_id`](schema.md#t-drug_issue "erc-drug_issue-batch_id") → `drug_batch`
- [вся таблица](schema.md#t-drug_issue)

</details>

<details><summary><code>drug_batch</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`written_off`](schema.md#t-drug_batch "erc-drug_batch-written_off")
- [вся таблица](schema.md#t-drug_batch)

</details>

</details>

<a id="drugissue-invariants"></a>

### 11.5. Инварианты

| Всегда верно | В коде |
| --- | --- |
| `количество` > 0,00 | `issue-positive` |

<a id="drugissue-fields"></a>

### 11.6. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| выдача | `id` | строка |  |
| приём | `visitId` | ссылка: приём |  |
| филиал | `clinicId` | ссылка: филиал |  |
| препарат на складе | `stockId` | ссылка: препарат на складе |  |
| партия | `batchId` | ссылка: партия препарата |  |
| количество | `quantity` | число, 2 знака после запятой; хранится целым × 100, единица drugUnit |  |
| выдано | `issuedAt` | момент (дата и время) |  |

[↑ к содержанию](#содержание)

<a id="visit"></a>

## 12. Приём · `Visit`

Приём пришедшего питомца: осмотр, диагноз, назначения, оказанные услуги и прививки. Начинает его врач филиала из записи; завершает — тоже врач филиала, после осмотра: запись на приём тогда завершается.

**Хранение** — [`visit`](schema.md#t-visit) · [`visit_prescriptions`](schema.md#t-visit_prescriptions) (назначения) · [`visit_service_codes`](schema.md#t-visit_service_codes) (услуги) · [`visit_drugs`](schema.md#t-visit_drugs) (препараты) · [`visit_vaccine_codes`](schema.md#t-visit_vaccine_codes) (прививки) · [`visit_files`](schema.md#t-visit_files) (файлы)

Статус — `статус`: начальный «идёт», конечные «завершён».

<a id="read-visit"></a>

**Кто видит по id:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети; условие: [свой питомец или персонал филиала](#rule-visit-cansee). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Владелец открывает приём своего питомца](scenarios.md#sc-visit-read-owner) · [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-readguard"></a><a id="evidence-visit-readguard-0"></a>**canSee → NotFound**
  - **Условие выполнено · 1**
    - [Владелец открывает приём своего питомца](scenarios.md#sc-visit-read-owner)
  - **Отказ на этом условии · 1**
    - [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 14, показаны не полностью · 8</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| canSee | 1: [Владелец открывает приём своего питомца](scenarios.md#sc-visit-read-owner) | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| ↳ actor.role == 'Owner' | 1: [Владелец открывает приём своего питомца](scenarios.md#sc-visit-read-owner) | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| ↳ self.ownerId == actor.id | 1: [Владелец открывает приём своего питомца](scenarios.md#sc-visit-read-owner) | — |
| ↳ actor.role == 'Admin' \|\| clinicMedic \|\| actor.id in clinic.receptionistIds \|\| actor.id in clinic.managerIds | — | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| ↳ ↳ actor.role == 'Admin' | — | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| ↳ ↳ clinicMedic | — | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| ↳ ↳ ↳ actor.id in clinic.vetIds | — | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| ↳ ↳ ↳ actor.id in clinic.nurseIds | — | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| ↳ ↳ actor.id in clinic.receptionistIds | — | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| ↳ ↳ actor.id in clinic.managerIds | — | 1: [Персонал другого филиала приём не видит](scenarios.md#sc-visit-read-other-clinic) |
| self.status == 'Completed') == has(self.completedAt) | 55: [До ответа лаборатории направление отменяют — анализа в услугах нет](scenarios.md#sc-lab-cancel); [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced); … | не требуется |
| self.status \!= 'Completed' \|\| has(self.examination) | 55: [До ответа лаборатории направление отменяют — анализа в услугах нет](scenarios.md#sc-lab-cancel); [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced); … | не требуется |
| ↳ self.status \!= 'Completed' | 48: [До ответа лаборатории направление отменяют — анализа в услугах нет](scenarios.md#sc-lab-cancel); [Управляющий филиала отменяет направление](scenarios.md#sc-lab-cancel-manager); … | 7: [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced); [Отказ после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-rejected-invoiced); … |
| ↳ has(self.examination) | 7: [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced); [Отказ после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-rejected-invoiced); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

**Связанные (только чтение):** `drugIssues` — выдача из партии, у которых `приём` = id.

<a id="visit-states"></a>

### 12.1. Статусы

**Создание:** [Запись на приём: Начать приём](#startvisit) (создаёт другой агрегат) → «идёт». Объявленный начальный статус (`@initial`) — «идёт».

```mermaid
stateDiagram-v2
  %% specscript:status Visit
  state "идёт" as InProgress
  state "завершён" as Completed
  [*] --> InProgress: Запись на приём: Начать приём
  InProgress --> InProgress: Дать препарат, Убрать препарат, Направить на анализ, Сделать прививку
  InProgress --> Completed: Завершить приём
  Completed --> [*]
```

Не меняют статус: [Записать осмотр](#recordexam), [Назначить лечение](#prescribe), [Добавить услугу](#addservice), [Убрать услугу](#removeservice), [Убрать анализ](#droplabtest), [Приложить файл](#attachfile), [Убрать файл](#removefile), [Приложить согласие](#attachconsent).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Запись на приём: Начать приём](#startvisit) (создаёт другой агрегат) | — | идёт | сценариев: 1 · [примеры](#transition-visit-create-appointment-startvisit-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| идёт | [Дать препарат](#givedrug) | — | идёт (тот же) | сценариев: 12 · [примеры](#transition-visit-inprogress-givedrug-else) |
| идёт | [Убрать препарат](#removedrug) | — | идёт (тот же) | сценариев: 5 · [примеры](#transition-visit-inprogress-removedrug-else) |
| идёт | [Направить на анализ](#orderlabtest) | — | идёт (тот же) | сценариев: 3 · [примеры](#transition-visit-inprogress-orderlabtest-else) |
| идёт | [Сделать прививку](#vaccinate) | — | идёт (тот же) | сценариев: 3 · [примеры](#transition-visit-inprogress-vaccinate-else) |
| идёт | [Завершить приём](#complete) | — | завершён | сценариев: 4 · [примеры](#transition-visit-inprogress-complete-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-visit-create-appointment-startvisit-else"></a><a id="transition-visit-create-0"></a>Создание → [Запись на приём: Начать приём](#startvisit) → «идёт»: [Врач начинает приём пришедшего питомца](scenarios.md#sc-visit-start): врач
- <a id="transition-visit-inprogress-givedrug-else"></a><a id="transition-visit-0"></a>«идёт» → [Дать препарат](#givedrug) → «идёт (тот же)»: [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give): медсестра; [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest): врач; [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old): врач; [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day): врач; [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches): врач; [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches): врач; [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all): врач; [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule): [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1) — врач; [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up): врач; [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half): врач; [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down): врач; [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least): врач
- <a id="transition-visit-inprogress-removedrug-else"></a><a id="transition-visit-1"></a>«идёт» → [Убрать препарат](#removedrug) → «идёт (тот же)»: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove): медсестра; [Взятое из двух партий вернулось в обе, израсходованная снова в наличии](scenarios.md#sc-stock-remove-two-batches): врач; [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired): врач; [Партию за время приёма списали — возвращённое тоже списано](scenarios.md#sc-stock-remove-written-off): врач; [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day): врач
- <a id="transition-visit-inprogress-orderlabtest-else"></a><a id="transition-visit-2"></a>«идёт» → [Направить на анализ](#orderlabtest) → «идёт (тот же)»: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order): врач; [Направил другой врач филиала — отвечает врач приёма](scenarios.md#sc-lab-order-colleague): врач; [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again): врач
- <a id="transition-visit-inprogress-vaccinate-else"></a><a id="transition-visit-3"></a>«идёт» → [Сделать прививку](#vaccinate) → «идёт (тот же)»: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate): врач; [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval): медсестра; [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active): врач
- <a id="transition-visit-inprogress-complete-else"></a><a id="transition-visit-4"></a>«идёт» → [Завершить приём](#complete) → «завершён»: [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both): врач; [Услуг не было — счёт только за препарат](scenarios.md#sc-stock-invoice-drug-only): врач; [Врач завершает приём — запись завершена, выставлен счёт по услугам](scenarios.md#sc-visit-complete): врач; [Без оказанных услуг счёт не выставляется](scenarios.md#sc-visit-complete-no-services): врач

</details>

<a id="visit-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «идёт»; [Запись на приём: Начать приём](#startvisit) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «идёт», «завершён».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Записать осмотр](#recordexam), [Назначить лечение](#prescribe), [Добавить услугу](#addservice), [Убрать услугу](#removeservice), [Дать препарат](#givedrug), [Убрать препарат](#removedrug), [Направить на анализ](#orderlabtest), [Сделать прививку](#vaccinate), [Приложить файл](#attachfile), [Убрать файл](#removefile), [Приложить согласие](#attachconsent), [Завершить приём](#complete), [Запись на приём: Начать приём](#startvisit): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="visit-matrix"></a>

### 12.2. Что можно в каждом статусе

| Статус | [Записать осмотр](#recordexam) | [Назначить лечение](#prescribe) | [Добавить услугу](#addservice) | [Убрать услугу](#removeservice) | [Дать препарат](#givedrug) | [Убрать препарат](#removedrug) | [Направить на анализ](#orderlabtest) | [Убрать анализ](#droplabtest) | [Сделать прививку](#vaccinate) | [Приложить файл](#attachfile) | [Убрать файл](#removefile) | [Приложить согласие](#attachconsent) | [Завершить приём](#complete) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| идёт | ✓ | ✓ | ✓ | ✓ | ↻ идёт | ↻ идёт | ↻ идёт | ✓ | ↻ идёт | ✓ | ✓ | ✓ | → завершён |
| завершён | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) | ✗ VisitClosed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="visit-rules"></a>

### 12.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-visit-clinicvet"></a>врач филиала | `clinicVet` | **тот, кто выполняет** ∈ `филиал.врачи` | [Записать осмотр](#recordexam), [Назначить лечение](#prescribe), [Направить на анализ](#orderlabtest), [Приложить файл](#attachfile), [Убрать файл](#removefile), [Приложить согласие](#attachconsent), [Завершить приём](#complete) |
| <a id="rule-visit-clinicmedic"></a>врач или медсестра филиала | `clinicMedic` | **тот, кто выполняет** ∈ `филиал.врачи` **или** **тот, кто выполняет** ∈ `филиал.медсёстры` | [Добавить услугу](#addservice), [Убрать услугу](#removeservice), [Дать препарат](#givedrug), [Убрать препарат](#removedrug), [Сделать прививку](#vaccinate), правило [свой питомец или персонал филиала](#rule-visit-cansee) |
| <a id="rule-visit-cansee"></a>свой питомец или персонал филиала | `canSee` | если **роль того, кто выполняет** = «владелец питомца», то `владелец` = **тот, кто выполняет**, иначе ((**роль того, кто выполняет** = «администратор сети» **или** [врач или медсестра филиала](#rule-visit-clinicmedic)) **или** **тот, кто выполняет** ∈ `филиал.администраторы регистратуры`) **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [Приёмы питомца](#visitsofpet), [Приём с файлом](#visitwithfile), [кто видит по id](#read-visit) |
| <a id="rule-visit-operationstarted"></a>в приёме отмечена операция | `operationStarted` | хотя бы для одного из `услуги`: `нужно согласие` указан **и** `нужно согласие` | [Приложить согласие](#attachconsent) |

<a id="visit-commands"></a>

### 12.4. Команды

<a id="recordexam"></a>

#### Записать осмотр · `RecordExam`

Записать осмотр и диагноз; повторная запись заменяет прежнюю.

- **Кто:** врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/record-exam`](api.md#op-recordexam).
- **Параметры:**
   - *осмотр* (строка; без пробелов по краям): не пусто — иначе [ExamEmpty](#examempty)
   - *диагноз* (ссылка: диагноз, необязательное)
- **Когда:** «идёт» — статус не меняется.
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач филиала](#rule-visit-clinicvet) — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-visit-recordexam-guard-notclinicvet)
   2. *диагноз* не указан **или** `диагноз.действует` = «действует» — иначе [DiagnosisInactive](#diagnosisinactive) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-recordexam-guard-diagnosisinactive)
- **Меняет:** `осмотр` ← *осмотр*; `диагноз` ← *диагноз*.
- **Где это видно:**
   - колонки: [`visit.examination`](schema.md#t-visit "erc-visit-examination"), [`visit.diagnosis_code`](schema.md#t-visit "erc-visit-diagnosis_code")
- **Примеры:** [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam)
- **Отказы:** [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis) (DiagnosisInactive) · [Осмотр записывает только врач филиала](scenarios.md#sc-visit-exam-nurse) (NotClinicVet) · [Осмотр без описания не записывают](scenarios.md#sc-visit-exam-empty) (ExamEmpty)

<details class="check-examples op-tables" id="op-tables-visit-recordexam"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status"), [`examination`](schema.md#t-visit "erc-visit-examination"), [`diagnosis_code`](schema.md#t-visit "erc-visit-diagnosis_code")
- ссылается: [`diagnosis_code`](schema.md#t-visit "erc-visit-diagnosis_code") → `dict_diagnosis`
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>dict_diagnosis</code> — читает без блокировки</summary>

- читает без блокировки: [`is_active`](schema.md#t-dict_diagnosis "erc-dict_diagnosis-is_active")
- [вся таблица](schema.md#t-dict_diagnosis)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-recordexam-guard-examination-examempty"></a><a id="evidence-visit-recordexam-guard-0"></a>**examination · nonEmpty → ExamEmpty**
  - **Условие выполнено · 3**
    - [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam)
    - [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis)
    - [Осмотр записывает только врач филиала](scenarios.md#sc-visit-exam-nurse)
  - **Отказ на этом условии · 1**
    - [Осмотр без описания не записывают](scenarios.md#sc-visit-exam-empty)
- <a id="evidence-visit-recordexam-guard-notclinicvet"></a><a id="evidence-visit-recordexam-guard-1"></a>**clinicVet → NotClinicVet**
  - **Условие выполнено · 2**
    - [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam)
    - [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis)
  - **Отказ на этом условии · 1**
    - [Осмотр записывает только врач филиала](scenarios.md#sc-visit-exam-nurse)
- <a id="evidence-visit-recordexam-guard-diagnosisinactive"></a><a id="evidence-visit-recordexam-guard-2"></a>**\!has(input.diagnosisCode) \|\| diagnosis.status == 'Active' → DiagnosisInactive**
  - **Условие выполнено · 1**
    - [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam)
  - **Отказ на этом условии · 1**
    - [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis)

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.examination) &gt; 0 | 3: [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam); [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis); … | 1: [Осмотр без описания не записывают](scenarios.md#sc-visit-exam-empty) |
| clinicVet | 2: [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam); [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis) | 1: [Осмотр записывает только врач филиала](scenarios.md#sc-visit-exam-nurse) |
| \!has(input.diagnosisCode) \|\| diagnosis.status == 'Active' | 1: [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam) | 1: [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis) |
| ↳ \!has(input.diagnosisCode) | — | 2: [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam); [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis) |
| ↳ ↳ has(input.diagnosisCode) | 2: [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam); [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis) | — |
| ↳ diagnosis.status == 'Active' | 1: [Врач записывает осмотр и диагноз](scenarios.md#sc-visit-exam) | 1: [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis) |

</details>

<a id="prescribe"></a>

#### Назначить лечение · `Prescribe`

- **Кто:** врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/prescribe`](api.md#op-prescribe).
- **Параметры:**
   - *препарат* (строка; без пробелов по краям): не пусто — иначе [DrugEmpty](#drugempty)
   - *как принимать* (строка; без пробелов по краям): не пусто — иначе [DosageEmpty](#dosageempty)
   - *дней* (целое): не меньше 1 — иначе [DaysInvalid](#daysinvalid)
- **Когда:** «идёт» — статус не меняется.
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач филиала](#rule-visit-clinicvet) — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-visit-prescribe-guard-notclinicvet)
- **Меняет:** `назначения` ← `назначения` + {{drug: *препарат*, dosage: *как принимать*, days: *дней*}}.
- **Где это видно:**
   - колонки: [`visit_prescriptions.drug`](schema.md#t-visit_prescriptions "erc-visit_prescriptions-drug"), [`visit_prescriptions.dosage`](schema.md#t-visit_prescriptions "erc-visit_prescriptions-dosage"), [`visit_prescriptions.days`](schema.md#t-visit_prescriptions "erc-visit_prescriptions-days")
- **Примеры:** [Врач назначает лечение](scenarios.md#sc-visit-prescribe) · [Назначение на 1 день принимается](scenarios.md#sc-visit-prescribe-one-day)
- **Отказы:** [Срок лечения — хотя бы день](scenarios.md#sc-visit-prescribe-days) (DaysInvalid) · [Назначение без препарата не принимают](scenarios.md#sc-visit-prescribe-drug-empty) (DrugEmpty) · [Назначение без дозировки не принимают](scenarios.md#sc-visit-prescribe-dosage-empty) (DosageEmpty) · [Назначает врач своего филиала](scenarios.md#sc-visit-prescribe-other-clinic) (NotClinicVet)

<details class="check-examples op-tables" id="op-tables-visit-prescribe"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_prescriptions</code> — пишет</summary>

- пишет: [`drug`](schema.md#t-visit_prescriptions "erc-visit_prescriptions-drug"), [`dosage`](schema.md#t-visit_prescriptions "erc-visit_prescriptions-dosage"), [`days`](schema.md#t-visit_prescriptions "erc-visit_prescriptions-days")
- ссылается: [`visit_id`](schema.md#t-visit_prescriptions "erc-visit_prescriptions-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_prescriptions)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 4</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-prescribe-guard-drug-drugempty"></a><a id="evidence-visit-prescribe-guard-0"></a>**drug · nonEmpty → DrugEmpty**
  - **Условие выполнено · 5**
    - [Врач назначает лечение](scenarios.md#sc-visit-prescribe)
    - [Срок лечения — хотя бы день](scenarios.md#sc-visit-prescribe-days)
    - [Назначение без дозировки не принимают](scenarios.md#sc-visit-prescribe-dosage-empty)
    - [Назначение на 1 день принимается](scenarios.md#sc-visit-prescribe-one-day)
    - [Назначает врач своего филиала](scenarios.md#sc-visit-prescribe-other-clinic)
  - **Отказ на этом условии · 1**
    - [Назначение без препарата не принимают](scenarios.md#sc-visit-prescribe-drug-empty)
- <a id="evidence-visit-prescribe-guard-dosage-dosageempty"></a><a id="evidence-visit-prescribe-guard-1"></a>**dosage · nonEmpty → DosageEmpty**
  - **Условие выполнено · 4**
    - [Врач назначает лечение](scenarios.md#sc-visit-prescribe)
    - [Срок лечения — хотя бы день](scenarios.md#sc-visit-prescribe-days)
    - [Назначение на 1 день принимается](scenarios.md#sc-visit-prescribe-one-day)
    - [Назначает врач своего филиала](scenarios.md#sc-visit-prescribe-other-clinic)
  - **Отказ на этом условии · 1**
    - [Назначение без дозировки не принимают](scenarios.md#sc-visit-prescribe-dosage-empty)
- <a id="evidence-visit-prescribe-guard-days-daysinvalid"></a><a id="evidence-visit-prescribe-guard-2"></a>**days · atLeast → DaysInvalid**
  - **Условие выполнено · 3**
    - [Врач назначает лечение](scenarios.md#sc-visit-prescribe)
    - [Назначение на 1 день принимается](scenarios.md#sc-visit-prescribe-one-day)
    - [Назначает врач своего филиала](scenarios.md#sc-visit-prescribe-other-clinic)
  - **Отказ на этом условии · 1**
    - [Срок лечения — хотя бы день](scenarios.md#sc-visit-prescribe-days)
- <a id="evidence-visit-prescribe-guard-notclinicvet"></a><a id="evidence-visit-prescribe-guard-3"></a>**clinicVet → NotClinicVet**
  - **Условие выполнено · 2**
    - [Врач назначает лечение](scenarios.md#sc-visit-prescribe)
    - [Назначение на 1 день принимается](scenarios.md#sc-visit-prescribe-one-day)
  - **Отказ на этом условии · 1**
    - [Назначает врач своего филиала](scenarios.md#sc-visit-prescribe-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 4</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.drug) &gt; 0 | 5: [Врач назначает лечение](scenarios.md#sc-visit-prescribe); [Срок лечения — хотя бы день](scenarios.md#sc-visit-prescribe-days); … | 1: [Назначение без препарата не принимают](scenarios.md#sc-visit-prescribe-drug-empty) |
| size(input.dosage) &gt; 0 | 4: [Врач назначает лечение](scenarios.md#sc-visit-prescribe); [Срок лечения — хотя бы день](scenarios.md#sc-visit-prescribe-days); … | 1: [Назначение без дозировки не принимают](scenarios.md#sc-visit-prescribe-dosage-empty) |
| input.days &gt;= 1 | 3: [Врач назначает лечение](scenarios.md#sc-visit-prescribe); [Назначение на 1 день принимается](scenarios.md#sc-visit-prescribe-one-day); … | 1: [Срок лечения — хотя бы день](scenarios.md#sc-visit-prescribe-days) |
| clinicVet | 2: [Врач назначает лечение](scenarios.md#sc-visit-prescribe); [Назначение на 1 день принимается](scenarios.md#sc-visit-prescribe-one-day) | 1: [Назначает врач своего филиала](scenarios.md#sc-visit-prescribe-other-clinic) |

</details>

<a id="addservice"></a>

#### Добавить услугу · `AddService`

Отметить оказанную услугу прейскуранта — она попадёт в счёт.

- **Кто:** врач, медсестра.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/add-service`](api.md#op-addservice).
- **Параметры:** *услуга* (ссылка: услуга).
- **Когда:** «идёт» — статус не меняется.
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач или медсестра филиала](#rule-visit-clinicmedic) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-visit-addservice-guard-notclinicstaff)
   2. `услуга.действует` = «действует» — иначе [ServiceInactive](#serviceinactive) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-addservice-guard-serviceinactive)
   3. не (*услуга* ∈ `услуги`) — иначе [ServiceAlreadyAdded](#servicealreadyadded) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-addservice-guard-servicealreadyadded)
   4. `услуга.делает лаборатория` не указан **или** не `услуга.делает лаборатория` — иначе [LabTestNeedsOrder](#labtestneedsorder) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-addservice-guard-labtestneedsorder)
   5. (`услуга.нужно согласие` не указан **или** не `услуга.нужно согласие`) **или** `согласие на операцию` указан — иначе [ConsentMissing](#consentmissing) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-addservice-guard-consentmissing)
- **Меняет:** `услуги` ← `услуги` + {*услуга*}.
- **Где это видно:**
   - колонки: [`visit_service_codes.value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- **Примеры:** [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service) · [С согласием операцию отмечают](scenarios.md#sc-visit-operation) · [Обычной услуге согласие не нужно](scenarios.md#sc-visit-service-no-consent)
- **Отказы:** [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service) (LabTestNeedsOrder) · [Одну услугу — один раз](scenarios.md#sc-visit-add-service-twice) (ServiceAlreadyAdded) · [Недействующую услугу не отметить](scenarios.md#sc-visit-add-service-inactive) (ServiceInactive) · [Медсестра другого филиала услугу не отметит](scenarios.md#sc-visit-add-service-other-clinic) (NotClinicStaff) · [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent) (ConsentMissing) · [Завершённый приём не меняется](scenarios.md#sc-visit-closed) (VisitClosed)

<details class="check-examples op-tables" id="op-tables-visit-addservice"><summary>Транзакция и таблицы · 4</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_service_codes</code> — пишет</summary>

- пишет: [`value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- ссылается: [`visit_id`](schema.md#t-visit_service_codes "erc-visit_service_codes-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_service_codes)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>dict_service</code> — читает без блокировки</summary>

- читает без блокировки: [`is_active`](schema.md#t-dict_service "erc-dict_service-is_active"), [`lab_test`](schema.md#t-dict_service "erc-dict_service-lab_test"), [`needs_consent`](schema.md#t-dict_service "erc-dict_service-needs_consent")
- [вся таблица](schema.md#t-dict_service)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 5</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-addservice-guard-notclinicstaff"></a><a id="evidence-visit-addservice-guard-0"></a>**clinicMedic → NotClinicStaff**
  - **Условие выполнено · 7**
    - [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service)
    - [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service)
    - [Недействующую услугу не отметить](scenarios.md#sc-visit-add-service-inactive)
    - [Одну услугу — один раз](scenarios.md#sc-visit-add-service-twice)
    - [С согласием операцию отмечают](scenarios.md#sc-visit-operation)
    - [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent)
    - [Обычной услуге согласие не нужно](scenarios.md#sc-visit-service-no-consent)
  - **Отказ на этом условии · 1**
    - [Медсестра другого филиала услугу не отметит](scenarios.md#sc-visit-add-service-other-clinic)
- <a id="evidence-visit-addservice-guard-serviceinactive"></a><a id="evidence-visit-addservice-guard-1"></a>**service.status == 'Active' → ServiceInactive**
  - **Условие выполнено · 6**
    - [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service)
    - [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service)
    - [Одну услугу — один раз](scenarios.md#sc-visit-add-service-twice)
    - [С согласием операцию отмечают](scenarios.md#sc-visit-operation)
    - [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent)
    - [Обычной услуге согласие не нужно](scenarios.md#sc-visit-service-no-consent)
  - **Отказ на этом условии · 1**
    - [Недействующую услугу не отметить](scenarios.md#sc-visit-add-service-inactive)
- <a id="evidence-visit-addservice-guard-servicealreadyadded"></a><a id="evidence-visit-addservice-guard-2"></a>**\!(input.serviceCode in self.serviceCodes) → ServiceAlreadyAdded**
  - **Условие выполнено · 5**
    - [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service)
    - [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service)
    - [С согласием операцию отмечают](scenarios.md#sc-visit-operation)
    - [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent)
    - [Обычной услуге согласие не нужно](scenarios.md#sc-visit-service-no-consent)
  - **Отказ на этом условии · 1**
    - [Одну услугу — один раз](scenarios.md#sc-visit-add-service-twice)
- <a id="evidence-visit-addservice-guard-labtestneedsorder"></a><a id="evidence-visit-addservice-guard-3"></a>**\!has(service.labTest) \|\| \!service.labTest → LabTestNeedsOrder**
  - **Условие выполнено · 4**
    - [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service)
    - [С согласием операцию отмечают](scenarios.md#sc-visit-operation)
    - [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent)
    - [Обычной услуге согласие не нужно](scenarios.md#sc-visit-service-no-consent)
  - **Отказ на этом условии · 1**
    - [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service)
- <a id="evidence-visit-addservice-guard-consentmissing"></a><a id="evidence-visit-addservice-guard-4"></a>**\!has(service.needsConsent) \|\| \!service.needsConsent \|\| has(self.consent) → ConsentMissing**
  - **Условие выполнено · 3**
    - [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service)
    - [С согласием операцию отмечают](scenarios.md#sc-visit-operation)
    - [Обычной услуге согласие не нужно](scenarios.md#sc-visit-service-no-consent)
  - **Отказ на этом условии · 1**
    - [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent)

</details>

<details class="check-examples"><summary>Исходы условий · 17, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicMedic | 7: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service); [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); … | 1: [Медсестра другого филиала услугу не отметит](scenarios.md#sc-visit-add-service-other-clinic) |
| ↳ actor.id in clinic.vetIds | 6: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service); [Недействующую услугу не отметить](scenarios.md#sc-visit-add-service-inactive); … | 2: [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); [Медсестра другого филиала услугу не отметит](scenarios.md#sc-visit-add-service-other-clinic) |
| ↳ actor.id in clinic.nurseIds | 1: [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service) | 1: [Медсестра другого филиала услугу не отметит](scenarios.md#sc-visit-add-service-other-clinic) |
| service.status == 'Active' | 6: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service); [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); … | 1: [Недействующую услугу не отметить](scenarios.md#sc-visit-add-service-inactive) |
| \!(input.serviceCode in self.serviceCodes | 5: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service); [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); … | 1: [Одну услугу — один раз](scenarios.md#sc-visit-add-service-twice) |
| ↳ input.serviceCode in self.serviceCodes | 1: [Одну услугу — один раз](scenarios.md#sc-visit-add-service-twice) | 5: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service); [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); … |
| \!has(service.labTest) \|\| \!service.labTest | 4: [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); [С согласием операцию отмечают](scenarios.md#sc-visit-operation); … | 1: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service) |
| ↳ \!has(service.labTest) | 4: [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); [С согласием операцию отмечают](scenarios.md#sc-visit-operation); … | 1: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service) |
| ↳ ↳ has(service.labTest) | 1: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service) | 4: [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); [С согласием операцию отмечают](scenarios.md#sc-visit-operation); … |
| ↳ \!service.labTest | — | 1: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service) |
| ↳ ↳ service.labTest | 1: [Анализ отмечают направлением, а не как услугу](scenarios.md#sc-lab-add-service) | — |
| \!has(service.needsConsent) \|\| \!service.needsConsent \|\| has(self.consent) | 3: [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service); [С согласием операцию отмечают](scenarios.md#sc-visit-operation); … | 1: [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent) |
| ↳ \!has(service.needsConsent) | 1: [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service) | 3: [С согласием операцию отмечают](scenarios.md#sc-visit-operation); [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent); … |
| ↳ ↳ has(service.needsConsent) | 3: [С согласием операцию отмечают](scenarios.md#sc-visit-operation); [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent); … | 1: [Медсестра отмечает оказанную услугу](scenarios.md#sc-visit-add-service) |
| ↳ \!service.needsConsent | 1: [Обычной услуге согласие не нужно](scenarios.md#sc-visit-service-no-consent) | 2: [С согласием операцию отмечают](scenarios.md#sc-visit-operation); [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent) |
| ↳ ↳ service.needsConsent | 2: [С согласием операцию отмечают](scenarios.md#sc-visit-operation); [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent) | 1: [Обычной услуге согласие не нужно](scenarios.md#sc-visit-service-no-consent) |
| ↳ has(self.consent) | 1: [С согласием операцию отмечают](scenarios.md#sc-visit-operation) | 1: [Без согласия операцию не отметить](scenarios.md#sc-visit-operation-no-consent) |

</details>

<a id="removeservice"></a>

#### Убрать услугу · `RemoveService`

- **Кто:** врач, медсестра.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/remove-service`](api.md#op-removeservice).
- **Параметры:** *услуга* (строка).
- **Когда:** «идёт» — статус не меняется.
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач или медсестра филиала](#rule-visit-clinicmedic) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-visit-removeservice-guard-notclinicstaff)
   2. *услуга* ∈ `услуги` — иначе [ServiceNotAdded](#servicenotadded) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-removeservice-guard-servicenotadded)
   3. не хотя бы для одного из `услуги`: `код` = *услуга* **и** `делает лаборатория` указан **и** `делает лаборатория` — иначе [LabTestNeedsOrder](#labtestneedsorder) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-removeservice-guard-labtestneedsorder)
- **Меняет:** `услуги` ← `услуги` без *услуга*.
- **Где это видно:**
   - колонки: [`visit_service_codes.value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- **Примеры:** [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service)
- **Отказы:** [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service) (LabTestNeedsOrder) · [Неотмеченную услугу не убрать](scenarios.md#sc-visit-remove-service-absent) (ServiceNotAdded) · [Услугу убирает персонал своего филиала](scenarios.md#sc-visit-remove-service-other-clinic) (NotClinicStaff)

<details class="check-examples op-tables" id="op-tables-visit-removeservice"><summary>Транзакция и таблицы · 4</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_service_codes</code> — пишет</summary>

- пишет: [`value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- ссылается: [`visit_id`](schema.md#t-visit_service_codes "erc-visit_service_codes-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_service_codes)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>dict_service</code> — читает без блокировки</summary>

- читает без блокировки: [`code`](schema.md#t-dict_service "erc-dict_service-code"), [`lab_test`](schema.md#t-dict_service "erc-dict_service-lab_test")
- [вся таблица](schema.md#t-dict_service)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-removeservice-guard-notclinicstaff"></a><a id="evidence-visit-removeservice-guard-0"></a>**clinicMedic → NotClinicStaff**
  - **Условие выполнено · 3**
    - [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service)
    - [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service)
    - [Неотмеченную услугу не убрать](scenarios.md#sc-visit-remove-service-absent)
  - **Отказ на этом условии · 1**
    - [Услугу убирает персонал своего филиала](scenarios.md#sc-visit-remove-service-other-clinic)
- <a id="evidence-visit-removeservice-guard-servicenotadded"></a><a id="evidence-visit-removeservice-guard-1"></a>**input.serviceCode in self.serviceCodes → ServiceNotAdded**
  - **Условие выполнено · 2**
    - [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service)
    - [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service)
  - **Отказ на этом условии · 1**
    - [Неотмеченную услугу не убрать](scenarios.md#sc-visit-remove-service-absent)
- <a id="evidence-visit-removeservice-guard-labtestneedsorder"></a><a id="evidence-visit-removeservice-guard-2"></a>**\!services.exists(s, s.id == input.serviceCode && has(s.labTest) && s.labTest) → LabTestNeedsOrder**
  - **Условие выполнено · 1**
    - [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service)
  - **Отказ на этом условии · 1**
    - [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service)

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicMedic | 3: [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service); [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service); … | 1: [Услугу убирает персонал своего филиала](scenarios.md#sc-visit-remove-service-other-clinic) |
| ↳ actor.id in clinic.vetIds | 3: [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service); [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service); … | 1: [Услугу убирает персонал своего филиала](scenarios.md#sc-visit-remove-service-other-clinic) |
| ↳ actor.id in clinic.nurseIds | — | 1: [Услугу убирает персонал своего филиала](scenarios.md#sc-visit-remove-service-other-clinic) |
| input.serviceCode in self.serviceCodes | 2: [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service); [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service) | 1: [Неотмеченную услугу не убрать](scenarios.md#sc-visit-remove-service-absent) |
| \!services.exists(s, s.id == input.serviceCode && has(s.labTest) && s.labTest) | 1: [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service) | 1: [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service) |
| ↳ services.exists(s, s.id == input.serviceCode && has(s.labTest) && s.labTest) | 1: [Анализ убирают отменой направления, а не из услуг](scenarios.md#sc-lab-remove-service) | 1: [Ошибочно отмеченную услугу убирают](scenarios.md#sc-visit-remove-service) |

</details>

<a id="givedrug"></a>

#### Дать препарат · `GiveDrug`

Дать препарат: он списывается со склада филиала из партии, которая истекает раньше, и попадает в счёт. Просроченный не выдаётся; не хватает остатка — отказ.

- **Кто:** врач, медсестра.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/give-drug`](api.md#op-givedrug).
- **Параметры:**
   - *препарат на складе* (ссылка: препарат на складе)
   - *количество* (число, 2 знака после запятой; хранится целым × 100, единица drugUnit): не меньше 0,01 — иначе [QuantityInvalid](#quantityinvalid); не больше 1 000 000,00 — иначе [QuantityTooBig](#quantitytoobig)
- **Когда:** «идёт» → «идёт».
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач или медсестра филиала](#rule-visit-clinicmedic) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-visit-givedrug-guard-notclinicstaff)
   2. `препарат на складе.филиал` = `филиал` — иначе [DrugOfOtherClinic](#drugofotherclinic) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-givedrug-guard-drugofotherclinic)
   3. не хотя бы для одного из `препараты`: `препарат на складе` = *препарат на складе* — иначе [DrugAlreadyGiven](#drugalreadygiven) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-givedrug-guard-drugalreadygiven)
- **Меняет:** `препараты` ← `препараты` + {{stockId: *препарат на складе*, drugCode: `препарат на складе.препарат`, title: `препарат на складе.drug`.`title`, quantity: *количество*, price: `препарат на складе.drug`.`price`, cost: (`препарат на складе.drug`.`price` × *количество* + 50) ÷ 100}}; вызывает: [Выдать со склада](#takedrug) (препарат на складе).
- **Где это видно:**
   - колонки: [`visit_drugs.stock_id`](schema.md#t-visit_drugs "erc-visit_drugs-stock_id"), [`visit_drugs.drug_code`](schema.md#t-visit_drugs "erc-visit_drugs-drug_code"), [`visit_drugs.title`](schema.md#t-visit_drugs "erc-visit_drugs-title"), [`visit_drugs.quantity`](schema.md#t-visit_drugs "erc-visit_drugs-quantity"), [`visit_drugs.price`](schema.md#t-visit_drugs "erc-visit_drugs-price"), [`visit_drugs.cost`](schema.md#t-visit_drugs "erc-visit_drugs-cost"), [`visit.status`](schema.md#t-visit "erc-visit-status")
- **Примеры:** [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give) · [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest) · [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old) · [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day) · [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches) · [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches) · [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all) · [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up) · [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half) · [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down) · [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least) · [Последнюю ампулу получает первый приём, второму — отказ — шаг 1](scenarios.md#sc-stock-give-last-ampoule.1)
- **Отказы:** [На складе меньше, чем нужно, — отказ, партии не меняются](scenarios.md#sc-stock-give-not-enough) (NotEnoughDrug) · [Препарат есть только в другом филиале — отказ](scenarios.md#sc-stock-give-other-clinic) (DrugOfOtherClinic) · [Тот же препарат второй строкой не добавить](scenarios.md#sc-stock-give-twice) (DrugAlreadyGiven) · [На завершённом приёме препарат не дать](scenarios.md#sc-stock-give-visit-completed) (VisitClosed) · [Ноль не дать](scenarios.md#sc-stock-give-zero) (QuantityInvalid) · [Врач другого филиала препарат не даёт](scenarios.md#sc-stock-give-stranger) (NotClinicStaff) · [Партия, срок которой прошёл, нехватку не закрывает](scenarios.md#sc-stock-give-expired-does-not-count) (NotEnoughDrug) · [Миллион единиц — ещё допустимое количество, но на складе столько нет](scenarios.md#sc-stock-give-most) (NotEnoughDrug) · [Больше миллиона единиц за раз — опечатка](scenarios.md#sc-stock-give-too-big) (QuantityTooBig) · [Последнюю ампулу получает первый приём, второму — отказ — шаг 2](scenarios.md#sc-stock-give-last-ampoule.2) (NotEnoughDrug)

<details class="check-examples op-tables" id="op-tables-visit-givedrug"><summary>Транзакция и таблицы · 6</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём → Препарат на складе (`stock`) → Партия препарата (`stock.batches`, каждая из списка)

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>drug_stock</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_stock "erc-drug_stock-status")
- [вся таблица](schema.md#t-drug_stock)

</details>

<details><summary><code>drug_batch</code> — запирает, пишет, читает без блокировки</summary>

- пишет: [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left")
- читает без блокировки: [`stock_id`](schema.md#t-drug_batch "erc-drug_batch-stock_id"), [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`expires_on`](schema.md#t-drug_batch "erc-drug_batch-expires_on"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`number`](schema.md#t-drug_batch "erc-drug_batch-number")
- ссылается: [`stock_id`](schema.md#t-drug_batch "erc-drug_batch-stock_id") → `drug_stock`
- [вся таблица](schema.md#t-drug_batch)

</details>

<details><summary><code>visit_drugs</code> — пишет</summary>

- пишет: [`stock_id`](schema.md#t-visit_drugs "erc-visit_drugs-stock_id"), [`drug_code`](schema.md#t-visit_drugs "erc-visit_drugs-drug_code"), [`title`](schema.md#t-visit_drugs "erc-visit_drugs-title"), [`quantity`](schema.md#t-visit_drugs "erc-visit_drugs-quantity"), [`price`](schema.md#t-visit_drugs "erc-visit_drugs-price"), [`cost`](schema.md#t-visit_drugs "erc-visit_drugs-cost")
- ссылается: [`visit_id`](schema.md#t-visit_drugs "erc-visit_drugs-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_drugs)

</details>

<details><summary><code>drug_issue</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-drug_issue "erc-drug_issue-id"), [`status`](schema.md#t-drug_issue "erc-drug_issue-status"), [`visit_id`](schema.md#t-drug_issue "erc-drug_issue-visit_id"), [`clinic_id`](schema.md#t-drug_issue "erc-drug_issue-clinic_id"), [`stock_id`](schema.md#t-drug_issue "erc-drug_issue-stock_id"), [`batch_id`](schema.md#t-drug_issue "erc-drug_issue-batch_id"), [`quantity`](schema.md#t-drug_issue "erc-drug_issue-quantity"), [`issued_at`](schema.md#t-drug_issue "erc-drug_issue-issued_at")
- ссылается: [`visit_id`](schema.md#t-drug_issue "erc-drug_issue-visit_id") → `visit`, [`stock_id`](schema.md#t-drug_issue "erc-drug_issue-stock_id") → `drug_stock`, [`batch_id`](schema.md#t-drug_issue "erc-drug_issue-batch_id") → `drug_batch`
- [вся таблица](schema.md#t-drug_issue)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 5</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-givedrug-guard-quantity-quantityinvalid"></a><a id="evidence-visit-givedrug-guard-0"></a>**quantity · atLeast → QuantityInvalid**
  - **Условие выполнено · 19**
    - [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down)
    - [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half)
    - [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up)
    - [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give)
    - [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all)
    - [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest)
    - [Партия, срок которой прошёл, нехватку не закрывает](scenarios.md#sc-stock-give-expired-does-not-count)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1) · [шаг 2](scenarios.md#sc-stock-give-last-ampoule.2)
    - [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day)
    - [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least)
    - [Миллион единиц — ещё допустимое количество, но на складе столько нет](scenarios.md#sc-stock-give-most)
    - [На складе меньше, чем нужно, — отказ, партии не меняются](scenarios.md#sc-stock-give-not-enough)
    - [Препарат есть только в другом филиале — отказ](scenarios.md#sc-stock-give-other-clinic)
    - [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches)
    - [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old)
    - [Врач другого филиала препарат не даёт](scenarios.md#sc-stock-give-stranger)
    - [Больше миллиона единиц за раз — опечатка](scenarios.md#sc-stock-give-too-big)
    - [Тот же препарат второй строкой не добавить](scenarios.md#sc-stock-give-twice)
    - [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches)
  - **Отказ на этом условии · 1**
    - [Ноль не дать](scenarios.md#sc-stock-give-zero)
- <a id="evidence-visit-givedrug-guard-quantity-quantitytoobig"></a><a id="evidence-visit-givedrug-guard-1"></a>**quantity · atMost → QuantityTooBig**
  - **Условие выполнено · 18**
    - [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down)
    - [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half)
    - [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up)
    - [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give)
    - [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all)
    - [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest)
    - [Партия, срок которой прошёл, нехватку не закрывает](scenarios.md#sc-stock-give-expired-does-not-count)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1) · [шаг 2](scenarios.md#sc-stock-give-last-ampoule.2)
    - [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day)
    - [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least)
    - [Миллион единиц — ещё допустимое количество, но на складе столько нет](scenarios.md#sc-stock-give-most)
    - [На складе меньше, чем нужно, — отказ, партии не меняются](scenarios.md#sc-stock-give-not-enough)
    - [Препарат есть только в другом филиале — отказ](scenarios.md#sc-stock-give-other-clinic)
    - [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches)
    - [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old)
    - [Врач другого филиала препарат не даёт](scenarios.md#sc-stock-give-stranger)
    - [Тот же препарат второй строкой не добавить](scenarios.md#sc-stock-give-twice)
    - [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches)
  - **Отказ на этом условии · 1**
    - [Больше миллиона единиц за раз — опечатка](scenarios.md#sc-stock-give-too-big)
- <a id="evidence-visit-givedrug-guard-notclinicstaff"></a><a id="evidence-visit-givedrug-guard-2"></a>**clinicMedic → NotClinicStaff**
  - **Условие выполнено · 17**
    - [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down)
    - [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half)
    - [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up)
    - [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give)
    - [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all)
    - [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest)
    - [Партия, срок которой прошёл, нехватку не закрывает](scenarios.md#sc-stock-give-expired-does-not-count)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1) · [шаг 2](scenarios.md#sc-stock-give-last-ampoule.2)
    - [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day)
    - [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least)
    - [Миллион единиц — ещё допустимое количество, но на складе столько нет](scenarios.md#sc-stock-give-most)
    - [На складе меньше, чем нужно, — отказ, партии не меняются](scenarios.md#sc-stock-give-not-enough)
    - [Препарат есть только в другом филиале — отказ](scenarios.md#sc-stock-give-other-clinic)
    - [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches)
    - [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old)
    - [Тот же препарат второй строкой не добавить](scenarios.md#sc-stock-give-twice)
    - [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала препарат не даёт](scenarios.md#sc-stock-give-stranger)
- <a id="evidence-visit-givedrug-guard-drugofotherclinic"></a><a id="evidence-visit-givedrug-guard-3"></a>**stock.clinicId == self.clinicId → DrugOfOtherClinic**
  - **Условие выполнено · 16**
    - [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down)
    - [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half)
    - [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up)
    - [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give)
    - [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all)
    - [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest)
    - [Партия, срок которой прошёл, нехватку не закрывает](scenarios.md#sc-stock-give-expired-does-not-count)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1) · [шаг 2](scenarios.md#sc-stock-give-last-ampoule.2)
    - [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day)
    - [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least)
    - [Миллион единиц — ещё допустимое количество, но на складе столько нет](scenarios.md#sc-stock-give-most)
    - [На складе меньше, чем нужно, — отказ, партии не меняются](scenarios.md#sc-stock-give-not-enough)
    - [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches)
    - [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old)
    - [Тот же препарат второй строкой не добавить](scenarios.md#sc-stock-give-twice)
    - [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches)
  - **Отказ на этом условии · 1**
    - [Препарат есть только в другом филиале — отказ](scenarios.md#sc-stock-give-other-clinic)
- <a id="evidence-visit-givedrug-guard-drugalreadygiven"></a><a id="evidence-visit-givedrug-guard-4"></a>**\!self.drugs.exists(d, d.stockId == input.stockId) → DrugAlreadyGiven**
  - **Условие выполнено · 15**
    - [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down)
    - [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half)
    - [0,33 мл по 99,99 ₽ — 33,00 ₽](scenarios.md#sc-stock-cost-up)
    - [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give)
    - [Взяли всё до сотой — партии израсходованы](scenarios.md#sc-stock-give-all)
    - [Списывается партия, которая истекает раньше](scenarios.md#sc-stock-give-earliest)
    - [Партия, срок которой прошёл, нехватку не закрывает](scenarios.md#sc-stock-give-expired-does-not-count)
    - [Последнюю ампулу получает первый приём, второму — отказ](scenarios.md#sc-stock-give-last-ampoule) · [шаг 1](scenarios.md#sc-stock-give-last-ampoule.1) · [шаг 2](scenarios.md#sc-stock-give-last-ampoule.2)
    - [В последний день срока препарат ещё дают](scenarios.md#sc-stock-give-last-day)
    - [Меньше всего можно дать одну сотую](scenarios.md#sc-stock-give-least)
    - [Миллион единиц — ещё допустимое количество, но на складе столько нет](scenarios.md#sc-stock-give-most)
    - [На складе меньше, чем нужно, — отказ, партии не меняются](scenarios.md#sc-stock-give-not-enough)
    - [Партии истекают в один день — по очереди берутся обе, по номеру](scenarios.md#sc-stock-give-same-day-batches)
    - [Партия, срок которой прошёл вчера, пропускается, даже если её ещё не отметили просроченной](scenarios.md#sc-stock-give-skips-old)
    - [Одной партии не хватило — остальное из следующей](scenarios.md#sc-stock-give-two-batches)
  - **Отказ на этом условии · 1**
    - [Тот же препарат второй строкой не добавить](scenarios.md#sc-stock-give-twice)

</details>

<details class="check-examples"><summary>Исходы условий · 8</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.quantity &gt;= 1 | 20: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 1: [Ноль не дать](scenarios.md#sc-stock-give-zero) |
| input.quantity &lt;= 100000000 | 19: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 1: [Больше миллиона единиц за раз — опечатка](scenarios.md#sc-stock-give-too-big) |
| clinicMedic | 18: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 1: [Врач другого филиала препарат не даёт](scenarios.md#sc-stock-give-stranger) |
| ↳ actor.id in clinic.vetIds | 17: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 2: [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give); [Врач другого филиала препарат не даёт](scenarios.md#sc-stock-give-stranger) |
| ↳ actor.id in clinic.nurseIds | 1: [Медсестра даёт 2,50 мл — остаток меньше, в приёме строка с ценой](scenarios.md#sc-stock-give) | 1: [Врач другого филиала препарат не даёт](scenarios.md#sc-stock-give-stranger) |
| stock.clinicId == self.clinicId | 17: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 1: [Препарат есть только в другом филиале — отказ](scenarios.md#sc-stock-give-other-clinic) |
| \!self.drugs.exists(d, d.stockId == input.stockId) | 16: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … | 1: [Тот же препарат второй строкой не добавить](scenarios.md#sc-stock-give-twice) |
| ↳ self.drugs.exists(d, d.stockId == input.stockId) | 1: [Тот же препарат второй строкой не добавить](scenarios.md#sc-stock-give-twice) | 16: [0,49 мл по 0,01 ₽ — вниз](scenarios.md#sc-stock-cost-down); [0,50 мл по 0,01 ₽ — половина копейки вверх](scenarios.md#sc-stock-cost-half); … |

</details>

<a id="removedrug"></a>

#### Убрать препарат · `RemoveDrug`

Убрать препарат с приёма: всё взятое возвращается в те же партии. Вернуть часть нельзя — убирают и дают заново.

- **Кто:** врач, медсестра.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/remove-drug`](api.md#op-removedrug).
- **Параметры:** *препарат на складе* (строка).
- **Когда:** «идёт» → «идёт».
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач или медсестра филиала](#rule-visit-clinicmedic) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-visit-removedrug-guard-notclinicstaff)
   2. хотя бы для одного из `препараты`: `препарат на складе` = *препарат на складе* — иначе [DrugNotGiven](#drugnotgiven) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-removedrug-guard-drugnotgiven)
- **Меняет:** `препараты` ← (`препараты`, где `препарат на складе` ≠ *препарат на складе*); для каждого из `drugIssues`, где `выдача из партии.статус` = «выдано» **и** `выдача из партии.препарат на складе` = *препарат на складе*: [Вернуть выдачу](#returndrug).
- **Где это видно:**
   - колонки: [`visit_drugs.stock_id`](schema.md#t-visit_drugs "erc-visit_drugs-stock_id"), [`visit_drugs.drug_code`](schema.md#t-visit_drugs "erc-visit_drugs-drug_code"), [`visit_drugs.title`](schema.md#t-visit_drugs "erc-visit_drugs-title"), [`visit_drugs.quantity`](schema.md#t-visit_drugs "erc-visit_drugs-quantity"), [`visit_drugs.price`](schema.md#t-visit_drugs "erc-visit_drugs-price"), [`visit_drugs.cost`](schema.md#t-visit_drugs "erc-visit_drugs-cost"), [`visit.status`](schema.md#t-visit "erc-visit-status")
- **Примеры:** [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove) · [Взятое из двух партий вернулось в обе, израсходованная снова в наличии](scenarios.md#sc-stock-remove-two-batches) · [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired) · [Партию за время приёма списали — возвращённое тоже списано](scenarios.md#sc-stock-remove-written-off) · [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day)
- **Отказы:** [Препарат, которого не давали, не убрать](scenarios.md#sc-stock-remove-not-given) (DrugNotGiven) · [Медсестра другого филиала препарат не убирает](scenarios.md#sc-stock-remove-stranger) (NotClinicStaff) · [С завершённого приёма препарат не убрать](scenarios.md#sc-stock-remove-visit-completed) (VisitClosed)

<details class="check-examples op-tables" id="op-tables-visit-removedrug"><summary>Транзакция и таблицы · 5</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём → Выдача из партии (`drugIssues`, каждая из списка) → Партия препарата (`drugIssues.batch`, каждая из списка)

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>drug_issue</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_issue "erc-drug_issue-status")
- ссылается: [`visit_id`](schema.md#t-drug_issue "erc-drug_issue-visit_id") → `visit`, [`batch_id`](schema.md#t-drug_issue "erc-drug_issue-batch_id") → `drug_batch`
- [вся таблица](schema.md#t-drug_issue)

</details>

<details><summary><code>drug_batch</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`written_off`](schema.md#t-drug_batch "erc-drug_batch-written_off")
- [вся таблица](schema.md#t-drug_batch)

</details>

<details><summary><code>visit_drugs</code> — пишет</summary>

- пишет: [`stock_id`](schema.md#t-visit_drugs "erc-visit_drugs-stock_id"), [`drug_code`](schema.md#t-visit_drugs "erc-visit_drugs-drug_code"), [`title`](schema.md#t-visit_drugs "erc-visit_drugs-title"), [`quantity`](schema.md#t-visit_drugs "erc-visit_drugs-quantity"), [`price`](schema.md#t-visit_drugs "erc-visit_drugs-price"), [`cost`](schema.md#t-visit_drugs "erc-visit_drugs-cost")
- ссылается: [`visit_id`](schema.md#t-visit_drugs "erc-visit_drugs-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_drugs)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-removedrug-guard-notclinicstaff"></a><a id="evidence-visit-removedrug-guard-0"></a>**clinicMedic → NotClinicStaff**
  - **Условие выполнено · 6**
    - [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove)
    - [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired)
    - [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day)
    - [Препарат, которого не давали, не убрать](scenarios.md#sc-stock-remove-not-given)
    - [Взятое из двух партий вернулось в обе, израсходованная снова в наличии](scenarios.md#sc-stock-remove-two-batches)
    - [Партию за время приёма списали — возвращённое тоже списано](scenarios.md#sc-stock-remove-written-off)
  - **Отказ на этом условии · 1**
    - [Медсестра другого филиала препарат не убирает](scenarios.md#sc-stock-remove-stranger)
- <a id="evidence-visit-removedrug-guard-drugnotgiven"></a><a id="evidence-visit-removedrug-guard-1"></a>**self.drugs.exists(d, d.stockId == input.stockId) → DrugNotGiven**
  - **Условие выполнено · 5**
    - [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove)
    - [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired)
    - [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day)
    - [Взятое из двух партий вернулось в обе, израсходованная снова в наличии](scenarios.md#sc-stock-remove-two-batches)
    - [Партию за время приёма списали — возвращённое тоже списано](scenarios.md#sc-stock-remove-written-off)
  - **Отказ на этом условии · 1**
    - [Препарат, которого не давали, не убрать](scenarios.md#sc-stock-remove-not-given)

</details>

<details class="check-examples"><summary>Исходы условий · 4</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicMedic | 6: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); … | 1: [Медсестра другого филиала препарат не убирает](scenarios.md#sc-stock-remove-stranger) |
| ↳ actor.id in clinic.vetIds | 5: [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); [В последний день срока возвращённая партия снова в наличии](scenarios.md#sc-stock-remove-last-day); … | 2: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Медсестра другого филиала препарат не убирает](scenarios.md#sc-stock-remove-stranger) |
| ↳ actor.id in clinic.nurseIds | 1: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove) | 1: [Медсестра другого филиала препарат не убирает](scenarios.md#sc-stock-remove-stranger) |
| self.drugs.exists(d, d.stockId == input.stockId) | 5: [Препарат убрали — количество вернулось в ту же партию](scenarios.md#sc-stock-remove); [Партия за время приёма истекла — количество вернулось, но она просрочена](scenarios.md#sc-stock-remove-expired); … | 1: [Препарат, которого не давали, не убрать](scenarios.md#sc-stock-remove-not-given) |

</details>

<a id="orderlabtest"></a>

#### Направить на анализ · `OrderLabTest`

Направить на анализ во внешнюю лабораторию: анализ — среди услуг приёма, заявку отправляет сервис.

- **Кто:** врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/order-lab-test`](api.md#op-orderlabtest).
- **Параметры:** *анализ* (ссылка: услуга).
- **Когда:** «идёт» → «идёт».
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач филиала](#rule-visit-clinicvet) — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-visit-orderlabtest-guard-notclinicvet)
   2. `анализ.действует` = «действует» — иначе [ServiceInactive](#serviceinactive) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-orderlabtest-guard-serviceinactive)
   3. `анализ.делает лаборатория` указан **и** `анализ.делает лаборатория` — иначе [NotLabTest](#notlabtest) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-orderlabtest-guard-notlabtest)
   4. не (*анализ* ∈ `услуги`) — иначе [ServiceAlreadyAdded](#servicealreadyadded) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-orderlabtest-guard-servicealreadyadded)
- **Меняет:** `услуги` ← `услуги` + {*анализ*}; создаёт: направление на анализ в статусе «ждёт отправки» (`приём` ← `приём`, `филиал` ← `филиал`, `питомец` ← `питомец`, `владелец` ← `владелец`, `врач приёма` ← `врач`, `анализ` ← *анализ*, `отправить с` ← now).
- **События:** [Направили на анализ](#labtestordered) (о созданном).
- **Где это видно:**
   - колонки: [`visit_service_codes.value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value"), [`visit.status`](schema.md#t-visit "erc-visit-status")
- **Примеры:** [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order) · [Направил другой врач филиала — отвечает врач приёма](scenarios.md#sc-lab-order-colleague) · [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again)
- **Отказы:** [Врач другого филиала не направит](scenarios.md#sc-lab-order-other-clinic) (NotClinicVet) · [После завершения приёма не направить](scenarios.md#sc-lab-order-completed) (VisitClosed) · [Обычную услугу в лабораторию не направить](scenarios.md#sc-lab-order-not-lab) (NotLabTest) · [Услуга без отметки — не анализ](scenarios.md#sc-lab-order-unmarked) (NotLabTest) · [Анализа больше нет в прейскуранте](scenarios.md#sc-lab-order-inactive) (ServiceInactive) · [Тот же анализ на приёме второй раз](scenarios.md#sc-lab-order-twice) (ServiceAlreadyAdded)

<details class="check-examples op-tables" id="op-tables-visit-orderlabtest"><summary>Транзакция и таблицы · 5</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_service_codes</code> — пишет</summary>

- пишет: [`value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- ссылается: [`visit_id`](schema.md#t-visit_service_codes "erc-visit_service_codes-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_service_codes)

</details>

<details><summary><code>lab_order</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-lab_order "erc-lab_order-id"), [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`visit_id`](schema.md#t-lab_order "erc-lab_order-visit_id"), [`clinic_id`](schema.md#t-lab_order "erc-lab_order-clinic_id"), [`pet_id`](schema.md#t-lab_order "erc-lab_order-pet_id"), [`owner_id`](schema.md#t-lab_order "erc-lab_order-owner_id"), [`vet_id`](schema.md#t-lab_order "erc-lab_order-vet_id"), [`service_code`](schema.md#t-lab_order "erc-lab_order-service_code"), [`submitted_at`](schema.md#t-lab_order "erc-lab_order-submitted_at")
- ссылается: [`visit_id`](schema.md#t-lab_order "erc-lab_order-visit_id") → `visit`, [`service_code`](schema.md#t-lab_order "erc-lab_order-service_code") → `dict_service`
- [вся таблица](schema.md#t-lab_order)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>dict_service</code> — читает без блокировки</summary>

- читает без блокировки: [`is_active`](schema.md#t-dict_service "erc-dict_service-is_active"), [`lab_test`](schema.md#t-dict_service "erc-dict_service-lab_test")
- [вся таблица](schema.md#t-dict_service)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 4</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-orderlabtest-guard-notclinicvet"></a><a id="evidence-visit-orderlabtest-guard-0"></a>**clinicVet → NotClinicVet**
  - **Условие выполнено · 7**
    - [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order)
    - [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again)
    - [Направил другой врач филиала — отвечает врач приёма](scenarios.md#sc-lab-order-colleague)
    - [Анализа больше нет в прейскуранте](scenarios.md#sc-lab-order-inactive)
    - [Обычную услугу в лабораторию не направить](scenarios.md#sc-lab-order-not-lab)
    - [Тот же анализ на приёме второй раз](scenarios.md#sc-lab-order-twice)
    - [Услуга без отметки — не анализ](scenarios.md#sc-lab-order-unmarked)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала не направит](scenarios.md#sc-lab-order-other-clinic)
- <a id="evidence-visit-orderlabtest-guard-serviceinactive"></a><a id="evidence-visit-orderlabtest-guard-1"></a>**service.status == 'Active' → ServiceInactive**
  - **Условие выполнено · 6**
    - [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order)
    - [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again)
    - [Направил другой врач филиала — отвечает врач приёма](scenarios.md#sc-lab-order-colleague)
    - [Обычную услугу в лабораторию не направить](scenarios.md#sc-lab-order-not-lab)
    - [Тот же анализ на приёме второй раз](scenarios.md#sc-lab-order-twice)
    - [Услуга без отметки — не анализ](scenarios.md#sc-lab-order-unmarked)
  - **Отказ на этом условии · 1**
    - [Анализа больше нет в прейскуранте](scenarios.md#sc-lab-order-inactive)
- <a id="evidence-visit-orderlabtest-guard-notlabtest"></a><a id="evidence-visit-orderlabtest-guard-2"></a>**has(service.labTest) && service.labTest → NotLabTest**
  - **Условие выполнено · 4**
    - [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order)
    - [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again)
    - [Направил другой врач филиала — отвечает врач приёма](scenarios.md#sc-lab-order-colleague)
    - [Тот же анализ на приёме второй раз](scenarios.md#sc-lab-order-twice)
  - **Отказ на этом условии · 2**
    - [Обычную услугу в лабораторию не направить](scenarios.md#sc-lab-order-not-lab)
    - [Услуга без отметки — не анализ](scenarios.md#sc-lab-order-unmarked)
- <a id="evidence-visit-orderlabtest-guard-servicealreadyadded"></a><a id="evidence-visit-orderlabtest-guard-3"></a>**\!(input.serviceCode in self.serviceCodes) → ServiceAlreadyAdded**
  - **Условие выполнено · 3**
    - [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order)
    - [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again)
    - [Направил другой врач филиала — отвечает врач приёма](scenarios.md#sc-lab-order-colleague)
  - **Отказ на этом условии · 1**
    - [Тот же анализ на приёме второй раз](scenarios.md#sc-lab-order-twice)

</details>

<details class="check-examples"><summary>Исходы условий · 7</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicVet | 7: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order); [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again); … | 1: [Врач другого филиала не направит](scenarios.md#sc-lab-order-other-clinic) |
| service.status == 'Active' | 6: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order); [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again); … | 1: [Анализа больше нет в прейскуранте](scenarios.md#sc-lab-order-inactive) |
| has(service.labTest) && service.labTest | 4: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order); [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again); … | 2: [Обычную услугу в лабораторию не направить](scenarios.md#sc-lab-order-not-lab); [Услуга без отметки — не анализ](scenarios.md#sc-lab-order-unmarked) |
| ↳ has(service.labTest) | 5: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order); [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again); … | 1: [Услуга без отметки — не анализ](scenarios.md#sc-lab-order-unmarked) |
| ↳ service.labTest | 4: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order); [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again); … | 1: [Обычную услугу в лабораторию не направить](scenarios.md#sc-lab-order-not-lab) |
| \!(input.serviceCode in self.serviceCodes | 3: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order); [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again); … | 1: [Тот же анализ на приёме второй раз](scenarios.md#sc-lab-order-twice) |
| ↳ input.serviceCode in self.serviceCodes | 1: [Тот же анализ на приёме второй раз](scenarios.md#sc-lab-order-twice) | 3: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order); [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again); … |

</details>

<a id="droplabtest"></a>

#### Убрать анализ · `DropLabTest`

Направление отменено или лаборатория отказала — анализа в услугах больше нет.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другие команды: [Направление на анализ: Отменить направление](#cancellaborder), [Направление на анализ: Лаборатория отказала](#rejectlaborder).
- **Параметры:** *serviceCode* (строка).
- **Когда:** «идёт» — статус не меняется.
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Меняет:** `услуги` ← `услуги` без *serviceCode*.
- **Где это видно:**
   - колонки: [`visit_service_codes.value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-visit-droplabtest"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_service_codes</code> — пишет</summary>

- пишет: [`value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- ссылается: [`visit_id`](schema.md#t-visit_service_codes "erc-visit_service_codes-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_service_codes)

</details>

</details>

<a id="vaccinate"></a>

#### Сделать прививку · `Vaccinate`

Сделать прививку: у питомца появляется прививка со сроком следующей (интервал — по виду животного), прежняя прививка той же вакциной заменяется новой.

- **Кто:** врач, медсестра.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/vaccinate`](api.md#op-vaccinate).
- **Параметры:** *вакцина* (ссылка: вакцина).
- **Когда:** «идёт» → «идёт».
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач или медсестра филиала](#rule-visit-clinicmedic) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-visit-vaccinate-guard-notclinicstaff)
   2. `вакцина.действует` = «действует» — иначе [VaccineInactive](#vaccineinactive) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-vaccinate-guard-vaccineinactive)
   3. не (*вакцина* ∈ `прививки`) — иначе [AlreadyVaccinated](#alreadyvaccinated) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-vaccinate-guard-alreadyvaccinated)
- **Меняет:** `прививки` ← `прививки` + {*вакцина*}; вызывает: [Записать прививку](#recordvaccination).
- **Где это видно:**
   - колонки: [`visit_vaccine_codes.value`](schema.md#t-visit_vaccine_codes "erc-visit_vaccine_codes-value"), [`visit.status`](schema.md#t-visit "erc-visit-status")
- **Примеры:** [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate) · [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval) · [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active)
- **Отказы:** [Одной вакциной на приёме — один раз](scenarios.md#sc-visit-vaccinate-twice) (AlreadyVaccinated) · [Недействующей вакциной не привить](scenarios.md#sc-visit-vaccinate-inactive) (VaccineInactive) · [Прививку делает персонал своего филиала](scenarios.md#sc-visit-vaccinate-other-clinic) (NotClinicStaff)

<details class="check-examples op-tables" id="op-tables-visit-vaccinate"><summary>Транзакция и таблицы · 7</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём → Питомец (`pet`) → Прививка (`pet.vaccinations`, каждая из списка)

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- ссылается: [`pet_id`](schema.md#t-visit "erc-visit-pet_id") → `pet`
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>pet</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status")
- ссылается: [`species`](schema.md#t-pet "erc-pet-species") → `dict_species`
- [вся таблица](schema.md#t-pet)

</details>

<details><summary><code>vaccination</code> — запирает, создаёт запись</summary>

- пишет: [`id`](schema.md#t-vaccination "erc-vaccination-id"), [`status`](schema.md#t-vaccination "erc-vaccination-status"), [`pet_id`](schema.md#t-vaccination "erc-vaccination-pet_id"), [`owner_id`](schema.md#t-vaccination "erc-vaccination-owner_id"), [`clinic_id`](schema.md#t-vaccination "erc-vaccination-clinic_id"), [`visit_id`](schema.md#t-vaccination "erc-vaccination-visit_id"), [`vaccine_code`](schema.md#t-vaccination "erc-vaccination-vaccine_code"), [`given_on`](schema.md#t-vaccination "erc-vaccination-given_on"), [`due_on`](schema.md#t-vaccination "erc-vaccination-due_on")
- ссылается: [`pet_id`](schema.md#t-vaccination "erc-vaccination-pet_id") → `pet`, [`visit_id`](schema.md#t-vaccination "erc-vaccination-visit_id") → `visit`, [`vaccine_code`](schema.md#t-vaccination "erc-vaccination-vaccine_code") → `dict_vaccine`
- [вся таблица](schema.md#t-vaccination)

</details>

<details><summary><code>visit_vaccine_codes</code> — пишет</summary>

- пишет: [`value`](schema.md#t-visit_vaccine_codes "erc-visit_vaccine_codes-value")
- ссылается: [`visit_id`](schema.md#t-visit_vaccine_codes "erc-visit_vaccine_codes-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_vaccine_codes)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>dict_vaccine</code> — читает без блокировки</summary>

- читает без блокировки: [`is_active`](schema.md#t-dict_vaccine "erc-dict_vaccine-is_active")
- [вся таблица](schema.md#t-dict_vaccine)

</details>

<details><summary><code>dict_species</code> — читает без блокировки</summary>

- читает без блокировки: [`vaccination_interval_days`](schema.md#t-dict_species "erc-dict_species-vaccination_interval_days")
- [вся таблица](schema.md#t-dict_species)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-vaccinate-guard-notclinicstaff"></a><a id="evidence-visit-vaccinate-guard-0"></a>**clinicMedic → NotClinicStaff**
  - **Условие выполнено · 5**
    - [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate)
    - [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active)
    - [Недействующей вакциной не привить](scenarios.md#sc-visit-vaccinate-inactive)
    - [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval)
    - [Одной вакциной на приёме — один раз](scenarios.md#sc-visit-vaccinate-twice)
  - **Отказ на этом условии · 1**
    - [Прививку делает персонал своего филиала](scenarios.md#sc-visit-vaccinate-other-clinic)
- <a id="evidence-visit-vaccinate-guard-vaccineinactive"></a><a id="evidence-visit-vaccinate-guard-1"></a>**vaccine.status == 'Active' → VaccineInactive**
  - **Условие выполнено · 4**
    - [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate)
    - [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active)
    - [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval)
    - [Одной вакциной на приёме — один раз](scenarios.md#sc-visit-vaccinate-twice)
  - **Отказ на этом условии · 1**
    - [Недействующей вакциной не привить](scenarios.md#sc-visit-vaccinate-inactive)
- <a id="evidence-visit-vaccinate-guard-alreadyvaccinated"></a><a id="evidence-visit-vaccinate-guard-2"></a>**\!(input.vaccineCode in self.vaccineCodes) → AlreadyVaccinated**
  - **Условие выполнено · 3**
    - [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate)
    - [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active)
    - [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval)
  - **Отказ на этом условии · 1**
    - [Одной вакциной на приёме — один раз](scenarios.md#sc-visit-vaccinate-twice)

</details>

<details class="check-examples"><summary>Исходы условий · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicMedic | 5: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate); [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active); … | 1: [Прививку делает персонал своего филиала](scenarios.md#sc-visit-vaccinate-other-clinic) |
| ↳ actor.id in clinic.vetIds | 4: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate); [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active); … | 2: [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval); [Прививку делает персонал своего филиала](scenarios.md#sc-visit-vaccinate-other-clinic) |
| ↳ actor.id in clinic.nurseIds | 1: [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval) | 1: [Прививку делает персонал своего филиала](scenarios.md#sc-visit-vaccinate-other-clinic) |
| vaccine.status == 'Active' | 4: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate); [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active); … | 1: [Недействующей вакциной не привить](scenarios.md#sc-visit-vaccinate-inactive) |
| \!(input.vaccineCode in self.vaccineCodes | 3: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate); [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active); … | 1: [Одной вакциной на приёме — один раз](scenarios.md#sc-visit-vaccinate-twice) |
| ↳ input.vaccineCode in self.vaccineCodes | 1: [Одной вакциной на приёме — один раз](scenarios.md#sc-visit-vaccinate-twice) | 3: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate); [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active); … |

</details>

<a id="attachfile"></a>

#### Приложить файл · `AttachFile`

Приложить анализ или снимок. Файл приходит вместе с запросом; вид — по содержимому, а не по имени.

- **Кто:** врач (вместе с файлом).
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/attach-file`](api.md#op-attachfile) — форма с файлом.
- **Параметры:**
   - *файл* (строка)
   - *имя файла* (строка)
   - *вид* (строка): одно из: `application/pdf`, `image/jpeg`, `image/png` — иначе [FileTypeNotAllowed](#filetypenotallowed)
   - *размер* (целое): не меньше 1 — иначе [FileEmpty](#fileempty); не больше 20971520 — иначе [FileTooLarge](#filetoolarge)
- **Когда:** «идёт» — статус не меняется.
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач филиала](#rule-visit-clinicvet) — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-visit-attachfile-guard-notclinicvet)
   2. не хотя бы для одного из `файлы`: `файл` = *файл* — иначе [FileAlreadyAttached](#filealreadyattached) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-attachfile-guard-filealreadyattached)
   3. размер `файлы` < 10 — иначе [TooManyFiles](#toomanyfiles) · [Сценарии](#evidence-visit-attachfile-guard-toomanyfiles)
- **Меняет:** `файлы` ← `файлы` + {{fileId: *файл*, fileName: *имя файла*, contentType: *вид*, size: *размер*, addedAt: now}}.
- **Где это видно:**
   - колонки: [`visit_files.file_id`](schema.md#t-visit_files "erc-visit_files-file_id"), [`visit_files.file_name`](schema.md#t-visit_files "erc-visit_files-file_name"), [`visit_files.content_type`](schema.md#t-visit_files "erc-visit_files-content_type"), [`visit_files.size`](schema.md#t-visit_files "erc-visit_files-size"), [`visit_files.added_at`](schema.md#t-visit_files "erc-visit_files-added_at")
- **Примеры:** [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file) · [Файл ровно 20 МБ принимается](scenarios.md#sc-visit-attach-file-largest) · [Файл в один байт принимается](scenarios.md#sc-visit-attach-file-smallest) · [Десятый файл принимается](scenarios.md#sc-visit-attach-file-tenth)
- **Отказы:** [Файл больше 20 МБ не приложить](scenarios.md#sc-visit-attach-file-too-large) (FileTooLarge) · [Пустой файл не приложить](scenarios.md#sc-visit-attach-file-empty) (FileEmpty) · [Файл другого вида не приложить](scenarios.md#sc-visit-attach-file-type) (FileTypeNotAllowed) · [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh) (TooManyFiles) · [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice) (FileAlreadyAttached) · [Врач другого филиала файл не приложит](scenarios.md#sc-visit-attach-file-other-clinic) (NotClinicVet) · [К завершённому приёму файл не приложить](scenarios.md#sc-visit-attach-file-completed) (VisitClosed)

<details class="check-examples op-tables" id="op-tables-visit-attachfile"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_files</code> — пишет</summary>

- пишет: [`file_id`](schema.md#t-visit_files "erc-visit_files-file_id"), [`file_name`](schema.md#t-visit_files "erc-visit_files-file_name"), [`content_type`](schema.md#t-visit_files "erc-visit_files-content_type"), [`size`](schema.md#t-visit_files "erc-visit_files-size"), [`added_at`](schema.md#t-visit_files "erc-visit_files-added_at")
- ссылается: [`visit_id`](schema.md#t-visit_files "erc-visit_files-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_files)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 6</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-attachfile-guard-contenttype-filetypenotallowed"></a><a id="evidence-visit-attachfile-guard-0"></a>**contentType · oneOf → FileTypeNotAllowed**
  - **Условие выполнено · 9**
    - [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file)
    - [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh)
    - [Пустой файл не приложить](scenarios.md#sc-visit-attach-file-empty)
    - [Файл ровно 20 МБ принимается](scenarios.md#sc-visit-attach-file-largest)
    - [Врач другого филиала файл не приложит](scenarios.md#sc-visit-attach-file-other-clinic)
    - [Файл в один байт принимается](scenarios.md#sc-visit-attach-file-smallest)
    - [Десятый файл принимается](scenarios.md#sc-visit-attach-file-tenth)
    - [Файл больше 20 МБ не приложить](scenarios.md#sc-visit-attach-file-too-large)
    - [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice)
  - **Отказ на этом условии · 1**
    - [Файл другого вида не приложить](scenarios.md#sc-visit-attach-file-type)
- <a id="evidence-visit-attachfile-guard-size-fileempty"></a><a id="evidence-visit-attachfile-guard-1"></a>**size · atLeast → FileEmpty**
  - **Условие выполнено · 8**
    - [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file)
    - [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh)
    - [Файл ровно 20 МБ принимается](scenarios.md#sc-visit-attach-file-largest)
    - [Врач другого филиала файл не приложит](scenarios.md#sc-visit-attach-file-other-clinic)
    - [Файл в один байт принимается](scenarios.md#sc-visit-attach-file-smallest)
    - [Десятый файл принимается](scenarios.md#sc-visit-attach-file-tenth)
    - [Файл больше 20 МБ не приложить](scenarios.md#sc-visit-attach-file-too-large)
    - [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice)
  - **Отказ на этом условии · 1**
    - [Пустой файл не приложить](scenarios.md#sc-visit-attach-file-empty)
- <a id="evidence-visit-attachfile-guard-size-filetoolarge"></a><a id="evidence-visit-attachfile-guard-2"></a>**size · atMost → FileTooLarge**
  - **Условие выполнено · 7**
    - [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file)
    - [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh)
    - [Файл ровно 20 МБ принимается](scenarios.md#sc-visit-attach-file-largest)
    - [Врач другого филиала файл не приложит](scenarios.md#sc-visit-attach-file-other-clinic)
    - [Файл в один байт принимается](scenarios.md#sc-visit-attach-file-smallest)
    - [Десятый файл принимается](scenarios.md#sc-visit-attach-file-tenth)
    - [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice)
  - **Отказ на этом условии · 1**
    - [Файл больше 20 МБ не приложить](scenarios.md#sc-visit-attach-file-too-large)
- <a id="evidence-visit-attachfile-guard-notclinicvet"></a><a id="evidence-visit-attachfile-guard-3"></a>**clinicVet → NotClinicVet**
  - **Условие выполнено · 6**
    - [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file)
    - [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh)
    - [Файл ровно 20 МБ принимается](scenarios.md#sc-visit-attach-file-largest)
    - [Файл в один байт принимается](scenarios.md#sc-visit-attach-file-smallest)
    - [Десятый файл принимается](scenarios.md#sc-visit-attach-file-tenth)
    - [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала файл не приложит](scenarios.md#sc-visit-attach-file-other-clinic)
- <a id="evidence-visit-attachfile-guard-filealreadyattached"></a><a id="evidence-visit-attachfile-guard-4"></a>**\!self.files.exists(f, f.fileId == input.fileId) → FileAlreadyAttached**
  - **Условие выполнено · 5**
    - [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file)
    - [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh)
    - [Файл ровно 20 МБ принимается](scenarios.md#sc-visit-attach-file-largest)
    - [Файл в один байт принимается](scenarios.md#sc-visit-attach-file-smallest)
    - [Десятый файл принимается](scenarios.md#sc-visit-attach-file-tenth)
  - **Отказ на этом условии · 1**
    - [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice)
- <a id="evidence-visit-attachfile-guard-toomanyfiles"></a><a id="evidence-visit-attachfile-guard-5"></a>**size(self.files) &lt; 10 → TooManyFiles**
  - **Условие выполнено · 4**
    - [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file)
    - [Файл ровно 20 МБ принимается](scenarios.md#sc-visit-attach-file-largest)
    - [Файл в один байт принимается](scenarios.md#sc-visit-attach-file-smallest)
    - [Десятый файл принимается](scenarios.md#sc-visit-attach-file-tenth)
  - **Отказ на этом условии · 1**
    - [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh)

</details>

<details class="check-examples"><summary>Исходы условий · 7</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.contentType in \['application/pdf', 'image/jpeg', 'image/png'\] | 9: [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file); [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh); … | 1: [Файл другого вида не приложить](scenarios.md#sc-visit-attach-file-type) |
| input.size &gt;= 1 | 8: [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file); [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh); … | 1: [Пустой файл не приложить](scenarios.md#sc-visit-attach-file-empty) |
| input.size &lt;= 20971520 | 7: [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file); [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh); … | 1: [Файл больше 20 МБ не приложить](scenarios.md#sc-visit-attach-file-too-large) |
| clinicVet | 6: [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file); [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh); … | 1: [Врач другого филиала файл не приложит](scenarios.md#sc-visit-attach-file-other-clinic) |
| \!self.files.exists(f, f.fileId == input.fileId) | 5: [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file); [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh); … | 1: [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice) |
| ↳ self.files.exists(f, f.fileId == input.fileId) | 1: [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice) | 5: [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file); [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh); … |
| size(self.files) &lt; 10 | 4: [Врач прикладывает анализ к приёму](scenarios.md#sc-visit-attach-file); [Файл ровно 20 МБ принимается](scenarios.md#sc-visit-attach-file-largest); … | 1: [Одиннадцатый файл не приложить](scenarios.md#sc-visit-attach-file-eleventh) |

</details>

<a id="removefile"></a>

#### Убрать файл · `RemoveFile`

Убрать ошибочно приложенный файл: он удаляется из хранилища, запись о нём остаётся в журнале.

- **Кто:** врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/remove-file`](api.md#op-removefile).
- **Параметры:** *файл* (строка).
- **Когда:** «идёт» — статус не меняется.
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач филиала](#rule-visit-clinicvet) — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-visit-removefile-guard-notclinicvet)
   2. хотя бы для одного из `файлы`: `файл` = *файл* — иначе [FileNotAttached](#filenotattached) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-visit-removefile-guard-filenotattached)
- **Меняет:** `файлы` ← (`файлы`, где `файл` ≠ *файл*).
- **Где это видно:**
   - колонки: [`visit_files.file_id`](schema.md#t-visit_files "erc-visit_files-file_id"), [`visit_files.file_name`](schema.md#t-visit_files "erc-visit_files-file_name"), [`visit_files.content_type`](schema.md#t-visit_files "erc-visit_files-content_type"), [`visit_files.size`](schema.md#t-visit_files "erc-visit_files-size"), [`visit_files.added_at`](schema.md#t-visit_files "erc-visit_files-added_at")
- **Примеры:** [Врач убирает ошибочный файл](scenarios.md#sc-visit-remove-file)
- **Отказы:** [Файла нет — убирать нечего](scenarios.md#sc-visit-remove-file-absent) (FileNotAttached) · [Врач другого филиала файл не уберёт](scenarios.md#sc-visit-remove-file-other-clinic) (NotClinicVet) · [У завершённого приёма файл не убрать](scenarios.md#sc-visit-remove-file-completed) (VisitClosed)

<details class="check-examples op-tables" id="op-tables-visit-removefile"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_files</code> — пишет</summary>

- пишет: [`file_id`](schema.md#t-visit_files "erc-visit_files-file_id"), [`file_name`](schema.md#t-visit_files "erc-visit_files-file_name"), [`content_type`](schema.md#t-visit_files "erc-visit_files-content_type"), [`size`](schema.md#t-visit_files "erc-visit_files-size"), [`added_at`](schema.md#t-visit_files "erc-visit_files-added_at")
- ссылается: [`visit_id`](schema.md#t-visit_files "erc-visit_files-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_files)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-removefile-guard-notclinicvet"></a><a id="evidence-visit-removefile-guard-0"></a>**clinicVet → NotClinicVet**
  - **Условие выполнено · 2**
    - [Врач убирает ошибочный файл](scenarios.md#sc-visit-remove-file)
    - [Файла нет — убирать нечего](scenarios.md#sc-visit-remove-file-absent)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала файл не уберёт](scenarios.md#sc-visit-remove-file-other-clinic)
- <a id="evidence-visit-removefile-guard-filenotattached"></a><a id="evidence-visit-removefile-guard-1"></a>**self.files.exists(f, f.fileId == input.fileId) → FileNotAttached**
  - **Условие выполнено · 1**
    - [Врач убирает ошибочный файл](scenarios.md#sc-visit-remove-file)
  - **Отказ на этом условии · 1**
    - [Файла нет — убирать нечего](scenarios.md#sc-visit-remove-file-absent)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicVet | 2: [Врач убирает ошибочный файл](scenarios.md#sc-visit-remove-file); [Файла нет — убирать нечего](scenarios.md#sc-visit-remove-file-absent) | 1: [Врач другого филиала файл не уберёт](scenarios.md#sc-visit-remove-file-other-clinic) |
| self.files.exists(f, f.fileId == input.fileId) | 1: [Врач убирает ошибочный файл](scenarios.md#sc-visit-remove-file) | 1: [Файла нет — убирать нечего](scenarios.md#sc-visit-remove-file-absent) |

</details>

<a id="attachconsent"></a>

#### Приложить согласие · `AttachConsent`

Приложить скан подписанного согласия на операцию. Пока операция не отмечена, новый скан заменяет прежний.

- **Кто:** администратор регистратуры, врач (вместе с файлом).
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/attach-consent`](api.md#op-attachconsent) — форма с файлом.
- **Параметры:**
   - *файл* (строка)
   - *имя файла* (строка)
   - *вид* (строка): одно из: `application/pdf`, `image/jpeg`, `image/png` — иначе [FileTypeNotAllowed](#filetypenotallowed)
   - *размер* (целое): не меньше 1 — иначе [FileEmpty](#fileempty); не больше 20971520 — иначе [FileTooLarge](#filetoolarge)
- **Когда:** «идёт» — статус не меняется.
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач филиала](#rule-visit-clinicvet) **или** **тот, кто выполняет** ∈ `филиал.администраторы регистратуры` — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-visit-attachconsent-guard-notclinicstaff)
   2. `согласие на операцию` не указан **или** не [в приёме отмечена операция](#rule-visit-operationstarted) — иначе [OperationStarted](#operationstarted) · [Сценарии](#evidence-visit-attachconsent-guard-operationstarted)
- **Меняет:** `согласие на операцию` ← {fileId: *файл*, fileName: *имя файла*, contentType: *вид*, size: *размер*, addedAt: now}.
- **Где это видно:**
   - колонки: [`visit.consent_file_id`](schema.md#t-visit "erc-visit-consent_file_id"), [`visit.consent_file_name`](schema.md#t-visit "erc-visit-consent_file_name"), [`visit.consent_content_type`](schema.md#t-visit "erc-visit-consent_content_type"), [`visit.consent_size`](schema.md#t-visit "erc-visit-consent_size"), [`visit.consent_added_at`](schema.md#t-visit "erc-visit-consent_added_at")
- **Примеры:** [Регистратура прикладывает подписанное согласие](scenarios.md#sc-visit-consent-receptionist) · [Врач филиала прикладывает согласие](scenarios.md#sc-visit-consent-vet) · [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo) · [Один байт — уже файл согласия](scenarios.md#sc-visit-consent-smallest) · [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace) · [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone) · [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first)
- **Отказы:** [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic) (NotClinicStaff) · [Врач другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-vet) (NotClinicStaff) · [Согласие — PDF или снимок](scenarios.md#sc-visit-consent-type) (FileTypeNotAllowed) · [Скан больше 20 МБ](scenarios.md#sc-visit-consent-too-large) (FileTooLarge) · [Пустой скан](scenarios.md#sc-visit-consent-empty) (FileEmpty) · [К завершённому приёму согласие не приложить](scenarios.md#sc-visit-consent-completed) (VisitClosed) · [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late) (OperationStarted)

<details class="check-examples op-tables" id="op-tables-visit-attachconsent"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status"), [`consent_file_id`](schema.md#t-visit "erc-visit-consent_file_id"), [`consent_file_name`](schema.md#t-visit "erc-visit-consent_file_name"), [`consent_content_type`](schema.md#t-visit "erc-visit-consent_content_type"), [`consent_size`](schema.md#t-visit "erc-visit-consent_size"), [`consent_added_at`](schema.md#t-visit "erc-visit-consent_added_at")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>dict_service</code> — читает без блокировки</summary>

- читает без блокировки: [`needs_consent`](schema.md#t-dict_service "erc-dict_service-needs_consent")
- [вся таблица](schema.md#t-dict_service)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 5</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-attachconsent-guard-contenttype-filetypenotallowed"></a><a id="evidence-visit-attachconsent-guard-0"></a>**contentType · oneOf → FileTypeNotAllowed**
  - **Условие выполнено · 12**
    - [Пустой скан](scenarios.md#sc-visit-consent-empty)
    - [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first)
    - [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic)
    - [Врач другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-vet)
    - [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo)
    - [Регистратура прикладывает подписанное согласие](scenarios.md#sc-visit-consent-receptionist)
    - [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace)
    - [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late)
    - [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone)
    - [Один байт — уже файл согласия](scenarios.md#sc-visit-consent-smallest)
    - [Скан больше 20 МБ](scenarios.md#sc-visit-consent-too-large)
    - [Врач филиала прикладывает согласие](scenarios.md#sc-visit-consent-vet)
  - **Отказ на этом условии · 1**
    - [Согласие — PDF или снимок](scenarios.md#sc-visit-consent-type)
- <a id="evidence-visit-attachconsent-guard-size-fileempty"></a><a id="evidence-visit-attachconsent-guard-1"></a>**size · atLeast → FileEmpty**
  - **Условие выполнено · 11**
    - [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first)
    - [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic)
    - [Врач другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-vet)
    - [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo)
    - [Регистратура прикладывает подписанное согласие](scenarios.md#sc-visit-consent-receptionist)
    - [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace)
    - [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late)
    - [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone)
    - [Один байт — уже файл согласия](scenarios.md#sc-visit-consent-smallest)
    - [Скан больше 20 МБ](scenarios.md#sc-visit-consent-too-large)
    - [Врач филиала прикладывает согласие](scenarios.md#sc-visit-consent-vet)
  - **Отказ на этом условии · 1**
    - [Пустой скан](scenarios.md#sc-visit-consent-empty)
- <a id="evidence-visit-attachconsent-guard-size-filetoolarge"></a><a id="evidence-visit-attachconsent-guard-2"></a>**size · atMost → FileTooLarge**
  - **Условие выполнено · 10**
    - [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first)
    - [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic)
    - [Врач другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-vet)
    - [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo)
    - [Регистратура прикладывает подписанное согласие](scenarios.md#sc-visit-consent-receptionist)
    - [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace)
    - [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late)
    - [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone)
    - [Один байт — уже файл согласия](scenarios.md#sc-visit-consent-smallest)
    - [Врач филиала прикладывает согласие](scenarios.md#sc-visit-consent-vet)
  - **Отказ на этом условии · 1**
    - [Скан больше 20 МБ](scenarios.md#sc-visit-consent-too-large)
- <a id="evidence-visit-attachconsent-guard-notclinicstaff"></a><a id="evidence-visit-attachconsent-guard-3"></a>**clinicVet \|\| actor.id in clinic.receptionistIds → NotClinicStaff**
  - **Условие выполнено · 8**
    - [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first)
    - [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo)
    - [Регистратура прикладывает подписанное согласие](scenarios.md#sc-visit-consent-receptionist)
    - [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace)
    - [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late)
    - [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone)
    - [Один байт — уже файл согласия](scenarios.md#sc-visit-consent-smallest)
    - [Врач филиала прикладывает согласие](scenarios.md#sc-visit-consent-vet)
  - **Отказ на этом условии · 2**
    - [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic)
    - [Врач другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-vet)
- <a id="evidence-visit-attachconsent-guard-operationstarted"></a><a id="evidence-visit-attachconsent-guard-4"></a>**\!has(self.consent) \|\| \!operationStarted → OperationStarted**
  - **Условие выполнено · 7**
    - [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first)
    - [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo)
    - [Регистратура прикладывает подписанное согласие](scenarios.md#sc-visit-consent-receptionist)
    - [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace)
    - [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone)
    - [Один байт — уже файл согласия](scenarios.md#sc-visit-consent-smallest)
    - [Врач филиала прикладывает согласие](scenarios.md#sc-visit-consent-vet)
  - **Отказ на этом условии · 1**
    - [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late)

</details>

<details class="check-examples"><summary>Исходы условий · 11</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.contentType in \['application/pdf', 'image/jpeg', 'image/png'\] | 12: [Пустой скан](scenarios.md#sc-visit-consent-empty); [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); … | 1: [Согласие — PDF или снимок](scenarios.md#sc-visit-consent-type) |
| input.size &gt;= 1 | 11: [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic); … | 1: [Пустой скан](scenarios.md#sc-visit-consent-empty) |
| input.size &lt;= 20971520 | 10: [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic); … | 1: [Скан больше 20 МБ](scenarios.md#sc-visit-consent-too-large) |
| clinicVet \|\| actor.id in clinic.receptionistIds | 8: [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo); … | 2: [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic); [Врач другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-vet) |
| ↳ clinicVet | 2: [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone); [Врач филиала прикладывает согласие](scenarios.md#sc-visit-consent-vet) | 8: [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic); … |
| ↳ actor.id in clinic.receptionistIds | 6: [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo); … | 2: [Регистратура другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-clinic); [Врач другого филиала согласие не приложит](scenarios.md#sc-visit-consent-other-vet) |
| \!has(self.consent) \|\| \!operationStarted | 7: [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo); … | 1: [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late) |
| ↳ \!has(self.consent) | 5: [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo); … | 3: [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace); [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late); … |
| ↳ ↳ has(self.consent) | 3: [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace); [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late); … | 5: [Услуга стала операцией позже — согласие можно приложить и после отметки](scenarios.md#sc-visit-consent-late-first); [Снимок согласия ровно в 20 МБ](scenarios.md#sc-visit-consent-photo); … |
| ↳ \!operationStarted | 2: [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace); [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone) | 1: [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late) |
| ↳ ↳ operationStarted | 1: [Операция отмечена — скан не заменить](scenarios.md#sc-visit-consent-replace-late) | 2: [До операции скан можно заменить](scenarios.md#sc-visit-consent-replace); [Отметку об операции убрали — скан снова можно заменить](scenarios.md#sc-visit-consent-replace-undone) |

</details>

<a id="complete"></a>

#### Завершить приём · `Complete`

Завершить приём после осмотра: запись на приём завершается, по оказанным услугам и препаратам выставляется счёт.

- **Кто:** врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/visits/{id}/complete`](api.md#op-complete).
- **Когда:** «идёт» → «завершён».
- **Отказ по статусу:** «завершён» — [VisitClosed](#visitclosed) (конечные).
- **Проверки:**
   1. [врач филиала](#rule-visit-clinicvet) — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-visit-complete-guard-notclinicvet)
   2. `осмотр` указан — иначе [ExamMissing](#exammissing) · [Сценарии](#evidence-visit-complete-guard-exammissing)
- **Меняет:** `завершён` ← now; создаёт: счёт в статусе «выставлен» (`приём` ← `приём`, `филиал` ← `филиал`, `питомец` ← `питомец`, `владелец` ← `владелец`, `строки` ← {serviceCode: *s*.`код`, title: *s*.`название`, price: *s*.`цена, коп.`} по *s* из `услуги` + {serviceCode: *d*.`код препарата`, title: *d*.`препарат`, quantity: *d*.`количество`, price: *d*.`стоимость, коп.`} по *d* из `препараты`, `сумма, коп.` ← сумма *s*.`цена, коп.` по *s* из `услуги` + сумма *d*.`стоимость, коп.` по *d* из `препараты`, `оплачено, коп.` ← 0, `платежи` ← пусто, `выставлен` ← now) — если `услуги` не пусто **или** `препараты` не пусто; вызывает: [Завершить: приём окончен](#completevisit).
- **События:** [Приём завершён](#visitcompleted), [Счёт выставлен](#invoiceissued) (о созданном).
- **Где это видно:**
   - переходы: [идёт → завершён](#visit-states "fsm-Visit-edge-4")
   - колонки: [`visit.completed_at`](schema.md#t-visit "erc-visit-completed_at"), [`visit.status`](schema.md#t-visit "erc-visit-status")
- **Примеры:** [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both) · [Услуг не было — счёт только за препарат](scenarios.md#sc-stock-invoice-drug-only) · [Врач завершает приём — запись завершена, выставлен счёт по услугам](scenarios.md#sc-visit-complete) · [Без оказанных услуг счёт не выставляется](scenarios.md#sc-visit-complete-no-services)
- **Отказы:** [Без осмотра приём не завершить](scenarios.md#sc-visit-complete-no-exam) (ExamMissing) · [Запись без отметки о приходе приёмом не завершить](scenarios.md#sc-visit-complete-not-checked-in) (NotCheckedIn) · [По заявке приём не завершить](scenarios.md#sc-visit-complete-requested) (NotCheckedIn) · [Приём завершает врач своего филиала](scenarios.md#sc-visit-complete-other-clinic) (NotClinicVet)

<details class="check-examples op-tables" id="op-tables-visit-complete"><summary>Транзакция и таблицы · 7</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Приём → Запись на приём (`appointment`)
- **Не повторяется:** `number` у «Счёт» — иначе `InvoiceNumberTaken`

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status"), [`completed_at`](schema.md#t-visit "erc-visit-completed_at"), [`invoice_id`](schema.md#t-visit "erc-visit-invoice_id")
- ссылается: [`appointment_id`](schema.md#t-visit "erc-visit-appointment_id") → `appointment`, [`invoice_id`](schema.md#t-visit "erc-visit-invoice_id") → `invoice`
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status")
- ссылается: [`visit_id`](schema.md#t-appointment "erc-appointment-visit_id") → `visit`
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>invoice</code> — создаёт запись</summary>

- пишет: [`external_uuid`](schema.md#t-invoice "erc-invoice-external_uuid"), [`status`](schema.md#t-invoice "erc-invoice-status"), [`visit_id`](schema.md#t-invoice "erc-invoice-visit_id"), [`clinic_id`](schema.md#t-invoice "erc-invoice-clinic_id"), [`pet_id`](schema.md#t-invoice "erc-invoice-pet_id"), [`owner_id`](schema.md#t-invoice "erc-invoice-owner_id"), [`total`](schema.md#t-invoice "erc-invoice-total"), [`paid`](schema.md#t-invoice "erc-invoice-paid"), [`issued_at`](schema.md#t-invoice "erc-invoice-issued_at"), [`number`](schema.md#t-invoice "erc-invoice-number")
- ссылается: [`visit_id`](schema.md#t-invoice "erc-invoice-visit_id") → `visit`
- [вся таблица](schema.md#t-invoice)

</details>

<details><summary><code>invoice_lines</code> — пишет</summary>

- пишет: [`service_code`](schema.md#t-invoice_lines "erc-invoice_lines-service_code"), [`title`](schema.md#t-invoice_lines "erc-invoice_lines-title"), [`price`](schema.md#t-invoice_lines "erc-invoice_lines-price"), [`quantity`](schema.md#t-invoice_lines "erc-invoice_lines-quantity")
- ссылается: [`invoice_id`](schema.md#t-invoice_lines "erc-invoice_lines-invoice_id") → `invoice`
- [вся таблица](schema.md#t-invoice_lines)

</details>

<details><summary><code>invoice_payments</code> — пишет</summary>

- пишет: [`method`](schema.md#t-invoice_payments "erc-invoice_payments-method"), [`amount`](schema.md#t-invoice_payments "erc-invoice_payments-amount"), [`paid_at`](schema.md#t-invoice_payments "erc-invoice_payments-paid_at")
- ссылается: [`invoice_id`](schema.md#t-invoice_payments "erc-invoice_payments-invoice_id") → `invoice`
- [вся таблица](schema.md#t-invoice_payments)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>dict_service</code> — читает без блокировки</summary>

- читает без блокировки: [`code`](schema.md#t-dict_service "erc-dict_service-code"), [`title`](schema.md#t-dict_service "erc-dict_service-title"), [`price`](schema.md#t-dict_service "erc-dict_service-price")
- [вся таблица](schema.md#t-dict_service)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-complete-guard-notclinicvet"></a><a id="evidence-visit-complete-guard-0"></a>**clinicVet → NotClinicVet**
  - **Условие выполнено · 7**
    - [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both)
    - [Услуг не было — счёт только за препарат](scenarios.md#sc-stock-invoice-drug-only)
    - [Врач завершает приём — запись завершена, выставлен счёт по услугам](scenarios.md#sc-visit-complete)
    - [Без осмотра приём не завершить](scenarios.md#sc-visit-complete-no-exam)
    - [Без оказанных услуг счёт не выставляется](scenarios.md#sc-visit-complete-no-services)
    - [Запись без отметки о приходе приёмом не завершить](scenarios.md#sc-visit-complete-not-checked-in)
    - [По заявке приём не завершить](scenarios.md#sc-visit-complete-requested)
  - **Отказ на этом условии · 1**
    - [Приём завершает врач своего филиала](scenarios.md#sc-visit-complete-other-clinic)
- <a id="evidence-visit-complete-guard-exammissing"></a><a id="evidence-visit-complete-guard-1"></a>**has(self.examination) → ExamMissing**
  - **Условие выполнено · 6**
    - [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both)
    - [Услуг не было — счёт только за препарат](scenarios.md#sc-stock-invoice-drug-only)
    - [Врач завершает приём — запись завершена, выставлен счёт по услугам](scenarios.md#sc-visit-complete)
    - [Без оказанных услуг счёт не выставляется](scenarios.md#sc-visit-complete-no-services)
    - [Запись без отметки о приходе приёмом не завершить](scenarios.md#sc-visit-complete-not-checked-in)
    - [По заявке приём не завершить](scenarios.md#sc-visit-complete-requested)
  - **Отказ на этом условии · 1**
    - [Без осмотра приём не завершить](scenarios.md#sc-visit-complete-no-exam)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicVet | 7: [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both); [Услуг не было — счёт только за препарат](scenarios.md#sc-stock-invoice-drug-only); … | 1: [Приём завершает врач своего филиала](scenarios.md#sc-visit-complete-other-clinic) |
| has(self.examination) | 6: [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both); [Услуг не было — счёт только за препарат](scenarios.md#sc-stock-invoice-drug-only); … | 1: [Без осмотра приём не завершить](scenarios.md#sc-visit-complete-no-exam) |

</details>

<a id="visit-views"></a>

### 12.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="visitsofpet"></a>

#### Приёмы питомца · `VisitsOfPet`

История приёмов питомца — от последнего: владельцу — вся, персоналу — приёмы своего филиала.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Параметры:** *petId* (ссылка: питомец).
- **Проверки:**
   1. **роль того, кто выполняет** ≠ «владелец питомца» **или** `petId.владелец` = **тот, кто выполняет** — иначе [NotYourPet](#notyourpet) · [Сценарии](#evidence-visit-visitsofpet-guard-notyourpet)
- **Показывает:** приём, где `питомец` = *petId* **и** [свой питомец или персонал филиала](#rule-visit-cansee).
- **Порядок:** `начат` по убыванию, `приём`.
- **Примеры:** [Владелец видит приёмы своего питомца](scenarios.md#sc-visit-pet-history) · [Врач видит приёмы питомца только в своём филиале](scenarios.md#sc-visit-pet-history-staff) · [Медсестра видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-nurse) · [Регистратура видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-receptionist) · [Управляющий видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-manager)
- **Отказы:** [Чужого питомца владелец не видит](scenarios.md#sc-visit-pet-history-other) (NotYourPet) · [Питомец не указан — ошибка ввода, а не «не найдено»](scenarios.md#sc-visit-pet-history-empty) (InvalidInput)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-visit-visitsofpet-guard-notyourpet"></a><a id="evidence-visit-visitsofpet-guard-0"></a>**actor.role \!= 'Owner' \|\| pet.ownerId == actor.id → NotYourPet**
  - **Условие выполнено · 5**
    - [Владелец видит приёмы своего питомца](scenarios.md#sc-visit-pet-history)
    - [Управляющий видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-manager)
    - [Медсестра видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-nurse)
    - [Регистратура видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-receptionist)
    - [Врач видит приёмы питомца только в своём филиале](scenarios.md#sc-visit-pet-history-staff)
  - **Отказ на этом условии · 1**
    - [Чужого питомца владелец не видит](scenarios.md#sc-visit-pet-history-other)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.role \!= 'Owner' \|\| pet.ownerId == actor.id | 5: [Владелец видит приёмы своего питомца](scenarios.md#sc-visit-pet-history); [Управляющий видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-manager); … | 1: [Чужого питомца владелец не видит](scenarios.md#sc-visit-pet-history-other) |
| ↳ actor.role \!= 'Owner' | 4: [Управляющий видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-manager); [Медсестра видит приёмы питомца в своём филиале](scenarios.md#sc-visit-pet-history-nurse); … | 2: [Владелец видит приёмы своего питомца](scenarios.md#sc-visit-pet-history); [Чужого питомца владелец не видит](scenarios.md#sc-visit-pet-history-other) |
| ↳ pet.ownerId == actor.id | 1: [Владелец видит приёмы своего питомца](scenarios.md#sc-visit-pet-history) | 1: [Чужого питомца владелец не видит](scenarios.md#sc-visit-pet-history-other) |

</details>

<a id="visitwithfile"></a>

#### Приём с файлом · `VisitWithFile`

Приём с этим файлом, если участнику можно его открыть: персоналу филиала и владельцу питомца; согласие — кроме медсестры.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Параметры:** *visitId* (строка), *файл* (строка).
- **Показывает:** приём, где `приём` = *visitId* **и** [свой питомец или персонал филиала](#rule-visit-cansee) **и** (хотя бы для одного из `файлы`: `файл` = *файл* **или** (`согласие на операцию` указан **и** `согласие на операцию`.`fileId` = *файл* **и** **роль того, кто выполняет** ≠ «медсестра»)).
- **Порядок:** `приём`.
- **Примеры:** [Владелец открывает файл своего питомца](scenarios.md#sc-visit-open-file-owner) · [Чужой владелец файла не увидит](scenarios.md#sc-visit-open-file-other-owner) · [Регистратура филиала открывает файл](scenarios.md#sc-visit-open-file-staff) · [Медсестра филиала открывает файл](scenarios.md#sc-visit-open-file-nurse) · [Управляющий филиалом открывает файл](scenarios.md#sc-visit-open-file-manager) · [Врач другого филиала файла не увидит](scenarios.md#sc-visit-open-file-other-clinic) · [Убранный файл не открыть](scenarios.md#sc-visit-open-file-removed) · [Владелец открывает согласие](scenarios.md#sc-visit-open-consent-owner) · [Регистратура филиала открывает согласие](scenarios.md#sc-visit-open-consent-receptionist) · [Врач филиала открывает согласие](scenarios.md#sc-visit-open-consent-vet) · [Управляющий филиалом открывает согласие](scenarios.md#sc-visit-open-consent-manager) · [Медсестра согласие не открывает](scenarios.md#sc-visit-open-consent-nurse) · [Чужой владелец согласие не откроет](scenarios.md#sc-visit-open-consent-other-owner) · [Врач другого филиала согласие не откроет](scenarios.md#sc-visit-open-consent-other-clinic) · [Заменённый скан не открыть](scenarios.md#sc-visit-open-consent-replaced)

<a id="visit-invariants"></a>

### 12.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| (`статус` = «завершён») ⇔ (`завершён` указан) | `visit-completed` |
| `статус` ≠ «завершён» **или** `осмотр` указан | `visit-completed-exam` |

<a id="visit-fields"></a>

### 12.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| приём | `id` | строка |  |
| запись | `appointmentId` | ссылка: запись на приём |  |
| филиал | `clinicId` | ссылка: филиал |  |
| питомец | `petId` | ссылка: питомец |  |
| владелец | `ownerId` | ссылка: владелец |  |
| врач | `vetId` | ссылка: сотрудник |  |
| начат | `startedAt` | момент (дата и время) |  |
| осмотр | `examination` | строка, необязательное | Что врач увидел на осмотре — свободным текстом. |
| диагноз | `diagnosisCode` | ссылка: диагноз, необязательное |  |
| назначения | `prescriptions` | список: Назначение |  |
| услуги | `serviceCodes` | список: ссылка: услуга | Услуги прейскуранта, оказанные на приёме: по ним выставляется счёт. |
| препараты | `drugs` | список: Препарат на приёме | Препараты со склада филиала: тоже попадают в счёт. |
| прививки | `vaccineCodes` | список: строка |  |
| файлы | `files` | список: Файл | Анализы и снимки: до 10 файлов. |
| согласие на операцию | `consent` | Файл, необязательное | Скан подписанного согласия на операцию — один на приём; хранится три года. |
| завершён | `completedAt` | момент (дата и время), необязательное |  |
| счёт | `invoiceId` | ссылка: счёт, необязательное |  |

[↑ к содержанию](#содержание)

<a id="vaccination"></a>

## 13. Прививка · `Vaccination`

Прививка питомца, сделанная на приёме. Срок следующей — дата прививки плюс интервал по виду животного (календарные дни). Владельцу напоминают за 7 дней до срока и в день срока.

**Хранение** — [`vaccination`](schema.md#t-vaccination)

Статус — `статус`: начальный «действует», конечные «заменена новой».

<a id="read-vaccination"></a>

**Кто видит по id:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети; условие: [свой питомец](#rule-vaccination-cansee). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Владелец открывает прививку своего питомца](scenarios.md#sc-vacc-read-owner) · [Чужая прививка для владельца не существует](scenarios.md#sc-vacc-read-other-owner) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-vaccination-readguard"></a><a id="evidence-vaccination-readguard-0"></a>**canSee → NotFound**
  - **Условие выполнено · 1**
    - [Владелец открывает прививку своего питомца](scenarios.md#sc-vacc-read-owner)
  - **Отказ на этом условии · 1**
    - [Чужая прививка для владельца не существует](scenarios.md#sc-vacc-read-other-owner)

</details>

<details class="check-examples"><summary>Исходы условий · 4, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| canSee | 1: [Владелец открывает прививку своего питомца](scenarios.md#sc-vacc-read-owner) | 1: [Чужая прививка для владельца не существует](scenarios.md#sc-vacc-read-other-owner) |
| ↳ actor.role \!= 'Owner' | — | 2: [Чужая прививка для владельца не существует](scenarios.md#sc-vacc-read-other-owner); [Владелец открывает прививку своего питомца](scenarios.md#sc-vacc-read-owner) |
| ↳ self.ownerId == actor.id | 1: [Владелец открывает прививку своего питомца](scenarios.md#sc-vacc-read-owner) | 1: [Чужая прививка для владельца не существует](scenarios.md#sc-vacc-read-other-owner) |
| self.dueOn &gt; self.givenOn | 6: [На следующий день после срока — просрочена](scenarios.md#sc-vacc-overdue); [В день срока — напоминание записаться](scenarios.md#sc-vacc-remind-due); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="vaccination-states"></a>

### 13.1. Статусы

**Создание:** [Питомец: Записать прививку](#recordvaccination) (создаёт другой агрегат) → «действует». Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status Vaccination
  state "действует" as Active
  state "просрочена" as Overdue
  state "заменена новой" as Renewed
  [*] --> Active: Питомец: Записать прививку
  Active --> Overdue: Отметить просрочку
  Active --> Renewed: Заменить новой
  Overdue --> Renewed: Заменить новой
  Renewed --> [*]
```

Не меняют статус: [Напомнить за неделю](#remindsoon), [Напомнить в срок](#reminddue).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Питомец: Записать прививку](#recordvaccination) (создаёт другой агрегат) | — | действует | сценариев: 3 · [примеры](#transition-vaccination-create-pet-recordvaccination-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Отметить просрочку](#markoverdue) | — | просрочена | сценариев: 1 · [примеры](#transition-vaccination-active-markoverdue-else) |
| действует | [Заменить новой](#renew) | — | заменена новой | сценариев: 1 · [примеры](#transition-vaccination-active-renew-else) |
| просрочена | [Заменить новой](#renew) | — | заменена новой | сценариев: 1 · [примеры](#transition-vaccination-overdue-renew-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-vaccination-create-pet-recordvaccination-else"></a><a id="transition-vaccination-create-0"></a>Создание → [Питомец: Записать прививку](#recordvaccination) → «действует»: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate): вложенный вызов (инициатор — врач); [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval): вложенный вызов (инициатор — медсестра); [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active): вложенный вызов (инициатор — врач)
- <a id="transition-vaccination-active-markoverdue-else"></a><a id="transition-vaccination-0"></a>«действует» → [Отметить просрочку](#markoverdue) → «просрочена»: [На следующий день после срока — просрочена](scenarios.md#sc-vacc-overdue): система
- <a id="transition-vaccination-active-renew-else"></a><a id="transition-vaccination-1"></a>«действует» → [Заменить новой](#renew) → «заменена новой»: [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active): вложенный вызов (инициатор — врач)
- <a id="transition-vaccination-overdue-renew-else"></a><a id="transition-vaccination-2"></a>«просрочена» → [Заменить новой](#renew) → «заменена новой»: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate): вложенный вызов (инициатор — врач)

</details>

<a id="vaccination-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует»; [Питомец: Записать прививку](#recordvaccination) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «действует», «просрочена», «заменена новой».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Напомнить за неделю](#remindsoon), [Напомнить в срок](#reminddue), [Отметить просрочку](#markoverdue): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="vaccination-matrix"></a>

### 13.2. Что можно в каждом статусе

| Статус | [Напомнить за неделю](#remindsoon) | [Напомнить в срок](#reminddue) | [Отметить просрочку](#markoverdue) | [Заменить новой](#renew) |
| --- | --- | --- | --- | --- |
| действует | ✓ | ✓ | → просрочена | → заменена новой |
| просрочена | ✗ AlreadyOverdue | ✗ AlreadyOverdue | ✗ AlreadyOverdue | → заменена новой |
| заменена новой | ✗ VaccinationRenewed (конечный) | ✗ VaccinationRenewed (конечный) | ✗ VaccinationRenewed (конечный) | ✗ VaccinationRenewed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="vaccination-rules"></a>

### 13.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-vaccination-cansee"></a>свой питомец | `canSee` | **роль того, кто выполняет** ≠ «владелец питомца» **или** `владелец` = **тот, кто выполняет** | [кто видит по id](#read-vaccination) |

<a id="vaccination-commands"></a>

### 13.4. Команды

<a id="remindsoon"></a>

#### Напомнить за неделю · `RemindSoon`

Напоминание за 7 дней до срока следующей прививки — один раз. Запускает таймер.

- **Кто:** система (по таймеру).
- **Откуда вызывается:** таймер.
- **Когда:** «действует» — статус не меняется.
- **Отказ по статусу:** «просрочена» — [AlreadyOverdue](#alreadyoverdue); «заменена новой» — [VaccinationRenewed](#vaccinationrenewed) (конечные).
- **Проверки:**
   1. date(now) ≥ `срок следующей` − 7 дн. — иначе [NotDueSoon](#notduesoon) · [Сценарии](#evidence-vaccination-remindsoon-guard-notduesoon)
   2. `напомнили за неделю` не указан — иначе [AlreadyRemindedSoon](#alreadyremindedsoon) · [Сценарии](#evidence-vaccination-remindsoon-guard-alreadyremindedsoon)
- **Меняет:** `напомнили за неделю` ← now.
- **События:** [Скоро срок прививки](#vaccinationduesoon).
- **Где это видно:**
   - колонки: [`vaccination.reminded_soon_at`](schema.md#t-vaccination "erc-vaccination-reminded_soon_at")
- **Примеры:** [За неделю до срока — напоминание](scenarios.md#sc-vacc-remind-soon)
- **Отказы:** [Раньше чем за неделю не напоминают](scenarios.md#sc-vacc-remind-soon-early) (NotDueSoon) · [За неделю напоминают один раз](scenarios.md#sc-vacc-remind-soon-twice) (AlreadyRemindedSoon) · [Просроченной не напоминают за неделю](scenarios.md#sc-vacc-overdue-no-remind) (AlreadyOverdue)

<details class="check-examples op-tables" id="op-tables-vaccination-remindsoon"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Прививка

<details><summary><code>vaccination</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-vaccination "erc-vaccination-status"), [`reminded_soon_at`](schema.md#t-vaccination "erc-vaccination-reminded_soon_at")
- [вся таблица](schema.md#t-vaccination)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-vaccination-remindsoon-guard-notduesoon"></a><a id="evidence-vaccination-remindsoon-guard-0"></a>**date(now) &gt;= addDays(self.dueOn, -7) → NotDueSoon**
  - **Условие выполнено · 2**
    - [За неделю до срока — напоминание](scenarios.md#sc-vacc-remind-soon)
    - [За неделю напоминают один раз](scenarios.md#sc-vacc-remind-soon-twice)
  - **Отказ на этом условии · 1**
    - [Раньше чем за неделю не напоминают](scenarios.md#sc-vacc-remind-soon-early)
- <a id="evidence-vaccination-remindsoon-guard-alreadyremindedsoon"></a><a id="evidence-vaccination-remindsoon-guard-1"></a>**\!has(self.remindedSoonAt) → AlreadyRemindedSoon**
  - **Условие выполнено · 1**
    - [За неделю до срока — напоминание](scenarios.md#sc-vacc-remind-soon)
  - **Отказ на этом условии · 1**
    - [За неделю напоминают один раз](scenarios.md#sc-vacc-remind-soon-twice)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| date(now) &gt;= addDays(self.dueOn, -7) | 2: [За неделю до срока — напоминание](scenarios.md#sc-vacc-remind-soon); [За неделю напоминают один раз](scenarios.md#sc-vacc-remind-soon-twice) | 1: [Раньше чем за неделю не напоминают](scenarios.md#sc-vacc-remind-soon-early) |
| \!has(self.remindedSoonAt) | 1: [За неделю до срока — напоминание](scenarios.md#sc-vacc-remind-soon) | 1: [За неделю напоминают один раз](scenarios.md#sc-vacc-remind-soon-twice) |
| ↳ has(self.remindedSoonAt) | 1: [За неделю напоминают один раз](scenarios.md#sc-vacc-remind-soon-twice) | 1: [За неделю до срока — напоминание](scenarios.md#sc-vacc-remind-soon) |

</details>

<a id="reminddue"></a>

#### Напомнить в срок · `RemindDue`

Напоминание в день срока — один раз. Запускает таймер.

- **Кто:** система (по таймеру).
- **Откуда вызывается:** таймер.
- **Когда:** «действует» — статус не меняется.
- **Отказ по статусу:** «просрочена» — [AlreadyOverdue](#alreadyoverdue); «заменена новой» — [VaccinationRenewed](#vaccinationrenewed) (конечные).
- **Проверки:**
   1. date(now) ≥ `срок следующей` — иначе [NotDueYet](#notdueyet) · [Сценарии](#evidence-vaccination-reminddue-guard-notdueyet)
   2. `напомнили в срок` не указан — иначе [AlreadyRemindedDue](#alreadyremindeddue) · [Сценарии](#evidence-vaccination-reminddue-guard-alreadyremindeddue)
- **Меняет:** `напомнили в срок` ← now.
- **События:** [Срок прививки](#vaccinationdue).
- **Где это видно:**
   - колонки: [`vaccination.reminded_due_at`](schema.md#t-vaccination "erc-vaccination-reminded_due_at")
- **Примеры:** [В день срока — напоминание записаться](scenarios.md#sc-vacc-remind-due)
- **Отказы:** [До срока «в срок» не напоминают](scenarios.md#sc-vacc-remind-due-early) (NotDueYet) · [В срок напоминают один раз](scenarios.md#sc-vacc-remind-due-twice) (AlreadyRemindedDue) · [Просроченной не напоминают в срок](scenarios.md#sc-vacc-overdue-no-remind-due) (AlreadyOverdue) · [О заменённой прививке не напоминают](scenarios.md#sc-vacc-renewed) (VaccinationRenewed)

<details class="check-examples op-tables" id="op-tables-vaccination-reminddue"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Прививка

<details><summary><code>vaccination</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-vaccination "erc-vaccination-status"), [`reminded_due_at`](schema.md#t-vaccination "erc-vaccination-reminded_due_at")
- [вся таблица](schema.md#t-vaccination)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-vaccination-reminddue-guard-notdueyet"></a><a id="evidence-vaccination-reminddue-guard-0"></a>**date(now) &gt;= self.dueOn → NotDueYet**
  - **Условие выполнено · 2**
    - [В день срока — напоминание записаться](scenarios.md#sc-vacc-remind-due)
    - [В срок напоминают один раз](scenarios.md#sc-vacc-remind-due-twice)
  - **Отказ на этом условии · 1**
    - [До срока «в срок» не напоминают](scenarios.md#sc-vacc-remind-due-early)
- <a id="evidence-vaccination-reminddue-guard-alreadyremindeddue"></a><a id="evidence-vaccination-reminddue-guard-1"></a>**\!has(self.remindedDueAt) → AlreadyRemindedDue**
  - **Условие выполнено · 1**
    - [В день срока — напоминание записаться](scenarios.md#sc-vacc-remind-due)
  - **Отказ на этом условии · 1**
    - [В срок напоминают один раз](scenarios.md#sc-vacc-remind-due-twice)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| date(now) &gt;= self.dueOn | 2: [В день срока — напоминание записаться](scenarios.md#sc-vacc-remind-due); [В срок напоминают один раз](scenarios.md#sc-vacc-remind-due-twice) | 1: [До срока «в срок» не напоминают](scenarios.md#sc-vacc-remind-due-early) |
| \!has(self.remindedDueAt) | 1: [В день срока — напоминание записаться](scenarios.md#sc-vacc-remind-due) | 1: [В срок напоминают один раз](scenarios.md#sc-vacc-remind-due-twice) |
| ↳ has(self.remindedDueAt) | 1: [В срок напоминают один раз](scenarios.md#sc-vacc-remind-due-twice) | 1: [В день срока — напоминание записаться](scenarios.md#sc-vacc-remind-due) |

</details>

<a id="markoverdue"></a>

#### Отметить просрочку · `MarkOverdue`

На следующий день после срока прививка просрочена. Запускает таймер.

- **Кто:** система (по таймеру).
- **Откуда вызывается:** таймер.
- **Когда:** «действует» → «просрочена».
- **Отказ по статусу:** «просрочена» — [AlreadyOverdue](#alreadyoverdue); «заменена новой» — [VaccinationRenewed](#vaccinationrenewed) (конечные).
- **Проверки:**
   1. date(now) > `срок следующей` — иначе [NotOverdueYet](#notoverdueyet) · [Сценарии](#evidence-vaccination-markoverdue-guard-notoverdueyet)
- **События:** [Прививка просрочена](#vaccinationoverdue).
- **Где это видно:**
   - переходы: [действует → просрочена](#vaccination-states "fsm-Vaccination-edge-0")
   - колонки: [`vaccination.status`](schema.md#t-vaccination "erc-vaccination-status")
- **Примеры:** [На следующий день после срока — просрочена](scenarios.md#sc-vacc-overdue)
- **Отказы:** [В день срока ещё не просрочена](scenarios.md#sc-vacc-overdue-due-day) (NotOverdueYet) · [Просрочку отмечают один раз](scenarios.md#sc-vacc-overdue-twice) (AlreadyOverdue)

<details class="check-examples op-tables" id="op-tables-vaccination-markoverdue"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Прививка

<details><summary><code>vaccination</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-vaccination "erc-vaccination-status")
- [вся таблица](schema.md#t-vaccination)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-vaccination-markoverdue-guard-notoverdueyet"></a><a id="evidence-vaccination-markoverdue-guard-0"></a>**date(now) &gt; self.dueOn → NotOverdueYet**
  - **Условие выполнено · 1**
    - [На следующий день после срока — просрочена](scenarios.md#sc-vacc-overdue)
  - **Отказ на этом условии · 1**
    - [В день срока ещё не просрочена](scenarios.md#sc-vacc-overdue-due-day)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| date(now) &gt; self.dueOn | 1: [На следующий день после срока — просрочена](scenarios.md#sc-vacc-overdue) | 1: [В день срока ещё не просрочена](scenarios.md#sc-vacc-overdue-due-day) |

</details>

<a id="renew"></a>

#### Заменить новой · `Renew`

Сделали новую прививку той же вакциной — прежняя заменена (вызывает «Сделать прививку»).

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Питомец: Записать прививку](#recordvaccination).
- **Когда:** «действует», «просрочена» → «заменена новой».
- **Отказ по статусу:** «заменена новой» — [VaccinationRenewed](#vaccinationrenewed) (конечные).
- **События:** [Прививка заменена новой](#vaccinationreplaced).
- **Где это видно:**
   - переходы: [действует → заменена новой](#vaccination-states "fsm-Vaccination-edge-1"), [просрочена → заменена новой](#vaccination-states "fsm-Vaccination-edge-2")
   - колонки: [`vaccination.status`](schema.md#t-vaccination "erc-vaccination-status")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-vaccination-renew"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Прививка

<details><summary><code>vaccination</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-vaccination "erc-vaccination-status")
- [вся таблица](schema.md#t-vaccination)

</details>

</details>

<a id="vaccination-views"></a>

### 13.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="vaccinationsofpet"></a>

#### Прививки питомца · `VaccinationsOfPet`

Прививки питомца — ближайший срок первым.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Параметры:** *petId* (ссылка: питомец).
- **Проверки:**
   1. **роль того, кто выполняет** ≠ «владелец питомца» **или** `petId.владелец` = **тот, кто выполняет** — иначе [NotYourPet](#notyourpet) · [Сценарии](#evidence-vaccination-vaccinationsofpet-guard-notyourpet)
- **Показывает:** прививка, где `питомец` = *petId* **и** `статус` ≠ «заменена новой».
- **Порядок:** `срок следующей`, `прививка`.
- **Примеры:** [Прививки питомца — ближайший срок первым, заменённые не видны](scenarios.md#sc-vacc-pet-list)
- **Отказы:** [Прививки чужого питомца владелец не видит](scenarios.md#sc-vacc-pet-list-other) (NotYourPet)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-vaccination-vaccinationsofpet-guard-notyourpet"></a><a id="evidence-vaccination-vaccinationsofpet-guard-0"></a>**actor.role \!= 'Owner' \|\| pet.ownerId == actor.id → NotYourPet**
  - **Условие выполнено · 1**
    - [Прививки питомца — ближайший срок первым, заменённые не видны](scenarios.md#sc-vacc-pet-list)
  - **Отказ на этом условии · 1**
    - [Прививки чужого питомца владелец не видит](scenarios.md#sc-vacc-pet-list-other)

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.role \!= 'Owner' \|\| pet.ownerId == actor.id | 1: [Прививки питомца — ближайший срок первым, заменённые не видны](scenarios.md#sc-vacc-pet-list) | 1: [Прививки чужого питомца владелец не видит](scenarios.md#sc-vacc-pet-list-other) |
| ↳ actor.role \!= 'Owner' | — | 2: [Прививки питомца — ближайший срок первым, заменённые не видны](scenarios.md#sc-vacc-pet-list); [Прививки чужого питомца владелец не видит](scenarios.md#sc-vacc-pet-list-other) |
| ↳ pet.ownerId == actor.id | 1: [Прививки питомца — ближайший срок первым, заменённые не видны](scenarios.md#sc-vacc-pet-list) | 1: [Прививки чужого питомца владелец не видит](scenarios.md#sc-vacc-pet-list-other) |

</details>

<a id="duesoonvaccinations"></a>

#### Скоро срок прививки · `DueSoonVaccinations`

Кому напомнить за неделю.

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** прививка, где `статус` = «действует» **и** `напомнили за неделю` не указан **и** date(now) ≥ `срок следующей` − 7 дн..
- **Порядок:** `срок следующей`, `прививка`.
- **Примеры:** [Кому напомнить за неделю](scenarios.md#sc-vacc-due-soon-list)

<a id="duevaccinations"></a>

#### Срок прививки · `DueVaccinations`

Кому напомнить в день срока.

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** прививка, где `статус` = «действует» **и** `напомнили в срок` не указан **и** date(now) ≥ `срок следующей`.
- **Порядок:** `срок следующей`, `прививка`.
- **Примеры:** [Кому напомнить в срок](scenarios.md#sc-vacc-due-list)

<a id="overduevaccinations"></a>

#### Просроченные прививки · `OverdueVaccinations`

Срок прошёл — пора отметить просрочку.

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** прививка, где `статус` = «действует» **и** date(now) > `срок следующей`.
- **Порядок:** `срок следующей`, `прививка`.
- **Примеры:** [Просроченные прививки](scenarios.md#sc-vacc-overdue-list)

<a id="vaccination-invariants"></a>

### 13.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| `срок следующей` > `сделана` | `vacc-due-after-given` |

<a id="vaccination-fields"></a>

### 13.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| прививка | `id` | строка |  |
| питомец | `petId` | ссылка: питомец |  |
| владелец | `ownerId` | ссылка: владелец |  |
| филиал | `clinicId` | ссылка: филиал |  |
| приём | `visitId` | ссылка: приём |  |
| вакцина | `vaccineCode` | ссылка: вакцина |  |
| сделана | `givenOn` | дата |  |
| срок следующей | `dueOn` | дата |  |
| напомнили за неделю | `remindedSoonAt` | момент (дата и время), необязательное |  |
| напомнили в срок | `remindedDueAt` | момент (дата и время), необязательное |  |

[↑ к содержанию](#содержание)

<a id="pet"></a>

## 14. Питомец · `Pet`

Питомец владельца: вид, порода, чип, аллергии. Владелец видит только своих питомцев.

**Хранение** — [`pet`](schema.md#t-pet)

Статус — `статус`: начальный «жив», конечные «умер».

<a id="read-pet"></a>

**Кто видит по id:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом; условие: [свой питомец](#rule-pet-ownpet). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Владелец открывает своего питомца](scenarios.md#sc-pet-read-own) · [Чужой питомец для владельца не существует](scenarios.md#sc-pet-read-other) (NotFound) · [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен — шаг 2](scenarios.md#sc-pet-deleted-after.2) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-pet-readguard"></a><a id="evidence-pet-readguard-0"></a>**ownPet → NotFound**
  - **Условие выполнено · 1**
    - [Владелец открывает своего питомца](scenarios.md#sc-pet-read-own)
  - **Отказ на этом условии · 1**
    - [Чужой питомец для владельца не существует](scenarios.md#sc-pet-read-other)

</details>

<details class="check-examples"><summary>Исходы условий · 4, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| ownPet | 1: [Владелец открывает своего питомца](scenarios.md#sc-pet-read-own) | 1: [Чужой питомец для владельца не существует](scenarios.md#sc-pet-read-other) |
| ↳ actor.role \!= 'Owner' | — | 2: [Чужой питомец для владельца не существует](scenarios.md#sc-pet-read-other); [Владелец открывает своего питомца](scenarios.md#sc-pet-read-own) |
| ↳ self.ownerId == actor.id | 1: [Владелец открывает своего питомца](scenarios.md#sc-pet-read-own) | 1: [Чужой питомец для владельца не существует](scenarios.md#sc-pet-read-other) |
| self.status == 'Deceased') == has(self.diedOn) | 77: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Регистратура подтверждает заявку — владельцу уведомление](scenarios.md#sc-appt-confirm); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

**Связанные (только чтение):** `appointments` — запись на приём, у которых `питомец` = id; `vaccinations` — прививка, у которых `питомец` = id.

<a id="pet-states"></a>

### 14.1. Статусы

**Создание:** [Владелец: Завести питомца](#addpet) (создаёт другой агрегат) → «жив». Объявленный начальный статус (`@initial`) — «жив».

```mermaid
stateDiagram-v2
  %% specscript:status Pet
  state "жив" as Alive
  state "умер" as Deceased
  [*] --> Alive: Владелец: Завести питомца
  Alive --> Alive: Записать прививку
  Alive --> Deceased: Отметить смерть
  Deceased --> [*]
```

Удаляют запись: [Удалить питомца](#deletepet).

Не меняют статус: [Изменить сведения](#updatepet), [Записать чип](#setchip), [Добавить аллергию](#addallergy), [Убрать аллергию](#removeallergy), [Изменить дополнительные сведения](#updateextra).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Владелец: Завести питомца](#addpet) (создаёт другой агрегат) | — | жив | сценариев: 1 · [примеры](#transition-pet-create-owner-addpet-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| жив | [Записать прививку](#recordvaccination) | — | жив (тот же) | сценариев: 3 · [примеры](#transition-pet-alive-recordvaccination-else) |
| жив | [Отметить смерть](#markdeceased) | — | умер | сценариев: 3 · [примеры](#transition-pet-alive-markdeceased-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-pet-create-owner-addpet-else"></a><a id="transition-pet-create-0"></a>Создание → [Владелец: Завести питомца](#addpet) → «жив»: [Владелец заводит питомца](scenarios.md#sc-pet-add): владелец питомца
- <a id="transition-pet-alive-recordvaccination-else"></a><a id="transition-pet-0"></a>«жив» → [Записать прививку](#recordvaccination) → «жив (тот же)»: [Прививка — срок следующей через год, прежняя заменена](scenarios.md#sc-visit-vaccinate): вложенный вызов (инициатор — врач); [Интервал прививок — по виду животного, как его задал администратор](scenarios.md#sc-visit-vaccinate-interval): вложенный вызов (инициатор — медсестра); [Прививку сделали до срока — действующая прежняя тоже заменяется](scenarios.md#sc-visit-vaccinate-active): вложенный вызов (инициатор — врач)
- <a id="transition-pet-alive-markdeceased-else"></a><a id="transition-pet-1"></a>«жив» → [Отметить смерть](#markdeceased) → «умер»: [Смерть питомца отменяет его будущие записи](scenarios.md#sc-appt-pet-died): врач; [Запись, по которой питомец уже пришёл, при его смерти не отменяется](scenarios.md#sc-appt-pet-died-in-visit): врач; [Врач отмечает смерть питомца](scenarios.md#sc-pet-died): врач

</details>

<a id="pet-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «жив»; [Владелец: Завести питомца](#addpet) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «жив», «умер».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Владелец: Завести питомца](#addpet), [Изменить сведения](#updatepet), [Записать чип](#setchip), [Добавить аллергию](#addallergy), [Убрать аллергию](#removeallergy), [Удалить питомца](#deletepet): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="pet-matrix"></a>

### 14.2. Что можно в каждом статусе

| Статус | [Изменить сведения](#updatepet) | [Записать чип](#setchip) | [Добавить аллергию](#addallergy) | [Убрать аллергию](#removeallergy) | [Изменить дополнительные сведения](#updateextra) | [Записать прививку](#recordvaccination) | [Отметить смерть](#markdeceased) | [Удалить питомца](#deletepet) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| жив | ✓ | ✓ | ✓ | ✓ | ✓ | ↻ жив | → умер | ✕ запись удаляется |
| умер | ✗ PetDeceased (конечный) | ✗ PetDeceased (конечный) | ✗ PetDeceased (конечный) | ✗ PetDeceased (конечный) | ✗ PetDeceased (конечный) | ✗ PetDeceased (конечный) | ✗ PetDeceased (конечный) | ✗ PetDeceased (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено. ✕ — записи после команды нет.

<a id="pet-rules"></a>

### 14.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-pet-ownpet"></a>свой питомец | `ownPet` | **роль того, кто выполняет** ≠ «владелец питомца» **или** `владелец` = **тот, кто выполняет** | [Изменить сведения](#updatepet), [кто видит по id](#read-pet) |

<a id="pet-commands"></a>

### 14.4. Команды

<a id="updatepet"></a>

#### Изменить сведения · `UpdatePet`

- **Кто:** владелец питомца, администратор регистратуры, врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/pets/{id}/update`](api.md#op-updatepet).
- **Параметры:**
   - *name* (строка; без пробелов по краям): не пусто — иначе [NameEmpty](#nameempty)
   - *birthDate* (дата, необязательное)
   - *color* (строка, необязательное; без пробелов по краям)
   - *specialMarks* (строка, необязательное; без пробелов по краям)
- **Когда:** «жив» — статус не меняется.
- **Отказ по статусу:** «умер» — [PetDeceased](#petdeceased) (конечные).
- **Проверки:**
   1. [свой питомец](#rule-pet-ownpet) — иначе [NotYourPet](#notyourpet) · [Сценарии](#evidence-pet-updatepet-guard-notyourpet)
- **Меняет:** `кличка` ← *name*; `дата рождения` ← *birthDate*; `окрас` ← *color*; `особые приметы` ← *specialMarks*.
- **Где это видно:**
   - колонки: [`pet.name`](schema.md#t-pet "erc-pet-name"), [`pet.birth_date`](schema.md#t-pet "erc-pet-birth_date"), [`pet.extra`](schema.md#t-pet "erc-pet-extra"), [`pet.extra`](schema.md#t-pet "erc-pet-extra")
- **Примеры:** [Владелец уточняет сведения о питомце](scenarios.md#sc-pet-update)
- **Отказы:** [Чужого питомца владелец не меняет](scenarios.md#sc-pet-update-other) (NotYourPet) · [Кличку питомца не стирают](scenarios.md#sc-pet-update-name-empty) (NameEmpty)

<details class="check-examples op-tables" id="op-tables-pet-updatepet"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Питомец

<details><summary><code>pet</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status"), [`name`](schema.md#t-pet "erc-pet-name"), [`birth_date`](schema.md#t-pet "erc-pet-birth_date"), [`extra`](schema.md#t-pet "erc-pet-extra")
- [вся таблица](schema.md#t-pet)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-pet-updatepet-guard-name-nameempty"></a><a id="evidence-pet-updatepet-guard-0"></a>**name · nonEmpty → NameEmpty**
  - **Условие выполнено · 2**
    - [Владелец уточняет сведения о питомце](scenarios.md#sc-pet-update)
    - [Чужого питомца владелец не меняет](scenarios.md#sc-pet-update-other)
  - **Отказ на этом условии · 1**
    - [Кличку питомца не стирают](scenarios.md#sc-pet-update-name-empty)
- <a id="evidence-pet-updatepet-guard-notyourpet"></a><a id="evidence-pet-updatepet-guard-1"></a>**ownPet → NotYourPet**
  - **Условие выполнено · 1**
    - [Владелец уточняет сведения о питомце](scenarios.md#sc-pet-update)
  - **Отказ на этом условии · 1**
    - [Чужого питомца владелец не меняет](scenarios.md#sc-pet-update-other)

</details>

<details class="check-examples"><summary>Исходы условий · 4, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.name) &gt; 0 | 2: [Владелец уточняет сведения о питомце](scenarios.md#sc-pet-update); [Чужого питомца владелец не меняет](scenarios.md#sc-pet-update-other) | 1: [Кличку питомца не стирают](scenarios.md#sc-pet-update-name-empty) |
| ownPet | 1: [Владелец уточняет сведения о питомце](scenarios.md#sc-pet-update) | 1: [Чужого питомца владелец не меняет](scenarios.md#sc-pet-update-other) |
| ↳ actor.role \!= 'Owner' | — | 2: [Владелец уточняет сведения о питомце](scenarios.md#sc-pet-update); [Чужого питомца владелец не меняет](scenarios.md#sc-pet-update-other) |
| ↳ self.ownerId == actor.id | 1: [Владелец уточняет сведения о питомце](scenarios.md#sc-pet-update) | 1: [Чужого питомца владелец не меняет](scenarios.md#sc-pet-update-other) |

</details>

<a id="setchip"></a>

#### Записать чип · `SetChip`

Записать номер чипа после чипирования.

- **Кто:** врач, медсестра.
- **Откуда вызывается:** HTTP: [`POST /api/v1/pets/{id}/set-chip`](api.md#op-setchip).
- **Параметры:**
   - *chipNumber* (строка): по образцу `^[0-9]{15}$` — иначе [ChipInvalid](#chipinvalid)
- **Когда:** «жив» — статус не меняется.
- **Отказ по статусу:** «умер» — [PetDeceased](#petdeceased) (конечные).
- **Меняет:** `номер чипа` ← *chipNumber*.
- **Где это видно:**
   - колонки: [`pet.chip_number`](schema.md#t-pet "erc-pet-chip_number")
- **Примеры:** [Врач записывает номер чипа](scenarios.md#sc-pet-chip) · [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен — шаг 6](scenarios.md#sc-pet-deleted-after.6)
- **Отказы:** [Номер чипа уже у другого питомца](scenarios.md#sc-pet-chip-taken) (ChipTaken) · [Номер чипа — 15 цифр](scenarios.md#sc-pet-chip-invalid) (ChipInvalid)

<details class="check-examples op-tables" id="op-tables-pet-setchip"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Питомец
- **Не повторяется:** `chipNumber` у «Питомец» — иначе `ChipTaken`

<details><summary><code>pet</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status"), [`chip_number`](schema.md#t-pet "erc-pet-chip_number")
- [вся таблица](schema.md#t-pet)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-pet-setchip-guard-chipnumber-chipinvalid"></a><a id="evidence-pet-setchip-guard-0"></a>**chipNumber · matches → ChipInvalid**
  - **Условие выполнено · 3**
    - [Врач записывает номер чипа](scenarios.md#sc-pet-chip)
    - [Номер чипа уже у другого питомца](scenarios.md#sc-pet-chip-taken)
    - [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен](scenarios.md#sc-pet-deleted-after) · [шаг 6](scenarios.md#sc-pet-deleted-after.6)
  - **Отказ на этом условии · 1**
    - [Номер чипа — 15 цифр](scenarios.md#sc-pet-chip-invalid)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.chipNumber.matches("^\[0-9\]{15}$") | 3: [Врач записывает номер чипа](scenarios.md#sc-pet-chip); [Номер чипа уже у другого питомца](scenarios.md#sc-pet-chip-taken); … | 1: [Номер чипа — 15 цифр](scenarios.md#sc-pet-chip-invalid) |

</details>

<a id="addallergy"></a>

#### Добавить аллергию · `AddAllergy`

- **Кто:** врач, медсестра.
- **Откуда вызывается:** HTTP: [`POST /api/v1/pets/{id}/add-allergy`](api.md#op-addallergy).
- **Параметры:**
   - *allergy* (строка; без пробелов по краям): не пусто — иначе [NameEmpty](#nameempty)
- **Когда:** «жив» — статус не меняется.
- **Отказ по статусу:** «умер» — [PetDeceased](#petdeceased) (конечные).
- **Проверки:**
   1. не (*allergy* ∈ `аллергии`) — иначе [AllergyKnown](#allergyknown) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-pet-addallergy-guard-allergyknown)
- **Меняет:** `аллергии` ← `аллергии` + {*allergy*}.
- **Где это видно:**
   - колонки: [`pet.allergies`](schema.md#t-pet "erc-pet-allergies")
- **Примеры:** [Медсестра добавляет аллергию](scenarios.md#sc-pet-allergy)
- **Отказы:** [Аллергия уже записана](scenarios.md#sc-pet-allergy-known) (AllergyKnown) · [Сведения умершего питомца не меняются](scenarios.md#sc-pet-deceased-update) (PetDeceased) · [Пустую аллергию не записывают](scenarios.md#sc-pet-allergy-empty) (NameEmpty)

<details class="check-examples op-tables" id="op-tables-pet-addallergy"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Питомец

<details><summary><code>pet</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status"), [`allergies`](schema.md#t-pet "erc-pet-allergies")
- [вся таблица](schema.md#t-pet)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-pet-addallergy-guard-allergy-nameempty"></a><a id="evidence-pet-addallergy-guard-0"></a>**allergy · nonEmpty → NameEmpty**
  - **Условие выполнено · 2**
    - [Медсестра добавляет аллергию](scenarios.md#sc-pet-allergy)
    - [Аллергия уже записана](scenarios.md#sc-pet-allergy-known)
  - **Отказ на этом условии · 1**
    - [Пустую аллергию не записывают](scenarios.md#sc-pet-allergy-empty)
- <a id="evidence-pet-addallergy-guard-allergyknown"></a><a id="evidence-pet-addallergy-guard-1"></a>**\!(input.allergy in self.allergies) → AllergyKnown**
  - **Условие выполнено · 1**
    - [Медсестра добавляет аллергию](scenarios.md#sc-pet-allergy)
  - **Отказ на этом условии · 1**
    - [Аллергия уже записана](scenarios.md#sc-pet-allergy-known)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.allergy) &gt; 0 | 2: [Медсестра добавляет аллергию](scenarios.md#sc-pet-allergy); [Аллергия уже записана](scenarios.md#sc-pet-allergy-known) | 1: [Пустую аллергию не записывают](scenarios.md#sc-pet-allergy-empty) |
| \!(input.allergy in self.allergies | 1: [Медсестра добавляет аллергию](scenarios.md#sc-pet-allergy) | 1: [Аллергия уже записана](scenarios.md#sc-pet-allergy-known) |
| ↳ input.allergy in self.allergies | 1: [Аллергия уже записана](scenarios.md#sc-pet-allergy-known) | 1: [Медсестра добавляет аллергию](scenarios.md#sc-pet-allergy) |

</details>

<a id="removeallergy"></a>

#### Убрать аллергию · `RemoveAllergy`

- **Кто:** врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/pets/{id}/remove-allergy`](api.md#op-removeallergy).
- **Параметры:** *allergy* (строка; без пробелов по краям).
- **Когда:** «жив» — статус не меняется.
- **Отказ по статусу:** «умер» — [PetDeceased](#petdeceased) (конечные).
- **Проверки:**
   1. *allergy* ∈ `аллергии` — иначе [AllergyUnknown](#allergyunknown) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-pet-removeallergy-guard-allergyunknown)
- **Меняет:** `аллергии` ← `аллергии` без *allergy*.
- **Где это видно:**
   - колонки: [`pet.allergies`](schema.md#t-pet "erc-pet-allergies")
- **Примеры:** [Врач убирает аллергию](scenarios.md#sc-pet-allergy-remove)
- **Отказы:** [Убрать можно только записанную аллергию](scenarios.md#sc-pet-allergy-remove-unknown) (AllergyUnknown)

<details class="check-examples op-tables" id="op-tables-pet-removeallergy"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Питомец

<details><summary><code>pet</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status"), [`allergies`](schema.md#t-pet "erc-pet-allergies")
- [вся таблица](schema.md#t-pet)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-pet-removeallergy-guard-allergyunknown"></a><a id="evidence-pet-removeallergy-guard-0"></a>**input.allergy in self.allergies → AllergyUnknown**
  - **Условие выполнено · 1**
    - [Врач убирает аллергию](scenarios.md#sc-pet-allergy-remove)
  - **Отказ на этом условии · 1**
    - [Убрать можно только записанную аллергию](scenarios.md#sc-pet-allergy-remove-unknown)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.allergy in self.allergies | 1: [Врач убирает аллергию](scenarios.md#sc-pet-allergy-remove) | 1: [Убрать можно только записанную аллергию](scenarios.md#sc-pet-allergy-remove-unknown) |

</details>

<a id="updateextra"></a>

#### Изменить дополнительные сведения · `UpdateExtra`

Настраиваемые поля клиники: новое — поверх прежнего, пустое значение (null) удаляет поле.

- **Кто:** администратор регистратуры, врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/pets/{id}/update-extra`](api.md#op-updateextra).
- **Параметры:** *extra* (набор значений (json)).
- **Когда:** «жив» — статус не меняется.
- **Отказ по статусу:** «умер» — [PetDeceased](#petdeceased) (конечные).
- **Меняет:** `дополнительные сведения` ← merge(`дополнительные сведения`, *extra*).
- **Где это видно:**
   - колонки: [`pet.extra`](schema.md#t-pet "erc-pet-extra")
- **Примеры:** [Дополнительные сведения — поверх прежних, пустое удаляет](scenarios.md#sc-pet-extra)

<details class="check-examples op-tables" id="op-tables-pet-updateextra"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Питомец

<details><summary><code>pet</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status"), [`extra`](schema.md#t-pet "erc-pet-extra")
- [вся таблица](schema.md#t-pet)

</details>

</details>

<a id="recordvaccination"></a>

#### Записать прививку · `RecordVaccination`

Прививка сделана на приёме (вызывает «Сделать прививку»): срок следующей — через интервал вида животного; прежняя той же вакциной заменяется.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Приём: Сделать прививку](#vaccinate).
- **Параметры:** *vaccineCode* (строка), *visitId* (строка), *clinicId* (строка).
- **Когда:** «жив» → «жив».
- **Отказ по статусу:** «умер» — [PetDeceased](#petdeceased) (конечные).
- **Меняет:** создаёт: прививка в статусе «действует» (`питомец` ← `номер питомца`, `владелец` ← `владелец`, `филиал` ← *clinicId*, `приём` ← *visitId*, `вакцина` ← *vaccineCode*, `сделана` ← date(now), `срок следующей` ← date(now) + `вид.интервал прививок, дней` дн.); для каждого из `vaccinations`, где `прививка.вакцина` = *vaccineCode* **и** `прививка.статус` ∈ {«действует», «просрочена»}: [Заменить новой](#renew).
- **События:** [Прививка сделана](#vaccinationgiven) (о созданном).
- **Где это видно:**
   - колонки: [`pet.status`](schema.md#t-pet "erc-pet-status")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-pet-recordvaccination"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Питомец → Прививка (`vaccinations`, каждая из списка)

<details><summary><code>pet</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status")
- ссылается: [`species`](schema.md#t-pet "erc-pet-species") → `dict_species`
- [вся таблица](schema.md#t-pet)

</details>

<details><summary><code>vaccination</code> — запирает, создаёт запись</summary>

- пишет: [`id`](schema.md#t-vaccination "erc-vaccination-id"), [`status`](schema.md#t-vaccination "erc-vaccination-status"), [`pet_id`](schema.md#t-vaccination "erc-vaccination-pet_id"), [`owner_id`](schema.md#t-vaccination "erc-vaccination-owner_id"), [`clinic_id`](schema.md#t-vaccination "erc-vaccination-clinic_id"), [`visit_id`](schema.md#t-vaccination "erc-vaccination-visit_id"), [`vaccine_code`](schema.md#t-vaccination "erc-vaccination-vaccine_code"), [`given_on`](schema.md#t-vaccination "erc-vaccination-given_on"), [`due_on`](schema.md#t-vaccination "erc-vaccination-due_on")
- ссылается: [`pet_id`](schema.md#t-vaccination "erc-vaccination-pet_id") → `pet`
- [вся таблица](schema.md#t-vaccination)

</details>

<details><summary><code>dict_species</code> — читает без блокировки</summary>

- читает без блокировки: [`vaccination_interval_days`](schema.md#t-dict_species "erc-dict_species-vaccination_interval_days")
- [вся таблица](schema.md#t-dict_species)

</details>

</details>

<a id="markdeceased"></a>

#### Отметить смерть · `MarkDeceased`

Отметить смерть: будущие записи питомца отменяются в той же транзакции.

- **Кто:** врач, администратор регистратуры.
- **Откуда вызывается:** HTTP: [`POST /api/v1/pets/{id}/mark-deceased`](api.md#op-markdeceased).
- **Когда:** «жив» → «умер».
- **Отказ по статусу:** «умер» — [PetDeceased](#petdeceased) (конечные).
- **Меняет:** `дата смерти` ← date(now); для каждого из `appointments`, где `запись на приём.статус` ∈ {«заявка», «подтверждена»}: [Отменить: питомец умер](#cancelfordeceased).
- **События:** [Питомец умер](#petdied).
- **Где это видно:**
   - переходы: [жив → умер](#pet-states "fsm-Pet-edge-1")
   - колонки: [`pet.died_on`](schema.md#t-pet "erc-pet-died_on"), [`pet.status`](schema.md#t-pet "erc-pet-status")
- **Примеры:** [Смерть питомца отменяет его будущие записи](scenarios.md#sc-appt-pet-died) · [Запись, по которой питомец уже пришёл, при его смерти не отменяется](scenarios.md#sc-appt-pet-died-in-visit) · [Врач отмечает смерть питомца](scenarios.md#sc-pet-died)

<details class="check-examples op-tables" id="op-tables-pet-markdeceased"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Питомец → Запись на приём (`appointments`, каждая из списка)

<details><summary><code>pet</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status"), [`died_on`](schema.md#t-pet "erc-pet-died_on")
- [вся таблица](schema.md#t-pet)

</details>

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status"), [`cancel_reason`](schema.md#t-appointment "erc-appointment-cancel_reason")
- ссылается: [`pet_id`](schema.md#t-appointment "erc-appointment-pet_id") → `pet`
- [вся таблица](schema.md#t-appointment)

</details>

</details>

<a id="deletepet"></a>

#### Удалить питомца · `DeletePet`

Удалить питомца, заведённого по ошибке: пока у него нет истории. Строка остаётся в базе с отметкой об удалении; номер чипа снова свободен.

- **Кто:** администратор регистратуры, управляющий филиалом, система.
- **Откуда вызывается:**
   - HTTP: [`POST /api/v1/pets/{id}/delete`](api.md#op-deletepet)
   - другая команда: [Владелец: Удалить владельца](#deleteowner)
- **Параметры:**
   - *reason* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Когда:** «жив» — запись удаляется; если на неё ссылаются другие — [PetHasHistory](#pethashistory).
- **Отказ по статусу:** «умер» — [PetDeceased](#petdeceased) (конечные).
- **События:** [Питомец удалён](#petdeleted).
- **Примеры:** [Питомца завели дважды — лишнюю запись удаляют](scenarios.md#sc-pet-delete) · [Удалить питомца может и управляющий](scenarios.md#sc-pet-delete-manager) · [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен — шаг 1](scenarios.md#sc-pet-deleted-after.1)
- **Отказы:** [Без причины питомца не удаляют](scenarios.md#sc-pet-delete-no-reason) (ReasonEmpty) · [Сам владелец питомца не удаляет](scenarios.md#sc-pet-delete-by-owner) (ActorNotAllowed) · [Умерший питомец остаётся в истории клиники](scenarios.md#sc-pet-delete-deceased) (PetDeceased) · [Даже отменённая запись на приём — уже история](scenarios.md#sc-pet-delete-cancelled-appointment) (PetHasHistory) · [Питомец был на приёме — не удаляется](scenarios.md#sc-pet-delete-visit) (PetHasHistory) · [Питомцу делали прививку — не удаляется](scenarios.md#sc-pet-delete-vaccination) (PetHasHistory) · [Питомцу назначали анализ — не удаляется](scenarios.md#sc-pet-delete-lab-order) (PetHasHistory) · [На питомца выставлен счёт — не удаляется](scenarios.md#sc-pet-delete-invoice) (PetHasHistory) · [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен — шаг 4](scenarios.md#sc-pet-deleted-after.4) (NotFound)

<details class="check-examples op-tables" id="op-tables-pet-deletepet"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Питомец

<details><summary><code>pet</code> — запирает, удаляет запись, пишет</summary>

- пишет: [`status`](schema.md#t-pet "erc-pet-status")
- [вся таблица](schema.md#t-pet)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-pet-deletepet-guard-reason-reasonempty"></a><a id="evidence-pet-deletepet-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 10**
    - [У одного из питомцев есть история — не удаляется никто](scenarios.md#sc-owner-delete-pet-with-history)
    - [Владелец удаляется вместе с питомцами без истории](scenarios.md#sc-owner-delete-with-pets)
    - [Питомца завели дважды — лишнюю запись удаляют](scenarios.md#sc-pet-delete)
    - [Даже отменённая запись на приём — уже история](scenarios.md#sc-pet-delete-cancelled-appointment)
    - [На питомца выставлен счёт — не удаляется](scenarios.md#sc-pet-delete-invoice)
    - [Питомцу назначали анализ — не удаляется](scenarios.md#sc-pet-delete-lab-order)
    - [Удалить питомца может и управляющий](scenarios.md#sc-pet-delete-manager)
    - [Питомцу делали прививку — не удаляется](scenarios.md#sc-pet-delete-vaccination)
    - [Питомец был на приёме — не удаляется](scenarios.md#sc-pet-delete-visit)
    - [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен](scenarios.md#sc-pet-deleted-after) · [шаг 1](scenarios.md#sc-pet-deleted-after.1)
  - **Отказ на этом условии · 1**
    - [Без причины питомца не удаляют](scenarios.md#sc-pet-delete-no-reason)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 10: [У одного из питомцев есть история — не удаляется никто](scenarios.md#sc-owner-delete-pet-with-history); [Владелец удаляется вместе с питомцами без истории](scenarios.md#sc-owner-delete-with-pets); … | 1: [Без причины питомца не удаляют](scenarios.md#sc-pet-delete-no-reason) |

</details>

<a id="pet-views"></a>

### 14.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="petsofowner"></a>

#### Питомцы владельца · `PetsOfOwner`

Питомцы владельца: владелец — только свои.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Параметры:** *ownerId* (строка).
- **Проверки:**
   1. **роль того, кто выполняет** ≠ «владелец питомца» **или** *ownerId* = **тот, кто выполняет** — иначе [NotYourRecord](#notyourrecord) · [Сценарии](#evidence-pet-petsofowner-guard-notyourrecord)
- **Показывает:** питомец, где `владелец` = *ownerId*.
- **Порядок:** `кличка`, `номер питомца`.
- **Примеры:** [Владелец видит своих питомцев](scenarios.md#sc-pet-of-owner) · [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен — шаг 3](scenarios.md#sc-pet-deleted-after.3)
- **Отказы:** [Чужих питомцев владелец не видит](scenarios.md#sc-pet-of-other-owner) (NotYourRecord)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-pet-petsofowner-guard-notyourrecord"></a><a id="evidence-pet-petsofowner-guard-0"></a>**actor.role \!= 'Owner' \|\| input.ownerId == actor.id → NotYourRecord**
  - **Условие выполнено · 2**
    - [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен](scenarios.md#sc-pet-deleted-after) · [шаг 3](scenarios.md#sc-pet-deleted-after.3)
    - [Владелец видит своих питомцев](scenarios.md#sc-pet-of-owner)
  - **Отказ на этом условии · 1**
    - [Чужих питомцев владелец не видит](scenarios.md#sc-pet-of-other-owner)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.role \!= 'Owner' \|\| input.ownerId == actor.id | 2: [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен, шаг 3](scenarios.md#sc-pet-deleted-after.3); [Владелец видит своих питомцев](scenarios.md#sc-pet-of-owner) | 1: [Чужих питомцев владелец не видит](scenarios.md#sc-pet-of-other-owner) |
| ↳ actor.role \!= 'Owner' | 1: [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен, шаг 3](scenarios.md#sc-pet-deleted-after.3) | 2: [Чужих питомцев владелец не видит](scenarios.md#sc-pet-of-other-owner); [Владелец видит своих питомцев](scenarios.md#sc-pet-of-owner) |
| ↳ input.ownerId == actor.id | 1: [Владелец видит своих питомцев](scenarios.md#sc-pet-of-owner) | 1: [Чужих питомцев владелец не видит](scenarios.md#sc-pet-of-other-owner) |

</details>

<a id="petbychip"></a>

#### Питомец по чипу · `PetByChip`

Найти питомца по номеру чипа (потерявшееся животное).

- **Кто:** администратор регистратуры, врач, медсестра.
- **Параметры:** *chipNumber* (строка).
- **Показывает:** питомец, где `номер чипа` указан **и** `номер чипа` = *chipNumber*.
- **Порядок:** `номер питомца`.
- **Примеры:** [Найти питомца по чипу](scenarios.md#sc-pet-by-chip)

<a id="pet-invariants"></a>

### 14.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| (`статус` = «умер») ⇔ (`дата смерти` указан) | `pet-died-date` |

<a id="pet-fields"></a>

### 14.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| номер питомца | `id` | строка |  |
| владелец | `ownerId` | ссылка: владелец |  |
| кличка | `name` | строка |  |
| вид | `species` | [Вид животного](#species) | Вид животного: от него зависит интервал прививок. |
| порода | `breedCode` | ссылка: порода, необязательное |  |
| дата рождения | `birthDate` | дата, необязательное |  |
| пол | `sex` | [Пол](#petsex) |  |
| номер чипа | `chipNumber` | строка, необязательное, **уникально** (иначе [ChipTaken](#chiptaken)) | Номер чипа (15 цифр): у двух питомцев одного номера не бывает. |
| аллергии | `allergies` | список: строка | Аллергии со слов владельца и по результатам приёмов: на что — свободным текстом. |
| окрас | `color` | строка, необязательное |  |
| особые приметы | `specialMarks` | строка, необязательное |  |
| дополнительные сведения | `extra` | набор значений (json) | Поля, которые клиника добавляет сама (настраиваемые): прививочный паспорт, кличка на выставках и т. п. |
| дата смерти | `diedOn` | дата, необязательное |  |

[↑ к содержанию](#содержание)

<a id="appointment"></a>

## 15. Запись на приём · `Appointment`

Запись питомца на приём к врачу филиала. Номер — «ПР-год-номер». У врача на одно время — одна действующая запись. Владелец видит свои записи, персонал — записи своего филиала.

**Хранение** — [`appointment`](schema.md#t-appointment)

Статус — `статус`: начальный «заявка», конечные «завершена», «отменена», «не пришёл».

<a id="read-appointment"></a>

**Кто видит по id:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети; условие: [своя запись или персонал филиала](#rule-appointment-cansee). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Владелец открывает свою запись](scenarios.md#sc-appt-read-owner) · [Чужая запись для владельца не существует](scenarios.md#sc-appt-read-other-owner) (NotFound) · [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-readguard"></a><a id="evidence-appointment-readguard-0"></a>**canSee → NotFound**
  - **Условие выполнено · 1**
    - [Владелец открывает свою запись](scenarios.md#sc-appt-read-owner)
  - **Отказ на этом условии · 2**
    - [Чужая запись для владельца не существует](scenarios.md#sc-appt-read-other-owner)
    - [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 15, показаны не полностью · 7</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| canSee | 1: [Владелец открывает свою запись](scenarios.md#sc-appt-read-owner) | 2: [Чужая запись для владельца не существует](scenarios.md#sc-appt-read-other-owner); [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| ↳ actor.role == 'Owner' | 2: [Чужая запись для владельца не существует](scenarios.md#sc-appt-read-other-owner); [Владелец открывает свою запись](scenarios.md#sc-appt-read-owner) | 1: [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| ↳ self.ownerId == actor.id | 1: [Владелец открывает свою запись](scenarios.md#sc-appt-read-owner) | 1: [Чужая запись для владельца не существует](scenarios.md#sc-appt-read-other-owner) |
| ↳ actor.role == 'Admin' \|\| clinicStaff | — | 1: [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| ↳ ↳ actor.role == 'Admin' | — | 1: [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| ↳ ↳ clinicStaff | — | 1: [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| ↳ ↳ ↳ actor.id in clinic.vetIds | — | 1: [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| ↳ ↳ ↳ actor.id in clinic.nurseIds | — | 1: [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| ↳ ↳ ↳ actor.id in clinic.receptionistIds | — | 1: [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| ↳ ↳ ↳ actor.id in clinic.managerIds | — | 1: [Персонал другого филиала запись не видит](scenarios.md#sc-appt-read-staff-other-clinic) |
| self.status == 'Cancelled') == has(self.cancelReason) | 53: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); … | не требуется |
| \!(self.status in \['CheckedIn', 'Completed'\]) \|\| has(self.checkedInAt) | 53: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); … | не требуется |
| ↳ \!(self.status in \['CheckedIn', 'Completed'\] | 43: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); … | 10: [Регистратура отмечает приход — напоминание снимается](scenarios.md#sc-appt-check-in); [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager); … |
| ↳ ↳ self.status in \['CheckedIn', 'Completed'\] | 10: [Регистратура отмечает приход — напоминание снимается](scenarios.md#sc-appt-check-in); [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager); … | 43: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); … |
| ↳ has(self.checkedInAt) | 10: [Регистратура отмечает приход — напоминание снимается](scenarios.md#sc-appt-check-in); [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

**Не повторяется:** `врач` + `начало` — среди тех, где `статус` ∈ {«заявка», «подтверждена», «пришёл»}; иначе — [SlotTaken](#slottaken).

<a id="appointment-states"></a>

### 15.1. Статусы

**Создание:** [Записаться](#request) → «заявка»; [Записать](#book) → «подтверждена»; [Принять без записи](#walkin) → «пришёл». Объявленный начальный статус (`@initial`) — «заявка».

```mermaid
stateDiagram-v2
  %% specscript:status Appointment
  state "заявка" as Requested
  state "подтверждена" as Confirmed
  state "пришёл" as CheckedIn
  state "завершена" as Completed
  state "отменена" as Cancelled
  state "не пришёл" as NoShow
  [*] --> Requested: Записаться
  [*] --> Confirmed: Записать
  [*] --> CheckedIn: Принять без записи
  Requested --> Confirmed: Подтвердить
  Requested --> Cancelled: Отменить, Отменить неподтверждённую, Отменить: питомец умер
  Confirmed --> Cancelled: Отменить, Отменить: питомец умер
  Confirmed --> CheckedIn: Отметить приход
  Confirmed --> NoShow: Отметить неявку
  CheckedIn --> Completed: Завершить: приём окончен
  Completed --> [*]
  Cancelled --> [*]
  NoShow --> [*]
```

Не меняют статус: [Перенести](#reschedule), [Напомнить](#remind), [Начать приём](#startvisit).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Записаться](#request) | — | заявка | сценариев: 5 · [примеры](#transition-appointment-create-appointment-request-else) |
| [Записать](#book) | — | подтверждена | сценариев: 8 · [примеры](#transition-appointment-create-appointment-book-else) |
| [Принять без записи](#walkin) | — | пришёл | сценариев: 1 · [примеры](#transition-appointment-create-appointment-walkin-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| заявка | [Подтвердить](#confirm) | — | подтверждена | сценариев: 2 · [примеры](#transition-appointment-requested-confirm-else) |
| заявка | [Отменить](#cancel) | — | отменена | сценариев: 2 · [примеры](#transition-appointment-requested-cancel-else) |
| заявка | [Отменить неподтверждённую](#expirerequest) | — | отменена | сценариев: 1 · [примеры](#transition-appointment-requested-expirerequest-else) |
| заявка | [Отменить: питомец умер](#cancelfordeceased) | — | отменена | сценариев: 1 · [примеры](#transition-appointment-requested-cancelfordeceased-else) |
| подтверждена | [Отменить](#cancel) | — | отменена | сценариев: 2 · [примеры](#transition-appointment-confirmed-cancel-else) |
| подтверждена | [Отметить приход](#checkin) | — | пришёл | сценариев: 3 · [примеры](#transition-appointment-confirmed-checkin-else) |
| подтверждена | [Отметить неявку](#marknoshow) | — | не пришёл | сценариев: 1 · [примеры](#transition-appointment-confirmed-marknoshow-else) |
| подтверждена | [Отменить: питомец умер](#cancelfordeceased) | — | отменена | сценариев: 1 · [примеры](#transition-appointment-confirmed-cancelfordeceased-else) |
| пришёл | [Завершить: приём окончен](#completevisit) | — | завершена | сценариев: 4 · [примеры](#transition-appointment-checkedin-completevisit-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-appointment-create-appointment-request-else"></a><a id="transition-appointment-create-0"></a>Создание → [Записаться](#request) → «заявка»: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request): владелец питомца; [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed): владелец питомца; [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening): владелец питомца; [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute): владелец питомца; [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short): владелец питомца
- <a id="transition-appointment-create-appointment-book-else"></a><a id="transition-appointment-create-1"></a>Создание → [Записать](#book) → «подтверждена»: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book): администратор регистратуры; [Обычный день](scenarios.md#sc-cal-book-weekday): администратор регистратуры; [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend): администратор регистратуры; [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved): администратор регистратуры; [Ровно в открытие](scenarios.md#sc-cal-book-opening): администратор регистратуры; [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute): администратор регистратуры; [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short): администратор регистратуры; [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday): администратор регистратуры
- <a id="transition-appointment-create-appointment-walkin-else"></a><a id="transition-appointment-create-2"></a>Создание → [Принять без записи](#walkin) → «пришёл»: [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in): администратор регистратуры
- <a id="transition-appointment-requested-confirm-else"></a><a id="transition-appointment-0"></a>«заявка» → [Подтвердить](#confirm) → «подтверждена»: [Регистратура подтверждает заявку — владельцу уведомление](scenarios.md#sc-appt-confirm): администратор регистратуры; [Управляющий филиала подтверждает заявку](scenarios.md#sc-appt-confirm-manager): управляющий филиалом
- <a id="transition-appointment-requested-cancel-else"></a><a id="transition-appointment-1"></a>«заявка» → [Отменить](#cancel) → «отменена»: [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late): администратор регистратуры; [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager): управляющий филиалом
- <a id="transition-appointment-requested-expirerequest-else"></a><a id="transition-appointment-2"></a>«заявка» → [Отменить неподтверждённую](#expirerequest) → «отменена»: [Заявку не подтвердили до начала — она отменяется](scenarios.md#sc-appt-expire-request): система
- <a id="transition-appointment-requested-cancelfordeceased-else"></a><a id="transition-appointment-3"></a>«заявка» → [Отменить: питомец умер](#cancelfordeceased) → «отменена»: [Смерть питомца отменяет его будущие записи](scenarios.md#sc-appt-pet-died): вложенный вызов (инициатор — врач)
- <a id="transition-appointment-confirmed-cancel-else"></a><a id="transition-appointment-4"></a>«подтверждена» → [Отменить](#cancel) → «отменена»: [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner): владелец питомца; [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h): владелец питомца
- <a id="transition-appointment-confirmed-checkin-else"></a><a id="transition-appointment-5"></a>«подтверждена» → [Отметить приход](#checkin) → «пришёл»: [Регистратура отмечает приход — напоминание снимается](scenarios.md#sc-appt-check-in): администратор регистратуры; [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager): управляющий филиалом; [В закрытый день пациента по старой записи принимают как обычно](scenarios.md#sc-cal-check-in-closed-day): администратор регистратуры
- <a id="transition-appointment-confirmed-marknoshow-else"></a><a id="transition-appointment-6"></a>«подтверждена» → [Отметить неявку](#marknoshow) → «не пришёл»: [Не пришёл за 30 минут — неявка](scenarios.md#sc-appt-no-show): система
- <a id="transition-appointment-confirmed-cancelfordeceased-else"></a><a id="transition-appointment-7"></a>«подтверждена» → [Отменить: питомец умер](#cancelfordeceased) → «отменена»: [Смерть питомца отменяет его будущие записи](scenarios.md#sc-appt-pet-died): вложенный вызов (инициатор — врач)
- <a id="transition-appointment-checkedin-completevisit-else"></a><a id="transition-appointment-8"></a>«пришёл» → [Завершить: приём окончен](#completevisit) → «завершена»: [В счёте — услуга и препарат, хотя цена препарата уже другая](scenarios.md#sc-stock-invoice-both): вложенный вызов (инициатор — врач); [Услуг не было — счёт только за препарат](scenarios.md#sc-stock-invoice-drug-only): вложенный вызов (инициатор — врач); [Врач завершает приём — запись завершена, выставлен счёт по услугам](scenarios.md#sc-visit-complete): вложенный вызов (инициатор — врач); [Без оказанных услуг счёт не выставляется](scenarios.md#sc-visit-complete-no-services): вложенный вызов (инициатор — врач)

</details>

<a id="appointment-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «заявка»; [Записаться](#request) → «заявка»; [Записать](#book) → «подтверждена»; [Принять без записи](#walkin) → «пришёл».
- От создания достижимы все статусы: «заявка», «подтверждена», «пришёл», «завершена», «отменена», «не пришёл».
- Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.
- Условия зависят от данных и разобраны не полностью у [Принять без записи](#walkin), [Подтвердить](#confirm), [Отменить](#cancel), [Отметить приход](#checkin), [Перенести](#reschedule), [Напомнить](#remind), [Отметить неявку](#marknoshow), [Отменить неподтверждённую](#expirerequest), [Начать приём](#startvisit): их ветки остаются в графе, переход возможен, но не доказан.
- Только по графу, без условий: [Записаться](#request) (больше 4096 комбинаций), [Записать](#book) (больше 4096 комбинаций).
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="appointment-matrix"></a>

### 15.2. Что можно в каждом статусе

| Статус | [Подтвердить](#confirm) | [Отменить](#cancel) | [Отметить приход](#checkin) | [Перенести](#reschedule) | [Напомнить](#remind) | [Отметить неявку](#marknoshow) | [Отменить неподтверждённую](#expirerequest) | [Начать приём](#startvisit) | [Завершить: приём окончен](#completevisit) | [Отменить: питомец умер](#cancelfordeceased) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| заявка | → подтверждена | → отменена | ✗ NotConfirmed | ✓ | ✗ NotConfirmed | **?** | → отменена | ✗ NotCheckedIn | ✗ NotCheckedIn | → отменена |
| подтверждена | ✗ AlreadyConfirmed | → отменена | → пришёл | ✓ | ✓ | → не пришёл | ✗ AlreadyConfirmed | ✗ NotCheckedIn | ✗ NotCheckedIn | → отменена |
| пришёл | ✗ AlreadyCheckedIn | ✗ AlreadyCheckedIn | ✗ AlreadyCheckedIn | ✗ AlreadyCheckedIn | ✗ AlreadyCheckedIn | ✗ AlreadyCheckedIn | ✗ AlreadyCheckedIn | ✓ | → завершена | ✗ AlreadyCheckedIn |
| завершена | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) |
| отменена | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) |
| не пришёл | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) | ✗ AppointmentClosed (конечный) |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="appointment-rules"></a>

### 15.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-appointment-clinicstaff"></a>сотрудник филиала | `clinicStaff` | ((**тот, кто выполняет** ∈ `филиал.врачи` **или** **тот, кто выполняет** ∈ `филиал.медсёстры`) **или** **тот, кто выполняет** ∈ `филиал.администраторы регистратуры`) **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [Расписание филиала на день](#clinicday), правило [своя запись или персонал филиала](#rule-appointment-cansee) |
| <a id="rule-appointment-clinicdesk"></a>регистратура или управляющий филиала | `clinicDesk` | **тот, кто выполняет** ∈ `филиал.администраторы регистратуры` **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [Подтвердить](#confirm), [Отменить](#cancel), [Отметить приход](#checkin), [Перенести](#reschedule), [Записи на закрытые дни](#appointmentsoncloseddays) |
| <a id="rule-appointment-cansee"></a>своя запись или персонал филиала | `canSee` | если **роль того, кто выполняет** = «владелец питомца», то `владелец` = **тот, кто выполняет**, иначе **роль того, кто выполняет** = «администратор сети» **или** [сотрудник филиала](#rule-appointment-clinicstaff) | [Мои записи](#appointmentsofowner), [кто видит по id](#read-appointment) |
| <a id="rule-appointment-yearplanned"></a>год приёма есть в календаре сети | `yearPlanned` | хотя бы для одного из `филиал.calendar`.`years`: date(*startsAt*) начинается с y | [Записаться](#request), [Записать](#book), [Перенести](#reschedule) |
| <a id="rule-appointment-clinicclosed"></a>филиал закрыт в день приёма | `clinicClosed` | date(*startsAt*) ∈ `филиал.calendar`.`holidays` **и** не (date(*startsAt*) ∈ `филиал.работает в праздники`) | [Записаться](#request), [Записать](#book), [Перенести](#reschedule) |
| <a id="rule-appointment-inshortday"></a>в короткий день (филиал закрывается на час раньше) приём начинается не позже чем за час до закрытия | `inShortDay` | не (date(*startsAt*) ∈ `филиал.calendar`.`shortDays`) **или** полных минут от начало дня date(*startsAt*) до *startsAt* ≤ `филиал.закрывается, мин. от полуночи` − 120 | [Записаться](#request), [Записать](#book), [Перенести](#reschedule) |

<a id="appointment-commands"></a>

### 15.4. Команды

<a id="request"></a>

#### Записаться · `Request`

Владелец оставляет заявку в приложении: её подтверждает регистратура.

- **Кто:** владелец питомца.
- **Откуда вызывается:** HTTP: [`POST /api/v1/appointments/request`](api.md#op-request).
- **Параметры:**
   - *clinicId* (ссылка: филиал)
   - *petId* (ссылка: питомец)
   - *ownerId* (ссылка: владелец)
   - *vetId* (ссылка: сотрудник)
   - *startsAt* (момент (дата и время))
   - *reason* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Создаёт:** «Запись на приём» в статусе «заявка»; id — новый.
- **До конца команды не меняются:** «Филиал» — кто меняет эту запись, ждёт.
- **Проверки:**
   1. *ownerId* = **тот, кто выполняет** — иначе [NotYourRecord](#notyourrecord) · [Сценарии](#evidence-appointment-request-guard-notyourrecord)
   2. `petId.владелец` = *ownerId* — иначе [NotYourPet](#notyourpet) · [Сценарии](#evidence-appointment-request-guard-notyourpet)
   3. `ownerId.статус` = «активен» — иначе [OwnerBlocked](#ownerblocked) · [Сценарии](#evidence-appointment-request-guard-ownerblocked)
   4. `petId.статус` = «жив» — иначе [PetDeceased](#petdeceased) · [Сценарии](#evidence-appointment-request-guard-petdeceased)
   5. `clinicId.статус` = «работает» — иначе [ClinicSuspended](#clinicsuspended) · [Сценарии](#evidence-appointment-request-guard-clinicsuspended)
   6. *vetId* ∈ `clinicId.врачи` — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-appointment-request-guard-notclinicvet)
   7. *startsAt* > now — иначе [StartsInPast](#startsinpast) · [Сценарии](#evidence-appointment-request-guard-startsinpast)
   8. [год приёма есть в календаре сети](#rule-appointment-yearplanned) — иначе [YearNotPlanned](#yearnotplanned) · [Сценарии](#evidence-appointment-request-guard-yearnotplanned)
   9. не [филиал закрыт в день приёма](#rule-appointment-clinicclosed) — иначе [ClinicClosedThatDay](#clinicclosedthatday) · [Сценарии](#evidence-appointment-request-guard-clinicclosedthatday)
   10. полных минут от начало дня date(*startsAt*) до *startsAt* ≥ `clinicId.открывается, мин. от полуночи` — иначе [BeforeOpening](#beforeopening) · [Сценарии](#evidence-appointment-request-guard-beforeopening)
   11. полных минут от начало дня date(*startsAt*) до *startsAt* < `clinicId.закрывается, мин. от полуночи` — иначе [AfterClosing](#afterclosing) · [Сценарии](#evidence-appointment-request-guard-afterclosing)
   12. [в короткий день (филиал закрывается на час раньше) приём начинается не позже чем за час до закрытия](#rule-appointment-inshortday) — иначе [ShortDayTooLate](#shortdaytoolate) · [Сценарии](#evidence-appointment-request-guard-shortdaytoolate)
- **Меняет:** `филиал` ← *clinicId*; `питомец` ← *petId*; `владелец` ← *ownerId*; `врач` ← *vetId*; `начало` ← *startsAt*; `причина обращения` ← *reason*.
- **События:** [Заявка на приём](#appointmentrequested).
- **Где это видно:**
   - переходы: [создание → заявка](#appointment-states "fsm-Appointment-create-0")
   - колонки: [`appointment.clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id"), [`appointment.pet_id`](schema.md#t-appointment "erc-appointment-pet_id"), [`appointment.owner_id`](schema.md#t-appointment "erc-appointment-owner_id"), [`appointment.vet_id`](schema.md#t-appointment "erc-appointment-vet_id"), [`appointment.starts_at`](schema.md#t-appointment "erc-appointment-starts_at"), [`appointment.reason`](schema.md#t-appointment "erc-appointment-reason"), [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеры:** [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request) · [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed) · [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening) · [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute) · [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
- **Отказы:** [Чужого питомца не записать](scenarios.md#sc-appt-request-other-pet) (NotYourPet) · [Владелец записывает только от своего имени](scenarios.md#sc-appt-request-as-other) (NotYourRecord) · [Заблокированный владелец не записывается](scenarios.md#sc-appt-request-blocked) (OwnerBlocked) · [Умершего питомца не записать](scenarios.md#sc-appt-request-deceased) (PetDeceased) · [В закрытый филиал не записать](scenarios.md#sc-appt-request-suspended) (ClinicSuspended) · [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet) (NotClinicVet) · [На прошедшее время не записать](scenarios.md#sc-appt-request-past) (StartsInPast) · [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now) (StartsInPast) · [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken) (SlotTaken) · [Заявка — только с причиной обращения](scenarios.md#sc-appt-request-reason-empty) (ReasonEmpty) · [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday) (ClinicClosedThatDay) · [Владелец — до открытия](scenarios.md#sc-cal-request-early) (BeforeOpening) · [Владелец — в закрытие](scenarios.md#sc-cal-request-late) (AfterClosing) · [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late) (ShortDayTooLate) · [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year) (YearNotPlanned) · [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен — шаг 5](scenarios.md#sc-pet-deleted-after.5) (NotFound)

<details class="check-examples op-tables" id="op-tables-appointment-request"><summary>Транзакция и таблицы · 7</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал (`clinic`, разделяемо)
- **Не повторяется:** `number` у «Запись на приём» — иначе `AppointmentNumberTaken`
- **Не повторяется:** `vetId` + `startsAt` у «Запись на приём» — иначе `SlotTaken`

<details><summary><code>clinic</code> — запирает разделяемо</summary>

- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>appointment</code> — пишет</summary>

- пишет: [`id`](schema.md#t-appointment "erc-appointment-id"), [`number`](schema.md#t-appointment "erc-appointment-number"), [`status`](schema.md#t-appointment "erc-appointment-status"), [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id"), [`pet_id`](schema.md#t-appointment "erc-appointment-pet_id"), [`owner_id`](schema.md#t-appointment "erc-appointment-owner_id"), [`vet_id`](schema.md#t-appointment "erc-appointment-vet_id"), [`starts_at`](schema.md#t-appointment "erc-appointment-starts_at"), [`reason`](schema.md#t-appointment "erc-appointment-reason")
- ссылается: [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id") → `clinic`, [`pet_id`](schema.md#t-appointment "erc-appointment-pet_id") → `pet`, [`owner_id`](schema.md#t-appointment "erc-appointment-owner_id") → `owner`
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>pet</code> — читает без блокировки</summary>

- читает без блокировки: [`owner_id`](schema.md#t-pet "erc-pet-owner_id"), [`status`](schema.md#t-pet "erc-pet-status")
- ссылается: [`owner_id`](schema.md#t-pet "erc-pet-owner_id") → `owner`
- [вся таблица](schema.md#t-pet)

</details>

<details><summary><code>owner</code> — читает без блокировки</summary>

- читает без блокировки: [`status`](schema.md#t-owner "erc-owner-status")
- [вся таблица](schema.md#t-owner)

</details>

<details><summary><code>calendar_years</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_years "erc-calendar_years-value")
- [вся таблица](schema.md#t-calendar_years)

</details>

<details><summary><code>calendar_holidays</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value")
- [вся таблица](schema.md#t-calendar_holidays)

</details>

<details><summary><code>calendar_short_days</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_short_days "erc-calendar_short_days-value")
- [вся таблица](schema.md#t-calendar_short_days)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 13</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-request-guard-reason-reasonempty"></a><a id="evidence-appointment-request-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 20**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Владелец записывает только от своего имени](scenarios.md#sc-appt-request-as-other)
    - [Заблокированный владелец не записывается](scenarios.md#sc-appt-request-blocked)
    - [Умершего питомца не записать](scenarios.md#sc-appt-request-deceased)
    - [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet)
    - [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now)
    - [Чужого питомца не записать](scenarios.md#sc-appt-request-other-pet)
    - [На прошедшее время не записать](scenarios.md#sc-appt-request-past)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [В закрытый филиал не записать](scenarios.md#sc-appt-request-suspended)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
    - [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен](scenarios.md#sc-pet-deleted-after) · [шаг 5](scenarios.md#sc-pet-deleted-after.5)
  - **Отказ на этом условии · 1**
    - [Заявка — только с причиной обращения](scenarios.md#sc-appt-request-reason-empty)
- <a id="evidence-appointment-request-guard-notyourrecord"></a><a id="evidence-appointment-request-guard-1"></a>**input.ownerId == actor.id → NotYourRecord**
  - **Условие выполнено · 19**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Заблокированный владелец не записывается](scenarios.md#sc-appt-request-blocked)
    - [Умершего питомца не записать](scenarios.md#sc-appt-request-deceased)
    - [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet)
    - [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now)
    - [Чужого питомца не записать](scenarios.md#sc-appt-request-other-pet)
    - [На прошедшее время не записать](scenarios.md#sc-appt-request-past)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [В закрытый филиал не записать](scenarios.md#sc-appt-request-suspended)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
    - [Удалённого питомца нет в карточке и списках, его не записать на приём, а номер чипа свободен](scenarios.md#sc-pet-deleted-after) · [шаг 5](scenarios.md#sc-pet-deleted-after.5)
  - **Отказ на этом условии · 1**
    - [Владелец записывает только от своего имени](scenarios.md#sc-appt-request-as-other)
- <a id="evidence-appointment-request-guard-notyourpet"></a><a id="evidence-appointment-request-guard-2"></a>**pet.ownerId == input.ownerId → NotYourPet**
  - **Условие выполнено · 17**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Заблокированный владелец не записывается](scenarios.md#sc-appt-request-blocked)
    - [Умершего питомца не записать](scenarios.md#sc-appt-request-deceased)
    - [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet)
    - [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now)
    - [На прошедшее время не записать](scenarios.md#sc-appt-request-past)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [В закрытый филиал не записать](scenarios.md#sc-appt-request-suspended)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [Чужого питомца не записать](scenarios.md#sc-appt-request-other-pet)
- <a id="evidence-appointment-request-guard-ownerblocked"></a><a id="evidence-appointment-request-guard-3"></a>**owner.status == 'Active' → OwnerBlocked**
  - **Условие выполнено · 16**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Умершего питомца не записать](scenarios.md#sc-appt-request-deceased)
    - [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet)
    - [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now)
    - [На прошедшее время не записать](scenarios.md#sc-appt-request-past)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [В закрытый филиал не записать](scenarios.md#sc-appt-request-suspended)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [Заблокированный владелец не записывается](scenarios.md#sc-appt-request-blocked)
- <a id="evidence-appointment-request-guard-petdeceased"></a><a id="evidence-appointment-request-guard-4"></a>**pet.status == 'Alive' → PetDeceased**
  - **Условие выполнено · 15**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet)
    - [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now)
    - [На прошедшее время не записать](scenarios.md#sc-appt-request-past)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [В закрытый филиал не записать](scenarios.md#sc-appt-request-suspended)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [Умершего питомца не записать](scenarios.md#sc-appt-request-deceased)
- <a id="evidence-appointment-request-guard-clinicsuspended"></a><a id="evidence-appointment-request-guard-5"></a>**clinic.status == 'Open' → ClinicSuspended**
  - **Условие выполнено · 14**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet)
    - [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now)
    - [На прошедшее время не записать](scenarios.md#sc-appt-request-past)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [В закрытый филиал не записать](scenarios.md#sc-appt-request-suspended)
- <a id="evidence-appointment-request-guard-notclinicvet"></a><a id="evidence-appointment-request-guard-6"></a>**input.vetId in clinic.vetIds → NotClinicVet**
  - **Условие выполнено · 13**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now)
    - [На прошедшее время не записать](scenarios.md#sc-appt-request-past)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet)
- <a id="evidence-appointment-request-guard-startsinpast"></a><a id="evidence-appointment-request-guard-7"></a>**input.startsAt &gt; now → StartsInPast**
  - **Условие выполнено · 11**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 2**
    - [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now)
    - [На прошедшее время не записать](scenarios.md#sc-appt-request-past)
- <a id="evidence-appointment-request-guard-yearnotplanned"></a><a id="evidence-appointment-request-guard-8"></a>**yearPlanned → YearNotPlanned**
  - **Условие выполнено · 10**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year)
- <a id="evidence-appointment-request-guard-clinicclosedthatday"></a><a id="evidence-appointment-request-guard-9"></a>**\!clinicClosed → ClinicClosedThatDay**
  - **Условие выполнено · 9**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday)
- <a id="evidence-appointment-request-guard-beforeopening"></a><a id="evidence-appointment-request-guard-10"></a>**minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &gt;= clinic.opensAt → BeforeOpening**
  - **Условие выполнено · 8**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [Владелец — до открытия](scenarios.md#sc-cal-request-early)
- <a id="evidence-appointment-request-guard-afterclosing"></a><a id="evidence-appointment-request-guard-11"></a>**minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt; clinic.closesAt → AfterClosing**
  - **Условие выполнено · 7**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)
  - **Отказ на этом условии · 1**
    - [Владелец — в закрытие](scenarios.md#sc-cal-request-late)
- <a id="evidence-appointment-request-guard-shortdaytoolate"></a><a id="evidence-appointment-request-guard-12"></a>**inShortDay → ShortDayTooLate**
  - **Условие выполнено · 6**
    - [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request)
    - [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed)
    - [У врача на это время уже есть запись](scenarios.md#sc-appt-request-slot-taken)
    - [Владелец — за минуту до закрытия](scenarios.md#sc-cal-request-last-minute)
    - [Владелец — ровно в открытие](scenarios.md#sc-cal-request-opening)
    - [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short)
  - **Отказ на этом условии · 1**
    - [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late)

</details>

<details class="check-examples"><summary>Исходы условий · 20, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 20: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Владелец записывает только от своего имени](scenarios.md#sc-appt-request-as-other); … | 1: [Заявка — только с причиной обращения](scenarios.md#sc-appt-request-reason-empty) |
| input.ownerId == actor.id | 19: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Заблокированный владелец не записывается](scenarios.md#sc-appt-request-blocked); … | 1: [Владелец записывает только от своего имени](scenarios.md#sc-appt-request-as-other) |
| pet.ownerId == input.ownerId | 17: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Заблокированный владелец не записывается](scenarios.md#sc-appt-request-blocked); … | 1: [Чужого питомца не записать](scenarios.md#sc-appt-request-other-pet) |
| owner.status == 'Active' | 16: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Умершего питомца не записать](scenarios.md#sc-appt-request-deceased); … | 1: [Заблокированный владелец не записывается](scenarios.md#sc-appt-request-blocked) |
| pet.status == 'Alive' | 15: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet); … | 1: [Умершего питомца не записать](scenarios.md#sc-appt-request-deceased) |
| clinic.status == 'Open' | 14: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet); … | 1: [В закрытый филиал не записать](scenarios.md#sc-appt-request-suspended) |
| input.vetId in clinic.vetIds | 13: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now); … | 1: [Врач — из этого филиала](scenarios.md#sc-appt-request-not-clinic-vet) |
| input.startsAt &gt; now | 11: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … | 2: [На текущий момент не записать — время уже наступило](scenarios.md#sc-appt-request-now); [На прошедшее время не записать](scenarios.md#sc-appt-request-past) |
| yearPlanned | 10: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … | 1: [Владелец — на год, которого в календаре нет](scenarios.md#sc-cal-request-no-year) |
| \!clinicClosed | 9: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … | 1: [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday) |
| ↳ clinicClosed | 1: [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday) | 9: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … |
| ↳ ↳ date(input.startsAt) in clinic.calendar.holidays | 1: [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday) | 9: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … |
| ↳ ↳ \!(date(input.startsAt) in clinic.workHolidays | 1: [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday) | — |
| ↳ ↳ ↳ date(input.startsAt) in clinic.workHolidays | — | 1: [Владельцу на праздник не записаться](scenarios.md#sc-cal-request-holiday) |
| minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &gt;= clinic.opensAt | 8: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … | 1: [Владелец — до открытия](scenarios.md#sc-cal-request-early) |
| minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt; clinic.closesAt | 7: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … | 1: [Владелец — в закрытие](scenarios.md#sc-cal-request-late) |
| inShortDay | 6: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … | 1: [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late) |
| ↳ \!(date(input.startsAt) in clinic.calendar.shortDays | 5: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … | 2: [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short); [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late) |
| ↳ ↳ date(input.startsAt) in clinic.calendar.shortDays | 2: [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short); [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late) | 5: [Владелец оставляет заявку в приложении](scenarios.md#sc-appt-request); [Время отменённой записи снова свободно](scenarios.md#sc-appt-request-slot-freed); … |
| ↳ minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt;= clinic.closesAt - 120 | 1: [Владелец — в короткий день за час до закрытия](scenarios.md#sc-cal-request-short) | 1: [Владелец — поздно в короткий день](scenarios.md#sc-cal-request-short-late) |

</details>

<a id="book"></a>

#### Записать · `Book`

Регистратура записывает по телефону: запись сразу подтверждена.

- **Кто:** администратор регистратуры.
- **Откуда вызывается:** HTTP: [`POST /api/v1/appointments/book`](api.md#op-book).
- **Параметры:**
   - *clinicId* (ссылка: филиал)
   - *petId* (ссылка: питомец)
   - *ownerId* (ссылка: владелец)
   - *vetId* (ссылка: сотрудник)
   - *startsAt* (момент (дата и время))
   - *reason* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Создаёт:** «Запись на приём» в статусе «подтверждена»; id — новый.
- **До конца команды не меняются:** «Филиал» — кто меняет эту запись, ждёт.
- **Проверки:**
   1. **тот, кто выполняет** ∈ `clinicId.администраторы регистратуры` — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-appointment-book-guard-notclinicstaff)
   2. `petId.владелец` = *ownerId* — иначе [NotYourPet](#notyourpet) · [Сценарии](#evidence-appointment-book-guard-notyourpet)
   3. `ownerId.статус` = «активен» — иначе [OwnerBlocked](#ownerblocked) · [Сценарии](#evidence-appointment-book-guard-ownerblocked)
   4. `petId.статус` = «жив» — иначе [PetDeceased](#petdeceased) · [Сценарии](#evidence-appointment-book-guard-petdeceased)
   5. `clinicId.статус` = «работает» — иначе [ClinicSuspended](#clinicsuspended) · [Сценарии](#evidence-appointment-book-guard-clinicsuspended)
   6. *vetId* ∈ `clinicId.врачи` — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-appointment-book-guard-notclinicvet)
   7. *startsAt* > now — иначе [StartsInPast](#startsinpast) · [Сценарии](#evidence-appointment-book-guard-startsinpast)
   8. [год приёма есть в календаре сети](#rule-appointment-yearplanned) — иначе [YearNotPlanned](#yearnotplanned) · [Сценарии](#evidence-appointment-book-guard-yearnotplanned)
   9. не [филиал закрыт в день приёма](#rule-appointment-clinicclosed) — иначе [ClinicClosedThatDay](#clinicclosedthatday) · [Сценарии](#evidence-appointment-book-guard-clinicclosedthatday)
   10. полных минут от начало дня date(*startsAt*) до *startsAt* ≥ `clinicId.открывается, мин. от полуночи` — иначе [BeforeOpening](#beforeopening) · [Сценарии](#evidence-appointment-book-guard-beforeopening)
   11. полных минут от начало дня date(*startsAt*) до *startsAt* < `clinicId.закрывается, мин. от полуночи` — иначе [AfterClosing](#afterclosing) · [Сценарии](#evidence-appointment-book-guard-afterclosing)
   12. [в короткий день (филиал закрывается на час раньше) приём начинается не позже чем за час до закрытия](#rule-appointment-inshortday) — иначе [ShortDayTooLate](#shortdaytoolate) · [Сценарии](#evidence-appointment-book-guard-shortdaytoolate)
- **Меняет:** `филиал` ← *clinicId*; `питомец` ← *petId*; `владелец` ← *ownerId*; `врач` ← *vetId*; `начало` ← *startsAt*; `причина обращения` ← *reason*.
- **События:** [Запись подтверждена](#appointmentconfirmed).
- **Где это видно:**
   - переходы: [создание → подтверждена](#appointment-states "fsm-Appointment-create-1")
   - колонки: [`appointment.clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id"), [`appointment.pet_id`](schema.md#t-appointment "erc-appointment-pet_id"), [`appointment.owner_id`](schema.md#t-appointment "erc-appointment-owner_id"), [`appointment.vet_id`](schema.md#t-appointment "erc-appointment-vet_id"), [`appointment.starts_at`](schema.md#t-appointment "erc-appointment-starts_at"), [`appointment.reason`](schema.md#t-appointment "erc-appointment-reason"), [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеры:** [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book) · [Обычный день](scenarios.md#sc-cal-book-weekday) · [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend) · [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved) · [Ровно в открытие](scenarios.md#sc-cal-book-opening) · [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute) · [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short) · [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
- **Отказы:** [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now) (StartsInPast) · [Регистратура записывает только в свой филиал](scenarios.md#sc-appt-book-other-clinic) (NotClinicStaff) · [Запись — только с причиной обращения](scenarios.md#sc-appt-book-reason-empty) (ReasonEmpty) · [Записать нельзя — владелец заблокирован](scenarios.md#sc-appt-book-owner-blocked) (OwnerBlocked) · [Записать нельзя — питомец умер](scenarios.md#sc-appt-book-pet-deceased) (PetDeceased) · [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended) (ClinicSuspended) · [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic) (NotClinicVet) · [Записать нельзя — питомец другого владельца](scenarios.md#sc-appt-book-other-pet) (NotYourPet) · [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday) (ClinicClosedThatDay) · [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local) (ClinicClosedThatDay) · [Филиал ещё закрыт](scenarios.md#sc-cal-book-early) (BeforeOpening) · [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late) (AfterClosing) · [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late) (ShortDayTooLate) · [Года нет в календаре](scenarios.md#sc-cal-book-no-year) (YearNotPlanned) · [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour) (ClinicClosedThatDay)

<details class="check-examples op-tables" id="op-tables-appointment-book"><summary>Транзакция и таблицы · 7</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал (`clinic`, разделяемо)
- **Не повторяется:** `number` у «Запись на приём» — иначе `AppointmentNumberTaken`
- **Не повторяется:** `vetId` + `startsAt` у «Запись на приём» — иначе `SlotTaken`

<details><summary><code>clinic</code> — запирает разделяемо</summary>

- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>appointment</code> — пишет</summary>

- пишет: [`id`](schema.md#t-appointment "erc-appointment-id"), [`number`](schema.md#t-appointment "erc-appointment-number"), [`status`](schema.md#t-appointment "erc-appointment-status"), [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id"), [`pet_id`](schema.md#t-appointment "erc-appointment-pet_id"), [`owner_id`](schema.md#t-appointment "erc-appointment-owner_id"), [`vet_id`](schema.md#t-appointment "erc-appointment-vet_id"), [`starts_at`](schema.md#t-appointment "erc-appointment-starts_at"), [`reason`](schema.md#t-appointment "erc-appointment-reason")
- ссылается: [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id") → `clinic`, [`pet_id`](schema.md#t-appointment "erc-appointment-pet_id") → `pet`, [`owner_id`](schema.md#t-appointment "erc-appointment-owner_id") → `owner`
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>pet</code> — читает без блокировки</summary>

- читает без блокировки: [`owner_id`](schema.md#t-pet "erc-pet-owner_id"), [`status`](schema.md#t-pet "erc-pet-status")
- ссылается: [`owner_id`](schema.md#t-pet "erc-pet-owner_id") → `owner`
- [вся таблица](schema.md#t-pet)

</details>

<details><summary><code>owner</code> — читает без блокировки</summary>

- читает без блокировки: [`status`](schema.md#t-owner "erc-owner-status")
- [вся таблица](schema.md#t-owner)

</details>

<details><summary><code>calendar_years</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_years "erc-calendar_years-value")
- [вся таблица](schema.md#t-calendar_years)

</details>

<details><summary><code>calendar_holidays</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value")
- [вся таблица](schema.md#t-calendar_holidays)

</details>

<details><summary><code>calendar_short_days</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_short_days "erc-calendar_short_days-value")
- [вся таблица](schema.md#t-calendar_short_days)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 13</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-book-guard-reason-reasonempty"></a><a id="evidence-appointment-book-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 22**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended)
    - [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now)
    - [Регистратура записывает только в свой филиал](scenarios.md#sc-appt-book-other-clinic)
    - [Записать нельзя — питомец другого владельца](scenarios.md#sc-appt-book-other-pet)
    - [Записать нельзя — владелец заблокирован](scenarios.md#sc-appt-book-owner-blocked)
    - [Записать нельзя — питомец умер](scenarios.md#sc-appt-book-pet-deceased)
    - [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Запись — только с причиной обращения](scenarios.md#sc-appt-book-reason-empty)
- <a id="evidence-appointment-book-guard-notclinicstaff"></a><a id="evidence-appointment-book-guard-1"></a>**actor.id in clinic.receptionistIds → NotClinicStaff**
  - **Условие выполнено · 21**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended)
    - [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now)
    - [Записать нельзя — питомец другого владельца](scenarios.md#sc-appt-book-other-pet)
    - [Записать нельзя — владелец заблокирован](scenarios.md#sc-appt-book-owner-blocked)
    - [Записать нельзя — питомец умер](scenarios.md#sc-appt-book-pet-deceased)
    - [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Регистратура записывает только в свой филиал](scenarios.md#sc-appt-book-other-clinic)
- <a id="evidence-appointment-book-guard-notyourpet"></a><a id="evidence-appointment-book-guard-2"></a>**pet.ownerId == input.ownerId → NotYourPet**
  - **Условие выполнено · 20**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended)
    - [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now)
    - [Записать нельзя — владелец заблокирован](scenarios.md#sc-appt-book-owner-blocked)
    - [Записать нельзя — питомец умер](scenarios.md#sc-appt-book-pet-deceased)
    - [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Записать нельзя — питомец другого владельца](scenarios.md#sc-appt-book-other-pet)
- <a id="evidence-appointment-book-guard-ownerblocked"></a><a id="evidence-appointment-book-guard-3"></a>**owner.status == 'Active' → OwnerBlocked**
  - **Условие выполнено · 19**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended)
    - [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now)
    - [Записать нельзя — питомец умер](scenarios.md#sc-appt-book-pet-deceased)
    - [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Записать нельзя — владелец заблокирован](scenarios.md#sc-appt-book-owner-blocked)
- <a id="evidence-appointment-book-guard-petdeceased"></a><a id="evidence-appointment-book-guard-4"></a>**pet.status == 'Alive' → PetDeceased**
  - **Условие выполнено · 18**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended)
    - [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now)
    - [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Записать нельзя — питомец умер](scenarios.md#sc-appt-book-pet-deceased)
- <a id="evidence-appointment-book-guard-clinicsuspended"></a><a id="evidence-appointment-book-guard-5"></a>**clinic.status == 'Open' → ClinicSuspended**
  - **Условие выполнено · 17**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now)
    - [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended)
- <a id="evidence-appointment-book-guard-notclinicvet"></a><a id="evidence-appointment-book-guard-6"></a>**input.vetId in clinic.vetIds → NotClinicVet**
  - **Условие выполнено · 16**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic)
- <a id="evidence-appointment-book-guard-startsinpast"></a><a id="evidence-appointment-book-guard-7"></a>**input.startsAt &gt; now → StartsInPast**
  - **Условие выполнено · 15**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now)
- <a id="evidence-appointment-book-guard-yearnotplanned"></a><a id="evidence-appointment-book-guard-8"></a>**yearPlanned → YearNotPlanned**
  - **Условие выполнено · 14**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Года нет в календаре](scenarios.md#sc-cal-book-no-year)
- <a id="evidence-appointment-book-guard-clinicclosedthatday"></a><a id="evidence-appointment-book-guard-9"></a>**\!clinicClosed → ClinicClosedThatDay**
  - **Условие выполнено · 11**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 3**
    - [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday)
    - [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local)
    - [Соседний филиал в тот же праздник закрыт](scenarios.md#sc-cal-book-neighbour)
- <a id="evidence-appointment-book-guard-beforeopening"></a><a id="evidence-appointment-book-guard-10"></a>**minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &gt;= clinic.opensAt → BeforeOpening**
  - **Условие выполнено · 10**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Филиал ещё закрыт](scenarios.md#sc-cal-book-early)
- <a id="evidence-appointment-book-guard-afterclosing"></a><a id="evidence-appointment-book-guard-11"></a>**minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt; clinic.closesAt → AfterClosing**
  - **Условие выполнено · 9**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late)
- <a id="evidence-appointment-book-guard-shortdaytoolate"></a><a id="evidence-appointment-book-guard-12"></a>**inShortDay → ShortDayTooLate**
  - **Условие выполнено · 8**
    - [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book)
    - [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute)
    - [Рабочий день по переносу — как обычный](scenarios.md#sc-cal-book-moved)
    - [Ровно в открытие](scenarios.md#sc-cal-book-opening)
    - [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short)
    - [Обычный день](scenarios.md#sc-cal-book-weekday)
    - [По обычным выходным клиника работает](scenarios.md#sc-cal-book-weekend)
    - [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday)
  - **Отказ на этом условии · 1**
    - [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late)

</details>

<details class="check-examples"><summary>Исходы условий · 20</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 22: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended); … | 1: [Запись — только с причиной обращения](scenarios.md#sc-appt-book-reason-empty) |
| actor.id in clinic.receptionistIds | 21: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended); … | 1: [Регистратура записывает только в свой филиал](scenarios.md#sc-appt-book-other-clinic) |
| pet.ownerId == input.ownerId | 20: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended); … | 1: [Записать нельзя — питомец другого владельца](scenarios.md#sc-appt-book-other-pet) |
| owner.status == 'Active' | 19: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended); … | 1: [Записать нельзя — владелец заблокирован](scenarios.md#sc-appt-book-owner-blocked) |
| pet.status == 'Alive' | 18: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended); … | 1: [Записать нельзя — питомец умер](scenarios.md#sc-appt-book-pet-deceased) |
| clinic.status == 'Open' | 17: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now); … | 1: [Записать нельзя — филиал временно закрыт](scenarios.md#sc-appt-book-clinic-suspended) |
| input.vetId in clinic.vetIds | 16: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now); … | 1: [Записать нельзя — врач не работает в этом филиале](scenarios.md#sc-appt-book-vet-other-clinic) |
| input.startsAt &gt; now | 15: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Филиал ещё закрыт](scenarios.md#sc-cal-book-early); … | 1: [Запись на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-book-now) |
| yearPlanned | 14: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Филиал ещё закрыт](scenarios.md#sc-cal-book-early); … | 1: [Года нет в календаре](scenarios.md#sc-cal-book-no-year) |
| \!clinicClosed | 11: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Филиал ещё закрыт](scenarios.md#sc-cal-book-early); … | 3: [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday); [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local); … |
| ↳ clinicClosed | 3: [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday); [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local); … | 11: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Филиал ещё закрыт](scenarios.md#sc-cal-book-early); … |
| ↳ ↳ date(input.startsAt) in clinic.calendar.holidays | 4: [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday); [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local); … | 10: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Филиал ещё закрыт](scenarios.md#sc-cal-book-early); … |
| ↳ ↳ \!(date(input.startsAt) in clinic.workHolidays | 3: [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday); [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local); … | 1: [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday) |
| ↳ ↳ ↳ date(input.startsAt) in clinic.workHolidays | 1: [Филиал работает в праздник — записать можно](scenarios.md#sc-cal-book-working-holiday) | 3: [В праздник филиал закрыт](scenarios.md#sc-cal-book-holiday); [Праздник — по времени филиала: по UTC это ещё предыдущий день](scenarios.md#sc-cal-book-holiday-local); … |
| minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &gt;= clinic.opensAt | 10: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute); … | 1: [Филиал ещё закрыт](scenarios.md#sc-cal-book-early) |
| minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt; clinic.closesAt | 9: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute); … | 1: [Ровно в закрытие уже поздно](scenarios.md#sc-cal-book-late) |
| inShortDay | 8: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute); … | 1: [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late) |
| ↳ \!(date(input.startsAt) in clinic.calendar.shortDays | 7: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute); … | 2: [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short); [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late) |
| ↳ ↳ date(input.startsAt) in clinic.calendar.shortDays | 2: [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short); [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late) | 7: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [За минуту до закрытия](scenarios.md#sc-cal-book-last-minute); … |
| ↳ minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt;= clinic.closesAt - 120 | 1: [Короткий день — за час до закрытия](scenarios.md#sc-cal-book-short) | 1: [Короткий день — позже чем за час до закрытия](scenarios.md#sc-cal-book-short-late) |

</details>

<a id="walkin"></a>

#### Принять без записи · `WalkIn`

Пришли без записи: регистратура оформляет запись на сейчас — питомец уже пришёл.

- **Кто:** администратор регистратуры.
- **Откуда вызывается:** HTTP: [`POST /api/v1/appointments/walk-in`](api.md#op-walkin).
- **Параметры:**
   - *clinicId* (ссылка: филиал)
   - *petId* (ссылка: питомец)
   - *ownerId* (ссылка: владелец)
   - *vetId* (ссылка: сотрудник)
   - *reason* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Создаёт:** «Запись на приём» в статусе «пришёл»; id — новый.
- **До конца команды не меняются:** «Филиал» — кто меняет эту запись, ждёт.
- **Проверки:**
   1. **тот, кто выполняет** ∈ `clinicId.администраторы регистратуры` — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-appointment-walkin-guard-notclinicstaff)
   2. `petId.владелец` = *ownerId* — иначе [NotYourPet](#notyourpet) · [Сценарии](#evidence-appointment-walkin-guard-notyourpet)
   3. `ownerId.статус` = «активен» — иначе [OwnerBlocked](#ownerblocked) · [Сценарии](#evidence-appointment-walkin-guard-ownerblocked)
   4. `petId.статус` = «жив» — иначе [PetDeceased](#petdeceased) · [Сценарии](#evidence-appointment-walkin-guard-petdeceased)
   5. `clinicId.статус` = «работает» — иначе [ClinicSuspended](#clinicsuspended) · [Сценарии](#evidence-appointment-walkin-guard-clinicsuspended)
   6. *vetId* ∈ `clinicId.врачи` — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-appointment-walkin-guard-notclinicvet)
- **Меняет:** `филиал` ← *clinicId*; `питомец` ← *petId*; `владелец` ← *ownerId*; `врач` ← *vetId*; `начало` ← now; `пришёл в` ← now; `причина обращения` ← *reason*.
- **События:** [Питомец пришёл](#appointmentcheckedin).
- **Где это видно:**
   - переходы: [создание → пришёл](#appointment-states "fsm-Appointment-create-2")
   - колонки: [`appointment.clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id"), [`appointment.pet_id`](schema.md#t-appointment "erc-appointment-pet_id"), [`appointment.owner_id`](schema.md#t-appointment "erc-appointment-owner_id"), [`appointment.vet_id`](schema.md#t-appointment "erc-appointment-vet_id"), [`appointment.starts_at`](schema.md#t-appointment "erc-appointment-starts_at"), [`appointment.checked_in_at`](schema.md#t-appointment "erc-appointment-checked_in_at"), [`appointment.reason`](schema.md#t-appointment "erc-appointment-reason"), [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеры:** [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in)
- **Отказы:** [Без записи — тоже с причиной обращения](scenarios.md#sc-appt-walk-in-reason-empty) (ReasonEmpty) · [Без записи оформляет регистратура своего филиала](scenarios.md#sc-appt-walk-in-other-clinic) (NotClinicStaff) · [Без записи не принять — владелец заблокирован](scenarios.md#sc-appt-walk-in-owner-blocked) (OwnerBlocked) · [Без записи не принять — питомец умер](scenarios.md#sc-appt-walk-in-pet-deceased) (PetDeceased) · [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended) (ClinicSuspended) · [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic) (NotClinicVet) · [Без записи не принять — питомец другого владельца](scenarios.md#sc-appt-walk-in-other-pet) (NotYourPet)

<details class="check-examples op-tables" id="op-tables-appointment-walkin"><summary>Транзакция и таблицы · 4</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал (`clinic`, разделяемо)
- **Не повторяется:** `number` у «Запись на приём» — иначе `AppointmentNumberTaken`
- **Не повторяется:** `vetId` + `startsAt` у «Запись на приём» — иначе `SlotTaken`

<details><summary><code>clinic</code> — запирает разделяемо</summary>

- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>appointment</code> — пишет</summary>

- пишет: [`id`](schema.md#t-appointment "erc-appointment-id"), [`number`](schema.md#t-appointment "erc-appointment-number"), [`status`](schema.md#t-appointment "erc-appointment-status"), [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id"), [`pet_id`](schema.md#t-appointment "erc-appointment-pet_id"), [`owner_id`](schema.md#t-appointment "erc-appointment-owner_id"), [`vet_id`](schema.md#t-appointment "erc-appointment-vet_id"), [`starts_at`](schema.md#t-appointment "erc-appointment-starts_at"), [`checked_in_at`](schema.md#t-appointment "erc-appointment-checked_in_at"), [`reason`](schema.md#t-appointment "erc-appointment-reason")
- ссылается: [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id") → `clinic`, [`pet_id`](schema.md#t-appointment "erc-appointment-pet_id") → `pet`, [`owner_id`](schema.md#t-appointment "erc-appointment-owner_id") → `owner`
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>pet</code> — читает без блокировки</summary>

- читает без блокировки: [`owner_id`](schema.md#t-pet "erc-pet-owner_id"), [`status`](schema.md#t-pet "erc-pet-status")
- ссылается: [`owner_id`](schema.md#t-pet "erc-pet-owner_id") → `owner`
- [вся таблица](schema.md#t-pet)

</details>

<details><summary><code>owner</code> — читает без блокировки</summary>

- читает без блокировки: [`status`](schema.md#t-owner "erc-owner-status")
- [вся таблица](schema.md#t-owner)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 7</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-walkin-guard-reason-reasonempty"></a><a id="evidence-appointment-walkin-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 7**
    - [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in)
    - [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended)
    - [Без записи оформляет регистратура своего филиала](scenarios.md#sc-appt-walk-in-other-clinic)
    - [Без записи не принять — питомец другого владельца](scenarios.md#sc-appt-walk-in-other-pet)
    - [Без записи не принять — владелец заблокирован](scenarios.md#sc-appt-walk-in-owner-blocked)
    - [Без записи не принять — питомец умер](scenarios.md#sc-appt-walk-in-pet-deceased)
    - [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic)
  - **Отказ на этом условии · 1**
    - [Без записи — тоже с причиной обращения](scenarios.md#sc-appt-walk-in-reason-empty)
- <a id="evidence-appointment-walkin-guard-notclinicstaff"></a><a id="evidence-appointment-walkin-guard-1"></a>**actor.id in clinic.receptionistIds → NotClinicStaff**
  - **Условие выполнено · 6**
    - [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in)
    - [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended)
    - [Без записи не принять — питомец другого владельца](scenarios.md#sc-appt-walk-in-other-pet)
    - [Без записи не принять — владелец заблокирован](scenarios.md#sc-appt-walk-in-owner-blocked)
    - [Без записи не принять — питомец умер](scenarios.md#sc-appt-walk-in-pet-deceased)
    - [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic)
  - **Отказ на этом условии · 1**
    - [Без записи оформляет регистратура своего филиала](scenarios.md#sc-appt-walk-in-other-clinic)
- <a id="evidence-appointment-walkin-guard-notyourpet"></a><a id="evidence-appointment-walkin-guard-2"></a>**pet.ownerId == input.ownerId → NotYourPet**
  - **Условие выполнено · 5**
    - [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in)
    - [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended)
    - [Без записи не принять — владелец заблокирован](scenarios.md#sc-appt-walk-in-owner-blocked)
    - [Без записи не принять — питомец умер](scenarios.md#sc-appt-walk-in-pet-deceased)
    - [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic)
  - **Отказ на этом условии · 1**
    - [Без записи не принять — питомец другого владельца](scenarios.md#sc-appt-walk-in-other-pet)
- <a id="evidence-appointment-walkin-guard-ownerblocked"></a><a id="evidence-appointment-walkin-guard-3"></a>**owner.status == 'Active' → OwnerBlocked**
  - **Условие выполнено · 4**
    - [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in)
    - [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended)
    - [Без записи не принять — питомец умер](scenarios.md#sc-appt-walk-in-pet-deceased)
    - [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic)
  - **Отказ на этом условии · 1**
    - [Без записи не принять — владелец заблокирован](scenarios.md#sc-appt-walk-in-owner-blocked)
- <a id="evidence-appointment-walkin-guard-petdeceased"></a><a id="evidence-appointment-walkin-guard-4"></a>**pet.status == 'Alive' → PetDeceased**
  - **Условие выполнено · 3**
    - [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in)
    - [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended)
    - [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic)
  - **Отказ на этом условии · 1**
    - [Без записи не принять — питомец умер](scenarios.md#sc-appt-walk-in-pet-deceased)
- <a id="evidence-appointment-walkin-guard-clinicsuspended"></a><a id="evidence-appointment-walkin-guard-5"></a>**clinic.status == 'Open' → ClinicSuspended**
  - **Условие выполнено · 2**
    - [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in)
    - [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic)
  - **Отказ на этом условии · 1**
    - [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended)
- <a id="evidence-appointment-walkin-guard-notclinicvet"></a><a id="evidence-appointment-walkin-guard-6"></a>**input.vetId in clinic.vetIds → NotClinicVet**
  - **Условие выполнено · 1**
    - [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in)
  - **Отказ на этом условии · 1**
    - [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 7</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 7: [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in); [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended); … | 1: [Без записи — тоже с причиной обращения](scenarios.md#sc-appt-walk-in-reason-empty) |
| actor.id in clinic.receptionistIds | 6: [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in); [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended); … | 1: [Без записи оформляет регистратура своего филиала](scenarios.md#sc-appt-walk-in-other-clinic) |
| pet.ownerId == input.ownerId | 5: [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in); [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended); … | 1: [Без записи не принять — питомец другого владельца](scenarios.md#sc-appt-walk-in-other-pet) |
| owner.status == 'Active' | 4: [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in); [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended); … | 1: [Без записи не принять — владелец заблокирован](scenarios.md#sc-appt-walk-in-owner-blocked) |
| pet.status == 'Alive' | 3: [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in); [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended); … | 1: [Без записи не принять — питомец умер](scenarios.md#sc-appt-walk-in-pet-deceased) |
| clinic.status == 'Open' | 2: [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in); [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic) | 1: [Без записи не принять — филиал временно закрыт](scenarios.md#sc-appt-walk-in-clinic-suspended) |
| input.vetId in clinic.vetIds | 1: [Пришли без записи — сразу «пришёл»](scenarios.md#sc-appt-walk-in) | 1: [Без записи не принять — врач не работает в этом филиале](scenarios.md#sc-appt-walk-in-vet-other-clinic) |

</details>

<a id="confirm"></a>

#### Подтвердить · `Confirm`

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/appointments/{id}/confirm`](api.md#op-confirm).
- **Когда:** «заявка» → «подтверждена».
- **Отказ по статусу:** «подтверждена» — [AlreadyConfirmed](#alreadyconfirmed); «пришёл» — [AlreadyCheckedIn](#alreadycheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Проверки:**
   1. [регистратура или управляющий филиала](#rule-appointment-clinicdesk) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-appointment-confirm-guard-notclinicstaff)
- **События:** [Запись подтверждена](#appointmentconfirmed).
- **Где это видно:**
   - переходы: [заявка → подтверждена](#appointment-states "fsm-Appointment-edge-0")
   - колонки: [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеры:** [Регистратура подтверждает заявку — владельцу уведомление](scenarios.md#sc-appt-confirm) · [Управляющий филиала подтверждает заявку](scenarios.md#sc-appt-confirm-manager)
- **Отказы:** [Подтверждённую не подтверждают снова](scenarios.md#sc-appt-confirm-twice) (AlreadyConfirmed) · [Подтверждает регистратура своего филиала](scenarios.md#sc-appt-confirm-other-clinic) (NotClinicStaff) · [Пришедшего не подтверждают](scenarios.md#sc-appt-confirm-checked-in) (AlreadyCheckedIn) · [Врач филиала заявку не подтверждает — только регистратура или управляющий](scenarios.md#sc-appt-confirm-vet) (NotClinicStaff)

<details class="check-examples op-tables" id="op-tables-appointment-confirm"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status")
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-confirm-guard-notclinicstaff"></a><a id="evidence-appointment-confirm-guard-0"></a>**clinicDesk → NotClinicStaff**
  - **Условие выполнено · 2**
    - [Регистратура подтверждает заявку — владельцу уведомление](scenarios.md#sc-appt-confirm)
    - [Управляющий филиала подтверждает заявку](scenarios.md#sc-appt-confirm-manager)
  - **Отказ на этом условии · 2**
    - [Подтверждает регистратура своего филиала](scenarios.md#sc-appt-confirm-other-clinic)
    - [Врач филиала заявку не подтверждает — только регистратура или управляющий](scenarios.md#sc-appt-confirm-vet)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicDesk | 2: [Регистратура подтверждает заявку — владельцу уведомление](scenarios.md#sc-appt-confirm); [Управляющий филиала подтверждает заявку](scenarios.md#sc-appt-confirm-manager) | 2: [Подтверждает регистратура своего филиала](scenarios.md#sc-appt-confirm-other-clinic); [Врач филиала заявку не подтверждает — только регистратура или управляющий](scenarios.md#sc-appt-confirm-vet) |
| ↳ actor.id in clinic.receptionistIds | 1: [Регистратура подтверждает заявку — владельцу уведомление](scenarios.md#sc-appt-confirm) | 3: [Управляющий филиала подтверждает заявку](scenarios.md#sc-appt-confirm-manager); [Подтверждает регистратура своего филиала](scenarios.md#sc-appt-confirm-other-clinic); … |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала подтверждает заявку](scenarios.md#sc-appt-confirm-manager) | 2: [Подтверждает регистратура своего филиала](scenarios.md#sc-appt-confirm-other-clinic); [Врач филиала заявку не подтверждает — только регистратура или управляющий](scenarios.md#sc-appt-confirm-vet) |

</details>

<a id="cancel"></a>

#### Отменить · `Cancel`

Отменить: владелец — свою и не позже чем за 2 часа до начала; регистратура или управляющий филиала — в любое время до прихода.

- **Кто:** владелец питомца, администратор регистратуры, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/appointments/{id}/cancel`](api.md#op-cancel).
- **Параметры:**
   - *reason* (строка; без пробелов по краям): не пусто — иначе [ReasonEmpty](#reasonempty)
- **Когда:** «заявка», «подтверждена» → «отменена».
- **Отказ по статусу:** «пришёл» — [AlreadyCheckedIn](#alreadycheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Проверки:**
   1. **роль того, кто выполняет** ≠ «владелец питомца» **или** `владелец` = **тот, кто выполняет** — иначе [NotYourAppointment](#notyourappointment) · [Сценарии](#evidence-appointment-cancel-guard-notyourappointment)
   2. **роль того, кто выполняет** ≠ «владелец питомца» **или** полных минут от now до `начало` ≥ 120 — иначе [CancelTooLate](#canceltoolate) · [Сценарии](#evidence-appointment-cancel-guard-canceltoolate)
   3. **роль того, кто выполняет** = «владелец питомца» **или** [регистратура или управляющий филиала](#rule-appointment-clinicdesk) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-appointment-cancel-guard-notclinicstaff)
- **Меняет:** `причина отмены` ← *reason*.
- **События:** [Запись отменена](#appointmentcancelled).
- **Где это видно:**
   - переходы: [заявка → отменена](#appointment-states "fsm-Appointment-edge-1"), [подтверждена → отменена](#appointment-states "fsm-Appointment-edge-4")
   - колонки: [`appointment.cancel_reason`](schema.md#t-appointment "erc-appointment-cancel_reason"), [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеры:** [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner) · [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h) · [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late) · [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager)
- **Отказы:** [Позже чем за 2 часа владелец не отменяет](scenarios.md#sc-appt-cancel-owner-late) (CancelTooLate) · [Чужую запись владелец не отменяет](scenarios.md#sc-appt-cancel-owner-other) (NotYourAppointment) · [После прихода запись не отменить](scenarios.md#sc-appt-cancel-checked-in) (AlreadyCheckedIn) · [Закрытая запись не меняется](scenarios.md#sc-appt-cancel-closed) (AppointmentClosed) · [Запись отменяют только с причиной](scenarios.md#sc-appt-cancel-reason-empty) (ReasonEmpty) · [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet) (NotClinicStaff)

<details class="check-examples op-tables" id="op-tables-appointment-cancel"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status"), [`cancel_reason`](schema.md#t-appointment "erc-appointment-cancel_reason")
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 4</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-cancel-guard-reason-reasonempty"></a><a id="evidence-appointment-cancel-guard-0"></a>**reason · nonEmpty → ReasonEmpty**
  - **Условие выполнено · 7**
    - [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h)
    - [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager)
    - [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner)
    - [Позже чем за 2 часа владелец не отменяет](scenarios.md#sc-appt-cancel-owner-late)
    - [Чужую запись владелец не отменяет](scenarios.md#sc-appt-cancel-owner-other)
    - [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late)
    - [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet)
  - **Отказ на этом условии · 1**
    - [Запись отменяют только с причиной](scenarios.md#sc-appt-cancel-reason-empty)
- <a id="evidence-appointment-cancel-guard-notyourappointment"></a><a id="evidence-appointment-cancel-guard-1"></a>**actor.role \!= 'Owner' \|\| self.ownerId == actor.id → NotYourAppointment**
  - **Условие выполнено · 6**
    - [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h)
    - [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager)
    - [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner)
    - [Позже чем за 2 часа владелец не отменяет](scenarios.md#sc-appt-cancel-owner-late)
    - [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late)
    - [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet)
  - **Отказ на этом условии · 1**
    - [Чужую запись владелец не отменяет](scenarios.md#sc-appt-cancel-owner-other)
- <a id="evidence-appointment-cancel-guard-canceltoolate"></a><a id="evidence-appointment-cancel-guard-2"></a>**actor.role \!= 'Owner' \|\| minutesBetween(now, self.startsAt) &gt;= 120 → CancelTooLate**
  - **Условие выполнено · 5**
    - [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h)
    - [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager)
    - [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner)
    - [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late)
    - [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet)
  - **Отказ на этом условии · 1**
    - [Позже чем за 2 часа владелец не отменяет](scenarios.md#sc-appt-cancel-owner-late)
- <a id="evidence-appointment-cancel-guard-notclinicstaff"></a><a id="evidence-appointment-cancel-guard-3"></a>**actor.role == 'Owner' \|\| clinicDesk → NotClinicStaff**
  - **Условие выполнено · 4**
    - [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h)
    - [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager)
    - [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner)
    - [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late)
  - **Отказ на этом условии · 1**
    - [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet)

</details>

<details class="check-examples"><summary>Исходы условий · 12</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.reason) &gt; 0 | 7: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); … | 1: [Запись отменяют только с причиной](scenarios.md#sc-appt-cancel-reason-empty) |
| actor.role \!= 'Owner' \|\| self.ownerId == actor.id | 6: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); … | 1: [Чужую запись владелец не отменяет](scenarios.md#sc-appt-cancel-owner-other) |
| ↳ actor.role \!= 'Owner' | 3: [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late); … | 4: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner); … |
| ↳ self.ownerId == actor.id | 3: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner); … | 1: [Чужую запись владелец не отменяет](scenarios.md#sc-appt-cancel-owner-other) |
| actor.role \!= 'Owner' \|\| minutesBetween(now, self.startsAt) &gt;= 120 | 5: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); … | 1: [Позже чем за 2 часа владелец не отменяет](scenarios.md#sc-appt-cancel-owner-late) |
| ↳ actor.role \!= 'Owner' | 3: [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late); … | 3: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner); … |
| ↳ minutesBetween(now, self.startsAt) &gt;= 120 | 2: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner) | 1: [Позже чем за 2 часа владелец не отменяет](scenarios.md#sc-appt-cancel-owner-late) |
| actor.role == 'Owner' \|\| clinicDesk | 4: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); … | 1: [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet) |
| ↳ actor.role == 'Owner' | 2: [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); [Владелец отменяет за сутки — уведомление о записи снимается](scenarios.md#sc-appt-cancel-owner) | 3: [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late); … |
| ↳ clinicDesk | 2: [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late) | 1: [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet) |
| ↳ ↳ actor.id in clinic.receptionistIds | 1: [Регистратура отменяет и в последний момент](scenarios.md#sc-appt-cancel-reception-late) | 2: [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager); [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet) |
| ↳ ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала отменяет запись и в последний момент](scenarios.md#sc-appt-cancel-manager) | 1: [Врач филиала запись не отменяет — только регистратура или управляющий](scenarios.md#sc-appt-cancel-vet) |

</details>

<a id="checkin"></a>

#### Отметить приход · `CheckIn`

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/appointments/{id}/check-in`](api.md#op-checkin).
- **Когда:** «подтверждена» → «пришёл».
- **Отказ по статусу:** «заявка» — [NotConfirmed](#notconfirmed); «пришёл» — [AlreadyCheckedIn](#alreadycheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Проверки:**
   1. [регистратура или управляющий филиала](#rule-appointment-clinicdesk) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-appointment-checkin-guard-notclinicstaff)
- **Меняет:** `пришёл в` ← now.
- **События:** [Питомец пришёл](#appointmentcheckedin).
- **Где это видно:**
   - переходы: [подтверждена → пришёл](#appointment-states "fsm-Appointment-edge-5")
   - колонки: [`appointment.checked_in_at`](schema.md#t-appointment "erc-appointment-checked_in_at"), [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеры:** [Регистратура отмечает приход — напоминание снимается](scenarios.md#sc-appt-check-in) · [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager) · [В закрытый день пациента по старой записи принимают как обычно](scenarios.md#sc-cal-check-in-closed-day)
- **Отказы:** [Неподтверждённая заявка — сначала подтвердить](scenarios.md#sc-appt-check-in-unconfirmed) (NotConfirmed) · [Приход отмечают один раз](scenarios.md#sc-appt-check-in-twice) (AlreadyCheckedIn) · [Врач филиала приход не отмечает — только регистратура или управляющий](scenarios.md#sc-appt-check-in-vet) (NotClinicStaff)

<details class="check-examples op-tables" id="op-tables-appointment-checkin"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status"), [`checked_in_at`](schema.md#t-appointment "erc-appointment-checked_in_at")
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-checkin-guard-notclinicstaff"></a><a id="evidence-appointment-checkin-guard-0"></a>**clinicDesk → NotClinicStaff**
  - **Условие выполнено · 3**
    - [Регистратура отмечает приход — напоминание снимается](scenarios.md#sc-appt-check-in)
    - [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager)
    - [В закрытый день пациента по старой записи принимают как обычно](scenarios.md#sc-cal-check-in-closed-day)
  - **Отказ на этом условии · 1**
    - [Врач филиала приход не отмечает — только регистратура или управляющий](scenarios.md#sc-appt-check-in-vet)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicDesk | 3: [Регистратура отмечает приход — напоминание снимается](scenarios.md#sc-appt-check-in); [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager); … | 1: [Врач филиала приход не отмечает — только регистратура или управляющий](scenarios.md#sc-appt-check-in-vet) |
| ↳ actor.id in clinic.receptionistIds | 2: [Регистратура отмечает приход — напоминание снимается](scenarios.md#sc-appt-check-in); [В закрытый день пациента по старой записи принимают как обычно](scenarios.md#sc-cal-check-in-closed-day) | 2: [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager); [Врач филиала приход не отмечает — только регистратура или управляющий](scenarios.md#sc-appt-check-in-vet) |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала отмечает приход](scenarios.md#sc-appt-check-in-manager) | 1: [Врач филиала приход не отмечает — только регистратура или управляющий](scenarios.md#sc-appt-check-in-vet) |

</details>

<a id="reschedule"></a>

#### Перенести · `Reschedule`

Перенести на другое время или к другому врачу того же филиала.

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/appointments/{id}/reschedule`](api.md#op-reschedule).
- **Параметры:** *startsAt* (момент (дата и время)), *vetId* (строка).
- **Когда:** «заявка», «подтверждена» — статус не меняется.
- **До конца команды не меняются:** «филиал» — кто меняет эту запись, ждёт.
- **Отказ по статусу:** «пришёл» — [AlreadyCheckedIn](#alreadycheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Проверки:**
   1. [регистратура или управляющий филиала](#rule-appointment-clinicdesk) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-appointment-reschedule-guard-notclinicstaff)
   2. *vetId* ∈ `филиал.врачи` — иначе [NotClinicVet](#notclinicvet) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-appointment-reschedule-guard-notclinicvet)
   3. *startsAt* > now — иначе [StartsInPast](#startsinpast) · [Сценарии](#evidence-appointment-reschedule-guard-startsinpast)
   4. [год приёма есть в календаре сети](#rule-appointment-yearplanned) — иначе [YearNotPlanned](#yearnotplanned) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-appointment-reschedule-guard-yearnotplanned)
   5. не [филиал закрыт в день приёма](#rule-appointment-clinicclosed) — иначе [ClinicClosedThatDay](#clinicclosedthatday) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-appointment-reschedule-guard-clinicclosedthatday)
   6. полных минут от начало дня date(*startsAt*) до *startsAt* ≥ `филиал.открывается, мин. от полуночи` — иначе [BeforeOpening](#beforeopening) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-appointment-reschedule-guard-beforeopening)
   7. полных минут от начало дня date(*startsAt*) до *startsAt* < `филиал.закрывается, мин. от полуночи` — иначе [AfterClosing](#afterclosing) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-appointment-reschedule-guard-afterclosing)
   8. [в короткий день (филиал закрывается на час раньше) приём начинается не позже чем за час до закрытия](#rule-appointment-inshortday) — иначе [ShortDayTooLate](#shortdaytoolate) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-appointment-reschedule-guard-shortdaytoolate)
- **Меняет:** `начало` ← *startsAt*; `врач` ← *vetId*; `напоминание отправлено` ← нет значения.
- **Где это видно:**
   - колонки: [`appointment.starts_at`](schema.md#t-appointment "erc-appointment-starts_at"), [`appointment.vet_id`](schema.md#t-appointment "erc-appointment-vet_id"), [`appointment.reminded_at`](schema.md#t-appointment "erc-appointment-reminded_at")
- **Примеры:** [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule) · [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request) · [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager) · [С праздника на рабочий день](scenarios.md#sc-cal-move-workday) · [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening) · [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute) · [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
- **Отказы:** [Перенести можно только к врачу этого филиала](scenarios.md#sc-appt-reschedule-other-vet) (NotClinicVet) · [Перенос на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-reschedule-now) (StartsInPast) · [После прихода не переносят](scenarios.md#sc-appt-reschedule-checked-in) (AlreadyCheckedIn) · [Врач филиала запись не переносит — только регистратура или управляющий](scenarios.md#sc-appt-reschedule-vet) (NotClinicStaff) · [На праздник не перенести](scenarios.md#sc-cal-move-holiday) (ClinicClosedThatDay) · [До открытия не перенести](scenarios.md#sc-cal-move-early) (BeforeOpening) · [На время закрытия не перенести](scenarios.md#sc-cal-move-late) (AfterClosing) · [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late) (ShortDayTooLate) · [На год, которого в календаре нет, не перенести](scenarios.md#sc-cal-move-no-year) (YearNotPlanned)

<details class="check-examples op-tables" id="op-tables-appointment-reschedule"><summary>Транзакция и таблицы · 5</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём → Филиал (`clinic`, разделяемо)
- **Не повторяется:** `vetId` + `startsAt` у «Запись на приём» — иначе `SlotTaken`

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status"), [`starts_at`](schema.md#t-appointment "erc-appointment-starts_at"), [`vet_id`](schema.md#t-appointment "erc-appointment-vet_id"), [`reminded_at`](schema.md#t-appointment "erc-appointment-reminded_at")
- ссылается: [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id") → `clinic`
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>clinic</code> — запирает разделяемо</summary>

- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>calendar_years</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_years "erc-calendar_years-value")
- [вся таблица](schema.md#t-calendar_years)

</details>

<details><summary><code>calendar_holidays</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value")
- [вся таблица](schema.md#t-calendar_holidays)

</details>

<details><summary><code>calendar_short_days</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_short_days "erc-calendar_short_days-value")
- [вся таблица](schema.md#t-calendar_short_days)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 8</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-reschedule-guard-notclinicstaff"></a><a id="evidence-appointment-reschedule-guard-0"></a>**clinicDesk → NotClinicStaff**
  - **Условие выполнено · 14**
    - [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule)
    - [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager)
    - [Перенос на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-reschedule-now)
    - [Перенести можно только к врачу этого филиала](scenarios.md#sc-appt-reschedule-other-vet)
    - [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request)
    - [До открытия не перенести](scenarios.md#sc-cal-move-early)
    - [На праздник не перенести](scenarios.md#sc-cal-move-holiday)
    - [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute)
    - [На время закрытия не перенести](scenarios.md#sc-cal-move-late)
    - [На год, которого в календаре нет, не перенести](scenarios.md#sc-cal-move-no-year)
    - [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening)
    - [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
    - [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late)
    - [С праздника на рабочий день](scenarios.md#sc-cal-move-workday)
  - **Отказ на этом условии · 1**
    - [Врач филиала запись не переносит — только регистратура или управляющий](scenarios.md#sc-appt-reschedule-vet)
- <a id="evidence-appointment-reschedule-guard-notclinicvet"></a><a id="evidence-appointment-reschedule-guard-1"></a>**input.vetId in clinic.vetIds → NotClinicVet**
  - **Условие выполнено · 13**
    - [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule)
    - [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager)
    - [Перенос на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-reschedule-now)
    - [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request)
    - [До открытия не перенести](scenarios.md#sc-cal-move-early)
    - [На праздник не перенести](scenarios.md#sc-cal-move-holiday)
    - [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute)
    - [На время закрытия не перенести](scenarios.md#sc-cal-move-late)
    - [На год, которого в календаре нет, не перенести](scenarios.md#sc-cal-move-no-year)
    - [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening)
    - [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
    - [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late)
    - [С праздника на рабочий день](scenarios.md#sc-cal-move-workday)
  - **Отказ на этом условии · 1**
    - [Перенести можно только к врачу этого филиала](scenarios.md#sc-appt-reschedule-other-vet)
- <a id="evidence-appointment-reschedule-guard-startsinpast"></a><a id="evidence-appointment-reschedule-guard-2"></a>**input.startsAt &gt; now → StartsInPast**
  - **Условие выполнено · 12**
    - [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule)
    - [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager)
    - [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request)
    - [До открытия не перенести](scenarios.md#sc-cal-move-early)
    - [На праздник не перенести](scenarios.md#sc-cal-move-holiday)
    - [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute)
    - [На время закрытия не перенести](scenarios.md#sc-cal-move-late)
    - [На год, которого в календаре нет, не перенести](scenarios.md#sc-cal-move-no-year)
    - [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening)
    - [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
    - [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late)
    - [С праздника на рабочий день](scenarios.md#sc-cal-move-workday)
  - **Отказ на этом условии · 1**
    - [Перенос на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-reschedule-now)
- <a id="evidence-appointment-reschedule-guard-yearnotplanned"></a><a id="evidence-appointment-reschedule-guard-3"></a>**yearPlanned → YearNotPlanned**
  - **Условие выполнено · 11**
    - [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule)
    - [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager)
    - [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request)
    - [До открытия не перенести](scenarios.md#sc-cal-move-early)
    - [На праздник не перенести](scenarios.md#sc-cal-move-holiday)
    - [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute)
    - [На время закрытия не перенести](scenarios.md#sc-cal-move-late)
    - [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening)
    - [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
    - [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late)
    - [С праздника на рабочий день](scenarios.md#sc-cal-move-workday)
  - **Отказ на этом условии · 1**
    - [На год, которого в календаре нет, не перенести](scenarios.md#sc-cal-move-no-year)
- <a id="evidence-appointment-reschedule-guard-clinicclosedthatday"></a><a id="evidence-appointment-reschedule-guard-4"></a>**\!clinicClosed → ClinicClosedThatDay**
  - **Условие выполнено · 10**
    - [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule)
    - [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager)
    - [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request)
    - [До открытия не перенести](scenarios.md#sc-cal-move-early)
    - [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute)
    - [На время закрытия не перенести](scenarios.md#sc-cal-move-late)
    - [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening)
    - [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
    - [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late)
    - [С праздника на рабочий день](scenarios.md#sc-cal-move-workday)
  - **Отказ на этом условии · 1**
    - [На праздник не перенести](scenarios.md#sc-cal-move-holiday)
- <a id="evidence-appointment-reschedule-guard-beforeopening"></a><a id="evidence-appointment-reschedule-guard-5"></a>**minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &gt;= clinic.opensAt → BeforeOpening**
  - **Условие выполнено · 9**
    - [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule)
    - [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager)
    - [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request)
    - [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute)
    - [На время закрытия не перенести](scenarios.md#sc-cal-move-late)
    - [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening)
    - [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
    - [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late)
    - [С праздника на рабочий день](scenarios.md#sc-cal-move-workday)
  - **Отказ на этом условии · 1**
    - [До открытия не перенести](scenarios.md#sc-cal-move-early)
- <a id="evidence-appointment-reschedule-guard-afterclosing"></a><a id="evidence-appointment-reschedule-guard-6"></a>**minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt; clinic.closesAt → AfterClosing**
  - **Условие выполнено · 8**
    - [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule)
    - [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager)
    - [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request)
    - [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute)
    - [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening)
    - [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
    - [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late)
    - [С праздника на рабочий день](scenarios.md#sc-cal-move-workday)
  - **Отказ на этом условии · 1**
    - [На время закрытия не перенести](scenarios.md#sc-cal-move-late)
- <a id="evidence-appointment-reschedule-guard-shortdaytoolate"></a><a id="evidence-appointment-reschedule-guard-7"></a>**inShortDay → ShortDayTooLate**
  - **Условие выполнено · 7**
    - [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule)
    - [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager)
    - [Заявку тоже можно перенести — она остаётся заявкой](scenarios.md#sc-appt-reschedule-request)
    - [Перенести — за минуту до закрытия](scenarios.md#sc-cal-move-last-minute)
    - [Перенести — ровно в открытие](scenarios.md#sc-cal-move-opening)
    - [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short)
    - [С праздника на рабочий день](scenarios.md#sc-cal-move-workday)
  - **Отказ на этом условии · 1**
    - [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late)

</details>

<details class="check-examples"><summary>Исходы условий · 17, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicDesk | 14: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 1: [Врач филиала запись не переносит — только регистратура или управляющий](scenarios.md#sc-appt-reschedule-vet) |
| ↳ actor.id in clinic.receptionistIds | 13: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Перенос на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-reschedule-now); … | 2: [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); [Врач филиала запись не переносит — только регистратура или управляющий](scenarios.md#sc-appt-reschedule-vet) |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager) | 1: [Врач филиала запись не переносит — только регистратура или управляющий](scenarios.md#sc-appt-reschedule-vet) |
| input.vetId in clinic.vetIds | 13: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 1: [Перенести можно только к врачу этого филиала](scenarios.md#sc-appt-reschedule-other-vet) |
| input.startsAt &gt; now | 12: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 1: [Перенос на текущий момент — отказ, время уже наступило](scenarios.md#sc-appt-reschedule-now) |
| yearPlanned | 11: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 1: [На год, которого в календаре нет, не перенести](scenarios.md#sc-cal-move-no-year) |
| \!clinicClosed | 10: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 1: [На праздник не перенести](scenarios.md#sc-cal-move-holiday) |
| ↳ clinicClosed | 1: [На праздник не перенести](scenarios.md#sc-cal-move-holiday) | 10: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … |
| ↳ ↳ date(input.startsAt) in clinic.calendar.holidays | 1: [На праздник не перенести](scenarios.md#sc-cal-move-holiday) | 10: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … |
| ↳ ↳ \!(date(input.startsAt) in clinic.workHolidays | 1: [На праздник не перенести](scenarios.md#sc-cal-move-holiday) | — |
| ↳ ↳ ↳ date(input.startsAt) in clinic.workHolidays | — | 1: [На праздник не перенести](scenarios.md#sc-cal-move-holiday) |
| minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &gt;= clinic.opensAt | 9: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 1: [До открытия не перенести](scenarios.md#sc-cal-move-early) |
| minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt; clinic.closesAt | 8: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 1: [На время закрытия не перенести](scenarios.md#sc-cal-move-late) |
| inShortDay | 7: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 1: [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late) |
| ↳ \!(date(input.startsAt) in clinic.calendar.shortDays | 6: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … | 2: [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short); [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late) |
| ↳ ↳ date(input.startsAt) in clinic.calendar.shortDays | 2: [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short); [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late) | 6: [Перенос к другому врачу — напоминание придёт заново](scenarios.md#sc-appt-reschedule); [Управляющий филиала переносит запись](scenarios.md#sc-appt-reschedule-manager); … |
| ↳ minutesBetween(startOfDay(date(input.startsAt)), input.startsAt) &lt;= clinic.closesAt - 120 | 1: [Перенести — в короткий день за час до закрытия](scenarios.md#sc-cal-move-short) | 1: [Поздно в короткий день не перенести](scenarios.md#sc-cal-move-short-late) |

</details>

<a id="remind"></a>

#### Напомнить · `Remind`

Напоминание владельцу — за сутки до начала, один раз. Запускает таймер.

- **Кто:** система (по таймеру).
- **Откуда вызывается:** таймер.
- **Когда:** «подтверждена» — статус не меняется.
- **Отказ по статусу:** «заявка» — [NotConfirmed](#notconfirmed); «пришёл» — [AlreadyCheckedIn](#alreadycheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Проверки:**
   1. `напоминание отправлено` не указан — иначе [AlreadyReminded](#alreadyreminded) · [Сценарии](#evidence-appointment-remind-guard-alreadyreminded)
   2. полных минут от now до `начало` ≤ 1440 — иначе [TooEarlyToRemind](#tooearlytoremind) · [Сценарии](#evidence-appointment-remind-guard-tooearlytoremind)
- **Меняет:** `напоминание отправлено` ← now.
- **События:** [Напоминание о приёме](#appointmentreminder).
- **Где это видно:**
   - колонки: [`appointment.reminded_at`](schema.md#t-appointment "erc-appointment-reminded_at")
- **Примеры:** [Напоминание — за сутки до начала](scenarios.md#sc-appt-remind) · [Напоминание ровно за сутки до начала — отправляется](scenarios.md#sc-appt-remind-24h)
- **Отказы:** [Раньше чем за сутки не напоминают](scenarios.md#sc-appt-remind-early) (TooEarlyToRemind) · [Напоминают один раз](scenarios.md#sc-appt-remind-twice) (AlreadyReminded) · [Неподтверждённой заявке не напоминают](scenarios.md#sc-appt-remind-requested) (NotConfirmed)

<details class="check-examples op-tables" id="op-tables-appointment-remind"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status"), [`reminded_at`](schema.md#t-appointment "erc-appointment-reminded_at")
- [вся таблица](schema.md#t-appointment)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-remind-guard-alreadyreminded"></a><a id="evidence-appointment-remind-guard-0"></a>**\!has(self.remindedAt) → AlreadyReminded**
  - **Условие выполнено · 3**
    - [Напоминание — за сутки до начала](scenarios.md#sc-appt-remind)
    - [Напоминание ровно за сутки до начала — отправляется](scenarios.md#sc-appt-remind-24h)
    - [Раньше чем за сутки не напоминают](scenarios.md#sc-appt-remind-early)
  - **Отказ на этом условии · 1**
    - [Напоминают один раз](scenarios.md#sc-appt-remind-twice)
- <a id="evidence-appointment-remind-guard-tooearlytoremind"></a><a id="evidence-appointment-remind-guard-1"></a>**minutesBetween(now, self.startsAt) &lt;= 1440 → TooEarlyToRemind**
  - **Условие выполнено · 2**
    - [Напоминание — за сутки до начала](scenarios.md#sc-appt-remind)
    - [Напоминание ровно за сутки до начала — отправляется](scenarios.md#sc-appt-remind-24h)
  - **Отказ на этом условии · 1**
    - [Раньше чем за сутки не напоминают](scenarios.md#sc-appt-remind-early)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(self.remindedAt) | 3: [Напоминание — за сутки до начала](scenarios.md#sc-appt-remind); [Напоминание ровно за сутки до начала — отправляется](scenarios.md#sc-appt-remind-24h); … | 1: [Напоминают один раз](scenarios.md#sc-appt-remind-twice) |
| ↳ has(self.remindedAt) | 1: [Напоминают один раз](scenarios.md#sc-appt-remind-twice) | 3: [Напоминание — за сутки до начала](scenarios.md#sc-appt-remind); [Напоминание ровно за сутки до начала — отправляется](scenarios.md#sc-appt-remind-24h); … |
| minutesBetween(now, self.startsAt) &lt;= 1440 | 2: [Напоминание — за сутки до начала](scenarios.md#sc-appt-remind); [Напоминание ровно за сутки до начала — отправляется](scenarios.md#sc-appt-remind-24h) | 1: [Раньше чем за сутки не напоминают](scenarios.md#sc-appt-remind-early) |

</details>

<a id="marknoshow"></a>

#### Отметить неявку · `MarkNoShow`

Не пришёл: через 30 минут после начала подтверждённой записи. Запускает таймер.

- **Кто:** система (по таймеру).
- **Откуда вызывается:** таймер.
- **Когда:** «подтверждена» → «не пришёл».
- **Отказ по статусу:** «пришёл» — [AlreadyCheckedIn](#alreadycheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Проверки:**
   1. полных минут от `начало` до now ≥ 30 — иначе [TooEarlyForNoShow](#tooearlyfornoshow) · [Сценарии](#evidence-appointment-marknoshow-guard-tooearlyfornoshow)
- **События:** [Питомец не пришёл](#appointmentmissed).
- **Где это видно:**
   - переходы: [подтверждена → не пришёл](#appointment-states "fsm-Appointment-edge-6")
   - колонки: [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеры:** [Не пришёл за 30 минут — неявка](scenarios.md#sc-appt-no-show)
- **Отказы:** [Через 20 минут — ещё ждём](scenarios.md#sc-appt-no-show-early) (TooEarlyForNoShow) · [Пришедшего неявкой не отметить](scenarios.md#sc-appt-no-show-checked-in) (AlreadyCheckedIn)

<details class="check-examples op-tables" id="op-tables-appointment-marknoshow"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status")
- [вся таблица](schema.md#t-appointment)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-marknoshow-guard-tooearlyfornoshow"></a><a id="evidence-appointment-marknoshow-guard-0"></a>**minutesBetween(self.startsAt, now) &gt;= 30 → TooEarlyForNoShow**
  - **Условие выполнено · 1**
    - [Не пришёл за 30 минут — неявка](scenarios.md#sc-appt-no-show)
  - **Отказ на этом условии · 1**
    - [Через 20 минут — ещё ждём](scenarios.md#sc-appt-no-show-early)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| minutesBetween(self.startsAt, now) &gt;= 30 | 1: [Не пришёл за 30 минут — неявка](scenarios.md#sc-appt-no-show) | 1: [Через 20 минут — ещё ждём](scenarios.md#sc-appt-no-show-early) |

</details>

<a id="expirerequest"></a>

#### Отменить неподтверждённую · `ExpireRequest`

Заявку не подтвердили до начала приёма — она отменяется сама, владельцу приходит сообщение. Запускает таймер.

- **Кто:** система (по таймеру).
- **Откуда вызывается:** таймер.
- **Когда:** «заявка» → «отменена».
- **Отказ по статусу:** «подтверждена» — [AlreadyConfirmed](#alreadyconfirmed); «пришёл» — [AlreadyCheckedIn](#alreadycheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Проверки:**
   1. полных минут от `начало` до now ≥ 0 — иначе [TooEarlyToExpire](#tooearlytoexpire) · [Сценарии](#evidence-appointment-expirerequest-guard-tooearlytoexpire)
- **Меняет:** `причина отмены` ← «не подтверждена».
- **События:** [Запись отменена](#appointmentcancelled).
- **Где это видно:**
   - переходы: [заявка → отменена](#appointment-states "fsm-Appointment-edge-2")
   - колонки: [`appointment.cancel_reason`](schema.md#t-appointment "erc-appointment-cancel_reason"), [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеры:** [Заявку не подтвердили до начала — она отменяется](scenarios.md#sc-appt-expire-request)
- **Отказы:** [До начала приёма заявку ещё можно подтвердить](scenarios.md#sc-appt-expire-request-early) (TooEarlyToExpire) · [Подтверждённая запись не отменяется как неподтверждённая](scenarios.md#sc-appt-expire-confirmed) (AlreadyConfirmed) · [Пришедшего не отменить](scenarios.md#sc-appt-expire-checked-in) (AlreadyCheckedIn)

<details class="check-examples op-tables" id="op-tables-appointment-expirerequest"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status"), [`cancel_reason`](schema.md#t-appointment "erc-appointment-cancel_reason")
- [вся таблица](schema.md#t-appointment)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-expirerequest-guard-tooearlytoexpire"></a><a id="evidence-appointment-expirerequest-guard-0"></a>**minutesBetween(self.startsAt, now) &gt;= 0 → TooEarlyToExpire**
  - **Условие выполнено · 1**
    - [Заявку не подтвердили до начала — она отменяется](scenarios.md#sc-appt-expire-request)
  - **Отказ на этом условии · 1**
    - [До начала приёма заявку ещё можно подтвердить](scenarios.md#sc-appt-expire-request-early)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| minutesBetween(self.startsAt, now) &gt;= 0 | 1: [Заявку не подтвердили до начала — она отменяется](scenarios.md#sc-appt-expire-request) | 1: [До начала приёма заявку ещё можно подтвердить](scenarios.md#sc-appt-expire-request-early) |

</details>

<a id="startvisit"></a>

#### Начать приём · `StartVisit`

Врач филиала начинает приём пришедшего питомца — один приём на запись.

- **Кто:** врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/appointments/{id}/start-visit`](api.md#op-startvisit).
- **Когда:** «пришёл» — статус не меняется.
- **Отказ по статусу:** «заявка» — [NotCheckedIn](#notcheckedin); «подтверждена» — [NotCheckedIn](#notcheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Проверки:**
   1. **тот, кто выполняет** ∈ `филиал.врачи` — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-appointment-startvisit-guard-notclinicvet)
   2. `приём` не указан — иначе [VisitAlreadyStarted](#visitalreadystarted) · [Сценарии](#evidence-appointment-startvisit-guard-visitalreadystarted)
- **Меняет:** создаёт: приём в статусе «идёт» (`запись` ← `запись`, `филиал` ← `филиал`, `питомец` ← `питомец`, `владелец` ← `владелец`, `врач` ← **тот, кто выполняет**, `начат` ← now).
- **События:** [Приём начат](#visitstarted) (о созданном).
- **Примеры:** [Врач начинает приём пришедшего питомца](scenarios.md#sc-visit-start)
- **Отказы:** [Пока питомец не пришёл, приём не начать](scenarios.md#sc-visit-start-not-checked-in) (NotCheckedIn) · [По заявке приём не начать](scenarios.md#sc-visit-start-requested) (NotCheckedIn) · [На одну запись — один приём](scenarios.md#sc-visit-start-twice) (VisitAlreadyStarted) · [Врач другого филиала приём не начнёт](scenarios.md#sc-visit-start-other-clinic) (NotClinicVet) · [По завершённой записи приём не начать](scenarios.md#sc-visit-start-closed) (AppointmentClosed)

<details class="check-examples op-tables" id="op-tables-appointment-startvisit"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status"), [`visit_id`](schema.md#t-appointment "erc-appointment-visit_id")
- ссылается: [`visit_id`](schema.md#t-appointment "erc-appointment-visit_id") → `visit`
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>visit</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-visit "erc-visit-id"), [`status`](schema.md#t-visit "erc-visit-status"), [`appointment_id`](schema.md#t-visit "erc-visit-appointment_id"), [`clinic_id`](schema.md#t-visit "erc-visit-clinic_id"), [`pet_id`](schema.md#t-visit "erc-visit-pet_id"), [`owner_id`](schema.md#t-visit "erc-visit-owner_id"), [`vet_id`](schema.md#t-visit "erc-visit-vet_id"), [`started_at`](schema.md#t-visit "erc-visit-started_at")
- ссылается: [`appointment_id`](schema.md#t-visit "erc-visit-appointment_id") → `appointment`
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-startvisit-guard-notclinicvet"></a><a id="evidence-appointment-startvisit-guard-0"></a>**actor.id in clinic.vetIds → NotClinicVet**
  - **Условие выполнено · 2**
    - [Врач начинает приём пришедшего питомца](scenarios.md#sc-visit-start)
    - [На одну запись — один приём](scenarios.md#sc-visit-start-twice)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала приём не начнёт](scenarios.md#sc-visit-start-other-clinic)
- <a id="evidence-appointment-startvisit-guard-visitalreadystarted"></a><a id="evidence-appointment-startvisit-guard-1"></a>**\!has(self.visitId) → VisitAlreadyStarted**
  - **Условие выполнено · 1**
    - [Врач начинает приём пришедшего питомца](scenarios.md#sc-visit-start)
  - **Отказ на этом условии · 1**
    - [На одну запись — один приём](scenarios.md#sc-visit-start-twice)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.id in clinic.vetIds | 2: [Врач начинает приём пришедшего питомца](scenarios.md#sc-visit-start); [На одну запись — один приём](scenarios.md#sc-visit-start-twice) | 1: [Врач другого филиала приём не начнёт](scenarios.md#sc-visit-start-other-clinic) |
| \!has(self.visitId) | 1: [Врач начинает приём пришедшего питомца](scenarios.md#sc-visit-start) | 1: [На одну запись — один приём](scenarios.md#sc-visit-start-twice) |
| ↳ has(self.visitId) | 1: [На одну запись — один приём](scenarios.md#sc-visit-start-twice) | 1: [Врач начинает приём пришедшего питомца](scenarios.md#sc-visit-start) |

</details>

<a id="completevisit"></a>

#### Завершить: приём окончен · `CompleteVisit`

Приём завершён — запись завершается (вызывает «Завершить приём»).

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Приём: Завершить приём](#complete).
- **Когда:** «пришёл» → «завершена».
- **Отказ по статусу:** «заявка» — [NotCheckedIn](#notcheckedin); «подтверждена» — [NotCheckedIn](#notcheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Где это видно:**
   - переходы: [пришёл → завершена](#appointment-states "fsm-Appointment-edge-8")
   - колонки: [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-appointment-completevisit"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status")
- [вся таблица](schema.md#t-appointment)

</details>

</details>

<a id="cancelfordeceased"></a>

#### Отменить: питомец умер · `CancelForDeceased`

Питомец умер — его будущие записи отменяются (вызывает «Отметить смерть»).

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Питомец: Отметить смерть](#markdeceased).
- **Когда:** «заявка», «подтверждена» → «отменена».
- **Отказ по статусу:** «пришёл» — [AlreadyCheckedIn](#alreadycheckedin); «завершена», «отменена», «не пришёл» — [AppointmentClosed](#appointmentclosed) (конечные).
- **Меняет:** `причина отмены` ← «питомец умер».
- **События:** [Запись отменена](#appointmentcancelled).
- **Где это видно:**
   - переходы: [заявка → отменена](#appointment-states "fsm-Appointment-edge-3"), [подтверждена → отменена](#appointment-states "fsm-Appointment-edge-7")
   - колонки: [`appointment.cancel_reason`](schema.md#t-appointment "erc-appointment-cancel_reason"), [`appointment.status`](schema.md#t-appointment "erc-appointment-status")
- **Отказы:** [Отмена из-за смерти не трогает запись, по которой питомец уже пришёл](scenarios.md#sc-appt-cancel-deceased-checked-in) (AlreadyCheckedIn)

<details class="check-examples op-tables" id="op-tables-appointment-cancelfordeceased"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Запись на приём

<details><summary><code>appointment</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-appointment "erc-appointment-status"), [`cancel_reason`](schema.md#t-appointment "erc-appointment-cancel_reason")
- [вся таблица](schema.md#t-appointment)

</details>

</details>

<a id="appointment-views"></a>

### 15.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="appointmentsofowner"></a>

#### Мои записи · `AppointmentsOfOwner`

Записи владельца: ему в приложении — все, регистратуре — записи своего филиала.

- **Кто:** владелец питомца, администратор регистратуры.
- **Параметры:** *ownerId* (строка).
- **Проверки:**
   1. **роль того, кто выполняет** ≠ «владелец питомца» **или** *ownerId* = **тот, кто выполняет** — иначе [NotYourRecord](#notyourrecord) · [Сценарии](#evidence-appointment-appointmentsofowner-guard-notyourrecord)
- **Показывает:** запись на приём, где `владелец` = *ownerId* **и** [своя запись или персонал филиала](#rule-appointment-cansee).
- **Порядок:** `начало`, `запись`.
- **Примеры:** [Владелец видит свои записи — по времени](scenarios.md#sc-appt-of-owner) · [Регистратура видит у владельца только записи своего филиала](scenarios.md#sc-appt-of-owner-staff) · [Врач филиала за стойкой регистратуры видит у владельца записи этого филиала](scenarios.md#sc-appt-of-owner-vet-at-desk)
- **Отказы:** [Чужие записи владелец не видит](scenarios.md#sc-appt-of-other-owner) (NotYourRecord)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-appointmentsofowner-guard-notyourrecord"></a><a id="evidence-appointment-appointmentsofowner-guard-0"></a>**actor.role \!= 'Owner' \|\| input.ownerId == actor.id → NotYourRecord**
  - **Условие выполнено · 3**
    - [Владелец видит свои записи — по времени](scenarios.md#sc-appt-of-owner)
    - [Регистратура видит у владельца только записи своего филиала](scenarios.md#sc-appt-of-owner-staff)
    - [Врач филиала за стойкой регистратуры видит у владельца записи этого филиала](scenarios.md#sc-appt-of-owner-vet-at-desk)
  - **Отказ на этом условии · 1**
    - [Чужие записи владелец не видит](scenarios.md#sc-appt-of-other-owner)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.role \!= 'Owner' \|\| input.ownerId == actor.id | 3: [Владелец видит свои записи — по времени](scenarios.md#sc-appt-of-owner); [Регистратура видит у владельца только записи своего филиала](scenarios.md#sc-appt-of-owner-staff); … | 1: [Чужие записи владелец не видит](scenarios.md#sc-appt-of-other-owner) |
| ↳ actor.role \!= 'Owner' | 2: [Регистратура видит у владельца только записи своего филиала](scenarios.md#sc-appt-of-owner-staff); [Врач филиала за стойкой регистратуры видит у владельца записи этого филиала](scenarios.md#sc-appt-of-owner-vet-at-desk) | 2: [Чужие записи владелец не видит](scenarios.md#sc-appt-of-other-owner); [Владелец видит свои записи — по времени](scenarios.md#sc-appt-of-owner) |
| ↳ input.ownerId == actor.id | 1: [Владелец видит свои записи — по времени](scenarios.md#sc-appt-of-owner) | 1: [Чужие записи владелец не видит](scenarios.md#sc-appt-of-other-owner) |

</details>

<a id="clinicday"></a>

#### Расписание филиала на день · `ClinicDay`

Расписание филиала на день: по врачам (ФИО), у врача — по времени; питомец, врач, телефон владельца. Видит персонал филиала.

- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Параметры:** *clinicId* (ссылка: филиал), *day* (дата).
- **Проверки:**
   1. [сотрудник филиала](#rule-appointment-clinicstaff) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-appointment-clinicday-guard-notclinicstaff)
- **Показывает:** по одному на каждый «Запись на приём», где `филиал` = *clinicId* **и** date(`начало`) = *day* **и** `статус` ≠ «отменена».
- **Состав** (Строка расписания):
   - запись `id` ← `запись`
   - номер `number` ← `номер`
   - начало `startsAt` ← `начало`
   - статус `status` ← `статус`
   - питомец `petName` ← `питомец.кличка`
   - врач `vetName` ← `врач.ФИО`
   - телефон владельца `ownerPhone` ← `владелец.телефон`
- **Порядок:** `врач → ФИО`, `начало`, `запись`.
- **Примеры:** [Расписание филиала на день — с кличкой, врачом и телефоном владельца](scenarios.md#sc-appt-clinic-day) · [Расписание дня — по врачам (ФИО), у врача — по времени](scenarios.md#sc-appt-clinic-day-by-vet) · [Медсестра видит расписание своего филиала](scenarios.md#sc-appt-clinic-day-nurse) · [Управляющий видит расписание своего филиала](scenarios.md#sc-appt-clinic-day-manager)
- **Отказы:** [Расписание чужого филиала сотрудник не видит](scenarios.md#sc-appt-clinic-day-other-clinic) (NotClinicStaff)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-clinicday-guard-notclinicstaff"></a><a id="evidence-appointment-clinicday-guard-0"></a>**clinicStaff → NotClinicStaff**
  - **Условие выполнено · 4**
    - [Расписание филиала на день — с кличкой, врачом и телефоном владельца](scenarios.md#sc-appt-clinic-day)
    - [Расписание дня — по врачам (ФИО), у врача — по времени](scenarios.md#sc-appt-clinic-day-by-vet)
    - [Управляющий видит расписание своего филиала](scenarios.md#sc-appt-clinic-day-manager)
    - [Медсестра видит расписание своего филиала](scenarios.md#sc-appt-clinic-day-nurse)
  - **Отказ на этом условии · 1**
    - [Расписание чужого филиала сотрудник не видит](scenarios.md#sc-appt-clinic-day-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 5, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicStaff | 4: [Расписание филиала на день — с кличкой, врачом и телефоном владельца](scenarios.md#sc-appt-clinic-day); [Расписание дня — по врачам (ФИО), у врача — по времени](scenarios.md#sc-appt-clinic-day-by-vet); … | 1: [Расписание чужого филиала сотрудник не видит](scenarios.md#sc-appt-clinic-day-other-clinic) |
| ↳ actor.id in clinic.vetIds | — | 5: [Расписание филиала на день — с кличкой, врачом и телефоном владельца](scenarios.md#sc-appt-clinic-day); [Расписание дня — по врачам (ФИО), у врача — по времени](scenarios.md#sc-appt-clinic-day-by-vet); … |
| ↳ actor.id in clinic.nurseIds | 1: [Медсестра видит расписание своего филиала](scenarios.md#sc-appt-clinic-day-nurse) | 4: [Расписание филиала на день — с кличкой, врачом и телефоном владельца](scenarios.md#sc-appt-clinic-day); [Расписание дня — по врачам (ФИО), у врача — по времени](scenarios.md#sc-appt-clinic-day-by-vet); … |
| ↳ actor.id in clinic.receptionistIds | 2: [Расписание филиала на день — с кличкой, врачом и телефоном владельца](scenarios.md#sc-appt-clinic-day); [Расписание дня — по врачам (ФИО), у врача — по времени](scenarios.md#sc-appt-clinic-day-by-vet) | 2: [Управляющий видит расписание своего филиала](scenarios.md#sc-appt-clinic-day-manager); [Расписание чужого филиала сотрудник не видит](scenarios.md#sc-appt-clinic-day-other-clinic) |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий видит расписание своего филиала](scenarios.md#sc-appt-clinic-day-manager) | 1: [Расписание чужого филиала сотрудник не видит](scenarios.md#sc-appt-clinic-day-other-clinic) |

</details>

<a id="appointmentsoncloseddays"></a>

#### Записи на закрытые дни · `AppointmentsOnClosedDays`

Будущие записи филиала на дни, в которые он закрыт: их переносят или отменяют.

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Параметры:** *clinicId* (ссылка: филиал).
- **Проверки:**
   1. [регистратура или управляющий филиала](#rule-appointment-clinicdesk) — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-appointment-appointmentsoncloseddays-guard-notclinicstaff)
- **Показывает:** по одному на каждый «Запись на приём», где `филиал` = *clinicId* **и** `статус` ∈ {«заявка», «подтверждена»} **и** `начало` > now **и** date(`начало`) ∈ `филиал.calendar`.`holidays` **и** не (date(`начало`) ∈ `филиал.работает в праздники`).
- **Состав** (Строка расписания):
   - запись `id` ← `запись`
   - номер `number` ← `номер`
   - начало `startsAt` ← `начало`
   - статус `status` ← `статус`
   - питомец `petName` ← `питомец.кличка`
   - врач `vetName` ← `врач.ФИО`
   - телефон владельца `ownerPhone` ← `владелец.телефон`
- **Порядок:** `начало`, `запись`.
- **Примеры:** [Регистратура видит будущие записи на закрытые дни](scenarios.md#sc-cal-closed-list) · [Прошедшие записи в список не попадают](scenarios.md#sc-cal-closed-list-past) · [Филиал в праздник работает — список пуст](scenarios.md#sc-cal-closed-list-working) · [Праздник отменили — запись снова обычная, список пуст](scenarios.md#sc-cal-closed-list-cancelled-holiday)
- **Отказы:** [Чужой филиал списка не видит](scenarios.md#sc-cal-closed-list-foreign) (NotClinicStaff)

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-appointment-appointmentsoncloseddays-guard-notclinicstaff"></a><a id="evidence-appointment-appointmentsoncloseddays-guard-0"></a>**clinicDesk → NotClinicStaff**
  - **Условие выполнено · 4**
    - [Регистратура видит будущие записи на закрытые дни](scenarios.md#sc-cal-closed-list)
    - [Праздник отменили — запись снова обычная, список пуст](scenarios.md#sc-cal-closed-list-cancelled-holiday)
    - [Прошедшие записи в список не попадают](scenarios.md#sc-cal-closed-list-past)
    - [Филиал в праздник работает — список пуст](scenarios.md#sc-cal-closed-list-working)
  - **Отказ на этом условии · 1**
    - [Чужой филиал списка не видит](scenarios.md#sc-cal-closed-list-foreign)

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicDesk | 4: [Регистратура видит будущие записи на закрытые дни](scenarios.md#sc-cal-closed-list); [Праздник отменили — запись снова обычная, список пуст](scenarios.md#sc-cal-closed-list-cancelled-holiday); … | 1: [Чужой филиал списка не видит](scenarios.md#sc-cal-closed-list-foreign) |
| ↳ actor.id in clinic.receptionistIds | 4: [Регистратура видит будущие записи на закрытые дни](scenarios.md#sc-cal-closed-list); [Праздник отменили — запись снова обычная, список пуст](scenarios.md#sc-cal-closed-list-cancelled-holiday); … | 1: [Чужой филиал списка не видит](scenarios.md#sc-cal-closed-list-foreign) |
| ↳ actor.id in clinic.managerIds | — | 1: [Чужой филиал списка не видит](scenarios.md#sc-cal-closed-list-foreign) |

</details>

<a id="duereminders"></a>

#### Пора напомнить · `DueReminders`

Кому пора напомнить: подтверждённые записи, до начала которых меньше суток.

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** запись на приём, где `статус` = «подтверждена» **и** `напоминание отправлено` не указан **и** полных минут от now до `начало` ≤ 1440.
- **Порядок:** `начало`, `запись`.
- **Примеры:** [Кому пора напомнить](scenarios.md#sc-appt-due-reminders) · [Ровно за сутки до начала — пора напомнить](scenarios.md#sc-appt-due-reminders-24h)

<a id="noshowcandidates"></a>

#### Кандидаты в неявку · `NoShowCandidates`

Подтверждённые записи, по которым питомец не пришёл за 30 минут.

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** запись на приём, где `статус` = «подтверждена» **и** полных минут от `начало` до now ≥ 30.
- **Порядок:** `начало`, `запись`.
- **Примеры:** [Кандидаты в неявку](scenarios.md#sc-appt-no-show-candidates) · [Ровно 30 минут после начала — уже кандидат в неявку](scenarios.md#sc-appt-no-show-30m)

<a id="expiredrequests"></a>

#### Просроченные заявки · `ExpiredRequests`

Заявки, время которых наступило, а их не подтвердили.

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** запись на приём, где `статус` = «заявка» **и** полных минут от `начало` до now ≥ 0.
- **Порядок:** `начало`, `запись`.
- **Примеры:** [Просроченные заявки](scenarios.md#sc-appt-expired-requests) · [Заявка в момент начала приёма — уже просрочена](scenarios.md#sc-appt-expired-requests-at-start)

<a id="appointment-invariants"></a>

### 15.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| (`статус` = «отменена») ⇔ (`причина отмены` указан) | `appt-cancel-reason` |
| не (`статус` ∈ {«пришёл», «завершена»}) **или** `пришёл в` указан | `appt-checked-in` |

<a id="appointment-fields"></a>

### 15.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| запись | `id` | строка |  |
| номер | `number` | строка, **номер** по шаблону `ПР-{yyyy}-{seq:5}` — выдаётся при создании, **уникально** (иначе [AppointmentNumberTaken](#appointmentnumbertaken)) |  |
| филиал | `clinicId` | ссылка: филиал |  |
| питомец | `petId` | ссылка: питомец |  |
| владелец | `ownerId` | ссылка: владелец |  |
| врач | `vetId` | ссылка: сотрудник |  |
| начало | `startsAt` | момент (дата и время) |  |
| причина обращения | `reason` | строка |  |
| пришёл в | `checkedInAt` | момент (дата и время), необязательное |  |
| напоминание отправлено | `remindedAt` | момент (дата и время), необязательное |  |
| причина отмены | `cancelReason` | строка, необязательное |  |
| приём | `visitId` | ссылка: приём, необязательное |  |

[↑ к содержанию](#содержание)

<a id="clinic"></a>

## 16. Филиал · `Clinic`

Филиал сети: адрес, телефон и персонал по ролям. Код филиала задаёт администратор сети: msk_center.

**Хранение** — [`clinic`](schema.md#t-clinic) · [`clinic_work_holidays`](schema.md#t-clinic_work_holidays) (работает в праздники) · [`clinic_staff`](schema.md#t-clinic_staff) (члены) · [`clinic_staff_role`](schema.md#t-clinic_staff_role) (роли членов)

Статус — `статус`: начальный «работает».

<a id="read-clinic"></a>

**Кто видит по id:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом (правила чтения нет).

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| self.opensAt &lt; self.closesAt | 146: [Регистратура записывает — запись сразу подтверждена, владельцу уведомление](scenarios.md#sc-appt-book); [Владелец отменяет ровно за 2 часа до начала — можно](scenarios.md#sc-appt-cancel-2h); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

**Связанные (только чтение):** `appointments` — запись на приём, у которых `филиал` = id; `drugStocks` — препарат на складе, у которых `филиал` = id.

<a id="clinic-states"></a>

### 16.1. Статусы

**Создание:** [Открыть филиал](#openclinic) → «работает». Объявленный начальный статус (`@initial`) — «работает».

```mermaid
stateDiagram-v2
  %% specscript:status Clinic
  state "работает" as Open
  state "временно закрыт" as Suspended
  [*] --> Open: Открыть филиал
  Open --> Suspended: Временно закрыть
  Suspended --> Open: Открыть снова
```

Не меняют статус: [Изменить часы работы](#sethours), [Работать в праздник](#workonholiday), [Сообщить о закрытом дне](#noticeclosedday), [Изменить сведения](#updateinfo), [Включить в персонал](#assignstaff), [Исключить из персонала](#unassignstaff).

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Открыть филиал](#openclinic) | — | работает | сценариев: 2 · [примеры](#transition-clinic-create-clinic-openclinic-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| работает | [Временно закрыть](#suspend) | — | временно закрыт | сценариев: 2 · [примеры](#transition-clinic-open-suspend-else) |
| временно закрыт | [Открыть снова](#resume) | — | работает | сценариев: 1 · [примеры](#transition-clinic-suspended-resume-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-clinic-create-clinic-openclinic-else"></a><a id="transition-clinic-create-0"></a>Создание → [Открыть филиал](#openclinic) → «работает»: [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock): администратор сети; [Открыть филиал](scenarios.md#sc-clinic-open): администратор сети
- <a id="transition-clinic-open-suspend-else"></a><a id="transition-clinic-0"></a>«работает» → [Временно закрыть](#suspend) → «временно закрыт»: [Прошедшие записи закрыть филиал не мешают](scenarios.md#sc-appt-suspend-past-only): управляющий филиалом; [Временно закрыть филиал](scenarios.md#sc-clinic-suspend): управляющий филиалом
- <a id="transition-clinic-suspended-resume-else"></a><a id="transition-clinic-1"></a>«временно закрыт» → [Открыть снова](#resume) → «работает»: [Открыть снова](scenarios.md#sc-clinic-resume): управляющий филиалом

</details>

<a id="clinic-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «работает»; [Открыть филиал](#openclinic) → «работает».
- От создания достижимы все статусы: «работает», «временно закрыт».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Открыть филиал](#openclinic), [Изменить часы работы](#sethours), [Работать в праздник](#workonholiday), [Не работать в праздник](#closeonholiday), [Изменить сведения](#updateinfo), [Включить в персонал](#assignstaff), [Исключить из персонала](#unassignstaff), [Принять партию](#receivedrug), [Временно закрыть](#suspend): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="clinic-matrix"></a>

### 16.2. Что можно в каждом статусе

| Статус | [Изменить часы работы](#sethours) | [Работать в праздник](#workonholiday) | [Не работать в праздник](#closeonholiday) | [Сообщить о закрытом дне](#noticeclosedday) | [Изменить сведения](#updateinfo) | [Включить в персонал](#assignstaff) | [Исключить из персонала](#unassignstaff) | [Принять партию](#receivedrug) | [Временно закрыть](#suspend) | [Открыть снова](#resume) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| работает | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | → временно закрыт | ✗ ClinicNotSuspended |
| временно закрыт | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ ClinicSuspended | → работает |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="clinic-rules"></a>

### 16.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-clinic-onstaff"></a>сотрудник в персонале филиала | `onStaff` | ((*staffId* ∈ `врачи` **или** *staffId* ∈ `медсёстры`) **или** *staffId* ∈ `администраторы регистратуры`) **или** *staffId* ∈ `управляющие` | [Включить в персонал](#assignstaff), [Исключить из персонала](#unassignstaff), [Филиалы сотрудника](#clinicsofstaff) |

<a id="clinic-commands"></a>

### 16.4. Команды

<a id="openclinic"></a>

#### Открыть филиал · `OpenClinic`

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics`](api.md#op-openclinic).
- **Параметры:**
   - *code* (строка): по образцу `^[a-z][a-z0-9_]*$` — иначе [ClinicCodeInvalid](#cliniccodeinvalid)
   - *name* (строка; без пробелов по краям): не пусто — иначе [NameEmpty](#nameempty)
   - *address* (строка; без пробелов по краям)
   - *phone* (строка): по образцу `^\+7[0-9]{10}$` — иначе [PhoneInvalid](#phoneinvalid)
   - *открывается, мин. от полуночи* (целое): не меньше 0 — иначе [HoursInvalid](#hoursinvalid)
   - *закрывается, мин. от полуночи* (целое): не больше 1440 — иначе [HoursInvalid](#hoursinvalid)
- **Создаёт:** «Филиал» в статусе «работает»; id — *code*.
- **Проверки:**
   1. *открывается, мин. от полуночи* < *закрывается, мин. от полуночи* — иначе [HoursInvalid](#hoursinvalid) · [Сценарии](#evidence-clinic-openclinic-guard-hoursinvalid)
- **Меняет:** `название` ← *name*; `адрес` ← *address*; `телефон` ← *phone*; `врачи` ← пусто; `медсёстры` ← пусто; `администраторы регистратуры` ← пусто; `управляющие` ← пусто; `календарь` ← «network»; `открывается, мин. от полуночи` ← *открывается, мин. от полуночи*; `закрывается, мин. от полуночи` ← *закрывается, мин. от полуночи*; `работает в праздники` ← пусто.
- **Где это видно:**
   - переходы: [создание → работает](#clinic-states "fsm-Clinic-create-0")
   - колонки: [`clinic.name`](schema.md#t-clinic "erc-clinic-name"), [`clinic.address`](schema.md#t-clinic "erc-clinic-address"), [`clinic.phone`](schema.md#t-clinic "erc-clinic-phone"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic.calendar_id`](schema.md#t-clinic "erc-clinic-calendar_id"), [`clinic.opens_at`](schema.md#t-clinic "erc-clinic-opens_at"), [`clinic.closes_at`](schema.md#t-clinic "erc-clinic-closes_at"), [`clinic_work_holidays.value`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-value"), [`clinic.status`](schema.md#t-clinic "erc-clinic-status")
- **Примеры:** [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock) · [Открыть филиал](scenarios.md#sc-clinic-open)
- **Отказы:** [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same) (HoursInvalid) · [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative) (HoursInvalid) · [Новый филиал: после полуночи не закрыться](scenarios.md#sc-cal-open-hours-next-day) (HoursInvalid) · [Телефон — в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-open-phone) (PhoneInvalid) · [Филиал без названия не открывают](scenarios.md#sc-clinic-open-name-empty) (NameEmpty) · [Код филиала — строчные латинские буквы, цифры и подчёркивание](scenarios.md#sc-clinic-open-code-invalid) (ClinicCodeInvalid)

<details class="check-examples op-tables" id="op-tables-clinic-openclinic"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

<details><summary><code>clinic</code> — пишет</summary>

- пишет: [`code`](schema.md#t-clinic "erc-clinic-code"), [`status`](schema.md#t-clinic "erc-clinic-status"), [`name`](schema.md#t-clinic "erc-clinic-name"), [`address`](schema.md#t-clinic "erc-clinic-address"), [`phone`](schema.md#t-clinic "erc-clinic-phone"), [`calendar_id`](schema.md#t-clinic "erc-clinic-calendar_id"), [`opens_at`](schema.md#t-clinic "erc-clinic-opens_at"), [`closes_at`](schema.md#t-clinic "erc-clinic-closes_at")
- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>clinic_staff</code> — пишет</summary>

- пишет: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- ссылается: [`clinic_id`](schema.md#t-clinic_staff "erc-clinic_staff-clinic_id") → `clinic`
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>clinic_work_holidays</code> — пишет</summary>

- пишет: [`value`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-value")
- ссылается: [`clinic_id`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-clinic_id") → `clinic`
- [вся таблица](schema.md#t-clinic_work_holidays)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 6</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-openclinic-guard-code-cliniccodeinvalid"></a><a id="evidence-clinic-openclinic-guard-0"></a>**code · matches → ClinicCodeInvalid**
  - **Условие выполнено · 7**
    - [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock)
    - [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative)
    - [Новый филиал: после полуночи не закрыться](scenarios.md#sc-cal-open-hours-next-day)
    - [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same)
    - [Открыть филиал](scenarios.md#sc-clinic-open)
    - [Филиал без названия не открывают](scenarios.md#sc-clinic-open-name-empty)
    - [Телефон — в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-open-phone)
  - **Отказ на этом условии · 1**
    - [Код филиала — строчные латинские буквы, цифры и подчёркивание](scenarios.md#sc-clinic-open-code-invalid)
- <a id="evidence-clinic-openclinic-guard-name-nameempty"></a><a id="evidence-clinic-openclinic-guard-1"></a>**name · nonEmpty → NameEmpty**
  - **Условие выполнено · 6**
    - [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock)
    - [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative)
    - [Новый филиал: после полуночи не закрыться](scenarios.md#sc-cal-open-hours-next-day)
    - [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same)
    - [Открыть филиал](scenarios.md#sc-clinic-open)
    - [Телефон — в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-open-phone)
  - **Отказ на этом условии · 1**
    - [Филиал без названия не открывают](scenarios.md#sc-clinic-open-name-empty)
- <a id="evidence-clinic-openclinic-guard-phone-phoneinvalid"></a><a id="evidence-clinic-openclinic-guard-2"></a>**phone · matches → PhoneInvalid**
  - **Условие выполнено · 5**
    - [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock)
    - [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative)
    - [Новый филиал: после полуночи не закрыться](scenarios.md#sc-cal-open-hours-next-day)
    - [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same)
    - [Открыть филиал](scenarios.md#sc-clinic-open)
  - **Отказ на этом условии · 1**
    - [Телефон — в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-open-phone)
- <a id="evidence-clinic-openclinic-guard-opensat-hoursinvalid"></a><a id="evidence-clinic-openclinic-guard-3"></a>**opensAt · atLeast → HoursInvalid**
  - **Условие выполнено · 4**
    - [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock)
    - [Новый филиал: после полуночи не закрыться](scenarios.md#sc-cal-open-hours-next-day)
    - [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same)
    - [Открыть филиал](scenarios.md#sc-clinic-open)
  - **Отказ на этом условии · 1**
    - [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative)
- <a id="evidence-clinic-openclinic-guard-closesat-hoursinvalid"></a><a id="evidence-clinic-openclinic-guard-4"></a>**closesAt · atMost → HoursInvalid**
  - **Условие выполнено · 3**
    - [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock)
    - [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same)
    - [Открыть филиал](scenarios.md#sc-clinic-open)
  - **Отказ на этом условии · 1**
    - [Новый филиал: после полуночи не закрыться](scenarios.md#sc-cal-open-hours-next-day)
- <a id="evidence-clinic-openclinic-guard-hoursinvalid"></a><a id="evidence-clinic-openclinic-guard-5"></a>**input.opensAt &lt; input.closesAt → HoursInvalid**
  - **Условие выполнено · 2**
    - [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock)
    - [Открыть филиал](scenarios.md#sc-clinic-open)
  - **Отказ на этом условии · 1**
    - [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same)

</details>

<details class="check-examples"><summary>Исходы условий · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.code.matches("^\[a-z\]\[a-z0-9\_\]\*$") | 7: [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock); [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative); … | 1: [Код филиала — строчные латинские буквы, цифры и подчёркивание](scenarios.md#sc-clinic-open-code-invalid) |
| size(input.name) &gt; 0 | 6: [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock); [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative); … | 1: [Филиал без названия не открывают](scenarios.md#sc-clinic-open-name-empty) |
| input.phone.matches("^\\\\+7\[0-9\]{10}$") | 5: [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock); [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative); … | 1: [Телефон — в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-open-phone) |
| input.opensAt &gt;= 0 | 4: [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock); [Новый филиал: после полуночи не закрыться](scenarios.md#sc-cal-open-hours-next-day); … | 1: [Новый филиал: раньше полуночи не открыться](scenarios.md#sc-cal-open-hours-negative) |
| input.closesAt &lt;= 1440 | 3: [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock); [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same); … | 1: [Новый филиал: после полуночи не закрыться](scenarios.md#sc-cal-open-hours-next-day) |
| input.opensAt &lt; input.closesAt | 2: [Новый филиал может работать круглосуточно](scenarios.md#sc-cal-open-around-the-clock); [Открыть филиал](scenarios.md#sc-clinic-open) | 1: [Новый филиал: открытие и закрытие не совпадают](scenarios.md#sc-cal-open-hours-same) |

</details>

<a id="sethours"></a>

#### Изменить часы работы · `SetHours`

Часы работы — одни на все дни. Уже сделанные записи остаются.

- **Кто:** администратор сети, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/set-hours`](api.md#op-sethours).
- **Параметры:**
   - *открывается, мин. от полуночи* (целое): не меньше 0 — иначе [HoursInvalid](#hoursinvalid)
   - *закрывается, мин. от полуночи* (целое): не больше 1440 — иначе [HoursInvalid](#hoursinvalid)
- **Когда:** «работает», «временно закрыт» — статус не меняется.
- **Проверки:**
   1. **роль того, кто выполняет** = «администратор сети» **или** **тот, кто выполняет** ∈ `управляющие` — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-clinic-sethours-guard-notclinicstaff)
   2. *открывается, мин. от полуночи* < *закрывается, мин. от полуночи* — иначе [HoursInvalid](#hoursinvalid) · [Сценарии](#evidence-clinic-sethours-guard-hoursinvalid)
- **Меняет:** `открывается, мин. от полуночи` ← *открывается, мин. от полуночи*; `закрывается, мин. от полуночи` ← *закрывается, мин. от полуночи*.
- **Где это видно:**
   - колонки: [`clinic.opens_at`](schema.md#t-clinic "erc-clinic-opens_at"), [`clinic.closes_at`](schema.md#t-clinic "erc-clinic-closes_at")
- **Примеры:** [Управляющий меняет часы работы](scenarios.md#sc-cal-hours) · [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin)
- **Отказы:** [Управляющий соседнего филиала часы не меняет](scenarios.md#sc-cal-hours-foreign) (NotClinicStaff) · [Открытие и закрытие не совпадают](scenarios.md#sc-cal-hours-same) (HoursInvalid) · [Раньше полуночи не открыться](scenarios.md#sc-cal-hours-negative) (HoursInvalid) · [После полуночи не закрыться](scenarios.md#sc-cal-hours-next-day) (HoursInvalid)

<details class="check-examples op-tables" id="op-tables-clinic-sethours"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status"), [`opens_at`](schema.md#t-clinic "erc-clinic-opens_at"), [`closes_at`](schema.md#t-clinic "erc-clinic-closes_at")
- [вся таблица](schema.md#t-clinic)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 4</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-sethours-guard-opensat-hoursinvalid"></a><a id="evidence-clinic-sethours-guard-0"></a>**opensAt · atLeast → HoursInvalid**
  - **Условие выполнено · 5**
    - [Управляющий меняет часы работы](scenarios.md#sc-cal-hours)
    - [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin)
    - [Управляющий соседнего филиала часы не меняет](scenarios.md#sc-cal-hours-foreign)
    - [После полуночи не закрыться](scenarios.md#sc-cal-hours-next-day)
    - [Открытие и закрытие не совпадают](scenarios.md#sc-cal-hours-same)
  - **Отказ на этом условии · 1**
    - [Раньше полуночи не открыться](scenarios.md#sc-cal-hours-negative)
- <a id="evidence-clinic-sethours-guard-closesat-hoursinvalid"></a><a id="evidence-clinic-sethours-guard-1"></a>**closesAt · atMost → HoursInvalid**
  - **Условие выполнено · 4**
    - [Управляющий меняет часы работы](scenarios.md#sc-cal-hours)
    - [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin)
    - [Управляющий соседнего филиала часы не меняет](scenarios.md#sc-cal-hours-foreign)
    - [Открытие и закрытие не совпадают](scenarios.md#sc-cal-hours-same)
  - **Отказ на этом условии · 1**
    - [После полуночи не закрыться](scenarios.md#sc-cal-hours-next-day)
- <a id="evidence-clinic-sethours-guard-notclinicstaff"></a><a id="evidence-clinic-sethours-guard-2"></a>**actor.role == 'Admin' \|\| actor.id in self.managerIds → NotClinicStaff**
  - **Условие выполнено · 3**
    - [Управляющий меняет часы работы](scenarios.md#sc-cal-hours)
    - [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin)
    - [Открытие и закрытие не совпадают](scenarios.md#sc-cal-hours-same)
  - **Отказ на этом условии · 1**
    - [Управляющий соседнего филиала часы не меняет](scenarios.md#sc-cal-hours-foreign)
- <a id="evidence-clinic-sethours-guard-hoursinvalid"></a><a id="evidence-clinic-sethours-guard-3"></a>**input.opensAt &lt; input.closesAt → HoursInvalid**
  - **Условие выполнено · 2**
    - [Управляющий меняет часы работы](scenarios.md#sc-cal-hours)
    - [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin)
  - **Отказ на этом условии · 1**
    - [Открытие и закрытие не совпадают](scenarios.md#sc-cal-hours-same)

</details>

<details class="check-examples"><summary>Исходы условий · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.opensAt &gt;= 0 | 5: [Управляющий меняет часы работы](scenarios.md#sc-cal-hours); [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin); … | 1: [Раньше полуночи не открыться](scenarios.md#sc-cal-hours-negative) |
| input.closesAt &lt;= 1440 | 4: [Управляющий меняет часы работы](scenarios.md#sc-cal-hours); [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin); … | 1: [После полуночи не закрыться](scenarios.md#sc-cal-hours-next-day) |
| actor.role == 'Admin' \|\| actor.id in self.managerIds | 3: [Управляющий меняет часы работы](scenarios.md#sc-cal-hours); [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin); … | 1: [Управляющий соседнего филиала часы не меняет](scenarios.md#sc-cal-hours-foreign) |
| ↳ actor.role == 'Admin' | 1: [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin) | 3: [Управляющий меняет часы работы](scenarios.md#sc-cal-hours); [Управляющий соседнего филиала часы не меняет](scenarios.md#sc-cal-hours-foreign); … |
| ↳ actor.id in self.managerIds | 2: [Управляющий меняет часы работы](scenarios.md#sc-cal-hours); [Открытие и закрытие не совпадают](scenarios.md#sc-cal-hours-same) | 1: [Управляющий соседнего филиала часы не меняет](scenarios.md#sc-cal-hours-foreign) |
| input.opensAt &lt; input.closesAt | 2: [Управляющий меняет часы работы](scenarios.md#sc-cal-hours); [Администратор сети меняет часы любого филиала; круглосуточно — тоже часы](scenarios.md#sc-cal-hours-admin) | 1: [Открытие и закрытие не совпадают](scenarios.md#sc-cal-hours-same) |

</details>

<a id="workonholiday"></a>

#### Работать в праздник · `WorkOnHoliday`

Филиал работает в праздник: в этот день снова можно записывать.

- **Кто:** управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/work-on-holiday`](api.md#op-workonholiday).
- **Параметры:** *день* (дата).
- **Когда:** «работает», «временно закрыт» — статус не меняется.
- **Проверки:**
   1. **тот, кто выполняет** ∈ `управляющие` — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-clinic-workonholiday-guard-notclinicstaff)
   2. *день* ∈ `календарь.праздники` — иначе [NotHoliday](#notholiday) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-clinic-workonholiday-guard-notholiday)
   3. *день* ≥ date(now) — иначе [DayInPast](#dayinpast) · [Сценарии](#evidence-clinic-workonholiday-guard-dayinpast)
   4. не (*день* ∈ `работает в праздники`) — иначе [AlreadyWorkingHoliday](#alreadyworkingholiday) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-clinic-workonholiday-guard-alreadyworkingholiday)
- **Меняет:** `работает в праздники` ← `работает в праздники` + {*день*}.
- **Где это видно:**
   - колонки: [`clinic_work_holidays.value`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-value")
- **Примеры:** [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday) · [Отметить можно и в сам праздник](scenarios.md#sc-cal-work-holiday-today)
- **Отказы:** [Управляющий соседнего филиала отметку не ставит](scenarios.md#sc-cal-work-holiday-foreign) (NotClinicStaff) · [День не праздник — отмечать нечего](scenarios.md#sc-cal-work-not-holiday) (NotHoliday) · [Отметка уже стоит](scenarios.md#sc-cal-work-holiday-twice) (AlreadyWorkingHoliday) · [Прошедший праздник не отмечают](scenarios.md#sc-cal-work-holiday-past) (DayInPast)

<details class="check-examples op-tables" id="op-tables-clinic-workonholiday"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>clinic_work_holidays</code> — пишет</summary>

- пишет: [`value`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-value")
- ссылается: [`clinic_id`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-clinic_id") → `clinic`
- [вся таблица](schema.md#t-clinic_work_holidays)

</details>

<details><summary><code>calendar_holidays</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value")
- [вся таблица](schema.md#t-calendar_holidays)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 4</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-workonholiday-guard-notclinicstaff"></a><a id="evidence-clinic-workonholiday-guard-0"></a>**actor.id in self.managerIds → NotClinicStaff**
  - **Условие выполнено · 5**
    - [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday)
    - [Прошедший праздник не отмечают](scenarios.md#sc-cal-work-holiday-past)
    - [Отметить можно и в сам праздник](scenarios.md#sc-cal-work-holiday-today)
    - [Отметка уже стоит](scenarios.md#sc-cal-work-holiday-twice)
    - [День не праздник — отмечать нечего](scenarios.md#sc-cal-work-not-holiday)
  - **Отказ на этом условии · 1**
    - [Управляющий соседнего филиала отметку не ставит](scenarios.md#sc-cal-work-holiday-foreign)
- <a id="evidence-clinic-workonholiday-guard-notholiday"></a><a id="evidence-clinic-workonholiday-guard-1"></a>**input.day in calendar.holidays → NotHoliday**
  - **Условие выполнено · 4**
    - [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday)
    - [Прошедший праздник не отмечают](scenarios.md#sc-cal-work-holiday-past)
    - [Отметить можно и в сам праздник](scenarios.md#sc-cal-work-holiday-today)
    - [Отметка уже стоит](scenarios.md#sc-cal-work-holiday-twice)
  - **Отказ на этом условии · 1**
    - [День не праздник — отмечать нечего](scenarios.md#sc-cal-work-not-holiday)
- <a id="evidence-clinic-workonholiday-guard-dayinpast"></a><a id="evidence-clinic-workonholiday-guard-2"></a>**input.day &gt;= date(now) → DayInPast**
  - **Условие выполнено · 3**
    - [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday)
    - [Отметить можно и в сам праздник](scenarios.md#sc-cal-work-holiday-today)
    - [Отметка уже стоит](scenarios.md#sc-cal-work-holiday-twice)
  - **Отказ на этом условии · 1**
    - [Прошедший праздник не отмечают](scenarios.md#sc-cal-work-holiday-past)
- <a id="evidence-clinic-workonholiday-guard-alreadyworkingholiday"></a><a id="evidence-clinic-workonholiday-guard-3"></a>**\!(input.day in self.workHolidays) → AlreadyWorkingHoliday**
  - **Условие выполнено · 2**
    - [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday)
    - [Отметить можно и в сам праздник](scenarios.md#sc-cal-work-holiday-today)
  - **Отказ на этом условии · 1**
    - [Отметка уже стоит](scenarios.md#sc-cal-work-holiday-twice)

</details>

<details class="check-examples"><summary>Исходы условий · 5</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.id in self.managerIds | 5: [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday); [Прошедший праздник не отмечают](scenarios.md#sc-cal-work-holiday-past); … | 1: [Управляющий соседнего филиала отметку не ставит](scenarios.md#sc-cal-work-holiday-foreign) |
| input.day in calendar.holidays | 4: [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday); [Прошедший праздник не отмечают](scenarios.md#sc-cal-work-holiday-past); … | 1: [День не праздник — отмечать нечего](scenarios.md#sc-cal-work-not-holiday) |
| input.day &gt;= date(now) | 3: [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday); [Отметить можно и в сам праздник](scenarios.md#sc-cal-work-holiday-today); … | 1: [Прошедший праздник не отмечают](scenarios.md#sc-cal-work-holiday-past) |
| \!(input.day in self.workHolidays | 2: [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday); [Отметить можно и в сам праздник](scenarios.md#sc-cal-work-holiday-today) | 1: [Отметка уже стоит](scenarios.md#sc-cal-work-holiday-twice) |
| ↳ input.day in self.workHolidays | 1: [Отметка уже стоит](scenarios.md#sc-cal-work-holiday-twice) | 2: [Управляющий отмечает: филиал в праздник работает](scenarios.md#sc-cal-work-holiday); [Отметить можно и в сам праздник](scenarios.md#sc-cal-work-holiday-today) |

</details>

<a id="closeonholiday"></a>

#### Не работать в праздник · `CloseOnHoliday`

Снять отметку «работаем в праздник». Записи на этот день остаются, регистратура получает уведомление.

- **Кто:** управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/close-on-holiday`](api.md#op-closeonholiday).
- **Параметры:** *день* (дата).
- **Когда:** «работает», «временно закрыт».
- **Проверки:**
   1. **тот, кто выполняет** ∈ `управляющие` — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-clinic-closeonholiday-guard-notclinicstaff)
   2. *день* ∈ `работает в праздники` — иначе [NotWorkingHoliday](#notworkingholiday) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-clinic-closeonholiday-guard-notworkingholiday)
   3. *день* ≥ date(now) — иначе [DayInPast](#dayinpast) · [Сценарии](#evidence-clinic-closeonholiday-guard-dayinpast)
- **Варианты** (первый подходящий):
   1. если *день* ∈ `календарь.праздники` **и** хотя бы для одного из `appointments`: `статус` ∈ {«заявка», «подтверждена»} **и** date(`начало`) = *день* → статус не меняется: `работает в праздники` ← `работает в праздники` без *день*; события: [На закрытый день есть записи](#clinicdayclosed)
   2. иначе → статус не меняется: `работает в праздники` ← `работает в праздники` без *день*
- **Где это видно:**
   - колонки: [`clinic_work_holidays.value`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-value")
- **Примеры:** [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday) · [Записей на этот день нет — сообщать не о чем](scenarios.md#sc-cal-close-holiday-empty) · [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled) · [Праздник отменили — отметку снимают без уведомления](scenarios.md#sc-cal-close-not-holiday-anymore) · [Снять можно и в сам праздник](scenarios.md#sc-cal-close-holiday-today)
- **Отказы:** [Управляющий соседнего филиала отметку не снимает](scenarios.md#sc-cal-close-holiday-foreign) (NotClinicStaff) · [Отметки нет — снимать нечего](scenarios.md#sc-cal-close-holiday-none) (NotWorkingHoliday) · [Прошедший праздник не меняют](scenarios.md#sc-cal-close-holiday-past) (DayInPast)

<details class="check-examples op-tables" id="op-tables-clinic-closeonholiday"><summary>Транзакция и таблицы · 4</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>clinic_work_holidays</code> — пишет</summary>

- пишет: [`value`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-value")
- ссылается: [`clinic_id`](schema.md#t-clinic_work_holidays "erc-clinic_work_holidays-clinic_id") → `clinic`
- [вся таблица](schema.md#t-clinic_work_holidays)

</details>

<details><summary><code>appointment</code> — читает без блокировки</summary>

- читает без блокировки: [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id"), [`status`](schema.md#t-appointment "erc-appointment-status"), [`starts_at`](schema.md#t-appointment "erc-appointment-starts_at")
- ссылается: [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id") → `clinic`
- [вся таблица](schema.md#t-appointment)

</details>

<details><summary><code>calendar_holidays</code> — читает без блокировки</summary>

- читает без блокировки: [`value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value")
- [вся таблица](schema.md#t-calendar_holidays)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 3</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-closeonholiday-guard-notclinicstaff"></a><a id="evidence-clinic-closeonholiday-guard-0"></a>**actor.id in self.managerIds → NotClinicStaff**
  - **Условие выполнено · 7**
    - [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday)
    - [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled)
    - [Записей на этот день нет — сообщать не о чем](scenarios.md#sc-cal-close-holiday-empty)
    - [Отметки нет — снимать нечего](scenarios.md#sc-cal-close-holiday-none)
    - [Прошедший праздник не меняют](scenarios.md#sc-cal-close-holiday-past)
    - [Снять можно и в сам праздник](scenarios.md#sc-cal-close-holiday-today)
    - [Праздник отменили — отметку снимают без уведомления](scenarios.md#sc-cal-close-not-holiday-anymore)
  - **Отказ на этом условии · 1**
    - [Управляющий соседнего филиала отметку не снимает](scenarios.md#sc-cal-close-holiday-foreign)
- <a id="evidence-clinic-closeonholiday-guard-notworkingholiday"></a><a id="evidence-clinic-closeonholiday-guard-1"></a>**input.day in self.workHolidays → NotWorkingHoliday**
  - **Условие выполнено · 6**
    - [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday)
    - [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled)
    - [Записей на этот день нет — сообщать не о чем](scenarios.md#sc-cal-close-holiday-empty)
    - [Прошедший праздник не меняют](scenarios.md#sc-cal-close-holiday-past)
    - [Снять можно и в сам праздник](scenarios.md#sc-cal-close-holiday-today)
    - [Праздник отменили — отметку снимают без уведомления](scenarios.md#sc-cal-close-not-holiday-anymore)
  - **Отказ на этом условии · 1**
    - [Отметки нет — снимать нечего](scenarios.md#sc-cal-close-holiday-none)
- <a id="evidence-clinic-closeonholiday-guard-dayinpast"></a><a id="evidence-clinic-closeonholiday-guard-2"></a>**input.day &gt;= date(now) → DayInPast**
  - **Условие выполнено · 5**
    - [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday)
    - [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled)
    - [Записей на этот день нет — сообщать не о чем](scenarios.md#sc-cal-close-holiday-empty)
    - [Снять можно и в сам праздник](scenarios.md#sc-cal-close-holiday-today)
    - [Праздник отменили — отметку снимают без уведомления](scenarios.md#sc-cal-close-not-holiday-anymore)
  - **Отказ на этом условии · 1**
    - [Прошедший праздник не меняют](scenarios.md#sc-cal-close-holiday-past)

</details>

<details class="check-examples"><summary>Исходы условий · 7</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| actor.id in self.managerIds | 7: [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday); [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled); … | 1: [Управляющий соседнего филиала отметку не снимает](scenarios.md#sc-cal-close-holiday-foreign) |
| input.day in self.workHolidays | 6: [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday); [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled); … | 1: [Отметки нет — снимать нечего](scenarios.md#sc-cal-close-holiday-none) |
| input.day &gt;= date(now) | 5: [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday); [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled); … | 1: [Прошедший праздник не меняют](scenarios.md#sc-cal-close-holiday-past) |
| input.day in calendar.holidays && appointments.exists(a, a.status in \['Requested', 'Confirmed'\] && date(a.startsAt) == input.day) | 1: [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday) | 4: [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled); [Записей на этот день нет — сообщать не о чем](scenarios.md#sc-cal-close-holiday-empty); … |
| ↳ input.day in calendar.holidays | 4: [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday); [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled); … | 1: [Праздник отменили — отметку снимают без уведомления](scenarios.md#sc-cal-close-not-holiday-anymore) |
| ↳ appointments.exists(a, a.status in \['Requested', 'Confirmed'\] && date(a.startsAt) == input.day) | 1: [Отметку сняли — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-close-holiday) | 3: [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled); [Записей на этот день нет — сообщать не о чем](scenarios.md#sc-cal-close-holiday-empty); … |
| иначе | 4: [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-close-holiday-cancelled); [Записей на этот день нет — сообщать не о чем](scenarios.md#sc-cal-close-holiday-empty); … | не требуется |

</details>

<a id="noticeclosedday"></a>

#### Сообщить о закрытом дне · `NoticeClosedDay`

На этот день есть записи, а он стал праздником (вызывает «Изменить день»).

- **Кто:** система (только из других команд).
- **Откуда вызывается:** другая команда: [Календарь сети: Изменить день](#setday).
- **Параметры:** *day* (дата).
- **Когда:** «работает», «временно закрыт» — статус не меняется.
- **События:** [На закрытый день есть записи](#clinicdayclosed).
- **Примеры:** [Филиалу сообщают о закрытом дне](scenarios.md#sc-cal-notice)

<details class="check-examples op-tables" id="op-tables-clinic-noticeclosedday"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- [вся таблица](schema.md#t-clinic)

</details>

</details>

<a id="updateinfo"></a>

#### Изменить сведения · `UpdateInfo`

- **Кто:** администратор сети, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/update-info`](api.md#op-updateinfo).
- **Параметры:**
   - *name* (строка; без пробелов по краям): не пусто — иначе [NameEmpty](#nameempty)
   - *address* (строка; без пробелов по краям)
   - *phone* (строка): по образцу `^\+7[0-9]{10}$` — иначе [PhoneInvalid](#phoneinvalid)
- **Когда:** «работает», «временно закрыт» — статус не меняется.
- **Меняет:** `название` ← *name*; `адрес` ← *address*; `телефон` ← *phone*.
- **Где это видно:**
   - колонки: [`clinic.name`](schema.md#t-clinic "erc-clinic-name"), [`clinic.address`](schema.md#t-clinic "erc-clinic-address"), [`clinic.phone`](schema.md#t-clinic "erc-clinic-phone")
- **Примеры:** [Управляющий меняет сведения временно закрытого филиала](scenarios.md#sc-clinic-update-suspended) · [Управляющий меняет сведения филиала](scenarios.md#sc-clinic-update)
- **Отказы:** [Название филиала не стирают](scenarios.md#sc-clinic-update-name-empty) (NameEmpty) · [Телефон филиала при смене сведений — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-update-phone-invalid) (PhoneInvalid)

<details class="check-examples op-tables" id="op-tables-clinic-updateinfo"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status"), [`name`](schema.md#t-clinic "erc-clinic-name"), [`address`](schema.md#t-clinic "erc-clinic-address"), [`phone`](schema.md#t-clinic "erc-clinic-phone")
- [вся таблица](schema.md#t-clinic)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-updateinfo-guard-name-nameempty"></a><a id="evidence-clinic-updateinfo-guard-0"></a>**name · nonEmpty → NameEmpty**
  - **Условие выполнено · 3**
    - [Управляющий меняет сведения филиала](scenarios.md#sc-clinic-update)
    - [Телефон филиала при смене сведений — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-update-phone-invalid)
    - [Управляющий меняет сведения временно закрытого филиала](scenarios.md#sc-clinic-update-suspended)
  - **Отказ на этом условии · 1**
    - [Название филиала не стирают](scenarios.md#sc-clinic-update-name-empty)
- <a id="evidence-clinic-updateinfo-guard-phone-phoneinvalid"></a><a id="evidence-clinic-updateinfo-guard-1"></a>**phone · matches → PhoneInvalid**
  - **Условие выполнено · 2**
    - [Управляющий меняет сведения филиала](scenarios.md#sc-clinic-update)
    - [Управляющий меняет сведения временно закрытого филиала](scenarios.md#sc-clinic-update-suspended)
  - **Отказ на этом условии · 1**
    - [Телефон филиала при смене сведений — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-update-phone-invalid)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.name) &gt; 0 | 3: [Управляющий меняет сведения филиала](scenarios.md#sc-clinic-update); [Телефон филиала при смене сведений — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-update-phone-invalid); … | 1: [Название филиала не стирают](scenarios.md#sc-clinic-update-name-empty) |
| input.phone.matches("^\\\\+7\[0-9\]{10}$") | 2: [Управляющий меняет сведения филиала](scenarios.md#sc-clinic-update); [Управляющий меняет сведения временно закрытого филиала](scenarios.md#sc-clinic-update-suspended) | 1: [Телефон филиала при смене сведений — тоже в формате +7XXXXXXXXXX](scenarios.md#sc-clinic-update-phone-invalid) |

</details>

<a id="assignstaff"></a>

#### Включить в персонал · `AssignStaff`

Включить сотрудника в персонал: список — по его должности.

- **Кто:** администратор сети, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/assign-staff`](api.md#op-assignstaff).
- **Параметры:** *staffId* (ссылка: сотрудник).
- **Когда:** «работает», «временно закрыт» — статус не меняется.
- **Проверки:**
   1. `staffId.статус` = «работает» — иначе [StaffNotActive](#staffnotactive) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-clinic-assignstaff-guard-staffnotactive)
   2. не [сотрудник в персонале филиала](#rule-clinic-onstaff) — иначе [AlreadyOnStaff](#alreadyonstaff) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-clinic-assignstaff-guard-alreadyonstaff)
- **Меняет:** `врачи` ← если `staffId.должность` = «врач», то `врачи` + {*staffId*}, иначе `врачи`; `медсёстры` ← если `staffId.должность` = «медсестра», то `медсёстры` + {*staffId*}, иначе `медсёстры`; `администраторы регистратуры` ← если `staffId.должность` = «администратор регистратуры», то `администраторы регистратуры` + {*staffId*}, иначе `администраторы регистратуры`; `управляющие` ← если `staffId.должность` = «управляющий», то `управляющие` + {*staffId*}, иначе `управляющие`.
- **Где это видно:**
   - колонки: [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- **Примеры:** [Врач попадает в список врачей филиала](scenarios.md#sc-clinic-assign-vet) · [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager) · [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse) · [Регистратор — в регистратуру](scenarios.md#sc-clinic-assign-receptionist)
- **Отказы:** [Уволенного в персонал не включить](scenarios.md#sc-clinic-assign-dismissed) (StaffNotActive) · [Сотрудник уже в персонале](scenarios.md#sc-clinic-assign-twice) (AlreadyOnStaff) · [Нет такого сотрудника](scenarios.md#sc-clinic-assign-unknown) (NotFound) · [Регистратура персонал не меняет](scenarios.md#sc-clinic-receptionist-cannot) (ActorNotAllowed)

<details class="check-examples op-tables" id="op-tables-clinic-assignstaff"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>clinic_staff</code> — пишет</summary>

- пишет: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- ссылается: [`clinic_id`](schema.md#t-clinic_staff "erc-clinic_staff-clinic_id") → `clinic`, [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id") → `staff`
- [вся таблица](schema.md#t-clinic_staff)

</details>

<details><summary><code>staff</code> — читает без блокировки</summary>

- читает без блокировки: [`status`](schema.md#t-staff "erc-staff-status"), [`position`](schema.md#t-staff "erc-staff-position")
- [вся таблица](schema.md#t-staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-assignstaff-guard-staffnotactive"></a><a id="evidence-clinic-assignstaff-guard-0"></a>**staff.status == 'Active' → StaffNotActive**
  - **Условие выполнено · 5**
    - [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager)
    - [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse)
    - [Регистратор — в регистратуру](scenarios.md#sc-clinic-assign-receptionist)
    - [Сотрудник уже в персонале](scenarios.md#sc-clinic-assign-twice)
    - [Врач попадает в список врачей филиала](scenarios.md#sc-clinic-assign-vet)
  - **Отказ на этом условии · 1**
    - [Уволенного в персонал не включить](scenarios.md#sc-clinic-assign-dismissed)
- <a id="evidence-clinic-assignstaff-guard-alreadyonstaff"></a><a id="evidence-clinic-assignstaff-guard-1"></a>**\!onStaff → AlreadyOnStaff**
  - **Условие выполнено · 4**
    - [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager)
    - [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse)
    - [Регистратор — в регистратуру](scenarios.md#sc-clinic-assign-receptionist)
    - [Врач попадает в список врачей филиала](scenarios.md#sc-clinic-assign-vet)
  - **Отказ на этом условии · 1**
    - [Сотрудник уже в персонале](scenarios.md#sc-clinic-assign-twice)

</details>

<details class="check-examples"><summary>Исходы условий · 7, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| staff.status == 'Active' | 5: [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager); [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse); … | 1: [Уволенного в персонал не включить](scenarios.md#sc-clinic-assign-dismissed) |
| \!onStaff | 4: [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager); [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse); … | 1: [Сотрудник уже в персонале](scenarios.md#sc-clinic-assign-twice) |
| ↳ onStaff | 1: [Сотрудник уже в персонале](scenarios.md#sc-clinic-assign-twice) | 4: [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager); [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse); … |
| ↳ ↳ input.staffId in self.vetIds | 1: [Сотрудник уже в персонале](scenarios.md#sc-clinic-assign-twice) | 4: [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager); [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse); … |
| ↳ ↳ input.staffId in self.nurseIds | — | 4: [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager); [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse); … |
| ↳ ↳ input.staffId in self.receptionistIds | — | 4: [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager); [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse); … |
| ↳ ↳ input.staffId in self.managerIds | — | 4: [Управляющий — в список управляющих](scenarios.md#sc-clinic-assign-manager); [Медсестра — в список медсестёр](scenarios.md#sc-clinic-assign-nurse); … |

</details>

<a id="unassignstaff"></a>

#### Исключить из персонала · `UnassignStaff`

- **Кто:** администратор сети, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/unassign-staff`](api.md#op-unassignstaff).
- **Параметры:** *staffId* (строка).
- **Когда:** «работает», «временно закрыт» — статус не меняется.
- **Проверки:**
   1. [сотрудник в персонале филиала](#rule-clinic-onstaff) — иначе [NotOnStaff](#notonstaff) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-clinic-unassignstaff-guard-notonstaff)
- **Меняет:** `врачи` ← `врачи` без *staffId*; `медсёстры` ← `медсёстры` без *staffId*; `администраторы регистратуры` ← `администраторы регистратуры` без *staffId*; `управляющие` ← `управляющие` без *staffId*.
- **Где это видно:**
   - колонки: [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id"), [`clinic_staff.staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- **Примеры:** [Исключить из персонала временно закрытого филиала](scenarios.md#sc-clinic-unassign-suspended) · [Исключить из персонала](scenarios.md#sc-clinic-unassign) · [Исключить медсестру — из его списка](scenarios.md#sc-clinic-unassign-nurse) · [Исключить регистратора — из его списка](scenarios.md#sc-clinic-unassign-receptionist) · [Исключить управляющего — из его списка](scenarios.md#sc-clinic-unassign-manager)
- **Отказы:** [Исключить можно только того, кто в персонале](scenarios.md#sc-clinic-unassign-absent) (NotOnStaff)

<details class="check-examples op-tables" id="op-tables-clinic-unassignstaff"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>clinic_staff</code> — пишет</summary>

- пишет: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- ссылается: [`clinic_id`](schema.md#t-clinic_staff "erc-clinic_staff-clinic_id") → `clinic`
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-unassignstaff-guard-notonstaff"></a><a id="evidence-clinic-unassignstaff-guard-0"></a>**onStaff → NotOnStaff**
  - **Условие выполнено · 5**
    - [Исключить из персонала](scenarios.md#sc-clinic-unassign)
    - [Исключить управляющего — из его списка](scenarios.md#sc-clinic-unassign-manager)
    - [Исключить медсестру — из его списка](scenarios.md#sc-clinic-unassign-nurse)
    - [Исключить регистратора — из его списка](scenarios.md#sc-clinic-unassign-receptionist)
    - [Исключить из персонала временно закрытого филиала](scenarios.md#sc-clinic-unassign-suspended)
  - **Отказ на этом условии · 1**
    - [Исключить можно только того, кто в персонале](scenarios.md#sc-clinic-unassign-absent)

</details>

<details class="check-examples"><summary>Исходы условий · 5</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| onStaff | 5: [Исключить из персонала](scenarios.md#sc-clinic-unassign); [Исключить управляющего — из его списка](scenarios.md#sc-clinic-unassign-manager); … | 1: [Исключить можно только того, кто в персонале](scenarios.md#sc-clinic-unassign-absent) |
| ↳ input.staffId in self.vetIds | 2: [Исключить из персонала](scenarios.md#sc-clinic-unassign); [Исключить из персонала временно закрытого филиала](scenarios.md#sc-clinic-unassign-suspended) | 4: [Исключить можно только того, кто в персонале](scenarios.md#sc-clinic-unassign-absent); [Исключить управляющего — из его списка](scenarios.md#sc-clinic-unassign-manager); … |
| ↳ input.staffId in self.nurseIds | 1: [Исключить медсестру — из его списка](scenarios.md#sc-clinic-unassign-nurse) | 3: [Исключить можно только того, кто в персонале](scenarios.md#sc-clinic-unassign-absent); [Исключить управляющего — из его списка](scenarios.md#sc-clinic-unassign-manager); … |
| ↳ input.staffId in self.receptionistIds | 1: [Исключить регистратора — из его списка](scenarios.md#sc-clinic-unassign-receptionist) | 2: [Исключить можно только того, кто в персонале](scenarios.md#sc-clinic-unassign-absent); [Исключить управляющего — из его списка](scenarios.md#sc-clinic-unassign-manager) |
| ↳ input.staffId in self.managerIds | 1: [Исключить управляющего — из его списка](scenarios.md#sc-clinic-unassign-manager) | 1: [Исключить можно только того, кто в персонале](scenarios.md#sc-clinic-unassign-absent) |

</details>

<a id="receivedrug"></a>

#### Принять партию · `ReceiveDrug`

Принять партию препарата на склад филиала. Первая партия препарата заводит его на складе.

- **Кто:** администратор регистратуры, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/receive-drug`](api.md#op-receivedrug).
- **Параметры:**
   - *препарат* (ссылка: препарат)
   - *номер партии* (строка; без пробелов по краям): не пусто — иначе [BatchNumberEmpty](#batchnumberempty)
   - *годна до* (дата)
   - *количество* (число, 2 знака после запятой; хранится целым × 100, единица drugUnit): не меньше 0,01 — иначе [QuantityInvalid](#quantityinvalid); не больше 1 000 000,00 — иначе [QuantityTooBig](#quantitytoobig)
- **Когда:** «работает», «временно закрыт» — статус не меняется.
- **Проверки:**
   1. **тот, кто выполняет** ∈ `администраторы регистратуры` **или** **тот, кто выполняет** ∈ `управляющие` — иначе [NotClinicStaff](#notclinicstaff) · [Сценарии](#evidence-clinic-receivedrug-guard-notclinicstaff)
   2. `препарат.действует` = «действует» — иначе [DrugInactive](#druginactive) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-clinic-receivedrug-guard-druginactive)
   3. *годна до* ≥ date(now) — иначе [BatchTooOld](#batchtooold) · [Сценарии](#evidence-clinic-receivedrug-guard-batchtooold)
- **Меняет:** создаёт: препарат на складе в статусе «ведётся» (id — "`код филиала`:*препарат*"; `филиал` ← `код филиала`, `препарат` ← *препарат*) — если не хотя бы для одного из `drugStocks`: `препарат` = *препарат*; создаёт: партия препарата в статусе «в наличии» (`препарат на складе` ← "`код филиала`:*препарат*", `филиал` ← `код филиала`, `препарат` ← *препарат*, `номер партии` ← *номер партии*, `годна до` ← *годна до*, `принято` ← *количество*, `остаток` ← *количество*, `принята` ← now).
- **Примеры:** [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first) · [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next) · [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day) · [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most)
- **Отказы:** [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again) (BatchAlreadyReceived) · [Партию, срок которой прошёл вчера, не принять](scenarios.md#sc-stock-receive-too-old) (BatchTooOld) · [Количество — больше нуля](scenarios.md#sc-stock-receive-zero) (QuantityInvalid) · [Без номера партию не принять](scenarios.md#sc-stock-receive-no-number) (BatchNumberEmpty) · [Недействующий препарат не принять](scenarios.md#sc-stock-receive-inactive) (DrugInactive) · [Управляющий другого филиала партию не принимает](scenarios.md#sc-stock-receive-other-clinic) (NotClinicStaff) · [Врач партию не принимает](scenarios.md#sc-stock-receive-vet) (ActorNotAllowed) · [Больше миллиона единиц в одной партии — опечатка](scenarios.md#sc-stock-receive-too-big) (QuantityTooBig)

<details class="check-examples op-tables" id="op-tables-clinic-receivedrug"><summary>Транзакция и таблицы · 4</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал
- **Не повторяется:** `clinicId` + `drugCode` у «Препарат на складе» — иначе `DrugStockExists`
- **Не повторяется:** `stockId` + `number` у «Партия препарата» — иначе `BatchAlreadyReceived`

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>drug_stock</code> — создаёт запись, читает без блокировки</summary>

- пишет: [`code`](schema.md#t-drug_stock "erc-drug_stock-code"), [`status`](schema.md#t-drug_stock "erc-drug_stock-status"), [`clinic_id`](schema.md#t-drug_stock "erc-drug_stock-clinic_id"), [`drug_code`](schema.md#t-drug_stock "erc-drug_stock-drug_code")
- читает без блокировки: [`clinic_id`](schema.md#t-drug_stock "erc-drug_stock-clinic_id"), [`drug_code`](schema.md#t-drug_stock "erc-drug_stock-drug_code")
- ссылается: [`clinic_id`](schema.md#t-drug_stock "erc-drug_stock-clinic_id") → `clinic`, [`drug_code`](schema.md#t-drug_stock "erc-drug_stock-drug_code") → `dict_drug`
- [вся таблица](schema.md#t-drug_stock)

</details>

<details><summary><code>drug_batch</code> — создаёт запись</summary>

- пишет: [`id`](schema.md#t-drug_batch "erc-drug_batch-id"), [`status`](schema.md#t-drug_batch "erc-drug_batch-status"), [`stock_id`](schema.md#t-drug_batch "erc-drug_batch-stock_id"), [`clinic_id`](schema.md#t-drug_batch "erc-drug_batch-clinic_id"), [`drug_code`](schema.md#t-drug_batch "erc-drug_batch-drug_code"), [`number`](schema.md#t-drug_batch "erc-drug_batch-number"), [`expires_on`](schema.md#t-drug_batch "erc-drug_batch-expires_on"), [`received`](schema.md#t-drug_batch "erc-drug_batch-received"), [`left`](schema.md#t-drug_batch "erc-drug_batch-left"), [`received_at`](schema.md#t-drug_batch "erc-drug_batch-received_at")
- ссылается: [`stock_id`](schema.md#t-drug_batch "erc-drug_batch-stock_id") → `drug_stock`, [`clinic_id`](schema.md#t-drug_batch "erc-drug_batch-clinic_id") → `clinic`, [`drug_code`](schema.md#t-drug_batch "erc-drug_batch-drug_code") → `dict_drug`
- [вся таблица](schema.md#t-drug_batch)

</details>

<details><summary><code>dict_drug</code> — читает без блокировки</summary>

- читает без блокировки: [`is_active`](schema.md#t-dict_drug "erc-dict_drug-is_active")
- [вся таблица](schema.md#t-dict_drug)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 6</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-receivedrug-guard-number-batchnumberempty"></a><a id="evidence-clinic-receivedrug-guard-0"></a>**number · nonEmpty → BatchNumberEmpty**
  - **Условие выполнено · 10**
    - [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again)
    - [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first)
    - [Недействующий препарат не принять](scenarios.md#sc-stock-receive-inactive)
    - [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day)
    - [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most)
    - [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next)
    - [Управляющий другого филиала партию не принимает](scenarios.md#sc-stock-receive-other-clinic)
    - [Больше миллиона единиц в одной партии — опечатка](scenarios.md#sc-stock-receive-too-big)
    - [Партию, срок которой прошёл вчера, не принять](scenarios.md#sc-stock-receive-too-old)
    - [Количество — больше нуля](scenarios.md#sc-stock-receive-zero)
  - **Отказ на этом условии · 1**
    - [Без номера партию не принять](scenarios.md#sc-stock-receive-no-number)
- <a id="evidence-clinic-receivedrug-guard-quantity-quantityinvalid"></a><a id="evidence-clinic-receivedrug-guard-1"></a>**quantity · atLeast → QuantityInvalid**
  - **Условие выполнено · 9**
    - [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again)
    - [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first)
    - [Недействующий препарат не принять](scenarios.md#sc-stock-receive-inactive)
    - [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day)
    - [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most)
    - [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next)
    - [Управляющий другого филиала партию не принимает](scenarios.md#sc-stock-receive-other-clinic)
    - [Больше миллиона единиц в одной партии — опечатка](scenarios.md#sc-stock-receive-too-big)
    - [Партию, срок которой прошёл вчера, не принять](scenarios.md#sc-stock-receive-too-old)
  - **Отказ на этом условии · 1**
    - [Количество — больше нуля](scenarios.md#sc-stock-receive-zero)
- <a id="evidence-clinic-receivedrug-guard-quantity-quantitytoobig"></a><a id="evidence-clinic-receivedrug-guard-2"></a>**quantity · atMost → QuantityTooBig**
  - **Условие выполнено · 8**
    - [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again)
    - [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first)
    - [Недействующий препарат не принять](scenarios.md#sc-stock-receive-inactive)
    - [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day)
    - [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most)
    - [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next)
    - [Управляющий другого филиала партию не принимает](scenarios.md#sc-stock-receive-other-clinic)
    - [Партию, срок которой прошёл вчера, не принять](scenarios.md#sc-stock-receive-too-old)
  - **Отказ на этом условии · 1**
    - [Больше миллиона единиц в одной партии — опечатка](scenarios.md#sc-stock-receive-too-big)
- <a id="evidence-clinic-receivedrug-guard-notclinicstaff"></a><a id="evidence-clinic-receivedrug-guard-3"></a>**actor.id in self.receptionistIds \|\| actor.id in self.managerIds → NotClinicStaff**
  - **Условие выполнено · 7**
    - [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again)
    - [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first)
    - [Недействующий препарат не принять](scenarios.md#sc-stock-receive-inactive)
    - [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day)
    - [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most)
    - [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next)
    - [Партию, срок которой прошёл вчера, не принять](scenarios.md#sc-stock-receive-too-old)
  - **Отказ на этом условии · 1**
    - [Управляющий другого филиала партию не принимает](scenarios.md#sc-stock-receive-other-clinic)
- <a id="evidence-clinic-receivedrug-guard-druginactive"></a><a id="evidence-clinic-receivedrug-guard-4"></a>**drug.status == 'Active' → DrugInactive**
  - **Условие выполнено · 6**
    - [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again)
    - [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first)
    - [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day)
    - [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most)
    - [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next)
    - [Партию, срок которой прошёл вчера, не принять](scenarios.md#sc-stock-receive-too-old)
  - **Отказ на этом условии · 1**
    - [Недействующий препарат не принять](scenarios.md#sc-stock-receive-inactive)
- <a id="evidence-clinic-receivedrug-guard-batchtooold"></a><a id="evidence-clinic-receivedrug-guard-5"></a>**input.expiresOn &gt;= date(now) → BatchTooOld**
  - **Условие выполнено · 5**
    - [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again)
    - [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first)
    - [Партию, срок которой сегодня, ещё можно принять](scenarios.md#sc-stock-receive-last-day)
    - [Миллион единиц в одной партии принять можно](scenarios.md#sc-stock-receive-most)
    - [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next)
  - **Отказ на этом условии · 1**
    - [Партию, срок которой прошёл вчера, не принять](scenarios.md#sc-stock-receive-too-old)

</details>

<details class="check-examples"><summary>Исходы условий · 8</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| size(input.number) &gt; 0 | 10: [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again); [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first); … | 1: [Без номера партию не принять](scenarios.md#sc-stock-receive-no-number) |
| input.quantity &gt;= 1 | 9: [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again); [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first); … | 1: [Количество — больше нуля](scenarios.md#sc-stock-receive-zero) |
| input.quantity &lt;= 100000000 | 8: [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again); [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first); … | 1: [Больше миллиона единиц в одной партии — опечатка](scenarios.md#sc-stock-receive-too-big) |
| actor.id in self.receptionistIds \|\| actor.id in self.managerIds | 7: [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again); [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first); … | 1: [Управляющий другого филиала партию не принимает](scenarios.md#sc-stock-receive-other-clinic) |
| ↳ actor.id in self.receptionistIds | 1: [Регистратура принимает следующую партию в закрытом на ремонт филиале](scenarios.md#sc-stock-receive-next) | 7: [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again); [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first); … |
| ↳ actor.id in self.managerIds | 6: [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again); [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first); … | 1: [Управляющий другого филиала партию не принимает](scenarios.md#sc-stock-receive-other-clinic) |
| drug.status == 'Active' | 6: [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again); [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first); … | 1: [Недействующий препарат не принять](scenarios.md#sc-stock-receive-inactive) |
| input.expiresOn &gt;= date(now) | 5: [Партию с тем же номером второй раз не принять](scenarios.md#sc-stock-receive-again); [Управляющий принимает первую партию препарата](scenarios.md#sc-stock-receive-first); … | 1: [Партию, срок которой прошёл вчера, не принять](scenarios.md#sc-stock-receive-too-old) |

</details>

<a id="suspend"></a>

#### Временно закрыть · `Suspend`

Временно закрыть: только если на будущее нет записей — их сначала переносят или отменяют.

- **Кто:** администратор сети, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/suspend`](api.md#op-suspend).
- **Когда:** «работает» → «временно закрыт».
- **Отказ по статусу:** «временно закрыт» — [ClinicSuspended](#clinicsuspended).
- **Проверки:**
   1. не хотя бы для одного из `appointments`: `статус` ∈ {«заявка», «подтверждена»} **и** `начало` > now — иначе [HasFutureAppointments](#hasfutureappointments) · [Сценарии](#evidence-clinic-suspend-guard-hasfutureappointments)
- **Где это видно:**
   - переходы: [работает → временно закрыт](#clinic-states "fsm-Clinic-edge-0")
   - колонки: [`clinic.status`](schema.md#t-clinic "erc-clinic-status")
- **Примеры:** [Прошедшие записи закрыть филиал не мешают](scenarios.md#sc-appt-suspend-past-only) · [Временно закрыть филиал](scenarios.md#sc-clinic-suspend)
- **Отказы:** [Филиал с будущими записями не закрыть](scenarios.md#sc-appt-suspend-with-future) (HasFutureAppointments) · [Закрытый не закрыть снова](scenarios.md#sc-clinic-suspend-twice) (ClinicSuspended)

<details class="check-examples op-tables" id="op-tables-clinic-suspend"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>appointment</code> — читает без блокировки</summary>

- читает без блокировки: [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id"), [`status`](schema.md#t-appointment "erc-appointment-status"), [`starts_at`](schema.md#t-appointment "erc-appointment-starts_at")
- ссылается: [`clinic_id`](schema.md#t-appointment "erc-appointment-clinic_id") → `clinic`
- [вся таблица](schema.md#t-appointment)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-clinic-suspend-guard-hasfutureappointments"></a><a id="evidence-clinic-suspend-guard-0"></a>**\!appointments.exists(a, a.status in \['Requested', 'Confirmed'\] && a.startsAt &gt; now) → HasFutureAppointments**
  - **Условие выполнено · 2**
    - [Прошедшие записи закрыть филиал не мешают](scenarios.md#sc-appt-suspend-past-only)
    - [Временно закрыть филиал](scenarios.md#sc-clinic-suspend)
  - **Отказ на этом условии · 1**
    - [Филиал с будущими записями не закрыть](scenarios.md#sc-appt-suspend-with-future)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!appointments.exists(a, a.status in \['Requested', 'Confirmed'\] && a.startsAt &gt; now) | 2: [Прошедшие записи закрыть филиал не мешают](scenarios.md#sc-appt-suspend-past-only); [Временно закрыть филиал](scenarios.md#sc-clinic-suspend) | 1: [Филиал с будущими записями не закрыть](scenarios.md#sc-appt-suspend-with-future) |
| ↳ appointments.exists(a, a.status in \['Requested', 'Confirmed'\] && a.startsAt &gt; now) | 1: [Филиал с будущими записями не закрыть](scenarios.md#sc-appt-suspend-with-future) | 2: [Прошедшие записи закрыть филиал не мешают](scenarios.md#sc-appt-suspend-past-only); [Временно закрыть филиал](scenarios.md#sc-clinic-suspend) |

</details>

<a id="resume"></a>

#### Открыть снова · `Resume`

- **Кто:** администратор сети, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/clinics/{id}/resume`](api.md#op-resume).
- **Когда:** «временно закрыт» → «работает».
- **Отказ по статусу:** «работает» — [ClinicNotSuspended](#clinicnotsuspended).
- **Где это видно:**
   - переходы: [временно закрыт → работает](#clinic-states "fsm-Clinic-edge-1")
   - колонки: [`clinic.status`](schema.md#t-clinic "erc-clinic-status")
- **Примеры:** [Открыть снова](scenarios.md#sc-clinic-resume)
- **Отказы:** [Работающий не открыть снова](scenarios.md#sc-clinic-resume-open) (ClinicNotSuspended)

<details class="check-examples op-tables" id="op-tables-clinic-resume"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Филиал

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- [вся таблица](schema.md#t-clinic)

</details>

</details>

<a id="clinic-views"></a>

### 16.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="openclinics"></a>

#### Работающие филиалы · `OpenClinics`

Работающие филиалы — для записи на приём.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Показывает:** филиал, где `статус` = «работает».
- **Порядок:** `название`, `код филиала`.
- **Примеры:** [Работающие филиалы — для записи](scenarios.md#sc-clinic-open-list)

<a id="clinicsofstaff"></a>

#### Филиалы сотрудника · `ClinicsOfStaff`

Филиалы, где работает сотрудник.

- **Кто:** администратор сети, управляющий филиалом.
- **Параметры:** *staffId* (строка).
- **Показывает:** филиал, где [сотрудник в персонале филиала](#rule-clinic-onstaff).
- **Порядок:** `название`, `код филиала`.
- **Примеры:** [Филиалы, где работает сотрудник](scenarios.md#sc-clinic-of-staff)

<a id="clinic-invariants"></a>

### 16.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| `открывается, мин. от полуночи` < `закрывается, мин. от полуночи` | `clinic-hours` |

<a id="clinic-fields"></a>

### 16.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код филиала | `id` | строка |  |
| название | `name` | строка |  |
| адрес | `address` | строка |  |
| телефон | `phone` | строка |  |
| врачи | `vetIds` | список: ссылка: сотрудник |  |
| медсёстры | `nurseIds` | список: ссылка: сотрудник |  |
| администраторы регистратуры | `receptionistIds` | список: ссылка: сотрудник |  |
| управляющие | `managerIds` | список: ссылка: сотрудник |  |
| календарь | `calendarId` | ссылка: календарь сети |  |
| открывается, мин. от полуночи | `opensAt` | целое | Часы работы — одни на все дни, минуты от полуночи: 540 — 09:00. |
| закрывается, мин. от полуночи | `closesAt` | целое |  |
| работает в праздники | `workHolidays` | список: дата | Праздники, в которые филиал всё-таки работает. |

[↑ к содержанию](#содержание)

<a id="calendar"></a>

## 17. Календарь сети · `Calendar`

Календарь — один на всю сеть, ведёт администратор сети. День, которого нет ни в одном списке, — обычный. Года в календаре нет — записывать на него нельзя: лучше отказать, чем молча принять запись на 1 января.

**Хранение** — [`calendar`](schema.md#t-calendar) · [`calendar_years`](schema.md#t-calendar_years) (заполненные годы) · [`calendar_holidays`](schema.md#t-calendar_holidays) (праздники) · [`calendar_short_days`](schema.md#t-calendar_short_days) (короткие дни) · [`calendar_moved_workdays`](schema.md#t-calendar_moved_workdays) (рабочие по переносу)

Статус — `статус`: начальный «действует».

<a id="read-calendar"></a>

**Кто видит по id:** администратор регистратуры, управляющий филиалом, администратор сети. **Примеры:** [Регистратура видит календарь сети](scenarios.md#sc-cal-read) · [Владельцу питомца календарь сети не показывают](scenarios.md#sc-cal-read-owner) (ActorNotAllowed)

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

**Связанные (только чтение):** `clinics` — филиал, у которых `календарь` = id.

<a id="calendar-states"></a>

### 17.1. Статусы

**Создание:** команд создания нет. Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status Calendar
  state "действует" as Active
  [*] --> Active
```

Не меняют статус: [Заполнить год](#planyear).

<a id="calendar-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует».
- От создания достижимы все статусы: «действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Заполнить год](#planyear), [Изменить день](#setday): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="calendar-matrix"></a>

### 17.2. Что можно в каждом статусе

| Статус | [Заполнить год](#planyear) | [Изменить день](#setday) |
| --- | --- | --- |
| действует | ✓ | ✓ |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="calendar-rules"></a>

### 17.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-calendar-yearplanned"></a>год дня заполнен | `yearPlanned` | хотя бы для одного из `заполненные годы`: *day* начинается с y | [Изменить день](#setday) |

<a id="calendar-commands"></a>

### 17.4. Команды

<a id="planyear"></a>

#### Заполнить год · `PlanYear`

Заполнить год: праздники, короткие дни и рабочие дни по переносу.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/calendars/{id}/plan-year`](api.md#op-planyear).
- **Параметры:**
   - *год* (строка): по образцу `^20[0-9]{2}$` — иначе [YearInvalid](#yearinvalid)
   - *праздники* (список: дата)
   - *короткие дни* (список: дата)
   - *рабочие по переносу* (список: дата)
- **Когда:** «действует» — статус не меняется.
- **Проверки:**
   1. не (*год* ∈ `заполненные годы`) — иначе [YearAlreadyPlanned](#yearalreadyplanned) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-calendar-planyear-guard-yearalreadyplanned)
   2. для каждого *d* из *праздники*: *d* начинается с *год* **и** для каждого *d* из *короткие дни*: *d* начинается с *год* **и** для каждого *d* из *рабочие по переносу*: *d* начинается с *год* — иначе [DayOutOfYear](#dayoutofyear) · [Сценарии](#evidence-calendar-planyear-guard-dayoutofyear)
   3. не хотя бы для одного *d* из *праздники*: *d* ∈ *короткие дни* **или** *d* ∈ *рабочие по переносу* **и** не хотя бы для одного *d* из *короткие дни*: *d* ∈ *рабочие по переносу* — иначе [DayKindConflict](#daykindconflict) · [Сценарии](#evidence-calendar-planyear-guard-daykindconflict)
- **Меняет:** `заполненные годы` ← `заполненные годы` + {*год*}; `праздники` ← `праздники` + *праздники*; `короткие дни` ← `короткие дни` + *короткие дни*; `рабочие по переносу` ← `рабочие по переносу` + *рабочие по переносу*.
- **Где это видно:**
   - колонки: [`calendar_years.value`](schema.md#t-calendar_years "erc-calendar_years-value"), [`calendar_holidays.value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value"), [`calendar_short_days.value`](schema.md#t-calendar_short_days "erc-calendar_short_days-value"), [`calendar_moved_workdays.value`](schema.md#t-calendar_moved_workdays "erc-calendar_moved_workdays-value")
- **Примеры:** [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year)
- **Отказы:** [Заполненный год второй раз не заполняют](scenarios.md#sc-cal-plan-again) (YearAlreadyPlanned) · [Год — четыре цифры](scenarios.md#sc-cal-plan-year-invalid) (YearInvalid) · [Праздник не из этого года](scenarios.md#sc-cal-plan-other-year-holiday) (DayOutOfYear) · [Короткий день не из этого года](scenarios.md#sc-cal-plan-other-year-short) (DayOutOfYear) · [Рабочий по переносу не из этого года](scenarios.md#sc-cal-plan-other-year-moved) (DayOutOfYear) · [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short) (DayKindConflict) · [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved) (DayKindConflict) · [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved) (DayKindConflict)

<details class="check-examples op-tables" id="op-tables-calendar-planyear"><summary>Транзакция и таблицы · 5</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Календарь сети

<details><summary><code>calendar</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-calendar "erc-calendar-status")
- [вся таблица](schema.md#t-calendar)

</details>

<details><summary><code>calendar_years</code> — пишет</summary>

- пишет: [`value`](schema.md#t-calendar_years "erc-calendar_years-value")
- ссылается: [`calendar_id`](schema.md#t-calendar_years "erc-calendar_years-calendar_id") → `calendar`
- [вся таблица](schema.md#t-calendar_years)

</details>

<details><summary><code>calendar_holidays</code> — пишет</summary>

- пишет: [`value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value")
- ссылается: [`calendar_id`](schema.md#t-calendar_holidays "erc-calendar_holidays-calendar_id") → `calendar`
- [вся таблица](schema.md#t-calendar_holidays)

</details>

<details><summary><code>calendar_short_days</code> — пишет</summary>

- пишет: [`value`](schema.md#t-calendar_short_days "erc-calendar_short_days-value")
- ссылается: [`calendar_id`](schema.md#t-calendar_short_days "erc-calendar_short_days-calendar_id") → `calendar`
- [вся таблица](schema.md#t-calendar_short_days)

</details>

<details><summary><code>calendar_moved_workdays</code> — пишет</summary>

- пишет: [`value`](schema.md#t-calendar_moved_workdays "erc-calendar_moved_workdays-value")
- ссылается: [`calendar_id`](schema.md#t-calendar_moved_workdays "erc-calendar_moved_workdays-calendar_id") → `calendar`
- [вся таблица](schema.md#t-calendar_moved_workdays)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 4</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-calendar-planyear-guard-year-yearinvalid"></a><a id="evidence-calendar-planyear-guard-0"></a>**year · matches → YearInvalid**
  - **Условие выполнено · 8**
    - [Заполненный год второй раз не заполняют](scenarios.md#sc-cal-plan-again)
    - [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved)
    - [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short)
    - [Праздник не из этого года](scenarios.md#sc-cal-plan-other-year-holiday)
    - [Рабочий по переносу не из этого года](scenarios.md#sc-cal-plan-other-year-moved)
    - [Короткий день не из этого года](scenarios.md#sc-cal-plan-other-year-short)
    - [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved)
    - [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year)
  - **Отказ на этом условии · 1**
    - [Год — четыре цифры](scenarios.md#sc-cal-plan-year-invalid)
- <a id="evidence-calendar-planyear-guard-yearalreadyplanned"></a><a id="evidence-calendar-planyear-guard-1"></a>**\!(input.year in self.years) → YearAlreadyPlanned**
  - **Условие выполнено · 7**
    - [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved)
    - [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short)
    - [Праздник не из этого года](scenarios.md#sc-cal-plan-other-year-holiday)
    - [Рабочий по переносу не из этого года](scenarios.md#sc-cal-plan-other-year-moved)
    - [Короткий день не из этого года](scenarios.md#sc-cal-plan-other-year-short)
    - [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved)
    - [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year)
  - **Отказ на этом условии · 1**
    - [Заполненный год второй раз не заполняют](scenarios.md#sc-cal-plan-again)
- <a id="evidence-calendar-planyear-guard-dayoutofyear"></a><a id="evidence-calendar-planyear-guard-2"></a>**input.holidays.all(d, d.startsWith(input.year)) && input.shortDays.all(d, d.startsWith(input.year)) && input.movedWorkdays.all(d, d.startsWith(input.year)) → DayOutOfYear**
  - **Условие выполнено · 4**
    - [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved)
    - [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short)
    - [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved)
    - [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year)
  - **Отказ на этом условии · 3**
    - [Праздник не из этого года](scenarios.md#sc-cal-plan-other-year-holiday)
    - [Рабочий по переносу не из этого года](scenarios.md#sc-cal-plan-other-year-moved)
    - [Короткий день не из этого года](scenarios.md#sc-cal-plan-other-year-short)
- <a id="evidence-calendar-planyear-guard-daykindconflict"></a><a id="evidence-calendar-planyear-guard-3"></a>**\!input.holidays.exists(d, d in input.shortDays \|\| d in input.movedWorkdays) && \!input.shortDays.exists(d, d in input.movedWorkdays) → DayKindConflict**
  - **Условие выполнено · 1**
    - [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year)
  - **Отказ на этом условии · 3**
    - [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved)
    - [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short)
    - [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved)

</details>

<details class="check-examples"><summary>Исходы условий · 12</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.year.matches("^20\[0-9\]{2}$") | 8: [Заполненный год второй раз не заполняют](scenarios.md#sc-cal-plan-again); [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); … | 1: [Год — четыре цифры](scenarios.md#sc-cal-plan-year-invalid) |
| \!(input.year in self.years | 7: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short); … | 1: [Заполненный год второй раз не заполняют](scenarios.md#sc-cal-plan-again) |
| ↳ input.year in self.years | 1: [Заполненный год второй раз не заполняют](scenarios.md#sc-cal-plan-again) | 7: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short); … |
| input.holidays.all(d, d.startsWith(input.year)) && input.shortDays.all(d, d.startsWith(input.year)) && input.movedWorkdays.all(d, d.startsWith(input.year)) | 4: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short); … | 3: [Праздник не из этого года](scenarios.md#sc-cal-plan-other-year-holiday); [Рабочий по переносу не из этого года](scenarios.md#sc-cal-plan-other-year-moved); … |
| ↳ input.holidays.all(d, d.startsWith(input.year)) | 6: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short); … | 1: [Праздник не из этого года](scenarios.md#sc-cal-plan-other-year-holiday) |
| ↳ input.shortDays.all(d, d.startsWith(input.year)) | 5: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short); … | 1: [Короткий день не из этого года](scenarios.md#sc-cal-plan-other-year-short) |
| ↳ input.movedWorkdays.all(d, d.startsWith(input.year)) | 4: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short); … | 1: [Рабочий по переносу не из этого года](scenarios.md#sc-cal-plan-other-year-moved) |
| \!input.holidays.exists(d, d in input.shortDays \|\| d in input.movedWorkdays) && \!input.shortDays.exists(d, d in input.movedWorkdays) | 1: [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year) | 3: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short); … |
| ↳ \!input.holidays.exists(d, d in input.shortDays \|\| d in input.movedWorkdays) | 2: [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved); [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year) | 2: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short) |
| ↳ ↳ input.holidays.exists(d, d in input.shortDays \|\| d in input.movedWorkdays) | 2: [Праздник не бывает рабочим по переносу](scenarios.md#sc-cal-plan-holiday-moved); [Праздник не бывает коротким днём](scenarios.md#sc-cal-plan-holiday-short) | 2: [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved); [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year) |
| ↳ \!input.shortDays.exists(d, d in input.movedWorkdays) | 1: [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year) | 1: [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved) |
| ↳ ↳ input.shortDays.exists(d, d in input.movedWorkdays) | 1: [Короткий день не бывает рабочим по переносу](scenarios.md#sc-cal-plan-short-moved) | 1: [Администратор сети заполняет следующий год](scenarios.md#sc-cal-plan-year) |

</details>

<a id="setday"></a>

#### Изменить день · `SetDay`

Изменить один день. День стал праздником — записи на него остаются, а регистратура филиалов, где они есть, получает уведомление.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/calendars/{id}/set-day`](api.md#op-setday).
- **Параметры:** *день* (дата), *вид дня* ([Вид дня](#daykind)).
- **Когда:** «действует» — статус не меняется.
- **Проверки:**
   1. [год дня заполнен](#rule-calendar-yearplanned) — иначе [YearNotPlanned](#yearnotplanned) *(только при вызове: кнопка может показаться, а команда — отказать)* · [Сценарии](#evidence-calendar-setday-guard-yearnotplanned)
   2. *день* ≥ date(now) — иначе [DayInPast](#dayinpast) · [Сценарии](#evidence-calendar-setday-guard-dayinpast)
- **Меняет:** `праздники` ← `праздники` без *день* + (если *вид дня* = «праздник», то {*день*}, иначе пусто); `короткие дни` ← `короткие дни` без *день* + (если *вид дня* = «короткий», то {*день*}, иначе пусто); `рабочие по переносу` ← `рабочие по переносу` без *день* + (если *вид дня* = «рабочий по переносу», то {*день*}, иначе пусто); для каждого из `clinics`, где *вид дня* = «праздник» **и** не (*день* ∈ `праздники`) **и** не (*день* ∈ `филиал.работает в праздники`) **и** хотя бы для одного из `филиал.appointments`: `status` ∈ {«Requested», «Confirmed»} **и** date(`startsAt`) = *день*: [Сообщить о закрытом дне](#noticeclosedday).
- **Где это видно:**
   - колонки: [`calendar_holidays.value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value"), [`calendar_short_days.value`](schema.md#t-calendar_short_days "erc-calendar_short_days-value"), [`calendar_moved_workdays.value`](schema.md#t-calendar_moved_workdays "erc-calendar_moved_workdays-value")
- **Примеры:** [День стал праздником — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-day-holiday) · [Записи только на другой день — сообщать не о чем](scenarios.md#sc-cal-day-holiday-other-day) · [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-day-holiday-cancelled) · [Филиал в этот праздник работает — сообщать не о чем](scenarios.md#sc-cal-day-holiday-working) · [День уже праздник — второй раз не сообщаем](scenarios.md#sc-cal-day-holiday-again) · [Праздник отменили](scenarios.md#sc-cal-day-ordinary) · [Праздник стал коротким днём](scenarios.md#sc-cal-day-short) · [Короткий день стал рабочим по переносу](scenarios.md#sc-cal-day-moved) · [Перенос отменили — день снова обычный](scenarios.md#sc-cal-day-moved-ordinary) · [Сегодняшний день ещё можно изменить](scenarios.md#sc-cal-day-today)
- **Отказы:** [Вчерашний день не меняют](scenarios.md#sc-cal-day-past) (DayInPast) · [Дня из незаполненного года не изменить](scenarios.md#sc-cal-day-no-year) (YearNotPlanned) · [Управляющий календарь сети не меняет](scenarios.md#sc-cal-day-manager) (ActorNotAllowed)

<details class="check-examples op-tables" id="op-tables-calendar-setday"><summary>Транзакция и таблицы · 5</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Календарь сети → Филиал (`clinics`, каждая из списка)

<details><summary><code>calendar</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-calendar "erc-calendar-status")
- [вся таблица](schema.md#t-calendar)

</details>

<details><summary><code>clinic</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-clinic "erc-clinic-status")
- ссылается: [`calendar_id`](schema.md#t-clinic "erc-clinic-calendar_id") → `calendar`
- [вся таблица](schema.md#t-clinic)

</details>

<details><summary><code>calendar_holidays</code> — пишет</summary>

- пишет: [`value`](schema.md#t-calendar_holidays "erc-calendar_holidays-value")
- ссылается: [`calendar_id`](schema.md#t-calendar_holidays "erc-calendar_holidays-calendar_id") → `calendar`
- [вся таблица](schema.md#t-calendar_holidays)

</details>

<details><summary><code>calendar_short_days</code> — пишет</summary>

- пишет: [`value`](schema.md#t-calendar_short_days "erc-calendar_short_days-value")
- ссылается: [`calendar_id`](schema.md#t-calendar_short_days "erc-calendar_short_days-calendar_id") → `calendar`
- [вся таблица](schema.md#t-calendar_short_days)

</details>

<details><summary><code>calendar_moved_workdays</code> — пишет</summary>

- пишет: [`value`](schema.md#t-calendar_moved_workdays "erc-calendar_moved_workdays-value")
- ссылается: [`calendar_id`](schema.md#t-calendar_moved_workdays "erc-calendar_moved_workdays-calendar_id") → `calendar`
- [вся таблица](schema.md#t-calendar_moved_workdays)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 2</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-calendar-setday-guard-yearnotplanned"></a><a id="evidence-calendar-setday-guard-0"></a>**yearPlanned → YearNotPlanned**
  - **Условие выполнено · 11**
    - [День стал праздником — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-day-holiday)
    - [День уже праздник — второй раз не сообщаем](scenarios.md#sc-cal-day-holiday-again)
    - [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-day-holiday-cancelled)
    - [Записи только на другой день — сообщать не о чем](scenarios.md#sc-cal-day-holiday-other-day)
    - [Филиал в этот праздник работает — сообщать не о чем](scenarios.md#sc-cal-day-holiday-working)
    - [Короткий день стал рабочим по переносу](scenarios.md#sc-cal-day-moved)
    - [Перенос отменили — день снова обычный](scenarios.md#sc-cal-day-moved-ordinary)
    - [Праздник отменили](scenarios.md#sc-cal-day-ordinary)
    - [Вчерашний день не меняют](scenarios.md#sc-cal-day-past)
    - [Праздник стал коротким днём](scenarios.md#sc-cal-day-short)
    - [Сегодняшний день ещё можно изменить](scenarios.md#sc-cal-day-today)
  - **Отказ на этом условии · 1**
    - [Дня из незаполненного года не изменить](scenarios.md#sc-cal-day-no-year)
- <a id="evidence-calendar-setday-guard-dayinpast"></a><a id="evidence-calendar-setday-guard-1"></a>**input.day &gt;= date(now) → DayInPast**
  - **Условие выполнено · 10**
    - [День стал праздником — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-day-holiday)
    - [День уже праздник — второй раз не сообщаем](scenarios.md#sc-cal-day-holiday-again)
    - [Запись на этот день отменена — сообщать не о чем](scenarios.md#sc-cal-day-holiday-cancelled)
    - [Записи только на другой день — сообщать не о чем](scenarios.md#sc-cal-day-holiday-other-day)
    - [Филиал в этот праздник работает — сообщать не о чем](scenarios.md#sc-cal-day-holiday-working)
    - [Короткий день стал рабочим по переносу](scenarios.md#sc-cal-day-moved)
    - [Перенос отменили — день снова обычный](scenarios.md#sc-cal-day-moved-ordinary)
    - [Праздник отменили](scenarios.md#sc-cal-day-ordinary)
    - [Праздник стал коротким днём](scenarios.md#sc-cal-day-short)
    - [Сегодняшний день ещё можно изменить](scenarios.md#sc-cal-day-today)
  - **Отказ на этом условии · 1**
    - [Вчерашний день не меняют](scenarios.md#sc-cal-day-past)

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| yearPlanned | 11: [День стал праздником — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-day-holiday); [День уже праздник — второй раз не сообщаем](scenarios.md#sc-cal-day-holiday-again); … | 1: [Дня из незаполненного года не изменить](scenarios.md#sc-cal-day-no-year) |
| input.day &gt;= date(now) | 10: [День стал праздником — записи остались, регистратура получила уведомление](scenarios.md#sc-cal-day-holiday); [День уже праздник — второй раз не сообщаем](scenarios.md#sc-cal-day-holiday-again); … | 1: [Вчерашний день не меняют](scenarios.md#sc-cal-day-past) |

</details>

<a id="calendar-fields"></a>

### 17.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка |  |
| заполненные годы | `years` | список: строка |  |
| праздники | `holidays` | список: дата |  |
| короткие дни | `shortDays` | список: дата |  |
| рабочие по переносу | `movedWorkdays` | список: дата |  |

[↑ к содержанию](#содержание)

<a id="laborder"></a>

## 18. Направление на анализ · `LabOrder`

Направление на анализ, который делает внешняя лаборатория: заявка, её номер там и результат — PDF.

**Хранение** — [`lab_order`](schema.md#t-lab_order)

Статус — `статус`: начальный «ждёт отправки», конечные «лаборатория отказала», «отменено».

<a id="read-laborder"></a>

**Кто видит по id:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети; условие: [свой питомец или персонал филиала](#rule-laborder-cansee). Если условие не выполнено — агрегат как будто не существует (404). **Примеры:** [Врач филиала видит направление](scenarios.md#sc-lab-read-vet) · [Медсестра филиала видит направление](scenarios.md#sc-lab-read-nurse) · [Регистратура филиала видит направление](scenarios.md#sc-lab-read-receptionist) · [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager) · [Администратор сети видит направление](scenarios.md#sc-lab-read-admin) · [Владелец чужого направления не видит](scenarios.md#sc-lab-read-other-owner) (NotFound) · [Владелец видит направление своего питомца](scenarios.md#sc-lab-read-owner) · [Врач другого филиала направления не видит](scenarios.md#sc-lab-read-other-clinic) (NotFound)

<details class="check-examples"><summary>Проверки чтения по id · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-laborder-readguard"></a><a id="evidence-laborder-readguard-0"></a>**canSee → NotFound**
  - **Условие выполнено · 6**
    - [Администратор сети видит направление](scenarios.md#sc-lab-read-admin)
    - [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager)
    - [Медсестра филиала видит направление](scenarios.md#sc-lab-read-nurse)
    - [Владелец видит направление своего питомца](scenarios.md#sc-lab-read-owner)
    - [Регистратура филиала видит направление](scenarios.md#sc-lab-read-receptionist)
    - [Врач филиала видит направление](scenarios.md#sc-lab-read-vet)
  - **Отказ на этом условии · 2**
    - [Врач другого филиала направления не видит](scenarios.md#sc-lab-read-other-clinic)
    - [Владелец чужого направления не видит](scenarios.md#sc-lab-read-other-owner)

</details>

<details class="check-examples"><summary>Исходы условий · 13</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| canSee | 6: [Администратор сети видит направление](scenarios.md#sc-lab-read-admin); [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager); … | 2: [Врач другого филиала направления не видит](scenarios.md#sc-lab-read-other-clinic); [Владелец чужого направления не видит](scenarios.md#sc-lab-read-other-owner) |
| ↳ actor.role == 'Owner' | 2: [Владелец чужого направления не видит](scenarios.md#sc-lab-read-other-owner); [Владелец видит направление своего питомца](scenarios.md#sc-lab-read-owner) | 6: [Администратор сети видит направление](scenarios.md#sc-lab-read-admin); [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager); … |
| ↳ self.ownerId == actor.id | 1: [Владелец видит направление своего питомца](scenarios.md#sc-lab-read-owner) | 1: [Владелец чужого направления не видит](scenarios.md#sc-lab-read-other-owner) |
| ↳ actor.role == 'Admin' \|\| actor.id in clinic.vetIds \|\| actor.id in clinic.nurseIds \|\| actor.id in clinic.receptionistIds \|\| actor.id in clinic.managerIds | 5: [Администратор сети видит направление](scenarios.md#sc-lab-read-admin); [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager); … | 1: [Врач другого филиала направления не видит](scenarios.md#sc-lab-read-other-clinic) |
| ↳ ↳ actor.role == 'Admin' | 1: [Администратор сети видит направление](scenarios.md#sc-lab-read-admin) | 5: [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager); [Медсестра филиала видит направление](scenarios.md#sc-lab-read-nurse); … |
| ↳ ↳ actor.id in clinic.vetIds | 1: [Врач филиала видит направление](scenarios.md#sc-lab-read-vet) | 4: [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager); [Медсестра филиала видит направление](scenarios.md#sc-lab-read-nurse); … |
| ↳ ↳ actor.id in clinic.nurseIds | 1: [Медсестра филиала видит направление](scenarios.md#sc-lab-read-nurse) | 3: [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager); [Врач другого филиала направления не видит](scenarios.md#sc-lab-read-other-clinic); … |
| ↳ ↳ actor.id in clinic.receptionistIds | 1: [Регистратура филиала видит направление](scenarios.md#sc-lab-read-receptionist) | 2: [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager); [Врач другого филиала направления не видит](scenarios.md#sc-lab-read-other-clinic) |
| ↳ ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала видит направление](scenarios.md#sc-lab-read-manager) | 1: [Врач другого филиала направления не видит](scenarios.md#sc-lab-read-other-clinic) |
| self.status in \['Ready', 'Reviewed'\]) == has(self.result) | 27: [Лаборатория приняла заявку и дала номер](scenarios.md#sc-lab-accepted); [Ответ пришёл, когда исход уже считали неизвестным](scenarios.md#sc-lab-accepted-late); … | не требуется |
| self.status in \['Receiving', 'Ready', 'Reviewed'\]) == has(self.resultId) | 27: [Лаборатория приняла заявку и дала номер](scenarios.md#sc-lab-accepted); [Ответ пришёл, когда исход уже считали неизвестным](scenarios.md#sc-lab-accepted-late); … | не требуется |
| self.status == 'Reviewed') == has(self.reviewedAt) | 27: [Лаборатория приняла заявку и дала номер](scenarios.md#sc-lab-accepted); [Ответ пришёл, когда исход уже считали неизвестным](scenarios.md#sc-lab-accepted-late); … | не требуется |
| self.status == 'Rejected') == has(self.rejectReason) | 27: [Лаборатория приняла заявку и дала номер](scenarios.md#sc-lab-accepted); [Ответ пришёл, когда исход уже считали неизвестным](scenarios.md#sc-lab-accepted-late); … | не требуется |

</details>

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="laborder-states"></a>

### 18.1. Статусы

**Создание:** [Приём: Направить на анализ](#orderlabtest) (создаёт другой агрегат) → «ждёт отправки». Объявленный начальный статус (`@initial`) — «ждёт отправки».

```mermaid
stateDiagram-v2
  %% specscript:status LabOrder
  state "ждёт отправки" as Waiting
  state "неизвестно, дошла ли заявка" as Unclear
  state "принято лабораторией" as Accepted
  state "получаем результат" as Receiving
  state "результат готов" as Ready
  state "просмотрен врачом" as Reviewed
  state "лаборатория отказала" as Rejected
  state "отменено" as Cancelled
  [*] --> Waiting: Приём: Направить на анализ
  Waiting --> Accepted: Заявка принята
  Waiting --> Rejected: Лаборатория отказала
  Waiting --> Unclear: Исход неизвестен
  Waiting --> Cancelled: Отменить направление
  Waiting --> Receiving: Пришёл результат
  Unclear --> Accepted: Заявка принята
  Unclear --> Rejected: Лаборатория отказала
  Unclear --> Waiting: Отправить снова
  Unclear --> Cancelled: Отменить направление
  Unclear --> Receiving: Пришёл результат
  Accepted --> Receiving: Пришёл результат
  Receiving --> Ready: Сохранить результат
  Ready --> Reviewed: Отметить просмотр
  Rejected --> [*]
  Cancelled --> [*]
```

<details><summary>Переходы списком</summary>

**Создание**

| Действие | Условие | В статус | Подтверждено |
| --- | --- | --- | --- |
| [Приём: Направить на анализ](#orderlabtest) (создаёт другой агрегат) | — | ждёт отправки | сценариев: 3 · [примеры](#transition-laborder-create-visit-orderlabtest-else) |

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| ждёт отправки | [Заявка принята](#acceptlaborder) (ветка 1) | `статус` ∈ {«ждёт отправки», «неизвестно, дошла ли заявка»} | принято лабораторией | сценариев: 1 · [примеры](#transition-laborder-waiting-acceptlaborder-accepted) |
| ждёт отправки | [Лаборатория отказала](#rejectlaborder) | — | лаборатория отказала | сценариев: 2 · [примеры](#transition-laborder-waiting-rejectlaborder-else) |
| ждёт отправки | [Исход неизвестен](#marklaborderunclear) | — | неизвестно, дошла ли заявка | сценариев: 1 · [примеры](#transition-laborder-waiting-marklaborderunclear-else) |
| ждёт отправки | [Отменить направление](#cancellaborder) | — | отменено | сценариев: 3 · [примеры](#transition-laborder-waiting-cancellaborder-else) |
| ждёт отправки | [Пришёл результат](#receivelabresult) (ветка 1) | `статус` ∈ {«ждёт отправки», «неизвестно, дошла ли заявка», «принято лабораторией»} | получаем результат | сценариев: 1 · [примеры](#transition-laborder-waiting-receivelabresult-receiving) |
| неизвестно, дошла ли заявка | [Заявка принята](#acceptlaborder) (ветка 1) | `статус` ∈ {«ждёт отправки», «неизвестно, дошла ли заявка»} | принято лабораторией | сценариев: 1 · [примеры](#transition-laborder-unclear-acceptlaborder-accepted) |
| неизвестно, дошла ли заявка | [Лаборатория отказала](#rejectlaborder) | — | лаборатория отказала | сценариев: 1 · [примеры](#transition-laborder-unclear-rejectlaborder-else) |
| неизвестно, дошла ли заявка | [Отправить снова](#resendlaborder) | — | ждёт отправки | сценариев: 2 · [примеры](#transition-laborder-unclear-resendlaborder-else) |
| неизвестно, дошла ли заявка | [Отменить направление](#cancellaborder) | — | отменено | сценариев: 1 · [примеры](#transition-laborder-unclear-cancellaborder-else) |
| неизвестно, дошла ли заявка | [Пришёл результат](#receivelabresult) (ветка 1) | `статус` ∈ {«ждёт отправки», «неизвестно, дошла ли заявка», «принято лабораторией»} | получаем результат | сценариев: 1 · [примеры](#transition-laborder-unclear-receivelabresult-receiving) |
| принято лабораторией | [Пришёл результат](#receivelabresult) (ветка 1) | `статус` ∈ {«ждёт отправки», «неизвестно, дошла ли заявка», «принято лабораторией»} | получаем результат | сценариев: 1 · [примеры](#transition-laborder-accepted-receivelabresult-receiving) |
| получаем результат | [Сохранить результат](#savelabresult) | — | результат готов | сценариев: 2 · [примеры](#transition-laborder-receiving-savelabresult-else) |
| результат готов | [Отметить просмотр](#reviewlabresult) | — | просмотрен врачом | сценариев: 1 · [примеры](#transition-laborder-ready-reviewlabresult-else) |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

- <a id="transition-laborder-create-visit-orderlabtest-else"></a><a id="transition-laborder-create-0"></a>Создание → [Приём: Направить на анализ](#orderlabtest) → «ждёт отправки»: [Врач направляет на анализ — он среди услуг приёма](scenarios.md#sc-lab-order): врач; [Направил другой врач филиала — отвечает врач приёма](scenarios.md#sc-lab-order-colleague): врач; [После отказа лаборатории можно направить заново](scenarios.md#sc-lab-order-again): врач
- <a id="transition-laborder-waiting-acceptlaborder-accepted"></a><a id="transition-laborder-0"></a>«ждёт отправки» → [Заявка принята](#acceptlaborder) (ветка 1) → «принято лабораторией»: [Лаборатория приняла заявку и дала номер](scenarios.md#sc-lab-accepted): система
- <a id="transition-laborder-waiting-rejectlaborder-else"></a><a id="transition-laborder-1"></a>«ждёт отправки» → [Лаборатория отказала](#rejectlaborder) → «лаборатория отказала»: [Лаборатория отказала — анализа в услугах нет, врачу приёма сообщение](scenarios.md#sc-lab-rejected): система; [Отказ после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-rejected-invoiced): система
- <a id="transition-laborder-waiting-marklaborderunclear-else"></a><a id="transition-laborder-2"></a>«ждёт отправки» → [Исход неизвестен](#marklaborderunclear) → «неизвестно, дошла ли заявка»: [Связь оборвалась — исход неизвестен, решает врач приёма](scenarios.md#sc-lab-unclear): система
- <a id="transition-laborder-waiting-cancellaborder-else"></a><a id="transition-laborder-3"></a>«ждёт отправки» → [Отменить направление](#cancellaborder) → «отменено»: [До ответа лаборатории направление отменяют — анализа в услугах нет](scenarios.md#sc-lab-cancel): врач; [Управляющий филиала отменяет направление](scenarios.md#sc-lab-cancel-manager): управляющий филиалом; [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced): врач
- <a id="transition-laborder-waiting-receivelabresult-receiving"></a><a id="transition-laborder-4"></a>«ждёт отправки» → [Пришёл результат](#receivelabresult) (ветка 1) → «получаем результат»: [Результат раньше ответа на заявку](scenarios.md#sc-lab-result-first): система
- <a id="transition-laborder-unclear-acceptlaborder-accepted"></a><a id="transition-laborder-5"></a>«неизвестно, дошла ли заявка» → [Заявка принята](#acceptlaborder) (ветка 1) → «принято лабораторией»: [Ответ пришёл, когда исход уже считали неизвестным](scenarios.md#sc-lab-accepted-late): система
- <a id="transition-laborder-unclear-rejectlaborder-else"></a><a id="transition-laborder-6"></a>«неизвестно, дошла ли заявка» → [Лаборатория отказала](#rejectlaborder) → «лаборатория отказала»: [Отказ пришёл, когда исход считали неизвестным](scenarios.md#sc-lab-rejected-unclear): система
- <a id="transition-laborder-unclear-resendlaborder-else"></a><a id="transition-laborder-7"></a>«неизвестно, дошла ли заявка» → [Отправить снова](#resendlaborder) → «ждёт отправки»: [Врач приёма отправляет снова](scenarios.md#sc-lab-resend-vet): врач; [Управляющий филиала отправляет снова](scenarios.md#sc-lab-resend-manager): управляющий филиалом
- <a id="transition-laborder-unclear-cancellaborder-else"></a><a id="transition-laborder-8"></a>«неизвестно, дошла ли заявка» → [Отменить направление](#cancellaborder) → «отменено»: [Отменить можно и при неизвестном исходе](scenarios.md#sc-lab-cancel-unclear): врач
- <a id="transition-laborder-unclear-receivelabresult-receiving"></a><a id="transition-laborder-9"></a>«неизвестно, дошла ли заявка» → [Пришёл результат](#receivelabresult) (ветка 1) → «получаем результат»: [Результат, когда исход заявки неизвестен](scenarios.md#sc-lab-result-unclear): система
- <a id="transition-laborder-accepted-receivelabresult-receiving"></a><a id="transition-laborder-10"></a>«принято лабораторией» → [Пришёл результат](#receivelabresult) (ветка 1) → «получаем результат»: [Лаборатория сообщила о результате — сервис забирает файл](scenarios.md#sc-lab-result-arrived): система
- <a id="transition-laborder-receiving-savelabresult-else"></a><a id="transition-laborder-11"></a>«получаем результат» → [Сохранить результат](#savelabresult) → «результат готов»: [Файл получен — врачу приёма сообщение, владельцу ещё нет](scenarios.md#sc-lab-result): система; [Результат после завершения приёма](scenarios.md#sc-lab-result-completed-visit): система
- <a id="transition-laborder-ready-reviewlabresult-else"></a><a id="transition-laborder-12"></a>«результат готов» → [Отметить просмотр](#reviewlabresult) → «просмотрен врачом»: [Врач филиала посмотрел результат — владельцу сообщение](scenarios.md#sc-lab-review): врач

</details>

<a id="laborder-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «ждёт отправки»; [Приём: Направить на анализ](#orderlabtest) (создаёт другой агрегат — если достижим его исходный статус).
- От создания достижимы все статусы: «ждёт отправки», «неизвестно, дошла ли заявка», «принято лабораторией», «получаем результат», «результат готов», «просмотрен врачом», «лаборатория отказала», «отменено».
- Замкнутая группа «принято лабораторией», «получаем результат», «результат готов», «просмотрен врачом» — из неё нет выхода в конечный статус; путь до неё: «ждёт отправки» → «принято лабораторией».
- Условия зависят от данных и разобраны не полностью у [Приём: Направить на анализ](#orderlabtest), [Заявка принята](#acceptlaborder), [Отправить снова](#resendlaborder), [Отменить направление](#cancellaborder), [Пришёл результат](#receivelabresult), [Отметить просмотр](#reviewlabresult): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="laborder-matrix"></a>

### 18.2. Что можно в каждом статусе

| Статус | [Заявка принята](#acceptlaborder) | [Лаборатория отказала](#rejectlaborder) | [Исход неизвестен](#marklaborderunclear) | [Отправить снова](#resendlaborder) | [Отменить направление](#cancellaborder) | [Пришёл результат](#receivelabresult) | [Сохранить результат](#savelabresult) | [Отметить просмотр](#reviewlabresult) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ждёт отправки | → принято лабораторией | → лаборатория отказала | → неизвестно, дошла ли заявка | ✗ OrderNotUnclear (по умолчанию) | → отменено | → получаем результат | ✗ ResultNotExpected (по умолчанию) | ✗ ResultNotReady (по умолчанию) |
| неизвестно, дошла ли заявка | → принято лабораторией | → лаборатория отказала | ✗ OrderNotWaiting (по умолчанию) | → ждёт отправки | → отменено | → получаем результат | ✗ ResultNotExpected (по умолчанию) | ✗ ResultNotReady (по умолчанию) |
| принято лабораторией | ✗ OrderNotWaiting | ✗ OrderNotWaiting (по умолчанию) | ✗ OrderNotWaiting (по умолчанию) | ✗ OrderNotUnclear (по умолчанию) | ✗ OrderAccepted (по умолчанию) | → получаем результат | ✗ ResultNotExpected (по умолчанию) | ✗ ResultNotReady (по умолчанию) |
| получаем результат | ✓ | ✗ OrderNotWaiting (по умолчанию) | ✗ OrderNotWaiting (по умолчанию) | ✗ OrderNotUnclear (по умолчанию) | ✗ OrderAccepted (по умолчанию) | ✓ | → результат готов | ✗ ResultNotReady (по умолчанию) |
| результат готов | ✓ | ✗ OrderNotWaiting (по умолчанию) | ✗ OrderNotWaiting (по умолчанию) | ✗ OrderNotUnclear (по умолчанию) | ✗ OrderAccepted (по умолчанию) | ✓ | ✗ ResultNotExpected (по умолчанию) | → просмотрен врачом |
| просмотрен врачом | ✓ | ✗ OrderNotWaiting (по умолчанию) | ✗ OrderNotWaiting (по умолчанию) | ✗ OrderNotUnclear (по умолчанию) | ✗ OrderAccepted (по умолчанию) | ✓ | ✗ ResultNotExpected (по умолчанию) | ✗ AlreadyReviewed |
| лаборатория отказала | ✗ OrderRejected | ✗ OrderRejected | ✗ OrderRejected | ✗ OrderNotUnclear (по умолчанию) | ✗ OrderRejected | ✗ OrderRejected | ✗ ResultNotExpected (по умолчанию) | ✗ OrderRejected |
| отменено | ✗ OrderCancelled | ✗ OrderCancelled | ✗ OrderCancelled | ✗ OrderNotUnclear (по умолчанию) | ✗ OrderCancelled | ✗ OrderCancelled | ✗ ResultNotExpected (по умолчанию) | ✗ OrderCancelled |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="laborder-rules"></a>

### 18.3. Правила

Именованные условия: в проверках и вариантах команд — по названию.

| Правило | В коде | Условие | Где применяется |
| --- | --- | --- | --- |
| <a id="rule-laborder-clinicvet"></a>врач филиала | `clinicVet` | **тот, кто выполняет** ∈ `филиал.врачи` | [Отметить просмотр](#reviewlabresult) |
| <a id="rule-laborder-ordervet"></a>врач приёма или управляющий филиала | `orderVet` | **тот, кто выполняет** = `врач приёма` **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [Отправить снова](#resendlaborder), [Отменить направление](#cancellaborder) |
| <a id="rule-laborder-cansee"></a>свой питомец или персонал филиала | `canSee` | если **роль того, кто выполняет** = «владелец питомца», то `владелец` = **тот, кто выполняет**, иначе (((**роль того, кто выполняет** = «администратор сети» **или** **тот, кто выполняет** ∈ `филиал.врачи`) **или** **тот, кто выполняет** ∈ `филиал.медсёстры`) **или** **тот, кто выполняет** ∈ `филиал.администраторы регистратуры`) **или** **тот, кто выполняет** ∈ `филиал.управляющие` | [Анализы приёма](#labordersofvisit), [Направление с результатом](#laborderwithresult), [кто видит по id](#read-laborder) |
| <a id="rule-laborder-visitopen"></a>приём ещё идёт | `visitOpen` | `приём.статус` = «идёт» | [Лаборатория отказала](#rejectlaborder), [Отменить направление](#cancellaborder) |

<a id="laborder-commands"></a>

### 18.4. Команды

<a id="acceptlaborder"></a>

#### Заявка принята · `AcceptLabOrder`

Лаборатория приняла заявку. Результат мог прийти раньше этого ответа — тогда записывается только номер.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** только код проекта: по HTTP, сообщением, таймером и другими командами не вызывается.
- **Параметры:** *labNumber* (строка).
- **Когда:** «ждёт отправки», «неизвестно, дошла ли заявка», «получаем результат», «результат готов», «просмотрен врачом».
- **Отказ по статусу:** «принято лабораторией» — [OrderNotWaiting](#ordernotwaiting); «отменено» — [OrderCancelled](#ordercancelled); «лаборатория отказала» — [OrderRejected](#orderrejected).
- **Варианты** (первый подходящий):
   1. если `статус` ∈ {«ждёт отправки», «неизвестно, дошла ли заявка»} → «принято лабораторией»: `номер в лаборатории` ← *labNumber*; `почему исход неизвестен` ← нет значения
   2. иначе → статус не меняется: `номер в лаборатории` ← *labNumber*
- **Где это видно:**
   - переходы: [ждёт отправки → принято лабораторией](#laborder-states "fsm-LabOrder-edge-0"), [неизвестно, дошла ли заявка → принято лабораторией](#laborder-states "fsm-LabOrder-edge-5")
   - колонки: [`lab_order.lab_number`](schema.md#t-lab_order "erc-lab_order-lab_number"), [`lab_order.unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason"), [`lab_order.status`](schema.md#t-lab_order "erc-lab_order-status")
- **Примеры:** [Лаборатория приняла заявку и дала номер](scenarios.md#sc-lab-accepted) · [Ответ пришёл, когда исход уже считали неизвестным](scenarios.md#sc-lab-accepted-late) · [Ответ на заявку после результата — записан только номер](scenarios.md#sc-lab-result-then-accepted) · [Ответ на заявку после просмотра результата](scenarios.md#sc-lab-result-reviewed-accepted) · [Ответ на заявку, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-accepted)
- **Отказы:** [Второй ответ о приёме заявки](scenarios.md#sc-lab-accepted-twice) (OrderNotWaiting) · [Лаборатория приняла заявку, а направление уже отменили](scenarios.md#sc-lab-accepted-cancelled) (OrderCancelled) · [Приём заявки после отказа](scenarios.md#sc-lab-accepted-rejected) (OrderRejected)

<details class="check-examples op-tables" id="op-tables-laborder-acceptlaborder"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Направление на анализ

<details><summary><code>lab_order</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`lab_number`](schema.md#t-lab_order "erc-lab_order-lab_number"), [`unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason")
- [вся таблица](schema.md#t-lab_order)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| self.status in \['Waiting', 'Unclear'\] | 2: [Лаборатория приняла заявку и дала номер](scenarios.md#sc-lab-accepted); [Ответ пришёл, когда исход уже считали неизвестным](scenarios.md#sc-lab-accepted-late) | 3: [Ответ на заявку, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-accepted); [Ответ на заявку после просмотра результата](scenarios.md#sc-lab-result-reviewed-accepted); … |
| иначе | 3: [Ответ на заявку, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-accepted); [Ответ на заявку после просмотра результата](scenarios.md#sc-lab-result-reviewed-accepted); … | не требуется |

</details>

<a id="rejectlaborder"></a>

#### Лаборатория отказала · `RejectLabOrder`

Лаборатория отказала: анализ убирается из услуг, пока приём идёт; выставленный счёт не меняется.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** только код проекта: по HTTP, сообщением, таймером и другими командами не вызывается.
- **Параметры:** *reason* (строка).
- **Когда:** «ждёт отправки», «неизвестно, дошла ли заявка» → «лаборатория отказала».
- **Отказ по статусу:** «отменено» — [OrderCancelled](#ordercancelled); «лаборатория отказала» — [OrderRejected](#orderrejected); в остальных статусах — [OrderNotWaiting](#ordernotwaiting).
- **Меняет:** `причина отказа` ← *reason*; `почему исход неизвестен` ← нет значения; вызывает: [Убрать анализ](#droplabtest) — если [приём ещё идёт](#rule-laborder-visitopen).
- **События:** [Лаборатория отказала](#laborderrejected).
- **Где это видно:**
   - переходы: [ждёт отправки → лаборатория отказала](#laborder-states "fsm-LabOrder-edge-1"), [неизвестно, дошла ли заявка → лаборатория отказала](#laborder-states "fsm-LabOrder-edge-6")
   - колонки: [`lab_order.reject_reason`](schema.md#t-lab_order "erc-lab_order-reject_reason"), [`lab_order.unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason"), [`lab_order.status`](schema.md#t-lab_order "erc-lab_order-status")
- **Примеры:** [Лаборатория отказала — анализа в услугах нет, врачу приёма сообщение](scenarios.md#sc-lab-rejected) · [Отказ пришёл, когда исход считали неизвестным](scenarios.md#sc-lab-rejected-unclear) · [Отказ после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-rejected-invoiced)
- **Отказы:** [Отказ после того, как заявку приняли](scenarios.md#sc-lab-rejected-accepted) (OrderNotWaiting) · [Отказ по отменённому направлению](scenarios.md#sc-lab-rejected-cancelled) (OrderCancelled) · [Второй отказ](scenarios.md#sc-lab-rejected-twice) (OrderRejected)

<details class="check-examples op-tables" id="op-tables-laborder-rejectlaborder"><summary>Транзакция и таблицы · 3</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Направление на анализ → Приём (`visit`)

<details><summary><code>lab_order</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`reject_reason`](schema.md#t-lab_order "erc-lab_order-reject_reason"), [`unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason")
- ссылается: [`visit_id`](schema.md#t-lab_order "erc-lab_order-visit_id") → `visit`
- [вся таблица](schema.md#t-lab_order)

</details>

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_service_codes</code> — пишет</summary>

- пишет: [`value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- ссылается: [`visit_id`](schema.md#t-visit_service_codes "erc-visit_service_codes-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_service_codes)

</details>

</details>

<a id="marklaborderunclear"></a>

#### Исход неизвестен · `MarkLabOrderUnclear`

Связь оборвалась после отправки: сама заявка не повторяется, решает человек.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** только код проекта: по HTTP, сообщением, таймером и другими командами не вызывается.
- **Параметры:** *reason* (строка).
- **Когда:** «ждёт отправки» → «неизвестно, дошла ли заявка».
- **Отказ по статусу:** «отменено» — [OrderCancelled](#ordercancelled); «лаборатория отказала» — [OrderRejected](#orderrejected); в остальных статусах — [OrderNotWaiting](#ordernotwaiting).
- **Меняет:** `почему исход неизвестен` ← *reason*.
- **События:** [Неизвестно, дошла ли заявка](#laborderunclear).
- **Где это видно:**
   - переходы: [ждёт отправки → неизвестно, дошла ли заявка](#laborder-states "fsm-LabOrder-edge-2")
   - колонки: [`lab_order.unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason"), [`lab_order.status`](schema.md#t-lab_order "erc-lab_order-status")
- **Примеры:** [Связь оборвалась — исход неизвестен, решает врач приёма](scenarios.md#sc-lab-unclear)
- **Отказы:** [Исход уже известен](scenarios.md#sc-lab-unclear-answered) (OrderNotWaiting) · [Связь оборвалась, а направление отменили](scenarios.md#sc-lab-unclear-cancelled) (OrderCancelled) · [Связь оборвалась после отказа](scenarios.md#sc-lab-unclear-rejected) (OrderRejected)

<details class="check-examples op-tables" id="op-tables-laborder-marklaborderunclear"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Направление на анализ

<details><summary><code>lab_order</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason")
- [вся таблица](schema.md#t-lab_order)

</details>

</details>

<a id="resendlaborder"></a>

#### Отправить снова · `ResendLabOrder`

- **Кто:** врач, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/lab-orders/{id}/resend`](api.md#op-resendlaborder).
- **Когда:** «неизвестно, дошла ли заявка» → «ждёт отправки».
- **Отказ по статусу:** в остальных статусах — [OrderNotUnclear](#ordernotunclear).
- **Проверки:**
   1. [врач приёма или управляющий филиала](#rule-laborder-ordervet) — иначе [NotOrderVet](#notordervet) · [Сценарии](#evidence-laborder-resendlaborder-guard-notordervet)
- **Меняет:** `отправить с` ← now; `почему исход неизвестен` ← нет значения.
- **Где это видно:**
   - переходы: [неизвестно, дошла ли заявка → ждёт отправки](#laborder-states "fsm-LabOrder-edge-7")
   - колонки: [`lab_order.submitted_at`](schema.md#t-lab_order "erc-lab_order-submitted_at"), [`lab_order.unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason"), [`lab_order.status`](schema.md#t-lab_order "erc-lab_order-status")
- **Примеры:** [Врач приёма отправляет снова](scenarios.md#sc-lab-resend-vet) · [Управляющий филиала отправляет снова](scenarios.md#sc-lab-resend-manager)
- **Отказы:** [Другой врач филиала снова не отправит](scenarios.md#sc-lab-resend-other-vet) (NotOrderVet) · [Управляющий другого филиала снова не отправит](scenarios.md#sc-lab-resend-other-manager) (NotOrderVet) · [Принятую заявку снова не отправить](scenarios.md#sc-lab-resend-accepted) (OrderNotUnclear) · [Отменённую заявку снова не отправить](scenarios.md#sc-lab-resend-cancelled) (OrderNotUnclear) · [После отказа направляют заново, а не отправляют снова](scenarios.md#sc-lab-resend-rejected) (OrderNotUnclear)

<details class="check-examples op-tables" id="op-tables-laborder-resendlaborder"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Направление на анализ

<details><summary><code>lab_order</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`submitted_at`](schema.md#t-lab_order "erc-lab_order-submitted_at"), [`unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason")
- [вся таблица](schema.md#t-lab_order)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-laborder-resendlaborder-guard-notordervet"></a><a id="evidence-laborder-resendlaborder-guard-0"></a>**orderVet → NotOrderVet**
  - **Условие выполнено · 2**
    - [Управляющий филиала отправляет снова](scenarios.md#sc-lab-resend-manager)
    - [Врач приёма отправляет снова](scenarios.md#sc-lab-resend-vet)
  - **Отказ на этом условии · 2**
    - [Управляющий другого филиала снова не отправит](scenarios.md#sc-lab-resend-other-manager)
    - [Другой врач филиала снова не отправит](scenarios.md#sc-lab-resend-other-vet)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| orderVet | 2: [Управляющий филиала отправляет снова](scenarios.md#sc-lab-resend-manager); [Врач приёма отправляет снова](scenarios.md#sc-lab-resend-vet) | 2: [Управляющий другого филиала снова не отправит](scenarios.md#sc-lab-resend-other-manager); [Другой врач филиала снова не отправит](scenarios.md#sc-lab-resend-other-vet) |
| ↳ actor.id == self.vetId | 1: [Врач приёма отправляет снова](scenarios.md#sc-lab-resend-vet) | 3: [Управляющий филиала отправляет снова](scenarios.md#sc-lab-resend-manager); [Управляющий другого филиала снова не отправит](scenarios.md#sc-lab-resend-other-manager); … |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала отправляет снова](scenarios.md#sc-lab-resend-manager) | 2: [Управляющий другого филиала снова не отправит](scenarios.md#sc-lab-resend-other-manager); [Другой врач филиала снова не отправит](scenarios.md#sc-lab-resend-other-vet) |

</details>

<a id="cancellaborder"></a>

#### Отменить направление · `CancelLabOrder`

Отменить, пока лаборатория не приняла заявку: анализ убирается из услуг. Лаборатории об отмене сервис не сообщает.

- **Кто:** врач, управляющий филиалом.
- **Откуда вызывается:** HTTP: [`POST /api/v1/lab-orders/{id}/cancel`](api.md#op-cancellaborder).
- **Когда:** «ждёт отправки», «неизвестно, дошла ли заявка» → «отменено».
- **Отказ по статусу:** «отменено» — [OrderCancelled](#ordercancelled); «лаборатория отказала» — [OrderRejected](#orderrejected); в остальных статусах — [OrderAccepted](#orderaccepted).
- **Проверки:**
   1. [врач приёма или управляющий филиала](#rule-laborder-ordervet) — иначе [NotOrderVet](#notordervet) · [Сценарии](#evidence-laborder-cancellaborder-guard-notordervet)
- **Меняет:** `почему исход неизвестен` ← нет значения; вызывает: [Убрать анализ](#droplabtest) — если [приём ещё идёт](#rule-laborder-visitopen).
- **Где это видно:**
   - переходы: [ждёт отправки → отменено](#laborder-states "fsm-LabOrder-edge-3"), [неизвестно, дошла ли заявка → отменено](#laborder-states "fsm-LabOrder-edge-8")
   - колонки: [`lab_order.unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason"), [`lab_order.status`](schema.md#t-lab_order "erc-lab_order-status")
- **Примеры:** [До ответа лаборатории направление отменяют — анализа в услугах нет](scenarios.md#sc-lab-cancel) · [Управляющий филиала отменяет направление](scenarios.md#sc-lab-cancel-manager) · [Отменить можно и при неизвестном исходе](scenarios.md#sc-lab-cancel-unclear) · [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced)
- **Отказы:** [Другой врач филиала направление не отменит](scenarios.md#sc-lab-cancel-other-vet) (NotOrderVet) · [Принятое лабораторией не отменить](scenarios.md#sc-lab-cancel-accepted) (OrderAccepted) · [Направление уже отменено](scenarios.md#sc-lab-cancel-twice) (OrderCancelled) · [После отказа лаборатории отменять нечего](scenarios.md#sc-lab-cancel-rejected) (OrderRejected)

<details class="check-examples op-tables" id="op-tables-laborder-cancellaborder"><summary>Транзакция и таблицы · 4</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Направление на анализ → Приём (`visit`)

<details><summary><code>lab_order</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason")
- ссылается: [`visit_id`](schema.md#t-lab_order "erc-lab_order-visit_id") → `visit`
- [вся таблица](schema.md#t-lab_order)

</details>

<details><summary><code>visit</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-visit "erc-visit-status")
- [вся таблица](schema.md#t-visit)

</details>

<details><summary><code>visit_service_codes</code> — пишет</summary>

- пишет: [`value`](schema.md#t-visit_service_codes "erc-visit_service_codes-value")
- ссылается: [`visit_id`](schema.md#t-visit_service_codes "erc-visit_service_codes-visit_id") → `visit`
- [вся таблица](schema.md#t-visit_service_codes)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-laborder-cancellaborder-guard-notordervet"></a><a id="evidence-laborder-cancellaborder-guard-0"></a>**orderVet → NotOrderVet**
  - **Условие выполнено · 4**
    - [До ответа лаборатории направление отменяют — анализа в услугах нет](scenarios.md#sc-lab-cancel)
    - [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced)
    - [Управляющий филиала отменяет направление](scenarios.md#sc-lab-cancel-manager)
    - [Отменить можно и при неизвестном исходе](scenarios.md#sc-lab-cancel-unclear)
  - **Отказ на этом условии · 1**
    - [Другой врач филиала направление не отменит](scenarios.md#sc-lab-cancel-other-vet)

</details>

<details class="check-examples"><summary>Исходы условий · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| orderVet | 4: [До ответа лаборатории направление отменяют — анализа в услугах нет](scenarios.md#sc-lab-cancel); [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced); … | 1: [Другой врач филиала направление не отменит](scenarios.md#sc-lab-cancel-other-vet) |
| ↳ actor.id == self.vetId | 3: [До ответа лаборатории направление отменяют — анализа в услугах нет](scenarios.md#sc-lab-cancel); [Отмена после выставления счёта — счёт и услуги прежние](scenarios.md#sc-lab-cancel-invoiced); … | 2: [Управляющий филиала отменяет направление](scenarios.md#sc-lab-cancel-manager); [Другой врач филиала направление не отменит](scenarios.md#sc-lab-cancel-other-vet) |
| ↳ actor.id in clinic.managerIds | 1: [Управляющий филиала отменяет направление](scenarios.md#sc-lab-cancel-manager) | 1: [Другой врач филиала направление не отменит](scenarios.md#sc-lab-cancel-other-vet) |

</details>

<a id="receivelabresult"></a>

#### Пришёл результат · `ReceiveLabResult`

Лаборатория сообщила, что результат готов: сервис забирает файл. То же сообщение ещё раз ничего не меняет.

- **Кто:** система.
- **Откуда вызывается:** сообщение темы `lab.results` (группа `vetclinic`, сообщение `LabResultArrived`, отказы — в `lab.results.vetclinic-errors`).
- **Параметры:** *resultId* (строка).
- **Когда:** «ждёт отправки», «неизвестно, дошла ли заявка», «принято лабораторией», «получаем результат», «результат готов», «просмотрен врачом».
- **Отказ по статусу:** «отменено» — [OrderCancelled](#ordercancelled); «лаборатория отказала» — [OrderRejected](#orderrejected).
- **Проверки:**
   1. `номер результата` не указан **или** `номер результата` = *resultId* — иначе [ResultAlreadyReceived](#resultalreadyreceived) · [Сценарии](#evidence-laborder-receivelabresult-guard-resultalreadyreceived)
- **Варианты** (первый подходящий):
   1. если `статус` ∈ {«ждёт отправки», «неизвестно, дошла ли заявка», «принято лабораторией»} → «получаем результат»: `номер результата` ← *resultId*; `почему исход неизвестен` ← нет значения
   2. иначе → статус не меняется
- **Где это видно:**
   - переходы: [ждёт отправки → получаем результат](#laborder-states "fsm-LabOrder-edge-4"), [неизвестно, дошла ли заявка → получаем результат](#laborder-states "fsm-LabOrder-edge-9"), [принято лабораторией → получаем результат](#laborder-states "fsm-LabOrder-edge-10")
   - колонки: [`lab_order.result_id`](schema.md#t-lab_order "erc-lab_order-result_id"), [`lab_order.unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason"), [`lab_order.status`](schema.md#t-lab_order "erc-lab_order-status")
   - код вне модели (указан в `profile.yaml`): `go/impl/lab.go` — забирает PDF у лаборатории; не вышло — повторяет, пока не получит
- **Примеры:** [Лаборатория сообщила о результате — сервис забирает файл](scenarios.md#sc-lab-result-arrived) · [Результат раньше ответа на заявку](scenarios.md#sc-lab-result-first) · [Результат, когда исход заявки неизвестен](scenarios.md#sc-lab-result-unclear) · [То же сообщение второй раз ничего не меняет](scenarios.md#sc-lab-result-twice) · [То же сообщение после просмотра результата](scenarios.md#sc-lab-result-reviewed-twice) · [То же сообщение, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-twice)
- **Отказы:** [Другой результат по тому же направлению](scenarios.md#sc-lab-result-other) (ResultAlreadyReceived) · [Результат по отменённому направлению](scenarios.md#sc-lab-result-cancelled) (OrderCancelled) · [Результат после отказа лаборатории](scenarios.md#sc-lab-result-rejected) (OrderRejected)

<details class="check-examples op-tables" id="op-tables-laborder-receivelabresult"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Направление на анализ

<details><summary><code>lab_order</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`result_id`](schema.md#t-lab_order "erc-lab_order-result_id"), [`unclear_reason`](schema.md#t-lab_order "erc-lab_order-unclear_reason")
- [вся таблица](schema.md#t-lab_order)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-laborder-receivelabresult-guard-resultalreadyreceived"></a><a id="evidence-laborder-receivelabresult-guard-0"></a>**\!has(self.resultId) \|\| self.resultId == input.resultId → ResultAlreadyReceived**
  - **Условие выполнено · 6**
    - [Лаборатория сообщила о результате — сервис забирает файл](scenarios.md#sc-lab-result-arrived)
    - [То же сообщение, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-twice)
    - [Результат раньше ответа на заявку](scenarios.md#sc-lab-result-first)
    - [То же сообщение после просмотра результата](scenarios.md#sc-lab-result-reviewed-twice)
    - [То же сообщение второй раз ничего не меняет](scenarios.md#sc-lab-result-twice)
    - [Результат, когда исход заявки неизвестен](scenarios.md#sc-lab-result-unclear)
  - **Отказ на этом условии · 1**
    - [Другой результат по тому же направлению](scenarios.md#sc-lab-result-other)

</details>

<details class="check-examples"><summary>Исходы условий · 6</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(self.resultId) \|\| self.resultId == input.resultId | 6: [Лаборатория сообщила о результате — сервис забирает файл](scenarios.md#sc-lab-result-arrived); [То же сообщение, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-twice); … | 1: [Другой результат по тому же направлению](scenarios.md#sc-lab-result-other) |
| ↳ \!has(self.resultId) | 3: [Лаборатория сообщила о результате — сервис забирает файл](scenarios.md#sc-lab-result-arrived); [Результат раньше ответа на заявку](scenarios.md#sc-lab-result-first); … | 4: [То же сообщение, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-twice); [Другой результат по тому же направлению](scenarios.md#sc-lab-result-other); … |
| ↳ ↳ has(self.resultId) | 4: [То же сообщение, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-twice); [Другой результат по тому же направлению](scenarios.md#sc-lab-result-other); … | 3: [Лаборатория сообщила о результате — сервис забирает файл](scenarios.md#sc-lab-result-arrived); [Результат раньше ответа на заявку](scenarios.md#sc-lab-result-first); … |
| ↳ self.resultId == input.resultId | 3: [То же сообщение, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-twice); [То же сообщение после просмотра результата](scenarios.md#sc-lab-result-reviewed-twice); … | 1: [Другой результат по тому же направлению](scenarios.md#sc-lab-result-other) |
| self.status in \['Waiting', 'Unclear', 'Accepted'\] | 3: [Лаборатория сообщила о результате — сервис забирает файл](scenarios.md#sc-lab-result-arrived); [Результат раньше ответа на заявку](scenarios.md#sc-lab-result-first); … | 3: [То же сообщение, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-twice); [То же сообщение после просмотра результата](scenarios.md#sc-lab-result-reviewed-twice); … |
| иначе | 3: [То же сообщение, пока сервис забирает файл](scenarios.md#sc-lab-result-arriving-twice); [То же сообщение после просмотра результата](scenarios.md#sc-lab-result-reviewed-twice); … | не требуется |

</details>

<a id="savelabresult"></a>

#### Сохранить результат · `SaveLabResult`

Файл результата получен и сохранён.

- **Кто:** система (только из других команд).
- **Откуда вызывается:** только код проекта: по HTTP, сообщением, таймером и другими командами не вызывается.
- **Параметры:** *файл* (строка), *имя файла* (строка), *вид* (строка), *размер* (целое).
- **Когда:** «получаем результат» → «результат готов».
- **Отказ по статусу:** в остальных статусах — [ResultNotExpected](#resultnotexpected).
- **Меняет:** `результат` ← {fileId: *файл*, fileName: *имя файла*, contentType: *вид*, size: *размер*, addedAt: now}.
- **События:** [Результат анализа готов](#labresultready).
- **Где это видно:**
   - переходы: [получаем результат → результат готов](#laborder-states "fsm-LabOrder-edge-11")
   - колонки: [`lab_order.result_file_id`](schema.md#t-lab_order "erc-lab_order-result_file_id"), [`lab_order.result_file_name`](schema.md#t-lab_order "erc-lab_order-result_file_name"), [`lab_order.result_content_type`](schema.md#t-lab_order "erc-lab_order-result_content_type"), [`lab_order.result_size`](schema.md#t-lab_order "erc-lab_order-result_size"), [`lab_order.result_added_at`](schema.md#t-lab_order "erc-lab_order-result_added_at"), [`lab_order.status`](schema.md#t-lab_order "erc-lab_order-status")
- **Примеры:** [Файл получен — врачу приёма сообщение, владельцу ещё нет](scenarios.md#sc-lab-result) · [Результат после завершения приёма](scenarios.md#sc-lab-result-completed-visit)
- **Отказы:** [Файл результата уже сохранён](scenarios.md#sc-lab-save-twice) (ResultNotExpected) · [Файл по направлению, которому отказали](scenarios.md#sc-lab-save-rejected) (ResultNotExpected) · [Файл по отменённому направлению](scenarios.md#sc-lab-save-cancelled) (ResultNotExpected)

<details class="check-examples op-tables" id="op-tables-laborder-savelabresult"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Направление на анализ

<details><summary><code>lab_order</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`result_file_id`](schema.md#t-lab_order "erc-lab_order-result_file_id"), [`result_file_name`](schema.md#t-lab_order "erc-lab_order-result_file_name"), [`result_content_type`](schema.md#t-lab_order "erc-lab_order-result_content_type"), [`result_size`](schema.md#t-lab_order "erc-lab_order-result_size"), [`result_added_at`](schema.md#t-lab_order "erc-lab_order-result_added_at")
- [вся таблица](schema.md#t-lab_order)

</details>

</details>

<a id="reviewlabresult"></a>

#### Отметить просмотр · `ReviewLabResult`

Врач посмотрел результат: теперь его видит владелец.

- **Кто:** врач.
- **Откуда вызывается:** HTTP: [`POST /api/v1/lab-orders/{id}/review-lab-result`](api.md#op-reviewlabresult).
- **Когда:** «результат готов» → «просмотрен врачом».
- **Отказ по статусу:** «просмотрен врачом» — [AlreadyReviewed](#alreadyreviewed); «отменено» — [OrderCancelled](#ordercancelled); «лаборатория отказала» — [OrderRejected](#orderrejected); в остальных статусах — [ResultNotReady](#resultnotready).
- **Проверки:**
   1. [врач филиала](#rule-laborder-clinicvet) — иначе [NotClinicVet](#notclinicvet) · [Сценарии](#evidence-laborder-reviewlabresult-guard-notclinicvet)
- **Меняет:** `просмотрел` ← **тот, кто выполняет**; `просмотрен` ← now.
- **События:** [Врач посмотрел результат](#labresultreviewed).
- **Где это видно:**
   - переходы: [результат готов → просмотрен врачом](#laborder-states "fsm-LabOrder-edge-12")
   - колонки: [`lab_order.reviewed_by`](schema.md#t-lab_order "erc-lab_order-reviewed_by"), [`lab_order.reviewed_at`](schema.md#t-lab_order "erc-lab_order-reviewed_at"), [`lab_order.status`](schema.md#t-lab_order "erc-lab_order-status")
- **Примеры:** [Врач филиала посмотрел результат — владельцу сообщение](scenarios.md#sc-lab-review)
- **Отказы:** [Врач другого филиала просмотр не отметит](scenarios.md#sc-lab-review-other-clinic) (NotClinicVet) · [Медсестра просмотр не отмечает](scenarios.md#sc-lab-review-nurse) (ActorNotAllowed) · [Результата ещё нет](scenarios.md#sc-lab-review-early) (ResultNotReady) · [Просмотр уже отмечен](scenarios.md#sc-lab-review-twice) (AlreadyReviewed) · [Направление отменено — смотреть нечего](scenarios.md#sc-lab-review-cancelled) (OrderCancelled) · [Лаборатория отказала — смотреть нечего](scenarios.md#sc-lab-review-rejected) (OrderRejected)

<details class="check-examples op-tables" id="op-tables-laborder-reviewlabresult"><summary>Транзакция и таблицы · 2</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Направление на анализ

<details><summary><code>lab_order</code> — запирает, пишет</summary>

- пишет: [`status`](schema.md#t-lab_order "erc-lab_order-status"), [`reviewed_by`](schema.md#t-lab_order "erc-lab_order-reviewed_by"), [`reviewed_at`](schema.md#t-lab_order "erc-lab_order-reviewed_at")
- [вся таблица](schema.md#t-lab_order)

</details>

<details><summary><code>clinic_staff</code> — читает без блокировки</summary>

- читает без блокировки: [`staff_id`](schema.md#t-clinic_staff "erc-clinic_staff-staff_id")
- [вся таблица](schema.md#t-clinic_staff)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-laborder-reviewlabresult-guard-notclinicvet"></a><a id="evidence-laborder-reviewlabresult-guard-0"></a>**clinicVet → NotClinicVet**
  - **Условие выполнено · 1**
    - [Врач филиала посмотрел результат — владельцу сообщение](scenarios.md#sc-lab-review)
  - **Отказ на этом условии · 1**
    - [Врач другого филиала просмотр не отметит](scenarios.md#sc-lab-review-other-clinic)

</details>

<details class="check-examples"><summary>Исходы условий · 1</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| clinicVet | 1: [Врач филиала посмотрел результат — владельцу сообщение](scenarios.md#sc-lab-review) | 1: [Врач другого филиала просмотр не отметит](scenarios.md#sc-lab-review-other-clinic) |

</details>

<a id="laborder-views"></a>

### 18.5. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="labordersofvisit"></a>

#### Анализы приёма · `LabOrdersOfVisit`

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Параметры:** *visitId* (строка).
- **Показывает:** направление на анализ, где `приём` = *visitId* **и** [свой питомец или персонал филиала](#rule-laborder-cansee).
- **Порядок:** `отправить с`, `направление`.
- **Примеры:** [Владелец видит направления своего питомца](scenarios.md#sc-lab-list-owner) · [Персонал другого филиала направлений не видит](scenarios.md#sc-lab-list-other) · [Врач филиала видит направления приёма](scenarios.md#sc-lab-list-vet) · [Медсестра филиала видит направления приёма](scenarios.md#sc-lab-list-nurse) · [Регистратура филиала видит направления приёма](scenarios.md#sc-lab-list-receptionist) · [Управляющий филиала видит направления приёма](scenarios.md#sc-lab-list-manager)

<a id="laborderwithresult"></a>

#### Направление с результатом · `LabOrderWithResult`

Направление, если участнику можно открыть его результат: персоналу филиала — сразу, владельцу — когда врач посмотрел.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Параметры:** *labOrderId* (строка), *файл* (строка).
- **Показывает:** направление на анализ, где `направление` = *labOrderId* **и** `результат` указан **и** `результат`.`fileId` = *файл* **и** [свой питомец или персонал филиала](#rule-laborder-cansee) **и** (**роль того, кто выполняет** ≠ «владелец питомца» **или** `статус` = «просмотрен врачом»).
- **Порядок:** `направление`.
- **Примеры:** [Врач филиала открывает результат сразу](scenarios.md#sc-lab-open-vet) · [Медсестра филиала открывает результат сразу](scenarios.md#sc-lab-open-nurse) · [Регистратура филиала открывает результат сразу](scenarios.md#sc-lab-open-receptionist) · [Управляющий филиала открывает результат сразу](scenarios.md#sc-lab-open-manager) · [До просмотра врачом владелец результат не откроет](scenarios.md#sc-lab-open-owner-early) · [После просмотра врачом владелец открывает результат](scenarios.md#sc-lab-open-owner) · [Чужой владелец результат не откроет](scenarios.md#sc-lab-open-other-owner) · [Врач другого филиала результат не откроет](scenarios.md#sc-lab-open-other-clinic) · [Результата ещё нет — открывать нечего](scenarios.md#sc-lab-open-nothing) · [Файл другой записи по этому направлению не открыть](scenarios.md#sc-lab-open-other-file)

<a id="laborderstosend"></a>

#### Ждут отправки · `LabOrdersToSend`

Что отправить в лабораторию.

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** направление на анализ, где `статус` = «ждёт отправки».
- **Порядок:** `отправить с`, `направление`.
- **Примеры:** [Отправляют только то, что ждёт отправки](scenarios.md#sc-lab-to-send)

<a id="labresultstofetch"></a>

#### Ждут файла результата · `LabResultsToFetch`

Чьи результаты надо забрать.

- **Кто:** система (только изнутри, не по HTTP).
- **Показывает:** направление на анализ, где `статус` = «получаем результат».
- **Порядок:** `отправить с`, `направление`.
- **Примеры:** [Файл забирают только после сообщения о результате](scenarios.md#sc-lab-to-fetch)

<a id="laborder-invariants"></a>

### 18.6. Инварианты

| Всегда верно | В коде |
| --- | --- |
| (`статус` ∈ {«результат готов», «просмотрен врачом»}) ⇔ (`результат` указан) | `lab-result` |
| (`статус` ∈ {«получаем результат», «результат готов», «просмотрен врачом»}) ⇔ (`номер результата` указан) | `lab-result-id` |
| (`статус` = «просмотрен врачом») ⇔ (`просмотрен` указан) | `lab-reviewed` |
| (`статус` = «лаборатория отказала») ⇔ (`причина отказа` указан) | `lab-reject-reason` |

<a id="laborder-fields"></a>

### 18.7. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| направление | `id` | строка |  |
| приём | `visitId` | ссылка: приём |  |
| филиал | `clinicId` | ссылка: филиал |  |
| питомец | `petId` | ссылка: питомец |  |
| владелец | `ownerId` | ссылка: владелец |  |
| врач приёма | `vetId` | ссылка: сотрудник | Врач, который ведёт приём: ему сообщают об отказе, неизвестном исходе и результате. |
| анализ | `serviceCode` | ссылка: услуга |  |
| отправить с | `submittedAt` | момент (дата и время) | Когда заявку решили отправить: направление врача или «отправить снова». |
| почему исход неизвестен | `unclearReason` | строка, необязательное |  |
| номер в лаборатории | `labNumber` | строка, необязательное |  |
| причина отказа | `rejectReason` | строка, необязательное |  |
| номер результата | `resultId` | строка, необязательное |  |
| результат | `result` | Файл, необязательное |  |
| просмотрел | `reviewedBy` | ссылка: сотрудник, необязательное |  |
| просмотрен | `reviewedAt` | момент (дата и время), необязательное |  |

[↑ к содержанию](#содержание)

<a id="dictspecies"></a>

## 19. Вид животного · `DictSpecies`

Свойства вида животного.

**Хранение** — [`dict_species`](schema.md#t-dict_species)

Статус — `действует`: начальный «действует».

<a id="read-dictspecies"></a>

**Кто видит по id:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом (правила чтения нет).

**Системный справочник** (таблица `dict_species`): коды — значения Species (`Dog` — собака, `Cat` — кошка, `Bird` — птица, `Rodent` — грызун); добавить код из приложения нельзя, меняются название, порядок, описание, даты и «действует».

**Записи не удаляются** (@noDelete): удаление запрещено и в базе.

<a id="dictspecies-states"></a>

### 19.1. Статусы

**Создание:** команд создания нет. Объявленный начальный статус (`@initial`) — «действует».

```mermaid
stateDiagram-v2
  %% specscript:status DictSpecies
  state "действует" as Active
  state "не действует" as Inactive
  [*] --> Active
  Active --> Active: Действует / не действует
  Active --> Inactive: Действует / не действует
  Inactive --> Active: Действует / не действует
  Inactive --> Inactive: Действует / не действует
```

Не меняют статус: [Исправить значение](#updatedictspecies).

<details><summary>Переходы списком</summary>

**Переходы**

| Из статуса | Действие | Условие ветки | В статус | Подтверждено |
| --- | --- | --- | --- | --- |
| действует | [Действует / не действует](#setdictspeciesactive) (ветка 1) | *active* | действует (тот же) | нет подтверждённого примера |
| действует | [Действует / не действует](#setdictspeciesactive) (ветка 2) | не *active* | не действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setdictspeciesactive) (ветка 1) | *active* | действует | нет подтверждённого примера |
| не действует | [Действует / не действует](#setdictspeciesactive) (ветка 2) | не *active* | не действует (тот же) | нет подтверждённого примера |

Подтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. Отказ и другая ветка той же команды переход не подтверждают.

</details>

<a id="dictspecies-reach"></a>**Достижимость** — по модели, как `specscript analyze`; сценарии здесь не учитываются:

- Точки анализа: объявленный начальный «действует».
- От создания достижимы все статусы: «действует», «не действует».
- Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.
- Условия зависят от данных и разобраны не полностью у [Исправить значение](#updatedictspecies): их ветки остаются в графе, переход возможен, но не доказан.
- Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.

<a id="dictspecies-matrix"></a>

### 19.2. Что можно в каждом статусе

| Статус | [Исправить значение](#updatedictspecies) | [Действует / не действует](#setdictspeciesactive) |
| --- | --- | --- |
| действует | ✓ | → действует / не действует |
| не действует | ✓ | → действует / не действует |

✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.

<a id="dictspecies-commands"></a>

### 19.3. Команды

<a id="updatedictspecies"></a>

#### Исправить значение · `UpdateDictSpecies`

Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/dict-specieses/{id}/update`](api.md#op-updatedictspecies).
- **Параметры:** *title* (строка), *sortOrder* (целое), *description* (строка, необязательное), *validFrom* (дата, необязательное), *validTo* (дата, необязательное), *vaccinationIntervalDays* (целое).
- **Когда:** «действует», «не действует» — статус не меняется.
- **Проверки:**
   1. (*validFrom* не указан **или** *validTo* не указан) **или** *validFrom* ≤ *validTo* — иначе [DictionaryPeriodInvalid](#dictionaryperiodinvalid) · [Сценарии](#evidence-dictspecies-updatedictspecies-guard-dictionaryperiodinvalid)
- **Меняет:** `название` ← *title*; `порядок` ← *sortOrder*; `описание` ← *description*; `действует с` ← *validFrom*; `действует по` ← *validTo*; `интервал прививок, дней` ← *vaccinationIntervalDays*.
- **Где это видно:**
   - колонки: [`dict_species.title`](schema.md#t-dict_species "erc-dict_species-title"), [`dict_species.sort_order`](schema.md#t-dict_species "erc-dict_species-sort_order"), [`dict_species.description`](schema.md#t-dict_species "erc-dict_species-description"), [`dict_species.valid_from`](schema.md#t-dict_species "erc-dict_species-valid_from"), [`dict_species.valid_to`](schema.md#t-dict_species "erc-dict_species-valid_to"), [`dict_species.vaccination_interval_days`](schema.md#t-dict_species "erc-dict_species-vaccination_interval_days")
- **Примеры:** [Администратор сети меняет интервал прививок для кошек](scenarios.md#sc-dict-species-interval) · [Вид животного может действовать ровно один день](scenarios.md#sc-dict-species-one-day)
- **Отказы:** [Интервал прививок — целое в своём диапазоне](scenarios.md#sc-dict-species-interval-range) (InvalidInput) · [Вид животного — «действует по» не раньше «действует с»](scenarios.md#sc-dict-species-period-reversed) (DictionaryPeriodInvalid)

<details class="check-examples op-tables" id="op-tables-dictspecies-updatedictspecies"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Вид животного

<details><summary><code>dict_species</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_species "erc-dict_species-is_active"), [`title`](schema.md#t-dict_species "erc-dict_species-title"), [`sort_order`](schema.md#t-dict_species "erc-dict_species-sort_order"), [`description`](schema.md#t-dict_species "erc-dict_species-description"), [`valid_from`](schema.md#t-dict_species "erc-dict_species-valid_from"), [`valid_to`](schema.md#t-dict_species "erc-dict_species-valid_to"), [`vaccination_interval_days`](schema.md#t-dict_species "erc-dict_species-vaccination_interval_days")
- [вся таблица](schema.md#t-dict_species)

</details>

</details>

<details class="check-examples"><summary>Сценарии по проверкам · 1</summary>

Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.

- <a id="evidence-dictspecies-updatedictspecies-guard-dictionaryperiodinvalid"></a><a id="evidence-dictspecies-updatedictspecies-guard-0"></a>**\!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo → DictionaryPeriodInvalid**
  - **Условие выполнено · 2**
    - [Администратор сети меняет интервал прививок для кошек](scenarios.md#sc-dict-species-interval)
    - [Вид животного может действовать ровно один день](scenarios.md#sc-dict-species-one-day)
  - **Отказ на этом условии · 1**
    - [Вид животного — «действует по» не раньше «действует с»](scenarios.md#sc-dict-species-period-reversed)

</details>

<details class="check-examples"><summary>Исходы условий · 6, показаны не полностью · 2</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| \!has(input.validFrom) \|\| \!has(input.validTo) \|\| input.validFrom &lt;= input.validTo | 2: [Администратор сети меняет интервал прививок для кошек](scenarios.md#sc-dict-species-interval); [Вид животного может действовать ровно один день](scenarios.md#sc-dict-species-one-day) | 1: [Вид животного — «действует по» не раньше «действует с»](scenarios.md#sc-dict-species-period-reversed) |
| ↳ \!has(input.validFrom) | 1: [Администратор сети меняет интервал прививок для кошек](scenarios.md#sc-dict-species-interval) | 2: [Вид животного может действовать ровно один день](scenarios.md#sc-dict-species-one-day); [Вид животного — «действует по» не раньше «действует с»](scenarios.md#sc-dict-species-period-reversed) |
| ↳ ↳ has(input.validFrom) | 2: [Вид животного может действовать ровно один день](scenarios.md#sc-dict-species-one-day); [Вид животного — «действует по» не раньше «действует с»](scenarios.md#sc-dict-species-period-reversed) | 1: [Администратор сети меняет интервал прививок для кошек](scenarios.md#sc-dict-species-interval) |
| ↳ \!has(input.validTo) | — | 2: [Вид животного может действовать ровно один день](scenarios.md#sc-dict-species-one-day); [Вид животного — «действует по» не раньше «действует с»](scenarios.md#sc-dict-species-period-reversed) |
| ↳ ↳ has(input.validTo) | 2: [Вид животного может действовать ровно один день](scenarios.md#sc-dict-species-one-day); [Вид животного — «действует по» не раньше «действует с»](scenarios.md#sc-dict-species-period-reversed) | — |
| ↳ input.validFrom &lt;= input.validTo | 1: [Вид животного может действовать ровно один день](scenarios.md#sc-dict-species-one-day) | 1: [Вид животного — «действует по» не раньше «действует с»](scenarios.md#sc-dict-species-period-reversed) |

</details>

<a id="setdictspeciesactive"></a>

#### Действует / не действует · `SetDictSpeciesActive`

Включить или отключить значение справочника (active: да — действует).

- **Кто:** администратор сети.
- **Откуда вызывается:** HTTP: [`POST /api/v1/dict-specieses/{id}/set-dict-species-active`](api.md#op-setdictspeciesactive).
- **Параметры:** *active* (да/нет).
- **Когда:** «действует», «не действует».
- **Варианты** (первый подходящий):
   1. если *active* → «действует»
   2. если не *active* → «не действует»
- **Где это видно:**
   - переходы: [действует → не действует](#dictspecies-states "fsm-DictSpecies-edge-1"), [не действует → действует](#dictspecies-states "fsm-DictSpecies-edge-2")
   - колонки: [`dict_species.is_active`](schema.md#t-dict_species "erc-dict_species-is_active")
- **Примеров нет.**

<details class="check-examples op-tables" id="op-tables-dictspecies-setdictspeciesactive"><summary>Транзакция и таблицы · 1</summary>

Возможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.

- **Запирает до конца, по порядку:** Вид животного

<details><summary><code>dict_species</code> — запирает, пишет</summary>

- пишет: [`is_active`](schema.md#t-dict_species "erc-dict_species-is_active")
- [вся таблица](schema.md#t-dict_species)

</details>

</details>

<details class="check-examples"><summary>Исходы условий · 3, показаны не полностью · 3</summary>

Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.

| Условие | Истинно | Ложно |
| --- | --- | --- |
| input.active | — | — |
| \!input.active | — | не требуется |
| ↳ input.active | не требуется | — |

</details>

<a id="dictspecies-views"></a>

### 19.4. Представления

Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.

<a id="dictspecieslist"></a>

#### DictSpeciesList

Все значения справочника — по порядку, затем по коду.

- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети, система.
- **Показывает:** вид животного, где да.
- **Порядок:** `порядок`, `код`, `код`.
- **Примеров нет.**

<a id="dictspecies-fields"></a>

### 19.5. Поля

| Поле | В коде | Тип | Описание |
| --- | --- | --- | --- |
| код | `id` | строка | Код значения (`code` в командах): задаётся при добавлении и не меняется. |
| название | `title` | строка | Название значения для людей. |
| порядок | `sortOrder` | целое | Место в списке: меньшее число — выше, при равных — по коду. |
| описание | `description` | строка, необязательное | Пояснение к значению. |
| действует с | `validFrom` | дата, необязательное | Первый день действия; не задан — без ограничения. |
| действует по | `validTo` | дата, необязательное | Последний день действия; не задан — без ограничения. |
| интервал прививок, дней | `vaccinationIntervalDays` | целое | Через сколько дней после прививки делается следующая. Значение модели — начальное, дальше его меняет администратор сети. |

[↑ к содержанию](#содержание)

<a id="события"></a>

## 20. События

<a id="staffdismissed"></a>

### Сотрудник уволен · `StaffDismissed`

- **Поля:** сотрудник — `staffId` (строка).
- **Публикуют:** [Уволить](#dismiss).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="staffhired"></a>

### Сотрудник принят · `StaffHired`

- **Поля:** сотрудник — `staffId` (строка), ФИО — `name` (строка), должность — `position` ([Должность](#position)).
- **Публикуют:** [Принять на работу](#hire).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="clinicdayclosed"></a>

### На закрытый день есть записи · `ClinicDayClosed`

- **Поля:** филиал — `clinicId` (строка), день — `day` (дата).
- **Публикуют:** [Не работать в праздник](#closeonholiday), [Сообщить о закрытом дне](#noticeclosedday).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="ownerregistered"></a>

### Владелец зарегистрирован · `OwnerRegistered`

- **Поля:** владелец — `ownerId` (строка), ФИО — `name` (строка).
- **Публикуют:** [Зарегистрировать владельца](#register).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="ownerdeleted"></a>

### Владелец удалён · `OwnerDeleted`

- **Поля:** владелец — `ownerId` (строка), причина обращения — `reason` (строка).
- **Публикуют:** [Удалить владельца](#deleteowner).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="petdeleted"></a>

### Питомец удалён · `PetDeleted`

- **Поля:** питомец — `petId` (строка), владелец — `ownerId` (строка), ФИО — `name` (строка), причина обращения — `reason` (строка).
- **Публикуют:** [Удалить питомца](#deletepet).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="petregistered"></a>

### Питомец заведён · `PetRegistered`

- **Поля:** питомец — `petId` (строка), владелец — `ownerId` (строка), ФИО — `name` (строка), вид животного — `species` ([Вид животного](#species)).
- **Публикуют:** [Завести питомца](#addpet).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="petdied"></a>

### Питомец умер · `PetDied`

- **Поля:** питомец — `petId` (строка), владелец — `ownerId` (строка).
- **Публикуют:** [Отметить смерть](#markdeceased).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="appointmentconfirmed"></a>

### Запись подтверждена · `AppointmentConfirmed`

- **Поля:** запись — `appointmentId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), питомец — `petId` (строка), владелец — `ownerId` (строка), начало — `startsAt` (момент (дата и время)).
- **Публикуют:** [Записать](#book), [Подтвердить](#confirm).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="appointmentcancelled"></a>

### Запись отменена · `AppointmentCancelled`

- **Поля:** запись — `appointmentId` (строка), номер — `number` (строка), владелец — `ownerId` (строка), причина отмены — `cancelReason` (строка).
- **Публикуют:** [Отменить](#cancel), [Отменить неподтверждённую](#expirerequest), [Отменить: питомец умер](#cancelfordeceased).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="appointmentcheckedin"></a>

### Питомец пришёл · `AppointmentCheckedIn`

- **Поля:** запись — `appointmentId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), питомец — `petId` (строка), врач — `vetId` (строка).
- **Публикуют:** [Принять без записи](#walkin), [Отметить приход](#checkin).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="appointmentreminder"></a>

### Напоминание о приёме · `AppointmentReminder`

- **Поля:** запись — `appointmentId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), владелец — `ownerId` (строка), начало — `startsAt` (момент (дата и время)).
- **Публикуют:** [Напомнить](#remind).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="appointmentmissed"></a>

### Питомец не пришёл · `AppointmentMissed`

- **Поля:** запись — `appointmentId` (строка), номер — `number` (строка), владелец — `ownerId` (строка).
- **Публикуют:** [Отметить неявку](#marknoshow).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="appointmentrequested"></a>

### Заявка на приём · `AppointmentRequested`

- **Поля:** запись — `appointmentId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), питомец — `petId` (строка), владелец — `ownerId` (строка), начало — `startsAt` (момент (дата и время)).
- **Публикуют:** [Записаться](#request).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="visitstarted"></a>

### Приём начат · `VisitStarted`

- **Поля:** приём — `visitId` (строка), запись — `appointmentId` (строка), филиал — `clinicId` (строка), питомец — `petId` (строка), врач — `vetId` (строка).
- **Публикуют:** [Начать приём](#startvisit).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="visitcompleted"></a>

### Приём завершён · `VisitCompleted`

- **Поля:** приём — `visitId` (строка), запись — `appointmentId` (строка), филиал — `clinicId` (строка), питомец — `petId` (строка), владелец — `ownerId` (строка), услуги — `serviceCodes` (список: строка).
- **Публикуют:** [Завершить приём](#complete).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="laborderunclear"></a>

### Неизвестно, дошла ли заявка · `LabOrderUnclear`

- **Поля:** направление на анализ — `labOrderId` (строка), приём — `visitId` (строка), врач — `vetId` (строка), питомец — `petId` (строка), анализ — `serviceCode` (строка).
- **Публикуют:** [Исход неизвестен](#marklaborderunclear).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="labresultready"></a>

### Результат анализа готов · `LabResultReady`

- **Поля:** направление на анализ — `labOrderId` (строка), приём — `visitId` (строка), врач — `vetId` (строка), питомец — `petId` (строка), анализ — `serviceCode` (строка).
- **Публикуют:** [Сохранить результат](#savelabresult).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="labresultreviewed"></a>

### Врач посмотрел результат · `LabResultReviewed`

- **Поля:** направление на анализ — `labOrderId` (строка), приём — `visitId` (строка), владелец — `ownerId` (строка), питомец — `petId` (строка), анализ — `serviceCode` (строка).
- **Публикуют:** [Отметить просмотр](#reviewlabresult).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="labtestordered"></a>

### Направили на анализ · `LabTestOrdered`

- **Поля:** направление на анализ — `labOrderId` (строка), приём — `visitId` (строка), врач — `vetId` (строка), анализ — `serviceCode` (строка).
- **Публикуют:** [Направить на анализ](#orderlabtest).
- **Обрабатывает:** `go/impl/lab.go` — отправляет заявку; отправлять ли её снова, если связь оборвалась, решает человек (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="laborderrejected"></a>

### Лаборатория отказала · `LabOrderRejected`

- **Поля:** направление на анализ — `labOrderId` (строка), приём — `visitId` (строка), врач — `vetId` (строка), питомец — `petId` (строка), анализ — `serviceCode` (строка), причина отказа — `rejectReason` (строка).
- **Публикуют:** [Лаборатория отказала](#rejectlaborder).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="drugbatchexpired"></a>

### Партия просрочена · `DrugBatchExpired`

- **Поля:** партия препарата — `drugBatchId` (строка), филиал — `clinicId` (строка), препарат — `drugCode` (строка), номер — `number` (строка), остаток — `left` (число, 2 знака после запятой; хранится целым × 100, единица drugUnit).
- **Публикуют:** [Вернуть в партию](#takebackdrug), [Отметить просрочку партии](#expirebatch).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="vaccinationduesoon"></a>

### Скоро срок прививки · `VaccinationDueSoon`

- **Поля:** прививка — `vaccinationId` (строка), питомец — `petId` (строка), владелец — `ownerId` (строка), вакцина — `vaccineCode` (строка), срок следующей — `dueOn` (дата).
- **Публикуют:** [Напомнить за неделю](#remindsoon).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="vaccinationdue"></a>

### Срок прививки · `VaccinationDue`

- **Поля:** прививка — `vaccinationId` (строка), питомец — `petId` (строка), владелец — `ownerId` (строка), вакцина — `vaccineCode` (строка), срок следующей — `dueOn` (дата).
- **Публикуют:** [Напомнить в срок](#reminddue).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="vaccinationoverdue"></a>

### Прививка просрочена · `VaccinationOverdue`

- **Поля:** прививка — `vaccinationId` (строка), питомец — `petId` (строка), владелец — `ownerId` (строка), вакцина — `vaccineCode` (строка).
- **Публикуют:** [Отметить просрочку](#markoverdue).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="vaccinationreplaced"></a>

### Прививка заменена новой · `VaccinationReplaced`

- **Поля:** прививка — `vaccinationId` (строка), питомец — `petId` (строка).
- **Публикуют:** [Заменить новой](#renew).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="vaccinationgiven"></a>

### Прививка сделана · `VaccinationGiven`

- **Поля:** прививка — `vaccinationId` (строка), питомец — `petId` (строка), владелец — `ownerId` (строка), вакцина — `vaccineCode` (строка), срок следующей — `dueOn` (дата).
- **Публикуют:** [Записать прививку](#recordvaccination).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="paymentreceived"></a>

### Платёж принят · `PaymentReceived`

- **Поля:** счёт — `invoiceId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), способ — `method` ([Способ оплаты](#paymentmethod)), сумма, коп. — `amount` (целое, единица kopeck).
- **Публикуют:** [Принять оплату](#pay).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="insurancepaymentreceived"></a>

### Оплата страховкой · `InsurancePaymentReceived`

- **Поля:** счёт — `invoiceId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), номер полиса — `policyNumber` (строка), сумма, коп. — `amount` (целое, единица kopeck).
- **Публикуют:** [Оплатить страховкой](#paybyinsurance).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="invoicecancelled"></a>

### Счёт отменён · `InvoiceCancelled`

- **Поля:** счёт — `invoiceId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), причина отмены — `cancelReason` (строка).
- **Публикуют:** [Отменить счёт](#cancelinvoice).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="invoicerefunded"></a>

### Оплата возвращена · `InvoiceRefunded`

- **Поля:** счёт — `invoiceId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), владелец — `ownerId` (строка), оплачено, коп. — `paid` (целое, единица kopeck), причина возврата — `refundReason` (строка).
- **Публикуют:** [Вернуть оплату](#refund).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="invoiceissued"></a>

### Счёт выставлен · `InvoiceIssued`

- **Поля:** счёт — `invoiceId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), питомец — `petId` (строка), владелец — `ownerId` (строка), сумма, коп. — `total` (целое, единица kopeck).
- **Публикуют:** [Завершить приём](#complete).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="invoicepaid"></a>

### Счёт оплачен · `InvoicePaid`

- **Поля:** счёт — `invoiceId` (строка), номер — `number` (строка), филиал — `clinicId` (строка), сумма, коп. — `total` (целое, единица kopeck).
- **Публикуют:** [Принять оплату](#pay), [Оплатить страховкой](#paybyinsurance).
- **Обрабатывает:** не указано (по списку `handlers` в `profile.yaml`; код инструменты не проверяют).

<a id="уведомления"></a>

## 21. Уведомления

Кому и о чём сообщить, когда произошло событие. Уведомление записывается вместе с изменениями команды (та же транзакция); значения — по состоянию после команды. Участник получает свои уведомления запросом `GET /notifications?after=<курсор>`.

| Событие | Когда | Кому | Текст | Куда ведёт | Ключ |
| --- | --- | --- | --- | --- | --- |
| [На закрытый день есть записи](#clinicdayclosed) | всегда | `Филиал.администраторы регистратуры` | «{Филиал.название}: {день} филиал закрыт, а записи на этот день есть — перенесите их или отмените» | «/closed-days» | — |
| [Запись подтверждена](#appointmentconfirmed) | всегда | `владелец` | «Запись {номер} подтверждена: {Филиал.название}, {Питомец.кличка}» | «/appointments/{запись}» | «appt:{запись}» |
| [Запись отменена](#appointmentcancelled) | всегда | `владелец` | «Запись {номер} отменена: {причина отмены}» | «/appointments/{запись}» | — |
| [Напоминание о приёме](#appointmentreminder) | всегда | `владелец` | «Напоминание: приём по записи {номер} — в течение суток, {Филиал.название}» | «/appointments/{запись}» | «appt:{запись}» |
| [Питомец не пришёл](#appointmentmissed) | всегда | `владелец` | «Вы пропустили приём по записи {номер} — запишитесь снова в приложении» | — | — |
| [Неизвестно, дошла ли заявка](#laborderunclear) | всегда | `врач` | «Неизвестно, дошла ли заявка в лабораторию: {Услуга.название}, {Питомец.кличка}. Отправьте снова или отмените» | «/visits/{приём}» | — |
| [Результат анализа готов](#labresultready) | всегда | `врач` | «Готов результат: {Услуга.название}, {Питомец.кличка}» | «/visits/{приём}» | — |
| [Врач посмотрел результат](#labresultreviewed) | всегда | `владелец` | «Готов анализ: {Услуга.название}, {Питомец.кличка}» | «/visits/{приём}» | — |
| [Лаборатория отказала](#laborderrejected) | всегда | `врач` | «Лаборатория отказала: {Услуга.название}, {Питомец.кличка}. {причина отказа}» | «/visits/{приём}» | — |
| [Партия просрочена](#drugbatchexpired) | всегда | `Филиал.управляющие` | «Партия просрочена: {Препарат.название}, {номер}, остаток {(остаток ÷ 100)},{если остаток mod 100 < 10, то «0», иначе пусто}{(остаток mod 100)} {Препарат.единица}» | «/stock/{филиал}» | — |
| [Скоро срок прививки](#vaccinationduesoon) | всегда | `владелец` | «Через неделю срок прививки «{Вакцина.название}» у питомца {Питомец.кличка}» | «/pets/{питомец}» | «vacc:{прививка}» |
| [Срок прививки](#vaccinationdue) | всегда | `владелец` | «Сегодня срок прививки «{Вакцина.название}» у питомца {Питомец.кличка} — запишитесь на приём» | «/pets/{питомец}» | «vacc:{прививка}» |
| [Оплата возвращена](#invoicerefunded) | всегда | `владелец` | «Оплата по счёту {номер} возвращена» | — | — |
| [Счёт выставлен](#invoiceissued) | всегда | `владелец` | «Выставлен счёт {номер} за приём питомца {Питомец.кличка}» | «/invoices/{счёт}» | «inv:{счёт}» |

**Снятие уведомлений** (получатель увидит, что уведомление снято):
- [Запись отменена](#appointmentcancelled) — снимает уведомления с ключом «appt:{запись}».
- [Питомец пришёл](#appointmentcheckedin) — снимает уведомления с ключом «appt:{запись}».
- [Прививка заменена новой](#vaccinationreplaced) — снимает уведомления с ключом «vacc:{прививка}».
- [Счёт отменён](#invoicecancelled) — снимает уведомления с ключом «inv:{счёт}».
- [Счёт оплачен](#invoicepaid) — снимает уведомления с ключом «inv:{счёт}».

[↑ к содержанию](#содержание)

<a id="ошибки"></a>

## 22. Ошибки

| Ошибка | В коде | Описание | Где |
| --- | --- | --- | --- |
| <a id="staffisdismissed"></a>StaffIsDismissed | `StaffIsDismissed` | Уволенного не меняют: если человек вернулся — его принимают заново. | [Сменить должность](#changeposition), [Уволить](#dismiss) |
| <a id="employeeidinvalid"></a>EmployeeIdInvalid | `EmployeeIdInvalid` | *пример:* [Табельный номер — 4–8 цифр](scenarios.md#sc-staff-hire-id) | [Принять на работу](#hire) |
| <a id="nameempty"></a>NameEmpty | `NameEmpty` | Имя не указано. | [Принять на работу](#hire), [Зарегистрировать владельца](#register), [Изменить контакты](#updatecontacts), [Завести питомца](#addpet), [Изменить сведения](#updatepet), [Добавить аллергию](#addallergy), [Открыть филиал](#openclinic), [Изменить сведения](#updateinfo) |
| <a id="appointmentnumbertaken"></a>AppointmentNumberTaken | `AppointmentNumberTaken` |  |  |
| <a id="phonetaken"></a>PhoneTaken | `PhoneTaken` | Владелец с таким телефоном уже зарегистрирован. |  |
| <a id="chiptaken"></a>ChipTaken | `ChipTaken` | *пример:* [Номер чипа уже у другого питомца](scenarios.md#sc-pet-chip-taken) |  |
| <a id="petdeceased"></a>PetDeceased | `PetDeceased` | Питомец умер — записать на приём нельзя. | [Изменить сведения](#updatepet), [Записать чип](#setchip), [Добавить аллергию](#addallergy), [Убрать аллергию](#removeallergy), [Изменить дополнительные сведения](#updateextra), [Записать прививку](#recordvaccination), [Отметить смерть](#markdeceased), [Удалить питомца](#deletepet), [Записаться](#request), [Записать](#book), [Принять без записи](#walkin) |
| <a id="invoicenumbertaken"></a>InvoiceNumberTaken | `InvoiceNumberTaken` |  |  |
| <a id="invoiceclosed"></a>InvoiceClosed | `InvoiceClosed` | Счёт отменён или возвращён — он больше не меняется. | [Принять оплату](#pay), [Оплатить страховкой](#paybyinsurance), [Отменить счёт](#cancelinvoice), [Вернуть оплату](#refund) |
| <a id="visitclosed"></a>VisitClosed | `VisitClosed` | Приём завершён — он больше не меняется. | [Записать осмотр](#recordexam), [Назначить лечение](#prescribe), [Добавить услугу](#addservice), [Убрать услугу](#removeservice), [Дать препарат](#givedrug), [Убрать препарат](#removedrug), [Направить на анализ](#orderlabtest), [Убрать анализ](#droplabtest), [Сделать прививку](#vaccinate), [Приложить файл](#attachfile), [Убрать файл](#removefile), [Приложить согласие](#attachconsent), [Завершить приём](#complete) |
| <a id="batchalreadyreceived"></a>BatchAlreadyReceived | `BatchAlreadyReceived` | Партия с этим номером уже принята в филиале. |  |
| <a id="drugstockexists"></a>DrugStockExists | `DrugStockExists` |  |  |
| <a id="drugalreadyreturned"></a>DrugAlreadyReturned | `DrugAlreadyReturned` | *пример:* [Возвращённое второй раз не вернуть](scenarios.md#sc-stock-return-again) | [Вернуть выдачу](#returndrug) |
| <a id="vaccinationrenewed"></a>VaccinationRenewed | `VaccinationRenewed` | Прививку заменила новая — она больше не меняется. | [Напомнить за неделю](#remindsoon), [Напомнить в срок](#reminddue), [Отметить просрочку](#markoverdue), [Заменить новой](#renew) |
| <a id="appointmentclosed"></a>AppointmentClosed | `AppointmentClosed` | Запись завершена, отменена или питомец не пришёл — она больше не меняется. | [Подтвердить](#confirm), [Отменить](#cancel), [Отметить приход](#checkin), [Перенести](#reschedule), [Напомнить](#remind), [Отметить неявку](#marknoshow), [Отменить неподтверждённую](#expirerequest), [Начать приём](#startvisit), [Завершить: приём окончен](#completevisit), [Отменить: питомец умер](#cancelfordeceased) |
| <a id="slottaken"></a>SlotTaken | `SlotTaken` | У врача на это время уже есть запись. |  |
| <a id="yearinvalid"></a>YearInvalid | `YearInvalid` | *пример:* [Год — четыре цифры](scenarios.md#sc-cal-plan-year-invalid) | [Заполнить год](#planyear) |
| <a id="yearalreadyplanned"></a>YearAlreadyPlanned | `YearAlreadyPlanned` | Год в календаре уже заполнен — меняйте отдельные дни. | [Заполнить год](#planyear) |
| <a id="yearnotplanned"></a>YearNotPlanned | `YearNotPlanned` | Календаря на этот год ещё нет: его заполняет администратор сети. | [Записаться](#request), [Записать](#book), [Перенести](#reschedule), [Изменить день](#setday) |
| <a id="dayoutofyear"></a>DayOutOfYear | `DayOutOfYear` | День не из этого года. | [Заполнить год](#planyear) |
| <a id="daykindconflict"></a>DayKindConflict | `DayKindConflict` | День указан дважды: он либо праздник, либо короткий, либо рабочий по переносу. | [Заполнить год](#planyear) |
| <a id="dayinpast"></a>DayInPast | `DayInPast` | Прошедший день не меняют. | [Работать в праздник](#workonholiday), [Не работать в праздник](#closeonholiday), [Изменить день](#setday) |
| <a id="cliniccodeinvalid"></a>ClinicCodeInvalid | `ClinicCodeInvalid` | *пример:* [Код филиала — строчные латинские буквы, цифры и подчёркивание](scenarios.md#sc-clinic-open-code-invalid) | [Открыть филиал](#openclinic) |
| <a id="staffnotactive"></a>StaffNotActive | `StaffNotActive` | *пример:* [Уволенного в персонал не включить](scenarios.md#sc-clinic-assign-dismissed) | [Включить в персонал](#assignstaff) |
| <a id="alreadyonstaff"></a>AlreadyOnStaff | `AlreadyOnStaff` | *пример:* [Сотрудник уже в персонале](scenarios.md#sc-clinic-assign-twice) | [Включить в персонал](#assignstaff) |
| <a id="notonstaff"></a>NotOnStaff | `NotOnStaff` | *пример:* [Исключить можно только того, кто в персонале](scenarios.md#sc-clinic-unassign-absent) | [Исключить из персонала](#unassignstaff) |
| <a id="phoneinvalid"></a>PhoneInvalid | `PhoneInvalid` | Телефон — в формате +7 и 10 цифр. | [Зарегистрировать владельца](#register), [Изменить контакты](#updatecontacts), [Открыть филиал](#openclinic), [Изменить сведения](#updateinfo) |
| <a id="clinicsuspended"></a>ClinicSuspended | `ClinicSuspended` | Филиал временно закрыт — записи не принимаются. | [Записаться](#request), [Записать](#book), [Принять без записи](#walkin), [Временно закрыть](#suspend) |
| <a id="clinicnotsuspended"></a>ClinicNotSuspended | `ClinicNotSuspended` | *пример:* [Работающий не открыть снова](scenarios.md#sc-clinic-resume-open) | [Открыть снова](#resume) |
| <a id="hoursinvalid"></a>HoursInvalid | `HoursInvalid` | Филиал открывается раньше, чем закрывается, в пределах одних суток. | [Открыть филиал](#openclinic), [Изменить часы работы](#sethours) |
| <a id="notholiday"></a>NotHoliday | `NotHoliday` | Этот день в календаре сети не праздник. | [Работать в праздник](#workonholiday) |
| <a id="alreadyworkingholiday"></a>AlreadyWorkingHoliday | `AlreadyWorkingHoliday` | Филиал уже работает в этот праздник. | [Работать в праздник](#workonholiday) |
| <a id="notworkingholiday"></a>NotWorkingHoliday | `NotWorkingHoliday` | Филиал и так не работает в этот праздник. | [Не работать в праздник](#closeonholiday) |
| <a id="notclinicstaff"></a>NotClinicStaff | `NotClinicStaff` | Сотрудник не в персонале этого филиала. | [Принять оплату](#pay), [Оплатить страховкой](#paybyinsurance), [Отменить счёт](#cancelinvoice), [Вернуть оплату](#refund), [Добавить услугу](#addservice), [Убрать услугу](#removeservice), [Дать препарат](#givedrug), [Убрать препарат](#removedrug), [Сделать прививку](#vaccinate), [Приложить согласие](#attachconsent), [Записать](#book), [Принять без записи](#walkin), [Подтвердить](#confirm), [Отменить](#cancel), [Отметить приход](#checkin), [Перенести](#reschedule), [Изменить часы работы](#sethours), [Работать в праздник](#workonholiday), [Не работать в праздник](#closeonholiday), [Принять партию](#receivedrug), [К оплате](#unpaidinvoices), [Выручка филиала по месяцам](#clinicrevenue), [Расписание филиала на день](#clinicday), [Записи на закрытые дни](#appointmentsoncloseddays) |
| <a id="batchnumberempty"></a>BatchNumberEmpty | `BatchNumberEmpty` | *пример:* [Без номера партию не принять](scenarios.md#sc-stock-receive-no-number) | [Принять партию](#receivedrug) |
| <a id="quantityinvalid"></a>QuantityInvalid | `QuantityInvalid` | Количество — больше нуля. | [Взять из партии](#dispensedrug), [Дать препарат](#givedrug), [Принять партию](#receivedrug) |
| <a id="quantitytoobig"></a>QuantityTooBig | `QuantityTooBig` | Больше миллиона единиц за раз — опечатка: и стоимость такого количества не посчитать. | [Дать препарат](#givedrug), [Принять партию](#receivedrug) |
| <a id="druginactive"></a>DrugInactive | `DrugInactive` | *пример:* [Недействующий препарат не принять](scenarios.md#sc-stock-receive-inactive) | [Принять партию](#receivedrug) |
| <a id="batchtooold"></a>BatchTooOld | `BatchTooOld` | Срок годности уже прошёл. | [Принять партию](#receivedrug) |
| <a id="hasfutureappointments"></a>HasFutureAppointments | `HasFutureAppointments` | *пример:* [Филиал с будущими записями не закрыть](scenarios.md#sc-appt-suspend-with-future) | [Временно закрыть](#suspend) |
| <a id="emailinvalid"></a>EmailInvalid | `EmailInvalid` | Некорректный e-mail. | [Зарегистрировать владельца](#register), [Изменить контакты](#updatecontacts) |
| <a id="notyourrecord"></a>NotYourRecord | `NotYourRecord` | *пример:* [Владелец записывает только от своего имени](scenarios.md#sc-appt-request-as-other) | [Изменить контакты](#updatecontacts), [Завести питомца](#addpet), [Записаться](#request), [Мои счета](#invoicesofowner), [Питомцы владельца](#petsofowner), [Мои записи](#appointmentsofowner) |
| <a id="reasonempty"></a>ReasonEmpty | `ReasonEmpty` | Причина не указана. | [Заблокировать](#block), [Удалить владельца](#deleteowner), [Отменить счёт](#cancelinvoice), [Вернуть оплату](#refund), [Удалить питомца](#deletepet), [Записаться](#request), [Записать](#book), [Принять без записи](#walkin), [Отменить](#cancel) |
| <a id="queryempty"></a>QueryEmpty | `QueryEmpty` | Пустой запрос поиска: ищут хотя бы по одному слову. | [Поиск владельца](#findowners) |
| <a id="ownerhashistory"></a>OwnerHasHistory | `OwnerHasHistory` | На владельца записаны приёмы, прививки, анализы или счета — запись остаётся. | [Удалить владельца](#deleteowner) |
| <a id="breedofotherspecies"></a>BreedOfOtherSpecies | `BreedOfOtherSpecies` | Порода относится к другому виду животного. | [Завести питомца](#addpet) |
| <a id="ownerblocked"></a>OwnerBlocked | `OwnerBlocked` | Владелец заблокирован — записать на приём нельзя. | [Завести питомца](#addpet), [Заблокировать](#block), [Удалить владельца](#deleteowner), [Записаться](#request), [Записать](#book), [Принять без записи](#walkin) |
| <a id="ownernotblocked"></a>OwnerNotBlocked | `OwnerNotBlocked` | *пример:* [Активного не разблокировать](scenarios.md#sc-owner-unblock-active) | [Разблокировать](#unblock) |
| <a id="chipinvalid"></a>ChipInvalid | `ChipInvalid` | *пример:* [Номер чипа — 15 цифр](scenarios.md#sc-pet-chip-invalid) | [Записать чип](#setchip) |
| <a id="notyourpet"></a>NotYourPet | `NotYourPet` | Это питомец другого владельца. | [Изменить сведения](#updatepet), [Записаться](#request), [Записать](#book), [Принять без записи](#walkin), [Приёмы питомца](#visitsofpet), [Прививки питомца](#vaccinationsofpet) |
| <a id="allergyknown"></a>AllergyKnown | `AllergyKnown` | *пример:* [Аллергия уже записана](scenarios.md#sc-pet-allergy-known) | [Добавить аллергию](#addallergy) |
| <a id="allergyunknown"></a>AllergyUnknown | `AllergyUnknown` | *пример:* [Убрать можно только записанную аллергию](scenarios.md#sc-pet-allergy-remove-unknown) | [Убрать аллергию](#removeallergy) |
| <a id="pethashistory"></a>PetHasHistory | `PetHasHistory` | У питомца есть история: запись на приём (даже отменённая), приём, прививка, анализ или счёт. | [Удалить питомца](#deletepet) |
| <a id="startsinpast"></a>StartsInPast | `StartsInPast` | Время приёма уже прошло — выберите будущее время. | [Записаться](#request), [Записать](#book), [Перенести](#reschedule) |
| <a id="clinicclosedthatday"></a>ClinicClosedThatDay | `ClinicClosedThatDay` | В этот праздник филиал закрыт — выберите другой день. | [Записаться](#request), [Записать](#book), [Перенести](#reschedule) |
| <a id="beforeopening"></a>BeforeOpening | `BeforeOpening` | Филиал в это время ещё закрыт. | [Записаться](#request), [Записать](#book), [Перенести](#reschedule) |
| <a id="afterclosing"></a>AfterClosing | `AfterClosing` | Филиал в это время уже закрыт. | [Записаться](#request), [Записать](#book), [Перенести](#reschedule) |
| <a id="shortdaytoolate"></a>ShortDayTooLate | `ShortDayTooLate` | День короткий: последний приём начинается не позже чем за час до закрытия, а закрывается филиал на час раньше. | [Записаться](#request), [Записать](#book), [Перенести](#reschedule) |
| <a id="notclinicvet"></a>NotClinicVet | `NotClinicVet` | Врач не работает в этом филиале. | [Записать осмотр](#recordexam), [Назначить лечение](#prescribe), [Направить на анализ](#orderlabtest), [Приложить файл](#attachfile), [Убрать файл](#removefile), [Завершить приём](#complete), [Записаться](#request), [Записать](#book), [Принять без записи](#walkin), [Перенести](#reschedule), [Начать приём](#startvisit), [Отметить просмотр](#reviewlabresult) |
| <a id="notyourappointment"></a>NotYourAppointment | `NotYourAppointment` | *пример:* [Чужую запись владелец не отменяет](scenarios.md#sc-appt-cancel-owner-other) | [Отменить](#cancel) |
| <a id="alreadyconfirmed"></a>AlreadyConfirmed | `AlreadyConfirmed` | Запись уже подтверждена. | [Подтвердить](#confirm), [Отменить неподтверждённую](#expirerequest) |
| <a id="notconfirmed"></a>NotConfirmed | `NotConfirmed` | Запись ещё не подтверждена. | [Отметить приход](#checkin), [Напомнить](#remind) |
| <a id="alreadycheckedin"></a>AlreadyCheckedIn | `AlreadyCheckedIn` | Питомец уже пришёл на приём. | [Подтвердить](#confirm), [Отменить](#cancel), [Отметить приход](#checkin), [Перенести](#reschedule), [Напомнить](#remind), [Отметить неявку](#marknoshow), [Отменить неподтверждённую](#expirerequest), [Отменить: питомец умер](#cancelfordeceased) |
| <a id="canceltoolate"></a>CancelTooLate | `CancelTooLate` | Владелец отменяет запись не позже чем за 2 часа до начала; позже — только регистратура. | [Отменить](#cancel) |
| <a id="alreadyreminded"></a>AlreadyReminded | `AlreadyReminded` | *пример:* [Напоминают один раз](scenarios.md#sc-appt-remind-twice) | [Напомнить](#remind) |
| <a id="tooearlytoremind"></a>TooEarlyToRemind | `TooEarlyToRemind` | *пример:* [Раньше чем за сутки не напоминают](scenarios.md#sc-appt-remind-early) | [Напомнить](#remind) |
| <a id="tooearlyfornoshow"></a>TooEarlyForNoShow | `TooEarlyForNoShow` | *пример:* [Через 20 минут — ещё ждём](scenarios.md#sc-appt-no-show-early) | [Отметить неявку](#marknoshow) |
| <a id="tooearlytoexpire"></a>TooEarlyToExpire | `TooEarlyToExpire` | Время приёма ещё не наступило — заявку можно подтвердить. | [Отменить неподтверждённую](#expirerequest) |
| <a id="notcheckedin"></a>NotCheckedIn | `NotCheckedIn` | *пример:* [Запись без отметки о приходе приёмом не завершить](scenarios.md#sc-visit-complete-not-checked-in) | [Начать приём](#startvisit), [Завершить: приём окончен](#completevisit) |
| <a id="visitalreadystarted"></a>VisitAlreadyStarted | `VisitAlreadyStarted` | *пример:* [На одну запись — один приём](scenarios.md#sc-visit-start-twice) | [Начать приём](#startvisit) |
| <a id="examempty"></a>ExamEmpty | `ExamEmpty` | *пример:* [Осмотр без описания не записывают](scenarios.md#sc-visit-exam-empty) | [Записать осмотр](#recordexam) |
| <a id="exammissing"></a>ExamMissing | `ExamMissing` | Завершить приём можно только после осмотра. | [Завершить приём](#complete) |
| <a id="diagnosisinactive"></a>DiagnosisInactive | `DiagnosisInactive` | *пример:* [Недействующий диагноз не поставить](scenarios.md#sc-visit-exam-inactive-diagnosis) | [Записать осмотр](#recordexam) |
| <a id="drugempty"></a>DrugEmpty | `DrugEmpty` | *пример:* [Назначение без препарата не принимают](scenarios.md#sc-visit-prescribe-drug-empty) | [Назначить лечение](#prescribe) |
| <a id="dosageempty"></a>DosageEmpty | `DosageEmpty` | *пример:* [Назначение без дозировки не принимают](scenarios.md#sc-visit-prescribe-dosage-empty) | [Назначить лечение](#prescribe) |
| <a id="daysinvalid"></a>DaysInvalid | `DaysInvalid` | *пример:* [Срок лечения — хотя бы день](scenarios.md#sc-visit-prescribe-days) | [Назначить лечение](#prescribe) |
| <a id="serviceinactive"></a>ServiceInactive | `ServiceInactive` | *пример:* [Анализа больше нет в прейскуранте](scenarios.md#sc-lab-order-inactive) | [Добавить услугу](#addservice), [Направить на анализ](#orderlabtest) |
| <a id="servicealreadyadded"></a>ServiceAlreadyAdded | `ServiceAlreadyAdded` | *пример:* [Тот же анализ на приёме второй раз](scenarios.md#sc-lab-order-twice) | [Добавить услугу](#addservice), [Направить на анализ](#orderlabtest) |
| <a id="servicenotadded"></a>ServiceNotAdded | `ServiceNotAdded` | *пример:* [Неотмеченную услугу не убрать](scenarios.md#sc-visit-remove-service-absent) | [Убрать услугу](#removeservice) |
| <a id="vaccineinactive"></a>VaccineInactive | `VaccineInactive` | *пример:* [Недействующей вакциной не привить](scenarios.md#sc-visit-vaccinate-inactive) | [Сделать прививку](#vaccinate) |
| <a id="alreadyvaccinated"></a>AlreadyVaccinated | `AlreadyVaccinated` | Эту прививку на приёме уже сделали. | [Сделать прививку](#vaccinate) |
| <a id="filetypenotallowed"></a>FileTypeNotAllowed | `FileTypeNotAllowed` | К приёму прикладывают PDF, JPEG и PNG. | [Приложить файл](#attachfile), [Приложить согласие](#attachconsent) |
| <a id="filetoolarge"></a>FileTooLarge | `FileTooLarge` | Файл — до 20 МБ. | [Приложить файл](#attachfile), [Приложить согласие](#attachconsent) |
| <a id="fileempty"></a>FileEmpty | `FileEmpty` | *пример:* [Пустой файл не приложить](scenarios.md#sc-visit-attach-file-empty) | [Приложить файл](#attachfile), [Приложить согласие](#attachconsent) |
| <a id="toomanyfiles"></a>TooManyFiles | `TooManyFiles` | К приёму — не больше 10 файлов. | [Приложить файл](#attachfile) |
| <a id="filealreadyattached"></a>FileAlreadyAttached | `FileAlreadyAttached` | *пример:* [Один и тот же файл — один раз](scenarios.md#sc-visit-attach-file-twice) | [Приложить файл](#attachfile) |
| <a id="filenotattached"></a>FileNotAttached | `FileNotAttached` | *пример:* [Файла нет — убирать нечего](scenarios.md#sc-visit-remove-file-absent) | [Убрать файл](#removefile) |
| <a id="consentmissing"></a>ConsentMissing | `ConsentMissing` | Операцию отмечают только с подписанным согласием владельца. | [Добавить услугу](#addservice) |
| <a id="notlabtest"></a>NotLabTest | `NotLabTest` | Эту услугу делает не лаборатория. | [Направить на анализ](#orderlabtest) |
| <a id="labtestneedsorder"></a>LabTestNeedsOrder | `LabTestNeedsOrder` | Анализ отмечают направлением в лабораторию, а убирают отменой направления. | [Добавить услугу](#addservice), [Убрать услугу](#removeservice) |
| <a id="operationstarted"></a>OperationStarted | `OperationStarted` | Операция отмечена — согласие, по которому её начали, уже не заменить. | [Приложить согласие](#attachconsent) |
| <a id="drugofotherclinic"></a>DrugOfOtherClinic | `DrugOfOtherClinic` | Препарат берут со склада своего филиала. | [Дать препарат](#givedrug) |
| <a id="drugalreadygiven"></a>DrugAlreadyGiven | `DrugAlreadyGiven` | Этот препарат на приёме уже дали: другое количество — убрать и дать заново. | [Дать препарат](#givedrug) |
| <a id="drugnotgiven"></a>DrugNotGiven | `DrugNotGiven` | *пример:* [Препарат, которого не давали, не убрать](scenarios.md#sc-stock-remove-not-given) | [Убрать препарат](#removedrug) |
| <a id="notordervet"></a>NotOrderVet | `NotOrderVet` | Снова отправляет и отменяет врач приёма или управляющий филиала. | [Отправить снова](#resendlaborder), [Отменить направление](#cancellaborder) |
| <a id="ordernotunclear"></a>OrderNotUnclear | `OrderNotUnclear` | Снова отправляют, только когда неизвестно, дошла ли заявка. | [Отправить снова](#resendlaborder) |
| <a id="ordernotwaiting"></a>OrderNotWaiting | `OrderNotWaiting` | Лаборатория уже ответила на заявку. | [Заявка принята](#acceptlaborder), [Лаборатория отказала](#rejectlaborder), [Исход неизвестен](#marklaborderunclear) |
| <a id="orderaccepted"></a>OrderAccepted | `OrderAccepted` | Лаборатория приняла заявку — отменить направление нельзя. | [Отменить направление](#cancellaborder) |
| <a id="ordercancelled"></a>OrderCancelled | `OrderCancelled` | *пример:* [Лаборатория приняла заявку, а направление уже отменили](scenarios.md#sc-lab-accepted-cancelled) | [Заявка принята](#acceptlaborder), [Лаборатория отказала](#rejectlaborder), [Исход неизвестен](#marklaborderunclear), [Отменить направление](#cancellaborder), [Пришёл результат](#receivelabresult), [Отметить просмотр](#reviewlabresult) |
| <a id="orderrejected"></a>OrderRejected | `OrderRejected` | Лаборатория отказала по этому направлению. | [Заявка принята](#acceptlaborder), [Лаборатория отказала](#rejectlaborder), [Исход неизвестен](#marklaborderunclear), [Отменить направление](#cancellaborder), [Пришёл результат](#receivelabresult), [Отметить просмотр](#reviewlabresult) |
| <a id="resultalreadyreceived"></a>ResultAlreadyReceived | `ResultAlreadyReceived` | Другой результат по тому же направлению: первый он не заменяет. | [Пришёл результат](#receivelabresult) |
| <a id="resultnotexpected"></a>ResultNotExpected | `ResultNotExpected` | Файл результата не ждут: он уже получен или лаборатория его не присылала. | [Сохранить результат](#savelabresult) |
| <a id="resultnotready"></a>ResultNotReady | `ResultNotReady` | *пример:* [Результата ещё нет](scenarios.md#sc-lab-review-early) | [Отметить просмотр](#reviewlabresult) |
| <a id="alreadyreviewed"></a>AlreadyReviewed | `AlreadyReviewed` | *пример:* [Просмотр уже отмечен](scenarios.md#sc-lab-review-twice) | [Отметить просмотр](#reviewlabresult) |
| <a id="notenoughdrug"></a>NotEnoughDrug | `NotEnoughDrug` | На складе меньше, чем нужно. | [Взять из партии](#dispensedrug), [Выдать со склада](#takedrug) |
| <a id="batchnotexpired"></a>BatchNotExpired | `BatchNotExpired` | *пример:* [В последний день срока партия ещё годна](scenarios.md#sc-stock-expire-early) | [Отметить просрочку партии](#expirebatch) |
| <a id="batchalreadyexpired"></a>BatchAlreadyExpired | `BatchAlreadyExpired` | *пример:* [Просроченную второй раз не отмечают](scenarios.md#sc-stock-expire-again) | [Взять из партии](#dispensedrug), [Отметить просрочку партии](#expirebatch) |
| <a id="batchexhausted"></a>BatchExhausted | `BatchExhausted` | *пример:* [Израсходованная партия просроченной не становится](scenarios.md#sc-stock-expire-exhausted) | [Взять из партии](#dispensedrug), [Отметить просрочку партии](#expirebatch), [Списать партию](#writeoffbatch) |
| <a id="batchwrittenoff"></a>BatchWrittenOff | `BatchWrittenOff` | *пример:* [Списанную просроченной не отмечают](scenarios.md#sc-stock-expire-written-off) | [Взять из партии](#dispensedrug), [Отметить просрочку партии](#expirebatch), [Списать партию](#writeoffbatch) |
| <a id="writeoffreasonempty"></a>WriteOffReasonEmpty | `WriteOffReasonEmpty` | *пример:* [Без причины партию не списать](scenarios.md#sc-stock-write-off-no-reason) | [Списать партию](#writeoffbatch) |
| <a id="notclinicmanager"></a>NotClinicManager | `NotClinicManager` | Негодную партию списывает управляющий филиала. | [Списать партию](#writeoffbatch) |
| <a id="notduesoon"></a>NotDueSoon | `NotDueSoon` | *пример:* [Раньше чем за неделю не напоминают](scenarios.md#sc-vacc-remind-soon-early) | [Напомнить за неделю](#remindsoon) |
| <a id="notdueyet"></a>NotDueYet | `NotDueYet` | *пример:* [До срока «в срок» не напоминают](scenarios.md#sc-vacc-remind-due-early) | [Напомнить в срок](#reminddue) |
| <a id="notoverdueyet"></a>NotOverdueYet | `NotOverdueYet` | *пример:* [В день срока ещё не просрочена](scenarios.md#sc-vacc-overdue-due-day) | [Отметить просрочку](#markoverdue) |
| <a id="alreadyremindedsoon"></a>AlreadyRemindedSoon | `AlreadyRemindedSoon` | *пример:* [За неделю напоминают один раз](scenarios.md#sc-vacc-remind-soon-twice) | [Напомнить за неделю](#remindsoon) |
| <a id="alreadyremindeddue"></a>AlreadyRemindedDue | `AlreadyRemindedDue` | *пример:* [В срок напоминают один раз](scenarios.md#sc-vacc-remind-due-twice) | [Напомнить в срок](#reminddue) |
| <a id="alreadyoverdue"></a>AlreadyOverdue | `AlreadyOverdue` | *пример:* [Просроченной не напоминают за неделю](scenarios.md#sc-vacc-overdue-no-remind) | [Напомнить за неделю](#remindsoon), [Напомнить в срок](#reminddue), [Отметить просрочку](#markoverdue) |
| <a id="amountinvalid"></a>AmountInvalid | `AmountInvalid` | Сумма оплаты — больше нуля. | [Принять оплату](#pay), [Оплатить страховкой](#paybyinsurance) |
| <a id="overpayment"></a>Overpayment | `Overpayment` | Сумма больше остатка по счёту: наличными и картой допустима переплата до 100 ₽ (сдача), страховкой — не больше остатка. | [Принять оплату](#pay), [Оплатить страховкой](#paybyinsurance) |
| <a id="useinsurancepayment"></a>UseInsurancePayment | `UseInsurancePayment` | Страховкой платят отдельной командой — с номером полиса. | [Принять оплату](#pay) |
| <a id="policyempty"></a>PolicyEmpty | `PolicyEmpty` | *пример:* [Страховая оплата — только с номером полиса](scenarios.md#sc-inv-insurance-policy-empty) | [Оплатить страховкой](#paybyinsurance) |
| <a id="insurancealreadyused"></a>InsuranceAlreadyUsed | `InsuranceAlreadyUsed` | Страховку по счёту применяют один раз. | [Оплатить страховкой](#paybyinsurance) |
| <a id="insurancedenied"></a>InsuranceDenied | `InsuranceDenied` | Страховая не подтвердила покрытие этой суммы. | [Оплатить страховкой](#paybyinsurance) |
| <a id="alreadypaid"></a>AlreadyPaid | `AlreadyPaid` | Счёт уже оплачен полностью. | [Принять оплату](#pay), [Оплатить страховкой](#paybyinsurance) |
| <a id="haspayments"></a>HasPayments | `HasPayments` | Счёт с платежами не отменяют — по нему делают возврат. | [Отменить счёт](#cancelinvoice) |
| <a id="nothingtorefund"></a>NothingToRefund | `NothingToRefund` | По счёту ничего не заплачено — его отменяют, а не возвращают. | [Вернуть оплату](#refund) |
| <a id="dictionaryperiodinvalid"></a>DictionaryPeriodInvalid | `DictionaryPeriodInvalid` | У значения справочника «действует по» раньше, чем «действует с». | [Добавить значение](#createbreed), [Исправить значение](#updatebreed), [Добавить значение](#createpriceitem), [Исправить значение](#updatepriceitem), [Добавить значение](#creatediagnosis), [Исправить значение](#updatediagnosis), [Добавить значение](#createvaccine), [Исправить значение](#updatevaccine), [Добавить значение](#createdrug), [Исправить значение](#updatedrug), [Исправить значение](#updatedictspecies) |
| <a id="dictionarycodeinvalid"></a>DictionaryCodeInvalid | `DictionaryCodeInvalid` | Код значения справочника не подходит под формат. | [Добавить значение](#createbreed), [Добавить значение](#createpriceitem), [Добавить значение](#creatediagnosis), [Добавить значение](#createvaccine), [Добавить значение](#createdrug) |

<a id="перечисления"></a>

## 23. Перечисления

<a id="breedstatus"></a>

### BreedStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="species"></a>

### Вид животного · `Species`

Вид животного. Коды задаёт модель; интервал прививок по виду ведёт администратор сети.

- «собака» — `Dog`
- «кошка» — `Cat`
- «птица» — `Bird`
- «грызун» — `Rodent`

<a id="priceitemstatus"></a>

### PriceItemStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="diagnosisstatus"></a>

### DiagnosisStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="vaccinestatus"></a>

### VaccineStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="drugstatus"></a>

### DrugStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="staffstatus"></a>

### Статус сотрудника · `StaffStatus`

Сотрудник работает или уволен; уволенного не вернуть — принимают заново с новым табельным номером.

- «работает» — `Active`
- «уволен» — `Dismissed`

<a id="position"></a>

### Должность · `Position`

Должность сотрудника: от неё зависит, в какой список персонала филиала он попадает.

- «врач» — `Vet`
- «медсестра» — `Nurse`
- «администратор регистратуры» — `Receptionist`
- «управляющий» — `Manager`

<a id="ownerstatus"></a>

### Статус владельца · `OwnerStatus`

Владелец активен или заблокирован управляющим (например, за неоплаченные счета): заблокированный не записывается и не заводит питомцев.

- «активен» — `Active`
- «заблокирован» — `Blocked`

<a id="invoicestatus"></a>

### Статус счёта · `InvoiceStatus`

Счёт выставлен → оплачивается частями → оплачен; неоплаченный можно отменить, оплаченный — вернуть целиком.

- «выставлен» — `Issued`
- «частично оплачен» — `PartiallyPaid`
- «оплачен» — `Paid`
- «отменён» — `Cancelled`
- «возвращён» — `Refunded`

<a id="paymentmethod"></a>

### Способ оплаты · `PaymentMethod`

- «наличные» — `Cash`
- «карта» — `Card`
- «страховка» — `Insurance`

<a id="drugbatchstatus"></a>

### Статус партии · `DrugBatchStatus`

Партия в наличии → израсходована; в наличии или израсходованная → просрочена; негодную списывает управляющий.

- «в наличии» — `InStock`
- «израсходована» — `Exhausted`
- «просрочена» — `Expired`
- «списана» — `WrittenOff`

<a id="drugstockstatus"></a>

### Статус препарата в филиале · `DrugStockStatus`

- «ведётся» — `Open`

<a id="drugissuestatus"></a>

### Статус выдачи · `DrugIssueStatus`

- «выдано» — `Issued`
- «возвращено» — `Returned`

<a id="visitstatus"></a>

### Статус приёма · `VisitStatus`

Приём идёт, пока врач его не завершит; завершённый приём не меняется.

- «идёт» — `InProgress`
- «завершён» — `Completed`

<a id="vaccinationstatus"></a>

### Статус прививки · `VaccinationStatus`

Прививка действует до срока следующей; на следующий день после срока — просрочена; новая той же вакциной её заменяет.

- «действует» — `Active`
- «просрочена» — `Overdue`
- «заменена новой» — `Renewed`

<a id="petstatus"></a>

### Статус питомца · `PetStatus`

Питомец жив или умер; умерший остаётся в истории клиники.

- «жив» — `Alive`
- «умер» — `Deceased`

<a id="petsex"></a>

### Пол · `PetSex`

- «самец» — `Male`
- «самка» — `Female`
- «не указан» — `Unknown`

<a id="appointmentstatus"></a>

### Статус записи · `AppointmentStatus`

Запись: заявка владельца → подтверждена регистратурой → питомец пришёл → приём завершён; или отменена, или не пришёл.

- «заявка» — `Requested`
- «подтверждена» — `Confirmed`
- «пришёл» — `CheckedIn`
- «завершена» — `Completed`
- «отменена» — `Cancelled`
- «не пришёл» — `NoShow`

<a id="clinicstatus"></a>

### Статус филиала · `ClinicStatus`

Филиал работает или временно закрыт (ремонт, санитарный день): в закрытый не записывают.

- «работает» — `Open`
- «временно закрыт» — `Suspended`

<a id="calendarstatus"></a>

### Статус календаря · `CalendarStatus`

- «действует» — `Active`

<a id="laborderstatus"></a>

### Статус направления · `LabOrderStatus`

Заявку сервис отправляет сам. Оборвалась связь — неизвестно, дошла ли заявка: второй раз её отправляет только человек.

- «ждёт отправки» — `Waiting`
- «неизвестно, дошла ли заявка» — `Unclear`
- «принято лабораторией» — `Accepted`
- «получаем результат» — `Receiving`
- «результат готов» — `Ready`
- «просмотрен врачом» — `Reviewed`
- «лаборатория отказала» — `Rejected`
- «отменено» — `Cancelled`

<a id="dictspeciesstatus"></a>

### DictSpeciesStatus

Действует ли значение справочника.

- «действует» — `Active`
- «не действует» — `Inactive`

<a id="daykind"></a>

### Вид дня · `DayKind`

Каким бывает день. Обычные выходные клиника работает, поэтому закрыта она только в праздник.

- «обычный» — `Ordinary`
- «праздник» — `Holiday`
- «короткий» — `Short`
- «рабочий по переносу» — `MovedWorkday`

[↑ к содержанию](#содержание)

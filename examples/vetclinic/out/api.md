<!-- Сгенерировано из go/api/zz_openapi.json и модели командой specscript render / gen. Не редактировать. -->

# HTTP API

Вход — схемы staff (oidc), owners (oidc), dev (headers) (api.auth): у операции — какие из них дают нужную роль. Машиночитаемый контракт — `go/api/zz_openapi.json` (и `GET /api/v1/openapi.json` у сервиса). Ошибка — JSON `{ "error": код, "field"?, "detail"? }`; коды отказов по правилам модели — в ответе 422. Команды возвращают агрегат после команды и его версию в `ETag`; `If-Match` — выполнить, только если версия не менялась.

<a id="auth"></a>**Вход** (`api.auth` в профиле; у операции — какие схемы дают нужную роль):

| Схема | Как | Роли |
| --- | --- | --- |
| `staff` | токен JWT (Authorization: Bearer) издателя {VET_STAFF_ISSUER}; роли: Receptionist, Vet, Nurse, Manager, Admin | администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| `staffSession` | сессия входа через сервис: GET /auth/staff/login?return=/путь → провайдер → /auth/staff/callback; выход — POST /auth/logout; роли: Receptionist, Vet, Nurse, Manager, Admin | администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| `owners` | токен JWT (Authorization: Bearer) издателя {VET_OWNER_ISSUER}; роли: Owner | владелец питомца |
| `ownersSession` | сессия входа через сервис: GET /auth/owners/login?return=/путь → провайдер → /auth/owners/callback; выход — POST /auth/logout; роли: Owner | владелец питомца |
| `dev` | только для разработки (включается {VET_DEV_HEADERS}): роль в X-Actor, id в X-Actor-Id без проверки; роли: Owner, Receptionist, Vet, Nurse, Manager, Admin | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |

<a id="codes"></a>**Коды ответов:**

| Код | Когда |
| --- | --- |
| 400 | параметр не соответствует типу или неизвестен; запрос не соответствует DTO или значение вне типа; в форме нет файла или параметры неверны; параметр не соответствует типу, неизвестен или заданы after и before вместе |
| 401 | нет участника |
| 403 | роль не читает этот агрегат; представление не разрешено участнику; команда не разрешена участнику; роль не та; участник без идентификатора |
| 404 | не найден или не виден участнику; не найден связанный агрегат; не найден; нет записи, файла или права её видеть |
| 408 | файл передаётся слишком медленно |
| 409 | агрегат с таким id уже есть; изменён одновременно другим запросом; изменён одновременно другим запросом или ключ операции занят другим файлом |
| 412 | If-Match не совпал с версией |
| 413 | файл больше допустимого |
| 415 | содержимое не того вида |
| 422 | отказ по правилу модели |
| 503 | хранилище файлов недоступно |

<a id="содержание"></a>

## Содержание

- [1. Порода](#api-breed) — [GET /breeds/{id}](#op-getbreed) · [GET /breeds/views/breed-list](#op-breedlist) · [POST /breeds](#op-createbreed) · [POST /breeds/{id}/update](#op-updatebreed) · [POST /breeds/{id}/set-breed-active](#op-setbreedactive)
- [2. Услуга](#api-priceitem) — [GET /price-items/{id}](#op-getpriceitem) · [GET /price-items/views/price-item-list](#op-priceitemlist) · [POST /price-items](#op-createpriceitem) · [POST /price-items/{id}/update](#op-updatepriceitem) · [POST /price-items/{id}/set-price-item-active](#op-setpriceitemactive)
- [3. Диагноз](#api-diagnosis) — [GET /diagnosises/{id}](#op-getdiagnosis) · [GET /diagnosises/views/diagnosis-list](#op-diagnosislist) · [POST /diagnosises](#op-creatediagnosis) · [POST /diagnosises/{id}/update](#op-updatediagnosis) · [POST /diagnosises/{id}/set-diagnosis-active](#op-setdiagnosisactive)
- [4. Вакцина](#api-vaccine) — [GET /vaccines/{id}](#op-getvaccine) · [GET /vaccines/views/vaccine-list](#op-vaccinelist) · [POST /vaccines](#op-createvaccine) · [POST /vaccines/{id}/update](#op-updatevaccine) · [POST /vaccines/{id}/set-vaccine-active](#op-setvaccineactive)
- [5. Препарат](#api-drug) — [GET /drugs/{id}](#op-getdrug) · [GET /drugs/views/drug-list](#op-druglist) · [POST /drugs](#op-createdrug) · [POST /drugs/{id}/update](#op-updatedrug) · [POST /drugs/{id}/set-drug-active](#op-setdrugactive)
- [6. Сотрудник](#api-staff) — [GET /staffs/{id}](#op-getstaff) · [GET /staffs/views/staff-by-position](#op-staffbyposition) · [POST /staffs](#op-hire) · [POST /staffs/{id}/change-position](#op-changeposition) · [POST /staffs/{id}/dismiss](#op-dismiss)
- [7. Владелец](#api-owner) — [GET /owners/{id}](#op-getowner) · [GET /owners/views/owner-by-phone](#op-ownerbyphone) · [GET /owners/views/find-owners](#op-findowners) · [POST /owners](#op-register) · [POST /owners/{id}/update-contacts](#op-updatecontacts) · [POST /owners/{id}/add-pet](#op-addpet) · [POST /owners/{id}/block](#op-block) · [POST /owners/{id}/unblock](#op-unblock) · [POST /owners/{id}/delete](#op-deleteowner)
- [8. Счёт](#api-invoice) — [GET /invoices/{id}](#op-getinvoice) · [GET /invoices/views/invoices-of-owner](#op-invoicesofowner) · [GET /invoices/views/unpaid-invoices](#op-unpaidinvoices) · [GET /invoices/views/unpaid-invoices/count](#op-unpaidinvoicescount) · [GET /invoices/views/clinic-revenue](#op-clinicrevenue) · [POST /invoices/{id}/pay](#op-pay) · [POST /invoices/{id}/pay-by-insurance](#op-paybyinsurance) · [POST /invoices/{id}/cancel](#op-cancelinvoice) · [POST /invoices/{id}/refund](#op-refund)
- [9. Партия препарата](#api-drugbatch) — [GET /drug-batches/{id}](#op-getdrugbatch) · [GET /drug-batches/views/drugs-expiring-soon](#op-drugsexpiringsoon) · [GET /drug-batches/views/expired-batches](#op-expiredbatches) · [POST /drug-batches/{id}/write-off-batch](#op-writeoffbatch)
- [10. Препарат на складе](#api-drugstock) — [GET /drug-stocks/{id}](#op-getdrugstock) · [GET /drug-stocks/views/drugs-left](#op-drugsleft)
- [11. Выдача из партии](#api-drugissue) — [GET /drug-issues/{id}](#op-getdrugissue)
- [12. Приём](#api-visit) — [GET /visits/{id}](#op-getvisit) · [GET /visits/views/visits-of-pet](#op-visitsofpet) · [GET /visits/views/visit-with-file](#op-visitwithfile) · [POST /visits/{id}/record-exam](#op-recordexam) · [POST /visits/{id}/prescribe](#op-prescribe) · [POST /visits/{id}/add-service](#op-addservice) · [POST /visits/{id}/remove-service](#op-removeservice) · [POST /visits/{id}/give-drug](#op-givedrug) · [POST /visits/{id}/remove-drug](#op-removedrug) · [POST /visits/{id}/order-lab-test](#op-orderlabtest) · [POST /visits/{id}/vaccinate](#op-vaccinate) · [POST /visits/{id}/remove-file](#op-removefile) · [POST /visits/{id}/complete](#op-complete) · [POST /visits/{id}/attach-file](#op-attachfile) · [POST /visits/{id}/attach-consent](#op-attachconsent) · [GET /visits/{id}/files/{file}](#op-openvisitfile)
- [13. Прививка](#api-vaccination) — [GET /vaccinations/{id}](#op-getvaccination) · [GET /vaccinations/views/vaccinations-of-pet](#op-vaccinationsofpet)
- [14. Питомец](#api-pet) — [GET /pets/{id}](#op-getpet) · [GET /pets/views/pets-of-owner](#op-petsofowner) · [GET /pets/views/pet-by-chip](#op-petbychip) · [POST /pets/{id}/update](#op-updatepet) · [POST /pets/{id}/set-chip](#op-setchip) · [POST /pets/{id}/add-allergy](#op-addallergy) · [POST /pets/{id}/remove-allergy](#op-removeallergy) · [POST /pets/{id}/update-extra](#op-updateextra) · [POST /pets/{id}/mark-deceased](#op-markdeceased) · [POST /pets/{id}/delete](#op-deletepet)
- [15. Запись на приём](#api-appointment) — [GET /appointments/{id}](#op-getappointment) · [GET /appointments/views/appointments-of-owner](#op-appointmentsofowner) · [GET /appointments/views/clinic-day](#op-clinicday) · [GET /appointments/views/appointments-on-closed-days](#op-appointmentsoncloseddays) · [POST /appointments/request](#op-request) · [POST /appointments/book](#op-book) · [POST /appointments/walk-in](#op-walkin) · [POST /appointments/{id}/confirm](#op-confirm) · [POST /appointments/{id}/cancel](#op-cancel) · [POST /appointments/{id}/check-in](#op-checkin) · [POST /appointments/{id}/reschedule](#op-reschedule) · [POST /appointments/{id}/start-visit](#op-startvisit)
- [16. Филиал](#api-clinic) — [GET /clinics/{id}](#op-getclinic) · [GET /clinics/views/open-clinics](#op-openclinics) · [GET /clinics/views/clinics-of-staff](#op-clinicsofstaff) · [POST /clinics](#op-openclinic) · [POST /clinics/{id}/set-hours](#op-sethours) · [POST /clinics/{id}/work-on-holiday](#op-workonholiday) · [POST /clinics/{id}/close-on-holiday](#op-closeonholiday) · [POST /clinics/{id}/update-info](#op-updateinfo) · [POST /clinics/{id}/assign-staff](#op-assignstaff) · [POST /clinics/{id}/unassign-staff](#op-unassignstaff) · [POST /clinics/{id}/receive-drug](#op-receivedrug) · [POST /clinics/{id}/suspend](#op-suspend) · [POST /clinics/{id}/resume](#op-resume)
- [17. Календарь сети](#api-calendar) — [GET /calendars/{id}](#op-getcalendar) · [POST /calendars/{id}/plan-year](#op-planyear) · [POST /calendars/{id}/set-day](#op-setday)
- [18. Направление на анализ](#api-laborder) — [GET /lab-orders/{id}](#op-getlaborder) · [GET /lab-orders/views/lab-orders-of-visit](#op-labordersofvisit) · [GET /lab-orders/views/lab-order-with-result](#op-laborderwithresult) · [POST /lab-orders/{id}/resend](#op-resendlaborder) · [POST /lab-orders/{id}/cancel](#op-cancellaborder) · [POST /lab-orders/{id}/review-lab-result](#op-reviewlabresult) · [GET /lab-orders/{id}/files/{file}](#op-openlaborderfile)
- [19. Вид животного](#api-dictspecies) — [GET /dict-specieses/{id}](#op-getdictspecies) · [GET /dict-specieses/views/dict-species-list](#op-dictspecieslist) · [POST /dict-specieses/{id}/update](#op-updatedictspecies) · [POST /dict-specieses/{id}/set-dict-species-active](#op-setdictspeciesactive)
- [20. Прочее](#api-other) — [GET /notifications](#op-listnotifications)
- [21. Схемы](#api-schemas) — [InvoiceLineView](#s-invoicelineview) · [PaymentView](#s-paymentview) · [PrescriptionView](#s-prescriptionview) · [VisitDrugView](#s-visitdrugview) · [VisitFileView](#s-visitfileview) · [AppointmentSlotView](#s-appointmentslotview) · [DrugLeftView](#s-drugleftview) · [RevenueRowView](#s-revenuerowview) · [BreedView](#s-breedview) · [PriceItemView](#s-priceitemview) · [DiagnosisView](#s-diagnosisview) · [VaccineView](#s-vaccineview) · [DrugView](#s-drugview) · [StaffView](#s-staffview) · [OwnerView](#s-ownerview) · [InvoiceView](#s-invoiceview) · [DrugBatchView](#s-drugbatchview) · [DrugStockView](#s-drugstockview) · [DrugIssueView](#s-drugissueview) · [VisitView](#s-visitview) · [VaccinationView](#s-vaccinationview) · [PetView](#s-petview) · [AppointmentView](#s-appointmentview) · [ClinicView](#s-clinicview) · [CalendarView](#s-calendarview) · [LabOrderView](#s-laborderview) · [DictSpeciesView](#s-dictspeciesview) · [CreateBreedRequest](#s-createbreedrequest) · [UpdateBreedRequest](#s-updatebreedrequest) · [SetBreedActiveRequest](#s-setbreedactiverequest) · [CreatePriceItemRequest](#s-createpriceitemrequest) · [UpdatePriceItemRequest](#s-updatepriceitemrequest) · [SetPriceItemActiveRequest](#s-setpriceitemactiverequest) · [CreateDiagnosisRequest](#s-creatediagnosisrequest) · [UpdateDiagnosisRequest](#s-updatediagnosisrequest) · [SetDiagnosisActiveRequest](#s-setdiagnosisactiverequest) · [CreateVaccineRequest](#s-createvaccinerequest) · [UpdateVaccineRequest](#s-updatevaccinerequest) · [SetVaccineActiveRequest](#s-setvaccineactiverequest) · [CreateDrugRequest](#s-createdrugrequest) · [UpdateDrugRequest](#s-updatedrugrequest) · [SetDrugActiveRequest](#s-setdrugactiverequest) · [HireRequest](#s-hirerequest) · [ChangePositionRequest](#s-changepositionrequest) · [DismissRequest](#s-dismissrequest) · [RegisterRequest](#s-registerrequest) · [UpdateContactsRequest](#s-updatecontactsrequest) · [AddPetRequest](#s-addpetrequest) · [BlockRequest](#s-blockrequest) · [UnblockRequest](#s-unblockrequest) · [DeleteOwnerRequest](#s-deleteownerrequest) · [PayRequest](#s-payrequest) · [PayByInsuranceRequest](#s-paybyinsurancerequest) · [CancelInvoiceRequest](#s-cancelinvoicerequest) · [RefundRequest](#s-refundrequest) · [WriteOffBatchRequest](#s-writeoffbatchrequest) · [RecordExamRequest](#s-recordexamrequest) · [PrescribeRequest](#s-prescriberequest) · [AddServiceRequest](#s-addservicerequest) · [RemoveServiceRequest](#s-removeservicerequest) · [GiveDrugRequest](#s-givedrugrequest) · [RemoveDrugRequest](#s-removedrugrequest) · [OrderLabTestRequest](#s-orderlabtestrequest) · [VaccinateRequest](#s-vaccinaterequest) · [RemoveFileRequest](#s-removefilerequest) · [CompleteRequest](#s-completerequest) · [UpdatePetRequest](#s-updatepetrequest) · [SetChipRequest](#s-setchiprequest) · [AddAllergyRequest](#s-addallergyrequest) · [RemoveAllergyRequest](#s-removeallergyrequest) · [UpdateExtraRequest](#s-updateextrarequest) · [MarkDeceasedRequest](#s-markdeceasedrequest) · [DeletePetRequest](#s-deletepetrequest) · [RequestRequest](#s-requestrequest) · [BookRequest](#s-bookrequest) · [WalkInRequest](#s-walkinrequest) · [ConfirmRequest](#s-confirmrequest) · [CancelRequest](#s-cancelrequest) · [CheckInRequest](#s-checkinrequest) · [RescheduleRequest](#s-reschedulerequest) · [StartVisitRequest](#s-startvisitrequest) · [OpenClinicRequest](#s-openclinicrequest) · [SetHoursRequest](#s-sethoursrequest) · [WorkOnHolidayRequest](#s-workonholidayrequest) · [CloseOnHolidayRequest](#s-closeonholidayrequest) · [UpdateInfoRequest](#s-updateinforequest) · [AssignStaffRequest](#s-assignstaffrequest) · [UnassignStaffRequest](#s-unassignstaffrequest) · [ReceiveDrugRequest](#s-receivedrugrequest) · [SuspendRequest](#s-suspendrequest) · [ResumeRequest](#s-resumerequest) · [PlanYearRequest](#s-planyearrequest) · [SetDayRequest](#s-setdayrequest) · [ResendLabOrderRequest](#s-resendlaborderrequest) · [CancelLabOrderRequest](#s-cancellaborderrequest) · [ReviewLabResultRequest](#s-reviewlabresultrequest) · [UpdateDictSpeciesRequest](#s-updatedictspeciesrequest) · [SetDictSpeciesActiveRequest](#s-setdictspeciesactiverequest) · [Error](#s-error) · [BreedList](#s-breedlist) · [PriceItemList](#s-priceitemlist) · [DiagnosisList](#s-diagnosislist) · [VaccineList](#s-vaccinelist) · [DrugList](#s-druglist) · [StaffList](#s-stafflist) · [OwnerList](#s-ownerlist) · [InvoiceList](#s-invoicelist) · [RevenueRowList](#s-revenuerowlist) · [DrugBatchList](#s-drugbatchlist) · [DrugLeftList](#s-drugleftlist) · [VisitList](#s-visitlist) · [VaccinationList](#s-vaccinationlist) · [PetList](#s-petlist) · [AppointmentList](#s-appointmentlist) · [AppointmentSlotList](#s-appointmentslotlist) · [ClinicList](#s-cliniclist) · [LabOrderList](#s-laborderlist) · [DictSpeciesList](#s-dictspecieslist) · [NotificationView](#s-notificationview) · [NotificationList](#s-notificationlist)

<a id="api-breed"></a>

## 1. Порода · `Breed`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/breeds/{id}`](#op-getbreed) | Порода по id | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/breeds/views/breed-list`](#op-breedlist) | BreedList | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| POST | [`/breeds`](#op-createbreed) | Добавить значение | администратор сети |
| POST | [`/breeds/{id}/update`](#op-updatebreed) | Исправить значение | администратор сети |
| POST | [`/breeds/{id}/set-breed-active`](#op-setbreedactive) | Действует / не действует | администратор сети |

<a id="op-getbreed"></a>

### 1.1. GET `/breeds/{id}` — Порода по id

- **В модели:** [Порода по id](model.md#breed).
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Breed — [BreedView](#s-breedview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-breedlist"></a>

### 1.2. GET `/breeds/views/breed-list` — BreedList

- **В модели:** [BreedList](model.md#breedlist) — `BreedList: true`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Breed по порядку — [BreedList](#s-breedlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createbreed"></a>

### 1.3. POST `/breeds` — Добавить значение

- **В модели:** [Добавить значение](model.md#createbreed) — `CreateBreed: создаёт Breed → Active`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [CreateBreedRequest](#s-createbreedrequest).
- **Ответ 201:** создан Breed — [BreedView](#s-breedview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryCodeInvalid](model.md#dictionarycodeinvalid) `DictionaryCodeInvalid`, [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-updatebreed"></a>

### 1.4. POST `/breeds/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatebreed) — `UpdateBreed: Active, Inactive → статус не меняется`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdateBreedRequest](#s-updatebreedrequest).
- **Ответ 200:** Breed после команды — [BreedView](#s-breedview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-setbreedactive"></a>

### 1.5. POST `/breeds/{id}/set-breed-active` — Действует / не действует

- **В модели:** [Действует / не действует](model.md#setbreedactive) — `SetBreedActive: Active, Inactive → Active | Inactive`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetBreedActiveRequest](#s-setbreedactiverequest) (можно пустое).
- **Ответ 200:** Breed после команды — [BreedView](#s-breedview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes).

[↑ к содержанию](#содержание)

<a id="api-priceitem"></a>

## 2. Услуга · `PriceItem`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/price-items/{id}`](#op-getpriceitem) | Услуга по id | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/price-items/views/price-item-list`](#op-priceitemlist) | PriceItemList | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| POST | [`/price-items`](#op-createpriceitem) | Добавить значение | администратор сети |
| POST | [`/price-items/{id}/update`](#op-updatepriceitem) | Исправить значение | администратор сети |
| POST | [`/price-items/{id}/set-price-item-active`](#op-setpriceitemactive) | Действует / не действует | администратор сети |

<a id="op-getpriceitem"></a>

### 2.1. GET `/price-items/{id}` — Услуга по id

- **В модели:** [Услуга по id](model.md#priceitem).
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** PriceItem — [PriceItemView](#s-priceitemview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-priceitemlist"></a>

### 2.2. GET `/price-items/views/price-item-list` — PriceItemList

- **В модели:** [PriceItemList](model.md#priceitemlist) — `PriceItemList: true`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** PriceItem по порядку — [PriceItemList](#s-priceitemlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createpriceitem"></a>

### 2.3. POST `/price-items` — Добавить значение

- **В модели:** [Добавить значение](model.md#createpriceitem) — `CreatePriceItem: создаёт PriceItem → Active`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [CreatePriceItemRequest](#s-createpriceitemrequest).
- **Ответ 201:** создан PriceItem — [PriceItemView](#s-priceitemview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryCodeInvalid](model.md#dictionarycodeinvalid) `DictionaryCodeInvalid`, [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-updatepriceitem"></a>

### 2.4. POST `/price-items/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatepriceitem) — `UpdatePriceItem: Active, Inactive → статус не меняется`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdatePriceItemRequest](#s-updatepriceitemrequest).
- **Ответ 200:** PriceItem после команды — [PriceItemView](#s-priceitemview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-setpriceitemactive"></a>

### 2.5. POST `/price-items/{id}/set-price-item-active` — Действует / не действует

- **В модели:** [Действует / не действует](model.md#setpriceitemactive) — `SetPriceItemActive: Active, Inactive → Active | Inactive`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetPriceItemActiveRequest](#s-setpriceitemactiverequest) (можно пустое).
- **Ответ 200:** PriceItem после команды — [PriceItemView](#s-priceitemview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes).

[↑ к содержанию](#содержание)

<a id="api-diagnosis"></a>

## 3. Диагноз · `Diagnosis`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/diagnosises/{id}`](#op-getdiagnosis) | Диагноз по id | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/diagnosises/views/diagnosis-list`](#op-diagnosislist) | DiagnosisList | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| POST | [`/diagnosises`](#op-creatediagnosis) | Добавить значение | администратор сети |
| POST | [`/diagnosises/{id}/update`](#op-updatediagnosis) | Исправить значение | администратор сети |
| POST | [`/diagnosises/{id}/set-diagnosis-active`](#op-setdiagnosisactive) | Действует / не действует | администратор сети |

<a id="op-getdiagnosis"></a>

### 3.1. GET `/diagnosises/{id}` — Диагноз по id

- **В модели:** [Диагноз по id](model.md#diagnosis).
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Diagnosis — [DiagnosisView](#s-diagnosisview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-diagnosislist"></a>

### 3.2. GET `/diagnosises/views/diagnosis-list` — DiagnosisList

- **В модели:** [DiagnosisList](model.md#diagnosislist) — `DiagnosisList: true`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Diagnosis по порядку — [DiagnosisList](#s-diagnosislist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-creatediagnosis"></a>

### 3.3. POST `/diagnosises` — Добавить значение

- **В модели:** [Добавить значение](model.md#creatediagnosis) — `CreateDiagnosis: создаёт Diagnosis → Active`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [CreateDiagnosisRequest](#s-creatediagnosisrequest).
- **Ответ 201:** создан Diagnosis — [DiagnosisView](#s-diagnosisview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryCodeInvalid](model.md#dictionarycodeinvalid) `DictionaryCodeInvalid`, [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-updatediagnosis"></a>

### 3.4. POST `/diagnosises/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatediagnosis) — `UpdateDiagnosis: Active, Inactive → статус не меняется`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdateDiagnosisRequest](#s-updatediagnosisrequest).
- **Ответ 200:** Diagnosis после команды — [DiagnosisView](#s-diagnosisview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-setdiagnosisactive"></a>

### 3.5. POST `/diagnosises/{id}/set-diagnosis-active` — Действует / не действует

- **В модели:** [Действует / не действует](model.md#setdiagnosisactive) — `SetDiagnosisActive: Active, Inactive → Active | Inactive`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetDiagnosisActiveRequest](#s-setdiagnosisactiverequest) (можно пустое).
- **Ответ 200:** Diagnosis после команды — [DiagnosisView](#s-diagnosisview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes).

[↑ к содержанию](#содержание)

<a id="api-vaccine"></a>

## 4. Вакцина · `Vaccine`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/vaccines/{id}`](#op-getvaccine) | Вакцина по id | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/vaccines/views/vaccine-list`](#op-vaccinelist) | VaccineList | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| POST | [`/vaccines`](#op-createvaccine) | Добавить значение | администратор сети |
| POST | [`/vaccines/{id}/update`](#op-updatevaccine) | Исправить значение | администратор сети |
| POST | [`/vaccines/{id}/set-vaccine-active`](#op-setvaccineactive) | Действует / не действует | администратор сети |

<a id="op-getvaccine"></a>

### 4.1. GET `/vaccines/{id}` — Вакцина по id

- **В модели:** [Вакцина по id](model.md#vaccine).
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Vaccine — [VaccineView](#s-vaccineview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-vaccinelist"></a>

### 4.2. GET `/vaccines/views/vaccine-list` — VaccineList

- **В модели:** [VaccineList](model.md#vaccinelist) — `VaccineList: true`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Vaccine по порядку — [VaccineList](#s-vaccinelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createvaccine"></a>

### 4.3. POST `/vaccines` — Добавить значение

- **В модели:** [Добавить значение](model.md#createvaccine) — `CreateVaccine: создаёт Vaccine → Active`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [CreateVaccineRequest](#s-createvaccinerequest).
- **Ответ 201:** создан Vaccine — [VaccineView](#s-vaccineview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryCodeInvalid](model.md#dictionarycodeinvalid) `DictionaryCodeInvalid`, [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-updatevaccine"></a>

### 4.4. POST `/vaccines/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatevaccine) — `UpdateVaccine: Active, Inactive → статус не меняется`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdateVaccineRequest](#s-updatevaccinerequest).
- **Ответ 200:** Vaccine после команды — [VaccineView](#s-vaccineview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-setvaccineactive"></a>

### 4.5. POST `/vaccines/{id}/set-vaccine-active` — Действует / не действует

- **В модели:** [Действует / не действует](model.md#setvaccineactive) — `SetVaccineActive: Active, Inactive → Active | Inactive`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetVaccineActiveRequest](#s-setvaccineactiverequest) (можно пустое).
- **Ответ 200:** Vaccine после команды — [VaccineView](#s-vaccineview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes).

[↑ к содержанию](#содержание)

<a id="api-drug"></a>

## 5. Препарат · `Drug`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/drugs/{id}`](#op-getdrug) | Препарат по id | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/drugs/views/drug-list`](#op-druglist) | DrugList | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| POST | [`/drugs`](#op-createdrug) | Добавить значение | администратор сети |
| POST | [`/drugs/{id}/update`](#op-updatedrug) | Исправить значение | администратор сети |
| POST | [`/drugs/{id}/set-drug-active`](#op-setdrugactive) | Действует / не действует | администратор сети |

<a id="op-getdrug"></a>

### 5.1. GET `/drugs/{id}` — Препарат по id

- **В модели:** [Препарат по id](model.md#drug).
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Drug — [DrugView](#s-drugview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-druglist"></a>

### 5.2. GET `/drugs/views/drug-list` — DrugList

- **В модели:** [DrugList](model.md#druglist) — `DrugList: true`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Drug по порядку — [DrugList](#s-druglist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createdrug"></a>

### 5.3. POST `/drugs` — Добавить значение

- **В модели:** [Добавить значение](model.md#createdrug) — `CreateDrug: создаёт Drug → Active`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [CreateDrugRequest](#s-createdrugrequest).
- **Ответ 201:** создан Drug — [DrugView](#s-drugview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryCodeInvalid](model.md#dictionarycodeinvalid) `DictionaryCodeInvalid`, [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-updatedrug"></a>

### 5.4. POST `/drugs/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatedrug) — `UpdateDrug: Active, Inactive → статус не меняется`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdateDrugRequest](#s-updatedrugrequest).
- **Ответ 200:** Drug после команды — [DrugView](#s-drugview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-setdrugactive"></a>

### 5.5. POST `/drugs/{id}/set-drug-active` — Действует / не действует

- **В модели:** [Действует / не действует](model.md#setdrugactive) — `SetDrugActive: Active, Inactive → Active | Inactive`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetDrugActiveRequest](#s-setdrugactiverequest) (можно пустое).
- **Ответ 200:** Drug после команды — [DrugView](#s-drugview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes).

[↑ к содержанию](#содержание)

<a id="api-staff"></a>

## 6. Сотрудник · `Staff`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/staffs/{id}`](#op-getstaff) | Сотрудник по id | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/staffs/views/staff-by-position`](#op-staffbyposition) | Сотрудники по должности | администратор сети, управляющий филиалом |
| POST | [`/staffs`](#op-hire) | Принять на работу | администратор сети |
| POST | [`/staffs/{id}/change-position`](#op-changeposition) | Сменить должность | администратор сети |
| POST | [`/staffs/{id}/dismiss`](#op-dismiss) | Уволить | администратор сети |

<a id="op-getstaff"></a>

### 6.1. GET `/staffs/{id}` — Сотрудник по id

- **В модели:** [Сотрудник по id](model.md#staff).
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Staff — [StaffView](#s-staffview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-staffbyposition"></a>

### 6.2. GET `/staffs/views/staff-by-position` — Сотрудники по должности

- **В модели:** [Сотрудники по должности](model.md#staffbyposition) — `StaffByPosition: self.status == 'Active' && self.position == input.position`.
- **Кто:** администратор сети, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `position` (в запросе, строка (`Vet`, `Nurse`, `Receptionist`, `Manager`)).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Staff по порядку — [StaffList](#s-stafflist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-hire"></a>

### 6.3. POST `/staffs` — Принять на работу

- **В модели:** [Принять на работу](model.md#hire) — `Hire: создаёт Staff → Active`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [HireRequest](#s-hirerequest).
- **Ответ 201:** создан Staff — [StaffView](#s-staffview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [EmployeeIdInvalid](model.md#employeeidinvalid) `EmployeeIdInvalid`, [NameEmpty](model.md#nameempty) `NameEmpty`, [StaffIsDismissed](model.md#staffisdismissed) `StaffIsDismissed`.

<a id="op-changeposition"></a>

### 6.4. POST `/staffs/{id}/change-position` — Сменить должность

- **В модели:** [Сменить должность](model.md#changeposition) — `ChangePosition: Active → статус не меняется`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [ChangePositionRequest](#s-changepositionrequest).
- **Ответ 200:** Staff после команды — [StaffView](#s-staffview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [StaffIsDismissed](model.md#staffisdismissed) `StaffIsDismissed`.

<a id="op-dismiss"></a>

### 6.5. POST `/staffs/{id}/dismiss` — Уволить

- **В модели:** [Уволить](model.md#dismiss) — `Dismiss: Active → Dismissed`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [DismissRequest](#s-dismissrequest) (можно пустое).
- **Ответ 200:** Staff после команды — [StaffView](#s-staffview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [StaffIsDismissed](model.md#staffisdismissed) `StaffIsDismissed`.

[↑ к содержанию](#содержание)

<a id="api-owner"></a>

## 7. Владелец · `Owner`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/owners/{id}`](#op-getowner) | Владелец по id | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/owners/views/owner-by-phone`](#op-ownerbyphone) | Владелец по телефону | администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/owners/views/find-owners`](#op-findowners) | Поиск владельца | администратор регистратуры, врач, медсестра, управляющий филиалом |
| POST | [`/owners`](#op-register) | Зарегистрировать владельца | администратор регистратуры |
| POST | [`/owners/{id}/update-contacts`](#op-updatecontacts) | Изменить контакты | владелец питомца, администратор регистратуры |
| POST | [`/owners/{id}/add-pet`](#op-addpet) | Завести питомца | владелец питомца, администратор регистратуры |
| POST | [`/owners/{id}/block`](#op-block) | Заблокировать | управляющий филиалом |
| POST | [`/owners/{id}/unblock`](#op-unblock) | Разблокировать | управляющий филиалом |
| POST | [`/owners/{id}/delete`](#op-deleteowner) | Удалить владельца | администратор регистратуры, управляющий филиалом |

<a id="op-getowner"></a>

### 7.1. GET `/owners/{id}` — Владелец по id

- **В модели:** [Владелец по id](model.md#owner).
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Owner — [OwnerView](#s-ownerview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-ownerbyphone"></a>

### 7.2. GET `/owners/views/owner-by-phone` — Владелец по телефону

- **В модели:** [Владелец по телефону](model.md#ownerbyphone) — `OwnerByPhone: self.phone == input.phone`.
- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `phone` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Owner по порядку — [OwnerList](#s-ownerlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-findowners"></a>

### 7.3. GET `/owners/views/find-owners` — Поиск владельца

- **В модели:** [Поиск владельца](model.md#findowners) — `FindOwners: words(input.q).all(w, (self.name + ' ' + self.phone).lower().contains(w))`.
- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `q` (в запросе, строка); `after` (в запросе, строка, необязательный); `limit` (в запросе, целое, необязательный).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Owner по порядку — [OwnerList](#s-ownerlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [QueryEmpty](model.md#queryempty) `QueryEmpty`.

<a id="op-register"></a>

### 7.4. POST `/owners` — Зарегистрировать владельца

- **В модели:** [Зарегистрировать владельца](model.md#register) — `Register: создаёт Owner → Active`.
- **Кто:** администратор регистратуры.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [RegisterRequest](#s-registerrequest).
- **Ответ 201:** создан Owner — [OwnerView](#s-ownerview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [EmailInvalid](model.md#emailinvalid) `EmailInvalid`, [NameEmpty](model.md#nameempty) `NameEmpty`, [PhoneInvalid](model.md#phoneinvalid) `PhoneInvalid`, [PhoneTaken](model.md#phonetaken) `PhoneTaken`.

<a id="op-updatecontacts"></a>

### 7.5. POST `/owners/{id}/update-contacts` — Изменить контакты

- **В модели:** [Изменить контакты](model.md#updatecontacts) — `UpdateContacts: Active, Blocked → статус не меняется`.
- **Кто:** владелец питомца, администратор регистратуры.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdateContactsRequest](#s-updatecontactsrequest).
- **Ответ 200:** Owner после команды — [OwnerView](#s-ownerview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [EmailInvalid](model.md#emailinvalid) `EmailInvalid`, [NameEmpty](model.md#nameempty) `NameEmpty`, [NotYourRecord](model.md#notyourrecord) `NotYourRecord`, [PhoneInvalid](model.md#phoneinvalid) `PhoneInvalid`, [PhoneTaken](model.md#phonetaken) `PhoneTaken`.

<a id="op-addpet"></a>

### 7.6. POST `/owners/{id}/add-pet` — Завести питомца

- **В модели:** [Завести питомца](model.md#addpet) — `AddPet: Active → статус не меняется`.
- **Кто:** владелец питомца, администратор регистратуры.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [AddPetRequest](#s-addpetrequest).
- **Ответ 200:** Owner после команды — [OwnerView](#s-ownerview); заголовки `ETag`.
- **Ответ 201:** создан Pet — [PetView](#s-petview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [BreedOfOtherSpecies](model.md#breedofotherspecies) `BreedOfOtherSpecies`, [ChipTaken](model.md#chiptaken) `ChipTaken`, [NameEmpty](model.md#nameempty) `NameEmpty`, [NotYourRecord](model.md#notyourrecord) `NotYourRecord`, [OwnerBlocked](model.md#ownerblocked) `OwnerBlocked`, [PhoneTaken](model.md#phonetaken) `PhoneTaken`.

<a id="op-block"></a>

### 7.7. POST `/owners/{id}/block` — Заблокировать

- **В модели:** [Заблокировать](model.md#block) — `Block: Active → Blocked`.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [BlockRequest](#s-blockrequest).
- **Ответ 200:** Owner после команды — [OwnerView](#s-ownerview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [OwnerBlocked](model.md#ownerblocked) `OwnerBlocked`, [PhoneTaken](model.md#phonetaken) `PhoneTaken`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`.

<a id="op-unblock"></a>

### 7.8. POST `/owners/{id}/unblock` — Разблокировать

- **В модели:** [Разблокировать](model.md#unblock) — `Unblock: Blocked → Active`.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UnblockRequest](#s-unblockrequest) (можно пустое).
- **Ответ 200:** Owner после команды — [OwnerView](#s-ownerview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [OwnerNotBlocked](model.md#ownernotblocked) `OwnerNotBlocked`, [PhoneTaken](model.md#phonetaken) `PhoneTaken`.

<a id="op-deleteowner"></a>

### 7.9. POST `/owners/{id}/delete` — Удалить владельца

- **В модели:** [Удалить владельца](model.md#deleteowner) — `DeleteOwner: Active → запись удаляется`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [DeleteOwnerRequest](#s-deleteownerrequest).
- **Ответ 204:** Owner удалён: записи больше нет.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ChipTaken](model.md#chiptaken) `ChipTaken`, [OwnerBlocked](model.md#ownerblocked) `OwnerBlocked`, [OwnerHasHistory](model.md#ownerhashistory) `OwnerHasHistory`, [PetDeceased](model.md#petdeceased) `PetDeceased`, [PetHasHistory](model.md#pethashistory) `PetHasHistory`, [PhoneTaken](model.md#phonetaken) `PhoneTaken`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`.

[↑ к содержанию](#содержание)

<a id="api-invoice"></a>

## 8. Счёт · `Invoice`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/invoices/{id}`](#op-getinvoice) | Счёт по id | владелец питомца, администратор регистратуры, управляющий филиалом, администратор сети |
| GET | [`/invoices/views/invoices-of-owner`](#op-invoicesofowner) | Мои счета | владелец питомца, администратор регистратуры, управляющий филиалом |
| GET | [`/invoices/views/unpaid-invoices`](#op-unpaidinvoices) | К оплате | администратор регистратуры, управляющий филиалом |
| GET | [`/invoices/views/unpaid-invoices/count`](#op-unpaidinvoicescount) | К оплате · количество | администратор регистратуры, управляющий филиалом |
| GET | [`/invoices/views/clinic-revenue`](#op-clinicrevenue) | Выручка филиала по месяцам | управляющий филиалом, администратор сети |
| POST | [`/invoices/{id}/pay`](#op-pay) | Принять оплату | администратор регистратуры, управляющий филиалом |
| POST | [`/invoices/{id}/pay-by-insurance`](#op-paybyinsurance) | Оплатить страховкой | администратор регистратуры, управляющий филиалом |
| POST | [`/invoices/{id}/cancel`](#op-cancelinvoice) | Отменить счёт | управляющий филиалом |
| POST | [`/invoices/{id}/refund`](#op-refund) | Вернуть оплату | управляющий филиалом |

<a id="op-getinvoice"></a>

### 8.1. GET `/invoices/{id}` — Счёт по id

- **В модели:** [Счёт по id](model.md#invoice).
- **Кто:** владелец питомца, администратор регистратуры, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Invoice — [InvoiceView](#s-invoiceview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-invoicesofowner"></a>

### 8.2. GET `/invoices/views/invoices-of-owner` — Мои счета

- **В модели:** [Мои счета](model.md#invoicesofowner) — `InvoicesOfOwner: self.ownerId == input.ownerId && (actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || (actor.id in clinic.receptionistIds || actor.id in clinic.managerIds))`.
- **Кто:** владелец питомца, администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `ownerId` (в запросе, строка); `after` (в запросе, строка, необязательный); `limit` (в запросе, целое, необязательный); `sort` (в запросе, строка, необязательный).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Invoice по порядку — [InvoiceList](#s-invoicelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotYourRecord](model.md#notyourrecord) `NotYourRecord`.

<a id="op-unpaidinvoices"></a>

### 8.3. GET `/invoices/views/unpaid-invoices` — К оплате

- **В модели:** [К оплате](model.md#unpaidinvoices) — `UnpaidInvoices: self.clinicId == input.clinicId && self.status in ['Issued', 'PartiallyPaid']`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `clinicId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Invoice по порядку — [InvoiceList](#s-invoicelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`.

<a id="op-unpaidinvoicescount"></a>

### 8.4. GET `/invoices/views/unpaid-invoices/count` — К оплате · количество

- **В модели:** [К оплате · количество](model.md#unpaidinvoices) — `UnpaidInvoicesCount: сколько записей (@count)`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `clinicId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** сколько записей — объект.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`.

<a id="op-clinicrevenue"></a>

### 8.5. GET `/invoices/views/clinic-revenue` — Выручка филиала по месяцам

- **В модели:** [Выручка филиала по месяцам](model.md#clinicrevenue) — `ClinicRevenue: self.clinicId == input.clinicId && self.status in ['Issued', 'PartiallyPaid', 'Paid']`.
- **Кто:** управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `clinicId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** RevenueRow по порядку — [RevenueRowList](#s-revenuerowlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`.

<a id="op-pay"></a>

### 8.6. POST `/invoices/{id}/pay` — Принять оплату

- **В модели:** [Принять оплату](model.md#pay) — `Pay: Issued, PartiallyPaid → Paid | PartiallyPaid`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [PayRequest](#s-payrequest).
- **Ответ 200:** Invoice после команды — [InvoiceView](#s-invoiceview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyPaid](model.md#alreadypaid) `AlreadyPaid`, [AmountInvalid](model.md#amountinvalid) `AmountInvalid`, [InvoiceClosed](model.md#invoiceclosed) `InvoiceClosed`, [InvoiceNumberTaken](model.md#invoicenumbertaken) `InvoiceNumberTaken`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [Overpayment](model.md#overpayment) `Overpayment`, [UseInsurancePayment](model.md#useinsurancepayment) `UseInsurancePayment`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-paybyinsurance"></a>

### 8.7. POST `/invoices/{id}/pay-by-insurance` — Оплатить страховкой

- **В модели:** [Оплатить страховкой](model.md#paybyinsurance) — `PayByInsurance: Issued, PartiallyPaid → Paid | PartiallyPaid`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [PayByInsuranceRequest](#s-paybyinsurancerequest).
- **Ответ 200:** Invoice после команды — [InvoiceView](#s-invoiceview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyPaid](model.md#alreadypaid) `AlreadyPaid`, [AmountInvalid](model.md#amountinvalid) `AmountInvalid`, [InsuranceAlreadyUsed](model.md#insurancealreadyused) `InsuranceAlreadyUsed`, [InsuranceDenied](model.md#insurancedenied) `InsuranceDenied`, [InvoiceClosed](model.md#invoiceclosed) `InvoiceClosed`, [InvoiceNumberTaken](model.md#invoicenumbertaken) `InvoiceNumberTaken`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [Overpayment](model.md#overpayment) `Overpayment`, [PolicyEmpty](model.md#policyempty) `PolicyEmpty`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-cancelinvoice"></a>

### 8.8. POST `/invoices/{id}/cancel` — Отменить счёт

- **В модели:** [Отменить счёт](model.md#cancelinvoice) — `CancelInvoice: Issued → Cancelled`.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [CancelInvoiceRequest](#s-cancelinvoicerequest).
- **Ответ 200:** Invoice после команды — [InvoiceView](#s-invoiceview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [HasPayments](model.md#haspayments) `HasPayments`, [InvoiceClosed](model.md#invoiceclosed) `InvoiceClosed`, [InvoiceNumberTaken](model.md#invoicenumbertaken) `InvoiceNumberTaken`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`.

<a id="op-refund"></a>

### 8.9. POST `/invoices/{id}/refund` — Вернуть оплату

- **В модели:** [Вернуть оплату](model.md#refund) — `Refund: Paid, PartiallyPaid → Refunded`.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RefundRequest](#s-refundrequest).
- **Ответ 200:** Invoice после команды — [InvoiceView](#s-invoiceview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [InvoiceClosed](model.md#invoiceclosed) `InvoiceClosed`, [InvoiceNumberTaken](model.md#invoicenumbertaken) `InvoiceNumberTaken`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NothingToRefund](model.md#nothingtorefund) `NothingToRefund`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-drugbatch"></a>

## 9. Партия препарата · `DrugBatch`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/drug-batches/{id}`](#op-getdrugbatch) | Партия препарата по id | администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| GET | [`/drug-batches/views/drugs-expiring-soon`](#op-drugsexpiringsoon) | Скоро истекает срок | управляющий филиалом |
| GET | [`/drug-batches/views/expired-batches`](#op-expiredbatches) | Списать | управляющий филиалом |
| POST | [`/drug-batches/{id}/write-off-batch`](#op-writeoffbatch) | Списать партию | управляющий филиалом |

<a id="op-getdrugbatch"></a>

### 9.1. GET `/drug-batches/{id}` — Партия препарата по id

- **В модели:** [Партия препарата по id](model.md#drugbatch).
- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** DrugBatch — [DrugBatchView](#s-drugbatchview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-drugsexpiringsoon"></a>

### 9.2. GET `/drug-batches/views/drugs-expiring-soon` — Скоро истекает срок

- **В модели:** [Скоро истекает срок](model.md#drugsexpiringsoon) — `DrugsExpiringSoon: self.clinicId == input.clinicId && self.status == 'InStock' && self.expiresOn >= date(now) && self.expiresOn <= addDays(date(now), 30) && actor.id in clinic.managerIds`.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `clinicId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** DrugBatch по порядку — [DrugBatchList](#s-drugbatchlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-expiredbatches"></a>

### 9.3. GET `/drug-batches/views/expired-batches` — Списать

- **В модели:** [Списать](model.md#expiredbatches) — `ExpiredBatches: self.clinicId == input.clinicId && self.status == 'Expired' && actor.id in clinic.managerIds`.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `clinicId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** DrugBatch по порядку — [DrugBatchList](#s-drugbatchlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-writeoffbatch"></a>

### 9.4. POST `/drug-batches/{id}/write-off-batch` — Списать партию

- **В модели:** [Списать партию](model.md#writeoffbatch) — `WriteOffBatch: InStock, Expired → WrittenOff`.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [WriteOffBatchRequest](#s-writeoffbatchrequest).
- **Ответ 200:** DrugBatch после команды — [DrugBatchView](#s-drugbatchview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [BatchAlreadyReceived](model.md#batchalreadyreceived) `BatchAlreadyReceived`, [BatchExhausted](model.md#batchexhausted) `BatchExhausted`, [BatchWrittenOff](model.md#batchwrittenoff) `BatchWrittenOff`, [NotClinicManager](model.md#notclinicmanager) `NotClinicManager`, [WriteOffReasonEmpty](model.md#writeoffreasonempty) `WriteOffReasonEmpty`.

[↑ к содержанию](#содержание)

<a id="api-drugstock"></a>

## 10. Препарат на складе · `DrugStock`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/drug-stocks/{id}`](#op-getdrugstock) | Препарат на складе по id | администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| GET | [`/drug-stocks/views/drugs-left`](#op-drugsleft) | Остатки филиала | администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |

<a id="op-getdrugstock"></a>

### 10.1. GET `/drug-stocks/{id}` — Препарат на складе по id

- **В модели:** [Препарат на складе по id](model.md#drugstock).
- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** DrugStock — [DrugStockView](#s-drugstockview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-drugsleft"></a>

### 10.2. GET `/drug-stocks/views/drugs-left` — Остатки филиала

- **В модели:** [Остатки филиала](model.md#drugsleft) — `DrugsLeft: self.clinicId == input.clinicId && (actor.role == 'Admin' || actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds)`.
- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `clinicId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** DrugLeft по порядку — [DrugLeftList](#s-drugleftlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

[↑ к содержанию](#содержание)

<a id="api-drugissue"></a>

## 11. Выдача из партии · `DrugIssue`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/drug-issues/{id}`](#op-getdrugissue) | Выдача из партии по id | администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |

<a id="op-getdrugissue"></a>

### 11.1. GET `/drug-issues/{id}` — Выдача из партии по id

- **В модели:** [Выдача из партии по id](model.md#drugissue).
- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** DrugIssue — [DrugIssueView](#s-drugissueview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

[↑ к содержанию](#содержание)

<a id="api-visit"></a>

## 12. Приём · `Visit`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/visits/{id}`](#op-getvisit) | Приём по id | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| GET | [`/visits/views/visits-of-pet`](#op-visitsofpet) | Приёмы питомца | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/visits/views/visit-with-file`](#op-visitwithfile) | Приём с файлом | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| POST | [`/visits/{id}/record-exam`](#op-recordexam) | Записать осмотр | врач |
| POST | [`/visits/{id}/prescribe`](#op-prescribe) | Назначить лечение | врач |
| POST | [`/visits/{id}/add-service`](#op-addservice) | Добавить услугу | врач, медсестра |
| POST | [`/visits/{id}/remove-service`](#op-removeservice) | Убрать услугу | врач, медсестра |
| POST | [`/visits/{id}/give-drug`](#op-givedrug) | Дать препарат | врач, медсестра |
| POST | [`/visits/{id}/remove-drug`](#op-removedrug) | Убрать препарат | врач, медсестра |
| POST | [`/visits/{id}/order-lab-test`](#op-orderlabtest) | Направить на анализ | врач |
| POST | [`/visits/{id}/vaccinate`](#op-vaccinate) | Сделать прививку | врач, медсестра |
| POST | [`/visits/{id}/remove-file`](#op-removefile) | Убрать файл | врач |
| POST | [`/visits/{id}/complete`](#op-complete) | Завершить приём | врач |
| POST | [`/visits/{id}/attach-file`](#op-attachfile) | Приложить файл | врач |
| POST | [`/visits/{id}/attach-consent`](#op-attachconsent) | Приложить согласие | администратор регистратуры, врач |
| GET | [`/visits/{id}/files/{file}`](#op-openvisitfile) | Файл: Приём | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |

<a id="op-getvisit"></a>

### 12.1. GET `/visits/{id}` — Приём по id

- **В модели:** [Приём по id](model.md#visit).
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Visit — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-visitsofpet"></a>

### 12.2. GET `/visits/views/visits-of-pet` — Приёмы питомца

- **В модели:** [Приёмы питомца](model.md#visitsofpet) — `VisitsOfPet: self.petId == input.petId && (actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || (actor.id in clinic.vetIds || actor.id in clinic.nurseIds) || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds)`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `petId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Visit по порядку — [VisitList](#s-visitlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotYourPet](model.md#notyourpet) `NotYourPet`.

<a id="op-visitwithfile"></a>

### 12.3. GET `/visits/views/visit-with-file` — Приём с файлом

- **В модели:** [Приём с файлом](model.md#visitwithfile) — `VisitWithFile: self.id == input.visitId && (actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || (actor.id in clinic.vetIds || actor.id in clinic.nurseIds) || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds) && (self.files.exists(f, f.fileId == input.fileId) || has(self.consent) && self.consent.fileId == input.fileId && actor.role != 'Nurse')`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `visitId` (в запросе, строка); `fileId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Visit по порядку — [VisitList](#s-visitlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-recordexam"></a>

### 12.4. POST `/visits/{id}/record-exam` — Записать осмотр

- **В модели:** [Записать осмотр](model.md#recordexam) — `RecordExam: InProgress → статус не меняется`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [RecordExamRequest](#s-recordexamrequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DiagnosisInactive](model.md#diagnosisinactive) `DiagnosisInactive`, [ExamEmpty](model.md#examempty) `ExamEmpty`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-prescribe"></a>

### 12.5. POST `/visits/{id}/prescribe` — Назначить лечение

- **В модели:** [Назначить лечение](model.md#prescribe) — `Prescribe: InProgress → статус не меняется`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [PrescribeRequest](#s-prescriberequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DaysInvalid](model.md#daysinvalid) `DaysInvalid`, [DosageEmpty](model.md#dosageempty) `DosageEmpty`, [DrugEmpty](model.md#drugempty) `DrugEmpty`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-addservice"></a>

### 12.6. POST `/visits/{id}/add-service` — Добавить услугу

- **В модели:** [Добавить услугу](model.md#addservice) — `AddService: InProgress → статус не меняется`.
- **Кто:** врач, медсестра.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [AddServiceRequest](#s-addservicerequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ConsentMissing](model.md#consentmissing) `ConsentMissing`, [LabTestNeedsOrder](model.md#labtestneedsorder) `LabTestNeedsOrder`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [ServiceAlreadyAdded](model.md#servicealreadyadded) `ServiceAlreadyAdded`, [ServiceInactive](model.md#serviceinactive) `ServiceInactive`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-removeservice"></a>

### 12.7. POST `/visits/{id}/remove-service` — Убрать услугу

- **В модели:** [Убрать услугу](model.md#removeservice) — `RemoveService: InProgress → статус не меняется`.
- **Кто:** врач, медсестра.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [RemoveServiceRequest](#s-removeservicerequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [LabTestNeedsOrder](model.md#labtestneedsorder) `LabTestNeedsOrder`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [ServiceNotAdded](model.md#servicenotadded) `ServiceNotAdded`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-givedrug"></a>

### 12.8. POST `/visits/{id}/give-drug` — Дать препарат

- **В модели:** [Дать препарат](model.md#givedrug) — `GiveDrug: InProgress → InProgress`.
- **Кто:** врач, медсестра.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [GiveDrugRequest](#s-givedrugrequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ответ 201:** создан DrugIssue — [DrugIssueView](#s-drugissueview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [BatchAlreadyExpired](model.md#batchalreadyexpired) `BatchAlreadyExpired`, [BatchAlreadyReceived](model.md#batchalreadyreceived) `BatchAlreadyReceived`, [BatchExhausted](model.md#batchexhausted) `BatchExhausted`, [BatchWrittenOff](model.md#batchwrittenoff) `BatchWrittenOff`, [DrugAlreadyGiven](model.md#drugalreadygiven) `DrugAlreadyGiven`, [DrugOfOtherClinic](model.md#drugofotherclinic) `DrugOfOtherClinic`, [DrugStockExists](model.md#drugstockexists) `DrugStockExists`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NotEnoughDrug](model.md#notenoughdrug) `NotEnoughDrug`, [QuantityInvalid](model.md#quantityinvalid) `QuantityInvalid`, [QuantityTooBig](model.md#quantitytoobig) `QuantityTooBig`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-removedrug"></a>

### 12.9. POST `/visits/{id}/remove-drug` — Убрать препарат

- **В модели:** [Убрать препарат](model.md#removedrug) — `RemoveDrug: InProgress → InProgress`.
- **Кто:** врач, медсестра.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [RemoveDrugRequest](#s-removedrugrequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [BatchAlreadyReceived](model.md#batchalreadyreceived) `BatchAlreadyReceived`, [DrugAlreadyReturned](model.md#drugalreadyreturned) `DrugAlreadyReturned`, [DrugNotGiven](model.md#drugnotgiven) `DrugNotGiven`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-orderlabtest"></a>

### 12.10. POST `/visits/{id}/order-lab-test` — Направить на анализ

- **В модели:** [Направить на анализ](model.md#orderlabtest) — `OrderLabTest: InProgress → InProgress`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [OrderLabTestRequest](#s-orderlabtestrequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ответ 201:** создан LabOrder — [LabOrderView](#s-laborderview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [NotLabTest](model.md#notlabtest) `NotLabTest`, [ServiceAlreadyAdded](model.md#servicealreadyadded) `ServiceAlreadyAdded`, [ServiceInactive](model.md#serviceinactive) `ServiceInactive`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-vaccinate"></a>

### 12.11. POST `/visits/{id}/vaccinate` — Сделать прививку

- **В модели:** [Сделать прививку](model.md#vaccinate) — `Vaccinate: InProgress → InProgress`.
- **Кто:** врач, медсестра.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [VaccinateRequest](#s-vaccinaterequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ответ 201:** создан Vaccination — [VaccinationView](#s-vaccinationview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyVaccinated](model.md#alreadyvaccinated) `AlreadyVaccinated`, [ChipTaken](model.md#chiptaken) `ChipTaken`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [PetDeceased](model.md#petdeceased) `PetDeceased`, [VaccinationRenewed](model.md#vaccinationrenewed) `VaccinationRenewed`, [VaccineInactive](model.md#vaccineinactive) `VaccineInactive`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-removefile"></a>

### 12.12. POST `/visits/{id}/remove-file` — Убрать файл

- **В модели:** [Убрать файл](model.md#removefile) — `RemoveFile: InProgress → статус не меняется`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [RemoveFileRequest](#s-removefilerequest).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [FileNotAttached](model.md#filenotattached) `FileNotAttached`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-complete"></a>

### 12.13. POST `/visits/{id}/complete` — Завершить приём

- **В модели:** [Завершить приём](model.md#complete) — `Complete: InProgress → Completed`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [CompleteRequest](#s-completerequest) (можно пустое).
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ответ 201:** создан Invoice — [InvoiceView](#s-invoiceview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [ExamMissing](model.md#exammissing) `ExamMissing`, [InvoiceNumberTaken](model.md#invoicenumbertaken) `InvoiceNumberTaken`, [NotCheckedIn](model.md#notcheckedin) `NotCheckedIn`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [SlotTaken](model.md#slottaken) `SlotTaken`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-attachfile"></a>

### 12.14. POST `/visits/{id}/attach-file` — Приложить файл

- **В модели:** [Приложить файл](model.md#attachfile) — `AttachFile: InProgress`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ операции: повтор с тем же файлом и параметрами второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), если её ещё можно прочитать; с другими — 409.
- **Тело:** multipart/form-data — `file`: файл с именем, до 20 МБ: application/pdf, image/jpeg, image/png.
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [408](#codes) · [409](#codes) · [412](#codes) · [413](#codes) · [415](#codes) · [422](#codes) · [503](#codes).
- **Отказы по правилам (422):** [FileAlreadyAttached](model.md#filealreadyattached) `FileAlreadyAttached`, [FileEmpty](model.md#fileempty) `FileEmpty`, [FileTooLarge](model.md#filetoolarge) `FileTooLarge`, [FileTypeNotAllowed](model.md#filetypenotallowed) `FileTypeNotAllowed`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [TooManyFiles](model.md#toomanyfiles) `TooManyFiles`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-attachconsent"></a>

### 12.15. POST `/visits/{id}/attach-consent` — Приложить согласие

- **В модели:** [Приложить согласие](model.md#attachconsent) — `AttachConsent: InProgress`.
- **Кто:** администратор регистратуры, врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ операции: повтор с тем же файлом и параметрами второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), если её ещё можно прочитать; с другими — 409.
- **Тело:** multipart/form-data — `file`: файл с именем, до 20 МБ: application/pdf, image/jpeg, image/png.
- **Ответ 200:** Visit после команды — [VisitView](#s-visitview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [408](#codes) · [409](#codes) · [412](#codes) · [413](#codes) · [415](#codes) · [422](#codes) · [503](#codes).
- **Отказы по правилам (422):** [FileEmpty](model.md#fileempty) `FileEmpty`, [FileTooLarge](model.md#filetoolarge) `FileTooLarge`, [FileTypeNotAllowed](model.md#filetypenotallowed) `FileTypeNotAllowed`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [OperationStarted](model.md#operationstarted) `OperationStarted`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-openvisitfile"></a>

### 12.16. GET `/visits/{id}/files/{file}` — Файл: Приём

- **В модели:** [Файл: Приём](model.md#visit) — `Файл записи Visit`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка); `file` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** содержимое файла; заголовки `Content-Disposition`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes) · [503](#codes).

[↑ к содержанию](#содержание)

<a id="api-vaccination"></a>

## 13. Прививка · `Vaccination`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/vaccinations/{id}`](#op-getvaccination) | Прививка по id | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| GET | [`/vaccinations/views/vaccinations-of-pet`](#op-vaccinationsofpet) | Прививки питомца | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |

<a id="op-getvaccination"></a>

### 13.1. GET `/vaccinations/{id}` — Прививка по id

- **В модели:** [Прививка по id](model.md#vaccination).
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Vaccination — [VaccinationView](#s-vaccinationview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-vaccinationsofpet"></a>

### 13.2. GET `/vaccinations/views/vaccinations-of-pet` — Прививки питомца

- **В модели:** [Прививки питомца](model.md#vaccinationsofpet) — `VaccinationsOfPet: self.petId == input.petId && self.status != 'Renewed'`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `petId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Vaccination по порядку — [VaccinationList](#s-vaccinationlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotYourPet](model.md#notyourpet) `NotYourPet`.

[↑ к содержанию](#содержание)

<a id="api-pet"></a>

## 14. Питомец · `Pet`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/pets/{id}`](#op-getpet) | Питомец по id | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/pets/views/pets-of-owner`](#op-petsofowner) | Питомцы владельца | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/pets/views/pet-by-chip`](#op-petbychip) | Питомец по чипу | администратор регистратуры, врач, медсестра |
| POST | [`/pets/{id}/update`](#op-updatepet) | Изменить сведения | владелец питомца, администратор регистратуры, врач |
| POST | [`/pets/{id}/set-chip`](#op-setchip) | Записать чип | врач, медсестра |
| POST | [`/pets/{id}/add-allergy`](#op-addallergy) | Добавить аллергию | врач, медсестра |
| POST | [`/pets/{id}/remove-allergy`](#op-removeallergy) | Убрать аллергию | врач |
| POST | [`/pets/{id}/update-extra`](#op-updateextra) | Изменить дополнительные сведения | администратор регистратуры, врач |
| POST | [`/pets/{id}/mark-deceased`](#op-markdeceased) | Отметить смерть | врач, администратор регистратуры |
| POST | [`/pets/{id}/delete`](#op-deletepet) | Удалить питомца | администратор регистратуры, управляющий филиалом |

<a id="op-getpet"></a>

### 14.1. GET `/pets/{id}` — Питомец по id

- **В модели:** [Питомец по id](model.md#pet).
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Pet — [PetView](#s-petview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-petsofowner"></a>

### 14.2. GET `/pets/views/pets-of-owner` — Питомцы владельца

- **В модели:** [Питомцы владельца](model.md#petsofowner) — `PetsOfOwner: self.ownerId == input.ownerId`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `ownerId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Pet по порядку — [PetList](#s-petlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotYourRecord](model.md#notyourrecord) `NotYourRecord`.

<a id="op-petbychip"></a>

### 14.3. GET `/pets/views/pet-by-chip` — Питомец по чипу

- **В модели:** [Питомец по чипу](model.md#petbychip) — `PetByChip: has(self.chipNumber) && self.chipNumber == input.chipNumber`.
- **Кто:** администратор регистратуры, врач, медсестра.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `chipNumber` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Pet по порядку — [PetList](#s-petlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-updatepet"></a>

### 14.4. POST `/pets/{id}/update` — Изменить сведения

- **В модели:** [Изменить сведения](model.md#updatepet) — `UpdatePet: Alive → статус не меняется`.
- **Кто:** владелец питомца, администратор регистратуры, врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdatePetRequest](#s-updatepetrequest).
- **Ответ 200:** Pet после команды — [PetView](#s-petview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ChipTaken](model.md#chiptaken) `ChipTaken`, [NameEmpty](model.md#nameempty) `NameEmpty`, [NotYourPet](model.md#notyourpet) `NotYourPet`, [PetDeceased](model.md#petdeceased) `PetDeceased`.

<a id="op-setchip"></a>

### 14.5. POST `/pets/{id}/set-chip` — Записать чип

- **В модели:** [Записать чип](model.md#setchip) — `SetChip: Alive → статус не меняется`.
- **Кто:** врач, медсестра.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetChipRequest](#s-setchiprequest).
- **Ответ 200:** Pet после команды — [PetView](#s-petview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ChipInvalid](model.md#chipinvalid) `ChipInvalid`, [ChipTaken](model.md#chiptaken) `ChipTaken`, [PetDeceased](model.md#petdeceased) `PetDeceased`.

<a id="op-addallergy"></a>

### 14.6. POST `/pets/{id}/add-allergy` — Добавить аллергию

- **В модели:** [Добавить аллергию](model.md#addallergy) — `AddAllergy: Alive → статус не меняется`.
- **Кто:** врач, медсестра.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [AddAllergyRequest](#s-addallergyrequest).
- **Ответ 200:** Pet после команды — [PetView](#s-petview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AllergyKnown](model.md#allergyknown) `AllergyKnown`, [ChipTaken](model.md#chiptaken) `ChipTaken`, [NameEmpty](model.md#nameempty) `NameEmpty`, [PetDeceased](model.md#petdeceased) `PetDeceased`.

<a id="op-removeallergy"></a>

### 14.7. POST `/pets/{id}/remove-allergy` — Убрать аллергию

- **В модели:** [Убрать аллергию](model.md#removeallergy) — `RemoveAllergy: Alive → статус не меняется`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [RemoveAllergyRequest](#s-removeallergyrequest).
- **Ответ 200:** Pet после команды — [PetView](#s-petview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AllergyUnknown](model.md#allergyunknown) `AllergyUnknown`, [ChipTaken](model.md#chiptaken) `ChipTaken`, [PetDeceased](model.md#petdeceased) `PetDeceased`.

<a id="op-updateextra"></a>

### 14.8. POST `/pets/{id}/update-extra` — Изменить дополнительные сведения

- **В модели:** [Изменить дополнительные сведения](model.md#updateextra) — `UpdateExtra: Alive → статус не меняется`.
- **Кто:** администратор регистратуры, врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdateExtraRequest](#s-updateextrarequest).
- **Ответ 200:** Pet после команды — [PetView](#s-petview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ChipTaken](model.md#chiptaken) `ChipTaken`, [PetDeceased](model.md#petdeceased) `PetDeceased`.

<a id="op-markdeceased"></a>

### 14.9. POST `/pets/{id}/mark-deceased` — Отметить смерть

- **В модели:** [Отметить смерть](model.md#markdeceased) — `MarkDeceased: Alive → Deceased`.
- **Кто:** врач, администратор регистратуры.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [MarkDeceasedRequest](#s-markdeceasedrequest) (можно пустое).
- **Ответ 200:** Pet после команды — [PetView](#s-petview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyCheckedIn](model.md#alreadycheckedin) `AlreadyCheckedIn`, [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [ChipTaken](model.md#chiptaken) `ChipTaken`, [PetDeceased](model.md#petdeceased) `PetDeceased`, [SlotTaken](model.md#slottaken) `SlotTaken`.

<a id="op-deletepet"></a>

### 14.10. POST `/pets/{id}/delete` — Удалить питомца

- **В модели:** [Удалить питомца](model.md#deletepet) — `DeletePet: Alive → запись удаляется`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [DeletePetRequest](#s-deletepetrequest).
- **Ответ 204:** Pet удалён: записи больше нет.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ChipTaken](model.md#chiptaken) `ChipTaken`, [PetDeceased](model.md#petdeceased) `PetDeceased`, [PetHasHistory](model.md#pethashistory) `PetHasHistory`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`.

[↑ к содержанию](#содержание)

<a id="api-appointment"></a>

## 15. Запись на приём · `Appointment`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/appointments/{id}`](#op-getappointment) | Запись на приём по id | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| GET | [`/appointments/views/appointments-of-owner`](#op-appointmentsofowner) | Мои записи | владелец питомца, администратор регистратуры |
| GET | [`/appointments/views/clinic-day`](#op-clinicday) | Расписание филиала на день | администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/appointments/views/appointments-on-closed-days`](#op-appointmentsoncloseddays) | Записи на закрытые дни | администратор регистратуры, управляющий филиалом |
| POST | [`/appointments/request`](#op-request) | Записаться | владелец питомца |
| POST | [`/appointments/book`](#op-book) | Записать | администратор регистратуры |
| POST | [`/appointments/walk-in`](#op-walkin) | Принять без записи | администратор регистратуры |
| POST | [`/appointments/{id}/confirm`](#op-confirm) | Подтвердить | администратор регистратуры, управляющий филиалом |
| POST | [`/appointments/{id}/cancel`](#op-cancel) | Отменить | владелец питомца, администратор регистратуры, управляющий филиалом |
| POST | [`/appointments/{id}/check-in`](#op-checkin) | Отметить приход | администратор регистратуры, управляющий филиалом |
| POST | [`/appointments/{id}/reschedule`](#op-reschedule) | Перенести | администратор регистратуры, управляющий филиалом |
| POST | [`/appointments/{id}/start-visit`](#op-startvisit) | Начать приём | врач |

<a id="op-getappointment"></a>

### 15.1. GET `/appointments/{id}` — Запись на приём по id

- **В модели:** [Запись на приём по id](model.md#appointment).
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Appointment — [AppointmentView](#s-appointmentview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-appointmentsofowner"></a>

### 15.2. GET `/appointments/views/appointments-of-owner` — Мои записи

- **В модели:** [Мои записи](model.md#appointmentsofowner) — `AppointmentsOfOwner: self.ownerId == input.ownerId && (actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || (actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds))`.
- **Кто:** владелец питомца, администратор регистратуры.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `ownerId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Appointment по порядку — [AppointmentList](#s-appointmentlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotYourRecord](model.md#notyourrecord) `NotYourRecord`.

<a id="op-clinicday"></a>

### 15.3. GET `/appointments/views/clinic-day` — Расписание филиала на день

- **В модели:** [Расписание филиала на день](model.md#clinicday) — `ClinicDay: self.clinicId == input.clinicId && date(self.startsAt) == input.day && self.status != 'Cancelled'`.
- **Кто:** администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `clinicId` (в запросе, строка); `day` (в запросе, дата).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** AppointmentSlot по порядку — [AppointmentSlotList](#s-appointmentslotlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`.

<a id="op-appointmentsoncloseddays"></a>

### 15.4. GET `/appointments/views/appointments-on-closed-days` — Записи на закрытые дни

- **В модели:** [Записи на закрытые дни](model.md#appointmentsoncloseddays) — `AppointmentsOnClosedDays: self.clinicId == input.clinicId && self.status in ['Requested', 'Confirmed'] && self.startsAt > now && date(self.startsAt) in clinic.calendar.holidays && !(date(self.startsAt) in clinic.workHolidays)`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `clinicId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** AppointmentSlot по порядку — [AppointmentSlotList](#s-appointmentslotlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`.

<a id="op-request"></a>

### 15.5. POST `/appointments/request` — Записаться

- **В модели:** [Записаться](model.md#request) — `Request: создаёт Appointment → Requested`.
- **Кто:** владелец питомца.
- **Вход:** [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [RequestRequest](#s-requestrequest).
- **Ответ 201:** создан Appointment — [AppointmentView](#s-appointmentview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AfterClosing](model.md#afterclosing) `AfterClosing`, [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [BeforeOpening](model.md#beforeopening) `BeforeOpening`, [ClinicClosedThatDay](model.md#clinicclosedthatday) `ClinicClosedThatDay`, [ClinicSuspended](model.md#clinicsuspended) `ClinicSuspended`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [NotYourPet](model.md#notyourpet) `NotYourPet`, [NotYourRecord](model.md#notyourrecord) `NotYourRecord`, [OwnerBlocked](model.md#ownerblocked) `OwnerBlocked`, [PetDeceased](model.md#petdeceased) `PetDeceased`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`, [ShortDayTooLate](model.md#shortdaytoolate) `ShortDayTooLate`, [SlotTaken](model.md#slottaken) `SlotTaken`, [StartsInPast](model.md#startsinpast) `StartsInPast`, [YearNotPlanned](model.md#yearnotplanned) `YearNotPlanned`.

<a id="op-book"></a>

### 15.6. POST `/appointments/book` — Записать

- **В модели:** [Записать](model.md#book) — `Book: создаёт Appointment → Confirmed`.
- **Кто:** администратор регистратуры.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [BookRequest](#s-bookrequest).
- **Ответ 201:** создан Appointment — [AppointmentView](#s-appointmentview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AfterClosing](model.md#afterclosing) `AfterClosing`, [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [BeforeOpening](model.md#beforeopening) `BeforeOpening`, [ClinicClosedThatDay](model.md#clinicclosedthatday) `ClinicClosedThatDay`, [ClinicSuspended](model.md#clinicsuspended) `ClinicSuspended`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [NotYourPet](model.md#notyourpet) `NotYourPet`, [OwnerBlocked](model.md#ownerblocked) `OwnerBlocked`, [PetDeceased](model.md#petdeceased) `PetDeceased`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`, [ShortDayTooLate](model.md#shortdaytoolate) `ShortDayTooLate`, [SlotTaken](model.md#slottaken) `SlotTaken`, [StartsInPast](model.md#startsinpast) `StartsInPast`, [YearNotPlanned](model.md#yearnotplanned) `YearNotPlanned`.

<a id="op-walkin"></a>

### 15.7. POST `/appointments/walk-in` — Принять без записи

- **В модели:** [Принять без записи](model.md#walkin) — `WalkIn: создаёт Appointment → CheckedIn`.
- **Кто:** администратор регистратуры.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [WalkInRequest](#s-walkinrequest).
- **Ответ 201:** создан Appointment — [AppointmentView](#s-appointmentview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [ClinicSuspended](model.md#clinicsuspended) `ClinicSuspended`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [NotYourPet](model.md#notyourpet) `NotYourPet`, [OwnerBlocked](model.md#ownerblocked) `OwnerBlocked`, [PetDeceased](model.md#petdeceased) `PetDeceased`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`, [SlotTaken](model.md#slottaken) `SlotTaken`.

<a id="op-confirm"></a>

### 15.8. POST `/appointments/{id}/confirm` — Подтвердить

- **В модели:** [Подтвердить](model.md#confirm) — `Confirm: Requested → Confirmed`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [ConfirmRequest](#s-confirmrequest) (можно пустое).
- **Ответ 200:** Appointment после команды — [AppointmentView](#s-appointmentview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyCheckedIn](model.md#alreadycheckedin) `AlreadyCheckedIn`, [AlreadyConfirmed](model.md#alreadyconfirmed) `AlreadyConfirmed`, [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [SlotTaken](model.md#slottaken) `SlotTaken`.

<a id="op-cancel"></a>

### 15.9. POST `/appointments/{id}/cancel` — Отменить

- **В модели:** [Отменить](model.md#cancel) — `Cancel: Requested, Confirmed → Cancelled`.
- **Кто:** владелец питомца, администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [CancelRequest](#s-cancelrequest).
- **Ответ 200:** Appointment после команды — [AppointmentView](#s-appointmentview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyCheckedIn](model.md#alreadycheckedin) `AlreadyCheckedIn`, [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [CancelTooLate](model.md#canceltoolate) `CancelTooLate`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NotYourAppointment](model.md#notyourappointment) `NotYourAppointment`, [ReasonEmpty](model.md#reasonempty) `ReasonEmpty`, [SlotTaken](model.md#slottaken) `SlotTaken`.

<a id="op-checkin"></a>

### 15.10. POST `/appointments/{id}/check-in` — Отметить приход

- **В модели:** [Отметить приход](model.md#checkin) — `CheckIn: Confirmed → CheckedIn`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [CheckInRequest](#s-checkinrequest) (можно пустое).
- **Ответ 200:** Appointment после команды — [AppointmentView](#s-appointmentview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyCheckedIn](model.md#alreadycheckedin) `AlreadyCheckedIn`, [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NotConfirmed](model.md#notconfirmed) `NotConfirmed`, [SlotTaken](model.md#slottaken) `SlotTaken`.

<a id="op-reschedule"></a>

### 15.11. POST `/appointments/{id}/reschedule` — Перенести

- **В модели:** [Перенести](model.md#reschedule) — `Reschedule: Requested, Confirmed → статус не меняется`.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [RescheduleRequest](#s-reschedulerequest).
- **Ответ 200:** Appointment после команды — [AppointmentView](#s-appointmentview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AfterClosing](model.md#afterclosing) `AfterClosing`, [AlreadyCheckedIn](model.md#alreadycheckedin) `AlreadyCheckedIn`, [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [BeforeOpening](model.md#beforeopening) `BeforeOpening`, [ClinicClosedThatDay](model.md#clinicclosedthatday) `ClinicClosedThatDay`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [ShortDayTooLate](model.md#shortdaytoolate) `ShortDayTooLate`, [SlotTaken](model.md#slottaken) `SlotTaken`, [StartsInPast](model.md#startsinpast) `StartsInPast`, [YearNotPlanned](model.md#yearnotplanned) `YearNotPlanned`.

<a id="op-startvisit"></a>

### 15.12. POST `/appointments/{id}/start-visit` — Начать приём

- **В модели:** [Начать приём](model.md#startvisit) — `StartVisit: CheckedIn → статус не меняется`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [StartVisitRequest](#s-startvisitrequest) (можно пустое).
- **Ответ 200:** Appointment после команды — [AppointmentView](#s-appointmentview); заголовки `ETag`.
- **Ответ 201:** создан Visit — [VisitView](#s-visitview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AppointmentClosed](model.md#appointmentclosed) `AppointmentClosed`, [AppointmentNumberTaken](model.md#appointmentnumbertaken) `AppointmentNumberTaken`, [NotCheckedIn](model.md#notcheckedin) `NotCheckedIn`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [SlotTaken](model.md#slottaken) `SlotTaken`, [VisitAlreadyStarted](model.md#visitalreadystarted) `VisitAlreadyStarted`.

[↑ к содержанию](#содержание)

<a id="api-clinic"></a>

## 16. Филиал · `Clinic`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/clinics/{id}`](#op-getclinic) | Филиал по id | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/clinics/views/open-clinics`](#op-openclinics) | Работающие филиалы | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| GET | [`/clinics/views/clinics-of-staff`](#op-clinicsofstaff) | Филиалы сотрудника | администратор сети, управляющий филиалом |
| POST | [`/clinics`](#op-openclinic) | Открыть филиал | администратор сети |
| POST | [`/clinics/{id}/set-hours`](#op-sethours) | Изменить часы работы | администратор сети, управляющий филиалом |
| POST | [`/clinics/{id}/work-on-holiday`](#op-workonholiday) | Работать в праздник | управляющий филиалом |
| POST | [`/clinics/{id}/close-on-holiday`](#op-closeonholiday) | Не работать в праздник | управляющий филиалом |
| POST | [`/clinics/{id}/update-info`](#op-updateinfo) | Изменить сведения | администратор сети, управляющий филиалом |
| POST | [`/clinics/{id}/assign-staff`](#op-assignstaff) | Включить в персонал | администратор сети, управляющий филиалом |
| POST | [`/clinics/{id}/unassign-staff`](#op-unassignstaff) | Исключить из персонала | администратор сети, управляющий филиалом |
| POST | [`/clinics/{id}/receive-drug`](#op-receivedrug) | Принять партию | администратор регистратуры, управляющий филиалом |
| POST | [`/clinics/{id}/suspend`](#op-suspend) | Временно закрыть | администратор сети, управляющий филиалом |
| POST | [`/clinics/{id}/resume`](#op-resume) | Открыть снова | администратор сети, управляющий филиалом |

<a id="op-getclinic"></a>

### 16.1. GET `/clinics/{id}` — Филиал по id

- **В модели:** [Филиал по id](model.md#clinic).
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Clinic — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-openclinics"></a>

### 16.2. GET `/clinics/views/open-clinics` — Работающие филиалы

- **В модели:** [Работающие филиалы](model.md#openclinics) — `OpenClinics: self.status == 'Open'`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Clinic по порядку — [ClinicList](#s-cliniclist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-clinicsofstaff"></a>

### 16.3. GET `/clinics/views/clinics-of-staff` — Филиалы сотрудника

- **В модели:** [Филиалы сотрудника](model.md#clinicsofstaff) — `ClinicsOfStaff: input.staffId in self.vetIds || input.staffId in self.nurseIds || input.staffId in self.receptionistIds || input.staffId in self.managerIds`.
- **Кто:** администратор сети, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `staffId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Clinic по порядку — [ClinicList](#s-cliniclist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-openclinic"></a>

### 16.4. POST `/clinics` — Открыть филиал

- **В модели:** [Открыть филиал](model.md#openclinic) — `OpenClinic: создаёт Clinic → Open`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Тело:** [OpenClinicRequest](#s-openclinicrequest).
- **Ответ 201:** создан Clinic — [ClinicView](#s-clinicview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ClinicCodeInvalid](model.md#cliniccodeinvalid) `ClinicCodeInvalid`, [HoursInvalid](model.md#hoursinvalid) `HoursInvalid`, [NameEmpty](model.md#nameempty) `NameEmpty`, [PhoneInvalid](model.md#phoneinvalid) `PhoneInvalid`.

<a id="op-sethours"></a>

### 16.5. POST `/clinics/{id}/set-hours` — Изменить часы работы

- **В модели:** [Изменить часы работы](model.md#sethours) — `SetHours: Open, Suspended → статус не меняется`.
- **Кто:** администратор сети, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetHoursRequest](#s-sethoursrequest).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [HoursInvalid](model.md#hoursinvalid) `HoursInvalid`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`.

<a id="op-workonholiday"></a>

### 16.6. POST `/clinics/{id}/work-on-holiday` — Работать в праздник

- **В модели:** [Работать в праздник](model.md#workonholiday) — `WorkOnHoliday: Open, Suspended → статус не меняется`.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [WorkOnHolidayRequest](#s-workonholidayrequest).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyWorkingHoliday](model.md#alreadyworkingholiday) `AlreadyWorkingHoliday`, [DayInPast](model.md#dayinpast) `DayInPast`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NotHoliday](model.md#notholiday) `NotHoliday`.

<a id="op-closeonholiday"></a>

### 16.7. POST `/clinics/{id}/close-on-holiday` — Не работать в праздник

- **В модели:** [Не работать в праздник](model.md#closeonholiday) — `CloseOnHoliday: Open, Suspended → `.
- **Кто:** управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [CloseOnHolidayRequest](#s-closeonholidayrequest).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DayInPast](model.md#dayinpast) `DayInPast`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [NotWorkingHoliday](model.md#notworkingholiday) `NotWorkingHoliday`.

<a id="op-updateinfo"></a>

### 16.8. POST `/clinics/{id}/update-info` — Изменить сведения

- **В модели:** [Изменить сведения](model.md#updateinfo) — `UpdateInfo: Open, Suspended → статус не меняется`.
- **Кто:** администратор сети, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdateInfoRequest](#s-updateinforequest).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NameEmpty](model.md#nameempty) `NameEmpty`, [PhoneInvalid](model.md#phoneinvalid) `PhoneInvalid`.

<a id="op-assignstaff"></a>

### 16.9. POST `/clinics/{id}/assign-staff` — Включить в персонал

- **В модели:** [Включить в персонал](model.md#assignstaff) — `AssignStaff: Open, Suspended → статус не меняется`.
- **Кто:** администратор сети, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [AssignStaffRequest](#s-assignstaffrequest).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyOnStaff](model.md#alreadyonstaff) `AlreadyOnStaff`, [StaffNotActive](model.md#staffnotactive) `StaffNotActive`.

<a id="op-unassignstaff"></a>

### 16.10. POST `/clinics/{id}/unassign-staff` — Исключить из персонала

- **В модели:** [Исключить из персонала](model.md#unassignstaff) — `UnassignStaff: Open, Suspended → статус не меняется`.
- **Кто:** администратор сети, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UnassignStaffRequest](#s-unassignstaffrequest).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotOnStaff](model.md#notonstaff) `NotOnStaff`.

<a id="op-receivedrug"></a>

### 16.11. POST `/clinics/{id}/receive-drug` — Принять партию

- **В модели:** [Принять партию](model.md#receivedrug) — `ReceiveDrug: Open, Suspended → `.
- **Кто:** администратор регистратуры, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [ReceiveDrugRequest](#s-receivedrugrequest).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [BatchAlreadyReceived](model.md#batchalreadyreceived) `BatchAlreadyReceived`, [BatchNumberEmpty](model.md#batchnumberempty) `BatchNumberEmpty`, [BatchTooOld](model.md#batchtooold) `BatchTooOld`, [DrugInactive](model.md#druginactive) `DrugInactive`, [DrugStockExists](model.md#drugstockexists) `DrugStockExists`, [NotClinicStaff](model.md#notclinicstaff) `NotClinicStaff`, [QuantityInvalid](model.md#quantityinvalid) `QuantityInvalid`, [QuantityTooBig](model.md#quantitytoobig) `QuantityTooBig`.

<a id="op-suspend"></a>

### 16.12. POST `/clinics/{id}/suspend` — Временно закрыть

- **В модели:** [Временно закрыть](model.md#suspend) — `Suspend: Open → Suspended`.
- **Кто:** администратор сети, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SuspendRequest](#s-suspendrequest) (можно пустое).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ClinicSuspended](model.md#clinicsuspended) `ClinicSuspended`, [HasFutureAppointments](model.md#hasfutureappointments) `HasFutureAppointments`.

<a id="op-resume"></a>

### 16.13. POST `/clinics/{id}/resume` — Открыть снова

- **В модели:** [Открыть снова](model.md#resume) — `Resume: Suspended → Open`.
- **Кто:** администратор сети, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [ResumeRequest](#s-resumerequest) (можно пустое).
- **Ответ 200:** Clinic после команды — [ClinicView](#s-clinicview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [ClinicNotSuspended](model.md#clinicnotsuspended) `ClinicNotSuspended`.

[↑ к содержанию](#содержание)

<a id="api-calendar"></a>

## 17. Календарь сети · `Calendar`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/calendars/{id}`](#op-getcalendar) | Календарь сети по id | администратор регистратуры, управляющий филиалом, администратор сети |
| POST | [`/calendars/{id}/plan-year`](#op-planyear) | Заполнить год | администратор сети |
| POST | [`/calendars/{id}/set-day`](#op-setday) | Изменить день | администратор сети |

<a id="op-getcalendar"></a>

### 17.1. GET `/calendars/{id}` — Календарь сети по id

- **В модели:** [Календарь сети по id](model.md#calendar).
- **Кто:** администратор регистратуры, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** Calendar — [CalendarView](#s-calendarview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-planyear"></a>

### 17.2. POST `/calendars/{id}/plan-year` — Заполнить год

- **В модели:** [Заполнить год](model.md#planyear) — `PlanYear: Active → статус не меняется`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [PlanYearRequest](#s-planyearrequest).
- **Ответ 200:** Calendar после команды — [CalendarView](#s-calendarview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DayKindConflict](model.md#daykindconflict) `DayKindConflict`, [DayOutOfYear](model.md#dayoutofyear) `DayOutOfYear`, [YearAlreadyPlanned](model.md#yearalreadyplanned) `YearAlreadyPlanned`, [YearInvalid](model.md#yearinvalid) `YearInvalid`.

<a id="op-setday"></a>

### 17.3. POST `/calendars/{id}/set-day` — Изменить день

- **В модели:** [Изменить день](model.md#setday) — `SetDay: Active → `.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetDayRequest](#s-setdayrequest).
- **Ответ 200:** Calendar после команды — [CalendarView](#s-calendarview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DayInPast](model.md#dayinpast) `DayInPast`, [YearNotPlanned](model.md#yearnotplanned) `YearNotPlanned`.

[↑ к содержанию](#содержание)

<a id="api-laborder"></a>

## 18. Направление на анализ · `LabOrder`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/lab-orders/{id}`](#op-getlaborder) | Направление на анализ по id | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| GET | [`/lab-orders/views/lab-orders-of-visit`](#op-labordersofvisit) | Анализы приёма | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/lab-orders/views/lab-order-with-result`](#op-laborderwithresult) | Направление с результатом | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| POST | [`/lab-orders/{id}/resend`](#op-resendlaborder) | Отправить снова | врач, управляющий филиалом |
| POST | [`/lab-orders/{id}/cancel`](#op-cancellaborder) | Отменить направление | врач, управляющий филиалом |
| POST | [`/lab-orders/{id}/review-lab-result`](#op-reviewlabresult) | Отметить просмотр | врач |
| GET | [`/lab-orders/{id}/files/{file}`](#op-openlaborderfile) | Файл: Направление на анализ | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |

<a id="op-getlaborder"></a>

### 18.1. GET `/lab-orders/{id}` — Направление на анализ по id

- **В модели:** [Направление на анализ по id](model.md#laborder).
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** LabOrder — [LabOrderView](#s-laborderview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-labordersofvisit"></a>

### 18.2. GET `/lab-orders/views/lab-orders-of-visit` — Анализы приёма

- **В модели:** [Анализы приёма](model.md#labordersofvisit) — `LabOrdersOfVisit: self.visitId == input.visitId && (actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds)`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `visitId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** LabOrder по порядку — [LabOrderList](#s-laborderlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-laborderwithresult"></a>

### 18.3. GET `/lab-orders/views/lab-order-with-result` — Направление с результатом

- **В модели:** [Направление с результатом](model.md#laborderwithresult) — `LabOrderWithResult: self.id == input.labOrderId && has(self.result) && self.result.fileId == input.fileId && (actor.role == 'Owner' ? self.ownerId == actor.id : actor.role == 'Admin' || actor.id in clinic.vetIds || actor.id in clinic.nurseIds || actor.id in clinic.receptionistIds || actor.id in clinic.managerIds) && (actor.role != 'Owner' || self.status == 'Reviewed')`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `labOrderId` (в запросе, строка); `fileId` (в запросе, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** LabOrder по порядку — [LabOrderList](#s-laborderlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-resendlaborder"></a>

### 18.4. POST `/lab-orders/{id}/resend` — Отправить снова

- **В модели:** [Отправить снова](model.md#resendlaborder) — `ResendLabOrder: Unclear → Waiting`.
- **Кто:** врач, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [ResendLabOrderRequest](#s-resendlaborderrequest) (можно пустое).
- **Ответ 200:** LabOrder после команды — [LabOrderView](#s-laborderview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotOrderVet](model.md#notordervet) `NotOrderVet`, [OrderNotUnclear](model.md#ordernotunclear) `OrderNotUnclear`.

<a id="op-cancellaborder"></a>

### 18.5. POST `/lab-orders/{id}/cancel` — Отменить направление

- **В модели:** [Отменить направление](model.md#cancellaborder) — `CancelLabOrder: Waiting, Unclear → Cancelled`.
- **Кто:** врач, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [CancelLabOrderRequest](#s-cancellaborderrequest) (можно пустое).
- **Ответ 200:** LabOrder после команды — [LabOrderView](#s-laborderview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotOrderVet](model.md#notordervet) `NotOrderVet`, [OrderAccepted](model.md#orderaccepted) `OrderAccepted`, [OrderCancelled](model.md#ordercancelled) `OrderCancelled`, [OrderRejected](model.md#orderrejected) `OrderRejected`, [VisitClosed](model.md#visitclosed) `VisitClosed`.

<a id="op-reviewlabresult"></a>

### 18.6. POST `/lab-orders/{id}/review-lab-result` — Отметить просмотр

- **В модели:** [Отметить просмотр](model.md#reviewlabresult) — `ReviewLabResult: Ready → Reviewed`.
- **Кто:** врач.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [ReviewLabResultRequest](#s-reviewlabresultrequest) (можно пустое).
- **Ответ 200:** LabOrder после команды — [LabOrderView](#s-laborderview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyReviewed](model.md#alreadyreviewed) `AlreadyReviewed`, [NotClinicVet](model.md#notclinicvet) `NotClinicVet`, [OrderCancelled](model.md#ordercancelled) `OrderCancelled`, [OrderRejected](model.md#orderrejected) `OrderRejected`, [ResultNotReady](model.md#resultnotready) `ResultNotReady`.

<a id="op-openlaborderfile"></a>

### 18.7. GET `/lab-orders/{id}/files/{file}` — Файл: Направление на анализ

- **В модели:** [Файл: Направление на анализ](model.md#laborder) — `Файл записи LabOrder`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка); `file` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** содержимое файла; заголовки `Content-Disposition`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes) · [503](#codes).

[↑ к содержанию](#содержание)

<a id="api-dictspecies"></a>

## 19. Вид животного · `DictSpecies`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/dict-specieses/{id}`](#op-getdictspecies) | Вид животного по id | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |
| GET | [`/dict-specieses/views/dict-species-list`](#op-dictspecieslist) | DictSpeciesList | владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети |
| POST | [`/dict-specieses/{id}/update`](#op-updatedictspecies) | Исправить значение | администратор сети |
| POST | [`/dict-specieses/{id}/set-dict-species-active`](#op-setdictspeciesactive) | Действует / не действует | администратор сети |

<a id="op-getdictspecies"></a>

### 19.1. GET `/dict-specieses/{id}` — Вид животного по id

- **В модели:** [Вид животного по id](model.md#dictspecies).
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** DictSpecies — [DictSpeciesView](#s-dictspeciesview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-dictspecieslist"></a>

### 19.2. GET `/dict-specieses/views/dict-species-list` — DictSpeciesList

- **В модели:** [DictSpeciesList](model.md#dictspecieslist) — `DictSpeciesList: true`.
- **Кто:** владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом, администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** DictSpecies по порядку — [DictSpeciesList](#s-dictspecieslist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-updatedictspecies"></a>

### 19.3. POST `/dict-specieses/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatedictspecies) — `UpdateDictSpecies: Active, Inactive → статус не меняется`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [UpdateDictSpeciesRequest](#s-updatedictspeciesrequest).
- **Ответ 200:** DictSpecies после команды — [DictSpeciesView](#s-dictspeciesview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`.

<a id="op-setdictspeciesactive"></a>

### 19.4. POST `/dict-specieses/{id}/set-dict-species-active` — Действует / не действует

- **В модели:** [Действует / не действует](model.md#setdictspeciesactive) — `SetDictSpeciesActive: Active, Inactive → Active | Inactive`.
- **Кто:** администратор сети.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`dev`](#auth).
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями; `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Тело:** [SetDictSpeciesActiveRequest](#s-setdictspeciesactiverequest) (можно пустое).
- **Ответ 200:** DictSpecies после команды — [DictSpeciesView](#s-dictspeciesview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes).

[↑ к содержанию](#содержание)

<a id="api-other"></a>

## 20. Прочее

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/notifications`](#op-listnotifications) | Уведомления участника | администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом |

<a id="op-listnotifications"></a>

### 20.1. GET `/notifications` — Уведомления участника

- **В модели:** [Уведомления участника](model.md#уведомления) — `Уведомления участника запроса: по возрастанию курсора или от новых к старым`.
- **Кто:** администратор сети, владелец питомца, администратор регистратуры, врач, медсестра, управляющий филиалом.
- **Вход:** [`staff`](#auth), [`staffSession`](#auth), [`owners`](#auth), [`ownersSession`](#auth), [`dev`](#auth).
- **Параметры:** `after` (в запросе, целое, необязательный); `before` (в запросе, целое, необязательный); `limit` (в запросе, целое, необязательный).
- **Заголовки:** `X-Actor-Role` (необязательный) — от какой роли действует участник с несколькими ролями.
- **Ответ 200:** уведомления в выбранном порядке — [NotificationList](#s-notificationlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes).

[↑ к содержанию](#содержание)

<a id="api-schemas"></a>

## 21. Схемы

Тела запросов и ответов (JSON). Поля — как в модели; «только чтение» — вычисляемые.

<a id="s-invoicelineview"></a>

### 21.1. `InvoiceLineView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `serviceCode` | строка | да |  |
| `title` | строка | да |  |
| `price` | целое | да |  |
| `quantity` | целое: значение × 100, может быть null | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |

<a id="s-paymentview"></a>

### 21.2. `PaymentView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `method` | строка (`Cash`, `Card`, `Insurance`) | да |  |
| `amount` | целое | да |  |
| `paidAt` | строка | да |  |

<a id="s-prescriptionview"></a>

### 21.3. `PrescriptionView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `drug` | строка | да |  |
| `dosage` | строка | да |  |
| `days` | целое | да |  |

<a id="s-visitdrugview"></a>

### 21.4. `VisitDrugView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `stockId` | строка | да |  |
| `drugCode` | строка | да |  |
| `title` | строка | да |  |
| `quantity` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `price` | целое | да |  |
| `cost` | целое | да |  |

<a id="s-visitfileview"></a>

### 21.5. `VisitFileView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `fileId` | строка | да |  |
| `fileName` | строка | да |  |
| `contentType` | строка | да |  |
| `size` | целое | да |  |
| `addedAt` | строка | да |  |

<a id="s-appointmentslotview"></a>

### 21.6. `AppointmentSlotView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `number` | строка | да |  |
| `startsAt` | строка | да |  |
| `status` | строка (`Requested`, `Confirmed`, `CheckedIn`, `Completed`, `Cancelled`, `NoShow`) | да |  |
| `petName` | строка | да |  |
| `vetName` | строка | да |  |
| `ownerPhone` | строка | да |  |

<a id="s-drugleftview"></a>

### 21.7. `DrugLeftView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `stockId` | строка | да |  |
| `title` | строка | да |  |
| `unit` | строка | да |  |
| `left` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `price` | целое | да |  |
| `expiresOn` | дата, может быть null | да |  |

<a id="s-revenuerowview"></a>

### 21.8. `RevenueRowView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `month` | строка | да |  |
| `invoices` | целое | да |  |
| `billed` | целое | да |  |
| `collected` | целое | да |  |

<a id="s-breedview"></a>

### 21.9. `BreedView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `species` | строка (`Dog`, `Cat`, `Bird`, `Rodent`) | да |  |
| `allowed` | список: строка (`UpdateBreed`, `SetBreedActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-priceitemview"></a>

### 21.10. `PriceItemView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `price` | целое | да |  |
| `needsConsent` | да/нет, может быть null | да |  |
| `labTest` | да/нет, может быть null | да |  |
| `allowed` | список: строка (`UpdatePriceItem`, `SetPriceItemActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-diagnosisview"></a>

### 21.11. `DiagnosisView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `allowed` | список: строка (`UpdateDiagnosis`, `SetDiagnosisActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-vaccineview"></a>

### 21.12. `VaccineView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `allowed` | список: строка (`UpdateVaccine`, `SetVaccineActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-drugview"></a>

### 21.13. `DrugView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `unit` | строка | да |  |
| `price` | целое | да |  |
| `allowed` | список: строка (`UpdateDrug`, `SetDrugActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-staffview"></a>

### 21.14. `StaffView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Dismissed`) | да |  |
| `name` | строка | да |  |
| `position` | строка (`Vet`, `Nurse`, `Receptionist`, `Manager`) | да |  |
| `dismissedOn` | дата, может быть null | да |  |
| `allowed` | список: строка (`ChangePosition`, `Dismiss`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-ownerview"></a>

### 21.15. `OwnerView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Blocked`) | да |  |
| `name` | строка | да |  |
| `phone` | строка | да |  |
| `email` | строка, может быть null | да |  |
| `blockReason` | строка, может быть null | да |  |
| `allowed` | список: строка (`UpdateContacts`, `AddPet`, `Block`, `Unblock`, `DeleteOwner`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-invoiceview"></a>

### 21.16. `InvoiceView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Issued`, `PartiallyPaid`, `Paid`, `Cancelled`, `Refunded`) | да |  |
| `number` | строка | да |  |
| `visitId` | строка | да | ID: Visit |
| `clinicId` | строка | да | ID: Clinic |
| `petId` | строка | да | ID: Pet |
| `ownerId` | строка | да | ID: Owner |
| `lines` | список: [InvoiceLineView](#s-invoicelineview) | да |  |
| `total` | целое | да |  |
| `paid` | целое | да |  |
| `payments` | список: [PaymentView](#s-paymentview) | да |  |
| `issuedAt` | строка | да |  |
| `insurancePolicy` | строка, может быть null | да |  |
| `cancelReason` | строка, может быть null | да |  |
| `refundReason` | строка, может быть null | да |  |
| `remaining` | целое | да | только чтение; вычисляемое: self.total - self.paid |
| `allowed` | список: строка (`Pay`, `PayByInsurance`, `CancelInvoice`, `Refund`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-drugbatchview"></a>

### 21.17. `DrugBatchView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`InStock`, `Exhausted`, `Expired`, `WrittenOff`) | да |  |
| `stockId` | строка | да | ID: DrugStock |
| `clinicId` | строка | да | ID: Clinic |
| `drugCode` | строка | да | ID: Drug |
| `number` | строка | да |  |
| `expiresOn` | дата | да |  |
| `received` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `left` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `receivedAt` | строка | да |  |
| `writtenOff` | целое: значение × 100, может быть null | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `writeOffReason` | строка, может быть null | да |  |
| `allowed` | список: строка (`WriteOffBatch`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-drugstockview"></a>

### 21.18. `DrugStockView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`) | да |  |
| `clinicId` | строка | да | ID: Clinic |
| `drugCode` | строка | да | ID: Drug |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-drugissueview"></a>

### 21.19. `DrugIssueView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Issued`, `Returned`) | да |  |
| `visitId` | строка | да | ID: Visit |
| `clinicId` | строка | да | ID: Clinic |
| `stockId` | строка | да | ID: DrugStock |
| `batchId` | строка | да | ID: DrugBatch |
| `quantity` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `issuedAt` | строка | да |  |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-visitview"></a>

### 21.20. `VisitView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`InProgress`, `Completed`) | да |  |
| `appointmentId` | строка | да | ID: Appointment |
| `clinicId` | строка | да | ID: Clinic |
| `petId` | строка | да | ID: Pet |
| `ownerId` | строка | да | ID: Owner |
| `vetId` | строка | да | ID: Staff |
| `startedAt` | строка | да |  |
| `examination` | строка, может быть null | да |  |
| `diagnosisCode` | строка, может быть null | да | ID: Diagnosis |
| `prescriptions` | список: [PrescriptionView](#s-prescriptionview) | да |  |
| `serviceCodes` | список: строка | да |  |
| `drugs` | список: [VisitDrugView](#s-visitdrugview) | да |  |
| `vaccineCodes` | список: строка | да |  |
| `files` | список: [VisitFileView](#s-visitfileview) | да |  |
| `consent` | — | да |  |
| `completedAt` | строка, может быть null | да |  |
| `invoiceId` | строка, может быть null | да | ID: Invoice |
| `allowed` | список: строка (`RecordExam`, `Prescribe`, `AddService`, `RemoveService`, `GiveDrug`, `RemoveDrug`, `OrderLabTest`, `Vaccinate`, `AttachFile`, `RemoveFile`, `AttachConsent`, `Complete`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-vaccinationview"></a>

### 21.21. `VaccinationView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Overdue`, `Renewed`) | да |  |
| `petId` | строка | да | ID: Pet |
| `ownerId` | строка | да | ID: Owner |
| `clinicId` | строка | да | ID: Clinic |
| `visitId` | строка | да | ID: Visit |
| `vaccineCode` | строка | да | ID: Vaccine |
| `givenOn` | дата | да |  |
| `dueOn` | дата | да |  |
| `remindedSoonAt` | строка, может быть null | да |  |
| `remindedDueAt` | строка, может быть null | да |  |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-petview"></a>

### 21.22. `PetView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Alive`, `Deceased`) | да |  |
| `ownerId` | строка | да | ID: Owner |
| `name` | строка | да |  |
| `species` | строка (`Dog`, `Cat`, `Bird`, `Rodent`) | да |  |
| `breedCode` | строка, может быть null | да | ID: Breed |
| `birthDate` | дата, может быть null | да |  |
| `sex` | строка (`Male`, `Female`, `Unknown`) | да |  |
| `chipNumber` | строка, может быть null | да |  |
| `allergies` | список: строка | да |  |
| `color` | строка, может быть null | да |  |
| `specialMarks` | строка, может быть null | да |  |
| `extra` | объект | да |  |
| `diedOn` | дата, может быть null | да |  |
| `allowed` | список: строка (`UpdatePet`, `SetChip`, `AddAllergy`, `RemoveAllergy`, `UpdateExtra`, `MarkDeceased`, `DeletePet`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-appointmentview"></a>

### 21.23. `AppointmentView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Requested`, `Confirmed`, `CheckedIn`, `Completed`, `Cancelled`, `NoShow`) | да |  |
| `number` | строка | да |  |
| `clinicId` | строка | да | ID: Clinic |
| `petId` | строка | да | ID: Pet |
| `ownerId` | строка | да | ID: Owner |
| `vetId` | строка | да | ID: Staff |
| `startsAt` | строка | да |  |
| `reason` | строка | да |  |
| `checkedInAt` | строка, может быть null | да |  |
| `remindedAt` | строка, может быть null | да |  |
| `cancelReason` | строка, может быть null | да |  |
| `visitId` | строка, может быть null | да | ID: Visit |
| `allowed` | список: строка (`Confirm`, `Cancel`, `CheckIn`, `Reschedule`, `StartVisit`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-clinicview"></a>

### 21.24. `ClinicView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`, `Suspended`) | да |  |
| `name` | строка | да |  |
| `address` | строка | да |  |
| `phone` | строка | да |  |
| `vetIds` | список: строка | да |  |
| `nurseIds` | список: строка | да |  |
| `receptionistIds` | список: строка | да |  |
| `managerIds` | список: строка | да |  |
| `calendarId` | строка | да | ID: Calendar |
| `opensAt` | целое | да |  |
| `closesAt` | целое | да |  |
| `workHolidays` | список: дата | да |  |
| `allowed` | список: строка (`SetHours`, `WorkOnHoliday`, `CloseOnHoliday`, `UpdateInfo`, `AssignStaff`, `UnassignStaff`, `ReceiveDrug`, `Suspend`, `Resume`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-calendarview"></a>

### 21.25. `CalendarView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `years` | список: строка | да |  |
| `holidays` | список: дата | да |  |
| `shortDays` | список: дата | да |  |
| `movedWorkdays` | список: дата | да |  |
| `allowed` | список: строка (`PlanYear`, `SetDay`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-laborderview"></a>

### 21.26. `LabOrderView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Waiting`, `Unclear`, `Accepted`, `Receiving`, `Ready`, `Reviewed`, `Rejected`, `Cancelled`) | да |  |
| `visitId` | строка | да | ID: Visit |
| `clinicId` | строка | да | ID: Clinic |
| `petId` | строка | да | ID: Pet |
| `ownerId` | строка | да | ID: Owner |
| `vetId` | строка | да | ID: Staff |
| `serviceCode` | строка | да | ID: PriceItem |
| `submittedAt` | строка | да |  |
| `unclearReason` | строка, может быть null | да |  |
| `labNumber` | строка, может быть null | да |  |
| `rejectReason` | строка, может быть null | да |  |
| `resultId` | строка, может быть null | да |  |
| `result` | — | да |  |
| `reviewedBy` | строка, может быть null | да | ID: Staff |
| `reviewedAt` | строка, может быть null | да |  |
| `allowed` | список: строка (`ResendLabOrder`, `CancelLabOrder`, `ReviewLabResult`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-dictspeciesview"></a>

### 21.27. `DictSpeciesView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `vaccinationIntervalDays` | целое | да |  |
| `allowed` | список: строка (`UpdateDictSpecies`, `SetDictSpeciesActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-createbreedrequest"></a>

### 21.28. `CreateBreedRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да | сервер нормализует: убирает пробелы по краям |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `species` | строка (`Dog`, `Cat`, `Bird`, `Rodent`) | да |  |

<a id="s-updatebreedrequest"></a>

### 21.29. `UpdateBreedRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `species` | строка (`Dog`, `Cat`, `Bird`, `Rodent`) | да |  |

<a id="s-setbreedactiverequest"></a>

### 21.30. `SetBreedActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-createpriceitemrequest"></a>

### 21.31. `CreatePriceItemRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да | сервер нормализует: убирает пробелы по краям |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `price` | целое | да |  |
| `needsConsent` | да/нет, может быть null | нет |  |
| `labTest` | да/нет, может быть null | нет |  |

<a id="s-updatepriceitemrequest"></a>

### 21.32. `UpdatePriceItemRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `price` | целое | да |  |
| `needsConsent` | да/нет, может быть null | нет |  |
| `labTest` | да/нет, может быть null | нет |  |

<a id="s-setpriceitemactiverequest"></a>

### 21.33. `SetPriceItemActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-creatediagnosisrequest"></a>

### 21.34. `CreateDiagnosisRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да | сервер нормализует: убирает пробелы по краям |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |

<a id="s-updatediagnosisrequest"></a>

### 21.35. `UpdateDiagnosisRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |

<a id="s-setdiagnosisactiverequest"></a>

### 21.36. `SetDiagnosisActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-createvaccinerequest"></a>

### 21.37. `CreateVaccineRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да | сервер нормализует: убирает пробелы по краям |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |

<a id="s-updatevaccinerequest"></a>

### 21.38. `UpdateVaccineRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |

<a id="s-setvaccineactiverequest"></a>

### 21.39. `SetVaccineActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-createdrugrequest"></a>

### 21.40. `CreateDrugRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да | сервер нормализует: убирает пробелы по краям |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `unit` | строка | да |  |
| `price` | целое | да |  |

<a id="s-updatedrugrequest"></a>

### 21.41. `UpdateDrugRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `unit` | строка | да |  |
| `price` | целое | да |  |

<a id="s-setdrugactiverequest"></a>

### 21.42. `SetDrugActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-hirerequest"></a>

### 21.43. `HireRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `employeeId` | строка | да |  |
| `name` | строка | да | сервер нормализует: убирает пробелы по краям |
| `position` | строка (`Vet`, `Nurse`, `Receptionist`, `Manager`) | да |  |

<a id="s-changepositionrequest"></a>

### 21.44. `ChangePositionRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `position` | строка (`Vet`, `Nurse`, `Receptionist`, `Manager`) | да |  |

<a id="s-dismissrequest"></a>

### 21.45. `DismissRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-registerrequest"></a>

### 21.46. `RegisterRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да | сервер нормализует: убирает пробелы по краям |
| `phone` | строка | да |  |
| `email` | строка, может быть null | нет | сервер нормализует: убирает пробелы по краям, латиницу — в строчные; после этого проверяет образец (x-normalized.pattern) |

<a id="s-updatecontactsrequest"></a>

### 21.47. `UpdateContactsRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да | сервер нормализует: убирает пробелы по краям |
| `phone` | строка | да |  |
| `email` | строка, может быть null | нет | сервер нормализует: убирает пробелы по краям, латиницу — в строчные; после этого проверяет образец (x-normalized.pattern) |

<a id="s-addpetrequest"></a>

### 21.48. `AddPetRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да | сервер нормализует: убирает пробелы по краям |
| `species` | строка (`Dog`, `Cat`, `Bird`, `Rodent`) | да |  |
| `breedCode` | строка, может быть null | нет | ID: Breed |
| `birthDate` | дата, может быть null | нет |  |
| `sex` | строка (`Male`, `Female`, `Unknown`) | да |  |

<a id="s-blockrequest"></a>

### 21.49. `BlockRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-unblockrequest"></a>

### 21.50. `UnblockRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-deleteownerrequest"></a>

### 21.51. `DeleteOwnerRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-payrequest"></a>

### 21.52. `PayRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `method` | строка (`Cash`, `Card`, `Insurance`) | да |  |
| `amount` | целое | да |  |

<a id="s-paybyinsurancerequest"></a>

### 21.53. `PayByInsuranceRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `policyNumber` | строка | да | сервер нормализует: убирает пробелы по краям |
| `amount` | целое | да |  |

<a id="s-cancelinvoicerequest"></a>

### 21.54. `CancelInvoiceRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-refundrequest"></a>

### 21.55. `RefundRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-writeoffbatchrequest"></a>

### 21.56. `WriteOffBatchRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-recordexamrequest"></a>

### 21.57. `RecordExamRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `examination` | строка | да | сервер нормализует: убирает пробелы по краям |
| `diagnosisCode` | строка, может быть null | нет | ID: Diagnosis |

<a id="s-prescriberequest"></a>

### 21.58. `PrescribeRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `drug` | строка | да | сервер нормализует: убирает пробелы по краям |
| `dosage` | строка | да | сервер нормализует: убирает пробелы по краям |
| `days` | целое | да |  |

<a id="s-addservicerequest"></a>

### 21.59. `AddServiceRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `serviceCode` | строка | да | ID: PriceItem |

<a id="s-removeservicerequest"></a>

### 21.60. `RemoveServiceRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `serviceCode` | строка | да |  |

<a id="s-givedrugrequest"></a>

### 21.61. `GiveDrugRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `stockId` | строка | да | ID: DrugStock |
| `quantity` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |

<a id="s-removedrugrequest"></a>

### 21.62. `RemoveDrugRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `stockId` | строка | да |  |

<a id="s-orderlabtestrequest"></a>

### 21.63. `OrderLabTestRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `serviceCode` | строка | да | ID: PriceItem |

<a id="s-vaccinaterequest"></a>

### 21.64. `VaccinateRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `vaccineCode` | строка | да | ID: Vaccine |

<a id="s-removefilerequest"></a>

### 21.65. `RemoveFileRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `fileId` | строка | да |  |

<a id="s-completerequest"></a>

### 21.66. `CompleteRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-updatepetrequest"></a>

### 21.67. `UpdatePetRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да | сервер нормализует: убирает пробелы по краям |
| `birthDate` | дата, может быть null | нет |  |
| `color` | строка, может быть null | нет | сервер нормализует: убирает пробелы по краям |
| `specialMarks` | строка, может быть null | нет | сервер нормализует: убирает пробелы по краям |

<a id="s-setchiprequest"></a>

### 21.68. `SetChipRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `chipNumber` | строка | да |  |

<a id="s-addallergyrequest"></a>

### 21.69. `AddAllergyRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `allergy` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-removeallergyrequest"></a>

### 21.70. `RemoveAllergyRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `allergy` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-updateextrarequest"></a>

### 21.71. `UpdateExtraRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `extra` | объект | да | можно не передавать: сервер подставит {} |

<a id="s-markdeceasedrequest"></a>

### 21.72. `MarkDeceasedRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-deletepetrequest"></a>

### 21.73. `DeletePetRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-requestrequest"></a>

### 21.74. `RequestRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `clinicId` | строка | да | ID: Clinic |
| `petId` | строка | да | ID: Pet |
| `ownerId` | строка | да | ID: Owner |
| `vetId` | строка | да | ID: Staff |
| `startsAt` | строка | да |  |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-bookrequest"></a>

### 21.75. `BookRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `clinicId` | строка | да | ID: Clinic |
| `petId` | строка | да | ID: Pet |
| `ownerId` | строка | да | ID: Owner |
| `vetId` | строка | да | ID: Staff |
| `startsAt` | строка | да |  |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-walkinrequest"></a>

### 21.76. `WalkInRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `clinicId` | строка | да | ID: Clinic |
| `petId` | строка | да | ID: Pet |
| `ownerId` | строка | да | ID: Owner |
| `vetId` | строка | да | ID: Staff |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-confirmrequest"></a>

### 21.77. `ConfirmRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-cancelrequest"></a>

### 21.78. `CancelRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-checkinrequest"></a>

### 21.79. `CheckInRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-reschedulerequest"></a>

### 21.80. `RescheduleRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `startsAt` | строка | да |  |
| `vetId` | строка | да |  |

<a id="s-startvisitrequest"></a>

### 21.81. `StartVisitRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-openclinicrequest"></a>

### 21.82. `OpenClinicRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да |  |
| `name` | строка | да | сервер нормализует: убирает пробелы по краям |
| `address` | строка | да | сервер нормализует: убирает пробелы по краям |
| `phone` | строка | да |  |
| `opensAt` | целое | да |  |
| `closesAt` | целое | да |  |

<a id="s-sethoursrequest"></a>

### 21.83. `SetHoursRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `opensAt` | целое | да |  |
| `closesAt` | целое | да |  |

<a id="s-workonholidayrequest"></a>

### 21.84. `WorkOnHolidayRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `day` | дата | да |  |

<a id="s-closeonholidayrequest"></a>

### 21.85. `CloseOnHolidayRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `day` | дата | да |  |

<a id="s-updateinforequest"></a>

### 21.86. `UpdateInfoRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да | сервер нормализует: убирает пробелы по краям |
| `address` | строка | да | сервер нормализует: убирает пробелы по краям |
| `phone` | строка | да |  |

<a id="s-assignstaffrequest"></a>

### 21.87. `AssignStaffRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `staffId` | строка | да | ID: Staff |

<a id="s-unassignstaffrequest"></a>

### 21.88. `UnassignStaffRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `staffId` | строка | да |  |

<a id="s-receivedrugrequest"></a>

### 21.89. `ReceiveDrugRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `drugCode` | строка | да | ID: Drug |
| `number` | строка | да | сервер нормализует: убирает пробелы по краям |
| `expiresOn` | дата | да |  |
| `quantity` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |

<a id="s-suspendrequest"></a>

### 21.90. `SuspendRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-resumerequest"></a>

### 21.91. `ResumeRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-planyearrequest"></a>

### 21.92. `PlanYearRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `year` | строка | да |  |
| `holidays` | список: дата | да |  |
| `shortDays` | список: дата | да |  |
| `movedWorkdays` | список: дата | да |  |

<a id="s-setdayrequest"></a>

### 21.93. `SetDayRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `day` | дата | да |  |
| `kind` | строка (`Ordinary`, `Holiday`, `Short`, `MovedWorkday`) | да |  |

<a id="s-resendlaborderrequest"></a>

### 21.94. `ResendLabOrderRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-cancellaborderrequest"></a>

### 21.95. `CancelLabOrderRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-reviewlabresultrequest"></a>

### 21.96. `ReviewLabResultRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-updatedictspeciesrequest"></a>

### 21.97. `UpdateDictSpeciesRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `vaccinationIntervalDays` | целое | да |  |

<a id="s-setdictspeciesactiverequest"></a>

### 21.98. `SetDictSpeciesActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-error"></a>

### 21.99. `Error`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `error` | строка | да | код ошибки |
| `field` | строка | нет |  |
| `reason` | строка | нет | причина неверного запроса (400): по ней клиент показывает свой текст (specrt.Messages) |
| `detail` | строка | нет |  |

<a id="s-breedlist"></a>

### 21.100. `BreedList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [BreedView](#s-breedview) | да |  |

<a id="s-priceitemlist"></a>

### 21.101. `PriceItemList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [PriceItemView](#s-priceitemview) | да |  |

<a id="s-diagnosislist"></a>

### 21.102. `DiagnosisList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DiagnosisView](#s-diagnosisview) | да |  |

<a id="s-vaccinelist"></a>

### 21.103. `VaccineList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [VaccineView](#s-vaccineview) | да |  |

<a id="s-druglist"></a>

### 21.104. `DrugList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DrugView](#s-drugview) | да |  |

<a id="s-stafflist"></a>

### 21.105. `StaffList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [StaffView](#s-staffview) | да |  |

<a id="s-ownerlist"></a>

### 21.106. `OwnerList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [OwnerView](#s-ownerview) | да |  |
| `cursor` | строка | нет | следующая страница (@page): передать в after; нет — дальше записей нет |

<a id="s-invoicelist"></a>

### 21.107. `InvoiceList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [InvoiceView](#s-invoiceview) | да |  |
| `cursor` | строка | нет | следующая страница (@page): передать в after; нет — дальше записей нет |

<a id="s-revenuerowlist"></a>

### 21.108. `RevenueRowList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [RevenueRowView](#s-revenuerowview) | да |  |

<a id="s-drugbatchlist"></a>

### 21.109. `DrugBatchList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DrugBatchView](#s-drugbatchview) | да |  |

<a id="s-drugleftlist"></a>

### 21.110. `DrugLeftList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DrugLeftView](#s-drugleftview) | да |  |

<a id="s-visitlist"></a>

### 21.111. `VisitList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [VisitView](#s-visitview) | да |  |

<a id="s-vaccinationlist"></a>

### 21.112. `VaccinationList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [VaccinationView](#s-vaccinationview) | да |  |

<a id="s-petlist"></a>

### 21.113. `PetList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [PetView](#s-petview) | да |  |

<a id="s-appointmentlist"></a>

### 21.114. `AppointmentList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [AppointmentView](#s-appointmentview) | да |  |

<a id="s-appointmentslotlist"></a>

### 21.115. `AppointmentSlotList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [AppointmentSlotView](#s-appointmentslotview) | да |  |

<a id="s-cliniclist"></a>

### 21.116. `ClinicList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ClinicView](#s-clinicview) | да |  |

<a id="s-laborderlist"></a>

### 21.117. `LabOrderList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [LabOrderView](#s-laborderview) | да |  |

<a id="s-dictspecieslist"></a>

### 21.118. `DictSpeciesList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DictSpeciesView](#s-dictspeciesview) | да |  |

<a id="s-notificationview"></a>

### 21.119. `NotificationView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | целое | да | постоянный номер уведомления |
| `seq` | целое | да | курсор: растёт при записи и при снятии |
| `event` | строка | да | событие модели |
| `text` | строка | да | текст |
| `link` | строка | да | куда ведёт (может быть пустым) |
| `key` | строка | да | ключ для снятия (может быть пустым) |
| `withdrawn` | да/нет | да | снято: убрать у получателя |
| `at` | строка | да |  |

<a id="s-notificationlist"></a>

### 21.120. `NotificationList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [NotificationView](#s-notificationview) | да |  |
| `cursor` | целое | да | значение для следующего запроса в выбранном порядке: after — по возрастанию, before — от новых к старым |

[↑ к содержанию](#содержание)

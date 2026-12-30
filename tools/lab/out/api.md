<!-- Сгенерировано из go/api/zz_openapi.json и модели командой specscript render / gen. Не редактировать. -->

# HTTP API

Участник — по умолчанию заголовки X-Actor и X-Actor-Id (api.WithActor — свой способ). Машиночитаемый контракт — `go/api/zz_openapi.json` (и `GET /openapi.json` у сервиса). Ошибка — JSON `{ "error": код, "field"?, "detail"? }`; коды отказов по правилам модели — в ответе 422. Команды возвращают агрегат после команды и его версию в `ETag`; `If-Match` — выполнить, только если версия не менялась.

<a id="codes"></a>**Коды ответов:**

| Код | Когда |
| --- | --- |
| 400 | параметр не соответствует типу или неизвестен; запрос не соответствует DTO или значение вне типа; в форме нет файла или параметры неверны; параметр не соответствует типу, неизвестен или заданы after и before вместе |
| 401 | нет участника |
| 403 | роль не читает этот агрегат; представление не разрешено участнику; команда не разрешена участнику или отключена настройкой (OperationDisabled); роль не та; участник без идентификатора |
| 404 | не найден или не виден участнику; не найден связанный агрегат; не найден; записи нет или она не видна; нет записи, файла или права её видеть; такой загрузки у участника нет |
| 408 | файл передаётся слишком медленно |
| 409 | агрегат с таким id уже есть; изменён одновременно другим запросом; изменён одновременно другим запросом или ключ операции занят другим файлом |
| 412 | If-Match не совпал с версией |
| 413 | файл больше допустимого |
| 415 | содержимое не того вида |
| 422 | отказ по правилу модели; ключ запроса уже использован с другими данными |
| 503 | хранилище файлов недоступно |
| default | ответ задаёт impl/ |

<a id="содержание"></a>

## Содержание

- [1. CaseType](#api-casetype) — [GET /case-types/{id}](#op-getcasetype) · [GET /case-types/views/case-type-list](#op-casetypelist) · [POST /case-types](#op-createcasetype) · [POST /case-types/{id}/update](#op-updatecasetype) · [POST /case-types/{id}/set-case-type-active](#op-setcasetypeactive)
- [2. Unit](#api-unit) — [GET /units/{id}](#op-getunit) · [POST /units](#op-createunit)
- [3. Staff](#api-staff) — [GET /staffs/{id}](#op-getstaff) · [POST /staffs](#op-createstaff)
- [4. Board](#api-board) — [GET /boards/{id}](#op-getboard) · [GET /boards/views/boards-of-expert](#op-boardsofexpert) · [POST /boards](#op-createboard) · [POST /boards/{id}/add-expert](#op-addexpert)
- [5. Review](#api-review) — [GET /reviews/{id}](#op-getreview) · [GET /reviews/views/review-stats](#op-reviewstats) · [GET /reviews/views/reviews-done](#op-reviewsdone) · [POST /reviews/{id}/finish](#op-finishreview) · [POST /reviews/{id}/rescore](#op-rescore)
- [6. Task](#api-task) — [GET /tasks/{id}](#op-gettask) · [GET /tasks/views/tasks-of-case](#op-tasksofcase) · [GET /tasks/views/task-dues](#op-taskdues) · [GET /tasks/views/find-tasks](#op-findtasks) · [GET /tasks/views/find-tasks/count](#op-findtaskscount) · [POST /tasks/{id}/finish](#op-finish)
- [7. Заявка](#api-case) — [GET /cases/{id}](#op-getcase) · [GET /cases/views/case-flow](#op-caseflow) · [GET /cases/views/overdue](#op-overdue) · [GET /cases/views/high-priority](#op-highpriority) · [GET /cases/views/closed-since](#op-closedsince) · [GET /cases/views/cases-of-unit](#op-casesofunit) · [GET /cases/views/cases-of-unit/count](#op-casesofunitcount) · [GET /cases/views/owners-of-unit](#op-ownersofunit) · [GET /cases/views/owners-of-unit/count](#op-ownersofunitcount) · [GET /cases/views/by-owner-name](#op-byownername) · [GET /cases/views/registry](#op-registry) · [GET /cases/views/registry/count](#op-registrycount) · [GET /cases/views/by-archived](#op-byarchived) · [GET /cases/views/search](#op-search) · [GET /cases/views/search/count](#op-searchcount) · [GET /cases/views/not-owned-by](#op-notownedby) · [GET /cases/views/by-deadline](#op-bydeadline) · [POST /cases](#op-open) · [POST /cases/{id}/add-task](#op-addtask) · [POST /cases/{id}/add-task-taken](#op-addtasktaken) · [POST /cases/{id}/remark](#op-remark) · [POST /cases/{id}/close](#op-close) · [POST /cases/{id}/plan](#op-plan) · [POST /cases/{id}/fork](#op-fork) · [POST /cases/{id}/start-review](#op-startreview) · [POST /cases/{id}/request-extension](#op-requestextension) · [POST /cases/{id}/set-kind](#op-setkind) · [POST /cases/{id}/set-channels](#op-setchannels) · [POST /cases/{id}/escalate](#op-escalate) · [POST /cases/{id}/split](#op-split) · [POST /cases/{id}/archive](#op-archive) · [POST /cases/{id}/set-deadline](#op-setdeadline) · [POST /cases/{id}/update-extra](#op-updateextra) · [POST /cases/{id}/retitle](#op-retitle) · [POST /cases/{id}/take](#op-takecase) · [POST /cases/{id}/plan-tasks](#op-plantasks) · [POST /cases/{id}/repeat-tasks](#op-repeattasks) · [POST /cases/{id}/release](#op-releasecase) · [POST /cases/{id}/give](#op-givecase)
- [8. WorkCalendar](#api-workcalendar) — [GET /work-calendars/{id}](#op-getworkcalendar) · [POST /work-calendars](#op-publishyear)
- [9. Link](#api-link) — [GET /links/{id}](#op-getlink)
- [10. Region](#api-region) — [GET /regions/{id}](#op-getregion) · [POST /regions](#op-createregion)
- [11. Period](#api-period) — [GET /periods/{id}](#op-getperiod) · [GET /periods/views/periods-of-region](#op-periodsofregion) · [POST /periods](#op-openperiod) · [POST /periods/{id}/rename](#op-renameperiod)
- [12. Probe](#api-probe) — [GET /probes/{id}](#op-getprobe) · [GET /probes/views/p01-note-not](#op-p01notenot) · [GET /probes/views/p02-not-note-eq](#op-p02notnoteeq) · [GET /probes/views/p03-no-mor-le](#op-p03nomorle) · [GET /probes/views/p04-kind-in](#op-p04kindin) · [GET /probes/views/p05-kind-not-in](#op-p05kindnotin) · [GET /probes/views/p06-search](#op-p06search) · [GET /probes/views/p07-extra-has](#op-p07extrahas) · [GET /probes/views/p08-extra-not](#op-p08extranot) · [GET /probes/views/p09-owner-not](#op-p09ownernot) · [GET /probes/views/p10-not-open-case](#op-p10notopencase) · [GET /probes/views/p11-opt-param](#op-p11optparam) · [GET /probes/views/p12-day-flag](#op-p12dayflag) · [GET /probes/views/p13-past](#op-p13past) · [GET /probes/views/p14-not-prefix](#op-p14notprefix) · [GET /probes/views/p17-not-mine](#op-p17notmine) · [GET /probes/views/p18-mine](#op-p18mine) · [GET /probes/views/p19-suffix](#op-p19suffix) · [GET /probes/views/p20-lower-start](#op-p20lowerstart) · [GET /probes/views/p21-ascii](#op-p21ascii) · [GET /probes/views/p22-work-days](#op-p22workdays) · [GET /probes/views/p23-all-children-flagged](#op-p23allchildrenflagged) · [GET /probes/views/s01-stats](#op-s01stats) · [GET /probes/views/s02-weeks](#op-s02weeks) · [GET /probes/views/s03-days](#op-s03days) · [GET /probes/views/s04-notes](#op-s04notes) · [GET /probes/views/s05-owners](#op-s05owners) · [GET /probes/views/p15-opt-flag](#op-p15optflag) · [GET /probes/views/p16-flagged-child](#op-p16flaggedchild)
- [13. Label](#api-label) — [GET /labels/views/label-by-name](#op-labelbyname) · [POST /labels](#op-createlabel) · [POST /labels/{id}/recolor](#op-recolor)
- [14. Pool](#api-pool) — [GET /pools/{id}](#op-getpool) · [POST /pools/{id}/load](#op-load)
- [15. DealExtra](#api-dealextra) — [GET /deal-extras/{id}](#op-getdealextra)
- [16. Deal](#api-deal) — [GET /deals/{id}](#op-getdeal) · [GET /deals/views/deal-stats-by-level](#op-dealstatsbylevel) · [GET /deals/views/deal-year](#op-dealyear) · [POST /deals](#op-createdeal) · [POST /deals/{id}/touch](#op-touch)
- [17. Обращение](#api-ticket) — [GET /tickets/{id}](#op-getticket) · [GET /tickets/views/stale-tickets](#op-staletickets) · [GET /tickets/views/allocated-on](#op-allocatedon) · [GET /tickets/views/due-within](#op-duewithin) · [POST /tickets](#op-openticket) · [POST /tickets/{id}/allocate](#op-allocate) · [POST /tickets/{id}/remind-later](#op-remindlater) · [POST /tickets/{id}/shift-deadline](#op-shiftdeadline) · [POST /tickets/{id}/close](#op-closeticket)
- [18. Lot](#api-lot) — [GET /lots/{id}](#op-getlot) · [GET /lots/views/heavy-lots](#op-heavylots) · [GET /lots/views/lot-totals](#op-lottotals) · [POST /lots](#op-createlot) · [POST /lots/{id}/set-moisture](#op-setmoisture) · [POST /lots/{id}/ship](#op-ship)
- [19. Meter](#api-meter) — [GET /meters/{id}](#op-getmeter) · [GET /meters/views/meters-from](#op-metersfrom) · [POST /meters](#op-installmeter) · [POST /meters/{id}/read](#op-read) · [POST /meters/{id}/seal](#op-seal)
- [20. Payment](#api-payment) — [GET /payments/{id}](#op-getpayment) · [GET /payments/views/payments-from](#op-paymentsfrom) · [GET /payments/views/quote-fee](#op-quotefee) · [GET /payments/views/installment-of](#op-installmentof) · [POST /payments](#op-openpayment) · [POST /payments/{id}/try](#op-try) · [POST /payments/{id}/reject](#op-reject) · [POST /payments/{id}/settle](#op-settle)
- [21. Документ](#api-paper) — [GET /papers/{id}](#op-getpaper) · [POST /papers/{id}/sign](#op-signpaper) · [POST /papers](#op-addpaper) · [POST /papers/{id}/replace-original](#op-replaceoriginal) · [POST /papers/{id}/set-preview](#op-setpreview) · [GET /papers/{id}/files/{file}](#op-openpaperfile)
- [22. Box](#api-box) — [GET /boxes/{id}](#op-getbox) · [GET /boxes/views/boxes-of](#op-boxesof) · [POST /boxes](#op-putbox) · [POST /boxes/{id}/move](#op-movebox) · [POST /boxes/{id}/delete](#op-deletebox)
- [23. Shelf](#api-shelf) — [GET /shelfs/{id}](#op-getshelf) · [GET /shelfs/views/shelves](#op-shelves) · [GET /shelfs/views/shelves/count](#op-shelvescount) · [POST /shelfs](#op-putshelf) · [POST /shelfs/{id}/delete](#op-deleteshelf) · [POST /shelfs/{id}/clear](#op-clearshelf) · [POST /shelfs/{id}/close](#op-closeshelf)
- [24. DictCaseKind](#api-dictcasekind) — [GET /dict-case-kinds/{id}](#op-getdictcasekind) · [GET /dict-case-kinds/views/dict-case-kind-list](#op-dictcasekindlist) · [POST /dict-case-kinds/{id}/update](#op-updatedictcasekind) · [POST /dict-case-kinds/{id}/set-dict-case-kind-active](#op-setdictcasekindactive)
- [25. Канал связи](#api-dictchannel) — [GET /dict-channels/{id}](#op-getdictchannel) · [GET /dict-channels/views/dict-channel-list](#op-dictchannellist) · [POST /dict-channels/{id}/update](#op-updatedictchannel) · [POST /dict-channels/{id}/set-dict-channel-active](#op-setdictchannelactive)
- [26. Прочее](#api-other) — [GET /uploads](#op-listuploads) · [GET /uploads/{id}](#op-getupload) · [GET /notifications](#op-listnotifications)
- [27. Схемы](#api-schemas) — [AttemptView](#s-attemptview) · [FeeView](#s-feeview) · [BankReplyView](#s-bankreplyview) · [AttemptLineView](#s-attemptlineview) · [FileView](#s-fileview) · [PaperCopyView](#s-papercopyview) · [BoxItemView](#s-boxitemview) · [PlannedTaskView](#s-plannedtaskview) · [ReviewStatsRowView](#s-reviewstatsrowview) · [TaskDueView](#s-taskdueview) · [CaseFlowRowView](#s-caseflowrowview) · [CaseOwnerRowView](#s-caseownerrowview) · [ProbeStatsView](#s-probestatsview) · [ProbeWeeksView](#s-probeweeksview) · [ProbeDaysView](#s-probedaysview) · [ProbeNotesView](#s-probenotesview) · [ProbeOwnersView](#s-probeownersview) · [DealStatsView](#s-dealstatsview) · [DealYearRowView](#s-dealyearrowview) · [LotWeightView](#s-lotweightview) · [LotTotalsRowView](#s-lottotalsrowview) · [MeterReadingView](#s-meterreadingview) · [FeeQuoteView](#s-feequoteview) · [InstallmentView](#s-installmentview) · [InstallmentPartView](#s-installmentpartview) · [CaseTypeView](#s-casetypeview) · [UnitView](#s-unitview) · [StaffView](#s-staffview) · [BoardView](#s-boardview) · [ReviewView](#s-reviewview) · [TaskView](#s-taskview) · [CaseView](#s-caseview) · [WorkCalendarView](#s-workcalendarview) · [LinkView](#s-linkview) · [RegionView](#s-regionview) · [PeriodView](#s-periodview) · [ProbeView](#s-probeview) · [LabelView](#s-labelview) · [PoolView](#s-poolview) · [DealExtraView](#s-dealextraview) · [DealView](#s-dealview) · [TicketView](#s-ticketview) · [LotView](#s-lotview) · [MeterView](#s-meterview) · [PaymentView](#s-paymentview) · [PaperView](#s-paperview) · [BoxView](#s-boxview) · [ShelfView](#s-shelfview) · [DictCaseKindView](#s-dictcasekindview) · [DictChannelView](#s-dictchannelview) · [CreateCaseTypeRequest](#s-createcasetyperequest) · [UpdateCaseTypeRequest](#s-updatecasetyperequest) · [SetCaseTypeActiveRequest](#s-setcasetypeactiverequest) · [CreateUnitRequest](#s-createunitrequest) · [CreateStaffRequest](#s-createstaffrequest) · [CreateBoardRequest](#s-createboardrequest) · [AddExpertRequest](#s-addexpertrequest) · [FinishReviewRequest](#s-finishreviewrequest) · [RescoreRequest](#s-rescorerequest) · [FinishRequest](#s-finishrequest) · [OpenRequest](#s-openrequest) · [AddTaskRequest](#s-addtaskrequest) · [AddTaskTakenRequest](#s-addtasktakenrequest) · [RemarkRequest](#s-remarkrequest) · [CloseRequest](#s-closerequest) · [PlanRequest](#s-planrequest) · [ForkRequest](#s-forkrequest) · [StartReviewRequest](#s-startreviewrequest) · [RequestExtensionRequest](#s-requestextensionrequest) · [SetKindRequest](#s-setkindrequest) · [SetChannelsRequest](#s-setchannelsrequest) · [EscalateRequest](#s-escalaterequest) · [SplitRequest](#s-splitrequest) · [ArchiveRequest](#s-archiverequest) · [SetDeadlineRequest](#s-setdeadlinerequest) · [UpdateExtraRequest](#s-updateextrarequest) · [RetitleRequest](#s-retitlerequest) · [TakeCaseRequest](#s-takecaserequest) · [PlanTasksRequest](#s-plantasksrequest) · [RepeatTasksRequest](#s-repeattasksrequest) · [ReleaseCaseRequest](#s-releasecaserequest) · [GiveCaseRequest](#s-givecaserequest) · [PublishYearRequest](#s-publishyearrequest) · [CreateRegionRequest](#s-createregionrequest) · [OpenPeriodRequest](#s-openperiodrequest) · [RenamePeriodRequest](#s-renameperiodrequest) · [CreateLabelRequest](#s-createlabelrequest) · [LoadRequest](#s-loadrequest) · [CreateDealRequest](#s-createdealrequest) · [TouchRequest](#s-touchrequest) · [OpenTicketRequest](#s-openticketrequest) · [AllocateRequest](#s-allocaterequest) · [RemindLaterRequest](#s-remindlaterrequest) · [ShiftDeadlineRequest](#s-shiftdeadlinerequest) · [CloseTicketRequest](#s-closeticketrequest) · [CreateLotRequest](#s-createlotrequest) · [SetMoistureRequest](#s-setmoisturerequest) · [ShipRequest](#s-shiprequest) · [InstallMeterRequest](#s-installmeterrequest) · [ReadRequest](#s-readrequest) · [SealRequest](#s-sealrequest) · [OpenPaymentRequest](#s-openpaymentrequest) · [TryRequest](#s-tryrequest) · [RejectRequest](#s-rejectrequest) · [SettleRequest](#s-settlerequest) · [SignPaperRequest](#s-signpaperrequest) · [PutBoxRequest](#s-putboxrequest) · [MoveBoxRequest](#s-moveboxrequest) · [DeleteBoxRequest](#s-deleteboxrequest) · [PutShelfRequest](#s-putshelfrequest) · [DeleteShelfRequest](#s-deleteshelfrequest) · [ClearShelfRequest](#s-clearshelfrequest) · [CloseShelfRequest](#s-closeshelfrequest) · [UpdateDictCaseKindRequest](#s-updatedictcasekindrequest) · [SetDictCaseKindActiveRequest](#s-setdictcasekindactiverequest) · [UpdateDictChannelRequest](#s-updatedictchannelrequest) · [SetDictChannelActiveRequest](#s-setdictchannelactiverequest) · [AddPaperRequest](#s-addpaperrequest) · [Error](#s-error) · [CaseTypeList](#s-casetypelist) · [BoardList](#s-boardlist) · [ReviewStatsRowList](#s-reviewstatsrowlist) · [ReviewList](#s-reviewlist) · [TaskList](#s-tasklist) · [TaskDueList](#s-taskduelist) · [CaseFlowRowList](#s-caseflowrowlist) · [CaseList](#s-caselist) · [CaseOwnerRowList](#s-caseownerrowlist) · [PeriodList](#s-periodlist) · [ProbeList](#s-probelist) · [ProbeStatsList](#s-probestatslist) · [ProbeWeeksList](#s-probeweekslist) · [ProbeDaysList](#s-probedayslist) · [ProbeNotesList](#s-probenoteslist) · [ProbeOwnersList](#s-probeownerslist) · [LabelList](#s-labellist) · [DealStatsList](#s-dealstatslist) · [DealYearRowList](#s-dealyearrowlist) · [TicketList](#s-ticketlist) · [LotWeightList](#s-lotweightlist) · [LotTotalsRowList](#s-lottotalsrowlist) · [MeterReadingList](#s-meterreadinglist) · [PaymentList](#s-paymentlist) · [BoxList](#s-boxlist) · [ShelfList](#s-shelflist) · [DictCaseKindList](#s-dictcasekindlist) · [DictChannelList](#s-dictchannellist) · [UploadView](#s-uploadview) · [NotificationView](#s-notificationview) · [NotificationList](#s-notificationlist)

<a id="api-casetype"></a>

## 1. `CaseType`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/case-types/{id}`](#op-getcasetype) | CaseType по id | Clerk |
| GET | [`/case-types/views/case-type-list`](#op-casetypelist) | CaseTypeList | Clerk |
| POST | [`/case-types`](#op-createcasetype) | Добавить значение | Clerk |
| POST | [`/case-types/{id}/update`](#op-updatecasetype) | Исправить значение | Clerk |
| POST | [`/case-types/{id}/set-case-type-active`](#op-setcasetypeactive) | Действует / не действует | Clerk |

<a id="op-getcasetype"></a>

### 1.1. GET `/case-types/{id}` — CaseType по id

- **В модели:** [CaseType по id](model.md#casetype).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** CaseType — [CaseTypeView](#s-casetypeview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-casetypelist"></a>

### 1.2. GET `/case-types/views/case-type-list` — CaseTypeList

- **В модели:** [CaseTypeList](model.md#casetypelist) — `CaseTypeList: true`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** CaseType по порядку — [CaseTypeList](#s-casetypelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createcasetype"></a>

### 1.3. POST `/case-types` — Добавить значение

- **В модели:** [Добавить значение](model.md#createcasetype) — `CreateCaseType: создаёт CaseType → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [CreateCaseTypeRequest](#s-createcasetyperequest).
- **Ответ 201:** создан CaseType — [CaseTypeView](#s-casetypeview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryCodeInvalid](model.md#dictionarycodeinvalid) `DictionaryCodeInvalid`, [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-updatecasetype"></a>

### 1.4. POST `/case-types/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatecasetype) — `UpdateCaseType: Active, Inactive → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [UpdateCaseTypeRequest](#s-updatecasetyperequest).
- **Ответ 200:** CaseType после команды — [CaseTypeView](#s-casetypeview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-setcasetypeactive"></a>

### 1.5. POST `/case-types/{id}/set-case-type-active` — Действует / не действует

- **В модели:** [Действует / не действует](model.md#setcasetypeactive) — `SetCaseTypeActive: Active, Inactive → Active | Inactive`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SetCaseTypeActiveRequest](#s-setcasetypeactiverequest) (можно пустое).
- **Ответ 200:** CaseType после команды — [CaseTypeView](#s-casetypeview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-unit"></a>

## 2. `Unit`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/units/{id}`](#op-getunit) | Unit по id | Clerk |
| POST | [`/units`](#op-createunit) | CreateUnit | Clerk |

<a id="op-getunit"></a>

### 2.1. GET `/units/{id}` — Unit по id

- **В модели:** [Unit по id](model.md#unit).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Unit — [UnitView](#s-unitview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createunit"></a>

### 2.2. POST `/units` — CreateUnit

- **В модели:** [CreateUnit](model.md#createunit) — `CreateUnit: создаёт Unit → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [CreateUnitRequest](#s-createunitrequest).
- **Ответ 201:** создан Unit — [UnitView](#s-unitview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [UnitNotActive](model.md#unitnotactive) `UnitNotActive`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-staff"></a>

## 3. `Staff`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/staffs/{id}`](#op-getstaff) | Staff по id | Clerk |
| POST | [`/staffs`](#op-createstaff) | CreateStaff | Clerk |

<a id="op-getstaff"></a>

### 3.1. GET `/staffs/{id}` — Staff по id

- **В модели:** [Staff по id](model.md#staff).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Staff — [StaffView](#s-staffview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createstaff"></a>

### 3.2. POST `/staffs` — CreateStaff

- **В модели:** [CreateStaff](model.md#createstaff) — `CreateStaff: создаёт Staff → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [CreateStaffRequest](#s-createstaffrequest).
- **Ответ 201:** создан Staff — [StaffView](#s-staffview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-board"></a>

## 4. `Board`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/boards/{id}`](#op-getboard) | Board по id | Clerk |
| GET | [`/boards/views/boards-of-expert`](#op-boardsofexpert) | BoardsOfExpert | Clerk |
| POST | [`/boards`](#op-createboard) | CreateBoard | Clerk |
| POST | [`/boards/{id}/add-expert`](#op-addexpert) | AddExpert | Clerk |

<a id="op-getboard"></a>

### 4.1. GET `/boards/{id}` — Board по id

- **В модели:** [Board по id](model.md#board).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Board — [BoardView](#s-boardview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-boardsofexpert"></a>

### 4.2. GET `/boards/views/boards-of-expert` — BoardsOfExpert

- **В модели:** [BoardsOfExpert](model.md#boardsofexpert) — `BoardsOfExpert: input.staffId in self.expertIds`.
- **Кто:** Clerk.
- **Параметры:** `staffId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Board по порядку — [BoardList](#s-boardlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createboard"></a>

### 4.3. POST `/boards` — CreateBoard

- **В модели:** [CreateBoard](model.md#createboard) — `CreateBoard: создаёт Board → Open`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [CreateBoardRequest](#s-createboardrequest).
- **Ответ 201:** создан Board — [BoardView](#s-boardview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-addexpert"></a>

### 4.4. POST `/boards/{id}/add-expert` — AddExpert

- **В модели:** [AddExpert](model.md#addexpert) — `AddExpert: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [AddExpertRequest](#s-addexpertrequest).
- **Ответ 200:** Board после команды — [BoardView](#s-boardview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-review"></a>

## 5. `Review`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/reviews/{id}`](#op-getreview) | Review по id | Clerk |
| GET | [`/reviews/views/review-stats`](#op-reviewstats) | ReviewStats | Clerk |
| GET | [`/reviews/views/reviews-done`](#op-reviewsdone) | ReviewsDone | Clerk |
| POST | [`/reviews/{id}/finish`](#op-finishreview) | FinishReview | Clerk |
| POST | [`/reviews/{id}/rescore`](#op-rescore) | Rescore | Clerk |

<a id="op-getreview"></a>

### 5.1. GET `/reviews/{id}` — Review по id

- **В модели:** [Review по id](model.md#review).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Review — [ReviewView](#s-reviewview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-reviewstats"></a>

### 5.2. GET `/reviews/views/review-stats` — ReviewStats

- **В модели:** [ReviewStats](model.md#reviewstats) — `ReviewStats: все`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** ReviewStatsRow по порядку — [ReviewStatsRowList](#s-reviewstatsrowlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-reviewsdone"></a>

### 5.3. GET `/reviews/views/reviews-done` — ReviewsDone

- **В модели:** [ReviewsDone](model.md#reviewsdone) — `ReviewsDone: self.status == 'Done'`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Review по порядку — [ReviewList](#s-reviewlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-finishreview"></a>

### 5.4. POST `/reviews/{id}/finish` — FinishReview

- **В модели:** [FinishReview](model.md#finishreview) — `FinishReview: Open → Done`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [FinishReviewRequest](#s-finishreviewrequest).
- **Ответ 200:** Review после команды — [ReviewView](#s-reviewview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [RecordClosed](model.md#recordclosed) `RecordClosed`, [ReviewExists](model.md#reviewexists) `ReviewExists`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-rescore"></a>

### 5.5. POST `/reviews/{id}/rescore` — Rescore

- **В модели:** [Rescore](model.md#rescore) — `Rescore: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RescoreRequest](#s-rescorerequest).
- **Ответ 200:** Review после команды — [ReviewView](#s-reviewview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [RecordClosed](model.md#recordclosed) `RecordClosed`, [ReviewExists](model.md#reviewexists) `ReviewExists`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-task"></a>

## 6. `Task`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/tasks/{id}`](#op-gettask) | Task по id | Clerk |
| GET | [`/tasks/views/tasks-of-case`](#op-tasksofcase) | TasksOfCase | Clerk |
| GET | [`/tasks/views/task-dues`](#op-taskdues) | TaskDues | Clerk |
| GET | [`/tasks/views/find-tasks`](#op-findtasks) | FindTasks | Clerk |
| GET | [`/tasks/views/find-tasks/count`](#op-findtaskscount) | FindTasks · количество | Clerk |
| POST | [`/tasks/{id}/finish`](#op-finish) | Finish | Clerk |

<a id="op-gettask"></a>

### 6.1. GET `/tasks/{id}` — Task по id

- **В модели:** [Task по id](model.md#task).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Task — [TaskView](#s-taskview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-tasksofcase"></a>

### 6.2. GET `/tasks/views/tasks-of-case` — TasksOfCase

- **В модели:** [TasksOfCase](model.md#tasksofcase) — `TasksOfCase: self.caseId == input.caseId`.
- **Кто:** Clerk.
- **Параметры:** `caseId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Task по порядку — [TaskList](#s-tasklist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-taskdues"></a>

### 6.3. GET `/tasks/views/task-dues` — TaskDues

- **В модели:** [TaskDues](model.md#taskdues) — `TaskDues: self.caseId == input.caseId`.
- **Кто:** Clerk.
- **Параметры:** `caseId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** TaskDue по порядку — [TaskDueList](#s-taskduelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-findtasks"></a>

### 6.4. GET `/tasks/views/find-tasks` — FindTasks

- **В модели:** [FindTasks](model.md#findtasks) — `FindTasks: !has(input.q) || words(input.q).all(w, (self.note + ' ' + kase.title).lower().contains(w))`.
- **Кто:** Clerk.
- **Параметры:** `q` (в запросе, строка, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Task по порядку — [TaskList](#s-tasklist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-findtaskscount"></a>

### 6.5. GET `/tasks/views/find-tasks/count` — FindTasks · количество

- **В модели:** [FindTasks · количество](model.md#findtasks) — `FindTasksCount: сколько записей (@count)`.
- **Кто:** Clerk.
- **Параметры:** `q` (в запросе, строка, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** сколько записей — объект.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-finish"></a>

### 6.6. POST `/tasks/{id}/finish` — Finish

- **В модели:** [Finish](model.md#finish) — `Finish: New → Done`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [FinishRequest](#s-finishrequest) (можно пустое).
- **Ответ 200:** Task после команды — [TaskView](#s-taskview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-case"></a>

## 7. Заявка · `Case`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/cases/{id}`](#op-getcase) | Заявка по id | Clerk |
| GET | [`/cases/views/case-flow`](#op-caseflow) | CaseFlow | Clerk |
| GET | [`/cases/views/overdue`](#op-overdue) | Overdue | Clerk |
| GET | [`/cases/views/high-priority`](#op-highpriority) | HighPriority | Clerk |
| GET | [`/cases/views/closed-since`](#op-closedsince) | ClosedSince | Clerk |
| GET | [`/cases/views/cases-of-unit`](#op-casesofunit) | CasesOfUnit | Clerk |
| GET | [`/cases/views/cases-of-unit/count`](#op-casesofunitcount) | CasesOfUnit · количество | Clerk |
| GET | [`/cases/views/owners-of-unit`](#op-ownersofunit) | OwnersOfUnit | Clerk |
| GET | [`/cases/views/owners-of-unit/count`](#op-ownersofunitcount) | OwnersOfUnit · количество | Clerk |
| GET | [`/cases/views/by-owner-name`](#op-byownername) | ByOwnerName | Clerk |
| GET | [`/cases/views/registry`](#op-registry) | Registry | Clerk |
| GET | [`/cases/views/registry/count`](#op-registrycount) | Registry · количество | Clerk |
| GET | [`/cases/views/by-archived`](#op-byarchived) | ByArchived | Clerk |
| GET | [`/cases/views/search`](#op-search) | Search | Clerk |
| GET | [`/cases/views/search/count`](#op-searchcount) | Search · количество | Clerk |
| GET | [`/cases/views/not-owned-by`](#op-notownedby) | NotOwnedBy | Clerk |
| GET | [`/cases/views/by-deadline`](#op-bydeadline) | ByDeadline | Clerk |
| POST | [`/cases`](#op-open) | Open | Clerk |
| POST | [`/cases/{id}/add-task`](#op-addtask) | AddTask | Clerk |
| POST | [`/cases/{id}/add-task-taken`](#op-addtasktaken) | AddTaskTaken | Clerk |
| POST | [`/cases/{id}/remark`](#op-remark) | Remark | Clerk |
| POST | [`/cases/{id}/close`](#op-close) | Close | Clerk |
| POST | [`/cases/{id}/plan`](#op-plan) | Plan | Clerk |
| POST | [`/cases/{id}/fork`](#op-fork) | Fork | Clerk |
| POST | [`/cases/{id}/start-review`](#op-startreview) | StartReview | Clerk |
| POST | [`/cases/{id}/request-extension`](#op-requestextension) | RequestExtension | Clerk |
| POST | [`/cases/{id}/set-kind`](#op-setkind) | SetKind | Clerk |
| POST | [`/cases/{id}/set-channels`](#op-setchannels) | SetChannels | Clerk |
| POST | [`/cases/{id}/escalate`](#op-escalate) | Escalate | Clerk |
| POST | [`/cases/{id}/split`](#op-split) | Split | Clerk |
| POST | [`/cases/{id}/archive`](#op-archive) | Archive | Clerk |
| POST | [`/cases/{id}/set-deadline`](#op-setdeadline) | SetDeadline | Clerk |
| POST | [`/cases/{id}/update-extra`](#op-updateextra) | UpdateExtra | Clerk |
| POST | [`/cases/{id}/retitle`](#op-retitle) | Retitle | Clerk |
| POST | [`/cases/{id}/take`](#op-takecase) | TakeCase | Clerk |
| POST | [`/cases/{id}/plan-tasks`](#op-plantasks) | PlanTasks | Clerk |
| POST | [`/cases/{id}/repeat-tasks`](#op-repeattasks) | RepeatTasks | Clerk |
| POST | [`/cases/{id}/release`](#op-releasecase) | ReleaseCase | Clerk |
| POST | [`/cases/{id}/give`](#op-givecase) | GiveCase | Clerk |

<a id="op-getcase"></a>

### 7.1. GET `/cases/{id}` — Заявка по id

- **В модели:** [Заявка по id](model.md#case).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-caseflow"></a>

### 7.2. GET `/cases/views/case-flow` — CaseFlow

- **В модели:** [CaseFlow](model.md#caseflow) — `CaseFlow: self.status == 'Open' || self.status == 'Closed'`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** CaseFlowRow по порядку — [CaseFlowRowList](#s-caseflowrowlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-overdue"></a>

### 7.3. GET `/cases/views/overdue` — Overdue

- **В модели:** [Overdue](model.md#overdue) — `Overdue: has(self.deadlineAt) && self.deadlineAt < now`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-highpriority"></a>

### 7.4. GET `/cases/views/high-priority` — HighPriority

- **В модели:** [HighPriority](model.md#highpriority) — `HighPriority: has(self.extra.priority) && self.extra.priority == 'high'`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-closedsince"></a>

### 7.5. GET `/cases/views/closed-since` — ClosedSince

- **В модели:** [ClosedSince](model.md#closedsince) — `ClosedSince: has(self.closedAt) && self.closedAt >= input.since`.
- **Кто:** Clerk.
- **Параметры:** `since` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-casesofunit"></a>

### 7.6. GET `/cases/views/cases-of-unit` — CasesOfUnit

- **В модели:** [CasesOfUnit](model.md#casesofunit) — `CasesOfUnit: has(self.unitId) && self.unitId == input.unitId && unit.name != ''`.
- **Кто:** Clerk.
- **Параметры:** `unitId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-casesofunitcount"></a>

### 7.7. GET `/cases/views/cases-of-unit/count` — CasesOfUnit · количество

- **В модели:** [CasesOfUnit · количество](model.md#casesofunit) — `CasesOfUnitCount: сколько записей (@count)`.
- **Кто:** Clerk.
- **Параметры:** `unitId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** сколько записей — объект.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-ownersofunit"></a>

### 7.8. GET `/cases/views/owners-of-unit` — OwnersOfUnit

- **В модели:** [OwnersOfUnit](model.md#ownersofunit) — `OwnersOfUnit: has(self.unitId) && self.unitId == input.unitId && unit.name != ''`.
- **Кто:** Clerk.
- **Параметры:** `unitId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** CaseOwnerRow по порядку — [CaseOwnerRowList](#s-caseownerrowlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-ownersofunitcount"></a>

### 7.9. GET `/cases/views/owners-of-unit/count` — OwnersOfUnit · количество

- **В модели:** [OwnersOfUnit · количество](model.md#ownersofunit) — `OwnersOfUnitCount: сколько записей (@count)`.
- **Кто:** Clerk.
- **Параметры:** `unitId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** сколько записей — объект.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-byownername"></a>

### 7.10. GET `/cases/views/by-owner-name` — ByOwnerName

- **В модели:** [ByOwnerName](model.md#byownername) — `ByOwnerName: все`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-registry"></a>

### 7.11. GET `/cases/views/registry` — Registry

- **В модели:** [Registry](model.md#registry) — `Registry: (!has(input.status) || self.status == input.status) && (!has(input.q) || self.title.contains(input.q))`.
- **Кто:** Clerk.
- **Параметры:** `status` (в запросе, строка (`Open`, `Closed`), необязательный); `q` (в запросе, строка, необязательный); `after` (в запросе, строка, необязательный); `limit` (в запросе, целое, необязательный); `sort` (в запросе, строка, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-registrycount"></a>

### 7.12. GET `/cases/views/registry/count` — Registry · количество

- **В модели:** [Registry · количество](model.md#registry) — `RegistryCount: сколько записей (@count)`.
- **Кто:** Clerk.
- **Параметры:** `status` (в запросе, строка (`Open`, `Closed`), необязательный); `q` (в запросе, строка, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** сколько записей — объект.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-byarchived"></a>

### 7.13. GET `/cases/views/by-archived` — ByArchived

- **В модели:** [ByArchived](model.md#byarchived) — `ByArchived: все`.
- **Кто:** Clerk.
- **Параметры:** `after` (в запросе, строка, необязательный); `limit` (в запросе, целое, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-search"></a>

### 7.14. GET `/cases/views/search` — Search

- **В модели:** [Search](model.md#search) — `Search: (!has(input.q) || self.title.lower().contains(input.q.lower())) && (!has(input.key) || (input.key in self.extra && (!has(input.value) || self.extra[input.key] == input.value))) && (!has(input.owner) || (has(self.ownerId) && owner.name.lower().startsWith(input.owner.lower()))) && (!has(input.dueBefore) || (has(self.deadlineAt) && self.deadlineAt < input.dueBefore))`.
- **Кто:** Clerk.
- **Параметры:** `q` (в запросе, строка, необязательный); `key` (в запросе, строка, необязательный); `value` (в запросе, строка, необязательный); `owner` (в запросе, строка, необязательный); `dueBefore` (в запросе, строка, необязательный); `after` (в запросе, строка, необязательный); `limit` (в запросе, целое, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-searchcount"></a>

### 7.15. GET `/cases/views/search/count` — Search · количество

- **В модели:** [Search · количество](model.md#search) — `SearchCount: сколько записей (@count)`.
- **Кто:** Clerk.
- **Параметры:** `q` (в запросе, строка, необязательный); `key` (в запросе, строка, необязательный); `value` (в запросе, строка, необязательный); `owner` (в запросе, строка, необязательный); `dueBefore` (в запросе, строка, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** сколько записей — объект.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-notownedby"></a>

### 7.16. GET `/cases/views/not-owned-by` — NotOwnedBy

- **В модели:** [NotOwnedBy](model.md#notownedby) — `NotOwnedBy: self.status == 'Open' && (!has(self.ownerId) || self.ownerId != input.who)`.
- **Кто:** Clerk.
- **Параметры:** `who` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-bydeadline"></a>

### 7.17. GET `/cases/views/by-deadline` — ByDeadline

- **В модели:** [ByDeadline](model.md#bydeadline) — `ByDeadline: self.status == 'Open'`.
- **Кто:** Clerk.
- **Параметры:** `after` (в запросе, строка, необязательный); `limit` (в запросе, целое, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Case по порядку — [CaseList](#s-caselist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-open"></a>

### 7.18. POST `/cases` — Open

- **В модели:** [Open](model.md#open) — `Open: создаёт Case → Open`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [OpenRequest](#s-openrequest).
- **Ответ 201:** создан Case — [CaseView](#s-caseview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [LinkExists](model.md#linkexists) `LinkExists`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-addtask"></a>

### 7.19. POST `/cases/{id}/add-task` — AddTask

- **В модели:** [AddTask](model.md#addtask) — `AddTask: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [AddTaskRequest](#s-addtaskrequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ответ 201:** создан Task — [TaskView](#s-taskview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-addtasktaken"></a>

### 7.20. POST `/cases/{id}/add-task-taken` — AddTaskTaken

- **В модели:** [AddTaskTaken](model.md#addtasktaken) — `AddTaskTaken: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [AddTaskTakenRequest](#s-addtasktakenrequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ответ 201:** создан Task — [TaskView](#s-taskview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-remark"></a>

### 7.21. POST `/cases/{id}/remark` — Remark

- **В модели:** [Remark](model.md#remark) — `Remark: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RemarkRequest](#s-remarkrequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ответ 201:** создан Task — [TaskView](#s-taskview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-close"></a>

### 7.22. POST `/cases/{id}/close` — Close

- **В модели:** [Close](model.md#close) — `Close: Open → Closed`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [CloseRequest](#s-closerequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-plan"></a>

### 7.23. POST `/cases/{id}/plan` — Plan

- **В модели:** [Plan](model.md#plan) — `Plan: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [PlanRequest](#s-planrequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-fork"></a>

### 7.24. POST `/cases/{id}/fork` — Fork

- **В модели:** [Fork](model.md#fork) — `Fork: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [ForkRequest](#s-forkrequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [LinkExists](model.md#linkexists) `LinkExists`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-startreview"></a>

### 7.25. POST `/cases/{id}/start-review` — StartReview

- **В модели:** [StartReview](model.md#startreview) — `StartReview: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [StartReviewRequest](#s-startreviewrequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ответ 201:** создан Review — [ReviewView](#s-reviewview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, [ReviewExists](model.md#reviewexists) `ReviewExists`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-requestextension"></a>

### 7.26. POST `/cases/{id}/request-extension` — RequestExtension

- **В модели:** [RequestExtension](model.md#requestextension) — `RequestExtension: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RequestExtensionRequest](#s-requestextensionrequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [ExtensionTooLate](model.md#extensiontoolate) `ExtensionTooLate`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-setkind"></a>

### 7.27. POST `/cases/{id}/set-kind` — SetKind

- **В модели:** [SetKind](model.md#setkind) — `SetKind: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SetKindRequest](#s-setkindrequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [KindLevelDown](model.md#kindleveldown) `KindLevelDown`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-setchannels"></a>

### 7.28. POST `/cases/{id}/set-channels` — SetChannels

- **В модели:** [SetChannels](model.md#setchannels) — `SetChannels: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SetChannelsRequest](#s-setchannelsrequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [FieldsMissing](model.md#fieldsmissing) `FieldsMissing`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-escalate"></a>

### 7.29. POST `/cases/{id}/escalate` — Escalate

- **В модели:** [Escalate](model.md#escalate) — `Escalate: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [EscalateRequest](#s-escalaterequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [LinkExists](model.md#linkexists) `LinkExists`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-split"></a>

### 7.30. POST `/cases/{id}/split` — Split

- **В модели:** [Split](model.md#split) — `Split: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SplitRequest](#s-splitrequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [LinkExists](model.md#linkexists) `LinkExists`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-archive"></a>

### 7.31. POST `/cases/{id}/archive` — Archive

- **В модели:** [Archive](model.md#archive) — `Archive: Closed → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [ArchiveRequest](#s-archiverequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotClosed](model.md#casenotclosed) `CaseNotClosed`, [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [TooEarlyToArchive](model.md#tooearlytoarchive) `TooEarlyToArchive`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-setdeadline"></a>

### 7.32. POST `/cases/{id}/set-deadline` — SetDeadline

- **В модели:** [SetDeadline](model.md#setdeadline) — `SetDeadline: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SetDeadlineRequest](#s-setdeadlinerequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-updateextra"></a>

### 7.33. POST `/cases/{id}/update-extra` — UpdateExtra

- **В модели:** [UpdateExtra](model.md#updateextra) — `UpdateExtra: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [UpdateExtraRequest](#s-updateextrarequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [ExtraInvalid](model.md#extrainvalid) `ExtraInvalid`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-retitle"></a>

### 7.34. POST `/cases/{id}/retitle` — Retitle

- **В модели:** [Retitle](model.md#retitle) — `Retitle: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RetitleRequest](#s-retitlerequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-takecase"></a>

### 7.35. POST `/cases/{id}/take` — TakeCase

- **В модели:** [TakeCase](model.md#takecase) — `TakeCase: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [TakeCaseRequest](#s-takecaserequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-plantasks"></a>

### 7.36. POST `/cases/{id}/plan-tasks` — PlanTasks

- **В модели:** [PlanTasks](model.md#plantasks) — `PlanTasks: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [PlanTasksRequest](#s-plantasksrequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-repeattasks"></a>

### 7.37. POST `/cases/{id}/repeat-tasks` — RepeatTasks

- **В модели:** [RepeatTasks](model.md#repeattasks) — `RepeatTasks: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RepeatTasksRequest](#s-repeattasksrequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-releasecase"></a>

### 7.38. POST `/cases/{id}/release` — ReleaseCase

- **В модели:** [ReleaseCase](model.md#releasecase) — `ReleaseCase: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [ReleaseCaseRequest](#s-releasecaserequest) (можно пустое).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [NotYourCase](model.md#notyourcase) `NotYourCase`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-givecase"></a>

### 7.39. POST `/cases/{id}/give` — GiveCase

- **В модели:** [GiveCase](model.md#givecase) — `GiveCase: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [GiveCaseRequest](#s-givecaserequest).
- **Ответ 200:** Case после команды — [CaseView](#s-caseview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, [DuplicateCase](model.md#duplicatecase) `DuplicateCase`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-workcalendar"></a>

## 8. `WorkCalendar`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/work-calendars/{id}`](#op-getworkcalendar) | WorkCalendar по id | Clerk |
| POST | [`/work-calendars`](#op-publishyear) | PublishYear | Clerk |

<a id="op-getworkcalendar"></a>

### 8.1. GET `/work-calendars/{id}` — WorkCalendar по id

- **В модели:** [WorkCalendar по id](model.md#workcalendar).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** WorkCalendar — [WorkCalendarView](#s-workcalendarview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-publishyear"></a>

### 8.2. POST `/work-calendars` — PublishYear

- **В модели:** [PublishYear](model.md#publishyear) — `PublishYear: создаёт WorkCalendar → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [PublishYearRequest](#s-publishyearrequest).
- **Ответ 201:** создан WorkCalendar — [WorkCalendarView](#s-workcalendarview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-link"></a>

## 9. `Link`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/links/{id}`](#op-getlink) | Link по id | Clerk |

<a id="op-getlink"></a>

### 9.1. GET `/links/{id}` — Link по id

- **В модели:** [Link по id](model.md#link).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Link — [LinkView](#s-linkview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

[↑ к содержанию](#содержание)

<a id="api-region"></a>

## 10. `Region`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/regions/{id}`](#op-getregion) | Region по id | Clerk |
| POST | [`/regions`](#op-createregion) | CreateRegion | Clerk |

<a id="op-getregion"></a>

### 10.1. GET `/regions/{id}` — Region по id

- **В модели:** [Region по id](model.md#region).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Region — [RegionView](#s-regionview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createregion"></a>

### 10.2. POST `/regions` — CreateRegion

- **В модели:** [CreateRegion](model.md#createregion) — `CreateRegion: создаёт Region → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [CreateRegionRequest](#s-createregionrequest).
- **Ответ 201:** создан Region — [RegionView](#s-regionview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-period"></a>

## 11. `Period`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/periods/{id}`](#op-getperiod) | Period по id | Clerk |
| GET | [`/periods/views/periods-of-region`](#op-periodsofregion) | PeriodsOfRegion | Clerk |
| POST | [`/periods`](#op-openperiod) | OpenPeriod | Clerk |
| POST | [`/periods/{id}/rename`](#op-renameperiod) | RenamePeriod | Clerk |

<a id="op-getperiod"></a>

### 11.1. GET `/periods/{id}` — Period по id

- **В модели:** [Period по id](model.md#period).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Period — [PeriodView](#s-periodview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-periodsofregion"></a>

### 11.2. GET `/periods/views/periods-of-region` — PeriodsOfRegion

- **В модели:** [PeriodsOfRegion](model.md#periodsofregion) — `PeriodsOfRegion: has(self.regionId) && self.regionId == input.regionId`.
- **Кто:** Clerk.
- **Параметры:** `regionId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Period по порядку — [PeriodList](#s-periodlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-openperiod"></a>

### 11.3. POST `/periods` — OpenPeriod

- **В модели:** [OpenPeriod](model.md#openperiod) — `OpenPeriod: создаёт Period → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [OpenPeriodRequest](#s-openperiodrequest).
- **Ответ 201:** создан Period — [PeriodView](#s-periodview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-renameperiod"></a>

### 11.4. POST `/periods/{id}/rename` — RenamePeriod

- **В модели:** [RenamePeriod](model.md#renameperiod) — `RenamePeriod: Active → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RenamePeriodRequest](#s-renameperiodrequest).
- **Ответ 200:** Period после команды — [PeriodView](#s-periodview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [CaseNotOpen](model.md#casenotopen) `CaseNotOpen`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-probe"></a>

## 12. `Probe`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/probes/{id}`](#op-getprobe) | Probe по id | Clerk |
| GET | [`/probes/views/p01-note-not`](#op-p01notenot) | P01NoteNot | Clerk |
| GET | [`/probes/views/p02-not-note-eq`](#op-p02notnoteeq) | P02NotNoteEq | Clerk |
| GET | [`/probes/views/p03-no-mor-le`](#op-p03nomorle) | P03NoMOrLe | Clerk |
| GET | [`/probes/views/p04-kind-in`](#op-p04kindin) | P04KindIn | Clerk |
| GET | [`/probes/views/p05-kind-not-in`](#op-p05kindnotin) | P05KindNotIn | Clerk |
| GET | [`/probes/views/p06-search`](#op-p06search) | P06Search | Clerk |
| GET | [`/probes/views/p07-extra-has`](#op-p07extrahas) | P07ExtraHas | Clerk |
| GET | [`/probes/views/p08-extra-not`](#op-p08extranot) | P08ExtraNot | Clerk |
| GET | [`/probes/views/p09-owner-not`](#op-p09ownernot) | P09OwnerNot | Clerk |
| GET | [`/probes/views/p10-not-open-case`](#op-p10notopencase) | P10NotOpenCase | Clerk |
| GET | [`/probes/views/p11-opt-param`](#op-p11optparam) | P11OptParam | Clerk |
| GET | [`/probes/views/p12-day-flag`](#op-p12dayflag) | P12DayFlag | Clerk |
| GET | [`/probes/views/p13-past`](#op-p13past) | P13Past | Clerk |
| GET | [`/probes/views/p14-not-prefix`](#op-p14notprefix) | P14NotPrefix | Clerk |
| GET | [`/probes/views/p17-not-mine`](#op-p17notmine) | P17NotMine | Clerk |
| GET | [`/probes/views/p18-mine`](#op-p18mine) | P18Mine | Clerk |
| GET | [`/probes/views/p19-suffix`](#op-p19suffix) | P19Suffix | Clerk |
| GET | [`/probes/views/p20-lower-start`](#op-p20lowerstart) | P20LowerStart | Clerk |
| GET | [`/probes/views/p21-ascii`](#op-p21ascii) | P21Ascii | Clerk |
| GET | [`/probes/views/p22-work-days`](#op-p22workdays) | P22WorkDays | Clerk |
| GET | [`/probes/views/p23-all-children-flagged`](#op-p23allchildrenflagged) | P23AllChildrenFlagged | Clerk |
| GET | [`/probes/views/s01-stats`](#op-s01stats) | S01Stats | Clerk |
| GET | [`/probes/views/s02-weeks`](#op-s02weeks) | S02Weeks | Clerk |
| GET | [`/probes/views/s03-days`](#op-s03days) | S03Days | Clerk |
| GET | [`/probes/views/s04-notes`](#op-s04notes) | S04Notes | Clerk |
| GET | [`/probes/views/s05-owners`](#op-s05owners) | S05Owners | Clerk |
| GET | [`/probes/views/p15-opt-flag`](#op-p15optflag) | P15OptFlag | Clerk |
| GET | [`/probes/views/p16-flagged-child`](#op-p16flaggedchild) | P16FlaggedChild | Clerk |

<a id="op-getprobe"></a>

### 12.1. GET `/probes/{id}` — Probe по id

- **В модели:** [Probe по id](model.md#probe).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe — [ProbeView](#s-probeview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p01notenot"></a>

### 12.2. GET `/probes/views/p01-note-not` — P01NoteNot

- **В модели:** [P01NoteNot](model.md#p01notenot) — `P01NoteNot: has(self.note) && self.note != input.s`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p02notnoteeq"></a>

### 12.3. GET `/probes/views/p02-not-note-eq` — P02NotNoteEq

- **В модели:** [P02NotNoteEq](model.md#p02notnoteeq) — `P02NotNoteEq: !(has(self.note) && self.note == input.s)`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p03nomorle"></a>

### 12.4. GET `/probes/views/p03-no-mor-le` — P03NoMOrLe

- **В модели:** [P03NoMOrLe](model.md#p03nomorle) — `P03NoMOrLe: !has(self.m) || self.m <= input.k`.
- **Кто:** Clerk.
- **Параметры:** `k` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p04kindin"></a>

### 12.5. GET `/probes/views/p04-kind-in` — P04KindIn

- **В модели:** [P04KindIn](model.md#p04kindin) — `P04KindIn: self.kind in input.kinds`.
- **Кто:** Clerk.
- **Параметры:** `kinds` (в запросе, список: строка (`Complaint`, `Request`), необязательный).
- **Список `kinds`:** через запятую или повтором параметра. Для передачи без разделения и обрезки пробелов повторяйте `kinds[]` вместо `kinds`.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p05kindnotin"></a>

### 12.6. GET `/probes/views/p05-kind-not-in` — P05KindNotIn

- **В модели:** [P05KindNotIn](model.md#p05kindnotin) — `P05KindNotIn: !(self.kind in ['Request'])`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p06search"></a>

### 12.7. GET `/probes/views/p06-search` — P06Search

- **В модели:** [P06Search](model.md#p06search) — `P06Search: self.code.lower().contains(input.s.lower())`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p07extrahas"></a>

### 12.8. GET `/probes/views/p07-extra-has` — P07ExtraHas

- **В модели:** [P07ExtraHas](model.md#p07extrahas) — `P07ExtraHas: input.s in self.extra`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p08extranot"></a>

### 12.9. GET `/probes/views/p08-extra-not` — P08ExtraNot

- **В модели:** [P08ExtraNot](model.md#p08extranot) — `P08ExtraNot: !(self.extra.x == '1')`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p09ownernot"></a>

### 12.10. GET `/probes/views/p09-owner-not` — P09OwnerNot

- **В модели:** [P09OwnerNot](model.md#p09ownernot) — `P09OwnerNot: !has(self.ownerId) || self.ownerId != input.s`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p10notopencase"></a>

### 12.11. GET `/probes/views/p10-not-open-case` — P10NotOpenCase

- **В модели:** [P10NotOpenCase](model.md#p10notopencase) — `P10NotOpenCase: !(has(self.caseId) && kase.status == 'Open')`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p11optparam"></a>

### 12.12. GET `/probes/views/p11-opt-param` — P11OptParam

- **В модели:** [P11OptParam](model.md#p11optparam) — `P11OptParam: (!has(input.s) || self.code == input.s) && self.n >= input.k`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка, необязательный); `k` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p12dayflag"></a>

### 12.13. GET `/probes/views/p12-day-flag` — P12DayFlag

- **В модели:** [P12DayFlag](model.md#p12dayflag) — `P12DayFlag: self.day >= input.d && !(self.flag == input.b)`.
- **Кто:** Clerk.
- **Параметры:** `d` (в запросе, дата); `b` (в запросе, да/нет, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p13past"></a>

### 12.14. GET `/probes/views/p13-past` — P13Past

- **В модели:** [P13Past](model.md#p13past) — `P13Past: has(self.at) && self.at < now`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p14notprefix"></a>

### 12.15. GET `/probes/views/p14-not-prefix` — P14NotPrefix

- **В модели:** [P14NotPrefix](model.md#p14notprefix) — `P14NotPrefix: !(self.code.startsWith(input.s)) || self.n > 3`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p17notmine"></a>

### 12.16. GET `/probes/views/p17-not-mine` — P17NotMine

- **В модели:** [P17NotMine](model.md#p17notmine) — `P17NotMine: !has(self.ownerId) || actor.id != self.ownerId`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p18mine"></a>

### 12.17. GET `/probes/views/p18-mine` — P18Mine

- **В модели:** [P18Mine](model.md#p18mine) — `P18Mine: has(self.ownerId) && actor.id == self.ownerId`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p19suffix"></a>

### 12.18. GET `/probes/views/p19-suffix` — P19Suffix

- **В модели:** [P19Suffix](model.md#p19suffix) — `P19Suffix: self.code.endsWith(input.s)`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p20lowerstart"></a>

### 12.19. GET `/probes/views/p20-lower-start` — P20LowerStart

- **В модели:** [P20LowerStart](model.md#p20lowerstart) — `P20LowerStart: self.code.matches('^[a-zа-я]')`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p21ascii"></a>

### 12.20. GET `/probes/views/p21-ascii` — P21Ascii

- **В модели:** [P21Ascii](model.md#p21ascii) — `P21Ascii: self.code.lowerAscii() == input.s`.
- **Кто:** Clerk.
- **Параметры:** `s` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p22workdays"></a>

### 12.21. GET `/probes/views/p22-work-days` — P22WorkDays

- **В модели:** [P22WorkDays](model.md#p22workdays) — `P22WorkDays: workDaysBetween(self.day, date(now)) >= input.k`.
- **Кто:** Clerk.
- **Параметры:** `k` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p23allchildrenflagged"></a>

### 12.22. GET `/probes/views/p23-all-children-flagged` — P23AllChildrenFlagged

- **В модели:** [P23AllChildrenFlagged](model.md#p23allchildrenflagged) — `P23AllChildrenFlagged: size(children) > 0 && children.all(c, c.flag)`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-s01stats"></a>

### 12.23. GET `/probes/views/s01-stats` — S01Stats

- **В модели:** [S01Stats](model.md#s01stats) — `S01Stats: self.n >= input.minN && self.code.lowerAscii() != 'zzz'`.
- **Кто:** Clerk.
- **Параметры:** `minN` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** ProbeStats по порядку — [ProbeStatsList](#s-probestatslist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-s02weeks"></a>

### 12.24. GET `/probes/views/s02-weeks` — S02Weeks

- **В модели:** [S02Weeks](model.md#s02weeks) — `S02Weeks: все`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** ProbeWeeks по порядку — [ProbeWeeksList](#s-probeweekslist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-s03days"></a>

### 12.25. GET `/probes/views/s03-days` — S03Days

- **В модели:** [S03Days](model.md#s03days) — `S03Days: все`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** ProbeDays по порядку — [ProbeDaysList](#s-probedayslist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-s04notes"></a>

### 12.26. GET `/probes/views/s04-notes` — S04Notes

- **В модели:** [S04Notes](model.md#s04notes) — `S04Notes: все`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** ProbeNotes по порядку — [ProbeNotesList](#s-probenoteslist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-s05owners"></a>

### 12.27. GET `/probes/views/s05-owners` — S05Owners

- **В модели:** [S05Owners](model.md#s05owners) — `S05Owners: все`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** ProbeOwners по порядку — [ProbeOwnersList](#s-probeownerslist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p15optflag"></a>

### 12.28. GET `/probes/views/p15-opt-flag` — P15OptFlag

- **В модели:** [P15OptFlag](model.md#p15optflag) — `P15OptFlag: !has(input.b) || self.flag == input.b`.
- **Кто:** Clerk.
- **Параметры:** `b` (в запросе, да/нет, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-p16flaggedchild"></a>

### 12.29. GET `/probes/views/p16-flagged-child` — P16FlaggedChild

- **В модели:** [P16FlaggedChild](model.md#p16flaggedchild) — `P16FlaggedChild: children.exists(c, c.flag)`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Probe по порядку — [ProbeList](#s-probelist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

[↑ к содержанию](#содержание)

<a id="api-label"></a>

## 13. `Label`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/labels/views/label-by-name`](#op-labelbyname) | LabelByName | Clerk |
| POST | [`/labels`](#op-createlabel) | CreateLabel | Clerk |
| POST | [`/labels/{id}/recolor`](#op-recolor) | Recolor | Clerk |

<a id="op-labelbyname"></a>

### 13.1. GET `/labels/views/label-by-name` — LabelByName

- **В модели:** [LabelByName](model.md#labelbyname) — `LabelByName: self.name == input.name`.
- **Кто:** Clerk.
- **Параметры:** `name` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Label по порядку — [LabelList](#s-labellist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createlabel"></a>

### 13.2. POST `/labels` — CreateLabel

- **В модели:** [CreateLabel](model.md#createlabel) — `CreateLabel: создаёт Label → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [CreateLabelRequest](#s-createlabelrequest).
- **Ответ 201:** создан Label — [LabelView](#s-labelview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [LabelColorInvalid](model.md#labelcolorinvalid) `LabelColorInvalid`, [LabelNameTooLong](model.md#labelnametoolong) `LabelNameTooLong`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-recolor"></a>

### 13.3. POST `/labels/{id}/recolor` — Recolor

- **В модели:** [Recolor](model.md#recolor) — `Recolor: Active (делает impl/)`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes) · [default](#codes).
- **Отказы по правилам (422):** [LabelColorInvalid](model.md#labelcolorinvalid) `LabelColorInvalid`.

[↑ к содержанию](#содержание)

<a id="api-pool"></a>

## 14. `Pool`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/pools/{id}`](#op-getpool) | Pool по id | Clerk |
| POST | [`/pools/{id}/load`](#op-load) | Load | Clerk |

<a id="op-getpool"></a>

### 14.1. GET `/pools/{id}` — Pool по id

- **В модели:** [Pool по id](model.md#pool).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Pool — [PoolView](#s-poolview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-load"></a>

### 14.2. POST `/pools/{id}/load` — Load

- **В модели:** [Load](model.md#load) — `Load: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [LoadRequest](#s-loadrequest).
- **Ответ 200:** Pool после команды — [PoolView](#s-poolview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-dealextra"></a>

## 15. `DealExtra`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/deal-extras/{id}`](#op-getdealextra) | DealExtra по id | Clerk |

<a id="op-getdealextra"></a>

### 15.1. GET `/deal-extras/{id}` — DealExtra по id

- **В модели:** [DealExtra по id](model.md#dealextra).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** DealExtra — [DealExtraView](#s-dealextraview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

[↑ к содержанию](#содержание)

<a id="api-deal"></a>

## 16. `Deal`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/deals/{id}`](#op-getdeal) | Deal по id | Clerk |
| GET | [`/deals/views/deal-stats-by-level`](#op-dealstatsbylevel) | DealStatsByLevel | Clerk |
| GET | [`/deals/views/deal-year`](#op-dealyear) | DealYear | Clerk |
| POST | [`/deals`](#op-createdeal) | CreateDeal | Clerk |
| POST | [`/deals/{id}/touch`](#op-touch) | Touch | Clerk |

<a id="op-getdeal"></a>

### 16.1. GET `/deals/{id}` — Deal по id

- **В модели:** [Deal по id](model.md#deal).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Deal — [DealView](#s-dealview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-dealstatsbylevel"></a>

### 16.2. GET `/deals/views/deal-stats-by-level` — DealStatsByLevel

- **В модели:** [DealStatsByLevel](model.md#dealstatsbylevel) — `DealStatsByLevel: self.qty >= input.minQty && (actor.role == 'System' || a.free >= 0)`.
- **Кто:** Clerk.
- **Параметры:** `minQty` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** DealStats по порядку — [DealStatsList](#s-dealstatslist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-dealyear"></a>

### 16.3. GET `/deals/views/deal-year` — DealYear

- **В модели:** [DealYear](model.md#dealyear) — `DealYear: has(self.day) && self.day >= input.from && self.day <= input.to && (actor.role == 'System' || a.free >= 0)`.
- **Кто:** Clerk.
- **Параметры:** `from` (в запросе, дата); `to` (в запросе, дата).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** DealYearRow по порядку — [DealYearRowList](#s-dealyearrowlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createdeal"></a>

### 16.4. POST `/deals` — CreateDeal

- **В модели:** [CreateDeal](model.md#createdeal) — `CreateDeal: создаёт Deal → Open`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [CreateDealRequest](#s-createdealrequest).
- **Ответ 201:** создан Deal — [DealView](#s-dealview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotEnough](model.md#notenough) `NotEnough`, [NothingFree](model.md#nothingfree) `NothingFree`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-touch"></a>

### 16.5. POST `/deals/{id}/touch` — Touch

- **В модели:** [Touch](model.md#touch) — `Touch: Open → Open`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [TouchRequest](#s-touchrequest) (можно пустое).
- **Ответ 200:** Deal после команды — [DealView](#s-dealview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-ticket"></a>

## 17. Обращение · `Ticket`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/tickets/{id}`](#op-getticket) | Обращение по id | Clerk |
| GET | [`/tickets/views/stale-tickets`](#op-staletickets) | StaleTickets | Clerk |
| GET | [`/tickets/views/allocated-on`](#op-allocatedon) | AllocatedOn | Clerk |
| GET | [`/tickets/views/due-within`](#op-duewithin) | DueWithin | Clerk |
| POST | [`/tickets`](#op-openticket) | OpenTicket | Clerk |
| POST | [`/tickets/{id}/allocate`](#op-allocate) | Allocate | Clerk |
| POST | [`/tickets/{id}/remind-later`](#op-remindlater) | RemindLater | Clerk |
| POST | [`/tickets/{id}/shift-deadline`](#op-shiftdeadline) | ShiftDeadline | Clerk |
| POST | [`/tickets/{id}/close`](#op-closeticket) | CloseTicket | Clerk |

<a id="op-getticket"></a>

### 17.1. GET `/tickets/{id}` — Обращение по id

- **В модели:** [Обращение по id](model.md#ticket).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Ticket — [TicketView](#s-ticketview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-staletickets"></a>

### 17.2. GET `/tickets/views/stale-tickets` — StaleTickets

- **В модели:** [StaleTickets](model.md#staletickets) — `StaleTickets: self.status == 'Allocated' && has(self.allocatedAt) && workHoursBetween(self.allocatedAt, now) >= 24`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Ticket по порядку — [TicketList](#s-ticketlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-allocatedon"></a>

### 17.3. GET `/tickets/views/allocated-on` — AllocatedOn

- **В модели:** [AllocatedOn](model.md#allocatedon) — `AllocatedOn: has(self.allocatedAt) && self.allocatedAt >= startOfDay(input.day) && self.allocatedAt <= endOfDay(input.day)`.
- **Кто:** Clerk.
- **Параметры:** `day` (в запросе, дата).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Ticket по порядку — [TicketList](#s-ticketlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-duewithin"></a>

### 17.4. GET `/tickets/views/due-within` — DueWithin

- **В модели:** [DueWithin](model.md#duewithin) — `DueWithin: has(self.deadlineAt) && self.deadlineAt <= addWorkHours(now, input.hours)`.
- **Кто:** Clerk.
- **Параметры:** `hours` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Ticket по порядку — [TicketList](#s-ticketlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-openticket"></a>

### 17.5. POST `/tickets` — OpenTicket

- **В модели:** [OpenTicket](model.md#openticket) — `OpenTicket: создаёт Ticket → New`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [OpenTicketRequest](#s-openticketrequest).
- **Ответ 201:** создан Ticket — [TicketView](#s-ticketview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-allocate"></a>

### 17.6. POST `/tickets/{id}/allocate` — Allocate

- **В модели:** [Allocate](model.md#allocate) — `Allocate: New → Allocated`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [AllocateRequest](#s-allocaterequest) (можно пустое).
- **Ответ 200:** Ticket после команды — [TicketView](#s-ticketview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AlreadyAllocated](model.md#alreadyallocated) `AlreadyAllocated`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-remindlater"></a>

### 17.7. POST `/tickets/{id}/remind-later` — RemindLater

- **В модели:** [RemindLater](model.md#remindlater) — `RemindLater: Allocated → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RemindLaterRequest](#s-remindlaterrequest).
- **Ответ 200:** Ticket после команды — [TicketView](#s-ticketview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DelayInvalid](model.md#delayinvalid) `DelayInvalid`, [NotAllocated](model.md#notallocated) `NotAllocated`, [QuietHours](model.md#quiethours) `QuietHours`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-shiftdeadline"></a>

### 17.8. POST `/tickets/{id}/shift-deadline` — ShiftDeadline

- **В модели:** [ShiftDeadline](model.md#shiftdeadline) — `ShiftDeadline: New, Allocated → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [ShiftDeadlineRequest](#s-shiftdeadlinerequest).
- **Ответ 200:** Ticket после команды — [TicketView](#s-ticketview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-closeticket"></a>

### 17.9. POST `/tickets/{id}/close` — CloseTicket

- **В модели:** [CloseTicket](model.md#closeticket) — `CloseTicket: Allocated → Closed`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [CloseTicketRequest](#s-closeticketrequest) (можно пустое).
- **Ответ 200:** Ticket после команды — [TicketView](#s-ticketview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NotAllocated](model.md#notallocated) `NotAllocated`, [RecordClosed](model.md#recordclosed) `RecordClosed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-lot"></a>

## 18. `Lot`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/lots/{id}`](#op-getlot) | Lot по id | Clerk |
| GET | [`/lots/views/heavy-lots`](#op-heavylots) | HeavyLots | Clerk |
| GET | [`/lots/views/lot-totals`](#op-lottotals) | LotTotals | Clerk |
| POST | [`/lots`](#op-createlot) | CreateLot | Clerk |
| POST | [`/lots/{id}/set-moisture`](#op-setmoisture) | SetMoisture | Clerk |
| POST | [`/lots/{id}/ship`](#op-ship) | Ship | Clerk |

<a id="op-getlot"></a>

### 18.1. GET `/lots/{id}` — Lot по id

- **В модели:** [Lot по id](model.md#lot).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Lot — [LotView](#s-lotview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-heavylots"></a>

### 18.2. GET `/lots/views/heavy-lots` — HeavyLots

- **В модели:** [HeavyLots](model.md#heavylots) — `HeavyLots: self.tons >= input.minTons`.
- **Кто:** Clerk.
- **Параметры:** `minTons` (в запросе, целое: значение × 100).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** LotWeight по порядку — [LotWeightList](#s-lotweightlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-lottotals"></a>

### 18.3. GET `/lots/views/lot-totals` — LotTotals

- **В модели:** [LotTotals](model.md#lottotals) — `LotTotals: все`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** LotTotalsRow по порядку — [LotTotalsRowList](#s-lottotalsrowlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-createlot"></a>

### 18.4. POST `/lots` — CreateLot

- **В модели:** [CreateLot](model.md#createlot) — `CreateLot: создаёт Lot → Open`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [CreateLotRequest](#s-createlotrequest).
- **Ответ 201:** создан Lot — [LotView](#s-lotview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [LotIsShipped](model.md#lotisshipped) `LotIsShipped`, [TooLight](model.md#toolight) `TooLight`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-setmoisture"></a>

### 18.5. POST `/lots/{id}/set-moisture` — SetMoisture

- **В модели:** [SetMoisture](model.md#setmoisture) — `SetMoisture: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SetMoistureRequest](#s-setmoisturerequest).
- **Ответ 200:** Lot после команды — [LotView](#s-lotview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [LotIsShipped](model.md#lotisshipped) `LotIsShipped`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-ship"></a>

### 18.6. POST `/lots/{id}/ship` — Ship

- **В модели:** [Ship](model.md#ship) — `Ship: Open → Shipped`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [ShipRequest](#s-shiprequest).
- **Ответ 200:** Lot после команды — [LotView](#s-lotview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [LotIsShipped](model.md#lotisshipped) `LotIsShipped`, [TooLight](model.md#toolight) `TooLight`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-meter"></a>

## 19. `Meter`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/meters/{id}`](#op-getmeter) | Meter по id | Clerk |
| GET | [`/meters/views/meters-from`](#op-metersfrom) | MetersFrom | Clerk |
| POST | [`/meters`](#op-installmeter) | InstallMeter | Clerk |
| POST | [`/meters/{id}/read`](#op-read) | Read | Clerk |
| POST | [`/meters/{id}/seal`](#op-seal) | Seal | Clerk |

<a id="op-getmeter"></a>

### 19.1. GET `/meters/{id}` — Meter по id

- **В модели:** [Meter по id](model.md#meter).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Meter — [MeterView](#s-meterview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-metersfrom"></a>

### 19.2. GET `/meters/views/meters-from` — MetersFrom

- **В модели:** [MetersFrom](model.md#metersfrom) — `MetersFrom: self.reading >= input.from`.
- **Кто:** Clerk.
- **Параметры:** `from` (в запросе, целое int64 десятичной строкой).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** MeterReading по порядку — [MeterReadingList](#s-meterreadinglist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-installmeter"></a>

### 19.3. POST `/meters` — InstallMeter

- **В модели:** [InstallMeter](model.md#installmeter) — `InstallMeter: создаёт Meter → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [InstallMeterRequest](#s-installmeterrequest).
- **Ответ 201:** создан Meter — [MeterView](#s-meterview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [MeterIsSealed](model.md#meterissealed) `MeterIsSealed`, [TooMuch](model.md#toomuch) `TooMuch`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-read"></a>

### 19.4. POST `/meters/{id}/read` — Read

- **В модели:** [Read](model.md#read) — `Read: Active → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [ReadRequest](#s-readrequest).
- **Ответ 200:** Meter после команды — [MeterView](#s-meterview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [MeterIsSealed](model.md#meterissealed) `MeterIsSealed`, [TooMuch](model.md#toomuch) `TooMuch`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-seal"></a>

### 19.5. POST `/meters/{id}/seal` — Seal

- **В модели:** [Seal](model.md#seal) — `Seal: Active → Sealed`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SealRequest](#s-sealrequest) (можно пустое).
- **Ответ 200:** Meter после команды — [MeterView](#s-meterview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [MeterIsSealed](model.md#meterissealed) `MeterIsSealed`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-payment"></a>

## 20. `Payment`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/payments/{id}`](#op-getpayment) | Payment по id | Clerk |
| GET | [`/payments/views/payments-from`](#op-paymentsfrom) | PaymentsFrom | Clerk |
| GET | [`/payments/views/quote-fee`](#op-quotefee) | QuoteFee | Clerk |
| GET | [`/payments/views/installment-of`](#op-installmentof) | InstallmentOf | Clerk |
| POST | [`/payments`](#op-openpayment) | OpenPayment | Clerk |
| POST | [`/payments/{id}/try`](#op-try) | Try | Clerk |
| POST | [`/payments/{id}/reject`](#op-reject) | Reject | Clerk |
| POST | [`/payments/{id}/settle`](#op-settle) | Settle | Clerk |

<a id="op-getpayment"></a>

### 20.1. GET `/payments/{id}` — Payment по id

- **В модели:** [Payment по id](model.md#payment).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Payment — [PaymentView](#s-paymentview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-paymentsfrom"></a>

### 20.2. GET `/payments/views/payments-from` — PaymentsFrom

- **В модели:** [PaymentsFrom](model.md#paymentsfrom) — `PaymentsFrom: has(self.attempt) && self.attempt.amount >= input.from`.
- **Кто:** Clerk.
- **Параметры:** `from` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Payment по порядку — [PaymentList](#s-paymentlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-quotefee"></a>

### 20.3. GET `/payments/views/quote-fee` — QuoteFee

- **В модели:** [QuoteFee](model.md#quotefee) — `QuoteFee: self.id == input.paymentId && self.status == 'Open'`.
- **Кто:** Clerk.
- **Параметры:** `paymentId` (в запросе, строка); `amount` (в запросе, целое); `rate` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** FeeQuote — [FeeQuoteView](#s-feequoteview).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AmountNotPositive](model.md#amountnotpositive) `AmountNotPositive`.

<a id="op-installmentof"></a>

### 20.4. GET `/payments/views/installment-of` — InstallmentOf

- **В модели:** [InstallmentOf](model.md#installmentof) — `InstallmentOf: self.id == input.paymentId && self.status == 'Open'`.
- **Кто:** Clerk.
- **Параметры:** `paymentId` (в запросе, строка); `amount` (в запросе, целое); `rate` (в запросе, целое); `months` (в запросе, целое).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Installment — [InstallmentView](#s-installmentview).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AmountNotPositive](model.md#amountnotpositive) `AmountNotPositive`.

<a id="op-openpayment"></a>

### 20.5. POST `/payments` — OpenPayment

- **В модели:** [OpenPayment](model.md#openpayment) — `OpenPayment: создаёт Payment → Open`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [OpenPaymentRequest](#s-openpaymentrequest) (можно пустое).
- **Ответ 201:** создан Payment — [PaymentView](#s-paymentview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [PaymentDone](model.md#paymentdone) `PaymentDone`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-try"></a>

### 20.6. POST `/payments/{id}/try` — Try

- **В модели:** [Try](model.md#try) — `Try: Open → `.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [TryRequest](#s-tryrequest).
- **Ответ 200:** Payment после команды — [PaymentView](#s-paymentview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [AmountNotPositive](model.md#amountnotpositive) `AmountNotPositive`, [AttemptExists](model.md#attemptexists) `AttemptExists`, [PaymentDone](model.md#paymentdone) `PaymentDone`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-reject"></a>

### 20.7. POST `/payments/{id}/reject` — Reject

- **В модели:** [Reject](model.md#reject) — `Reject: Open → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [RejectRequest](#s-rejectrequest).
- **Ответ 200:** Payment после команды — [PaymentView](#s-paymentview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NoAttempt](model.md#noattempt) `NoAttempt`, [PaymentDone](model.md#paymentdone) `PaymentDone`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-settle"></a>

### 20.8. POST `/payments/{id}/settle` — Settle

- **В модели:** [Settle](model.md#settle) — `Settle: Open → Done`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SettleRequest](#s-settlerequest) (можно пустое).
- **Ответ 200:** Payment после команды — [PaymentView](#s-paymentview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [NoAttempt](model.md#noattempt) `NoAttempt`, [PaymentDone](model.md#paymentdone) `PaymentDone`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-paper"></a>

## 21. Документ · `Paper`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/papers/{id}`](#op-getpaper) | Документ по id | Clerk |
| POST | [`/papers/{id}/sign`](#op-signpaper) | SignPaper | Clerk |
| POST | [`/papers`](#op-addpaper) | AddPaper | Clerk |
| POST | [`/papers/{id}/replace-original`](#op-replaceoriginal) | ReplaceOriginal | Clerk |
| POST | [`/papers/{id}/set-preview`](#op-setpreview) | SetPreview | Clerk |
| GET | [`/papers/{id}/files/{file}`](#op-openpaperfile) | Файл: Документ | Clerk |

<a id="op-getpaper"></a>

### 21.1. GET `/papers/{id}` — Документ по id

- **В модели:** [Документ по id](model.md#paper).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Paper — [PaperView](#s-paperview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-signpaper"></a>

### 21.2. POST `/papers/{id}/sign` — SignPaper

- **В модели:** [SignPaper](model.md#signpaper) — `SignPaper: Draft → Signed`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SignPaperRequest](#s-signpaperrequest) (можно пустое).
- **Ответ 200:** Paper после команды — [PaperView](#s-paperview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [PaperSigned](model.md#papersigned) `PaperSigned`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-addpaper"></a>

### 21.3. POST `/papers` — AddPaper

- **В модели:** [AddPaper](model.md#addpaper) — `AddPaper: создаёт Paper`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `Idempotency-Key` (необязательный) — ключ операции: повтор с тем же файлом и параметрами второй раз команду не выполнит, с другими — 409.
- **Тело:** multipart/form-data — `input`: [AddPaperRequest](#s-addpaperrequest), остальные параметры команды (JSON) — поле формы раньше файла; `file`: файл с именем, до 64 КБ: application/pdf, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.
- **Ответ 201:** создан Paper — [PaperView](#s-paperview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [408](#codes) · [409](#codes) · [413](#codes) · [415](#codes) · [422](#codes) · [503](#codes).
- **Отказы по правилам (422):** [Черновик — не больше килобайта](model.md#drafttoolarge) `DraftTooLarge`, [Файл пустой](model.md#fileempty) `FileEmpty`, [Файл больше допустимого](model.md#filetoolarge) `FileTooLarge`, [Файлы такого вида не принимаются](model.md#filetypenotallowed) `FileTypeNotAllowed`, [PaperSigned](model.md#papersigned) `PaperSigned`, [PaperTitleEmpty](model.md#papertitleempty) `PaperTitleEmpty`.

<a id="op-replaceoriginal"></a>

### 21.4. POST `/papers/{id}/replace-original` — ReplaceOriginal

- **В модели:** [ReplaceOriginal](model.md#replaceoriginal) — `ReplaceOriginal: Draft`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ операции: повтор с тем же файлом и параметрами второй раз команду не выполнит, с другими — 409.
- **Тело:** multipart/form-data — `file`: файл с именем, до 64 КБ: application/pdf.
- **Ответ 200:** Paper после команды — [PaperView](#s-paperview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [408](#codes) · [409](#codes) · [412](#codes) · [413](#codes) · [415](#codes) · [422](#codes) · [503](#codes).
- **Отказы по правилам (422):** [Файл пустой](model.md#fileempty) `FileEmpty`, [Файл больше допустимого](model.md#filetoolarge) `FileTooLarge`, [Файлы такого вида не принимаются](model.md#filetypenotallowed) `FileTypeNotAllowed`, [PaperSigned](model.md#papersigned) `PaperSigned`.

<a id="op-setpreview"></a>

### 21.5. POST `/papers/{id}/set-preview` — SetPreview

- **В модели:** [SetPreview](model.md#setpreview) — `SetPreview: Draft`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ операции: повтор с тем же файлом и параметрами второй раз команду не выполнит, с другими — 409.
- **Тело:** multipart/form-data — `file`: файл с именем, до 16 КБ: image/png.
- **Ответ 200:** Paper после команды — [PaperView](#s-paperview); заголовки `ETag`.
- **Ответ 202:** файл принят и проверяется; команда выполнится, когда его признают годным — [UploadView](#s-uploadview); заголовки `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [408](#codes) · [409](#codes) · [412](#codes) · [413](#codes) · [415](#codes) · [422](#codes) · [503](#codes).
- **Отказы по правилам (422):** [Файл пустой](model.md#fileempty) `FileEmpty`, [Файл больше допустимого](model.md#filetoolarge) `FileTooLarge`, [Файлы такого вида не принимаются](model.md#filetypenotallowed) `FileTypeNotAllowed`, [PaperSigned](model.md#papersigned) `PaperSigned`.

<a id="op-openpaperfile"></a>

### 21.6. GET `/papers/{id}/files/{file}` — Файл: Документ

- **В модели:** [Файл: Документ](model.md#paper) — `Файл записи Paper`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка); `file` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** содержимое файла; заголовки `Content-Disposition`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes) · [503](#codes).

[↑ к содержанию](#содержание)

<a id="api-box"></a>

## 22. `Box`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/boxes/{id}`](#op-getbox) | Box по id | Clerk |
| GET | [`/boxes/views/boxes-of`](#op-boxesof) | BoxesOf | Clerk |
| POST | [`/boxes`](#op-putbox) | PutBox | Clerk |
| POST | [`/boxes/{id}/move`](#op-movebox) | MoveBox | Clerk |
| POST | [`/boxes/{id}/delete`](#op-deletebox) | DeleteBox | Clerk |

<a id="op-getbox"></a>

### 22.1. GET `/boxes/{id}` — Box по id

- **В модели:** [Box по id](model.md#box).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Box — [BoxView](#s-boxview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-boxesof"></a>

### 22.2. GET `/boxes/views/boxes-of` — BoxesOf

- **В модели:** [BoxesOf](model.md#boxesof) — `BoxesOf: self.shelfId == input.shelfId`.
- **Кто:** Clerk.
- **Параметры:** `shelfId` (в запросе, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Box по порядку — [BoxList](#s-boxlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-putbox"></a>

### 22.3. POST `/boxes` — PutBox

- **В модели:** [PutBox](model.md#putbox) — `PutBox: создаёт Box → Placed`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [PutBoxRequest](#s-putboxrequest).
- **Ответ 201:** создан Box — [BoxView](#s-boxview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-movebox"></a>

### 22.4. POST `/boxes/{id}/move` — MoveBox

- **В модели:** [MoveBox](model.md#movebox) — `MoveBox: Placed → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [MoveBoxRequest](#s-moveboxrequest).
- **Ответ 200:** Box после команды — [BoxView](#s-boxview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-deletebox"></a>

### 22.5. POST `/boxes/{id}/delete` — DeleteBox

- **В модели:** [DeleteBox](model.md#deletebox) — `DeleteBox: Placed → запись удаляется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [DeleteBoxRequest](#s-deleteboxrequest) (можно пустое).
- **Ответ 204:** Box удалён: записи больше нет.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [BoxInUse](model.md#boxinuse) `BoxInUse`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-shelf"></a>

## 23. `Shelf`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/shelfs/{id}`](#op-getshelf) | Shelf по id | Clerk |
| GET | [`/shelfs/views/shelves`](#op-shelves) | Shelves | Clerk |
| GET | [`/shelfs/views/shelves/count`](#op-shelvescount) | Shelves · количество | Clerk |
| POST | [`/shelfs`](#op-putshelf) | PutShelf | Clerk |
| POST | [`/shelfs/{id}/delete`](#op-deleteshelf) | DeleteShelf | Clerk |
| POST | [`/shelfs/{id}/clear`](#op-clearshelf) | ClearShelf | Clerk |
| POST | [`/shelfs/{id}/close`](#op-closeshelf) | CloseShelf | Clerk |

<a id="op-getshelf"></a>

### 23.1. GET `/shelfs/{id}` — Shelf по id

- **В модели:** [Shelf по id](model.md#shelf).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Shelf — [ShelfView](#s-shelfview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-shelves"></a>

### 23.2. GET `/shelfs/views/shelves` — Shelves

- **В модели:** [Shelves](model.md#shelves) — `Shelves: все`.
- **Кто:** Clerk.
- **Параметры:** `after` (в запросе, строка, необязательный); `limit` (в запросе, целое, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** Shelf по порядку — [ShelfList](#s-shelflist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-shelvescount"></a>

### 23.3. GET `/shelfs/views/shelves/count` — Shelves · количество

- **В модели:** [Shelves · количество](model.md#shelves) — `ShelvesCount: сколько записей (@count)`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** сколько записей — объект.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-putshelf"></a>

### 23.4. POST `/shelfs` — PutShelf

- **В модели:** [PutShelf](model.md#putshelf) — `PutShelf: создаёт Shelf → Active`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Тело:** [PutShelfRequest](#s-putshelfrequest).
- **Ответ 201:** создан Shelf — [ShelfView](#s-shelfview); заголовки `ETag`, `Location`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [422](#codes).
- **Отказы по правилам (422):** [RoomPlaceTaken](model.md#roomplacetaken) `RoomPlaceTaken`, [ShelfClosed](model.md#shelfclosed) `ShelfClosed`, [ShelfNameTaken](model.md#shelfnametaken) `ShelfNameTaken`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-deleteshelf"></a>

### 23.5. POST `/shelfs/{id}/delete` — DeleteShelf

- **В модели:** [DeleteShelf](model.md#deleteshelf) — `DeleteShelf: Active, Closed → запись удаляется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [DeleteShelfRequest](#s-deleteshelfrequest).
- **Ответ 204:** Shelf удалён: записи больше нет.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [RoomPlaceTaken](model.md#roomplacetaken) `RoomPlaceTaken`, [ShelfInUse](model.md#shelfinuse) `ShelfInUse`, [ShelfKept](model.md#shelfkept) `ShelfKept`, [ShelfNameTaken](model.md#shelfnametaken) `ShelfNameTaken`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-clearshelf"></a>

### 23.6. POST `/shelfs/{id}/clear` — ClearShelf

- **В модели:** [ClearShelf](model.md#clearshelf) — `ClearShelf: Active → запись удаляется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [ClearShelfRequest](#s-clearshelfrequest).
- **Ответ 204:** Shelf удалён: записи больше нет.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [BoxInUse](model.md#boxinuse) `BoxInUse`, [RoomPlaceTaken](model.md#roomplacetaken) `RoomPlaceTaken`, [ShelfClosed](model.md#shelfclosed) `ShelfClosed`, [ShelfInUse](model.md#shelfinuse) `ShelfInUse`, [ShelfNameTaken](model.md#shelfnametaken) `ShelfNameTaken`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-closeshelf"></a>

### 23.7. POST `/shelfs/{id}/close` — CloseShelf

- **В модели:** [CloseShelf](model.md#closeshelf) — `CloseShelf: Active → Closed`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [CloseShelfRequest](#s-closeshelfrequest) (можно пустое).
- **Ответ 200:** Shelf после команды — [ShelfView](#s-shelfview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [RoomPlaceTaken](model.md#roomplacetaken) `RoomPlaceTaken`, [ShelfClosed](model.md#shelfclosed) `ShelfClosed`, [ShelfNameTaken](model.md#shelfnametaken) `ShelfNameTaken`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-dictcasekind"></a>

## 24. `DictCaseKind`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/dict-case-kinds/{id}`](#op-getdictcasekind) | DictCaseKind по id | Clerk |
| GET | [`/dict-case-kinds/views/dict-case-kind-list`](#op-dictcasekindlist) | DictCaseKindList | Clerk |
| POST | [`/dict-case-kinds/{id}/update`](#op-updatedictcasekind) | Исправить значение | Clerk |
| POST | [`/dict-case-kinds/{id}/set-dict-case-kind-active`](#op-setdictcasekindactive) | Действует / не действует | Clerk |

<a id="op-getdictcasekind"></a>

### 24.1. GET `/dict-case-kinds/{id}` — DictCaseKind по id

- **В модели:** [DictCaseKind по id](model.md#dictcasekind).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** DictCaseKind — [DictCaseKindView](#s-dictcasekindview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-dictcasekindlist"></a>

### 24.2. GET `/dict-case-kinds/views/dict-case-kind-list` — DictCaseKindList

- **В модели:** [DictCaseKindList](model.md#dictcasekindlist) — `DictCaseKindList: true`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** DictCaseKind по порядку — [DictCaseKindList](#s-dictcasekindlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-updatedictcasekind"></a>

### 24.3. POST `/dict-case-kinds/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatedictcasekind) — `UpdateDictCaseKind: Active, Inactive → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [UpdateDictCaseKindRequest](#s-updatedictcasekindrequest).
- **Ответ 200:** DictCaseKind после команды — [DictCaseKindView](#s-dictcasekindview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-setdictcasekindactive"></a>

### 24.4. POST `/dict-case-kinds/{id}/set-dict-case-kind-active` — Действует / не действует

- **В модели:** [Действует / не действует](model.md#setdictcasekindactive) — `SetDictCaseKindActive: Active, Inactive → Active | Inactive`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SetDictCaseKindActiveRequest](#s-setdictcasekindactiverequest) (можно пустое).
- **Ответ 200:** DictCaseKind после команды — [DictCaseKindView](#s-dictcasekindview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-dictchannel"></a>

## 25. Канал связи · `DictChannel`

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/dict-channels/{id}`](#op-getdictchannel) | Канал связи по id | Clerk |
| GET | [`/dict-channels/views/dict-channel-list`](#op-dictchannellist) | DictChannelList | Clerk |
| POST | [`/dict-channels/{id}/update`](#op-updatedictchannel) | Исправить значение | Clerk |
| POST | [`/dict-channels/{id}/set-dict-channel-active`](#op-setdictchannelactive) | Используется / не используется | Clerk |

<a id="op-getdictchannel"></a>

### 25.1. GET `/dict-channels/{id}` — Канал связи по id

- **В модели:** [Канал связи по id](model.md#dictchannel).
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** DictChannel — [DictChannelView](#s-dictchannelview); заголовки `ETag`.
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-dictchannellist"></a>

### 25.2. GET `/dict-channels/views/dict-channel-list` — DictChannelList

- **В модели:** [DictChannelList](model.md#dictchannellist) — `DictChannelList: true`.
- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** DictChannel по порядку — [DictChannelList](#s-dictchannellist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes).

<a id="op-updatedictchannel"></a>

### 25.3. POST `/dict-channels/{id}/update` — Исправить значение

- **В модели:** [Исправить значение](model.md#updatedictchannel) — `UpdateDictChannel: Active, Inactive → статус не меняется`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [UpdateDictChannelRequest](#s-updatedictchannelrequest).
- **Ответ 200:** DictChannel после команды — [DictChannelView](#s-dictchannelview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** [DictionaryPeriodInvalid](model.md#dictionaryperiodinvalid) `DictionaryPeriodInvalid`, ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

<a id="op-setdictchannelactive"></a>

### 25.4. POST `/dict-channels/{id}/set-dict-channel-active` — Используется / не используется

- **В модели:** [Используется / не используется](model.md#setdictchannelactive) — `SetDictChannelActive: Active, Inactive → Active | Inactive`.
- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели); `If-Match` (необязательный) — ETag из GET: выполнить, только если агрегат не менялся; `Idempotency-Key` (необязательный) — ключ запроса: повтор с теми же данными второй раз команду не выполнит и вернёт запись, какой она стала (Idempotency-Replayed: true), с другими — 422 IdempotencyKeyReused.
- **Тело:** [SetDictChannelActiveRequest](#s-setdictchannelactiverequest) (можно пустое).
- **Ответ 200:** DictChannel после команды — [DictChannelView](#s-dictchannelview); заголовки `ETag`.
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes) · [404](#codes) · [409](#codes) · [412](#codes) · [422](#codes).
- **Отказы по правилам (422):** ключ запроса уже использован с другими данными `IdempotencyKeyReused`.

[↑ к содержанию](#содержание)

<a id="api-other"></a>

## 26. Прочее

| Метод | Путь | Что | Кто |
| --- | --- | --- | --- |
| GET | [`/uploads`](#op-listuploads) | Свои файлы на проверке | Clerk |
| GET | [`/uploads/{id}`](#op-getupload) | Файл на проверке | Clerk |
| GET | [`/notifications`](#op-listnotifications) | Уведомления участника | Clerk |

<a id="op-listuploads"></a>

### 26.1. GET `/uploads` — Свои файлы на проверке

- **Кто:** Clerk.
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** файлы на проверке и отклонённые — список: [UploadView](#s-uploadview).
- **Ошибки:** [401](#codes) · [403](#codes) · [503](#codes).

<a id="op-getupload"></a>

### 26.2. GET `/uploads/{id}` — Файл на проверке

- **Кто:** Clerk.
- **Параметры:** `id` (в пути, строка).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** чем кончилась проверка — [UploadView](#s-uploadview).
- **Ошибки:** [401](#codes) · [403](#codes) · [404](#codes) · [503](#codes).

<a id="op-listnotifications"></a>

### 26.3. GET `/notifications` — Уведомления участника

- **В модели:** [Уведомления участника](model.md#уведомления) — `Уведомления участника запроса: по возрастанию курсора или от новых к старым`.
- **Кто:** Clerk.
- **Параметры:** `after` (в запросе, целое, необязательный); `before` (в запросе, целое, необязательный); `limit` (в запросе, целое, необязательный).
- **Заголовки:** `X-Actor`; `X-Actor-Id` (необязательный) — кто именно выполняет команду (actor.id в модели).
- **Ответ 200:** уведомления в выбранном порядке — [NotificationList](#s-notificationlist).
- **Ошибки:** [400](#codes) · [401](#codes) · [403](#codes).

[↑ к содержанию](#содержание)

<a id="api-schemas"></a>

## 27. Схемы

Тела запросов и ответов (JSON). Поля — как в модели; «только чтение» — вычисляемые.

<a id="s-attemptview"></a>

### 27.1. `AttemptView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `attemptId` | строка | да |  |
| `amount` | целое | да |  |
| `method` | строка (`Card`, `Cash`) | да |  |
| `day` | дата | да |  |
| `final` | да/нет | да |  |
| `retries` | целое, может быть null | да |  |
| `fee` | [FeeView](#s-feeview) | да |  |
| `reply` | — | да |  |

<a id="s-feeview"></a>

### 27.2. `FeeView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `rate` | целое | да |  |
| `amount` | целое | да |  |

<a id="s-bankreplyview"></a>

### 27.3. `BankReplyView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | целое | да |  |
| `at` | строка | да |  |
| `note` | строка, может быть null | да |  |

<a id="s-attemptlineview"></a>

### 27.4. `AttemptLineView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `attemptId` | строка | да |  |
| `fee` | [FeeView](#s-feeview) | да |  |
| `reply` | — | да |  |

<a id="s-fileview"></a>

### 27.5. `FileView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `fileId` | строка | да |  |
| `fileName` | строка | да |  |
| `contentType` | строка | да |  |
| `size` | целое | да |  |

<a id="s-papercopyview"></a>

### 27.6. `PaperCopyView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `fileId` | строка | да |  |
| `fileName` | строка | да |  |
| `contentType` | строка | да |  |
| `size` | целое | да |  |
| `madeAt` | строка | да |  |

<a id="s-boxitemview"></a>

### 27.7. `BoxItemView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `copyShelfId` | строка, может быть null | да |  |

<a id="s-plannedtaskview"></a>

### 27.8. `PlannedTaskView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `note` | строка | да |  |
| `dueOn` | дата | да |  |

<a id="s-reviewstatsrowview"></a>

### 27.9. `ReviewStatsRowView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `status` | строка (`Open`, `Done`) | да |  |
| `reviews` | целое | да |  |
| `total` | целое | да |  |
| `best` | целое, может быть null | да |  |
| `worst` | целое, может быть null | да |  |
| `medianScore` | целое, может быть null | да |  |

<a id="s-taskdueview"></a>

### 27.10. `TaskDueView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `note` | строка | да |  |
| `dueOn` | строка | да |  |

<a id="s-caseflowrowview"></a>

### 27.11. `CaseFlowRowView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `kind` | строка (`Complaint`, `Request`) | да |  |
| `month` | строка, может быть null | да |  |
| `cases` | целое | да |  |
| `open` | целое | да |  |

<a id="s-caseownerrowview"></a>

### 27.12. `CaseOwnerRowView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `owner` | строка | да |  |

<a id="s-probestatsview"></a>

### 27.13. `ProbeStatsView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `kind` | строка (`Complaint`, `Request`) | да |  |
| `q` | строка | да |  |
| `probes` | целое | да |  |
| `nn` | целое | да |  |
| `withM` | целое | да |  |
| `avgN` | целое, может быть null | да |  |
| `maxM` | целое, может быть null | да |  |
| `medianM` | целое, может быть null | да |  |
| `openCases` | целое | да |  |

<a id="s-probeweeksview"></a>

### 27.14. `ProbeWeeksView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `week` | строка, может быть null | да |  |
| `probes` | целое | да |  |

<a id="s-probedaysview"></a>

### 27.15. `ProbeDaysView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `w` | строка | да |  |
| `q` | строка | да |  |
| `probes` | целое | да |  |

<a id="s-probenotesview"></a>

### 27.16. `ProbeNotesView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `note` | строка | да |  |
| `total` | строка, может быть null | да |  |
| `probes` | целое | да |  |

<a id="s-probeownersview"></a>

### 27.17. `ProbeOwnersView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `ownerId` | строка, может быть null | да |  |
| `caseId` | строка, может быть null | да |  |
| `probes` | целое | да |  |

<a id="s-dealstatsview"></a>

### 27.18. `DealStatsView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `lvl` | целое | да |  |
| `band` | строка | да |  |
| `deals` | целое | да |  |
| `qty` | целое | да |  |
| `spareTotal` | целое | да |  |
| `low` | целое | да |  |
| `avgSpare` | целое, может быть null | да |  |

<a id="s-dealyearrowview"></a>

### 27.19. `DealYearRowView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `lvl` | целое | да |  |
| `band` | строка | да |  |
| `q` | строка, может быть null | да |  |
| `deals` | целое | да |  |
| `qty` | целое | да |  |
| `spareTotal` | целое | да |  |
| `low` | целое | да |  |
| `avgSpare` | целое, может быть null | да |  |
| `extras` | целое | да |  |

<a id="s-lotweightview"></a>

### 27.20. `LotWeightView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `tons` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `moisture` | целое: значение × 10, может быть null | да | число с фиксированной точкой, 1 знак после запятой: передаётся целым — значение × 10 (600 — это 60,0) |

<a id="s-lottotalsrowview"></a>

### 27.21. `LotTotalsRowView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `status` | строка (`Open`, `Shipped`) | да |  |
| `lots` | целое | да |  |
| `tons` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `avgTons` | целое: значение × 100, может быть null | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `avgWagons` | целое: значение × 10, может быть null | да | число с фиксированной точкой, 1 знак после запятой: передаётся целым — значение × 10 (600 — это 60,0) |
| `avgTonsW` | целое: значение × 100, может быть null | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |

<a id="s-meterreadingview"></a>

### 27.22. `MeterReadingView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `serial` | целое int64 десятичной строкой | да |  |
| `reading` | целое int64 десятичной строкой | да |  |

<a id="s-feequoteview"></a>

### 27.23. `FeeQuoteView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `paymentId` | строка | да |  |
| `fee` | целое | да |  |
| `total` | целое | да |  |
| `previous` | список: [FeeView](#s-feeview) | да |  |
| `current` | целое, может быть null | да |  |

<a id="s-installmentview"></a>

### 27.24. `InstallmentView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `monthly` | целое | да |  |
| `method` | строка (`Card`, `Cash`) | да |  |
| `firstDay` | дата | да |  |
| `validUntil` | строка | да |  |
| `parts` | список: [InstallmentPartView](#s-installmentpartview) | да |  |
| `note` | строка, может быть null | да |  |

<a id="s-installmentpartview"></a>

### 27.25. `InstallmentPartView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `number` | целое | да |  |
| `amount` | целое | да |  |

<a id="s-casetypeview"></a>

### 27.26. `CaseTypeView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `region` | строка, может быть null | да |  |
| `allowed` | список: строка (`UpdateCaseType`, `SetCaseTypeActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-unitview"></a>

### 27.27. `UnitView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `name` | строка | да |  |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-staffview"></a>

### 27.28. `StaffView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `name` | строка | да |  |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-boardview"></a>

### 27.29. `BoardView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`) | да |  |
| `name` | строка | да |  |
| `expertIds` | список: строка | да |  |
| `headIds` | список: строка | да |  |
| `allowed` | список: строка (`AddExpert`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-reviewview"></a>

### 27.30. `ReviewView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`, `Done`) | да |  |
| `caseId` | строка | да | ID: Case |
| `score` | целое | да |  |
| `startedOn` | дата | да |  |
| `note` | строка, может быть null | да |  |
| `reviewerId` | строка, может быть null | да | ID: Staff |
| `allowed` | список: строка (`FinishReview`, `Rescore`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-taskview"></a>

### 27.31. `TaskView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`New`, `Done`, `Cancelled`) | да |  |
| `caseId` | строка | да | ID: Case |
| `note` | строка | да |  |
| `caseTypeCode` | строка, может быть null | да | ID: CaseType |
| `dueOn` | строка | да |  |
| `versionNo` | целое, может быть null | да |  |
| `parentTaskId` | строка, может быть null | да | ID: Task |
| `reviewId` | строка, может быть null | да | ID: Review |
| `allowed` | список: строка (`Finish`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-caseview"></a>

### 27.32. `CaseView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`, `Closed`) | да |  |
| `title` | строка | да |  |
| `number` | строка | да |  |
| `unitId` | строка, может быть null | да | ID: Unit |
| `tags` | список: строка | да |  |
| `outChannels` | список: строка (`Mail`, `Sms`) | да |  |
| `unitIds` | список: строка | да |  |
| `previousId` | строка, может быть null | да | ID: Case |
| `boardId` | строка, может быть null | да | ID: Board |
| `closedAt` | строка, может быть null | да |  |
| `archivedAt` | строка, может быть null | да |  |
| `closedMinutes` | целое, может быть null | да |  |
| `extra` | объект | да |  |
| `deadlineAt` | строка, может быть null | да |  |
| `ownerId` | строка, может быть null | да | ID: Staff |
| `caseTypeCode` | строка, может быть null | да | ID: CaseType |
| `lastTaskId` | строка, может быть null | да | ID: Task |
| `kind` | строка (`Complaint`, `Request`) | да |  |
| `inChannel` | строка (`Mail`, `Portal`) | да |  |
| `outChannel` | строка (`Mail`, `Sms`), может быть null | да |  |
| `allowed` | список: строка (`AddTask`, `AddTaskTaken`, `Remark`, `Close`, `Plan`, `Fork`, `StartReview`, `RequestExtension`, `SetKind`, `SetChannels`, `Escalate`, `Split`, `Archive`, `SetDeadline`, `UpdateExtra`, `Retitle`, `TakeCase`, `PlanTasks`, `RepeatTasks`, `ReleaseCase`, `GiveCase`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-workcalendarview"></a>

### 27.33. `WorkCalendarView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `holidays` | список: дата | да |  |
| `workdays` | список: дата | да |  |
| `shortHours` | список: целое | да |  |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-linkview"></a>

### 27.34. `LinkView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `childCaseId` | строка | да | ID: Case |
| `parentCaseId` | строка | да | ID: Case |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-regionview"></a>

### 27.35. `RegionView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `name` | строка | да |  |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-periodview"></a>

### 27.36. `PeriodView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `note` | строка | да |  |
| `regionId` | строка, может быть null | да | ID: Region |
| `previousId` | строка, может быть null | да | ID: Period |
| `allowed` | список: строка (`RenamePeriod`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-probeview"></a>

### 27.37. `ProbeView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `code` | строка | да |  |
| `note` | строка, может быть null | да |  |
| `n` | целое | да |  |
| `m` | целое, может быть null | да |  |
| `day` | дата | да |  |
| `at` | строка, может быть null | да |  |
| `flag` | да/нет | да |  |
| `kind` | строка (`Complaint`, `Request`) | да |  |
| `extra` | объект | да |  |
| `ownerId` | строка, может быть null | да | ID: Staff |
| `caseId` | строка, может быть null | да | ID: Case |
| `parentId` | строка, может быть null | да | ID: Probe |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-labelview"></a>

### 27.38. `LabelView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `name` | строка | да |  |
| `color` | строка | да |  |
| `display` | строка | да | только чтение; вычисляемое: self.name + ' (' + self.color + ')' |
| `allowed` | список: строка (`Recolor`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-poolview"></a>

### 27.39. `PoolView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`) | да |  |
| `name` | строка | да |  |
| `free` | целое | да |  |
| `wagons` | целое | да |  |
| `note` | строка, может быть null | да |  |
| `lastDealId` | строка, может быть null | да |  |
| `kind` | строка (`Complaint`, `Request`) | да |  |
| `allowed` | список: строка (`Load`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-dealextraview"></a>

### 27.40. `DealExtraView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`) | да |  |
| `dealId` | строка | да | ID: Deal |
| `amount` | целое | да |  |
| `allowed` | список: строка | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-dealview"></a>

### 27.41. `DealView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`) | да |  |
| `aId` | строка | да | ID: Pool |
| `bId` | строка | да | ID: Pool |
| `qty` | целое | да |  |
| `level` | целое | да |  |
| `day` | дата, может быть null | да |  |
| `allowed` | список: строка (`Touch`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-ticketview"></a>

### 27.42. `TicketView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`New`, `Allocated`, `Closed`) | да |  |
| `name` | строка | да |  |
| `shortName` | строка | да |  |
| `deadlineAt` | строка, может быть null | да |  |
| `allocatedAt` | строка, может быть null | да |  |
| `remindedAt` | строка, может быть null | да |  |
| `hoursSpent` | целое, может быть null | да |  |
| `allowed` | список: строка (`Allocate`, `RemindLater`, `ShiftDeadline`, `CloseTicket`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-lotview"></a>

### 27.43. `LotView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`, `Shipped`) | да |  |
| `wagons` | целое | да |  |
| `norm` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `tons` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `moisture` | целое: значение × 10, может быть null | да | число с фиксированной точкой, 1 знак после запятой: передаётся целым — значение × 10 (600 — это 60,0) |
| `price` | целое | да |  |
| `allowed` | список: строка (`SetMoisture`, `Ship`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-meterview"></a>

### 27.44. `MeterView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Sealed`) | да |  |
| `serial` | целое int64 десятичной строкой | да |  |
| `reading` | целое int64 десятичной строкой | да |  |
| `tariff` | целое int64 десятичной строкой: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым (десятичной строкой) — значение × 100 (6000 — это 60,00) |
| `marks` | список: целое int64 десятичной строкой | да |  |
| `step` | целое | да |  |
| `allowed` | список: строка (`Read`, `Seal`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-paymentview"></a>

### 27.45. `PaymentView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Open`, `Done`) | да |  |
| `attempt` | — | да |  |
| `history` | список: [AttemptLineView](#s-attemptlineview) | да |  |
| `allowed` | список: строка (`Try`, `Reject`, `Settle`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-paperview"></a>

### 27.46. `PaperView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Draft`, `Signed`) | да |  |
| `title` | строка | да |  |
| `authorId` | строка | да |  |
| `original` | [FileView](#s-fileview) | да |  |
| `copies` | список: [PaperCopyView](#s-papercopyview) | да |  |
| `preview` | — | да |  |
| `allowed` | список: строка (`ReplaceOriginal`, `SetPreview`, `SignPaper`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-boxview"></a>

### 27.47. `BoxView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Placed`) | да |  |
| `label` | строка | да |  |
| `shelfId` | строка | да | ID: Shelf |
| `spareId` | строка, может быть null | да | ID: Shelf |
| `nearIds` | список: строка | да |  |
| `outerId` | строка, может быть null | да | ID: Box |
| `items` | список: [BoxItemView](#s-boxitemview) | да |  |
| `allowed` | список: строка (`MoveBox`, `DeleteBox`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-shelfview"></a>

### 27.48. `ShelfView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Closed`) | да |  |
| `name` | строка | да |  |
| `room` | строка | да |  |
| `place` | строка | да |  |
| `allowed` | список: строка (`DeleteShelf`, `ClearShelf`, `CloseShelf`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-dictcasekindview"></a>

### 27.49. `DictCaseKindView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `isExternal` | да/нет | да |  |
| `level` | целое | да |  |
| `allowed` | список: строка (`UpdateDictCaseKind`, `SetDictCaseKindActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-dictchannelview"></a>

### 27.50. `DictChannelView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да |  |
| `status` | строка (`Active`, `Inactive`) | да |  |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | да |  |
| `validFrom` | дата, может быть null | да |  |
| `validTo` | дата, может быть null | да |  |
| `allowed` | список: строка (`UpdateDictChannel`, `SetDictChannelActive`) | да | только чтение; команды, которые участник запроса может вызвать сейчас: роль, статус и проверки без параметров команды (проверки с параметрами — только при вызове) |

<a id="s-createcasetyperequest"></a>

### 27.51. `CreateCaseTypeRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да | сервер нормализует: убирает пробелы по краям |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `region` | строка, может быть null | нет |  |

<a id="s-updatecasetyperequest"></a>

### 27.52. `UpdateCaseTypeRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `region` | строка, может быть null | нет |  |

<a id="s-setcasetypeactiverequest"></a>

### 27.53. `SetCaseTypeActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-createunitrequest"></a>

### 27.54. `CreateUnitRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да |  |
| `caseId` | строка, может быть null | нет | ID: Case |

<a id="s-createstaffrequest"></a>

### 27.55. `CreateStaffRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да |  |
| `name` | строка | да |  |

<a id="s-createboardrequest"></a>

### 27.56. `CreateBoardRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да |  |

<a id="s-addexpertrequest"></a>

### 27.57. `AddExpertRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `staffId` | строка | да | ID: Staff |

<a id="s-finishreviewrequest"></a>

### 27.58. `FinishReviewRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `note` | строка | да |  |

<a id="s-rescorerequest"></a>

### 27.59. `RescoreRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `score` | целое | да |  |

<a id="s-finishrequest"></a>

### 27.60. `FinishRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-openrequest"></a>

### 27.61. `OpenRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `unitId` | строка, может быть null | нет | ID: Unit |
| `unitIds` | список: строка | да |  |
| `tags` | список: строка | да |  |
| `previousId` | строка, может быть null | нет |  |
| `caseTypeCode` | строка, может быть null | нет | ID: CaseType |
| `kind` | строка (`Complaint`, `Request`) | да |  |
| `inChannel` | строка (`Mail`, `Portal`) | да |  |
| `outChannel` | строка (`Mail`, `Sms`), может быть null | нет |  |

<a id="s-addtaskrequest"></a>

### 27.62. `AddTaskRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `note` | строка | да |  |
| `dueOn` | дата | да |  |

<a id="s-addtasktakenrequest"></a>

### 27.63. `AddTaskTakenRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `note` | строка | да |  |
| `dueOn` | дата | да |  |

<a id="s-remarkrequest"></a>

### 27.64. `RemarkRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `urgent` | да/нет | нет |  |
| `remark` | строка | да |  |

<a id="s-closerequest"></a>

### 27.65. `CloseRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-planrequest"></a>

### 27.66. `PlanRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-forkrequest"></a>

### 27.67. `ForkRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-startreviewrequest"></a>

### 27.68. `StartReviewRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `score` | целое | да |  |

<a id="s-requestextensionrequest"></a>

### 27.69. `RequestExtensionRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-setkindrequest"></a>

### 27.70. `SetKindRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `kind` | строка (`Complaint`, `Request`) | да |  |

<a id="s-setchannelsrequest"></a>

### 27.71. `SetChannelsRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `outChannels` | список: строка (`Mail`, `Sms`) | да |  |

<a id="s-escalaterequest"></a>

### 27.72. `EscalateRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-splitrequest"></a>

### 27.73. `SplitRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-archiverequest"></a>

### 27.74. `ArchiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-setdeadlinerequest"></a>

### 27.75. `SetDeadlineRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `days` | целое | да |  |

<a id="s-updateextrarequest"></a>

### 27.76. `UpdateExtraRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `extra` | объект | да | можно не передавать: сервер подставит {} |

<a id="s-retitlerequest"></a>

### 27.77. `RetitleRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |

<a id="s-takecaserequest"></a>

### 27.78. `TakeCaseRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-plantasksrequest"></a>

### 27.79. `PlanTasksRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `tasks` | список: [PlannedTaskView](#s-plannedtaskview) | да |  |

<a id="s-repeattasksrequest"></a>

### 27.80. `RepeatTasksRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `dueOn` | строка | да |  |

<a id="s-releasecaserequest"></a>

### 27.81. `ReleaseCaseRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-givecaserequest"></a>

### 27.82. `GiveCaseRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `ownerId` | строка | да |  |

<a id="s-publishyearrequest"></a>

### 27.83. `PublishYearRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `year` | строка | да |  |
| `holidays` | список: дата | да |  |
| `workdays` | список: дата | да |  |
| `shortHours` | список: целое | да |  |

<a id="s-createregionrequest"></a>

### 27.84. `CreateRegionRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `code` | строка | да |  |
| `name` | строка | да |  |

<a id="s-openperiodrequest"></a>

### 27.85. `OpenPeriodRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `year` | целое | да |  |
| `note` | строка | да |  |
| `regionId` | строка, может быть null | нет | ID: Region |
| `previousId` | строка, может быть null | нет | ID: Period |

<a id="s-renameperiodrequest"></a>

### 27.86. `RenamePeriodRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `note` | строка | да |  |

<a id="s-createlabelrequest"></a>

### 27.87. `CreateLabelRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да | сервер нормализует: убирает пробелы по краям, буквы — в строчные; после этого — не длиннее 20 |
| `color` | строка (`red`, `green`) | да |  |

<a id="s-loadrequest"></a>

### 27.88. `LoadRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `wagons` | целое | да |  |

<a id="s-createdealrequest"></a>

### 27.89. `CreateDealRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `aId` | строка | да | ID: Pool |
| `bId` | строка | да | ID: Pool |
| `tag` | строка | да |  |

<a id="s-touchrequest"></a>

### 27.90. `TouchRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-openticketrequest"></a>

### 27.91. `OpenTicketRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да |  |
| `hours` | целое | да |  |

<a id="s-allocaterequest"></a>

### 27.92. `AllocateRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-remindlaterrequest"></a>

### 27.93. `RemindLaterRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `minutes` | целое | да |  |

<a id="s-shiftdeadlinerequest"></a>

### 27.94. `ShiftDeadlineRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `hours` | целое | да |  |

<a id="s-closeticketrequest"></a>

### 27.95. `CloseTicketRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-createlotrequest"></a>

### 27.96. `CreateLotRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `wagons` | целое | да |  |
| `norm` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |
| `price` | целое | да |  |

<a id="s-setmoisturerequest"></a>

### 27.97. `SetMoistureRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `moisture` | целое: значение × 10 | да | число с фиксированной точкой, 1 знак после запятой: передаётся целым — значение × 10 (600 — это 60,0) |

<a id="s-shiprequest"></a>

### 27.98. `ShipRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `minTons` | целое: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым — значение × 100 (6000 — это 60,00) |

<a id="s-installmeterrequest"></a>

### 27.99. `InstallMeterRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `serial` | целое int64 десятичной строкой | да |  |
| `reading` | целое int64 десятичной строкой | да |  |
| `tariff` | целое int64 десятичной строкой: значение × 100 | да | число с фиксированной точкой, 2 знака после запятой: передаётся целым (десятичной строкой) — значение × 100 (6000 — это 60,00) |

<a id="s-readrequest"></a>

### 27.100. `ReadRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `delta` | целое int64 десятичной строкой | да |  |

<a id="s-sealrequest"></a>

### 27.101. `SealRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-openpaymentrequest"></a>

### 27.102. `OpenPaymentRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-tryrequest"></a>

### 27.103. `TryRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `attemptId` | строка | да |  |
| `amount` | целое | да |  |
| `method` | строка (`Card`, `Cash`) | да |  |
| `rate` | целое | да |  |
| `retries` | целое | да |  |
| `note` | строка | да |  |
| `code` | целое, может быть null | нет |  |

<a id="s-rejectrequest"></a>

### 27.104. `RejectRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `attemptId` | строка | да |  |
| `rate` | целое | да |  |
| `code` | целое | да |  |

<a id="s-settlerequest"></a>

### 27.105. `SettleRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-signpaperrequest"></a>

### 27.106. `SignPaperRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-putboxrequest"></a>

### 27.107. `PutBoxRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `label` | строка | да |  |
| `shelfId` | строка | да | ID: Shelf |

<a id="s-moveboxrequest"></a>

### 27.108. `MoveBoxRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `shelfId` | строка | да | ID: Shelf |

<a id="s-deleteboxrequest"></a>

### 27.109. `DeleteBoxRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-putshelfrequest"></a>

### 27.110. `PutShelfRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `name` | строка | да |  |
| `room` | строка | да |  |
| `place` | строка | да |  |

<a id="s-deleteshelfrequest"></a>

### 27.111. `DeleteShelfRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да |  |

<a id="s-clearshelfrequest"></a>

### 27.112. `ClearShelfRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `reason` | строка | да |  |

<a id="s-closeshelfrequest"></a>

### 27.113. `CloseShelfRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |

<a id="s-updatedictcasekindrequest"></a>

### 27.114. `UpdateDictCaseKindRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |
| `level` | целое | да |  |

<a id="s-setdictcasekindactiverequest"></a>

### 27.115. `SetDictCaseKindActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-updatedictchannelrequest"></a>

### 27.116. `UpdateDictChannelRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да |  |
| `sortOrder` | целое | да |  |
| `description` | строка, может быть null | нет |  |
| `validFrom` | дата, может быть null | нет |  |
| `validTo` | дата, может быть null | нет |  |

<a id="s-setdictchannelactiverequest"></a>

### 27.117. `SetDictChannelActiveRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `active` | да/нет | нет |  |

<a id="s-addpaperrequest"></a>

### 27.118. `AddPaperRequest`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `title` | строка | да | сервер нормализует: убирает пробелы по краям |

<a id="s-error"></a>

### 27.119. `Error`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `error` | строка | да | код ошибки |
| `field` | строка | нет |  |
| `reason` | строка | нет | причина неверного запроса (400): по ней клиент показывает свой текст (specrt.Messages) |
| `detail` | строка | нет |  |

<a id="s-casetypelist"></a>

### 27.120. `CaseTypeList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [CaseTypeView](#s-casetypeview) | да |  |

<a id="s-boardlist"></a>

### 27.121. `BoardList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [BoardView](#s-boardview) | да |  |

<a id="s-reviewstatsrowlist"></a>

### 27.122. `ReviewStatsRowList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ReviewStatsRowView](#s-reviewstatsrowview) | да |  |

<a id="s-reviewlist"></a>

### 27.123. `ReviewList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ReviewView](#s-reviewview) | да |  |

<a id="s-tasklist"></a>

### 27.124. `TaskList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [TaskView](#s-taskview) | да |  |

<a id="s-taskduelist"></a>

### 27.125. `TaskDueList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [TaskDueView](#s-taskdueview) | да |  |

<a id="s-caseflowrowlist"></a>

### 27.126. `CaseFlowRowList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [CaseFlowRowView](#s-caseflowrowview) | да |  |

<a id="s-caselist"></a>

### 27.127. `CaseList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [CaseView](#s-caseview) | да |  |
| `cursor` | строка | нет | следующая страница (@page): передать в after; нет — дальше записей нет |

<a id="s-caseownerrowlist"></a>

### 27.128. `CaseOwnerRowList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [CaseOwnerRowView](#s-caseownerrowview) | да |  |

<a id="s-periodlist"></a>

### 27.129. `PeriodList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [PeriodView](#s-periodview) | да |  |

<a id="s-probelist"></a>

### 27.130. `ProbeList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ProbeView](#s-probeview) | да |  |

<a id="s-probestatslist"></a>

### 27.131. `ProbeStatsList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ProbeStatsView](#s-probestatsview) | да |  |

<a id="s-probeweekslist"></a>

### 27.132. `ProbeWeeksList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ProbeWeeksView](#s-probeweeksview) | да |  |

<a id="s-probedayslist"></a>

### 27.133. `ProbeDaysList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ProbeDaysView](#s-probedaysview) | да |  |

<a id="s-probenoteslist"></a>

### 27.134. `ProbeNotesList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ProbeNotesView](#s-probenotesview) | да |  |

<a id="s-probeownerslist"></a>

### 27.135. `ProbeOwnersList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ProbeOwnersView](#s-probeownersview) | да |  |

<a id="s-labellist"></a>

### 27.136. `LabelList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [LabelView](#s-labelview) | да |  |

<a id="s-dealstatslist"></a>

### 27.137. `DealStatsList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DealStatsView](#s-dealstatsview) | да |  |

<a id="s-dealyearrowlist"></a>

### 27.138. `DealYearRowList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DealYearRowView](#s-dealyearrowview) | да |  |

<a id="s-ticketlist"></a>

### 27.139. `TicketList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [TicketView](#s-ticketview) | да |  |

<a id="s-lotweightlist"></a>

### 27.140. `LotWeightList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [LotWeightView](#s-lotweightview) | да |  |

<a id="s-lottotalsrowlist"></a>

### 27.141. `LotTotalsRowList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [LotTotalsRowView](#s-lottotalsrowview) | да |  |

<a id="s-meterreadinglist"></a>

### 27.142. `MeterReadingList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [MeterReadingView](#s-meterreadingview) | да |  |

<a id="s-paymentlist"></a>

### 27.143. `PaymentList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [PaymentView](#s-paymentview) | да |  |

<a id="s-boxlist"></a>

### 27.144. `BoxList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [BoxView](#s-boxview) | да |  |

<a id="s-shelflist"></a>

### 27.145. `ShelfList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [ShelfView](#s-shelfview) | да |  |
| `cursor` | строка | нет | следующая страница (@page): передать в after; нет — дальше записей нет |

<a id="s-dictcasekindlist"></a>

### 27.146. `DictCaseKindList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DictCaseKindView](#s-dictcasekindview) | да |  |

<a id="s-dictchannellist"></a>

### 27.147. `DictChannelList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [DictChannelView](#s-dictchannelview) | да |  |

<a id="s-uploadview"></a>

### 27.148. `UploadView`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `id` | строка | да | номер загрузки |
| `state` | строка (`waiting`, `passed`, `applied`, `rejected`, `refused`, `expired`) | да | waiting и passed — проверяется; applied — команда выполнена; rejected — файл не годен; refused — годен, но команда уже недопустима; expired — ответа проверки не дождались |
| `note` | строка | да | причина: ответ проверки или код отказа команды; может быть пустой |
| `command` | строка (`Paper.SetPreview`) | да | команда: Агрегат.Команда |
| `record` | строка | да | id записи; у создающей команды пусто, пока она не выполнена |
| `fileName` | строка | да | имя файла |
| `contentType` | строка | да | вид файла |
| `size` | целое | да | размер, байт |
| `createdAt` | строка | да | когда принят |

<a id="s-notificationview"></a>

### 27.149. `NotificationView`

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

### 27.150. `NotificationList`

| Поле | Тип | Обязательно | Описание |
| --- | --- | --- | --- |
| `items` | список: [NotificationView](#s-notificationview) | да |  |
| `cursor` | целое | да | значение для следующего запроса в выбранном порядке: after — по возрастанию, before — от новых к старым |

[↑ к содержанию](#содержание)

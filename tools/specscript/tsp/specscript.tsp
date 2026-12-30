// SpecScript — словарь предметной модели поверх TypeSpec.
// Реализация декораторов — specscript.js; сборка IR — src/tsp-to-ir.ts.
//
// Общие правила (src/decorator-rules.ts), нарушение — ошибка модели:
//   - декоратор пишется один раз; складываются @guard, @readGuard, @branch, @creates, @invariant, @notify и другие,
//     где об этом сказано «можно несколько», — но не дважды для одного поля, статуса, имени или id;
//   - декоратор команды на представлении, представления — на команде, агрегата — на простой модели не действует;
//   - незнакомый ключ в опциях #{ … } не пропускается: опечатка в when сделала бы ветку безусловной.

import "./specscript.js";

using TypeSpec.Reflection;

namespace SpecScript;

// ---------- названия ----------

/** Название для людей — в читаемом виде модели (out/model.md) вместо имени из кода. */
extern dec label(target: unknown, name: valueof string);

// ---------- агрегат ----------

/** Агрегат: граница согласованности, меняется только целиком. */
extern dec aggregate(target: Model);

/** Поле-статус агрегата. Его enum — список состояний автомата. */
extern dec status(target: ModelProperty);

/** Начальное состояние. Достижимы и состояния, в которых агрегат создают (creates.status, ветки фабрики). */
extern dec initial(target: Model, state: EnumMember);

/**
 * Конечные состояния: в них команды отказывают (@terminalError). Команда, у которой конечное состояние явно в @from,
 * в нём разрешена — без смены статуса (@keepStatus; дописать заключение к завершённому приёму) или с переходом в другое конечное
 * (Оплачен → Возвращён); вернуть в работу (в не конечное) нельзя.
 */
extern dec terminal(target: Model, ...states: EnumMember[]);

/** Ошибка для любой команды в конечном состоянии, у которой его нет в @from и @forbidden. */
extern dec terminalError(target: Model, error: Model);

/**
 * Инвариант на CEL: должен выполняться всегда.
 * options: #{ database: true } — его проверяет и база: @invariant("paid-within-total", "self.paid <= self.total", #{ database: true })
 * добавляет CHECK в Postgres. Тогда выражение — CEL по обязательным простым полям (сравнения, in, &&, ||, !); что в SQL
 * не переводится — ошибка.
 */
extern dec invariant(target: Model, id: valueof string, expr: valueof string, options?: valueof unknown);

/** Вычисляемое поле на CEL; label — название для людей. */
extern dec derived(target: Model, name: valueof string, expr: valueof string, label?: valueof string);

/**
 * Именованное условие агрегата на CEL (bool): пишется один раз, в выражениях — по имени.
 *   @rule("clinicVet", "actor.id in clinic.vetIds", "врач филиала")
 *   @guard("clinicVet", NotClinicVet)          @guard("clinicVet && !has(self.invoiceId)", …)
 * Имя подставляется как (выражение) во всех CEL этого агрегата: @guard, when, set, @filter, @project, @readGuard,
 * @invariant, @derived и в других правилах. Доступно то же, что в месте использования (self, actor, input, связи):
 * правило с actor в @invariant — ошибка. label — название для людей: в читаемом виде вместо выражения — оно, со ссылкой.
 */
extern dec rule(target: Model, name: valueof string, expr: valueof string, label?: valueof string);

/** Образец агрегата для сценариев (база). */
extern dec sample(target: Model, value: valueof unknown);

/** Отличия образца для конкретного состояния. null — поля нет. */
extern dec sampleFor(target: Model, state: EnumMember, value: valueof unknown);

/**
 * Ссылка на другой агрегат; name — имя связи в CEL-выражениях. На поле агрегата — его связь;
 * на параметре команды, фабрики или представления — агрегат по id из параметра, в той же транзакции. Команда и фабрика
 * читают его при первом обращении выражения (@guard, when, эффект, @eventField, creates, invokes): нет такого — NotFound
 * в этот момент (HTTP 404; в сценарии then: { error: NotFound }); раньше отказавшая проверка, невыбранная ветка и
 * непройденный операнд ?:, &&, || запись не читают. Представление читает его до проверок @guard.
 * Пустой код ("") в параметре-ссылке команды или представления — InvalidInput «<параметр>: поле обязательно» (HTTP 400)
 * до поиска значения и до @guard; у необязательного параметра и у элемента списка (@refs) тоже.
 * Необязательный параметр команды (`previousId?: string`) — связь есть, только если он передан: в CEL — только под
 * has(input.previousId) (`!has(input.previousId) || previous.petId == input.petId`). Так же необязательное поле
 * (`@ref(Invoice, "invoice") invoiceId?: string`) — под has(self.invoiceId).
 * Связь по параметру годится и для invokes ("pet.RecordVaccination"); необязательная — только в ветке, где when гарантирует
 * значение: has(...) условием через && (`when: "self.status == 'Completed' && has(self.invoiceId)"`).
 * Ссылка на агрегат своего вида (`@ref(Visit, "previous") previousVisitId?: string` у Visit) — тоже связь: другой агрегат
 * того же вида, читается в той же транзакции. has() в цепочке && / || действует на все следующие операнды.
 */
// Вид ссылки (check): поле или параметр с @ref, id записи и actor.id при @participant несут свой агрегат через @let, ?:,
// списки — запись в ссылку на другой агрегат и сравнение ссылок разных видов — ошибка модели (docs/model.md, «Вид ссылки»).
extern dec ref(target: ModelProperty, aggregate: Model | Enum, name: valueof string);

/**
 * Ссылки на несколько агрегатов (поле или параметр команды — список id); name — имя связи в CEL:
 * там это список агрегатов (`vets.all(v, v.status == 'Active')`). Команды каждого — invokesEach в @branch.
 */
extern dec refs(target: ModelProperty, aggregate: Model, name: valueof string);

/**
 * Значение поля уникально среди всех агрегатов этого вида; иначе — error (@error модели).
 * Проверяется при каждой записи (создание, любая команда): в памяти — хранилищем, в Postgres — уникальным индексом
 * (одновременные записи: одна проходит, другая получает error). Необязательное поле: уникальны указанные значения.
 */
extern dec unique(target: ModelProperty, error: Model);

/**
 * Обратная связь «один ко многим» (только чтение): агрегаты aggregate, у которых поле field — id этого агрегата
 * (field: string, может быть необязательным — запись без значения ничья) или содержит его (field: string[]). В CEL — список агрегатов по имени name:
 * `@hasMany("vaccinations", Vaccination, "petId")` у Pet → `size(vaccinations.filter(v, v.status == 'Overdue'))`.
 * Доступна в @filter и @project представлений, в @readGuard и в командах — только чтение, по состоянию до команды (@guard, when,
 * set, args у invokes, creates.set): «нет просроченных прививок» у питомца. Менять связанные — по-прежнему их командами (invokes).
 * Связи читаются и как поля значения: у элемента — `appointments.exists(a, actor.id in a.clinic.vetIds)`, у связанного агрегата —
 * `pet.vaccinations.filter(…)` (в правилах чтения, проверках, представлениях, @notify). В @derived и @invariant связей нет:
 * они вычисляются без хранилища.
 */
extern dec hasMany(target: Model, name: valueof string, aggregate: Model, field: valueof string);

/**
 * Ключ агрегата (@idKey; имя @key занято TypeSpec): какой id видит домен и что лежит первичным ключом в базе. В домене, API и событиях id — всегда строка.
 *   @idKey("uuid")                                        — id uuid первичным ключом, UUIDv7 выдаёт код; ссылки на агрегат — uuid
 *   @idKey("text", #{ column: "code" })                   — свой ключ-строка в колонке code, задаёт фабрика
 *   @idKey("number", #{ column: "year" })                 — свой ключ-число
 *   @idKey("text", #{ column: "employee_id", surrogate: true }) — в базе id bigint identity и employee_id text UNIQUE;
 *       id домена — employee_id (задаёт фабрика), ссылки на агрегат — *_id bigint с внешним ключом, перевод делает хранилище
 *   @idKey("uuid", #{ surrogate: true })                  — UUIDv7 в external_uuid рядом с числовым ключом
 * Без @idKey — по storage.keys: строка от IDs проекта или число из базы.
 * Свой ключ (text, number) задаёт модель — фабрика: @factory(#{ id: "input.code" }), а не база и не IDs; автонумерации у него
 * нет. У справочника (@dictionary — ключ code) и производственного календаря при числовых ключах (@workCalendar — ключ year)
 * он такой и так: @idKey им не нужен.
 * UUID получают другие системы. В сценарии и образце такой id пишется как у остальных — invoice_1; UUID выводится из числа.
 */
extern dec idKey(target: Model, kind: valueof "text" | "number" | "uuid", options?: valueof unknown);

/**
 * Справочник: @dictionary("dict_breed", Actor.Admin) — таблица и кто ведёт.
 * На модели: значения добавляет участник. Модель становится агрегатом (без @aggregate) со стандартными полями
 * id (код значения, в базе — code), status (Active | Inactive, в базе — is_active), title, sortOrder, description?,
 * validFrom?, validTo?; свои поля — полями модели. Команды Create<Имя>, Update<Имя>, Set<Имя>Active и представление
 * <Имя>List появляются сами; значения не удаляются.
 * На enum (системный справочник): коды — значения enum, названия — из @label; агрегат без команды создания;
 * строки создаёт схема базы, поля этого enum получают внешний ключ на справочник. Агрегат назван по таблице
 * (dict_species -> DictSpecies). Несколько enum с одной таблицей — один справочник, строки — объединение кодов.
 * fields — модель со своими полями системного справочника (string, int, boolean); значения — @dictionaryValue у значений enum;
 * их задаёт модель, приложение не меняет (поле с @editable — меняет: значение модели — начальное).
 * Строка справочника по значению enum — @ref с этим enum на поле или параметре команды: @ref(Species, "speciesRow") species: Species,
 * в CEL — speciesRow.vaccinationIntervalDays (агрегат справочника строится сам, поэтому в @ref — enum). @label и описание этой модели (она может быть и пустой) — название и описание справочника.
 */
extern dec dictionary(target: Model | Enum, table: valueof string, by: EnumMember, fields?: Model);

/**
 * Подписи справочника (на той же модели или enum, что и @dictionary): title — название справочника (по умолчанию — @label модели
 * или enum, у системного справочника с fields — @label модели fields), create, update, active — подписи его команд
 * (по умолчанию «Добавить значение», «Исправить значение», «Действует / не действует»). Все ключи необязательны:
 * @dictionaryLabels(#{ title: "Роль сотрудника" }).
 */
extern dec dictionaryLabels(target: Model | Enum, labels: valueof unknown);

/** Значения своих полей системного справочника (fields в @dictionary) для значения enum: @dictionaryValue(#{ vaccinationIntervalDays: 365 }). */
extern dec dictionaryValue(target: EnumMember, values: valueof unknown);

/**
 * Своё поле системного справочника, которое ведёт приложение: @editable vaccinationIntervalDays: int32 в модели fields.
 * Значение из @dictionaryValue — начальное (для новой строки); дальше его меняет команда Update<Справочник>,
 * и заполнение таблицы справочника (схема, миграции, тесты) его не перезаписывает. Без @editable поле задаёт только модель.
 */
extern dec editable(target: ModelProperty);

/**
 * Формат кода значения справочника (на модели с @dictionary): @codePattern("^[A-Za-z][A-Za-z0-9_]*$").
 * Create<Имя> с другим кодом — отказ DictionaryCodeInvalid.
 */
extern dec codePattern(target: Model, pattern: valueof string);

/**
 * Внешнее правило: логическая функция, которую модель вызывает, а реализует impl/ (Effects.Rules).
 *   @externalRule op insuranceCovers(invoice: Invoice, policyNumber: string, amount: int64): boolean;
 * Только целиком в @guard: @guard("insuranceCovers(self, input.policyNumber, input.amount)", InsuranceDenied) — отказ с
 * пояснением от реализации (почему страховая не покрывает). В сценарии — заглушка: given: { rules: { insuranceCovers: false } }
 * (по умолчанию правило выполнено); в тестах — тоже заглушка, реализацию проверяют тесты impl/.
 * Результат — модель: расчёт, а не правило. Только целиком в @project представления с одним результатом:
 *   @externalRule op installment(payment: Payment, months: int32): Installment;
 *   @project("installment(self, input.months)"); в сценарии — given: { rules: { installment: { поля } } } (обязательно).
 */
extern dec externalRule(target: Operation);

/**
 * Номер для людей из последовательности: @number("ПР-{yyyy}-{seq:5}") на строковом поле — заполняется при создании агрегата,
 * в транзакции команды. {seq} — очередное число (в Postgres — sequence базы), {seq:5} — с нулями до 5 знаков, {yyyy} — год.
 * Поле, заданное в creates (copy, set), получает это значение вместо номера.
 * Номер не сбрасывается с новым годом. Уникальность — @unique на том же поле.
 */
extern dec number(target: ModelProperty, template: valueof string);

/**
 * Уникальность по нескольким полям и по условию: @uniqueBy(#["vetId", "startsAt"], SlotTaken, "self.status != 'Cancelled'") —
 * «у врача на одно время — одна действующая запись». Условие — CEL по обязательным простым полям (переводится в SQL):
 * в Postgres — уникальный индекс (с WHERE — частичный), нарушение — эта ошибка модели; так же проверяют симулятор и хранилище в памяти.
 */
extern dec uniqueBy(target: Model, fields: valueof string[], error: Model, when?: valueof string);

/**
 * Индекс для поиска: @indexBy(#["clinicId", "-startsAt"]) — поля агрегата, "-поле" — по убыванию;
 * необязательное условие — частичный индекс: @indexBy(#["vetId"], "self.status == 'InProgress'").
 * Индекс по выражению, GIN и т. п. — SQL-дополнением (storage/*.sql).
 */
extern dec indexBy(target: Model, fields: valueof string[], when?: valueof string);

/**
 * Записи агрегата не удаляются (например, медицинские записи приёмов): в Postgres — триггеры, запрещающие DELETE и TRUNCATE таблицы
 * агрегата (и из impl/, и вручную). Мягкое удаление (@delete) строку не удаляет — с @noDelete совместимо, @delete("hard") — нет.
 * specscript evolve: добавление — миграция с триггерами; снятие — только по решению (next.yaml: allowDelete: [Агрегат]).
 */
extern dec noDelete(target: Model);

/**
 * Производственный календарь: агрегат года, id — год строкой ("2026"); его ведёт администратор обычными командами.
 * Поля: holidays: plainDate[] — нерабочие дни (праздники, переносы), workdays: plainDate[] — рабочие субботы и воскресенья;
 * остальные дни: понедельник–пятница — рабочие, суббота и воскресенье — нет.
 * В CEL команд (@guard, when, set, creates, args) и представлений (@guard, @filter, @project):
 *   addWorkDays(дата, n) — дата через n рабочих дней (n < 0 — раньше), workDaysBetween(a, b) — рабочих дней после a до b включительно;
 *   addWorkHours(момент, n) — момент через n рабочих часов, workHoursBetween(a, b) — полных рабочих часов от момента a до b
 *   (рабочий день — сутки 00:00–24:00 в поясе проекта, нерабочий — 0 часов).
 * Календаря на нужный год нет — команда отказывает ошибкой NoWorkCalendar (HTTP 422; в сценарии then: { error: NoWorkCalendar }).
 * В сценарии календарь — в given, как любой агрегат.
 */
extern dec workCalendar(target: Model);

/**
 * Участник команд — запись этого агрегата: actor.id (в сценарии — as:) — id сотрудника. Один на модель.
 * Модель знает, что `@effect("vetId", "actor.id")` пишет ссылку на него: actor.id можно писать только в ссылку
 * на этот агрегат (check). Postgres-тесты сценариев заводят участника заготовкой — его может не быть в given.
 */
extern dec participant(target: Model);

/**
 * Кто читает агрегат по id (Service.Read<Агрегат>, HTTP GET /<агрегаты>/{id}). Роль не из списка — ActorNotAllowed (403).
 * Без @readBy и @noRead — читает любой внешний участник (как раньше).
 */
extern dec readBy(target: Model, ...actors: EnumMember[]);

/**
 * Условие чтения по id на CEL: self, его связи (@ref, @refs, @hasMany), actor (actor.id, actor.role). Можно несколько — все должны выполняться.
 * Ложно — NotFound (404): чужой агрегат неотличим от несуществующего.
 * now — время запроса, как в @filter (date(now) — сегодня); в сценарии чтения — read.at.
 * name — имя условия, если их несколько: адрес для ссылок и mutations.yaml (docs/model.md, «Адреса проверок и веток»).
 */
extern dec readGuard(target: Model, expr: valueof string, name?: valueof string);

/** Агрегат по id не читается снаружи: только представления. Service.Get<Агрегат> (без участника) — для impl. */
extern dec noRead(target: Model);

/** Доменное событие. */
extern dec event(target: Model);

/**
 * Сообщение другого сервиса: что приходит из темы Kafka. Какую команду оно вызывает — профиль, events.consume.
 * Поля сообщения — параметры этой команды с теми же именами и типами; ещё одно поле может называть запись:
 *   @message model LabResult { analysisId: string; value: string; }
 */
extern dec message(target: Model);

/**
 * Уведомление участникам о событии: кому и о чём сообщить (правило бизнеса; тексты утверждает человек). Можно несколько.
 *   @notify(#{ to: "clinic.nurseIds", text: "pet.name + ': пора сделать прививку — ' + vaccine.title", link: "'/pets/' + event.petId" })
 *   @event model VaccinationDue { vaccinationId: string; @ref(Pet, "pet") petId: string; @ref(Clinic, "clinic") clinicId: string; @ref(Vaccine, "vaccine") vaccineCode: string; }
 * to — id участника (actor.id), необязательное поле (нет значения — нет получателя) или список id (пустые пропускаются); text — текст; необязательные: when — условие, link — куда ведёт,
 * key — ключ, по которому уведомление снимает @unnotify; class — класс уведомления (значение перечисления модели,
 * например NotificationClass.Critical): по нему доставка выбирает каналы (почта для критичных — impl/), в читаемом виде — колонка «Класс». Всё — CEL: event.<поле> — данные события, связи — агрегаты
 * по полям события с @ref (по состоянию ПОСЛЕ команды; необязательное поле — под has(event.<поле>)).
 * Уведомления пишутся в той же транзакции, что и изменения; участник читает свои — GET /notifications?after=<курсор>.
 * В сценарии — then: { notified: [{ to, text, link }] } (по порядку; [] — никому).
 */
extern dec notify(target: Model, opts: valueof unknown);

/**
 * Снять уведомления по событию: @unnotify(#{ key: "'appt:' + event.appointmentId" }) — все неснятые уведомления с таким key
 * (у @notify — тот же key) помечаются снятыми; получатель увидит это в GET /notifications (withdrawn: true).
 * Необязательное when — условие. В сценарии — then: { withdrawn: ["appt:appointment_1"] }.
 */
extern dec unnotify(target: Model, opts: valueof unknown);

// ---------- команды ----------

/** Интерфейс с командами агрегата. */
extern dec commands(target: Interface, aggregate: Model);

/** Кто может выполнять команду. */
extern dec by(target: Operation, ...actors: EnumMember[]);

/** Из каких состояний команда разрешена. */
extern dec from(target: Operation, ...states: EnumMember[]);

/** В какое состояние переводит (простая команда). */
extern dec to(target: Operation, state: EnumMember);

/** В этом состоянии команда запрещена с этой ошибкой. */
extern dec forbidden(target: Operation, state: EnumMember, error: Model);

/**
 * Отказ по умолчанию: ошибка команды в статусе, которого нет ни в её @from, ни в @forbidden. На агрегате — для всех его
 * команд, на команде — вместо общего. @forbidden и @terminalError важнее. Достаточно одного сценария отказа на команду.
 */
extern dec otherwise(target: Model | Operation, error: Model);

/**
 * Условие на CEL; если ложно — ошибка. Можно несколько: проверяются сверху вниз. В CEL доступны self, связи, input — параметры команды
 * и actor.id — кто именно выполняет команду (в сценарии — `as:` рядом с `by:`), actor.role — его роль.
 * Необязательное поле — только после has() в том же выражении: has(self.f) && …, !has(self.f) || …, has(self.f) ? … : ….
 * Строки: trim(), lowerAscii(), lower() (Unicode), matches('литерал RE2'), startsWith/endsWith/contains, size() — в символах (README инструментов).
 * name — имя проверки, нужно, только если та же ошибка есть у другой проверки операции: @guard("…", NotYourPet, "ownPet").
 * Это адрес для ссылок и mutations.yaml, а не текст для читателя; без имени адрес — код ошибки.
 */
extern dec guard(target: Operation, expr: valueof string, error: Model, name?: valueof string);

/**
 * Как @guard, но проверяется раньше статуса записи — сразу после роли (@by) и формы ввода. Для права на саму запись: чужой
 * участник получает отказ о праве и не узнаёт по ответу, в каком она статусе: @guardFirst("self.ownerId == actor.id", NotYourDoc).
 * Только у команды над существующей записью (не @factory и не представление). Несколько — сверху вниз, все до @guard.
 */
extern dec guardFirst(target: Operation, expr: valueof string, error: Model, name?: valueof string);

/**
 * Формальный эффект команды: поле self <- CEL (по состоянию до команды). Вместе с @branch — общий эффект всех веток
 * (set ветки для того же поля — важнее).
 */
extern dec effect(target: Operation, field: valueof string, expr: valueof string);

/** События, которые публикует команда. Вместе с @branch — общие события всех веток (перед событиями ветки). */
extern dec emits(target: Operation, ...events: Model[]);

/**
 * Поле события о самом агрегате <- CEL, когда значение не совпадает с одноимённым полем агрегата или параметром команды:
 * @eventField(PaymentReceived, "amount", "coversRest ? self.total - self.paid : input.amount") — принятая сумма, а не внесённая.
 * Считается как @effect: по состоянию до команды, в ветке — при истинном when; тип — как у поля события.
 * Действует в каждой ветке, которая публикует это событие (@emits или emits ветки); событие о созданном (creates.emits) — по имени.
 */
extern dec eventField(target: Operation, event: Model, field: valueof string, expr: valueof string);

/**
 * Локальное значение команды — вычисление с именем и подписью (с 1.5.0):
 *   @let("accepted", "coversRest ? self.total - self.paid : input.amount", "принятая сумма, коп.")
 *   @effect("paid", "self.paid + accepted")   @eventField(PaymentReceived, "amount", "accepted")
 * Считается по состоянию до команды (self прежний, input — после @trim и т. п.), как @effect; видно во всех CEL
 * команды: @guard, when веток и вызовов, @effect, @eventField, creates, args. Значение — только там, где его используют:
 * невыбранная ветка его не вычисляет. Может читать другие @let (цикл — ошибка), @rule, связи; в фабрике self нет.
 * Внешние правила (@externalRule) — не в @let: их вызывают в @guard. Выражение проверяется само по себе: has() места
 * использования его не сужает. Необязательное значение — только поле целиком (input.note), при использовании — has(имя).
 * Имя — не поле, параметр, связь, @rule, @derived и не self, input, actor, now, item. label — для людей (обязательно).
 * Отличие от @derived — зависит от ввода команды и не хранится; от @rule — значение любого типа, а не условие агрегата.
 */
extern dec let(target: Operation, name: valueof string, expr: valueof string, label: valueof string);

/**
 * Постусловие команды (с 1.5.0): что верно после неё — проверка реализации, а не правило отказа.
 *   @ensures("payment-recorded", "result.paid == self.paid + accepted")
 *   @ensures("one-payment-added", "size(result.payments) == size(self.payments) + 1")
 * result — запись агрегата после всей команды (эффекты, код impl/, статус, обратные ссылки, вызовы), self — до неё
 * (в фабрике self нет). Видны input, actor, now и @let команды; связей, созданных и вызванных агрегатов — нет:
 * переход по связи (result.team.name, в том числе через @let и @rule) — ошибка, поле-ссылка (result.teamId) — можно.
 * Проверяется там же, где инварианты, до фиксации: нарушение — ошибка реализации (как у инварианта): всё откатывается,
 * события и уведомления не уходят. check проверяет постусловия на каждом сценарии (формальные эффекты не должны
 * их нарушать), Go-тесты — на настоящем коде, вместе с impl/. Условие для части веток — в самом выражении:
 * "!coversRest || result.status == 'Paid'". id — уникален в команде. result в других выражениях — ошибка.
 */
extern dec ensures(target: Operation, id: valueof string, expr: valueof string);

/**
 * Связанная запись не меняется, пока команда не закончится: @hold("clinic") — филиал, по статусу которого решает команда, никто
 * не закроет до её фиксации. Имена — связи @ref команды или агрегата, которые команда читает; несколько — через запятую.
 *
 *   @guard("clinic.status == 'Open'", ClinicSuspended)
 *   @hold("clinic")
 *
 * Postgres: запись читается с разделяемой блокировкой (FOR SHARE). Команды, которые держат одну запись, друг другу не мешают;
 * команда, которая её меняет, ждёт их, а они — её. Порядок проверок и отказы те же, сценарии не меняются. Держится сама запись,
 * а не те, на кого ссылается она. Не нужен у связи, чью команду вызывает invokes: она уже заперта; списки (@refs, @hasMany) не
 * поддержаны. Какие пары команд решают по устаревшему — specscript analyze --transactions.
 */
extern dec hold(target: Operation, ...relations: valueof string[]);

/** Команда не меняет статус (вместо @to): в каждом статусе из @from он остаётся прежним. */
extern dec keepStatus(target: Operation);

/**
 * Команда удаляет запись. Роли, статусы (@from), проверки, события и журнал — как у любой команды; @to или @keepStatus не нужны.
 *
 *   @by(Role.Admin) @from(OwnerStatus.Active) @delete("soft", OwnerInUse) @emits(OwnerDeleted)
 *   DeleteOwner(): void;
 *
 * Удалённой записи для модели больше нет: чтение, команда, ссылка на неё и повторное удаление — NotFound; из представлений и
 * связей она пропадает, значения @unique и @uniqueBy свободны, номер (@number) и id, который выдаёт база, второй раз не выдаются.
 * inUse — отказ, когда на запись ссылаются другие; обязателен, если такие ссылки есть в модели. Связанные записи сами не
 * удаляются: их удаляют своей командой — invokesEach: "pets.DeletePet" (вызовы идут до проверки ссылок).
 * mode: "soft" (так и без аргумента) — строка остаётся в базе с отметкой времени в колонке deleted_at; "hard" — строка стирается
 * вместе со списками, файлы записи отвязываются. Стёртое не вернуть; журнал действий и отправленные события остаются.
 * С @noDelete "hard" — ошибка модели, "soft" — можно. Способ у агрегата один.
 * В сценарии — then: { deleted: { Owner: owner_1 } }. По HTTP успешный ответ — 204 без тела.
 */
extern dec delete(target: Operation, mode?: valueof "soft" | "hard", inUse?: Model);

/**
 * Команду запускает таймер. С opts проход генерируется (domain.RunTimers): #{ view: "<представление этого агрегата>",
 * every: "minute" | "hour" | "day", at?: "10:00" } — каждой записи из представления (от имени System) — эта команда;
 * every: "day" — раз в день в at по поясу проекта (по умолчанию 00:05), иначе — раз в минуту или час. Без opts проход пишет impl/.
 * Запись, которую успели изменить, отказывает проверкой — это не сбой; у команды нет обязательных параметров.
 */
extern dec timer(target: Operation, opts?: valueof unknown);

/** Команда вызывается только из других команд. */
extern dec internalCommand(target: Operation);

/**
 * HTTP команды делает impl/: команда есть в Service (матрица, сценарии — как у обычной), но сгенерированного
 * маршрута нет — свой обработчик в mux проекта на том же пути (POST /<агрегаты>/{id}/<команда>), например когда
 * обработчик досчитывает параметры (цены перевозки по станции). Команда с файлом — @file.
 * В OpenAPI — операция с x-impl: true, «Кто может» и описанием из модели.
 *
 * Без аргумента тело запроса и ответ не описаны (их задаёт impl/: файл, свой ответ).
 * С моделью тела — @httpImpl(ChangeDestinationBody): тело запроса — эта модель (JSON), ответ — как у обычной команды:
 * представление агрегата и ETag (обработчик отвечает api.Write<Агрегат>(w, r, svc, actor, id)); клиент TypeScript (api.ts) получает типизированный
 * вызов и хук.
 */
extern dec httpImpl(target: Operation, body?: Model);

/**
 * Фабрика: команда создаёт агрегат своего вида — существующий не нужен (self нет, нет @from).
 * Статус — из @to или to ветки, иначе @initial. Поля — set в @branch / @effect (CEL по input, actor и связям параметров:
 * `@ref(Pet, "pet") petId: string`). opts: { id?: CEL } — id нового агрегата; нет — выдаёт IDs
 * (в сценариях и тестах — «<агрегат в нижнем регистре>-new», например pet-new).
 * creates в ветке фабрики видит self — новый агрегат после set: `creates: #{ aggregate: "Pet", set: #{ ownerId: "self.id" }, ... }`.
 * invokes в ветке фабрики — по связи параметра (@ref на параметре; связей самого агрегата у фабрики нет), when и args видят
 * self после set: `invokes: #[#{ command: "clinic.AssignStaff", when: "has(input.clinicId)", args: #{ staffId: "self.id" } }]`.
 * Вызов — в той же транзакции после записи нового агрегата (self.id — настоящий, и ключ из базы): вызванная команда может
 * сослаться на него; события вызванных — перед событиями нового агрегата. invokesEach у фабрики нет; записи по списку — createsEach.
 * Если агрегат с таким id уже есть — AlreadyExists (HTTP 409). HTTP: POST /<агрегаты> → 201 + Location.
 */
extern dec factory(target: Operation, opts?: valueof unknown);

/** Команда меняет несколько агрегатов в одной транзакции. */
extern dec transactional(target: Operation);

/**
 * Команда создаёт агрегат. opts: { link?, backlink?, copy?, set?, id?, emits? } — emits: события о созданном агрегате;
 * link — поле нового агрегата со ссылкой на этот; backlink — поле этого агрегата, куда записывается id нового
 * (поле-список — дополняется); id — CEL: id нового (например "self.id" — тот же, что у этого агрегата).
 */
extern dec creates(target: Operation, aggregate: Model, state: EnumMember, opts: valueof unknown);

/**
 * Ветка команды. Ветки проверяются сверху вниз, срабатывает первая подходящая.
 * opts: { name?, when?, to, emits, set?: { поле: CEL }, invokes?: "связь.Команда" | [{ command: "связь.Команда", args? }], args?: { параметр: CEL },
 *         invokesEach?: { command: "связь.Команда", when?, args? } (или список таких) — команда каждого из связи @refs или @hasMany; в when
 *           (каким из них) и args — item, текущий агрегат. Короче: invokesEach: "связь.Команда" (без условия и параметров),
 *         creates?: { aggregate, status, link?, backlink?, copy?, set?, id?, emits? },
 *         createsEach?: { aggregate, status, items, when?, link?, copy?, set?, id?, emits? } (или список таких) — по записи на элемент списка }
 * name — имя ветки: адрес для ссылок и mutations.yaml; без имени — статус to, same (статус прежний) или else (без условия).
 * emits — события о самом агрегате, creates.emits — о созданном. Поля события заполняются по имени:
 * <агрегат>Id — ID, иначе поле агрегата после команды (в том числе вычисляемое), иначе параметр команды;
 * у события о самом агрегате @eventField команды — важнее имени.
 * set — формальные эффекты: значения считаются по состоянию ДО команды и записываются в self.
 * Очистить необязательное поле — "null" («нет значения»): set: #{ diagnosisCode: "null" }; у обязательного поля — ошибка.
 * Литерал структуры — по типу поля: attachments: "self.attachments + [{'id': input.fileId, 'name': input.name}]".
 * invokes — команда связанного агрегата (связь поля или @ref-параметра; у фабрики — только @ref-параметра) в той же транзакции; списком — несколько
 * по порядку: invokes: #[#{ command: "appointment.CompleteVisit" }, #{ command: "invoice.CancelInvoice", args: #{ reason: "'приём отменён'" } }].
 * Вызов по условию — when у вызова (по состоянию ДО команды; у фабрики — по новому агрегату после set): независимые «если» не размножают ветки:
 *   invokes: #[#{ command: "pet.RecordVaccination", when: "has(input.vaccineCode)", args: #{ vaccineCode: "input.vaccineCode" } },
 *              #{ command: "invoice.CancelInvoice", when: "has(self.invoiceId)", args: #{ reason: "'приём отменён'" } }]
 * Необязательная связь — когда when ветки или вызова гарантирует значение: has(...) условием через &&.
 * creates по условию — when у creates (тоже по состоянию ДО команды): creates: #{ when: "size(self.serviceCodes) > 0", aggregate: … }.
 * Несколько созданных — списком, по порядку записи, в той же транзакции; у каждого свои when, set, link, backlink, emits:
 *   creates: #[#{ aggregate: "Invoice", … }, #{ when: "has(input.vaccineCode)", aggregate: "Vaccination", … }].
 * Имя у созданного — as: следующие creates ветки читают его (set, id, when): #[#{ as: "newVisit", aggregate: "Visit", … },
 *   #{ aggregate: "Invoice", set: #{ visitId: "newVisit.id" } }]; только созданного раньше и без when (иначе его может не быть).
 * Один вид несколько раз в ветке — у каждого имя (в сценарии then.created: Вид: [ … ] по порядку создания).
 * createsEach — по записи на каждый элемент списка items (параметр, поле-список, связь @refs или @hasMany), по порядку, в той же
 *   транзакции, после записей creates: createsEach: #{ items: "input.lines", when: "item.amount > 0", aggregate: "OrderLine", status: …,
 *   set: #{ orderId: "self.id", amount: "item.amount" } }. item — текущий элемент (в when, set, id); пустой список — ничего не создаётся,
 *   отказ любой записи откатывает команду. В сценарии then.created: OrderLine: [ … ] по порядку. as и backlink — только у creates.
 * @creates на команде вместе с @branch — создаётся в каждой ветке, перед собственными creates ветки.
 */
extern dec branch(target: Operation, opts: valueof unknown);

// ---------- ограничения параметров команды и представления ----------
// У представления — так же: до @guard и @filter. На поле модели или события эти декораторы — ошибка (там они не действуют).
// Проверки ввода — на самом параметре, а не в общем списке @guard: в читаемом виде они рядом с параметром,
// в OpenAPI — ограничения схемы (клиент может проверить до отправки). Нарушение — указанная ошибка модели.
// Проверяются ДО @guard (сначала форма ввода, потом правила бизнеса), по порядку параметров.
// Необязательный параметр проверяется, только если передан.

/** Не пусто: строка — есть символы кроме пробелов по краям (trim), список — есть элементы. */
extern dec nonEmpty(target: ModelProperty, error: Model);
/** Не больше n: число — значение, строка — символов, список — элементов. */
extern dec atMost(target: ModelProperty, n: valueof int64, error: Model);
/** Не меньше n: число — значение, строка — символов, список — элементов. */
extern dec atLeast(target: ModelProperty, n: valueof int64, error: Model);
/** Соответствует регулярному выражению RE2 (целиком — пишите ^…$); у списка строк — каждый элемент. */
extern dec matches(target: ModelProperty, pattern: valueof string, error: Model);
/** Одно из значений (строки или целые); у параметра-перечисления — его значения: @oneOf(#[Actor.Vet, Actor.Nurse], BadRole). */
extern dec oneOf(target: ModelProperty, values: valueof unknown, error: Model);

// ---------- файлы ----------

/**
 * Файл: сведения о нём. Содержимое — в хранилище (resources в profile.yaml), ссылок на скачивание в записи и событиях нет.
 * В записи — сам File или своя модель с ним: model VisitFile { ...File; addedAt: utcDateTime; }. Убранный из записи файл
 * сервис удаляет из хранилища, если его не держит срок хранения. Файл принадлежит одной записи.
 */
@label("файл")
model File {
  @label("файл") fileId: string;
  @label("имя файла") fileName: string;
  @label("вид") contentType: string;

  /** В байтах. */
  @label("размер") size: int64;
}

/**
 * Команда принимает файл вместе с запросом (multipart/form-data): AttachFile(@file(#{ resource: "documents", max: "20MB",
 * types: #["application/pdf"] }) file: File). Маршрут, привязка к записи в транзакции команды и выдача генерируются.
 *   resource — хранилище из resources профиля; у команд они могут быть разными, срок хранения — у каждого свой;
 *   max      — предел: 500KB, 20MB, 1GB (1MB = 1024 × 1024 байт);
 *   types    — принимаемые виды; вид сервис определяет по содержимому, а не по имени;
 *   open     — представление (id записи, fileId), которое решает, кому файл открыть; нет — тому, кто может прочитать запись.
 * В CEL команды и в сценариях файл — четыре параметра: input.fileId, input.fileName, input.contentType, input.size.
 * Отказы — FileTypeNotAllowed, FileEmpty, FileTooLarge: стандартные; своя подпись — @error с тем же именем.
 * У @internalCommand параметр File пишут без @file: такой файл создаёт и привязывает сам сервис (impl/). Открывает его тот, кто может
 * прочитать запись; решает представление — @file(#{ open: "DocWithFile" }), остальное в нём не указывают.
 */
extern dec file(target: ModelProperty, opts: valueof unknown);

// Нормализация строкового параметра ДО всех проверок: дальше (ограничения, @guard, when, set, события) input.<имя> —
// уже нормализованный. Несколько — по порядку записи: @trim @lowerAscii login: string.
/** Убрать пробельные символы по краям (как trim() в CEL). */
extern dec trim(target: ModelProperty);
/** Привести A–Z к нижнему регистру (как lowerAscii() в CEL). */
extern dec lowerAscii(target: ModelProperty);

/** Привести к нижнему регистру по Unicode, кириллица тоже (как lower() в CEL). */
extern dec lower(target: ModelProperty);

// ---------- числа с фиксированной точкой ----------

/**
 * Целое с фиксированной точкой: хранится целое, значение — оно × 10^-n. @scale(2) weightKg: int64 — 650 = 6,50 кг.
 * Поле агрегата, события, проекции или строки сводки, параметр команды или представления; только int64, int32, int16; n — от 1 до 6.
 * Меняется только представление: Go, база, JSON API и CEL работают с целым (в CEL `self.weightKg >= 100` значит 1,00 кг;
 * `weightKg = input.wholeKg * 100`). Читаемый вид показывает «6,50»; OpenAPI и AsyncAPI — integer с x-scale: n.
 * В сценариях — целым (650) или записью с запятой или точкой: "6,50", 6.50, "6.5" (знаков после запятой — не больше n).
 * Сменить или убрать n у существующего поля — несовместимое изменение API (смысл чисел другой); добавить — совместимое.
 * На скалярном типе (`@scale(2) scalar Tons extends int64;`) — у каждого поля этого типа; @scale поля с другим n — ошибка.
 */
extern dec scale(target: ModelProperty | Scalar, n: valueof int32);

/**
 * Единица величины — на скалярном типе поверх целого: `@unit("RUB") @scale(2) scalar Rub extends int64;`, поле — `total: Rub`.
 * Хранение не меняется (то же целое в Go, базе и JSON); OpenAPI и AsyncAPI — x-unit, TypeScript — комментарий типа.
 * В CEL единица проверяется (check, до генерации): сложение, вычитание, сравнение и ветки ?: — только одной единицы,
 * запись в поле — той же единицы; `Rub + Tons`, `Rub < Minutes`, `RUB + USD` — ошибка модели. Сохраняют единицу: ±, унарный
 * минус, умножение на число без единицы, sum() по списку, ?:. Число без единицы (литерал, int64, size()) совместимо с любой.
 * Составные операции (`Tons * PricePerTon`, деление, остаток) дают число без единицы: его можно записать в поле с единицей,
 * правил округления и составных единиц нет. Одно имя единицы — один @scale у всех типов с ним — по эффективному типу:
 * наследник скаляра с единицей (`@scale(2) scalar Cents extends Money`) и @scale поля, события или параметра поверх такого
 * типа сравниваются тоже; нет @scale — целые единицы.
 * Проверяется каждое место записи: @effect, creates.set и copy, аргументы вызовов, @eventField и автоматическое поле
 * события (источник — поле, id, @derived или параметр с тем же именем), @project, поле литерала модели и элемент списка,
 * обе ветви ?: (в том числе необязательная), каждый элемент `x in [..]`, итоги сводки (sum, min, max, avg, median,
 * avgWeighted — в единице значения; вес avgWeighted на неё не влияет; count — число) и ключи сводки.
 */
extern dec unit(target: Scalar, name: valueof string);

/**
 * Целое во весь диапазон int64 (от −9223372036854775808 до 9223372036854775807): на поле, параметре, поле события
 * или на скалярном типе (`@bigint scalar ChipNumber extends int64;` — у каждого поля этого типа); у списка (`int64[]`) —
 * у каждого элемента. Без отметки целое точно до 2^53 (JSON-число): так у денег и счётчиков, которым этого хватает.
 * Меняется представление на границах: HTTP и события — десятичная строка ("9223372036854775807"; OpenAPI и AsyncAPI —
 * type: string, pattern, format: int64-decimal), TypeScript SDK — bigint. Go — int64, база — bigint, как без отметки.
 * В сценариях — целое любой длины без кавычек; check и симулятор считают точно; выход за int64 в check — ошибка
 * вычисления, а Go его не останавливает: запас до предела проверяет модель (@guard до сложения).
 * Только у int64 (свой скаляр поверх int64 — тоже); @scale и @unit — можно. Подробно — docs/int64.md.
 * Добавить или убрать у существующего поля — несовместимое изменение API (число становится строкой).
 */
extern dec bigint(target: ModelProperty | Scalar);

/**
 * Значение параметра команды ставит сервер, а не клиент: SaveScan(@serverSet checksum: string). Поведение команды не меняется —
 * инструменты следят, чтобы клиент не мог его прислать: команда со сгенерированным маршрутом и модель тела @httpImpl(Тело)
 * с таким полем — ошибка. Команде нужен вход без этого параметра: @httpImpl(Тело), свой маршрут (api.routes профиля),
 * сообщение (events.consume) или @internalCommand. В каталоге операций — source: "server". Подробно — docs/operations.md.
 */
extern dec serverSet(target: ModelProperty);

// ---------- представления ----------

/**
 * Интерфейс с представлениями агрегата: именованные выборки только для чтения.
 * Операция — представление: параметры — то, что передаёт клиент; результат — агрегаты целиком (`: Appointment[]`).
 * На операции: @by, @guard (проверка участника до выборки), @filter, @orderBy, @label и описание.
 *
 * В @guard доступны input, actor и связи по параметрам (`@ref(Pet, "pet") petId: string` — в CEL `pet`);
 * self нет. В @filter — self (очередной агрегат), его связи (как в командах: pet.* по self.petId), input, actor.
 * Связи параметров в @filter не видны: там `pet` — связь самого агрегата.
 */
extern dec views(target: Interface, aggregate: Model);

/**
 * Какие агрегаты показывает представление — условие на CEL (bool). Нет @filter — все.
 * Postgres проверяет условие сам (WHERE): сравнения полей, has(self.поле), in [..] и in input.список, startsWith / endsWith /
 * contains, lower() (без учёта регистра, Unicode), ключи набора значений (self.extra.ключ, self.extra[k], k in self.extra),
 * x in self.список (массив, таблица списка, членство), условия по связанному агрегату (ссылка — EXISTS);
 * части без self (input, actor, now, has(input.x)) считает Go и передаёт параметром — так необязательные фильтры
 * `(!has(input.status) || self.status == input.status)` и права `self.vetId == actor.id` работают в базе.
 * Что не переводится (макросы exists/all, функции дат над полями) — проверяет только Go; всё условие целиком всегда
 * проверяется в Go, поэтому результат в памяти и в Postgres одинаковый.
 */
extern dec filter(target: Operation, expr: valueof string);

/**
 * Проекция: результат представления — не агрегат, а модель (`: InvoiceSummary[]`), поля которой считаются CEL
 * по self, его связям (@ref, @refs, @hasMany), input и actor: #{ поле: "CEL", ... }. Структура внутри — литерал
 * словаря по типу поля: `self.payments.map(p, {'method': p.method, 'amount': p.amount})` в поле PaymentLine[].
 * Необязательные поля можно не указывать. Порядок (@orderBy) — по полям агрегата, до проекции.
 * Модель без [] (`: DeliveryCost`) — один результат: расчёт по одной записи. В @filter обязательно условие
 * self.id == input.<параметр>; записи нет или она не проходит @filter — NotFound. В сценарии — then: { result: { поля } }.
 * Считает impl/ — строкой вызов расчёта целиком: @project("installment(self, input.months)") (@externalRule с результатом-моделью).
 */
extern dec project(target: Operation, fields: valueof unknown);

/**
 * Порядок: поля агрегата по возрастанию, "-поле" — по убыванию; необязательное поле — пустые в конце. Последний ключ всегда id.
 * Поле связанной записи — "связь.поле" по ссылке @ref: @orderBy("clinic.name") — по названию филиала записи (нет ссылки —
 * в конце); пока без @page.
 */
extern dec orderBy(target: Operation, ...fields: valueof string[]);

/**
 * Постраничная выдача: не больше size записей за раз (по умолчанию 50), клиент может попросить до max (500).
 * Параметры запроса — after (курсор: после какой записи, из прошлого ответа) и limit; ответ — { items, cursor },
 * cursor пустой — дальше записей нет. Порядок — @orderBy и id; в Postgres — ORDER BY … LIMIT с условием «после курсора».
 * В сценарии: query: { Вид: {…}, by, limit: 2, after: appointment_3 } (after — id последней записи прошлой страницы),
 * then: { ids: [...], more: true } (more — есть ли следующая страница).
 */
extern dec page(target: Operation, size?: valueof int32, max?: valueof int32);

/**
 * Сортировка по выбору клиента (у представления со страницами, @page): поля, по которым можно сортировать —
 * @sortable("issuedAt", "total"). Параметр запроса sort — "total", "-total" (по убыванию), несколько —
 * через запятую; нет — порядок @orderBy; поле не из списка — 400. Последний ключ — всегда id; пустые — в конце.
 * Курсор страницы помнит порядок: с другим sort — 400 («начните с первой страницы»). В сценарии — query: { …, sort: "-total" }.
 */
extern dec sortable(target: Operation, ...fields: valueof string[]);

/**
 * Сводка: представление считает строки по группам (вместо списка агрегатов) — результат — список модели строки:
 * @groupBy("visit.vetId", "q=quarter(self.issuedAt)") @totals(#{ unpaid: "sum(self.total - self.paid)" }) DebtByVet(…): Row[].
 * Ключ — поле агрегата, выражение над записью, её правилами (@rule) и связями (цепочки: visit.vet, ?:), или отрезок даты или
 * момента в поясе проекта: day ("2026-11-30"), month ("2026-11"), year (2026), week (ISO: "2026-W05"), quarter ("2026-Q1").
 * Имя ключа — "имя=выражение"; без него — имя поля, функции или последнего звена. Отбор и права — как у представления.
 * Ключи — поля, итоги — от полей, @filter целиком в SQL — сводка в базе (GROUP BY); иначе отбор — в базе, связи — пачкой,
 * остальное — Go (результат тот же). В сценарии — then: { rows: [{ species: Dog, month: "2026-11", visits: 3 }] }.
 */
extern dec groupBy(target: Operation, ...keys: valueof string[]);

/**
 * Итоги сводки (@groupBy): #{ имя: "count()" | "count(условие)" | "sum(выражение)" | "min(…)" | "max(…)" | "avg(…)"
 * | "median(…)" | "avgWeighted(значение, вес)" } — выражение над записью, правилами и связями (целое): количество, количество
 * по условию, сумма, наименьшее, наибольшее, среднее, медиана, среднее взвешенное (Σ значение × вес / Σ вес). Пустые не
 * считаются; сумма без значений — 0, остальное — пусто (поле строки необязательное). Среднее и медиана — с точностью поля
 * строки (@scale), половина — от нуля; медиана чётного числа значений — среднее двух средних.
 */
extern dec totals(target: Operation, totals: valueof unknown);

/**
 * Счётчик представления: GET <путь представления>/count -> { count } — сколько записей подходит (без страниц),
 * Service.<Вид>Count. В Postgres — count(*) с тем же условием, если оно целиком переводится в SQL, иначе — подсчёт в Go.
 */
extern dec count(target: Operation);

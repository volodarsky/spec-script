// Каталог кодов диагностик — контракт 1.x (docs/compatibility.md, «Коды диагностик»).
// Тест сверяет его с таблицей документации в обе стороны. Новый код — только сюда,
// с описанием в той же таблице; код не меняет смысл в пределах мажорной версии.

                                                                                                                                                                                                    
                                           
// fields — поля диагностики сверх общих (code, source, severity, message, location, scenario, command, state, branch, field).
                                                                                                 

const error = (source        , meaning        )        => ({ source, severity: 'error', meaning });
const warning = (source        , meaning        , fields                    )        => ({ source, severity: 'warning', meaning, ...(fields && { fields }) });
const ANALYSIS = ['aggregate', 'evidence']         ;

// Коды *.execution, *.analysis и model.compile означают сбой самого инструмента:
// входные данные получают собственные коды.
export const CODES = {
  'cli.option': error('cli', 'неизвестная опция, лишний или недостающий аргумент, несовместимые флаги'),

  'profile.invalid': error('profile', '`profile.yaml` не прочитан или не прошёл проверку'),
  'contexts.invalid': error('profile', 'неверный раздел `contexts` в `profile.yaml`'),
  'handlers.unreached': warning('profile', 'обработчик события записан в `handlers`, а подписки на событие (или вызова представления `view`) в коде нет'),
  'handlers.invalid': error('profile', 'неверный или устаревший раздел `handlers` в `profile.yaml`: нет события, команды, поля или файла'),

  'model.compile': error('model', 'сбой сборки модели вне проверок TypeSpec и SpecScript'),
  'model.sample-id': error('model', 'значение в образце модели неверно: id не того вида, момент или сумма с `@scale`'),
  'model.sample': error('model', 'образец статуса нарушает инвариант'),
  'model.remark': warning('model', 'замечание о модели: справочники, ключи наборов значений'),
  'contexts.denied': { ...error('model', 'зависимость между бизнес-контекстами не разрешена картой `contexts`'), fields: ['from', 'to', 'action', 'path'] },

  'scenario.directory': error('scenario', 'не прочитан каталог `spec`'),
  'scenario.load': error('scenario', 'не прочитан файл сценариев'),
  'scenario.yaml': error('scenario', 'синтаксическая ошибка YAML'),
  'scenario.structure': error('scenario', 'неизвестный ключ, неверная форма или противоречивые ожидания'),
  'scenario.integer': error('scenario', 'целое вне точного диапазона сценария'),
  'scenario.moment': error('scenario', 'момент `at` (или строка `examples`, шаг) не в форме RFC 3339 с поясом: ошибка всегда (1.17; до 1.17 у операции без часов — предупреждение); перевод — `specscript migrate strict`'),
  'scenario.http-input': error('scenario', 'вход сценария HTTP примет иначе, чем прямой вызов: нет обязательного поля тела — 400 InvalidInput до сервиса'),
  'scenario.http-role': warning('scenario', 'роль сценария не принимается по HTTP (ни одна операция её не разрешает): в режиме HTTP сценарий проверяется прямым вызовом'),
  'scenario.fixture': error('scenario', 'ошибка в `fixtures` или `given.use`'),
  'scenario.example': error('scenario', 'ошибка в таблице `examples`'),
  'scenario.duplicate': error('scenario', 'id сценария повторяется'),
  'scenario.anchor': error('scenario', 'якорь в читаемом виде совпадает с другим сценарием'),
  'scenario.test-name': error('scenario', 'имя Go-теста совпадает с другим сценарием'),
  'scenario.section': error('scenario', 'нет раздела, указанного в `section`'),
  'scenario.command': error('scenario', 'нет команды из `when`'),
  'scenario.view': error('scenario', 'нет представления из `query`'),
  'scenario.read': error('scenario', 'нет агрегата из `read`'),
  'scenario.evaluation': error('scenario', 'ошибка вычисления выражения при исполнении сценария'),
  'scenario.check': error('scenario', 'результат сценария не совпал с `then` или нарушил правило модели'),
  'properties.invalid': error('scenario', '`spec/properties.yaml` не читается: форма записи, повтор, имя или тип в условии свойства'),
  'check.execution': error('scenario', 'сбой проверки сценариев'),
  'check.generator': error('cli', 'сбой генератора Go при сухом прогоне check — ошибка инструментов'),
  'scenario.generator': error('scenario', 'генерация тестов Go из сценариев отказала, а проверка сценариев — нет'),

  'coverage.undecided': warning('coverage', 'ячейка «состояние × команда» не решена'),
  'coverage.cell': warning('coverage', 'решённая ячейка без сценария'),
  'coverage.branch': warning('coverage', 'ветка команды без сценария'),
  'coverage.factory': warning('coverage', 'создание без сценария'),
  'coverage.view': warning('coverage', 'представление или его отказ без сценария'),
  'coverage.read': warning('coverage', 'чтение агрегата или его отказ без сценария'),
  'coverage.notification': warning('coverage', 'уведомление или его снятие без сценария'),
  'coverage.effect': warning('coverage', 'эффект агента (`impl/`) не проверен сценариями: вопрос человеку'),
  'coverage.strict': error('coverage', '`--strict`: остались вопросы или пробелы покрытия'),

  'quality.baseline': error('quality', 'не удалось прочитать отчёт для сравнения'),
  'quality.failed': { ...error('quality', 'проверка кода не пройдена'), fields: ['tool', 'rule'] },
  'quality.missing': warning('quality', 'для проверки не хватает инструмента или зависимости', ['tool']),
  'quality.regression': warning('quality', 'измерение выросло больше согласованного порога', ['field']),
  'quality.required': { ...error('quality', 'обязательная проверка недоступна'), fields: ['tool'] },
  'lint.exception': { ...warning('lint', 'исключение в `lint.yaml` больше не нужно: такого замечания нет'), fields: ['id'] },
  'lint.exceptions': error('lint', '`lint.yaml` не читается: нужен список `{ id, why }`'),
  'lint.label': { ...warning('lint', 'нет подписи `@label`'), fields: ['id'] },
  'lint.open-view': { ...warning('lint', 'представление показывает записи, которые чтение по id этой роли закрывает'), fields: ['id'] },
  'lint.redundant-forbidden': { ...warning('lint', '`@forbidden` повторяет отказ по умолчанию (`@otherwise`)'), fields: ['id'] },
  'lint.redundant-guard': { ...warning('lint', 'проверка не может отказать после предыдущих'), fields: ['id'] },
  'lint.repeated-condition': { ...warning('lint', 'условие повторяется в нескольких местах'), fields: ['id'] },
  'lint.server-param': { ...warning('lint', 'по имени параметр ставит сервер, а присылает его клиент'), fields: ['id'] },
  'lint.unshown-refusal': { ...warning('lint', '`--scenarios`: отказ не показан ни одним сценарием'), fields: ['id'] },

  'format.input': error('format', 'файл нельзя форматировать: вне модели проекта или данные изменились бы'),
  'format.model': error('format', 'после форматирования изменился IR модели'),
  'format.required': error('format', '`--check`: файл требует форматирования'),
  'format.failed': error('format', 'сбой форматирования'),

  'diff.base': error('review', 'нет ревизии, снимка модели или снимок не читается'),
  'explain.target': error('review', 'нет команды `Агрегат.Команда`'),
  'explain.scenario': error('review', 'замер в сценарии невозможен: сценарий не выполняет команду, у неё нет маршрута HTTP, хранение не Postgres или Go устарел'),
  'explain.baseline': error('review', '`--was`: отчёт не читается или замеры несопоставимы — другая команда, сценарий, входы или ответ'),
  'explain.cost-grew': error('review', '`--was`: запросов SQL у команды или остального запроса стало больше, чем в прежнем замере'),
  'impact.target': error('review', 'нет такого поля, правила, команды или колонки'),
  'diff.meaning': warning('review', 'значение поля вычисляется иначе, а его тип прежний: по таблице и API изменения не видно'),
  'diff.analysis': error('review', 'сбой `diff`'),
  'explain.analysis': error('review', 'сбой `explain`'),
  'impact.analysis': error('review', 'сбой `impact`'),
  'contexts.analysis': error('review', 'сбой `contexts`'),

  'routes.absent': warning('profile', 'маршрут проекта объявлен (`api.routes` или `@httpImpl`), а в рукописном Go его нет'),
  'routes.strict': error('profile', '`check --strict`: есть незаписанный маршрут проекта или записанный в `api.routes`, которого в коде нет'),
  'routes.undeclared': warning('profile', 'рукописный Go регистрирует маршрут, которого нет в `api.routes`: какую команду он выполняет, не сказано'),
  'routes.mismatch': error('model', '`routes`: команда другого сервиса не примет это событие'),
  'routes.unchecked': error('model', '`routes`: контракт не прочитан целиком, маршрут не проверен'),
  'routes.was-unchecked': warning('model', '`routes --was`: прежний контракт не прочитан целиком, порядок обновления не проверен'),

  'parity.mismatch': error('parity', 'симулятор и Go разошлись'),
  'parity.trace': error('parity', 'результат симулятора и Go одинаков, а ход исполнения — нет (--trace)'),
  'parity.incomplete': warning('parity', '`--all`: слой не запускался, его среда недоступна или проверено не всё'),
  'parity.strict': error('parity', '`--all --strict`: обязательный слой проверен не полностью'),
  'parity.replay': error('parity', 'файл повтора не читается или не подходит к модели и стенду'),
  'parity.snapshot': error('parity', '`out/model.ir.json` или сгенерированный Go (zz_generation.json) не соответствует модели: нужна генерация'),
  'parity.execution': error('parity', 'сбой сравнения'),

  'mutate.survived': warning('mutate', 'мутация не обнаружена ни сценарием, ни тестом и не записана эквивалентной в `mutations.yaml`'),
  'mutate.exception': warning('mutate', 'исключение в `mutations.yaml` больше не нужно: мутация обнаруживается или её нет'),
  'mutate.exceptions': error('mutate', '`mutations.yaml` не читается: нужен список `equivalent` из `{ id, why }`'),
  'mutate.baseline': error('mutate', 'без мутаций не проходят сценарии или `go test`'),
  'mutate.environment': error('mutate', 'сбой при проверке мутации'),
  'mutate.strict': error('mutate', '`--strict`: выжили мутации, которых нет в `mutations.yaml`'),

  'explore.finding': error('explore', 'найден вход, на котором нарушена гарантия модели (инвариант, постусловие, «не решено», ошибка вычисления)'),
  'explore.limit': warning('explore', 'достигнут предел времени поиска (`--time-limit`): часть действий сценариев не проверена'),
  'properties.given': error('explore', 'согласованное свойство (`spec/properties.yaml`) нарушено уже в исходных данных сценария'),
  'properties.unchecked': error('explore', 'согласованное свойство ни разу не проверено: нет сценария с такими записями и связями'),
  'explore.replay': error('explore', 'файл повтора не читается или не подходит к модели'),
  'explore.snapshot': error('explore', 'сгенерированный Go (zz_generation.json) не соответствует модели: для `--go` нужна генерация'),
  'explore.execution': error('explore', 'сбой поиска'),

  'e2e.failed': error('e2e', 'поведение запущенного сервиса не совпало с ожиданием сценария'),
  'e2e.environment': error('e2e', 'сбой прогона: не собрался или не запустился стенд, нет ответа сервера, не убраны ресурсы'),
  'e2e.incomplete': warning('e2e', 'сценарий проверен не полностью: часть шагов или ожиданий осталась вне сети'),
  'e2e.strict': error('e2e', '`--strict`: обязательные сценарии проверены не полностью или не выполнены'),
  'e2e.required': error('e2e', 'операция из `e2e.required` профиля на обязательном слое не проверена или проверена не полностью'),
  'e2e.emptySelection': error('e2e', 'среди выбранных сценариев нет ни одного, который можно выполнить в этих условиях'),
  'e2e.uncovered': warning('e2e', '`--affected`: у изменённой операции или проверки нет сценария, который её подтвердит'),
  'e2e.staleTests': error('e2e', 'тесты Go сгенерированы из других сценариев — нужна генерация (e2e --tests)'),
  'e2e.services': error('e2e', '`--services`: файл с сервисами и сценариями не прочитан или не подходит проектам'),
  'e2e.snapshot': error('e2e', 'сгенерированный Go (zz_generation.json) не соответствует модели — нужна генерация; или отчёт прогона снят с другой модели, сценариев или кода'),

  'doctor.mismatch': error('doctor', 'версии, сгенерированное, миграции или отчёт не сходятся; что именно — `field`, полный список — `result.items`'),
  'doctor.unknown': warning('doctor', 'сверить не удалось: сведений нет'),
  'doctor.plugin': warning('doctor', 'плагин Claude Code — другой версии, чем инструменты проекта, или загружена не установленная версия'),
  'doctor.execution': error('doctor', 'сбой самой сверки'),
  'upgrade.failed': error('doctor', 'шаг пробного обновления не прошёл; какой — `field`, подробности — `result.steps`'),
  'upgrade.decision': warning('doctor', 'пробное обновление: шаг требует решения человека (вопрос `migrate`, несовместимость в `evolve`)'),
  'upgrade.execution': error('doctor', 'сбой самого пробного обновления'),
  'migrate.question': warning('migrate', 'значение старой формы не переводится автоматически: вопрос человеку (`--write` ничего не пишет)'),
  'migrate.write': error('migrate', '`--write`: ничего не записано — есть вопросы или проверка перехода не пройдена'),
  'migrate.transition': error('migrate', 'проверка перехода не пройдена: после правки `check` не проходит'),

  'analysis.forbidden': warning('analysis', 'состояние одновременно в `@from` и `@forbidden`', ANALYSIS),
  'analysis.guards': warning('analysis', 'проверки команды несовместимы', ANALYSIS),
  'analysis.no-branch': warning('analysis', 'ни одна ветка не подходит при допустимых входах', ANALYSIS),
  'analysis.shadowed': warning('analysis', 'ветка всегда перекрыта предыдущими', ANALYSIS),
  'analysis.branch': warning('analysis', 'ветка невозможна с учётом проверок', ANALYSIS),
  'analysis.unreachable': warning('analysis', 'состояние недостижимо из состояний создания', ANALYSIS),
  'analysis.dead-end': warning('analysis', 'из неконечного состояния нет перехода', ANALYSIS),
  'analysis.closed-cycle': warning('analysis', 'из группы состояний нет выхода в конечное', ANALYSIS),
  'analysis.invariants': warning('analysis', 'условия команды или ветки противоречат гарантиям записи', ANALYSIS),
  'analysis.unpublished': warning('analysis', 'событие публикуют только невозможные ветки', ANALYSIS),
  'analysis.action-without-read': warning('analysis', 'роль выполняет команду над записью, которую не может прочитать по id', ANALYSIS),
  'analysis.execution': error('analysis', 'сбой анализа'),
}                                         ;

                                      

// Коды компилятора TypeSpec, в том числе `specscript/model`, передаются как есть.
                                      
                                                                  
export const compilerCode = (code        ) => code                ;

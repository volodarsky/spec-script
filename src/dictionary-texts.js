// Описания того, что @dictionary добавляет сам: поля, команды, представление, статус, ошибки (#5).
// Описания команд, представления и ошибок ir.ts кладёт в IR (на русском). Описания полей — только для читаемого вида:
// в IR они сменили бы COMMENT ON колонок и потребовали бы миграции.

                                                                                                                                                            
export const DICTIONARY_TEXTS                             = {
  ru: {
    create: 'Добавить значение справочника: код задаётся один раз и не меняется.',
    update: 'Изменить значение справочника (название, порядок, описание, даты действия, свои поля) — и действующее, и недействующее.',
    active: 'Включить или отключить значение справочника (active: да — действует).',
    list: 'Все значения справочника — по порядку, затем по коду.',
    period: 'У значения справочника «действует по» раньше, чем «действует с».',
    code: 'Код значения справочника не подходит под формат.',
    status: 'Действует ли значение справочника.',
    fields: {
      id: 'Код значения (`code` в командах): задаётся при добавлении и не меняется.', status: 'Действует ли значение: меняет команда с параметром `active`.',
      title: 'Название значения для людей.', sortOrder: 'Место в списке: меньшее число — выше, при равных — по коду.',
      description: 'Пояснение к значению.', validFrom: 'Первый день действия; не задан — без ограничения.', validTo: 'Последний день действия; не задан — без ограничения.',
    },
  },
  en: {
    create: 'Add a dictionary value: the code is set once and never changes.',
    update: 'Change a dictionary value (title, order, description, validity dates, own fields), active or not.',
    active: 'Turn a dictionary value on or off (active: true means in use).',
    list: 'All dictionary values, by order, then by code.',
    period: 'The dictionary value has “valid to” earlier than “valid from”.',
    code: 'The dictionary value code does not match the format.',
    status: 'Whether the dictionary value is in use.',
    fields: {
      id: 'Value code (`code` in commands): set when the value is added, never changes.', status: 'Whether the value is in use: changed by the command with the `active` parameter.',
      title: 'Human-readable title.', sortOrder: 'Position in the list: lower numbers come first, ties go by code.',
      description: 'Explanation of the value.', validFrom: 'First day of validity; no limit if not set.', validTo: 'Last day of validity; no limit if not set.',
    },
  },
};

// Описания модели для чтения: из проекта, иначе — встроенные на языке проекта. Текст проекта всегда важнее.
export function readingDocs(ir     , lang = 'ru')                         {
  const own                         = ir.docs ?? {}, ru = DICTIONARY_TEXTS.ru, t = lang === 'ru' ? ru : DICTIONARY_TEXTS.en;
  const out = { ...own };
  // в IR — русский текст инструментов или текст проекта: первый заменяется языком проекта
  const put = (key        , builtin        , text        ) => { if (out[key] === undefined || out[key] === builtin) out[key] = text; };
  for (const [n, a] of Object.entries     (ir.aggregates)) {
    if (!a.dictionary) continue;
    for (const f of Object.keys(ru.fields)) put(`${n}.${f}`, ru.fields[f], t.fields[f]);
    put(`${n}Status`, ru.status, t.status);
    if (a.commands[`Create${n}`]?.standard) put(`${n}.Create${n}`, ru.create, t.create);
    if (a.commands[`Update${n}`]?.standard) put(`${n}.Update${n}`, ru.update, t.update);
    if (a.commands[`Set${n}Active`]?.standard) put(`${n}.Set${n}Active`, ru.active, t.active);
    if (a.views?.[`${n}List`]?.standard) put(`${n}.${n}List`, ru.list, t.list);
  }
  if (out.DictionaryPeriodInvalid) put('DictionaryPeriodInvalid', ru.period, t.period);
  if (out.DictionaryCodeInvalid) put('DictionaryCodeInvalid', ru.code, t.code);
  return out;
}

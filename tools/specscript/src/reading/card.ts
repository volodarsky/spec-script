// Карточка сценария (1.9.0, D05–D06): рассказ, причина отказа, ожидания, расчёты и сравнение с соседним примером —
// одна структура для Markdown и HTML. Текст строится из типов, источников и правил модели, а не из названий:
// глагол — только из проверенного словаря, иначе нейтрально «выбирает действие „…“»; суммы — по объявленной единице;
// причина — @label/описание ошибки, проверки модели, дающие этот код, без утверждения, какая сработала.

import { InputError } from '../diagnostics.ts';
import { errorLabelOf, labelOf, moneyLabel, shownValue, isMoney, words, type ShowOptions } from '../labels.ts';
import { recordFacts, targetOf, scenarioId, valuesFacts, tableOf, rowModelOf, listTable, normalized, derivedType, type Fact, type Table } from './facts.ts';
import { celText } from '../cel-text.ts';
import { commandDependencies } from '../dependencies.ts';
import { eventFieldSources } from '../events.ts';
import { commandLets } from '../lets.ts';
import { BUILTIN_ERRORS, givenIds, thenIds, type Dict } from '../lib.ts';
import type { Book, ScenarioPage } from './book.ts';

// ответ расчёта impl/ (given.rules): поля модели результата с подписями; вложенное — в скобках
const calcText = (ir: any, name: string, v: Dict): string => {
  const struct = (model: string | undefined, d: Dict): string => Object.entries(d).filter(([, x]) => x !== null).map(([k, x]) => {
    const f = ir.types?.[model ?? '']?.[k];
    return `${moneyLabel(labelOf(ir, `${model}.${k}`, k), f)}: ${value(f, x)}`;
  }).join('; ');
  const value = (f: any, x: unknown): string => Array.isArray(x) && f?.of?.type === 'model' ? (x.length ? x.map(y => `(${struct(f.of.model, y as Dict)})`).join(', ') : shownValue(ir, f, x))
    : f?.type === 'model' && x && typeof x === 'object' ? `(${struct(f.model, x as Dict)})` : shownValue(ir, f, x);
  return struct(ir.rules?.[name]?.result, v);
};

// что проверяется у then.events (R62): общий текст карточки, Markdown и схемы
export const EVENTS_CHECKED = 'Проверяются имена и количество событий; поля одноимённых событий сопоставляются по их порядку. Общая очерёдность разных событий не проверяется.';
// eventsInOrder (F02): порядок — как опубликованы (outbox)
export const EVENTS_ORDERED = 'Проверяются имена, количество и порядок событий — как они опубликованы; поля одноимённых событий сопоставляются по их порядку.';

// ссылка на объект книги или модели: ключ из кода, адрес — у каждого формата свой (refs.ts)
export type Ref = { kind: 'scenario' | 'operation' | 'aggregate' | 'error' | 'event' | 'rule' | 'read'; key: string };
export type Row = { label: string; value: string; note?: string; ref?: Ref; table?: Table };
export type Part = { title: string; rows?: Row[]; table?: Table; text?: string; ref?: Ref };
export type Condition = { md: string; cel: string; error: string };   // md — текст условия (celText, ссылки — на model.md)
export type Card = {
  page: ScenarioPage;
  success: boolean;
  aggregate: { label: string; code: string };
  operation: { label: string; code: string; ref: Ref };
  actor: string;
  lead: string[];                                       // рассказ: ситуация, действие, ожидание
  // events — события в записи сценария (два и больше: отдельной цепочкой под схемой); общая очерёдность не проверяется (R62)
  // ordered — then.eventsInOrder (F02): порядок событий проверяется
  flow: { before: [string, string]; action: [string, string]; after: [string, string]; events?: string[]; ordered?: true };
  context: string[];                                    // время (с поясом), участник, цель, страница
  params: Row[];                                        // параметры действия (подписи — модели)
  situation: Row[];                                     // значения цели, которые читает операция, с источником
  numbers: Row[];                                       // расчёт: введённое, принятое (событие), разница
  compare: { ref: Ref; title: string; success: boolean; text: string; also: string[] }[];
  why?: string;
  reason?: { label: string; code: string; doc?: string; checks: Condition[]; hidden?: boolean };
  given: Part[];                                        // исходные условия по записям
  expect: Part[];                                       // ожидания по порядку
  related: ScenarioPage[];                              // другие примеры той же операции
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Проверенный словарь глаголов (ru): инфинитив первого слова подписи действия -> 3-е лицо. Только эти формы;
// остальное — «выбирает действие „…“» (произвольное название не склоняется).
const VERBS: Record<string, string> = {
  Принять: 'принимает', Отменить: 'отменяет', Перенести: 'переносит', Зарегистрировать: 'регистрирует', Начать: 'начинает',
  Изменить: 'меняет', Добавить: 'добавляет', Сделать: 'делает', Открыть: 'открывает', Записаться: 'записывается', Завести: 'заводит',
  Записать: 'записывает', Назначить: 'назначает', Вернуть: 'возвращает', Отметить: 'отмечает', Завершить: 'завершает',
  Подтвердить: 'подтверждает', Закрыть: 'закрывает', Выставить: 'выставляет', Создать: 'создаёт', Удалить: 'удаляет',
  Снять: 'снимает', Уволить: 'увольняет', Восстановить: 'восстанавливает', Оформить: 'оформляет', Выдать: 'выдаёт',
};
export function actionSentence(actor: string, action: string, failed: boolean, lang = 'ru'): string {
  const [verb, ...tail] = action.split(' ');
  if (lang !== 'ru' || !VERBS[verb] || action.includes(':') || !tail.length)
    return lang === 'ru' ? `${actor} ${failed ? 'пытается выполнить' : 'выбирает'} действие «${action}»` : `${actor} ${failed ? 'tries' : 'chooses'} action “${action}”`;
  return [actor, failed ? `пытается ${verb.toLowerCase()}` : VERBS[verb], ...tail].join(' ');
}

const BUILTIN_TEXT: Record<string, string> = {
  NotFound: 'запись не найдена', InvalidInput: 'ошибка ввода', AlreadyExists: 'запись уже существует', ActorNotAllowed: 'действие недоступно для этой роли',
  Conflict: 'запись изменилась', PreconditionFailed: 'версия записи не совпала', Unauthenticated: 'нет входа', IdempotencyKeyReused: 'ключ запроса уже использован с другими данными', OperationDisabled: 'команда отключена настройкой', NoWorkCalendar: 'нет рабочего календаря',
};
// название отказа: @label, иначе описание (/** */), словарь встроенных ошибок, в крайнем случае код
export function errorText(ir: any, code: string): { label: string; doc?: string; named: boolean } {
  const label = errorLabelOf(ir, code) ?? BUILTIN_TEXT[code];
  const doc = ir.docs?.[code];
  return { label: label ?? doc ?? code, ...(doc && label && doc !== label ? { doc } : {}), named: !!(label ?? doc) };
}
// подпись параметра: @label параметра, иначе агрегат ссылки (@ref), иначе поле агрегата с тем же именем, иначе имя
export function paramLabel(ir: any, agg: string, op: string, p: string, def: any): string {
  const own = ir.labels?.[`${agg}.${op}.${p}`];
  if (own) return own;
  const rel = Object.values<any>(def?.relations ?? {}).find(r => r.param === p);
  if (rel) return labelOf(ir, rel.aggregate, rel.aggregate);
  return labelOf(ir, `${agg}.${p}`, p);
}

export function buildCard(book: Book, page: ScenarioPage): Card {
  const ir: any = book.ir, o: ShowOptions = { timezone: book.project.timezone, lang: book.project.lang }, W = words(o.lang);
  if (!page.aggregate) {   // переименовали команду, а сценарий прежний
    const what = page.kind === 'command' ? 'команды' : page.kind === 'query' ? 'представления' : 'вида';
    throw new InputError({ code: `scenario.${page.kind === 'query' ? 'view' : page.kind}`, source: 'scenario', severity: 'error', scenario: page.id, message: `${page.path}: ${page.id}: в модели нет ${what} ${page.kind === 'read' ? page.key.replace(/\.read$/, '') : page.operation}` });
  }
  const sc: any = page.scenario, agg = page.aggregate, a = ir.aggregates[agg];
  const opDef: any = page.kind === 'command' ? a.commands[page.operation] : page.kind === 'query' ? a.views?.[page.operation] : a.read ?? {};
  const aggLabel = labelOf(ir, agg, agg);
  const opLabel = page.kind === 'read' ? (o.lang === 'ru' ? 'Открыть по id' : 'Open by id') : labelOf(ir, `${agg}.${page.operation}`, page.operation);
  const actorLabel = labelOf(ir, `Actor.${page.actor}`, page.actor) + (page.as ? ` ${page.as}` : '');
  const success = !page.error;
  const opRef: Ref = page.kind === 'read' ? { kind: 'read', key: agg } : { kind: 'operation', key: `${agg}.${page.operation}` };
  const status = (s: unknown) => (s === undefined ? '' : shownValue(ir, a.fields[a.stateField], s, o));
  const show = (ty: any, v: unknown) => shownValue(ir, ty, v, o);

  // ---- цель и её значения ----
  const target = targetOf(ir, page);
  const tf = target ? recordFacts(ir, agg, target.record) : undefined;
  const reads = page.kind === 'command' ? commandDependencies(opDef).paths : new Set<string>();
  const used = (f: Fact) => reads.has(`self.${f.name}`) && f.name !== a.stateField && f.name !== 'id';
  const factRow = (f: Fact): Row => {
    const note = f.origin === 'calculated' ? `расчёт: ${celText(f.formula!, { ir, agg })}` : f.origin === 'sample' ? (f.sample === 'base' ? 'из образца модели' : `из образца статуса «${status(f.sample)}»`)
      : f.origin === 'default' ? 'значение по умолчанию' : '';
    const table = listTable(ir, f.type, f.value, o);
    return { label: cap(f.label), value: f.absent ? W.none : show(f.type, f.value), ...(note ? { note } : {}), ...(table ? { table } : {}) };
  };
  const situation = tf ? tf.facts.filter(used).map(factRow) : [];

  // ---- параметры ----
  const paramTypes = opDef?.params ?? {};
  const args: Dict = page.kind === 'command' ? sc.when.args : page.kind === 'query' ? sc.query.args : {};
  const params = valuesFacts(ir, `${agg}.${page.operation}`, args, paramTypes, 'input').map(f => ({ label: cap(moneyLabel(paramLabel(ir, agg, page.operation, f.name, opDef), f.type)), value: f.absent ? W.none : show(f.type, f.value) }));

  // ---- рассказ ----
  const lead: string[] = [];
  if (target) lead.push(`${aggLabel} ${target.id}: ${status(target.record[a.stateField] ?? tf!.state[a.stateField])}.`);
  if (page.kind === 'command') {
    lead.push(actionSentence(cap(actorLabel), opLabel, !success, o.lang) + '.');
  } else if (page.kind === 'read') {
    lead.push(`${cap(actorLabel)} ${success ? 'открывает' : 'пытается открыть'} запись «${aggLabel}» ${sc.read.id}.`);
  } else {
    const what = sc.query.count ? 'число записей' : opDef?.summary ? 'сводку' : opDef?.single ? 'результат' : 'список';
    lead.push(`${cap(actorLabel)} запрашивает ${what} «${opLabel}».`);
  }
  if (params.length && params.length <= 3) lead.push(cap(params.map(p => `${p.label[0].toLowerCase() + p.label.slice(1)}: ${p.value}`).join('; ')) + '.');
  lead.push(success ? (page.kind === 'command' ? 'Ожидается успех.' : page.kind === 'read' ? 'Ожидается, что запись доступна.' : 'Ожидается результат ниже.')
    : `Ожидается отказ: ${cap(errorText(ir, page.error!).label).replace(/\.$/, '')}.`);

  // ---- ход: до -> действие -> ожидается ----
  const thenState: Dict[] = success && page.kind === 'command' ? (sc.then.states?.[agg] ?? []) : [];
  // строка then — по явному id, иначе запись given с тем же индексом (thenIds — как check и Go); on выбирает цель, но не
  // перенумеровывает then (R61). Нет строки про цель — статус после не дорисовывается
  const refsOf = (t: string, list: Dict[]) => thenIds(ir, sc.given, t, list).map(x => (x === undefined || x === '' ? undefined : String(scenarioId(ir, t, x))));
  const thenRefs = refsOf(agg, thenState);
  const after = target ? thenState[thenRefs.indexOf(target.id)] : undefined;
  const made = success && page.kind === 'command' ? (sc.then.created ?? []).filter((c: any) => c.type === agg) : [];
  const endStatus = after?.[a.stateField] ?? (opDef?.factory && made.length === 1 ? made[0].data[a.stateField] : undefined);
  // статус после не проверяется — только известный эффект: созданные, события, изменённые поля (без придуманного статуса)
  const known = () => {
    const created = (sc.then.created ?? []).length, events = (sc.then.events ?? []).map((e: any) => labelOf(ir, e.name, e.name));
    // «изменено» — только при известном отличии от записи given (явное значение, образец, умолчание), иначе «проверяются поля»
    const givenRefs = givenIds(ir, sc.given, agg).map(x => String(scenarioId(ir, agg, x))), types = typesOf(ir, agg);
    const same = (k: string, x: unknown, y: unknown) => JSON.stringify(normalized(types[k], x ?? null)) === JSON.stringify(normalized(types[k], y ?? null));
    const changed: string[] = [], checked: string[] = [];
    thenState.forEach((d, i) => {
      const gi = thenRefs[i] === undefined ? -1 : givenRefs.indexOf(thenRefs[i]!);
      const before = gi >= 0 ? recordFacts(ir, agg, sc.given[agg][gi]).state : undefined;
      for (const k of Object.keys(d).filter(k => k !== 'id')) (before && !same(k, before[k], d[k]) ? changed : checked).push(labelOf(ir, `${agg}.${k}`, k).toLowerCase());
    });
    const removed = (sc.then.deleted ?? []).length;
    return created ? `создано записей: ${created}` : removed ? (removed === 1 ? 'запись удалена' : `удалено записей: ${removed}`) : events.length ? `события: ${events.join(', ')}` : changed.length ? `изменено: ${[...new Set(changed)].join(', ')}`
      : checked.length ? `проверяются поля: ${[...new Set(checked)].join(', ')}` : page.written.includes('events') ? 'событий нет' : 'успех';
  };
  const flow: Card['flow'] = {
    before: target && page.kind === 'command' ? ['До действия', status(target.record[a.stateField] ?? tf!.state[a.stateField])] : ['Кто', cap(actorLabel)],
    // чтение — какая запись; запрос — какая выборка; команда — какое действие
    action: page.kind === 'read' ? ['Запись', `${aggLabel} ${sc.read.id}`] : [page.kind === 'query' ? 'Выборка' : opDef?.factory ? 'Создание' : 'Действие', opLabel],
    after: !success ? ['Ожидается отказ', errorText(ir, page.error!).label]   // как в причине: @label, описание, словарь, код
      : opDef?.factory ? ['Новая запись', endStatus !== undefined ? status(endStatus) : made.length ? 'создана' : known()]
      : endStatus !== undefined ? ['Ожидается', status(endStatus)]
      : page.kind === 'query' ? ['Ожидается', 'count' in sc.then ? `записей: ${sc.then.count}` : sc.then.result ? 'один результат' : `строк: ${(sc.then.ids ?? sc.then.items ?? sc.then.rows ?? []).length}`]
      : page.kind === 'read' ? ['Доступно', Object.keys(sc.then.fields ?? {}).length ? `поля: ${Object.keys(sc.then.fields).map(k => labelOf(ir, `${agg}.${k}`, k).toLowerCase()).join(', ')}` : 'запись'] : ['Ожидается', known()],
    ...(success && (sc.then.events ?? []).length > 1 ? { events: sc.then.events.map((e: any) => labelOf(ir, e.name, e.name)), ...(sc.then.eventsInOrder ? { ordered: true as const } : {}) } : {}),
  };

  // ---- контекст ----
  const context: string[] = [];
  if (page.at) context.push(`Время действия: ${show({ type: 'utcDateTime' }, normalized({ type: 'utcDateTime' }, page.at))} (${book.project.timezone}; записано: ${page.at})`);
  if (page.as) context.push(`Участник: ${page.as}`);
  // id цели в сценарии не задан — он из образца модели (не переносится из соседнего примера)
  if (target && target.record.id === undefined) context.push(`Id записи «${aggLabel}» в сценарии не задан: ${target.id} — из образца модели`);
  if (target?.byDefault) context.push(`Цель — первая запись «${aggLabel}» в исходных данных (${target.id}): других не указано (on)`);
  if (page.on) context.push(`Цель: ${page.on}`);
  if (page.kind === 'query') {
    const q = sc.query;
    if (q.sort) context.push(`Порядок: ${q.sort}`);
    if (q.limit !== undefined) context.push(`Не больше ${q.limit} записей`);
    if (q.after !== undefined) context.push(`После записи ${q.after}`);
  }

  // ---- исходные условия ----
  const given: Part[] = [];
  for (const [t, list] of Object.entries<Dict[]>(sc.given)) {
    if (!ir.aggregates[t]) continue;
    list.forEach((d, i) => {
      const f = recordFacts(ir, t, d);
      const isTarget = target && t === target.type && i === target.index;
      given.push({ title: `${labelOf(ir, t, t)}${f.state.id !== undefined ? ' ' + f.state.id : ''}${isTarget ? ' — цель действия' : ''}`,
        rows: f.facts.filter(x => x.explicit).map(factRow),
        text: isTarget && situation.length ? 'Остальные поля — из образца модели; значения, которые читает действие, — выше.' : 'Остальные поля — из образца модели.' });
    });
  }
  if (sc.rules) given.push({ title: 'Внешние правила (ответ задан в сценарии, не реальный ответ сервиса)',
    rows: Object.entries<any>(sc.rules).map(([r, v]) => ({ label: cap(labelOf(ir, `rule.${r}`, r)), value: v === true ? 'выполнено' : v === false ? 'не выполнено' : calcText(ir, r, v) })) });

  // ---- ожидания ----
  const expect: Part[] = [];
  const recordRows = (t: string, d: Dict, types: Record<string, any>) => valuesFacts(ir, t, d, types, 'then').map(f => {
    const table = listTable(ir, f.type, f.value, o);
    return { label: cap(f.label), value: f.absent ? W.none : show(f.type, f.value), ...(table ? { table } : {}) };
  });
  let reason: Card['reason'];
  if (!success) {
    const { label, doc } = errorText(ir, page.error!);
    reason = { label, code: page.error!, ...(doc ? { doc } : {}), checks: checksFor(ir, page, opDef, page.error!), ...(page.kind === 'read' ? { hidden: true } : {}) };
  } else if (page.kind === 'command') {
    // заголовок — id записи, которую проверяет строка (явный или по индексу в given), и отметка цели (R61)
    for (const [t, list] of Object.entries<Dict[]>(sc.then.states ?? {})) {
      const refs = refsOf(t, list);
      list.forEach((d, i) => expect.push({ title: `${labelOf(ir, t, t)}${refs[i] !== undefined ? ' ' + refs[i] : ''}${target && t === target.type && refs[i] === target.id ? ' (цель действия)' : ''} после действия`,
        rows: recordRows(t, d, typesOf(ir, t)) }));
    }
    for (const c of sc.then.created ?? [])
      expect.push({ title: `Новая запись «${labelOf(ir, c.type, c.type)}»${c.nth ? ` №${c.nth + 1}` : ''}`, rows: recordRows(c.type, c.data, typesOf(ir, c.type)) });
    const removed = [...new Set<string>((sc.then.deleted ?? []).map((x: any) => x.type))];
    if (removed.length) expect.push({ title: 'Удалены', text: 'После действия этих записей нет; проверяется, что удалены только они.',
      rows: removed.map(t => ({ label: labelOf(ir, t, t), value: sc.then.deleted.filter((x: any) => x.type === t).map((x: any) => String(scenarioId(ir, t, x.id))).join(', ') })) });
    // подписи полей события — по их источнику в этой команде (eventFieldSources), не по первому одноимённому полю модели
    const evLabels = eventLabels(ir, agg, page.operation);
    // как сравнивают check и Go (R62): имена с кратностью, поля повторений одного имени — по порядку; очерёдность разных — нет
    if (sc.then.events?.length) expect.push({ title: sc.then.eventsInOrder ? 'События — в этом порядке' : 'События в записи сценария', text: sc.then.eventsInOrder ? EVENTS_ORDERED : EVENTS_CHECKED, rows: sc.then.events.map((e: any) => {
      const data = Object.entries<any>(e.data ?? {}).map(([k, v]) => `${evLabels.get(`${e.name}.${k}`) ?? k}: ${show(ir.events?.[e.name]?.[k], normalized(ir.events?.[e.name]?.[k], v))}`);
      return { label: labelOf(ir, e.name, e.name), value: data.length ? data.join(' · ') : 'поля не проверяются', note: e.name, ref: { kind: 'event', key: e.name } as Ref };
    }) });
    // явное events: [] — видимая проверка; без ключа events — то же сравнение, но автор его не писал: не приписываем
    else if (page.written.includes('events')) expect.push({ title: 'События', text: 'Событий нет (в сценарии — events: []; проверяется, что их не было).' });
    if (sc.then.notified) expect.push(sc.then.notified.length
      ? { title: 'Уведомления по порядку', table: tableOf(ir, undefined, { to: {}, text: {}, link: {}, key: {} }, sc.then.notified, o) }
      : { title: 'Уведомления', text: 'Уведомлений нет (проверяется, что их не было).' });
    if (sc.then.withdrawn?.length) expect.push({ title: 'Снять уведомления (порядок не важен)', text: sc.then.withdrawn.join(', ') });
    else if (sc.then.withdrawn) expect.push({ title: 'Снятие уведомлений', text: 'Снятий нет (в сценарии — withdrawn: []; проверяется, что их не было).' });
    // then.unchanged (F02): что действие не трогает — значения как до действия
    const u = sc.then.unchanged;
    if (u) expect.push({ title: 'Не меняется', text: 'Проверяется, что значения остались такими, как до действия.', rows: [
      ...u.records.map((r: any) => ({ label: `${labelOf(ir, r.type, r.type)}${r.id !== undefined ? ' ' + String(scenarioId(ir, r.type, r.id)) : ''}`,
        value: r.fields === 'all' ? 'вся запись' : r.fields.map((f: string) => labelOf(ir, `${r.type}.${f}`, f)).join(', '),
        note: r.fields === 'all' ? r.type : r.fields.join(', ') })),
      ...(u.others ? [{ label: 'Остальные записи', value: 'не меняются (кроме записей, перечисленных выше)' }] : []),
    ] });
    if (!expect.length) expect.push({ title: 'Ожидания', text: 'Действие выполняется; других ожиданий в сценарии нет.' });
  } else if (page.kind === 'read') {
    expect.push({ title: `Поля записи «${aggLabel}»`, rows: recordRows(agg, sc.then.fields ?? {}, typesOf(ir, agg)) });
  } else {
    const t = sc.then;
    if ('count' in t) expect.push({ title: 'Число записей', text: String(t.count) });
    else if (t.items || t.rows) {
      const rm = rowModelOf(ir, agg, page.operation), list = t.items ?? t.rows;
      if (t.result) expect.push({ title: `Результат (${labelOf(ir, rm.model, rm.model)})`, rows: recordRows(rm.model, list[0], rm.fields ?? {}) });
      else expect.push(list.length ? { title: `Строки по порядку (${labelOf(ir, rm.model, rm.model)})`, table: tableOf(ir, rm.model, rm.fields, list, o) } : { title: 'Результат', text: 'Пустая выборка: строк нет.' });
    } else expect.push({ title: 'Записи по порядку', text: (t.ids.length ? t.ids.join(' → ') : 'Пустая выборка: записей нет.') +
      (t.more === undefined ? '' : t.more ? ' Есть следующая страница.' : ' Следующей страницы нет.') });
  }

  // ---- расчёт: введённая сумма и сумма в событии, связанная выражением @eventField ----
  const numbers: Row[] = [];
  if (success && page.kind === 'command') {
    for (const e of sc.then.events ?? []) for (const [field, got] of Object.entries<any>(e.data ?? {})) {
      const src = eventFieldSources(ir, agg, page.operation).find(x => x.event === e.name && x.field === field && x.source === 'expr');
      const ty = ir.events?.[e.name]?.[field];
      const p = src && Object.keys(paramTypes).find(k => isMoney(paramTypes[k]) && new RegExp(`\\binput\\.${k}\\b`).test(src.expr!) && Number.isSafeInteger(args[k]));
      if (!p || !isMoney(ty) || !Number.isSafeInteger(got) || numbers.length) continue;
      numbers.push({ label: `Указано (${moneyLabel(labelOf(ir, `${agg}.${page.operation}.${p}`, p), paramTypes[p])})`, value: show(paramTypes[p], args[p]) },
        { label: `В событии «${labelOf(ir, e.name, e.name)}»`, value: show(ty, got), note: `по правилу: ${celText(src!.expr!, { ir, agg, cmd: page.operation })}` },
        { label: 'Разница', value: show(ty, Number(BigInt(args[p]) - BigInt(got))), note: 'расчёт: указано − в событии' });
    }
  }

  const related = (book.byKey.get(page.key) ?? []).filter(x => x !== page);
  return { page, success, aggregate: { label: aggLabel, code: agg }, operation: { label: opLabel, code: page.operation, ref: opRef }, actor: actorLabel,
    lead, flow, context, params, situation, numbers, compare: compareWith(book, page), ...(page.why ? { why: page.why } : {}), ...(reason ? { reason } : {}),
    given, expect, related };
}

// типы полей записи с вычисляемыми (@derived — по типизатору CEL)
const typesOf = (ir: any, t: string): Record<string, any> => ({ ...Object.fromEntries(Object.keys(ir.aggregates[t]?.derived ?? {}).map(k => [k, derivedType(ir, t, k)])), ...(ir.aggregates[t]?.fields ?? {}) });

// подписи полей событий команды по источнику: id — агрегат, поле — поле записи, параметр — параметр команды;
// у одного поля в разных ветках разные источники — точное имя поля
function eventLabels(ir: any, agg: string, cmd: string): Map<string, string> {
  const by = new Map<string, Set<string>>();
  for (const s of eventFieldSources(ir, agg, cmd)) {
    const t = s.about, label = s.source === 'id' ? labelOf(ir, t, t) : s.source === 'field' || s.source === 'derived' ? moneyLabel(labelOf(ir, `${t}.${s.name}`, s.name!), ir.aggregates[t]?.fields?.[s.name!])
      : s.source === 'input' ? moneyLabel(labelOf(ir, `${agg}.${cmd}.${s.name}`, s.name!), ir.aggregates[agg].commands[cmd].params?.[s.name!])
      // выражение @eventField — значение команды (@let) с тем же выражением: его название; иначе имя поля
      : (l => (l ? moneyLabel(l.label, ir.events?.[s.event]?.[s.field]) : labelOf(ir, `${s.event}.${s.field}`, s.field)))(commandLets(ir, agg, cmd).find(l => l.expr === s.expr));
    const k = `${s.event}.${s.field}`;
    by.set(k, (by.get(k) ?? new Set()).add(label));
  }
  return new Map([...by].map(([k, v]) => [k, v.size === 1 ? [...v][0] : k.split('.')[1]]));
}

// проверки операции, которые дают этот код ошибки (по порядку модели); какая сработала — не утверждается
function checksFor(ir: any, page: ScenarioPage, op: any, code: string): Condition[] {
  const agg = page.aggregate!, a = ir.aggregates[agg];
  const ctx = { ir, agg, cmd: page.kind === 'command' ? page.operation : undefined, view: page.kind === 'query', guard: true };
  const out: Condition[] = [];
  for (const g of op?.guards ?? []) { const e = g.error ?? 'NotFound', x = g.expr ?? g; if (e === code) out.push({ md: celText(x, page.kind === 'read' ? { ir, agg } : ctx), cel: x, error: e }); }
  for (const [s, e] of Object.entries<string>(op?.forbidden ?? {})) if (e === code) out.push({ md: `статус «${labelOf(ir, `${a.fields[a.stateField].enum}.${s}`, s)}»`, cel: `self.${a.stateField} == '${s}'`, error: e });
  if (a.terminalError === code && page.kind === 'command') out.push({ md: `конечный статус (${a.terminal.join(', ')})`, cel: '', error: code });
  if (page.kind === 'command' && op && !op.factory && (op.otherwise ?? a.otherwise) === code) out.push({ md: 'статус, из которого команда не разрешена', cel: '', error: code });
  for (const [p, d] of Object.entries<any>(op?.params ?? {})) for (const ch of d.checks ?? []) if (ch.error === code) out.push({ md: `параметр *${labelOf(ir, `${agg}.${page.operation}.${p}`, p)}*: ${ch.kind}${ch.value !== undefined ? ' ' + JSON.stringify(ch.value) : ''}`, cel: '', error: code });
  // пустой код в параметре-ссылке — ошибка ввода до поиска записи (правило языка, #3): видно по самому входу
  const args = page.kind === 'command' ? (page.scenario as any).when.args : page.kind === 'query' ? (page.scenario as any).query.args : {};
  if (code === 'InvalidInput') for (const r of Object.values<any>(op?.relations ?? {})) {
    const v = args[r.param];
    if (v === '' || (Array.isArray(v) && v.includes(''))) out.push({ md: `пустой код в параметре-ссылке *${paramLabel(ir, agg, page.operation, r.param, op)}* — ошибка ввода до поиска записи`, cel: '', error: code });
  }
  if (BUILTIN_ERRORS.includes(code) && !out.length) out.push({ md: 'правило инструментов (проверка ввода, доступа или наличия записи)', cel: '', error: code });
  return out;
}

// строка шага в оглавлении многошагового (D14): действие (и заголовок шага), кто, когда, ожидание
export function stepSummary(book: Book, c: Card) {
  const x = c.page;
  const when = c.context.find(t => t.startsWith('Время действия: '))?.replace(/^Время действия: /, '').replace(/ \(.*$/, '');
  const what = x.stepTitle ? `${x.stepTitle} (${c.operation.label})` : c.operation.label;
  const expect = x.error ? `отказ «${errorText(book.ir, x.error).label}»` : c.flow.after.join(': ');
  return { what, who: [c.actor, when].filter(Boolean).join(', '), expect };
}

// Соседний пример с противоположным исходом той же операции: та же роль, участник, исходный статус цели, внешние
// правила и все параметры, кроме одного числового; из них — с наименьшей разницей в этом параметре (в его единицах),
// при равенстве — по id. Остальные различия входа перечисляются, «единственное отличие» не утверждается.
function compareWith(book: Book, page: ScenarioPage): Card['compare'] {
  const ir: any = book.ir, sc: any = page.scenario;
  if (page.kind !== 'command' || page.step) return [];   // шаг многошагового — часть процесса, не пара для сравнения
  const types = ir.aggregates[page.aggregate!].commands[page.operation].params ?? {};
  const st = (p: ScenarioPage) => { const t = targetOf(ir, p); return t ? (t.record[ir.aggregates[t.type].stateField] ?? null) : null; };
  const args = (p: ScenarioPage): Dict => (p.scenario as any).when.args;
  const num = (t: any, v: unknown) => normalized(t, v) as any;
  let best: { p: ScenarioPage; k: string; d: number } | undefined;
  for (const p of book.byKey.get(page.key) ?? []) {
    if (p === page || p.step || !p.error === !page.error || p.actor !== page.actor || p.as !== page.as || st(p) !== st(page)) continue;
    if (JSON.stringify((p.scenario as any).rules ?? {}) !== JSON.stringify(sc.rules ?? {})) continue;
    const keys = [...new Set([...Object.keys(args(p)), ...Object.keys(args(page))])];
    const diff = keys.filter(k => JSON.stringify(num(types[k], args(p)[k])) !== JSON.stringify(num(types[k], args(page)[k])));
    if (diff.length !== 1 || types[diff[0]]?.type !== 'int') continue;
    const k = diff[0], x = num(types[k], args(p)[k]), y = num(types[k], args(page)[k]);
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) continue;
    const d = Math.abs(x - y);
    if (!best || d < best.d || (d === best.d && p.id < best.p.id)) best = { p, k, d };
  }
  if (!best) return [];
  const o = { timezone: book.project.timezone, lang: book.project.lang }, t = types[best.k];
  const also: string[] = [];
  if (best.p.at !== page.at) also.push('время действия');
  if (best.p.on !== page.on) also.push('цель (on)');
  if (JSON.stringify(best.p.scenario.given) !== JSON.stringify(page.scenario.given)) also.push('исходные данные');
  const label = moneyLabel(labelOf(ir, `${page.key}.${best.k}`, best.k), t);
  return [{ ref: { kind: 'scenario', key: best.p.id }, title: best.p.title, success: !best.p.error,
    text: `${cap(label)}: ${shownValue(ir, t, args(best.p)[best.k], o)} — ${best.p.error ? 'отказ' : 'успех'} (здесь ${shownValue(ir, t, args(page)[best.k], o)}; разница ${shownValue(ir, t, best.d, o)})`, also }];
}

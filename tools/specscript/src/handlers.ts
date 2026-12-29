// Ручные обработчики (profile.yaml: handlers) — какой код вне модели отвечает на событие или команду и что он меняет.
// Сведения для impact: на генерацию и поведение не влияют. Устаревшая запись — ошибка: событие, команда, поле или файл
// исчезли, а раздел о них ещё говорит. Что код делает на самом деле, инструменты не проверяют.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';
import { commandEffects } from './effects.ts';
import { transitionSources, type IR } from './lib.ts';

/** Обращение к чужому сервису: получатель, команды для ответа, команда «исход неизвестен», решение человека отправить снова, свои повторы — словами. */
export type External = { to: string; answer: string[]; unclear: string; again: string; repeats?: string };
export type Handler = { on: string; file: string; changes?: string[]; calls?: string[]; note?: string; view?: string; by?: string; external?: External };
const KEYS = ['on', 'file', 'changes', 'calls', 'note', 'view', 'by', 'external'], EXTERNAL = ['to', 'answer', 'unclear', 'again', 'repeats'];
/** Команды, которые выполняет код обработчика: calls и итоги внешнего обращения. again выполняет человек — его здесь нет. */
export const handlerCalls = (h: Handler): string[] => [...new Set([...(h.calls ?? []), ...(h.external ? [...h.external.answer, h.external.unclear] : [])])];

/** Статусы, в которых запись остаётся после команды: @to и @branch; @keepStatus — откуда пришла. */
function after(ir: IR, op: string): string[] {
  const [type, name] = op.split('.');
  return [...new Set(commandEffects(ir, op).flatMap(e => (e.kind === 'transition' && !e.path.length ? (e.to ? [e.to] : e.from) : [])))].concat(
    commandEffects(ir, op).some(e => e.kind === 'transition' && !e.path.length) ? [] : transitionSources(ir.aggregates[type].commands[name]));
}
/** Статусы «неясно», из которых команда той же записи не выполнится; у другой записи или без статусов — пусто. */
export function refusedAfterUnclear(ir: IR, x: External, op: string): string[] {
  const [type, name] = op.split('.');
  if (type !== x.unclear.split('.')[0] || !ir.aggregates[type].stateField) return [];
  const from = transitionSources(ir.aggregates[type].commands[name]);
  return after(ir, x.unclear).filter(s => !from.includes(s));
}
// «Агрегат.поле» — поле модели (проверяется); остальное — внешний эффект словами
const FIELD = /^[A-Z]\w*\.\w+$/;

export function checkHandlers(ir: IR, list: unknown, root = '.'): Handler[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw new Error('handlers: нужен список записей { on, file, changes, calls, note, view, by, external }');
  const seen = new Set<string>(), problems: string[] = [];
  const bad = (i: number, text: string) => { problems.push(`handlers[${i}]: ${text}`); };
  list.forEach((h: any, i) => {
    if (h === null || typeof h !== 'object' || Array.isArray(h)) return bad(i, 'нужна запись { on, file, changes, calls, note, view, by, external }');
    for (const k of Object.keys(h)) if (!KEYS.includes(k)) bad(i, `нет такой настройки «${k}» (есть: ${KEYS.join(', ')})`);
    const isCommand = (v: string) => { const [t, c, more] = v.split('.'); return more === undefined && Object.hasOwn(ir.aggregates, t) && Object.hasOwn(ir.aggregates[t].commands, c ?? ''); };
    const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
    if (!text(h.on)) bad(i, 'on — событие (InvoicePaid) или команда (Invoice.Pay)');
    else {
      const known = h.on.includes('.') ? isCommand(h.on) : Object.hasOwn(ir.events ?? {}, h.on);
      if (!known) bad(i, `${h.on.includes('.') ? 'нет команды' : 'нет события'} ${h.on}`);
    }
    if (!text(h.file)) bad(i, 'file — файл обработчика относительно проекта');
    else if (isAbsolute(h.file) || normalize(h.file).startsWith('..')) bad(i, `file: ${h.file} — путь относительно проекта, внутри него`);
    else if (!existsSync(join(root, h.file)) || !statSync(join(root, h.file)).isFile()) bad(i, `нет файла ${h.file}`);
    if (h.note !== undefined && !text(h.note)) bad(i, 'note — текст');
    if (h.changes !== undefined) {
      if (!Array.isArray(h.changes) || !h.changes.length || !h.changes.every(text)) bad(i, 'changes — непустой список: поля (Invoice.paid) или внешние эффекты словами');
      else for (const c of h.changes) if (FIELD.test(c)) {
        const [type, field] = c.split('.');
        if (!Object.hasOwn(ir.aggregates, type) || !Object.hasOwn(ir.aggregates[type].fields, field)) bad(i, `changes: нет поля ${c}`);
      }
    }
    // код без подписки: записи он выбирает представлением или событие приходит к нему иначе
    if (h.view !== undefined || h.by !== undefined) {
      if (h.view !== undefined && h.by !== undefined) bad(i, 'view и by вместе не задаются: код узнаёт о событии одним способом');
      if (text(h.on) && h.on.includes('.')) bad(i, 'view и by — у обработчика события');
      if (h.by !== undefined && !text(h.by)) bad(i, 'by — текст: как событие приходит к коду');
      if (h.view !== undefined && !(text(h.view) && Object.values<any>(ir.aggregates).some(x => Object.hasOwn(x.views ?? {}, h.view)))) bad(i, `view — представление, которым код выбирает записи${text(h.view) ? `: нет представления ${h.view}` : ''}`);
    }
    // команды, которые код выполняет в ответ: по ним routes строит процесс, а impact находит обработчик
    if (h.calls !== undefined) {
      if (!Array.isArray(h.calls) || !h.calls.length || !h.calls.every(text)) bad(i, 'calls — непустой список команд (Invoice.Pay)');
      else for (const c of h.calls) if (!isCommand(c)) bad(i, `calls: нет команды ${c}`);
    }
    if (h.external !== undefined) {
      const x = h.external, before = problems.length;
      if (x === null || typeof x !== 'object' || Array.isArray(x)) return bad(i, `external — запись { ${EXTERNAL.join(', ')} }`);
      for (const k of Object.keys(x)) if (!EXTERNAL.includes(k)) bad(i, `external: нет такой настройки «${k}» (есть: ${EXTERNAL.join(', ')})`);
      if (text(h.on) && h.on.includes('.')) bad(i, 'external — у обработчика события: команда в сеть не ходит');
      if (!text(x.to)) bad(i, 'external.to — получатель словами');
      if (x.repeats !== undefined && !text(x.repeats)) bad(i, 'external.repeats — текст: когда и сколько код повторяет сам');
      if (!Array.isArray(x.answer) || !x.answer.length || !x.answer.every(text)) bad(i, 'external.answer — непустой список команд, принимающих ответ');
      else for (const c of x.answer) if (!isCommand(c)) bad(i, `external.answer: нет команды ${c}`);
      for (const k of ['unclear', 'again']) if (!text(x[k]) || !isCommand(x[k])) bad(i, `external.${k} — команда (Invoice.Pay)${text(x[k]) ? `: нет команды ${x[k]}` : ''}`);
      if (problems.length === before) {
        const stuck = refusedAfterUnclear(ir, x, x.again);
        if (stuck.length) bad(i, `external.again: ${x.again} не выполняется из статуса ${stuck.join(', ')}, а ${x.unclear} оставляет запись в нём — отправить снова будет нечем`);
      }
    }
    const key = `${h.on}|${typeof h.file === 'string' ? normalize(h.file) : ''}`;
    if (seen.has(key)) bad(i, `${h.on} и ${h.file} уже записаны`);
    seen.add(key);
  });
  if (problems.length) throw new Error(problems.join('\n'));
  return list as Handler[];
}

// Копия проекта для проверки (migrate strict, переименование) — без Go; файлы обработчиков нужны checkHandlers.
// Чего нет или что вне проекта — не копируется: об этом скажет сама проверка.
export function copyHandlerFiles(list: unknown, from: string, to: string) {
  for (const h of Array.isArray(list) ? list : []) {
    if (typeof h?.file !== 'string' || isAbsolute(h.file) || normalize(h.file).startsWith('..')) continue;
    const source = join(from, h.file), target = join(to, h.file);
    if (!existsSync(source) || !statSync(source).isFile() || existsSync(target)) continue;
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
  }
}

// Названия для людей из IR (@label в модели): общие для читаемого вида модели и сценариев.
// Без @label — имя из кода.

import { scaledText } from './scale.ts';

export const labelOf = (ir: any, key: string, fallback = key.split('.').pop()!): string => ir?.labels?.[key] ?? fallback;

// подпись отказа: встроенной ошибки — из профиля (errors.builtinLabels), ошибки модели — @label; нет — undefined
export const errorLabelOf = (ir: any, code: string): string | undefined =>
  (Object.hasOwn(ir?.builtinErrorLabels ?? {}, code) ? ir.builtinErrorLabels[code] : undefined) ?? ir?.labels?.[code];

// поле события называется как поле агрегата или параметр команды; <агрегат>Id — сам агрегат
export function eventFieldLabel(ir: any, f: string): string {
  const labels = ir.labels ?? {};
  for (const an of Object.keys(ir.aggregates)) if (labels[`${an}.${f}`]) return labels[`${an}.${f}`];
  for (const [an, a] of Object.entries<any>(ir.aggregates))
    for (const cn of Object.keys(a.commands)) if (labels[`${an}.${cn}.${f}`]) return labels[`${an}.${cn}.${f}`];
  const agg = f.endsWith('Id') && Object.keys(ir.aggregates).find(an => an.toLowerCase() + 'id' === f.toLowerCase());
  return agg ? labelOf(ir, agg, agg).toLowerCase() : f;
}

/** Значение для людей: enum — название значения, да/нет, число с @scale — с запятой, вложенные модели — с названиями полей. */
export function valueText(ir: any, ty: any, v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (ty?.type === 'enum' && typeof v === 'string') return labelOf(ir, `${ty.enum}.${v}`, v);
  if (typeof v === 'boolean') return v ? 'да' : 'нет';
  if (ty?.type === 'int' && ty.scale && ['number', 'bigint', 'string'].includes(typeof v)) return scaledText(ty.scale, v);   // @scale: 6000 -> 60,00
  if (Array.isArray(v)) return v.length ? `[${v.map(x => valueText(ir, ty?.type === 'list' ? ty.of : undefined, x)).join('; ')}]` : '[]';
  if (typeof v === 'object') {
    const fields = ty?.type === 'model' ? ir.types[ty.model] ?? ir.aggregates[ty.model]?.fields : undefined;
    return `{ ${Object.entries(v as any).map(([k, x]) => `${ty?.type === 'model' ? labelOf(ir, `${ty.model}.${k}`, k) : k}: ${valueText(ir, fields?.[k], x)}`).join(', ')} }`;
  }
  return String(v);
}

// ---------- значения для книги сценариев (1.9.0, D04a) ----------
// Одно правило вида значения для Markdown и HTML: точное значение не теряется (0, false, "", null, [], {} различаются,
// отсутствие поля — отдельно), единица — только объявленная в модели, время — в поясе проекта с его названием.
export type ShowOptions = { timezone?: string; lang?: string };
const WORDS = {
  ru: { empty: 'пустая строка («»)', none: 'нет значения', missing: 'не задано', list: 'пустой список', object: 'пустой набор', yes: 'да', no: 'нет', at: 'в' },
  en: { empty: 'empty string ("")', none: 'no value', missing: 'not set', list: 'empty list', object: 'empty object', yes: 'yes', no: 'no', at: 'at' },
};
export const words = (lang = 'ru') => (WORDS as any)[lang] ?? WORDS.en;

// копейки -> «1 300 ₽», «1 400,01 ₽», «−5 ₽»; разряды — с четырёх цифр (2 300), без округления (целое и BigInt);
// пробелы неразрывные (U+00A0): сумма не разрывается переносом строки
export function moneyText(v: number | bigint): string {
  const x = BigInt(v), a = x < 0n ? -x : x, rub = String(a / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0'), kop = a % 100n;
  return `${x < 0n ? '−' : ''}${rub}${kop ? ',' + String(kop).padStart(2, '0') : ''}\u00a0₽`;
}
const zone = (tz: string, ms: number) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
// момент -> «10.11.2026 10:50» в поясе проекта (секунды — если не ноль); не момент — как есть
export function momentText(m: string, tz = 'UTC'): string {
  if (!/T.*(Z|[+-]\d\d:\d\d)$/.test(m) || !Number.isFinite(Date.parse(m))) return m;
  const p = zone(tz, Date.parse(m));
  return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}${p.second === '00' ? '' : ':' + p.second}`;
}
// дата (plainDate) — без сдвига пояса: «2026-03-05» -> «05.03.2026»
export const dateText = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : d);
export const isMoney = (ty: any) => ty?.type === 'int' && ty.unit === 'kopeck' && !ty.scale;
// подпись денежного поля: значение показано в рублях — пометка «коп.» в конце подписи (по объявленной единице) убирается
export const moneyLabel = (label: string, ty: any) => (isMoney(ty) ? label.replace(/\s*(,\s*коп\.?|\(коп\.?\))$/, '') || label : label);

// Значение для людей. ty — описание поля IR (тип, enum, единица, масштаб, модель); v — нормализованное значение
// (целое для @scale — тоже понимается: scaledText различает хранимое целое и запись с запятой).
export function shownValue(ir: any, ty: any, v: unknown, o: ShowOptions = {}): string {
  const w = words(o.lang);
  if (v === undefined) return w.missing;
  if (v === null) return w.none;
  if (v === '') return w.empty;
  if (Array.isArray(v)) return v.length ? v.map(x => shownValue(ir, ty?.type === 'list' ? ty.of : undefined, x, o)).join('; ') : w.list;
  if (typeof v === 'boolean') return v ? w.yes : w.no;
  if (ty?.type === 'enum' && typeof v === 'string') return labelOf(ir, `${ty.enum}.${v}`, v);
  // единица, кроме копеек, — код модели (t, kg): в тексте её не пишем, подпись поля её уже называет («вес (т)»)
  if (ty?.type === 'int' && ty.scale && ['number', 'bigint', 'string'].includes(typeof v)) return scaledText(ty.scale, v);
  if (isMoney(ty) && typeof v === 'number' && Number.isSafeInteger(v)) return moneyText(v);
  if (ty?.type === 'utcDateTime' && typeof v === 'string') return momentText(v, o.timezone);
  if (ty?.type === 'plainDate' && typeof v === 'string') return dateText(v);
  if (typeof v === 'object') {
    const e = Object.entries(v as any);
    if (!e.length) return w.object;
    const fields = ty?.type === 'model' ? ir.types?.[ty.model] ?? ir.aggregates?.[ty.model]?.fields : undefined;
    return e.map(([k, x]) => `${ty?.type === 'model' ? moneyLabel(labelOf(ir, `${ty.model}.${k}`, k), fields?.[k]) : k}: ${shownValue(ir, fields?.[k], x, o)}`).join(' · ');
  }
  return String(v);
}

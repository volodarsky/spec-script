// Расчёты impl/ (@externalRule с результатом-моделью): ответ в сценарии — значение given.rules.<имя>.
// Здесь — его проверка по полям модели, значение по умолчанию и запись для Go-тестов.
import { calendarDay, type Dict, type IR } from './lib.ts';

type Fields = Record<string, any>;
const typesOf = (ir: IR, model: string): Fields => (ir as any).types?.[model] ?? {};
const plain = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);

// имя → модель результата (только расчёты; правила да/нет сюда не входят)
export const calcResults = (ir: IR): Record<string, string> =>
  Object.fromEntries(Object.entries<any>((ir as any).rules ?? {}).filter(([, r]) => r.result).map(([n, r]) => [n, r.result]));

const FITS: Record<string, [(v: unknown, f: any) => boolean, string]> = {
  int: [v => typeof v === 'bigint' || Number.isSafeInteger(v), 'целое число'],
  boolean: [v => typeof v === 'boolean', 'true или false'],
  string: [v => typeof v === 'string', 'строка'],
  plainDate: [v => typeof v === 'string' && calendarDay(v) !== undefined, 'дата ГГГГ-ММ-ДД, которая есть в календаре'],
  utcDateTime: [v => typeof v === 'string' && !Number.isNaN(Date.parse(v)), 'момент времени'],
  json: [plain, 'объект'],
};

function valueProblems(ir: IR, f: any, v: unknown, at: string): string[] {
  if (f.type === 'enum') return (f.values ?? []).includes(v) ? [] : [`${at} = ${JSON.stringify(v)} — не значение ${f.enum} (${(f.values ?? []).join(', ')})`];
  if (f.type === 'list') return Array.isArray(v) ? v.flatMap((x, i) => valueProblems(ir, f.of, x, `${at}[${i}]`)) : [`${at} — нужен список`];
  if (f.type === 'model') return structProblems(ir, f.model, v, at);
  const [ok, what] = FITS[f.type] ?? FITS.string;
  return ok(v, f) ? [] : [`${at} — нужно: ${what}`];
}
function structProblems(ir: IR, model: string, v: unknown, at: string): string[] {
  if (!plain(v)) return [`${at} — нужен объект ${model}: { поле: значение }`];
  const fields = typesOf(ir, model);
  return [
    ...Object.keys(v).filter(k => !Object.hasOwn(fields, k)).map(k => `${at}.${k} — у ${model} нет такого поля`),
    ...Object.entries(fields).flatMap(([k, f]) => (v[k] === undefined || v[k] === null
      ? f.optional ? [] : [`${at}.${k} — нет обязательного поля ${model}`] : valueProblems(ir, f, v[k], `${at}.${k}`))),
  ];
}

// ошибки given.rules: правило — true/false, расчёт — полное значение его модели
export function ruleProblems(ir: IR, rules: Dict): string[] {
  const all: Record<string, any> = (ir as any).rules ?? {};
  return Object.entries(rules).flatMap(([k, v]) => !Object.hasOwn(all, k) ? [`given.rules.${k} — нет внешнего правила ${k} (@externalRule)`]
    : all[k].result ? structProblems(ir, all[k].result, v, `given.rules.${k}`)
      : typeof v === 'boolean' ? [] : [`given.rules.${k} — true или false`]);
}

// Расчёт без ответа в сценарии: нулевое значение, одинаковое в симуляторе и Go. Сам сценарий check отклоняет, а
// изменённые входы (покрытие, поиск контрпримеров) могут дойти до расчёта, до которого сценарий не доходил.
function zero(ir: IR, f: any, depth: number): unknown {
  if (f.type === 'enum') return f.values?.[0] ?? '';
  if (f.type === 'list') return [];
  if (f.type === 'model') return depth > 16 ? {} : zeroStruct(ir, f.model, depth + 1);
  return ({ int: 0, boolean: false, plainDate: '1970-01-01', utcDateTime: '1970-01-01T00:00:00Z', json: {} } as Dict)[f.type] ?? '';
}
const zeroStruct = (ir: IR, model: string, depth = 0): Dict =>
  Object.fromEntries(Object.entries(typesOf(ir, model)).filter(([, f]) => !f.optional).map(([k, f]) => [k, zero(ir, f, depth)]));

// необязательное поле без значения — null, как у проекции из CEL
export const calcAnswer = (ir: IR, rules: Dict, name: string): Dict => {
  const model = calcResults(ir)[name], v = rules[name], x = plain(v) ? structuredClone(v) : zeroStruct(ir, model);
  return Object.fromEntries(Object.keys(typesOf(ir, model)).map(k => [k, x[k] ?? null]));
};

// ответы для testRules в Go: правило — bool, расчёт — JSON строкой (разбирает testRules.answer)
const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? (JSON as any).rawJSON(String(x)) : x));
export const rulesWire = (ir: IR, rules: Dict = {}): Dict => {
  const calcs = calcResults(ir);
  return Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, Object.hasOwn(calcs, k) ? json(calcAnswer(ir, rules, k)) : v]));
};
export const zeroAnswer = (ir: IR, name: string): string => json(calcAnswer(ir, {}, name));
export const rulesGo = (ir: IR, rules: Dict = {}, sep: [string, string] = [':', ',']): string =>
  Object.entries(rulesWire(ir, rules)).map(([k, v]) => `${JSON.stringify(k)}${sep[0]}${typeof v === 'string' ? JSON.stringify(v) : v}`).join(sep[1]);

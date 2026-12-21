// Целые во весь диапазон int64 (@bigint, план 1.17 S3). Без отметки целое сценария — JS number, точно до 2^53:
// число вне этого диапазона — ошибка. В модели с @bigint целое хранится в одной форме: number, если
// оно точно представимо, иначе bigint — у полей и параметров с @bigint; у остальных — ошибка там, где известен тип.
// В JSON (отчёты, снимки, файлы повтора) bigint — числом без округления; в HTTP и событиях — десятичной строкой.

export const INT64_MIN = -(2n ** 63n), INT64_MAX = 2n ** 63n - 1n;

// Первые соседние int64, для которых приведение к number теряет различие.
const edge = 2n ** 53n;
export const precisionEdges = [edge - 1n, edge, edge + 1n, -edge + 1n, -edge, -edge - 1n] as const;

export const inInt64 = (v: bigint) => v >= INT64_MIN && v <= INT64_MAX;
// одна форма целого: number, если точно представимо, иначе bigint
export const canonInt = (v: bigint): number | bigint => (v >= -BigInt(Number.MAX_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v);
export const isInt = (v: unknown): v is number | bigint => typeof v === 'bigint' || (typeof v === 'number' && Number.isInteger(v));
export const outOfInt64 = (v: bigint | string) => `«${v}» — вне int64 (от ${INT64_MIN} до ${INT64_MAX})`;

// тип поля IR: целое с @bigint; список таких целых
export const bigOne = (f: any): boolean => f?.type === 'int' && f.big === true;
export const bigList = (f: any): boolean => f?.type === 'list' && bigOne(f.of);
// Внешнее представление — обычное JSON-число, у списка проверяется каждый элемент.
export const jsonInteger = (f: any): boolean => {
  const item = f?.type === 'list' ? f.of : f;
  return item?.type === 'int' && !item.big;
};

// значение во внешнем контракте (тело HTTP, данные события): целое с @bigint — десятичной строкой; types — модели IR
export function wireOf(fields: Record<string, any> | undefined, v: unknown, types: Record<string, any> = {}): unknown {
  if (!fields || !v || typeof v !== 'object' || Array.isArray(v)) return v;
  const one = (f: any, x: unknown): unknown => bigOne(f) && isInt(x) ? String(x)
    : f?.type === 'list' && Array.isArray(x) ? x.map(e => one(f.of, e))
    : f?.type === 'model' ? wireOf(types[f.model], x, types) : x;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, one(fields[k], x)]));
}

// IR с отметкой @bigint: в типе поля или параметра (и элемента списка) — big: true
export const irHasBig = (ir: unknown): boolean => {
  const walk = (x: any): boolean => !!x && typeof x === 'object' && (bigOne(x) || Object.values(x).some(walk));
  return walk(ir);
};

// JSON с точными целыми: целое вне точного диапазона number — bigint по исходной записи (ответы Go, файлы повтора)
export const parseJsonExact = (text: string): any => JSON.parse(text, (_k, v, ctx?: { source?: string }) =>
  typeof v === 'number' && !Number.isSafeInteger(v) && ctx?.source && /^-?\d+$/.test(ctx.source) ? canonInt(BigInt(ctx.source)) : v);

// bigint в JSON — числом без округления (JSON.rawJSON; без этого JSON.stringify бросает TypeError): так его читают Go
// (int64) и parseJsonExact; в HTTP и событиях значение с @bigint — строкой (это делает Go: тег ,string)
if (!(BigInt.prototype as any).toJSON) Object.defineProperty(BigInt.prototype, 'toJSON', { value(this: bigint) { return (JSON as any).rawJSON(this.toString()); }, configurable: true, writable: true });

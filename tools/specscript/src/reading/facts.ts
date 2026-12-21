// Факты сценария с происхождением (1.9.0, D03): для каждого значения — путь, тип, исходное и нормализованное значение,
// подпись, источник и признак явного ожидания. Запись given собирается по тем же слоям, что instantiate (lib.ts):
// умолчания -> пустой набор json -> базовый образец -> образец статуса -> given -> статус; null удаляет значение.
// Входные объекты не меняются: слои копируются, исходная запись сценария хранится отдельно.

import { instantiate, givenIds, modelValues, momentOf, idNumber, type IdNotation, type Dict, type IR, type Aggregate } from '../lib.ts';
import { scaledValue } from '../scale.ts';
import { labelOf, moneyLabel, shownValue, words, type ShowOptions } from '../labels.ts';
import { createCelTyped } from '../cel-typed.ts';
import type { ScenarioPage } from './book.ts';

export type Origin = 'default' | 'sample' | 'given' | 'input' | 'then' | 'calculated' | 'rule';
export type Fact = {
  path: string;            // Invoice.total, Invoice.payments, Pay.amount, then.Invoice.paid
  name: string;            // имя из кода (последний шаг пути)
  label: string;           // подпись (@label), иначе имя из кода
  type?: any;              // описание поля IR (единица, масштаб, enum, модель)
  raw?: unknown;           // как записано (в сценарии или образце); у удалённого — null
  value?: unknown;         // нормализованное: целое для @scale, момент — строка домена UTC
  origin: Origin;
  sample?: string;         // образец: 'base' или статус (@sampleFor)
  explicit: boolean;       // задано в самом сценарии (given, when, then), а не взято из модели
  absent?: true;           // значения нет (null в слое или не задано)
  formula?: string;        // расчёт: выражение @derived
  operands?: string[];     // имена полей расчёта
};

// значение для сравнения и расчёта: запись с запятой у @scale -> целое, момент -> строка домена
export function normalized(type: any, v: unknown): unknown {
  if (v === null || v === undefined || !type) return v;
  if (type.type === 'int' && type.scale) { const r = scaledValue(type.scale, v); return 'value' in r ? r.value : v; }
  if (type.type === 'utcDateTime') return momentOf(v);
  if (type.type === 'list' && Array.isArray(v)) return v.map(x => normalized(type.of, x));
  return v;
}

// тип вычисляемого поля — по типизатору CEL (единица из операндов: total − paid в копейках — в копейках)
const typers = new WeakMap<IR, ReturnType<typeof createCelTyped>>();
export function derivedType(ir: IR, agg: string, name: string): any {
  let t = typers.get(ir);
  if (!t) typers.set(ir, t = createCelTyped(ir));
  try {
    const r = t.resolve((ir.aggregates[agg] as any).derived[name], { self: { go: 'x', type: { k: 'model', name: agg } } } as any).type as any;
    const x = r.k === 'ptr' ? r.of : r;
    return x.k === 'int' ? { type: 'int', ...(x.unit ? { unit: x.unit } : {}), ...(x.big ? { big: true } : {}) } : x.k === 'bool' ? { type: 'boolean' } : x.k === 'string' ? { type: 'string' } : undefined;
  } catch { return undefined; }
}

// поля записи агрегата по слоям instantiate — с источником каждого значения
// ---------- id: как в сценарии ----------
// Образцы модели в IR — в записи домена (UUID у @externalId, число при storage.keys: bigint); в книге id показываются
// и сопоставляются так, как их пишет сценарий (invoice_1). Нотация — та же, что у симулятора (idNotation), задаётся книгой.
const NOTATION = new WeakMap<object, IdNotation>();
export const useIdNotation = (ir: IR, n: IdNotation) => { NOTATION.set(ir, n); };
export function scenarioId(ir: IR, type: string, id: unknown): unknown {
  const n = NOTATION.get(ir), kind = n?.kinds[type], prefix = n?.prefixes[type];
  if (!kind || kind === 'text' || !prefix || (typeof id !== 'string' && typeof id !== 'number')) return id;
  const num = idNumber(kind, String(id));
  return num === undefined ? id : `${prefix}_${num}`;
}
// поля записи с id: сам id и ссылки (ref, список ref) — в запись сценария
function scenarioIds(ir: IR, aggName: string, layer: Dict): Dict {
  const fields: any = (ir.aggregates[aggName] as any).fields;
  const target = (k: string) => (k === 'id' ? aggName : String(fields[k]?.type ?? '').startsWith('ref:') ? fields[k].type.slice(4)
    : fields[k]?.type === 'list' && String(fields[k].of?.type ?? '').startsWith('ref:') ? fields[k].of.type.slice(4) : undefined);
  return Object.fromEntries(Object.entries(layer).map(([k, v]) => {
    const t = target(k);
    return [k, !t ? v : Array.isArray(v) ? v.map(x => scenarioId(ir, t, x)) : scenarioId(ir, t, v)];
  }));
}

export function recordFacts(ir: IR, aggName: string, given: Dict): { state: Dict; facts: Fact[] } {
  const agg = ir.aggregates[aggName] as Aggregate, status = given[agg.stateField] as string;
  const layers: [Origin, Dict, string?][] = [
    ['default', Object.fromEntries(Object.entries(agg.fields).filter(([, f]) => f.default !== undefined).map(([k, f]) => [k, f.default]))],
    ['default', Object.fromEntries(Object.entries(agg.fields).filter(([, f]) => (f as any).type === 'json' && !f.optional).map(([k]) => [k, {}]))],
    ['sample', scenarioIds(ir, aggName, agg.examples?.base ?? {}), 'base'],
    ['sample', scenarioIds(ir, aggName, (status !== undefined ? agg.examples?.[status] : undefined) ?? {}), status],
    ['given', given],
  ];
  const by = new Map<string, Fact>();
  for (const [origin, layer, sample] of layers)
    for (const [k, v] of Object.entries(layer)) {
      if (k === '_comment') continue;
      const type = (agg.fields as any)[k];
      by.set(k, { path: `${aggName}.${k}`, name: k, label: moneyLabel(labelOf(ir, `${aggName}.${k}`, k), type), ...(type ? { type } : {}), raw: structuredClone(v),
        ...(v === null ? { absent: true as const } : { value: normalized(type, structuredClone(v)) }),
        origin, ...(sample ? { sample } : {}), explicit: origin === 'given' });
    }
  // состояние — то же, что даёт instantiate (тот же порядок слоёв); вычисляемые — из него
  const state = scenarioIds(ir, aggName, instantiate(agg, status, given));   // id и ссылки — как в сценарии
  const facts = [...by.values()];
  const derived = (agg as any).derived ?? {};
  if (Object.keys(derived).length) {
    const full = modelValues(ir).withDerived(agg, normalizeState(agg, state));
    for (const [k, expr] of Object.entries<string>(derived)) {
      const operands = [...new Set([...expr.matchAll(/\bself\.(\w+)/g)].map(m => m[1]))];
      if (!operands.every(o => by.has(o) && !by.get(o)!.absent)) continue;   // нет операнда — не вычисляем
      const type = derivedType(ir, aggName, k);
      facts.push({ path: `${aggName}.${k}`, name: k, label: moneyLabel(labelOf(ir, `${aggName}.${k}`, k), type), ...(type ? { type } : {}), value: full[k],
        origin: 'calculated', explicit: false, formula: expr, operands });
    }
  }
  return { state, facts };
}
const normalizeState = (agg: Aggregate, s: Dict) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, normalized((agg.fields as any)[k], v)]));

// значения из сценария (параметры действия, ожидаемые поля): тип — по описанию параметров или полей
export function valuesFacts(ir: IR, owner: string, data: Dict | undefined, types: Record<string, any> | undefined, origin: Origin, labelKey = owner): Fact[] {
  return Object.entries(data ?? {}).map(([k, v]) => {
    const type = types?.[k];
    return { path: `${owner}.${k}`, name: k, label: moneyLabel(labelOf(ir, `${labelKey}.${k}`, k), type), ...(type ? { type } : {}), raw: structuredClone(v),
      ...(v === null ? { absent: true as const } : { value: normalized(type, structuredClone(v)) }), origin, explicit: true };
  });
}

// Цель действия в given: команда — запись с id из on, иначе первая (правило языка: «on — если записей несколько,
// иначе первая»); чтение — запись с id чтения; фабрика и запрос — цели нет. Несколько записей без on — отмечено.
export type Target = { type: string; index: number; id: string; record: Dict; byDefault?: true } | undefined;
export function targetOf(ir: IR, page: ScenarioPage): Target {
  const sc = page.scenario, t = page.aggregate;
  if (!t || page.kind === 'query') return undefined;
  const cmd: any = page.kind === 'command' ? (ir.aggregates[t] as any).commands[page.operation] : undefined;
  if (cmd?.factory) return undefined;
  const list = sc.given[t] ?? [], ids = givenIds(ir, sc.given, t).map(x => String(scenarioId(ir, t, x)));
  const want = page.kind === 'read' ? sc.read!.id : page.on;
  const index = want !== undefined ? ids.indexOf(String(want)) : list.length ? 0 : -1;
  if (index < 0) return undefined;
  return { type: t, index, id: ids[index], record: list[index], ...(want === undefined && list.length > 1 ? { byDefault: true as const } : {}) };
}

// ---------- вложенные данные (D04b): таблица вместо JSON ----------
// Колонки — в порядке полей модели строки (затем ключи, которых в модели нет, — в порядке появления), строки — как
// записаны; пустая ячейка — «не задано», а не пустая строка. Модель строки результата запроса — по представлению
// (проекция или сводка), не по ключу items/rows.
export type Column = { key: string; label: string; type?: any };
export type Table = { model?: string; columns: Column[]; rows: { key: string; value?: unknown; text: string; missing?: true }[][] };

export function tableOf(ir: IR, model: string | undefined, fields: Record<string, any> | undefined, items: Dict[], o: ShowOptions = {}): Table {
  const keys: string[] = [];
  for (const k of Object.keys(fields ?? {})) if (items.some(x => x && typeof x === 'object' && k in x)) keys.push(k);
  for (const x of items) for (const k of Object.keys(x ?? {})) if (!keys.includes(k)) keys.push(k);
  const columns = keys.map(k => ({ key: k, label: model ? moneyLabel(labelOf(ir, `${model}.${k}`, k), fields?.[k]) : k, ...(fields?.[k] ? { type: fields[k] } : {}) }));
  return { ...(model ? { model } : {}), columns, rows: items.map(x => columns.map(c => (x && c.key in x
    ? { key: c.key, value: normalized(c.type, x[c.key]), text: shownValue(ir, c.type, normalized(c.type, x[c.key]), o) }
    : { key: c.key, text: words(o.lang).missing, missing: true as const }))) };
}

// модель и поля строки результата запроса (проекция, сводка) или агрегата
export function rowModelOf(ir: IR, aggregate: string, view?: string): { model: string; fields: Record<string, any> | undefined } {
  const v: any = view ? (ir.aggregates[aggregate] as any)?.views?.[view] : undefined;
  const model = v?.projection?.model ?? v?.summary?.model;
  return model ? { model, fields: (ir as any).types?.[model] } : { model: aggregate, fields: (ir.aggregates[aggregate] as any)?.fields };
}

// список моделей в поле записи (payments: Payment[]) — таблица; иначе undefined
export function listTable(ir: IR, type: any, v: unknown, o: ShowOptions = {}): Table | undefined {
  if (type?.type !== 'list' || type.of?.type !== 'model' || !Array.isArray(v) || !v.length || v.some(x => !x || typeof x !== 'object')) return undefined;
  const m = type.of.model;
  return tableOf(ir, m, (ir as any).types?.[m] ?? (ir.aggregates[m] as any)?.fields, v as Dict[], o);
}

import { isHeld, once } from './held.ts';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { stringify as stringifyYaml } from 'yaml';
import { parseScenarioYaml, scenarioDocument } from './scenario-yaml.ts';
import type { MomentIssue } from './scenario-yaml.ts';
import { InputError, type Diagnostic } from './diagnostics.ts';
import type { scenarioNames } from './scenario-names.ts';
export { parseScenarioYaml };
import { Environment, parse as parseCel, serialize as serializeCel } from '@marcbachmann/cel-js';
import { commandDependencies } from './dependencies.ts';
import { markEventParams } from './events.ts';
import { BUILTIN_ERROR_STATUS } from './builtin-errors.ts';
import { loadProfile, type Profile } from './rel.ts';
import { snake } from './storage-ir.ts';
import { idWalker, plain } from './scenario-ids.ts';
import { scaledValue } from './scale.ts';
import { INT64_MIN, INT64_MAX, canonInt, inInt64, irHasBig, outOfInt64 } from './bigint.ts';
import { MOMENT_RE } from './moment.ts';
import { IR_VERSION, normalizeCommand, type Branch, type Command, type CommandSource, type Creates, type Invocation, type SourcePoint } from './command-ir.ts';
export type { Branch, Command, Creates, Invocation } from './command-ir.ts';

export type Dict = Record<string, any>;

// ---------- модель (IR) ----------

export type Field = {
  type: string; values?: string[]; default?: unknown; optional?: boolean;
  enum?: string; model?: string; of?: Field; bits?: 16 | 32; big?: true; scale?: number; unit?: string; normalize?: string[];
  server?: true;   // параметр команды, который ставит сервер (@serverSet)
  file?: true;   // номер файла (File.fileId): по нему сервис выдаёт и убирает файл записи
};

// Представление: именованная выборка агрегатов только для чтения.
export type View = {
  actors: string[];
  params: Record<string, any>;
  relations?: Record<string, { aggregate: string; param: string; many?: boolean }>; // @ref/@refs на параметрах — в guards
  guards?: { expr: string; error: string; name?: string }[];   // до выборки: input, actor, связи параметров
  filter?: string;                              // на каждый агрегат: self, его связи, input, actor
  order: { field: string; desc?: boolean; rel?: { field: string; aggregate: string; target: string } }[];   // последний ключ — всегда id
  projection?: { model: string; fields: Record<string, string>; call?: string };  // результат — модель-проекция, поля — CEL; call — расчёт impl/ целиком (@externalRule с результатом-моделью)
  single?: true;                                // один результат, а не список (#25): запись по id из @filter, нет — NotFound
  page?: { size: number; max: number };         // @page: постраничная выдача (after, limit; ответ — items и cursor)
  count?: true;                                 // @count: счётчик (GET …/count)
  sortable?: string[];                          // @sortable: поля сортировки по выбору клиента (параметр sort)
  // сводка (@groupBy, @totals): ключи (поле или day/month/year от него) и итоги — поля модели строки
  // ключ: field — поле записи (SQL), expr — выражение над self, правилами и связями (Go); fn — отрезок даты
  summary?: { model: string; keys: { name: string; field?: string; expr?: string; fn?: 'day' | 'month' | 'year' | 'week' | 'quarter' }[];
    totals: { name: string; fn: 'count' | 'sum' | 'min' | 'max' | 'avg' | 'median' | 'avgWeighted'; field?: string; expr?: string; weight?: string; cond?: string; shift?: number }[] };
};

export type Aggregate = {
  fields: Record<string, Field>; stateField: string; initial: string; terminal: string[];
  terminalError?: string;
  otherwise?: string;                // @otherwise: отказ в статусах, о которых у команды ничего не сказано
  derived?: Record<string, string>;  // вычисляемые поля (CEL), например total
  rules?: import('./rules.ts').Rules;
  relations?: Record<string, { aggregate: string; field?: string; param?: string; many?: boolean; optional?: boolean }>;
  examples?: Record<string, Dict>;
  invariants: { id: string; expr: string }[];
  checks?: { id: string; expr: string }[];
  indexes?: { fields: { field: string; desc?: boolean }[]; when?: string }[];
  unique?: { field: string; error: string }[];  // @unique: значение поля не повторяется среди агрегатов вида
  commands: Record<string, Command>;
  views: Record<string, View>;
  uniqueBy?: { fields: string[]; error: string; when?: string }[];
  dictionary?: { table: string; enum?: string; enums?: string[]; system?: string[] };
  hasMany?: Record<string, { aggregate: string; field: string; list?: true }>;   // обратные связи (только чтение)
  read?: { none?: true; actors?: string[]; guards?: string[]; guardNames?: (string | null)[] };                 // чтение по id
};
export type NotifyRule = { event: string; when?: string; to: string; text: string; link?: string; key?: string; many?: boolean; opt?: boolean; class?: string; classEnum?: string };
export type IR = { irVersion: typeof IR_VERSION; aggregates: Record<string, Aggregate>; events: Record<string, Dict>; messages?: Record<string, Record<string, Field>>; participant?: string;
  types: Record<string, Record<string, Field>>; enums: Record<string, string[]>; errors: string[];
  labels?: Record<string, string>; builtinErrorLabels?: Record<string, string>; docs?: Record<string, string>; actors: string[]; roles?: string[]; roleEnum?: string;
  namespaces?: Record<string, string>;
  workCalendar?: string;
  commandSources?: Record<string, CommandSource>;
  // где записана проверка: «Агрегат.Команда.@guard#i» (с ограничениями параметров), «Агрегат.Представление.@guard#i», «Агрегат.@readGuard#i»
  checkSources?: Record<string, SourcePoint>;
  // как написана проверка в месте использования — до раскрытия @rule и @let (13): два правила с одним раскрытием различимы
  checkWritten?: Record<string, string>;
  notify?: NotifyRule[]; unnotify?: { event: string; when?: string; key: string }[];
  eventRelations?: Record<string, Record<string, { aggregate: string; field: string; optional?: boolean }>> };

export const eachesOf = (b: Branch): Invocation[] => b.invokesEach;
export const createsOf = (b: Branch): Creates[] => b.creates;
export const branchesOf = (cmd: Command): Branch[] => cmd.branches;

// Параметры команды, которые модель не использует формально (ни в одном CEL как input.<имя>, ни в событии по имени).
// Их эффект пишет агент в impl/ — для такой команды генерируется хук.
export function agentParams(cmd: Command): string[] {
  const deps = commandDependencies(cmd);
  // параметр связи (@ref/@refs) используется, если выражения читают связь
  const viaRel = new Set(Object.entries(cmd.relations ?? {}).filter(([n]) => deps.loads.has(n) || deps.each.has(n)).map(([, r]) => r.param));
  return Object.keys(cmd.params).filter(p => !viaRel.has(p) && !cmd.eventParams?.includes(p) && !deps.paths.has(`input.${p}`));
}

// Состояние для статуса: умолчания полей <- образец base <- образец статуса <- отличия из сценария.
// null означает «поля нет».
export function instantiate(agg: Aggregate, status: string, overrides: Dict = {}): Dict {
  const layers = [
    Object.fromEntries(Object.entries(agg.fields).filter(([, f]) => f.default !== undefined).map(([k, f]) => [k, f.default])),
    Object.fromEntries(Object.entries(agg.fields).filter(([, f]) => (f as any).type === 'json' && !f.optional).map(([k]) => [k, {}])),   // набор значений — пустой, как в Go
    agg.examples?.base ?? {},
    agg.examples?.[status] ?? {},
    overrides,
    { [agg.stateField]: status },
  ];
  const state: Dict = {};
  for (const layer of layers)
    for (const [k, v] of Object.entries(layer))
      if (k === '_comment') continue;
      else if (v === null) delete state[k];
      else state[k] = structuredClone(v);
  return state;
}

// Запись given после образцов (instantiate): без id и без значения обязательного enum исполнители расходились —
// check искал «Note undefined», Go-тест брал пустой ключ; enum без значения Go отклонял по инварианту, а check
// принимал. Бизнес-значение не выдумывается: сценарий получает ошибку с местом. Одно правило для check и gen.
export function givenProblems(agg: Aggregate, type: string, state: Dict): string[] {
  const out: string[] = [];
  if (state.id === undefined || state.id === null || state.id === '')
    out.push(`given: у ${type} нет id — задайте id в given или в образце (@sample)`);
  for (const [k, f] of Object.entries(agg.fields))
    if (k !== agg.stateField && !f.optional && f.type === 'enum' && (state[k] === undefined || state[k] === null))
      out.push(`given: у ${type} нет значения обязательного поля «${k}» (${(f as any).enum}: ${(f.values ?? []).join(', ')}) — задайте его в given или в образце (@sample)`);
  return out;
}

// id записей given по порядку: заданный, иначе из образца статуса или базового (instantiate). Одно правило для
// check (цель без when.on, then без id), id созданных и Go-тестов. Нет id — пустая строка, не «undefined»:
// такую запись раньше отклоняет givenProblems.
export function givenIds(ir: IR, given: Record<string, Dict[]>, t: string): string[] {
  const agg = ir.aggregates[t];
  return (given[t] ?? []).map(d => { const id = d.id ?? instantiate(agg, d[agg.stateField] as string, d).id; return id == null ? '' : String(id); });
}

// Какую запись given проверяет каждая строка then.<T> (R61): явный id, иначе запись того же типа с тем же индексом
// в given. when.on выбирает цель действия, но строки then не перенумеровывает. Одно правило для check, Go-тестов и книги.
export function thenIds(ir: IR, given: Record<string, Dict[]>, t: string, list: Dict[]): (string | undefined)[] {
  const ids = givenIds(ir, given, t);
  return list.map((d, i) => d.id !== undefined && d.id !== null ? String(d.id) : ids[i]);
}

// Что модель говорит про ячейку «состояние × команда».
export type Decision =
  | { kind: 'transition'; to: string[] }
  | { kind: 'forbidden'; error: string }
  | { kind: 'terminal'; error: string }   // запрещено общим правилом для конечных состояний
  | { kind: 'otherwise'; error: string }  // отказ по умолчанию (@otherwise у команды или агрегата)
  | { kind: 'undecided' };

// Статусы, из которых команда действительно выполняется: @from без @forbidden (запрет сильнее, как в decide).
// Одно правило для достижимости (симулятор, analyze), подбора примеров условий, allowed и Go.
export const transitionSources = (cmd: Command): string[] => cmd.from.filter(s => !cmd.forbidden?.[s]);

export function decide(agg: Aggregate, status: string, cmdName: string): Decision {
  const cmd = agg.commands[cmdName];
  if (cmd.forbidden?.[status]) return { kind: 'forbidden', error: cmd.forbidden[status] };
  if (cmd.from.includes(status)) return { kind: 'transition', to: [...new Set(branchesOf(cmd).map(b => b.to ?? status))] };
  if (agg.terminalError && agg.terminal.includes(status)) return { kind: 'terminal', error: agg.terminalError };
  const error = cmd.otherwise ?? agg.otherwise;
  return error ? { kind: 'otherwise', error } : { kind: 'undecided' };
}
// Статусы, где команда отказывает общим правилом, — по видам: конечные (@terminalError) и остальные (@otherwise)
/** Агрегаты, чьи записи держит хоть одна команда (@hold): у их хранилища есть чтение с разделяемой блокировкой. */
export const heldAggregates = (ir: any): Set<string> => new Set(Object.values<any>(ir.aggregates).flatMap(a => Object.values<any>(a.commands ?? {})
  .flatMap(c => (c.hold ?? []).map((n: string) => (c.relations?.[n] ?? a.relations?.[n])?.aggregate).filter(Boolean))));
export function sharedRefusals(agg: Aggregate, cmdName: string): { kind: 'terminal' | 'otherwise'; error: string; states: string[] }[] {
  if (agg.commands[cmdName].factory) return [];
  const out: ReturnType<typeof sharedRefusals> = [];
  for (const s of [...agg.terminal, ...agg.fields[agg.stateField].values!.filter(v => !agg.terminal.includes(v))]) {
    const d = decide(agg, s, cmdName);
    if (d.kind !== 'terminal' && d.kind !== 'otherwise') continue;
    const same = out.find(x => x.kind === d.kind);
    if (same) same.states.push(s); else out.push({ kind: d.kind, error: d.error, states: [s] });
  }
  return out;
}

// Ошибки инструментов (specrt), а не модели: в сценарии then.error они пишутся так же, в Go — specrt.Err<Имя>.
// диапазон целого по ширине (int32, int16): вне — InvalidInput у параметра, нарушение модели у вычисленного
export const intRange = (bits?: number): [number, number] | undefined => (bits === 32 ? [-2147483648, 2147483647] : bits === 16 ? [-32768, 32767] : undefined);
// Диапазон входов explore и parity. В отличие от ширины колонки учитывает формат сценария.
export function scenarioRange(f: Field): [bigint, bigint] {
  if (f.big) return [INT64_MIN, INT64_MAX];
  const [min, max] = intRange(f.bits) ?? [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  return [BigInt(min), BigInt(max)];
}

export const BUILTIN_ERRORS = Object.keys(BUILTIN_ERROR_STATUS);
export const errGo = (e: string) => (BUILTIN_ERRORS.includes(e) ? `specrt.Err${e}` : `domain.Err${e}`);

// Найти агрегат, которому принадлежит команда.
export function ownerOf(ir: IR, cmdName: string): string | undefined {
  if (isHeld(ir)) return once(ir, 'owners', () => {   // поиск спрашивает на каждом шаге: перебор всех видов на большой модели — половина времени
    const m = new Map<string, string>();
    for (const [type, a] of Object.entries(ir.aggregates)) for (const c of Object.keys(a.commands)) if (!m.has(c)) m.set(c, type);
    return m;
  }).get(cmdName);
  for (const type of Object.keys(ir.aggregates)) if (ir.aggregates[type]!.commands[cmdName]) return type;
}
export const viewOwnerOf = (ir: IR, view: string): string | undefined =>
  Object.entries(ir.aggregates).find(([, a]) => a.views?.[view])?.[0];

// Вид id агрегата: text — строка (по умолчанию); number — число из базы (profile: storage.keys: bigint); uuid — UUIDv7 (@idKey("uuid")).
export type IdKind = 'text' | 'number' | 'uuid';
export const idKind = (ir: IR, type: string, profile: Profile | undefined = loadProfile()): IdKind =>
  (ir.aggregates[type] as any)?.key ? (ir.aggregates[type] as any).key.kind   // свой ключ (@idKey, справочник): строка или число, как задано
  : (ir.aggregates[type] as any)?.externalId ? 'uuid' : profile?.storage?.keys === 'bigint' ? 'number' : 'text';
export const idKinds = (ir: IR, profile: Profile | undefined = loadProfile()): Record<string, IdKind> =>
  Object.fromEntries(Object.keys(ir.aggregates).map(t => [t, idKind(ir, t, profile)]));
export const idLooksLike = (kind: IdKind, id: string) => kind === 'number' ? /^[1-9]\d{0,17}$/.test(id)
  : kind === 'uuid' ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) : true;
// ---------- id в сценариях и образцах при числовых ключах: «агрегат_число» ----------
// В сценарии и образце id агрегата с числовым ключом (и с @idKey("uuid")) пишется как kno_case_1: префикс — имя агрегата
// в snake_case (или profile: storage.idPrefix), число — ключ. В домене, базе, API и событиях это "1"
// (у @idKey("uuid") — UUID, выведенный из числа). Перевод — здесь, один для симулятора и Go-тестов.
export const idPrefixes = (ir: IR, profile: Profile | undefined = loadProfile()): Record<string, string> =>
  Object.fromEntries(Object.entries(idKinds(ir, profile)).filter(([, k]) => k !== 'text')
    .map(([a]) => [a, String(profile?.storage?.idPrefix?.[a] ?? snake(a))]));
// UUID агрегата с @idKey("uuid") в сценариях и тестах — из числа: то же считает specrt.ScenarioUUID в Go
export const scenarioUuid = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const domainId = (kind: IdKind, n: number) => (kind === 'uuid' ? scenarioUuid(n) : String(n));
// число за id домена (для «следующего по порядку»); не число и не UUID из сценария — нет
export const idNumber = (kind: IdKind, id: string): number | undefined =>
  kind === 'number' && /^[1-9]\d{0,14}$/.test(id) ? Number(id)
  : kind === 'uuid' && /^00000000-0000-7000-8000-\d{12}$/.test(id) ? Number(id.slice(-12)) : undefined;

export type IdNotation = { prefixes: Record<string, string>; byPrefix: Record<string, string>; kinds: Record<string, IdKind>; re?: RegExp };
export function idNotation(ir: IR, profile: Profile | undefined = loadProfile()): IdNotation {
  const kinds = idKinds(ir, profile), prefixes = idPrefixes(ir, profile);
  const byPrefix = Object.fromEntries(Object.entries(prefixes).map(([a, p]) => [p, a]));
  for (const [a, p] of Object.entries(prefixes)) if (byPrefix[p] !== a) throw new Error(`префикс id «${p}» у двух агрегатов (${a}, ${byPrefix[p]}) — задайте разные в profile.yaml: storage.idPrefix`);
  const ps = Object.values(prefixes).sort((a, b) => b.length - a.length);
  return { prefixes, byPrefix, kinds, re: ps.length ? new RegExp(`(?<![\\w-])(${ps.join('|')})_(\\d+)(?![\\w-])`, 'g') : undefined };
}
// запись -> id домена во всех строках значения (и внутри текста: ссылка «/cases/kno_case_1», составной ключ)
export function resolveIdText<T>(n: IdNotation, v: T): T {
  if (!n.re) return v;
  if (typeof v === 'string') return v.replace(n.re, (_m, p: string, d: string) => domainId(n.kinds[n.byPrefix[p]], Number(d))) as T;
  if (Array.isArray(v)) return v.map(x => resolveIdText(n, x)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveIdText(n, x)])) as T;
  return v;
}
// значение там, где модель ждёт id агрегата want: префикс другого агрегата — ошибка
function wrongPrefix(n: IdNotation, v: unknown, want: string | undefined, where: string, errors: string[]) {
  if (typeof v !== 'string' || !want || !n.prefixes[want]) return;
  const m = /^([a-z][a-z0-9_]*)_(\d+)$/.exec(v);
  const got = m && n.byPrefix[m[1]];
  if (got && got !== want) errors.push(`${where} = «${v}» — это id ${got}, а здесь id ${want} (${n.prefixes[want]}_N)`);
}
// образцы модели (@sample, @sampleFor): проверка префиксов и перевод записи — при записи IR
export function resolveSampleIds(ir: IR, profile: Profile | undefined = loadProfile()): string[] {
  const n = idNotation(ir, profile), errors: string[] = [];
  for (const [t, a] of Object.entries<any>(ir.aggregates)) for (const st of Object.keys(a.examples ?? {}))
    a.examples[st] = momentsOf(ir, a.fields, a.examples[st], errors, `образец ${t}${st === 'base' ? '' : ` (${st})`}`);
  if (!n.re) return errors;
  const walk = idWalker(ir, plain, (_n, v, type, c) => wrongPrefix(n, v, type, c.where, errors));
  for (const [t, a] of Object.entries<any>(ir.aggregates)) for (const [st, ex] of Object.entries<any>(a.examples ?? {})) {
    walk.sample(ex, t, `образец ${t}${st === 'base' ? '' : ` (${st})`}`);
    a.examples[st] = resolveIdText(n, ex);
  }
  return errors;
}
// Сценарии файла: проверка префиксов там, где модель знает вид id, и перевод записи в id домена (на месте).
// Результат по сценарию: errors — чужие префиксы; legend — «id домена -> как записано в сценарии» для сообщений об ошибках.
export type ScenarioIds = { errors: string[]; legend: Map<string, Set<string>> };
export function resolveScenarioIds(ir: IR, file: ScenarioFile, profile: Profile | undefined = loadProfile(), inputsOnly = false): Map<string, ScenarioIds> {
  const n = idNotation(ir, profile), out = new Map<string, ScenarioIds>();
  for (const sc of file.scenarios as any[]) {
    const errors = resolveMoments(ir, sc, inputsOnly);
    if (errors.length) out.set(sc.id, { errors, legend: new Map() });
  }
  // многошаговые (F01): given — один раз, действие и ожидание — по шагам (на месте); ошибки — с номером шага
  const stepOf = (f: Dict, st: Dict, k: number): Dict => {
    const op = st.when ? 'when' : st.query ? 'query' : 'read';
    return { id: f.id, given: k ? {} : f.given, [op]: st[op], then: st.then };
  };
  for (const f of file.flows ?? []) {
    const errors = f.steps.flatMap((st, k) => resolveMoments(ir, stepOf(f, st, k), inputsOnly).map(e => k ? `шаг ${k + 1}: ${e}` : e));
    if (errors.length) out.set(f.id, { errors, legend: new Map() });
  }
  // ответы расчётов (given.rules): моменты и @scale — по модели результата, id — как в then
  for (const sc of [...file.scenarios, ...(file.flows ?? [])] as Dict[]) if (sc.rules) {
    const errors: string[] = [];
    sc.rules = Object.fromEntries(Object.entries<any>(sc.rules).map(([k, v]) => {
      const model = (ir as any).rules?.[k]?.result;
      return [k, model ? resolveIdText(n, momentsOf(ir, (ir as any).types?.[model], v, errors, `given.rules.${k}`)) : v];
    }));
    if (errors.length && !inputsOnly) out.set(sc.id, { errors: [...out.get(sc.id)?.errors ?? [], ...errors], legend: new Map() });
  }
  if (!n.re) return out;
  let cur: ScenarioIds = { errors: [], legend: new Map() };
  const note = (v: unknown) => {
    if (typeof v === 'string') for (const m of v.matchAll(n.re!)) {
      const id = domainId(n.kinds[n.byPrefix[m[1]]], Number(m[2]));
      (cur.legend.get(id) ?? cur.legend.set(id, new Set()).get(id)!).add(m[0]);
    }
  };
  const walk = idWalker(ir, plain, (_n, v, type, c) => { wrongPrefix(n, v, type, c.where, cur.errors); note(v); });
  // только входы (наблюдения diff, parity): then не сверяется, но then.unchanged — гарантия, она проверяется и здесь
  // (по миру перед действием, где id уже разрешены): её записи — тоже id
  const guarantees = (t: any) => (t?.unchanged ? { ...t, unchanged: resolveIdText(n, t.unchanged) } : t);
  const raw = file.rawScenarios ?? [];
  file.scenarios.forEach((sc: any, i: number) => {
    cur = { errors: [...out.get(sc.id)?.errors ?? []], legend: new Map() };
    if (raw[i]) walk.scenario(inputsOnly ? { ...raw[i] as Dict, then: undefined } : raw[i]);
    out.set(sc.id, cur);
    for (const k of ['given', 'when', 'query', 'read', 'then']) if (sc[k]) sc[k] = inputsOnly && k === 'then' ? guarantees(sc[k]) : resolveIdText(n, sc[k]);
  });
  const rawFlows = (file.rawFlows ?? []) as Dict[];
  (file.flows ?? []).forEach((f, i) => {
    cur = { errors: [...out.get(f.id)?.errors ?? []], legend: new Map() };
    const raw = rawFlows[i];
    if (raw) (raw.steps as Dict[]).forEach((st, k) => walk.scenario(inputsOnly ? { ...stepOf(raw, st, k), then: undefined } : stepOf(raw, st, k)));
    out.set(f.id, cur);
    f.given = resolveIdText(n, f.given);
    for (const st of f.steps as Dict[]) for (const k of ['when', 'query', 'read', 'then'])
      if (st[k]) st[k] = inputsOnly && k === 'then' ? guarantees(st[k]) : resolveIdText(n, st[k]);
  });
  return out;
}
// моменты сценария — к строке домена, значения полей с @scale — к целому: given, параметры, then, события, when.at / query.at / read.at.
// Результат — ошибки записи (@scale: лишние знаки после запятой).
function resolveMoments(ir: IR, sc: Dict, inputsOnly: boolean): string[] {
  const A = (t: string): any => (ir.aggregates as any)[t], errors: string[] = [];
  const conv = (fields: any, d: any, where: string) => momentsOf(ir, fields, d, errors, where);
  for (const [t, list] of Object.entries<any>(sc.given ?? {})) if (A(t)) sc.given[t] = list.map((d: any) => conv(A(t).fields, d, `given.${t}`));
  const op = sc.when ?? sc.query ?? sc.read, name = sc.when?.command ?? sc.query?.view;
  const owner = name && Object.keys(ir.aggregates).find(a => (sc.when ? A(a).commands : A(a).views)?.[name]);
  if (owner) op.args = conv((sc.when ? A(owner).commands : A(owner).views)[name].params, op.args, `${sc.when ? 'when' : 'query'}.${name}`);
  if (op?.at !== undefined) op.at = momentOf(op.at);
  // diff прогоняет вход и по старой модели: поля, масштаб и типы then могли измениться.
  if (inputsOnly) return errors;
  const th = sc.then ?? {};
  for (const [t, list] of Object.entries<any>(th.states ?? {})) if (A(t)) th.states[t] = list.map((d: any) => conv(A(t).fields, d, `then.${t}`));
  for (const c of th.created ?? []) if (A(c.type)) c.data = conv(A(c.type).fields, c.data, `then.created.${c.type}`);
  for (const e of th.events ?? []) if (e.data) e.data = conv((ir as any).events?.[e.name], e.data, `then.events.${e.name}`);
  if (sc.read && A(sc.read.type) && th.fields) th.fields = conv(A(sc.read.type).fields, th.fields, `then.${sc.read.type}`);
  // элементы проекции представления и строки сводки — по полям их модели
  const v = sc.query && owner ? A(owner).views[name] : undefined;
  // модель строки — по представлению (проекция или сводка), не по ключу: items и rows в then — синонимы (check), R57
  const row = v?.projection?.model ?? v?.summary?.model;
  for (const k of ['items', 'rows']) if (row && Array.isArray(th[k])) th[k] = th[k].map((d: any) => conv((ir as any).types?.[row], d, `then.${k}`));
  return errors;
}
// Сообщение об ошибке — с id так, как они записаны в сценарии: UUID заменяется записью (она одна),
// к числу — подпись в скобках (за "1" могут стоять и unit_1, и task_1).
// prefix — префикс вида id, который ждёт поле из сообщения (если известен): из записей с одним числом берётся она
export function showIds(legend: Map<string, Set<string>> | undefined, msg: string, prefix?: string): string {
  const notes: string[] = [];
  for (const [id, all] of legend ?? []) {
    const mine = prefix ? [...all].filter(x => x.startsWith(prefix + '_') && /^\d+$/.test(x.slice(prefix.length + 1))) : [];
    const ns = mine.length ? new Set(mine) : all, names = [...ns].join(' | ');
    if (!/^\d+$/.test(id)) { if (msg.includes(id)) { if (ns.size === 1) msg = msg.replaceAll(id, names); else notes.push(`${id} — ${names}`); } }
    else if (msg.includes(`"${id}"`) || (/ids \[/.test(msg) && new RegExp(`(?<![\\w-])${id}(?![\\w-])`).test(msg))) notes.push(`${id} — ${names}`);
  }
  return notes.length ? `${msg}  [${notes.join('; ')}]` : msg;
}
// Номер по шаблону @number: {seq} — число, {seq:5} — с нулями, {yyyy} — год команды в поясе проекта (как specrt.NumberYear
// и FormatNumber в Go). У записей given команды не было: год — у времени сценария без when.at.
export const formatNumber = (template: string, n: number, at = DEFAULT_AT): string => template.replaceAll('{yyyy}', () => dateOf(at).slice(0, 4))
  .replace(/\{seq(?::(\d+))?\}/g, (_m: string, w?: string) => (w ? String(n).padStart(Number(w), '0') : String(n)));
// Обратно: какие номер и год в value по шаблону; год — '', если его в шаблоне нет. Поле может повторяться (2026-7-2026): все его места
// обязаны совпасть. undefined — value не по шаблону.
export function numberOf(template: string, value: string): { seq: number; year: string } | undefined {
  const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = template.replaceAll('{yyyy}', '0000').search(/\{seq/);   // до первого {seq} длина известна: там только текст и годы
  for (let end = value.length; start >= 0 && end > start; end--) {
    const text = value.slice(start, end), seq = Number(text);
    if (!/^\d+$/.test(text)) continue;
    const m = new RegExp(`^${formatNumber(template.replaceAll('{yyyy}', '\0'), seq).split('\0').map(escaped).join('(\\d{4})')}$`).exec(value);
    if (m && new Set(m.slice(1)).size < 2) return { seq, year: m[1] ?? '' };
  }
  return undefined;
}
// Поле @number агрегата из given без значения в сценарии: номер из числа id (kno_case_3 -> КНО-2026-00003), а если id не число —
// по порядку в given. Одинаково в симуляторе и Go-тестах; созданный командой получает следующий номер.
export const givenNumberSeq = (kind: IdKind, id: string, index: number): number => idNumber(kind, id) ?? index + 1;

// Предсказуемый id созданного в сценарии и тестах. Строковый id: «<источник>-r», у фабрики — «<агрегат>-new» (specrt.DerivedIDs).
// Числовой ключ и @idKey("uuid"): следующий по порядку после id этого вида, которые уже есть (specrt.ScenarioIDs):
// в given kno_case_1 и kno_case_2 — созданная будет kno_case_3; UUID — из того же числа.
export const derivedId = (type: string, source: string): string => (source ? `${source}-r` : `${type.toLowerCase()}-new`);
// createsEach: n-й созданный этого вида от одной записи — свой источник id (как NthSource в specrt); первый — сама запись
export const nthSource = (source: string, n: number): string => (n ? `${source}-${n + 1}` : source);
export function nextId(kind: IdKind, existing: Iterable<string>, made = 0): string {
  let max = 0;
  for (const id of existing) max = Math.max(max, idNumber(kind, String(id)) ?? 0);
  return domainId(kind, max + made + 1);
}

// Данные перед каждым шагом многошагового сценария (F01) — для id созданного без id в then.created; одно правило для
// check и Go-тестов: given (с образцами статуса) и созданное прошлыми шагами (then.created: id указан или предсказан по
// тем же данным). Отказ ничего не создаёт.
export function stepWorlds(ir: IR, f: StepsScenario): Record<string, Record<string, Dict>>[] {
  const w: Record<string, Record<string, Dict>> = {};
  for (const [t, list] of Object.entries(f.given)) {
    const a = ir.aggregates[t];
    if (!a) continue;
    const ids = givenIds(ir, f.given, t);
    list.forEach((d, i) => { (w[t] ??= {})[ids[i]] = instantiate(a, d[a.stateField], { ...d, id: ids[i] }); });
  }
  const out: Record<string, Record<string, Dict>>[] = [];
  for (const st of f.steps) {
    out.push(structuredClone(w));
    if (!st.when || 'error' in st.then) continue;
    const type = ownerOf(ir, st.when.command);
    if (!type) continue;
    const sc: CommandScenario = { id: f.id, section: f.section, title: f.title, given: f.given, when: st.when, then: st.then };
    for (const x of st.then.created) {
      let id = x.data.id;
      if (id === undefined) try { id = createdIdOf(ir, sc, type, x.type, x.nth, w); } catch { continue; }
      (w[x.type] ??= {})[String(id)] = { ...x.data, id: String(id) };
    }
    for (const x of st.then.deleted ?? []) delete w[x.type]?.[x.id];
  }
  return out;
}

// id созданного агрегата в сценарии без id в then.created — как в Go-тестах: по правилам модели (DerivedIDs, creates.id).
// self — агрегат команды из given (с вычисляемыми полями); связи в выражении id — не вычислить: id нужен в then.created.
// world — мир перед шагом многошагового сценария (F01): занятые id и запись команды — из него, а не из given
export function createdIdOf(ir: IR, sc: CommandScenario, type: string, crType: string, nth = 0, world?: Record<string, Record<string, Dict>>): string {
  const { celValue, withDerived } = modelValues(ir);
  const cmd: any = ir.aggregates[type].commands[sc.when.command], F = !!cmd.factory;
  const ctx: Dict = { input: sc.when.args, actor: { id: sc.when.as ?? '' } };
  const agg = ir.aggregates[type];
  const list = sc.given[type] ?? [], ids = givenIds(ir, sc.given, type);
  const target = sc.when.on ?? ids[0];
  const data = F || world ? undefined : (sc.when.on ? list[ids.indexOf(sc.when.on)] : list[0]);
  const self = F ? undefined : world ? (world[type]?.[target!] ? withDerived(agg, world[type][target!]) : undefined)
    : data ? withDerived(agg, instantiate(agg, data[agg.stateField], data)) : undefined;
  // id в given (заданный или из образца статуса) или в мире шага
  const taken = (t: string) => (world ? Object.keys(world[t] ?? {}) : givenIds(ir, sc.given, t));
  const auto = (t: string, source: string, made = 0) => (idKind(ir, t) === 'text' ? derivedId(t, source) : nextId(idKind(ir, t), taken(t), made));
  const mainId: string = F ? (cmd.factory.id ? String(celValue(cmd.factory.id, ctx)) : auto(type, '')) : self!.id;
  const own = F && crType === type ? 1 : 0;   // фабрика: первый этого вида — её собственная запись
  if (own && !nth) return mainId;
  // n-й созданный этого вида — в ветке, где их не меньше n+1; createsEach (последние в ветке) — сколько угодно
  const at = nth - own, lists = branchesOf(cmd).map(b => createsOf(b).filter(x => x.aggregate === crType));
  const def = lists.find(l => l.slice(0, at + 1).every(x => x.items === undefined) && l.length > at)?.[at] ?? lists.flatMap(l => l.find(x => x.items !== undefined) ?? [])[0];
  if (!def?.id) return auto(crType, def?.items === undefined ? mainId : nthSource(mainId, at), nth);
  if (def.items !== undefined) throw new Error(`id созданного ${crType} считается по элементу списка (${def.id}) — укажите id в then.created`);
  try { return String(celValue(def.id, { ...ctx, self: F ? { id: mainId } : self })); }
  catch { throw new Error(`id созданного ${crType} не вычислить по given (${def.id}) — укажите id в then.created`); }
}

// ---------- сценарии ----------

// as — кто именно выполняет (actor.id в CEL); нет — пусто. on — id агрегата, если в given их несколько (иначе первый).
// at — время команды (now): момент RFC 3339; нет — DEFAULT_AT
export type When = { command: string; args: Dict; actor: string; as?: string; on?: string; at?: string };
export type Then =
  | { error: string; unchanged?: Unchanged }
  | { states: Record<string, Dict[]>; created: { type: string; data: Dict; nth: number }[]; deleted?: { type: string; id: string }[]; events: EventExpect[];   // nth — какой по счёту этого вида
      notified?: Dict[];       // уведомления (@notify) по порядку: { to, text, link?, key? }; нет ключа — не проверяются
      withdrawn?: string[];    // ключи снятых уведомлений (@unnotify)
      unchanged?: Unchanged;   // что осталось как до действия (F02)
      eventsInOrder?: true };  // события — в порядке записи в events (F02)
// then.unchanged (F02): записи (вид; id — если записей вида несколько) — все поля или перечисленные; others — все записи,
// которых нет в then. id — значение (не ключ YAML): его переводит resolveIdText, как остальные id сценария.
export type Unchanged = { records: { type: string; id?: string; fields: string[] | 'all' }[]; others?: true };
// Событие в then: имя или { Имя: { поле: значение } } — проверяются только перечисленные поля.
export type EventExpect = { name: string; data?: Dict };
// Запрос к представлению: query: { Имя: { параметры }, by, as }; then: { ids: [...] } (по порядку) или { error }.
// limit, after — страница (@page): сколько и после какой записи (её id)
// count — счётчик (@count): then: { count: N }
export type Query = { view: string; args: Dict; actor: string; as?: string; at?: string; limit?: number; after?: string; count?: true; sort?: string };
// then запроса: ids — агрегаты по порядку; items — проекции по порядку (сравниваются указанные поля)
// more — есть ли следующая страница (@page)
export type QueryThen = { error: string } | { ids: string[]; more?: boolean } | { items: Dict[]; result?: true } | { count: number } | { rows: Dict[] };
// Чтение по id: read: { Homework: hw-1, by, as }; then: { Homework: { поля } } или { error }.
export type Read = { type: string; id: string; actor: string; as?: string; at?: string };
export type ReadThen = { error: string } | { fields: Dict };
type Common = {
  id: string; section: string; title: string; why?: string;
  given: Record<string, Dict[]>; // тип агрегата -> отличия от образца (несколько агрегатов вида — списком)
};
export type CommandScenario = Common & { when: When; then: Then; rules?: Record<string, boolean>; query?: undefined; read?: undefined };
export type QueryScenario = Common & { query: Query; then: QueryThen; when?: undefined; read?: undefined };
export type ReadScenario = Common & { read: Read; then: ReadThen; when?: undefined; query?: undefined };
// Многошаговый сценарий (F01): given → шаги; шаг — действие (команда, запрос или чтение) и его ожидание.
// Мир шага — мир после прошлого шага (после ожидаемого отказа — прежний); время и участник — свои у шага.
export type Step =
  | { title?: string; when: When; then: Then; query?: undefined; read?: undefined }
  | { title?: string; query: Query; then: QueryThen; when?: undefined; read?: undefined }
  | { title?: string; read: Read; then: ReadThen; when?: undefined; query?: undefined };
export type StepsScenario = Common & { steps: Step[]; rules?: Record<string, boolean>; index: number };   // index — место в файле среди всех сценариев
export type Scenario = CommandScenario | QueryScenario | ReadScenario;
export type ScenarioFile = {
  title: string; intro?: string;
  sections: Record<string, { title: string; text?: string }>;
  scenarios: Scenario[];
  flows?: StepsScenario[];    // многошаговые (F01): у каждого index — место в файле
  rawScenarios?: unknown[];
  rawFlows?: unknown[];       // то же для flows
  flowPoints?: SourcePoint[]; // где в файле многошаговые (id)   // после раскрытия примеров, до упрощения записи
  momentWarnings?: Diagnostic[];   // моменты не RFC 3339 в проекте без часов (R53)
};

export function loadIR(path: string): IR {
  return parseIR(readFileSync(path, 'utf8'), path);
}

export function parseIR(text: string, path: string): IR {
  const ir = JSON.parse(text);
  const invalid = (why: string): never => { throw new Error(`${path}: ${why} — пересоберите модель (specscript ir)`); };
  const record = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (ir?.irVersion !== undefined && ir.irVersion !== IR_VERSION) invalid(`неподдерживаемая версия IR: ${ir.irVersion}`);
  if (!record(ir?.aggregates)) invalid('нет агрегатов IR');
  for (const [an, a] of Object.entries<Aggregate>(ir.aggregates)) {
    if (!record(a?.commands)) invalid(`${an}: нет команд IR`);
    a.views ??= {};
    for (const [cn, cmd] of Object.entries(a.commands)) {
      if (!Array.isArray(cmd?.actors) || !Array.isArray(cmd.from) || !record(cmd.params))
        invalid(`${an}.${cn}: неверное описание команды`);
      // Старые снимки читает, в частности, migrate-ids.
      const plan = ir.irVersion === undefined ? normalizeCommand(cmd) : cmd;
      if (['set', 'to', 'emits', 'creates'].some(k => k in plan) ||
          !Array.isArray(plan.branches) || !plan.branches.length || plan.branches.some(b =>
            !b || ![b.emits, b.creates, b.invokes, b.invokesEach].every(Array.isArray) ||
            b.creates.some(c => !c?.aggregate || !c.status) ||
            [...b.invokes, ...b.invokesEach].some(i => !i?.command || !i.relation)))
        invalid(`${an}.${cn}: неверный план команды`);
      a.commands[cn] = plan;
    }
  }
  ir.irVersion = IR_VERSION;
  markEventParams(ir);   // в снимках до 1.42 их нет
  return ir;
}

// Ключи с большой буквы — типы/команды, остальные — служебные (by, events, error, created).
const typed = (o: Dict): Record<string, Dict> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => /^[A-Z]/.test(k)).map(([k, v]) => [k, v ?? {}]));
// то же, но значение — список: { Homework: {...} } и { Homework: [{...}, {...}] }
const typedList = (o: Dict): Record<string, Dict[]> =>
  Object.fromEntries(Object.entries(typed(o)).map(([k, v]) => [k, Array.isArray(v) ? v.map(x => x ?? {}) : [v]]));

// После проверки формы в scenario-yaml.ts каждое действие и каждый результат однозначны.
function parseWhen(o: Dict): When {
  const keys = Object.keys(typed(o));
  return { command: keys[0], args: o[keys[0]] ?? {}, actor: o.by, ...(o.as !== undefined ? { as: String(o.as) } : {}), ...(o.on !== undefined ? { on: String(o.on) } : {}),
    ...(o.at !== undefined ? { at: String(o.at instanceof Date ? o.at.toISOString() : o.at) } : {}) };
}

function parseUnchanged(o: Dict): Unchanged {
  const records = Object.entries(o).filter(([type]) => /^[A-Z]/.test(type)).flatMap(([type, v]): Unchanged['records'] =>
    v === 'all' || Array.isArray(v) ? [{ type, fields: v as string[] | 'all' }]
      : Object.entries(v as Dict).map(([id, fields]) => ({ type, id: String(id), fields: fields as string[] | 'all' })));
  return { records, ...(o.others === true ? { others: true as const } : {}) };
}

function parseThen(o: Dict): Then {
  const unchanged = o.unchanged ? { unchanged: parseUnchanged(o.unchanged) } : {};
  if (o.error) return { error: o.error, ...unchanged };
  // created: { Account: {...}, Child: {...} } — созданные агрегаты; несколько одного вида — списком в порядке создания
  const created = Object.entries(typedList(o.created ?? {})).flatMap(([type, list]) => list.map((data, nth) => ({ type, data, nth })));
  const events = (o.events ?? []).map((e: any): EventExpect => {
    if (typeof e === 'string') return { name: e };
    const k = Object.keys(e);
    return { name: k[0], data: e[k[0]] ?? {} };
  });
  // deleted: { Owner: id } или { Owner: [id, id] } — записи, которые команда удалила (@delete)
  const deleted = Object.entries((o.deleted ?? {}) as Dict).flatMap(([type, ids]) => [ids].flat().map(id => ({ type, id: String(id) })));
  return { states: typedList(o), created, ...(deleted.length ? { deleted } : {}), events, ...(o.notified ? { notified: o.notified } : {}), ...(o.withdrawn ? { withdrawn: o.withdrawn.map(String) } : {}),
    ...unchanged, ...(o.eventsInOrder === true ? { eventsInOrder: true as const } : {}) };
}

function parseQuery(o: Dict): Query {
  const keys = Object.keys(typed(o));
  return { view: keys[0], args: o[keys[0]] ?? {}, actor: o.by, ...(o.as !== undefined ? { as: String(o.as) } : {}),
    ...(o.limit !== undefined ? { limit: o.limit } : {}), ...(o.after !== undefined ? { after: String(o.after) } : {}), ...(o.count ? { count: true as const } : {}),
    ...(o.sort !== undefined ? { sort: String(o.sort) } : {}),
    ...(o.at !== undefined ? { at: String(o.at instanceof Date ? o.at.toISOString() : o.at) } : {}) };
}

function parseQueryThen(o: Dict): QueryThen {
  if (o.error) return { error: o.error };
  if (o.result) return { items: [o.result], result: true };   // один результат — список из одной строки
  if (Array.isArray(o.items)) return { items: o.items.map((x: any) => x ?? {}) };
  if (Number.isInteger(o.count)) return { count: o.count };
  if (Array.isArray(o.rows)) return { rows: o.rows.map((x: any) => x ?? {}) };
  return { ids: o.ids.map(String), ...(o.more !== undefined ? { more: o.more } : {}) };
}

function parseRead(o: Dict): Read {
  const keys = Object.keys(typed(o));
  return { type: keys[0], id: String(o[keys[0]]), actor: o.by, ...(o.as !== undefined ? { as: String(o.as) } : {}),
    ...(o.at !== undefined ? { at: String(o.at instanceof Date ? o.at.toISOString() : o.at) } : {}) };
}

function parseReadThen(o: Dict): ReadThen {
  if (o.error) return { error: o.error };
  const t = Object.entries(typed(o));
  return { fields: t[0][1] };
}

// шаг многошагового сценария; at нет — время прошлого шага (у первого — как у одиночного сценария: нет)
function parseStep(o: Dict, n: number, steps: Dict[]): Step {
  const title = o.title !== undefined ? { title: String(o.title) } : {};
  const at = o.when?.at ?? o.query?.at ?? o.read?.at;
  const prev = at === undefined ? steps.slice(0, n).reverse().map(x => x.when?.at ?? x.query?.at ?? x.read?.at).find(x => x !== undefined) : undefined;
  const timed = (x: Dict) => (prev !== undefined ? { ...x, at: prev } : x);
  if (o.read) return { ...title, read: parseRead(timed(o.read)), then: parseReadThen(o.then) };
  if (o.query) return { ...title, query: parseQuery(timed(o.query)), then: parseQueryThen(o.then) };
  return { ...title, when: parseWhen(timed(o.when)), then: parseThen(o.then) };
}

// Момент сценария не в форме RFC 3339 с поясом (when.at, query.at, read.at, строка examples, шаг) — ошибка всегда, одно
// правило для check, gen, render, diff, parity и fmt (1.17: строгая форма для всех; до 1.17 у операции без часов —
// предупреждение). Ошибка — первое место файла с координатами; остальные — числом (переход: specscript migrate strict).
export function scenarioMoments(_path: string, moments: MomentIssue[], _ir?: IR): Diagnostic[] {
  if (!moments.length) return [];
  const [first] = moments, more = moments.length - 1;
  throw new InputError({ ...first.diagnostic, code: 'scenario.moment',
    message: `${first.diagnostic.message}${more ? `; так же ещё ${more} в этом файле` : ''} (перевести все: specscript migrate strict)` });
}
export function loadScenarios(path: string, points?: SourcePoint[], register?: ReturnType<typeof scenarioNames>, ir?: IR, text = readFileSync(path, 'utf8')): ScenarioFile {
  const moments: MomentIssue[] = [];
  const doc = scenarioDocument(text, path, { points, register, moments, ir }).doc;
  doc.momentWarnings = scenarioMoments(path, moments, ir);
  delete doc.fixtures;
  // сценарии как записаны — для обхода по типам модели (src/scenario-ids.ts): вид id проверяется до упрощения записи
  const all: Dict[] = doc.scenarios;
  const flows = all.map((s, index) => ({ s, index })).filter(x => x.s.steps);
  // points — по всем сценариям файла; одиночным — свои по порядку, многошаговым — flowPoints
  if (points && flows.length) {
    const start = points.length - all.length;
    doc.flowPoints = flows.map(x => points[start + x.index]);
    for (const x of [...flows].reverse()) points.splice(start + x.index, 1);
  }
  doc.rawFlows = structuredClone(flows.map(x => x.s));
  doc.flows = flows.map(({ s, index }) => ({ ...s, index, given: typedList(s.given ?? {}),
    steps: s.steps.map(parseStep), ...(s.given?.rules ? { rules: s.given.rules } : {}) }));
  doc.rawScenarios = structuredClone(all.filter(s => !s.steps));
  doc.scenarios = all.filter(s => !s.steps).map((s: Dict) => {
    const given = typedList(s.given ?? {});
    if (s.read) return { ...s, given, read: parseRead(s.read), then: parseReadThen(s.then) };
    if (s.query) return { ...s, given, query: parseQuery(s.query), then: parseQueryThen(s.then), ...(s.given?.rules ? { rules: s.given.rules } : {}) };
    // given.rules — ответы внешних правил (@externalRule): { имя: true | false }, по умолчанию выполнено; расчёт — { имя: { поля } }
    return { ...s, given, when: parseWhen(s.when), then: parseThen(s.then), ...(s.given?.rules ? { rules: s.given.rules } : {}) };
  });
  return doc;
}

// Компактная запись для людей: Invoice { status: Draft, lines: [] }
export const compact = (type: string, data: Dict): string => {
  const body = Object.keys(data).length ? ' ' + stringifyYaml(data, { collectionStyle: 'flow' }).trim() : '';
  return type + body;
};

// ---------- CEL ----------
// Деньги — целые числа (минимальные единицы). CEL строго различает int и double,
// поэтому целые JS-числа передаются как BigInt (int в CEL) и возвращаются обратно.

// Строки — так же, как в Go (specrt): у встроенных в cel-js trim/lowerAscii/matches другая семантика
// (lowerAscii трогает кириллицу, trim — другой набор пробелов, matches — RegExp без флага u).
// Их имена переопределить нельзя, поэтому вызовы переименовываются перед вычислением (вне литералов); replace — тоже
// (в cel-js его нет, но в расширениях CEL replace — замена подстроки, а у нас — по выражению: имя не должно совпасть).
//   trim — пробельные символы по краям, как strings.TrimSpace (unicode.IsSpace);
//   lowerAscii — только A–Z; matches — поиск в любом месте, как regexp.MatchString (выражение проверено на RE2 в модели).
const SPACE = '[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const trimRe = new RegExp(`^${SPACE}+|${SPACE}+$`, 'gu');
const reCache = new Map<string, RegExp>();
// нормализация параметра (@trim, @lowerAscii) — те же функции, что trim()/lowerAscii() в CEL
export const NORMALIZE: Record<string, (x: string) => string> = {
  trim: x => x.replace(trimRe, ''), lowerAscii: x => x.replace(/[A-Z]/g, c => c.toLowerCase()), lower: x => x.toLowerCase() };
// ---------- момент (utcDateTime): строка в UTC до секунды — как specrt.Moment в Go ----------
// Момент сценария: RFC 3339 с поясом; без пояса или не момент — как есть (сравнение покажет расхождение).
export const momentOf = (s: unknown): unknown => {
  if (typeof s !== 'string' || !MOMENT_RE.test(s)) return s;
  const ms = Date.parse(s);
  return isNaN(ms) ? s : new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');
};
// пояс проекта (profile.yaml: project.timezone)
let TZ: string | undefined;
const tz = () => (TZ ??= loadProfile()?.project?.timezone ?? 'UTC');
const zones = new Map<string, Intl.DateTimeFormat>();   // создать разбор пояса на порядок дороже, чем применить
const zoneFormat = (zone: string) => zones.get(zone) ?? zones.set(zone, new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })).get(zone)!;
const zoneParts = (zone: string, ms: number) => Object.fromEntries(zoneFormat(zone).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
const zoneOffset = (zone: string, ms: number) => { const p = zoneParts(zone, ms); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000; };
// date(m) — дата момента в поясе проекта; endOfDay(d) — 23:59:59 дня d в поясе проекта (как specrt.DateOf, specrt.EndOfDay)
export const dateOf = (m: string, zone = tz()) => { const p = zoneParts(zone, Date.parse(m)); return `${p.year}-${p.month}-${p.day}`; };
export const endOfDay = (d: string, zone = tz()) => {
  const local = Date.parse(`${d}T23:59:59Z`);
  let ms = local - zoneOffset(zone, local);
  ms = local - zoneOffset(zone, ms);
  return momentOf(new Date(ms).toISOString()) as string;
};
// atTime(d, "ЧЧ:ММ") — это время дня d в поясе проекта (как specrt.AtTime). Часы перевели: если такое время в этот день
// бывает дважды — первое; если его нет — на столько же позже (02:30 → 03:30)
export const atTime = (d: string, hhmm: string, zone = tz()) => {
  const local = Date.parse(`${d}T${hhmm}:00Z`), DAY = 86400000;
  const at = [local - zoneOffset(zone, local - DAY), local - zoneOffset(zone, local + DAY)];
  const real = at.filter(ms => ms + zoneOffset(zone, ms) === local);
  return momentOf(new Date(real.length ? Math.min(...real) : Math.max(...at)).toISOString()) as string;
};
// addMinutes(m, n): результат вне 0001–9999 годов не записать моментом — отказ, как переполнение (specrt.AddMinutes)
const FIRST = Date.parse('0001-01-01T00:00:00Z') / 1000, LAST = Date.parse('9999-12-31T23:59:59Z') / 1000;
export const addMinutes = (m: string, n: bigint) => {
  const at = BigInt(Date.parse(m) / 1000) + n * 60n;
  if (at < BigInt(FIRST) || at > BigInt(LAST)) return stop(INT_OVERFLOW, 'момент вне 0001–9999 годов');
  return momentOf(new Date(Number(at) * 1000).toISOString()) as string;
};
// addMonths(d, n): календарные месяцы; такого числа в месяце нет — последний его день (как specrt.AddMonths). Вне
// 0001–9999 годов — отказ. Неверная дата — как есть, её число — 0 (её не пропускает проверка входа)
const DATE = /^(\d{4})-(\d\d)-(\d\d)$/;
export const calendarDay = (d: string) => { const m = DATE.exec(d), t = new Date(`${d}T00:00:00Z`); return m && !isNaN(t.getTime()) && t.toISOString().startsWith(d) ? m.slice(1).map(Number) : undefined; };
export const addMonths = (d: string, n: bigint) => {
  const p = calendarDay(d);
  if (!p) return d;
  const at = BigInt(p[0] * 12 + p[1] - 1) + n;
  if (at < 12n || at >= 120000n) return stop(INT_OVERFLOW, 'дата вне 0001–9999 годов');
  const year = Number(at / 12n), month = Number(at % 12n), last = new Date(0);
  last.setUTCFullYear(year, month + 1, 0);
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(Math.min(p[2], last.getUTCDate())).padStart(2, '0')}`;
};
export const dayOfMonth = (d: string) => BigInt(calendarDay(d)?.[2] ?? 0);
// время сценария без when.at — одно для всех (команда с now пишет его)
export const DEFAULT_AT = momentOf('2026-01-01T09:00:00+03:00') as string;
// значения полей-моментов (и списков, и во вложенных структурах) — к строке домена;
// полей с @scale — к целому (запись «60,00» -> 6000); ошибки записи — в errors (where — где значение)
export function momentsOf(ir: IR, fields: Record<string, Field> | undefined, data: unknown, errors: string[] = [], where = ''): unknown {
  if (!fields || !data || typeof data !== 'object' || Array.isArray(data)) return data;
  const conv = (f: any, v: any, at: string): any => f?.type === 'utcDateTime' ? momentOf(v)
    : f?.type === 'int' && typeof v === 'bigint' && !f.big ? (errors.push(`${at}: «${v}» — число вне точного диапазона целых сценария (у поля нет @bigint)`), v)
    : f?.type === 'int' && f.scale ? (r => ('error' in r ? (errors.push(`${at}: ${r.error}`), v) : r.value))(scaledValue(f.scale, v, f.big))
    : f?.type === 'list' && Array.isArray(v) ? v.map(x => conv(f.of, x, at))
    : f?.type === 'model' ? momentsOf(ir, (ir as any).types?.[f.model], v, errors, at) : v;
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, conv(fields[k], v, where ? `${where}.${k}` : k)]));
}

// Отказ целой арифметики — как specrt (int64.go): результат вне int64, деление на ноль. aggregate — чьё выражение считалось.
export const INT_OVERFLOW = 'int64-overflow', INT_DIV_ZERO = 'division-by-zero';
export class ArithmeticError extends RangeError {
  readonly id: string; aggregate?: string;
  constructor(id: string, message: string) { super(message); this.id = id; }
}
// Первый отказ текущего вычисления (celValue): CEL поглощает ошибку в `x || true`, а Go вычисляет слева направо и
// прерывается на первой — как и чтение записи, которой нет (Missing).
let arithmetic: ArithmeticError | undefined;
const stop = (id: string, message: string): never => { throw arithmetic ??= new ArithmeticError(id, message); };
const int64 = (v: bigint): bigint => (inInt64(v) ? v : stop(INT_OVERFLOW, `${outOfInt64(v)}: переполнение`));
const divisor = (b: bigint): bigint => (b === 0n ? stop(INT_DIV_ZERO, 'деление на ноль') : b);
const noOverload = (op: string, a: unknown, b: unknown): never => { throw new Error(`no such overload: ${typeof a} ${op} ${typeof b}`); };
const ints = (op: string, a: unknown, b: unknown): true => (typeof a === 'bigint' && typeof b === 'bigint' ? true : noOverload(op, a, b));

// литералы словаря — структуры проекций (поля разных типов): без требования однородности
const env = new Environment({ unlistedVariablesAreDyn: true, homogeneousAggregateLiterals: false })
  .registerFunction('addDays(string, int): string', (d: string, n: bigint) => {
    const t = new Date(d + 'T00:00:00Z');
    if (isNaN(t.getTime())) return d;
    t.setUTCDate(t.getUTCDate() + Number(n));
    return t.toISOString().slice(0, 10);
  })
  .registerFunction('addMonths(string, int): string', (d: string, n: bigint) => addMonths(d, n))
  .registerFunction('dayOfMonth(string): int', (d: string) => dayOfMonth(d))
  .registerFunction('sum(list<dyn>): int', (l: bigint[]) => int64(l.reduce((a, b) => a + b, 0n)))
  // арифметика выражений (arithRewrite): + — ещё и склейка строк и списков
  .registerFunction('specAdd(dyn, dyn): dyn', (a: any, b: any) => typeof a === 'bigint' && typeof b === 'bigint' ? int64(a + b)
    : Array.isArray(a) && Array.isArray(b) ? [...a, ...b] : typeof a === 'string' && typeof b === 'string' ? a + b : noOverload('+', a, b))
  .registerFunction('specSub(dyn, dyn): int', (a: bigint, b: bigint) => int64(ints('-', a, b) && a - b))
  .registerFunction('specMul(dyn, dyn): int', (a: bigint, b: bigint) => int64(ints('*', a, b) && a * b))
  .registerFunction('specDiv(dyn, dyn): int', (a: bigint, b: bigint) => int64(ints('/', a, b) && a / divisor(b)))
  .registerFunction('specMod(dyn, dyn): int', (a: bigint, b: bigint) => int64(ints('%', a, b) && a % divisor(b)))
  .registerFunction('specNeg(dyn): int', (a: bigint) => int64(ints('-', a, 0n) && -a))
  .registerFunction('date(string): string', (m: string) => dateOf(m))
  .registerFunction('merge(map, map): map', (a: any, b: any) => {
    // набор значений b поверх a, null удаляет ключ — как specrt.JSONMerge
    const entries = (x: any): [string, unknown][] => (x instanceof Map ? [...x] : Object.entries(x ?? {}));
    const out = new Map(entries(a));
    for (const [k, v] of entries(b)) if (v === null) out.delete(k); else out.set(k, v);
    return a instanceof Map ? out : Object.fromEntries(out);
  })
  .registerFunction('endOfDay(string): string', (d: string) => endOfDay(d))
  .registerFunction('startOfDay(string): string', (d: string) => atTime(d, '00:00'))
  .registerFunction('atTime(string, string): string', (d: string, t: string) => atTime(d, t))
  .registerFunction('addMinutes(string, int): string', (m: string, n: bigint) => addMinutes(m, n))
  // полных минут от a до b (как specrt.MinutesBetween): неполная минута не считается, b раньше — отрицательное
  .registerFunction('minutesBetween(string, string): int', (a: string, b: string) => BigInt(Math.trunc((Date.parse(b) - Date.parse(a)) / 60000)))
  .registerFunction('string.specTrim(): string', (x: string) => x.replace(trimRe, ''))
  .registerFunction('string.specLowerAscii(): string', (x: string) => x.replace(/[A-Z]/g, c => c.toLowerCase()))
  .registerFunction('string.lower(): string', (x: string) => x.toLowerCase())   // как strings.ToLower (Unicode)
  // как specrt.Words: слова (между пробелами) в нижнем регистре
  .registerFunction('words(string): list<string>', (x: string) => x.toLowerCase().split(/\s+/).filter(Boolean))
  .registerFunction('string.specMatches(string): bool', (x: string, re: string) => {
    if (!reCache.has(re)) reCache.set(re, new RegExp(re, 'u'));
    return reCache.get(re)!.test(x);
  });

// производственный календарь (@workCalendar) для addWorkDays / workDaysBetween — как specrt.WorkCalendar в Go.
// Источник задаёт симулятор (года — из given); года нет — NoWorkCalendarError: команда отказывает ошибкой NoWorkCalendar.
export class NoWorkCalendarError extends Error { constructor(year: number) { super(`нет производственного календаря на ${year} год`); } }
let calendarSource: (year: number) => { holidays?: string[]; workdays?: string[] } | undefined = () => undefined;
export const setWorkCalendar = (f: typeof calendarSource) => { calendarSource = f; };
const isWorkDay = (t: Date): boolean => {
  const y = calendarSource(t.getUTCFullYear());
  if (!y) throw new NoWorkCalendarError(t.getUTCFullYear());
  const d = t.toISOString().slice(0, 10);
  if ((y.workdays ?? []).includes(d)) return true;
  if ((y.holidays ?? []).includes(d)) return false;
  return t.getUTCDay() !== 0 && t.getUTCDay() !== 6;
};
env.registerFunction('addWorkDays(string, int): string', (d: string, n: bigint) => {
  const t = new Date(d + 'T00:00:00Z');
  if (isNaN(t.getTime())) return d;
  let k = Number(n); const step = k < 0 ? -1 : 1; k = Math.abs(k);
  while (k > 0) { t.setUTCDate(t.getUTCDate() + step); if (isWorkDay(t)) k--; }
  return t.toISOString().slice(0, 10);
})
  .registerFunction('workDaysBetween(string, string): int', (a: string, b: string) => {
    let ta = new Date(a + 'T00:00:00Z'), tb = new Date(b + 'T00:00:00Z');
    if (isNaN(ta.getTime()) || isNaN(tb.getTime())) return 0n;
    let sign = 1n;
    if (tb < ta) { [ta, tb] = [tb, ta]; sign = -1n; }
    let n = 0n;
    for (const t = new Date(ta); ; ) { t.setUTCDate(t.getUTCDate() + 1); if (t > tb) break; if (isWorkDay(t)) n++; }
    return sign * n;
  });

// Рабочие часы (addWorkHours, workHoursBetween) — как WorkCalendar.AddWorkHours / WorkHoursBetween в Go: рабочий день —
// все его сутки [00:00, 24:00) в поясе проекта (в день перехода на летнее время — 23 или 25 часов), нерабочий — ноль.
const HOUR = 3600_000;
// полночь даты d (ГГГГ-ММ-ДД) в поясе — как time.Date(…, 0, 0, 0, 0, loc)
const midnight = (d: string, zone: string) => {
  const local = Date.parse(`${d}T00:00:00Z`);
  const ms = local - zoneOffset(zone, local);
  return local - zoneOffset(zone, ms);
};
const nextDate = (d: string) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
// день момента ms в поясе: дата, начало, начало следующего
const dayOf = (ms: number, zone: string) => {
  const p = zoneParts(zone, ms), d = `${p.year}-${p.month}-${p.day}`;
  return { d, start: midnight(d, zone), end: midnight(nextDate(d), zone) };
};
const workDate = (d: string) => isWorkDay(new Date(d + 'T00:00:00Z'));
const isMoment = (m: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(m) && !isNaN(Date.parse(m));
export const addWorkHours = (m: string, n: number, zone = tz()): string => {
  if (!isMoment(m) || n === 0) return m;
  let t = Date.parse(m), rest = Math.abs(n) * HOUR;
  if (n > 0) for (;;) {
    const { d, end } = dayOf(t, zone);
    if (workDate(d)) { if (rest <= end - t) return momentOf(new Date(t + rest).toISOString()) as string; rest -= end - t; }
    t = end;
  }
  for (;;) {
    let day = dayOf(t, zone);
    if (day.start === t) day = dayOf(t - 1000, zone);   // ровно полночь: назад — это предыдущий день
    if (workDate(day.d)) { if (rest <= t - day.start) return momentOf(new Date(t - rest).toISOString()) as string; rest -= t - day.start; }
    t = day.start;
  }
};
export const workHoursBetween = (a: string, b: string, zone = tz()): number => {
  if (!isMoment(a) || !isMoment(b)) return 0;
  let ta = Date.parse(a), tb = Date.parse(b), sign = 1;
  if (tb < ta) { [ta, tb] = [tb, ta]; sign = -1; }
  let total = 0;
  for (let t = ta; t < tb; ) {
    const { d, end } = dayOf(t, zone), e = Math.min(end, tb);
    if (workDate(d)) total += e - t;
    t = e;
  }
  return sign * Math.floor(total / HOUR);
};
env.registerFunction('addWorkHours(string, int): string', (m: string, n: bigint) => addWorkHours(m, Number(n)))
  .registerFunction('workHoursBetween(string, string): int', (a: string, b: string) => BigInt(workHoursBetween(a, b)));

// s.replace(re, repl) — все совпадения заменены строкой repl как есть ($1 не подставляется), как regexp.ReplaceAllLiteralString:
// пустое совпадение сразу после предыдущего не заменяется, после совпадения поиск сдвигается минимум на символ.
export const replaceAll = (s: string, re: string, repl: string): string => {
  if (!reCache.has(re)) reCache.set(re, new RegExp(re, 'u'));
  const r = new RegExp(reCache.get(re)!.source, 'gu');
  let out = '', last = 0, pos = 0;
  while (pos <= s.length) {
    r.lastIndex = pos;
    const m = r.exec(s);
    if (!m) break;
    const a0 = m.index, a1 = a0 + m[0].length;
    out += s.slice(last, a0);
    if (a1 > last || a0 === 0) out += repl;
    last = a1;
    const width = pos < s.length ? String.fromCodePoint(s.codePointAt(pos)!).length : 1;
    pos = pos + width > a1 ? pos + width : a1;
  }
  return out + s.slice(last);
};
env.registerFunction('string.specReplace(string, string): string', (s: string, re: string, repl: string) => replaceAll(s, re, repl));

const renamed = new Map<string, string>();
function rewrite(expr: string): string {
  if (renamed.has(expr)) return renamed.get(expr)!;
  let out = '', i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === "'" || ch === '"') {   // литерал — как есть
      let j = i + 1;
      while (j < expr.length && expr[j] !== ch) j += expr[j] === '\\' ? 2 : 1;
      out += expr.slice(i, j + 1); i = j + 1; continue;
    }
    const m = /^\.(trim|lowerAscii|matches|replace)\s*\(/.exec(expr.slice(i));
    if (m) { out += `.spec${m[1][0].toUpperCase()}${m[1].slice(1)}(`; i += m[0].length; continue; }
    // null — dyn(null): иначе cel-js не примет `c ? 'Request' : null` (ветки разных типов); в Go это необязательное значение
    if (/^null\b/.test(expr.slice(i)) && !/[\w.]/.test(expr[i - 1] ?? '')) { out += 'dyn(null)'; i += 4; continue; }
    out += ch; i++;
  }
  renamed.set(expr, out);
  return out;
}

// Внутри CEL целые точные. На границе сценария сохранение в number допустимо
// только при однозначном представлении — в том числе внутри списка или объекта.
export function scenarioInteger(v: bigint | number): number {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new RangeError(`«${v}» — число вне точного диапазона целых сценария`);
  return n;
}

const toCel = (v: unknown): unknown =>
  typeof v === 'number' && Number.isInteger(v) ? BigInt(scenarioInteger(v))
  : Array.isArray(v) ? v.map(toCel)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toCel(x)]))
  : v;
// модель с @bigint: целое вне точного диапазона number — bigint (поле без отметки проверит запись), вне int64 — ошибка
const bigFromCel = (v: bigint) => { if (!inInt64(v)) throw new RangeError(`${outOfInt64(v)}: переполнение`); return canonInt(v); };
// целое результата (итоги сводок, вычисления): без @bigint в модели — точно до 2^53, с ним — до int64
export type IntegerResult = (v: bigint | number) => bigint | number;
const fromCel = (v: unknown, integer: IntegerResult): unknown =>
  typeof v === 'bigint' ? integer(v)
  : Array.isArray(v) ? v.map(x => fromCel(x, integer))
  : v instanceof Map ? Object.fromEntries([...v].map(([k, x]) => [k, fromCel(x, integer)]))
  : v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromCel(x, integer)]))
  : v;

// Отложенное чтение связи команды (10): записи по id из параметра нет — в контексте метка Missing. Выражение, которое
// при вычислении обращается к ней, — отказ NotFound (MissingRecord), как в Go: там связь читается при первом обращении.
// Непройденный операнд (?:, &&, ||) и невыбранная ветка запись не читают. Обращение отмечается, а не только бросается:
// CEL поглощает ошибку в `x || true`, а Go вычисляет слева направо и прерывается на первом чтении.
// given — вместо NotFound ошибка сценария: в Postgres на месте записи будет заготовка (R10)
export class Missing { readonly relation: string; readonly given?: string; constructor(relation: string, given?: string) { this.relation = relation; this.given = given; } }
export class MissingRecord extends Error {
  readonly relation: string; readonly given?: string;
  constructor(relation: string, given?: string) { super(given ?? `нет записи по связи «${relation}»`); this.relation = relation; this.given = given; }
}
// разобранное выражение: условия модели вычисляются тысячи раз. Типы переменных от данных не зависят — все dyn
type Parsed = { run: (ctx: Dict) => unknown; names?: string[]; fields: boolean };   // names — все слова выражения; fields — self встречается только как self.поле: остальные поля записи не нужны
const parsedCel = new Map<string, Parsed>();
const parse = (expr: string) => env.parse(rewrite(arithRewrite(jsonRewrite(expr)))) as Parsed['run'];
const parsed = (expr: string): Parsed => parsedCel.get(expr) ?? parsedCel.set(expr, { run: parse(expr), names: [...new Set(expr.match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? [])], fields: !/\bself\b(?!\.\w)/.test(expr) }).get(expr)!;
/** Без ускорений: разбор заново, контекст целиком. Эталон для сверки с быстрым путём (fast-paths.test.ts). */
export const slowCel = (expr: string): Parsed => ({ run: parse(expr), fields: false });
export const celValue = (expr: string, ctx: Dict, integer: IntegerResult = scenarioInteger, prepare = parsed): unknown => {
  let touched: Missing | undefined;
  arithmetic = undefined;
  // метка — и в контексте, и внутри значения (self.team по полю, R10): обращение к ней — MissingRecord
  // used — только эти имена: в мире записей много, а условие смотрит на одну-две и на несколько их полей
  const object = (v: Dict, used?: string[]): Dict => {
    const out: Dict = {};
    for (const k of used ?? Object.keys(v)) {
      if (used && !Object.hasOwn(v, k)) continue;
      const x = v[k];
      if (x instanceof Missing) Object.defineProperty(out, k, { enumerable: true, get() { if (!arithmetic) touched ??= x; throw new MissingRecord(x.relation, x.given); } });
      else out[k] = used && k === 'self' && code?.fields && plain(x) ? object(x, used) : conv(x);
    }
    return out;
  };
  const plain = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
  const conv = (v: unknown): unknown => plain(v)
    ? object(v) : Array.isArray(v) ? v.map(conv) : toCel(v);
  let out: { v: unknown } | { e: unknown }, code: Parsed | undefined, broken: { e: unknown } | undefined;
  try { code = prepare(expr); } catch (e) { broken = { e }; }
  const top = object(ctx, code?.names);
  try { if (broken) throw broken.e; out = { v: code!.run(top) }; } catch (e) { out = { e }; }
  if (touched) throw new MissingRecord(touched.relation, touched.given);   // прочитано раньше отказа арифметики
  if (arithmetic) throw arithmetic;
  if ('e' in out) throw out.e;
  return fromCel(out.v, integer);
};

// Операции над целыми — вызовами specAdd, specSub…: своя проверка int64 (унарный минус и min / -1 cel-js не проверяет) и
// своя ошибка. Литерал с минусом остаётся литералом.
const ARITH: Record<string, string> = { '+': 'specAdd', '-': 'specSub', '*': 'specMul', '/': 'specDiv', '%': 'specMod', '-_': 'specNeg' };
const arithRw = new Map<string, string>();
const astKids = (x: any, acc: any[] = []): any[] => {
  if (Array.isArray(x)) for (const y of x) astKids(y, acc);
  else if (x && typeof x === 'object' && x.op) acc.push(x);
  return acc;
};
function arithRewrite(expr: string): string {
  if (!/[-+*/%]/.test(expr)) return expr;
  const known = arithRw.get(expr);
  if (known !== undefined) return known;
  let ast: any;
  try { ast = parseCel(expr).ast; } catch { return expr; }
  // дерево целиком: границы узлов не включают скобки операндов, вырезать операцию из текста нельзя
  let found = false;
  const rw = (n: any): any => {
    if (Array.isArray(n)) return n.map(rw);
    if (!n || typeof n !== 'object' || !n.op || n.op === 'value') return n;
    const args = rw(n.args);
    if (!ARITH[n.op] || (n.op === '-_' && n.args.op === 'value')) return { op: n.op, args };
    found = true;
    return { op: 'call', args: [ARITH[n.op], n.op === '-_' ? [args] : args] };
  };
  const tree = rw(ast), out = found ? serializeCel(tree) : expr;
  arithRw.set(expr, out);
  return out;
}

// Набор значений (Record<unknown>): значение по ключу — строкой, как в Go (specrt.JSONString) и SQL (->>): self.extra.k,
// self.extra[k] -> specJsonStr; k in self.extra -> specJsonHas (ключ есть и не null). Сам набор (merge, has) — как есть.
let JSON_FIELDS = new Set<string>();
const jsonRw = new Map<string, string>();
export const setJsonFields = (names: string[]) => {
  if (names.length === JSON_FIELDS.size && names.every(n => JSON_FIELDS.has(n))) return;   // та же модель: разобранное остаётся
  JSON_FIELDS = new Set(names); jsonRw.clear(); parsedCel.clear();
};
function jsonRewrite(expr: string): string {
  if (!JSON_FIELDS.size || ![...JSON_FIELDS].some(f => expr.includes(f))) return expr;
  if (jsonRw.has(expr)) return jsonRw.get(expr)!;
  let ast: any;
  try { ast = parseCel(expr).ast; } catch { return expr; }
  const isJson = (n: any) => n?.op === '.' && JSON_FIELDS.has(n.args[1]) && n.args[0]?.op === 'id';
  const rw = (n: any): string => {
    if (n.op === 'call' && n.args[0] === 'has') return expr.slice(n.start, n.end);
    if (n.op === '.' && isJson(n.args[0])) return `specJsonStr(${rw(n.args[0])}, ${JSON.stringify(n.args[1])})`;
    if (n.op === '[]' && isJson(n.args[0])) return `specJsonStr(${rw(n.args[0])}, ${rw(n.args[1])})`;
    if (n.op === 'in' && isJson(n.args[1])) return `specJsonHas(${rw(n.args[1])}, ${rw(n.args[0])})`;
    let text = expr.slice(n.start, n.end);
    for (const c of astKids(n.args).filter(c => c.start >= n.start && c.end <= n.end).sort((a, b) => b.start - a.start))
      text = text.slice(0, c.start - n.start) + rw(c) + text.slice(c.end - n.start);
    return text;
  };
  const out = expr.slice(0, ast.start) + rw(ast) + expr.slice(ast.end);   // скобки вокруг корня — не в его границах
  jsonRw.set(expr, out);
  return out;
}
const jsonGet = (m: any, k: string) => (m instanceof Map ? m.get(k) : m?.[k]);
const jsonStr = (v: unknown): string => v === null || v === undefined ? '' : typeof v === 'string' ? v
  : typeof v === 'boolean' || typeof v === 'bigint' || typeof v === 'number' ? String(v) : JSON.stringify(fromCel(v, BigInt));
env.registerFunction('specJsonStr(dyn, string): string', (m: any, k: string) => jsonStr(jsonGet(m, k)))
  .registerFunction('specJsonHas(dyn, string): bool', (m: any, k: string) => { const v = jsonGet(m, k); return v !== null && v !== undefined; });
export const cel = (expr: string, ctx: Dict): boolean => celValue(expr, ctx) === true;

// Режим вычислений принадлежит конкретной модели. Загрузка другого снимка
// (например, в diff) не влияет на уже созданный симулятор.
export function modelValues(ir: IR) {
  let big: boolean | undefined;   // обход всей модели — только когда целое действительно посчитано
  const resultInteger: IntegerResult = v => ((big ??= irHasBig(ir)) ? bigFromCel(BigInt(v)) : scenarioInteger(v));
  const evaluate = (expr: string, ctx: Dict) => celValue(expr, ctx, resultInteger);
  function withDerived(agg: Aggregate, state: Dict): Dict {
    // Следующее поле может ссылаться на предыдущее, например remaining на total.
    const out = { ...state };
    for (const [k, e] of Object.entries(agg.derived ?? {})) out[k] = evaluate(e, { self: out });
    return out;
  }
  return { celValue: evaluate, resultInteger, withDerived };
}

// Параметры-ссылки (@ref, @refs) на агрегат: пустой код — InvalidInput «<параметр>: поле обязательно» до поиска значения
// и до @guard (#3), у необязательной ссылки и у элемента списка тоже; справочник по enum проверяется как enum.
export function refParams(o: { params: Record<string, any>; relations?: Record<string, { param?: string; many?: boolean }> }): { name: string; many: boolean; optional: boolean }[] {
  const seen = new Set<string>(), out: { name: string; many: boolean; optional: boolean }[] = [];
  for (const r of Object.values(o.relations ?? {})) {
    const p = r.param && o.params[r.param];
    if (!p || seen.has(r.param!)) continue;
    const many = p.type === 'list';
    const t = String((many ? p.of?.type : p.type) ?? '');
    if (t !== 'string' && !t.startsWith('ref:')) continue;   // строка-код (ref:<Агрегат> — вид id); enum — своя проверка
    seen.add(r.param!);
    out.push({ name: r.param!, many, optional: !!p.optional });
  }
  return out;
}
export const emptyRefText = (param: string) => `${param}: поле обязательно`;

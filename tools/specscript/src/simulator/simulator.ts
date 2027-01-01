// Симулятор модели: мир сценария из given, исполнение команды с откатом,
// уведомления, запросы к представлениям, сводки и чтение по id — как в Go.
// Проверку сценариев (then, покрытие) делает check.ts.
import { tracer } from '../trace.ts';
import { once } from '../held.ts';
import { loadProfile, buildRel, extraReserved } from '../rel.ts';
import {
  cel, modelValues, transitionSources, givenProblems, instantiate, decide, branchesOf, createsOf, intRange, NORMALIZE, setJsonFields, dateOf,
  eachesOf, idKinds, idLooksLike, derivedId, nthSource, nextId, idPrefixes, idNumber, formatNumber, DEFAULT_AT, givenNumberSeq, NoWorkCalendarError,
  setWorkCalendar, agentParams, Missing, MissingRecord, ArithmeticError, INT_OVERFLOW, INT_DIV_ZERO, refParams,
  type Aggregate, type Command, type Dict, type Field, type IR, type Read, type Scenario, type View,
} from '../lib.ts';
import { deletable, erasable, refIds, refPaths } from '../deletes.ts';
import { eventSource } from '../events.ts';
import { jsonInteger, isInt } from '../bigint.ts';
import { createCelTyped } from '../cel-typed.ts';
import { calcAnswer } from '../calc.ts';
import { notifyRules, relsOf, relOrMany, ruleCall, earlySteps } from '../cel-go.ts';
import { expressionIndex, type Reads } from '../expr-scope.ts';
import { checkedPlan, type CommandPlan, type Op, type Target } from '../exec-plan.ts';
import { cmpVal, isoWeek, quarterOf, weightedRound } from './summary.ts';

export type World = Record<string, Record<string, Dict>>;
// Удалённые записи (@delete): в мире их нет, ссылка на них — NotFound; id занят, а у стёртой (hard) — свободен. Ключ — символ: перебор мира по видам
// его не видит, а {...world} переносит.
const GONE = Symbol('deleted');
type Gone = Record<string, true>;
export const goneOf = (w: World): Gone => (w as { [GONE]?: Gone })[GONE] ?? {};
const withGone = (w: World, g: Gone): World => { if (Object.keys(g).length) (w as { [GONE]?: Gone })[GONE] = g; return w; };
export const isGone = (w: World, type: string, id: unknown): boolean => goneOf(w)[`${type}|${id}`] === true;
export type Created = { type: string; state: Dict };
export type Ev = { name: string; data: Dict };
export type Note = { to: string; text: string; link: string; key: string; event: string; class: string };
// ensures — попытка нарушила формальное постусловие («Агрегат.Команда:id»): откат, состояние — до шага
export type Step = { error?: string; ensures?: string; states: Record<string, Record<string, Dict | null>>; created: Created[]; events: Ev[]; notified: Note[]; withdrawn: string[]; violation?: string };   // null — запись удалена
/** Записи шага, которые остались: удалённая командой — null. */
export const live = (records: Record<string, Dict | null> | undefined): [string, Dict][] => Object.entries(records ?? {}).filter((x): x is [string, Dict] => x[1] !== null);
/** Записи, которые шаг удалил. */
export const removedIn = (states: Step['states']): { type: string; id: string }[] =>
  Object.entries(states).flatMap(([type, records]) => Object.keys(records).filter(id => records[id] === null).map(id => ({ type, id })));
export type Trace = { args: Dict[]; initial?: Dict; steps: Step[] };
export type Outcome =
  // refusedCell — только отказ по статусу, в том числе у вложенной команды; nested — отказала вызванная команда; data — при записи: занятый id, уникальность
  | { error: string; refusedCell?: string; nested?: boolean; data?: boolean; late?: boolean }
  | { undecided: string }
  // broken — нарушенные постусловия (@ensures): «Агрегат.Команда:id», в том числе у вызванных команд
  // invalid — запись нарушила инвариант (созданная — при построении, R16; своя — при завершении, R19), в том числе
  // у вызванной команды на любой глубине (R26): команда остановлена, как в Go
  | { world: World; created: Created[]; events: Ev[]; branches: string[]; cells: string[]; facts: Fact[]; deleted?: Created[]; broken?: string[]; invalid?: Violation };
// Что исполнено (книга, 1.27): выбранная ветка команды — с исходным статусом своей записи; создание — фабрикой или
// creates (index — место в creates ветки). depth — глубина вложенного вызова (0 — команда сценария). Факты приходят
// только с успешным итогом: отказ или откат на любой глубине отменяет итог вместе с фактами вложенных вызовов.
export type Fact =
  | { kind: 'transition'; aggregate: string; command: string; from: string; branch: number; to?: string; depth: number }
  | { kind: 'factory'; aggregate: string; command: string; branch: number; to?: string; depth: number }
  | { kind: 'creates'; aggregate: string; command: string; branch: number; index: number; target: string; status: string; depth: number };
// Нарушенный инвариант: агрегат, id инварианта; своя запись — с id, созданная — created
export type Violation = { aggregate: string; invariant: string; id?: string; created?: boolean };
export const ARITHMETIC: Record<string, string> = { [INT_OVERFLOW]: 'результат вычисления вне int64', [INT_DIV_ZERO]: 'деление на ноль' };
export const violationText = (v: Violation) => ARITHMETIC[v.invariant] ? `у ${v.aggregate}${v.id ? ` ${v.id}` : ''} ${ARITHMETIC[v.invariant]} (${v.invariant})`
  : v.created ? `созданный ${v.aggregate} нарушает ${v.invariant}` : `${v.aggregate} ${v.id} нарушает ${v.invariant}`;
// так сообщает Go (specrt.InvariantError)
export const violationGo = (v: Violation) => `${v.aggregate}: нарушен инвариант ${v.invariant}`;
// Итог попытки команды — один разбор для check, трассы parity и наблюдения diff (02b). Постусловие команды с кодом
// агента (impl/) симулятор проверить не может: оно в skipped, проверка — в Go-тестах. Нарушение формального
// постусловия (своего или у вызванной команды) — ошибка реализации модели: вся попытка откатывается, мир — прежний.
export type Settled =
  | { kind: 'undecided'; reason: string }
  | { kind: 'refused'; error: string; refusedCell?: string; nested?: boolean; data?: boolean; late?: boolean }
  | { kind: 'ensures'; ensures: string; skipped: string[] }
  | { kind: 'invariant'; violation: Violation; skipped: string[] }
  | { kind: 'done'; world: World; created: Created[]; events: Ev[]; branches: string[]; cells: string[]; facts: Fact[]; deleted: Created[]; skipped: string[] };
export function settle(ir: IR, out: Outcome): Settled {
  if ('undecided' in out) return { kind: 'undecided', reason: `модель не определяет ${out.undecided}` };
  if ('error' in out) return { kind: 'refused', error: out.error, ...(out.refusedCell ? { refusedCell: out.refusedCell } : {}), ...(out.nested ? { nested: true } : {}), ...(out.data ? { data: true } : {}), ...(out.late ? { late: true } : {}) };
  const opaque = (b: string) => { const [t, c] = b.split(':')[0].split('.'); return agentParams(ir.aggregates[t].commands[c]).length > 0; };
  const skipped = (out.broken ?? []).filter(opaque), formal = (out.broken ?? []).filter(b => !opaque(b));
  if (formal.length) return { kind: 'ensures', ensures: formal[0], skipped };
  // нарушенный инвариант — не успех: попытка откатывается, как в Go (R26)
  if (out.invalid) return { kind: 'invariant', violation: out.invalid, skipped };
  return { kind: 'done', world: out.world, created: out.created, events: out.events, branches: out.branches, cells: out.cells, facts: out.facts, deleted: out.deleted ?? [], skipped };
}
export type CheckHit = { id: string; ok: boolean };   // проверка достигнута: ok — пройдена, иначе — отказ ею
export type Page = { limit?: number; after?: string; all?: boolean; sort?: string };   // all — без страниц (счётчик); sort — @sortable
export type QueryResult = { error: string } | { ids: string[]; items?: Dict[]; more?: boolean; rows?: Dict[] };
export type Simulator = ReturnType<typeof createSimulator>;
// Связь по полю агрегата или по параметру команды; many — список id (@refs).
type Relation = { field?: string; param?: string; many?: boolean };
type OrderKey = View['order'][number];

// Состояние сценария (номера @number, внешние правила, время) задаёт begin перед каждым сценарием.
// stubTargets — агрегаты, на которые Postgres-стенд ставит заготовку, если ссылки из given некуда вести (rel.ts: stubPlan):
// связь по полю на такую запись, которой нет в given, — при чтении ошибка сценария, а не NotFound (R10)
// Запись, как её прочитает хранилище Go: пустой список или Record<unknown> в необязательном поле — «нет значения»
// (nil: в памяти — omitempty JSON, в Postgres — NULL), как в Go (R42)
export function stored(agg: Aggregate, state: Dict): Dict {
  let out = state;
  for (const [f, fd] of Object.entries<any>(agg.fields)) {
    if (!fd.optional || (fd.type !== 'list' && fd.type !== 'json')) continue;
    const v = state[f];
    if ((Array.isArray(v) && !v.length) || (v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) {
      if (out === state) out = { ...state };
      delete out[f];
    }
  }
  return out;
}
export function createSimulator(ir: IR, stubTargets: ReadonlySet<string> = new Set()) {
  const { celValue, resultInteger, withDerived } = once(ir, 'values', () => modelValues(ir));
  // что читают выражения модели — по общим областям имён (expr-scope.ts): какие связи загрузить, как в Go
  const idx = once(ir, 'expressions', () => expressionIndex(ir));
  // @number: номера по порядку в пределах сценария — как в Go-тестах (хранилище пустое, последовательность с 1); год — у времени команды
  let NUMSEQ = new Map<string, number>();
  // Выданные id и номера (1.12.1): Go не возвращает id при откате (последовательность Postgres, счётчик тестовых id),
  // поэтому id, выданный действием с отказом, занят и для следующих действий того же сценария (шаги, вариации parity).
  // Номер @number в памяти откатывается, в Postgres — нет: его выдачу при отказе check называет (numberedSince).
  let ISSUED: { type: string; id: string }[] = [], BURNED: Record<string, string[]> = {}, NUMBERED: string[] = [];
  const issued = (type: string, id: string) => { ISSUED.push({ type, id }); return id; };
  // given — поля, заданные явно (creates.copy и set): явное значение важнее номера, номер на него не тратится (#17)
  const numbered = (type: string, state: Dict, given: string[] = []) => {
    for (const [f, fd] of Object.entries<any>(ir.aggregates[type].fields)) if (fd.number && !given.includes(f)) {
      const n = (NUMSEQ.get(`${type}.${f}`) ?? 0) + 1;
      NUMSEQ.set(`${type}.${f}`, n);
      NUMBERED.push(type);
      state[f] = formatNumber(String(fd.number), n, NOW);
    }
    return state;
  };
  const profile = once(ir, 'profile', () => loadProfile()), KINDS = once(ir, 'idKinds', () => idKinds(ir, profile));
  const EXTRA_RESERVED = profile.storage?.kind === 'postgres' ? once(ir, 'reserved', () => extraReserved(buildRel(ir, profile))) : {};
  const reservedIn = (agg: string, v: unknown): string[] => {
    const r = EXTRA_RESERVED[agg];
    return r && v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).filter(k => k in r.keys) : [];
  };
  const reservedText = (agg: string, k: string) => `ключ «${k}» занят полем модели ${EXTRA_RESERVED[agg].keys[k]} (storage.tables.${agg}.extra)`;
  // id в сообщении — как они записаны в сценарии (kno_case_1); у числа — подписью в скобках
  const PREFIX = once(ir, 'idPrefixes', () => idPrefixes(ir, profile));
  // id домена -> как его пишут в сценарии (kno_case_1): по виду агрегата
  const asWritten = (type: string | undefined, id: unknown): string => {
    const n = type && PREFIX[type] ? idNumber(KINDS[type], String(id)) : undefined;
    return n !== undefined ? `${PREFIX[type!]}_${n}` : String(id);
  };
  const refType = (f: Field | undefined): string | undefined => [f?.type, f?.of?.type].find(x => typeof x === 'string' && x.startsWith('ref:'))?.slice(4);
  // значения наборов (Record<unknown>) по ключу — строкой, как в Go
  setJsonFields(once(ir, 'jsonFields', () => [...new Set(Object.values<any>(ir.aggregates).flatMap(a => Object.entries<any>(a.fields).filter(([, f]) => f.type === 'json').map(([n]) => n)))]));

  // Нарушения записи — как Check<Агрегат> в Go и в том же порядке (R33): целые int32/int16 — в диапазоне колонки
  // (range-<поле>), элементы списка таких целых, значение enum — из списка (enum-<поле>), затем явные инварианты.
  // skip — поля, которые может заполнить код агента (impl/): их значения симулятор не знает
  // отказ арифметики в выражениях записи — нарушение её агрегата, как Recover в Check<Агрегат>
  const violated = (agg: Aggregate, state: Dict, skip: ReadonlySet<string> = new Set()) => {
    try { return violated0(agg, state, skip); }
    catch (e) {
      if (!(e instanceof ArithmeticError)) throw e;
      return [{ id: e.id, expr: '' }];
    }
  };
  const violated0 = (agg: Aggregate, state: Dict, skip: ReadonlySet<string> = new Set()) => {
    const out: { id: string; expr: string }[] = [];
    const fields = Object.entries<any>(agg.fields).filter(([f]) => !skip.has(f));
    const name = nameOf.get(agg) ?? '';
    noBigLeak(fields, state, name);
    if (agg.derived && !skip.size) {
      const whole = withDerived(agg, state);
      for (const k of Object.keys(agg.derived)) {
        if (typeof whole[k] !== 'bigint') continue;
        const t = types.derivedType(name, k);
        if (t.k === 'int' && !t.big) noBigLeak([[k, { type: 'int' }]], whole, name);
      }
    }
    const outside = (v: unknown, r: [number, number]) => typeof v === 'number' || typeof v === 'bigint' ? Number(v) < r[0] || Number(v) > r[1] : false;
    for (const [f, fd] of fields) { const r = fd.type === 'int' ? intRange(fd.bits) : undefined; if (r && state[f] != null && outside(state[f], r)) out.push({ id: `range-${f}`, expr: '' }); }
    for (const [f, fd] of fields) { const r = fd.type === 'list' && fd.of?.type === 'int' ? intRange(fd.of.bits) : undefined; if (r && Array.isArray(state[f]) && state[f].some((v: unknown) => outside(v, r))) out.push({ id: `range-${f}`, expr: '' }); }
    for (const [f, fd] of fields) if (fd.type === 'enum' && f !== agg.stateField && state[f] != null && !fd.values.includes(state[f])) out.push({ id: `enum-${f}`, expr: '' });
    return [...out, ...agg.invariants.filter(inv => !watched(`${name}.@invariant.${inv.id}`, { self: withDerived(agg, state) }, c => cel(inv.expr, c)))];
  };

  // модель с @bigint: целое вне точного диапазона number — только в поле с @bigint (и в элементе такого списка); в
  // остальных — ошибка вычисления, как без @bigint в модели (src/bigint.ts)
  const noBigLeak = (fields: [string, any][], state: Dict, where: string) => {
    for (const [f, fd] of fields) {
      const v = state[f], el = fd.type === 'list' ? fd.of : fd;
      if (v == null || !el) continue;
      if (el.type === 'model') {
        const nested = Object.entries(ir.types[el.model] ?? {});
        if (Array.isArray(v)) v.forEach((item, i) => {
          if (item != null) noBigLeak(nested, item, `${where}.${f}[${i}]`);
        });
        else noBigLeak(nested, v, `${where}.${f}`);
      } else if (el.type === 'int' && !el.big) {
        const bad = (Array.isArray(v) ? v : [v]).find(x => typeof x === 'bigint');
        if (bad !== undefined) throw new RangeError(`«${bad}» — число вне точного диапазона целых сценария: у ${where}.${f} нет @bigint`);
      }
    }
  };

  // id связанных агрегатов: ссылка — одно, @refs — список (из поля или параметра команды)
  const relIds = (r: Relation, self: Dict, input: Dict): string[] => {
    const v = r.param ? input[r.param] : self[r.field as string];
    return r.many ? [...(v ?? [])] : v != null ? [v] : [];
  };

  // @hasMany: агрегаты, которые ссылаются на этот (поле — id или список id), по порядку id — как в Go
  const backRefs = (world: World, h: { aggregate: string; field: string; list?: boolean }, id: string): Dict[] =>
    Object.values(world[h.aggregate] ?? {}).filter(x => (h.list ? (x[h.field] ?? []).includes(id) : x[h.field] === id))
      .sort((a, b) => (a.id === b.id ? 0 : a.id < b.id ? -1 : 1));

  // Агрегат для CEL: вычисляемые поля и — если выражения читают связи как поля значения (t.unit.headIds, kase.subTasks) —
  // сами связанные агрегаты (на два шага от агрегата контекста: как загрузчики в Go).
  // Вложенная команда получает свой загрузчик, не меняя окружение родительской команды.
  const nameOf = new Map<Aggregate, string>(Object.entries(ir.aggregates).map(([n, a]) => [a, n]));
  const types = once(ir, 'types', () => createCelTyped(ir));
  // relations — имена связей, к которым выражения обращаются как к полю связанного агрегата
  // missing — команда (R10): связь по полю без записи — метка Missing (NotFound при обращении, как загрузчик в Go);
  // представления и уведомления — как раньше (связи нет — поля нет)
  function loader(world: World, fields: ReadonlySet<string>, missing = false) {
    return function full(type: string, state: Dict, depth = 2): Dict {
      const agg = ir.aggregates[type], out = withDerived(agg, state);
      if (depth <= 0) return out;
      for (const [rn, r] of Object.entries(agg.relations ?? {})) if (fields.has(rn)) {
        const ids = relIds(r, state, {});
        // нет записи — метка: NotFound при обращении, как загрузчик Go; у списка (@refs) — если нет хотя бы одной (R34)
        const gone = missing ? ids.find(id => !world[r.aggregate]?.[id]) : undefined;
        if (gone !== undefined) { out[rn] = new Missing(rn, stubbed(r.aggregate, gone, rn)); continue; }
        const xs = ids.map(id => world[r.aggregate]?.[id]).filter(Boolean).map(x => full(r.aggregate, x!, depth - 1));
        if (r.many) out[rn] = xs; else if (xs.length) out[rn] = xs[0];
      }
      for (const [hn, h] of Object.entries(agg.hasMany ?? {})) if (fields.has(hn))
        out[hn] = backRefs(world, h, state.id).map(x => full(h.aggregate, x, depth - 1));
      return out;
    };
  }

  const stubbed = (type: string, id: string, rel: string) => stubTargets.has(type)
    ? `в given нет ${type} ${id} (нужен связи «${rel}»): в Postgres на его месте — запись-заготовка, а не «нет записи»; добавьте ${type} в given` : undefined;
  // контекст CEL: self + связанные агрегаты по имени связи (и своего вида — другой агрегат того же вида)
  const ctx = (agg: Aggregate, self: Dict, world: World, loads: ReadonlySet<string>, full: ReturnType<typeof loader>, cmd?: Command, input: Dict = {}): Dict => {
    const out: Dict = { self: full(nameOf.get(agg)!, self) };
    for (const [name, r] of Object.entries(relsOf(agg, cmd))) {
      if (!loads.has(name)) continue;
      const ids = relIds(r, self, input);
      // записи нет — метка: NotFound при первом обращении (10), а не до проверок; по полю — тоже (R10): невыбранная
      // ветка и непройденный операнд запись не читают, как в Go
      const gone = ids.find(id => !world[r.aggregate]?.[id]);
      if (gone !== undefined) { out[name] = new Missing(name, r.param ? undefined : stubbed(r.aggregate, gone, name)); continue; }
      const found = ids.map(id => world[r.aggregate]?.[id]).filter(Boolean).map(s => full(r.aggregate, s!));
      if (r.many) out[name] = found;
      else if (found.length) out[name] = found[0];
    }
    for (const [hn, h] of Object.entries(agg.hasMany ?? {})) if (loads.has(hn))
      out[hn] = backRefs(world, h, self.id).map(x => full(h.aggregate, x));
    return out;
  };

  function reachable(agg: Aggregate): Set<string> {
    // начальный, статусы, в которых агрегат создают фабрики, и статусы создания (creates.status) в командах любых агрегатов
    const name = Object.keys(ir.aggregates).find(n => ir.aggregates[n] === agg);
    const starts = [agg.initial, ...Object.values(agg.commands).filter(c => c.factory).flatMap(c => branchesOf(c).map(b => b.to!)),
      ...Object.values(ir.aggregates).flatMap(x => Object.values(x.commands)).flatMap(c => branchesOf(c))
        .flatMap(createsOf).filter(cr => cr.aggregate === name).map(cr => cr.status)];
    const seen = new Set(starts);
    const queue = [...seen];
    while (queue.length) {
      const s = queue.shift()!;
      for (const c of Object.values(agg.commands))
        if (transitionSources(c).includes(s))
          for (const b of branchesOf(c)) if (b.to && !seen.has(b.to)) { seen.add(b.to); queue.push(b.to); }
    }
    return seen;
  }

  // ---------- 2. given ----------
  function buildWorld(sc: Scenario, problem: (message: string) => void): World | null {
    const world: World = {};
    let ok = true;
    for (const [type, list] of Object.entries(sc.given)) for (const data of list) {
      const agg = ir.aggregates[type];
      if (!agg) { problem(`given: нет агрегата ${type}`); ok = false; continue; }
      for (const [k, v] of Object.entries(data)) {
        const f = agg.fields[k];
        if (!f) { problem(`given: у ${type} нет поля «${k}»`); ok = false; }
        else if (f.type === 'json' && reservedIn(type, v).length) {
          problem(`given: ${type}.${k}: ${reservedIn(type, v).map(x => reservedText(type, x)).join('; ')} — в базе значение пропадёт: задайте поле модели`); ok = false;
        }
        else if (f.type === 'enum' && k !== agg.stateField && v !== null && !f.values!.includes(v as string)) {
          problem(`given: ${type}.${k} = «${v}» — не значение ${(f as any).enum} (${f.values!.join(', ')})`); ok = false;
        }
        // список значений enum — каждое из списка
        else if (f.type === 'list' && (f as any).of?.type === 'enum' && Array.isArray(v)) for (const x of v) if (!(f as any).of.values.includes(x)) {
          problem(`given: ${type}.${k}: «${x}» — не значение ${(f as any).of.enum} (${(f as any).of.values.join(', ')})`); ok = false;
        }
      }
      const status = data[agg.stateField];
      if (!agg.fields[agg.stateField].values!.includes(status)) { problem(`given: у ${type} неизвестный статус «${status}»`); ok = false; continue; }
      if (!once(ir, `reachable ${type}`, () => reachable(agg)).has(status)) { problem(`given: ${type}.${status} недостижим`); ok = false; }
      // пропущенные обязательные поля — нули, как у структуры Go (0, false, "", []); образец и given — поверх
      const s = { ...zeroState(agg), ...instantiate(agg, status, data) };
      const missing = [...givenProblems(agg, type, s), ...completeNested(agg.fields, s, type)];
      if (missing.length) { missing.forEach(m => problem(m)); ok = false; continue; }
      // @number без значения в given — номер из числа id; последовательность продолжится после наибольшего
      for (const [f, fd] of Object.entries<any>(agg.fields)) if (fd.number && !(f in data)) {
        const n = givenNumberSeq(KINDS[type], String(s.id), list.indexOf(data));
        s[f] = formatNumber(String(fd.number), n);
        NUMSEQ.set(`${type}.${f}`, Math.max(NUMSEQ.get(`${type}.${f}`) ?? 0, n));
      }
      if (!idLooksLike(KINDS[type], String(s.id))) { problem(`given: ${type}.id = «${s.id}» — ${KINDS[type] === 'number' ? 'id этого агрегата — число из базы (profile: storage.keys: bigint): в сценарии и образце — число' : 'id этого агрегата — UUID (@idKey("uuid")): в сценарии и образце — UUID'}`); ok = false; }
      if (world[type]?.[s.id]) { problem(`given: два ${type} с id ${s.id} — укажите id`); ok = false; continue; }
      (world[type] ??= {})[s.id] = stored(agg, s);   // как стенд Go: записал и прочитал (R42)
      for (const inv of violated(agg, s)) { problem(`given: ${type} ${s.id} нарушает ${inv.id}`); ok = false; }
    }
    // системные справочники (@dictionary на enum): значения есть всегда — как строки, которые создаёт схема базы
    for (const [type, agg] of Object.entries<any>(ir.aggregates)) for (const v of agg.dictionary?.values ?? [])
      if (!world[type]?.[v.id]) (world[type] ??= {})[v.id] = { ...zeroState(agg), ...v, [agg.stateField]: 'Active' };
    // связи: если агрегат нужного вида есть в given, ссылка должна указывать на него
    for (const [type, byId] of Object.entries(world)) for (const state of Object.values(byId))
      for (const [name, r] of Object.entries(relsOf(ir.aggregates[type])))
        if (r.aggregate !== type && world[r.aggregate] && !r.many) // @refs: в given — только те, что нужны команде (проверяется при прогоне)
          for (const id of relIds(r, state, {}))
            if (!world[r.aggregate][id])
              problem(`given: ${type}.${r.field} = ${id}, а в given ${r.aggregate}: ${Object.keys(world[r.aggregate]).join(', ')} (связь ${name})`);
    for (const [t, a] of Object.entries(ir.aggregates)) for (const u of a.unique ?? []) {
      const seenV = new Map<string, string>();
      for (const x of Object.values(world[t] ?? {})) {
        if (x[u.field] === undefined || x[u.field] === null) continue;
        const k = JSON.stringify(x[u.field]);
        if (seenV.has(k)) { problem(`given: у ${t} ${asWritten(t, seenV.get(k))} и ${asWritten(t, x.id)} одно значение ${u.field} = ${asWritten(refType(a.fields[u.field]), x[u.field])} (оно уникально)`); ok = false; }
        seenV.set(k, x.id);
      }
    }
    // @uniqueBy: набор полей не повторяется среди подходящих под условие (пустое значение ни с чем не совпадает) — как в базе
    for (const [t, a] of Object.entries(ir.aggregates)) for (const u of (a as any).uniqueBy ?? []) {
      const seenV = new Map<string, string>();
      for (const x of Object.values(world[t] ?? {})) {
        if (!u.fields.every((f: string) => x[f] !== undefined && x[f] !== null)) continue;
        if (u.when && !cel(u.when, { self: withDerived(a, x) })) continue;
        const k = JSON.stringify(u.fields.map((f: string) => x[f]));
        if (seenV.has(k)) {
          problem(`given: у ${t} ${asWritten(t, seenV.get(k))} и ${asWritten(t, x.id)} одинаковые ${u.fields.join(' + ')} = ${u.fields.map((f: string) => asWritten(refType(a.fields[f]), x[f])).join(' + ')}${u.when ? ` (среди тех, где ${u.when})` : ''} — набор уникален (@uniqueBy, иначе ${u.error}): задайте разные значения`);
          ok = false;
        }
        seenV.set(k, x.id);
      }
    }
    return ok ? world : null;
  }

  // Необязательное поле (агрегата в set или события в @eventField) из необязательного источника — input.x без x,
  // self.x без значения — поля нет, как nil в Go; null — тоже «нет значения». Одно правило для @effect и @eventField.
  // Ошибка в выражении сложнее простого пути и в обязательное поле — по-прежнему ошибка.
  function optionalValue(optional: boolean, e: string, c: Dict) {
    try { return celValue(e, c) ?? undefined; } catch (err: unknown) {
      if (optional && /^[\w.]+$/.test(e) && /No such key/.test(String((err as Error)?.message))) return undefined;
      throw err;
    }
  }

  // Данные события — по правилу из events.ts, по состоянию после команды; @eventField (before — контекст до команды,
  // только у события о самом агрегате) — как set, по состоянию до команды; null — поля нет.
  // явные поля своего события (@eventField) — значения, посчитанные операциями event-field плана по записи до команды
  function eventData(event: string, about: string, cmd: Command, state: Dict, input: Dict, fixed?: Dict): Dict {
    const whole = withDerived(ir.aggregates[about], state);
    const fields = (ir as any).events[event] ?? {};
    const data = Object.fromEntries(Object.keys(fields).map(f => {
      const src = eventSource(ir, about, cmd, f, fixed && { event });
      return [f, !src ? undefined : src.kind === 'expr' ? fixed![f]
        : src.kind === 'id' ? state.id : src.kind === 'input' ? input[src.name] : whole[src.name]];
    }));
    // нет значения у обязательного поля события — нулевое, как в Go (#20); явный @eventField без значения — ошибка выше
    const missing = Object.entries<any>(fields).filter(([f, d]) => !d.optional && data[f] == null);
    Object.assign(data, zeroFields(Object.fromEntries(missing)), Object.fromEntries(missing.filter(([, d]) => d.type === 'enum').map(([f]) => [f, ''])));
    noBigLeak(Object.entries(fields), data, event);
    return data;
  }

  const ZERO: Record<string, unknown> = { int: 0, boolean: false, string: '', plainDate: '', utcDateTime: '', json: {} };
  // внешние правила (@externalRule) сценария: заглушка given.rules, по умолчанию выполнено
  let RULES: Record<string, any> = {};   // правило — true/false, расчёт (результат-модель) — его значение
  // проверки, до которых дошло выполнение (покрытие проверок): id места (как в expr-scope) и результат; забирает takeChecks
  let HITS: CheckHit[] = [];
  const hit = (id: string, ok: boolean) => { HITS.push({ id, ok }); return ok; };
  // наблюдатель исходов условий (coverage --conditions): место, контекст и итог; выключен — вычисления те же
  let WATCH: ((site: string, ctx: Dict, outcome: 'true' | 'false' | 'error') => void) | undefined;
  const watched = (site: string, c: Dict, value: (c: Dict) => boolean): boolean => {
    if (!WATCH) return value(c);
    let ok: boolean;
    try { ok = value(c); } catch (e) { WATCH(site, c, 'error'); throw e; }
    WATCH(site, c, ok ? 'true' : 'false');
    return ok;
  };
  const watch = (f: typeof WATCH) => { WATCH = f; };
  // трасса последней операции (trace.ts): дерево решений и намерений; забирает takeTrace
  const TRACE = tracer();
  const takeChecks = () => { const h = HITS; HITS = []; return h; };
  // внешнее правило: аргументы вычисляются, как в Go (связь без записи — NotFound), результат — из сценария
  const guardOk = (expr: string, c: Dict) => {
    const rc = ruleCall(ir, expr);
    if (!rc) return cel(expr, c);
    for (const a of rc.args) celValue(a, c);
    return (RULES[rc.name] ?? true) !== rc.negated;
  };
  // время команды и запроса (now) — when.at / query.at сценария, иначе одно для всех
  let NOW = DEFAULT_AT;
  // список — пустой (в Go nil); необязательный — отсутствует
  const zeroParams = (params: Record<string, { type: string; optional?: boolean }> = {}): Dict =>
    Object.fromEntries(Object.entries(params).filter(([, p]) => !p.optional && (p.type in ZERO || p.type === 'list')).map(([k, p]) => [k, p.type === 'list' ? [] : ZERO[p.type]]));
  // новый агрегат фабрики — как в Go: нулевые значения, пустые списки, необязательных нет
  // Нули — как у структуры Go: вложенная модель — её нули ({"city": ""}), а не отсутствие поля.
  const zeroFields = (fields: Record<string, any>, depth = 0): Dict => Object.fromEntries(Object.entries(fields).flatMap(([k, f]) =>
    f.optional ? [] : f.type === 'list' ? [[k, []]] : f.type in ZERO ? [[k, ZERO[f.type]]] : String(f.type).startsWith('ref:') ? [[k, '']]
      : f.type === 'model' && (ir as any).types?.[f.model] && depth < 16 ? [[k, zeroFields((ir as any).types[f.model], depth + 1)]] : []));
  const zeroState = (agg: Aggregate): Dict => zeroFields(agg.fields);
  // Заданная вложенная структура (и элемент списка структур) — после образцов и given: недостающие поля — нули по
  // схеме, как у структуры Go (14). Отсутствующая необязательная структура не создаётся; null, false, 0, "" — как есть;
  // json — не дополняется. Обязательный enum без значения — ошибка given с путём (значение не выбирается).
  function completeNested(fields: Record<string, any>, obj: Dict, path: string, depth = 0): string[] {
    const out: string[] = [];
    const types = (ir as any).types ?? {};
    const plain = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
    const fill = (model: string, v: Dict, at: string): Dict => {
      // порядок заданного сохраняется (сравнение then по записи), недостающие нули — в конце
      const tf = types[model], x: Dict = { ...v };
      for (const [k, z] of Object.entries(zeroFields(tf, depth + 1))) if (!(k in x)) x[k] = z;
      for (const [k, f] of Object.entries<any>(tf))
        if (!f.optional && f.type === 'enum' && (x[k] === undefined || x[k] === null))
          out.push(`given: у ${at} нет значения обязательного поля «${k}» (${f.enum}: ${(f.values ?? []).join(', ')}) — задайте его в given или в образце (@sample)`);
      out.push(...completeNested(tf, x, at, depth + 1));
      return x;
    };
    if (depth > 16) return out;
    for (const [k, f] of Object.entries<any>(fields)) {
      const v = obj[k];
      if (f.type === 'model' && types[f.model] && plain(v)) obj[k] = fill(f.model, v, `${path}.${k}`);
      else if (f.type === 'list' && f.of?.type === 'model' && types[f.of.model] && Array.isArray(v))
        obj[k] = v.map((e, i) => (plain(e) ? fill(f.of.model, e, `${path}.${k}[${i}]`) : e));
    }
    return out;
  }

  // Уникальность одной записи при её записи (R31): против остальных записей вида — в мире и уже записанных в этой
  // транзакции; пустое значение ни с чем не совпадает, @uniqueBy — среди подходящих под условие
  function uniqueAt(type: string, rec: Dict, others: Dict[]): string | undefined {
    const a = ir.aggregates[type] as any, rest = others.filter(x => String(x.id) !== String(rec.id));
    for (const u of a.unique ?? []) {
      const v = rec[u.field];
      if (v != null && rest.some(x => x[u.field] != null && JSON.stringify(x[u.field]) === JSON.stringify(v))) return u.error;
    }
    for (const u of a.uniqueBy ?? []) {
      const ok = (x: Dict) => u.fields.every((f: string) => x[f] != null) && (!u.when || cel(u.when, { self: withDerived(a, x) }));
      const key = (x: Dict) => JSON.stringify(u.fields.map((f: string) => x[f]));
      if (ok(rec) && rest.some(x => ok(x) && key(x) === key(rec))) return u.error;
    }
  }

  // Удалённые записи (@delete): ссылка на такую — NotFound (её для модели нет), как в Go и Postgres
  const DELETABLE = once(ir, 'deletable', () => deletable(ir));
  const ERASABLE = once(ir, 'erasable', () => erasable(ir));
  // id удалённой: мягко — строка в базе осталась, и он занят; физически — свободен, и новая запись с ним — уже не удалённая
  const taken = (w: World, type: string, id: unknown) => isGone(w, type, id) && !ERASABLE.has(type);
  const revive = (w: World, type: string, id: unknown) => { if (ERASABLE.has(type) && isGone(w, type, id)) { const g = { ...goneOf(w) }; delete g[`${type}|${id}`]; (w as { [GONE]?: Gone })[GONE] = g; } };
  const refsOf = (type: string) => once(ir, `refs to deletable ${type}`, () => refPaths(ir, type, DELETABLE));
  const goneIds = (w: World, type: string) => Object.keys(goneOf(w)).filter(k => k.startsWith(`${type}|`)).map(k => k.slice(type.length + 1));
  const deadRef = (w: World, type: string, state: Dict) => DELETABLE.size > 0 && Object.keys(goneOf(w)).length > 0
    && refsOf(type).some(p => refIds(state, p).some(id => isGone(w, p.target, id)));
  // ссылается ли на запись кто-то ещё (сама на себя — не в счёт): мир и записи, созданные в этой транзакции
  const usedBy = (target: string, id: string, [w, ...made]: [World, ...Created[]]) => {
    const holds = (type: string, x: Dict) => !(type === target && String(x.id) === String(id))
      && refsOf(type).some(p => p.target === target && refIds(x, p).includes(String(id)));
    return Object.entries(w).some(([t, recs]) => Object.values(recs).some(x => holds(t, x))) || made.some(m => holds(m.type, m.state));
  };

  // id — агрегат команды; у фабрики не нужен (агрегат создаётся)
  // @trim, @lowerAscii на параметре — до всего остального
  const normalized = (params: Record<string, any> | undefined, args: Dict): Dict => {
    const out = { ...args };
    for (const [p, pd] of Object.entries<any>(params ?? {})) {
      if (pd.optional && out[p] === null) delete out[p];   // null у необязательного параметра — значения нет (ограничения не проверяются)
      if (pd.normalize && typeof out[p] === 'string') out[p] = pd.normalize.reduce((x: string, f: string) => NORMALIZE[f](x), out[p]);
    }
    return out;
  };

  // производственный календарь: года — агрегаты @workCalendar из мира сценария (id — год)
  const calendarFrom = (world: World) => setWorkCalendar(y => (ir as any).workCalendar ? world[(ir as any).workCalendar]?.[String(y)] as any : undefined);

  // нарушение формального постусловия вложенной команды останавливает команду до следующего действия, как в Go (R02);
  // постусловие команды с кодом агента (impl/) симулятор не проверяет — оно не останавливает (проверка — в Go-тестах)
  const opaqueBroken = (b: string) => { const [t, c] = b.split(':')[0].split('.'); return agentParams(ir.aggregates[t].commands[c]).length > 0; };
  const stopped = (sub: Outcome) => 'world' in sub && (!!sub.invalid || (sub.broken ?? []).some(b => !opaqueBroken(b)));
  // id создаваемых, выданные до вызовов (R03): вложенная команда не выдаёт их повторно, как генератор id в Go
  const PENDING: { type: string; id: string }[] = [];
  // чем кончилась команда — для трассы: отказ, нарушенная гарантия или «не решено»
  const failure = (o: Outcome): string | undefined => 'error' in o ? o.error : 'undecided' in o ? o.undecided
    : o.invalid ? `${o.invalid.aggregate}.${o.invalid.invariant}` : (o.broken ?? []).find(b => !opaqueBroken(b));
  const run = (world: World, type: string, id: string | undefined, cmdName: string, args: Dict, actor: Dict = { id: '', role: 'System' }): Outcome =>
    TRACE.within(`${type}.${cmdName}`, () => attempt(world, type, id, cmdName, args, actor), failure);
  function attempt(world: World, type: string, id: string | undefined, cmdName: string, args: Dict, actor: Dict): Outcome {
    calendarFrom(world);
    const mark = PENDING.length, at = { ruled: false };
    // отказ после правил команды, у которого нет другой причины: связанной записи или календаря не нашлось
    const late = (out: Outcome): Outcome => at.ruled && 'error' in out && !out.refusedCell && !out.nested && !out.data ? { ...out, late: true } : out;
    try { return late(runPlan(world, type, id, cmdName, args, actor, at)); }
    catch (e) {
      if (e instanceof NoWorkCalendarError) return late({ error: 'NoWorkCalendar' });
      if (e instanceof MissingRecord) return late({ error: e.given ?? 'NotFound' });   // выражение прочитало связь, записи которой нет (10)
      // переполнение int64, деление на ноль: в Go — InvariantError команды, чьё это выражение; откат целиком
      if (e instanceof ArithmeticError)
        return { world, created: [], events: [], branches: [], cells: [], facts: [], invalid: { aggregate: type, invariant: e.id, ...(id === undefined ? { created: true } : { id }) } };
      throw e;
    } finally { PENDING.length = mark; }
  }

  // ---------- исполнение команды по плану ----------
  // Команда исполняется операциями плана (exec-plan.ts) — тем же порядком, по которому генерируется Go. Вычисления —
  // прежние: CEL симулятора, ленивые связи (Missing), отметки проверок, пропуски для кода агента (impl/).
  // Как в Go (R19, R20): своя запись получает значения set и статус после вызовов — вложенная команда, вернувшаяся к
  // ней по цепочке вызовов, видит её до команды, а её изменения остаются (одна запись — один объект в транзакции);
  // завершение — инвариант своей записи, постусловия, затем запись (занятый id, уникальность).
  const PLANS = new Map<string, CommandPlan>();
  const planOf = (type: string, cmd: string) => {
    const k = `${type}.${cmd}`;
    if (!PLANS.has(k)) PLANS.set(k, once(ir, `plan ${k}`, () => checkedPlan(ir, type, cmd, idx)));
    return PLANS.get(k)!;
  };
  function runPlan(world: World, type: string, id: string | undefined, cmdName: string, args0: Dict, actor: Dict, at: { ruled: boolean }): Outcome {
    const agg = ir.aggregates[type], cmd = agg.commands[cmdName], factory = !!cmd.factory, plan = planOf(type, cmdName);
    const op = `${type}.${cmdName}`;
    let args = args0, input: Dict = {}, state: Dict = {}, c: Dict | undefined;
    const { loads, relations } = once(ir, `command ${type}.${cmdName}`, () => idx.command(type, cmdName));
    const full = loader(world, relations, true);
    // переменные CEL: связи читаются при первом обращении (Missing — NotFound тогда же)
    const context = (): Dict => {
      if (c) return c;
      if (factory) {
        const base: Dict = { input, actor, now: NOW };
        for (const [name, r] of Object.entries<any>(cmd.relations ?? {})) {
          if (!loads.has(name)) continue;
          if (r.optional && input[r.param] == null) continue;   // необязательный @ref без параметра — связи нет
          const ids: string[] = r.many ? input[r.param] ?? [] : [input[r.param]];
          if (ids.some(x => !world[r.aggregate]?.[x])) { base[name] = new Missing(name); continue; }
          const got = ids.map(x => full(r.aggregate, world[r.aggregate][x]));
          base[name] = r.many ? got : got[0];
        }
        return c = base;
      }
      return c = { ...ctx(agg, state, world, loads, full, cmd, input), input, actor, now: NOW };
    };

    // ---------- пролог ----------
    let bi = -1;
    for (const o of plan.prologue) switch (o.kind) {
      case 'load': if (isGone(world, type, id)) return { error: 'NotFound' }; state = world[type][id!]; break;
      case 'actor':
        // вызванная команда (invokes, invokesEach) выполняется от имени системы и проверяет свой @by
        if (!cmd.actors.includes(actor.role)) return { error: 'ActorNotAllowed' };
        // неуказанный параметр — нулевое значение по типу, как в Go (необязательный — отсутствует)
        args = normalized(cmd.params, args);
        input = { ...zeroParams(cmd.params), ...args };
        break;
      case 'input':
        if (emptyRef(cmd, args)) return { error: 'InvalidInput' };   // пустой код ссылки — до поиска значения (#3)
        if (unsafeInput(cmd, args)) return { error: 'InvalidInput' };
        for (const [p, pd] of Object.entries(cmd.params)) if (pd.type === 'json' && reservedIn(type, args[p]).length) return { error: 'InvalidInput' };
        for (const [p, pd] of Object.entries(cmd.params)) {
          const r = pd.type === 'int' ? intRange(pd.bits) : undefined, v = args[p];
          if (r && v != null && (Number(v) < r[0] || Number(v) > r[1])) return { error: 'InvalidInput' };
        }
        break;
      case 'status': {
        const d = decide(agg, state[agg.stateField], cmdName);
        if (d.kind === 'undecided') return { undecided: `${type}.${state[agg.stateField]} × ${cmdName}` };
        TRACE.add('status', `${type}.${state[agg.stateField]}`, d.kind === 'transition' ? { ok: true } : { ok: false, error: d.error });
        if (d.kind !== 'transition') return { error: d.error, refusedCell: `${type}|${state[agg.stateField]}×${cmdName}` };
        break;
      }
      case 'guard': {
        const g = cmd.guards![o.index!];
        if (!TRACE.decide('guard', `${op}.@guard#${o.index}`, hit(`${op}.@guard#${o.index}`, watched(`${op}.@guard#${o.index}`, context(), c => guardOk(g.expr, c))), g.error)) return { error: g.error };
        break;
      }
      case 'factory-id': {
        const cx = context();
        id = cmd.factory!.id ? String(celValue(cmd.factory!.id, cx)) : KINDS[type] === 'text' ? derivedId(type, '') : issued(type, nextId(KINDS[type], [...Object.keys(world[type] ?? {}), ...goneIds(world, type), ...(BURNED[type] ?? [])]));
        state = numbered(type, { ...zeroState(agg), id });
        break;
      }
      case 'branch': {
        const cx = context();
        bi = branchesOf(cmd).findIndex((b, i) => TRACE.decide('branch', `${op}#${i}`, watched(`${op}#${i}`, cx, c => !b.when || cel(b.when, c))));
        if (bi < 0) return { error: `ни одна ветка ${cmdName} не подошла` };
        break;
      }
      default: throw new Error(`план ${op}: ${o.kind} в прологе`);
    }
    at.ruled = true;
    const cx = context(), branch = branchesOf(cmd)[bi];

    const next: World = withGone(structuredClone(world), { ...goneOf(world) });
    const deleted: Created[] = [];
    const broken: string[] = [];
    (next[type] ??= {});
    // фабрика: новый агрегат — со статусом ветки сразу; обычная команда: запись до команды, set и статус — в assign
    let me = next[type][id!] = factory ? { ...state, [agg.stateField]: branch.to ?? state[agg.stateField] } : { ...state };
    const effects: Dict = {};
    let cc: Dict = cx;   // фабрика: после assign — с новым агрегатом (self)
    const events: Ev[] = [], callEvents: Ev[] = [];
    const created: Created[] = [];
    type Made = Created & { emits: string[] };
    const slots = new Map<Made, number>();   // своё созданное → место в created
    // созданные вложенными вызовами: уже записаны (в мире их нет — они в списке созданных)
    const byCalls = () => created.filter((_, i) => ![...slots.values()].includes(i));
    // что видит следующий вложенный вызов (R49): мир транзакции и уже записанные вложенными вызовами новые записи — как
    // в Go (вызов пишет созданные до возврата). Свои ещё не записанные creates сюда не входят: их запись — в завершении
    const visible = (): World => {
      const bc = byCalls();
      if (!bc.length) return next;
      const w: World = { ...next };   // удалённые — тоже (символьный ключ)
      for (const m of bc) w[m.type] = { ...(w[m.type] ?? {}), [String(m.state.id)]: m.state };
      return w;
    };
    const branches = [`${op}#${bi}`];
    const cells = [`${type}|${factory ? '*' : state[agg.stateField]}×${cmdName}`]; // в том числе ячейки вызванных команд
    const to = cmd.keepStatus ? undefined : branch.to;
    const facts: Fact[] = [factory ? { kind: 'factory', aggregate: type, command: cmdName, branch: bi, ...(to ? { to } : {}), depth: 0 }
      : { kind: 'transition', aggregate: type, command: cmdName, from: state[agg.stateField], branch: bi, ...(to ? { to } : {}), depth: 0 }];
    const agentArgs = new Set(agentParams(cmd));
    // поля созданной записи, которые может заполнить хук (impl/ получает вход и созданную запись): одноимённые
    // параметрам команды, у которой есть хук (R24) — их неявные проверки — в Go-тестах
    const hookFills = (t: string) => new Set(agentArgs.size ? Object.keys(cmd.params ?? {}).filter(p => ir.aggregates[t].fields[p]) : []);
    const made: Made[][] = [];   // по номеру в creates: одна запись, у createsEach — сколько элементов
    const named: Dict = {};
    const callWhen: boolean[] = [], doCreate: boolean[] = [];
    const eachList: string[][] = [];                // списки id циклов — по записи до команды (each-ids)
    const evFields: Record<string, Dict> = {};      // явные поля своих событий (event-field)
    let selfHook = false;
    const halt = (extra: Partial<{ broken: string[]; invalid: Violation }>): Outcome => {
      next[type][id!] = me;
      if (factory) { delete next[type][id!]; created.unshift({ type, state: me }); }
      created.push(...made.flat().map(m => ({ type: m.type, state: m.state })));
      return { world: next, created, events, branches, cells, facts, ...extra };
    };
    const call = (sub: Outcome, into: Ev[]): Outcome | undefined => {
      if (!('world' in sub)) return 'error' in sub ? { ...sub, nested: true } : sub;
      // мир вызова — от visible(): записи, созданные прежними вызовами, остаются в списке созданных (с состоянием после
      // этого вызова), в мир не переносятся — без повторов
      const pre = new Map(byCalls().map(m => [`${m.type}|${m.state.id}`, created.indexOf(m)]));
      for (const [t, recs] of Object.entries(sub.world)) {
        const keep: Dict = {};
        for (const [rid, st] of Object.entries(recs)) { const k = pre.get(`${t}|${rid}`); if (k !== undefined) created[k] = { type: t, state: st }; else keep[rid] = st; }
        next[t] = keep;
      }
      // удалённое вызовом: и из мира, и из созданных прежними вызовами
      for (const d of sub.deleted ?? []) {
        const at = created.findIndex(m => m.type === d.type && m.state.id === d.state.id);
        if (at >= 0) { created.splice(at, 1); for (const [m, i] of slots) if (i > at) slots.set(m, i - 1); }
        deleted.push(d);
      }
      (next as { [GONE]?: Gone })[GONE] = goneOf(sub.world);   // вызов начат с удалённых на этот момент и мог занять id стёртой
      into.push(...sub.events);
      created.push(...sub.created);
      branches.push(...sub.branches);
      cells.push(...sub.cells);
      facts.push(...sub.facts.map(f => ({ ...f, depth: f.depth + 1 })));
      broken.push(...(sub.broken ?? []));
      // остановленный вызов останавливает и эту команду — с той же причиной на каждом уровне (R26)
      if (stopped(sub)) return { world: next, created, events: [...callEvents, ...events], branches, cells, facts, broken, ...(sub.invalid ? { invalid: sub.invalid } : {}) };
    };
    // id элементов цикла invokesEach — по записи до команды
    const eachIds = (j: number): string[] => {
      const r = relOrMany(agg, cmd, eachesOf(branch)[j].relation)!;
      return r.hasMany ? backRefs(world, { aggregate: r.aggregate, ...r.hasMany }, state.id).map(x => x.id as string) : relIds(r, state, input);
    };
    const invoke = (o: Op): Outcome | undefined => {
      const inv = branch.invokes[o.index!];
      // условие — своё (фабрика: при вызове, по новому агрегату) или посчитанное операцией invoke-when до вызовов
      if (inv.when && !(o.whenSite ? celValue(inv.when, cc) : callWhen[o.index!])) return;
      const r = relsOf(agg, cmd)[inv.relation];
      const subArgs = Object.fromEntries(Object.entries(inv.args ?? {}).map(([p, e]) => [p, celValue(e, cc)]));
      const subId = relIds(r, state, input)[0];
      // вызов по связи — чтение записи (10); по полю на цель заготовки Postgres — неполный given, а не NotFound (R25)
      const w = visible();
      if (!w[r.aggregate]?.[subId]) return { error: (r.field && stubbed(r.aggregate, subId, inv.relation)) || 'NotFound' };
      return call(run(w, r.aggregate, subId, inv.command, subArgs), factory ? callEvents : events);
    };

    // запись, создаваемая creates #k: x — область выражений (у createsEach — с item)
    const build = (o: Op, k: number, ccr: Dict): Made => {
      const cr = createsOf(branch)[k], target = ir.aggregates[cr.aggregate];
      // copy — из той версии записи, что видит создание по плану: у фабрики — новая (после set), у обычной — до команды (R30)
      const from = o.sees === 'new' ? me : state;
      const copied = Object.fromEntries((cr.copy ?? []).map(f => [f, from[f]]));
      const same = made.flat().filter(m => m.type === cr.aggregate);
      const nid = cr.id ? String(celValue(cr.id, ccr)) : KINDS[cr.aggregate] === 'text' ? derivedId(cr.aggregate, cr.items === undefined ? state.id : nthSource(state.id, same.length))
        : issued(cr.aggregate, nextId(KINDS[cr.aggregate], [...Object.keys(next[cr.aggregate] ?? {}), ...same.map(m => String(m.state.id)),
          ...PENDING.filter(p => p.type === cr.aggregate).map(p => p.id), ...goneIds(next, cr.aggregate), ...(BURNED[cr.aggregate] ?? [])]));
      // как в Go: нулевые значения, затем копия, ссылка, set (не образец)
      const s: Dict = { ...zeroState(target), ...structuredClone(copied), id: nid, [target.stateField]: cr.status, ...(cr.link ? { [cr.link]: state.id } : {}) };
      for (const [f, e] of Object.entries(cr.set ?? {})) {
        let v: unknown;
        try { v = celValue(e, ccr); } catch (err: unknown) {
          if (target.fields[f]?.optional && /^[\w.]+$/.test(e) && /No such key/.test(String((err as Error)?.message))) v = undefined; else throw err;
        }
        if (v == null) delete s[f]; else s[f] = v;   // null — поля нет
      }
      // одноимённый параметр — только параметр эффекта агента, если поле не задано в creates.set (R17)
      if (!factory) for (const [f, v] of Object.entries(args)) if (target.fields[f] && !(f in (cr.set ?? {})) && agentArgs.has(f)) s[f] = v;
      const m: Made = { type: cr.aggregate, state: numbered(cr.aggregate, s, [...cr.copy ?? [], ...Object.keys(cr.set ?? {})]), emits: cr.emits ?? [] };
      made[k].push(m);
      facts.push({ kind: 'creates', aggregate: type, command: cmdName, branch: bi, index: k, target: cr.aggregate, status: cr.status, depth: 0 });
      PENDING.push({ type: cr.aggregate, id: nid });
      return m;
    };
    // инварианты созданной; место в списке созданных — здесь, как out.Created в Go: свои созданные — до созданных вызовами (R32)
    const checkMade = (m: Made): Outcome | undefined => {
      const bad = violated(ir.aggregates[m.type], m.state, hookFills(m.type));
      if (bad?.length) return halt({ invalid: { aggregate: m.type, invariant: bad[0].id, created: true } });
      slots.set(m, created.length); created.push({ type: m.type, state: m.state });
    };
    // элементы списка createsEach: путь — самими значениями (записи связи остаются со своими связями), иначе — вычислением
    const listOf = (items: string, x: Dict): unknown[] => {
      const v = /^\w+(\.\w+)*$/.test(items) ? items.split('.').reduce((o: any, f) => (o instanceof Missing ? o : o?.[f]), x) : celValue(items, x);
      if (v instanceof Missing) celValue(items, x);   // записи нет — тот же отказ, что у любого выражения
      return Array.isArray(v) ? v : [];
    };

    // ---------- ветка ----------
    for (const o of plan.branches[bi].ops) {
      switch (o.kind) {
        case 'each-ids': eachList[o.index!] = eachIds(o.index!); break;
        case 'set': {
          // значение — по состоянию до команды; нет значения — undefined (поля нет, как nil в Go)
          const v = optionalValue(!!agg.fields[o.name!]?.optional, branch.set![o.name!], cx);
          if (factory) me[o.name!] = v; else effects[o.name!] = v;
          break;
        }
        case 'event-field': {
          // поле — один раз, по записи до команды; событие формирует publish
          const t = o.writes as Extract<Target, { to: 'event' }>;
          (evFields[t.event] ??= {})[t.field] = optionalValue(!!(ir as any).events[t.event][t.field]?.optional, cmd.eventSet![t.event][t.field], cx);
          break;
        }
        case 'assign':
          if (factory) { cc = { ...cx, self: withDerived(agg, me) }; break; }
          // после вызовов: запись — какой её оставили вложенные команды (вызов подменяет мир копией), поверх — set и статус
          me = next[type][id!] ?? me;
          // статус — только явным переходом, как в Go: без to остаётся тот, что задала вложенная команда (R27)
          Object.assign(me, effects, branch.to ? { [agg.stateField]: branch.to } : {});
          next[type][id!] = me;
          break;
        case 'invoke-when': callWhen[o.index!] = !!celValue(branch.invokes[o.index!].when!, cc); break;
        case 'create-when': doCreate[o.index!] = !!celValue(createsOf(branch)[o.index!].when!, { ...cc, ...named }); break;
        case 'create': {
          const k = o.index!, cr = createsOf(branch)[k];
          made[k] = [];
          if (cr.items === undefined) {
            if (!cr.when || doCreate[k]) { const m = build(o, k, { ...cc, ...named }); if (cr.as) named[cr.as] = m.state; }
            break;
          }
          // createsEach: по записи на элемент, по порядку; элемент целиком (условие, поля, проверка) — до следующего, как в Go
          for (const item of listOf(cr.items, { ...cc, ...named })) {
            const x = { ...cc, ...named, item };
            if (cr.when && !celValue(cr.when, x)) continue;
            const bad = checkMade(build(o, k, x));
            if (bad) return bad;
          }
          break;
        }
        case 'agent-hook':
          // эффект агента: параметры, которые модель не читает, — в свою запись (у обычной команды — если не создаёт)
          if (!selfHook && (!createsOf(branch).length || factory)) {
            selfHook = true;
            for (const [f, v] of Object.entries(args)) if (agg.fields[f] && !(f in (branch.set ?? {})) && agentArgs.has(f)) me[f] = v;
          }
          break;
        case 'backlink': {
          const [m] = made[o.index!];
          if (m) me[o.name!] = agg.fields[o.name!].type === 'list' ? [...(me[o.name!] as any[] ?? []), m.state.id] : m.state.id;
          break;
        }
        case 'check-created': {
          if (createsOf(branch)[o.index!].items !== undefined) break;   // проверены при построении
          const [m] = made[o.index!], bad = m && checkMade(m);
          if (bad) return bad;
          break;
        }
        case 'snapshot':
          // связь, которая может указывать на запись, меняемую вызовом, читается до первого вызова (21, R01)
          // условие — из плана: только циклы — если один из них не пуст (R22); путь через self — по частям (self.team —
          // связь в self), необязательное поле без значения — связи нет (R21)
          // путь по связям (group.team, self.members) — по шагам, как загрузчики Go (R29)
          // выбор элемента (R48): индекс — если элемент есть, любой элемент — каждый, по порядку; шаги — из плана
          for (const e of o.snap!.early) {
            if (e.loops && !e.loops.some(j => eachList[j].length)) continue;
            const steps = earlySteps(e);
            const walk = (v: any, i: number): string | undefined => {
              for (; i < steps.length; i++) {
                const st = steps[i];
                if (v == null) return;
                if ('field' in st) {
                  if (Array.isArray(v)) return;
                  v = v[st.field];
                  if (v instanceof Missing) return v.given ?? 'NotFound';
                } else if (!Array.isArray(v)) return;
                else if ('index' in st) { v = v[st.index]; if (v instanceof Missing) return v.given ?? 'NotFound'; }
                else { for (const x of v) { if (x instanceof Missing) return x.given ?? 'NotFound'; const r = walk(x, i + 1); if (r) return r; } return; }
              }
            };
            const err = walk(cc, 0);
            if (err) return { error: err };
          }
          break;
        case 'invoke': { const r = invoke(o); if (r) return r; break; }
        case 'invoke-each': {
          const ie = eachesOf(branch)[o.index!];
          const r = relOrMany(agg, cmd, ie.relation)!;
          for (const rid of eachList[o.index!]) {
            // элемент списка-поля (@refs) на цель заготовки Postgres — неполный given, как у прямого вызова (R25)
            const w = visible();
            if (!w[r.aggregate]?.[rid]) return { error: (r.field && stubbed(r.aggregate, rid, ie.relation)) || 'NotFound' };
            const item = full(r.aggregate, w[r.aggregate][rid]);
            if (ie.when && !cel(ie.when, { ...cx, item })) continue;
            const subArgs = Object.fromEntries(Object.entries(ie.args ?? {}).map(([p, e]) => [p, celValue(e, { ...cx, item })]));
            const res = call(run(w, r.aggregate, rid, ie.command, subArgs), events);
            if (res) return res;
          }
          break;
        }
        case 'publish': {
          // события — по порядку плана: свои (явные поля — посчитанные до команды, остальные — по записи после команды),
          // затем о созданных; по записи в памяти, как в Go (хранится — как прочитает хранилище, R42)
          const t = o.writes as Extract<Target, { to: 'events' }>;
          const about = made.flat().flatMap(m => m.emits.map(e => ({ e, m })));
          for (const e of [...t.own, ...about.map(x => x.e)]) TRACE.add('event', e);
          for (const e of t.own) events.push({ name: e, data: eventData(e, type, cmd, me, cx.input, evFields[e] ?? {}) });
          for (const { e, m } of about) events.push({ name: e, data: eventData(e, m.type, cmd, m.state, cx.input) });
          break;
        }
        default: throw new Error(`план ${op}: ${o.kind} в ветке`);
      }
    }

    // ---------- завершение ----------
    const ensuresAt = (res: Dict, ids: string[]): string[] => (cmd.ensures ?? []).filter(e => ids.includes(e.id) && !cel(e.expr, {
      ...(factory ? {} : { self: withDerived(agg, state) }), result: withDerived(agg, res), input: cx.input, actor, now: NOW })).map(e => `${op}:${e.id}`);
    const own: string[] = [];
    const savedNow: { type: string; state: Dict }[] = [];   // свои созданные, уже записанные в этой транзакции
    for (const o of plan.finish) {
      switch (o.kind) {
        case 'check-self':
          // инвариант своей записи — до постусловий и записи (Check<Агрегат> в Go); с кодом агента (impl/) — после команды:
          // его эффектов симулятор не знает
          const bad = agentArgs.size ? [] : violated(agg, me);
          if (bad.length) return halt({ invalid: { aggregate: type, invariant: bad[0].id, ...(factory ? { created: true } : { id: id! }) } });
          break;
        // постусловие — в позиции плана: первое достоверное нарушение останавливает команду до любой записи, в том числе
        // созданных с backlink (их запись — раньше своей), как Go (R46); у команды с impl/ — только отметка, решает Go
        case 'ensures':
          own.push(...ensuresAt(me, [o.name!]));
          if (own.some(b => !opaqueBroken(b))) return halt({ broken: own });
          break;
        case 'save-self':
          broken.push(...own);
          // удаление: на запись не должны ссылаться другие — по записям на этот момент, вызванные команды уже выполнены
          if (cmd.delete?.inUse && usedBy(type, id!, [visible(), ...savedNow])) return { error: cmd.delete.inUse, data: true };
          if (factory) revive(next, type, id);   // раньше ссылок: новая запись может указывать на саму себя
          if (deadRef(next, type, me)) return { error: 'NotFound', data: true };
          // запись нового агрегата (Create в Go): занятый id — после проверок и постусловий, до вызовов (R18)
          if (factory && (world[type]?.[id!] || taken(next, type, id))) return { error: 'AlreadyExists', data: true };
          // уникальность своей записи — при её записи, в позиции плана: у фабрики — до её вызовов (R31), с backlink — после
          // созданных (они уже записаны)
          { const ue = uniqueAt(type, stored(agg, me), [...Object.values(next[type] ?? {}), ...[...savedNow, ...byCalls()].filter(m => m.type === type).map(m => m.state)]);
            if (ue) return { error: ue, data: true }; }
          // запись: хранится — как прочитает хранилище (R42); у фабрики новый агрегат остаётся в мире для её вызовов
          next[type][id!] = me = stored(agg, me);
          TRACE.add(factory ? 'create' : 'write', type);
          if (cmd.delete) {
            delete next[type][id!];
            withGone(next, { ...goneOf(next), [`${type}|${id}`]: true });
            deleted.push({ type, state: me });
          }
          break;
        case 'invoke': { if (o.branch !== bi) break; const r = invoke(o); if (r) return r; break; }
        case 'save-created':
          // созданные — по порядку записи: занятый id (в мире, своя запись, уже записанные в этой транзакции — R32) и
          // уникальность против уже записанных (R31)
          for (const m of made.flat()) {
            const st = stored(ir.aggregates[m.type], m.state), mid = String(st.id);
            const written = [...savedNow, ...byCalls()].filter(x => x.type === m.type);
            revive(next, m.type, mid);
            if (deadRef(next, m.type, st)) return { error: 'NotFound', data: true };
            if (next[m.type]?.[mid] || taken(next, m.type, mid) || (m.type === type && String(id) === mid) || written.some(x => String(x.state.id) === mid)) return { error: 'AlreadyExists', data: true };
            const ue = uniqueAt(m.type, st, [...Object.values(next[m.type] ?? {}), ...written.map(x => x.state)]);
            if (ue) return { error: ue, data: true };
            savedNow.push({ type: m.type, state: st });
            TRACE.add('create', m.type);
          }
          for (const [m, at] of slots) created[at] = { type: m.type, state: stored(ir.aggregates[m.type], m.state) };
          break;
        default: throw new Error(`план ${op}: ${o.kind} в завершении`);
      }
    }
    // фабрика: новый агрегат — первым в списке созданных, а не в мире; события вызванных — перед своими
    if (factory) { delete next[type][id!]; created.unshift({ type, state: me }); }
    return { world: next, created, events: [...callEvents, ...events], branches, cells, facts, ...(deleted.length ? { deleted } : {}), ...(broken.length ? { broken } : {}) };
  }

  // ---------- уведомления (@notify, @unnotify) ----------
  // По событиям команды, по состоянию после неё (созданные агрегаты — тоже). Порядок: события, правила, получатели.
  function notesOf(events: Ev[], world: World, created: Created[]): { error: string } | { notes: Note[]; withdrawn: string[]; fired: string[] } {
    const notes: Note[] = [], withdrawn: string[] = [], fired: string[] = [];
    const find = (agg: string, id: string) => created.find(c => c.type === agg && c.state.id === id)?.state ?? world[agg]?.[id];
    next: for (const e of events) {
      const R = notifyRules(ir, e.name);
      if (!R.notes.length && !R.withdraws.length) continue;
      const full = loader(world, R.fields);
      const c: Dict = { event: e.data, now: NOW };   // now — время команды (at сценария)
      for (const rn of R.rels) {
        const r = ir.eventRelations![e.name][rn], rid = e.data[r.field];
        if (rid == null) continue;   // необязательное поле без значения — связи нет (в CEL — под has)
        const s = find(r.aggregate, rid);
        if (!s && isGone(world, r.aggregate, rid)) continue next;   // удалена этой командой: уведомления нет, как в Go
        if (!s) return { error: `в given нет ${r.aggregate} ${rid} (нужен уведомлению о ${e.name}: связь «${rn}»)` };
        c[rn] = full(r.aggregate, s);
      }
      for (const w of R.withdraws) if (!w.when || cel(w.when, c)) {
        const key = String(celValue(w.key, c));
        withdrawn.push(key); fired.push(`unnotify#${ir.unnotify!.indexOf(w)}`);
        // уведомление, выпущенное событием этой же команды раньше, снимается тоже — до отправки (как в Go: одна транзакция)
        for (let i = notes.length - 1; i >= 0; i--) if (notes[i].key === key) notes.splice(i, 1);
      }
      for (const n of R.notes) {
        if (n.when && !cel(n.when, c)) continue;
        fired.push(`notify#${ir.notify!.indexOf(n)}`);
        // необязательный получатель (to — поле?): нет значения — нет получателя
        let to: unknown;
        try { to = celValue(n.to, c); } catch (e: unknown) { if (n.opt && /No such key/.test(String((e as Error)?.message))) continue; throw e; }
        if (to == null) continue;
        const text = String(celValue(n.text, c));
        const link = n.link ? String(celValue(n.link, c)) : '', key = n.key ? String(celValue(n.key, c)) : '';
        for (const id of [...new Set((Array.isArray(to) ? to : [to]) as string[])]) if (id) notes.push({ to: id, text, link, key, event: e.name, class: n.class ?? '' });
      }
    }
    return { notes, withdrawn, fired };
  }

  // ---------- запрос к представлению ----------

  // порядок представления: ключи @orderBy, затем id (числовой ключ — как число: 9 раньше 10, как в Go и Postgres)
  // поле связанной записи («clinic.name», o.rel) — из записи, на которую ссылается строка (нет ссылки или записи — пусто)
  function rowCmp(type: string, keys: OrderKey[], world?: World) {
    const num = KINDS[type] === 'number';
    const idCmp = (x: string, y: string) => (num ? (x.length - y.length || cmpVal(x, y)) : cmpVal(x, y));
    const val = (r: Dict, k: OrderKey) => k.rel ? (r[k.rel.field] == null ? undefined : world?.[k.rel.aggregate]?.[String(r[k.rel.field])]?.[k.rel.target]) : r[k.field];
    return (a: Dict, b: Dict) => {
      for (const k of keys) {
        const x = val(a, k), y = val(b, k);
        if (x == null || y == null) { if (x == null && y == null) continue; return x == null ? 1 : -1; }   // пустые — в конце
        const c = cmpVal(x, y); if (c) return k.desc ? -c : c;
      }
      return idCmp(String(a.id), String(b.id));
    };
  }
  function order(type: string, list: Dict[], keys: OrderKey[], world?: World): Dict[] {
    return [...list].sort(rowCmp(type, keys, world));
  }

  // Контекст CEL для чтения: self, его связи и обратные связи (@hasMany) — те, на которые ссылается выражение.
  // Связь по полю, которой нет в given, — неполный сценарий.
  function readCtx(type: string, self: Dict, world: World, reads: Reads): { error: string } | { ctx: Dict } {
    const { roots, relations: fields } = reads;
    const agg = ir.aggregates[type];
    for (const [name, r] of Object.entries(relsOf(agg)))
      if (roots.has(name))
        for (const rid of relIds(r, self, {}))
          if (!world[r.aggregate]?.[rid]) return { error: `в given нет ${r.aggregate} ${rid} (нужен связи «${name}» у ${type} ${self.id})` };
    return { ctx: ctx(agg, self, world, roots, loader(world, fields)) };
  }

  type Page = { limit?: number; after?: string; all?: boolean; sort?: string };   // all — без страниц (счётчик); sort — @sortable
  function runQuery(world: World, type: string, view: string, args: Dict, actor: Dict, page: Page = {}): { error: string } | { ids: string[]; items?: Dict[]; more?: boolean; rows?: Dict[] } {
    calendarFrom(world);
    try { return runQuery0(world, type, view, args, actor, page); }
    catch (e) {
      if (e instanceof NoWorkCalendarError) return { error: 'NoWorkCalendar' };
      if (e instanceof MissingRecord) return { error: e.given ?? 'NotFound' };   // проверка прочитала связь без записи (R52)
      throw e;
    }
  }


  // сводка: ключи и итоги — поля или выражения над записью, её правилами и связями (как в Go); строки — по ключам, пустые — в конце
  function summarize(type: string, view: string, S: NonNullable<View['summary']>, picked: Dict[], base: Dict, world: World): { error: string } | Dict[] {
    const agg = ir.aggregates[type];
    const exprs = idx.where(x => x.owner.kind === 'view' && x.owner.aggregate === type && x.owner.name === view && /\.(@groupBy|total)#/.test(x.site));
    const dateOfAny = (x: unknown, moment: boolean) => (moment ? dateOf(String(x)) : String(x));
    const keyOf = (k: (typeof S.keys)[number], self: Dict, c: Dict) => {
      const x = k.field ? self[k.field] : celValue(k.expr!, c);
      if (x == null || !k.fn) return x ?? null;
      // момент (…T…Z) — дата в поясе проекта; дата — как есть
      const d = dateOfAny(x, k.field ? agg.fields[k.field].type === 'utcDateTime' : /T/.test(String(x)));
      return k.fn === 'day' ? d : k.fn === 'month' ? d.slice(0, 7) : k.fn === 'week' ? isoWeek(d) : k.fn === 'quarter' ? quarterOf(d) : Number(d.slice(0, 4));
    };
    const val = (t: (typeof S.totals)[number], self: Dict, c: Dict) => (t.field ? self[t.field] : celValue(t.expr!, c));
    const groups = new Map<string, Dict>();
    const acc = new Map<Dict, Record<string, { sum: bigint; n: bigint }>>();
    const med = new Map<Dict, Record<string, bigint[]>>();
    for (const self of picked) {
      const rc = readCtx(type, self, world, exprs);
      if ('error' in rc) return rc;
      const c = { ...base, ...rc.ctx };
      const kv = S.keys.map(k => keyOf(k, self, c)), gk = JSON.stringify(kv);
      let row = groups.get(gk);
      if (!row) {
        row = Object.fromEntries(S.keys.map((k, i) => [k.name, kv[i]]));
        for (const t of S.totals) row[t.name] = t.fn === 'count' ? 0 : t.fn === 'sum' ? 0n : null;
        groups.set(gk, row);
        acc.set(row, Object.fromEntries(S.totals.filter(t => t.fn === 'avg' || t.fn === 'avgWeighted').map(t => [t.name, { sum: 0n, n: 0n }])));
        med.set(row, Object.fromEntries(S.totals.filter(t => t.fn === 'median').map(t => [t.name, [] as bigint[]])));
      }
      for (const t of S.totals) {
        if (t.fn === 'count') { if (!t.cond || cel(t.cond, c)) row[t.name]++; continue; }
        const x = val(t, self, c);
        if (x == null) continue;
        if (t.fn === 'sum') row[t.name] += BigInt(x as number);
        else if (t.fn === 'avg') { const a = acc.get(row)![t.name]; a.sum += BigInt(x as any); a.n += 1n; }
        else if (t.fn === 'median') med.get(row)![t.name].push(BigInt(x as any));
        else if (t.fn === 'avgWeighted') {
          const w = celValue(t.weight!, c);
          if (w == null) continue;
          const a = acc.get(row)![t.name]; a.sum += BigInt(x as any) * BigInt(w as any); a.n += BigInt(w as any);
        }
        else if (row[t.name] == null || (t.fn === 'min' ? x < row[t.name] : x > row[t.name])) row[t.name] = resultInteger(x as number);
      }
    }
    // Промежуточная сумма может выйти за диапазон number и вернуться в него.
    for (const t of S.totals) if (t.fn === 'sum')
      for (const row of groups.values()) row[t.name] = resultInteger(row[t.name]);
    // среднее: сумма × 10^shift / количество (вес), половина — от нуля (как round() в Postgres и specrt)
    for (const [row, a] of acc) for (const [n, { sum, n: cnt }] of Object.entries(a)) {
      const t = S.totals.find(x => x.name === n)!;
      row[n] = cnt ? weightedRound(sum, cnt, t.shift ?? 0, resultInteger) : null;
    }
    // медиана: чётное число значений — среднее двух средних; точность поля строки, половина — от нуля (как specrt.Median)
    for (const [row, m] of med) for (const [n, vs] of Object.entries(m)) {
      if (!vs.length) continue;
      vs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const mid = vs.length % 2 ? [vs[(vs.length - 1) / 2]] : [vs[vs.length / 2 - 1], vs[vs.length / 2]];
      const t = S.totals.find(x => x.name === n)!;
      row[n] = weightedRound(mid.reduce((s, v) => s + v, 0n), BigInt(mid.length), t.shift ?? 0, resultInteger);
    }
    // пустой ключ ("" и нет значения) — в конце (как Go: specrt.CompareGroupKey, и SQL: NULLIF(…, '') NULLS LAST)
    const empty = (x: unknown) => x == null || x === '';
    return [...groups.values()].sort((a, b) => {
      for (const k of S.keys) {
        const x = a[k.name], y = b[k.name];
        if (empty(x) || empty(y)) { if (empty(x) && empty(y)) continue; return empty(x) ? 1 : -1; }
        const c = cmpVal(x, y); if (c) return c;
      }
      return 0;
    });
  }

  // пустой код параметра-ссылки (#3): "" в одиночной ссылке или элемент "" в списке
  // пустой код ссылки (#3); у обязательной одиночной — и не переданный: в Go это та же пустая строка входа (R47).
  // Необязательная без значения — нет связи; список без значения — пустой
  const emptyRef = (o: Command | View, args: Dict) => refParams(o).some(r => r.many ? (args[r.name] ?? []).some((x: unknown) => x === '')
    : r.optional ? args[r.name] === '' : (args[r.name] ?? '') === '');

  function unsafeInput(o: Command | View, args: Dict) {
    const unsafe = (v: unknown) => isInt(v) && !Number.isSafeInteger(Number(v));
    return Object.entries(o.params).some(([k, f]) => jsonInteger(f) && (Array.isArray(args[k]) ? args[k].some(unsafe) : unsafe(args[k])));
  }

  function runQuery0(world: World, type: string, view: string, args: Dict, actor: Dict, page: Page): { error: string } | { ids: string[]; items?: Dict[]; more?: boolean; rows?: Dict[] } {
    const agg = ir.aggregates[type], v = agg.views![view];
    const input = { ...zeroParams(v.params), ...normalized(v.params, args) };
    if (emptyRef(v, input) || unsafeInput(v, input)) return { error: 'InvalidInput' };
    const base: Dict = { input, actor, now: NOW };
    // связи параметров — только те, на которые ссылаются проверки (как в Go: загружаются только тогда)
    const { roots, relations: fields } = idx.where(x => x.owner.kind === 'view' && x.owner.aggregate === type && x.owner.name === view && x.owner.part === 'guard');
    const full = loader(world, fields);
    for (const [name, r] of Object.entries(v.relations ?? {})) {
      if (!roots.has(name)) continue;
      // необязательный параметр (R52): связь — при обращении, как в Go (Lazy); нет значения или записи — NotFound только
      // если условие её прочитает (после !has(...) — не прочитает)
      if (!r.many && v.params[r.param]?.optional && (input[r.param] == null || !world[r.aggregate]?.[input[r.param]])) { base[name] = new Missing(name); continue; }
      const ids: string[] = r.many ? input[r.param] ?? [] : [input[r.param]];
      const found = ids.map(id => world[r.aggregate]?.[id]);
      if (found.some(x => !x)) return { error: 'NotFound' };   // нет агрегата по id из параметра
      const got = found.map(x => full(r.aggregate, x!));
      base[name] = r.many ? got : got[0];
    }
    for (const [gi, g] of (v.guards ?? []).entries()) if (!hit(`${type}.${view}.@guard#${gi}`, watched(`${type}.${view}.@guard#${gi}`, base, c => cel(g.expr, c)))) return { error: g.error };
    // дальше связь записи важнее связи параметра с тем же именем, как в Go: clinic в @filter — филиал записи, а не input.clinicId
    const picked: Dict[] = [];
    for (const self of Object.values(world[type] ?? {})) {
      if (v.filter) {
        const rc = readCtx(type, self, world, idx.site(`${type}.${view}.@filter`));
        if ('error' in rc) return rc;
        if (!cel(v.filter, { ...base, ...rc.ctx })) continue;
      }
      picked.push(self);
    }
    if (v.single && !picked.length) return { error: 'NotFound' };   // один результат: записи нет или она не видна — неотличимо
    // порядок: sort из запроса (@sortable) или @orderBy
    let keys = v.order;
    if (page.sort !== undefined && page.sort.trim()) {
      keys = page.sort.split(',').map(p => p.trim()).map(p => (p.startsWith('-') ? { field: p.slice(1), desc: true } : { field: p }));
      if (!v.sortable || keys.some(k => !v.sortable!.includes(k.field)) || new Set(keys.map(k => k.field)).size !== keys.length) return { error: 'InvalidInput' };
    }
    // сводка (@groupBy, @totals): группы по ключам, итоги; строки — по ключам (пустые — в конце)
    if (v.summary) {
      const rows = summarize(type, view, v.summary, picked, base, world);
      if ('error' in rows) return rows;
      const fields = Object.entries(ir.types[v.summary.model]);
      for (const row of rows) noBigLeak(fields, row, v.summary.model);
      return { ids: [], rows };
    }
    let sorted = order(type, picked, keys, world), more: boolean | undefined;
    // страница (@page): после записи after (по порядку представления), не больше limit (по умолчанию size, не больше max)
    if (v.page && !page.all) {
      if (page.after !== undefined) {
        const ax = world[type]?.[page.after];
        if (!ax) return { error: `after: ${page.after} — нет в given` };
        const cmp = rowCmp(type, keys);
        sorted = sorted.filter(x => cmp(x, ax) > 0);
      }
      const lim = Math.min(page.limit ?? v.page.size, v.page.max);
      more = sorted.length > lim;
      sorted = sorted.slice(0, lim);
    }
    if (!v.projection) return { ids: sorted.map(x => x.id), ...(more !== undefined ? { more } : {}) };
    // проекция: поля считаются по агрегату после фильтра и порядка
    const projectionFields = Object.entries(ir.types[v.projection.model]);
    const pexprs = idx.site(`${type}.${view}.@project`);
    const items: Dict[] = [];
    for (const self of sorted) {
      const rc = readCtx(type, self, world, pexprs);
      if ('error' in rc) return rc;
      const c = { ...base, ...rc.ctx }, call = v.projection.call ? ruleCall(ir, v.projection.call) : undefined;
      // расчёт impl/: аргументы вычисляются, как в Go, ответ — из сценария
      for (const a of call?.args ?? []) celValue(a, c);
      const item = call ? calcAnswer(ir, RULES, call.name) : Object.fromEntries(Object.entries(v.projection.fields).map(([f, e]) => [f, celValue(e, c)]));
      noBigLeak(projectionFields, item, v.projection.model);
      items.push(item);
    }
    return { ids: sorted.map(x => x.id), items, ...(more !== undefined ? { more } : {}) };
  }
  // ---------- чтение по id ----------
  // denied — внутренняя причина NotFound для покрытия: отказ по условию, а не отсутствие записи
  function read(world: World, { type, id, actor, as }: Read): { error: string; denied?: true } | { state: Dict } {
    const agg = ir.aggregates[type];
    const rule = agg.read;
    if (actor === 'System' || rule?.none || (rule?.actors && !rule.actors.includes(actor))) return { error: 'ActorNotAllowed' };
    const self = world[type]?.[id];
    if (!self) return { error: 'NotFound' };
    for (const [gi, g] of (rule?.guards ?? []).entries()) {
      const rc = readCtx(type, self, world, idx.site(`${type}.@readGuard#${gi}`));
      if ('error' in rc) return rc;
      if (!hit(`${type}.@readGuard#${gi}`, watched(`${type}.@readGuard#${gi}`, { ...rc.ctx, actor: { id: as ?? '', role: actor }, now: NOW }, c => cel(g, c)))) return { error: 'NotFound', denied: true };   // снаружи чужое неотличимо от несуществующего
    }
    return { state: withDerived(agg, self) };
  }

  const PROPERTY = new Map<string, Reads>();
  // межагрегатное свойство поиска (explore --property): условие о записи и её связях в этом мире; связи нет — MissingRecord
  function holds(world: World, type: string, id: string, property: string, moment: string): boolean {
    if (!PROPERTY.has(property)) PROPERTY.set(property, idx.where(x => x.owner.kind === 'property' && x.owner.name === property));
    const agg = ir.aggregates[type], { roots, relations } = PROPERTY.get(property)!;
    const p = ((ir as any).properties as { id: string; expr: string }[]).find(x => x.id === property)!;
    calendarFrom(world);
    return celValue(p.expr, { ...ctx(agg, world[type][id], world, roots, loader(world, relations, true)), now: moment }) === true;
  }

  function begin(sc: Scenario) {
    NUMSEQ = new Map();
    ISSUED = []; BURNED = {}; NUMBERED = [];
    RULES = (sc as { rules?: Dict }).rules ?? {};   // внешние правила задаёт и сценарий запроса
    NOW = (sc.when ?? sc.query ?? sc.read)?.at ?? DEFAULT_AT;
  }

  // шаг многошагового сценария (F01): своё время; номера @number и правила — сценария (begin — один раз)
  function at(moment: string | undefined) { NOW = moment ?? DEFAULT_AT; }

  // Действие сценария (шаг, вариация): mark — до него; откатилось — burn(mark): выданные им id заняты дальше,
  // ответ — виды, которым оно выдало номер @number
  const issueMark = () => ({ ids: ISSUED.length, numbers: NUMBERED.length });
  function burn(mark: { ids: number; numbers: number }): string[] {
    for (const { type, id } of ISSUED.splice(mark.ids)) (BURNED[type] ??= []).push(id);
    return [...new Set(NUMBERED.splice(mark.numbers))];
  }

  return {
    kinds: KINDS, prefix: PREFIX, asWritten, refType, reservedIn, reservedText, violated, reachable, zeroState, withDerived,
    buildWorld, run, notesOf, runQuery, read, holds, begin, at, issueMark, burn, burned: (t: string) => BURNED[t] ?? [], rules: () => RULES, takeChecks, takeTrace: TRACE.take, watch,
  };
}

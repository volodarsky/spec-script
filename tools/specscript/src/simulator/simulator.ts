// Симулятор модели: мир сценария из given, исполнение команды с откатом,
// уведомления, запросы к представлениям, сводки и чтение по id — как в Go.
// Проверку сценариев (then, покрытие) делает check.ts.
import { loadProfile, buildRel, extraReserved } from '../rel.ts';
import {
  cel, celValue, scenarioInteger, transitionSources, givenProblems, withDerived, instantiate, decide, branchesOf, createsOf, intRange, NORMALIZE, setJsonFields, dateOf,
  eachesOf, idKinds, idLooksLike, derivedId, nextId, idPrefixes, idNumber, formatNumber, DEFAULT_AT, givenNumberSeq, NoWorkCalendarError,
  setWorkCalendar, agentParams, Missing, MissingRecord,
  type Aggregate, type Command, type Dict, type Field, type IR, type Read, type Scenario, type View,
} from '../lib.ts';
import { eventSource } from '../events.ts';
import { notifyRules, relsOf, relOrMany, ruleCall, readBeforeCalls } from '../cel-go.ts';
import { expressionIndex, type Reads } from '../expr-scope.ts';
import { commandPlan, type CommandPlan, type Op } from '../exec-plan.ts';
import { cmpVal, isoWeek, quarterOf, weightedRound } from './summary.ts';

export type World = Record<string, Record<string, Dict>>;
export type Created = { type: string; state: Dict };
export type Ev = { name: string; data: Dict };
export type Note = { to: string; text: string; link: string; key: string; event: string; class: string };
// ensures — попытка нарушила формальное постусловие («Агрегат.Команда:id»): откат, состояние — до шага
export type Step = { error?: string; ensures?: string; states: World; created: Created[]; events: Ev[]; notified: Note[]; withdrawn: string[]; violation?: string };
export type Trace = { args: Dict[]; initial?: Dict; steps: Step[] };
export type Outcome =
  | { error: string; refusedCell?: string }   // только отказ по статусу, в том числе у вложенной команды
  | { undecided: string }
  // broken — нарушенные постусловия (@ensures): «Агрегат.Команда:id», в том числе у вызванных команд
  // invalid — созданная запись нарушила инвариант при построении (R16): команда остановлена до вызовов, как в Go
  | { world: World; created: Created[]; events: Ev[]; branches: string[]; cells: string[]; broken?: string[]; invalid?: boolean };
// Итог попытки команды — один разбор для check, трассы parity и наблюдения diff (02b). Постусловие команды с кодом
// агента (impl/) симулятор проверить не может: оно в skipped, проверка — в Go-тестах. Нарушение формального
// постусловия (своего или у вызванной команды) — ошибка реализации модели: вся попытка откатывается, мир — прежний.
export type Settled =
  | { kind: 'undecided'; reason: string }
  | { kind: 'refused'; error: string; refusedCell?: string }
  | { kind: 'ensures'; ensures: string; skipped: string[] }
  | { kind: 'done'; world: World; created: Created[]; events: Ev[]; branches: string[]; cells: string[]; skipped: string[] };
export function settle(ir: IR, out: Outcome): Settled {
  if ('undecided' in out) return { kind: 'undecided', reason: `модель не определяет ${out.undecided}` };
  if ('error' in out) return { kind: 'refused', error: out.error, ...(out.refusedCell ? { refusedCell: out.refusedCell } : {}) };
  const opaque = (b: string) => { const [t, c] = b.split(':')[0].split('.'); return agentParams(ir.aggregates[t].commands[c]).length > 0; };
  const skipped = (out.broken ?? []).filter(opaque), formal = (out.broken ?? []).filter(b => !opaque(b));
  if (formal.length) return { kind: 'ensures', ensures: formal[0], skipped };
  return { kind: 'done', world: out.world, created: out.created, events: out.events, branches: out.branches, cells: out.cells, skipped };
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
// Временно (1.7.5, A03): SPEC_EXEC=old — прежнее исполнение команды (run0) для сравнения; удаляется до выпуска
const OLD_EXEC = process.env.SPEC_EXEC === 'old';
export function createSimulator(ir: IR, stubTargets: ReadonlySet<string> = new Set()) {
  // что читают выражения модели — по общим областям имён (expr-scope.ts): какие связи загрузить, как в Go
  const idx = expressionIndex(ir);
  // @number: номера по порядку в пределах сценария — как в Go-тестах (хранилище пустое, последовательность с 1); год — текущий
  let NUMSEQ = new Map<string, number>();
  const numbered = (type: string, state: Dict) => {
    for (const [f, fd] of Object.entries<any>(ir.aggregates[type].fields)) if (fd.number) {
      const n = (NUMSEQ.get(`${type}.${f}`) ?? 0) + 1;
      NUMSEQ.set(`${type}.${f}`, n);
      state[f] = formatNumber(String(fd.number), n);
    }
    return state;
  };
  const KINDS = idKinds(ir);
  const EXTRA_RESERVED = loadProfile().storage?.kind === 'postgres' ? extraReserved(buildRel(ir, loadProfile())) : {};
  const reservedIn = (agg: string, v: unknown): string[] => {
    const r = EXTRA_RESERVED[agg];
    return r && v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).filter(k => k in r.keys) : [];
  };
  const reservedText = (agg: string, k: string) => `ключ «${k}» занят полем модели ${EXTRA_RESERVED[agg].keys[k]} (storage.tables.${agg}.extra)`;
  // id в сообщении — как они записаны в сценарии (kno_case_1); у числа — подписью в скобках
  const PREFIX = idPrefixes(ir);
  // id домена -> как его пишут в сценарии (kno_case_1): по виду агрегата
  const asWritten = (type: string | undefined, id: unknown): string => {
    const n = type && PREFIX[type] ? idNumber(KINDS[type], String(id)) : undefined;
    return n !== undefined ? `${PREFIX[type!]}_${n}` : String(id);
  };
  const refType = (f: Field | undefined): string | undefined => [f?.type, f?.of?.type].find(x => typeof x === 'string' && x.startsWith('ref:'))?.slice(4);
  // значения наборов (Record<unknown>) по ключу — строкой, как в Go
  setJsonFields([...new Set(Object.values<any>(ir.aggregates).flatMap(a => Object.entries<any>(a.fields).filter(([, f]) => f.type === 'json').map(([n]) => n)))]);

  const violated = (agg: Aggregate, state: Dict) =>
    agg.invariants.filter(inv => !cel(inv.expr, { self: withDerived(agg, state) }));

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
  // relations — имена связей, к которым выражения обращаются как к полю связанного агрегата
  // missing — команда (R10): связь по полю без записи — метка Missing (NotFound при обращении, как загрузчик в Go);
  // представления и уведомления — как раньше (связи нет — поля нет)
  function loader(world: World, fields: ReadonlySet<string>, missing = false) {
    return function full(type: string, state: Dict, depth = 2): Dict {
      const agg = ir.aggregates[type], out = withDerived(agg, state);
      if (depth <= 0) return out;
      for (const [rn, r] of Object.entries(agg.relations ?? {})) if (fields.has(rn)) {
        const ids = relIds(r, state, {});
        if (missing && !r.many && ids.length && !world[r.aggregate]?.[ids[0]]) { out[rn] = new Missing(rn, stubbed(r.aggregate, ids[0], rn)); continue; }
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
      if (!reachable(agg).has(status)) { problem(`given: ${type}.${status} недостижим`); ok = false; }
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
      if (!idLooksLike(KINDS[type], String(s.id))) { problem(`given: ${type}.id = «${s.id}» — ${KINDS[type] === 'number' ? 'id этого агрегата — число из базы (profile: storage.keys: bigint): в сценарии и образце — число' : 'id этого агрегата — UUID (@externalId): в сценарии и образце — UUID'}`); ok = false; }
      if (world[type]?.[s.id]) { problem(`given: два ${type} с id ${s.id} — укажите id`); ok = false; continue; }
      (world[type] ??= {})[s.id] = s;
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
  function eventData(event: string, about: string, cmd: Command, state: Dict, input: Dict, before?: Dict): Dict {
    const whole = withDerived(ir.aggregates[about], state);
    return Object.fromEntries(Object.keys((ir as any).events[event] ?? {}).map(f => {
      const src = eventSource(ir, about, cmd, f, before && { event });
      return [f, !src ? undefined : src.kind === 'expr' ? optionalValue(!!(ir as any).events[event][f]?.optional, src.expr, before!)
        : src.kind === 'id' ? state.id : src.kind === 'input' ? input[src.name] : whole[src.name]];
    }));
  }

  const ZERO: Record<string, unknown> = { int: 0, boolean: false, string: '', plainDate: '', utcDateTime: '', json: {} };
  // внешние правила (@externalRule) сценария: заглушка given.rules, по умолчанию выполнено
  let RULES: Record<string, boolean> = {};
  // проверки, до которых дошло выполнение (покрытие проверок): id места (как в expr-scope) и результат; забирает takeChecks
  let HITS: CheckHit[] = [];
  const hit = (id: string, ok: boolean) => { HITS.push({ id, ok }); return ok; };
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

  // @unique: значение поля не повторяется среди агрегатов вида (после команды, с созданными)
  function uniqueError(world: World, created: Created[]): string | undefined {
    for (const [t, a] of Object.entries(ir.aggregates)) for (const u of a.unique ?? []) {
      const all = [...Object.values(world[t] ?? {}), ...created.filter(c => c.type === t).map(c => c.state)];
      const vals = all.map(x => x[u.field]).filter(v => v !== undefined && v !== null);
      if (new Set(vals.map(v => JSON.stringify(v))).size !== vals.length) return u.error;
    }
    // @uniqueBy: набор полей не повторяется среди подходящих под условие (пустое значение ни с чем не совпадает)
    for (const [t, a] of Object.entries(ir.aggregates)) for (const u of (a as any).uniqueBy ?? []) {
      const all = [...Object.values(world[t] ?? {}), ...created.filter(c => c.type === t).map(c => c.state)]
        .filter(x => u.fields.every((f: string) => x[f] !== undefined && x[f] !== null) && (!u.when || cel(u.when, { self: withDerived(a, x) })));
      if (new Set(all.map(x => JSON.stringify(u.fields.map((f: string) => x[f])))).size !== all.length) return u.error;
    }
  }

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
  function run(world: World, type: string, id: string | undefined, cmdName: string, args: Dict, actor: Dict = { id: '', role: 'System' }): Outcome {
    calendarFrom(world);
    const mark = PENDING.length;
    try { return (OLD_EXEC ? run0 : runPlan)(world, type, id, cmdName, args, actor); }
    catch (e) {
      if (e instanceof NoWorkCalendarError) return { error: 'NoWorkCalendar' };
      if (e instanceof MissingRecord) return { error: e.given ?? 'NotFound' };   // выражение прочитало связь, записи которой нет (10)
      throw e;
    } finally { PENDING.length = mark; }
  }

  function run0(world: World, type: string, id: string | undefined, cmdName: string, args: Dict, actor: Dict): Outcome {
    const agg = ir.aggregates[type];
    const cmd = agg.commands[cmdName];
    const factory = !!cmd.factory;
    // как в Go: вызванная команда (invokes, invokesEach) выполняется от имени системы и проверяет свой @by
    if (!cmd.actors.includes(actor.role)) return { error: 'ActorNotAllowed' };
    // неуказанный параметр — нулевое значение по типу, как в Go (необязательный — отсутствует)
    args = normalized(cmd.params, args);
    // настраиваемые поля: ключ, занятый полем модели, — отказ (в базе значение пропало бы)
    for (const [p, pd] of Object.entries(cmd.params)) if (pd.type === 'json' && reservedIn(type, args[p]).length) return { error: 'InvalidInput' };
    // целые int32, int16 — в своём диапазоне (как в Go: InvalidInput)
    for (const [p, pd] of Object.entries(cmd.params)) {
      const r = pd.type === 'int' ? intRange(pd.bits) : undefined, v = args[p];
      if (r && v != null && (Number(v) < r[0] || Number(v) > r[1])) return { error: 'InvalidInput' };
    }
    const input = { ...zeroParams(cmd.params), ...args };
    const { loads, relations } = idx.command(type, cmdName);
    const full = loader(world, relations, true);
    let state: Dict, c: Dict;
    if (factory) {
      const base: Dict = { input, actor, now: NOW };
      for (const [name, r] of Object.entries<any>(cmd.relations ?? {})) {
        if (!loads.has(name)) continue;
        if (r.optional && input[r.param] == null) continue;   // необязательный @ref без параметра — связи нет
        const ids: string[] = r.many ? input[r.param] ?? [] : [input[r.param]];
        // нет агрегата по id из параметра — NotFound при первом обращении выражения (10)
        if (ids.some(x => !world[r.aggregate]?.[x])) { base[name] = new Missing(name); continue; }
        const got = ids.map(x => full(r.aggregate, world[r.aggregate][x]));
        base[name] = r.many ? got : got[0];
      }
      c = base;
      for (const [gi, g] of (cmd.guards ?? []).entries()) if (!hit(`${type}.${cmdName}.@guard#${gi}`, guardOk(g.expr, c))) return { error: g.error };
      id = cmd.factory!.id ? String(celValue(cmd.factory!.id, c)) : KINDS[type] === 'text' ? derivedId(type, '') : nextId(KINDS[type], Object.keys(world[type] ?? {}));
      // занятый id — при записи нового агрегата, как Create в Go (R18): ниже, после его проверок и постусловий
      state = numbered(type, { ...zeroState(agg), id });
    } else {
      state = world[type][id!];
      const d = decide(agg, state[agg.stateField], cmdName);
      if (d.kind === 'undecided') return { undecided: `${type}.${state[agg.stateField]} × ${cmdName}` };
      if (d.kind !== 'transition') return { error: d.error, refusedCell: `${type}|${state[agg.stateField]}×${cmdName}` };
      // связанный агрегат читается, только когда к нему обращается вычисление (как в Go): нет записи — метка Missing
      // в ctx, NotFound при первом обращении (10, R10) — и по параметру, и по полю
      c = { ...ctx(agg, state, world, loads, full, cmd, input), input, actor, now: NOW };
      for (const [gi, g] of (cmd.guards ?? []).entries()) if (!hit(`${type}.${cmdName}.@guard#${gi}`, guardOk(g.expr, c))) return { error: g.error };
    }

    const all = branchesOf(cmd);
    const i = all.findIndex(b => !b.when || cel(b.when, c));
    if (i < 0) return { error: `ни одна ветка ${cmdName} не подошла` };
    const branch = all[i];

    const next: World = structuredClone(world);
    const broken: string[] = [];
    (next[type] ??= {});
    const me = next[type][id!] = { ...state, [agg.stateField]: branch.to ?? state[agg.stateField] };
    // эффекты считаются по состоянию до команды
    // необязательное поле из необязательного значения (input.x, где x не передан) — поля нет, как nil в Go
    const effects = Object.fromEntries(Object.entries(branch.set ?? {}).map(([f, e]) => [f, optionalValue(!!agg.fields[f]?.optional, e, c)]));
    Object.assign(me, effects);
    // фабрика: creates видит self — новый агрегат после set
    const cc = factory ? { ...c, self: withDerived(agg, me) } : c;
    const events: Ev[] = [];
    const created: Created[] = [];
    const branches = [`${type}.${cmdName}#${i}`];
    const cells = [`${type}|${factory ? '*' : state[agg.stateField]}×${cmdName}`]; // в том числе ячейки вызванных команд

    // Порядок вычисления до первого вызова — как в Go (R03): значения set (выше), явные поля своих событий, условия
    // обычных вызовов, создаваемые (when, id, set). Запись, которой нет, — NotFound раньше отказа вызова. Публикация
    // событий и проверка «уже есть» у создаваемых — после вызовов.
    for (const e of new Set(branch.emits)) eventData(e, type, cmd, me, c.input, c);
    const callWhen = (branch.invokes ?? []).map(inv => factory || !inv.when || !!celValue(inv.when, cc));
    // упрощение: аргументы команды с именами полей записываются в состояние (настоящие эффекты — позже)
    // только параметры эффекта агента (модель их не читает): параметр, который читают выражения (input.wagons), — данные
    // команды, а не новое значение поля; Go его не копирует
    const agentArgs = new Set(agentParams(cmd));
    if (!createsOf(branch).length || factory) for (const [k, v] of Object.entries(args)) if (agg.fields[k] && !(k in effects) && agentArgs.has(k)) me[k] = v;
    const made: (Created & { emits: string[] })[] = [];
    // Остановка до вызовов (R16, как в Go): созданная запись нарушает инвариант (Check<Агрегат> при построении) или
    // фабрика — свой инвариант или формальное постусловие (до записи нового агрегата и отложенных вызовов). Итог — мир
    // с созданными: check сообщит о нарушении, а не об отказе вызова, который в Go до него не дошёл бы.
    const halt = (extra: Partial<{ broken: string[]; invalid: boolean }>): Outcome => {
      next[type][id!] = me;
      if (factory) { delete next[type][id!]; created.unshift({ type, state: me }); }
      created.push(...made.map(({ type: t, state: st }) => ({ type: t, state: st })));
      return { world: next, created, events, branches, cells, ...extra };
    };
    // создаваемые — по порядку записи; creates.when — по состоянию до команды, у фабрики — по новому агрегату после set (cc)
    const named: Dict = {}, cc0 = cc;   // созданные по имени (as): следующие creates читают их
    for (const cr of createsOf(branch)) {
      const cc = { ...cc0, ...named };
      if (cr.when && !celValue(cr.when, cc)) continue;
      const target = ir.aggregates[cr.aggregate];
      const copied = Object.fromEntries((cr.copy ?? []).map(k => [k, state[k]]));
      const nid = cr.id ? String(celValue(cr.id, cc)) : KINDS[cr.aggregate] === 'text' ? derivedId(cr.aggregate, state.id)
        : nextId(KINDS[cr.aggregate], [...Object.keys(next[cr.aggregate] ?? {}), ...made.filter(m => m.type === cr.aggregate).map(m => String(m.state.id)),
          ...PENDING.filter(p => p.type === cr.aggregate).map(p => p.id)]);
      // как в Go: нулевые значения, затем копия, ссылка, set (не образец)
      const s: Dict = { ...zeroState(target), ...structuredClone(copied), id: nid, [target.stateField]: cr.status, ...(cr.link ? { [cr.link]: state.id } : {}) };
      // необязательное поле из необязательного значения (self.executorId без значения) — поля нет, как nil в Go
      for (const [k, e] of Object.entries(cr.set ?? {})) {
        let v: unknown;
        try { v = celValue(e, cc); } catch (err: unknown) {
          if (target.fields[k]?.optional && /^[\w.]+$/.test(e) && /No such key/.test(String((err as Error)?.message))) v = undefined; else throw err;
        }
        if (v == null) delete s[k]; else s[k] = v;   // null — поля нет
      }
      // одноимённый параметр — в созданный, только параметр эффекта агента (его модель не читает; в Go поле пишет код
      // impl/) и если поле не задано в creates.set. Прочие параметры Go в созданный не пишет: copy или нуль (R17)
      if (!factory) for (const [k, v] of Object.entries(args)) if (target.fields[k] && !(k in (cr.set ?? {})) && agentArgs.has(k)) s[k] = v;
      if (cr.backlink) me[cr.backlink] = agg.fields[cr.backlink].type === 'list' ? [...(me[cr.backlink] as any[] ?? []), s.id] : s.id;
      made.push({ type: cr.aggregate, state: numbered(cr.aggregate, s), emits: cr.emits ?? [] });
      PENDING.push({ type: cr.aggregate, id: nid });
      if (cr.as) named[cr.as] = made[made.length - 1].state;
      if (violated(target, s).length) return halt({ invalid: true });
    }

    // связь, которая может указывать на запись, меняемую вызовом, читается до первого вызова (21) — как в Go
    for (const rn of readBeforeCalls(agg, cmd, branch, factory)) if (cc[rn] instanceof Missing) return { error: 'NotFound' };
    // фабрика: инвариант нового агрегата и постусловия — до вызовов (в Go они после Create). Эффекты кода агента (impl/)
    // симулятор не знает: инвариант такой фабрики — по-прежнему после команды, постусловие — пропуск (settle)
    const ensuresAt = (res: Dict): string[] => (cmd.ensures ?? []).filter(e => !cel(e.expr, {
      ...(factory ? {} : { self: withDerived(agg, state) }), result: withDerived(agg, res), input: c.input, actor, now: NOW })).map(e => `${type}.${cmdName}:${e.id}`);
    if (factory) {
      if (!agentArgs.size && violated(agg, me).length) return halt({ invalid: true });
      const own = ensuresAt(me);
      if (own.some(b => !opaqueBroken(b))) return halt({ broken: own });
      broken.push(...own);
      // запись нового агрегата (Create в Go): занятый id — после построения, инварианта и постусловий, до вызовов (R18)
      if (world[type]?.[id!]) return { error: 'AlreadyExists' };
    }
    for (const [ii, inv] of (branch.invokes ?? []).entries()) {
      // вызовы команд связанных агрегатов — по порядку, та же транзакция: ошибка любого откатывает всё.
      // У фабрики — по связи параметра; when и args видят новый агрегат после set (cc), он уже в мире (вызванная может сослаться на него)
      if (!callWhen[ii] || (factory && inv.when && !celValue(inv.when, cc))) continue;
      const r = relsOf(agg, cmd)[inv.relation];
      const subArgs = Object.fromEntries(Object.entries(inv.args ?? {}).map(([p, e]) => [p, celValue(e, cc)]));
      const subId = relIds(r, state, input)[0];
      if (!next[r.aggregate]?.[subId]) return { error: 'NotFound' };   // вызов по связи — чтение записи (10)
      const sub = run(next, r.aggregate, subId, inv.command, subArgs);
      if (!('world' in sub)) return sub;
      Object.assign(next, sub.world);
      events.push(...sub.events);
      created.push(...sub.created);
      branches.push(...sub.branches);
      cells.push(...sub.cells);
      broken.push(...(sub.broken ?? []));
      if (stopped(sub)) return { world: next, created, events, branches, cells, broken };
    }
    for (const ie of eachesOf(branch)) {
      // каждый из @refs или @hasMany — его собственной командой, по очереди, в той же транзакции; eachWhen — каким из них
      const r = relOrMany(agg, cmd, ie.relation)!;
      const ids = r.hasMany ? backRefs(world, { aggregate: r.aggregate, ...r.hasMany }, state.id).map(x => x.id as string) : relIds(r, state, input);
      for (const rid of ids) {
        if (!next[r.aggregate]?.[rid]) return { error: 'NotFound' };
        const item = full(r.aggregate, next[r.aggregate][rid]);
        if (ie.when && !cel(ie.when, { ...c, item })) continue;
        const subArgs = Object.fromEntries(Object.entries(ie.args ?? {}).map(([p, e]) => [p, celValue(e, { ...c, item })]));
        const sub = run(next, r.aggregate, rid, ie.command, subArgs);
        if (!('world' in sub)) return sub;
        Object.assign(next, sub.world);
        events.push(...sub.events);
        created.push(...sub.created);
        branches.push(...sub.branches);
        cells.push(...sub.cells);
        broken.push(...(sub.broken ?? []));
        if (stopped(sub)) return { world: next, created, events, branches, cells, broken };
      }
    }

    // создаваемые записываются после вызовов (в Go — Create в конце): запись с тем же id — AlreadyExists после их отказов
    for (const m of made) if (next[m.type]?.[String(m.state.id)] || (m.type === type && m.state.id === id)) return { error: 'AlreadyExists' };
    for (const e of branch.emits) events.push({ name: e, data: eventData(e, type, cmd, me, c.input, c) });
    // события о созданных — после событий самого агрегата, по порядку создания
    for (const m of made) for (const e of m.emits) events.push({ name: e, data: eventData(e, m.type, cmd, m.state, c.input) });
    // вызовы подменили next[type] копией из своего мира: свой агрегат — с изменениями после них (backlink и т. п.), как в Go
    next[type][id!] = me;
    // фабрика: новый агрегат — первый из созданных, а не изменённый
    if (factory) { delete next[type][id!]; created.unshift({ type, state: me }); }
    created.push(...made.map(({ type: t, state: st }) => ({ type: t, state: st })));
    const ue = uniqueError(next, created);
    if (ue) return { error: ue };
    // постусловия: self — до команды (в фабрике нет), result — после всей команды (с изменениями после вызовов)
    if (!factory) broken.push(...ensuresAt(me));
    return { world: next, created, events, branches, cells, ...(broken.length ? { broken } : {}) };
  }

  // ---------- исполнение по плану (1.7.5, A03) ----------
  // Команда исполняется операциями плана (exec-plan.ts) — тем же порядком, по которому генерируется Go. Вычисления —
  // прежние: CEL симулятора, ленивые связи (Missing), отметки проверок, пропуски для кода агента (impl/).
  // Как в Go (R19, R20): своя запись получает значения set и статус после вызовов — вложенная команда, вернувшаяся к
  // ней по цепочке вызовов, видит её до команды, а её изменения остаются (одна запись — один объект в транзакции);
  // завершение — инвариант своей записи, постусловия, затем запись (занятый id, уникальность).
  const PLANS = new Map<string, CommandPlan>();
  const planOf = (type: string, cmd: string) => {
    const k = `${type}.${cmd}`;
    if (!PLANS.has(k)) PLANS.set(k, commandPlan(ir, type, cmd, idx));
    return PLANS.get(k)!;
  };
  function runPlan(world: World, type: string, id: string | undefined, cmdName: string, args0: Dict, actor: Dict): Outcome {
    const agg = ir.aggregates[type], cmd = agg.commands[cmdName], factory = !!cmd.factory, plan = planOf(type, cmdName);
    const op = `${type}.${cmdName}`;
    let args = args0, input: Dict = {}, state: Dict = {}, c: Dict | undefined;
    const { loads, relations } = idx.command(type, cmdName);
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
      case 'load': state = world[type][id!]; break;
      case 'actor':
        // вызванная команда (invokes, invokesEach) выполняется от имени системы и проверяет свой @by
        if (!cmd.actors.includes(actor.role)) return { error: 'ActorNotAllowed' };
        // неуказанный параметр — нулевое значение по типу, как в Go (необязательный — отсутствует)
        args = normalized(cmd.params, args);
        input = { ...zeroParams(cmd.params), ...args };
        break;
      case 'input':
        for (const [p, pd] of Object.entries(cmd.params)) if (pd.type === 'json' && reservedIn(type, args[p]).length) return { error: 'InvalidInput' };
        for (const [p, pd] of Object.entries(cmd.params)) {
          const r = pd.type === 'int' ? intRange(pd.bits) : undefined, v = args[p];
          if (r && v != null && (Number(v) < r[0] || Number(v) > r[1])) return { error: 'InvalidInput' };
        }
        break;
      case 'status': {
        const d = decide(agg, state[agg.stateField], cmdName);
        if (d.kind === 'undecided') return { undecided: `${type}.${state[agg.stateField]} × ${cmdName}` };
        if (d.kind !== 'transition') return { error: d.error, refusedCell: `${type}|${state[agg.stateField]}×${cmdName}` };
        break;
      }
      case 'guard': {
        const g = cmd.guards![o.index!];
        if (!hit(`${op}.@guard#${o.index}`, guardOk(g.expr, context()))) return { error: g.error };
        break;
      }
      case 'factory-id': {
        const cx = context();
        id = cmd.factory!.id ? String(celValue(cmd.factory!.id, cx)) : KINDS[type] === 'text' ? derivedId(type, '') : nextId(KINDS[type], Object.keys(world[type] ?? {}));
        state = numbered(type, { ...zeroState(agg), id });
        break;
      }
      case 'branch': {
        const cx = context();
        bi = branchesOf(cmd).findIndex(b => !b.when || cel(b.when, cx));
        if (bi < 0) return { error: `ни одна ветка ${cmdName} не подошла` };
        break;
      }
      default: throw new Error(`план ${op}: ${o.kind} в прологе`);
    }
    const cx = context(), branch = branchesOf(cmd)[bi];

    const next: World = structuredClone(world);
    const broken: string[] = [];
    (next[type] ??= {});
    // фабрика: новый агрегат — со статусом ветки сразу; обычная команда: запись до команды, set и статус — в assign
    let me = next[type][id!] = factory ? { ...state, [agg.stateField]: branch.to ?? state[agg.stateField] } : { ...state };
    const effects: Dict = {};
    let cc: Dict = cx;   // фабрика: после assign — с новым агрегатом (self)
    const events: Ev[] = [], callEvents: Ev[] = [];
    const created: Created[] = [];
    const branches = [`${op}#${bi}`];
    const cells = [`${type}|${factory ? '*' : state[agg.stateField]}×${cmdName}`]; // в том числе ячейки вызванных команд
    const agentArgs = new Set(agentParams(cmd));
    const made: (Created & { emits: string[] } | undefined)[] = [];
    const named: Dict = {};
    const callWhen: boolean[] = [], doCreate: boolean[] = [], evaluated = new Set<string>();
    let selfHook = false;
    const halt = (extra: Partial<{ broken: string[]; invalid: boolean }>): Outcome => {
      next[type][id!] = me;
      if (factory) { delete next[type][id!]; created.unshift({ type, state: me }); }
      created.push(...made.filter(m => m).map(m => ({ type: m!.type, state: m!.state })));
      return { world: next, created, events, branches, cells, ...extra };
    };
    const call = (sub: Outcome, into: Ev[]): Outcome | undefined => {
      if (!('world' in sub)) return sub;
      Object.assign(next, sub.world);
      into.push(...sub.events);
      created.push(...sub.created);
      branches.push(...sub.branches);
      cells.push(...sub.cells);
      broken.push(...(sub.broken ?? []));
      if (stopped(sub)) return { world: next, created, events: [...callEvents, ...events], branches, cells, broken };
    };
    const invoke = (o: Op): Outcome | undefined => {
      const inv = branch.invokes[o.index!];
      if (inv.when && !(factory ? celValue(inv.when, cc) : callWhen[o.index!])) return;
      const r = relsOf(agg, cmd)[inv.relation];
      const subArgs = Object.fromEntries(Object.entries(inv.args ?? {}).map(([p, e]) => [p, celValue(e, cc)]));
      const subId = relIds(r, state, input)[0];
      if (!next[r.aggregate]?.[subId]) return { error: 'NotFound' };   // вызов по связи — чтение записи (10)
      return call(run(next, r.aggregate, subId, inv.command, subArgs), factory ? callEvents : events);
    };

    // ---------- ветка ----------
    for (const o of plan.branches[bi].ops) {
      switch (o.kind) {
        case 'each-ids': break;   // список — по состоянию до команды (world, state): берётся при вызове
        case 'set': {
          // значение — по состоянию до команды; нет значения — undefined (поля нет, как nil в Go)
          const v = optionalValue(!!agg.fields[o.name!]?.optional, branch.set![o.name!], cx);
          if (factory) me[o.name!] = v; else effects[o.name!] = v;
          break;
        }
        case 'event-field': {
          const e = o.name!.split('.')[0];
          if (!evaluated.has(e)) { evaluated.add(e); eventData(e, type, cmd, me, cx.input, cx); }
          break;
        }
        case 'assign':
          if (factory) { cc = { ...cx, self: withDerived(agg, me) }; break; }
          // после вызовов: запись — какой её оставили вложенные команды (вызов подменяет мир копией), поверх — set и статус
          me = next[type][id!] ?? me;
          Object.assign(me, effects, { [agg.stateField]: branch.to ?? state[agg.stateField] });
          next[type][id!] = me;
          break;
        case 'invoke-when': callWhen[o.index!] = !!celValue(branch.invokes[o.index!].when!, cc); break;
        case 'create-when': doCreate[o.index!] = !!celValue(createsOf(branch)[o.index!].when!, { ...cc, ...named }); break;
        case 'create': {
          const k = o.index!, cr = createsOf(branch)[k];
          if (cr.when && !doCreate[k]) break;
          const ccr = { ...cc, ...named };
          const target = ir.aggregates[cr.aggregate];
          const copied = Object.fromEntries((cr.copy ?? []).map(f => [f, state[f]]));
          const nid = cr.id ? String(celValue(cr.id, ccr)) : KINDS[cr.aggregate] === 'text' ? derivedId(cr.aggregate, state.id)
            : nextId(KINDS[cr.aggregate], [...Object.keys(next[cr.aggregate] ?? {}), ...made.filter(m => m?.type === cr.aggregate).map(m => String(m!.state.id)),
              ...PENDING.filter(p => p.type === cr.aggregate).map(p => p.id)]);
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
          made[k] = { type: cr.aggregate, state: numbered(cr.aggregate, s), emits: cr.emits ?? [] };
          PENDING.push({ type: cr.aggregate, id: nid });
          if (cr.as) named[cr.as] = s;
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
          const m = made[o.index!];
          if (m) me[o.name!] = agg.fields[o.name!].type === 'list' ? [...(me[o.name!] as any[] ?? []), m.state.id] : m.state.id;
          break;
        }
        case 'check-created': { const m = made[o.index!]; if (m && violated(ir.aggregates[m.type], m.state).length) return halt({ invalid: true }); break; }
        case 'snapshot':
          // связь, которая может указывать на запись, меняемую вызовом, читается до первого вызова (21, R01)
          for (const rn of readBeforeCalls(agg, cmd, branch, factory)) if (cc[rn] instanceof Missing) return { error: 'NotFound' };
          break;
        case 'invoke': { const r = invoke(o); if (r) return r; break; }
        case 'invoke-each': {
          const ie = eachesOf(branch)[o.index!];
          const r = relOrMany(agg, cmd, ie.relation)!;
          const ids = r.hasMany ? backRefs(world, { aggregate: r.aggregate, ...r.hasMany }, state.id).map(x => x.id as string) : relIds(r, state, input);
          for (const rid of ids) {
            if (!next[r.aggregate]?.[rid]) return { error: 'NotFound' };
            const item = full(r.aggregate, next[r.aggregate][rid]);
            if (ie.when && !cel(ie.when, { ...cx, item })) continue;
            const subArgs = Object.fromEntries(Object.entries(ie.args ?? {}).map(([p, e]) => [p, celValue(e, { ...cx, item })]));
            const res = call(run(next, r.aggregate, rid, ie.command, subArgs), events);
            if (res) return res;
          }
          break;
        }
        case 'publish': break;   // события — при завершении: их данные — по записи после команды
        default: throw new Error(`план ${op}: ${o.kind} в ветке`);
      }
    }

    // ---------- завершение ----------
    const ensuresAt = (res: Dict, ids: string[]): string[] => (cmd.ensures ?? []).filter(e => ids.includes(e.id) && !cel(e.expr, {
      ...(factory ? {} : { self: withDerived(agg, state) }), result: withDerived(agg, res), input: cx.input, actor, now: NOW })).map(e => `${op}:${e.id}`);
    const madeList = () => made.filter(m => m) as (Created & { emits: string[] })[];
    const publish = () => {
      for (const e of branch.emits) events.push({ name: e, data: eventData(e, type, cmd, me, cx.input, cx) });
      for (const m of madeList()) for (const e of m.emits) events.push({ name: e, data: eventData(e, m.type, cmd, m.state, cx.input) });
    };
    // запись созданных и своей: занятый id созданного, уникальность (R19: у обычной команды — до постусловий, как раньше)
    const save = (): Outcome | undefined => {
      for (const m of madeList()) if (next[m.type]?.[String(m.state.id)] || (m.type === type && m.state.id === id)) return { error: 'AlreadyExists' };
      publish();
      next[type][id!] = me;
      if (factory) { delete next[type][id!]; created.unshift({ type, state: me }); }
      created.push(...madeList().map(({ type: t, state: st }) => ({ type: t, state: st })));
      const ue = uniqueError(next, created);
      if (ue) return { error: ue };
    };
    const own: string[] = [];
    for (const o of plan.finish) {
      switch (o.kind) {
        case 'check-self':
          // инвариант своей записи — до постусловий и записи (Check<Агрегат> в Go); с кодом агента (impl/) — после команды:
          // его эффектов симулятор не знает
          if (!agentArgs.size && violated(agg, me).length) return halt({ invalid: true });
          break;
        case 'ensures': own.push(...ensuresAt(me, [o.name!])); break;
        case 'save-self':
          if (own.some(b => !opaqueBroken(b))) return halt({ broken: own });
          broken.push(...own);
          // запись нового агрегата (Create в Go): занятый id — после проверок и постусловий, до вызовов (R18)
          if (factory && world[type]?.[id!]) return { error: 'AlreadyExists' };
          break;
        case 'invoke': { if (o.branch !== bi) break; const r = invoke(o); if (r) return r; break; }
        case 'save-created': break;
        default: throw new Error(`план ${op}: ${o.kind} в завершении`);
      }
    }
    // запись созданных: занятый id, уникальность — после постусловий (R19), у фабрики — после её вызовов
    { const r = save(); if (r) return r; }
    // фабрика: события вызванных — перед своими
    return { world: next, created, events: [...callEvents, ...events], branches, cells, ...(broken.length ? { broken } : {}) };
  }

  // ---------- уведомления (@notify, @unnotify) ----------
  // По событиям команды, по состоянию после неё (созданные агрегаты — тоже). Порядок: события, правила, получатели.
  function notesOf(events: Ev[], world: World, created: Created[]): { error: string } | { notes: Note[]; withdrawn: string[]; fired: string[] } {
    const notes: Note[] = [], withdrawn: string[] = [], fired: string[] = [];
    const find = (agg: string, id: string) => created.find(c => c.type === agg && c.state.id === id)?.state ?? world[agg]?.[id];
    for (const e of events) {
      const R = notifyRules(ir, e.name);
      if (!R.notes.length && !R.withdraws.length) continue;
      const full = loader(world, R.fields);
      const c: Dict = { event: e.data, now: NOW };   // now — время команды (at сценария)
      for (const rn of R.rels) {
        const r = ir.eventRelations![e.name][rn], rid = e.data[r.field];
        if (rid == null) continue;   // необязательное поле без значения — связи нет (в CEL — под has)
        const s = find(r.aggregate, rid);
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
    catch (e) { if (e instanceof NoWorkCalendarError) return { error: 'NoWorkCalendar' }; throw e; }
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
      const c = { ...rc.ctx, ...base };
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
        else if (row[t.name] == null || (t.fn === 'min' ? x < row[t.name] : x > row[t.name])) row[t.name] = scenarioInteger(x as number);
      }
    }
    // Промежуточная сумма может выйти за диапазон number и вернуться в него.
    for (const t of S.totals) if (t.fn === 'sum')
      for (const row of groups.values()) row[t.name] = scenarioInteger(row[t.name]);
    // среднее: сумма × 10^shift / количество (вес), половина — от нуля (как round() в Postgres и specrt)
    for (const [row, a] of acc) for (const [n, { sum, n: cnt }] of Object.entries(a)) {
      const t = S.totals.find(x => x.name === n)!;
      row[n] = cnt ? weightedRound(sum, cnt, t.shift ?? 0) : null;
    }
    // медиана: чётное число значений — среднее двух средних; точность поля строки, половина — от нуля (как specrt.Median)
    for (const [row, m] of med) for (const [n, vs] of Object.entries(m)) {
      if (!vs.length) continue;
      vs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const mid = vs.length % 2 ? [vs[(vs.length - 1) / 2]] : [vs[vs.length / 2 - 1], vs[vs.length / 2]];
      const t = S.totals.find(x => x.name === n)!;
      row[n] = weightedRound(mid.reduce((s, v) => s + v, 0n), BigInt(mid.length), t.shift ?? 0);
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

  function runQuery0(world: World, type: string, view: string, args: Dict, actor: Dict, page: Page): { error: string } | { ids: string[]; items?: Dict[]; more?: boolean; rows?: Dict[] } {
    const agg = ir.aggregates[type], v = agg.views![view];
    const input = { ...zeroParams(v.params), ...normalized(v.params, args) };
    const base: Dict = { input, actor, now: NOW };
    // связи параметров — только те, на которые ссылаются проверки (как в Go: загружаются только тогда)
    const { roots, relations: fields } = idx.where(x => x.owner.kind === 'view' && x.owner.aggregate === type && x.owner.name === view && x.owner.part === 'guard');
    const full = loader(world, fields);
    for (const [name, r] of Object.entries(v.relations ?? {})) {
      if (!roots.has(name)) continue;
      const ids: string[] = r.many ? input[r.param] ?? [] : [input[r.param]];
      const found = ids.map(id => world[r.aggregate]?.[id]);
      if (found.some(x => !x)) return { error: 'NotFound' };   // нет агрегата по id из параметра
      const got = found.map(x => full(r.aggregate, x!));
      base[name] = r.many ? got : got[0];
    }
    for (const [gi, g] of (v.guards ?? []).entries()) if (!hit(`${type}.${view}.@guard#${gi}`, cel(g.expr, base))) return { error: g.error };
    const picked: Dict[] = [];
    for (const self of Object.values(world[type] ?? {})) {
      if (v.filter) {
        const rc = readCtx(type, self, world, idx.site(`${type}.${view}.@filter`));
        if ('error' in rc) return rc;
        if (!cel(v.filter, { ...rc.ctx, ...base })) continue;
      }
      picked.push(self);
    }
    // порядок: sort из запроса (@sortable) или @orderBy
    let keys = v.order;
    if (page.sort !== undefined && page.sort.trim()) {
      keys = page.sort.split(',').map(p => p.trim()).map(p => (p.startsWith('-') ? { field: p.slice(1), desc: true } : { field: p }));
      if (!v.sortable || keys.some(k => !v.sortable!.includes(k.field)) || new Set(keys.map(k => k.field)).size !== keys.length) return { error: 'InvalidInput' };
    }
    // сводка (@groupBy, @totals): группы по ключам, итоги; строки — по ключам (пустые — в конце)
    if (v.summary) {
      const rows = summarize(type, view, v.summary, picked, base, world);
      return 'error' in rows ? rows : { ids: [], rows };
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
    const pexprs = idx.site(`${type}.${view}.@project`);
    const items: Dict[] = [];
    for (const self of sorted) {
      const rc = readCtx(type, self, world, pexprs);
      if ('error' in rc) return rc;
      items.push(Object.fromEntries(Object.entries(v.projection.fields).map(([f, e]) => [f, celValue(e, { ...rc.ctx, ...base })])));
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
      if (!hit(`${type}.@readGuard#${gi}`, cel(g, { ...rc.ctx, actor: { id: as ?? '', role: actor } }))) return { error: 'NotFound', denied: true };   // снаружи чужое неотличимо от несуществующего
    }
    return { state: withDerived(agg, self) };
  }

  function begin(sc: Scenario) {
    NUMSEQ = new Map();
    RULES = (sc as { rules?: Record<string, boolean> }).rules ?? {};   // внешние правила задаёт и сценарий запроса
    NOW = (sc.when ?? sc.query)?.at ?? DEFAULT_AT;
  }

  return {
    kinds: KINDS, prefix: PREFIX, asWritten, refType, reservedIn, reservedText, violated, reachable, zeroState,
    buildWorld, run, notesOf, runQuery, read, begin, rules: () => RULES, takeChecks,
  };
}

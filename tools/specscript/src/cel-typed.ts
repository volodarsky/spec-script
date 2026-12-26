// Типизированный разбор CEL: имена, типы, необязательность, сужение has(), прочитанные пути и происхождение
// результата — без кода Go. Этап 3 плана (D2): единственное место правил типов и текстов ошибок выражений;
// из его дерева работают проверка модели, contexts, impact, analyze, симулятор, а cel-go.ts печатает Go.
//
// Области имён — Scope из expr-scope.ts. Ключ сужения has() — тот же вид, что Scope.when
// («in.Note», «x.Name»): ключ значения, а не текст Go; наружу идут только пути модели («input.note»).
import { parse } from '@marcbachmann/cel-js';
import { type T, type Scope, type SymbolKind, WCAL, STRING_METHODS, pascal as defaultPascal, loaderName, re2Problem } from './cel-go.ts';

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;   // время в atTime

export type { SymbolKind };
export type TNode = {
  op: string;
  type: T;
  children: TNode[];
  name?: string;            // переменная, поле, функция или метод
  symbol?: SymbolKind;      // для переменной: что это за имя
  value?: unknown;          // литерал
  sources: string[];        // откуда значение результата (пути модели): «watchers», «self.payments»
  span?: [number, number];  // место в тексте выражения
  // для печати (cel-go.ts): чем является член «.», снято ли необязательное значение после has(), загрузчик связи
  member?: 'field' | 'derived' | 'json' | 'hasMany' | 'many' | 'one';
  deref?: boolean;
  loader?: { fn: string; via: string; optional?: boolean; enumKey?: boolean };   // via — поле-ссылка (для @hasMany — ID)
  local?: { name: string; elem: T };   // переменная макроса (map, filter, all, exists)
  alts?: boolean;                      // x in [a, b]: перечисление литералов
  part?: string;                       // литерал структуры: поле, которому значение
};
export type Resolved = {
  node: TNode;
  type: T;
  reads: Set<string>;       // прочитанные пути, как fieldPaths: корни и все префиксы
  loaders: string[];        // связи, прочитанные как поле значения («Агрегат.связь»): им нужен загрузчик
  roots: Map<string, { symbol: SymbolKind; type: T }>;   // прочитанные имена области (без локальных макросов)
  steps: Step[];            // обращения к членам агрегатов — по каждому пути-источнику, в порядке разбора
  calls: Set<string>;       // вызванные функции: date, addWorkDays…
};
// Обращение к члену агрегата: path — путь модели до него («watchers.team»), owner — агрегат, у которого член.
export type Step = { path: string; owner: string; member: string; kind: 'field' | 'derived' | 'relation'; target?: string };

// Запись значения не того вида в назначение: ссылка на другой агрегат или величина другой единицы.
// Место назначения (поле, поле события, параметр вызова) знает вызывающий: он и пишет сообщение целиком —
// «<value>, а <место> <wants>»: «input.userId — ссылка на User, а поле teamId ссылается на Team».
// path — место внутри значения назначения: «[].amount» для поля amount элемента списка (пусто — само назначение).
// место ошибки разбора в тексте выражения (свойство at у Error)
export type ErrorPlace = { expr: string; start: number; end: number };
export class KindMismatch extends Error {
  readonly value: string; readonly wants: string; readonly path: string;
  constructor(message: string, value: string, wants: string, path = '') { super(message); this.value = value; this.wants = wants; this.path = path; }
}
const strip = (t: T): T => (t.k === 'ptr' ? t.of : t);
export const refOf = (t: T | undefined): string | undefined => { const x = t && strip(t); return x?.k === 'string' ? x.ref : x?.k === 'list' && x.of.k === 'string' ? x.of.ref : undefined; };
// Вид значения двух ветвей (?:, элементы списка, сложение списков): объединение известных видов, «A|B»;
// open — у части значения вид неизвестен. Запись ошибочна, если хоть один известный вид не тот (эта ветвь пишет
// чужую ссылку); сравнение — только если виды не пересекаются и неизвестной части нет.
export const kindsOf = (t: T | undefined): string[] => (refOf(t) ?? '').split('|').filter(Boolean);
const scalarOf = (t: T): T | undefined => { const x = strip(t); return x.k === 'string' ? x : x.k === 'list' && x.of.k === 'string' ? x.of : undefined; };
const unitOfT = (t: T): string | undefined => { const x = strip(t); return x.k === 'int' ? x.unit : x.k === 'list' && x.of.k === 'int' ? x.of.unit : undefined; };
// Запись значения типа src в назначение want (поле, параметр, поле события) — одна проверка для явной записи (CEL) и
// автоматической (поле события по имени, R04): известный вид ссылки значения, не совпадающий с видом назначения, —
// ошибка, даже если у части значения вид неизвестен (open: ветвь с нетипизированной строкой не делает чужую ссылку
// допустимой); единицы целых — известны обе и разные. Неизвестные вид и единица — не ошибка.
export function writeConflict(src: T, want: T): { kind?: string; actor?: boolean; unit?: [string, string] } | undefined {
  const gv = scalarOf(src), wr = refOf(want);
  const kind = gv?.k === 'string' && wr ? kindsOf(gv).find(k => k !== wr) : undefined;
  const gu = unitOfT(src), wu = unitOfT(want);
  const unit: [string, string] | undefined = gu && wu && gu !== wu ? [gu, wu] : undefined;
  return kind || unit ? { ...(kind ? { kind, actor: !!(gv as any).actor } : {}), ...(unit ? { unit } : {}) } : undefined;
}
// Единицы целых: одна известная — она, обе известны и разные — clash (ошибка у вызывающего).
function joinRef(a: T, b: T, clash: (ua: string, ub: string) => never): T {
  if (a.k === 'ptr' && b.k === 'ptr') return { k: 'ptr', of: joinRef(a.of, b.of, clash) };
  if (a.k === 'list' && b.k === 'list') return { k: 'list', of: joinRef(a.of, b.of, clash) };
  if (a.k === 'int' && b.k === 'int') {
    if (a.unit && b.unit && a.unit !== b.unit) clash(a.unit, b.unit);
    const unit = a.unit ?? b.unit;
    return { k: 'int', ...(unit ? { unit } : {}), ...(a.big || b.big ? { big: true } : {}) };
  }
  if (a.k !== 'string' || b.k !== 'string') return a;
  const { ref, actor, open, ...rest } = a;
  const ks = [...new Set([...kindsOf(a), ...kindsOf(b)])].sort();
  const anyOpen = !!open || !!b.open || !a.ref !== !b.ref;
  return { ...rest, ...(ks.length ? { ref: ks.join('|') } : {}), ...(actor || b.actor ? { actor: true } : {}), ...(ks.length && anyOpen ? { open: true } : {}) } as T;
}

const INT: T = { k: 'int' }, STR: T = { k: 'string' }, BOOL: T = { k: 'bool' };
// Вид имени: локальная переменная макроса, известные корни, иначе — как отмечено в области (связь, созданный).
const symbolOf = (name: string, sc: Scope, locals: Set<string>): SymbolKind =>
  locals.has(name) ? 'local' : (['self', 'input', 'actor', 'item', 'now', 'event'] as const).find(k => k === name) ?? sc[name]?.kind ?? 'name';

export function createCelTyped(ir: any, pascal: (s: string) => string = defaultPascal) {
  const show = (t: T): string =>
    t.k === 'enum' || t.k === 'model' ? t.name : t.k === 'list' ? `list<${show(t.of)}>` : t.k === 'ptr' ? `optional<${show(t.of)}>` : t.k;
  const same = (a: T, b: T) => show(a) === show(b);

  function fromField(f: any): T {
    let t: T;
    switch (f.type) {
      case 'string': t = STR; break;
      case 'plainDate': t = { k: 'string', date: true }; break;
      case 'json': t = { k: 'json' }; break;
      case 'utcDateTime': t = { k: 'string', ts: true }; break;
      case 'int':
        t = { k: 'int', ...(f.unit ? { unit: f.unit } : {}), ...(f.big ? { big: true } : {}) };
        break;
      case 'boolean': t = BOOL; break;
      case 'enum': t = { k: 'enum', name: f.enum }; break;
      case 'list': return { k: 'list', of: fromField(f.of) };
      case 'model': t = { k: 'model', name: f.model }; break;
      default:
        if (String(f.type).startsWith('ref:')) { t = { k: 'string', ref: String(f.type).slice(4) }; break; }
        throw new Error(`тип поля ${JSON.stringify(f)} не поддержан в CEL`);
    }
    return f.optional ? { k: 'ptr', of: t } : t;
  }

  const derivedTypes = new Map<string, T>();
  function derivedType(agg: string, name: string): T {
    const key = `${agg}.${name}`;
    if (!derivedTypes.has(key))
      derivedTypes.set(key, resolveAs('derived', ir.aggregates[agg].derived[name], { self: { go: 'x', type: { k: 'model', name: agg } } }).type);
    return derivedTypes.get(key)!;
  }

  // Узел с ключом сужения (key) и признаком литерала строки рядом с enum.
  type R = TNode & { key?: string; jsonKey?: [string, string] };

  function resolve(expr: string, scope: Scope, want?: T, assume?: string): Resolved {
    return resolveAs('expression', expr, scope, want, assume);
  }

  function resolveAs(mode: 'expression' | 'derived', expr: string, scope: Scope, want?: T, assume?: string): Resolved {
    const pure = Object.keys(scope).every(k => k === 'self');
    // Постусловие (@ensures): в его области есть result — запись после команды. Связанные записи не загружаются:
    // переход по связи запрещён на любом шаге пути (self, result, переменная макроса, раскрытые @let и @rule),
    // чтение поля-ссылки (result.teamId) — разрешено.
    const sealed = Object.values(scope).some(v => v.kind === 'result');
    const fail = (msg: string): never => { throw new Error(`CEL «${expr}»: ${msg}`); };
    const reads = new Set<string>(), loaders = new Set<string>(), calls = new Set<string>();
    const roots = new Map<string, { symbol: SymbolKind; type: T }>(), steps: Step[] = [];
    const step = (obj: R, owner: string, member: string, kind: Step['kind'], target?: string) => {
      if (!quiet) for (const src of obj.sources) steps.push({ path: `${src}.${member}`, owner, member, kind, ...(target ? { target } : {}) });
    };
    const locals = new Set<string>();
    const node = (op: string, type: T, children: TNode[] = [], extra: Partial<R> = {}): R =>
      ({ op, type, children, sources: [], ...extra });

    let narrowed = new Set<string>();
    const narrow = <X>(keys: string[], fn: () => X): X => {
      const saved = narrowed; narrowed = new Set([...saved, ...keys]);
      try { return fn(); } finally { narrowed = saved; }
    };
    function present(n: any, negated = false): string[] {
      if (n.op === '!_') return present(n.args, !negated);
      if (n.op === (negated ? '||' : '&&')) { const l = present(n.args[0], negated); return [...l, ...narrow(l, () => present(n.args[1], negated))]; }
      if (!negated && n.op === 'call' && n.args[0] === 'has' && n.args[1][0]?.op === '.') {
        const x = withQuiet(() => field(go(n.args[1][0].args[0]), n.args[1][0].args[1], true));
        if (x.type.k === 'ptr' && x.key) return [x.key];
      }
      return [];
    }
    // present() разбирает условие повторно: его чтения уже учтены при разборе самого условия
    let quiet = 0;
    const withQuiet = <X>(fn: () => X): X => { quiet++; try { return fn(); } finally { quiet--; } };
    const readPath = (p: string) => { if (!quiet) reads.add(p); };

    function field(obj: R, f: string, raw = false): R {
      const out = field0(obj, f);
      return !raw && out.type.k === 'ptr' && out.key && narrowed.has(out.key) ? { ...out, type: out.type.of, deref: true } : out;
    }
    function field0(obj: R, f: string): R {
      const sources = obj.sources.map(s => `${s}.${f}`);
      sources.forEach(readPath);
      const key = obj.key ? `${obj.key}.${pascal(f)}` : undefined;
      if (obj.type.k === 'json') return node('.', STR, [obj], { name: f, sources, member: 'json', jsonKey: obj.key ? [obj.key, f] : undefined });
      if (obj.type.k === 'ptr') fail(`поле «${f}» у необязательного значения: сначала has()`);
      if (obj.type.k !== 'model') fail(`у ${show(obj.type)} нет полей`);
      const name = (obj.type as any).name;
      const agg = ir.aggregates[name];
      const fields = agg ? agg.fields : ir.types[name];
      if (fields?.[f]) {
        if (agg) step(obj, name, f, 'field');
        // id записи — ссылка на её агрегат; actor.id — на участника (@participant)
        const t = agg && f === 'id' && fields[f].type === 'string' ? { k: 'string', ref: name } as T
          : name === 'Actor' && f === 'id' && ir.participant ? { k: 'string', ref: ir.participant, actor: true } as T : fromField(fields[f]);
        return node('.', t, [obj], { name: f, sources, key, member: 'field' });
      }
      if (agg?.derived?.[f]) { step(obj, name, f, 'derived'); return node('.', derivedType(name, f), [obj], { name: f, sources, member: 'derived' }); }
      const rel = agg?.relations?.[f], hm = agg?.hasMany?.[f];
      if (rel || hm) {
        step(obj, name, f, 'relation', (hm ?? rel).aggregate);
        if (pure) fail(`«${f}» — связь ${name}: в @derived и @invariant связи недоступны (вычисляются без хранилища)`);
        if (sealed) fail(`«${obj.sources[0] ?? name}.${f}» — переход по связи ${name}.${f}: в @ensures только сама запись, связанные записи не загружаются (поле-ссылка${rel?.field ? ` ${rel.field}` : ''} — можно)`);
        loaders.add(`${name}.${f}`);   // и при разборе assume: загрузчик нужен и условию
        const fn = loaderName(name, f);
        if (hm) return node('.', { k: 'list', of: { k: 'model', name: hm.aggregate } }, [obj], { name: f, sources, key: `${fn}(${obj.key}.ID)`, member: 'hasMany', loader: { fn, via: 'ID' } });
        const fd = agg.fields[rel.field], enumKey = (fd?.type === 'list' ? fd.of : fd)?.type === 'enum';
        const loader = { fn, via: pascal(rel.field), ...(rel.optional ? { optional: true } : {}), ...(enumKey ? { enumKey } : {}) };
        const id = `${obj.key}.${pascal(rel.field)}`;
        if (rel.many) return node('.', { k: 'list', of: { k: 'model', name: rel.aggregate } }, [obj], { name: f, sources, key: `${loaderName(name, f)}(${id})`, member: 'many', loader });
        if (rel.optional && !narrowed.has(id)) fail(`связь «${f}» — только под has(….${rel.field}) (поле необязательное)`);
        return node('.', { k: 'model', name: rel.aggregate }, [obj], { name: f, sources, key: `${loaderName(name, f)}(${id})`, member: 'one', loader });
      }
      return fail(`у ${name} нет поля «${f}»`);
    }

    function literalAs(v: any, want: T): R {
      if (want.k === 'string' && (want as any).ts && typeof v.args === 'string' && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v.args))
        fail(`момент «${v.args}» — в виде 2026-11-03T07:00:00Z (UTC, до секунды)`);
      if (want.k === 'enum' && typeof v.args === 'string') {
        if (!ir.enums[want.name].includes(v.args)) fail(`«${v.args}» — не значение ${want.name} (${ir.enums[want.name].join(', ')})`);
        return node('value', want, [], { value: v.args });
      }
      return go(v);
    }

    function compare(op: string, l: any, r: any): R {
      const a = l.op === 'value' && typeof l.args === 'string' ? null : go(l);
      const b = r.op === 'value' && typeof r.args === 'string' ? null : go(r);
      if (a?.type.k === 'ptr' || b?.type.k === 'ptr') fail(`сравнение необязательного значения: сначала has()`);
      if (a && !b) return node(op, BOOL, [a, literalAs(r, a.type)]);
      if (!a && b) return node(op, BOOL, [literalAs(l, b.type), b]);
      const x = a ?? go(l), y = b ?? go(r);
      if (x.type.k === 'ptr' || y.type.k === 'ptr') fail(`сравнение необязательного значения: сначала has()`);
      if (!same(x.type, y.type)) fail(`нельзя сравнить ${show(x.type)} и ${show(y.type)}`);
      sameKind(x, y);
      sameUnit(x, y, op);
      if (!!(x.type as any).ts !== !!(y.type as any).ts && ((x.type as any).date || (y.type as any).date)) fail(`момент сравнивается с датой через date(момент) — в поясе проекта`);
      if (op !== '==' && op !== '!=' && x.type.k !== 'int' && x.type.k !== 'string') fail(`${op} не определён для ${show(x.type)}`);
      return node(op, BOOL, [x, y]);
    }

    // текст операнда — для сообщений: «self.tons», «input.amount * 2»
    const text = (r: R) => (r.span ? expr.slice(r.span[0], r.span[1]) : r.sources[0] ?? 'значение');
    // запись в ссылку или величину: вид или единица значения известны и другие — ошибка (неизвестные — как раньше);
    // path — где внутри назначения (поле литерала, элемент списка)
    const path: string[] = [];
    const mismatch = (value: string, wants: string): never => {
      const at = path.join('');
      throw new KindMismatch(`CEL «${expr}»: ${value}, а назначение${at ? ' ' + at : ''} ${wants}`, value, wants, at);
    };
    function assignable(r: R, w: T) {
      const bad = writeConflict(r.type, w);
      if (bad?.kind)
        mismatch(bad.actor && bad.kind === ir.participant ? `actor.id — участник (${bad.kind})` : `${r.sources[0] ?? text(r)} — ссылка на ${bad.kind}`, `ссылается на ${refOf(w)}`);
      if (bad?.unit) mismatch(`${text(r)} — в ${bad.unit[0]}`, `— в ${bad.unit[1]}`);
    }
    const unitOf = (t: T): string | undefined => { const x = strip(t); return x.k === 'int' ? x.unit : x.k === 'list' && x.of.k === 'int' ? x.of.unit : undefined; };
    const join = (a: R | T, b: R, what: string): T => {
      const ta = 'op' in a ? a.type : a;
      return joinRef(ta, b.type, (ua, ub) => fail(`${what}: разные единицы — ${'op' in a ? text(a) + ' в ' : ''}${ua}, ${text(b)} в ${ub}`));
    };
    // величины разных единиц не сравниваются; число без единицы — с любой
    function sameUnit(x: R, y: R, op: string) {
      const a = unitOf(x.type), b = unitOf(y.type);
      if (a && b && a !== b) fail(`${op}: разные единицы — ${text(x)} в ${a}, ${text(y)} в ${b}`);
    }
    // ± — одной единицы (результат — она); × на число без единицы сохраняет её; составное (× двух величин, /, %) — без единицы
    function arith(op: string, a: R, b: R): T {
      const ua = unitOf(a.type), ub = unitOf(b.type);
      // У @derived нет объявленного типа назначения. Формат HTTP выводим из операндов.
      // У записи по выражению в поле с явным типом диапазон результата проверяет симулятор.
      const wide = mode === 'derived' && [a, b].some(x => x.type.k === 'int' && x.type.big);
      let unit: string | undefined;
      if (op === '+' || op === '-') {
        if (ua && ub && ua !== ub) fail(`${op}: разные единицы — ${text(a)} в ${ua}, ${text(b)} в ${ub}`);
        unit = ua ?? ub;
      } else if (op === '*' && !(ua && ub)) unit = ua ?? ub;
      return { k: 'int', ...(unit ? { unit } : {}), ...(wide ? { big: true } : {}) };
    }
    // ссылки разных известных видов равны не бывают; actor.id — id того, кто выполняет: вид зависит от роли
    function sameKind(x: R, y: R) {
      const ra = scalarOf(x.type), rb = scalarOf(y.type);
      if (ra?.k !== 'string' || rb?.k !== 'string' || !ra.ref || !rb.ref || ra.actor || rb.actor || ra.open || rb.open) return;
      const ka = kindsOf(ra), kb = kindsOf(rb);
      if (!ka.some(k => kb.includes(k)))
        fail(`сравниваются ссылки разных видов: ${x.sources[0] ?? 'значение'} — на ${ka.join(' или ')}, ${y.sources[0] ?? 'значение'} — на ${kb.join(' или ')} (никогда не равны)`);
    }

    function lambda(listNode: any, args: any[], kind: 'all' | 'exists' | 'map' | 'filter', bodyWant?: T): R {
      const list = go(listNode);
      if (list.type.k !== 'list') fail(`${kind}() применяется к списку, а не к ${show(list.type)}`);
      const v = args[0].args as string;
      const elem = (list.type as any).of as T;
      const saved = scope, wasLocal = locals.has(v);
      // переменная элемента: источник — источники списка; ключ сужения — своё имя (как в Go)
      scope = { ...scope, [v]: { go: v, type: elem } };
      const savedItem = itemSources.get(v);
      itemSources.set(v, list.sources);
      locals.add(v);
      let body: R;
      try { body = bodyWant ? typed(args[1], bodyWant) : go(args[1]); }
      finally { scope = saved; if (!wasLocal) locals.delete(v); if (savedItem) itemSources.set(v, savedItem); else itemSources.delete(v); }
      if (kind !== 'map' && body.type.k !== 'bool') fail(`условие в ${kind}() должно быть bool`);
      const type: T = kind === 'map' ? { k: 'list', of: body.type } : kind === 'filter' ? list.type : BOOL;
      const sources = kind === 'map' ? body.sources : kind === 'filter' ? list.sources : [];
      return node('rcall', type, [list, body], { name: kind, sources, local: { name: v, elem } });
    }
    const itemSources = new Map<string, string[]>();

    function nullBranch(n: any, cond: R, value: (v: any) => R): R | undefined {
      const [c, l, r] = n.args, isNull = (v: any) => v.op === 'value' && v.args === null;
      if (isNull(l) === isNull(r)) return undefined;
      const first = isNull(l);
      const o = first ? narrow(present(c, true), () => value(r)) : narrow(present(c), () => value(l));
      const t: T = o.type.k === 'ptr' ? o.type : { k: 'ptr', of: o.type };
      const nul = node('value', t, [], { value: null });
      return node('?:', t, first ? [cond, nul, o] : [cond, o, nul], { sources: o.sources });
    }
    const union = (...xs: R[]) => [...new Set(xs.flatMap(x => x.sources))];

    const spanned = (n: any, r: R): R => (r.span || n?.start === undefined ? r : { ...r, span: [n.start, n.end] });
    // ошибка помнит самый узкий узел, на котором возникла: по нему модель показывает место внутри строки (cel-place.ts)
    const placed = (n: any, fn: () => R): R => {
      try { return fn(); } catch (e: any) { if (e instanceof Error && !(e as any).at && n?.start !== undefined) (e as any).at = { expr, start: n.start, end: n.end } satisfies ErrorPlace; throw e; }
    };
    function go(n: any): R { return placed(n, () => spanned(n, go0(n))); }
    function go0(n: any): R {
      switch (n.op) {
        case 'value':
          if (typeof n.args === 'bigint') return node('value', INT, [], { value: n.args });
          if (typeof n.args === 'string') return node('value', STR, [], { value: n.args });
          if (typeof n.args === 'boolean') return node('value', BOOL, [], { value: n.args });
          if (n.args === null) return fail(`null — только целиком как значение необязательного поля (set: { поле: "null" }); проверка «нет значения» — !has(...)`);
          return fail(`литерал ${String(n.args)} не поддержан (деньги — целые числа)`);
        case 'id': {
          const v = (n.args !== WCAL ? scope[n.args] : undefined) ?? fail(`неизвестная переменная «${n.args}» (доступны: ${Object.keys(scope).filter(k => k !== WCAL).join(', ')})`);
          if (v.when && !narrowed.has(v.when)) fail(v.hint ?? `«${n.args}» — сначала has()`);
          const local = locals.has(n.args);
          const sources = local ? itemSources.get(n.args) ?? [] : [n.args];
          if (!local) { readPath(n.args); if (!quiet && !roots.has(n.args)) roots.set(n.args, { symbol: symbolOf(n.args, scope, locals), type: v.type }); }
          return node('id', v.type, [], { name: n.args, symbol: symbolOf(n.args, scope, locals), sources, key: v.go });
        }
        case '.':
          return field(go(n.args[0]), n.args[1]);
        case '[]': {
          const xs = go(n.args[0]), i = go(n.args[1]);
          const lit = n.args[1].op === 'value' && typeof n.args[1].args === 'string';
          const sources = lit ? xs.sources.map(s => `${s}.${n.args[1].args}`) : xs.sources;
          if (lit) sources.forEach(readPath);
          if (xs.type.k === 'json') {
            if (i.type.k !== 'string') fail(`ключ набора значений — строка`);
            return node('[]', STR, [xs, i], { sources });
          }
          if (xs.type.k !== 'list') fail(`[] — у списка, а не у ${show(xs.type)}`);
          if (i.type.k !== 'int') fail(`индекс списка — int`);
          return node('[]', (xs.type as any).of, [xs, i], { sources });
        }
        case '!_': {
          const x = go(n.args);
          if (x.type.k !== 'bool') fail(`! применяется к bool`);
          return node('!_', BOOL, [x]);
        }
        case '-_': {
          const x = go(n.args);
          if (x.type.k !== 'int') fail(`унарный минус — для int`);
          return node('-_', x.type, [x]);
        }
        case '&&': case '||': {
          const a = go(n.args[0]);
          const b = narrow(withQuiet(() => present(n.args[0], n.op === '||')), () => go(n.args[1]));
          if (a.type.k !== 'bool' || b.type.k !== 'bool') fail(`${n.op} применяется к bool`);
          return node(n.op, BOOL, [a, b]);
        }
        case '?:': {
          const [c, l, r] = n.args;
          const cond = go(c);
          if (cond.type.k !== 'bool') fail(`условие в ?: должно быть bool, получено ${show(cond.type)}`);
          const empty = (v: any) => v.op === 'list' && !v.args.length;
          if (empty(l) !== empty(r)) {
            const other = empty(l) ? narrow(withQuiet(() => present(c, true)), () => go(r)) : narrow(withQuiet(() => present(c)), () => go(l));
            if (other.type.k !== 'list') fail(`ветки ?: разных типов: список и ${show(other.type)}`);
            const none = node('list', other.type);
            return node('?:', other.type, empty(l) ? [cond, none, other] : [cond, other, none], { sources: other.sources });
          }
          const orNull = nullBranch(n, cond, go);
          if (orNull) return orNull;
          const isLit = (v: any) => v.op === 'value' && typeof v.args === 'string';
          const a = isLit(l) ? null : narrow(withQuiet(() => present(c)), () => go(l));
          const b = isLit(r) ? null : narrow(withQuiet(() => present(c, true)), () => go(r));
          // литерал рядом с необязательным значением: a ? 'X' : b ? 'Y' : null — результат необязательный
          const one = a ?? b;
          if (one && (!a || !b) && one.type.k === 'ptr' && (one.type.of.k === 'string' || one.type.of.k === 'enum')) {
            const lit = literalAs(a ? r : l, one.type.of);
            return node('?:', { k: 'ptr', of: join(lit, { ...one, type: one.type.of }, 'ветки ?:') }, a ? [cond, a, lit] : [cond, lit, b!], { sources: union(one, lit) });
          }
          const t = (a ?? b ?? go(l)).type;
          const x = a ?? literalAs(l, t), y = b ?? literalAs(r, t);
          if (a && b && !same(a.type, b.type) && (a.type.k === 'ptr') !== (b.type.k === 'ptr')) {
            const pt = (o: R): R => (o.type.k === 'ptr' ? o : { ...o, type: { k: 'ptr', of: o.type } });
            // необязательность снимается для сравнения полезных типов и возвращается: единица и вид — из обеих веток
            if (same(pt(a).type, pt(b).type)) return node('?:', join(pt(a), pt(b), 'ветки ?:'), [cond, a, b], { sources: union(a, b) });
          }
          if (a && b && !same(a.type, b.type)) fail(`ветки ?: разных типов: ${show(a.type)} и ${show(b.type)}`);
          if (!a && b && b.type.k !== 'string' && b.type.k !== 'enum') fail(`ветки ?: разных типов: string и ${show(b.type)}`);
          if (a && !b && a.type.k !== 'string' && a.type.k !== 'enum') fail(`ветки ?: разных типов: ${show(a.type)} и string`);
          return node('?:', join(x, y, 'ветки ?:'), [cond, x, y], { sources: union(x, y) });
        }
        case '==': case '!=': case '<': case '<=': case '>': case '>=':
          return compare(n.op, n.args[0], n.args[1]);
        case '+': case '-': case '*': case '/': case '%': {
          const [a, b] = n.args.map(go) as R[];
          if (n.op === '+' && a.type.k === 'list' && same(a.type, b.type)) return node('+', join(a, b, '+'), [a, b], { sources: union(a, b) });
          if (n.op === '+' && a.type.k === 'string' && b.type.k === 'string') return node('+', STR, [a, b]);
          if (a.type.k !== 'int' || b.type.k !== 'int') fail(`${n.op}: ожидались int, получено ${show(a.type)} и ${show(b.type)}`);
          return node(n.op, arith(n.op, a, b), [a, b]);
        }
        case 'list': {
          if (!n.args.length) return fail(`пустой список [] — только как значение поля-списка (тип элемента иначе неизвестен)`);
          const xs = n.args.map(go) as R[];
          if (xs.some(x => !same(x.type, xs[0].type))) fail(`элементы списка разных типов`);
          return node('list', { k: 'list', of: xs.slice(1).reduce((t, x) => join(t, x, 'элементы списка'), xs[0].type) }, xs, { sources: union(...xs) });
        }
        case 'in': {
          const [l, r] = n.args;
          const left = go(l);
          if (r.op === 'list') {
            // каждый элемент — по правилам сравнения: литерал без единицы не стирает несовместимость соседнего
            const xs = r.args.map((v: any) => literalAs(v, left.type)) as R[];
            // и с пустым списком: необязательное слева — только после has() (R08, R35)
            if (!xs.length && left.type.k === 'ptr') fail(`in: сравнение необязательного значения: сначала has()`);
            for (const x of xs) {
              // как ==: необязательное слева или в списке — только после has() (R08); иначе в Go — сравнение указателя
              // с числом (не собирается) или двух адресов (равные значения — не равны)
              if (left.type.k === 'ptr' || x.type.k === 'ptr') fail(`in: сравнение необязательного значения: сначала has()`);
              if (!same(x.type, left.type)) fail(`in: ${show(left.type)} и элемент ${show(x.type)}`);
              sameKind(left, x);
              sameUnit(left, x, 'in');
            }
            return node('in', BOOL, [left, ...xs], { alts: true });
          }
          const right = go(r);
          if (right.type.k === 'json') {
            if (left.type.k !== 'string') fail(`in: ключ набора значений — строка, получено ${show(left.type)}`);
            return node('in', BOOL, [left, right]);
          }
          if (right.type.k === 'list' && right.type.of.k === 'enum' && l.op === 'value' && typeof l.args === 'string')
            return node('in', BOOL, [literalAs(l, right.type.of), right]);
          if (right.type.k !== 'list' || !same(right.type.of, left.type)) fail(`in: ${show(left.type)} в ${show(right.type)}`);
          sameKind(left, right);
          sameUnit(left, right, 'in');
          return node('in', BOOL, [left, right]);
        }
        case 'call': return call(n.args[0], n.args[1]);
        case 'rcall': {
          const [name, target, args] = n.args;
          if (name === 'all' || name === 'exists' || name === 'map' || name === 'filter') return lambda(target, args, name);
          if (STRING_METHODS[name]) {
            const x = go(target);
            if (x.type.k === 'ptr') fail(`.${name}() у необязательного значения: сначала has()`);
            if (x.type.k !== 'string') fail(`.${name}() — метод строки, а не ${show(x.type)}`);
            const [arity, out] = STRING_METHODS[name];
            if (args.length !== arity) fail(`.${name}() — ${['без аргументов', 'один аргумент', 'два аргумента'][arity]}`);
            if (name === 'matches' || name === 'replace') {
              if (args[0].op !== 'value' || typeof args[0].args !== 'string') fail(`${name}() — выражение только литералом: проверяется в модели`);
              const bad = re2Problem(args[0].args);
              if (bad) fail(name === 'matches' ? `matches('${args[0].args}'): ${bad}` : `replace('${args[0].args}', …): ${bad}`);
              if (name === 'matches') return node('rcall', BOOL, [x], { name, value: args[0].args });
              const r = go(args[1]);
              if (r.type.k === 'ptr') fail(`.replace(): замена — необязательное значение: сначала has()`);
              if (r.type.k !== 'string') fail(`.replace(): замена — строка, а не ${show(r.type)}`);
              return node('rcall', STR, [x, r], { name, value: args[0].args });
            }
            if (!arity) return node('rcall', out, [x], { name });
            const a = go(args[0]);
            if (a.type.k !== 'string') fail(`.${name}() — аргумент строка, а не ${show(a.type)}`);
            return node('rcall', out, [x, a], { name });
          }
          return fail(`метод .${name}() не поддержан`);
        }
        default:
          return fail(`конструкция «${n.op}» не поддержана`);
      }
    }

    function call(name: string, args: any[]): R {
      const fn = (type: T, children: R[]) => node('call', type, children, { name });
      if (!quiet) calls.add(name);
      const isTs = (t: T) => t.k === 'string' && !!(t as any).ts, isDate = (t: T) => t.k === 'string' && !!(t as any).date;
      if (name === 'size') {
        const x = go(args[0]);
        if (x.type.k !== 'list' && x.type.k !== 'string') fail(`size() от ${show(x.type)}`);
        return fn(INT, [x]);
      }
      if (name === 'has') {
        if (args[0].op !== '.') fail(`has() принимает поле`);
        const x = field(go(args[0].args[0]), args[0].args[1], true);
        if (x.jsonKey || x.type.k === 'ptr' || x.type.k === 'list') return fn(BOOL, [x]);
        return fail(`has() для обязательного поля — всегда true`);
      }
      if (name === 'words') {
        if (args.length !== 1) fail(`words(строка)`);
        const x = go(args[0]);
        if (x.type.k !== 'string') fail(`words: аргумент — строка, получено ${show(x.type)}`);
        return fn({ k: 'list', of: STR }, [x]);
      }
      if (name === 'merge') {
        if (args.length !== 2) fail(`merge(набор, набор)`);
        const [a, b] = args.map(go) as R[];
        if (a.type.k !== 'json' || b.type.k !== 'json') fail(`merge: аргументы — наборы значений (Record<unknown>), получено ${show(a.type)} и ${show(b.type)}`);
        return fn({ k: 'json' }, [a, b]);
      }
      if ((ir as any).rules?.[name]) fail((ir as any).rules[name].result ? `расчёт ${name}() — только целиком в @project представления с одним результатом: @project("${name}(…)")`
        : `внешнее правило ${name}() — только целиком в @guard: @guard("${name}(…)", Ошибка)`);
      if (name === 'date' || name === 'endOfDay' || name === 'startOfDay') {
        if (args.length !== 1) fail(`${name}(${name === 'date' ? 'момент' : 'дата'})`);
        const d = go(args[0]);
        if (name === 'date' && !isTs(d.type)) fail(`date: аргумент — момент (utcDateTime или now), получено ${show(d.type)}`);
        if (name !== 'date' && !isDate(d.type)) fail(`${name}: аргумент — дата (plainDate), получено ${show(d.type)}`);
        return fn(name === 'date' ? { k: 'string', date: true } : { k: 'string', ts: true } as T, [d]);
      }
      if (name === 'atTime') {
        if (args.length !== 2) fail(`atTime(дата, "ЧЧ:ММ")`);
        const d = go(args[0]), t = go(args[1]);
        if (!isDate(d.type)) fail(`atTime: первый аргумент — дата (plainDate), получено ${show(d.type)}`);
        if (args[1].op !== 'value' || typeof args[1].args !== 'string' || !HHMM.test(args[1].args)) fail(`atTime: второй аргумент — время строкой "ЧЧ:ММ" от 00:00 до 23:59, например "07:00"`);
        return fn({ k: 'string', ts: true }, [d, t]);
      }
      if (name === 'addMinutes') {
        if (args.length !== 2) fail(`addMinutes(момент, минуты)`);
        const m = go(args[0]), k = go(args[1]);
        if (!isTs(m.type)) fail(`addMinutes: первый аргумент — момент (utcDateTime или now), получено ${show(m.type)}`);
        if (k.type.k !== 'int') fail(`addMinutes: второй аргумент — целое число минут`);
        return fn({ k: 'string', ts: true }, [m, k]);
      }
      if (name === 'minutesBetween') {
        if (args.length !== 2) fail(`minutesBetween(момент, момент)`);
        const a = go(args[0]), b = go(args[1]);
        for (const [x, i] of [[a, 'первый'], [b, 'второй']] as const)
          if (!isTs(x.type)) fail(`minutesBetween: ${i} аргумент — момент (utcDateTime или now), получено ${show(x.type)}`);
        return fn(INT, [a, b]);
      }
      if (name === 'addDays') {
        if (args.length !== 2) fail(`addDays(дата, дни)`);
        const d = go(args[0]), k = go(args[1]);
        if (!isDate(d.type)) fail(`addDays: первый аргумент — дата (поле или параметр plainDate), получено ${show(d.type)}`);
        if (k.type.k !== 'int') fail(`addDays: второй аргумент — целое число дней`);
        return fn({ k: 'string', date: true }, [d, k]);
      }
      if (name === 'addMonths') {
        if (args.length !== 2) fail(`addMonths(дата, месяцы)`);
        const d = go(args[0]), k = go(args[1]);
        if (!isDate(d.type)) fail(`addMonths: первый аргумент — дата (поле или параметр plainDate, date(момент)), получено ${show(d.type)}`);
        if (k.type.k !== 'int') fail(`addMonths: второй аргумент — целое число месяцев`);
        return fn({ k: 'string', date: true }, [d, k]);
      }
      if (name === 'dayOfMonth') {
        if (args.length !== 1) fail(`dayOfMonth(дата)`);
        const d = go(args[0]);
        if (!isDate(d.type)) fail(`dayOfMonth: аргумент — дата (plainDate; у момента — date(момент)), получено ${show(d.type)}`);
        return fn(INT, [d]);
      }
      if (name === 'addWorkDays' || name === 'workDaysBetween' || name === 'addWorkHours' || name === 'workHoursBetween') {
        const hours = name === 'addWorkHours' || name === 'workHoursBetween';
        if (!scope[WCAL]) fail(`${name}() — только в командах и представлениях (календарь читается в их транзакции)${ir.workCalendar ? '' : '; и нужен агрегат с @workCalendar'}`);
        if (args.length !== 2) fail({ addWorkDays: `addWorkDays(дата, рабочие дни)`, workDaysBetween: `workDaysBetween(дата, дата)`,
          addWorkHours: `addWorkHours(момент, рабочие часы)`, workHoursBetween: `workHoursBetween(момент, момент)` }[name]);
        const d = go(args[0]), k = go(args[1]);
        if (!hours && !isDate(d.type)) fail(`${name}: первый аргумент — дата (plainDate), получено ${show(d.type)}`);
        if (hours && !isTs(d.type)) fail(`${name}: первый аргумент — момент (utcDateTime или now), получено ${show(d.type)}`);
        if (name === 'addWorkDays') { if (k.type.k !== 'int') fail(`addWorkDays: второй аргумент — целое число рабочих дней`); return fn({ k: 'string', date: true }, [d, k]); }
        if (name === 'workDaysBetween') { if (!isDate(k.type)) fail(`workDaysBetween: второй аргумент — дата (plainDate)`); return fn(INT, [d, k]); }
        if (name === 'addWorkHours') { if (k.type.k !== 'int') fail(`addWorkHours: второй аргумент — целое число рабочих часов`); return fn({ k: 'string', ts: true } as T, [d, k]); }
        if (!isTs(k.type)) fail(`workHoursBetween: второй аргумент — момент (utcDateTime или now), получено ${show(k.type)}`);
        return fn(INT, [d, k]);
      }
      if (name === 'string') {
        if (args.length !== 1) fail(`string(значение)`);
        const x = go(args[0]);
        if (x.type.k === 'int' || x.type.k === 'bool' || x.type.k === 'enum') return fn(STR, [x]);
        if (x.type.k === 'string') return x;
        return fail(`string() от ${show(x.type)}`);
      }
      if (name === 'sum') {
        const x = go(args[0]);
        if (x.type.k !== 'list' || x.type.of.k !== 'int') fail(`sum() принимает list<int>, получено ${show(x.type)}`);
        return fn((x.type as { k: 'list'; of: T }).of, [x]);
      }
      return fail(`функция ${name}() не поддержана`);
    }

    function typed(n: any, t: T | undefined): R { return placed(n, () => spanned(n, typed0(n, t))); }
    function typed0(n: any, t: T | undefined): R {
      if (t?.k === 'enum' && n.op === 'value' && typeof n.args === 'string') return literalAs(n, t);
      if (t?.k === 'list' && n.op === 'list') {
        path.push('[]');
        let xs: R[];
        try { xs = n.args.map((x: any) => typed(x, t.of)) as R[]; } finally { path.pop(); }
        for (const x of xs) if (!same(x.type, t.of)) fail(`элемент списка — ${show(x.type)}, ожидался ${show(t.of)}`);
        // тип — ожидаемый, вид ссылки — из элементов (пустой список вида не несёт)
        const of = xs.length ? xs.slice(1).reduce((k, x) => join(k, x, 'элементы списка'), xs[0].type) : t.of;
        return node('list', { k: 'list', of }, xs, { sources: union(...xs) });
      }
      if (t?.k === 'model' && n.op === 'map') {
        const fields = ir.types[t.name];
        if (!fields) fail(`литерал структуры: ${t.name} — не модель`);
        const parts: R[] = [];
        const seen = new Set<string>();
        for (const [kn, vn] of n.args) {
          if (kn.op !== 'value' || typeof kn.args !== 'string') fail(`ключ литерала структуры — строка с именем поля`);
          const f = fields[kn.args];
          if (!f) fail(`у ${t.name} нет поля «${kn.args}»`);
          seen.add(kn.args);
          const w = fromField(f), base = w.k === 'ptr' ? w.of : w;
          path.push(`.${kn.args}`);
          let x: R;
          try {
            x = typed(vn, base);
            if (!same(x.type, base)) fail(`${t.name}.${kn.args}: ожидался ${show(base)}, получено ${show(x.type)}`);
            assignable(x, base);
          } finally { path.pop(); }
          parts.push({ ...x, part: kn.args });
        }
        for (const [f, fd] of Object.entries<any>(fields)) if (!fd.optional && !seen.has(f)) fail(`литерал ${t.name}: нет поля «${f}»`);
        return node('map', t, parts);
      }
      if (t?.k === 'list' && n.op === '+') {
        const a = typed(n.args[0], t), b = typed(n.args[1], t);
        if (!same(a.type, t) || !same(b.type, t)) fail(`+: ожидались ${show(t)}, получено ${show(a.type)} и ${show(b.type)}`);
        return node('+', join(a, b, '+'), [a, b], { sources: union(a, b) });
      }
      if (t?.k === 'list' && t.of.k === 'model' && n.op === 'rcall' && n.args[0] === 'map') return lambda(n.args[1], n.args[2], 'map', t.of);
      if (t && n.op === '?:' && (n.args[1].op === 'list' || n.args[2].op === 'list' || t.k === 'enum' || t.k === 'model')) {
        const cond = go(n.args[0]);
        if (cond.type.k !== 'bool') fail(`условие в ?: должно быть bool, получено ${show(cond.type)}`);
        const orNull = nullBranch(n, cond, x => typed(x, t));
        if (orNull) return orNull;
        const a = narrow(withQuiet(() => present(n.args[0])), () => typed(n.args[1], t));
        const b = narrow(withQuiet(() => present(n.args[0], true)), () => typed(n.args[2], t));
        if (!same(a.type, b.type)) fail(`ветки ?: разных типов: ${show(a.type)} и ${show(b.type)}`);
        return node('?:', join(a, b, 'ветки ?:'), [cond, a, b], { sources: union(a, b) });
      }
      return go(n);
    }

    let ast: any;
    try { ast = parse(expr).ast; } catch (e: any) { fail(`синтаксис: ${e.message.split('\n')[0]}`); }
    // запись в ссылку или величину: вид или единица значения известны и другие — ошибка (неизвестные — как раньше)
    const done = (r: R): Resolved => {
      // назначение целиком — всё выражение (у узла верхнего уровня нет внешних скобок)
      if (want) assignable({ ...r, span: [0, expr.length] }, want);
      return { node: r, type: r.type, reads, loaders: [...loaders].sort(), roots, steps, calls };
    };
    if (ast?.op === 'value' && ast.args === null) {
      if (want?.k === 'ptr') return done(node('value', want, [], { value: null }));
      fail(`null — только для необязательного поля или параметра («нет значения»)`);
    }
    if (assume) {
      let cond: any;
      try { cond = parse(assume).ast; } catch { cond = undefined; }
      if (cond) return done(narrow(withQuiet(() => present(cond)), () => typed(ast, want?.k === 'ptr' ? want.of : want)));
    }
    return done(typed(ast, want?.k === 'ptr' ? want.of : want));
  }

  return { resolve, derivedType, fromField, show };
}

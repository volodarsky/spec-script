// Имена модели в файлах проекта: где объявлены и где использованы — в TypeSpec, условиях CEL и сценариях. Один обход на
// переход к определению, поиск использований и подсказки. Типы — из последней удачно проверенной модели (ir), места —
// из текущего текста: пока строка не дописана, модель не собирается, а подсказка нужна именно тогда.
import { parse, SyntaxKind, visitChildren } from '@typespec/compiler/ast';
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Pair } from 'yaml';
import { withInputs, type Scope, type T } from './cel-go.ts';
import { elementScope, commandScopes, eventFieldType, itemScope, notifyScope, recordScope, viewScopes } from './expr-scope.ts';
import { createEditorCel, type CelContext, type Option } from './editor-cel.ts';
import { FILE_PARAMS } from './files.ts';
import { paramField } from './scenario-ids.ts';

export type Occurrence = { file: string; symbol: string; start: number; end: number; decl?: true };
// Место, где редактор может подсказать: options считаются, только если курсор в нём
type Place = { start: number; end: number; options: (at: number) => { from: number; options: Option[] } };
export type FileIndex = { occurrences: Occurrence[]; places: Place[] };
export type Sources = Map<string, string>;   // путь -> текущий текст

type ModelDecl = { props: Set<string>; bases: string[] };
export type Declarations = Map<string, ModelDecl>;

const idText = (n: any): string | undefined => (n?.kind === SyntaxKind.Identifier ? n.sv : n?.kind === SyntaxKind.MemberExpression ? n.id.sv : n?.kind === SyntaxKind.TypeReference ? idText(n.target) : undefined);
const idNode = (n: any): any => (n?.kind === SyntaxKind.TypeReference ? idNode(n.target) : n?.kind === SyntaxKind.MemberExpression ? n.id : n);
const typeNames = (n: any): string[] => {   // имена моделей в типе: Pet, Pet[], A & B, Omit<Pet, …>
  const out: string[] = [];
  const walk = (x: any) => { if (x?.kind === SyntaxKind.TypeReference) { const t = idText(x); if (t) out.push(t); } visitChildren(x, (c: any) => { walk(c); }); };
  if (n) walk(n);
  return out;
};

const trees = new WeakMap<Sources, Map<string, any>>();
function tree(sources: Sources, file: string): any {
  let m = trees.get(sources);
  if (!m) trees.set(sources, m = new Map());
  if (!m.has(file)) m.set(file, parse(sources.get(file)!));
  return m.get(file);
}

// Чьё поле: model Invoice { ...Audit } — поле createdAt объявлено в Audit
export function declarations(sources: Sources): Declarations {
  const out: Declarations = new Map();
  const walk = (n: any) => {
    if (n.kind === SyntaxKind.ModelStatement) out.set(n.id.sv, {
      props: new Set(n.properties.flatMap((p: any) => (p.id ? [p.id.sv] : []))),
      bases: [...typeNames(n.extends), ...typeNames(n.is), ...n.properties.flatMap((p: any) => (p.kind === SyntaxKind.ModelSpreadProperty ? typeNames(p.target) : []))],
    });
    visitChildren(n, (c: any) => { walk(c); });
  };
  for (const f of sources.keys()) if (f.endsWith('.tsp')) walk(tree(sources, f));
  return out;
}
function canonical(symbol: string, decls: Declarations): string {
  if (!symbol.startsWith('member:')) return symbol;
  const [owner, name] = symbol.slice(7).split('.');
  const find = (m: string, seen: Set<string>): string | undefined => {
    const d = decls.get(m);
    if (!d || seen.has(m)) return;
    seen.add(m);
    if (d.props.has(name)) return m;
    for (const b of d.bases) { const f = find(b, seen); if (f) return f; }
  };
  return `member:${find(owner, new Set()) ?? owner}.${name}`;
}

// Строка TypeSpec: содержимое и место каждого его символа в файле (экранирование \" — два символа)
function content(text: string, node: any): { value: string; at: (i: number) => number; from: number; to: number; value0: (offset: number) => number } | undefined {
  const raw = text.slice(node.pos, node.end);
  if (raw.startsWith('"""') || raw[0] !== '"') return;
  const closed = raw.length > 1 && raw.endsWith('"');
  const from = node.pos + 1, to = closed ? node.end - 1 : node.end, map: number[] = [];
  let value = '';
  for (let i = from; i < to; i++) {
    map.push(i);
    if (text[i] === '\\' && i + 1 < to) { i++; value += ({ n: '\n', r: '\r', t: '\t' } as Record<string, string>)[text[i]] ?? text[i]; } else value += text[i];
  }
  map.push(to);
  return { value, at: i => map[i] ?? to, from, to, value0: offset => { const i = map.findIndex(m => m >= offset); return i < 0 ? value.length : i; } };
}

const KEYS: Record<string, Record<string, string>> = {
  branch: { name: 'имя ветки', when: 'условие (CEL)', to: 'статус после', emits: 'события', set: 'поля: значения (CEL)', invokes: 'команды связанных', args: 'параметры вызова', invokesEach: 'команда каждого из связи', creates: 'новые записи', createsEach: 'новая запись на каждый элемент списка' },
  creates: { as: 'имя созданного', when: 'условие (CEL)', aggregate: 'вид записи', status: 'статус', link: 'поле новой записи со ссылкой на эту', backlink: 'поле этой записи, куда писать id новой', copy: 'поля как есть', set: 'поля: значения (CEL)', id: 'id новой записи (CEL)', emits: 'события о созданной' },
  createsEach: { items: 'список: параметр, связь или поле (CEL)', when: 'какие элементы (CEL, item)', aggregate: 'вид записи', status: 'статус', link: 'поле новой записи со ссылкой на эту', copy: 'поля как есть', set: 'поля: значения (CEL, item)', id: 'id новой записи (CEL, item)', emits: 'события о созданной' },
  invoke: { command: 'связь.Команда', when: 'условие (CEL)', args: 'параметры (CEL)' },
  notify: { to: 'кому (CEL)', text: 'текст (CEL)', when: 'условие (CEL)', link: 'куда ведёт (CEL)', key: 'ключ для снятия (CEL)', class: 'класс уведомления' },
  unnotify: { key: 'ключ уведомления (CEL)', when: 'условие (CEL)' },
  timer: { view: 'какие записи: представление', every: 'как часто: minute, hour, day', at: 'время дня: 10:00' },
  factory: { id: 'id новой записи (CEL)' },
  idKey: { column: 'имя колонки', surrogate: 'внутренний числовой ключ рядом' },
};
const DATE_KEYS = ['day', 'month', 'year', 'week', 'quarter'], TOTALS = ['count', 'sum', 'min', 'max', 'avg', 'median', 'avgWeighted'];

export function createIndexer(ir0: any, sources: Sources) {
  const ir = withInputs(ir0) as any, cel = createEditorCel(ir), decls = declarations(sources);
  const declared = new Set<string>();
  for (const f of sources.keys()) if (f.endsWith('.tsp')) (function names(n: any) {
    if ([SyntaxKind.ModelStatement, SyntaxKind.EnumStatement, SyntaxKind.ScalarStatement, SyntaxKind.UnionStatement, SyntaxKind.AliasStatement].includes(n.kind)) declared.add(n.id.sv);
    visitChildren(n, (c: any) => { names(c); });
  })(tree(sources, f));
  const canon = (s: string) => canonical(s, decls);
  const aggregate = (n: string | undefined) => (n ? ir.aggregates[n] : undefined);
  const label = (k: string): string | undefined => ir.labels?.[k];
  const fieldOptions = (an: string | undefined): Option[] => (an ? Object.values(cel.members({ k: 'model', name: an })).map(m => m.option) : []);
  const fields = (an: string | undefined) => fieldOptions(an).filter(o => o.kind === 'field');
  const own = (o: any, k: string) => !!o && Object.hasOwn(o, k);
  const ownerOf = (name: string, kind: 'commands' | 'views') => Object.keys(ir.aggregates).find(a => own(ir.aggregates[a][kind], name));

  function typespec(file: string): FileIndex {
    const text = sources.get(file)!, out: FileIndex = { occurrences: [], places: [] };
    const emit = (symbol: string | undefined, start: number, end: number, decl?: true) => { if (symbol) out.occurrences.push({ file, symbol: canon(symbol), start, end, ...(decl ? { decl } : {}) }); };
    const node = (symbol: string | undefined, n: any, decl?: true) => { if (n && n.end > n.pos) emit(symbol, n.pos, n.end, decl); };

    // строка — имя (поля, связи, правила…): symbol по тексту; options — что здесь бывает
    const named = (n: any, symbol: (v: string) => string | undefined, options: () => Option[] = () => [], decl?: true) => {
      const s = n?.kind === SyntaxKind.StringLiteral ? content(text, n) : undefined;
      if (!s) return;
      const skip = /^-/.test(s.value) ? 1 : 0, value = s.value.slice(skip);
      if (value) emit(symbol(value), s.at(skip), s.to, decl);
      out.places.push({ start: s.from, end: s.to, options: () => ({ from: s.at(skip), options: options() }) });
    };
    const expression = (n: any, c: CelContext, skip = 0) => {
      const s = n?.kind === SyntaxKind.StringLiteral ? content(text, n) : undefined;
      if (!s) return;
      const expr = s.value.slice(skip);
      for (const o of cel.occurrences(expr, c)) emit(o.symbol, s.at(o.start + skip), s.at(o.end + skip));
      out.places.push({ start: s.at(skip), end: s.to, options: at => { const r = cel.complete(expr, s.value0(at) - skip, c); return { from: s.at(r.from + skip), options: r.options }; } });
    };
    const each = (n: any, fn: (x: any) => void) => { if (n?.kind === SyntaxKind.ArrayLiteral) n.values.forEach(fn); else if (n) fn(n); };
    // #{ ключ: значение }: подсказка ключей — вне значений; known — разбор известных ключей
    const object = (n: any, options: () => Option[], fn: (key: string, value: any, id: any) => void) => {
      if (n?.kind !== SyntaxKind.ObjectLiteral) return;
      const props = n.properties.filter((p: any) => p.kind === SyntaxKind.ObjectLiteralProperty);
      out.places.push({ start: n.pos + 2, end: text[n.end - 1] === '}' ? n.end - 1 : n.end, options: at => {
        if (props.some((p: any) => p.value && at > p.id.end && at <= p.value.end)) return { from: at, options: [] };
        const from = at - /[A-Za-z_]\w*$|$/.exec(text.slice(0, at))![0].length;
        const taken = new Set(props.filter((p: any) => !(p.id.pos <= at && at <= p.id.end)).map((p: any) => p.id.sv));
        return { from, options: options().filter(o => !taken.has(o.label)) };
      } });
      for (const p of props) fn(p.id.sv, p.value, p.id);
    };
    const keys = (k: string) => () => Object.entries(KEYS[k]).map(([l, detail]): Option => ({ label: l, kind: 'key', detail }));
    const eventOptions = () => Object.keys(ir.events ?? {}).map((e): Option => ({ label: e, kind: 'type', detail: label(e), symbol: `type:${e}` }));
    const emits = (n: any) => each(n, x => named(x, v => `type:${v}`, eventOptions));
    const setFields = (n: any, an: string | undefined, c: CelContext) => object(n, () => fields(an), (f, v, id) => {
      const m = an ? cel.members({ k: 'model', name: an })[f] : undefined;
      node(m?.option.symbol, id);
      expression(v, { ...c, want: m?.type });
    });

    function command(c: any, an: string, on: string, dec: string, args: any[]) {
      const op = `${an}.${on}`, sc = commandScopes(ir, an, on);
      const ctx = (scope: Scope, extra: Partial<CelContext> = {}): CelContext => ({ scope, aggregate: an, op, ...extra });
      const named0: Scope = {};
      const invokeTarget = (v: string | undefined) => {
        const [rel, cmd] = v?.split('.') ?? [];
        const target = (c.relations?.[rel] ?? ir.aggregates[an].relations?.[rel] ?? ir.aggregates[an].hasMany?.[rel])?.aggregate as string | undefined;
        return { rel, cmd, target };
      };
      const relSymbol = (r: string) => (own(c.relations, r) ? `rel:${op}.${r}` : `rel:${an}.${r}`);
      const commandName = (n: any) => {   // «связь.Команда»
        const s = n?.kind === SyntaxKind.StringLiteral ? content(text, n) : undefined;
        if (!s) return undefined;
        const t = invokeTarget(s.value), dot = s.value.indexOf('.');
        if (t.target) { emit(relSymbol(t.rel), s.from, s.from + t.rel.length); if (t.cmd && own(aggregate(t.target)?.commands, t.cmd)) emit(`op:${t.target}.${t.cmd}`, s.from + dot + 1, s.to); }
        out.places.push({ start: s.from, end: s.to, options: at => {
          if (dot >= 0 && at > s.from + dot) return { from: s.from + dot + 1, options: Object.keys(aggregate(t.target)?.commands ?? {}).map((l): Option => ({ label: l, kind: 'command', detail: label(`${t.target}.${l}`), symbol: `op:${t.target}.${l}` })) };
          const rels = { ...(c.factory ? {} : { ...ir.aggregates[an].relations, ...ir.aggregates[an].hasMany }), ...c.relations };
          return { from: s.from, options: Object.entries<any>(rels).map(([l, r]): Option => ({ label: l, kind: 'relation', detail: r.aggregate, symbol: relSymbol(l) })) };
        } });
        return t;
      };
      const args0 = (n: any, t: ReturnType<typeof invokeTarget> | undefined, x: CelContext) => {
        const params = t?.target && t.cmd ? cel.members({ k: 'model', name: `${t.cmd}Input` }) : {};
        object(n, () => Object.values(params).map(m => m.option), (p, v, id) => { node(params[p]?.option.symbol, id); expression(v, { ...x, want: params[p]?.type }); });
      };
      const invoke = (n: any, eachOf: boolean, outer?: any) => {
        if (n?.kind === SyntaxKind.StringLiteral) { const t = commandName(n); if (outer) args0(outer, t, ctx(sc.created)); return; }
        const prop = n?.kind === SyntaxKind.ObjectLiteral ? n.properties.find((p: any) => p.id?.sv === 'command')?.value : undefined;
        const t = commandName(prop);
        const x = ctx(eachOf ? { ...sc.command, ...(t?.target ? itemScope(t.target) : {}) } : sc.created);
        object(n, keys('invoke'), (k, v) => { if (k === 'when') expression(v, { ...x, want: { k: 'bool' } }); if (k === 'args') args0(v, t, x); });
      };
      const creates = (n: any, given?: string, eachOf = false) => {
        const prop = (k: string) => (n?.kind === SyntaxKind.ObjectLiteral ? n.properties.find((p: any) => p.id?.sv === k)?.value : undefined);
        const target = given ?? prop('aggregate')?.value ?? idText(prop('aggregate')), outer = ctx({ ...sc.created, ...named0 });
        const x = eachOf ? ctx({ ...sc.created, ...named0, ...elementScope(ir, prop('items')?.value, { ...sc.created, ...named0 }) }) : outer;
        const status = aggregate(target)?.fields[aggregate(target)?.stateField]?.enum;
        object(n, keys(eachOf ? 'createsEach' : 'creates'), (k, v) => {
          if (k === 'items') expression(v, outer);
          if (k === 'aggregate') named(v, a => `type:${a}`, () => Object.keys(ir.aggregates).map(a => ({ label: a, kind: 'type', detail: label(a), symbol: `type:${a}` })));
          if (k === 'status') named(v, s => status && `member:${status}.${s}`, () => values(status));
          if (k === 'when') expression(v, { ...x, want: { k: 'bool' } });
          if (k === 'id') expression(v, x);
          if (k === 'set') setFields(v, target, x);
          if (k === 'link') named(v, f => target && `member:${target}.${f}`, () => fields(target));
          if (k === 'backlink') named(v, f => `member:${an}.${f}`, () => fields(an));
          if (k === 'copy') each(v, y => named(y, f => target && `member:${target}.${f}`, () => fields(target)));
          if (k === 'emits') emits(v);
          if (k === 'as') { named(v, a => `as:${op}.${a}`, undefined, true); if (v.value && aggregate(target)) named0[v.value] = { go: '', type: { k: 'model', name: target }, kind: 'created' }; }
        });
      };
      switch (dec) {
        case 'guard': case 'guardFirst': return expression(args[0], ctx(sc.command, { want: { k: 'bool' } }));
        case 'hold': return args.forEach(x => named(x, relSymbol, () => Object.entries<any>({ ...(c.factory ? {} : ir.aggregates[an].relations), ...c.relations }).filter(([, r]) => !r.many)
          .map(([l, r]): Option => ({ label: l, kind: 'relation', detail: r.aggregate, symbol: relSymbol(l) }))));
        case 'let': named(args[0], n => `let:${op}.${n}`, undefined, true); return expression(args[1], ctx(sc.command));
        case 'ensures': return expression(args[1], ctx(sc.ensures, { want: { k: 'bool' } }));
        case 'effect': named(args[0], f => `member:${an}.${f}`, () => fields(an)); return expression(args[1], ctx(sc.command, { want: cel.members({ k: 'model', name: an })[args[0]?.value]?.type }));
        case 'eventField': {
          const ev = idText(args[0]);
          named(args[1], f => ev && `member:${ev}.${f}`, () => fieldOptions(ev));
          return expression(args[2], ctx(sc.command, { want: ev ? eventFieldType(ir, f => cel.fieldType(f) as T, ev, args[1]?.value) : undefined }));
        }
        case 'factory': return object(args[0], keys('factory'), (k, v) => { if (k === 'id') expression(v, ctx(sc.command)); });
        case 'timer': return object(args[0], keys('timer'), (k, v) => {
          if (k === 'view') named(v, x => `op:${an}.${x}`, () => Object.keys(ir.aggregates[an].views ?? {}).map(x => ({ label: x, kind: 'command', detail: label(`${an}.${x}`), symbol: `op:${an}.${x}` })));
          if (k === 'every') named(v, () => undefined, () => ['minute', 'hour', 'day'].map(x => ({ label: x, kind: 'value' })));
        });
        case 'creates': return creates(args[2], idText(args[0]));
        case 'branch': {
          const outer = args[0]?.properties?.find((p: any) => p.id?.sv === 'args')?.value;
          return object(args[0], keys('branch'), (k, v) => {
            if (k === 'when') expression(v, ctx(sc.command, { want: { k: 'bool' } }));
            if (k === 'set') setFields(v, an, ctx(sc.command));
            if (k === 'emits') emits(v);
            if (k === 'invokes') each(v, x => invoke(x, false, outer));
            if (k === 'invokesEach') each(v, x => invoke(x, true));
            if (k === 'creates') each(v, x => creates(x));
            if (k === 'createsEach') each(v, x => creates(x, undefined, true));
          });
        }
      }
    }
    function view(v: any, an: string, vn: string, dec: string, args: any[]) {
      const sc = viewScopes(ir, an, vn), op = `${an}.${vn}`, record: CelContext = { scope: sc.record, aggregate: an };
      const row = (ir0.types && v.projection?.model) ?? v.summary?.model;
      const rowFields = () => (row ? fieldOptions(row) : []);
      switch (dec) {
        case 'guard': return expression(args[0], { scope: sc.guard, op, aggregate: an, want: { k: 'bool' } });
        case 'filter': return expression(args[0], { ...record, want: { k: 'bool' } });
        case 'project': return object(args[0], rowFields, (k, x, id) => { const m = row ? cel.members({ k: 'model', name: row })[k] : undefined; node(m?.option.symbol, id); expression(x, { ...record, want: m?.type }); });
        case 'orderBy': case 'sortable': return args.forEach(x => {   // «-поле» или «связь.поле» (@orderBy)
          const s = x.kind === SyntaxKind.StringLiteral ? content(text, x) : undefined, dot = s ? s.value.indexOf('.') : -1;
          if (dot < 0) return named(x, f => `member:${an}.${f}`, () => [...fields(an), ...(dec === 'orderBy' ? fieldOptions(an).filter(o => o.kind === 'relation') : [])]);
          expression(x, { ...record, fields: an }, s!.value.startsWith('-') ? 1 : 0);
        });
        case 'groupBy': return args.forEach(x => expression(x, { ...record, fields: an, functions: DATE_KEYS }, /^\s*[A-Za-z_]\w*=(?!=)/.exec(x.value ?? '')?.[0].length ?? 0));
        case 'totals': return object(args[0], rowFields, (k, x, id) => { node(row && own(ir.types[row], k) ? `member:${row}.${k}` : undefined, id); expression(x, { ...record, functions: TOTALS }); });
      }
    }
    // образец: ключи — поля, вложенные — поля структур; значения перечислений строкой
    const sample = (n: any, name: string): void => object(n, () => fields(name), (k, v, id) => {
      const m = cel.members({ k: 'model', name })[k];
      if (m?.option.kind !== 'field') return;
      node(m.option.symbol, id);
      const value = (x: any, t: T | undefined): void => {
        const s = t?.k === 'ptr' ? t.of : t;
        if (s?.k === 'list') { if (x?.kind === SyntaxKind.ArrayLiteral) x.values.forEach((y: any) => value(y, s.of)); } else if (s?.k === 'model') sample(x, s.name);
        else if (s?.k === 'enum') named(x, e => (ir.enums[s.name]?.includes(e) ? `member:${s.name}.${e}` : undefined), () => values(s.name));
      };
      value(v, m.type);
    });
    function model(an: string, dec: string, args: any[]) {
      const self: Scope = { self: { go: '', type: { k: 'model', name: an }, kind: 'self' } };
      const known = !!aggregate(an), record: CelContext = known ? { scope: recordScope(ir, an), aggregate: an } : { scope: {} };
      if (dec === 'notify' || dec === 'unnotify') {
        const c: CelContext = { scope: notifyScope(ir, an), event: an };
        return object(args[0], keys(dec), (k, v) => { if (k !== 'class') expression(v, { ...c, ...(k === 'when' ? { want: { k: 'bool' } as T } : {}) }); });
      }
      if (dec === 'dictionaryValue') return;
      if (dec === 'idKey') return object(args[1], keys('idKey'), () => {});
      if (!known) return;
      switch (dec) {
        case 'invariant': return expression(args[1], { scope: self, aggregate: an, want: { k: 'bool' } });
        case 'derived': named(args[0], n => `member:${an}.${n}`, undefined, true); return expression(args[1], { scope: self, aggregate: an });
        // правило видно и командам, и представлениям: параметры — по первой команде, что его использует
        case 'rule': {
          named(args[0], n => `rule:${an}.${n}`, undefined, true);
          return expression(args[1], { ...record, scope: { ...ruleInput(an, args[0]?.value, args[1]?.value), ...record.scope } });
        }
        case 'hasMany': { named(args[0], n => `rel:${an}.${n}`, undefined, true); const t = idText(args[1]); return named(args[2], f => t && `member:${t}.${f}`, () => fields(t)); }
        case 'sample': return sample(args[0], an);
        case 'sampleFor': return sample(args[1], an);
        case 'readGuard': return expression(args[0], { ...record, want: { k: 'bool' } });
        case 'uniqueBy': case 'indexBy':
          each(args[0], x => named(x, f => `member:${an}.${f}`, () => fields(an)));
          return expression(args[dec === 'uniqueBy' ? 2 : 1], { scope: self, aggregate: an, want: { k: 'bool' } });
      }
    }

    const dictionaryFields = new Map<string, string>();
    // чей декоратор: модель, поле, операция
    const walk = (n: any, owner: { model?: string; agg?: string; event?: string; op?: string; prop?: string; param?: boolean }) => {
      let next = owner;
      if (n.kind === SyntaxKind.ModelStatement) { node(`type:${n.id.sv}`, n.id, true); next = { model: n.id.sv }; }
      else if (n.kind === SyntaxKind.EnumStatement) { node(`type:${n.id.sv}`, n.id, true); next = { model: n.id.sv };
        const d = n.decorators.find((x: any) => idText(x.target) === 'dictionary'), attrs = d && idText(d.arguments[2]);
        if (attrs) dictionaryFields.set(n.id.sv, attrs);
      }
      else if (n.kind === SyntaxKind.ScalarStatement) node(`type:${n.id.sv}`, n.id, true);
      else if (n.kind === SyntaxKind.EnumMember && owner.model) node(`member:${owner.model}.${n.id.sv}`, n.id, true);
      else if (n.kind === SyntaxKind.InterfaceStatement) {
        const d = n.decorators.find((x: any) => ['commands', 'views'].includes(idText(x.target) ?? ''));
        next = { agg: d && idText(d.arguments[0]) };
      } else if (n.kind === SyntaxKind.OperationStatement) {
        const op = owner.agg && `${owner.agg}.${n.id.sv}`;
        if (op) node(`op:${op}`, n.id, true);
        next = { ...owner, op };
      } else if (n.kind === SyntaxKind.ModelProperty) {
        if (owner.op) { node(`param:${owner.op}.${n.id.sv}`, n.id, true); next = { ...owner, param: true, prop: n.id.sv }; }
        else if (owner.model) { node(`member:${owner.model}.${n.id.sv}`, n.id, true); next = { ...owner, prop: n.id.sv }; }
      } else if (n.kind === SyntaxKind.MemberExpression) {
        const base = idText(n.base);
        if (base && ir.enums?.[base]) node(`member:${base}.${n.id.sv}`, n.id);
        else if (declared.has(n.id.sv)) node(`type:${n.id.sv}`, n.id);
        if (n.base.kind === SyntaxKind.Identifier) { if (declared.has(n.base.sv)) node(`type:${n.base.sv}`, n.base); return; }
        return walk(n.base, next);
      } else if (n.kind === SyntaxKind.TypeReference) {
        if (n.target.kind === SyntaxKind.Identifier) { if (declared.has(n.target.sv)) node(`type:${n.target.sv}`, n.target); }   // встроенные типы — дело сервера TypeSpec
        else walk(n.target, next);
        for (const a of n.arguments ?? []) walk(a, next);
        return;
      } else if (n.kind === SyntaxKind.DecoratorExpression) {
        const dec = idText(n.target)!, args = n.arguments;
        for (const a of args) walk(a, next);
        if (dec === 'dictionaryValue' && owner.model) {   // у значения перечисления: поля модели из @dictionary(…, …, Поля)
          const attrs = dictionaryFields.get(owner.model);
          return attrs ? sample(args[0], attrs) : undefined;
        }
        if ((dec === 'ref' || dec === 'refs') && args[1]) return named(args[1], r => (owner.op ? `rel:${owner.op}.${r}` : owner.model && `rel:${owner.model}.${r}`), undefined, true);
        try {
          if (owner.op && !owner.param) {
            const [an, on] = owner.op.split('.'), a = aggregate(an);
            if (own(a?.commands, on)) command(a.commands[on], an, on, dec, args); else if (own(a?.views, on)) view(a.views[on], an, on, dec, args);
          } else if (owner.model && !owner.prop) model(owner.model, dec, args);
        } catch { /* модель разошлась с текстом: команду или поле только что переименовали — до следующей удачной сборки */ }
        return;
      }
      visitChildren(n, (c: any) => { walk(c, next); });
    };
    walk(tree(sources, file), {});
    return out;
  }

  // input в @rule — параметры первой команды, условия которой его называют
  const inputCache = new Map<string, Scope>();
  function ruleInput(an: string, rule: string | undefined, expr: string | undefined): Scope {
    if (!rule) return {};
    const key = `${an}.${rule}`;
    if (!inputCache.has(key)) {
      const names = [...String(expr).matchAll(/\binput\.(\w+)/g)].map(m => m[1]), a = ir.aggregates[an];
      const cn = Object.entries<any>(a.commands).find(([, c]) => names.length && names.every(n => own(c.params, n)));
      const x = cn ? commandScopes(ir, an, cn[0]).command : undefined;
      inputCache.set(key, x ? Object.fromEntries(Object.entries(x).filter(([k]) => k === 'input')) : {});
    }
    return inputCache.get(key)!;
  }
  const values = (en: string | undefined): Option[] => (en ? ir.enums[en] ?? [] : []).map((v: string) => ({ label: v, kind: 'value', detail: label(`${en}.${v}`), symbol: `member:${en}.${v}` }));

  // ---------- сценарии ----------
  function scenarios(file: string): FileIndex {
    const text = sources.get(file)!, out: FileIndex = { occurrences: [], places: [] };
    const doc = parseDocument(text, { lineCounter: new LineCounter() });
    const emit = (symbol: string | undefined, n: any, decl?: true) => {
      if (!symbol || !n?.range) return;
      const quoted = n.type === 'QUOTE_DOUBLE' || n.type === 'QUOTE_SINGLE' ? 1 : 0;
      out.occurrences.push({ file, symbol: canon(symbol), start: n.range[0] + quoted, end: n.range[1] - quoted, ...(decl ? { decl } : {}) });
    };
    const suggest = (n: any, options: () => Option[]) => {
      if (!n?.range) return;
      const quoted = /^["']/.test(text[n.range[0]] ?? '') ? 1 : 0;
      out.places.push({ start: n.range[0], end: n.range[1], options: () => ({ from: n.range[0] + quoted, options: options() }) });
    };
    const pairs = (n: any): Pair<any, any>[] => (isMap(n) ? n.items as any : []);
    const get = (n: any, k: string) => pairs(n).find(p => p.key?.value === k)?.value;
    const each = (n: any, fn: (x: any) => void) => { if (isSeq(n)) n.items.forEach(fn); else if (n) fn(n); };
    // объект с известными ключами; скаляр на его месте — недописанный ключ
    const object = (n: any, options: () => Option[], fn: (key: string, value: any, node: any) => void) => {
      if (isScalar(n)) return suggest(n, options);
      const taken = pairs(n).map(p => String(p.key?.value));
      for (const p of pairs(n)) {
        const k = String(p.key?.value ?? '');
        suggest(p.key, () => options().filter(o => o.label === k || !taken.includes(o.label)));
        if (k) fn(k, p.value, p.key);
      }
    };
    let rows: any;   // examples: { $: столбец } — значение из каждой строки
    const value = (n: any, f: any): void => {
      const column = isMap(n) && n.items.length === 1 && get(n, '$')?.value;
      if (column) return each(rows, r => { const cell = get(r, column); if (cell) value(cell, f); });
      if (f?.type === 'list') return each(n, x => value(x, f.of));
      if (f?.type === 'enum' && isScalar(n)) { if (ir.enums[f.enum]?.includes(n.value)) emit(`member:${f.enum}.${n.value}`, n); return suggest(n, () => values(f.enum)); }
      if (f?.type === 'boolean') return suggest(n, () => ['true', 'false'].map(label => ({ label, kind: 'value' })));
      if (f?.type === 'model') return record(n, f.model);
    };
    const record = (n: any, name: string, extra: Option[] = []) => {
      const a = aggregate(name), fs = a?.fields ?? ir.types[name] ?? ir.events?.[name] ?? {};
      object(n, () => [...fieldOptions(name).filter(o => o.kind === 'field'), ...extra], (k, v, key) => {
        if (own(fs, k) || own(a?.derived, k)) { emit(`member:${name}.${k}`, key); value(v, fs[k]); }
      });
    };
    const aggregates = (): Option[] => Object.keys(ir.aggregates).map(a => ({ label: a, kind: 'type', detail: label(a), symbol: `type:${a}` }));
    const plain = (ks: Record<string, string>) => () => Object.entries(ks).map(([l, detail]): Option => ({ label: l, kind: 'key', detail }));
    const given = (n: any) => object(n, () => [...aggregates(), ...plain({ use: 'набор исходных данных', rules: 'ответы внешних правил' })()], (k, v, key) => {
      if (aggregate(k)) { emit(`type:${k}`, key); each(v, x => record(x, k)); }
      if (k === 'use') { emit(`fixture:${file}:${v?.value}`, v); suggest(v, () => pairs(doc.get('fixtures', true)).map(p => ({ label: String(p.key?.value), kind: 'value' }))); }
    });
    const event = (e: any) => {
      const options = () => Object.keys(ir.events ?? {}).map((l): Option => ({ label: l, kind: 'type', detail: label(l), symbol: `type:${l}` }));
      if (isScalar(e)) { if (own(ir.events, String(e.value))) emit(`type:${e.value}`, e); return suggest(e, options); }
      object(e, options, (k, v, key) => { if (own(ir.events, k)) { emit(`type:${k}`, key); record(v, k); } });
    };
    const action = (kind: 'commands' | 'views') => (n: any) => {
      const ops = (): Option[] => Object.entries<any>(ir.aggregates).flatMap(([a, x]) => Object.keys(x[kind] ?? {}).map((l): Option => ({ label: l, kind: 'command', detail: [a, label(`${a}.${l}`)].filter(Boolean).join(' — '), symbol: `op:${a}.${l}` })));
      const rest: Record<string, string> = kind === 'commands' ? { by: 'кто выполняет', as: 'id участника', at: 'момент', on: 'id записи' } : { by: 'кто смотрит', as: 'id участника', at: 'момент', limit: 'сколько записей', after: 'после записи', sort: 'порядок' };
      object(n, () => [...ops(), ...plain(rest)()], (k, v, key) => {
        if (k === 'by' && ir.roleEnum) return value(v, { type: 'enum', enum: ir.roleEnum });
        if (k === 'sort' && isScalar(v) && v.range) {   // «-total,title»
          const vn = pairs(n).map(p => String(p.key?.value)).find(x => ownerOf(x, 'views')), an = vn && ownerOf(vn, 'views');
          if (an) for (const m of text.slice(v.range[0], v.range[1]).matchAll(/[A-Za-z_]\w*/g)) if (own(ir.aggregates[an].fields, m[0]))
            out.occurrences.push({ file, symbol: canon(`member:${an}.${m[0]}`), start: v.range[0] + m.index, end: v.range[0] + m.index + m[0].length });
        }
        const a = ownerOf(k, kind);
        if (!a) return;
        emit(`op:${a}.${k}`, key);
        const op = ir.aggregates[a][kind][k], params = cel.members({ k: 'model', name: `${k}Input` });
        object(v, () => Object.values(params).map(m => m.option), (p, x, pk) => { if (own(op.params, p)) { emit(`param:${a}.${k}.${p}`, pk); value(x, paramField(ir, a, op, p)); } });
      });
      return pairs(n).map(p => String(p.key?.value)).find(k => ownerOf(k, kind));
    };
    const then = (n: any, view?: string) => {
      const a = view && ownerOf(view, 'views'), v = a ? ir.aggregates[a].views[view] : undefined, row = v?.projection?.model ?? v?.summary?.model ?? a;
      const ks: Record<string, string> = view ? { ids: 'id записей по порядку', items: 'записи с полями', rows: 'строки сводки', result: 'поля одного результата', count: 'сколько записей', more: 'есть ли следующая страница', error: 'отказ' }
        : { events: 'события', created: 'новые записи', deleted: 'удалённые записи: Вид: id или [id, id]', notified: 'уведомления', withdrawn: 'снятые уведомления', unchanged: 'что не изменилось', eventsInOrder: 'порядок событий важен', error: 'отказ' };
      object(n, () => [...(view ? [] : aggregates()), ...plain(ks)()], (k, x, key) => {
        if (aggregate(k)) { emit(`type:${k}`, key); each(x, y => record(y, k)); }
        if (k === 'created') object(x, aggregates, (t, y, tk) => { if (aggregate(t)) { emit(`type:${t}`, tk); each(y, z => record(z, t)); } });
        if (k === 'deleted') object(x, aggregates, (t, _y, tk) => { if (aggregate(t)) emit(`type:${t}`, tk); });
        if (k === 'events') { if (isSeq(x)) x.items.forEach(event); else if (isMap(x)) event(x); }
        if (k === 'error') { if (isScalar(x)) emit(`type:${x.value}`, x); else if (isMap(x)) each(rows, r => { const c = get(r, get(x, '$')?.value); if (c) emit(`type:${c.value}`, c); }); suggest(x, () => (ir.errors ?? []).map((e: any) => (typeof e === 'string' ? e : e.name)).map((l: string): Option => ({ label: l, kind: 'type', detail: label(l), symbol: `type:${l}` }))); }
        if (k === 'unchanged') object(x, () => [...aggregates(), ...plain({ others: 'true — все остальные записи' })()], (t, y, tk) => {   // Вид: [поля] | { id: [поля] }
          if (!aggregate(t)) return;
          emit(`type:${t}`, tk);
          const list = (z: any) => { if (isSeq(z)) z.items.forEach((f: any) => { if (own(aggregate(t).fields, String(f?.value)) || own(aggregate(t).derived, String(f?.value))) emit(`member:${t}.${f.value}`, f); suggest(f, () => fields(t)); }); };
          if (isMap(y)) pairs(y).forEach(p => list(p.value)); else list(y);
        });
        if ((k === 'items' || k === 'rows' || k === 'result') && row) each(x, y => record(y, row));
      });
    };
    const step = (n: any) => {
      let view: string | undefined;
      const w = get(n, 'when'), q = get(n, 'query'), r = get(n, 'read');
      if (w) action('commands')(w);
      if (q) view = action('views')(q);
      if (r) object(r, () => [...aggregates(), ...plain({ by: 'кто смотрит', as: 'id участника', at: 'момент' })()], (k, v, key) => { if (aggregate(k)) emit(`type:${k}`, key); if (k === 'by' && ir.roleEnum) value(v, { type: 'enum', enum: ir.roleEnum }); });
      const t = get(n, 'then');
      if (t) then(t, view);
    };
    const root = doc.contents;
    object(root, plain({ title: 'название', intro: 'вступление', sections: 'разделы', fixtures: 'наборы исходных данных', scenarios: 'сценарии' }), () => {});
    for (const p of pairs(get(root, 'sections'))) emit(`section:${file}:${p.key?.value}`, p.key, true);
    for (const p of pairs(get(root, 'fixtures'))) { emit(`fixture:${file}:${p.key?.value}`, p.key, true); given(p.value); }
    const list = get(root, 'scenarios');
    if (isSeq(list)) for (const sc of list.items as any[]) {
      rows = get(sc, 'examples');
      object(sc, plain({ id: 'адрес сценария', section: 'раздел', title: 'название', why: 'почему так', given: 'исходные данные', when: 'команда', query: 'представление', read: 'чтение записи', then: 'ожидание', steps: 'несколько действий подряд', examples: 'строки примеров' }), (k, v) => {
        if (k === 'section') { emit(`section:${file}:${v?.value}`, v); suggest(v, () => pairs(get(root, 'sections')).map(p => ({ label: String(p.key?.value), kind: 'value', detail: get(p.value, 'title')?.value }))); }
        if (k === 'given') given(v);
        if (k === 'steps') each(v, x => { object(x, plain({ title: 'название шага', when: 'команда', query: 'представление', read: 'чтение записи', then: 'ожидание' }), () => {}); step(x); });
      });
      step(sc);
    }
    return out;
  }

  const cache = new Map<string, FileIndex>();
  const file = (f: string): FileIndex => {
    if (!cache.has(f)) cache.set(f, f.endsWith('.tsp') ? typespec(f) : scenarios(f));
    return cache.get(f)!;
  };
  return {
    file,
    all: () => [...sources.keys()].flatMap(f => file(f).occurrences),
    at: (f: string, offset: number) => (sources.has(f) ? file(f).occurrences : []).filter(o => o.start <= offset && offset <= o.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0],
    // объявление; у того, что инструменты добавляют сами (команды и поля справочника, NotFound), — модель, из которой оно взято
    declaration(symbol: string): Occurrence[] {
      const all = this.all(), of = (s: string) => all.filter(o => o.decl && o.symbol === s), found = of(symbol);
      if (found.length || !/^(type|member|op|param|rel):/.test(symbol)) return found;
      const [owner, op, name] = symbol.slice(symbol.indexOf(':') + 1).split('.');
      // поля встроенной модели File: у записи — модель, в которую она вложена, у команды — параметр с файлом
      if (symbol.startsWith('member:') && (FILE_PARAMS as readonly string[]).includes(op) && of(`type:${owner}`).length) return of(`type:${owner}`);
      if (owner === 'File' && symbol.startsWith('member:')) {   // сам тип — в языке: поля модели, которые его хранят
        const holds = (fields: any, x: string) => (fields?.[x]?.of ?? fields?.[x])?.model === 'File';
        return all.filter(o => { const [, m, f] = /^member:([^.]+)\.(.+)$/.exec(o.symbol) ?? []; return o.decl && f && (holds(ir.aggregates[m]?.fields, f) || holds(ir.types[m], f)); });
      }
      const c = symbol.startsWith('param:') ? ir.aggregates[owner]?.commands?.[op] : undefined;
      const file = c?.params.fileId?.file && (FILE_PARAMS as readonly string[]).includes(name) ? all.filter(o => o.decl && o.symbol.startsWith(`param:${owner}.${op}.`) && !c.params[o.symbol.split('.')[2]]) : [];
      if (file.length) return file;
      const an = aggregate(owner) ? owner : Object.keys(ir.aggregates).find(x => ir.aggregates[x].fields?.[ir.aggregates[x].stateField]?.enum === owner);
      return of(`type:${an}`).concat(an && aggregate(an).dictionary?.enum ? of(`type:${aggregate(an).dictionary.enum}`) : []).slice(0, 1);
    },
    // самое узкое место под курсором: строка внутри объекта, а не весь объект
    complete(f: string, offset: number) {
      const place = file(f).places.filter(p => p.start <= offset && offset <= p.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
      return place?.options(offset);
    },
    canon,
    describe: (symbol: string): string | undefined => describe(ir, symbol),
  };
}

// Подсказка при наведении: название, описание, условие правила
function describe(ir: any, symbol: string): string | undefined {
  const [, kind, key] = /^(\w+):(.*)$/.exec(symbol)!, parts = key.split('.');
  const head = ir.labels?.[key], doc = ir.docs?.[key], a = ir.aggregates[parts[0]];
  const own = kind === 'rule' ? a?.rules?.[parts[1]] : kind === 'let' ? a?.commands[parts[1]]?.lets?.[parts[2]] : undefined;
  const expr = own ? own.src ?? ir.exprSrc?.[own.expr] ?? own.expr : kind === 'member' ? a?.derived?.[parts[1]] : undefined;
  const rel = kind === 'rel' ? (parts.length === 3 ? (a?.commands[parts[1]] ?? a?.views?.[parts[1]])?.relations?.[parts[2]] : a?.relations?.[parts[1]] ?? a?.hasMany?.[parts[1]] ?? ir.eventRelations?.[parts[0]]?.[parts[1]]) : undefined;
  const lines = [head && `**${head}**`, doc !== head ? doc : undefined, own?.label, rel && `связь с ${rel.aggregate}`, expr && `\`\`\`cel\n${expr}\n\`\`\``].filter(Boolean);
  return lines.length ? lines.join('\n\n') : undefined;
}

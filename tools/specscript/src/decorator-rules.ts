// Правила самих декораторов, одни для всего языка: где декоратор действует, можно ли его повторять и какие ключи
// есть в его опциях. Нарушение — ошибка модели на месте записи: без неё декоратор молча не действует, повтор теряет
// одно из правил, а опечатка в ключе (`wen` вместо `when`) делает условную ветку безусловной.
// Полнота таблицы против словаря tsp/*.tsp — src/decorator-rules.test.ts.
import type { Program, Type } from '@typespec/compiler';

type Report = (message: string, target: any) => void;
// where: чего касается; нет — место проверяет компилятор TypeSpec или ir.ts
type Where = 'aggregate' | 'field' | 'command' | 'view' | 'operation' | 'decision';
// many: записи складываются; by: складываются, но не с одним и тем же ключом; нет — только один раз
type Rule = { where?: Where; many?: true; by?: (args: any[]) => string | undefined; what?: (key: string) => string; };

// аргумент декоратора: строка, имя члена enum или модели
const nameOf = (a: any): string => String(a?.jsValue?.value?.name ?? a?.jsValue?.name ?? a?.value?.name ?? a?.jsValue);
const first = (args: any[]) => nameOf(args[0]);
const quoted = (k: string) => `«${k}»`;

export const RULES: Record<string, Rule> = {
  label: {}, aggregate: {}, status: { where: 'field' }, event: {}, message: {}, participant: {}, workCalendar: {},
  initial: { where: 'aggregate' }, terminal: { where: 'aggregate' }, terminalError: { where: 'aggregate' }, sample: { where: 'aggregate' },
  invariant: { where: 'aggregate', by: first, what: quoted },
  derived: { where: 'aggregate', by: first, what: quoted }, rule: { where: 'aggregate', by: first, what: quoted },
  hasMany: { where: 'aggregate', by: first, what: quoted }, sampleFor: { where: 'aggregate', by: first, what: k => `для ${k}` },
  uniqueBy: { where: 'aggregate', many: true }, indexBy: { where: 'aggregate', many: true }, noDelete: { where: 'aggregate' },
  idKey: { where: 'aggregate' },
  readBy: { where: 'aggregate' }, readGuard: { where: 'aggregate', many: true }, noRead: { where: 'aggregate' },
  // @ref на поле события — несколько (разные агрегаты с одним id): проверка ниже
  ref: { many: true }, refs: {}, unique: { where: 'field' }, number: { where: 'field' },
  dictionary: {}, dictionaryLabels: {}, dictionaryValue: {}, editable: {}, codePattern: {}, externalRule: {},
  notify: { many: true }, unnotify: { many: true }, commands: {}, views: {},
  by: { where: 'operation' }, guard: { where: 'operation', many: true }, guardFirst: { where: 'operation', many: true },
  from: { where: 'command' }, to: { where: 'command' }, forbidden: { where: 'command', by: first, what: k => `для ${k}` }, otherwise: { where: 'decision' },
  effect: { where: 'command', by: first, what: quoted }, emits: { where: 'command' },
  // повтор с тем же именем — ошибка в ir.ts
  eventField: { where: 'command', many: true }, let: { where: 'command', many: true }, ensures: { where: 'command', many: true },
  hold: { where: 'command' }, keepStatus: { where: 'command' }, delete: { where: 'command' }, timer: { where: 'command' }, internalCommand: { where: 'command' }, httpImpl: { where: 'command' },
  factory: { where: 'command' }, transactional: { where: 'command' }, creates: { where: 'command', many: true }, branch: { where: 'command', many: true },
  // место проверяет ir.ts (только параметр); два @matches с разными ошибками — можно
  nonEmpty: {}, atMost: { many: true }, atLeast: { many: true }, matches: { many: true }, oneOf: {}, trim: {}, lowerAscii: {}, lower: {},
  serverSet: {}, file: {},   // место проверяет ir.ts: только параметр команды типа File
  scale: {}, unit: {}, bigint: {},
  filter: { where: 'view' }, project: { where: 'view' }, orderBy: { where: 'view' }, page: { where: 'view' }, sortable: { where: 'view' },
  groupBy: { where: 'view' }, totals: { where: 'view' }, count: { where: 'view' },
  // SpecScript.Storage
  table: {}, field: {}, json: {}, dbDefault: {}, index: { many: true },
};

// подсказка, что писать вместо повтора
const INSTEAD: Record<string, string> = {
  hold: 'связи — одним списком', by: 'роли — одним списком', from: 'статусы — одним списком', readBy: 'роли — одним списком', terminal: 'статусы — одним списком',
  emits: 'события — одним списком', orderBy: 'поля — одним списком', sortable: 'поля — одним списком', groupBy: 'ключи — одним списком',
  filter: 'условия — в одном выражении через &&', totals: 'итоги — в одном объекте', project: 'поля — в одном объекте',
};

const CREATES = ['link', 'backlink', 'copy', 'set', 'id', 'when', 'as', 'emits'];
const CALL = ['command', 'when', 'args'];
const KEYS: Record<string, string[]> = {
  branch: ['name', 'when', 'to', 'emits', 'set', 'invokes', 'args', 'invokesEach', 'creates', 'createsEach'],
  creates: CREATES, invariant: ['database'], factory: ['id'], timer: ['view', 'every', 'at'], file: ['resource', 'max', 'types', 'open'], dictionaryLabels: ['title', 'create', 'update', 'active'],
};
const OPTIONS_AT: Record<string, number> = { branch: 0, creates: 2, invariant: 2, factory: 0, timer: 0, file: 0, dictionaryLabels: 0 };

const WHERE: Record<Where, string> = {
  aggregate: 'у агрегата (@aggregate, @dictionary)', field: 'у поля агрегата', command: 'у команды (интерфейс с @commands)',
  decision: 'у агрегата (@aggregate) или команды (интерфейс с @commands)',
  view: 'у представления (интерфейс с @views)', operation: 'у команды или представления (интерфейс с @commands или @views)',
};

// убранные ключи: прежде действовали только в самой ветке; в других местах это просто неизвестные ключи
const REMOVED: Record<string, string> = Object.fromEntries(['eachArgs', 'eachWhen'].map(k =>
  [k, 'eachArgs и eachWhen убраны (0.15) — invokesEach: #{ command: "связь.Команда", when: "…", args: #{ … } }']));

// Значения разбираем в представлении компилятора, а не в jsValue: там объект автора с полем valueKind неотличим от
// служебного значения. node — место самого поля в записи.
export type Entry = { key: string; value: any; node: any };
export const entriesOf = (v: any): Entry[] | undefined =>
  v?.valueKind === 'ObjectValue' ? [...v.properties.values()].map((p: any) => ({ key: p.name, value: p.value, node: p.node })) : undefined;
export const itemsOf = (v: any): any[] | undefined => (v?.valueKind === 'ArrayValue' ? v.values : undefined);

export function decoratorProblems(program: Program, report: Report) {
  const map = (n: string) => program.stateMap(Symbol.for(`specscript.${n}`));
  // Сравниваем узлы, а не типы: у поля из ...Модель и операции из extends свой тип, но узел записи один.
  const nodes: Record<Where, Set<unknown>> = { aggregate: new Set(), field: new Set(), command: new Set(), view: new Set(), operation: new Set(), decision: new Set() };
  const eventFields = new Set<unknown>(), titles = new Map<unknown, string>();
  const withBases = (t: any): any[] => { const out: any[] = []; for (let x = t; x && !out.includes(x); x = x.sourceModel ?? x.baseModel ?? x.sourceOperation) out.push(x); return out; };
  const fieldsOf = (m: any, into: Set<unknown>) => { for (const x of withBases(m)) for (const p of x.properties?.values() ?? []) into.add(p.node); };
  for (const t of map('aggregate').keys() as Iterable<any>) { for (const x of withBases(t)) { nodes.aggregate.add(x.node); nodes.decision.add(x.node); } fieldsOf(t, nodes.field); }
  for (const t of map('event').keys() as Iterable<any>) fieldsOf(t, eventFields);
  for (const [dec, where] of [['commands', 'command'], ['views', 'view']] as const)
    for (const [i, agg] of map(dec) as Iterable<[any, any]>) for (const op of i.operations?.values() ?? []) {
      for (const x of withBases(op)) { nodes[where].add(x.node); nodes.operation.add(x.node); if (where === 'command') nodes.decision.add(x.node); }
      // в сообщениях — как везде: «Агрегат.Команда» и «Агрегат.Команда.параметр»
      titles.set(op.node, `${agg.name}.${op.name}`);
      for (const p of op.parameters?.properties?.values() ?? []) titles.set(p.node, `${agg.name}.${op.name}.${p.name}`);
    }

  const subjects = new Set<Type>();
  // normalize и paramCheck — общие хранилища ограничений параметра, refAll — все @ref поля
  for (const n of [...Object.keys(RULES), 'normalize', 'paramCheck']) for (const t of map(n).keys()) subjects.add(t);
  const seen = new Set<unknown>();
  for (const t of subjects as Set<any>) {
    const title = titles.get(t.node) ?? ([t.interface?.name ?? t.model?.name ?? t.enum?.name, t.name].filter(Boolean).join('.') || t.kind);
    const by = new Map<string, any[]>();
    for (const d of t.decorators ?? []) {
      const n = d.definition?.name?.replace(/^@/, ''), ns = d.definition?.namespace;
      if (!n || !Object.hasOwn(RULES, n) || !(ns?.name === 'SpecScript' || ns?.namespace?.name === 'SpecScript') || !d.node) continue;
      // унаследованное через is — не повтор: своя запись его заменяет. Запись вне объявления (@@by(…)) — своя
      if (d.node.parent !== t.node && d.node.target === undefined && d.node.targetType === undefined) continue;
      by.set(n, [...(by.get(n) ?? []), d]);
    }
    for (const [n, list] of by) {
      // один узел у нескольких типов (extends, spread) — одна ошибка
      const fresh = list.filter(d => !seen.has(d.node)).sort((a, b) => a.node.pos - b.node.pos);
      for (const d of fresh) seen.add(d.node);
      if (!fresh.length) continue;
      const rule = RULES[n];
      if (rule.where && !nodes[rule.where].has(t.node)) {
        // декоратор команды на представлении — своё сообщение в ir.ts
        if (rule.where !== 'command' || !nodes.view.has(t.node)) report(`${title}: @${n} — только ${WHERE[rule.where]}: здесь он не действует`, fresh[0].node);
        continue;
      }
      const again = (d: any, what = '') => report(`${title}: @${n}${what && ` ${what}`} — задано дважды: действовало бы только одно${INSTEAD[n] ? `; ${INSTEAD[n]}` : ''}`, d.node);
      if (rule.by) {
        const keys = new Set<string>();
        for (const d of fresh) { const k = rule.by(d.args)!; if (keys.has(k)) again(d, rule.what?.(k)); keys.add(k); }
      } else if (n === 'ref' ? !eventFields.has(t.node) : !rule.many) for (const d of fresh.slice(1)) again(d);
      if (n in KEYS) for (const d of fresh) options(title, n, d);
    }
    names(title, by);
  }

  // имена проверок и веток — часть адреса: повтор или совпадение с соседним адресом сделали бы его неоднозначным
  function names(title: string, by: Map<string, any[]>) {
    const text = (a: any) => a?.jsValue as unknown;
    const check = (dec: string, items: { name: unknown; node: any; taken: string[] }[], reserved: string[] = []) => {
      const used = new Set<string>();
      for (const { name, node, taken } of items) {
        if (name === undefined) continue;
        if (typeof name !== 'string' || !/^[A-Za-z_]\w*$/.test(name)) { report(`${title}: @${dec} — имя: латиница, цифры и _ (сейчас «${typeof name === 'string' ? name : ''}»)`, node); continue; }
        if (used.has(name)) report(`${title}: @${dec} «${name}» — имя уже есть у другой ${dec === 'branch' ? 'ветки' : 'проверки'}`, node);
        else if (reserved.includes(name) || taken.includes(name)) report(`${title}: @${dec} «${name}» — это адрес соседней ${dec === 'branch' ? 'ветки без имени' : 'проверки: код её ошибки'}, назовите иначе`, node);
        used.add(name);
      }
    };
    const sorted = (n: string) => [...(by.get(n) ?? [])].sort((a, b) => a.node.pos - b.node.pos);
    const guards = [...sorted('guardFirst'), ...sorted('guard')];
    check('guard', guards.map(d => ({ name: text(d.args[2]), node: d.node, taken: guards.map(x => nameOf(x.args[1])) })));
    check('readGuard', sorted('readGuard').map(d => ({ name: text(d.args[1]), node: d.node, taken: [] })));
    const branches = sorted('branch').map(d => ({ d, opts: entriesOf(d.args[0]?.value) ?? [] }));
    const value = (o: Entry[], k: string) => o.find(e => e.key === k)?.value;
    const to = (o: Entry[]) => { const v = value(o, 'to'); return v?.value?.name as string | undefined; };
    check('branch', branches.map(({ d, opts }) => ({ name: value(opts, 'name') === undefined ? undefined : value(opts, 'name').value ?? null, node: opts.find(e => e.key === 'name')?.node ?? d.node,
      taken: branches.flatMap(b => to(b.opts) ?? []) })), ['else', 'same']);
  }

  function options(title: string, n: string, d: any) {
    const opts = d.args[OPTIONS_AT[n]]?.value;
    if (!opts) return;
    const check = (v: any, keys: string[], at: string, removed: Record<string, string> = {}) => {
      for (const { key, node } of entriesOf(v) ?? []) if (!keys.includes(key))
        report(Object.hasOwn(removed, key) ? `${title}: ${removed[key]}` : `${title}: ${at} — неизвестный ключ «${key}» (есть: ${keys.join(', ')})`, node ?? d.node);
    };
    const top = entriesOf(opts);
    if (!top) { report(`${title}: @${n} — опции задаются объектом #{ … } (есть: ${KEYS[n].join(', ')})`, d.node); return; }
    check(opts, KEYS[n], `@${n}`, n === 'branch' ? REMOVED : {});
    for (const e of top) if (n === 'invariant' && e.key === 'database' && typeof e.value?.value !== 'boolean') report(`${title}: @invariant — database: true или false`, e.node ?? d.node);
    if (n !== 'branch') return;
    const at = (key: string) => top.find(e => e.key === key);
    // форма значений: иначе сборка падает внутренней ошибкой без места (#40)
    const form = (key: string, ok: (v: any) => boolean, want: string) => { const e = at(key); if (e && !ok(e.value)) report(`${title}: @branch — ${key}: ${want}`, e.node ?? d.node); };
    const string = (v: any) => v?.valueKind === 'StringValue';
    form('when', string, 'условие строкой: "self.size > 0"');
    form('to', v => v?.valueKind === 'EnumValue', 'значение enum состояния: Статус.Значение');
    form('emits', v => !!itemsOf(v) && itemsOf(v)!.every(string), 'список имён событий: #["Событие"]');
    const each = (key: string, keys: string[]) => { const v = at(key)?.value; for (const c of itemsOf(v) ?? [v]) check(c, keys, `@branch, ${key}`); };
    each('creates', ['aggregate', 'status', ...CREATES]);
    each('createsEach', ['aggregate', 'status', 'items', ...CREATES.filter(k => k !== 'as' && k !== 'backlink')]);
    each('invokes', CALL); each('invokesEach', CALL);
    if (at('args') && at('invokes')?.value.valueKind !== 'StringValue')
      report(`${title}: @branch — args ветки действует только вместе с invokes строкой; у вызова из списка свои args: [{ command, args }]`, at('args')!.node ?? d.node);
  }
}

// План исполнения команды (1.7.5, A01): порядок действий одной командой — общий для симулятора и генератора Go.
// Строится из IR после разрешения типов и имён (expressionIndex). Не публичный формат и не часть IR: только в памяти.
//
// Порядок — как в сгенерированном Go 1.7.4 (решения R03, R16: эталон — Go). Каждая операция знает место в исходнике,
// условие выполнения, места выражений, что читает и в какой версии записи, что пишет (Target) и какими отказами может
// завершиться. Исполнители берут из операции данные (R40), текст — только renderPlan. Чтение различается трёх видов:
//   static   — имена, которые читают выражения операции (для impact, contexts): что вообще нужно команде;
//   lazy     — связи среди них: запись читается при первом обращении вычисления (нет записи — NotFound тогда же);
//   snap     — операция snapshot: копия своей записи, снимки связей …Before и раннее чтение (R01, 21, R28, R29) — вызов
//              может менять запись.
//
// Обёртка транзакции (повтор запроса по журналу, версия записи, журнал, уведомления, outbox) — вне плана команды.
//
// Правила порядка (A02) — где они в плане и чем закреплены:
//   1. Пролог: запись, участник, вход, статус (запрет сильнее @from), @guard по порядку, id фабрики, выбор первой ветки.
//   2. До первого вызова — всё, что считается по состоянию до команды (R03): списки invokesEach, значения set, явные поля
//      своих событий, invokes.when, creates.when и построение созданных (id, set, инвариант — check-created, R16).
//      creates.when, читающее ранее созданный по имени (as), — при построении после него.
//   3. Фабрика: новый агрегат получает set и статус сразу (assign до creates); creates и вызовы видят его (sees: new).
//   4. Связь, которую меняет вызов, — снимок при первом чтении; две связи на одну запись и путь self.<связь> — чтение до
//      первого вызова (snapshot: 21, R01). Запись итерации invokesEach — текущая (sees: item, R01).
//   5. Вызовы по порядку, затем invokesEach; у фабрики вызовы — после записи нового агрегата (в завершении).
//   6. Применение (assign) — после вызовов; публикация: события вызванных, свои, о созданных (по порядку создания).
//   7. Завершение: инвариант своей записи, @ensures (result — после команды), запись своей (у фабрики — Create: занятый
//      id здесь, R18), отложенные вызовы фабрики, запись созданных (занятый id созданного — здесь). Созданные с backlink у
//      существующего — до его записи.
//   8. Откат: любой отказ (в том числе вызванной команды, инварианта, постусловия, записи) отменяет всю транзакцию —
//      ни изменений, ни событий, ни уведомлений; в журнал — только отказ.
// Закреплено: exec-plan.test.ts (Invoice.Pay, полнота на контрольных проектах), features «(A01)» (фабрика, снимок,
// условные вызовы и создание), сценарные тесты R01, R03, R16, R18 — на обоих исполнителях.
import type { IR, Command, Aggregate } from './lib.ts';
import { branchesOf, createsOf, eachesOf, agentParams, sharedRefusals, transitionSources, refParams } from './lib.ts';
import { jsonInteger } from './bigint.ts';
import type { Branch, SourcePoint } from './command-ir.ts';
import { relsOf, relOrMany, earlyReads, ruleCall, type EarlyRead } from './cel-go.ts';
import { dependencies, invocationExpressions, accessChains, chainText, type AccessChain } from './dependencies.ts';
import { expressionIndex } from './expr-scope.ts';

export type OpKind =
  // пролог: до выбора ветки
  | 'load' | 'actor' | 'input' | 'status' | 'guard' | 'factory-id' | 'branch'
  // ветка: значения по состоянию до команды, построение созданных, вызовы, применение, события
  | 'each-ids' | 'set' | 'event-field' | 'invoke-when' | 'create-when' | 'create' | 'agent-hook' | 'backlink' | 'check-created'
  | 'snapshot' | 'invoke' | 'invoke-each' | 'assign' | 'publish'
  // завершение: проверки и запись
  | 'check-self' | 'ensures' | 'save-self' | 'save-created';

// Какую версию записей видят выражения операции:
//   before — состояние до команды (self; связи — при первом чтении, до вызовов, если они их не меняют);
//   new — фабрика: новый агрегат после set (self);
//   item — запись итерации invokesEach (после предыдущих вызовов);
//   result — после всей команды (result в @ensures; self — до команды).
export type Sees = 'before' | 'new' | 'item' | 'result';

// Результат операции (R40a): что она пишет — данные для исполнителей; текст — только в renderPlan.
export type Target =
  | { to: 'self' }                                                  // load: запись команды
  | { to: 'self.id' }                                               // factory-id: id нового агрегата
  | { to: 'each-ids'; index: number; relation: string; aggregate: string; from: 'hasMany' | 'param' | 'field'; key: string }   // список id цикла (key — параметр, поле или поле обратной связи)
  | { to: 'value'; field: string }                                  // set: значение поля, присваивание — в assign
  | { to: 'event'; event: string; field: string }                   // event-field: явное поле своего события
  | { to: 'assign'; fields: string[]; status?: string }             // значения set и статус — в свою запись
  | { to: 'call-when'; index: number }                              // invoke-when: выполнять ли вызов
  | { to: 'do-create'; index: number }                              // create-when: создавать ли
  | { to: 'created'; aggregate: string; index: number; fields: string[] }   // create: построенная запись (поля по порядку заполнения)
  | { to: 'hook'; created?: { aggregate: string; index: number } }  // agent-hook: эффект агента (impl/)
  | { to: 'backlink'; field: string; index: number }                // ссылка своей записи на созданного
  | { to: 'call'; relation: string; aggregate: string; command: string; each?: boolean }   // вызов команды связанного
  | { to: 'events'; own: string[]; about: { event: string; aggregate: string; index: number }[] }   // публикация по порядку
  | { to: 'save-self'; aggregate: string; create: boolean; remove?: true }   // запись своей (фабрика — Create); remove — и удаление (@delete)
  | { to: 'save-created' };                                         // запись созданных по порядку

// snapshot: что сохранить или прочитать до первого вызова (R01, 21, R28, R29)
export type Snapshot = {
  self: boolean;            // копия своей записи: выражения следующих вызовов читают её до команды (R28)
  before: string[];         // связи, которые меняет вызов: снимок при первом чтении (…Before)
  early: EarlyRead[];       // чтение до первого вызова и при каком условии (R21, R22)
};

export type Op = {
  kind: OpKind;
  branch?: number;
  each?: boolean;           // create: по записи на элемент списка (createsEach); when — внутри, по элементу
  index?: number;           // guard, invoke, invokesEach, creates — номер в своём списке
  name?: string;            // поле (set), «Событие.поле» (event-field), id постусловия, параметры (input), статусы (status)
  at?: SourcePoint;
  sites: string[];          // ссылки на выражения: места (expr-scope.ts)
  when: string[];           // условия выполнения (CEL): ветка, creates.when, invokes.when
  whenSite?: string;        // условие, которое операция вычисляет сама (invoke фабрики, отложенный create-when): его место
  sees?: Sees;
  reads: { static: string[]; lazy: string[] };
  writes?: Target;
  fails: string[];          // возможные отказы: ошибка модели, NotFound, InvalidInput, invariant:<А>, ensures:<id>, call:<А.Команда>…
  snap?: Snapshot;          // snapshot
  deferred?: boolean;       // invoke фабрики: после записи нового агрегата (when и args — при вызове); create-when: при построении (читает созданного раньше по имени)
};

export type BranchPlan = { index: number; when?: string; at?: SourcePoint; ops: Op[] };
export type CommandPlan = { aggregate: string; command: string; factory: boolean; prologue: Op[]; branches: BranchPlan[]; finish: Op[] };

type Index = ReturnType<typeof expressionIndex>;

export function commandPlans(ir: IR, index: Index = expressionIndex(ir)): CommandPlan[] {
  return Object.entries(ir.aggregates).flatMap(([an, a]) => Object.keys(a.commands).map(cn => commandPlan(ir, an, cn, index)));
}

export function commandPlan(ir: IR, aggregate: string, command: string, index: Index = expressionIndex(ir)): CommandPlan {
  const a: Aggregate = ir.aggregates[aggregate], c: Command = a.commands[command];
  const F = !!c.factory, op = `${aggregate}.${command}`;
  const src = ir.commandSources?.[op];
  const rels = relsOf(a, c);
  // связи команды как переменные CEL: @ref/@refs (поле или параметр), у обычной команды — и @hasMany
  const relNames = new Set([...Object.keys(F ? c.relations ?? {} : rels), ...(F ? [] : Object.keys(a.hasMany ?? {}))]);
  const reads = (sites: string[]) => {
    const roots = new Set<string>();
    for (const s of sites) for (const r of index.site(s).roots) roots.add(r);
    const st = [...roots].sort();
    return { static: st, lazy: st.filter(r => relNames.has(r)) };
  };
  const lazyFails = (r: { lazy: string[] }, sites: string[]) => [
    ...(r.lazy.length ? ['NotFound'] : []),
    ...(sites.some(s => index.site(s).usesCalendar) ? ['NoWorkCalendar'] : []),
  ];
  const mk = (kind: OpKind, o: Partial<Op> & { sites?: string[] } = {}, extra: string[] = []): Op => {
    const sites = o.sites ?? [];
    const r = o.reads ?? reads(sites);
    return { kind, ...o, sites, when: o.when ?? [], reads: r, fails: [...new Set([...lazyFails(r, sites), ...extra, ...(o.fails ?? [])])] };
  };

  // ---------- пролог ----------
  const prologue: Op[] = [];
  if (!F) prologue.push(mk('load', { at: src?.declaration, writes: { to: 'self' }, fails: ['NotFound'] }));
  prologue.push(mk('actor', { at: src?.declaration, fails: ['ActorNotAllowed'] }));
  const params = Object.entries(c.params);
  const refs = new Set(refParams(c).map(r => r.name));   // пустой код ссылки — InvalidInput (#3)
  const checked = params.filter(([n, p]: [string, any]) => p.type === 'enum' || (p.type === 'list' && p.of?.type === 'enum')
    || jsonInteger(p) || p.type === 'json' || refs.has(n));
  if (checked.length) prologue.push(mk('input', { at: src?.declaration, name: checked.map(([n]) => n).join(', '), fails: ['InvalidInput'] }));
  const guardOps = (c.guards ?? []).map((g, i) => {
    const site = `${op}.@guard#${i}`, rule = ruleCall(ir, g.expr);
    return mk('guard', { index: i, at: src?.declaration, sites: [site], sees: 'before', fails: [g.error, ...(rule ? ['RulesMissing'] : [])] });
  });
  const early = (o: Op) => !!c.guards![o.index!].first;   // @guardFirst — до статуса
  prologue.push(...guardOps.filter(early));
  if (!F) {
    const errs = [...new Set([...Object.values(c.forbidden ?? {}), ...sharedRefusals(a, command).map(r => r.error)])];
    prologue.push(mk('status', { at: src?.declaration, name: transitionSources(c).join(', '), fails: [...errs, 'NotDecided'] }));
  }
  prologue.push(...guardOps.filter(o => !early(o)));
  if (F) prologue.push(mk('factory-id', { at: src?.declaration, sites: c.factory!.id ? [`${op}.@factory.id`] : [], writes: { to: 'self.id' } }));
  const bs = branchesOf(c);
  prologue.push(mk('branch', { sites: bs.map((_, bi) => `${op}#${bi}.when`).filter(s => index.all.some(x => x.site === s)),
    fails: bs.every(b => b.when) ? ['NoBranch'] : [] }));

  // ---------- ветки ----------
  // вызовы фабрики выполняются после записи нового агрегата: в плане — там, в завершении (с номером ветки)
  const deferredCalls: Op[] = [];
  const branches = bs.map((b, bi) => ({ index: bi, ...(b.when ? { when: b.when } : {}), at: src?.branches[bi], ops: branchOps(b, bi) }));
  function branchOps(b: Branch, bi: number): Op[] {
    const br = `${op}#${bi}`, bw = b.when ? [b.when] : [];
    const ops: Op[] = [];
    const sees: Sees = 'before';
    eachesOf(b).forEach((ie, j) => {
      const r = relOrMany(a, c, ie.relation)!;
      const from = r.hasMany ? 'hasMany' : r.param ? 'param' : 'field';
      ops.push(mk('each-ids', { branch: bi, index: j, when: bw, name: ie.relation,
        writes: { to: 'each-ids', index: j, relation: ie.relation, aggregate: r.aggregate, from, key: r.hasMany ? r.hasMany.field : (r.param ?? r.field)! },
        reads: { static: [r.hasMany ? ie.relation : r.param ? 'input' : 'self'], lazy: [] } }));
    });
    for (const f of Object.keys(b.set ?? {}))
      ops.push(mk('set', { branch: bi, name: f, at: src?.effects?.[f] ?? src?.branches[bi], sites: [`${br}.set.${f}`], when: bw, sees, writes: { to: 'value', field: f } }));
    for (const e of new Set(b.emits ?? [])) for (const f of Object.keys(c.eventSet?.[e] ?? {}))
      ops.push(mk('event-field', { branch: bi, name: `${e}.${f}`, at: src?.eventFields?.[`${e}.${f}`], sites: [`${op}.@eventField.${e}.${f}`], when: bw, sees, writes: { to: 'event', event: e, field: f } }));
    // фабрика: новый агрегат получает значения set и статус сразу — creates.when и вызовы видят его (self)
    const assign: Target = { to: 'assign', fields: Object.keys(b.set ?? {}), ...(b.to ? { status: b.to } : {}) };
    if (F) ops.push(mk('assign', { branch: bi, at: src?.branches[bi], when: bw, writes: assign }));
    if (!F) (b.invokes ?? []).forEach((inv, i) => {
      if (inv.when) ops.push(mk('invoke-when', { branch: bi, index: i, name: `${inv.relation}.${inv.command}`, sites: [`${br}.invokes#${i}.when`], when: bw, sees, writes: { to: 'call-when', index: i } }));
    });
    const crs = createsOf(b);
    // creates.when, читающее ранее созданный по имени (as), — при построении (после него), иначе — до всех построений
    const deferred = crs.map((cr, k) => crs.slice(0, k).some(prev => prev.as && index.site(`${br}.creates#${k}.when`).roots.has(prev.as)));
    const cSees: Sees = F ? 'new' : 'before';
    crs.forEach((cr, k) => {
      if (cr.when && !deferred[k] && cr.items === undefined) ops.push(mk('create-when', { branch: bi, index: k, name: cr.aggregate, at: src?.creates?.[k], sites: [`${br}.creates#${k}.when`], when: bw, sees: cSees, writes: { to: 'do-create', index: k } }));
    });
    const hook = agentParams(c).length > 0;
    crs.forEach((cr, k) => {
      const each = cr.items !== undefined, cw = [...bw, ...(cr.when && !each ? [cr.when] : [])];
      if (cr.when && deferred[k] && !each) ops.push(mk('create-when', { branch: bi, index: k, name: cr.aggregate, at: src?.creates?.[k], sites: [`${br}.creates#${k}.when`], when: bw, sees: cSees, writes: { to: 'do-create', index: k }, whenSite: `${br}.creates#${k}.when`, deferred: true }));
      const sites = [...(each ? [`${br}.creates#${k}.items`, ...(cr.when ? [`${br}.creates#${k}.when`] : [])] : []), ...(cr.id ? [`${br}.creates#${k}.id`] : []), ...Object.keys(cr.set ?? {}).map(f => `${br}.creates#${k}.set.${f}`)];
      ops.push(mk('create', { branch: bi, index: k, ...(each ? { each } : {}), name: cr.aggregate, at: src?.creates?.[k], sites, when: cw, sees: cSees,
        writes: { to: 'created', aggregate: cr.aggregate, index: k, fields: ['id', ...(cr.link ? [cr.link] : []), ...(cr.copy ?? []), ...Object.keys(cr.set ?? {})] } }));
      if (hook) ops.push(mk('agent-hook', { branch: bi, index: k, name: cr.aggregate, when: cw, writes: { to: 'hook', created: { aggregate: cr.aggregate, index: k } }, fails: ['impl'] }));
      if (cr.backlink) ops.push(mk('backlink', { branch: bi, index: k, name: cr.backlink, when: cw, writes: { to: 'backlink', field: cr.backlink, index: k } }));
      ops.push(mk('check-created', { branch: bi, index: k, name: cr.aggregate, when: cw, fails: [`invariant:${cr.aggregate}`] }));
    });
    if (!crs.length && hook) ops.push(mk('agent-hook', { branch: bi, when: bw, writes: { to: 'hook' }, fails: ['impl'] }));
    // связи, которые меняет вызов: снимок до него (…Before) и чтение до первого вызова (две связи на одну запись, self.<связь>)
    const inv = b.invokes ?? [], each = eachesOf(b);
    const earlyRd = earlyReads(a, c, b, F, ir.aggregates), early = earlyRd.map(e => e.path);
    if (inv.length > 1 || each.length || early.length) {
      const { roots } = dependencies([...inv.slice(1).flatMap(i => F ? invocationExpressions(i) : Object.values(i.args ?? {})), ...each.flatMap(invocationExpressions)]);
      const invoked = new Set(inv.map(i => i.relation));
      const before = [...relNames].filter(rn => invoked.has(rn) && roots.has(rn) && !rels[rn]?.many);
      // self: вызов может вернуться к этой же записи (связь на неё, вложенная команда) — выражения следующих вызовов
      // читают её до команды (R28); у фабрики вызовы — после записи нового агрегата, по нему
      const snap: Snapshot = { self: !F && roots.has('self'), before, early: earlyRd };
      if (snap.self || before.length || earlyRd.length) ops.push(mk('snapshot', { branch: bi, when: bw, reads: { static: [], lazy: [] }, snap, fails: early.length ? ['NotFound'] : [] }));
    }
    inv.forEach((iv, i) => {
      const r = rels[iv.relation];
      const sites = [...(F && iv.when ? [`${br}.invokes#${i}.when`] : []), ...Object.keys(iv.args ?? {}).map(p => `${br}.invokes#${i}.args.${p}`)];
      const rd = reads(sites);   // вызов по связи читает её запись (Get): нет записи — NotFound
      (F ? deferredCalls : ops).push(mk('invoke', { branch: bi, index: i, name: `${iv.relation}.${iv.command}`, sites, when: [...bw, ...(iv.when ? [iv.when] : [])], sees: F ? 'new' : 'before',
        reads: { ...rd, lazy: [...new Set([iv.relation, ...rd.lazy])] },
        writes: { to: 'call', relation: iv.relation, aggregate: r?.aggregate as string, command: iv.command },
        ...(F && iv.when ? { whenSite: `${br}.invokes#${i}.when` } : {}), ...(F ? { deferred: true } : {}) }, ['NotFound', `call:${r?.aggregate}.${iv.command}`]));
    });
    each.forEach((ie, j) => {
      const r = relOrMany(a, c, ie.relation)!;
      const sites = [...(ie.when ? [`${br}.invokesEach#${j}.when`] : []), ...Object.keys(ie.args ?? {}).map(p => `${br}.invokesEach#${j}.args.${p}`)];
      ops.push(mk('invoke-each', { branch: bi, index: j, name: `${ie.relation}.${ie.command}`, sites, when: bw, sees: 'item',
        writes: { to: 'call', relation: ie.relation, aggregate: r.aggregate, command: ie.command, each: true } }, ['NotFound', `call:${r.aggregate}.${ie.command}`]));
    });
    if (!F) ops.push(mk('assign', { branch: bi, at: src?.branches[bi], when: bw, writes: assign }));
    // события: вызванных команд — первыми (у фабрики — после записи, но перед своими), затем свои, затем о созданных
    const own = b.emits ?? [], about = crs.flatMap((cr, k) => (cr.emits ?? []).map(event => ({ event, aggregate: cr.aggregate, index: k })));
    if (own.length || about.length) ops.push(mk('publish', { branch: bi, at: src?.emits, when: bw, writes: { to: 'events', own, about } }));
    return ops;
  }

  // ---------- завершение ----------
  const finish: Op[] = [];
  finish.push(mk('check-self', { fails: [`invariant:${aggregate}`] }));
  for (const e of c.ensures ?? [])
    finish.push(mk('ensures', { name: e.id, at: src?.ensures?.[e.id], sites: [`${op}.@ensures.${e.id}`], sees: 'result', fails: [`ensures:${e.id}`] }));
  const saveSelf = mk('save-self', { writes: { to: 'save-self', aggregate, create: F, ...(c.delete ? { remove: true as const } : {}) }, fails: [...(F ? ['AlreadyExists'] : []), ...(c.delete?.inUse ? [c.delete.inUse] : []), ...(a.unique?.length || a.uniqueBy?.length ? ['unique'] : [])] });
  const saveCreated = mk('save-created', { writes: { to: 'save-created' }, fails: ['AlreadyExists', 'unique'] });
  const backlinked = !F && bs.some(b => createsOf(b).some(cr => cr.backlink));
  // созданные с backlink у существующего — до него: ссылка на созданного ищется в базе при записи своей строки
  if (backlinked) finish.push(saveCreated, saveSelf);
  else {
    finish.push(saveSelf);
    finish.push(...deferredCalls);
    // запись созданных — всегда (в Go — цикл по списку, у команды без creates он пуст)
    finish.push(saveCreated);
  }
  return { aggregate, command, factory: F, prologue, branches, finish };
}

// План для исполнения (R41c): построенный и проверенный. Неполный или переставленный план — внутренняя ошибка
// инструментов: исполнение и генерация останавливаются с её описанием, а не исполняют неверный порядок.
export class PlanError extends Error {}
export function checkedPlan(ir: IR, aggregate: string, command: string, index: Index = expressionIndex(ir)): CommandPlan {
  const p = commandPlan(ir, aggregate, command, index), bad = planProblems(ir, p, index);
  if (bad.length) throw new PlanError(`план исполнения ${aggregate}.${command} построен неверно — это ошибка инструментов SpecScript, а не модели:\n${bad.map(x => `  - ${x}`).join('\n')}`);
  return p;
}

// Читаемый вид плана (тесты, разбор расхождений): одна операция — строка.
const targetText = (t: Target): string => {
  switch (t.to) {
    case 'self': case 'self.id': return t.to;
    case 'each-ids': return `eachIDs#${t.index}`;
    case 'value': return `value ${t.field}`;
    case 'event': return `event ${t.event}.${t.field}`;
    case 'assign': return [...t.fields, ...(t.status ? [`status = ${t.status}`] : [])].join(', ') || '—';
    case 'call-when': return `call#${t.index}`;
    case 'do-create': return `doCreate#${t.index}`;
    case 'created': return `${t.aggregate}#${t.index}: ${t.fields.join(', ')}`;
    case 'hook': return t.created ? `self, ${t.created.aggregate}#${t.created.index}` : 'self';
    case 'backlink': return `self.${t.field}`;
    case 'call': return `${t.aggregate}.${t.command}${t.each ? ' (каждый)' : ''}`;
    case 'events': return [...t.own, ...t.about.map(x => `${x.event} (${x.aggregate}#${x.index})`)].join(', ');
    case 'save-self': return `${t.create ? 'создать' : t.remove ? 'удалить' : 'сохранить'} ${t.aggregate}`;
    case 'save-created': return 'созданные по порядку';
  }
};
const snapText = (s: Snapshot): string[] => [...new Set([
  ...(s.self ? ['self (копия до первого вызова)'] : []),
  ...s.before.map(rn => `${rn} (снимок при первом чтении)`),
  ...s.early.map(e => `${e.path} (до первого вызова${e.optional ? ', если поле задано' : ''}${e.loops ? `, если не пуст цикл ${e.loops.map(j => `#${j}`).join(' или ')}` : ''})`)])];

export function renderPlan(p: CommandPlan): string {
  const line = (o: Op) => {
    const head = `${o.kind}${o.index !== undefined ? `#${o.index}` : ''}${o.name ? ` ${o.name}` : ''}${o.each ? ' (каждый)' : ''}${o.deferred ? (o.kind === 'invoke' ? ` (ветка #${o.branch}, после записи)` : ' (при построении)') : ''}`;
    const parts = [
      o.when.length ? `если ${o.when.join(' && ')}` : '',
      o.sees ? `видит ${o.sees}` : '',
      o.reads.lazy.length ? `читает ${o.reads.lazy.join(', ')}` : '',
      o.snap ? `до вызовов ${snapText(o.snap).join(', ')}` : '',
      o.writes ? `→ ${targetText(o.writes)}` : '',
      o.fails.length ? `отказ ${o.fails.join(' | ')}` : '',
    ].filter(Boolean);
    return `  ${head}${parts.length ? ` — ${parts.join('; ')}` : ''}`;
  };
  return [
    `${p.aggregate}.${p.command}${p.factory ? ' (фабрика)' : ''}`,
    ...p.prologue.map(line),
    ...p.branches.flatMap(b => [` ветка #${b.index}${b.when ? ` (${b.when})` : ''}`, ...b.ops.map(line)]),
    ' завершение',
    ...p.finish.map(line),
  ].join('\n');
}

// Полнота плана (A02, R41): каждый исполняемый участок команды представлен в плане, ровно столько раз и в том порядке,
// в каком его исполняет Go.
//   — каждое место выражения команды и её постусловий — ровно в одной операции (поле события — по ветке, которая его
//     публикует; @let раскрыт в местах использования и отдельно не исполняется);
//   — обязательные операции, их номера, условия, версия данных и порядок — structureProblems;
//   — каждое место исходника команды (объявление, ветки, эффекты, creates, emits, поля событий, постусловия) — у операции.
// Пустой список — план полон. Иначе — внутренняя ошибка построения, а не ошибка модели.
export function planProblems(ir: IR, p: CommandPlan, index: Index = expressionIndex(ir)): string[] {
  const out: string[] = [];
  const name = `${p.aggregate}.${p.command}`, c = ir.aggregates[p.aggregate].commands[p.command];
  const ops = [...p.prologue, ...p.branches.flatMap(b => b.ops), ...p.finish];
  const keyOf = (site: string, branch?: number) => site.includes('.@eventField.') ? `${site}@${branch}` : site;
  const want = new Set(index.all.filter(x => x.owner.aggregate === p.aggregate && (
    (x.owner.kind === 'command' && x.owner.name === p.command) || (x.owner.kind === 'ensures' && x.owner.name?.startsWith(`${p.command}.`))))
    .map(x => keyOf(x.site, x.owner.branch)));
  const used = new Map<string, number>();
  for (const o of ops) for (const s of o.sites) { const k = keyOf(s, o.branch); used.set(k, (used.get(k) ?? 0) + 1); }
  for (const k of [...want].sort()) if (!used.has(k)) out.push(`${name}: место ${k} не исполняется ни одной операцией`);
  for (const [k, n] of [...used].sort()) {
    if (!want.has(k)) out.push(`${name}: операция ссылается на место ${k}, которого нет у команды`);
    if (n > 1) out.push(`${name}: место ${k} — в ${n} операциях`);
  }
  out.push(...structureProblems(ir, p).map(m => `${name}: ${m}`));
  const src = ir.commandSources?.[name];
  const published = new Set(branchesOf(c).flatMap(b => [...(b.emits ?? []), ...createsOf(b).flatMap(cr => cr.emits ?? [])]));
  if (src) {
    const at = new Set(ops.map(o => o.at && `${o.at.file}:${o.at.line}:${o.at.column}`).filter(Boolean));
    const points: [string, SourcePoint | undefined][] = [['объявление', src.declaration],
      ...src.branches.map((x, i) => [`ветка #${i}`, x] as [string, SourcePoint]),
      ...Object.entries(src.effects ?? {}).map(([f, x]) => [`эффект ${f}`, x] as [string, SourcePoint]),
      ...(src.creates ?? []).map((x, i) => [`creates#${i}`, x] as [string, SourcePoint]),
      // emits и поля событий — у операции, только если событие публикует хотя бы одна ветка (IR без публикации — например,
      // мутация drop-event — исполняется без них)
      ...(src.emits && published.size ? [['emits', src.emits] as [string, SourcePoint]] : []),
      ...Object.entries(src.eventFields ?? {}).filter(([f]) => published.has(f.split('.')[0])).map(([f, x]) => [`@eventField ${f}`, x] as [string, SourcePoint]),
      ...Object.entries(src.ensures ?? {}).map(([f, x]) => [`@ensures ${f}`, x] as [string, SourcePoint])];
    for (const [what, x] of points) if (x && !at.has(`${x.file}:${x.line}:${x.column}`)) out.push(`${name}: место исходника «${what}» не у операции`);
  }
  return out;
}

// Независимые правила плана (R41a): что должно быть в плане обычной команды, фабрики и каждой ветки — по IR команды,
// без CEL и без повторного построения (commandPlan здесь не вызывается). Проверяются:
//   — обязательность и кратность: каждая операция с номером (guard#i, create#k, invoke#i…) — ровно один раз, лишних нет;
//   — место: операция в своей части плана (пролог, ветка, завершение), порядок пролога и завершения, порядок в ветке
//     (значения до команды и построение созданных — до первого вызова, вызовы по номерам, применение, публикация);
//   — условия: ветки, creates.when, invokes.when — у операций, которые от них зависят;
//   — источник чтения (sees) и снимок: выражение вызова после первого, читающее self или связь, которую меняет вызов, —
//     только со снимком до первого вызова (R01, R28);
//   — предшествующие записи: проверка созданного — после его построения, запись своей и созданных — после проверок.
const PROLOGUE: OpKind[] = ['load', 'actor', 'input', 'status', 'guard', 'factory-id', 'branch'];
const FINISH_ORDER: OpKind[] = ['check-self', 'ensures'];

// Ранние чтения ветки — своим обходом, без earlyReads (R55): выражения вызовов после первого (у фабрики — и условия)
// и циклов; связь, запись которой может изменить какой-нибудь вызов (транзитивно), — читается до первого вызова.
// Корень, по которому идёт invokes, — только если его меняют другие вызовы (у него свой снимок …Before).
function expectedEarly(ir: IR, aggregate: string, c: Command, b: Branch): Map<string, { optional: boolean; loops?: number[]; steps?: AccessChain }> {
  const out = new Map<string, { optional: boolean; loops?: number[]; steps?: AccessChain }>();
  const a = ir.aggregates[aggregate] as any, F = !!c.factory, inv = b.invokes ?? [], each = eachesOf(b);
  if (!(inv.length > 1 || each.length)) return out;
  const rel = (A: any, C: any, n: string): any => relsOf(A, C)[n] ?? (A.hasMany?.[n] ? { ...A.hasMany[n], many: true, hasMany: true } : undefined);
  // виды, которые могут изменить вызовы: вызванные и, транзитивно, вызванные их командами
  const changedBy = (calls: { relation: string; command: string }[]) => {
    const kinds = new Set<string>(), seen = new Set<string>();
    const go = (A: any, C: any, r: string, cmd: string) => {
      const T = rel(A, C, r)?.aggregate as string | undefined;
      if (!T) return;
      kinds.add(T);
      if (seen.has(`${T}.${cmd}`)) return;
      seen.add(`${T}.${cmd}`);
      const TA = ir.aggregates[T] as any, TC = TA?.commands?.[cmd];
      for (const tb of TC ? branchesOf(TC) : []) for (const i of [...(tb.invokes ?? []), ...eachesOf(tb)]) go(TA, TC, i.relation, i.command);
    };
    for (const i of calls) go(a, c, i.relation, i.command);
    return kinds;
  };
  const all = changedBy([...inv, ...each]);
  const invoked = new Set(inv.map(i => i.relation));
  const sources: { loop?: number; chains: AccessChain[] }[] = [
    { chains: accessChains(inv.slice(1).flatMap(i => F ? invocationExpressions(i) : Object.values(i.args ?? {}))) },
    ...each.map((ie, j) => ({ loop: j, chains: accessChains(invocationExpressions(ie)) }))];
  const need = (path: string, src: { loop?: number }, optional: boolean, steps?: AccessChain) => {
    const w = out.get(path);
    if (!w) { out.set(path, { optional, ...(src.loop === undefined ? {} : { loops: [src.loop] }), ...(steps ? { steps } : {}) }); return; }
    if (src.loop === undefined) delete w.loops;
    else if (w.loops && !w.loops.includes(src.loop)) w.loops = [...w.loops, src.loop].sort((x, y) => x - y);
  };
  // сначала — чтения выражениями вызовов (без условия цикла), затем циклами
  for (const src of sources) for (const chain of src.chains) {
    const root = (chain[0] as { field: string }).field, rr = root === 'self' ? undefined : rel(a, c, root);
    if (root !== 'self' && !rr) continue;
    if (rr) {
      const changes = invoked.has(root) ? changedBy([...inv.filter(i => i.relation !== root), ...each]).has(rr.aggregate) : all.has(rr.aggregate);
      if (changes && chain.length === 1) need(root, src, !!rr.optional);
    }
    // по связям: после списка — только через выбор элемента
    let A = rr ? ir.aggregates[rr.aggregate] as any : a, list = !!rr?.many, picked = false, pick = false, optional = !!rr?.optional;
    for (let i = 1; i < chain.length; i++) {
      const st = chain[i];
      if (!('field' in st)) { if (!list || pick) break; pick = picked = true; continue; }
      if (list && !pick) break;
      const r = A?.relations?.[st.field], h = A?.hasMany?.[st.field];
      if (!r && !h) break;
      optional ||= !!(r && A.fields?.[r.field]?.optional);
      const T = (r ?? h).aggregate, path = chainText(chain.slice(0, i + 1));
      if (all.has(T)) need(path, src, optional, picked ? chain.slice(0, i + 1) : undefined);
      A = ir.aggregates[T]; list = !!(h || r.many); pick = false;
    }
  }
  return out;
}

export function structureProblems(ir: IR, p: CommandPlan): string[] {
  const out: string[] = [];
  const a = ir.aggregates[p.aggregate], c = a.commands[p.command], F = !!c.factory;
  const tag = (o: Op) => `${o.kind}${o.index !== undefined ? `#${o.index}` : ''}${o.kind === 'set' || o.kind === 'event-field' || o.kind === 'ensures' ? ` ${o.name}` : ''}`;
  // кратность: ожидаемые метки операций вида kind в части плана — против фактических
  const exactly = (part: string, ops: Op[], kind: OpKind, want: string[]) => {
    const got = ops.filter(o => o.kind === kind).map(tag);
    for (const w of new Set(want)) {
      const n = got.filter(g => g === w).length;
      if (n === 0) out.push(`${part}: нет операции ${w}`);
      else if (n > 1) out.push(`${part}: операция ${w} — ${n} раза`);
    }
    for (const g of new Set(got)) if (!want.includes(g)) out.push(`${part}: лишняя операция ${g}`);
  };
  const idx = (kind: string, n: number, keep: (i: number) => boolean = () => true) => Array.from({ length: n }, (_, i) => i).filter(keep).map(i => `${kind}#${i}`);
  // порядок: первая операция, отвечающая x, — раньше последней, отвечающей y
  const order = (part: string, ops: Op[], x: (o: Op) => boolean, y: (o: Op) => boolean) => {
    const xs = ops.map((o, i) => [o, i] as const).filter(([o]) => x(o)), ys = ops.map((o, i) => [o, i] as const).filter(([o]) => y(o));
    for (const [ox, i] of xs) for (const [oy, j] of ys) if (j < i) { out.push(`${part}: ${tag(oy)} раньше ${tag(ox)}`); return; }
  };
  const is = (...k: OpKind[]) => (o: Op) => k.includes(o.kind);
  const at = (kind: OpKind, i: number) => (o: Op) => o.kind === kind && o.index === i;

  // ---------- пролог ----------
  const pro = p.prologue;
  for (const o of pro) if (!PROLOGUE.includes(o.kind)) out.push(`пролог: операция ${tag(o)} не на месте`);
  const checked = Object.values<any>(c.params).some(pd => pd.type === 'enum' || (pd.type === 'list' && pd.of?.type === 'enum')
    || jsonInteger(pd) || pd.type === 'json') || refParams(c).length > 0;
  exactly('пролог', pro, 'load', F ? [] : ['load']);
  exactly('пролог', pro, 'actor', ['actor']);
  exactly('пролог', pro, 'input', checked ? ['input'] : []);
  exactly('пролог', pro, 'status', F ? [] : ['status']);
  exactly('пролог', pro, 'guard', idx('guard', (c.guards ?? []).length));
  exactly('пролог', pro, 'factory-id', F ? ['factory-id'] : []);
  exactly('пролог', pro, 'branch', ['branch']);
  for (let i = 1; i < pro.length; i++) {
    // @guardFirst стоит между вводом и статусом
    const rank = (o: Op) => PROLOGUE.indexOf(o.kind) - (o.kind === 'guard' && c.guards?.[o.index!]?.first ? 1.5 : 0);
    const r0 = rank(pro[i - 1]), r1 = rank(pro[i]);
    if (r1 < r0 || (r1 === r0 && pro[i].kind === 'guard' && pro[i].index! < pro[i - 1].index!)) out.push(`пролог: ${tag(pro[i - 1])} раньше ${tag(pro[i])}`);
  }
  for (const o of pro) if (o.kind === 'guard' && o.sees !== 'before') out.push(`пролог: ${tag(o)} видит ${o.sees ?? '—'}, а не запись до команды`);

  // ---------- ветки ----------
  const bs = branchesOf(c), rels = relsOf(a, c);
  if (p.branches.length !== bs.length) out.push(`веток в плане ${p.branches.length}, в команде ${bs.length}`);
  const hook = agentParams(c).length > 0;
  // ветки — по порядку команды (порядок проверки условий): позиция, номер и условие совпадают (R55)
  p.branches.forEach((x, i) => {
    if (x.index !== i) out.push(`ветка на месте #${i} — с номером #${x.index}: порядок веток не как в команде`);
    const b = bs[x.index];
    if (b && (x.when ?? undefined) !== (b.when ?? undefined)) out.push(`ветка #${x.index}: условие «${x.when ?? '—'}», в команде «${b.when ?? '—'}»`);
  });
  bs.forEach((b, bi) => {
    const bp = p.branches.find(x => x.index === bi), part = `ветка #${bi}`;
    if (!bp) { out.push(`${part}: нет в плане`); return; }
    const ops = bp.ops, crs = createsOf(b), inv = b.invokes ?? [], each = eachesOf(b);
    for (const o of ops) {
      if (PROLOGUE.includes(o.kind) || ['check-self', 'ensures', 'save-self', 'save-created'].includes(o.kind)) out.push(`${part}: операция ${tag(o)} не на месте`);
      if (o.branch !== bi) out.push(`${part}: операция ${tag(o)} — из ветки #${o.branch}`);
      if (b.when && o.when[0] !== b.when) out.push(`${part}: ${tag(o)} — без условия ветки`);
    }
    exactly(part, ops, 'each-ids', idx('each-ids', each.length));
    exactly(part, ops, 'set', Object.keys(b.set ?? {}).map(f => `set ${f}`));
    exactly(part, ops, 'event-field', [...new Set(b.emits ?? [])].flatMap(e => Object.keys(c.eventSet?.[e] ?? {}).map(f => `event-field ${e}.${f}`)));
    exactly(part, ops, 'invoke-when', F ? [] : idx('invoke-when', inv.length, i => !!inv[i].when));
    exactly(part, ops, 'create-when', idx('create-when', crs.length, k => !!crs[k].when && crs[k].items === undefined));
    exactly(part, ops, 'create', idx('create', crs.length));
    exactly(part, ops, 'agent-hook', !hook ? [] : crs.length ? idx('agent-hook', crs.length) : ['agent-hook']);
    exactly(part, ops, 'backlink', idx('backlink', crs.length, k => !!crs[k].backlink));
    exactly(part, ops, 'check-created', idx('check-created', crs.length));
    exactly(part, ops, 'invoke', F ? [] : idx('invoke', inv.length));
    exactly(part, ops, 'invoke-each', idx('invoke-each', each.length));
    exactly(part, ops, 'assign', ['assign']);
    exactly(part, ops, 'publish', (b.emits?.length || crs.some(cr => cr.emits?.length)) ? ['publish'] : []);
    if (ops.filter(o => o.kind === 'snapshot').length > 1) out.push(`${part}: операция snapshot — ${ops.filter(o => o.kind === 'snapshot').length} раза`);
    // порядок: по состоянию до команды и построение созданных — до первого вызова (R03); вызовы — по номерам,
    // invokes раньше invokesEach; применение у фабрики — до построения созданных, у обычной — после вызовов; публикация — последней
    const calls = is('invoke', 'invoke-each');
    const beforeCalls = (o: Op) => ['each-ids', 'set', 'event-field', 'invoke-when', 'create', 'agent-hook', 'backlink', 'check-created', 'snapshot'].includes(o.kind) || (o.kind === 'create-when' && !o.deferred);
    order(part, ops, beforeCalls, calls);
    order(part, ops, is('invoke'), is('invoke-each'));
    // по номерам — на всю длину списка команды (раньше — первые 64, R55)
    for (const [kind, n] of [['invoke', inv.length], ['invoke-each', each.length], ['create', crs.length]] as [OpKind, number][])
      for (let i = 1; i < n; i++) if (ops.some(at(kind, i - 1)) && ops.some(at(kind, i))) order(part, ops, at(kind, i - 1), at(kind, i));
    crs.forEach((cr, k) => {
      order(part, ops, at('create-when', k), at('create', k));
      order(part, ops, at('create', k), o => ['agent-hook', 'backlink', 'check-created'].includes(o.kind) && o.index === k);
      order(part, ops, o => ['agent-hook', 'backlink'].includes(o.kind) && o.index === k, at('check-created', k));
      if (k) order(part, ops, at('check-created', k - 1), at('create', k));
      for (const o of ops.filter(o => o.index === k && ['create', 'agent-hook', 'backlink', 'check-created'].includes(o.kind)))
        if (cr.when && cr.items === undefined && !o.when.includes(cr.when)) out.push(`${part}: ${tag(o)} — без условия creates.when`);
      for (const o of ops.filter(at('create', k))) if (!!o.each !== (cr.items !== undefined)) out.push(`${part}: ${tag(o)} — ${o.each ? 'по списку, а в команде — одна запись' : 'одна запись, а в команде — по списку'}`);
    });
    inv.forEach((iv, i) => order(part, ops, at('invoke-when', i), at('invoke', i)));
    each.forEach((_, j) => order(part, ops, at('each-ids', j), at('invoke-each', j)));
    order(part, ops, is('set', 'event-field'), is('assign'));
    if (F) order(part, ops, is('assign'), is('create-when', 'create'));
    else order(part, ops, calls, is('assign'));
    order(part, ops, o => o.kind !== 'publish', is('publish'));
    // версия данных (sees)
    for (const o of ops) {
      const want = o.kind === 'invoke-each' ? 'item' : (o.kind === 'create' || o.kind === 'create-when') ? (F ? 'new' : 'before')
        : ['set', 'event-field', 'invoke-when'].includes(o.kind) ? 'before' : o.kind === 'invoke' ? 'before' : undefined;
      if (want && o.sees !== want) out.push(`${part}: ${tag(o)} видит ${o.sees ?? '—'}, а нужно ${want}`);
    }
    // вызовы фабрики — в завершении, после записи нового агрегата
    const fin = p.finish.filter(o => o.kind === 'invoke' && o.branch === bi);
    exactly(`${part} (завершение)`, fin, 'invoke', F ? idx('invoke', inv.length) : []);
    for (const o of fin) {
      if (!o.deferred) out.push(`${part}: вызов ${tag(o)} в завершении — не отложенный`);
      if (o.sees !== 'new') out.push(`${part}: вызов фабрики ${tag(o)} видит ${o.sees ?? '—'}, а нужно new`);
      const iv = inv[o.index!];
      if (iv?.when && !o.when.includes(iv.when)) out.push(`${part}: ${tag(o)} — без условия invokes.when`);
    }
    for (let i = 1; i < fin.length; i++) if (fin[i].index! < fin[i - 1].index!) out.push(`${part}: ${tag(fin[i - 1])} раньше ${tag(fin[i])}`);
    for (const o of ops.filter(is('invoke'))) { const iv = inv[o.index!]; if (iv?.when && !o.when.includes(iv.when)) out.push(`${part}: ${tag(o)} — без условия invokes.when`); }
    // снимок: выражение вызова после первого, читающее self или связь, которую меняет вызов, — со снимком до первого вызова
    const callOps = [...ops.filter(is('invoke', 'invoke-each')), ...fin];
    const later = callOps.filter(o => !(o.kind === 'invoke' && o.index === 0));
    const changed = new Set(inv.map(i => i.relation));
    const need = { self: !F && later.some(o => o.reads.static.includes('self')),
      before: [...changed].filter(rn => !rels[rn]?.many && later.some(o => o.reads.static.includes(rn))) };
    const snap = ops.find(o => o.kind === 'snapshot')?.snap;
    if (need.self && !snap?.self) out.push(`${part}: нет снимка self до первого вызова — следующий вызов читает self`);
    for (const rn of need.before) if (!snap?.before.includes(rn)) out.push(`${part}: нет снимка связи ${rn} до первого вызова — её меняет вызов, а читает следующий`);
    // ранние чтения (R55): по выражениям следующих вызовов и циклов, своим обходом связей — путь, кратность, условие
    // optional и loops, шаги выбора элемента; фаза — порядок snapshot раньше вызовов (выше)
    const want = expectedEarly(ir, p.aggregate, c, b);
    const got = snap?.early ?? [];
    const gotBy = new Map<string, EarlyRead[]>();
    for (const e of got) gotBy.set(e.path, [...gotBy.get(e.path) ?? [], e]);
    for (const [path, w] of want) {
      const g = gotBy.get(path) ?? [];
      if (!g.length) { out.push(`${part}: нет чтения ${path} до первого вызова — запись может изменить вызов, а читает следующий`); continue; }
      if (g.length > 1) out.push(`${part}: чтение ${path} до первого вызова — ${g.length} раза`);
      const e = g[0], loops = (e.loops ?? []).join(','), wl = (w.loops ?? []).join(',');
      if (!!e.optional !== w.optional) out.push(`${part}: чтение ${path} — ${w.optional ? 'без условия «если поле задано»' : 'с лишним условием «если поле задано»'}`);
      if (loops !== wl) out.push(`${part}: чтение ${path} — циклы [${loops}], а читают [${wl}]`);
      if (JSON.stringify(e.steps ?? null) !== JSON.stringify(w.steps ?? null)) out.push(`${part}: чтение ${path} — шаги ${JSON.stringify(e.steps ?? null)}, а нужно ${JSON.stringify(w.steps ?? null)}`);
    }
    for (const path of gotBy.keys()) if (!want.has(path)) out.push(`${part}: лишнее чтение ${path} до первого вызова`);
  });

  // ---------- завершение ----------
  const fin = p.finish;
  for (const o of fin) if (!['check-self', 'ensures', 'save-self', 'save-created'].includes(o.kind) && !(F && o.kind === 'invoke'))
    out.push(`завершение: операция ${tag(o)} не на месте`);
  exactly('завершение', fin, 'check-self', ['check-self']);
  exactly('завершение', fin, 'ensures', (c.ensures ?? []).map(e => `ensures ${e.id}`));
  exactly('завершение', fin, 'save-self', ['save-self']);
  exactly('завершение', fin, 'save-created', ['save-created']);
  if (fin[0] && fin[0].kind !== 'check-self') out.push(`завершение: первая операция — ${tag(fin[0])}, а не check-self`);
  const ens = (c.ensures ?? []).map(e => e.id), got = fin.filter(is('ensures')).map(o => o.name!);
  if (got.length === ens.length && got.some((x, i) => x !== ens[i])) out.push(`завершение: постусловия не по порядку: ${got.join(', ')}`);
  for (const k of FINISH_ORDER) order('завершение', fin, is(k), is('save-self', 'save-created'));
  order('завершение', fin, is('check-self'), is('ensures'));
  // созданные с backlink у существующего — до его записи; иначе своя — первой, вызовы фабрики — между записями
  const backlinked = !F && bs.some(b => createsOf(b).some(cr => cr.backlink));
  if (backlinked) order('завершение', fin, is('save-created'), is('save-self'));
  else order('завершение', fin, is('save-self'), is('save-created'));
  if (F) { order('завершение', fin, is('save-self'), is('invoke')); order('завершение', fin, is('invoke'), is('save-created')); }
  return out;
}

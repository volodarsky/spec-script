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
import { branchesOf, createsOf, eachesOf, agentParams, transitionSources, intRange } from './lib.ts';
import type { Branch, SourcePoint } from './command-ir.ts';
import { relsOf, relOrMany, earlyReads, ruleCall, type EarlyRead } from './cel-go.ts';
import { dependencies, invocationExpressions } from './dependencies.ts';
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
  | { to: 'save-self'; aggregate: string; create: boolean }         // запись своей (фабрика — Create)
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
  const checked = params.filter(([, p]: [string, any]) => p.type === 'enum' || (p.type === 'list' && p.of?.type === 'enum')
    || (p.type === 'int' && intRange(p.bits)) || p.type === 'json');
  if (checked.length) prologue.push(mk('input', { at: src?.declaration, name: checked.map(([n]) => n).join(', '), fails: ['InvalidInput'] }));
  if (!F) {
    const errs = [...new Set([...Object.values(c.forbidden ?? {}), ...(a.terminalError && a.terminal.some(t => !c.from.includes(t) && !c.forbidden?.[t]) ? [a.terminalError] : [])])];
    prologue.push(mk('status', { at: src?.declaration, name: transitionSources(c).join(', '), fails: [...errs, 'NotDecided'] }));
  }
  (c.guards ?? []).forEach((g, i) => {
    const site = `${op}.@guard#${i}`, rule = ruleCall(ir, g.expr);
    prologue.push(mk('guard', { index: i, at: src?.declaration, sites: [site], sees: 'before', fails: [g.error, ...(rule ? ['RulesMissing'] : [])] }));
  });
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
      if (cr.when && !deferred[k]) ops.push(mk('create-when', { branch: bi, index: k, name: cr.aggregate, at: src?.creates?.[k], sites: [`${br}.creates#${k}.when`], when: bw, sees: cSees, writes: { to: 'do-create', index: k } }));
    });
    const hook = agentParams(c).length > 0;
    crs.forEach((cr, k) => {
      const cw = [...bw, ...(cr.when ? [cr.when] : [])];
      if (cr.when && deferred[k]) ops.push(mk('create-when', { branch: bi, index: k, name: cr.aggregate, at: src?.creates?.[k], sites: [`${br}.creates#${k}.when`], when: bw, sees: cSees, writes: { to: 'do-create', index: k }, whenSite: `${br}.creates#${k}.when`, deferred: true }));
      const sites = [...(cr.id ? [`${br}.creates#${k}.id`] : []), ...Object.keys(cr.set ?? {}).map(f => `${br}.creates#${k}.set.${f}`)];
      ops.push(mk('create', { branch: bi, index: k, name: cr.aggregate, at: src?.creates?.[k], sites, when: cw, sees: cSees,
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
  const saveSelf = mk('save-self', { writes: { to: 'save-self', aggregate, create: F }, fails: [...(F ? ['AlreadyExists'] : []), ...(a.unique?.length || a.uniqueBy?.length ? ['unique'] : [])] });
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
    case 'save-self': return `${t.create ? 'создать' : 'сохранить'} ${t.aggregate}`;
    case 'save-created': return 'созданные по порядку';
  }
};
const snapText = (s: Snapshot): string[] => [...new Set([
  ...(s.self ? ['self (копия до первого вызова)'] : []),
  ...s.before.map(rn => `${rn} (снимок при первом чтении)`),
  ...s.early.map(e => `${e.path} (до первого вызова${e.optional ? ', если поле задано' : ''}${e.loops ? `, если не пуст цикл ${e.loops.map(j => `#${j}`).join(' или ')}` : ''})`)])];

export function renderPlan(p: CommandPlan): string {
  const line = (o: Op) => {
    const head = `${o.kind}${o.index !== undefined ? `#${o.index}` : ''}${o.name ? ` ${o.name}` : ''}${o.deferred ? (o.kind === 'invoke' ? ` (ветка #${o.branch}, после записи)` : ' (при построении)') : ''}`;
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

// Полнота плана (A02): каждый исполняемый участок команды представлен в плане.
//   — каждое место выражения команды и её постусловий — ровно в одной операции (поле события — по ветке, которая его
//     публикует; @let раскрыт в местах использования и отдельно не исполняется);
//   — каждой проверке, эффекту, вызову, созданию, постусловию — своя операция;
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
  const count = (kind: OpKind, branch?: number) => ops.filter(o => o.kind === kind && (branch === undefined || o.branch === branch)).length;
  const expect = (what: string, got: number, n: number) => { if (got !== n) out.push(`${name}: ${what} — операций ${got}, в команде ${n}`); };
  expect('@guard', count('guard'), (c.guards ?? []).length);
  expect('@ensures', count('ensures'), (c.ensures ?? []).length);
  branchesOf(c).forEach((b, bi) => {
    expect(`ветка #${bi}: set`, count('set', bi), Object.keys(b.set ?? {}).length);
    expect(`ветка #${bi}: invokes`, count('invoke', bi), (b.invokes ?? []).length);
    expect(`ветка #${bi}: invokesEach`, count('invoke-each', bi), eachesOf(b).length);
    expect(`ветка #${bi}: creates`, count('create', bi), createsOf(b).length);
    expect(`ветка #${bi}: assign`, count('assign', bi), 1);
    expect(`ветка #${bi}: publish`, count('publish', bi), (b.emits?.length || createsOf(b).some(cr => cr.emits?.length)) ? 1 : 0);
  });
  const src = ir.commandSources?.[name];
  if (src) {
    const at = new Set(ops.map(o => o.at && `${o.at.file}:${o.at.line}:${o.at.column}`).filter(Boolean));
    const points: [string, SourcePoint | undefined][] = [['объявление', src.declaration],
      ...src.branches.map((x, i) => [`ветка #${i}`, x] as [string, SourcePoint]),
      ...Object.entries(src.effects ?? {}).map(([f, x]) => [`эффект ${f}`, x] as [string, SourcePoint]),
      ...(src.creates ?? []).map((x, i) => [`creates#${i}`, x] as [string, SourcePoint]),
      ...(src.emits ? [['emits', src.emits] as [string, SourcePoint]] : []),
      ...Object.entries(src.eventFields ?? {}).map(([f, x]) => [`@eventField ${f}`, x] as [string, SourcePoint]),
      ...Object.entries(src.ensures ?? {}).map(([f, x]) => [`@ensures ${f}`, x] as [string, SourcePoint])];
    for (const [what, x] of points) if (x && !at.has(`${x.file}:${x.line}:${x.column}`)) out.push(`${name}: место исходника «${what}» не у операции`);
  }
  return out;
}

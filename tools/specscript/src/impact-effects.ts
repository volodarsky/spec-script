// Последствия для impact (план после 1.23, этап D): правила как узлы графа, где именно операция использует цель и что из
// этого следует — отказы, роли, переходы, записи, колонки, события; обратный путь — от колонки к полям.
// Где кончается анализ, сказано явно (limits): код impl/, внешние правила, SQL проекта, обработчики событий.
import type { IR } from './lib.ts';
import { agentParams } from './lib.ts';
import type { Rel } from './rel.ts';
import type { SourcePoint } from './command-ir.ts';
import { exprSites } from './expr-sites.ts';
import type { ResolvedExpr } from './expr-scope.ts';
import { freeIdentifiers } from './dependencies.ts';
import { siteAddresses } from './addresses.ts';
import { ruleCall } from './cel-go.ts';
import { commandReads } from './command-reads.ts';
import { directEffects } from './effects.ts';
import { uniqueRefusals, type Unique } from './operation.ts';

export type SiteKind = 'command' | 'derived' | 'invariant' | 'check' | 'view' | 'read' | 'index';
// правило и поле могут называться одинаково: тогда у правила — полное имя
export const ruleNode = (ir: IR, type: string, rule: string) => {
  const a = ir.aggregates[type];
  return Object.hasOwn(a.fields, rule) || Object.hasOwn(a.derived ?? {}, rule) ? `${type}.@rule.${rule}` : `${type}.${rule}`;
};
const names = (expr: string): string[] => { try { return [...new Set(freeIdentifiers(expr).map(x => x.name))]; } catch { return []; } };
const operationOf = (site: string) => /^(\w+)\.(\w+)(?=[.#])/.exec(site);

// кому принадлежит место выражения
export function consumerOf(ir: IR, site: string): { target: string; kind: SiteKind } | undefined {
  const own = /^(\w+)\.@(derived|invariant|check|readGuard|uniqueBy|indexBy)[.#]([^.]+)/.exec(site);
  if (own) {
    const [, type, what, id] = own;
    return what === 'derived' ? { target: `${type}.${id}`, kind: 'derived' } : what === 'readGuard' ? { target: `${type}.read`, kind: 'read' }
      : what === 'invariant' || what === 'check' ? { target: `${type}.${what}:${id}`, kind: what } : { target: `${type}.@${what}#${id}`, kind: 'index' };
  }
  const op = operationOf(site);
  if (!op) return;
  return { target: `${op[1]}.${op[2]}`, kind: ir.aggregates[op[1]]?.commands[op[2]] ? 'command' : 'view' };
}

// места, где выражение записано через правило: имена — из исходной записи (в IR правила уже раскрыты), @let — насквозь
export function ruleSites(ir: IR): { site: string; rules: string[] }[] {
  const out: { site: string; rules: string[] }[] = [];
  for (const { site, expr } of exprSites(ir)) {
    const type = site.split('.')[0], rules = (ir.aggregates[type] as any)?.rules;
    if (!rules || /\.@(rule|let)\./.test(site)) continue;
    const op = operationOf(site), c: any = op && ir.aggregates[type].commands[op[2]];
    const written = (ir as any).checkWritten?.[site] ?? c?.letSrc?.[expr] ?? (ir as any).exprSrc?.[type]?.[expr] ?? expr;
    const found = new Set<string>(), seen = new Set<string>();
    const walk = (e: string) => { for (const n of names(e)) {
      if (seen.has(n)) continue;
      seen.add(n);
      const l = c?.lets?.[n];
      if (l) walk(l.src ?? l.expr); else if (Object.hasOwn(rules, n)) found.add(n);
    } };
    walk(written);
    if (found.size) out.push({ site, rules: [...found] });
  }
  return out;
}
// правило в правиле: [внутреннее, внешнее]
export const ruleLinks = (ir: IR): [string, string][] => Object.entries<any>(ir.aggregates).flatMap(([type, a]) =>
  Object.entries<any>(a.rules ?? {}).flatMap(([outer, r]) => names(r.expr).filter(n => n !== outer && Object.hasOwn(a.rules, n))
    .map(inner => [ruleNode(ir, type, inner), ruleNode(ir, type, outer)] as [string, string])));

// поле -> колонки; у списка — колонки его таблицы, у членства — колонка члена, у настраиваемых полей — ключ jsonb
export function fieldColumns(rel: Rel): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (field: string, column: string) => { const xs = out.get(field) ?? []; if (!xs.includes(column)) xs.push(column); out.set(field, xs); };
  for (const t of rel.tables) {
    for (const c of t.columns) if (t.role === 'list' && t.field) add(`${t.aggregate}.${t.field}`, `${t.name}.${c.name}`);
      else if (c.path.length) add(`${t.aggregate}.${c.path[0]}`, `${t.name}.${c.name}`);
    for (const f of Object.keys(t.members?.fields ?? {})) add(`${t.aggregate}.${f}`, `${t.name}.${t.members!.memberColumn}`);
    for (const k of t.jsonKeys?.keys ?? []) add(`${t.aggregate}.${k.path[0]}`, `${t.name}.${t.jsonKeys!.column}`);
  }
  return out;
}

export type Use = { address: string; as: 'guard' | 'branch' | 'value' | 'create' | 'invoke' | 'event' | 'ensures' | 'filter' | 'projection' | 'summary'; error?: string };
/** Чтение команды: из какой записи (своя, создаваемая ею, чужая — via: по какой связи), где и чем кончается. as — ещё status, call, copy, link. */
export type FieldRead = { field: string; record: 'own' | 'new' | 'other'; via: string; uses: { address?: string; as: Use['as'] | 'status' | 'call' | 'copy' | 'link'; error?: string }[] };
export type Consequence = {
  operation: string; kind: 'command' | 'view' | 'read'; roles: string[]; uses: Use[]; errors: string[];
  transitions: { from: string[]; to: string }[]; writes: string[]; columns: string[]; events: string[]; limits: string[]; location?: SourcePoint;
  unique?: Omit<Unique, 'command'>[];   // отказы уникальности, к которым ведёт цель
  reads?: FieldRead[];   // только у команды: у выборки и правила чтения — отбор и строка ответа целиком
};

export function consequences(ir: IR, targets: { target: string; kind: string }[], nodes: Set<string>, resolved: ResolvedExpr[], columns?: Map<string, string[]>, whole = false): Consequence[] {
  const adr = siteAddresses(ir), used = new Map<string, Set<string>>();   // операция -> места
  const mark = (site: string) => { const c = consumerOf(ir, site); if (c) used.set(c.target, (used.get(c.target) ?? new Set()).add(site)); };
  for (const { site, rules } of ruleSites(ir)) if (rules.some(r => nodes.has(ruleNode(ir, site.split('.')[0], r)))) mark(site);
  for (const x of resolved) {
    if (x.owner.kind === 'let') continue;
    if (x.r.steps.some(st => st.kind !== 'relation' && nodes.has(`${st.owner}.${st.member}`))) mark(x.site);
  }
  const useOf = (site: string, list: any[] | undefined): Use => {
    const place = /^(\w+\.\w+#\d+|\w+\.(?:\w+\.)?@(?:guard|readGuard)#\d+)(.*)$/.exec(site), address = place ? `${adr.get(place[1]) ?? place[1]}${place[2] === '.when' ? '' : place[2]}` : site;
    const g = /@guard#(\d+)/.exec(site);
    const as: Use['as'] = g || site.includes('@readGuard') ? 'guard' : /#\d+\.when$/.test(site) && !/creates#|invokes(Each)?#/.test(site) ? 'branch'
      : site.includes('.creates#') ? 'create' : /\.invokes(Each)?#/.test(site) ? 'invoke' : site.includes('@eventField') ? 'event' : site.includes('@ensures') ? 'ensures'
      : site.endsWith('@filter') ? 'filter' : site.includes('@project') ? 'projection' : /@groupBy|\.total#/.test(site) ? 'summary' : 'value';
    return { address, as, ...(g ? { error: list?.[+g[1]]?.error } : {}) };
  };
  const readsOf = (op: string, guards: any[] | undefined): FieldRead[] => {
    const out = new Map<string, FieldRead>();
    for (const f of commandReads(ir, op, resolved)) {
      const field = `${f.aggregate}.${f.field}`, key = `${f.record}|${f.via}|${field}`, one = out.get(key) ?? { field, record: f.record, via: f.via, uses: [] };
      const place = f.site ? useOf(f.site, guards) : { as: f.why === 'backlink' ? 'link' as const : f.why! }, use = f.link && f.site && !f.grows ? { ...place, as: 'link' as const, error: undefined } : place;
      const { error, ...rest } = use as FieldRead['uses'][number], u = error ? { ...rest, error } : rest;
      if (!one.uses.some(x => x.address === u.address && x.as === u.as)) one.uses.push(u);
      out.set(key, one);
    }
    return [...out.values()];
  };
  const seen = new Set<string>();
  return targets.flatMap(({ target, kind }): Consequence[] => {
    if (!['command', 'view', 'read'].includes(kind) || seen.has(target)) return [];
    seen.add(target);
    const [type, name] = target.split('.'), a = ir.aggregates[type], c: any = kind === 'command' ? a.commands[name] : kind === 'view' ? a.views[name] : undefined;
    const uses = [...used.get(target) ?? []].map(s => useOf(s, c?.guards));
    const base = { operation: target, uses, errors: [...new Set(uses.flatMap(u => (u.error ? [u.error] : [])))], roles: c?.actors ?? (a.read as any)?.actors ?? [],
      transitions: [], writes: [], columns: [], events: [], limits: externalRules(ir, [...c?.guards ?? [], ...(c?.projection?.call ? [{ expr: c.projection.call }] : [])]), ...(ir.commandSources?.[target] ? { location: ir.commandSources[target].declaration } : {}) };
    if (kind !== 'command') return [{ ...base, kind: kind as 'view' | 'read' }];
    const writes = new Set<string>(), events = new Set<string>(), transitions = new Map<string, string[]>(), calls = new Set<string>();
    for (const e of directEffects(ir, target)) {
      if (e.kind === 'transition') transitions.set(e.to ?? 'same', e.from);
      if (e.kind === 'write' && !e.by) writes.add(`${e.aggregate}.${e.field}`);
      if (e.kind === 'event') events.add(e.event);
      if (e.kind === 'call') calls.add(e.target);
    }
    // у команды — все её отказы уникальности, у поля — те, где оно входит в набор
    const unique = uniqueRefusals(ir, target).filter(u => whole || u.fields.some(f => nodes.has(`${u.aggregate}.${f}`))).map(({ command: _, ...u }) => u);
    const agent = agentParams(c);
    return [{ ...base, kind: 'command', errors: [...new Set([...base.errors, ...unique.map(u => u.error)])], ...(unique.length ? { unique } : {}), reads: readsOf(target, c.guards), transitions: [...transitions].map(([to, from]) => ({ from, to })), writes: [...writes], events: [...events],
      columns: [...new Set([...writes].flatMap(f => columns?.get(f) ?? []))],
      limits: [...(agent.length ? [`параметры ${agent.join(', ')} обрабатывает код impl/: какие поля он читает и меняет, модель не знает`] : []), ...base.limits,
        ...(calls.size ? [`чтения, записи и события вызванных команд — у них: ${[...calls].join(', ')}`] : [])] }];
  });
}
const externalRules = (ir: IR, guards: any[]) => [...new Set(guards.flatMap(g => { const r = ruleCall(ir, g.expr); return r ? [`${(ir as any).rules[r.name].result ? 'расчёт' : 'внешнее правило'} ${r.name} — код проекта`] : []; }))];

const AS: Record<Use['as'], string> = { guard: 'проверка', branch: 'условие ветки', value: 'значение', create: 'создание', invoke: 'вызов', event: 'событие', ensures: 'постусловие', filter: 'отбор', projection: 'строка ответа', summary: 'сводка' };
// своё — перечнем, чужое — с местом: по нему видно, решает ли команда по чужой записи
function readText(reads: FieldRead[]): string[] {
  const short = (f: string) => f.split('.')[1], own = [...new Set(reads.filter(r => r.record === 'own').map(r => short(r.field)))], made = [...new Set(reads.filter(r => r.record === 'new').map(r => short(r.field)))];
  const where = (r: FieldRead) => [...new Set(r.uses.map(u => (u.error ? `отказ ${u.error}` : READ_AS[u.as] ?? AS[u.as as Use['as']])))].join(', ');
  return [...(own.length ? [`    читает у своей записи: ${own.join(', ')}`] : []), ...(made.length ? [`    читает у создаваемой: ${made.join(', ')}`] : []),
    ...[...new Set(reads.filter(r => r.record === 'other').map(r => r.via))].map(via => `    читает ${via === 'item' ? 'у элемента списка (item)' : `по связи ${via}`}: ${reads.filter(r => r.record === 'other' && r.via === via).map(r => `${r.field} (${where(r)})`).join(', ')}`)];
}
const READ_AS: Record<string, string> = { status: 'исходный статус', call: 'вызов', copy: 'копия', link: 'связь' };
/** reads — и что операция читает помимо цели: нужно, когда цель — сама команда; у поля его места уже названы в uses. */
export function consequenceText(list: Consequence[], reads = true): string[] {
  return list.flatMap(c => [`  ${c.operation}${c.roles.length ? ` — роли: ${c.roles.join(', ')}` : ''}${c.location ? `  ${c.location.file}:${c.location.line}` : ''}`,
    ...c.uses.map(u => `    ${AS[u.as]}: ${u.address}${u.error ? ` → отказ ${u.error}` : ''}`),
    ...(c.transitions.length ? [`    переходы: ${c.transitions.map(t => (t.from.length ? `${t.from.join(', ')} → ${t.to === 'same' ? 'тот же статус' : t.to}` : `создание → ${t.to}`)).join('; ')}`] : []),
    ...c.unique?.map(u => `    не повторяется: ${u.aggregate}.${u.fields.join(' + ')} → отказ ${u.error}`) ?? [], ...(reads ? readText(c.reads ?? []) : []), ...(c.writes.length ? [`    пишет: ${c.writes.join(', ')}`] : []), ...(c.columns.length ? [`    колонки: ${c.columns.join(', ')}`] : []),
    ...(c.events.length ? [`    события: ${c.events.join(', ')}`] : []), ...c.limits.map(l => `    граница: ${l}`)]);
}

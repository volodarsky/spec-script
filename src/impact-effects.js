// Последствия для impact (план после 1.23, этап D): правила как узлы графа, где именно операция использует цель и что из
// этого следует — отказы, роли, переходы, записи, колонки, события; обратный путь — от колонки к полям.
// Где кончается анализ, сказано явно (limits): код impl/, внешние правила, SQL проекта, обработчики событий.
                                   
import { agentParams, createsOf, eachesOf } from './lib.js';
                                    
                                                   
import { exprSites } from './expr-sites.js';
                                                    
import { freeIdentifiers } from './dependencies.js';
import { siteAddresses } from './addresses.js';
import { ruleCall, relOrMany } from './cel-go.js';
import { branchEmissions } from './events.js';

                                                                                                 
// правило и поле могут называться одинаково: тогда у правила — полное имя
export const ruleNode = (ir    , type        , rule        ) => {
  const a = ir.aggregates[type];
  return Object.hasOwn(a.fields, rule) || Object.hasOwn(a.derived ?? {}, rule) ? `${type}.@rule.${rule}` : `${type}.${rule}`;
};
// поля, которые при создании записи заполняет сам сервис: номер по шаблону (@number)
export const numberedFields = (ir    , type        ) => Object.entries     (ir.aggregates[type].fields).filter(([, f]) => f.number).map(([k]) => k);
const names = (expr        )           => { try { return [...new Set(freeIdentifiers(expr).map(x => x.name))]; } catch { return []; } };
const operationOf = (site        ) => /^(\w+)\.(\w+)(?=[.#])/.exec(site);

// кому принадлежит место выражения
export function consumerOf(ir    , site        )                                                 {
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
export function ruleSites(ir    )                                      {
  const out                                      = [];
  for (const { site, expr } of exprSites(ir)) {
    const type = site.split('.')[0], rules = (ir.aggregates[type]       )?.rules;
    if (!rules || /\.@(rule|let)\./.test(site)) continue;
    const op = operationOf(site), c      = op && ir.aggregates[type].commands[op[2]];
    const written = (ir       ).checkWritten?.[site] ?? c?.letSrc?.[expr] ?? (ir       ).exprSrc?.[type]?.[expr] ?? expr;
    const found = new Set        (), seen = new Set        ();
    const walk = (e        ) => { for (const n of names(e)) {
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
export const ruleLinks = (ir    )                     => Object.entries     (ir.aggregates).flatMap(([type, a]) =>
  Object.entries     (a.rules ?? {}).flatMap(([outer, r]) => names(r.expr).filter(n => n !== outer && Object.hasOwn(a.rules, n))
    .map(inner => [ruleNode(ir, type, inner), ruleNode(ir, type, outer)]                    )));

// поле -> колонки; у списка — колонки его таблицы, у членства — колонка члена, у настраиваемых полей — ключ jsonb
export function fieldColumns(rel     )                        {
  const out = new Map                  ();
  const add = (field        , column        ) => { const xs = out.get(field) ?? []; if (!xs.includes(column)) xs.push(column); out.set(field, xs); };
  for (const t of rel.tables) {
    for (const c of t.columns) if (t.role === 'list' && t.field) add(`${t.aggregate}.${t.field}`, `${t.name}.${c.name}`);
      else if (c.path.length) add(`${t.aggregate}.${c.path[0]}`, `${t.name}.${c.name}`);
    for (const f of Object.keys(t.members?.fields ?? {})) add(`${t.aggregate}.${f}`, `${t.name}.${t.members .memberColumn}`);
    for (const k of t.jsonKeys?.keys ?? []) add(`${t.aggregate}.${k.path[0]}`, `${t.name}.${t.jsonKeys .column}`);
  }
  return out;
}

                                                                                                                                                                          
                           
                                                                                                       
                                                                                                                                                 
  

export function consequences(ir    , targets                                    , nodes             , resolved                , columns                        )                {
  const adr = siteAddresses(ir), used = new Map                     ();   // операция -> места
  const mark = (site        ) => { const c = consumerOf(ir, site); if (c) used.set(c.target, (used.get(c.target) ?? new Set()).add(site)); };
  for (const { site, rules } of ruleSites(ir)) if (rules.some(r => nodes.has(ruleNode(ir, site.split('.')[0], r)))) mark(site);
  for (const x of resolved) {
    if (x.owner.kind === 'let') continue;
    if (x.r.steps.some(st => st.kind !== 'relation' && nodes.has(`${st.owner}.${st.member}`))) mark(x.site);
  }
  const useOf = (site        , list                   )      => {
    const place = /^(\w+\.\w+#\d+|\w+\.(?:\w+\.)?@(?:guard|readGuard)#\d+)(.*)$/.exec(site), address = place ? `${adr.get(place[1]) ?? place[1]}${place[2] === '.when' ? '' : place[2]}` : site;
    const g = /@guard#(\d+)/.exec(site);
    const as            = g || site.includes('@readGuard') ? 'guard' : /#\d+\.when$/.test(site) && !/creates#|invokes(Each)?#/.test(site) ? 'branch'
      : site.includes('.creates#') ? 'create' : /\.invokes(Each)?#/.test(site) ? 'invoke' : site.includes('@eventField') ? 'event' : site.includes('@ensures') ? 'ensures'
      : site.endsWith('@filter') ? 'filter' : site.includes('@project') ? 'projection' : /@groupBy|\.total#/.test(site) ? 'summary' : 'value';
    return { address, as, ...(g ? { error: list?.[+g[1]]?.error } : {}) };
  };
  const seen = new Set        ();
  return targets.flatMap(({ target, kind })                => {
    if (!['command', 'view', 'read'].includes(kind) || seen.has(target)) return [];
    seen.add(target);
    const [type, name] = target.split('.'), a = ir.aggregates[type], c      = kind === 'command' ? a.commands[name] : kind === 'view' ? a.views[name] : undefined;
    const uses = [...used.get(target) ?? []].map(s => useOf(s, c?.guards));
    const base = { operation: target, uses, errors: [...new Set(uses.flatMap(u => (u.error ? [u.error] : [])))], roles: c?.actors ?? (a.read       )?.actors ?? [],
      transitions: [], writes: [], columns: [], events: [], limits: externalRules(ir, [...c?.guards ?? [], ...(c?.projection?.call ? [{ expr: c.projection.call }] : [])]), ...(ir.commandSources?.[target] ? { location: ir.commandSources[target].declaration } : {}) };
    if (kind !== 'command') return [{ ...base, kind: kind                    }];
    const writes = new Set        (), events = new Set        (), transitions = new Map                  ();
    if (c.factory) for (const f of ['id', ...numberedFields(ir, type)]) writes.add(`${type}.${f}`);
    for (const b of c.branches) {
      const to = b.to ?? (c.factory ? undefined : 'same');
      if (to) transitions.set(to, c.factory ? [] : c.from);
      if (b.to || c.factory) writes.add(`${type}.${a.stateField}`);
      for (const f of [...Object.keys(b.set ?? {}), ...createsOf(b).flatMap((x     ) => (x.backlink ? [x.backlink] : []))]) writes.add(`${type}.${f}`);
      for (const x of createsOf(b)         ) for (const f of ['id', ir.aggregates[x.aggregate].stateField, ...(x.link ? [x.link] : []), ...(x.copy ?? []), ...Object.keys(x.set ?? {}), ...numberedFields(ir, x.aggregate)]) writes.add(`${x.aggregate}.${f}`);
      for (const e of branchEmissions(type, b)) events.add(e.event);
    }
    const agent = agentParams(c), calls = [...new Set        (c.branches.flatMap((b     ) => [...b.invokes, ...eachesOf(b)].map((i     ) => `${relOrMany(a, c, i.relation)?.aggregate}.${i.command}`)))];
    return [{ ...base, kind: 'command', transitions: [...transitions].map(([to, from]) => ({ from, to })), writes: [...writes], events: [...events],
      columns: [...new Set([...writes].flatMap(f => columns?.get(f) ?? []))],
      limits: [...(agent.length ? [`параметры ${agent.join(', ')} обрабатывает код impl/: какие поля он меняет, модель не знает`] : []), ...base.limits,
        ...(calls.length ? [`записи и события вызванных команд — у них: ${calls.join(', ')}`] : [])] }];
  });
}
const externalRules = (ir    , guards       ) => [...new Set(guards.flatMap(g => { const r = ruleCall(ir, g.expr); return r ? [`${(ir       ).rules[r.name].result ? 'расчёт' : 'внешнее правило'} ${r.name} — код проекта`] : []; }))];

const AS                            = { guard: 'проверка', branch: 'условие ветки', value: 'значение', create: 'создание', invoke: 'вызов', event: 'событие', ensures: 'постусловие', filter: 'отбор', projection: 'строка ответа', summary: 'сводка' };
export function consequenceText(list               )           {
  return list.flatMap(c => [`  ${c.operation}${c.roles.length ? ` — роли: ${c.roles.join(', ')}` : ''}${c.location ? `  ${c.location.file}:${c.location.line}` : ''}`,
    ...c.uses.map(u => `    ${AS[u.as]}: ${u.address}${u.error ? ` → отказ ${u.error}` : ''}`),
    ...(c.transitions.length ? [`    переходы: ${c.transitions.map(t => (t.from.length ? `${t.from.join(', ')} → ${t.to === 'same' ? 'тот же статус' : t.to}` : `создание → ${t.to}`)).join('; ')}`] : []),
    ...(c.writes.length ? [`    пишет: ${c.writes.join(', ')}`] : []), ...(c.columns.length ? [`    колонки: ${c.columns.join(', ')}`] : []),
    ...(c.events.length ? [`    события: ${c.events.join(', ')}`] : []), ...c.limits.map(l => `    граница: ${l}`)]);
}

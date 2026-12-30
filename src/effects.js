// Что делает команда — один обход для инструментов (D2 плана 1.63): переходы, записи полей, созданные записи, события и вызовы,
// по веткам. Прямой эффект (path пуст) — самой команды; у вложенного path — вызовы, которыми до него дошли: Task.Report → Case.Note.
// Обход статический: возможные эффекты, а не то, что было в прогоне. Что меняет код impl/, модель не знает — by: 'impl'.
import { relOrMany } from './cel-go.js';
                                                   
import { branchEmissions } from './events.js';
import { agentParams, branchesOf, createsOf, eachesOf, transitionSources,         } from './lib.js';

/** Сколько раз: всегда, когда выбрана ветка; при условии (when); по разу на элемент списка. */
                                              
                  
                                                                                                                                   
                                                         
                                                                                                                     
                                                                                                                             
                                                                                                                
                                                       
                                                                                                                      

// поля, которые при создании записи заполняет сам сервис: номер по шаблону (@number)
export const numberedFields = (ir    , type        ) => Object.entries     (ir.aggregates[type].fields).filter(([, f]) => f.number).map(([k]) => k);

/** Эффекты самой команды, без вызванных. */
export function directEffects(ir    , op        )           {
  const [type, name] = op.split('.'), agg = ir.aggregates[type], cmd = agg.commands[name], from = transitionSources(cmd), agent = agentParams(cmd), out           = [];
  const points = ir.commandSources?.[op]?.branches;
  for (const [branch, b] of branchesOf(cmd).entries()) {
    const add = (x      , times        = 'once') => out.push({ ...x, command: op, branch, times, path: [], ...(points?.[branch] ? { location: points[branch] } : {}) });
    const write = (field        ) => add({ kind: 'write', aggregate: type, field });
    if (cmd.factory) for (const f of ['id', ...numberedFields(ir, type)]) write(f);
    if (b.to || !cmd.factory) add({ kind: 'transition', aggregate: type, from: cmd.factory ? [] : from, ...(b.to ? { to: b.to } : {}) });
    if (agg.stateField && (b.to || cmd.factory)) write(agg.stateField);
    for (const f of Object.keys(b.set ?? {})) write(f);
    for (const c of createsOf(b)) {
      const times        = c.items ? 'each' : c.when ? 'maybe' : 'once', other = ir.aggregates[c.aggregate];
      add({ kind: 'create', aggregate: c.aggregate, status: c.status }, times);
      const own = [...new Set(['id', other.stateField, c.link, ...(c.copy ?? []), ...Object.keys(c.set ?? {}), ...numberedFields(ir, c.aggregate)].filter((f)              => !!f))];
      for (const field of own) add({ kind: 'write', aggregate: c.aggregate, field, created: true }, times);
      // одноимённый параметр, которого модель не использует, записывает impl/ — если он вообще есть у этой команды
      if (!cmd.factory && agent.length) for (const field of Object.keys(cmd.params)) if (Object.hasOwn(other.fields, field) && !own.includes(field)) add({ kind: 'write', aggregate: c.aggregate, field, created: true, by: 'impl' }, times);
      if (c.backlink) add({ kind: 'write', aggregate: type, field: c.backlink }, times);
    }
    for (const e of branchEmissions(type, b)) {
      const by = e.created ? createsOf(b).filter(c => c.aggregate === e.about && (c.emits ?? []).includes(e.event)) : [];
      add({ kind: 'event', event: e.event, about: e.about, ...(e.created ? { created: true          } : {}) }, by.some(c => c.items) ? 'each' : by.length && by.every(c => c.when) ? 'maybe' : 'once');
    }
    if (cmd.delete) add({ kind: 'delete', aggregate: type });
    for (const [list, each] of [[b.invokes, false], [eachesOf(b), true]]         ) for (const i of list) {
      const rel = relOrMany(agg, cmd, i.relation);
      if (rel) add({ kind: 'call', target: `${rel.aggregate}.${i.command}`, relation: i.relation }, each ? 'each' : i.when ? 'maybe' : 'once');
    }
  }
  return out;
}

const more = (a       , b       )        => (a === 'each' || b === 'each' ? 'each' : a === 'maybe' || b === 'maybe' ? 'maybe' : 'once');
/** И вызванные команды: каждая — один раз на команду (круг вызовов не повторяется), path — кратчайший путь до неё. */
export function commandEffects(ir    , op        )           {
  const out           = [], seen = new Set([op]);
  let level                                                 = [{ op, path: [], times: 'once' }];
  while (level.length) {
    const next               = [];
    for (const at of level) for (const e of directEffects(ir, at.op)) {
      out.push({ ...e, path: at.path, times: more(at.times, e.times) });
      if (e.kind === 'call' && !seen.has(e.target)) { seen.add(e.target); next.push({ op: e.target, path: [...at.path, e.target], times: more(at.times, e.times) }); }
    }
    level = next;
  }
  return out;
}
/** Один вызов в пути: через какую связь, сколько раз; nth — который такой же вызов в одной ветке. */
                                                                                            
                                                                               
/** Все пути вызовов из команды, а не только кратчайшие: в ромбе одна и та же команда выполняется по каждому. Круг обрывается на команде, которая
 *  уже есть в пути; путей больше предела — limited, и сравнивать их нельзя. */
export function callRoutes(ir    , op        , limit = 200)                                                         {
  const routes          = []; let circle = false, level                                                           = [{ op, hops: [], key: '', times: 'once' }];
  const direct = new Map               (), hopsOf = (at        ) => direct.get(at) ?? direct.set(at, (() => {
    const out = new Map             (), count = new Map                ();
    for (const e of directEffects(ir, at)) if (e.kind === 'call') {
      const id = `${e.relation} ${e.target} ${e.times}`, n = (count.get(`${e.branch} ${id}`) ?? 0) + 1;
      count.set(`${e.branch} ${id}`, n); out.set(`${id} ${n}`, { from: at, to: e.target, relation: e.relation, times: e.times, nth: n });   // ветки исключают друг друга: одинаковый вызов — один
    }
    return [...out.values()];
  })()).get(at) ;
  while (level.length) {
    const next               = [];
    for (const at of level) for (const h of hopsOf(at.op)) {
      if (h.to === op || at.hops.some(x => x.to === h.to)) { circle = true; continue; }
      if (routes.length >= limit) return { routes, circle, limited: true };
      const r = { op: h.to, hops: [...at.hops, h], key: `${at.key}/${h.relation}:${h.to}:${h.times}:${h.nth}`, times: more(at.times, h.times) };
      routes.push({ key: r.key, parent: at.key, hops: r.hops, times: r.times }); next.push(r);
    }
    level = next;
  }
  return { routes, circle, limited: false };
}
export const allCommands = (ir    ) => Object.entries     (ir.aggregates).flatMap(([type, a]) => Object.keys(a.commands).map(c => `${type}.${c}`));
/** Событие → команды, которые пишут его сами: о своей записи или о созданной. */
export function eventSources(ir    )                        {
  const out = new Map                  (Object.keys(ir.events ?? {}).map(e => [e, []]));
  for (const op of allCommands(ir)) for (const e of directEffects(ir, op)) if (e.kind === 'event') { const l = out.get(e.event) ?? []; if (!l.includes(op)) l.push(op); out.set(e.event, l); }
  return out;
}

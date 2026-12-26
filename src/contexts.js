// Карта контекстов — политика проекта поверх плана, не часть исполняемого IR.
                                                           
                                       
                                   
                                                   
                                               
import { calendar } from './dependencies.js';
import { resolvedExpressions,                               } from './expr-scope.js';
                                     
import { branchEmissions } from './events.js';
import { relOrMany } from './cel-go.js';

const actions = ['ref', 'read', 'create', 'call']         ;
                                     
                                                                                                  
                                                     
             
                                                                                         
                                    
  

function ownership(ir    , contexts          ) {
  const owners = new Map                ();
  const object = (x         ) => x !== null && typeof x === 'object' && !Array.isArray(x);
  if (!object(contexts) || !Object.keys(contexts).length) throw new Error('contexts: нужна непустая карта именованных контекстов');
  for (const [name, spec] of Object.entries(contexts)) {
    const key = `contexts.${name}`;
    if (!name.trim() || !object(spec) || !Array.isArray(spec.aggregates) || !spec.aggregates.length)
      throw new Error(`${key}: нужен непустой массив aggregates`);
    for (const k of Object.keys(spec)) if (!['aggregates', 'allow'].includes(k)) throw new Error(`${key}.${k}: нет такой настройки`);
    for (const type of spec.aggregates) {
      if (typeof type !== 'string' || !Object.hasOwn(ir.aggregates, type)) throw new Error(`${key}: неизвестный агрегат «${type}»`);
      if (owners.has(type)) throw new Error(`${key}: ${type} уже указан в contexts.${owners.get(type)}`);
      owners.set(type, name);
    }
    if (spec.allow !== undefined && !object(spec.allow)) throw new Error(`${key}.allow: нужны контексты и списки действий`);
    for (const [to, list] of Object.entries(spec.allow ?? {})) {
      const path = `${key}.allow.${to}`;
      if (!Object.hasOwn(contexts, to)) throw new Error(`${path}: неизвестный контекст`);
      if (to === name) throw new Error(`${path}: внутри контекста разрешения не нужны`);
      if (!Array.isArray(list) || list.some(x => !actions.includes(x)) || new Set(list).size !== list.length)
        throw new Error(`${path}: нужен массив действий без повторов (${actions.join(', ')})`);
    }
  }
  const missing = Object.keys(ir.aggregates).filter(t => !owners.has(t));
  if (missing.length) throw new Error(`contexts: не задан контекст для ${missing.join(', ')}`);
  return owners;
}

// В CEL чтение self.visitId — своё поле, visit.status — загрузка Visit.
// Используем свободные имена с учётом локальных переменных map/exists.
function contextEdges(ir    , targets         , position                                                     ) {
  const edges = new Map              ();
  const emit = (edge      ) => {
    if (edge.source === edge.target) return;
    const key = JSON.stringify([edge.source, edge.action, edge.path, edge.branch]);
    if (!edges.has(key)) edges.set(key, edge);
  };
  // Чтения — по типизированному разбору (expr-scope.ts): у каждого имени известен вид (self, связь, item…),
  // у каждого обращения к связи — агрегат, у которого она, и куда ведёт. self.owner.name идёт по связям так же, как owner.name.
  // item — запись связи invokesEach: её чтения — в месте ветки, с именем связи в пути (only: 'item').
  const all = resolvedExpressions(ir);
  const aggregateOf = (t   )                     =>
    t.k === 'model' && Object.hasOwn(ir.aggregates, t.name) ? t.name : t.k === 'list' ? aggregateOf(t.of) : undefined;
  function reads(source        , operation        , list                , location              , command         ,
    only                   ) {
    for (const { r } of list) {
      if (ir.workCalendar && calendar.some(c => r.calls.has(c)))
        emit({ source, target: ir.workCalendar, action: 'read', path: [operation, '@workCalendar', ir.workCalendar], location, command });
      const label = (root        ) => root === 'item' && only ? only.item : root;
      const counted = (root        ) => {
        const symbol = r.roots.get(root)?.symbol;
        return only ? symbol === 'item' : symbol === 'self' || symbol === 'relation' || symbol === 'created';
      };
      for (const path of r.reads) {
        const [root, ...parts] = path.split('.');
        if (!counted(root)) continue;
        const { symbol, type } = r.roots.get(root) ;
        const owner = aggregateOf(type);
        if (!owner) continue;
        if (!parts.length) {
          if (symbol !== 'self' && symbol !== 'created') emit({ source, target: owner, action: 'read', path: [operation, label(root), owner], location, command });
          continue;
        }
        const step = r.steps.find(x => x.path === path);
        if (step?.kind !== 'relation') continue;
        const via = symbol === 'self' ? [operation, ...parts] : [operation, label(root), ...parts];
        emit({ source, target: step.target , action: 'read', path: [...via, step.target ], location, command });
      }
    }
  }
  const sites = (match                       ) => all.filter(x => match(x.owner));
  const publishers = new Map                     ();
  // Порядок обхода TypeSpec зависит в том числе от встречных ссылок.
  for (const source of Object.keys(ir.aggregates).sort()) {
    const agg = ir.aggregates[source];
    const model = targets.aggregates.get(source) ;
    const own = { ...agg.relations, ...agg.hasMany };
    for (const [field, def] of Object.entries(agg.fields)) {
      const type = def.type === 'list' ? def.of?.type : def.type;
      // Поле enum со ссылкой на системный справочник сохраняет тип enum.
      const target = type?.startsWith('ref:') ? type.slice(4)
        : Object.values(agg.relations ?? {}).find(r => r.field === field)?.aggregate;
      if (target) emit({ source, target, action: 'ref', path: [`${source}.${field}`, target],
        location: position(model.properties?.get(field) ?? model) });
    }
    reads(source, `${source}.read`, sites(o => o.aggregate === source && o.kind === 'read'), position(model));
    for (const [name, cmd] of Object.entries(agg.commands)) {
      const command = `${source}.${name}`, points = ir.commandSources?.[command];
      const location = points?.declaration ?? position(targets.commands.get(command) ?? model);
      reads(source, command, sites(o => o.aggregate === source && o.kind === 'command' && o.name === name), location, command);
      for (const [branch, b] of cmd.branches.entries()) {
        const at = points?.branches[branch] ?? location;
        for (const [i, cr] of b.creates.entries()) {
          emit({ source, command, branch, target: cr.aggregate, action: 'create', path: [command, cr.aggregate],
            location: points?.creates?.[i] ?? at });
          if (cr.items !== undefined) reads(source, command, sites(o => o.aggregate === source && o.kind === 'command' && o.name === name && o.branch === branch && o.create === i),
            at, command, { item: cr.items });
        }
        for (const inv of [...b.invokes, ...b.invokesEach]) {
          const rel = relOrMany(agg, cmd, inv.relation) ;
          emit({ source, command, branch, target: rel.aggregate, action: 'call', location: at,
            path: [command, inv.relation, `${rel.aggregate}.${inv.command}`] });
          if (b.invokesEach.includes(inv)) {
            // Обратная связь требует выборки записей даже без item в аргументах.
            if (rel.hasMany) emit({ source, command, target: rel.aggregate, action: 'read',
              path: [command, inv.relation, rel.aggregate], location: at });
            reads(source, command, sites(o => o.aggregate === source && o.kind === 'command' && o.name === name && o.branch === branch && o.invoke === inv.relation),
              at, command, { item: inv.relation });
          }
        }
        for (const { event, about } of branchEmissions(source, b)) {
          if (!publishers.has(event)) publishers.set(event, new Set());
          publishers.get(event) .add(about);
        }
      }
    }
    for (const [name, view] of Object.entries(agg.views ?? {})) {
      const operation = `${source}.${name}`, location = position(targets.views.get(operation) ?? model);
      // В guard видны связи входных параметров, в выборке — связи самой записи.
      reads(source, operation, sites(o => o.aggregate === source && o.kind === 'view' && o.name === name && o.part === 'guard'), location);
      reads(source, operation, sites(o => o.aggregate === source && o.kind === 'view' && o.name === name && o.part === 'record'), location);
      for (const { field, rel } of view.order) if (rel)
        emit({ source, target: rel.aggregate, action: 'read', path: [operation, field, rel.aggregate], location });
    }
  }
  for (const kind of ['notify', 'unnotify']         ) for (const [i, note] of (ir[kind] ?? []).entries()) {
    const target = targets.notifications.get(`${kind}#${i}`);
    for (const source of publishers.get(note.event) ?? []) {
      reads(source, `${note.event}.${kind}`, sites(o => o.kind === 'notify' && o.notify === kind && o.name === String(i)),
        target && position(target));
    }
  }
  return [...edges.values()];
}

export function checkContexts(ir    , targets         , contexts                      , report        ,
  position                                                     ) {
  let owners;
  try { owners = contexts === undefined ? undefined : ownership(ir, contexts); }
  catch (e) { report.error(e, 'profile', 'contexts.invalid', 'profile.yaml'); return; }
  const edges = contextEdges(ir, targets, position).flatMap(edge => {
    const from = owners?.get(edge.source), to = owners?.get(edge.target);
    if (owners && from === to) return [];
    const allow = from && contexts ? contexts[from].allow : undefined;
    const allowed = to ? !!allow && Object.hasOwn(allow, to) && allow[to].includes(edge.action) : undefined;
    const { action, path, location, command, branch } = edge;
    const prefix = location ? `${location.file}:${location.line}:${location.column}: ` : '';
    const text = `${from ? `${from} → ${to} ` : ''}[${action}] ${path.join(' → ')}`;
    if (allowed === false) {
      const message = `${text}: действие не разрешено в contexts.${from}.allow.${to}`;
      const d = { code: 'contexts.denied', source: 'model', severity: 'error', message, location, command, branch, from, to, action, path }         ;
      report.add(d, `✖ ${prefix}${message}`);
    } else if (report.command === 'contexts') report.log(`${prefix}${text}`);
    return [{ ...edge, from, to, allowed }];
  });
  return { configured: !!owners, aggregates: Object.keys(ir.aggregates).sort(), owners: owners && Object.fromEntries(owners), edges };
}

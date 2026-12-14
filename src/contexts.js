// Карта контекстов — политика проекта поверх плана, не часть исполняемого IR.
                                                           
                                       
                                   
                                                   
                                               
import { commandExpressions, dependencies, fieldPaths, invocationExpressions, notificationExpressions, viewExpressions,                  } from './dependencies.js';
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
                                                         
  // self — запись агрегата source (команда, правило чтения, выборка представления): путь
  // self.owner.name идёт по связям так же, как owner.name.
  function reads(source        , operation        , expr             , relations           ,
    location              , command         , itemRelation         , self = false) {
    if (ir.workCalendar && dependencies(expr).usesCalendar)
      emit({ source, target: ir.workCalendar, action: 'read', path: [operation, '@workCalendar', ir.workCalendar], location, command });
    for (const path of fieldPaths(expr)) {
      const [root, ...parts] = path.split('.');
      const own = self && root === 'self' && !Object.hasOwn(relations, 'self');
      let owner = own ? source : relations[root]?.aggregate;
      if (!owner) continue;
      const via = own ? [operation] : [operation, root === 'item' && itemRelation ? itemRelation : root];
      if (!own) emit({ source, target: owner, action: 'read', path: [...via, owner], location, command });
      for (const part of parts) {
        const agg = ir.aggregates[owner];
        if (agg.fields[part] || agg.derived?.[part]) break;
        const next = relOrMany(agg, undefined, part);
        if (!next) break;
        via.push(part);
        owner = next.aggregate;
        emit({ source, target: owner, action: 'read', path: [...via, owner], location, command });
      }
    }
  }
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
    reads(source, `${source}.read`, agg.read?.guards, own, position(model), undefined, undefined, true);
    for (const [name, cmd] of Object.entries(agg.commands)) {
      const command = `${source}.${name}`, points = ir.commandSources?.[command];
      const location = points?.declaration ?? position(targets.commands.get(command) ?? model);
      reads(source, command, commandExpressions(cmd), { ...(!cmd.factory && own), ...cmd.relations }, location, command, undefined, !cmd.factory);
      for (const [branch, b] of cmd.branches.entries()) {
        const at = points?.branches[branch] ?? location;
        for (const [i, cr] of b.creates.entries()) {
          emit({ source, command, branch, target: cr.aggregate, action: 'create', path: [command, cr.aggregate],
            location: points?.creates?.[i] ?? at });
        }
        for (const inv of [...b.invokes, ...b.invokesEach]) {
          const rel = relOrMany(agg, cmd, inv.relation) ;
          emit({ source, command, branch, target: rel.aggregate, action: 'call', location: at,
            path: [command, inv.relation, `${rel.aggregate}.${inv.command}`] });
          if (b.invokesEach.includes(inv)) {
            // Обратная связь требует выборки записей даже без item в аргументах.
            if (rel.hasMany) emit({ source, command, target: rel.aggregate, action: 'read',
              path: [command, inv.relation, rel.aggregate], location: at });
            reads(source, command, invocationExpressions(inv), { item: rel }, at, command, inv.relation, !cmd.factory);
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
      reads(source, operation, (view.guards ?? []).map(g => g.expr), view.relations ?? {}, location);
      reads(source, operation, viewExpressions({ ...view, guards: [] }), own, location, undefined, undefined, true);
      for (const { field, rel } of view.order) if (rel)
        emit({ source, target: rel.aggregate, action: 'read', path: [operation, field, rel.aggregate], location });
    }
  }
  for (const kind of ['notify', 'unnotify']         ) for (const [i, note] of (ir[kind] ?? []).entries()) {
    const target = targets.notifications.get(`${kind}#${i}`);
    for (const source of publishers.get(note.event) ?? []) {
      reads(source, `${note.event}.${kind}`, notificationExpressions(note), ir.eventRelations?.[note.event] ?? {},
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

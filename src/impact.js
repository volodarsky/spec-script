// Статический граф: от читаемого поля к потребителю, от записи к её автору,
// от вызываемой команды к вызывающей. Это возможное влияние, не трасса исполнения.
import { commandExpressions, fieldPaths, invocationExpressions, viewExpressions,                  } from './dependencies.js';
import { relOrMany } from './cel-go.js';
                                                  
                                                           
                                                   
import { InputError } from './diagnostics.js';

                                                                            
                                                                              

function graph(ir    ) {
  const edges = new Map                ();
  const add = (from        , edge      ) => {
    const list = edges.get(from) ?? [];
    if (!list.some(x => x.target === edge.target && x.via === edge.via)) list.push(edge);
    edges.set(from, list);
  };
  for (const [type, agg] of Object.entries(ir.aggregates)) {
    function consumer(target        , kind      , operation                 ) {
      const read = (field        ) => add(field, { target, kind, via: 'reads' });
      const write = (field        ) => add(field, { target, kind, via: 'writes' });
      const relation = (owner        , name        , root         ) => {
        const r = relOrMany(ir.aggregates[owner], root ? operation : undefined, name);
        if (r?.field) read(`${owner}.${r.field}`);
        if (r?.hasMany) read(`${r.aggregate}.${r.hasMany.field}`);
        return r?.aggregate;
      };
      // scope: связи операции (команда), только записи (выборка представления) или только параметров (@guard представления)
      function expressions(expr             , aliases = new Map                (), scope                                    = 'operation') {
        const params = (operation                    )?.relations ?? {};
        for (const path of fieldPaths(expr)) {
          const [root, ...steps] = path.split('.');
          let owner = scope === 'params' ? params[root]?.aggregate
            : root === 'self' ? type : aliases.get(root) ?? relation(type, root, scope === 'operation');
          for (const step of steps) {
            if (!owner) break;
            const a = ir.aggregates[owner];
            if (Object.hasOwn(a.fields, step) || Object.hasOwn(a.derived ?? {}, step)) {
              read(`${owner}.${step}`);
              break;
            }
            owner = relation(owner, step, false);
          }
        }
      }
      return { read, write, expressions, relation };
    }

    for (const [name, expr] of Object.entries(agg.derived ?? {}))
      consumer(`${type}.${name}`, 'derived').expressions(expr);
    for (const kind of ['invariant', 'check']         ) {
      for (const rule of (kind === 'invariant' ? agg.invariants : agg.checks) ?? [])
        consumer(`${type}.${kind}:${rule.id}`, kind).expressions(rule.expr);
    }
    if (agg.read?.guards) consumer(`${type}.read`, 'read').expressions(agg.read.guards);
    for (const [name, view] of Object.entries(agg.views)) {
      const { expressions, read } = consumer(`${type}.${name}`, 'view', view);
      expressions((view.guards ?? []).map(g => g.expr), undefined, 'params');
      expressions(viewExpressions({ ...view, guards: [] }), undefined, 'record');
      for (const { field, rel } of view.order) {
        if (rel) {
          read(`${type}.${rel.field}`);
          read(`${rel.aggregate}.${rel.target}`);
        } else read(`${type}.${field}`);
      }
      for (const key of [...(view.summary?.keys ?? []), ...(view.summary?.totals ?? [])])
        if (key.field) read(`${type}.${key.field}`);
      for (const field of view.sortable ?? []) read(`${type}.${field}`);
    }
    for (const [name, cmd] of Object.entries(agg.commands)) {
      const target = `${type}.${name}`;
      const { expressions, read, write, relation } = consumer(target, 'command', cmd);
      expressions(commandExpressions(cmd));
      if (!cmd.factory) read(`${type}.${agg.stateField}`);
      else write(`${type}.id`);
      for (const b of cmd.branches) {
        if (b.to || cmd.factory) write(`${type}.${agg.stateField}`);
        for (const k of Object.keys(b.set ?? {})) write(`${type}.${k}`);
        for (const inv of [...b.invokes, ...b.invokesEach]) {
          const owner = relation(type, inv.relation, true);
          if (!owner) continue;
          add(`${owner}.${inv.command}`, { target, kind: 'command', via: 'calls' });
          if (b.invokesEach.includes(inv)) expressions(invocationExpressions(inv), new Map([['item', owner]]));
        }
        const created = new Map                ();
        for (const cr of b.creates) {
          const other = ir.aggregates[cr.aggregate];
          if (created.size) expressions([cr.when, cr.id, ...Object.values(cr.set ?? {})], created);
          if (cr.as) created.set(cr.as, cr.aggregate);
          for (const k of cr.copy ?? []) read(`${type}.${k}`);
          const copiedParams = cmd.factory ? [] : Object.keys(cmd.params).filter(k => Object.hasOwn(other.fields, k));
          for (const k of ['id', other.stateField, cr.link, ...(cr.copy ?? []), ...copiedParams, ...Object.keys(cr.set ?? {})])
            if (k) write(`${cr.aggregate}.${k}`);
          if (cr.backlink) {
            if (agg.fields[cr.backlink].type === 'list') read(`${type}.${cr.backlink}`);
            write(`${type}.${cr.backlink}`);
          }
        }
      }
    }
  }
  return edges;
}

// Изменение вложенной команды может затронуть сценарий вызывающей,
// даже если саму вложенную команду сценарии напрямую не вызывают.
export function relatedCommands(ir    , changed          , examples          , base     = ir) {
  if (!changed.length) return [];
  const edges = graph(ir);
  const paths = new Map(changed.map(name => [name, [name]]));
  for (const [name, path] of paths) {
    for (const e of edges.get(name) ?? []) if (e.via === 'calls' && !paths.has(e.target))
      paths.set(e.target, [...path, e.target]);
  }
  return [...paths].map(([command, path]) => {
    const [type, name] = command.split('.');
    const actors = (model    ) => model.aggregates[type]?.commands[name]?.actors ?? [];
    return { command, path, actors: [...new Set([...actors(base), ...actors(ir)])], scenarios: examples.get(command) ?? [] };
  });
}

export function impact(ir    , field        , examples          ) {
  const [type, key] = field.split('.'), a = ir.aggregates[type];
  if (!a || !(Object.hasOwn(a.fields ?? {}, key) || Object.hasOwn(a.derived ?? {}, key)))
    throw new InputError({ code: 'impact.target', source: 'review', severity: 'error', message: `нет поля ${field}` });
  const edges = graph(ir);
  const queue = [{ name: field, path: [field] }];
  const seen = new Set([field]);
  const affected = new Map          
                                                                   
                                                 
    ();
  for (const { name, path } of queue) for (const edge of edges.get(name) ?? []) {
    const next = [...path, edge.target];
    const key = next.join(' → ');
    const previous = affected.get(key);
    if (previous) previous.via.push(edge.via);
    else affected.set(key, { ...edge, via: [edge.via], path: next, scenarios: examples.get(edge.target) ?? [],
      location: ir.commandSources?.[edge.target]?.declaration });
    if (seen.has(edge.target)) continue;
    seen.add(edge.target);
    queue.push({ name: edge.target, path: next });
  }
  return { field, affected: [...affected.values()] };
}

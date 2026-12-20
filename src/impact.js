// Статический граф: от читаемого поля к потребителю, от записи к её автору,
// от вызываемой команды к вызывающей. Это возможное влияние, не трасса исполнения.
import { resolvedExpressions,                               } from './expr-scope.js';
import { relOrMany } from './cel-go.js';
                                                  
                                                           
                                                   
import { InputError } from './diagnostics.js';

                                                                            
                                                                              

function graph(ir    ) {
  const edges = new Map                ();
  const add = (from        , edge      ) => {
    const list = edges.get(from) ?? [];
    if (!list.some(x => x.target === edge.target && x.via === edge.via)) list.push(edge);
    edges.set(from, list);
  };
  const all = resolvedExpressions(ir);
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
      // Чтения — по типизированному разбору (expr-scope.ts): корень-связь читает своё поле-ссылку,
      // обращение к члену агрегата — сам член (поле, @derived) или связь (её поле-ссылку), у того агрегата, у которого он.
      // Связи параметров @guard представления — не поля агрегата: читается только то, что за ними.
      // created: только обращения через созданных раньше в ветке (as) — их учитывают по ходу creates, после записей предыдущих
      function expressions(list                , created = false) {
        for (const { r, owner: o } of list) {
          if (!created) for (const [root, { symbol }] of r.roots)
            if (symbol === 'relation' && !(o.kind === 'view' && o.part === 'guard')) relation(type, root, o.kind === 'command');
          for (const st of r.steps) {
            if ((r.roots.get(st.path.split('.')[0])?.symbol === 'created') !== created) continue;
            if (st.kind === 'relation') relation(st.owner, st.member, false);
            else read(`${st.owner}.${st.member}`);
          }
        }
      }
      return { read, write, expressions, relation };
    }

    const sites = (match                       ) => all.filter(x => x.owner.aggregate === type && match(x.owner));
    for (const name of Object.keys(agg.derived ?? {}))
      consumer(`${type}.${name}`, 'derived').expressions(sites(o => o.kind === 'derived' && o.name === name));
    for (const kind of ['invariant', 'check']         ) {
      for (const rule of (kind === 'invariant' ? agg.invariants : agg.checks) ?? [])
        consumer(`${type}.${kind}:${rule.id}`, kind).expressions(sites(o => o.kind === kind && o.name === rule.id));
    }
    if (agg.read?.guards) consumer(`${type}.read`, 'read').expressions(sites(o => o.kind === 'read'));
    for (const [name, view] of Object.entries(agg.views)) {
      const { expressions, read } = consumer(`${type}.${name}`, 'view', view);
      expressions(sites(o => o.kind === 'view' && o.name === name && o.part === 'guard'));
      expressions(sites(o => o.kind === 'view' && o.name === name && o.part === 'record'));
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
      expressions(sites(o => o.kind === 'command' && o.name === name));
      // постусловия (@ensures) — тоже потребители: читают запись до и после команды (связей в них нет)
      expressions(sites(o => o.kind === 'ensures' && o.name .startsWith(`${name}.`)));
      if (!cmd.factory) read(`${type}.${agg.stateField}`);
      else write(`${type}.id`);
      for (const [bi, b] of cmd.branches.entries()) {
        if (b.to || cmd.factory) write(`${type}.${agg.stateField}`);
        for (const k of Object.keys(b.set ?? {})) write(`${type}.${k}`);
        for (const inv of [...b.invokes, ...b.invokesEach]) {
          const owner = relation(type, inv.relation, true);
          if (!owner) continue;
          add(`${owner}.${inv.command}`, { target, kind: 'command', via: 'calls' });
        }
        for (const [ci, cr] of b.creates.entries()) {
          const other = ir.aggregates[cr.aggregate];
          expressions(sites(o => o.kind === 'command' && o.name === name && o.branch === bi && o.create === ci), true);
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

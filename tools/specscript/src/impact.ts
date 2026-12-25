// Статический граф: от читаемого поля к потребителю, от записи к её автору,
// от вызываемой команды к вызывающей. Это возможное влияние, не трасса исполнения.
import { resolvedExpressions, type Owner, type ResolvedExpr } from './expr-scope.ts';
import { relOrMany } from './cel-go.ts';
import type { IR, Command, View } from './lib.ts';
import type { Example, Examples } from './review-model.ts';
import type { SourcePoint } from './command-ir.ts';
import { InputError } from './diagnostics.ts';
import type { Rel } from './rel.ts';
import type { Consumer } from './events-contract.ts';
import type { Handler } from './handlers.ts';
import { consequences, consumerOf, fieldColumns, numberedFields, ruleLinks, ruleNode, ruleSites } from './impact-effects.ts';

type Kind = 'command' | 'derived' | 'invariant' | 'check' | 'view' | 'read' | 'index' | 'rule';
type Edge = { target: string; kind: Kind; via: 'reads' | 'writes' | 'calls' };

export function graph(ir: IR) {
  const edges = new Map<string, Edge[]>();
  const add = (from: string, edge: Edge) => {
    const list = edges.get(from) ?? [];
    if (!list.some(x => x.target === edge.target && x.via === edge.via)) list.push(edge);
    edges.set(from, list);
  };
  const all = resolvedExpressions(ir);
  for (const [type, agg] of Object.entries(ir.aggregates)) {
    function consumer(target: string, kind: Kind, operation?: Command | View) {
      const read = (field: string) => add(field, { target, kind, via: 'reads' });
      const write = (field: string) => add(field, { target, kind, via: 'writes' });
      const relation = (owner: string, name: string, root: boolean) => {
        const r = relOrMany(ir.aggregates[owner], root ? operation : undefined, name);
        if (r?.field) read(`${owner}.${r.field}`);
        if (r?.hasMany) read(`${r.aggregate}.${r.hasMany.field}`);
        return r?.aggregate;
      };
      // Чтения — по типизированному разбору (expr-scope.ts): корень-связь читает своё поле-ссылку,
      // обращение к члену агрегата — сам член (поле, @derived) или связь (её поле-ссылку), у того агрегата, у которого он.
      // Связи параметров @guard представления — не поля агрегата: читается только то, что за ними.
      // created: только обращения через созданных раньше в ветке (as) — их учитывают по ходу creates, после записей предыдущих
      function expressions(list: ResolvedExpr[], created = false) {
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

    const sites = (match: (o: Owner) => boolean) => all.filter(x => x.owner.aggregate === type && match(x.owner));
    for (const name of Object.keys(agg.derived ?? {}))
      consumer(`${type}.${name}`, 'derived').expressions(sites(o => o.kind === 'derived' && o.name === name));
    for (const kind of ['invariant', 'check'] as const) {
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
      expressions(sites(o => o.kind === 'ensures' && o.name!.startsWith(`${name}.`)));
      if (!cmd.factory) read(`${type}.${agg.stateField}`);
      else for (const f of ['id', ...numberedFields(ir, type)]) write(`${type}.${f}`);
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
          for (const k of ['id', other.stateField, cr.link, ...(cr.copy ?? []), ...copiedParams, ...Object.keys(cr.set ?? {}), ...numberedFields(ir, cr.aggregate)])
            if (k) write(`${cr.aggregate}.${k}`);
          if (cr.backlink) {
            if (agg.fields[cr.backlink].type === 'list') read(`${type}.${cr.backlink}`);
            write(`${type}.${cr.backlink}`);
          }
        }
      }
    }
  }
  // правило — от него к выражениям, записанным через него, и к правилам, в которые оно входит
  for (const [inner, outer] of ruleLinks(ir)) add(inner, { target: outer, kind: 'rule', via: 'reads' });
  for (const { site, rules } of ruleSites(ir)) {
    const c = consumerOf(ir, site);
    if (c) for (const r of rules) add(ruleNode(ir, site.split('.')[0], r), { ...c, via: 'reads' });
  }
  return edges;
}

// Изменение вложенной команды может затронуть сценарий вызывающей,
// даже если саму вложенную команду сценарии напрямую не вызывают.
export function relatedCommands(ir: IR, changed: string[], examples: Examples, base: IR = ir) {
  if (!changed.length) return [];
  const edges = graph(ir);
  const paths = new Map(changed.map(name => [name, [name]]));
  for (const [name, path] of paths) {
    for (const e of edges.get(name) ?? []) if (e.via === 'calls' && !paths.has(e.target))
      paths.set(e.target, [...path, e.target]);
  }
  return [...paths].map(([command, path]) => {
    const [type, name] = command.split('.');
    const actors = (model: IR) => model.aggregates[type]?.commands[name]?.actors ?? [];
    return { command, path, actors: [...new Set([...actors(base), ...actors(ir)])], scenarios: examples.get(command) ?? [] };
  });
}

// Всё, до чего ведут связи от начальных узлов; начало — путь, его последний узел — откуда идём. Граф строит вызывающий: он один на модель.
export function affectedBy(ir: IR, edges: ReturnType<typeof graph>, starts: string[][], examples: Examples = new Map()) {
  const queue = starts.map(path => ({ name: path.at(-1)!, path }));
  const seen = new Set(queue.map(x => x.name));
  const affected = new Map<string, {
    target: string; kind: Kind; via: Edge['via'][]; path: string[];
    scenarios: Example[]; location?: SourcePoint;
  }>();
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
  return { list: [...affected.values()], seen };
}

export type ImpactTarget = 'field' | 'rule' | 'command' | 'column';
// Цель: поле или @derived, правило (@rule), команда, колонка таблицы (table.column — обратный путь к полям).
export function impact(ir: IR, name: string, examples: Examples, rel?: Rel, handlers: Handler[] = [], taken: Consumer[] = []) {
  const [type, key] = name.split('.'), a = ir.aggregates[type], columns = rel && fieldColumns(rel);
  const fail = (message: string): never => { throw new InputError({ code: 'impact.target', source: 'review', severity: 'error', message }); };
  let kind: ImpactTarget, starts: string[];
  if (a) {
    if (Object.hasOwn(a.fields ?? {}, key) || Object.hasOwn(a.derived ?? {}, key)) { kind = 'field'; starts = [name]; }
    else if (Object.hasOwn((a as any).rules ?? {}, key)) { kind = 'rule'; starts = [name]; }
    else if (Object.hasOwn(a.commands, key)) { kind = 'command'; starts = [name]; }
    else return fail(`нет поля, правила или команды ${name}`);
  } else {
    if (!rel?.tables.some(x => x.name === type)) return fail(`нет поля ${name}: такого агрегата нет${rel ? ' и таблицы' : ''}`);
    starts = [...columns!].filter(([, cs]) => cs.includes(name)).map(([f]) => f);
    if (!starts.length) return fail(`у таблицы ${type} нет колонки ${key}, за которой стоит поле модели (служебные колонки — version, ключи частей — полям не соответствуют)`);
    kind = 'column';
  }
  const edges = graph(ir);
  const { list, seen } = affectedBy(ir, edges, starts.map(f => (kind === 'column' ? [name, f] : [f])), examples);
  const operations = consequences(ir, [...(kind === 'command' ? [{ target: name, kind: 'command' }] : []), ...list], seen, resolvedExpressions(ir), columns);
  // обработчик относится к делу, если отвечает на операцию или её событие либо меняет одно из затронутых полей
  const events = [...new Set(operations.flatMap(o => o.events))], names = new Set([...events, ...operations.map(o => o.operation)]);
  const related = handlers.filter(h => names.has(h.on) || h.changes?.some(c => seen.has(c)) || h.calls?.some(c => names.has(c)));
  const sql = Object.keys(rel?.sql ?? {}), silent = events.filter(e => !handlers.some(h => h.on === e));
  const limits = [...(sql.length ? [`SQL проекта не разобран: ${sql.join(', ')}`] : []), ...(silent.length ? [`обработчики событий не описаны (handlers в profile.yaml): ${silent.join(', ')}`] : [])];
  return { field: name, target: kind, ...(kind === 'column' ? { fields: starts } : {}), affected: list, operations, handlers: related,
    consumers: taken.filter(c => names.has(`${c.aggregate}.${c.command}`)), limits };
}

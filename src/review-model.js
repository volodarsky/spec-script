import { isDeepStrictEqual } from 'node:util';
import { agentParams, decide, ownerOf, viewOwnerOf,         } from './lib.js';
                                                           
                                                  
import { scAnchor } from './scenario-names.js';
import { celText } from './cel-text.js';
import { InputError } from './diagnostics.js';

                                                                                         
                                              

export function examplesByOperation(ir    , files                   ) {
  const index           = new Map();
  for (const file of files) for (const [i, sc] of file.scenarios.entries()) {
    const operation = sc.when ? `${ownerOf(ir, sc.when.command)}.${sc.when.command}`
      : sc.query ? `${viewOwnerOf(ir, sc.query.view)}.${sc.query.view}` : `${sc.read.type}.read`;
    const list = index.get(operation) ?? [];
    list.push({ id: sc.id, title: sc.title, location: file.points[i], link: `out/scenarios.md#${scAnchor(sc.id)}` });
    index.set(operation, list);
  }
  return index;
}

// Списки эффектов упорядочены. Вынести можно общий префикс, но не
// произвольное пересечение: иначе восстановить порядок уже нельзя.
function prefix   (lists       ) {
  const first = lists[0];
  let length = 0;
  while (length < first.length && lists.every(xs => isDeepStrictEqual(xs[length], first[length]))) length++;
  return first.slice(0, length);
}

function splitEffects(branches          ) {
  const set = Object.fromEntries(Object.entries(branches[0].set ?? {})
    .filter(([k, v]) => branches.every(b => b.set?.[k] === v)));
  const common = {
    set, invokes: prefix(branches.map(b => b.invokes)), invokesEach: prefix(branches.map(b => b.invokesEach)),
    creates: prefix(branches.map(b => b.creates)), emits: prefix(branches.map(b => b.emits)),
  };
  const choices = branches.map(b => ({
    when: b.when, to: b.to,
    set: Object.fromEntries(Object.entries(b.set ?? {}).filter(([k]) => !Object.hasOwn(set, k))),
    invokes: b.invokes.slice(common.invokes.length), invokesEach: b.invokesEach.slice(common.invokesEach.length),
    creates: b.creates.slice(common.creates.length), emits: b.emits.slice(common.emits.length),
  }));
  return { common, branches: choices };
}

export function explain(ir    , key        , examples          ) {
  const [type, name] = key.split('.');
  const a = ir.aggregates[type], c = a?.commands?.[name];
  if (!c || !Object.hasOwn(a.commands, name))
    throw new InputError({ code: 'explain.target', source: 'review', severity: 'error', message: `нет команды ${key}`, command: key });
  const states = a.fields[a.stateField].values ?? [];
  const decisions = c.factory ? [] : states.map(state => ({ state, ...decide(a, state, name) }));
  return {
    command: key, label: ir.labels?.[key], description: ir.docs?.[key], source: ir.commandSources?.[key],
    actors: c.actors, params: c.params, from: c.from, factory: c.factory, decisions, guards: c.guards ?? [],
    ...splitEffects(c.branches), agentParams: agentParams(c), scenarios: examples.get(key) ?? [],
  };
}

export const where = (p              ) => p ? `${p.file}:${p.line}:${p.column}` : '';
export const exampleText = (sc         ) => `${sc.id} — ${sc.title} (${where(sc.location)}, ${sc.link})`;

export function explainText(x                            , ir    ) {
  const [agg, cmd] = x.command.split('.');
  const expr = (e        ) => celText(e, { ir, agg, cmd, raw: true });
  const label = (key        , name        ) => ir.labels?.[key] ? `${ir.labels[key]} (${name})` : name;
  const lines = [`${x.command}${x.label ? ` — ${x.label}` : ''}  ${where(x.source?.declaration)}`];
  if (x.description) lines.push(x.description);
  lines.push(`Роли: ${x.actors.join(', ')}`, x.factory ? `Создание${x.factory.id ? `: id = ${x.factory.id}` : ''}` : `Из состояний: ${x.from.join(', ')}`);
  for (const d of x.decisions) {
    if (d.kind !== 'transition') lines.push(`  ${d.state} → ${d.kind === 'undecided' ? 'не решено' : `отказ ${d.error}`}`);
  }
  if (x.guards.length) lines.push('Проверки по порядку (если условие ложно — отказ):');
  x.guards.forEach((g, i) => lines.push(`  ${i + 1}. ${expr(g.expr)} → ${label(g.error, g.error)}`));
  const effects = (b        ) => {
    const result = Object.entries(b.set ?? {}).map(([k, v]) => `  ${label(`${agg}.${k}`, k)} = ${expr(v)}`);
    for (const inv of b.invokes) result.push(`  Вызвать ${inv.relation}.${inv.command} ${JSON.stringify(inv.args ?? {})}${inv.when ? ` если ${inv.when}` : ''}`);
    for (const inv of b.invokesEach) result.push(`  Для каждого ${inv.relation}: ${inv.command} ${JSON.stringify(inv.args ?? {})}${inv.when ? ` если ${inv.when}` : ''}`);
    for (const cr of b.creates) {
      const { aggregate, status, when, ...details } = cr;
      result.push(`  Создать ${aggregate} → ${status}${when ? ` если ${when}` : ''} ${JSON.stringify(details)}`);
    }
    if (b.emits.length) result.push(`  События: ${b.emits.join(', ')}`);
    return result;
  };
  const common = effects(x.common);
  if (common.length) lines.push('Общие эффекты при успехе:', ...common);
  lines.push('Ветки по порядку:');
  x.branches.forEach((b, i) => {
    lines.push(`  ${i + 1}. ${b.when ? expr(b.when) : i ? 'иначе' : 'всегда'} → ${b.to ?? 'статус сохраняется'}  ${where(x.source?.branches[i])}`.trimEnd());
    lines.push(...effects(b).map(line => `  ${line}`));
  });
  const evSet = Object.entries                        ((ir.aggregates[agg]?.commands[cmd]       )?.eventSet ?? {});
  if (evSet.length) lines.push('Поля событий (по состоянию до команды):',
    ...evSet.flatMap(([e, fs]) => Object.entries(fs).map(([f, v]) => `  ${e}.${f} = ${expr(v)}`)));
  if (x.agentParams.length) lines.push(`Параметры для impl/: ${x.agentParams.join(', ')}`);
  lines.push(`Сценарии (${x.scenarios.length}):`, ...x.scenarios.map(sc => `  ${exampleText(sc)}`));
  return lines;
}

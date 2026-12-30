import { isDeepStrictEqual } from 'node:util';
import { eventFieldSources } from './events.js';
import { commandLets, commandEnsures } from './lets.js';
import { agentParams, decide, ownerOf, viewOwnerOf,         } from './lib.js';
                                                                    
                                                  
import { scAnchor } from './scenario-names.js';
import { celText } from './cel-text.js';
import { InputError } from './diagnostics.js';
import { operation, operationText } from './operation.js';
                                                          

// step — шаг многошагового (D13); guarantees — явные гарантии сценария (F02): then.unchanged и eventsInOrder
                                                                                                                               

// гарантии сценария или шага кратко: «не меняется Invoice 1: total, number», «остальные записи не меняются», «события по порядку: A → B»
export function guaranteesOf(then     )           {
  if (!then || 'error' in then) return [];
  const out           = (then.unchanged?.records ?? []).map((r     ) =>
    `не меняется ${r.type}${r.id !== undefined ? ' ' + r.id : ''}: ${r.fields === 'all' ? 'вся запись' : r.fields.join(', ')}`);
  if (then.unchanged?.others) out.push('остальные записи не меняются');
  if (then.eventsInOrder) out.push(`события по порядку: ${then.events.map((e     ) => e.name).join(' → ')}`);
  return out;
}
const withGuarantees = (then     ) => { const g = guaranteesOf(then); return g.length ? { guarantees: g } : {}; };
                                              

export function examplesByOperation(ir    , files                   ) {
  const index           = new Map();
  for (const file of files) for (const [i, sc] of file.scenarios.entries()) {
    const operation = sc.when ? `${ownerOf(ir, sc.when.command)}.${sc.when.command}`
      : sc.query ? `${viewOwnerOf(ir, sc.query.view)}.${sc.query.view}` : `${sc.read.type}.read`;
    const list = index.get(operation) ?? [];
    list.push({ id: sc.id, title: sc.title, location: file.points[i], link: `out/scenarios.md#${scAnchor(sc.id)}`, ...withGuarantees(sc.then) });
    index.set(operation, list);
  }
  // шаги многошаговых: пример операции шага — сценарий с номером шага
  for (const file of files) for (const [k, f] of (file.flows ?? []).entries()) for (const [n, st] of f.steps.entries()) {
    const operation = st.when ? `${ownerOf(ir, st.when.command)}.${st.when.command}`
      : st.query ? `${viewOwnerOf(ir, st.query.view)}.${st.query.view}` : `${st.read .type}.read`;
    const list = index.get(operation) ?? [];
    list.push({ id: f.id, title: f.title, location: file.flowPoints [k], link: `out/scenarios.md#${scAnchor(f.id)}.${n + 1}`, step: n + 1, ...withGuarantees(st.then) });   // якорь шага (книга)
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

export function explain(ir    , key        , examples          , checks                  ) {
  const [type, name] = key.split('.');
  const a = ir.aggregates[type], c = a?.commands?.[name];
  if (!c || !Object.hasOwn(a.commands, name))
    throw new InputError({ code: 'explain.target', source: 'review', severity: 'error', message: `нет команды ${key}`, command: key });
  const states = a.fields[a.stateField].values ?? [];
  const decisions = c.factory ? [] : states.map(state => ({ state, ...decide(a, state, name) }));
  return {
    command: key, label: ir.labels?.[key], description: ir.docs?.[key], source: ir.commandSources?.[key],
    actors: c.actors, params: c.params, from: c.from, factory: c.factory, ...(c.timer ? { timer: c.timerRun ?? {} } : {}), ...(c.hold ? { hold: c.hold } : {}), ...(c.delete ? { delete: c.delete } : {}), decisions, guards: c.guards ?? [],
    lets: commandLets(ir, type, name), ensures: commandEnsures(ir, type, name), ...splitEffects(c.branches), eventFields: eventFieldSources(ir, type, name), agentParams: agentParams(c), operation: operation(ir, key), scenarios: examples.get(key) ?? [],
    // explain --checks: проверки команды по порядку (как guards) — проходы и отказы по сценариям
    ...(checks ? { checks: checks.filter(k => k.aggregate === type && k.command === name) } : {}),
  };
}

export const where = (p              ) => p ? `${p.file}:${p.line}:${p.column}` : '';
export const exampleName = (sc                               ) => sc.step === undefined ? sc.id : `${sc.id} (шаг ${sc.step})`;
export const exampleText = (sc         ) => `${exampleName(sc)} — ${sc.title} (${where(sc.location)}, ${sc.link})` +
  (sc.guarantees ? `; гарантии: ${sc.guarantees.join('; ')}` : '');

const EVERY                         = { minute: 'каждую минуту', hour: 'каждый час', day: 'каждый день' };
export function explainText(x                            , ir    ) {
  const [agg, cmd] = x.command.split('.');
  const expr = (e        ) => celText(e, { ir, agg, cmd, raw: true });
  const label = (key        , name        ) => ir.labels?.[key] ? `${ir.labels[key]} (${name})` : name;
  const lines = [`${x.command}${x.label ? ` — ${x.label}` : ''}  ${where(x.source?.declaration)}`];
  if (x.description) lines.push(x.description);
  lines.push(`Роли: ${x.actors.join(', ')}`, x.factory ? `Создание${x.factory.id ? `: id = ${x.factory.id}` : ''}` : `Из состояний: ${x.from.join(', ')}`);
  for (const d of x.decisions) {
    if (d.kind !== 'transition') lines.push(`  ${d.state} → ${d.kind === 'undecided' ? 'не решено' : `отказ ${d.error}${d.kind === 'otherwise' ? ' (по умолчанию)' : ''}`}`);
  }
  const run                                                        = x.timer;   // без настроек — запуск пишет код проекта
  if (run) lines.push(run.view ? `Запускает таймер: записи из выборки ${run.view}, ${EVERY[run.every ]}${run.at ? ` в ${run.at}` : ''}` : 'Запускает таймер: расписание — в коде проекта');
  if (x.hold) lines.push(`До конца команды не меняются (@hold): ${x.hold.join(', ')}`);
  if (x.delete) lines.push(`${x.delete.mode === 'hard' ? 'Стирает запись из базы' : 'Удаляет запись'}${x.delete.inUse ? `; если на неё ссылаются другие — отказ ${x.delete.inUse}` : ''}`);
  // значения (@let): в проверках и эффектах ниже — по названию
  if (x.lets.length) lines.push('Расчёт (по состоянию до команды):',
    ...x.lets.map(l => `  ${l.label} (${l.name}) = ${celText(l.written, { ir, agg, cmd, raw: true, def: true })}  ${where(l.location)}`.trimEnd()));
  if (x.guards.length) lines.push('Проверки по порядку (если условие ложно — отказ):');
  x.guards.forEach((g, i) => {
    lines.push(`  ${i + 1}. ${expr(g.expr)} → ${label(g.error, g.error)}${g.first ? ' (до статуса)' : ''}`);
    const k = x.checks?.[i];
    if (k) lines.push(`     ${!k.passed.length && !k.refused.length ? 'не достигнута ни одним сценарием'
      : `проход ${k.passed.length}; отказ: ${k.refused.length ? k.refused.join(', ') : 'нет примера'}`}  ${where(k.location)}`.trimEnd());
  });
  const effects = (b        ) => {
    const result = Object.entries(b.set ?? {}).map(([k, v]) => `  ${label(`${agg}.${k}`, k)} = ${expr(v)}`);
    for (const inv of b.invokes) result.push(`  Вызвать ${inv.relation}.${inv.command} ${JSON.stringify(inv.args ?? {})}${inv.when ? ` если ${inv.when}` : ''}`);
    for (const inv of b.invokesEach) result.push(`  Для каждого ${inv.relation}: ${inv.command} ${JSON.stringify(inv.args ?? {})}${inv.when ? ` если ${inv.when}` : ''}`);
    for (const cr of b.creates) {
      const { aggregate, status, when, items, ...details } = cr;
      result.push(`  ${items === undefined ? 'Создать' : `Для каждого из ${items} создать`} ${aggregate} → ${status}${when ? ` если ${when}` : ''} ${JSON.stringify(details)}`);
    }
    if (b.emits.length) result.push(`  События: ${b.emits.join(', ')}`);
    return result;
  };
  const common = effects(x.common);
  if (common.length) lines.push('Общие эффекты при успехе:', ...common);
  lines.push('Ветки по порядку:');
  x.branches.forEach((b, i) => {
    lines.push(`  ${i + 1}. ${b.when ? expr(b.when) : i ? 'иначе' : 'всегда'} → ${b.to ?? (x.delete ? 'записи больше нет' : 'статус сохраняется')}  ${where(x.source?.branches[i])}`.trimEnd());
    lines.push(...effects(b).map(line => `  ${line}`));
  });
  // поля событий — та же структура, что в JSON (eventFields): одинаковые по веткам — один раз
  const seen = new Set        (), fields = x.eventFields.filter(f => {
    const k = JSON.stringify([f.event, f.field, f.about, f.source, f.expr ?? f.name]);
    return !seen.has(k) && !!seen.add(k);
  });
  const fieldText = (f                         ) => f.source === 'expr' ? `= ${expr(f.expr )}  ${where(f.location)}`.trimEnd()
    : f.source === 'id' ? `— id ${f.about}${f.created ? ' (созданный)' : ''}`
    : f.source === 'input' ? `— параметр ${f.name}`
    : `— ${f.about}.${f.name}${f.source === 'derived' ? ' (@derived)' : ''} после команды${f.created ? ' (созданный)' : ''}`;
  if (fields.length) lines.push('Поля событий (выражения @eventField — по состоянию до команды):', ...fields.map(f => `  ${f.event}.${f.field} ${fieldText(f)}`));
  if (x.ensures.length) lines.push('Гарантирует (после команды; нарушение — ошибка реализации, всё откатывается):',
    ...x.ensures.map(e => `  ${e.id}: ${celText(e.expr, { ir, agg, cmd, raw: true, ensures: true })}  ${where(e.location)}`.trimEnd()));
  if (x.agentParams.length) lines.push(`Параметры для impl/: ${x.agentParams.join(', ')}`);
  const inside = operationText(x.operation);
  if (inside.length) lines.push('В транзакции (Postgres; возможное по модели):', ...inside);
  lines.push(`Сценарии (${x.scenarios.length}):`, ...x.scenarios.map(sc => `  ${exampleText(sc)}`));
  return lines;
}

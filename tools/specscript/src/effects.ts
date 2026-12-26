// Что делает команда — один обход для инструментов (D2 плана 1.63): переходы, записи полей, созданные записи, события и вызовы,
// по веткам. Прямой эффект (path пуст) — самой команды; у вложенного path — вызовы, которыми до него дошли: Task.Report → Case.Note.
// Обход статический: возможные эффекты, а не то, что было в прогоне. Что меняет код impl/, модель не знает — by: 'impl'.
import { relOrMany } from './cel-go.ts';
import type { SourcePoint } from './command-ir.ts';
import { branchEmissions } from './events.ts';
import { agentParams, branchesOf, createsOf, eachesOf, transitionSources, type IR } from './lib.ts';

/** Сколько раз: всегда, когда выбрана ветка; при условии (when); по разу на элемент списка. */
export type Times = 'once' | 'maybe' | 'each';
export type What =
  | { kind: 'transition'; aggregate: string; from: string[]; to?: string }         // нет to — статус прежний; from пуст — создание
  | { kind: 'create'; aggregate: string; status: string }
  | { kind: 'write'; aggregate: string; field: string; created?: true; by?: 'impl' }   // created — поле новой записи
  | { kind: 'event'; event: string; about: string; created?: true }                // about — о какой записи; пишет — command
  | { kind: 'call'; target: string };
export type Effect = What & { command: string; branch: number; times: Times; path: string[]; location?: SourcePoint };

// поля, которые при создании записи заполняет сам сервис: номер по шаблону (@number)
export const numberedFields = (ir: IR, type: string) => Object.entries<any>(ir.aggregates[type].fields).filter(([, f]) => f.number).map(([k]) => k);

/** Эффекты самой команды, без вызванных. */
export function directEffects(ir: IR, op: string): Effect[] {
  const [type, name] = op.split('.'), agg = ir.aggregates[type], cmd = agg.commands[name], from = transitionSources(cmd), agent = agentParams(cmd), out: Effect[] = [];
  const points = ir.commandSources?.[op]?.branches;
  for (const [branch, b] of branchesOf(cmd).entries()) {
    const add = (x: What, times: Times = 'once') => out.push({ ...x, command: op, branch, times, path: [], ...(points?.[branch] ? { location: points[branch] } : {}) });
    const write = (field: string) => add({ kind: 'write', aggregate: type, field });
    if (cmd.factory) for (const f of ['id', ...numberedFields(ir, type)]) write(f);
    if (b.to || !cmd.factory) add({ kind: 'transition', aggregate: type, from: cmd.factory ? [] : from, ...(b.to ? { to: b.to } : {}) });
    if (agg.stateField && (b.to || cmd.factory)) write(agg.stateField);
    for (const f of Object.keys(b.set ?? {})) write(f);
    for (const c of createsOf(b)) {
      const times: Times = c.items ? 'each' : c.when ? 'maybe' : 'once', other = ir.aggregates[c.aggregate];
      add({ kind: 'create', aggregate: c.aggregate, status: c.status }, times);
      const own = [...new Set(['id', other.stateField, c.link, ...(c.copy ?? []), ...Object.keys(c.set ?? {}), ...numberedFields(ir, c.aggregate)].filter((f): f is string => !!f))];
      for (const field of own) add({ kind: 'write', aggregate: c.aggregate, field, created: true }, times);
      // одноимённый параметр, которого модель не использует, записывает impl/ — если он вообще есть у этой команды
      if (!cmd.factory && agent.length) for (const field of Object.keys(cmd.params)) if (Object.hasOwn(other.fields, field) && !own.includes(field)) add({ kind: 'write', aggregate: c.aggregate, field, created: true, by: 'impl' }, times);
      if (c.backlink) add({ kind: 'write', aggregate: type, field: c.backlink }, times);
    }
    for (const e of branchEmissions(type, b)) {
      const by = e.created ? createsOf(b).filter(c => c.aggregate === e.about && (c.emits ?? []).includes(e.event)) : [];
      add({ kind: 'event', event: e.event, about: e.about, ...(e.created ? { created: true as const } : {}) }, by.some(c => c.items) ? 'each' : by.length && by.every(c => c.when) ? 'maybe' : 'once');
    }
    for (const [list, each] of [[b.invokes, false], [eachesOf(b), true]] as const) for (const i of list) {
      const rel = relOrMany(agg, cmd, i.relation);
      if (rel) add({ kind: 'call', target: `${rel.aggregate}.${i.command}` }, each ? 'each' : i.when ? 'maybe' : 'once');
    }
  }
  return out;
}

const more = (a: Times, b: Times): Times => (a === 'each' || b === 'each' ? 'each' : a === 'maybe' || b === 'maybe' ? 'maybe' : 'once');
/** И вызванные команды: каждая — один раз на команду (круг вызовов не повторяется), path — кратчайший путь до неё. */
export function commandEffects(ir: IR, op: string): Effect[] {
  const out: Effect[] = [], seen = new Set([op]);
  let level: { op: string; path: string[]; times: Times }[] = [{ op, path: [], times: 'once' }];
  while (level.length) {
    const next: typeof level = [];
    for (const at of level) for (const e of directEffects(ir, at.op)) {
      out.push({ ...e, path: at.path, times: more(at.times, e.times) });
      if (e.kind === 'call' && !seen.has(e.target)) { seen.add(e.target); next.push({ op: e.target, path: [...at.path, e.target], times: more(at.times, e.times) }); }
    }
    level = next;
  }
  return out;
}
export const allCommands = (ir: IR) => Object.entries<any>(ir.aggregates).flatMap(([type, a]) => Object.keys(a.commands).map(c => `${type}.${c}`));
/** Событие → команды, которые пишут его сами: о своей записи или о созданной. */
export function eventSources(ir: IR): Map<string, string[]> {
  const out = new Map<string, string[]>(Object.keys(ir.events ?? {}).map(e => [e, []]));
  for (const op of allCommands(ir)) for (const e of directEffects(ir, op)) if (e.kind === 'event') { const l = out.get(e.event) ?? []; if (!l.includes(op)) l.push(op); out.set(e.event, l); }
  return out;
}

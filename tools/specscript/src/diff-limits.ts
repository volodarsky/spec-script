// diff: ограничения анализа (F04, D6) — чего сравнение не видит. Не сравнено (с причиной; шаг после разошедшегося
// или неопределённого — следствие), «не определено» по группам (стало, перестало, в обеих — сценарии и соседние входы),
// код агента (impl/: правило с ответом из кода, параметры с эффектом агента — симулятор берёт ответ из сценария),
// соседние входы — выборка, изменения вне команд — без поиска по входам.
import { agentParams, type IR } from './lib.ts';
import type { Observation } from './check.ts';
import type { Behavior } from './diff-behavior.ts';

type At = { scenario: string; step?: number };
type Skipped = At & { reason: string };
export type Limits = {
  notCompared: (Skipped & { after?: number })[];
  undecided: { appeared: Skipped[]; disappeared: Skipped[]; both: Skipped[]; neighbours?: { appeared: number; disappeared: number } };
  impl: { command: string; rules: string[]; agentParams: string[]; changedCalls: string[] }[];
  sample?: { seed: number; budget: number; depth: number; tried: number };
  outside: string[];   // изменения плана вне команд: соседними входами не проверялись
};

const UNDECIDED = /модель не определяет|ни одна ветка \S+ не подошла/;
const undecided = (o?: Observation) => !!o && 'reason' in o && UNDECIDED.test(o.reason);
const reasonOf = (o?: Observation) => (o && 'reason' in o ? o.reason : '');

export function limitsOf(base: IR, ir: IR, ids: (string | { key: string; scenario: string; step?: number })[], was: Map<string, Observation>, now: Map<string, Observation>,
  skipped: Skipped[], commands: string[], changes: { path: string; command?: string; category: string; before?: unknown; after?: unknown }[], behavior?: Behavior): Limits {
  const l: Limits = { notCompared: [], undecided: { appeared: [], disappeared: [], both: [] }, impl: [], outside: [] };
  const lost = new Map<string, number>();   // сценарий → первый шаг, который не сравнили
  for (const id of ids) {
    const { key, scenario, step } = typeof id === 'string' ? { key: id, scenario: id, step: undefined } : id;
    const a = was.get(key), b = now.get(key), at = step === undefined ? {} : { step };
    if (undecided(a) && undecided(b)) l.undecided.both.push({ scenario, ...at, reason: reasonOf(b) });
    else if (undecided(b)) l.undecided.appeared.push({ scenario, ...at, reason: reasonOf(b) });
    else if (undecided(a)) l.undecided.disappeared.push({ scenario, ...at, reason: reasonOf(a) });
  }
  const und = new Set([...l.undecided.appeared, ...l.undecided.disappeared, ...l.undecided.both].map(x => `${x.scenario}\u0000${x.step ?? ''}`));
  for (const s of skipped) {
    if (und.has(`${s.scenario}\u0000${s.step ?? ''}`)) { if (s.step !== undefined && !lost.has(s.scenario)) lost.set(s.scenario, s.step); continue; }
    const first = lost.get(s.scenario);
    l.notCompared.push({ ...s, ...(s.step !== undefined && first !== undefined && first < s.step ? { after: first } : {}) });
    if (s.step !== undefined && !lost.has(s.scenario)) lost.set(s.scenario, s.step);
  }
  if (behavior) {
    const n = (side: 'base' | 'current') => behavior.differences.filter(d => d[side][d.step - 1] === 'не решено').length;
    l.undecided.neighbours = { appeared: n('current'), disappeared: n('base') };
    l.sample = { seed: behavior.seed, budget: behavior.budget, depth: behavior.depth, tried: behavior.tried };
  }
  // правила с ответом из кода агента (@externalRule): ir.rules
  const rules = [...new Set([...Object.keys((ir as any).rules ?? {}), ...Object.keys((base as any).rules ?? {})])];
  for (const command of commands) {
    const [t, c] = command.split('.');
    const cmd = ir.aggregates[t]?.commands[c] ?? base.aggregates[t]?.commands[c];
    if (!cmd) continue;
    const text = JSON.stringify(cmd);
    const used = rules.filter(r => new RegExp(`\\b${r}\\(`).test(text));
    const agent = agentParams(cmd);
    const calls = changes.filter(x => x.command === command && used.some(r => new RegExp(`\\b${r}\\(`).test(`${JSON.stringify(x.before)} ${JSON.stringify(x.after)}`))).map(x => x.path);
    if (used.length || agent.length) l.impl.push({ command, rules: used, agentParams: agent, changedCalls: calls });
  }
  // представление с расчётом: у команды это видно по byCommand, а изменение представления команды не называет
  const calls = (m: IR, view: string) => { const [t, v] = view.split('.'); return (m.aggregates[t]?.views?.[v] as any)?.projection?.call as string | undefined; };
  const views = [...new Set([base, ir].flatMap(m => Object.entries<any>(m.aggregates).flatMap(([t, a]) => Object.keys(a.views ?? {}).map(v => `${t}.${v}`))))];
  for (const view of views) {
    const own = changes.filter(x => x.path.startsWith(`aggregates.${view.replace('.', '.views.')}.`)), text = `${calls(base, view) ?? ''} ${calls(ir, view) ?? ''}`;
    const used = rules.filter(r => new RegExp(`\\b${r}\\(`).test(text));
    if (own.length && used.length) l.impl.push({ command: view, rules: used, agentParams: [], changedCalls: own.filter(x => x.path.endsWith('.projection.call')).map(x => x.path) });
  }
  l.outside = changes.filter(x => x.category === 'plan' && !x.command && !/^aggregates\.[^.]+\.rules\./.test(x.path)).map(x => x.path);
  return l;
}

export function limitsText(l: Limits) {
  const out = ['Ограничения анализа:'];
  const named = (x: At) => (x.step === undefined ? x.scenario : `${x.scenario} (шаг ${x.step})`);
  const list = (xs: At[]) => xs.map(named).join(', ');
  if (l.notCompared.length) {
    out.push(`  Не сравнено: ${l.notCompared.length}`);
    for (const s of l.notCompared) out.push(`    ${named(s)}: ${s.after !== undefined ? `следствие шага ${s.after} (не сравнен) — ` : ''}${s.reason}`);
  }
  const u = l.undecided;
  if (u.appeared.length || u.disappeared.length || u.both.length || u.neighbours?.appeared || u.neighbours?.disappeared) {
    out.push('  Не определено (модель не задаёт результат — вопрос человеку, а не различие):');
    if (u.appeared.length) out.push(`    стало в текущей версии: ${list(u.appeared)}`);
    if (u.disappeared.length) out.push(`    было только в базе (теперь определено): ${list(u.disappeared)}`);
    if (u.both.length) out.push(`    в обеих версиях: ${list(u.both)}`);
    if (u.neighbours?.appeared || u.neighbours?.disappeared)
      out.push(`    на соседних входах (различий): стало ${u.neighbours.appeared}, перестало ${u.neighbours.disappeared} (см. «Соседние входы»)`);
  }
  for (const x of l.impl) {
    const parts = [...x.rules.map(r => `ответ правила ${r}`), ...(x.agentParams.length ? [`эффект параметров ${x.agentParams.join(', ')}`] : [])];
    out.push(`  ${x.command}: ${parts.join(' и ')} задаёт код агента (impl/) — в сценариях и на соседних входах симулятор берёт ответ из сценария, сравнение условное`);
    if (x.changedCalls.length) out.push(`    изменён вызов ${x.rules.join(', ')} (${x.changedCalls.join(', ')}): что ответит код агента на новые аргументы, симулятор не знает — изменение не проверено`);
  }
  if (l.sample && !l.sample.tried) out.push('  Соседние входы не искали: план команд не изменился');
  else if (l.sample) out.push(`  Соседние входы — выборка (seed ${l.sample.seed}, до ${l.sample.budget} на сценарий, цепочки до ${l.sample.depth}, последовательностей ${l.sample.tried}): «различий нет» не доказывает, что их нет`);
  else out.push('  Соседние входы не искали (--inputs scenarios): сравнение — только на входах сценариев');
  if (l.outside.length) out.push(`  Изменения вне команд — соседними входами не проверялись: ${l.outside.join(', ')}`);
  return out;
}

// Входы поиска контрпримеров (F03, D3): от действия сценария — варианты, в каждом изменено одно измерение:
// целый параметр (точки форм analyze, их соседи, 0, 1, границы типа), перечисление и строка (значения, литералы,
// пустая, длина у границы), роль (из @by и одна вне его), участник (из списка связи и посторонний), время (у границ
// minutesBetween и ± минута). Сначала — детерминированные границы, затем случайные значения по seed.
import { conditionAxes, type ConditionTrees } from './analyze-conditions.ts';
import { expressionIndex } from './expr-scope.ts';
import { intRange, type Command, type Dict, type IR } from './lib.ts';
import type { World } from './simulator/simulator.ts';

export type Action = { args: Dict; actor: string; as?: string; at?: string };
export type Change = { dim: 'param' | 'role' | 'as' | 'at'; key?: string; from: unknown; to: unknown; why: string };
export type Variation = { action: Action; changed: Change[] };
export type StepContext = { self?: Dict; world: World; action: Action };

// стенд вне списков связи: такого id нет ни в одном списке участников
export const OUTSIDER = 'explore-outsider';
const SAFE = [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER] as const;

// деревья условий из IR — как у analyze (общий разбор, области имён мест)
const indexes = new WeakMap<IR, Map<string, any>>();
export function treesOf(ir: IR, type: string, name: string): ConditionTrees {
  let at = indexes.get(ir);
  if (!at) { at = new Map(expressionIndex(ir).all.map(x => [`${x.site}\u0000${x.expr}`, x.r.node])); indexes.set(ir, at); }
  const command = `${type}.${name}`, map = at;
  return (expr, w) => map.get(`${w.guard !== undefined ? `${command}.@guard#${w.guard}` : `${command}#${w.branch}.when`}\u0000${expr}`);
}

// LCG: тот же поток, что у parity --cases
function stream(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
}

const conditionsOf = (cmd: Command) => [...(cmd.guards ?? []).map(g => g.expr), ...cmd.branches.flatMap(b => (b.when ? [b.when] : []))];

export function stepVariations(ir: IR, type: string, name: string, ctx: StepContext, opt: { seed?: number; random?: number } = {}): Variation[] {
  const agg = ir.aggregates[type], cmd = agg.commands[name];
  const out: Variation[] = [], seen = new Set<string>([JSON.stringify(ctx.action)]);
  const push = (action: Action, change: Change) => {
    const k = JSON.stringify(action);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ action, changed: [change] });
  };
  const withArg = (key: string, to: unknown, why: string) =>
    push({ ...ctx.action, args: { ...ctx.action.args, [key]: to } }, { dim: 'param', key, from: ctx.action.args[key], to, why });
  const axes = conditionAxes(agg, cmd, treesOf(ir, type, name));
  const self = ctx.self ?? {};
  const next = stream(opt.seed ?? 1);
  const extras: (() => void)[] = [];

  // 1. целые параметры: точки форм — решаем форму относительно параметра при прочих значениях сценария
  for (const [key, f] of Object.entries(cmd.params ?? {})) {
    if (f.type !== 'int' || f.optional && ctx.action.args[key] === undefined) continue;
    const [min, max] = intRange(f.bits) ?? SAFE;
    const ok = (n: number) => Number.isSafeInteger(n) && n >= min && n <= max;
    const points: { n: number; why: string }[] = [];
    for (const x of axes) if (x.kind === 'form') {
      const t = x.terms.find(t => t.base === 'input' && t.key === key);
      if (!t) continue;
      let rest = 0n, known = true;
      for (const o of x.terms) if (o !== t) {
        const v = (o.base === 'input' ? ctx.action.args : self)[o.key];
        if (!Number.isSafeInteger(v)) { known = false; break; }
        rest += o.coef * BigInt(v);
      }
      if (!known) continue;
      for (const p of x.points) {
        const d = p - rest;
        if (d % t.coef === 0n) points.push({ n: Number(d / t.coef), why: `граница ${x.name} = ${p}` });
      }
    }
    points.sort((a, b) => a.n - b.n);
    for (const p of points) if (ok(p.n)) withArg(key, p.n, p.why);
    for (const n of [0, 1]) if (ok(n)) withArg(key, n, String(n));
    for (const n of [min, max]) withArg(key, n, n === min ? 'наименьшее значение типа' : 'наибольшее значение типа');
    // случайное значение внутри каждого промежутка между границами — после детерминированных
    const cuts = [...new Set([min, ...points.map(p => p.n).filter(ok), max])].sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const lo = cuts[i], hi = cuts[i + 1];
      if (hi - lo > 1) extras.push(() => withArg(key, lo + 1 + (next() % Math.min(hi - lo - 1, 0xffffffff)), `случайное между ${lo} и ${hi}`));
    }
  }

  // 2. перечисления — каждое значение; строки — литералы условий, пустая, длина у границы, значения @oneOf
  for (const [key, f] of Object.entries(cmd.params ?? {})) {
    const cur = ctx.action.args[key];
    if (f.type === 'enum') for (const v of f.values ?? []) withArg(key, v, 'значение перечисления');
    if (f.type !== 'string') continue;
    for (const x of axes) if (x.kind === 'choice' && x.base === 'input' && x.key === key) for (const v of x.literals) withArg(key, v, 'литерал условия');
    for (const c of (f as any).checks ?? []) {
      if (c.kind === 'nonEmpty') { withArg(key, '', 'пустая строка'); withArg(key, '   ', 'только пробелы'); }
      if (c.kind === 'atMost' && Number.isSafeInteger(c.value)) { withArg(key, 'я'.repeat(c.value), `длина ${c.value}`); withArg(key, 'я'.repeat(c.value + 1), `длина ${c.value + 1}`); }
      if (c.kind === 'atLeast' && typeof cur === 'string' && Number.isSafeInteger(c.value) && c.value > 0) { withArg(key, 'я'.repeat(c.value - 1), `длина ${c.value - 1}`); withArg(key, 'я'.repeat(c.value), `длина ${c.value}`); }
      if (c.kind === 'oneOf' && Array.isArray(c.value)) { for (const v of c.value) withArg(key, v, 'значение @oneOf'); withArg(key, '~', 'значение вне @oneOf'); }
    }
  }

  // 3. роль — каждая из @by и первая вне его; участник — из списков связи и посторонний
  const roles: string[] = (ir as any).roles ?? (ir as any).actors ?? [];
  for (const r of cmd.actors ?? []) if (r !== ctx.action.actor) push({ ...ctx.action, actor: r }, { dim: 'role', from: ctx.action.actor, to: r, why: 'роль из @by' });
  const outside = roles.find(r => !(cmd.actors ?? []).includes(r));
  if (outside) push({ ...ctx.action, actor: outside }, { dim: 'role', from: ctx.action.actor, to: outside, why: 'роль вне @by' });
  const text = conditionsOf(cmd).join('\n'), members: { id: string; why: string }[] = [];
  for (const m of text.matchAll(/actor\.id in (self|\w+)\.(\w+)/g)) {
    const base = m[1]!, field = m[2]!;
    const rel = base === 'self' ? undefined : agg.relations?.[base];
    const record = base === 'self' ? self : rel?.field ? ctx.world[rel.aggregate]?.[self[rel.field]] : undefined;
    for (const id of Array.isArray(record?.[field]) ? record![field] : []) members.push({ id: String(id), why: `участник из ${base}.${field}` });
  }
  for (const m of text.matchAll(/self\.(\w+) == actor\.id|actor\.id == self\.(\w+)/g)) {
    const field = (m[1] ?? m[2])!, v = self[field];
    if (typeof v === 'string') members.push({ id: v, why: `участник = self.${field}` });
  }
  if (members.length || /actor\.id/.test(text)) members.push({ id: OUTSIDER, why: 'посторонний участник' });
  for (const m of members) if (m.id !== ctx.action.as) push({ ...ctx.action, as: m.id }, { dim: 'as', from: ctx.action.as, to: m.id, why: m.why });

  // 4. время — у границ minutesBetween(now, self.x) ⋚ N и ± минута, если условия читают now
  if (ctx.action.at && /\bnow\b/.test(text)) {
    const at = Date.parse(ctx.action.at), MIN = 60000;
    const atIso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
    const moved = (ms: number, why: string) => { if (Number.isFinite(ms)) push({ ...ctx.action, at: atIso(ms) }, { dim: 'at', from: ctx.action.at, to: atIso(ms), why }); };
    for (const m of text.matchAll(/minutesBetween\((now|self\.(\w+)), (now|self\.(\w+))\)\s*(<=|>=|<|>|==|!=)\s*(-?\d+)/g)) {
      const [, a, fa, , fb, , n] = m, field = a === 'now' ? fb : fa, base = Date.parse(self[field!]);
      if (!field || !Number.isFinite(base)) continue;
      const point = a === 'now' ? base - Number(n) * MIN : base + Number(n) * MIN;   // minutesBetween(a, b) = b − a
      for (const d of [-1, 0, 1]) moved(point + d * MIN, `граница ${m[0]}`);
    }
    if (Number.isFinite(at)) { moved(at - MIN, 'на минуту раньше'); moved(at + MIN, 'на минуту позже'); }
  }

  for (let i = 0; i < (opt.random ?? 0) && extras.length; i++) extras[next() % extras.length]();
  return out;
}

// цепочка (D3.5): команды, которые после шага можно попробовать с записью в этом статусе — разрешённые матрицей,
// и одна запрещённая (её отказ — тоже исход), по порядку модели
export function nextCommands(ir: IR, type: string, status: string): { name: string; allowed: boolean }[] {
  const agg = ir.aggregates[type], out: { name: string; allowed: boolean }[] = [];
  let refused: string | undefined;
  for (const [name, cmd] of Object.entries(agg.commands)) {
    if (cmd.factory) continue;
    if (cmd.from.includes(status) && !cmd.forbidden?.[status]) out.push({ name, allowed: true });
    else refused ??= name;
  }
  if (refused) out.push({ name: refused, allowed: false });
  return out;
}

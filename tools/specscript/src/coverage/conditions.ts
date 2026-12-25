// Исходы условий (coverage --conditions, B1 плана после 1.41): у каждого условия модели и каждой его части — было ли оно
// истинно и ложно в подтверждённых сценариях. Источник один — симулятор: в Go и по сети внутренние условия не видны.
//   части — операнды &&, ||, !, ?: и имена @rule и @let. Часть, до которой вычисление не дошло (a || b при истинном a),
//   исхода не получает; ошибка вычисления — отдельный исход, а не «ложно».
// Правило, использованное в нескольких местах, считается в каждом месте отдельно: адрес места + путь внутри условия.
import { parse, type ASTNode } from '@marcbachmann/cel-js';
import type { IR } from '../lib.ts';
import type { SourcePoint } from '../command-ir.ts';
import { modelValues } from '../lib.ts';
import { ruleCall } from '../cel-go.ts';
import { expandRules, type Rules } from '../rules.ts';
import { siteAddresses } from '../addresses.ts';
import { analyzeModel } from '../analyze-model.ts';

export type Outcome = 'true' | 'false' | 'error';
export type ConditionKind = 'guard' | 'param' | 'readGuard' | 'branch' | 'invariant';
// path — «» у условия целиком, иначе «1.2»; name — @rule или @let, которым часть записана, means — его запись
export type Part = { path: string; op: 'and' | 'or' | 'not' | 'if' | 'leaf'; text: string; expr: string; name?: string; means?: string; kids: Part[] };
// values, reached — только у условия целиком и только для --mcdc: значения элементарных частей этого вычисления и до каких оно дошло само
export type Look = { site: string; path: string; outcome: Outcome; values?: Record<string, Outcome>; reached?: string[] };
type Site = { site: string; address: string; kind: ConditionKind; operation: string; error?: string; part: Part; whole: boolean; location?: SourcePoint;
  need: Outcome[] };   // исходы, которые должны встретиться: у гарантии записи и последней ветки ложный не требуется

const flat = (n: ASTNode, op: string): ASTNode[] => (n.op === op ? (n.args as ASTNode[]).flatMap(x => flat(x, op)) : [n]);

function partOf(text: string, names: Rules, path = '', seen: string[] = []): Part {
  const build = (n: ASTNode, at: string): Part => {
    const own = text.slice(n.start, n.end), base = { path: at, text: own, expr: expandRules(own, names) };
    const kids = (xs: ASTNode[]) => xs.map((x, i) => build(x, at ? `${at}.${i + 1}` : String(i + 1)));
    if (n.op === '||' || n.op === '&&') return { ...base, op: n.op === '||' ? 'or' : 'and', kids: kids(flat(n, n.op)) };
    if (n.op === '!_') return { ...base, op: 'not', kids: kids([n.args]) };
    if (n.op === '?:') return { ...base, op: 'if', kids: kids(n.args) };
    if (n.op === 'id' && Object.hasOwn(names, n.args) && !seen.includes(n.args))
{ const inner = partOf((names[n.args] as any).src ?? names[n.args].expr, names, at, [...seen, n.args]); return { ...inner, text: own, name: n.args, means: inner.means ?? inner.text }; }
    return { ...base, op: 'leaf', kids: [] };
  };
  return build(parse(text).ast, path);
}

export function conditionSites(ir: IR): Map<string, Site> {
  const out = new Map<string, Site>(), address = siteAddresses(ir);
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    const add = (site: string, kind: ConditionKind, operation: string, expr: string, c?: any, error?: string, location?: SourcePoint, need: Outcome[] = ['true', 'false']) => {
      const names: Rules = { ...a.rules, ...c?.lets }, external = !!ruleCall(ir, expr);
      const text = (ir as any).checkWritten?.[site] ?? c?.letSrc?.[expr] ?? (ir as any).exprSrc?.[an]?.[expr] ?? expr;
      let part: Part = { path: '', op: 'leaf', text: expr ? text : 'иначе', expr, kids: [] };
      if (expr && !external) try { part = partOf(text, names); } catch { /* запись не разобрана — только условие целиком */ }
      out.set(site, { site, address: address.get(site) ?? site, kind, operation, ...(error ? { error } : {}), part, whole: external || !expr, need,
        ...((location ?? (ir as any).checkSources?.[site]) ? { location: location ?? (ir as any).checkSources[site] } : {}) });
    };
    (a.read?.guards ?? []).forEach((g: string, i: number) => add(`${an}.@readGuard#${i}`, 'readGuard', an, g, undefined, 'NotFound'));
    for (const i of a.invariants ?? []) add(`${an}.@invariant.${i.id}`, 'invariant', an, i.expr, undefined, undefined, undefined, ['true']);
    for (const [n, t] of [...Object.entries<any>(a.commands), ...Object.entries<any>(a.views ?? {})]) {
      const op = `${an}.${n}`;
      (t.guards ?? []).forEach((g: any, i: number) => add(`${op}.@guard#${i}`, g.param ? 'param' : 'guard', op, g.expr, t, g.error, (ir as any).checkSources?.[`${op}.@guard#${i}`] ?? ir.commandSources?.[op]?.declaration));
      // последняя ветка: без условия («иначе») или с ним — ложной она не бывает: иначе команде нечего выполнить
      const bs = t.branches ?? [];
      if (bs.length > 1) bs.forEach((b: any, i: number) => add(`${op}#${i}`, 'branch', op, b.when ?? '', t, undefined, ir.commandSources?.[op]?.branches[i] ?? undefined, i === bs.length - 1 ? ['true'] : undefined));
    }
  }
  return out;
}

// Наблюдатель симулятора: части вычисляются в том же контексте и порядке, что само условие (CEL без побочных эффектов).
// Итог частей не совпал с итогом условия — частям не верим, остаётся только условие целиком.
export function observer(ir: IR, record: (x: Look) => void, vectors = false) {
  const sites = conditionSites(ir), { celValue } = modelValues(ir);
  return (site: string, ctx: Record<string, unknown>, ok: Outcome) => {
    const s = sites.get(site);
    if (!s) return;
    const looks: Look[] = [];
    const see = (p: Part): Outcome => {
      const o = value(p);
      looks.push({ site, path: p.path, outcome: o });
      return o;
    };
    const value = (p: Part): Outcome => {
      if (p.op === 'not') { const o = see(p.kids[0]); return o === 'error' ? o : o === 'true' ? 'false' : 'true'; }
      if (p.op === 'if') {
        const o = see(p.kids[0]);
        return o === 'error' ? o : see(p.kids[o === 'true' ? 1 : 2]);
      }
      if (p.op === 'or' || p.op === 'and') {
        const stop = p.op === 'or' ? 'true' : 'false';
        let failed = false;   // ошибка операнда не решает: в CEL её перекрывает следующий, если он решает сам
        for (const k of p.kids) { const o = see(k); if (o === stop) return stop; if (o === 'error') failed = true; }
        return failed ? 'error' : p.op === 'or' ? 'false' : 'true';
      }
      try { const v = celValue(p.expr, ctx as any); return v === true ? 'true' : v === false ? 'false' : 'error'; } catch { return 'error'; }
    };
    if (!s.whole && see(s.part) === ok) {
      if (vectors) {
        const root = looks.at(-1)!, seen = new Map(looks.map(l => [l.path, l.outcome])), values: Record<string, Outcome> = {};
        const walk = (p: Part): void => { if (p.kids.length) p.kids.forEach(walk); else values[p.path] = seen.get(p.path) ?? value(p); };
        walk(s.part);
        Object.assign(root, { values, reached: Object.keys(values).filter(k => seen.has(k)) });
      }
      looks.forEach(record);
    }
    else record({ site, path: '', outcome: ok });
  };
}

// исходы условий при исполнении run (coverage --suggest): любые прогоны симулятора внутри, без сверки ожиданий.
// Здесь, а не в check.ts: тот исполняется командой check ещё до конца своей загрузки
const observers = new WeakMap<IR, ReturnType<typeof observer>>(), vectorObservers = new WeakMap<IR, ReturnType<typeof observer>>();
let watching: { ir: IR; looks: Look[]; vectors: boolean } | undefined;
export const watchingOf = (ir: IR) => (watching?.ir === ir ? (watching.vectors ? vectorObservers : observers).get(ir) : undefined);
export function observed<T>(ir: IR, run: () => T, vectors = false): { value: T; looks: Look[] } {
  const was = watching, looks: Look[] = [], known = vectors ? vectorObservers : observers;
  if (!known.has(ir)) known.set(ir, observer(ir, l => watching?.looks.push(l), vectors));
  watching = { ir, looks, vectors };
  try { return { value: run(), looks }; } finally { watching = was; }
}

export type Seen = Look & { scenario: string; step?: number; role?: string };
export type Observed = { scenarios: string[]; roles: string[]; times: number };
export type ConditionCoverage = {
  site: string; address: string; kind: ConditionKind; operation: string; error?: string; location?: SourcePoint;
  path: string; written: string; name?: string; means?: string;   // name — @rule или @let, means — как он записан
  true: Observed; false: Observed; failed: Observed;
  // missing — исхода не было. assumed — его и не требуем: гарантию записи через операции не нарушить, последняя ветка подходит
  // всегда; это предположение, а не доказательство. impossible — доказано analyze: ветка не выбирается
  missing: ('true' | 'false')[]; assumed?: ('true' | 'false')[]; impossible?: 'true'[];
  standard?: true;   // встроенная команда справочника
};

// какие исходы нужны части, если целому нужны не все: && ложно при любом ложном операнде, || истинно при любом истинном;
// до последнего операнда доходит, только если решает он один, — его исход и есть исход целого
function below(p: Part, need: Outcome[], i: number): Outcome[] {
  if (p.op === 'not') return need.map(o => (o === 'true' ? 'false' : 'true'));
  if (p.op === 'and' && !need.includes('false')) return ['true'];
  if (p.op === 'or' && !need.includes('true')) return ['false'];
  if ((p.op === 'and' || p.op === 'or') && i === p.kids.length - 1) return need;
  return p.op === 'if' && i > 0 ? need : ['true', 'false'];
}

export function conditionCoverage(ir: IR, seen: Seen[], by: { operation?: string; role?: string } = {}): ConditionCoverage[] {
  const hits = new Map<string, Seen[]>();
  for (const s of seen) if (!by.role || s.role === by.role) { const k = `${s.site}|${s.path}`; hits.get(k)?.push(s) ?? hits.set(k, [s]); }
  const out: ConditionCoverage[] = [], excluded = analyzeModel(ir).excluded;
  for (const s of conditionSites(ir).values()) {
    if (by.operation && s.operation !== by.operation) continue;
    const standard = !!(ir.aggregates[s.operation.split('.')[0]].commands as any)[s.operation.split('.')[1]]?.standard, never = s.kind === 'branch' && excluded.has(s.site);
    const walk = (p: Part, need: Outcome[]) => {
      const all = hits.get(`${s.site}|${p.path}`) ?? [];
      const of = (o: Outcome): Observed => {
        const xs = all.filter(x => x.outcome === o);
        return { scenarios: [...new Set(xs.map(x => (x.step ? `${x.scenario}#шаг${x.step}` : x.scenario)))].sort(), roles: [...new Set(xs.flatMap(x => x.role ?? []))].sort(), times: xs.length };
      };
      const t = of('true'), f = of('false');
      const unseen = (['true', 'false'] as const).filter(o => !(o === 'true' ? t : f).times), free = unseen.filter(o => !need.includes(o));
      const constant = /^(true|false)$/.test(p.expr.trim());
      out.push({ site: s.site, address: s.address, kind: s.kind, operation: s.operation, ...(s.error ? { error: s.error } : {}), ...(s.location ? { location: s.location } : {}),
        path: p.path, written: p.text, ...(p.name ? { name: p.name, means: p.means } : {}), true: t, false: f, failed: of('error'),
        missing: constant || never ? [] : unseen.filter(o => need.includes(o)), ...(free.length ? { assumed: free } : {}),
        ...(never && !p.path ? { impossible: ['true' as const] } : {}), ...(standard ? { standard } : {}) });
      p.kids.forEach((k, i) => walk(k, below(p, need, i)));
    };
    walk(s.part, s.need);
  }
  return out;
}

// all — выбрана одна операция: встроенные команды справочников тоже построчно (иначе — только число, как в coverage)
export function conditionsText(list: ConditionCoverage[], missingOnly: boolean, all = false): string[] {
  const own = all ? list : list.filter(c => !c.standard), standard = list.length - own.length;
  const share = (xs: ConditionCoverage[]) => `${xs.filter(c => !c.missing.length).length} из ${xs.length}`;
  const lines = [`Исходы условий (симулятор): условия — ${share(own.filter(c => !c.path))}, их части — ${share(own.filter(c => c.path))} показаны полностью`,
    ...(standard ? [`встроенные команды справочников: ${share(list.filter(c => c.standard))} (построчно — с --operation)`] : [])];
  const n = (o: Observed) => (o.scenarios.length ? `${o.scenarios.length} (${o.scenarios.slice(0, 2).join(', ')}${o.scenarios.length > 2 ? ', …' : ''})` : 'нет');
  let operation = '';
  for (const c of own) {
    if (missingOnly && !c.missing.length) continue;
    if (c.operation !== operation) lines.push('', operation = c.operation);
    const text = `${c.written}${c.means ? ` (${c.means})` : ''}`.replace(/\s+/g, ' '), error = c.failed.times ? `; ошибка вычисления: ${n(c.failed)}` : '';
    const one = (o: 'true' | 'false') => (c.assumed?.includes(o) ? 'не требуется' : n(c[o]));
    const never = c.impossible ? 'ветка невозможна (analyze)' : !c.true.times && !c.false.times ? 'не вычислялось' : `истинно: ${one('true')}; ложно: ${one('false')}`;
    lines.push(`  ${'  '.repeat(c.path ? c.path.split('.').length : 0)}${c.missing.length ? '·' : '✔'} ${c.path ? '' : `${c.address.replace(`${c.operation}.`, '')}: `}${text} — ${never}${error}`);
  }
  return lines;
}

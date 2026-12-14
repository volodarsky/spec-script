// Двойной разбор на время перехода (этап 3, D4): translate из cel-go.ts и типизированный разбор
// из cel-typed.ts на одном выражении с одной областью имён. Включается SPECSCRIPT_DUAL_PARSE=1:
// npm test и verify проектов с ним проверяют, что новый разбор понимает каждое выражение так же.
import { createCelTyped } from './cel-typed.ts';
import { fieldPaths, commandDependencies, dependencies, summaryExpressions, type Expressions } from './dependencies.ts';
import { expressionIndex } from './expr-scope.ts';
import type { IR } from './lib.ts';
import type { Scope, T } from './cel-go.ts';

type Typed = ReturnType<typeof createCelTyped>;
// SPECSCRIPT_DUAL_PARSE=stats — в конце процесса число сравнённых выражений (что прогон действительно был)
let compared = 0;
if (process.env.SPECSCRIPT_DUAL_PARSE === 'stats') process.on('exit', () => console.error(`двойной разбор: сравнено ${compared}`));

export const dualParse = {
  create: (ir: any, pascal: (s: string) => string): Typed => createCelTyped(ir, pascal),
  compare(typed: Typed, expr: string, scope: Scope, want: T | undefined, assume: string | undefined,
    type: T | undefined, error: string | undefined, needs: string[], show: (t: T) => string) {
    compared++;
    let r, err: string | undefined;
    try { r = typed.resolve(expr, scope, want, assume); } catch (e: any) { err = e.message; }
    const problems: string[] = [];
    if (error !== err) problems.push(`ошибка: ${error ?? 'нет'} ≠ ${err ?? 'нет'}`);
    if (r && type && show(r.type) !== show(type)) problems.push(`тип: ${show(type)} ≠ ${show(r.type)}`);
    if (r && !error) {
      const lost = needs.filter(x => !r.loaders.includes(x));
      if (lost.length) problems.push(`загрузчики: нет ${lost.join(', ')}`);
      const paths = fieldPaths(expr);
      const a = [...paths].filter(p => !r.reads.has(p)), b = [...r.reads].filter(p => !paths.has(p));
      if (a.length || b.length) problems.push(`пути: только в fieldPaths ${a.join(', ') || '—'}; только в разборе ${b.join(', ') || '—'}`);
    }
    if (problems.length) throw new Error(`двойной разбор «${expr}»${assume ? ` при «${assume}»` : ''}: ${problems.join('; ')}`);
  },
};

// Зависимости операций (этап 3, D4): синтаксические dependencies() и разбор по областям мест (expr-scope.ts)
// должны дать те же корни, загрузки и обращения к связям — на них держатся загрузка связей в Go и в симуляторе.
export function dualReads(ir: IR) {
  const idx = expressionIndex(ir);
  const problems: string[] = [];
  const same = (what: string, a: Set<string>, b: Set<string>) => {
    const x = [...a].filter(k => !b.has(k)), y = [...b].filter(k => !a.has(k));
    if (x.length || y.length) problems.push(`${what}: только в dependencies ${x.join(', ') || '—'}; только в разборе ${y.join(', ') || '—'}`);
  };
  // связи: синтаксически — все имена полей (одноимённый параметр input.region — тоже «связь region»), по разбору —
  // только настоящие обращения к связям. Синтаксический набор шире: каждая связь разбора должна быть и в нём.
  const rels = (old: Set<string>, now: Set<string>) => new Set([...old].filter(x => now.has(x)));
  for (const [an, a] of Object.entries(ir.aggregates)) {
    for (const cn of Object.keys(a.commands)) {
      const old = commandDependencies(a.commands[cn]), now = idx.command(an, cn);
      same(`${an}.${cn} корни`, old.roots, now.roots);
      same(`${an}.${cn} загрузки`, old.loads, now.loads);
      same(`${an}.${cn} связи`, rels(old.fields, now.relations), now.relations);
    }
    for (const [vn, v] of Object.entries(a.views ?? {})) {
      const g = idx.where(x => x.owner.kind === 'view' && x.owner.aggregate === an && x.owner.name === vn && x.owner.part === 'guard');
      same(`${an}.${vn} @guard корни`, dependencies((v.guards ?? []).map(x => x.expr)).roots, g.roots);
      const sites: [string, Expressions][] = [['@filter', v.filter], ['@project', Object.values(v.projection?.fields ?? {})], ['сводка', summaryExpressions(v.summary)]];
      for (const [what, exprs] of sites) {
        const prefix = what === '@filter' ? `${an}.${vn}.@filter` : what === '@project' ? `${an}.${vn}.@project` : undefined;
        const now = prefix ? idx.site(prefix) : idx.where(x => x.owner.kind === 'view' && x.owner.aggregate === an && x.owner.name === vn && /\.(@groupBy|total)#/.test(x.site));
        const old = dependencies(exprs);
        same(`${an}.${vn} ${what} корни`, old.roots, now.roots);
        same(`${an}.${vn} ${what} связи`, rels(old.fields, now.relations), now.relations);
      }
    }
    (a.read?.guards ?? []).forEach((g, i) => {
      const now = idx.site(`${an}.@readGuard#${i}`), old = dependencies(g);
      same(`${an} @readGuard#${i} корни`, old.roots, now.roots);
      same(`${an} @readGuard#${i} связи`, rels(old.fields, now.relations), now.relations);
    });
  }
  if (problems.length) throw new Error(`двойной разбор зависимостей:\n${problems.join('\n')}`);
}

// Сверка на время перехода (этап 3, D4): типизированный разбор (cel-typed.ts) и прежний синтаксический
// (dependencies.ts) — прочитанные пути каждого выражения и зависимости операций. Включается SPECSCRIPT_DUAL_PARSE=1
// (в features.test.ts — по умолчанию); =stats — число сверенных выражений в конце процесса.
import { ruleCall } from './cel-go.js';
import { fieldPaths, commandDependencies, dependencies, summaryExpressions,                  } from './dependencies.js';
import { expressionIndex } from './expr-scope.js';
                                   

// SPECSCRIPT_DUAL_PARSE=stats — в конце процесса число сравнённых выражений (что прогон действительно был)
let compared = 0;
if (process.env.SPECSCRIPT_DUAL_PARSE === 'stats') process.on('exit', () => console.error(`двойной разбор: сравнено ${compared}`));

export const dualParse = {
  // прочитанные пути типизированного разбора — те же, что у синтаксического fieldPaths
  paths(expr        , reads             ) {
    compared++;
    const paths = fieldPaths(expr);
    const a = [...paths].filter(p => !reads.has(p)), b = [...reads].filter(p => !paths.has(p));
    if (a.length || b.length) throw new Error(`двойной разбор «${expr}»: пути: только в fieldPaths ${a.join(', ') || '—'}; только в разборе ${b.join(', ') || '—'}`);
  },
};

// Зависимости операций (этап 3, D4): синтаксические dependencies() и разбор по областям мест (expr-scope.ts)
// должны дать те же корни, загрузки и обращения к связям — на них держатся загрузка связей в Go и в симуляторе.
export function dualReads(ir    ) {
  const idx = expressionIndex(ir);
  const problems           = [];
  const same = (what        , a             , b             ) => {
    const x = [...a].filter(k => !b.has(k)), y = [...b].filter(k => !a.has(k));
    if (x.length || y.length) problems.push(`${what}: только в dependencies ${x.join(', ') || '—'}; только в разборе ${y.join(', ') || '—'}`);
  };
  // связи: синтаксически — все имена полей (одноимённый параметр input.region — тоже «связь region»), по разбору —
  // только настоящие обращения к связям. Синтаксический набор шире: каждая связь разбора должна быть и в нём.
  const rels = (old             , now             ) => new Set([...old].filter(x => now.has(x)));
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
      const sites                          = [['@filter', v.filter], ['@project', [...Object.values(v.projection?.fields ?? {}), ...(v.projection?.call ? ruleCall(ir, v.projection.call)?.args ?? [] : [])]], ['сводка', summaryExpressions(v.summary)]];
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

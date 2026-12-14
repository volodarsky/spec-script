// Покрытие проверок: каждая проверка модели (@guard, ограничение параметра, @guard представления, @readGuard) —
// в каких успешных сценариях она достигнута и пройдена, в каких отказала. Проверки после отказавшей не достигнуты:
// отказ первой не покрывает вторую; две проверки с одним кодом отказа считаются порознь (id — место, а не код).
import type { IR } from '../lib.ts';
import type { SourcePoint } from '../command-ir.ts';
import { ruleCall } from '../cel-go.ts';

export type CheckKind = 'guard' | 'param' | 'readGuard';
export type CheckCoverage = {
  id: string;                 // место: «Агрегат.Команда.@guard#i», «Агрегат.Представление.@guard#i», «Агрегат.@readGuard#i»
  kind: CheckKind;
  aggregate: string;
  command?: string; view?: string;
  param?: string; constraint?: string;   // ограничение параметра: имя параметра и вид (nonEmpty, atMost, …)
  error: string;              // код отказа
  expr: string;               // как в IR (правила раскрыты)
  written: string;            // как написано в модели
  rules: string[];            // правила (@rule, @externalRule), на которые ссылается проверка: место использования, а не определение
  location?: SourcePoint;
  passed: string[];           // сценарии, где проверка пройдена
  refused: string[];          // сценарии, где отказ дала именно она
};
export type CheckHits = Map<string, { passed: Set<string>; refused: Set<string> }>;

export function checkCoverage(ir: IR, hits: CheckHits): CheckCoverage[] {
  const out: CheckCoverage[] = [];
  const add = (c: Omit<CheckCoverage, 'passed' | 'refused' | 'written' | 'rules' | 'location'>) => {
    const written = (ir as any).exprSrc?.[c.aggregate]?.[c.expr] ?? c.expr;
    const agg: any = ir.aggregates[c.aggregate];
    const rc = ruleCall(ir, c.expr);
    const rules = rc ? [rc.name] : Object.keys(agg.rules ?? {}).filter(r => new RegExp(`(^|[^.\\w])${r}(?![\\w(])`).test(written));
    const h = hits.get(c.id);
    // команды справочника (@dictionary) — без своих декораторов: место — объявление команды
    const location = ir.checkSources?.[c.id] ?? ir.commandSources?.[`${c.aggregate}.${c.command ?? c.view}`]?.declaration;
    out.push({ ...c, written, rules, ...(location ? { location } : {}), passed: [...h?.passed ?? []].sort(), refused: [...h?.refused ?? []].sort() });
  };
  // ограничения параметра — в порядке параметров, у параметра — в порядке записи (как в ir.ts)
  const guards = (aggregate: string, owner: 'command' | 'view', name: string, t: any) => {
    const seen: Record<string, number> = {};
    (t.guards ?? []).forEach((g: any, i: number) => {
      const k = g.param ? (seen[g.param] = (seen[g.param] ?? -1) + 1) : 0;
      add({ id: `${aggregate}.${name}.@guard#${i}`, kind: g.param ? 'param' : 'guard', aggregate, [owner]: name,
        ...(g.param ? { param: g.param, constraint: t.params?.[g.param]?.checks?.[k]?.kind } : {}), error: g.error, expr: g.expr });
    });
  };
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    (a.read?.guards ?? []).forEach((g: string, i: number) => add({ id: `${an}.@readGuard#${i}`, kind: 'readGuard', aggregate: an, error: 'NotFound', expr: g }));
    for (const [cn, c] of Object.entries<any>(a.commands)) guards(an, 'command', cn, c);
    for (const [vn, v] of Object.entries<any>(a.views ?? {})) guards(an, 'view', vn, v);
  }
  return out;
}

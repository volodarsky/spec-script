// Покрытие проверок: каждая проверка модели (@guard, ограничение параметра, @guard представления, @readGuard) —
// в каких успешных сценариях она достигнута и пройдена, в каких отказала. Проверки после отказавшей не достигнуты:
// отказ первой не покрывает вторую; две проверки с одним кодом отказа считаются порознь (id — место, а не код).
import type { IR } from '../lib.ts';
import type { SourcePoint } from '../command-ir.ts';
import { siteAddresses } from '../addresses.ts';
import { ruleCall } from '../cel-go.ts';
import { freeIdentifiers } from '../dependencies.ts';

export type CheckKind = 'guard' | 'param' | 'readGuard';
export type CheckCoverage = {
  id: string;                 // место: «Агрегат.Команда.@guard#i», «Агрегат.Представление.@guard#i», «Агрегат.@readGuard#i»
  address: string;            // устойчивый адрес (addresses.ts): не меняется от вставки соседних проверок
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
  const out: CheckCoverage[] = [], addresses = siteAddresses(ir);
  const add = (c: Omit<CheckCoverage, 'address' | 'passed' | 'refused' | 'written' | 'rules' | 'location'>) => {
    // как написано — по месту (13); старый снимок без checkWritten — выражение как в IR, имя правила не угадывается
    const own = ir.checkWritten?.[c.id];
    const written = own ?? c.expr;
    const agg: any = ir.aggregates[c.aggregate];
    const rc = ruleCall(ir, c.expr);
    // правила — разрешённые имена текста проверки: строка в кавычках, поле (self.x) и переменная макроса — не правило
    const names = (() => { try { return new Set(freeIdentifiers(written).map(x => x.name)); } catch { return new Set<string>(); } })();
    const rules = rc ? [rc.name] : own === undefined ? [] : Object.keys(agg.rules ?? {}).filter(r => names.has(r));
    const h = hits.get(c.id);
    // команды справочника (@dictionary) — без своих декораторов: место — объявление команды
    const location = ir.checkSources?.[c.id] ?? ir.commandSources?.[`${c.aggregate}.${c.command ?? c.view}`]?.declaration;
    out.push({ ...c, address: addresses.get(c.id)!, written, rules, ...(location ? { location } : {}), passed: [...h?.passed ?? []].sort(), refused: [...h?.refused ?? []].sort() });
  };
  // ограничения параметра — в порядке параметров, у параметра — в порядке записи (как в ir.ts)
  const guards = (aggregate: string, owner: 'command' | 'view', name: string, t: any) => {
    const seen: Record<string, number> = {};
    (t.guards ?? []).forEach((g: any, i: number) => {
      const k = g.param ? (seen[g.param] = (seen[g.param] ?? -1) + 1) : 0;
      // ограничение параметра (@nonEmpty, @atMost, …); проверки ввода команд справочника — свои @guard без декоратора
      const constraint = g.param ? t.params?.[g.param]?.checks?.[k]?.kind : undefined;
      add({ id: `${aggregate}.${name}.@guard#${i}`, kind: constraint ? 'param' : 'guard', aggregate, [owner]: name,
        ...(constraint ? { param: g.param, constraint } : {}), error: g.error, expr: g.expr });
    });
  };
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    (a.read?.guards ?? []).forEach((g: string, i: number) => add({ id: `${an}.@readGuard#${i}`, kind: 'readGuard', aggregate: an, error: 'NotFound', expr: g }));
    for (const [cn, c] of Object.entries<any>(a.commands)) guards(an, 'command', cn, c);
    for (const [vn, v] of Object.entries<any>(a.views ?? {})) guards(an, 'view', vn, v);
  }
  return out;
}

// Текст для check --checks: по операциям в порядке модели; у проверки — проходы, отказы именно ею и место.
// Откат команды после пройденной проверки (инвариант, вызванная команда) — проход этой проверки, не её отказ.
export function checksText(checks: CheckCoverage[], examples = 3): string[] {
  const at = (c: CheckCoverage) => c.location ? `  ${c.location.file}:${c.location.line}` : '';
  const ids = (xs: string[]) => xs.slice(0, examples).join(', ') + (xs.length > examples ? ` и ещё ${xs.length - examples}` : '');
  const noRefusal = checks.filter(c => !c.refused.length), unreached = checks.filter(c => !c.passed.length && !c.refused.length);
  const lines = [`\nПроверки (${checks.length}): без примера отказа — ${noRefusal.length}, не достигнуты — ${unreached.length}`];
  let owner = '';
  for (const c of checks) {
    const o = c.kind === 'readGuard' ? `${c.aggregate} (чтение по id)` : `${c.aggregate}.${c.command ?? c.view}`;
    if (o !== owner) lines.push(`  ${owner = o}`);
    const what = `${c.param ? `${c.param} @${c.constraint}: ` : ''}${c.written} → ${c.error}`;
    const seen = !c.passed.length && !c.refused.length ? 'не достигнута ни одним сценарием'
      : `проход ${c.passed.length}; отказ: ${c.refused.length ? ids(c.refused) : 'нет примера'}`;
    lines.push(`    ${c.refused.length ? '✔' : '·'} ${what} — ${seen}${at(c)}`);
  }
  return lines;
}

// Покрытие проверок: каждая проверка модели (@guard, ограничение параметра, @guard представления, @readGuard) —
// в каких успешных сценариях она достигнута и пройдена, в каких отказала. Проверки после отказавшей не достигнуты:
// отказ первой не покрывает вторую; две проверки с одним кодом отказа считаются порознь (id — место, а не код).
                                    
                                                    
import { siteAddresses } from '../addresses.js';
import { ruleCall } from '../cel-go.js';
import { freeIdentifiers } from '../dependencies.js';

                                                        
                             
                                                                                                                            
                                                                                                          
                  
                    
                                  
                                                                                                            
                                           
                                                            
                                                      
                                                                                                                                     
                         
                                                                
                                                                    
  
                                                                                   

export function checkCoverage(ir    , hits           )                  {
  const out                  = [], addresses = siteAddresses(ir);
  const add = (c                                                                                          ) => {
    // как написано — по месту (13); старый снимок без checkWritten — выражение как в IR, имя правила не угадывается
    const own = ir.checkWritten?.[c.id];
    const written = own ?? c.expr;
    const agg      = ir.aggregates[c.aggregate];
    const rc = ruleCall(ir, c.expr);
    // правила — разрешённые имена текста проверки: строка в кавычках, поле (self.x) и переменная макроса — не правило
    const names = (() => { try { return new Set(freeIdentifiers(written).map(x => x.name)); } catch { return new Set        (); } })();
    const rules = rc ? [rc.name] : own === undefined ? [] : Object.keys(agg.rules ?? {}).filter(r => names.has(r));
    const h = hits.get(c.id);
    // команды справочника (@dictionary) — без своих декораторов: место — объявление команды
    const location = ir.checkSources?.[c.id] ?? ir.commandSources?.[`${c.aggregate}.${c.command ?? c.view}`]?.declaration;
    out.push({ ...c, address: addresses.get(c.id) , written, rules, ...(location ? { location } : {}), passed: [...h?.passed ?? []].sort(), refused: [...h?.refused ?? []].sort() });
  };
  // ограничения параметра — в порядке параметров, у параметра — в порядке записи (как в ir.ts)
  const guards = (aggregate        , owner                    , name        , t     ) => {
    const seen                         = {};
    (t.guards ?? []).forEach((g     , i        ) => {
      const k = g.param ? (seen[g.param] = (seen[g.param] ?? -1) + 1) : 0;
      // ограничение параметра (@nonEmpty, @atMost, …); проверки ввода команд справочника — свои @guard без декоратора
      const constraint = g.param ? t.params?.[g.param]?.checks?.[k]?.kind : undefined;
      add({ id: `${aggregate}.${name}.@guard#${i}`, kind: constraint ? 'param' : 'guard', aggregate, [owner]: name,
        ...(constraint ? { param: g.param, constraint } : {}), error: g.error, expr: g.expr });
    });
  };
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    (a.read?.guards ?? []).forEach((g        , i        ) => add({ id: `${an}.@readGuard#${i}`, kind: 'readGuard', aggregate: an, error: 'NotFound', expr: g }));
    for (const [cn, c] of Object.entries     (a.commands)) guards(an, 'command', cn, c);
    for (const [vn, v] of Object.entries     (a.views ?? {})) guards(an, 'view', vn, v);
  }
  return out;
}

// Текст для check --checks: по операциям в порядке модели; у проверки — проходы, отказы именно ею и место.
// Откат команды после пройденной проверки (инвариант, вызванная команда) — проход этой проверки, не её отказ.
export function checksText(checks                 , examples = 3)           {
  const at = (c               ) => c.location ? `  ${c.location.file}:${c.location.line}` : '';
  const ids = (xs          ) => xs.slice(0, examples).join(', ') + (xs.length > examples ? ` и ещё ${xs.length - examples}` : '');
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

// План и итоги сетевого прогона (e2e): какие сценарии идут через сеть, что в них проверяется, как считать статусы.
// Сценарии — из общего загрузчика (loadScenarioSet), второго разбора языка нет. Здесь нет ни процессов, ни сети.
import { isDeepStrictEqual } from 'node:util';
                                                  
                                                            
                                                   
import { httpRoutes, routeOf, SYSTEM, viewRouteOf,             } from './http.js';

                                                                                                          
                                                                                                                                             
                                                                                                                                           
                                         

// источник наблюдения: ответ на действие, повторное чтение через API, база, outbox, сверка с моделью целиком
                                                                          
                                                                                                                                                                  
                                                                        
                                                                                                                                             
                                                     
                                                                                                                                                   
                                                                                                       
                                             

const operationOf = (sc          ) => sc.when?.command ?? sc.query?.view ?? `чтение ${sc.read .type}`;

// почему шаг не вызвать по сети; пусто — вызывается
function unreachable(ir    , routes        , sc          )                     {
  const role = (sc.when ?? sc.query ?? sc.read) .actor;
  if (role === SYSTEM) return `${operationOf(sc)}: участник System, по HTTP операция не вызывается`;
  if (!ir.actors.includes(role)) return `роль ${role} не принимается по HTTP`;
  if (sc.when) {
    if (routeOf(routes, sc.when.command)) return;
    return routes.impl.some(r => r.cmd === sc.when .command) ? `${sc.when.command}: маршрут пишется в impl/ (@httpImpl), тестовый сервер его не знает`
      : `${sc.when.command}: у команды нет маршрута HTTP`;
  }
  if (sc.query) return viewRouteOf(routes, sc.query.view) ? undefined : `${sc.query.view}: у представления нет маршрута HTTP`;
  return (ir.aggregates[sc.read .type]       ).read?.none ? `${sc.read .type}: чтение по id закрыто (@noRead)` : undefined;
}

export function planE2E(ir    , files                   , stepsOf                                  )                {
  const routes = httpRoutes(ir), out                = [];
  for (const file of files) {
    const add = (head                               , list            , point                         , raw         , flow                ) => {
      const steps = list.map((sc, n)          => {
        const reason = unreachable(ir, routes, sc);
        return { sc, operation: operationOf(sc), kind: sc.when ? 'command' : sc.query ? 'query' : 'read', ...(flow?.steps[n].title && { title: flow.steps[n].title }),
          net: !reason, ...(reason && { reason }) };
      });
      const net = steps.some(s => s.net);
      out.push({ id: head.id, title: head.title, file: file.path, ...(point && { point }), raw, ...(flow && { flow }), steps, applicable: net,
        ...(!net && { reason: steps[0]?.reason }) });
    };
    // порядок — как в файле: у многошаговых есть место среди всех
    const flows = new Map((file.flows ?? []).map((f, k) => [f.index, k]));
    for (let pos = 0, i = 0; pos < file.scenarios.length + flows.size; pos++) {
      const k = flows.get(pos);
      if (k !== undefined) { const f = file.flows [k]; add(f, stepsOf(f), file.flowPoints?.[k], file.rawFlows?.[k], f); }
      else { const sc = file.scenarios[i]; add(sc, [sc], file.points[i], file.rawScenarios?.[i]); i++; }
    }
  }
  return out;
}

// Итог шага: расхождение важнее непроверенного; пусто — ничего не проверено, это не успех.
export function stepStatus(s                                                )         {
  if (s.observations.some(o => o.status === 'failed')) return 'failed';
  if (!s.observations.length) return 'skipped';
  return s.transport === 'direct' || s.observations.some(o => o.status === 'skipped') ? 'partial' : 'passed';
}
export function scenarioStatus(steps                              )         {
  const has = (s        ) => steps.some(x => x.status === s);
  for (const s of ['error', 'failed', 'blocked']         ) if (has(s)) return s === 'blocked' ? 'error' : s;
  if (!steps.length || steps.every(s => s.status === 'skipped')) return 'skipped';
  return steps.every(s => s.status === 'passed') ? 'passed' : 'partial';
}

                                                                                                                                                                                                                      
export const STATUSES           = ['passed', 'failed', 'error', 'partial', 'skipped', 'blocked', 'not_applicable'];
// Доля прошедших — среди применимых в выборке: частичные, пропущенные и сбойные остаются в знаменателе.
export function summarize(catalog        , results                  )               {
  const statuses = Object.fromEntries(STATUSES.map(s => [s, results.filter(r => r.status === s).length]))                          ;
  const applicable = results.length - statuses.not_applicable;
  const all = results.flatMap(r => r.steps.flatMap(s => s.observations));
  const count = (s                       ) => all.filter(o => o.status === s).length;
  return { catalog, selected: results.length, applicable, statuses, passedShare: applicable ? statuses.passed / applicable : null,
    expectations: { passed: count('passed'), failed: count('failed'), skipped: count('skipped') } };
}

export const NAMES                         = { passed: 'прошёл', failed: 'не совпал', error: 'сбой', partial: 'частично', skipped: 'пропущен', blocked: 'не дошёл', not_applicable: 'не через сеть' };

// как в тестах из сценариев: null и нет поля — одно; число — его десятичной записью (@bigint в API — строкой)
export const plainValue = (x         )          => typeof x === 'number' || typeof x === 'bigint' ? String(x)
  : Array.isArray(x) ? x.map(v => plainValue(v) ?? null)
  : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, plainValue(v)]))
  : x ?? undefined;
export const same = (a         , b         ) => isDeepStrictEqual(plainValue(a), plainValue(b));
// строки проекции: объект — перечисленные поля, список — та же длина
export const partial = (got     , want     )          => Array.isArray(want) ? Array.isArray(got) && got.length === want.length && want.every((w, i) => partial(got[i], w))
  : want && typeof want === 'object' ? !!got && typeof got === 'object' && Object.entries(want).every(([k, w]) => partial(got[k], w))
  : same(got, want);

// адрес базы — без пароля: журналы процессов попадают в отчёт
export const redact = (s        ) => s.replace(/(postgres(?:ql)?:\/\/[^:@/\s]*):[^@/\s]*@/g, '$1:***@');

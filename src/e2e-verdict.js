// Итог прогона e2e — один расчёт для одиночного запуска, объединения, повтора, JSON и страницы. Здесь же — проверка
// отчёта при чтении и план повтора. Ни процессов, ни файлов.
// Итог (status) — что произошло; строгость — политика завершения команды: неполный прогон без --strict — код 0.
import { isDeepStrictEqual } from 'node:util';
                                               
                                                 
import { scenarioStatus, stepStatus, STATUSES, summarize,                                                         } from './e2e-plan.js';

                                                                                                               
                                                                                                                                                            
                                                                                                          
                                                        
                                                                  
                                                         
                                                                                                                                                                                                    

                                                                                                                                       
                                                                                                                                      
                                                                                   
                                                                                    
                                                                                                                                                                                          
export const layerOf = (r           ) => (r.layers.ui ?? r.layers.http ?? r.layers.tests ?? r.layers.model)                ;

export const OUTCOMES = { passed: 'пройден', failed: 'не пройден', incomplete: 'проверено не полностью' };
// почему сценарий не выполнялся: не из-за самого сценария, а потому что остановился прогон
export const HALTED = { interrupted: 'прогон прерван', stopped: 'прогон остановлен', prepare: 'окружение не запустилось' };
const halted = (r                ) => r.status === 'skipped' && Object.values(HALTED).some(x => r.reason?.startsWith(x));
const whyOf = (r                ) => {
  const step = r.steps.find(s => s.status === r.status), o = step?.observations.find(x => x.status === 'failed');
  return o ? `не совпало: ${o.expectation}` : step?.reason ?? r.reason ?? 'нет проверенных ожиданий';
};

export function verdict(x          )          {
  const bad           = [], gaps           = [];
  // остановка на сценарии уже видна в нём самом
  if (x.stopped && x.stopped.phase !== 'scenario') bad.push({ code: 'e2e.environment', ...x.stopped });
  if (x.interrupted) bad.push({ code: 'e2e.environment', phase: 'run', message: HALTED.interrupted });
  for (const r of x.scenarios) {
    const at = { phase: 'scenario'         , scenario: r.id, message: whyOf(r) };
    if (r.status === 'failed') bad.push({ code: 'e2e.failed', ...at });
    else if (r.status === 'error' || r.status === 'blocked') bad.push({ code: 'e2e.environment', ...at });
    else if ((r.status === 'partial' || r.status === 'skipped') && r.required) gaps.push({ code: 'e2e.incomplete', ...at });
  }
  for (const phase of ['access', 'delivery', 'tests']         ) for (const c of x[phase] ?? []) {
    if (c.status === 'failed') bad.push({ code: 'e2e.failed', phase, message: c.check });
    // у выборки пропуск проверки — её следствие, у полного прогона — пробел
    if (c.status === 'skipped' && x.full && phase !== 'tests') gaps.push({ code: 'e2e.incomplete', phase, message: `${c.check} — ${c.reason ?? 'не проверено'}` });
  }
  if (x.cleanup.status === 'failed') bad.push({ code: 'e2e.environment', phase: 'cleanup', message: `уборка: ${x.cleanup.reason ?? 'не удалась'}` });
  const runnable = x.scenarios.filter(r => r.status !== 'not_applicable');
  if (!runnable.length && !x.full) bad.push({ code: 'e2e.emptySelection', phase: 'selection', message: `в этих условиях выполнить нечего: ${x.scenarios.map(r => `${r.id} — ${r.reason ?? 'не применим'}`).join('; ')}` });
  else if (!bad.length && !gaps.length && !runnable.some(r => r.steps.some(s => s.observations.some(o => o.status !== 'skipped'))))
    gaps.push({ code: 'e2e.incomplete', phase: 'selection', message: 'ни одно ожидание не проверено' });
  return { status: bad.length ? 'failed' : gaps.length ? 'incomplete' : 'passed', reasons: [...bad, ...gaps] };
}

// Отчёт формата 1 (1.34 и раньше) выборку и причину остановки не хранит: они выводятся из сценариев и условий
export function factsOf(r           )           {
  const { interrupted, cleanup = { status: 'done' } } = r.run, common = { scenarios: r.scenarios, access: r.access, delivery: r.delivery, tests: r.tests, interrupted, cleanup };
  if (r.schemaVersion >= 2) return { ...common, full: r.selection .full, stopped: r.run.stopped };
  const at = r.scenarios.find(s => !interrupted && halted(s)), lost = layerOf(r).applicable > 0 && !interrupted && !at;
  const stopped                      = at ? { phase: at.reason .startsWith(HALTED.stopped) ? 'scenario' : 'prepare', message: at.reason  }
    : lost && r.environment.auth === 'oidc' && !r.access ? { phase: 'access', message: 'проверки входа не выполнены' }
    : lost && r.environment.events === 'kafka' && !r.delivery ? { phase: 'delivery', message: 'проверки доставки не выполнены' } : undefined;
  return { ...common, full: r.scenarios.length === layerOf(r).catalog, stopped };
}
export const outcomeOf = (r           )          => r.outcome ?? verdict(factsOf(r));

const SOURCES = new Set(['response', 'api', 'database', 'outbox', 'broker', 'timer', 'model', 'ui', 'simulator', 'test']), RESULTS = new Set(['passed', 'failed', 'skipped']);
const TRANSPORTS = new Set(['network', 'browser', 'timer', 'direct', 'broker', 'call', 'handler', 'model']);
// Статусы сценария выводятся из наблюдений теми же правилами, что при записи. Значения из ответа в сообщение не попадают.
// Без наблюдений вывести нечего: сбой, «не дошёл», «пропущен» и «не через сервер» держатся на причине
function scenarioProblem(s                )                     {
  const at = `сценарий ${s.id}`;
  for (const [i, x] of s.steps.entries()) {
    const step = `${at}, шаг ${i + 1}`;
    if (x.step !== i + 1) return `${step}: номер шага «${x.step}»`;
    if (!STATUSES.includes(x.status) || !TRANSPORTS.has(x.transport)) return `${step}: неизвестен статус или способ вызова`;
    for (const [n, o] of x.observations.entries()) if (typeof o?.expectation !== 'string' || !SOURCES.has(o.source) || !RESULTS.has(o.status)) return `${step}, наблюдение ${n + 1}: неизвестен источник или статус`;
    const real = stepStatus(x), told = unproven(x);
    if (told ? !x.reason : x.status !== real) return told ? `${step}: статус «${x.status}» без причины` : `${step}: статус «${x.status}» не сходится с наблюдениями: по ним «${real}»`;
  }
  // отказ из модели без пройденного контроля (--refusals) не доказан: единственное понижение после прогона
  const real = s.steps.length ? scenarioStatus(s.steps) : undefined, lowered = real === 'passed' && s.status === 'partial' && s.reason;
  if (real ? s.status !== real && !lowered : !['skipped', 'error', 'not_applicable'].includes(s.status)) return `${at}: статус «${s.status}» не сходится с шагами${real ? `: по ним «${real}»` : ': их нет'}`;
}
const unproven = (x            ) => x.status === 'error' || x.status === 'blocked' && !x.observations.length || x.status === 'skipped' && x.observations.every(o => o.status === 'skipped');

// Что не так с файлом отчёта; пусто — ему можно верить: числа сводки и итог сходятся с деталями
export function reportProblem(r     )                     {
  const isObject = (x         )                           => !!x && typeof x === 'object' && !Array.isArray(x);
  if (!isObject(r) || r.schemaVersion === undefined) return 'не отчёт e2e (нужен e2e.json)';
  if (r.schemaVersion !== 1 && r.schemaVersion !== 2) return `формат отчёта ${r.schemaVersion}, эти инструменты читают 1 и 2`;
  const layer = r.layers?.ui ?? r.layers?.http ?? r.layers?.tests;
  if (!isObject(r.run) || !isObject(r.environment) || !isObject(layer) || !isObject(layer.statuses) || !Array.isArray(r.scenarios)
    || ![r.model, r.scenariosHash, r.tools].every(x => typeof x === 'string')) return 'не отчёт e2e: нет run, environment, layers, scenarios или отпечатков';
  if (r.schemaVersion === 2 && !(isObject(r.outcome) && Array.isArray(r.outcome.reasons) && isObject(r.selection) && typeof r.selection.full === 'boolean'
    && (r.selection.full || Array.isArray(r.selection.ids)) && isObject(r.run.cleanup))) return 'в отчёте нет итога, выборки или результата уборки';
  const ids = new Set        ();
  for (const s of r.scenarios) {
    if (!isObject(s) || typeof s.id !== 'string' || !STATUSES.includes(s.status) || !Array.isArray(s.steps)
      || !s.steps.every((x     ) => isObject(x) && Array.isArray(x.observations))) return `сценарий ${s?.id ?? '?'} записан неверно`;
    if (ids.has(s.id)) return `сценарий ${s.id} записан дважды`;
    ids.add(s.id);
    const problem = scenarioProblem(s                  );
    if (problem) return problem;
  }
  const want           = r.selection?.ids ?? [], other = r.selection?.full === false && (want.find(id => !ids.has(id)) ?? [...ids].find(id => !want.includes(id)));
  if (other) return `выборка и результаты расходятся: ${other}`;
  for (const k of ['access', 'delivery', 'tests']) if (r[k] !== undefined && !(Array.isArray(r[k])
    && r[k].every((c     ) => isObject(c) && typeof c.check === 'string' && ['passed', 'failed', 'skipped'].includes(c.status)))) return `проверки ${k} записаны неверно`;
  const real = summarize(layer.catalog, r.scenarios);
  for (const [k, v] of Object.entries(real)) if (!isDeepStrictEqual(layer[k], v)) return `сводка не сходится со сценариями: ${k}`;
  if (real.selected > real.catalog) return 'сводка не сходится со сценариями: в прогоне их больше, чем в каталоге';
  if (r.selection?.full && real.selected !== real.catalog) return 'выборка и результаты расходятся: прогон назван полным, а сценариев в нём меньше, чем в каталоге';
  for (const k of ['access', 'delivery']) if (r[k] && isObject(r.layers[k])) for (const [status, n] of Object.entries(r.layers[k])) if (r[k].filter((c     ) => c.status === status).length !== n) return `сводка проверок ${k} не сходится с ними`;
  const status = verdict(factsOf(r             )).status;
  if (r.schemaVersion === 2 && r.outcome.status !== status) return `итог «${r.outcome.status}» не сходится с деталями: по ним «${status}»`;
}

// Другая модель, другие сценарии, другой код или другие инструменты — отчёт не об этом кандидате; условия (вход, Kafka,
// экраны) у прогонов разные намеренно. unsure — сравнить нечем
                                                                                           
export function mismatch(r           , now           )                                      {
  if (r.model !== now.model) return { stale: 'отчёт снят с другой модели' };
  if (r.scenariosHash !== now.scenarios) return { stale: 'с тех пор изменились сценарии' };
  if (r.tools !== now.tools) return { stale: `отчёт записан инструментами ${r.tools}, сейчас ${now.tools}` };
  if (!r.run.code || !now.code) return { unsure: 'неизвестно, тот же ли это код проекта: отпечаток считается только в git' };
  return r.run.code === now.code ? {} : { stale: 'с тех пор изменился код проекта' };
}

// Что повторить: ids — выборка (нет — весь каталог, как в исходном прогоне); left — что не убрал исходный прогон
                                                                                                 
export function replayOf(r           )         {
  const facts = factsOf(r), { status, reasons } = verdict(facts), left = facts.cleanup.status === 'failed' ? facts.cleanup.reason ?? 'причина не записана' : undefined;
  if (status === 'passed') return { none: true };
  if (reasons.every(x => x.phase === 'cleanup')) return { impossible: `сценарии прошли, но прогон не убрал за собой (${left}); повтор этого не исправит` };
  const rest = left === undefined ? {} : { left }, whole = { ...(facts.full ? {} : { ids: r.selection?.ids ?? r.scenarios.map(s => s.id) }), ...rest };
  // сбой подготовки или общей проверки к сценарию не привязан: повторяется исходная выборка
  if (reasons.some(x => !x.scenario && x.phase !== 'cleanup' && x.phase !== 'run')) return whole;
  const ids = r.scenarios.filter(s => ['failed', 'error', 'blocked'].includes(s.status) || halted(s) || s.required && ['partial', 'skipped'].includes(s.status)).map(s => s.id);
  // не прошли все выполнимые — это та же выборка: полный прогон остаётся полным со своими обязательными проверками
  return ids.length && ids.length < r.scenarios.filter(s => s.status !== 'not_applicable').length ? { ids, ...rest } : whole;
}

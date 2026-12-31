// План и итоги сетевого прогона (e2e): какие сценарии идут через сеть, что в них проверяется, как считать статусы.
// Сценарии — из общего загрузчика (loadScenarioSet), второго разбора языка нет. Здесь нет ни процессов, ни сети.
import { fileBytes, takesFile } from './e2e-files.js';
                                           
                                                 
import { isDeepStrictEqual } from 'node:util';
import { traceFlow,                      } from './check.js';
import { ownerOf, thenIds,                                                       } from './lib.js';
                                                     
                                                   
import { httpRoutes, routeOf, SYSTEM, viewRouteOf,             } from './http.js';

// сбой окружения: стенд, сервер, база, провайдер входа — не поведение проекта
export class EnvironmentError extends Error {}

                                                                                                          
                                                                                                                                           
                                                                                              
                                                                                  
                                                                      
                                                  // команду выполняет проход таймера; settled — второй проход по модели записи уже не выбирает
                                                                                                                                           
                                       
                                                                                   
                                                                                 
                         // каждый шаг можно полностью проверить через сервер: --strict требует успеха

// источник наблюдения: ответ на действие, повторное чтение через API, база, outbox, брокер, проход таймера, сверка с моделью целиком, экран
                                                                                                     
                            // сценарий целиком: на модели и в тесте Go
                                                                                                                                                                  
                                                                        
                                                                                                                                            
                                                                                         
                                  
                                                   
                                                   
                    
// ожидание, которым прогон с --trace сообщает: решения в процессе сервера — те же, что в модели
export const WAY = 'ход исполнения — как в модели';
// Что шаг сделал с базой — без значений; values — только поля, названные в --values. changes — чем записи отличаются от того, что было до шага; sql и refused — из трассы
// соединений тестового сервера (у штатного сервера и тестов Go её нет)
                                                                                                               
                                                                                                                                                         
                                                                                    // done — транзакция закреплена
                                                                                                                                                   
                                                                                                       
                                                                     
                                             

// Чем операция шага должна кончиться: success — выполниться, refusal — отказать, unknown — из сценария не видно (своя проверка маршрута, гонка с разными
// исходами). Это ожидание, а не итог проверки: пройденная проверка отказа — тоже passed, но того, что операция работает, она не доказывает.
                                                         
                                                                                           // step и outcome — с 1.112.0
export function operationsOf(x             )              {
  const role = (sc     )         => (sc?.when ?? sc?.query ?? sc?.read)?.actor ?? '';
  // у маршрута без request проверку пишет проект: что она доказала об операции, неизвестно
  if (x.route) return x.route.operations.map(o => { const s = x.steps[0], name = o.split('.')[1]; return { name, role: role(s?.sc), step: 1, outcome: x.route .call && s?.operation === name ? expectedOf(s.sc) : 'unknown' }; });
  if (x.race) { const { orders, operations } = x.race; return x.steps.map((s, i) => ({ name: s.operation, role: role(s.sc), step: 1, outcome: raced(orders.map(o => o.errors.filter((_, k) => operations[k] === operations[i]))) })); }
  return x.steps.map((s, i) => ({ name: s.operation, role: role(s.sc), step: i + 1, outcome: expectedOf(s.sc) }));
}
const expectedOf = (sc          )           => sc.then && 'error' in sc.then ? 'refusal' : 'success';
// исходы операции в каждом допустимом порядке двух запросов
const raced = (orders                     )           => orders.every(es => es.includes(null)) ? 'success' : orders.some(es => es.includes(null)) ? 'unknown' : 'refusal';

const operationOf = (sc          ) => sc.when?.command ?? sc.query?.view ?? `чтение ${sc.read .type}`;

// почему шаг не вызвать по сети; пусто — вызывается
function unreachable(ir    , routes        , sc          )                     {
  const role = (sc.when ?? sc.query ?? sc.read) .actor;
  if (role === SYSTEM) return `${operationOf(sc)}: участник System, по HTTP операция не вызывается`;
  if (!ir.actors.includes(role)) return `роль ${role} не принимается по HTTP`;
  if (sc.when) {
    if (routeOf(routes, sc.when.command)) return;
    if (routes.files.some(r => r.cmd === sc.when .command)) { const f = fileBytes(sc.when.args); return typeof f === 'string' ? `${sc.when.command}: ${f}` : undefined; }
    return routes.impl.some(r => r.cmd === sc.when .command) ? `${sc.when.command}: маршрут пишется в impl/ (@httpImpl), тестовый сервер его не знает`
      : `${sc.when.command}: у команды нет маршрута HTTP`;
  }
  if (sc.query) return viewRouteOf(routes, sc.query.view) ? undefined : `${sc.query.view}: у представления нет маршрута HTTP`;
  return (ir.aggregates[sc.read .type]       ).read?.none ? `${sc.read .type}: чтение по id закрыто (@noRead)` : undefined;
}

// Команду системы с @timer(#{ view, … }) сервер выполняет сам: проход берёт записи из представления «кому пора».
// Годится шаг, где проход по модели выбирает ровно ту запись, о которой сценарий (или, у отказа, ни одной).
function timerOf(ir    , sc     , prior       , head      )                            {
  const type = ownerOf(ir, sc.when.command) , view = (ir.aggregates[type].commands[sc.when.command]       ).timerRun.view, denied = 'error' in sc.then;
  const target = String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]);
  const picks = (steps       , ids          ) => {
    try { traceFlow(ir, { ...head, steps: [...steps, { query: { view, args: {}, actor: SYSTEM, ...(sc.when.at && { at: sc.when.at }) }, then: { ids } }] }       ); return true; } catch { return false; }
  };
  if (!picks(prior, [target]) && !(denied && picks(prior, []))) return `проход таймера выбирает не ту запись, что в сценарии (${view})`;
  return { name: `${type}.${sc.when.command}`, settled: !denied && picks([...prior, sc], []) };
}

// Команду, которую вызывает сообщение (events.consume), прогон с Kafka вызывает так же — через тему.
function messageOf(ir    , sc     , taken            )                                {
  const type = ownerOf(ir, sc.when.command) , own = taken.filter(c => c.aggregate === type && c.command === sc.when.command);
  if (!own.length) return;
  const params = ir.aggregates[type].commands[sc.when.command].params, target = String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]);
  const extra = (c          ) => Object.keys(sc.when.args).filter(k => !Object.hasOwn(ir.messages [c.message], k));
  const fits = own.find(c => !extra(c).length && !(c.record && Object.hasOwn(params, c.record) && String(sc.when.args[c.record]) !== target));
  return fits ?? `${sc.when.command}: в сообщении ${own[0].message} таких данных не бывает${extra(own[0]).length ? ` (${extra(own[0]).join(', ')})` : ''}`;
}

export function planE2E(ir    , files                   , stepsOf                                  , taken             = [])                {
  const routes = httpRoutes(ir), out                = [];
  for (const file of files) {
    const add = (head                               , list            , point                         , raw         , flow                ) => {
      const steps = list.map((sc, n)          => {
        let reason = unreachable(ir, routes, sc), timer                  , message                      ;
        if (reason && sc.when?.actor === SYSTEM && !Object.keys(sc.when.args).length && (ir.aggregates[ownerOf(ir, sc.when.command) ].commands[sc.when.command]       ).timerRun) {
          const t = timerOf(ir, sc, list.slice(0, n), { id: head.id, section: (sc       ).section, title: head.title, given: sc.given, rules: (sc       ).rules });
          if (typeof t === 'string') reason = `${operationOf(sc)}: ${t}`; else { timer = t; reason = undefined; }
        }
        if (reason && !timer && sc.when?.actor === SYSTEM) {
          const m = messageOf(ir, sc, taken);
          if (typeof m === 'string') reason = m; else if (m) { message = m; reason = undefined; }
        }
        return { sc, operation: operationOf(sc), kind: sc.when ? 'command' : sc.query ? 'query' : 'read', ...(flow?.steps[n].title && { title: flow.steps[n].title }),
          net: !reason && !timer && !message, ...(message && { message }), ...(!reason && sc.when && takesFile(ir, sc.when.command) && { file: true }), ...(timer && 'error' in sc.then  && { gap: 'код отказа проход таймера не возвращает: видно только, что ничего не изменилось' }), ...(timer && { timer }), ...(reason && { reason }) };
      });
      const net = steps.some(s => s.net || s.timer || s.message), required = steps.every(s => s.net || s.message || s.timer && !('error' in s.sc.then));
      out.push({ id: head.id, title: head.title, file: file.path, ...(point && { point }), raw, ...(flow && { flow }), steps, applicable: net, required,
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

// Что встречается в сценариях: по модели и записи шага. Сценарий считается один раз на конструкцию.
export function constructsOf(ir    , list               ) {
  const names = (s         )           => {
    const sc      = s.sc, out = [(sc.when ?? sc.query ?? sc.read).actor === SYSTEM ? 'участник System' : '', s.timer ? 'проход таймера' : '', s.message ? 'сообщение Kafka' : '',
      sc.then && 'error' in sc.then ? 'ожидаемый отказ' : '', sc.when?.at ?? sc.query?.at ?? sc.read?.at ? 'время сценария' : '', sc.rules ? 'ответ внешнего правила' : ''];
    if (sc.read) out.push('чтение по id');
    if (sc.query) out.push(Object.values     (ir.aggregates).find(a => a.views?.[sc.query.view])?.views[sc.query.view].summary ? 'сводка' : sc.query.count ? 'количество записей' : 'список');
    if (sc.when) {
      const a = ir.aggregates[ownerOf(ir, sc.when.command) ], c      = a.commands[sc.when.command], b        = c.branches;
      out.push(c.factory ? 'создание' : 'изменение', b.some(x => x.invokes?.length) ? 'вызов другой команды' : '', b.some(x => x.invokesEach?.length) ? 'вызов по списку' : '',
        b.some(x => x.creates?.length) ? 'создание вместе с другим' : '', b.some(x => x.emits?.length) ? 'события' : '',
        b.some(x => Object.keys(x.set ?? {}).some(f => a.fields[f]?.type === 'list')) ? 'изменение списка' : '');
    }
    return out.filter(Boolean);
  };
  const res = new Map                                                                                   ();
  for (const x of list) for (const name of new Set([...x.steps.flatMap(names), ...(x.steps.length > 1 ? ['несколько шагов'] : [])])) {
    const r = res.get(name) ?? { name, scenarios: 0, applicable: 0, required: 0 };
    r.scenarios++; r.applicable += +x.applicable; r.required += +x.required; res.set(name, r);
  }
  return [...res.values()].sort((a, b) => b.scenarios - a.scenarios || a.name.localeCompare(b.name));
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

export const NAMES                         = { passed: 'прошёл', failed: 'не совпал', error: 'сбой', partial: 'частично', skipped: 'пропущен', blocked: 'не дошёл', not_applicable: 'не через сервер' };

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
// пароль базы и токены (JWT) — не в журнал и не в отчёт
export const redact = (s        ) => s.replace(/\b([\w-]*(?:_session|client_secret|password))=[^;&\s"]+/gi, '$1=***').replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '***').replace(/(\b[a-z][\w+.-]*:\/\/[^:@/\s]*):[^@/\s]*@/gi, '$1:***@');

// Штатный main не следит за stdin, поэтому рядом — сторож: закрытый stdin (прогон закончился или убит) — SIGTERM всей группе.
// stdin сторожа — через отдельный дескриптор: dash (/bin/sh в Debian и Ubuntu) у фоновой команды сам подменяет stdin на /dev/null.
export const GUARD = 'exec 9<&0; "$0" </dev/null 9<&- & p=$!; { cat >/dev/null; kill -TERM $p; } <&9 9<&- & wait $p; s=$?; trap "" TERM; kill -TERM 0; exit $s';

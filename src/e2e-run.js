// Исполнение сценария через сеть и сравнение с ожиданиями. Ожидания — из сценария (then), наблюдения — из ответа сервера,
// повторного чтения через API, базы и outbox; сверка с моделью целиком ловит и то, чего в then не написали.
import { fileBytes, fileForm, FILE_REFUSALS, FILE_STATUS, withoutFile } from './e2e-files.js';
import { deferredFile, filePlan } from './files.js';
import { rulesWire } from './calc.js';
import { parseJsonExact, wireOf } from './bigint.js';
import { allowedEnabled, allowedPlan, countPath, httpRoutes, queryString, routeOf, viewRouteOf,             } from './http.js';
import { createdIdOf, DEFAULT_AT, formatNumber, givenIds, idKind, instantiate, ownerOf, stepWorlds, thenIds, viewOwnerOf,                                                                                 } from './lib.js';
import { observeRead, stepDetail, traceCommand, traceFlow } from './check.js';
import { siteAddresses } from './addresses.js';
import { addressed } from './trace.js';
import { traceDifference, traceText,              } from './observe-go.js';
                                                     
import { difference } from './parity-cases.js';
import { comparable, unorderedLists,                } from './parity-compare.js';
import { buildRel, loadProfile } from './rel.js';
import { eventMessages } from './events-contract.js';
import { countersOf } from './e2e-go.js';
import { opaqueOf, raceInfo, RACES, told,                       } from './e2e-races.js';
                                        
import { stepSQL } from './e2e-sql.js';
import { actionOf, momentOf, requestRoute } from './e2e-routes.js';
                                                            
import { castOf, unique,                                                } from './e2e-auth.js';
import { EnvironmentError, partial, same, scenarioStatus, stepStatus, WAY,                                                                                                                   } from './e2e-plan.js';

export class TransportError extends Error {          sent         ; constructor(message        , sent         ) { super(message); this.sent = sent; } }

                                                                      
                                             
// ожидание с другим id созданной записи: заменяется только там, где с заменой оно совпадает с наблюдением
const renamed = (want     , got     , from        , to        )      => typeof want === 'string' ? want !== got && want.split(from).join(to) === got ? got : want
  : Array.isArray(want) ? want.map((y, i) => renamed(y, got?.[i], from, to)) : want && typeof want === 'object' ? Object.fromEntries(Object.entries(want).map(([k, y]) => [k, renamed(y, got?.[k], from, to)])) : want;
// @number: отклонённый запрос мог взять номер раньше прошедшего, а последовательность его не возвращает — номер созданной
// записи вправе уйти вперёд, но не дальше, чем на число отказов
export function shiftedNumbers(ir    , want     , got     , refused        )      {
  for (const [i, c] of (want.created          ).entries()) for (const [f, fd] of Object.entries     (ir.aggregates[c.type]?.fields ?? {})) {
    const now = got.created?.[i]?.type === c.type ? got.created[i].state?.[f] : undefined, was = c.state?.[f];
    if (!fd.number || typeof now !== 'string' || typeof was !== 'string' || now === was) continue;
    const re = new RegExp(`^${String(fd.number).split(/(\{yyyy\}|\{seq(?::\d+)?\})/).map(p => p === '{yyyy}' ? '(?<year>\\d{4})' : p.startsWith('{seq') ? '(?<seq>\\d+)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')}$`);
    const seq = (v        ) => Number(re.exec(v)?.groups?.seq ?? NaN), year = re.exec(was)?.groups?.year ?? '';
    const step = seq(now) - seq(was);
    if (step > 0 && step <= refused && formatNumber(String(fd.number).replaceAll('{yyyy}', year), seq(now)) === now) want = renamed(want, got, was, now);
  }
  return want;
}
export const REQUEST_KEY = 'X-Spec-Request-Key';
export const actorHeaders = (role        , id         )          => ({ 'X-Actor': role, ...(id ? { 'X-Actor-Id': id } : {}) });
export async function send(base        , method        , path        , headers         , body          , ms = 15_000)                  {
  const url = base + path;
  let r          ;
  try {
    r = await fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(ms),
      headers: { ...headers, ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
  } catch (e) {
    const cause = (e       ).cause?.code ?? (e       ).cause?.message ?? (e         ).message;
    // соединение не установлено — запрос точно не выполнен; иначе итог неизвестен, и повторять команду нельзя
    throw new TransportError(`${method} ${path}: ${cause}`, cause !== 'ECONNREFUSED');
  }
  let text        ;
  try { text = await r.text(); } catch (e) { throw new TransportError(`${method} ${path}: ответ оборвался (${(e         ).message})`, true); }
  let parsed     ;
  try { parsed = text ? parseJsonExact(text) : undefined; } catch { parsed = undefined; }
  return { status: r.status, body: parsed, ...(r.headers.get('location') ? { location: r.headers.get('location')  } : {}) };
}

// проверка границы входа (--auth oidc): схема, что сделали, что ожидалось; токенов и cookie здесь нет
                                                     
                                                                                                                                                       

export function runner(ir    , env     , repeat = (id        ) => `npx specscript e2e --http --scenario ${id}`, login        , ui     , observe = false, shown                      = new Set()) {
  const ADDRESS = observe ? siteAddresses(ir) : new Map                ();
  // значения — только у явно разрешённых полей: в остальном отчёт показывает имена
  const valuesOf = (c      , got      ) => {
    const names           = (c.fields ?? c.set ?? []).filter((f        ) => shown.has(`${c.type}.${f}`)), of = (v         ) => (typeof v === 'bigint' ? String(v) : v);
    const was = got.before[c.type]?.[c.id]?.fields, now = (got.states[c.type]?.[c.id] ?? got.created.find((g      ) => g.type === c.type && same(g.state?.fields?.id, c.id))?.state)?.fields;
    return names.length ? { values: Object.fromEntries(names.map(f => [f, { ...(was?.[f] != null && { before: of(was[f]) }), ...(now?.[f] != null && { after: of(now[f]) }) }])) } : {};
  };
  const profile = loadProfile(), routes         = httpRoutes(ir), prefix         = profile.api?.basePath ?? '';
  const unordered            = unorderedLists(ir, profile);
  const routeFor = (command        ) => routeOf(routes, command) ?? routes.files.find(r => r.cmd === command);
  const opens = new Map((filePlan(ir, profile)?.opens ?? []).map(o => [o.agg, o]));   // чьи файлы сервис выдаёт сам
  // команды с кодом агента (impl/) модель целиком не предсказывает: проверяются только ожидания сценария
  const opaque = opaqueOf(ir);


                                                              
  // ожидаемый итог команд по модели: созданные записи и всё, что изменилось
  function model(x             )        {
    if (x.steps.some(s => s.sc.when && opaque.has(`${ownerOf(ir, s.sc.when.command)}.${s.sc.when.command}`))) return { steps: [], note: 'эффект impl/: модель целиком не сверяется' };
    if (x.flow) return { steps: traceFlow(ir, x.flow, x.point).map(o => o.kind === 'command' ? o.step : undefined) };
    const sc = x.steps[0].sc;
    return { steps: [sc.when ? traceCommand(ir, sc                   , [sc.when.args], x.point).steps[0] : undefined] };
  }

  // последовательности базы — за id исходных записей: дальше база выдаёт те же числа, что и счётчики сценариев
  const roots = buildRel(ir, profile).tables.filter(t => t.role === 'root'), tables = env.server ? [] : roots.filter(t => idKind(ir, t.aggregate, profile) === 'number' && t.id?.issued !== 'model');   // у календаря ключ — год: последовательности нет
  const sequences = (x             ) => Object.entries(countersOf(x)).flatMap(([type, last]) => tables.filter(t => t.aggregate === type)
    .map(t => ({ Table: t.name, Name: (t       ).hosted?.seq ?? '', Last: last })));

  // тот же сценарий с другими условиями действий (момент, участник) и весь его итог по модели
  const changed = (x             , patch                    )              => {
    const edit = (sc     ) => { const k = sc.when ? 'when' : sc.query ? 'query' : 'read'; return { ...sc, [k]: { ...sc[k], ...patch(sc[k]) } }; };
    return { ...x, ...(x.flow && { flow: { ...x.flow, steps: x.flow.steps.map(edit) } }), steps: x.steps.map(s => ({ ...s, sc: edit(s.sc) })) };
  };
  const view = (x             )      => {
    const sc = x.steps[0].sc;
    return x.flow ? traceFlow(ir, x.flow, x.point) : sc.when ? traceCommand(ir, sc                   , [sc.when.args], x.point).steps : observeRead(ir, sc                 , x.point);
  };
  // Токен всегда чей-то. Участнику без id прогон даёт учётную запись, если по модели итог от этого не меняется.
  function withIds(x             )                       {
    const roles = [...new Set(x.steps.filter(s => s.net).map(s => { const sc      = s.sc, op = sc.when ?? sc.query ?? sc.read; return op.as ? '' : op.actor          ; }).filter(Boolean))];
    if (!roles.length) return x;
    const id = (role        ) => {
      const s = login .schemes.find(y => y.possible.includes(role)), type = s?.view?.agg ?? s?.participant, n = 990001 + (ir.roles ?? []).indexOf(role);
      return type && idKind(ir, type, profile) === 'uuid' ? `00000000-0000-4000-8000-000000${n}` : String(n);
    };
    const named = changed(x, op => op.as || !roles.includes(op.actor) ? {} : { as: id(op.actor) });
    try { if (!difference(view(x), view(named))) return named; } catch { /* причина та же: с id сценарий другой */ }
    return `участник ${roles.join(', ')} без id (as), и с id итог другой: токен всегда чей-то`;
  }

  // часы сервера: тестового и штатного под управлением; у штатного с --clock system они свои
  const clock = (at         ) => (env.server ?? env.control)?.ask({ At: at ?? DEFAULT_AT });

  // Штатный сервер. Под управлением прогона не годятся только сценарии с внешними правилами и шагами не по HTTP. С системными
  // часами — ещё те, чей итог зависит от времени, кто создаёт записи с UUID и трогает виды с таймерами.
  const timed = new Set(Object.entries(ir.aggregates).filter(([, a]) => Object.values     (a.commands).some(c => c.timer || c.timerRun)).map(([t]) => t));
  const RANDOM_IDS = 'создаёт записи с UUID: штатный сервер выдаёт случайные id';
  const created = (x             , was      = view(x))         => x.flow ? was.flatMap((o      ) => o.step?.created ?? []) : x.steps[0].sc.when ? was[0].created : [];
  // правило, о котором сценарий молчит, в модели выполнено: с отказом итог другой — значит, сервис его спросит
  const yesNo = Object.entries     ((ir       ).rules ?? {}).filter(([, r]) => !r.result).map(([n]) => n);
  const asks = (x             )          => yesNo.some(n => {
    const rules = { [n]: false }, sc = x.steps[0].sc;
    const denied              = { ...x, ...(x.flow && { flow: { ...x.flow, rules } }), steps: [{ ...x.steps[0], sc: { ...sc, rules }              }, ...x.steps.slice(1)] };
    try { return !!difference(view(x), view(denied)); } catch { return true; }
  });
  const fileResource = (command        )         => (ir.aggregates[ownerOf(ir, command) ].commands[command]       ).file.resource;
  function unsuitable(x             )                     {
    if (Object.keys((x.flow ?? x.steps[0].sc       ).rules ?? {}).length) return 'внешние правила заданы в сценарии, штатный сервер спрашивает настоящие';
    if (asks(x)) return 'итог зависит от ответа внешнего правила, штатный сервер спрашивает настоящее';
    const by = env.control;
    if (!x.steps.every(s => s.net || by && s.timer)) return 'часть шагов не вызывается по HTTP';
    if (x.steps.some(s => s.file && deferredFile(profile, fileResource(s.sc.when .command)))) return 'команда ждёт проверки файла (check: deferred): своим сервером её проверяет --http, а ожидание — тесты проекта';
    if (by) { const uuid = !by.ids && created(x).some(c => idKind(ir, c.type, profile) !== 'number'); return uuid ? RANDOM_IDS : undefined; }
    if (x.steps.some(s => s.file)) return 'штатному серверу для файлов нужно своё хранилище';
    const t = Object.keys((x.flow ?? x.steps[0].sc).given).find(g => timed.has(g));
    if (t) return `у ${t} есть команды таймера: фоновый проход может изменить запись`;
    const now = new Date().toISOString().slice(0, 19) + 'Z';
    let was     , is     ;
    try { was = view(x); is = view(changed(x, () => ({ at: now }))); } catch { return 'модель не даёт итог на текущее время'; }
    if (difference(was, is)) return 'итог зависит от времени, а часы штатного сервера не управляются';
    return created(x, was).some(c => idKind(ir, c.type, profile) !== 'number') ? RANDOM_IDS : undefined;
  }

  function commandObservations(x             , n        , sc                 , got      , answer                    , want                  , created                                            )                {
    const out                = [];
    const add = (expectation        , source        , expected         , actual         , ok = same(actual, expected)) =>
      out.push({ expectation, source, status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected, actual: actual ?? null }) });
    const then = sc.then, target = ownerOf(ir, sc.when.command) ;
    if ('error' in then) {
      if (answer) {
        add('then.error', 'response', then.error, answer.body?.error);
        add('код ответа', 'response', (ir.aggregates[target].commands[sc.when.command]       ).file && FILE_STATUS[then.error] || got.wantStatus, answer.status);
      } else add('then.error', 'database', then.error, got.error);
      const changed = (got.changes          ).map(c => `${c.kind === 'added' ? 'появилась' : c.kind === 'removed' ? 'пропала' : 'изменилась'} запись ${c.type} ${c.id}${c.fields ? `: ${c.fields.join(', ')}` : ''}`);
      add('записи не изменились', 'database', [], changed);
      add('событий нет', 'outbox', [], got.events.map((e      ) => e.name));
      add('уведомления не изменились', 'database', [], [...got.notified.map((v      ) => v.text), ...got.withdrawn]);
    } else {
      if (answer && x.route) {
        const want = x.route.call .status;
        add('код ответа', 'response', want ?? 'успех', answer.status, want ? answer.status === want : answer.status < 400);
      } else if (answer) {
        const route = routeFor(sc.when.command) , made = created.find(c => c.type === route.creates);
        if (answer.status >= 400) { add('команда выполнена', 'response', 'успех', `${answer.status} ${answer.body?.error ?? ''}`.trim()); }
        else {
          const usual = (ir.aggregates[target].commands[sc.when.command]       ).delete ? 204 : 200;   // после удаления отвечать записью нечем
          add('код ответа', 'response', made ? 201 : route.creates ? 'успех' : usual, answer.status, made ? answer.status === 201 : answer.status === usual || (!!route.creates && answer.status === 201));
          if (made) add(`адрес созданной записи ${made.type}`, 'response', `${prefix}${routes.bases[made.type]}/${made.id}`, answer.location);
        }
      } else add('команда выполнена', 'database', null, got.error);
      const record = (type        , id        ) => { const s = got.states[type]?.[id]; return s && { ...s.fields, ...s.derived }; };
      for (const [type, list] of Object.entries(then.states)) {
        const ids = thenIds(ir, sc.given, type, list);
        list.forEach((data, i) => {
          const now = record(type, String(ids[i])), name = list.length > 1 || (sc.given[type]?.length ?? 0) > 1 ? `${type} ${ids[i]}` : type;
          for (const [k, v] of Object.entries(data)) add(`then.${name}.${k}`, 'database', v, now?.[k]);
          // тот же агрегат — в ответе на команду (созданный командой вернётся он, а не цель)
          if (answer && !x.route && answer.status < 400 && type === target && !routeFor(sc.when.command) .creates && same(answer.body?.id, ids[i]))
            for (const [k, v] of Object.entries(data)) add(`then.${name}.${k}`, 'response', v, answer.body?.[k]);
        });
      }
      const removed = (got.changes          ).filter(c => c.kind === 'removed').map(c => `${c.type} ${c.id}`).sort(), wantRemoved = (then.deleted ?? []).map(d => `${d.type} ${d.id}`).sort();
      if (removed.length || wantRemoved.length) add('then.deleted', 'database', wantRemoved, removed);
      const nth                         = {};
      for (const c of created) {
        const k = nth[c.type] = (nth[c.type] ?? -1) + 1, name = k ? `${c.type}[${k}]` : c.type;
        const s = got.created.find((g      ) => g.type === c.type && same(g.state?.fields?.id, c.id))?.state, now = s && { ...s.fields, ...s.derived };
        for (const [f, v] of Object.entries(c.data)) add(`then.created.${name}.${f}`, 'database', v, now?.[f]);
        if (!Object.keys(c.data).length) add(`then.created.${name}`, 'database', c.id, now?.id);
      }
      const names = got.events.map((e      ) => e.name), wanted = then.events.map(e => e.name);
      add('then.events', 'outbox', wanted, names, then.eventsInOrder ? same(names, wanted) : same([...names].sort(), [...wanted].sort()));
      const seen                         = {};
      for (const e of then.events) {
        const k = seen[e.name] = (seen[e.name] ?? -1) + 1, g = got.events.filter((y      ) => y.name === e.name)[k];
        for (const [f, v] of Object.entries(e.data ?? {})) add(`then.events.${e.name}.${f}`, 'outbox', v, g?.data?.[f]);
      }
      if (then.notified) add('then.notified', 'database', then.notified, got.notified, partial(got.notified, then.notified));
      if (then.withdrawn) add('then.withdrawn', 'database', then.withdrawn, got.withdrawn, same([...new Set(got.withdrawn)].sort(), [...then.withdrawn].sort()));
      if (then.unchanged) {
        const changes = got.changes          ;
        const known = (type        ) => Object.keys(got.before[type] ?? {});
        const listed = new Set(Object.entries(then.states).flatMap(([t, l]) => thenIds(ir, sc.given, t, l).map(id => `${t}|${id}`)));
        for (const d of then.deleted ?? []) listed.add(`${d.type}|${d.id}`);
        for (const r of then.unchanged.records) {
          const id = r.id ?? known(r.type)[0], fields = r.fields === 'all' ? undefined : r.fields;
          listed.add(`${r.type}|${id}`);
          const c = changes.find(y => y.type === r.type && y.id === id), was = got.before[r.type]?.[id], now = got.states[r.type]?.[id];
          const moved = !c && !now ? ['запись пропала'] : c?.kind === 'removed' ? ['запись пропала'] : [...(c?.fields ?? []), ...Object.keys(now?.derived ?? {}).filter(f => !same(now.derived[f], was?.derived?.[f]))]
            .filter(f => !fields || fields.includes(f));
          add(`then.unchanged.${r.type}${fields ? ': ' + fields.join(', ') : ''}`, 'database', [], moved);
        }
        if (then.unchanged.others) add('then.unchanged.others', 'database', [], changes.filter(c => c.kind !== 'added' && !listed.has(`${c.type}|${c.id}`)).map(c => `${c.type} ${c.id}`));
      }
    }
    if (want) {
      const d = difference(comparable(ir, want, false, unordered), comparable(ir, got, true, unordered));
      out.push({ expectation: 'весь итог — как в модели', source: 'model', status: d ? 'failed' : 'passed', ...(d && { expected: d.expected ?? null, actual: d.actual ?? null, reason: d.path }) });
    }
    return out;
  }

  // Ход исполнения в процессе сервера (--trace) против хода в модели. Проход таймера исполняет операции всех созревших
  // записей: среди них должна быть такая, как в сценарии.
  function way(want      , operations           , timer         , file = false)              {
    const head = { expectation: WAY, source: 'model'          };
    if (operations.some(o => o.truncated)) return { ...head, status: 'skipped', reason: 'трасса неполная: больше узлов, чем собирает сервер' };
    const sim = addressed(stepDetail.get(want) .trace, ADDRESS), list = operations.length ? operations : [{ nodes: [], attempts: 0, durationUs: 0 }];
    // отказ таймера виден, только если проход выбрал запись
    if (timer && sim[0]?.error && !operations.some(o => o.nodes[0]?.at === sim[0].at)) return { ...head, status: 'skipped', reason: 'проход таймера эту запись не выбрал' };
    if (file) {
      // негодный файл отклоняет приём: была только проба — с годным файлом и с откатом
      if (FILE_REFUSALS.has(sim[0]?.error ?? '')) return { expectation: 'файл отклонён до команды', source: 'model', status: operations.length > 1 ? 'failed' : 'passed', ...(operations.length > 1 && { expected: 'команда не выполняется', actual: operations.slice(1).map(o => o.nodes[0]?.at ?? 'без команды') }) };
      // сначала проба с откатом, затем сама команда: сверяется она
      if (operations.length === 2 && operations[0].nodes[0]?.at === operations[1].nodes[0]?.at) return way(want, operations.slice(1), timer);
    }
    if (!timer && operations.length > 1) return { ...head, status: 'failed', expected: 'одна операция', actual: operations.map(o => o.nodes[0]?.at ?? 'без команды') };
    const found = list.map(o => traceDifference(sim, o.nodes)), d = found.every(x => x) ? found[0]  : undefined;
    return d ? { ...head, status: 'failed', expected: traceText(d.expected), actual: traceText(d.actual), reason: d.at } : { ...head, status: 'passed' };
  }

  function readObservations(sc                              , got      , answer        )                {
    const out                = [], then      = sc.then;
    const add = (expectation        , expected         , actual         , ok = same(actual, expected), source         = 'response') =>
      out.push({ expectation, source, status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected, actual: actual ?? null }) });
    const body = answer.body;
    if ('error' in then) { add('then.error', then.error, body?.error); add('код ответа', got.wantStatus, answer.status); }
    else if (answer.status !== 200) add('код ответа', 200, `${answer.status} ${body?.error ?? ''}`.trim());
    else if (sc.read) for (const [k, v] of Object.entries(then.fields)) add(`then.${sc.read.type}.${k}`, v, body?.[k]);
    else if ('count' in then) add('then.count', then.count, body?.count);
    else {
      if ('ids' in then) add('then.ids', then.ids, body?.items?.map((i      ) => i.id));
      else { const rows = then.items ?? then.rows; if (then.result) add('then.result', rows[0], body, partial(body, rows[0])); else add(then.items ? 'then.items' : 'then.rows', rows, body?.items, partial(body?.items, rows)); }
      if (then.more !== undefined) add('then.more', then.more, !!body?.cursor);
    }
    add('чтение ничего не меняет', [], [...got.changed, ...got.events], undefined, 'database');
    return out;
  }

  async function viaRoute   (route        , go                  )             {
    try { return await go(); } catch (e) {
      if (e instanceof EnvironmentError) throw e;
      const cause = (e       ).cause?.code ?? (e       ).cause?.message ?? (e         ).message;
      throw new TransportError(`${route}: ${cause}`, cause !== 'ECONNREFUSED');
    }
  }

  // Своя проверка маршрута (--routes): код адаптера на исходных данных сценария. Чтение (GET, HEAD) не должно ничего менять.
  async function probe(x             , index        , cast       )                      {
    const { route, method, path, probe: own } = x.route , s = x.steps[0], a = actionOf(ir, x, s), requests            = [], observations                = [];
    const head = { step: 1, operation: route, transport: 'network'         , requests, observations }, still = method === 'GET' || method === 'HEAD';
    const person = async (role        , id         )                   => {
      if (!login) return actorHeaders(role, id);
      const p = cast?.people.get(`${role}|${id ?? ''}`);
      if (!p) throw new EnvironmentError(`--routes, ${route}: участника ${role} ${id ?? ''} в сценарии нет, токен взять не для кого`);
      return bearer(await login.token(p), role);
    };
    await clock(momentOf(s));
    if (still) await env.stand.ask({ Op: 'step', Step: `${index}.0`, Read: true, Direct: false, All: true, Error: '', Withdraw: [] });
    try {
      await own .check({ ...a,
        request: async ({ as, ...r } = {}) => {
          const seen          = { method, path }, who = as === null ? {} : as ? await person(as.role, as.actor) : await person(a.role, a.actor);
          requests.push(seen);
          const got = await viaRoute(route, () => requestRoute(env.base, x.route , r, who, a.target));
          seen.status = got.status;
          return got;
        },
        expect: (what, actual, expected) => { const ok = same(actual, expected); observations.push({ expectation: what, source: 'response', status: ok ? 'passed' : 'failed', ...(!ok && { expected, actual: actual ?? null }) }); } });
    } catch (e) {
      if (e instanceof EnvironmentError) throw e;
      if (e instanceof TransportError) return { ...head, observations: [], status: 'error', reason: e.message };
      observations.push({ expectation: 'проверка выполнена до конца', source: 'response', status: 'failed', expected: 'без ошибок', actual: (e         ).message });
    }
    if (still) {
      const got = await env.stand.ask({ Op: 'done', Error: '', Created: [] }), moved = [...(got.changes          ).map(c => `${c.type} ${c.id}`), ...got.events.map((e      ) => e.name)];
      if (observations.length) observations.push({ expectation: 'чтение ничего не меняет', source: 'database', status: moved.length ? 'failed' : 'passed', ...(moved.length && { expected: [], actual: moved }) });
    }
    return { ...head, status: stepStatus(head), ...(!observations.length && { reason: 'проверка ничего не сравнила: вызовите expect' }) };
  }

  // Одно действие по сети. Команду с неизвестным итогом не повторяем: итог показывает база.
  async function act(s         , cursor                    , target                    , requests           , who         , manual              )                  {
    const sc      = s.sc;
    if (manual) {
      const { route, call } = { ...manual.route , call: manual.route .call  }, r          = { method: manual.route .method, path: manual.route .path };
      requests.push(r);
      const a = await viaRoute(route, () => requestRoute(env.base, manual.route , call.request(actionOf(ir, manual, s)), who, target));
      r.status = a.status;
      const error = call.error ? call.error(a) : (a.json                    )?.error;
      return { status: a.status, body: a.status < 400 ? undefined : { error } };
    }
    let method = 'GET', path        , shown        , body         ;
    if (sc.when) {
      const route = routeFor(sc.when.command) , cmd = ir.aggregates[route.agg].commands[sc.when.command];
      method = 'POST'; shown = route.path; path = route.path.replace('{id}', encodeURIComponent(target ?? ''));
      body = wireOf(cmd.params       , sc.when.args, ir.types       );
      if (s.file) { body = fileForm(sc.when.args, withoutFile(body        )); who = { ...who, 'Idempotency-Key': sc.when.args.fileId }; }   // по ключу база стенда даёт файлу номер из сценария
    } else if (sc.query) {
      const route = viewRouteOf(routes, sc.query.view) , view      = ir.aggregates[viewOwnerOf(ir, sc.query.view) ].views [sc.query.view], qs = queryString(view, sc.query);
      if (sc.query.count) { shown = route.path + '/count'; path = countPath(route.path, qs, !!view.page); }
      else {
        const after = view.page && cursor !== undefined ? 'after=' + encodeURIComponent(cursor) : '';
        shown = route.path; path = route.path + (qs || after ? '?' + [qs, after].filter(Boolean).join('&') : '');
      }
    } else { shown = routes.bases[sc.read.type] + '/{id}'; path = `${routes.bases[sc.read.type]}/${encodeURIComponent(sc.read.id)}`; }
    const r          = { method, path: prefix + shown };
    requests.push(r);
    const a = await send(env.base, method, prefix + path, who, body);
    r.status = a.status;
    return a;
  }

  // то же состояние — отдельным чтением через API от того же участника; ему может быть не разрешено — это не расхождение
  async function reread(sc                 , created                                            , requests           , who         , renamed = false)                         {
    if ('error' in sc.then) return [];
    const list = [...Object.entries(sc.then.states).flatMap(([type, l]) => { const ids = thenIds(ir, sc.given, type, l); return l.map((data, i) => ({ type, id: String(ids[i]), data })); }), ...created];
    const out                = [];
    for (const { type, id } of sc.then.deleted ?? []) {
      if ((ir.aggregates[type]       ).read?.none) continue;
      const r          = { method: 'GET', path: `${prefix}${routes.bases[type]}/{id}` };
      requests.push(r);
      r.status = (await send(env.base, 'GET', `${prefix}${routes.bases[type]}/${encodeURIComponent(id)}`, who)).status;
      if (r.status === 401 || r.status === 403) continue;   // этот участник запись и прежде не читал
      out.push({ expectation: `then.deleted.${type}`, source: 'api', status: r.status === 404 ? 'passed' : 'failed', ...(r.status === 404 ? {} : { expected: 404, actual: r.status }) });
    }
    for (const { type, id, data } of list) {
      if ((ir.aggregates[type]       ).read?.none || !Object.keys(data).length) continue;
      const r          = { method: 'GET', path: `${prefix}${routes.bases[type]}/{id}` };
      requests.push(r);
      const a = await send(env.base, 'GET', `${prefix}${routes.bases[type]}/${encodeURIComponent(id)}`, who);
      r.status = a.status;
      if (a.status === 403 || a.status === 404 || a.status === 401 && renamed) continue;
      for (const [k, v] of Object.entries(data)) { const ok = a.status === 200 && same(a.body?.[k], v);
        out.push({ expectation: `then.${type}.${k}`, source: 'api', status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected: v, actual: a.status === 200 ? a.body?.[k] ?? null : a.status }) }); }
    }
    return out;
  }

  // Принятый файл — тем же участником через выдачу: открывается тому, кто видит запись (или её отдаёт представление open), и содержимое то же.
  async function reopen(s         , id        , requests           , who         )                         {
    const sc = s.sc                   , type = ownerOf(ir, sc.when.command) , open = opens.get(type), base = `${prefix}${routes.bases[type]}`, file = sc.when.args.fileId;
    if (!open) return [];
    const add = (status                 , expected        , ok         , actual          = status)                =>
      [{ expectation: 'файл через выдачу', source: 'api', status: ok ? 'passed' : 'failed', ...(!ok && { expected, actual }) }];
    try {
      let path = `${base}/${encodeURIComponent(id)}`, shown = `${base}/{id}`;
      if (open.view) {
        const v      = ir.aggregates[type].views [open.view], [a, b] = Object.keys(v.params);
        shown = prefix + viewRouteOf(routes, open.view) .path; path = `${shown}?${queryString(v, { args: { [a]: id, [b]: file } })}`;
      }
      const seen = await send(env.base, 'GET', path, who);
      requests.push({ method: 'GET', path: shown, status: seen.status });
      if (seen.status === 401) return [];   // команда сменила самого участника
      const may = seen.status === 200 && (!open.view || !!seen.body?.items?.some((i      ) => same(i.id, id)));
      const r = await fetch(`${env.base}${base}/${encodeURIComponent(id)}/files/${encodeURIComponent(file)}`, { headers: who, signal: AbortSignal.timeout(15_000) }), body = Buffer.from(await r.arrayBuffer());
      requests.push({ method: 'GET', path: `${base}/{id}/files/{file}`, status: r.status });
      if (!may) return add(r.status, 'отказ: запись этому участнику не видна', r.status === 403 || r.status === 404);
      return add(r.status, 'отправленное содержимое', r.status === 200 && body.equals(fileBytes(sc.when.args)          ), r.status === 200 ? `другое содержимое, ${body.length} Б` : r.status);
    } catch (e) { return add('нет ответа', 'ответ сервера', false, (e         ).message); }
  }

  // Что сервис предлагает этому участнику по записи (allowed): пусто — поля нет, команда в нём не бывает или запись не прочитать
  async function allowed(type        , command        , id        , who         , requests           )                               {
    if (!allowedEnabled(profile) || (ir.aggregates[type]       ).read?.none || !allowedPlan(ir, routes, type).some(p => p.cmd === command)) return;
    const a = await send(env.base, 'GET', `${prefix}${routes.bases[type]}/${encodeURIComponent(id)}`, who);
    requests.push({ method: 'GET', path: `${prefix}${routes.bases[type]}/{id}`, status: a.status });
    return a.status === 200 && Array.isArray(a.body?.allowed) ? a.body.allowed.includes(command) : undefined;
  }

  const bearer = (token        , role         )          => ({ Authorization: `Bearer ${token}`, ...(role && { 'X-Actor-Role': role }) });
  // свежему серверу — счётчики id и ответы внешних правил сценария; штатному правила не подменяются
  const begin = (x             , at         ) => env.server ? env.server.ask({ ...(at && { At: at }), Start: true, Last: countersOf(x), Rules: rulesWire(ir, (x.flow ?? x.steps[0].sc       ).rules) })
    : env.control?.ask({ At: at ?? DEFAULT_AT, Start: true, Last: countersOf(x) });
  // Исходные данные до действия: запись из базы против given поверх образца. Имена полей — без значений: в них могут быть личные данные.
  const misplaced = (x             , records      )           => Object.entries        ((x.flow ?? x.steps[0].sc).given).flatMap(([type, list]) => {
    // номер (@number) двух записей с одним образцом стенд делает разным; о чём given и образец молчат: обязательному полю база и Go дают нулевое значение, списку — пустой
    const agg = ir.aggregates[type], silent = (d      , f        , got         , want         ) => !!(agg.fields[f]       ).number && d[f] === undefined || want === undefined && (!agg.fields[f].optional || Array.isArray(got) && !got.length);
    const ids = givenIds(ir, (x.flow ?? x.steps[0].sc).given, type);
    return list.flatMap((d, i) => {
      const want = instantiate(agg, d[agg.stateField], d), got = records?.[type]?.[ids[i]]?.fields;
      if (!got) return [`${type} ${ids[i]}: записи нет`];
      const bad = [...new Set([...Object.keys(want), ...Object.keys(got)])].filter(f => Object.hasOwn(agg.fields, f) && !same(got[f], want[f]) && !silent(d, f, got[f], want[f]));
      return bad.length ? [`${type} ${ids[i]}: ${bad.join(', ')}`] : [];
    });
  });
  async function prepare(x             , index        , extras          = []) {
    // штатный сервер прошлого сценария мешал бы подготовке: он держит outbox и проходит таймеры. Брокер пока недоступен:
    // запись в outbox и доставка — два разных наблюдения
    if (!env.server) { await env.halt(); await env.gate?.close(); }
    const { records } = await env.stand.ask({ Op: 'given', Index: index, Sequences: sequences(x), Extras: extras }), wrong = misplaced(x, records);
    if (wrong.length) throw new EnvironmentError(`стенд: подготовка — в базе не то, что в given: ${wrong.join('; ')}`);
    if (!env.server) await env.restart();   // после исходных данных: фоновые проходы штатного сервера стартуют вместе с ним
    await begin(x);
  }

  // Штатный сервер со входом по заголовкам может завести запись участника при первом запросе. Пусть она уже есть, как у
  // работающего сервиса: иначе её создание выглядит изменением от чтения. Список участников с лишней записью был бы другим — там не ставим
  function guests(x             )          {
    const type = ir.participant, a = type ? ir.aggregates[type] : undefined;
    if (env.server || login || !type || !a?.stateField || x.steps.some(s => s.sc.query && a.views?.[s.sc.query.view])) return [];
    const given = (x.flow ?? x.steps[0].sc).given, has = new Set(given[type] ? givenIds(ir, given, type) : []), out = new Map               ();
    for (const s of x.steps) {
      const op      = s.sc.when ?? s.sc.query ?? s.sc.read, id                     = op.as;
      if (!s.net || id === undefined || has.has(id) || out.has(id)) continue;
      const patch       = {}, status = a.initial, sample = instantiate(a, status, {});
      for (const [k, f] of Object.entries     (a.fields)) { const vs = f.values ?? f.of?.values; if (k !== a.stateField && vs?.includes(op.actor)) patch[k] = f.type === 'list' ? [op.actor] : op.actor; }
      for (const u of a.unique ?? []) if (typeof sample[u.field] === 'string') patch[u.field] = unique(sample[u.field], out.size + 1 + Number(/\d+$/.exec(id)?.[0] ?? 0));
      out.set(id, { Type: type, ID: id, Status: status, Patch: patch });
    }
    return [...out.values()];
  }

  const DELIVERY_MS = 20_000;
  // брокер становится доступен: у штатного сервера открывается дверь, тестовый включает Relay
  const deliver = async (on = true) => { if (env.server) await env.server.ask({ Relay: on }); else if (on) await env.gate .open(); };
  const outbox = async () => (await env.stand.ask({ Op: 'outbox' })).events          ;
  const inTopics = async (events        , ms = DELIVERY_MS) => env.stand.ask({ Op: 'messages', Events: events, WaitMs: ms }, ms + 45_000);
  // outbox пустеет после подтверждения брокера, отдельной фиксацией
  async function drained() {
    for (const until = Date.now() + 10_000; ;) {
      const left = await outbox();
      if (!left.length || Date.now() > until) return left;
      await new Promise(r => setTimeout(r, 50));
    }
  }

  // куда и чем уходит каждое событие — по профилю, а не по коду, который проверяется
  const sent = profile.events?.broker === 'kafka' ? eventMessages(ir, profile) : [];
  const route = (e      ) => sent.find(x => x.aggregate === e.aggregate && x.event === e.type) ;
  const keyOf = (e      ) => { const { key } = route(e); return key ? String(e.data[key]) : e.aggregateId; };

  // Доставка: события сценария уже в outbox, теперь брокер доступен. Дальше работает фоновый процесс сервиса.
  async function delivery(step        )                                  {
    const events = await outbox();
    if (!events.length) return;
    const out                = [];
    const add = (expectation        , source        , expected         , actual         , ok = same(actual, expected)) =>
      out.push({ expectation, source, status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected, actual: actual ?? null }) });
    await deliver();
    const { messages, source } = await inTopics(events)                                        ;
    for (const e of events) {
      const got = messages.filter(m => m.id === e.id), m = got[0], name = `доставка ${e.type}`, to = route(e);
      if (!m) { add(name, 'broker', 'сообщение в теме ' + to.topic, `записано в outbox, за ${DELIVERY_MS / 1000} с не доставлено`); continue; }
      add(`${name}: тема`, 'broker', to.topic, m.topic);
      add(`${name}: ключ`, 'broker', keyOf(e), m.key);
      if (to.data) add(`${name}: данные без конверта`, 'broker', e.data, m.value); else add(`${name}: конверт`, 'broker', { ...e, source }, m.value);
      add(`${name}: заголовки`, 'broker', { type: e.type, id: e.id, ...(to.data ? { source, time: e.time } : {}), ...Object.fromEntries(to.headers.filter(h => e.data[h] != null).map(h => [h, String(e.data[h])])) }, { type: m.type, id: m.id, ...m.headers });
      add(`${name}: сообщений`, 'broker', 1, got.length);
    }
    const order = (xs        ) => { const by       = {}; for (const x of xs) (by[`${x.topic}|${x.key}`] ??= []).push(x.id); return by; };
    if (messages.length === events.length) add('порядок событий с одним ключом', 'broker', order(events.map(e => ({ id: e.id, topic: route(e).topic, key: keyOf(e) }))), order(messages));
    add('outbox пуст после доставки', 'outbox', [], (await drained()).map(e => e.type));
    if (env.server) await deliver(false);
    const head = { step, operation: 'доставка событий', transport: 'broker'         , requests: [], observations: out };
    const failed = out.some(o => o.status === 'failed');
    return { ...head, status: stepStatus(head), ...(failed && env.log() && { reason: `журнал сервера:${env.log()}` }) };
  }

  // Брокер события принял, а процесс умер раньше фиксации: outbox полон. «Хотя бы один раз» — после перезапуска те же
  // события приходят ещё раз с прежними номером, ключом и данными: по номеру получатель и узнаёт повтор.
  async function torn(x             , index        , extras         , at        , command                       , name        )                 {
    await prepare(x, index, extras);
    await deliver(false);   // после прошлой проверки доставка включена: она забрала бы событие раньше сбоя
    await env.server .ask({ At: at });
    await command();
    const events = await outbox(), body = (m      ) => JSON.stringify([m.topic, m.key, m.value], (_, v) => typeof v === 'bigint' ? String(v) : v);
    await env.server .ask({ Crash: true });
    await env.crashed();
    const kept = (await outbox()).length;
    await env.restart(); await deliver();
    const left = await drained(), { messages } = await inTopics(events)                        ;
    await deliver(false);
    const copies = events.map(e => messages.filter(m => m.id === e.id)), differ = copies.filter(c => new Set(c.map(body)).size > 1).length;
    const expected = `в outbox осталось: ${events.length}; каждое событие пришло дважды, копии одинаковы; потом outbox пуст`;
    const actual = `в outbox осталось: ${kept}; ${copies.every(c => c.length === 2) ? 'каждое событие пришло дважды' : `копий: ${copies.map(c => c.length).join(', ')}`}, ${differ ? `отличаются: ${differ}` : 'копии одинаковы'}; потом outbox ${left.length ? `не пуст: ${left.length}` : 'пуст'}`;
    return { check: name, status: expected === actual ? 'passed' : 'failed', expected, actual, scenario: x.id };
  }

  // Два запроса сразу. Точка встречи — база: запись в таблицу заперта, пока оба запроса до неё не дойдут. Первый уже ждёт,
  // когда уходит второй, — порядок известен, а транзакции открыты обе. Задержек по времени нет.
  async function race(x             , index        , r      )                      {
    const requests            = [], out                = [], sent                                                                = [];
    const add = (expectation        , source        , expected         , actual         , ok = same(actual, expected)) =>
      out.push({ expectation, source, status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected, actual: actual ?? null }) });
    const head = { step: 1, operation: r.operations[0] === r.operations[1] ? r.operations[0] : r.operations.join(' + '), title: RACES[r.kind], transport: 'network'         , requests, observations: out };
    const ops = x.steps.map(s => (s.sc                   ).when), type = ownerOf(ir, ops[0].command) , route = routeFor(ops[0].command) ;
    const table = roots.find(t => t.aggregate === (route.creates ?? type)) .name;
    await prepare(x, index);
    await env.server .ask({ At: ops[0].at ?? DEFAULT_AT });
    const extra          = {};
    if (r.kind === 'key') extra[REQUEST_KEY] = 'race';
    if (r.kind === 'version') {
      const path = `${routes.bases[type]}/${encodeURIComponent(r.target )}`, got = await fetch(env.base + prefix + path, { headers: actorHeaders(ops[0].actor, ops[0].as) });
      await got.arrayBuffer();
      requests.push({ method: 'GET', path: `${prefix}${routes.bases[type]}/{id}`, status: got.status });
      const tag = got.headers.get('etag');
      if (got.status !== 200 || !tag) { out.push({ expectation: 'версия записи', source: 'api', status: 'skipped', reason: `участник ${ops[0].actor} запись не читает: версию взять неоткуда` }); return { ...head, status: 'skipped', reason: out[0].reason }; }
      extra['If-Match'] = tag;
    }
    const fire = (i        ) => {
      const s = { done: false, answer: act(x.steps[i], undefined, r.target, requests, { ...actorHeaders(ops[i].actor, ops[i].as), ...extra }).catch(e => { if (e instanceof TransportError) return e; throw e; }) };
      sent.push(s); void s.answer.finally(() => { s.done = true; }).catch(() => { /* ошибку вернёт answer */ });
    };
    // все отправленные запросы стоят на блокировке или уже ответили
    const met = async () => { for (const until = Date.now() + 10_000; ;) {
      const { waiting } = await env.stand.ask({ Op: 'waiting' }), left = sent.filter(s => !s.done).length;
      if (waiting >= left || Date.now() > until) return waiting          ;
      await new Promise(ok => setTimeout(ok, 5));
    } };
    await env.stand.ask({ Op: 'step', Step: `${index}.0`, Read: false, Direct: false, All: true, Error: '', Withdraw: r.orders[0].want.withdrawn });
    await env.stand.ask({ Op: 'hold', Table: table });
    fire(0); await met();
    fire(1); const waiting = await met();
    await env.stand.ask({ Op: 'release' });
    const answers = await Promise.all(sent.map(s => s.answer));
    const lost = answers.find(a => a instanceof TransportError);
    // тот же ключ ещё раз, когда оба уже ответили
    const again = r.kind === 'key' && !lost ? await act(x.steps[0], undefined, r.target, requests, { ...actorHeaders(ops[0].actor, ops[0].as), ...extra }) : undefined;
    const errors = answers.map(a => a instanceof TransportError ? 'нет ответа' : a.status < 400 ? null : a.body?.error ?? `HTTP ${a.status}`);
    // прошёл один запрос из двух — созданная запись носит id, который достался ему
    const made = answers.map(a => a instanceof TransportError ? undefined : a.location?.split('/').at(-1)).filter(Boolean);
    const id = made.length === 1 && r.operations[0] === r.operations[1] ? decodeURIComponent(made[0] ) : undefined, idOf = (c      ) => id !== undefined && c.type === route.creates ? id : c.state.id;
    const fits = r.orders.filter(o => told(r, o.errors) === told(r, errors)), order = fits[0] ?? r.orders[0];
    const got = await env.stand.ask({ Op: 'done', Error: '', Created: fits.length ? order.want.created.map((c      ) => ({ Aggregate: c.type, ID: idOf(c) })) : [] });
    if (lost instanceof TransportError) return { ...head, status: 'error', reason: `${lost.message}. Итог неизвестен` };
    add('исходы запросов', 'response', raceInfo(r).expected, told(r, errors), fits.length > 0);
    if (again) {
      const [a, b] = answers            , view = (v        ) => ({ status: v.status, body: v.body, location: v.location });
      add('второй запрос получил ответ первого', 'response', view(a), view(b));
      add('повтор после ответа — тот же ответ', 'response', view(a), view(again));
    }
    const diffs = (fits.length ? fits : r.orders).map(o => {
      const real = comparable(ir, got, true, unordered), want = shiftedNumbers(ir, comparable(ir, o.want, false, unordered), real, errors.filter(Boolean).length), c = o.want.created.find((y      ) => y.type === route.creates);
      if (!c || id === undefined || String(c.state.id) === id) return difference(want, real);
      // уведомление с ключом по id заведено до запросов, для id из модели: у другого id снимать нечего
      const other = renamed(want, real, String(c.state.id), id);
      return difference({ ...other, withdrawn: other.withdrawn.filter((k        ) => real.withdrawn.includes(k) || !k.includes(String(c.state.id))) }, real);
    }), d = diffs.every(Boolean) ? diffs[0] : undefined;
    out.push({ expectation: r.kind === 'version' || r.kind === 'key' ? 'команда выполнена один раз: весь итог — как в модели' : 'весь итог — как у команд по очереди', source: 'model', status: d ? 'failed' : 'passed', ...(d && { expected: d.expected ?? null, actual: d.actual ?? null, reason: d.path }) });
    // запросы не встретились — об одновременности прогон ничего не говорит
    if (waiting < 2) out.push({ expectation: 'запросы встретились в базе', source: 'database', status: 'skipped', reason: 'запрос ответил, не дойдя до записи: одновременности не было' });
    const status = stepStatus(head);
    return { ...head, status, ...(waiting < 2 && status !== 'failed' && { reason: out.at(-1) .reason }) };
  }

  // Аварии на первом подходящем сценарии: сервис убит до доставки и перезапущен после неё.
  async function crashes(xs               )                   {
    const names = ['сервер убит до доставки, затем перезапущен', 'перезапуск после доставки', ...(env.server ? ['сбой между отправкой и фиксацией'] : [])];   // момент сбоя задаёт тестовый сервер
    for (const [index, x] of xs.entries()) {
      const sc      = x.steps[0].sc;
      if (x.flow || !sc.when || 'error' in sc.then || !sc.then.events.length || !x.steps[0].net || !env.server && unsuitable(x)) continue;
      let who = actorHeaders(sc.when.actor, sc.when.as), extras          = guests(x);
      if (login) {
        const named = withIds(x), cast = typeof named === 'string' ? named : castOf(ir, login.schemes, named);
        if (typeof cast === 'string') continue;
        const p = [...cast.people.values()][0];
        who = bearer(await login.token(p), p.role); extras = cast.extras;
      }
      const type = ownerOf(ir, sc.when.command) , target = ir.aggregates[type].commands[sc.when.command].factory ? undefined : String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]);
      await prepare(x, index, extras);
      await clock(sc.when.at);
      const a = await act(x.steps[0], undefined, target, [], who), events = await outbox();
      const once = `доставлено событий: ${events.length}, повторов нет`;
      const state = async (ms         ) => {
        const { messages } = await inTopics(events, ms), found = new Set(messages.map((m      ) => m.id)).size, again = messages.length - found, left = await drained();
        return `доставлено событий: ${found}, ${again ? `повторов: ${again}` : 'повторов нет'}${left.length ? `, в outbox осталось: ${left.length}` : ''}`;
      };
      const check = (name        , expected        , actual        )        => ({ check: name, status: expected === actual ? 'passed' : 'failed', expected, actual, scenario: x.id });
      if (a.status >= 400 || !events.length) return [check(names[0], 'команда выполнена, события в outbox', `${a.status} ${a.body?.error ?? ''}, событий: ${events.length}`)];
      await env.halt(true);
      const kept = (await outbox()).length;
      if (kept !== events.length) return [check(names[0], `в outbox событий: ${events.length}`, `в outbox событий: ${kept}`)];
      const again = async () => { if (!env.server) await deliver(); await env.restart(); if (env.server) await deliver(); };
      await again();
      const first = check(names[0], once, await state());
      await again();
      const second = check(names[1], once, await state());
      if (!env.server) return [first, second];
      return [first, second, await torn(x, index, extras, sc.when.at ?? DEFAULT_AT, () => act(x.steps[0], undefined, target, [], who), names[2])];
    }
    return names.map(n => ({ check: n, status: 'skipped'         , reason: 'в выборке нет подходящего сценария с событием' }));
  }

  // Граница входа: кого сервис обязан не пустить и как живёт сессия. Действие — команда из сценария, которая участнику
  // разрешена: отказ объясняется только входом. После отказа в базе и outbox ничего не должно измениться.
  async function access(xs               )                         {
    const out                = [];
    for (const scheme of login .schemes) {
      const add = (check        , expected        , actual        , extra                       = {}) =>
        out.push({ scheme: scheme.name, check, status: expected === actual ? 'passed' : 'failed', expected, actual, ...extra });
      const skip = (check        , reason        ) => out.push({ scheme: scheme.name, check, status: 'skipped', reason });
      let found                                                                           ;
      for (const [index, x] of xs.entries()) {
        const sc      = x.steps[0].sc;
        if (x.flow || !x.steps[0].net || !sc.when || 'error' in sc.then || !env.server && unsuitable(x)) continue;
        const cast = castOf(ir, login .schemes, x);
        if (typeof cast === 'string') continue;
        const person = [...cast.people.values()][0];
        if (person.scheme !== scheme.name) continue;
        // запись участника, которую добавляет прогон, можно сделать недействующей
        if (!found || scheme.active && !found.cast.extras.length && cast.extras.length) found = { x, index, cast, person };
        if (!scheme.active || found.cast.extras.length) break;
      }
      if (!found) { skip('вход', 'в выборке нет сценария с командой участника этой схемы'); continue; }
      const { x, index, cast, person } = found, s = x.steps[0], sc      = s.sc, type = ownerOf(ir, sc.when.command) ;
      const target = ir.aggregates[type].commands[sc.when.command].factory ? undefined : String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]);
      const attempt = async (who         ) => {
        await clock(sc.when.at);
        await env.stand.ask({ Op: 'step', Step: `${index}.0`, Read: false, Direct: false, All: false, Error: '', Withdraw: [] });
        let a                    , failure                            ;
        try { a = await act(s, undefined, target, [], who); } catch (e) { if (!(e instanceof TransportError)) throw e; failure = e; }
        // итог команды здесь не разбирается: стенду важно только, что стало с записями
        const got = await env.stand.ask({ Op: 'done', Error: 'e2e', Created: [] });
        return { answer: a ? a.status < 400 ? 'команда выполнена' : `${a.status} ${a.body?.error ?? ''}`.trim() : failure .message, moved: !!(got.changes.length || got.events.length) };
      };
      const denied = async (check        , code        , who         ) => {
        const { answer, moved } = await attempt(who);
        add(check, code, moved ? `${answer}, но данные изменились` : answer, { scenario: x.id });
      };
      await prepare(x, index, cast.extras);
      const token = await login .token(person), [head, body, sign] = token.split('.');
      await denied('без входа', '401 Unauthenticated', {});
      await denied('заголовки участника без токена', '401 Unauthenticated', actorHeaders(person.role, person.id));
      await denied('токен с чужой подписью', '401 Unauthenticated', bearer(`${head}.${body}.${[...sign].reverse().join('')}`));
      if (scheme.audience) await denied('токен другого приложения', '401 Unauthenticated', bearer(await login .foreign(person)));
      if (scheme.login) {
        let session;
        try { session = await login .browser(person, env.base, prefix); } catch (e) { add('вход через страницу провайдера', 'сессия', (e         ).message, { scenario: x.id }); }
        if (session) {
          const cookie = { Cookie: session.cookie }, me = await send(env.base, 'GET', `${prefix}/auth/me`, cookie);
          add('вход через страницу провайдера', `200 ${person.id}`, `${me.status} ${me.body?.id ?? me.body?.error ?? ''}`.trim(), { scenario: x.id });
          add('роль сессии', person.role, (me.body?.roles ?? []).includes(person.role) ? person.role : (me.body?.roles ?? []).join(', ') || 'нет');
          await denied('cookie сессии с чужого сайта', '401 Unauthenticated', { ...cookie, Origin: 'https://other.invalid' });
          const done = await attempt({ ...cookie, 'X-Actor-Role': person.role });
          add('команда по сессии', 'команда выполнена', done.answer, { scenario: x.id });
          const bye = await send(env.base, 'POST', `${prefix}/auth/logout`, cookie);
          add('выход', '200', String(bye.status));
          await denied('cookie после выхода', '401 Unauthenticated', cookie);
        }
      }
      if (scheme.active) {
        const own = cast.extras.find(e => e.ID === person.id), a = own && ir.aggregates[own.Type];
        const idle = a && ((a.fields[a.stateField]       ).values            ).find(v => !scheme.active .includes(v));
        if (!own || !idle) skip('недействующий участник', 'в выборке нет сценария, где запись участника можно сделать недействующей');
        else {
          await prepare(x, index, cast.extras.map(e => e === own ? { ...e, Status: idle } : e));
          await denied(`недействующий участник (${own.Type}: ${idle})`, '403 ActorNotAllowed', bearer(token));
        }
      }
    }
    return out;
  }

  async function run(x             , index        )                          {
    const began = performance.now(), steps               = [];
    const result = (extra                          = {})                 => ({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) },
      status: scenarioStatus(steps), required: x.required, repeat: repeat(x.id), durationMs: Math.round(performance.now() - began), steps, ...extra });
    if (!x.applicable) return result({ status: 'not_applicable', reason: x.reason, repeat: '' });
    if (x.route?.missing) return result({ status: 'skipped', reason: x.route.missing });
    if (x.race) { steps.push(await race(x, index, x.race)); return result({}); }
    const unfit = ui?.unfit(x);
    if (unfit) return result({ status: 'not_applicable', reason: unfit, repeat: '', required: false });
    let expected       ;
    try { expected = model(x); } catch (e) { return result({ status: 'error', reason: `модель: ${(e         ).message}` }); }
    // свою проверку маршрута действие сценария не касается: нужны только его данные и участник
    if (!env.server && !x.route?.probe) { const why = unsuitable(x); if (why) return result({ status: 'skipped', reason: why, required: !!x.route }); }
    let cast                  ;
    if (login) {
      const named = withIds(x);
      if (typeof named === 'string') return result({ status: 'skipped', reason: named, required: !!x.route });
      x = named;
      const c = castOf(ir, login.schemes, x);
      if (typeof c === 'string') return result({ status: 'skipped', reason: c, required: !!x.route });
      cast = c;
    }
    // одну и ту же запись участника могут просить и вход, и экраны
    const extras          = [...cast?.extras ?? guests(x)];
    for (const e of ui?.extras(x) ?? []) {
      const i = extras.findIndex(y => y.Type === e.Type && y.ID === e.ID);
      if (i < 0) extras.push(e); else extras[i] = { ...e, Patch: { ...extras[i].Patch, ...e.Patch } };
    }
    await prepare(x, index, extras);
    if (x.route?.probe) { steps.push(await probe(x, index, cast)); return result(); }
    const screen                        = await ui?.open(x, env.base, login && (page => login.fill([...cast .people.values()][0], page, env.base)));
    try {
    const worlds = x.flow ? stepWorlds(ir, x.flow) : undefined;
    for (const [n, s] of x.steps.entries()) {
      const head = { step: n + 1, operation: s.operation, ...(s.title && { title: s.title }), transport: s.net ? screen ? 'browser'          : 'network'          : s.timer ? 'timer'          : s.message ? 'broker'          : 'direct'          };
      if (steps.some(p => ['failed', 'error', 'blocked'].includes(p.status))) {
        const first = steps.find(p => p.status !== 'passed' && p.status !== 'partial') ;
        steps.push({ ...head, status: 'blocked', reason: `не выполнялся: шаг ${first.step} не прошёл`, requests: [], observations: [] });
        continue;
      }
      const sc      = s.sc, op = sc.when ?? sc.query ?? sc.read, requests            = [], key = `${index}.${n}`;
      const want = expected.steps[n], type = sc.when && ownerOf(ir, sc.when.command) ;
      const named                                             = sc.when && !('error' in sc.then) ? sc.then.created.map((c      ) =>
        ({ type: c.type, id: String(c.data.id ?? createdIdOf(ir, sc, type, c.type, c.nth, worlds?.[n])), data: c.data })) : [];
      const target = sc.when && !ir.aggregates[type].commands[sc.when.command].factory ? String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]) : undefined;
      await clock(op.at);
      await env.server?.ask({ Trace: true });   // прежние запросы — не этого шага
      // курсор «после записи» знает только сервис: стенд отдаёт его до начала шага
      const cursor                     = s.net && sc.query?.after !== undefined && !sc.query.count ? (await env.stand.ask({ Op: 'cursor', Step: key })).cursor : undefined;
      const answer                                             = {};
      // участник: токен его учётной записи или заголовки тестового входа
      const who          = !s.net || !cast ? actorHeaders(op.actor, op.as)
        : bearer(await login .token(cast.people.get(`${op.actor}|${op.as ?? ''}`) ), op.actor);
      const message = { Op: 'step', Step: key, Read: !sc.when, Direct: !s.net && !s.timer && !s.message, All: n === 0, Error: 'error' in sc.then ? sc.then.error : '',
        Withdraw: want?.withdrawn ?? (sc.when && !('error' in sc.then) ? sc.then.withdrawn ?? [] : []) };
      const pass                = [];
      let hidden = false;   // экран не предлагает действие, а сценарий и ждёт отказа: видимого итога нет
      let got = await env.stand.ask(message);
      // SQL и ход исполнения шага — до перезапуска сервера: новый процесс о прежнем не знает
      const watched = async ()                => sc.when && (s.net || s.timer || s.message) && env.server ? env.server.ask({ Trace: true }) : {};
      let seen                  ;
      if (s.net) {
        if (screen) {
          const route = routeFor(sc.when.command) , path = prefix + route.path;
          const may = target ? await allowed(type , sc.when.command, target, who, requests) : undefined;
          const offered = may === undefined ? undefined : await screen.offered(s);
          if (offered !== undefined) pass.push({ expectation: 'кнопка — как в allowed сервиса', source: 'ui', status: offered === may ? 'passed' : 'failed', ...(offered !== may && { expected: may, actual: offered }) });
          const shown = await screen.act(s, { method: 'POST', path: path.replace('{id}', encodeURIComponent(target ?? '')) });
          pass.push(...shown.observations); hidden = shown.hidden;
          // экран действия не предлагает — решение сервера спрашиваем сами, тем же участником и с теми же данными
          if (hidden) {
            pass.push({ expectation: 'экран не предлагает действие', source: 'ui', status: 'passed' });
            try { answer.value = await act(s, undefined, target, requests, who); }
            catch (e) { if (!(e instanceof TransportError)) throw e; answer.error = e; }
          }
          if (may === false && (answer.value?.status ?? shown.status ?? 400) < 400) pass.push({ expectation: 'действия нет в allowed — сервер отказывает', source: 'response', status: 'failed', expected: 'отказ', actual: 'команда выполнена' });
          if (shown.status !== undefined) { answer.value = { status: shown.status, body: shown.body, ...(shown.location && { location: shown.location }) }; requests.push({ method: 'POST', path, status: shown.status }); }
        } else
        try { answer.value = await act(s, cursor, target, requests, who, x.route && x); }
        catch (e) { if (!(e instanceof TransportError)) throw e; answer.error = e; }
        const ok = answer.value && answer.value.status < 400;
        got = await env.stand.ask({ Op: 'done', Error: ok ? '' : answer.value?.body?.error ?? (answer.value ? `HTTP ${answer.value.status}` : 'нет ответа'),
          Created: ok && sc.when ? (want ? want.created.map((c      ) => ({ Aggregate: c.type, ID: c.state.id })) : named.map(c => ({ Aggregate: c.type, ID: c.id }))) : [] });
      }
      if (s.timer) {
        const denied = 'error' in sc.then, go = async (name        ) => {
          const { problems } = await (env.server ?? env.control) .ask({ Timer: s.timer .name });
          pass.push({ expectation: name, source: 'timer', status: problems ? 'failed' : 'passed', ...(problems && { expected: 'без ошибок', actual: problems }) });
        };
        await go('проход таймера');
        seen = await watched();
        const created = !denied ? want ? want.created.map((c      ) => ({ Aggregate: c.type, ID: c.state.id })) : named.map(c => ({ Aggregate: c.type, ID: c.id })) : [];
        got = await env.stand.ask({ Op: 'done', Error: '', Created: created });
        // отказ проход никому не сообщает: видно только, что запись не тронута
        if (denied) pass.push({ expectation: 'then.error', source: 'timer', status: 'skipped', reason: s.gap });
        else if (s.timer.settled) {
          // сервер перезапущен, час тот же: всё, что пора было сделать, уже сделано
          await env.stand.ask({ ...message, Read: true, All: false });
          await env.restart();
          await begin(x, op.at ?? DEFAULT_AT);
          await go('проход после перезапуска');
          const next = await env.stand.ask({ Op: 'done', Error: '', Created: [] });
          const moved = [...next.changes.map((c      ) => `${c.type} ${c.id}`), ...next.events];
          pass.push({ expectation: 'второй проход ничего не меняет', source: 'database', status: moved.length ? 'failed' : 'passed', ...(moved.length && { expected: [], actual: moved }) });
        }
      }
      if (s.message) {
        const c = s.message, cmd = ir.aggregates[type ].commands[sc.when.command], error = 'error' in sc.then ? sc.then.error : '';
        const data = { ...wireOf(cmd.params       , sc.when.args, ir.types       )        , ...(c.record && { [c.record]: target }) }, id = `${key}.${sc.when.command}`;
        // в сообщение прогон добавляет незнакомое поле: сервис его не читает
        const value = JSON.stringify(c.envelope ? { id, data: { ...data, zzExtra: true } } : { ...data, zzExtra: true });
        const put = () => env.server .ask({ Message: { Name: c.name, Key: target ?? '', ID: id, Type: c.type ?? 'any', Value: value } }, 60_000);
        const took = await put();
        seen = await watched();
        const at = (x      ) => ({ topic: x.topic, group: x.group, errors: x.errors || undefined });
        pass.push({ expectation: `приём ${c.name}: тема и группа`, source: 'broker', ...(same(at(took), at(c)) ? { status: 'passed' } : { status: 'failed', expected: at(c), actual: at(took) }) });
        pass.push({ expectation: error ? 'then.error' : 'команда выполнена', source: 'broker', ...((took.error || '') === error ? { status: 'passed' } : { status: 'failed', expected: error || 'сообщение принято', actual: took.error || 'сообщение принято' }) });
        got = await env.stand.ask({ Op: 'done', Error: took.error, Created: took.error ? [] : want ? want.created.map((x      ) => ({ Aggregate: x.type, ID: x.state.id })) : named.map(x => ({ Aggregate: x.type, ID: x.id })) });
        // «хотя бы один раз»: то же сообщение приходит снова — журнал узнаёт его по номеру
        if (!took.error && profile.journal) {
          await env.stand.ask({ ...message, Read: true, All: false });
          const again = await put(), next = await env.stand.ask({ Op: 'done', Error: '', Created: [] });
          const moved = [...next.changes.map((x      ) => `${x.type} ${x.id}`), ...next.events, ...(again.error ? [`отказ ${again.error}`] : [])];
          pass.push({ expectation: 'повтор сообщения ничего не меняет', source: 'database', status: moved.length ? 'failed' : 'passed', ...(moved.length && { expected: [], actual: moved }) });
        }
      }
      const { queries, operations } = seen ?? await watched();
      if (observe && operations && want) pass.push(way(want        , operations, !!s.timer, s.file));
      // запись участника добавил прогон: в сценарии и модели её нет
      for (const e of extras) for (const states of [got.states, got.before]) if (states?.[e.Type]) {
        delete states[e.Type][e.ID];
        if (!Object.keys(states[e.Type]).length) delete states[e.Type];
      }
      if (answer.error) {
        const e = answer.error, moved = sc.when && (got.changes.length || got.events.length);
        steps.push({ ...head, status: 'error', requests, observations: [],
          reason: `${e.message}. ${!e.sent ? 'Соединения не было, запрос не выполнен' : !sc.when ? 'Ответ не получен' : `Итог неизвестен, команда не повторялась. В базе ${moved ? 'есть изменения' : 'изменений нет'}`}` });
        continue;
      }
      const refused = !!s.timer && 'error' in sc.then;
      if (screen && !hidden && !pass.some(o => o.status === 'failed')) pass.push(...await screen.see(s));
      const observations = sc.when ? [...pass, ...commandObservations(x, n, sc, got, answer.value, refused ? undefined : want, named).filter(o => !refused && !s.message || !['then.error', 'команда выполнена'].includes(o.expectation))]
        : s.net ? readObservations(sc, got, answer.value ) : [];
      if (sc.when && s.net && answer.value && answer.value.status < 400) {
        // команда сменила значение, по которому участника узнают (телефон): прежний токен уже не его — чтения нет
        const p = cast?.people.get(`${op.actor}|${op.as ?? ''}`), v = login?.schemes.find(y => y.name === p?.scheme)?.view;
        const renamed = !!v && got.changes.some((c      ) => c.type === v.agg && c.id === p .id && c.fields?.includes(v.param));
        observations.push(...await reread(sc, named, requests, who, renamed));
        const holder = s.file && (target ?? named.find(c => c.type === type)?.id ?? answer.value.location?.split('/').at(-1));
        if (holder) observations.push(...await reopen(s, holder, requests, who));
      }
      const reason = refused ? s.gap : s.net || s.timer || s.message ? undefined : `выполнен прямым вызовом — ${s.reason}`;
      // шаг, который стенд выполняет сам (прямой вызов), через тестовый сервер не идёт: его SQL прогон не видит
      const data = sc.when && { changes: (got.changes          ).map(c => ({ aggregate: c.type, kind: c.kind, fields: c.fields ?? c.set ?? [], ...valuesOf(c, got) })), ...(queries && stepSQL(queries)) };
      const step = { ...head, requests, observations, ...(reason && { reason }), ...(data && { data }) };
      const status = stepStatus(step), screenshot = status === 'failed' ? await screen?.shot(n + 1) : undefined;
      steps.push({ ...step, status, ...(screenshot && { screenshot }) });
    }
    } finally { await screen?.close(); }
    if (env.events && steps.every(s => ['passed', 'partial'].includes(s.status))) { const d = await delivery(steps.length + 1); if (d) steps.push(d); }
    return result(expected.note ? { reason: expected.note } : {});
  }
  return { run, access, crashes };
}

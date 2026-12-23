// Исполнение сценария через сеть и сравнение с ожиданиями. Ожидания — из сценария (then), наблюдения — из ответа сервера,
// повторного чтения через API, базы и outbox; сверка с моделью целиком ловит и то, чего в then не написали.
import { parseJsonExact, wireOf } from './bigint.js';
import { countPath, httpRoutes, queryString, routeOf, viewRouteOf,             } from './http.js';
import { createdIdOf, DEFAULT_AT, idKind, ownerOf, stepWorlds, thenIds, viewOwnerOf,                                                                                 } from './lib.js';
import { observeRead, traceCommand, traceFlow } from './check.js';
import { difference } from './parity-cases.js';
import { comparable, unorderedLists,                } from './parity-compare.js';
import { agentParams } from './lib.js';
import { relatedCommands } from './impact.js';
import { buildRel, loadProfile } from './rel.js';
import { countersOf } from './e2e-go.js';
import { EnvironmentError,          } from './e2e-env.js';
import { partial, same, scenarioStatus, stepStatus,                                                                                                                   } from './e2e-plan.js';

export class TransportError extends Error {          sent         ; constructor(message        , sent         ) { super(message); this.sent = sent; } }

                                                                      
                                                  
export async function send(base        , method        , path        , actor       , body          , ms = 15_000)                  {
  const url = base + path;
  let r          ;
  try {
    r = await fetch(url, { method, redirect: 'manual', signal: AbortSignal.timeout(ms),
      headers: { 'X-Actor': actor.role, ...(actor.id ? { 'X-Actor-Id': actor.id } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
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

export function runner(ir    , env     , repeat = (id        ) => `npx specscript e2e --http --scenario ${id}`) {
  const profile = loadProfile(), routes         = httpRoutes(ir), prefix         = profile.api?.basePath ?? '';
  const unordered            = unorderedLists(ir, profile);
  // команды с кодом агента (impl/) модель целиком не предсказывает: проверяются только ожидания сценария
  const hooks = Object.entries(ir.aggregates).flatMap(([t, a]) => Object.entries(a.commands).flatMap(([n, c]) => agentParams(c).length ? [`${t}.${n}`] : []));
  const opaque = new Set(relatedCommands(ir, hooks, new Map()).map(c => c.command));

                                                              
  // ожидаемый итог команд по модели: созданные записи и всё, что изменилось
  function model(x             )        {
    if (x.steps.some(s => s.sc.when && opaque.has(`${ownerOf(ir, s.sc.when.command)}.${s.sc.when.command}`))) return { steps: [], note: 'эффект impl/: модель целиком не сверяется' };
    if (x.flow) return { steps: traceFlow(ir, x.flow, x.point).map(o => o.kind === 'command' ? o.step : undefined) };
    const sc = x.steps[0].sc;
    return { steps: [sc.when ? traceCommand(ir, sc                   , [sc.when.args], x.point).steps[0] : undefined] };
  }

  // последовательности базы — за id исходных записей: дальше база выдаёт те же числа, что и счётчики сценариев
  const tables = env.server ? [] : buildRel(ir, profile).tables.filter(t => t.role === 'root' && idKind(ir, t.aggregate, profile) === 'number');
  const sequences = (x             ) => Object.entries(countersOf(x)).flatMap(([type, last]) => tables.filter(t => t.aggregate === type)
    .map(t => ({ Table: t.name, Name: (t       ).hosted?.seq ?? '', Last: last })));

  // Штатный сервер: часы системные, id — из базы, таймеры идут. Годится сценарий, который от этого не зависит:
  // модель даёт тот же итог сейчас и в момент сценария, не создаёт записей с UUID и не трогает виды с таймерами.
  const timed = new Set(Object.entries(ir.aggregates).filter(([, a]) => Object.values     (a.commands).some(c => c.timer || c.timerRun)).map(([t]) => t));
  function unsuitable(x             )                     {
    if (Object.keys((x.flow ?? x.steps[0].sc       ).rules ?? {}).length) return 'внешние правила заданы в сценарии, штатный сервер спрашивает настоящие';
    if (!x.steps.every(s => s.net)) return 'часть шагов не вызывается по HTTP';
    const t = Object.keys((x.flow ?? x.steps[0].sc).given).find(g => timed.has(g));
    if (t) return `у ${t} есть команды таймера: фоновый проход может изменить запись`;
    const now = new Date().toISOString().slice(0, 19) + 'Z';
    const at = (sc     , moment         ) => { const k = sc.when ? 'when' : sc.query ? 'query' : 'read'; return moment ? { ...sc, [k]: { ...sc[k], at: moment } } : sc; };
    const view = (moment         ) => x.flow
      ? traceFlow(ir, { ...x.flow, steps: x.flow.steps.map(st => at(st, moment)) }, x.point)
      : x.steps[0].sc.when ? traceCommand(ir, at(x.steps[0].sc, moment), [x.steps[0].sc.when.args], x.point).steps : observeRead(ir, at(x.steps[0].sc, moment), x.point);
    let was     , is     ;
    try { was = view(); is = view(now); } catch { return 'модель не даёт итог на текущее время'; }
    if (difference(was, is)) return 'итог зависит от времени, а часы штатного сервера не управляются';
    const made         = x.flow ? was.flatMap((o      ) => o.step?.created ?? []) : x.steps[0].sc.when ? was[0].created : [];
    return made.some(c => idKind(ir, c.type, profile) !== 'number') ? 'создаёт записи с UUID: штатный сервер выдаёт случайные id' : undefined;
  }

  function commandObservations(x             , n        , sc                 , got      , answer                    , want                  , created                                            )                {
    const out                = [];
    const add = (expectation        , source        , expected         , actual         , ok = same(actual, expected)) =>
      out.push({ expectation, source, status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected, actual: actual ?? null }) });
    const then = sc.then, target = ownerOf(ir, sc.when.command) ;
    if ('error' in then) {
      if (answer) {
        add('then.error', 'response', then.error, answer.body?.error);
        add('код ответа', 'response', got.wantStatus, answer.status);
      } else add('then.error', 'database', then.error, got.error);
      const changed = (got.changes          ).map(c => `${c.kind === 'added' ? 'появилась' : c.kind === 'removed' ? 'пропала' : 'изменилась'} запись ${c.type} ${c.id}${c.fields ? `: ${c.fields.join(', ')}` : ''}`);
      add('записи не изменились', 'database', [], changed);
      add('событий нет', 'outbox', [], got.events.map((e      ) => e.name));
      add('уведомления не изменились', 'database', [], [...got.notified.map((v      ) => v.text), ...got.withdrawn]);
    } else {
      if (answer) {
        const route = routeOf(routes, sc.when.command) , made = created.find(c => c.type === route.creates);
        if (answer.status >= 400) { add('команда выполнена', 'response', 'успех', `${answer.status} ${answer.body?.error ?? ''}`.trim()); }
        else {
          add('код ответа', 'response', made ? 201 : route.creates ? 'успех' : 200, answer.status, made ? answer.status === 201 : answer.status === 200 || (!!route.creates && answer.status === 201));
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
          if (answer && answer.status < 400 && type === target && !routeOf(routes, sc.when.command) .creates && same(answer.body?.id, ids[i]))
            for (const [k, v] of Object.entries(data)) add(`then.${name}.${k}`, 'response', v, answer.body?.[k]);
        });
      }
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
      else { const rows = then.items ?? then.rows; add(then.items ? 'then.items' : 'then.rows', rows, body?.items, partial(body?.items, rows)); }
      if (then.more !== undefined) add('then.more', then.more, !!body?.cursor);
    }
    add('чтение ничего не меняет', [], [...got.changed, ...got.events], undefined, 'database');
    return out;
  }

  // Одно действие по сети. Команду с неизвестным итогом не повторяем: итог показывает база.
  async function act(s         , cursor                    , target                    , requests           )                  {
    const sc      = s.sc, op = sc.when ?? sc.query ?? sc.read, actor = { role: op.actor, id: op.as };
    let method = 'GET', path        , shown        , body         ;
    if (sc.when) {
      const route = routeOf(routes, sc.when.command) , cmd = ir.aggregates[route.agg].commands[sc.when.command];
      method = 'POST'; shown = route.path; path = route.path.replace('{id}', encodeURIComponent(target ?? ''));
      body = wireOf(cmd.params       , sc.when.args, ir.types       );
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
    const a = await send(env.base, method, prefix + path, actor, body);
    r.status = a.status;
    return a;
  }

  // то же состояние — отдельным чтением через API от того же участника; ему может быть не разрешено — это не расхождение
  async function reread(sc                 , created                                            , requests           )                         {
    if ('error' in sc.then) return [];
    const list = [...Object.entries(sc.then.states).flatMap(([type, l]) => { const ids = thenIds(ir, sc.given, type, l); return l.map((data, i) => ({ type, id: String(ids[i]), data })); }), ...created];
    const out                = [];
    for (const { type, id, data } of list) {
      if ((ir.aggregates[type]       ).read?.none || !Object.keys(data).length) continue;
      const r          = { method: 'GET', path: `${prefix}${routes.bases[type]}/{id}` };
      requests.push(r);
      const a = await send(env.base, 'GET', `${prefix}${routes.bases[type]}/${encodeURIComponent(id)}`, { role: sc.when.actor, id: sc.when.as });
      r.status = a.status;
      if (a.status === 403 || a.status === 404) continue;
      for (const [k, v] of Object.entries(data)) { const ok = a.status === 200 && same(a.body?.[k], v);
        out.push({ expectation: `then.${type}.${k}`, source: 'api', status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected: v, actual: a.status === 200 ? a.body?.[k] ?? null : a.status }) }); }
    }
    return out;
  }

  return async function run(x             , index        )                          {
    const began = performance.now(), steps               = [];
    const result = (extra                          = {})                 => ({ id: x.id, title: x.title, source: { file: x.file, ...(x.point && { line: x.point.line }) },
      status: scenarioStatus(steps), required: x.applicable && x.steps.every(s => s.net), repeat: repeat(x.id), durationMs: Math.round(performance.now() - began), steps, ...extra });
    if (!x.applicable) return result({ status: 'not_applicable', reason: x.reason, repeat: '' });
    let expected       ;
    try { expected = model(x); } catch (e) { return result({ status: 'error', reason: `модель: ${(e         ).message}` }); }
    if (!env.server) { const why = unsuitable(x); if (why) return result({ status: 'skipped', reason: why, required: false }); }
    await env.stand.ask({ Op: 'given', Index: index, Sequences: sequences(x) });
    if (!env.server) await env.restart();   // после исходных данных: фоновые проходы штатного сервера стартуют вместе с ним
    await env.server?.ask({ Start: true, Last: countersOf(x), Rules: (x.flow ?? x.steps[0].sc       ).rules ?? {} });
    const worlds = x.flow ? stepWorlds(ir, x.flow) : undefined;
    for (const [n, s] of x.steps.entries()) {
      const head = { step: n + 1, operation: s.operation, ...(s.title && { title: s.title }), transport: s.net ? 'network'          : 'direct'          };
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
      await env.server?.ask({ At: op.at ?? DEFAULT_AT });
      // курсор «после записи» знает только сервис: стенд отдаёт его до начала шага
      const cursor                     = s.net && sc.query?.after !== undefined && !sc.query.count ? (await env.stand.ask({ Op: 'cursor', Step: key })).cursor : undefined;
      const answer                                             = {};
      const message = { Op: 'step', Step: key, Read: !sc.when, Direct: !s.net, All: n === 0, Error: 'error' in sc.then ? sc.then.error : '',
        Withdraw: want?.withdrawn ?? (sc.when && !('error' in sc.then) ? sc.then.withdrawn ?? [] : []) };
      let got = await env.stand.ask(message);
      if (s.net) {
        try { answer.value = await act(s, cursor, target, requests); }
        catch (e) { if (!(e instanceof TransportError)) throw e; answer.error = e; }
        const ok = answer.value && answer.value.status < 400;
        got = await env.stand.ask({ Op: 'done', Error: ok ? '' : answer.value?.body?.error ?? (answer.value ? `HTTP ${answer.value.status}` : 'нет ответа'),
          Created: ok && sc.when ? (want ? want.created.map((c      ) => ({ Aggregate: c.type, ID: c.state.id })) : named.map(c => ({ Aggregate: c.type, ID: c.id }))) : [] });
      }
      if (answer.error) {
        const e = answer.error, moved = sc.when && (got.changes.length || got.events.length);
        steps.push({ ...head, status: 'error', requests, observations: [],
          reason: `${e.message}. ${!e.sent ? 'Соединения не было, запрос не выполнен' : !sc.when ? 'Ответ не получен' : `Итог неизвестен, команда не повторялась. В базе ${moved ? 'есть изменения' : 'изменений нет'}`}` });
        continue;
      }
      const observations = sc.when ? commandObservations(x, n, sc, got, answer.value, want, named)
        : s.net ? readObservations(sc, got, answer.value ) : [];
      if (sc.when && s.net && answer.value .status < 400) observations.push(...await reread(sc, named, requests));
      const reason = s.net ? undefined : `выполнен прямым вызовом — ${s.reason}`;
      const step = { ...head, requests, observations, ...(reason && { reason }) };
      steps.push({ ...step, status: stepStatus(step) });
    }
    return result(expected.note ? { reason: expected.note } : {});
  };
}
export { EnvironmentError };

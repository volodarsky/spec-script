// HTTP-маршруты выводятся из модели — одно правило для генератора API и тестов.
//   GET  /<агрегаты>/{id}                 — чтение (поля + вычисляемые)
//   POST /<агрегаты>/{id}/<команда>       — команда; имя без суффикса-агрегата: IssueInvoice -> issue
//   POST /<агрегаты>                      — фабрика (@factory): 201 + Location; несколько фабрик — POST /<агрегаты>/<имя>
//   GET  /<агрегаты>/views/<представление>?<параметры> — представление: { items: [...] }
// Наружу — команды, которые может вызвать не только System, и не внутренние (internal) и не таймеры.
// Команда, создающая агрегат, отвечает 201 + Location созданного (если в этот раз он создан).

import { plural, snake,              } from './rel.js';
import { branchesOf, eachesOf, createsOf, sharedRefusals, transitionSources } from './lib.js';
import { ruleCall } from './cel-go.js';
import { dependencies } from './dependencies.js';

export const SYSTEM = 'System';

// Обязательность на входе HTTP (R56) — одна таблица для генератора (emit-http.ts) и check. Прямой вызов сервиса
// отсутствие параметра не отличает от нулевого значения Go (так и считает сценарий), HTTP — отличает:
//   тело POST команды — обязателен параметр без ?, кроме boolean (нет поля — false) и Record<unknown> (нет — {});
//     явный null — как отсутствие;
//   строка запроса GET представления — обязателен параметр без ?, кроме boolean (нет — false) и списка (нет — пустой).
export const bodyRequired = (f                                      ) => !f.optional && f.type !== 'boolean' && f.type !== 'json';
export const queryRequired = (f                                      ) => !f.optional && f.type !== 'boolean' && f.type !== 'list';
const kebab = (s        ) => snake(s).replace(/_/g, '-');

                                                                                                                                          // impl — @httpImpl: маршрут делает impl/; file — @file: с файлом (multipart)   // path с {id} (у фабрики — без); creates — тип создаваемого агрегата
                                                                    
// commands — сгенерированные маршруты; impl — команды с @httpImpl (путь тот же, обработчик — в impl/)
                                                                                                                                      

export const httpEnabled = (p         ) => p.api?.kind === 'http';

// как клиент передаёт участника (api.actor): headers — X-Actor / X-Actor-Id; session — cookie и, если задан, заголовок роли
                                                                                                       
export function actorAuth(p         )            {
  const a = p.api ?? {};
  const kind = a.actor ?? 'headers';
  if (kind === 'headers') {
    if (a.session) throw new Error('profile.yaml: api.session задаётся только при api.actor: session');
    return { kind };
  }
  if (kind !== 'session') throw new Error(`profile.yaml: api.actor — headers или session, а не ${kind}`);
  const s = a.session;
  if (!s?.cookie || typeof s.cookie !== 'string') throw new Error('profile.yaml: при api.actor: session нужен api.session.cookie — имя cookie сессии');
  const extra = Object.keys(s).filter(k => k !== 'cookie' && k !== 'roleHeader');
  if (extra.length) throw new Error(`profile.yaml: неизвестные ключи api.session: ${extra.join(', ')}`);
  if (s.roleHeader !== undefined && (typeof s.roleHeader !== 'string' || !/^[A-Za-z0-9-]+$/.test(s.roleHeader)))
    throw new Error('profile.yaml: api.session.roleHeader — имя заголовка (латиница, цифры, -)');
  return { kind, cookie: s.cookie, ...(s.roleHeader ? { roleHeader: s.roleHeader } : {}) };
}

// ---------- схемы входа (api.auth): кто выполняет запрос ----------
// Значение настройки — строка или env:ИМЯ (переменная окружения сервиса: адреса и секреты на каждом стенде свои).
                                                          
                          
               
                                      
                                                                                 
                                                                                  
                                                                                                                                  
                                                                                                                     
                                                                                                           
                                                                                                                     
                                                                                                                                
                                                                                                                                                            
                       
                                                                                                                
                                                      
                                                                                                               
  

const KINDS = ['oidc', 'oauth2', 'headers']         ;
const KEYS                           = {
  oidc: ['kind', 'issuer', 'audience', 'login', 'role', 'roles', 'id', 'active'],
  oauth2: ['kind', 'introspect', 'clientId', 'clientSecret', 'role', 'roles', 'id', 'active'],
  headers: ['kind', 'enabled', 'roles'],
};

const setting = (where        , v         , required = true)                      => {
  if (v === undefined || v === null || v === '') { if (required) throw new Error(`profile.yaml: ${where} — обязательная настройка (строка или env:ИМЯ)`); return undefined; }
  if (typeof v !== 'string') throw new Error(`profile.yaml: ${where} — строка или env:ИМЯ`);
  if (v.startsWith('env:')) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(v.slice(4))) throw new Error(`profile.yaml: ${where} — env:ИМЯ (латиница в верхнем регистре, цифры, _)`);
    return { env: v.slice(4) };
  }
  return { value: v };
};
const secret = (where        , v         ) => {
  const s = setting(where, v, false);
  if (s && 'value' in s) throw new Error(`profile.yaml: ${where} — секрет не пишется в профиль: env:ИМЯ`);
  return s;
};

// api.auth: схемы входа, проверенные по модели (роли — из Actor, поле — у участника, представление — по одному параметру, для System)
export function authSchemes(p         , ir     )                           {
  const raw = (p.api       )?.auth;
  if (raw === undefined) return undefined;
  if ((p.api       )?.actor !== undefined) throw new Error('profile.yaml: api.auth вместо api.actor — задайте что-то одно');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.keys(raw).length) throw new Error('profile.yaml: api.auth — схемы входа: { <имя>: { kind: oidc | oauth2 | headers, … } }');
  const roles           = ir.roles ?? [];
  const external = roles.filter(r => r !== SYSTEM);
  const role = (where        , r         ) => {
    if (typeof r !== 'string' || !roles.includes(r)) throw new Error(`profile.yaml: ${where} — роль модели (${roles.join(', ')}), а не ${r}`);
    return r;
  };
  const out               = [];
  for (const [name, x] of Object.entries     (raw)) {
    const at = `api.auth.${name}`;
    if (!/^[a-z][a-z0-9]*$/.test(name)) throw new Error(`profile.yaml: ${at} — имя схемы: латиница в нижнем регистре и цифры (оно в пути /auth/${name}/login)`);
    if (!x || !KINDS.includes(x.kind)) throw new Error(`profile.yaml: ${at}.kind — ${KINDS.join(', ')}`);
    const extra = Object.keys(x).filter(k => !KEYS[x.kind].includes(k));
    if (extra.length) throw new Error(`profile.yaml: ${at} (${x.kind}) — неизвестные ключи: ${extra.join(', ')} (есть ${KEYS[x.kind].join(', ')})`);
    const s             = { name, kind: x.kind, possible: [] };
    if (x.kind === 'headers') {
      s.enabled = setting(`${at}.enabled`, x.enabled);
      const rs = x.roles ?? external;
      if (!Array.isArray(rs)) throw new Error(`profile.yaml: ${at}.roles — список ролей`);
      s.possible = rs.map((r         ) => role(`${at}.roles`, r));
      out.push(s);
      continue;
    }
    if (x.kind === 'oidc') {
      s.issuer = setting(`${at}.issuer`, x.issuer);
      s.audience = setting(`${at}.audience`, x.audience, false);
      if (x.login !== undefined) {
        const l = x.login, lk = Object.keys(l ?? {}).filter(k => !['clientId', 'clientSecret', 'redirect', 'scopes', 'cookie', 'ttlHours'].includes(k));
        if (!l || typeof l !== 'object' || lk.length) throw new Error(`profile.yaml: ${at}.login — { clientId, clientSecret?, redirect, scopes?, cookie?, ttlHours? }${lk.length ? `: лишние ${lk.join(', ')}` : ''}`);
        if (l.scopes !== undefined && (!Array.isArray(l.scopes) || l.scopes.some((v         ) => typeof v !== 'string'))) throw new Error(`profile.yaml: ${at}.login.scopes — список строк`);
        if (l.cookie !== undefined && !/^[A-Za-z0-9_-]+$/.test(String(l.cookie))) throw new Error(`profile.yaml: ${at}.login.cookie — имя cookie`);
        if (l.ttlHours !== undefined && !(Number.isInteger(l.ttlHours) && l.ttlHours > 0)) throw new Error(`profile.yaml: ${at}.login.ttlHours — целое число часов`);
        s.login = { clientId: setting(`${at}.login.clientId`, l.clientId) , clientSecret: secret(`${at}.login.clientSecret`, l.clientSecret),
          redirect: setting(`${at}.login.redirect`, l.redirect) , ...(l.scopes ? { scopes: l.scopes } : {}), ...(l.cookie ? { cookie: l.cookie } : {}), ...(l.ttlHours ? { ttlHours: l.ttlHours } : {}) };
      }
    } else {
      s.introspect = setting(`${at}.introspect`, x.introspect);
      s.clientId = setting(`${at}.clientId`, x.clientId, false);
      s.clientSecret = secret(`${at}.clientSecret`, x.clientSecret);
    }
    // id участника
    const id = x.id ?? { claim: 'sub' };
    if (!id || typeof id.claim !== 'string' || !id.claim) throw new Error(`profile.yaml: ${at}.id — { claim: <путь в токене>, view?: <Агрегат>.<Представление> }`);
    s.id = { claim: id.claim, ...(id.view ? { view: id.view } : {}) };
    if (id.view) {
      const [va, vn] = String(id.view).split('.'), v = ir.aggregates[va]?.views?.[vn];
      if (!v) throw new Error(`profile.yaml: ${at}.id.view — представление <Агрегат>.<Имя>; ${id.view} нет в модели`);
      const ps = Object.entries     (v.params ?? {});
      if (ps.length !== 1 || ps[0][1].type !== 'string' || ps[0][1].optional) throw new Error(`profile.yaml: ${at}.id.view — у ${id.view} должен быть один обязательный строковый параметр (значение claim ${id.claim})`);
      if (v.projection || v.summary) throw new Error(`profile.yaml: ${at}.id.view — ${id.view}: нужны агрегаты целиком (без @project и сводки)`);
      if (!v.actors.includes(SYSTEM)) throw new Error(`profile.yaml: ${at}.id.view — участника по токену ищет система: добавьте System в @by представления ${id.view}`);
      s.view = { agg: va, name: vn, param: ps[0][0] };
    }
    // роли
    if (x.role !== undefined) { s.role = role(`${at}.role`, x.role); s.possible.push(s.role); }
    if (x.roles !== undefined) {
      const r = x.roles, rk = Object.keys(r ?? {}).filter(k => !['claim', 'field', 'map'].includes(k));
      if (!r || typeof r !== 'object' || rk.length || (!r.claim && !r.field)) throw new Error(`profile.yaml: ${at}.roles — { claim?, field?, map? }: роли из токена (claim) и (или) из поля участника (field)`);
      if (r.map !== undefined && (typeof r.map !== 'object' || Array.isArray(r.map))) throw new Error(`profile.yaml: ${at}.roles.map — { <значение>: <роль модели> }`);
      const map                         = Object.fromEntries(Object.entries(r.map ?? {}).map(([k, v]) => [k, role(`${at}.roles.map.${k}`, v)]));
      if (r.claim && !Object.keys(map).length) throw new Error(`profile.yaml: ${at}.roles.claim — нужен roles.map: какие значения из токена — какие роли модели`);
      s.roles = { ...(r.claim ? { claim: r.claim } : {}), ...(r.field ? { field: r.field } : {}), ...(Object.keys(map).length ? { map } : {}) };
      if (r.claim) s.possible.push(...Object.values(map));
      if (r.field) {
        const pa = s.view?.agg ?? ir.participant;
        if (!pa) throw new Error(`profile.yaml: ${at}.roles.field — поле участника: нужен @participant в модели или id.view`);
        const f = ir.aggregates[pa].fields[r.field], ef = f?.type === 'list' ? f.of : f;
        if (!ef || ef.type !== 'enum') throw new Error(`profile.yaml: ${at}.roles.field — поле-перечисление (или их список) у ${pa}; ${r.field} не такое`);
        const vals           = ef.values ?? [];
        const missing = vals.filter(v => !(map[v] ?? (roles.includes(v) ? v : undefined)));
        if (missing.length && !Object.keys(map).length) throw new Error(`profile.yaml: ${at}.roles.field — значения ${pa}.${r.field} (${missing.join(', ')}) не роли модели: задайте roles.map`);
        s.participant = pa;
        s.possible.push(...vals.map(v => map[v] ?? v).filter(v => roles.includes(v)));
      }
    }
    // вход только у действующего участника: запись есть — её статус из списка (уволенный с живой учётной записью — 403);
    // записи нет (администратор, который не сотрудник) — роли только из токена
    if (x.active !== undefined) {
      const pa = s.view?.agg ?? ir.participant, A = pa ? ir.aggregates[pa] : undefined;
      if (!A) throw new Error(`profile.yaml: ${at}.active — статусы записи участника: нужен @participant в модели или id.view`);
      const vals           = A.fields[A.stateField]?.values ?? [];
      if (!Array.isArray(x.active) || !x.active.length || x.active.some((v         ) => !vals.includes(v          )))
        throw new Error(`profile.yaml: ${at}.active — список статусов ${pa} (${vals.join(', ')})`);
      s.active = x.active; s.participant = pa;
    }
    if (!s.possible.length) throw new Error(`profile.yaml: ${at} — откуда роль: role, roles.claim или roles.field`);
    s.possible = roles.filter(r => s.possible.includes(r));
    out.push(s);
  }
  if (out.filter(s => s.login).some((s, i, xs) => xs.findIndex(y => (y.login .cookie ?? y.name + '_session') === (s.login .cookie ?? s.name + '_session')) !== i))
    throw new Error('profile.yaml: api.auth — у схем с login одинаковое имя cookie');
  return out;
}

// Строка запроса представления: параметры — в порядке объявления, страница — limit и sort (after — курсор, его знает только сервис).
// Так же зовут API тесты из сценариев и e2e.
export function queryString(view     , qv                                                              )         {
  const pair = (key        , value         ) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`;
  return [...Object.keys(view.params).flatMap(k => {
    const v = qv.args[k];
    if (v == null) return [];
    if (Array.isArray(v) && v.some(s => s === '' || /,|^\p{White_Space}|\p{White_Space}$/u.test(s))) return v.map(item => pair(k + '[]', item));
    return [pair(k, v)];
  }), ...(view.page && qv.limit !== undefined ? [`limit=${qv.limit}`] : []),
    ...(view.page && qv.sort !== undefined ? [`sort=${encodeURIComponent(qv.sort)}`] : [])].join('&');
}
export const countPath = (path        , qs        , page         ) => {
  const rest = page ? qs.replace(/&?limit=\d+/, '') : qs;
  return path + '/count' + (rest || (page && qs) ? '?' + rest : '');
};

// типы агрегатов, которые создают команды, вызванные этой (транзитивно)
function invokedCreates(ir     , agg        , cmd        , seen = new Set        ())           {
  const out = new Set        ();
  const a = ir.aggregates[agg], c = a.commands[cmd];
  for (const b of branchesOf(c)) for (const inv of [...(b.invokes ?? []), ...eachesOf(b)]) {
    const t = ({ ...(a.relations ?? {}), ...(c.relations ?? {}) }[inv.relation] ?? a.hasMany?.[inv.relation])?.aggregate, key = `${t}.${inv.command}`;
    if (!t || seen.has(key)) continue;
    seen.add(key);
    for (const sb of branchesOf(ir.aggregates[t].commands[inv.command])) for (const cr of createsOf(sb)) out.add(cr.aggregate);
    for (const x of invokedCreates(ir, t, inv.command, seen)) out.add(x);
  }
  return [...out].sort();
}

/** Чем параметр не подходит для запроса; пусто — подходит. Одно правило для check и генератора. */
export function requestProblem(f     , types                                      = {})                     {
  const plain = (x     ) => ['string', 'int', 'enum', 'plainDate', 'utcDateTime'].includes(x.type) || String(x.type).startsWith('ref:');
  if (f.type === 'list' && f.of.type === 'model' && !f.optional) {   // список структур (#36): в элементе — простые значения
    const bad = Object.entries     (types[f.of.model] ?? {}).find(([, x]) => !(plain(x) || x.type === 'boolean') || x.big);
    return bad ? `список структур ${f.of.model}: поле «${bad[0]}» — в запросе у элемента только простые значения (без списков, вложенных структур, Record<unknown> и @bigint)` : undefined;
  }
  if (f.type === 'list') return !plain(f.of) && f.of.type !== 'model' ? 'список таких значений параметром в запросе не поддержан — передайте простые списки или отдельные команды'
    : f.optional ? 'необязательный список параметром в запросе не поддержан — сделайте список обязательным: «нет» — пустой' : undefined;
  if (f.type === 'model') return `структура ${f.model} параметром в запросе не поддержана — передайте её поля отдельными параметрами`;
  return plain(f) || f.type === 'boolean' || f.type === 'json' ? undefined : `параметр типа ${f.type} в запросе не поддержан`;
}

/** То же для параметра представления: он приходит в строке запроса. */
export function queryProblem(f     )                     {
  const text = (x     ) => ['string', 'enum'].includes(x?.type) || String(x?.type).startsWith('ref:');
  if (f.type === 'boolean' || f.type === 'list' && text(f.of) || text(f) || ['int', 'plainDate', 'utcDateTime'].includes(f.type)) return undefined;
  return f.type === 'list' ? 'в строке запроса — только список строк, значений enum или ссылок' : `${f.type === 'model' ? `структура ${f.model}` : `параметр типа ${f.type}`} в строке запроса не поддерживается — передайте простые значения отдельными параметрами`;
}

export function httpRoutes(ir     )         {
  const bases                         = {};
  const commands             = [];
  const views              = [];
  for (const [agg, a] of Object.entries     (ir.aggregates)) {
    const base = '/' + kebab(plural(agg));
    bases[agg] = base;
    const seen = new Set        ();
    for (const [cmd, c] of Object.entries     (a.commands)) {
      if (c.internal || c.timer || !c.actors.some((x        ) => x !== SYSTEM)) continue;
      if (c.factory) {
        // фабрика: POST /<агрегаты> -> 201 + Location созданного; несколько фабрик — POST /<агрегаты>/<имя>
        const routed = Object.values     (a.commands).filter(x => x.factory && !x.internal && !x.timer && x.actors.some((y        ) => y !== SYSTEM));
        const seg = kebab(cmd.endsWith(agg) && cmd !== agg ? cmd.slice(0, -agg.length) : cmd);
        if (routed.length > 1 && seen.has(seg)) throw new Error(`HTTP: у ${agg} две команды с маршрутом ${seg}`);
        seen.add(seg);
        commands.push({ agg, cmd, path: routed.length > 1 ? `${base}/${seg}` : base, creates: agg, factory: true, ...(c.httpImpl ? { impl: true } : {}), ...(c.file ? { file: true } : {}) });
        continue;
      }
      const short = cmd.endsWith(agg) && cmd !== agg ? cmd.slice(0, -agg.length) : cmd;
      const seg = kebab(short);
      if (seen.has(seg)) throw new Error(`HTTP: у ${agg} две команды с маршрутом ${seg}`);
      seen.add(seg);
      const made = [...new Set(branchesOf(c).flatMap(createsOf).map(cr => cr.aggregate))];
      // создаёт несколько видов — ответ как у обычной команды (200, сам агрегат); 201 и Location — когда созданный один
      // своего creates нет — созданный вызванной командой (invokes, invokesEach), если тип один
      const viaInvoked = made.length ? [] : invokedCreates(ir, agg, cmd);
      commands.push({ agg, cmd, path: `${base}/{id}/${seg}`, creates: made.length === 1 && branchesOf(c).every(b => createsOf(b).length <= 1 && createsOf(b).every(cr => cr.items === undefined)) ? made[0] : !made.length && viaInvoked.length === 1 ? viaInvoked[0] : undefined, ...(c.httpImpl ? { impl: true } : {}), ...(c.file ? { file: true } : {}) });
    }
    for (const [view, v] of Object.entries     (a.views ?? {}))
      if (v.actors.some((x        ) => x !== SYSTEM)) views.push({ agg, view, path: `${base}/views/${kebab(view)}` });
  }
  return { bases, commands: commands.filter(r => !r.impl && !r.file), impl: commands.filter(r => r.impl), files: commands.filter(r => r.file), views };
}

export const routeOf = (r        , cmd        ) => r.commands.find(x => x.cmd === cmd);
export const viewRouteOf = (r        , view        ) => r.views.find(x => x.view === view);

// Ошибки модели, которыми может закончиться команда (вместе с вызванными ею командами) — для документации API.
export function commandErrors(ir     , agg        , cmd        , seen = new Set        ())           {
  if (seen.has(cmd)) return [];
  seen.add(cmd);
  const a = ir.aggregates[agg], c = a.commands[cmd];
  const out = new Set        ([...Object.values        (c.forbidden ?? {}), ...(c.guards ?? []).map((g     ) => g.error)]);
  // @unique: запись агрегата (и созданного) может нарушить уникальность
  const touched = new Set        ([agg, ...branchesOf(c).flatMap(createsOf).map(cr => cr.aggregate)]);
  for (const t of touched) for (const u of [...(ir.aggregates[t].unique ?? []), ...(ir.aggregates[t].uniqueBy ?? [])]) out.add(u.error);
  for (const r of sharedRefusals(a, cmd)) out.add(r.error);
  if (c.delete?.inUse) out.add(c.delete.inUse);
  // создание этой ошибкой закончиться не может (записи ещё нет), но в API она названа с 1.0: убрать — сменить контракт проектов
  if (c.factory && a.terminalError && a.terminal.length) out.add(a.terminalError);
  for (const b of branchesOf(c)) for (const inv of [...(b.invokes ?? []), ...eachesOf(b)]) {
    const target = ({ ...(a.relations ?? {}), ...(c.relations ?? {}) }[inv.relation] ?? a.hasMany?.[inv.relation]).aggregate;
    for (const e of commandErrors(ir, target, inv.command, seen)) out.add(e);
  }
  return [...out].sort();
}

// ---------- allowed: команды, которые участник может вызвать сейчас (api.allowed) ----------
// Те же проверки, что у команды: роль (@by), статус (from; запрещённые @forbidden и конечные — нет),
// @guard без параметров команды. Проверки с input.* или со связью по параметру — только при вызове:
// кнопка может показаться, а команда — отказать.
// skipped.state — проверка смотрит и на состояние (self, actor, связи), а не только на ввод: такую стоит отметить
                                                                                                                                                                                  

// Одной проверки роли и статуса достаточно для соседних команд без дополнительных
// условий. Не переставляем кнопки и не переносим проверки через чтение связей.
export function allowedGroups(plan              )                 {
  const groups                 = [];
  const same = (a          , b          ) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (const p of plan) {
    const group = groups.at(-1), first = group?.[0];
    if (group && first && !first.guards.length && !p.guards.length &&
        same(first.actors, p.actors) && same(first.from, p.from)) group.push(p);
    else groups.push([p]);
  }
  return groups;
}

export function allowedEnabled(p         )          {
  const v = p.api?.allowed;
  if (v !== undefined && typeof v !== 'boolean') throw new Error('profile.yaml: api.allowed — true или false');
  return httpEnabled(p) && v === true;
}

export function allowedPlan(ir     , routes        , agg        )               {
  const a = ir.aggregates[agg];
  const out               = [];
  for (const r of [...routes.commands, ...routes.impl, ...routes.files]) {
    if (r.agg !== agg || r.factory) continue;
    const c = a.commands[r.cmd];
    // запрет сильнее @from (как decide): без разрешённых статусов команда недоступна никогда
    const from = transitionSources(c);
    if (!from.length) continue;
    const paramRels = Object.keys(c.relations ?? {});
    const rels = Object.keys({ ...a.relations, ...a.hasMany, ...c.relations });
    const plan             = { cmd: r.cmd, actors: c.actors, from, guards: [], skipped: [] };
    // внешнее правило (impl/) доступность не считает: отказ — при выполнении команды
    for (const g of c.guards ?? []) {
      const { roots } = dependencies(g.expr);
      if (roots.has('input') || paramRels.some(rn => roots.has(rn)) || ruleCall(ir, g.expr)) {
        const state = roots.has('self') || roots.has('actor') || rels.some(rn => roots.has(rn));
        plan.skipped.push({ expr: g.expr, error: g.error, state });
      } else plan.guards.push(g);
    }
    out.push(plan);
  }
  // порядок — как в модели
  const order = Object.keys(a.commands);
  return out.sort((x, y) => order.indexOf(x.cmd) - order.indexOf(y.cmd));
}

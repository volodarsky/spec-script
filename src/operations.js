// Каталог операций: команда → все её входы (HTTP, форма с файлом, обработчик проекта, событие, таймер, вызов другой командой).
// Собран из тех же данных, что маршруты и OpenAPI (http.ts), поэтому разойтись с ними не может.
// Берут: emit-http.ts (go/api/zz_operations.json, api.Operation, api.CheckRoutes), emit-ts.ts, compile-model.ts, diff-structure.ts.
import { FILE_PARAMS } from './files.js';
import { consumers } from './events-contract.js';
import { goRoutes } from './go-routes.js';
import { httpRoutes, SYSTEM } from './http.js';
import { branchesOf, eachesOf,         } from './lib.js';
import { relOrMany } from './cel-go.js';
import { modelAnchor } from './reading/refs.js';

export const CATALOG_VERSION = 1;
/** generated — делает API; impl — @httpImpl; manual — маршрут проекта из api.routes. */
                                                                                                                                                          
                                                                                                                                    
/** Откуда значение: client — из запроса; file — из принятого файла; message — из сообщения (events.consume); server — его ставит код сервиса; project — решает обработчик проекта; none — публичного входа нет. */
                                                                                   
                                                                                                                                                                                                           
                                                                                                                                                                                               

                                                                                                               
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
export const shape = (path        ) => path.replace(/\{[^}]*\}/g, '{}');
const same = (a                                  , b                                  ) => a.method === b.method && shape(a.path) === shape(b.path);
const lower = (s        ) => s[0].toLowerCase() + s.slice(1);

/** Раздел профиля api.routes: «PUT /cases/{id}/plan»: Case.Plan, список команд или { note } — маршрут не про команду;
 * с optional: true он есть не в каждой сборке, и сервис стартует без него. Путь — полный, как у клиента. */
export function manualRoutes(ir    , profile     )                {
  const list = profile.api?.routes;
  if (list === undefined) return [];
  if (!list || typeof list !== 'object' || Array.isArray(list)) throw new Error('профиль: api.routes — записи «"PUT /путь": Агрегат.Команда»');
  if (profile.api?.kind !== 'http') throw new Error('профиль: api.routes — нужен api.kind: http');
  const out                = [], problems           = [], taken = generated(ir, profile);
  for (const [key, v] of Object.entries     (list)) {
    const bad = (text        ) => { problems.push(`профиль: api.routes «${key}» — ${text}`); };
    const m = /^([A-Z]+) (\/\S*)$/.exec(key);
    if (!m || !METHODS.includes(m[1]) || /\{(?!\w+(\.\.\.)?\}|\$\})/.test(m[2])) { bad(`нужны метод и путь: «PUT /cases/{id}/plan» (методы: ${METHODS.join(', ')})`); continue; }
    const route              = { method: m[1], path: m[2], commands: [] };
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (Object.keys(v).some(k => k !== 'note' && k !== 'optional') || typeof v.note !== 'string' || !v.note.trim()) { bad('маршрут не про команду описывают словами: { note: "проверка готовности" }'); continue; }
      if (v.optional !== undefined && typeof v.optional !== 'boolean') { bad('optional — true или false'); continue; }
      route.note = v.note;
      if (v.optional) route.optional = true;
    } else {
      const names = [v].flat();
      if (!names.length || names.some(n => typeof n !== 'string')) { bad('нужна команда «Агрегат.Команда», список команд или { note }'); continue; }
      const unknown = names.filter(n => { const [a, c, more] = n.split('.'); return more !== undefined || !Object.hasOwn(ir.aggregates, a) || !Object.hasOwn(ir.aggregates[a].commands, c ?? ''); });
      if (unknown.length) { bad(`нет команды ${unknown.join(', ')}`); continue; }
      if (new Set(names).size !== names.length) { bad('команда названа дважды'); continue; }
      route.commands = names;
    }
    const twin = taken.find(t => same(t, route)), own = out.find(t => same(t, route));
    if (twin) bad(`этот маршрут уже ${twin.by === 'impl' ? `объявлен моделью: @httpImpl у ${twin.command}` : `делает API: ${twin.command}`}`);
    else if (own) bad(`тот же маршрут записан дважды: ${own.method} ${own.path}`);
    else out.push(route);
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return out;
}

                                                                                         
function generated(ir    , profile     )          {
  const r = httpRoutes(ir), base         = profile.api?.basePath ?? '';
  const list          = [
    ...[...r.commands, ...r.files].map(x => ({ command: `${x.agg}.${x.cmd}`, method: 'POST', path: x.path, by: 'generated'          })),
    ...r.impl.map(x => ({ command: `${x.agg}.${x.cmd}`, method: 'POST', path: x.path, by: 'impl'          })),
    ...Object.entries(r.bases).map(([agg, b]) => ({ command: `чтение ${agg}`, method: 'GET', path: `${b}/{id}`, by: 'generated'          })),
    ...r.views.flatMap(v => [v.path, ...(ir.aggregates[v.agg].views [v.view].count ? [`${v.path}/count`] : [])].map(path => ({ command: `представление ${v.agg}.${v.view}`, method: 'GET', path, by: 'generated'          }))),
  ];
  return list.map(x => ({ ...x, path: base + x.path }));
}

/** Маршруты, которые регистрирует проект: @httpImpl и api.routes (declared). */
export const projectRoutes = (ir    , profile     )                                          => [
  ...generated(ir, profile).filter(r => r.by === 'impl').map(r => ({ method: r.method, path: r.path, commands: [r.command], declared: false })),
  ...manualRoutes(ir, profile).map(r => ({ ...r, declared: true })),
];

const typeName = (f     )         => (f.type === 'list' ? `${typeName(f.of)}[]` : f.type === 'model' ? f.model : f.type === 'enum' ? f.enum ?? 'enum' : String(f.type));

export function catalogOf(ir    , profile     )          {
  const http = profile.api?.kind === 'http', base         = profile.api?.basePath ?? '', routes = httpRoutes(ir), manual = manualRoutes(ir, profile), consumed = consumers(ir, profile);
  const operations                            = {}, calls = new Map                     ();
  for (const [type, a] of Object.entries     (ir.aggregates)) for (const [name, c] of Object.entries     (a.commands))
    for (const b of branchesOf(c)) for (const x of [...b.invokes, ...eachesOf(b)]) {
      const to = relOrMany(a, c, x.relation);
      if (to) { const key = `${to.aggregate}.${x.command}`; calls.set(key, (calls.get(key) ?? new Set()).add(`${type}.${name}`)); }
    }
  for (const [type, a] of Object.entries     (ir.aggregates)) for (const [name, c] of Object.entries     (a.commands)) {
    const key = `${type}.${name}`, mine = (x                              ) => x.agg === type && x.cmd === name, inputs          = [];
    const own = http ? [...routes.commands, ...routes.files, ...routes.impl].find(mine) : undefined, form = !!own?.file, impl = !!own?.impl;
    const body                                  = c.httpBody ? ir.types[c.httpBody] : undefined;
    if (own) inputs.push({ kind: 'http', by: impl ? 'impl' : 'generated', method: 'POST', path: base + own.path, operationId: lower(name), ...(form ? { body: 'form'          } : impl && !body ? {} : { body: 'json'          }) });
    for (const r of manual) if (r.commands.includes(key)) inputs.push({ kind: 'http', by: 'manual', method: r.method, path: r.path });
    for (const m of consumed) if (`${m.aggregate}.${m.command}` === key) inputs.push({ kind: 'event', name: m.name, topic: m.topic });
    if (c.timer) inputs.push({ kind: 'timer' });
    for (const from of [...calls.get(key) ?? []].sort()) inputs.push({ kind: 'call', from });
    const byProject = inputs.some(i => i.kind === 'http' && i.by === 'manual') || impl && !body;
    const source = (p        , f     )         => f.server ? 'server' : form && (FILE_PARAMS                     ).includes(p) ? 'file'
      : own && !impl || body && Object.hasOwn(body, p) ? 'client' : byProject ? 'project' : body ? 'server' : inputs.some(i => i.kind === 'event') ? 'message' : 'none';
    operations[key] = {
      ...(ir.labels?.[key] ? { label: ir.labels[key] } : {}), model: `model.html#${modelAnchor(name)}`, actors: c.actors, creates: !!c.factory,
      public: inputs.some(i => i.kind === 'http') && c.actors.some((x        ) => x !== SYSTEM), inputs,
      params: Object.fromEntries(Object.entries     (c.params).map(([p, f]) => [p, { type: typeName(f), ...(f.optional ? { optional: true          } : {}), source: source(p, f) }])),
    };
  }
  return { version: CATALOG_VERSION, service: profile.project?.name ?? '', basePath: base, operations,
    routes: manual.filter(r => r.note !== undefined).map(r => ({ method: r.method, path: r.path, note: r.note , ...(r.optional && { optional: true          }) })) };
}

/** Маршруты кода проекта против объявленных: забытое объявление и объявленный, но нигде не названный маршрут.
 *  strict — ошибка в строгом режиме; @httpImpl без обработчика — всегда предупреждение, как и при старте. */
export function routeProblems(ir    , profile     , goDir        )                                                                                      {
  if (profile.api?.kind !== 'http') return [];
  const base         = profile.api?.basePath ?? '', { routes, texts } = goRoutes(goDir, base);
  if (!routes.length && !texts.length) return [];   // кода ещё нет
  const declared = projectRoutes(ir, profile);
  const out                                   = [];
  for (const g of routes) {
    const m = /^(?:([A-Z]+) )?(\/.*)$/.exec(g.route);
    if (!m || !m[1] && m[2].endsWith('/')) continue;   // «/», «/static/» — экраны и файлы, а не операции
    if (!declared.some(d => (!m[1] || m[1] === d.method) && shape(d.path) === shape(m[2])))
      out.push({ code: 'routes.undeclared', message: `${g.file}:${g.line}: маршрут ${g.route} не объявлен — запишите в api.routes профиля, какую команду он выполняет, или { note: … }`, strict: true });
  }
  const paths = new Set(texts.map(t => shape(t.replace(/^[A-Z]+ /, ''))));
  for (const d of declared) if (!paths.has(shape(d.path)) && !paths.has(shape(d.path.slice(base.length))))
    out.push({ code: 'routes.absent', message: `маршрут ${d.method} ${d.path} объявлен (${d.commands.join(', ') || d.note}), а в коде проекта его нет`, strict: d.declared });
  return out;
}

// ---------- сравнение ----------
                                                                                                                          
const httpOf = (o            ) => (o?.inputs ?? []).filter((i)                 => i.kind === 'http');
/** Что изменилось для безопасности и клиентов: новые публичные пути, роли шире, ручной маршрут без команды, другой источник значения. */
export function catalogDiff(a         , b         )              {
  const d              = { opened: [], closed: [], widened: [], unbound: [], sources: [] };
  const name = (i                                  ) => `${i.method} ${i.path}`;
  for (const key of new Set([...Object.keys(a.operations), ...Object.keys(b.operations)])) {
    const was = a.operations[key], now = b.operations[key], before = httpOf(was), after = httpOf(now);
    for (const i of after) if (!before.some(x => same(x, i))) d.opened.push(`${key}: ${name(i)} (${now.actors.filter(x => x !== SYSTEM).join(', ') || 'только система'})`);
    for (const i of before) if (!after.some(x => same(x, i))) (i.by === 'manual' ? d.unbound : d.closed).push(`${key}: ${name(i)}`);
    if (!was || !now) continue;
    const roles = now.actors.filter(x => x !== SYSTEM && !was.actors.includes(x));
    if (roles.length && after.length) d.widened.push(`${key}: ${roles.join(', ')}`);
    for (const [p, f] of Object.entries(now.params)) if (was.params[p] && was.params[p].source !== f.source) d.sources.push(`${key}.${p}: ${was.params[p].source} → ${f.source}`);
  }
  // маршруты не про команду: новый — тоже вход снаружи
  for (const r of b.routes) if (!a.routes.some(x => same(x, r))) d.opened.push(`${name(r)} — ${r.note}`);
  for (const r of a.routes) if (!b.routes.some(x => same(x, r))) d.closed.push(`${name(r)} — ${r.note}`);
  return d;
}

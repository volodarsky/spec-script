// IR + сценарии -> читаемый вид модели для людей: out/model.md.
// Для каждого агрегата: поля, вычисляемые поля, диаграмма статусов, кто что может, команды
// (проверки, изменения, события, ссылки на сценарии), инварианты; затем события, ошибки, перечисления.
// Выражения CEL переводятся в текст (src/cel-text.ts). Описания — из /** ... */ в модели,
// названия — из @label (имя из кода остаётся рядом и в якорях ссылок).
// Запуск: node src/render-model.ts   (после npm run ir)

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { elementModel } from './expr-scope.js';
import { loadIR, loadScenarios, branchesOf, agentParams, eachesOf,                createsOf, sharedRefusals } from './lib.js';
import { consumers } from './events-contract.js';
import { catalogOf } from './operations.js';
import { celText,             } from './cel-text.js';
import { parse as celParse } from '@marcbachmann/cel-js';
import { eventSources } from './effects.js';
import { branchEmissions, eventFieldSources } from './events.js';
import { commandLets, commandEnsures, letAnchor } from './lets.js';
import { errorLabelOf, eventFieldLabel } from './labels.js';
import { scAnchor } from './scenario-names.js';
import { scenarioEvidence,                      } from './check.js';
import { transitionIndex, scenarioCount,              } from './reading/transitions.js';
import { mdText } from './reading/markdown.js';
import { analyzeModel } from './analyze-model.js';
import { reachability,            } from './reading/reachability.js';
import { siteAddresses } from './addresses.js';
import { checkAnchor, checkExamples } from './reading/check-examples.js';
import { formatScaled, scaleNote } from './scale.js';
import { buildRel, goPath, loadProfile,              } from './rel.js';
import { fieldColumns } from './impact-effects.js';
import { contextOverview, storageNavigation } from './reading/navigation.js';
import { physical } from './reading/catalog.js';
import { opTables } from './reading/op-tables.js';
import { resolvedExpressions } from './expr-scope.js';
import { conceptMarkdown, concepts } from './reading/concepts.js';
import { httpRoutes, allowedEnabled, allowedPlan } from './http.js';
import { hasNotify } from './cel-go.js';
import { commandExpressions, viewExpressions, freeIdentifiers } from './dependencies.js';
import { shortInputErrors } from './diagnostics.js';
import { readingDocs } from './dictionary-texts.js';
import { statusGraph, conditionTrees, outcomes } from './reading/status.js';
import { MARK_STATUS, creationConditions } from './reading/model-views.js';

// Текст out/model.md для любой версии модели (diff F04 сравнивает две версии словами книги); сценарии и профиль —
// текущего проекта.
// Для diff исторических снимков не применяем к старой модели сегодняшнюю раскладку таблиц и контекстов.
export function modelMarkdown(ir     , navigation          ) {
const profile = navigation ?? loadProfile();
// api.allowed: проверки с параметрами команды кнопка не учитывает — отметить у команды
const ALLOWED_SKIP = new Set        ();
if (allowedEnabled(profile)) { const rt = httpRoutes(ir); for (const an of Object.keys(ir.aggregates)) for (const p of allowedPlan(ir, rt, an)) for (const g of p.skipped) if (g.state) ALLOWED_SKIP.add(`${an}.${p.cmd}:${g.expr}`); }
const docs = readingDocs(ir, profile.project?.lang);
const labels                         = ir.labels ?? {};
const SYSTEM = 'System';

// названия: без @label — имя из кода (и запоминаем, чего не хватает)
const noLabel = new Set        ();
const L = (key        , fallback = key.split('.').pop() ) => {
  if (labels[key]) return labels[key];
  noLabel.add(key);
  return fallback;
};
const code = (s        ) => '`' + s + '`';
const withCode = (label        , name        ) => (label === name ? label : `${label} · ${code(name)}`);
const id = (s        ) => s.toLowerCase();
// якорь по имени из кода: ссылки не ломаются при смене названия
const heading = (level        , label        , name        ) => `<a id="${id(name)}"></a>\n\n${'#'.repeat(level)} ${withCode(label, name)}`;

const statusEnum = (a     ) => a.fields[a.stateField].enum;
const stateL = (a     , s        ) => L(`${statusEnum(a)}.${s}`, s);
const states = (a     , ss          ) => ss.map(s => `«${stateL(a, s)}»`).join(', ');
const fieldL = (agg        , f        ) => L(`${agg}.${f}`, f);
const cmdL = (agg        , c        ) => L(`${agg}.${c}`, c);
const errL = (e        ) => errorLabelOf(ir, e) ?? L(e, e);
const evL = (e        ) => L(e, e);
const errLink = (e        ) => `[${errL(e)}](#${id(e)})`;
const evLink = (e        ) => `[${evL(e)}](#${id(e)})`;

// сценарии: команда -> [{ сценарий, файл }]
const files = readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort();
const loaded                    = [];
const byCommand = new Map                                                       ();
const addExample = (sc          , step         ) => {
  const key = sc.read ? `read:${sc.read.type}` : sc.query ? sc.query.view : sc.when.command;   // команды и представления: имена не совпадают (проверяет модель)
  const list = byCommand.get(key) ?? [];
  list.push({ sc, md: 'scenarios.md', ...(step ? { step } : {}) });
  byCommand.set(key, list);
};
for (const f of files) {
  const path = `spec/${f}`, points                            = [];
  const file = loadScenarios(path, points, undefined, ir);
  loaded.push({ path, points, ...file });
  for (const sc of file.scenarios) addExample(sc);
  // шаги многошаговых (F01): пример операции шага — ссылка на шаг
  for (const fl of file.flows ?? []) fl.steps.forEach((st, n) => addExample({ id: fl.id, section: fl.section, title: `${fl.title} — шаг ${n + 1}`, given: fl.given,
    ...(st.when ? { when: st.when } : st.query ? { query: st.query } : { read: st.read }), then: st.then }                       , n + 1));
}
// тот же якорь ставит render.ts перед сценарием (у шага — sc-<id>.<N>)
const scLink = ({ sc, md, step }                                             ) => `[${sc.title}](${md}#${scAnchor(sc.id)}${step ? `.${step}` : ''})`;

// diff сравнивает тексты модели независимо от фактического покрытия сегодняшними сценариями.
// Один прогон сценариев: проверки и исполненные ветки (свидетельства переходов, 1.27).
const run = navigation ? scenarioEvidence(ir, loaded, undefined, true) : undefined;
const examplesFor = run ? checkExamples(ir, loaded, run) : () => [];
const witnesses = run ? transitionIndex(run.facts, loaded) : undefined;
// достижимость — выводы specscript analyze; в книге — вместе со свидетельствами текущего проекта
const ANALYSIS = navigation ? analyzeModel(ir) : undefined;
// Сохраняем индекс из плана, включая ограничения параметров перед @guard.
const ADDRESS = siteAddresses(ir);
const evidence = (agg        , operation        , index        ) => navigation
  ? ` · [Сценарии](#${checkAnchor(ADDRESS.get(`${agg}.${operation}.@guard#${index}`) )})` : '';
const typeText = (f     )         => {
  const t = f.type === 'string' ? 'строка' : f.type === 'int' ? (f.scale ? `число, ${scaleNote(f.scale)}; хранится целым × ${10 ** f.scale}` : 'целое') + (f.unit ? `, единица ${f.unit}` : '') + (f.big ? ', во весь int64' : '') : f.type === 'boolean' ? 'да/нет' : f.type === 'plainDate' ? 'дата' : f.type === 'utcDateTime' ? 'момент (дата и время)' : f.type === 'json' ? 'набор значений (json)'
    : f.type === 'enum' ? `[${L(f.enum, f.enum)}](#${id(f.enum)})` : f.type === 'list' ? `список: ${typeText({ ...f.of, optional: false })}`
    : f.type === 'model' ? L(f.model, f.model) : String(f.type).startsWith('ref:') ? `ссылка: ${L(f.type.slice(4), f.type.slice(4)).toLowerCase()}` : f.type;
  return f.optional ? `${t}, необязательное` : t;
};
const cell = (s        ) => s.replace(/\|/g, '\\|');
const missing           = [];
const describe = (key        , fallback = '') => {
  if (docs[key]) return docs[key];
  missing.push(key);
  return fallback;
};
const actorsText = (c     ) => {
  const who = c.actors.map((a        ) => L(`Actor.${a}`, a === SYSTEM ? 'система' : a)).join(', ');
  return who + (c.timer ? ' (по таймеру)' : '') + (c.internal ? ' (только из других команд)' : '') + (c.httpImpl ? ' (HTTP — обработчик в impl/)' : '') + (c.file ? ' (вместе с файлом)' : '');
};

// «Параметры» команды или представления: тип, нормализация и ограничения ввода — рядом с параметром
const paramsText = (owner        , params                 )                     => {
  const num = (f     , v        ) => (f.scale ? formatScaled(f.scale, v) : v);   // @atMost у числа с @scale — в записи с запятой
  const unit = (f     ) => (f.type === 'string' ? ' символов' : f.type === 'list' ? ' элементов' : '');
  const checkText = (f     , ch     ) => (ch.kind === 'nonEmpty' ? 'не пусто' : ch.kind === 'atMost' ? `не больше ${num(f, ch.value)}${unit(f)}` : ch.kind === 'atLeast' ? `не меньше ${num(f, ch.value)}${unit(f)}`
    : ch.kind === 'matches' ? `${f.type === 'list' ? 'каждый ' : ''}по образцу ${code(ch.value)}`
    : `одно из: ${ch.value.map((v     ) => (f.type === 'enum' ? `«${L(`${f.enum}.${v}`, v)}»` : code(String(v)))).join(', ')}`) + ` — иначе ${errLink(ch.error)}`;
  const checked = params.some(([, f]) => f.checks?.length);
  const normText = (f     ) => (f.normalize ? '; ' + f.normalize.map((n        ) => (n === 'trim' ? 'без пробелов по краям' : 'латиница — строчными')).join(', ') : '');
  if (params.length && !checked) return `**Параметры:** ${params.map(([p, f]) => `*${L(`${owner}.${p}`, p)}* (${typeText(f)}${normText(f)})`).join(', ')}.`;
  return !checked ? undefined : ('**Параметры:**\n' + params.map(([p, f]) =>
    `   - *${L(`${owner}.${p}`, p)}* (${typeText(f)}${normText(f)})${f.checks?.length ? ': ' + f.checks.map((ch     ) => checkText(f, ch)).join('; ') : ''}`).join('\n'));
};

const out           = [
  '<!-- Сгенерировано из модели (tsp/) и сценариев (spec/) командой node src/render-model.ts. Не редактировать. -->',
  '# Модель системы',
  'Как читать: поля — `так`, параметры команды — *так*, значения — «так». Рядом с названием — имя в коде. ' +
  'Проверки команды — условия, которые должны выполняться; если нет — команда отклоняется с указанной ошибкой. ' +
  'Инварианты — то, что верно всегда. Примеры к каждой команде — сценарии.',
];
// журнал действий (profile: journal) — что журналируется
if (profile.journal) out.push('**Журнал действий.** Каждая команда записывает в журнал: кто и в какой роли её выполнил, над каким объектом, ' +
  'с каким итогом, какие поля изменились (было → стало), какие события произошли и что создано. Запись делается вместе с изменениями — ' +
  'без записи команда не выполняется. Отказ по правилу тоже записывается. Записи журнала не меняются и не удаляются.');
const label = (key        , fallback        ) => labels[key] ?? fallback;
const rel = navigation?.storage?.kind === 'postgres' ? buildRel(ir, navigation) : undefined;
const storage = rel && storageNavigation(rel, label);
// Связи команды: переходы, колонки изменяемых полей, ручной код. Точный адрес страницы (fsm-…, erc-…) — в title ссылки:
// в Markdown такого места нет, там ссылка ведёт к разделу; в HTML её переводит html-book.ts.
const tablesOf = rel && { rel, edges: physical(rel).edges, columns: fieldColumns(rel), label, all: resolvedExpressions(ir) };
const columnsOf = tablesOf?.columns, handlers = navigation?.handlers ?? [], taken = navigation ? consumers(ir, navigation) : [];
const safe = (s        ) => s.replace(/[^a-zA-Z0-9_-]+/g, '-');
const handledBy = (on        ) => handlers.filter(h => h.on === on).map(h => `${code(h.file)}${h.note ? ` — ${mdText(h.note)}` : ''}`);
// Все входы команды — из каталога операций (operations.ts): тот же список, что в go/api/zz_operations.json
const catalog = navigation ? catalogOf(ir, navigation).operations : undefined;
const inApi = navigation && existsSync(goPath('api/zz_openapi.json')) ? new Set(Object.values     (JSON.parse(readFileSync(goPath('api/zz_openapi.json'), 'utf8')).paths ?? {}).flatMap(x => Object.values     (x).map(o => o.operationId))) : new Set();
const inputsOf = (name        , cn        )           => {
  const list = catalog?.[`${name}.${cn}`]?.inputs ?? [], calls = list.flatMap(i => i.kind === 'call' ? [i.from] : []);
  const out = list.flatMap(i => {
    if (i.kind === 'http') { const at = code(`${i.method} ${i.path}`);
      return [`HTTP: ${i.operationId && inApi.has(i.operationId) ? `[${at}](api.md#op-${i.operationId.toLowerCase()})` : at}${i.by === 'manual' ? ' — маршрут кода проекта (`api.routes`)' : i.by === 'impl' ? ' — обработчик в `impl/`' : i.body === 'form' ? ' — форма с файлом' : ''}`]; }
    if (i.kind === 'timer') return ['таймер'];
    return [];
  });
  for (const x of taken) if (x.aggregate === name && x.command === cn) out.push(`сообщение темы ${code(x.topic)} (группа ${code(x.group)}, сообщение ${code(x.message)}${x.errors ? `, отказы — в ${code(x.errors)}` : ''})`);
  if (calls.length) out.push(`${calls.length > 1 ? 'другие команды' : 'другая команда'}: ${calls.map(k => { const [a, x] = k.split('.'); return `[${L(a, a)}: ${cmdL(a, x)}](#${id(x)})`; }).join(', ')}`);
  return out.length ? out : ['только код проекта: по HTTP, сообщением, таймером и другими командами не вызывается'];
};
const linksOf = (name        , cn        , c     )           => {
  const out           = [], g = statusGraph(ir, name), at = `fsm-${safe(name)}`, a = ir.aggregates[name];
  const ways = [...g.creation.flatMap((x, i) => x.command === cn && x.aggregate === name ? [`[создание → ${stateL(a, x.to)}](#${id(name)}-states "${at}-create-${i}")`] : []),
    ...g.edges.flatMap((e, i) => e.command === cn && e.to !== e.from ? [`[${stateL(a, e.from)} → ${stateL(a, e.to)}](#${id(name)}-states "${at}-edge-${i}")`] : [])];
  if (ways.length) out.push(`переходы: ${ways.join(', ')}`);
  const fields = [...new Set(branchesOf(c).flatMap((b     ) => [...Object.keys(b.set ?? {}), ...(b.to ? [a.stateField] : [])]))]            ;
  const cols = fields.flatMap(f => (columnsOf?.get(`${name}.${f}`) ?? []).map(x => { const [t, col] = x.split('.'); return `[${code(x)}](schema.md#t-${t} "erc-${t}-${col}")`; }));
  if (cols.length) out.push(`колонки: ${cols.join(', ')}`);
  const own = handledBy(`${name}.${cn}`);
  if (own.length) out.push(`код вне модели (указан в \`profile.yaml\`): ${own.join('; ')}`);
  return out;
};
if (navigation) {
  const graph = concepts(ir, navigation.contexts);
  if (navigation.contexts) out.push(contextOverview(navigation.contexts, label));
  else if (ir.namespaces) {
    const groups = new Map                                  ();
    for (const { key, group } of graph.nodes) if (group) {
      if (!groups.has(group)) groups.set(group, { aggregates: [] });
      groups.get(group) .aggregates.push(key);
    }
    out.push(contextOverview(Object.fromEntries(groups), label, true));
  }
  const diagram = conceptMarkdown(graph, storage);
  if (diagram) out.push(diagram);
}
// содержание: агрегаты и их разделы (номера — как в заголовках), команды и представления — строкой
const toc           = [];
const TOC_AT = out.length;
let aggN = 0, secN = 0;
const numbered = (level        , num        , label        , name        ) =>
  `<a id="${id(name)}"></a>\n\n${'#'.repeat(level)} ${num} ${withCode(label, name)}`;
// подтверждённые примеры ветки: сценарий целиком или его шаги; роль — участвовавшая в примере
const roleText = (w         ) => w.role ? L(`Actor.${w.role}`, w.role)
  : `вложенный вызов${w.initiator ? ` (инициатор — ${L(`Actor.${w.initiator}`, w.initiator)})` : ''}`;
function witnessesMd(ws           )         {
  return [...new Set(ws.map(w => w.scenario))].map(sid => {
    const own = ws.filter(w => w.scenario === sid), url = `scenarios.md#${scAnchor(sid)}`;
    const parts = [...own.filter(w => !w.step).map(w => mdText(roleText(w))), ...own.filter(w => w.step).map(w => `[шаг ${w.step}](${url}.${w.step}) — ${mdText(roleText(w))}`)];
    return `[${mdText(witnesses .title(sid))}](${url})${parts.length ? ': ' + parts.join(', ') : ''}`;
  }).join('; ');
}

// статус по ключу графа анализа «Агрегат.Статус»: другого агрегата — с его названием
const keyL = (own        , key        ) => {
  const [t, s] = [key.slice(0, key.indexOf('.')), key.slice(key.indexOf('.') + 1)];
  return t === own ? `«${stateL(ir.aggregates[t], s)}»` : `«${L(t, t)}: ${stateL(ir.aggregates[t], s)}»`;
};
const excludedText = (x                           ) => x.kind === 'shadowed'
  ? `ветка всегда перекрыта ${x.blockers.length > 1 ? 'ветками' : 'веткой'} ${x.blockers.map(j => j + 1).join(', ')}` : 'ветка невозможна с учётом проверок';
// Достижимость: структурный вывод анализа (без сценариев) и, отдельно, примеры из given в статусах без пути от создания.
function reachText(name        , a     , g                                , r       )         {
  const sts = (xs          ) => xs.map(s => `«${stateL(a, s)}»`).join(', ');
  const path = (p          ) => p.map(k => keyL(name, k)).join(' → ');
  const cmdRef = (key        ) => { const [t, c] = key.split('.'); return `[${t === name ? cmdL(t, c) : `${L(t, t)}: ${cmdL(t, c)}`}](#${id(c)})`; };
  const li           = [];
  const from = [`объявленный начальный «${stateL(a, g.initial)}»`,
    ...g.creation.filter(c => c.factory).map(c => `${cmdRef(`${c.aggregate}.${c.command}`)} → «${stateL(a, c.to)}»`),
    ...r.creators.map(c => `${cmdRef(c)} (создаёт другой агрегат — если достижим его исходный статус)`)];
  li.push(`Точки анализа: ${[...new Set(from)].join('; ')}.`);
  if (!r.unreachable.length) li.push(`От создания достижимы все статусы: ${sts(r.reached)}.`);
  for (const s of r.unreachable) {
    const tried = g.edges.filter(e => e.from === s).flatMap(e => witnesses?.edge(name, e) ?? []);
    const ids = [...new Set(tried.map(w => w.scenario))];
    li.push(`«${stateL(a, s)}» — нет пути от точек анализа; достижимы: ${r.reached.length ? sts(r.reached) : 'ни один статус'}.` +
      (ids.length ? ` Переходы из этого статуса всё же проверены сценариями с записью в given (${ids.map(x => `[${mdText(witnesses .title(x))}](scenarios.md#${scAnchor(x)})`).join(', ')}): ` +
        'это подтверждает сами переходы, но не путь от создания.' : ''));
  }
  for (const d of r.deadEnds) li.push(`«${stateL(a, d.state)}» — тупик: статус не конечный, переходов из него нет; путь: ${path(d.path)}.`);
  for (const c of r.closed) li.push(`Замкнутая группа ${sts(c.group)} — из неё нет выхода в конечный статус; путь до неё: ${path(c.path)}.`);
  if (!r.deadEnds.length && !r.closed.length) li.push(a.terminal.length ? 'Тупиков и замкнутых групп нет: из каждого достижимого статуса есть путь дальше или он конечный.'
    : 'Тупиков нет; конечных статусов не объявлено, поэтому замкнутые группы не проверяются.');
  for (const x of r.excluded) li.push(`${cmdRef(`${name}.${x.command}`)}, ветка ${x.branch + 1}: ${excludedText(x)} — в графе анализа её нет.`);
  const partial = r.limited.filter(l => l.partial), graphOnly = r.limited.filter(l => !l.partial);
  if (partial.length) li.push(`Условия зависят от данных и разобраны не полностью у ${partial.map(l => cmdRef(l.command)).join(', ')}: их ветки остаются в графе, переход возможен, но не доказан.`);
  if (graphOnly.length) li.push(`Только по графу, без условий: ${graphOnly.map(l => `${cmdRef(l.command)} (${mdText(l.reason)})`).join(', ')}.`);
  li.push('Нет подтверждённого примера у перехода — пробел сценариев, а не довод о недостижимости.');
  return `<a id="${id(name)}-reach"></a>**Достижимость** — по модели, как \`specscript analyze\`; сценарии здесь не учитываются:\n\n` + li.map(x => `- ${x}`).join('\n');
}

// раздел агрегата: «### 1.2. Статусы» с якорем <агрегат>-<ключ>
const section = (agg        , key        , title        , extra = '') => {
  secN++;
  toc.push(`   - [${aggN}.${secN}. ${title}](#${id(agg)}-${key})${extra}`);
  out.push(`<a id="${id(agg)}-${key}"></a>\n\n### ${aggN}.${secN}. ${title}`);
};
const toTop = '[↑ к содержанию](#содержание)';

// статусы: способы создания, схема и рёбра списком, затем «что можно в каждом статусе» — из одной таблицы решений (reading/status.ts)
const TREES = conditionTrees(ir);
function statusSections(name        , a     ) {
  const g = statusGraph(ir, name, TREES);
  const cctx = (cn        )         => ({ ir, agg: name, cmd: cn });
  const cmdLink = (agg        , cn        ) => `[${agg === name ? cmdL(agg, cn) : `${L(agg, agg)}: ${cmdL(agg, cn)}`}](#${id(cn)})`;
  // условие ветки: как в модели; ветка без условия после других — «иначе»
  const whenText = (agg        , cn        , branch        , when         ) =>
    when ? celText(when, cctx(cn)) : ir.aggregates[agg].commands[cn].branches.length > 1 ? 'иначе' : '';
  section(name, 'states', 'Статусы');
  // создание: все фабрики (каждая ветка) и создание другим агрегатом; объявленный начальный — отдельно
  const made = g.creation.map(c => `${cmdLink(c.aggregate, c.command)}${c.factory ? '' : ' (создаёт другой агрегат)'} → «${stateL(a, c.to)}»` +
    creationConditions(ir, c).map(w => ` — если ${w}`).join(''));
  out.push(`**Создание:** ${made.length ? made.join('; ') : 'команд создания нет'}.` +
    ` Объявленный начальный статус (\`@initial\`) — «${stateL(a, g.initial)}»` +
    `${g.creation.length && !g.creation.some(c => c.to === g.initial) ? '; ни одна команда не создаёт запись в нём' : ''}.`);
  // первая строка — метка для HTML (reading/model-views.ts): там вместо Mermaid — блоки из того же графа
  const mm = ['stateDiagram-v2', `  ${MARK_STATUS}${name}`, ...g.statuses.map(s => `  state "${stateL(a, s)}" as ${s}`)];
  const into = new Map                  ();
  for (const c of g.creation) { const l = into.get(c.to) ?? []; const t = c.aggregate === name ? cmdL(name, c.command) : `${L(c.aggregate, c.aggregate)}: ${cmdL(c.aggregate, c.command)}`; if (!l.includes(t)) l.push(t); into.set(c.to, l); }
  if (!into.size) mm.push(`  [*] --> ${g.initial}`);
  for (const [t, l] of into) mm.push(`  [*] --> ${t}: ${l.join(', ')}`);
  const pairs = new Map                  ();
  for (const e of g.edges) { const k = `${e.from}|${e.to}`, l = pairs.get(k) ?? []; if (!l.includes(e.command)) l.push(e.command); pairs.set(k, l); }
  for (const [k, cs] of pairs) { const [f, t] = k.split('|'); mm.push(`  ${f} --> ${t}: ${cs.map(c => cmdL(name, c)).join(', ')}`); }
  for (const t of g.terminal) mm.push(`  ${t} --> [*]`);
  out.push('```mermaid\n' + mm.join('\n') + '\n```');
  const removes = g.commands.filter(c => a.commands[c].delete), keeps = g.keep.filter(c => !removes.includes(c));
  if (removes.length) out.push(`Удаляют запись: ${removes.map(c => `[${cmdL(name, c)}](#${id(c)})`).join(', ')}.`);
  if (keeps.length) out.push(`Не меняют статус: ${keeps.map(c => `[${cmdL(name, c)}](#${id(c)})`).join(', ')}.`);
  // те же рёбра списком: по исходному статусу, ветки в порядке модели; «зависит от данных» — условие видно
  if (g.edges.length && !witnesses) out.push('<details><summary>Переходы списком</summary>\n\n' +
    ['| Из статуса | Действие | Условие ветки | В статус |', '| --- | --- | --- | --- |',
      ...g.edges.map(e => `| ${stateL(a, e.from)} | ${cmdLink(name, e.command)} | ${cell(whenText(name, e.command, e.branch, e.when) || '—')} | ${e.to === e.from ? `${stateL(a, e.to)} (тот же)` : stateL(a, e.to)} |`)].join('\n') +
    '\n\n</details>');
  // с прогоном сценариев текущего проекта (1.27): у каждой ветки — подтверждённые примеры; длинные списки — под таблицей
  const reach = ANALYSIS && reachability(ir, ANALYSIS, name);
  if (witnesses && (g.edges.length || g.creation.length)) {
    const variant = (owner        , cn        , branch        ) => ir.aggregates[owner].commands[cn].branches.length > 1 ? ` (ветка ${branch + 1})` : '';
    const lists           = [];
    // anchor — устойчивый (откуда, команда, ветка), old — номер строки: ссылки до 1.25
    const taken = new Set        ();
    const branchPart = (owner        , cn        , b        ) => `${cn}-${ADDRESS.get(`${owner}.${cn}#${b}`) .split('.@branch.')[1]}`.replace(/[.~]/g, '-');
    const summary = (old        , stable        , title        , ws           ) => {
      let anchor = `transition-${id(name)}-${stable}`.toLowerCase();
      for (let n = 2, base = anchor; taken.has(anchor); n++) anchor = `${base}-${n}`;
      taken.add(anchor);
      if (!ws.length) return 'нет подтверждённого примера';
      lists.push(`- <a id="${anchor}"></a><a id="${old}"></a>${title}: ${witnessesMd(ws)}`);
      return `сценариев: ${scenarioCount(ws)} · [примеры](#${anchor})`;
    };
    const rows           = [];
    if (g.creation.length) rows.push('**Создание**', ['| Действие | Условие | В статус | Подтверждено |', '| --- | --- | --- | --- |',
      ...g.creation.map((c, i) => {
        const title = `Создание → ${cmdLink(c.aggregate, c.command)}${variant(c.aggregate, c.command, c.branch)} → «${stateL(a, c.to)}»`;
        return `| ${cmdLink(c.aggregate, c.command)}${c.factory ? '' : ' (создаёт другой агрегат)'}${variant(c.aggregate, c.command, c.branch)} | ${cell(creationConditions(ir, c).join('; ') || '—')} | ${stateL(a, c.to)} | ` +
          `${summary(`transition-${id(name)}-create-${i}`, `create-${c.aggregate}-${branchPart(c.aggregate, c.command, c.branch)}`, title, witnesses.creation(name, c))} |`;
      })].join('\n'));
    if (g.edges.length) rows.push('**Переходы**', ['| Из статуса | Действие | Условие ветки | В статус | Подтверждено |', '| --- | --- | --- | --- | --- |',
      ...g.edges.map((e, i) => {
        const to = e.to === e.from ? `${stateL(a, e.to)} (тот же)` : stateL(a, e.to );
        const title = `«${stateL(a, e.from)}» → ${cmdLink(name, e.command)}${variant(name, e.command, e.branch)} → «${to}»`;
        const ex = reach?.excluded.find(x => x.command === e.command && x.branch === e.branch);
        return `| ${stateL(a, e.from)} | ${cmdLink(name, e.command)}${variant(name, e.command, e.branch)} | ${cell(whenText(name, e.command, e.branch, e.when) || '—')} | ${to} | ` +
          `${summary(`transition-${id(name)}-${i}`, `${e.from}-${branchPart(name, e.command, e.branch)}`, title, witnesses.edge(name, e))}${ex ? `; анализ: ${excludedText(ex)}` : ''} |`;
      })].join('\n'));
    out.push('<details><summary>Переходы списком</summary>\n\n' + rows.join('\n\n') +
      '\n\nПодтверждено — сценарии, в которых симулятор прошёл именно по этой ветке из этого статуса и ожидания сценария совпали. ' +
      'Отказ и другая ветка той же команды переход не подтверждают.' + (lists.length ? '\n\n' + lists.join('\n') : '') + '\n\n</details>');
  }
  if (reach) out.push(reachText(name, a, g, reach));

  // кто что может: статус × команда — те же решения
  section(name, 'matrix', 'Что можно в каждом статусе');
  // у агрегата без своих команд матрицы нет (R68): пустая таблица ломала Markdown и HTML
  if (!g.commands.length) {
    out.push(`Команд над созданной записью нет — таблицы «статус × команда» нет${g.creation.length ? '; создание — выше' : ''}.`);
    return;
  }
  const cellText = (s        , cn        ) => {
    const c = g.cells[s][cn];
    if (c.kind === 'undecided') return '**?**';
    if (c.kind !== 'transition') return `✗ ${errL(c.error)}${c.kind === 'terminal' ? ' (конечный)' : c.kind === 'otherwise' ? ' (по умолчанию)' : ''}`;
    if (!c.ways.length) return '— нет подходящей ветки';
    if (a.commands[cn].delete) return '✕ запись удаляется';
    const to = outcomes(s, c);
    if (to.length === 1 && to[0] === s) return c.ways.some(w => w.to === s) ? `↻ ${stateL(a, s)}` : '✓';
    return '→ ' + to.map(t => stateL(a, t)).join(' / ');
  };
  out.push([`| Статус | ${g.commands.map(c => `[${cmdL(name, c)}](#${id(c)})`).join(' | ')} |`, `| --- |${g.commands.map(() => ' --- |').join('')}`,
    ...g.statuses.map(s => `| ${stateL(a, s)} | ${g.commands.map(c => cellText(s, c)).join(' | ')} |`)].join('\n'));
  out.push('✓ — можно, статус не меняется; → — переход (несколько — зависит от данных, первая подходящая ветка); ↻ — переход в тот же статус; ' +
    '✗ — отказ с ошибкой (конечный — отказ конечного статуса); **?** — не решено.' + (g.commands.some(c => a.commands[c].delete) ? ' ✕ — записи после команды нет.' : ''));
}

for (const [name, a] of Object.entries     (ir.aggregates)) {
  const ctx         = { ir, agg: name };
  aggN++; secN = 0;
  toc.push(`- [${aggN}. ${L(name, name)}](#${id(name)})${docs[name] ? ' — ' + docs[name] : ''}`);
  out.push(numbered(2, `${aggN}.`, L(name, name), name));
  if (describe(name)) out.push(docs[name]);
  const tables = storage?.tablesFor(name);
  if (tables) out.push(`**Хранение** — ${tables}`);
  const statuses           = a.fields[a.stateField].values;
  out.push(`Статус — \`${fieldL(name, a.stateField)}\`: начальный «${stateL(a, a.initial)}»` +
    (a.terminal.length ? `, конечные ${states(a, a.terminal)}` : '') + '.');
  // кто видит по id (Read, GET /…/{id})
  {
    const rd = a.read;
    const roles = (rd?.actors ?? ir.actors.filter((x        ) => x !== SYSTEM)).map((x        ) => L(`Actor.${x}`, x)).join(', ');
    // примеры чтения по id (read: { <агрегат>: id }) — ссылки туда и обратно (якорь read-<агрегат>)
    const reads = byCommand.get(`read:${name}`) ?? [];
    const ex = reads.length ? ` **Примеры:** ${reads.map(x => scLink(x) + ('error' in x.sc.then ? ` (${errL((x.sc.then       ).error)})` : '')).join(' · ')}` : '';
    out.push(`<a id="read-${id(name)}"></a>\n\n` + (rd?.none ? '**Кто видит по id:** никто — только через представления.'
      : `**Кто видит по id:** ${roles}${rd?.guards ? `; условие: ${rd.guards.map((g        ) => celText(g, ctx)).join(' **и** ')}` : ''}` +
        `${rd ? '' : ' (правила чтения нет)'}.${rd?.guards ? ' Если условие не выполнено — агрегат как будто не существует (404).' : ''}`) + ex);
  }
  out.push(...examplesFor(name));
  if (a.dictionary) out.push(a.dictionary.enum
    ? `**Системный справочник** (таблица \`${a.dictionary.table}\`): коды — значения ${(a.dictionary.enums ?? [a.dictionary.enum]).join(", ")} (${a.dictionary.values.map((v     ) => `\`${v.id}\` — ${v.title}`).join(', ')}); добавить код из приложения нельзя, меняются название, порядок, описание, даты и «действует».`
    : `**Справочник** (таблица \`${a.dictionary.table}\`): значения добавляет и ведёт участник; код значения — id, после создания не меняется.`);
  if (a.noDelete) out.push('**Записи не удаляются** (@noDelete): удаление запрещено и в базе.');
  for (const u of a.uniqueBy ?? []) out.push(`**Не повторяется:** ${u.fields.map((f        ) => `\`${fieldL(name, f)}\``).join(' + ')}${u.when ? ` — среди тех, где ${celText(u.when, ctx)}` : ''}; иначе — ${errLink(u.error)}.`);
  if (a.hasMany) out.push('**Связанные (только чтение):** ' + Object.entries     (a.hasMany).map(([hn, h]) =>
    `\`${hn}\` — ${L(h.aggregate, h.aggregate).toLowerCase()}, у которых \`${fieldL(h.aggregate, h.field)}\` ${h.list ? 'содержит' : '='} id`).join('; ') + '.');

  statusSections(name, a);
  if (a.rules) {
    section(name, 'rules', 'Правила');
    out.push('Именованные условия: в проверках и вариантах команд — по названию.');
    // где применяется (R64): выражения владельца, как написаны в модели (до раскрытия @rule и @let: letSrc команды,
    // exprSrc агрегата, src у @let), и в них — свободный идентификатор с именем правила. Не поле (self.closed), не строка,
    // не локальное имя макроса, не статус (@to — не выражение). Только прямое использование; правило в другом правиле —
    // ссылкой на то правило (цепочка видна по ней). Старый снимок IR без исходных текстов — по раскрытому тексту.
    const writtenIn = (e        , c      ) => c?.letSrc?.[e] ?? ir.exprSrc?.[name]?.[e] ?? e;
    const names = (src        )              => { try { return new Set(freeIdentifiers(src).map(x => x.name)); } catch { return new Set(); } };
    const cmdSources = (c     ) => [...commandExpressions(c), ...(c.ensures ?? []).map((e     ) => e.expr)].filter((e)              => typeof e === 'string')
      .map(e => writtenIn(e, c)).concat(Object.values     (c.lets ?? {}).map(l => l.src ?? l.expr));
    const usesRule = (r        , sources          ) => sources.some(s => names(s).has(r));
    const where = (r        ) => [
      ...Object.entries     (a.commands).filter(([, c]) => usesRule(r, cmdSources(c))).map(([cn]) => `[${cmdL(name, cn)}](#${id(cn)})`),
      ...Object.entries     (a.views ?? {}).filter(([, v]) => usesRule(r, viewExpressions(v).filter((e)              => typeof e === 'string').map(e => writtenIn(e))))
        .map(([vn]) => `[${cmdL(name, vn)}](#${id(vn)})`),
      ...(usesRule(r, (a.read?.guards ?? []).map((e        ) => writtenIn(e))) ? [`[кто видит по id](#read-${id(name)})`] : []),
      ...Object.entries     (a.rules).filter(([other, rd]) => other !== r && usesRule(r, [rd.expr])).map(([other]) => `правило [${fieldL(name, other)}](#rule-${id(name)}-${id(other)})`),
    ].join(', ') || '—';
    out.push(['| Правило | В коде | Условие | Где применяется |', '| --- | --- | --- | --- |',
      ...Object.entries     (a.rules).map(([r, rd]) => `| <a id="rule-${id(name)}-${id(r)}"></a>${fieldL(name, r)} | ${code(r)} | ${cell(celText(rd.expr, { ...ctx, raw: true }))} | ${cell(where(r))} |`)].join('\n'));
  }

  // команды
  const own = Object.keys(a.commands);
  section(name, 'commands', 'Команды', own.length ? ': ' + own.map(cn => `[${cmdL(name, cn)}](#${id(cn)})`).join(' · ') : ' — нет');
  if (!own.length) out.push(statusGraph(ir, name, TREES).creation.length ? 'Своих команд нет: записи создаёт другой агрегат, после создания команды их не меняют.' : 'Своих команд нет.');
  for (const [cn, c] of Object.entries     (a.commands)) {
    const cctx         = { ir, agg: name, cmd: cn };
    const d = describe(`${name}.${cn}`);
    out.push(heading(4, cmdL(name, cn), cn) + (d ? `\n\n${d}` : ''));
    const li           = [];
    li.push(`**Кто:** ${actorsText(c)}.`);
    if (catalog) { const ways = inputsOf(name, cn); li.push(ways.length === 1 ? `**Откуда вызывается:** ${ways[0]}.` : '**Откуда вызывается:**\n' + ways.map(w => `   - ${w}`).join('\n')); }
    const params = Object.entries     (c.params ?? {});
    { const pt = paramsText(`${name}.${cn}`, params); if (pt) li.push(pt); }
    const bs = branchesOf(c);
    const one = c.branches?.length === 1 && !c.branches[0].when;   // одна ветка без условия — как простая команда
    if (c.factory) li.push(`**Создаёт:** «${L(name, name)}»${one && bs[0].to ? ` в статусе «${stateL(a, bs[0].to)}»` : ''}; id — ${c.factory.id ? celText(c.factory.id, cctx) : 'новый'}.`);
    else if (c.delete) li.push(`**Когда:** ${states(a, c.from)} — запись ${c.delete.mode === 'hard' ? 'стирается из базы' : 'удаляется'}${c.delete.inUse ? `; если на неё ссылаются другие — ${errLink(c.delete.inUse)}` : ''}.`);
    else if (c.keepStatus) li.push(`**Когда:** ${states(a, c.from)} — статус не меняется.`);
    else if (one) li.push(`**Когда:** ${states(a, c.from)}${bs[0].to ? ` → «${stateL(a, bs[0].to)}»` : ' — статус не меняется'}.`);
    else li.push(`**Когда:** ${states(a, c.from)}.`);
    if (c.hold) li.push(`**До конца команды не меняются:** ${c.hold.map((h        ) => { const r      = c.relations?.[h] ?? a.relations?.[h]; return `«${L(r.param ? `${name}.${cn}.${r.param}` : `${name}.${r.field}`, L(r.aggregate, r.aggregate))}»`; }).join(', ')} — кто меняет эту запись, ждёт.`);
    const refusals = Object.entries        (c.forbidden ?? {}).map(([s, e]) => `«${stateL(a, s)}» — ${errLink(e)}`);
    for (const r of sharedRefusals(a, cn)) refusals.push(`${r.kind === 'terminal' ? states(a, r.states) : 'в остальных статусах'} — ${errLink(r.error)}${r.kind === 'terminal' ? ' (конечные)' : ''}`);
    if (refusals.length) li.push(`**Отказ по статусу:** ${refusals.join('; ')}.`);
    // значения команды (@let): один раз, до проверок — в них и дальше они по названию со ссылкой сюда
    const lets = commandLets(ir, name, cn);
    if (lets.length) li.push('**Расчёт** (по состоянию до команды)**:**\n' + lets.map(l =>
      `   - <a id="${letAnchor(name, cn, l.name)}"></a>${l.label} = ${celText(l.written, { ...cctx, def: true })}`).join('\n'));
    const guards = (c.guards ?? []).filter((g     ) => !g.param);
    if (guards.length) li.push('**Проверки:**\n' + guards.map((g     , i        ) => `   ${i + 1}. ${celText(g.expr, cctx)} — иначе ${errLink(g.error)}${g.first ? ' *(раньше статуса)*' : ''}${ALLOWED_SKIP.has(`${name}.${cn}:${g.expr}`) ? ' *(только при вызове: кнопка может показаться, а команда — отказать)*' : ''}${evidence(name, cn, c.guards.indexOf(g))}`).join('\n'));

    const assign = (agg        , f        , e        , ectx        ) =>
      `\`${fieldL(agg, f)}\` ← ${celText(e, ectx, ir.aggregates[agg]?.fields[f])}`;
    const branchText = (b     ) => {
      const parts           = [];
      for (const [f, e] of Object.entries        (b.set ?? {})) parts.push(assign(name, f, e, cctx));
      for (const cr of createsOf(b)) {
        const ca = ir.aggregates[cr.aggregate];
        // выражения в set считаются по текущему агрегату (self — он)
        const x         = cr.items === undefined ? cctx : { ...cctx, item: elementModel(ir, name, cn, cr.items) };
        const sets = Object.entries        (cr.set ?? {}).map(([f, e]) => `\`${fieldL(cr.aggregate, f)}\` ← ${celText(e, x, ca?.fields[f])}`);
        parts.push(`${cr.items === undefined ? 'создаёт' : `для каждого из ${celText(cr.items, cctx)}${cr.when ? `, где ${celText(cr.when, x)}` : ''} создаёт`}: ${L(cr.aggregate, cr.aggregate).toLowerCase()} в статусе «${ca ? stateL(ca, cr.status) : cr.status}» (` +
          [cr.link ? `ссылка \`${fieldL(cr.aggregate, cr.link)}\`` : '', cr.id ? (cr.id === 'self.id' ? 'тот же id' : `id — ${celText(cr.id, x)}`) : '',
           cr.copy?.length ? `копирует ${cr.copy.map((f        ) => `\`${fieldL(name, f)}\``).join(', ')}` : '',
           sets.join(', ')].filter(Boolean).join('; ') + ')' + (cr.when && cr.items === undefined ? ` — если ${celText(cr.when, cctx)}` : ''));
      }
      for (const inv of b.invokes ?? []) {
        const rel = { ...(a.relations ?? {}), ...(c.relations ?? {}) }[inv.relation];
        const whom = rel?.param ? ` (${L(`${name}.${cn}.${rel.param}`, rel.param)})` : '';
        parts.push(`вызывает: ${rel ? `[${cmdL(rel.aggregate, inv.command)}](#${id(inv.command)})${whom}` : `${inv.relation}.${inv.command}`}${inv.when ? ` — если ${celText(inv.when, cctx)}` : ''}`);
      }
      for (const ie of eachesOf(b)) {
        const hm = a.hasMany?.[ie.relation];
        const rel = { ...(a.relations ?? {}), ...(c.relations ?? {}) }[ie.relation] ?? (hm ? { aggregate: hm.aggregate } : undefined);
        const what = rel?.param ? `*${L(`${name}.${cn}.${rel.param}`, rel.param)}*` : hm ? `\`${L(`${name}.${ie.relation}`, ie.relation)}\`` : rel ? `\`${fieldL(name, rel.field)}\`` : ie.relation;
        parts.push(`для каждого из ${what}${ie.when ? `, где ${celText(ie.when, { ...cctx, item: rel?.aggregate })}` : ''}: ${rel ? `[${cmdL(rel.aggregate, ie.command)}](#${id(ie.command)})` : ie.command}`);
      }
      return parts;
    };
    const eventsOf = (b     ) => branchEmissions(name, b).map(x => evLink(x.event) + (x.created ? ' (о созданном)' : ''));
    if (!one) {
      li.push('**Варианты** (первый подходящий):\n' + c.branches.map((b     , i        ) =>
        `   ${i + 1}. ${b.when ? `если ${celText(b.when, cctx)}` : 'иначе'} → ${c.delete ? 'запись удаляется' : b.to ? `«${stateL(a, b.to)}»` : 'статус не меняется'}` + ([...branchText(b), ...(eventsOf(b).length ? [`события: ${eventsOf(b).join(', ')}`] : [])].map(x => '; ' + x).join('').replace(/^; /, ': '))).join('\n'));
    } else {
      const parts = branchText(bs[0]);
      if (parts.length) li.push(`**Меняет:** ${parts.join('; ')}.`);
      if (eventsOf(bs[0]).length) li.push(`**События:** ${eventsOf(bs[0]).join(', ')}.`);
    }
    // поля событий — структура explain (eventFieldSources): здесь только заданные выражением, по одному разу
    const evShown = new Set        ();
    const evSet = eventFieldSources(ir, name, cn).filter(f => f.source === 'expr' && !evShown.has(`${f.event}.${f.field}`) && !!evShown.add(`${f.event}.${f.field}`))
      .map(f => `${evLink(f.event)}: ${eventFieldLabel(ir, f.field)} = ${celText(f.expr , cctx)}`);
    if (evSet.length) li.push(`**В событии:** ${evSet.join('; ')}.`);
    // постусловия: что верно после команды — проверка реализации (и кода impl/), а не правило отказа
    const ens = commandEnsures(ir, name, cn);
    if (ens.length) li.push('**Гарантирует** (после команды; нарушение — ошибка реализации, всё откатывается)**:**\n' +
      ens.map(e => `   - ${e.id}: ${celText(e.expr, { ...cctx, ensures: true })}`).join('\n'));
    const agent = agentParams(c);
    if (agent.length) li.push(`**Пишет код агента** (impl): что команда делает с ${agent.map(p => `*${L(`${name}.${cn}.${p}`, p)}*`).join(', ')} — модель не описывает.`);

    const links = navigation ? linksOf(name, cn, c) : [];
    if (links.length) li.push('**Где это видно:**\n' + links.map(l => `   - ${l}`).join('\n'));

    const scs = byCommand.get(cn) ?? [];
    const ok = scs.filter(x => !('error' in x.sc.then)), bad = scs.filter(x => 'error' in x.sc.then);
    if (ok.length) li.push('**Примеры:** ' + ok.map(scLink).join(' · '));
    if (bad.length) li.push('**Отказы:** ' + bad.map(x => `${scLink(x)} (${errL((x.sc.then       ).error)})`).join(' · '));
    if (!scs.length) li.push('**Примеров нет.**');
    out.push(li.map(l => `- ${l}`).join('\n'), ...(tablesOf ? opTables(ir, `${name}.${cn}`, tablesOf) : []), ...examplesFor(name, cn));
  }

  // представления
  const views = Object.entries     (a.views ?? {});
  if (views.length) {
    section(name, 'views', 'Представления', ': ' + views.map(([vn]) => `[${cmdL(name, vn)}](#${id(vn)})`).join(' · '));
    out.push('Списки только для чтения: кто смотрит, что проверяется до выборки, какие записи показываются и в каком порядке.');
    for (const [vn, v] of views) {
      const d = describe(`${name}.${vn}`);
      out.push(heading(4, cmdL(name, vn), vn) + (d ? `\n\n${d}` : ''));
      const li           = [];
      li.push(`**Кто:** ${actorsText({ actors: v.actors })}${v.actors.every((x        ) => x === SYSTEM) ? ' (только изнутри, не по HTTP)' : ''}.`);
      const params = Object.entries     (v.params ?? {});
      { const pt = paramsText(`${name}.${vn}`, params); if (pt) li.push(pt); }
      const vguards = (v.guards ?? []).filter((g     ) => !g.param);
      if (vguards.length) li.push('**Проверки:**\n' + vguards.map((g     , i        ) =>
        `   ${i + 1}. ${celText(g.expr, { ir, agg: name, cmd: vn, view: true, guard: true })} — иначе ${errLink(g.error)}${evidence(name, vn, v.guards.indexOf(g))}`).join('\n'));
      const vctx         = { ir, agg: name, cmd: vn, view: true };
      li.push(`**Показывает:** ${v.single ? `один результат — по записи «${L(name, name)}»` : v.projection ? `по одному на каждый «${L(name, name)}»` : L(name, name).toLowerCase()}${v.filter ? `, где ${celText(v.filter, vctx)}` : ' — все'}${v.single ? '; такой записи нет — отказ «NotFound»' : ''}.`);
      if (v.projection) {
        const pm = v.projection.model;
        if (v.projection.call) li.push(`**Результат** (${L(pm, pm)}) считает код проекта (impl/): ${celText(v.projection.call, vctx)}\n` + Object.keys(ir.types[pm]).map(f => `   - ${L(`${pm}.${f}`, f)} \`${f}\``).join('\n'));
        else li.push(`**Состав** (${L(pm, pm)}):\n` + Object.entries        (v.projection.fields).map(([f, e]) =>
          `   - ${L(`${pm}.${f}`, f)} \`${f}\` ← ${celText(e, vctx, ir.types[pm][f])}`).join('\n'));
      }
      if (!v.single) li.push(`**Порядок:** ${[...v.order.map((o     ) => `\`${o.rel ? `${fieldL(name, o.rel.field)} → ${fieldL(o.rel.aggregate, o.rel.target)}` : fieldL(name, o.field)}\`${o.desc ? ' по убыванию' : ''}`), `\`${fieldL(name, 'id')}\``].join(', ')}.`);
      if (v.summary) {
        // ключи и итоги — как @project: строка результата ← что (поле, выражение над правилами и связями — текстом)
        const S = v.summary, rm = S.model;
        const what = (field         , expr         ) => (field ? `\`${fieldL(name, field)}\`` : celText(expr , vctx));
        const FN                         = { day: 'день', month: 'месяц', year: 'год', week: 'неделя (ISO)', quarter: 'квартал' };
        const TOT                         = { sum: 'сумма', min: 'наименьшее', max: 'наибольшее', avg: 'среднее', median: 'медиана' };
        li.push(`**Сводка** (${L(rm, rm)}) — группы:\n` + (S.keys.length ? S.keys.map((k     ) =>
          `   - ${L(`${rm}.${k.name}`, k.name)} \`${k.name}\` ← ${k.fn ? `${FN[k.fn]}: ` : ''}${what(k.field, k.expr)}`).join('\n') : '   - одна группа — все записи') +
          `\n\n   Итоги по группе:\n` + S.totals.map((t     ) => `   - ${L(`${rm}.${t.name}`, t.name)} \`${t.name}\` ← ` +
            (t.fn === 'count' ? (t.cond ? `сколько записей, где ${celText(t.cond, vctx)}` : 'сколько записей')
              : t.fn === 'avgWeighted' ? `среднее ${what(t.field, t.expr)}, взвешенное по ${celText(t.weight, vctx)}`
              : `${TOT[t.fn]} ${what(t.field, t.expr)}`)).join('\n'));
      }
      if (v.page) li.push(`**Страницами:** по ${v.page.size} (не больше ${v.page.max}), следующая — после последней записи.`);
      if (v.count) li.push('**Счётчик:** сколько записей подходит.');
      const scs = byCommand.get(vn) ?? [];
      const ok = scs.filter(x => !('error' in x.sc.then)), bad = scs.filter(x => 'error' in x.sc.then);
      if (ok.length) li.push('**Примеры:** ' + ok.map(scLink).join(' · '));
      if (bad.length) li.push('**Отказы:** ' + bad.map(x => `${scLink(x)} (${errL((x.sc.then       ).error)})`).join(' · '));
      if (!scs.length) li.push('**Примеров нет.**');
      out.push(li.map(l => `- ${l}`).join('\n'), ...examplesFor(name, vn));
    }
  }

  // инварианты
  if (a.invariants?.length) {
    section(name, 'invariants', 'Инварианты');
    out.push(['| Всегда верно | В коде |', '| --- | --- |', ...a.invariants.map((i     ) => `| ${cell(celText(i.expr, ctx))} | ${code(i.id)} |`)].join('\n'));
  }
  // справочник: поля и вычисляемые поля — после действий (D07b: сначала обзор, создание, схема и действия)
  // поля
  section(name, 'fields', 'Поля');
  const rows = Object.entries     (a.fields).filter(([f]) => f !== a.stateField)
    .map(([f, fd]) => {
      const u = (a.unique ?? []).find((x     ) => x.field === f);
      const extra = fd.number ? `, **номер** по шаблону \`${fd.number}\` — выдаётся при создании` : f === 'id' && a.externalId ? ', **внешний идентификатор** (UUID) — выдаётся при создании' : '';
      return `| ${fieldL(name, f)} | ${code(f)} | ${typeText(fd)}${extra}${u ? `, **уникально** (иначе ${errLink(u.error)})` : ''} | ${cell(describe(`${name}.${f}`))} |`;
    });
  out.push(['| Поле | В коде | Тип | Описание |', '| --- | --- | --- | --- |', ...rows].join('\n'));
  if (a.derived) {
    section(name, 'derived', 'Вычисляемые поля');
    out.push(['| Поле | В коде | Как считается |', '| --- | --- | --- |',
      ...Object.entries        (a.derived).map(([d, e]) => `| ${fieldL(name, d)} | ${code(d)} | ${cell(celText(e, ctx))} |`)].join('\n'));
  }
  out.push(toTop);
}
// общие разделы: номера после агрегатов, якоря прежние (#события, #ошибки, #перечисления)
const common = (anchorId        , title        , items                     = []) => {
  aggN++;
  toc.push(`- [${aggN}. ${title}](#${anchorId})` + (items.length ? ': ' + items.map(([l, n]) => `[${l}](#${id(n)})`).join(' · ') : ''));
  out.push(`<a id="${anchorId}"></a>\n\n## ${aggN}. ${title}`);
};

// события
const eventFieldL = (f        ) => eventFieldLabel(ir, f);
common('события', 'События', Object.keys(ir.events).map(e => [evL(e), e]));
const emitters = eventSources(ir);
for (const [e, fields] of Object.entries     (ir.events)) {
  out.push(heading(3, evL(e), e) + (describe(e) ? `\n\n${docs[e]}` : ''));
  out.push(`- **Поля:** ${Object.entries     (fields).map(([f, fd]) => `${eventFieldL(f)} — ${code(f)} (${typeText(fd)})`).join(', ')}.\n` +
    `- **Публикуют:** ${(emitters.get(e) ?? []).map(x => { const [an, cn] = x.split('.'); return `[${cmdL(an, cn)}](#${id(cn)})`; }).join(', ') || '—'}.` +
    (handlers.length ? `\n- **Обрабатывает:** ${handledBy(e).join('; ') || 'не указано'} (по списку \`handlers\` в \`profile.yaml\`; код инструменты не проверяют).` : ''));
}

// уведомления: кому и о чём сообщить (@notify), что снять (@unnotify)
if (hasNotify(ir)) {
  common('уведомления', 'Уведомления');
  // текст-шаблон: 'a' + x.y + 'b' -> «a{x.y}b»
  const tmpl = (expr        , ctx        )         => {
    let ast     ;
    try { ast = celParse(expr).ast; } catch { return code(expr); }
    const parts = (n     )        => (n.op === '+' ? [...parts(n.args[0]), ...parts(n.args[1])] : [n]);
    const ps = parts(ast);
    if (!ps.some(n => n.op === 'value' && typeof n.args === 'string') || ps.some(n => typeof n.start !== 'number')) return celText(expr, ctx);
    return '«' + ps.map(n => (n.op === 'value' && typeof n.args === 'string' ? n.args : `{${celText(expr.slice(n.start, n.end), ctx).replace(/\`/g, '')}}`)).join('') + '»';
  };
  out.push('Кому и о чём сообщить, когда произошло событие. Уведомление записывается вместе с изменениями команды (та же транзакция); ' +
    'значения — по состоянию после команды. Участник получает свои уведомления запросом `GET /notifications?after=<курсор>`.');
  // класс (@notify class): колонка, если он есть хотя бы у одного правила; название — @label значения перечисления
  const hasClass = ir.notify?.some((n     ) => n.class);
  const classL = (n     ) => (n.class ? (n.classEnum ? `«${L(`${n.classEnum}.${n.class}`, n.class)}»` : `«${n.class}»`) : '—');
  if (ir.notify?.length) out.push([`| Событие | Когда | Кому | Текст | Куда ведёт | Ключ |${hasClass ? ' Класс |' : ''}`, `| --- | --- | --- | --- | --- | --- |${hasClass ? ' --- |' : ''}`,
    ...ir.notify.map((n     ) => {
      const ctx         = { ir, agg: '', event: n.event };
      return `| ${evLink(n.event)} | ${cell(n.when ? celText(n.when, ctx) : 'всегда')} | ${cell(celText(n.to, ctx))} | ${cell(tmpl(n.text, ctx))} | ${cell(n.link ? tmpl(n.link, ctx) : '—')} | ${cell(n.key ? tmpl(n.key, ctx) : '—')} |${hasClass ? ` ${classL(n)} |` : ''}`;
    })].join('\n'));
  if (ir.unnotify?.length) out.push('**Снятие уведомлений** (получатель увидит, что уведомление снято):\n' + ir.unnotify.map((n     ) => {
    const ctx         = { ir, agg: '', event: n.event };
    return `- ${evLink(n.event)}${n.when ? `, если ${celText(n.when, ctx)}` : ''} — снимает уведомления с ключом ${tmpl(n.key, ctx)}.`;
  }).join('\n'));
  out.push(toTop);
}

// ошибки; без описания в модели — название первого сценария с этой ошибкой
common('ошибки', 'Ошибки');
const fromScenario = (err        ) => {
  for (const l of byCommand.values()) for (const x of l) if ((x.sc.then       ).error === err) return `*пример:* ${scLink(x)}`;
  return '';
};
const where = new Map                     ();
const add = (err        , at        ) => { const s = where.get(err) ?? new Set(); s.add(at); where.set(err, s); };
for (const [an, a] of Object.entries     (ir.aggregates))
  for (const [cn, c] of Object.entries     (a.commands)) {
    for (const e of Object.values        (c.forbidden ?? {})) add(e, `${an}.${cn}`);
    for (const g of c.guards ?? []) add(g.error, `${an}.${cn}`);
    for (const r of sharedRefusals(a, cn)) add(r.error, `${an}.${cn}`);
    if (c.delete?.inUse) add(c.delete.inUse, `${an}.${cn}`);
  }
for (const [an, a] of Object.entries     (ir.aggregates))
  for (const [vn, v] of Object.entries     (a.views ?? {}))
    for (const g of v.guards ?? []) add(g.error, `${an}.${vn}`);
out.push(['| Ошибка | В коде | Описание | Где |', '| --- | --- | --- | --- |',
  ...ir.errors.map((e        ) => `| <a id="${id(e)}"></a>${errL(e)} | ${code(e)} | ${cell(describe(e) || fromScenario(e))} | ` +
    `${[...(where.get(e) ?? [])].map(x => { const [an, cn] = x.split('.'); return `[${cmdL(an, cn)}](#${id(cn)})`; }).join(', ')} |`)].join('\n'));

// перечисления
common('перечисления', 'Перечисления', Object.keys(ir.enums).map(en => [L(en, en), en]));
for (const [en, vals] of Object.entries          (ir.enums)) {
  out.push(heading(3, L(en, en), en) + (describe(en) ? `\n\n${docs[en]}` : ''));
  out.push(vals.map(v => `- «${L(`${en}.${v}`, v)}» — ${code(v)}` + (docs[`${en}.${v}`] ? `: ${docs[`${en}.${v}`]}` : '')).join('\n'));
}

out.push(toTop);
out.splice(TOC_AT, 0, '<a id="содержание"></a>\n\n## Содержание', toc.join('\n'));
return { text: out.join('\n\n') + '\n', missing, noLabel };
}

if (import.meta.main) {
shortInputErrors();
const { text, missing, noLabel } = modelMarkdown(loadIR('out/model.ir.json'), loadProfile());
writeFileSync('out/model.md', text);
const noDoc = missing.filter(k => !k.includes('.') || /^[A-Z]\w*\.[A-Z]/.test(k));   // агрегаты, команды, события, ошибки, enum
console.log('Записано: out/model.md' +
  (noDoc.length ? `  (без описания: ${noDoc.length} — ${noDoc.join(', ')})` : '') +
  (noLabel.size ? `  (без названия @label: ${noLabel.size} — ${[...noLabel].join(', ')})` : ''));
}

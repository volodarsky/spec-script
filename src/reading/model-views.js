// Схемы model.html и schema.html без сети (1.9.0, D08b): строятся при генерации из тех же структур, что Markdown —
// граф статусов (status.ts) и реляционная модель (rel.ts). В Markdown остаётся Mermaid из тех же рёбер; в HTML вместо
// него — автомат агрегата и схема таблиц. Без CDN, без
// случайных id и измерения шрифтов: порядок — как в модели, id — с префиксом документа и сущности.
// Блок Mermaid помечается первой строкой-комментарием: %% specscript:status <Агрегат> или %% specscript:er.

import { Marked } from 'marked';
                                    
import { labelOf } from '../labels.js';
import { celText } from '../cel-text.js';
import { statusGraph } from './status.js';
import { machine, keptAt, MACHINE_CSS } from './machine.js';
import { branchEmissions } from '../events.js';
                                              
                                     
import { siteAddresses } from '../addresses.js';
import { physical } from './catalog.js';
import { schemaSQL } from '../ddl.js';
import { schemaObjects } from '../schema-objects.js';
import { columnUses,                } from './column-uses.js';
import { erMap, ER_CSS } from './er-map.js';
import { storageNavigation } from './navigation.js';
import { creationAddress, edgeAddress, scenarioCount,                                    } from './transitions.js';
import { layerRows, layersOf, links, pickLayer, proofTable, STAGE,                                         } from './execution.js';
import { scAnchor } from '../scenario-names.js';
                                               
import { scenarioPaths,                   } from './paths.js';

const esc = (s        ) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const safe = (s        ) => s.replace(/[^a-zA-Z0-9_-]+/g, '-');
const inline = new Marked({ gfm: true });
// условие — текст celText (Markdown со ссылками на правила этой же страницы)
const cond = (md        ) => inline.parseInline(md)          ;

export const MARK_STATUS = '%% specscript:status ';

// Условия появления записи (R65): условие ветки и creates.when — в контексте ИСТОЧНИКА (агрегат и команда, которые
// создают запись), иначе подписи полей и ссылки на правила брались бы у создаваемого агрегата. Ветка без условия
// после других — «иначе». Один текст для model.md (render-model.ts) и схемы статусов.
export function creationConditions(ir    , c                                                                            , text = celText)           {
  const ctx = { ir, agg: c.aggregate, cmd: c.command };
  return [c.when ? text(c.when, ctx) : ir.aggregates[c.aggregate].commands[c.command].branches.length > 1 ? 'иначе' : '',
    c.createWhen ? text(c.createWhen, ctx) : ''].filter(Boolean);
}
export const MARK_ER = '%% specscript:er';

// Подтверждённые примеры ветки (1.27): сценарии и шаги, в которых симулятор прошёл именно по ней; роль — та, что
// участвовала в примере (у вложенного вызова — «вложенный вызов» и роль команды сценария отдельно).
export function witnessesHtml(ir    , ix                 , ws           )         {
  if (!ws.length) return '<div class="witness"><p class="none">Нет подтверждённого примера</p></div>';
  const role = (w         ) => w.role ? labelOf(ir, 'Actor.' + w.role, w.role)
    : `вложенный вызов${w.initiator ? ` (инициатор — ${labelOf(ir, 'Actor.' + w.initiator, w.initiator)})` : ''}`;
  const roles = [...new Set(ws.map(role))];
  const scenarios = [...new Set(ws.map(w => w.scenario))];
  const items = scenarios.map(id => {
    const own = ws.filter(w => w.scenario === id), url = 'scenarios.html#' + scAnchor(id);
    const steps = own.filter(w => w.step).map(w => `<a href="${esc(url)}.${w.step}">шаг ${w.step}</a> — ${esc(role(w))}`);
    const whole = own.filter(w => !w.step).map(w => esc(role(w)));
    return `<li><a href="${esc(url)}">${esc(ix.title(id))}</a>${[...whole, ...steps].length ? ': ' + [...whole, ...steps].join('; ') : ''}</li>`;
  });
  const n = scenarioCount(ws);
  return `<div class="witness"><p>Подтверждено сценариями · ${n}${ws.length > n ? `, шагов и вызовов — ${ws.length}` : ''}</p>` +
    `<p>Роли в примерах — ${esc(roles.join(', '))}</p><ul>${items.join('')}</ul></div>`;
}

// граф статусов агрегата: как появляется запись, затем переходы по исходному статусу (раскрываются по одному).
// index — свидетельства из прогона сценариев текущего проекта; нет — данных нет (старый снимок), а не «0 подтверждено».
// reach — выводы анализа (analyze-model.ts): ветка, исключённая как невозможная, отмечается в своей карточке
export function statusHtml(ir    , agg        , pages                 = [], index                  , reach        , ran            )         {
  const g = statusGraph(ir, agg), a      = ir.aggregates[agg];
  const st = (s        ) => labelOf(ir, `${a.fields[a.stateField].enum}.${s}`, s);
  const cmd = (owner        , c        ) => (owner === agg ? labelOf(ir, `${owner}.${c}`, c) : `${labelOf(ir, owner, owner)}: ${labelOf(ir, `${owner}.${c}`, c)}`);
  const when = (owner        , c        , w         , extra         ) => {
    const parts = creationConditions(ir, { aggregate: owner, command: c, when: w, createWhen: extra });
    return parts.length ? `<p class="note">${parts.map(x => (x === 'иначе' ? 'Иначе' : `Если ${cond(x)}`)).join('; ')}</p>` : '';
  };
  const prefix = 'fsm-' + safe(agg);
  // свидетельства по адресу карточки: fsm-…-edge-N и fsm-…-create-N
  const witnessed = new Map                   ();
  if (index) {
    g.creation.forEach((c, i) => witnessed.set(`${prefix}-create-${i}`, index.creation(agg, c)));
    g.edges.forEach((e, i) => witnessed.set(`${prefix}-edge-${i}`, index.edge(agg, e)));
  }
  // исполнение на слоях (render --matrix) — по тому же адресу карточки
  const live = ran && !ran.stale && ran.layers.length ? ran : undefined, seen = new Map                ();
  if (live) {
    g.creation.forEach((c, i) => seen.set(`${prefix}-create-${i}`, live.branch(creationAddress(agg, c))));
    g.edges.forEach((e, i) => seen.set(`${prefix}-edge-${i}`, live.branch(edgeAddress(agg, e))));
  }
  // at, next — статусы кодами: по ним и по команде, роли, примерам фильтрует страница (reader.ts)
  const ops = new Map                (), actors = new Map                ();
  const lane = (id        , from        , owner        , c        , to        , branch        , note        , at        , next        ) => {
    const label = `${from} → ${cmd(owner, c)} → ${to}`;
    const op = ir.aggregates[owner].commands[c];
    const roles = (op.actors ?? []).map((r        ) => labelOf(ir, 'Actor.' + r, r));
    ops.set(`${owner}.${c}`, cmd(owner, c));
    (op.actors ?? []).forEach((r        , i        ) => actors.set(r, roles[i]));
    const events = branchEmissions(owner, op.branches[branch]).map(e => labelOf(ir, e.event, e.event));
    const examples = pages.filter(p => p.key === owner + '.' + c && !p.error);
    const variant = op.branches.length > 1 ? `<p class="note variant">Ветка ${branch + 1} из ${op.branches.length}</p>` : '';
    const ex = owner === agg ? reach?.excluded.find(x => x.command === c && x.branch === branch) : undefined;
    const proof = ex ? `<p class="note">Анализ: ${ex.kind === 'shadowed' ? `ветка всегда перекрыта ${ex.blockers.length > 1 ? 'ветками' : 'веткой'} ${ex.blockers.map(j => j + 1).join(', ')}` : 'ветка невозможна с учётом проверок'} — в графе анализа её нет.</p>` : '';
    const facts = `data-from="${esc(at)}" data-to="${esc(next)}" data-op="${esc(`${owner}.${c}`)}" data-roles="${esc((op.actors ?? []).join(' '))}"${index && !witnessed.get(id)?.length ? ' data-none' : ''}`;
    return `<figure class="lane" id="${id}" ${facts} tabindex="-1"><figcaption><a href="#${c.toLowerCase()}">${esc(label)}</a></figcaption>${note}${variant}${proof}` +
      (roles.length ? `<p>${index ? 'Кто может выполнить' : 'Кто выполняет'} — ${esc(roles.join(', '))}</p>` : '') +
      (events.length ? `<p>События — ${esc(events.join(', '))}</p>` : '') +
      (index ? witnessesHtml(ir, index, witnessed.get(id) ?? []) : '') +
      (live ? proofTable(live, seen.get(id) , 'переход состоялся') : '') +
      (examples.length ? `<details><summary>${index ? 'Все примеры команды, любые ветки и статусы' : 'Примеры команды'} · ${examples.length}</summary><ul>${examples.map(p => `<li><a href="scenarios.html#${esc(p.anchor)}">${esc(p.title)}</a></li>`).join('')}</ul></details>` : '') +
      '</figure>';
  };
  const covered = index ? (target        ) => !!witnessed.get(target)?.length : undefined;
  const o           = ['<div class="states">', machine(g, prefix, st, cmd, covered, live && (t => layersOf(seen.get(t) , 'bad').length ? 'bad' : layersOf(seen.get(t) , 'done').length ? 'done' : undefined)),
    '<p class="note">Выберите действие на схеме, чтобы увидеть условия перехода.' +
      (index ? ' Под действием — сколько вариантов этой стрелки (веток и команд) подтверждено сценариями: «подтверждено 1 из 3» — пример есть у одного из трёх; стрелка без примеров обведена пунктиром.' : '') + '</p>',
    '<details class="from"><summary>Как появляется запись</summary>'];
  if (!g.creation.length) o.push(`<p class="note">Команд создания нет; объявленный начальный статус — «${esc(st(g.initial))}».</p>`);
  for (const [i, c] of g.creation.entries()) o.push(lane(`${prefix}-create-${i}`, 'Новая запись', c.aggregate, c.command, st(c.to), c.branch, when(c.aggregate, c.command, c.when, c.createWhen), '@start', c.to));
  o.push('</details>');
  if (!g.edges.length) o.push('<p class="note">Переходов нет: статус не меняется.</p>');
  for (const s of g.statuses) {
    const out = g.edges.filter(e => e.from === s);
    const kept = keptAt(g, s);
    const terminal = g.terminal.includes(s);
    if (!out.length && !kept.length && !terminal) continue;
    o.push(`<details class="from"><summary>Из статуса «${esc(st(s))}»${terminal ? ' — конечный' : ''} <span class="note">${out.length ? `переходов: ${out.length}` : 'переходов нет'}</span></summary>`);
    for (const e of out) o.push(lane(`${prefix}-edge-${g.edges.indexOf(e)}`, st(s), agg, e.command, e.to === s ? `${st(s)} (тот же)` : st(e.to), e.branch, when(agg, e.command, e.when), s, e.to));
    if (kept.length) o.push(`<p id="${prefix}-keep-${g.statuses.indexOf(s)}" class="note">Статус не меняют: ${kept.map(c => `<a href="#${c.toLowerCase()}">${esc(cmd(agg, c))}</a>`).join(', ')}.</p>`);
    o.push('</details>');
  }
  if (live) { o.splice(1, 0, pickLayer(live)); o.push(attemptsHtml(live)); }
  // пути сценариев с шагами: текст — всегда, подсветка на схеме — фильтром «Путь сценария»
  const hits = new Map                  ();
  for (const [id, ws] of witnessed) for (const w of ws) if (w.step) hits.set(`${w.scenario}|${w.step}`, [...hits.get(`${w.scenario}|${w.step}`) ?? [], id]);
  const paths = index ? scenarioPaths(agg, index.acts, index.files, hits) : [];
  if (paths.length) o.push(`<details class="paths"><summary>Пути сценариев с шагами · ${paths.length}</summary>${paths.map(p => pathHtml(p)).join('')}</details>`);
  o.push('</div>');
  // фильтры работают только со скриптом: без него панель скрыта, а схема и текст — целиком
  const select = (name        , label        , options                            ) => { const list = [...options];
    return list.length ? `<label>${label} <select data-filter="${name}"><option value="">любой</option>${list.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label>` : ''; };
  if (g.edges.length + g.creation.length > 1) o.splice(1, 0, `<div class="fsm-filter map-tools" role="group" aria-label="Фильтры схемы" hidden>` +
    select('status', 'Статус и соседи', g.statuses.map(s => [s, st(s)])) + select('role', 'Участник', actors) + select('op', 'Переход', ops) +
    (index ? '<label><input type="checkbox" data-filter="none"> Без примера</label>' : '') +
    select('path', 'Путь сценария', paths.map(p => [p.scenario, p.title])) + '<button type="button">Сбросить</button><output></output></div>');
  return o.join('\n');

  // сводка по слоям и попытки, после которых статус прежний: отказ — не переход, стрелку он не отмечает
  function attemptsHtml(x           )         {
    const all = x.attempts(agg), lanes = [...seen.values()], own = (l        , xs        , state               ) => xs.some(s => s.layer === l && s.state === state);
    const adr = siteAddresses(ir), of = (l        , xs           ) => xs.length ? `${n(l, xs)} из ${xs.length}` : '—';
    const n = (l        , xs           ) => xs.filter(a => own(l, a.seen, 'done')).length, stage = (a         ) => a.error ? a.stage  : undefined;
    const rows = x.layers.map(l => { const done = lanes.filter(s => own(l.layer, s, 'done')).length, bad = lanes.filter(s => own(l.layer, s, 'bad')).length;
      return `<tr data-layer="${esc(l.layer)}"><th>${esc(l.name)}</th><td>${done} из ${lanes.length}</td><td>${bad || '—'}</td><td>${of(l.layer, all.filter(a => stage(a) && stage(a) !== 'early'))}</td><td>${of(l.layer, all.filter(a => stage(a) === 'early'))}</td></tr>`; });
    const items = all.map(a => { const c = a.command.split('.')[1], rule = a.check ? ` <code>${esc(adr.get(a.check) ?? a.check)}</code>` : '';
      return `<figure class="lane"><figcaption><a href="#${c.toLowerCase()}">${esc(cmd(agg, c))}</a>${a.from ? ` из «${esc(st(a.from))}»` : ''}: ${a.error ? `отказ «${esc(labelOf(ir, a.error, a.error))}»` : 'выполнено, статус прежний'}</figcaption>` +
        (a.error ? `<p class="note">Остановлено: ${STAGE[a.stage ]}${rule}</p>` : '') + `<div class="proof"><table>${layerRows(x, a.seen, a.error ? 'отказ подтверждён' : 'выполнено')}</table></div></figure>`; });
    return `<div class="proof-all"><table><thead><tr><th>Прогоны</th><th>Переходов и созданий исполнено</th><th>Не прошли</th><th>Отказов по правилам</th><th>Остановлено раньше правил</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` +
      (items.length ? `<details class="attempts"><summary>Без смены статуса и отказы · ${items.length}</summary>${items.join('')}</details>` : '');
  }
  function pathHtml(p              )         {
    const url = 'scenarios.html#' + scAnchor(p.scenario);
    return `<div data-path="${esc(p.scenario)}"><p><a href="${esc(url)}">${esc(p.title)}</a></p><ol>${p.steps.map(x => {
      const [owner, c] = x.command.split('.');
      const what = x.error ? `<span class="refusal">отказ «${esc(labelOf(ir, x.error, x.error))}»</span>`
        : x.targets.length ? x.targets.map(id => { const c = id.includes('-create-') ? g.creation[Number(id.split('-').pop())] : undefined, e = c ? undefined : g.edges[Number(id.split('-').pop())];
          return `<a href="#${id}">${esc(`${c ? 'новая запись' : st(e .from)} → ${st((c ?? e) .to)}`)}</a>`; }).join(', ')
        : 'статус не меняется';
      return `<li value="${x.step}" data-step="${x.step}"${x.from ? ` data-at="${esc(x.from)}"` : ''}${x.targets.length ? ` data-targets="${x.targets.join(' ')}"` : ''}${x.error ? ' data-refused' : ''}>` +
        `<a href="${esc(url)}.${x.step}">${esc(cmd(owner, c))}</a>${x.from ? ` из «${esc(st(x.from))}»` : ''}: ${what}</li>`;
    }).join('')}</ol></div>`;
  }
}

// Для Mermaid и HTML источник один — физические ограничения PostgreSQL.
export const erTables = (rel     ) => physical(rel).tables;
                                                       

export function erEdges(rel     , L       ) {
  return physical(rel).edges.map(e => {
    const t = rel.tables.find(t => t.name === e.child && t.parentColumn === e.field);
    const label = t?.role === 'list' ? L(`${t.aggregate}.${t.field}`, t.field ) :
      t?.role === 'member' ? 'члены' : t?.role === 'memberRole' ? 'роли' : e.field;
    return { ...e, label };
  });
}

// ir — чтобы показать запросы таблицы и кто использует колонки; без него — только физическая схема
export function erHtml(rel     , L       , ir     , ran            )         {
  const live = ran && !ran.stale && ran.layers.length ? ran : undefined;
  const { tables, edges } = physical(rel);
  const { ownersOf } = storageNavigation(rel, L);
  const title = (name        ) => {
    const t = rel.tables.find(t => !t.hosted && t.name === name);
    if (!t) return 'Служебная';
    if (t.role === 'list' && t.field) return L(t.aggregate + '.' + t.field, t.field);
    const extra = t.role === 'member' ? ' · члены' : t.role === 'memberRole' ? ' · роли' : t.role === 'part' ? ' · часть' : '';
    return L(t.aggregate, t.aggregate) + extra;
  };
  const objects = schemaObjects(schemaSQL({ ...rel, sql: undefined }));
  const uses = ir ? columnUses(ir, rel) : new Map                   ();
  const op = (key        ) => { const [a, n] = key.split('.');
    return `<a href="model.html#${esc(n === 'read' ? `read-${a.toLowerCase()}` : n.toLowerCase())}">${esc(n === 'read' ? `${L(a, a)} по id` : L(key, n))}</a>`; };
  const rule = (key        ) => { const [a, n] = key.split('.'); return n.includes(':') ? `<code>${esc(n.slice(n.indexOf(':') + 1))}</code>` : `«${esc(L(key, n))}» (${esc(L(a, a))})`; };
  const usedBy = (u                       ) => {
    if (!u) return '';
    const rows = ([['записывают', u.writes.map(op)], ['читают команды', u.reads.map(op)], ['отбор, порядок и расчёт запросов', u.queries.map(op)], ['правила и вычисляемые поля', u.rules.map(rule)]]         ).filter(([, xs]) => xs.length);
    return rows.length ? `<details class="er-uses"><summary>Кто использует</summary>${rows.map(([t, xs]) => `<p>${t}: ${xs.join(', ')}</p>`).join('')}</details>` : ' <span class="note">в командах, отборе и правилах не участвует</span>';
  };
  const queries = (name        ) => ir ? [...new Set(rel.tables.filter(t => t.name === name).map(t => t.aggregate))].flatMap(a => [
    ...(ir.aggregates[a] && !(ir.aggregates[a]       ).read?.none ? [`${a}.read`] : []),   // по id читается всё, кроме запрещённого
    ...Object.keys(ir.aggregates[a]?.views ?? {}).map(v => `${a}.${v}`)]) : [];
  const cards = tables.map(({ table: t, columns, primary, unique }) => {
    const extra = [...objects.get(t.name) ?? []], asked = queries(t.name);
    const from = edges.filter(e => e.parent === t.name);
    const owners = ownersOf(t.name, 'model.html');
    const target = t.name === rel.notificationsTable ? 'notifications' : t.name;
    return `<section class="er-t" id="er-${esc(t.name)}"><h5><a href="#t-${esc(target)}"><code>${esc(t.name)}</code></a></h5>` +
      (owners ? `<p class="er-owners">${inline.parseInline(owners)}</p>` : '') +
      `<p>PK · ${esc(primary.join(', '))}</p>` +
      unique.map(u => `<p>UNIQUE · ${esc(u.join(', '))}</p>`).join('') +
      (extra.length ? `<details class="er-extra"><summary>Индексы и проверки · ${extra.length}</summary>${extra.map(([k, d]) => `<p>${esc(k)} · <code>${esc(d)}</code></p>`).join('')}</details>` : '') +
      (asked.length ? `<p>Запросы — ${asked.map(op).join(', ')}</p>` : '') +
      `<ul>${columns.map(c => `<li id="erc-${esc(t.name)}-${esc(c.name)}"><code>${esc(c.name)}</code> <span class="note">${esc(c.type)}${c.optional ? ' NULL' : ''}</span>` +
        (c.key ? ` <b>${c.key}</b>` : '') +
        (c.ref ? ` → <a href="#er-${esc(c.ref)}">${esc(c.ref)}.${esc(c.target )}</a>` : '') + usedBy(uses.get(`${t.name}.${c.name}`)) + (live ? columnRun(live, t.name, c.name) : '') + '</li>').join('')}</ul>` +
      (from.length ? `<p class="note">На неё ссылаются — ${from.map(e => `<a href="#er-${esc(e.child)}">${esc(e.child)}.${esc(e.field)}</a>`).join(', ')}</p>` : '') +
      (live ? tableRun(live, t.name) : '') +
      '<a href="#er-map">К схеме ↑</a></section>';
  });
  return (live ? pickLayer(live) : '') + erMap(tables, edges, title, live && ((table, column) => layersOf(live.table(table)?.columns.get(column)?.seen ?? [], 'done'))) +
    `<details class="er-list"><summary>Таблицы, поля и ключи списком · ${cards.length}</summary>${ir ? '<p class="note">«Кто использует» — команды, отбор и расчёт запросов, правила. Чтение по id и списки отдают запись целиком, поэтому у колонок они не перечислены. Код вне модели сюда не входит.</p>' : ''}<div class="er">${cards.join('\n')}</div></details>`;
}

// колонка: новое значение поля видели прогоны (сравнение записей до и после); нет — так и сказано
function columnRun(x           , table        , column        )         {
  const c = x.table(table)?.columns.get(column);
  if (!c) return '<span class="er-run">прогоны: нет данных</span>';
  return x.layers.map(l => { const own = c.seen.filter(s => s.layer === l.layer);
    return `<span class="er-run" data-layer="${esc(l.layer)}">${esc(l.name)}: ${own.length ? `новое значение ${esc(c.field)} — ${links(x, own)}` : 'нет данных'}</span>`; }).join('');
}
// таблица: изменённые записи, выполненный SQL и отказ ограничения — порознь, с источником
function tableRun(x           , table        )         {
  const t = x.table(table);
  if (!t) return '<div class="proof"><p>Прогоны таблицу не меняли: нет данных.</p></div>';
  const group = (map                     , l        ) => [...map].flatMap(([k, seen]) => { const own = seen.filter(s => s.layer === l); return own.length ? [`${esc(k)} — ${links(x, own)}`] : []; });
  const rows = x.layers.map(l => { const line = (name        , xs          ) => xs.length ? `<p><span class="note">${name}:</span> ${xs.join('; ')}</p>` : '';
    const text = line('Записи (сравнение до и после)', group(t.records, l.layer)) + line('SQL закреплён (трасса сервера)', group(t.sql, l.layer)) + line('SQL откатан (трасса сервера)', group(t.undone, l.layer)) + line('Отказало ограничение базы', group(t.refused, l.layer));
    return `<tr data-layer="${esc(l.layer)}"><th>${esc(l.name)}</th><td>${text || 'нет данных'}</td></tr>`; });
  return `<details class="proof"><summary>Исполнение</summary><table>${rows.join('')}</table><p class="note">Остальные ограничения и индексы таблицы: нет данных.</p></details>`;
}
export const MODEL_CSS = MACHINE_CSS + ER_CSS + `
:is(#model-contexts,#model-namespaces)+ul{list-style:none;padding:0;display:grid;gap:8px;max-width:none}
:is(#model-contexts,#model-namespaces)+ul li{margin:0}
:is(#model-contexts,#model-namespaces)+ul>li{display:grid;grid-template-columns:minmax(7em,18%) 1fr;gap:12px;padding:10px 14px;border:1px solid var(--book-line);border-radius:8px;overflow-wrap:anywhere}
:is(#model-contexts,#model-namespaces)+ul ul{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:4px 16px}
@media(max-width:600px){:is(#model-contexts,#model-namespaces)+ul>li{grid-template-columns:1fr;gap:4px}}
.states h5,.er-t h5{margin:14px 0 6px;font-size:14px}.states details.from{margin:6px 0;border:1px solid var(--book-line);border-radius:8px;padding:6px 10px}
.states summary{cursor:pointer}.lane{margin:8px 0}.lane figcaption a{color:inherit}
.er{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:10px;margin:12px 0}.er-t{border:1px solid var(--book-line);border-radius:8px;padding:8px 10px}
.er-t details{font-size:13px;margin:4px 0}.er-t details p{margin:4px 0 0}.er-t li:target{background:var(--book-cur)}.er-t h5{margin:0 0 6px}.er-t ul{margin:0;padding-left:16px;font-size:13px}.er-t p{margin:6px 0 0;font-size:13px}.er-t:target{outline:2px solid var(--book-link, #3b82f6)}
`;

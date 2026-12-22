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
                                              
                                     
import { physical } from './catalog.js';
import { erMap, ER_CSS } from './er-map.js';
import { storageNavigation } from './navigation.js';

const esc = (s        ) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const safe = (s        ) => s.replace(/[^a-zA-Z0-9_-]+/g, '-');
const inline = new Marked({ gfm: true });
// условие — текст celText (Markdown со ссылками на правила этой же страницы)
const cond = (md        ) => inline.parseInline(md)          ;

export const MARK_STATUS = '%% specscript:status ';

// Условия появления записи (R65): условие ветки и creates.when — в контексте ИСТОЧНИКА (агрегат и команда, которые
// создают запись), иначе подписи полей и ссылки на правила брались бы у создаваемого агрегата. Ветка без условия
// после других — «иначе». Один текст для model.md (render-model.ts) и схемы статусов.
export function creationConditions(ir    , c                                                                            )           {
  const ctx = { ir, agg: c.aggregate, cmd: c.command };
  return [c.when ? celText(c.when, ctx) : ir.aggregates[c.aggregate].commands[c.command].branches.length > 1 ? 'иначе' : '',
    c.createWhen ? celText(c.createWhen, ctx) : ''].filter(Boolean);
}
export const MARK_ER = '%% specscript:er';

// граф статусов агрегата: как появляется запись, затем переходы по исходному статусу (раскрываются по одному)
export function statusHtml(ir    , agg        , pages                 = [])         {
  const g = statusGraph(ir, agg), a      = ir.aggregates[agg];
  const st = (s        ) => labelOf(ir, `${a.fields[a.stateField].enum}.${s}`, s);
  const cmd = (owner        , c        ) => (owner === agg ? labelOf(ir, `${owner}.${c}`, c) : `${labelOf(ir, owner, owner)}: ${labelOf(ir, `${owner}.${c}`, c)}`);
  const when = (owner        , c        , w         , extra         ) => {
    const parts = creationConditions(ir, { aggregate: owner, command: c, when: w, createWhen: extra });
    return parts.length ? `<p class="note">${parts.map(x => (x === 'иначе' ? 'Иначе' : `Если ${cond(x)}`)).join('; ')}</p>` : '';
  };
  const prefix = 'fsm-' + safe(agg);
  const lane = (id        , from        , owner        , c        , to        , branch        , note        ) => {
    const label = `${from} → ${cmd(owner, c)} → ${to}`;
    const op = ir.aggregates[owner].commands[c];
    const roles = (op.actors ?? []).map((r        ) => labelOf(ir, 'Actor.' + r, r));
    const events = branchEmissions(owner, op.branches[branch]).map(e => labelOf(ir, e.event, e.event));
    const examples = pages.filter(p => p.key === owner + '.' + c && !p.error);
    return `<figure class="lane" id="${id}" tabindex="-1"><figcaption><a href="#${c.toLowerCase()}">${esc(label)}</a></figcaption>${note}` +
      (roles.length ? `<p>Кто выполняет — ${esc(roles.join(', '))}</p>` : '') +
      (events.length ? `<p>События — ${esc(events.join(', '))}</p>` : '') +
      (examples.length ? `<details><summary>Примеры команды · ${examples.length}</summary><ul>${examples.map(p => `<li><a href="scenarios.html#${esc(p.anchor)}">${esc(p.title)}</a></li>`).join('')}</ul></details>` : '') +
      '</figure>';
  };
  const o           = ['<div class="states">', machine(g, prefix, st, cmd),
    '<p class="note">Выберите действие на схеме, чтобы увидеть условия перехода.</p>',
    '<details class="from"><summary>Как появляется запись</summary>'];
  if (!g.creation.length) o.push(`<p class="note">Команд создания нет; объявленный начальный статус — «${esc(st(g.initial))}».</p>`);
  for (const [i, c] of g.creation.entries()) o.push(lane(`${prefix}-create-${i}`, 'Новая запись', c.aggregate, c.command, st(c.to), c.branch, when(c.aggregate, c.command, c.when, c.createWhen)));
  o.push('</details>');
  if (!g.edges.length) o.push('<p class="note">Переходов нет: статус не меняется.</p>');
  for (const s of g.statuses) {
    const out = g.edges.filter(e => e.from === s);
    const kept = keptAt(g, s);
    const terminal = g.terminal.includes(s);
    if (!out.length && !kept.length && !terminal) continue;
    o.push(`<details class="from"><summary>Из статуса «${esc(st(s))}»${terminal ? ' — конечный' : ''} <span class="note">${out.length ? `переходов: ${out.length}` : 'переходов нет'}</span></summary>`);
    for (const e of out) o.push(lane(`${prefix}-edge-${g.edges.indexOf(e)}`, st(s), agg, e.command, e.to === s ? `${st(s)} (тот же)` : st(e.to), e.branch, when(agg, e.command, e.when)));
    if (kept.length) o.push(`<p id="${prefix}-keep-${g.statuses.indexOf(s)}" class="note">Статус не меняют: ${kept.map(c => `<a href="#${c.toLowerCase()}">${esc(cmd(agg, c))}</a>`).join(', ')}.</p>`);
    o.push('</details>');
  }
  o.push('</div>');
  return o.join('\n');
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

export function erHtml(rel     , L       )         {
  const { tables, edges } = physical(rel);
  const { ownersOf } = storageNavigation(rel, L);
  const title = (name        ) => {
    const t = rel.tables.find(t => !t.hosted && t.name === name);
    if (!t) return 'Служебная';
    if (t.role === 'list' && t.field) return L(t.aggregate + '.' + t.field, t.field);
    const extra = t.role === 'member' ? ' · члены' : t.role === 'memberRole' ? ' · роли' : t.role === 'part' ? ' · часть' : '';
    return L(t.aggregate, t.aggregate) + extra;
  };
  const cards = tables.map(({ table: t, columns, primary, unique }) => {
    const from = edges.filter(e => e.parent === t.name);
    const owners = ownersOf(t.name, 'model.html');
    const target = t.name === rel.notificationsTable ? 'notifications' : t.name;
    return `<section class="er-t" id="er-${esc(t.name)}"><h5><a href="#t-${esc(target)}"><code>${esc(t.name)}</code></a></h5>` +
      (owners ? `<p class="er-owners">${inline.parseInline(owners)}</p>` : '') +
      `<p>PK · ${esc(primary.join(', '))}</p>` +
      unique.map(u => `<p>UNIQUE · ${esc(u.join(', '))}</p>`).join('') +
      `<ul>${columns.map(c => `<li><code>${esc(c.name)}</code> <span class="note">${esc(c.type)}${c.optional ? ' NULL' : ''}</span>` +
        (c.key ? ` <b>${c.key}</b>` : '') +
        (c.ref ? ` → <a href="#er-${esc(c.ref)}">${esc(c.ref)}.${esc(c.target )}</a>` : '') + '</li>').join('')}</ul>` +
      (from.length ? `<p class="note">На неё ссылаются — ${from.map(e => `<a href="#er-${esc(e.child)}">${esc(e.child)}.${esc(e.field)}</a>`).join(', ')}</p>` : '') +
      '<a href="#er-map">К схеме ↑</a></section>';
  });
  return erMap(tables, edges, title) +
    `<details class="er-list"><summary>Таблицы, поля и ключи списком · ${cards.length}</summary><div class="er">${cards.join('\n')}</div></details>`;
}

export const MODEL_CSS = MACHINE_CSS + ER_CSS + `
:is(#model-contexts,#model-namespaces)+ul{list-style:none;padding:0;display:grid;gap:8px;max-width:none}
:is(#model-contexts,#model-namespaces)+ul li{margin:0}
:is(#model-contexts,#model-namespaces)+ul>li{display:grid;grid-template-columns:minmax(7em,18%) 1fr;gap:12px;padding:10px 14px;border:1px solid var(--line);border-radius:8px;overflow-wrap:anywhere}
:is(#model-contexts,#model-namespaces)+ul ul{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:4px 16px}
@media(max-width:600px){:is(#model-contexts,#model-namespaces)+ul>li{grid-template-columns:1fr;gap:4px}}
.states h5,.er-t h5{margin:14px 0 6px;font-size:14px}.states details.from{margin:6px 0;border:1px solid var(--line);border-radius:8px;padding:6px 10px}
.states summary{cursor:pointer}.lane{margin:8px 0}.lane figcaption a{color:inherit}
.er{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:10px;margin:12px 0}.er-t{border:1px solid var(--line);border-radius:8px;padding:8px 10px}
.er-t h5{margin:0 0 6px}.er-t ul{margin:0;padding-left:16px;font-size:13px}.er-t p{margin:6px 0 0;font-size:13px}.er-t:target{outline:2px solid var(--accent, #3b82f6)}
`;

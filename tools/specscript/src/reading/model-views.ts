// Схемы model.html и schema.html без сети (1.9.0, D08b): строятся при генерации из тех же структур, что Markdown —
// граф статусов (status.ts) и реляционная модель (rel.ts). В Markdown остаётся Mermaid из тех же рёбер; в HTML вместо
// него — блоки «До → Действие → После» (SVG из diagrams.ts) и карточки таблиц со ссылками по ключам. Без CDN, без
// случайных id и измерения шрифтов: порядок — как в модели, id — с префиксом документа и сущности.
// Блок Mermaid помечается первой строкой-комментарием: %% specscript:status <Агрегат> или %% specscript:er.

import { Marked } from 'marked';
import type { IR } from '../lib.ts';
import { labelOf } from '../labels.ts';
import { celText } from '../cel-text.ts';
import { statusGraph } from './status.ts';
import { chainSvg } from './diagrams.ts';
import { erOverview } from './reader.ts';
import { keyOf, refSqlType, type Rel, type Table } from '../rel.ts';
import { sqlType } from '../ddl.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]+/g, '-');
const inline = new Marked({ gfm: true });
// условие — текст celText (Markdown со ссылками на правила этой же страницы)
const cond = (md: string) => inline.parseInline(md) as string;

export const MARK_STATUS = '%% specscript:status ';

// Условия появления записи (R65): условие ветки и creates.when — в контексте ИСТОЧНИКА (агрегат и команда, которые
// создают запись), иначе подписи полей и ссылки на правила брались бы у создаваемого агрегата. Ветка без условия
// после других — «иначе». Один текст для model.md (render-model.ts) и схемы статусов.
export function creationConditions(ir: IR, c: { aggregate: string; command: string; when?: string; createWhen?: string }): string[] {
  const ctx = { ir, agg: c.aggregate, cmd: c.command };
  return [c.when ? celText(c.when, ctx) : ir.aggregates[c.aggregate].commands[c.command].branches.length > 1 ? 'иначе' : '',
    c.createWhen ? celText(c.createWhen, ctx) : ''].filter(Boolean);
}
export const MARK_ER = '%% specscript:er';

// граф статусов агрегата: как появляется запись, затем переходы по исходному статусу (раскрываются по одному)
export function statusHtml(ir: IR, agg: string): string {
  const g = statusGraph(ir, agg), a: any = ir.aggregates[agg];
  const st = (s: string) => labelOf(ir, `${a.fields[a.stateField].enum}.${s}`, s);
  const cmd = (owner: string, c: string) => (owner === agg ? labelOf(ir, `${owner}.${c}`, c) : `${labelOf(ir, owner, owner)}: ${labelOf(ir, `${owner}.${c}`, c)}`);
  const when = (owner: string, c: string, w?: string, extra?: string) => {
    const parts = creationConditions(ir, { aggregate: owner, command: c, when: w, createWhen: extra });
    return parts.length ? `<p class="note">${parts.map(x => (x === 'иначе' ? 'Иначе' : `Если ${cond(x)}`)).join('; ')}</p>` : '';
  };
  let n = 0;
  const lane = (from: string, owner: string, c: string, to: string, tone: 'good' | 'node', note: string) => {
    const label = `${from} → ${cmd(owner, c)} → ${to}`;
    return `<figure class="flow lane">${chainSvg(`st-${safe(agg)}-${++n}`, [
      { kicker: 'До', text: from, tone: 'node' }, { kicker: 'Действие', text: cmd(owner, c), tone: 'act' }, { kicker: 'После', text: to, tone }], label)}` +
      `<figcaption><a href="#${c.toLowerCase()}">${esc(label)}</a></figcaption>${note}</figure>`;
  };
  const o: string[] = ['<div class="states">', '<h5>Как появляется запись</h5>'];
  if (!g.creation.length) o.push(`<p class="note">Команд создания нет; объявленный начальный статус — «${esc(st(g.initial))}».</p>`);
  for (const c of g.creation) o.push(lane('Новая запись', c.aggregate, c.command, st(c.to), 'good', when(c.aggregate, c.command, c.when, c.createWhen)));
  o.push('<h5>Как меняется статус</h5>');
  if (!g.edges.length) o.push('<p class="note">Переходов нет: статус не меняется.</p>');
  for (const s of g.statuses) {
    const out = g.edges.filter(e => e.from === s);
    const kept = g.commands.filter(c => { const x = g.cells[s][c]; return x.kind === 'transition' && x.ways.length && x.ways.every(w => !w.to); });
    const terminal = g.terminal.includes(s);
    if (!out.length && !kept.length && !terminal) continue;
    o.push(`<details class="from"><summary>Из статуса «${esc(st(s))}»${terminal ? ' — конечный' : ''} <span class="note">${out.length ? `переходов: ${out.length}` : 'переходов нет'}</span></summary>`);
    for (const e of out) o.push(lane(st(s), agg, e.command, e.to === s ? `${st(s)} (тот же)` : st(e.to), 'good', when(agg, e.command, e.when)));
    if (kept.length) o.push(`<p class="note">Статус не меняют: ${kept.map(c => `<a href="#${c.toLowerCase()}">${esc(cmd(agg, c))}</a>`).join(', ')}.</p>`);
    o.push('</details>');
  }
  o.push('</div>');
  return o.join('\n');
}

// ---------- ER: рёбра одни для Mermaid (schema.md) и HTML ----------
export type ErEdge = { parent: string; child: string; label: string; optional: boolean };
export function erEdges(rel: Rel, L: (key: string, fallback: string) => string): ErEdge[] {
  const root = (t: Table) => rel.tables.find(r => r.role === 'root' && r.aggregate === t.aggregate)!.name;
  const member = (t: Table) => rel.tables.find(r => r.role === 'member' && r.aggregate === t.aggregate)!.name;
  const out: ErEdge[] = [];
  for (const t of rel.tables) {
    if (t.role === 'list') out.push({ parent: root(t), child: t.name, label: L(`${t.aggregate}.${t.field}`, t.field!), optional: false });
    if (t.role === 'member') out.push({ parent: root(t), child: t.name, label: 'члены', optional: false });
    if (t.role === 'memberRole') out.push({ parent: member(t), child: t.name, label: 'роли', optional: false });
    for (const c of t.columns) if (c.references) out.push({ parent: c.references, child: t.name, label: c.name, optional: !!c.nullable });
  }
  return out;
}
// колонки таблицы для схемы: служебные колонки списка/членов и колонки модели; у внешнего ключа — куда он ведёт
export type ErColumn = { type: string; name: string; key?: 'PK' | 'FK'; ref?: string; optional?: true };
export function erColumns(rel: Rel, t: Table): ErColumn[] {
  // как в DDL (ddl.ts createTable): ключ корня — keyOf (свой столбец или суррогатный id), служебная колонка списка и членов —
  // типа ключа корня (refSqlType), часть и член — свой id; до 1.9 здесь были «text» и PK только у колонки id (R58)
  const owner = (role: string) => rel.tables.find(r => r.role === role && r.aggregate === t.aggregate);
  const root = owner('root'), member = owner('member'), k = keyOf(t);
  const extra: ErColumn[] = t.role === 'list' ? [{ type: refSqlType(root!), name: t.parentColumn!, key: 'FK', ref: root!.name }, { type: 'integer', name: 'pos' }]
    : t.role === 'member' ? [{ type: 'bigint', name: 'id', key: 'PK' }, { type: refSqlType(root!), name: t.parentColumn!, key: 'FK', ref: root!.name }]
    : t.role === 'memberRole' ? [{ type: 'bigint', name: t.parentColumn!, key: 'FK', ref: member!.name }]
    : t.role === 'part' || (t.role === 'root' && k.surrogate) ? [{ type: 'bigint', name: 'id', key: 'PK' }] : [];
  // гость (hostedIn): колонки — в строке хозяина, без ключа хозяина (hostKey) и без своего PK, как в DDL
  return [...extra, ...t.columns.filter(c => !(t.hosted && c.hostKey)).map(c => ({ type: sqlType(c), name: c.name,
    ...(t.role === 'root' && !t.hosted && !k.surrogate && c.name === k.column ? { key: 'PK' as const } : c.references ? { key: 'FK' as const, ref: c.references, ...(c.nullable ? { optional: true as const } : {}) } : {}) }))];
}

// таблицы схемы: гость — колонками хозяина (одна таблица в базе — один блок, один id)
export function erTables(rel: Rel): { table: Table; columns: ErColumn[] }[] {
  return rel.tables.filter(t => !t.hosted).map(t => ({ table: t, columns: [...erColumns(rel, t),
    ...(t.role === 'root' ? rel.tables.filter(g => g.hosted?.host === t.aggregate).flatMap(g => erColumns(rel, g)) : [])] }));
}

// HTML: карточка на таблицу — ключи и ссылки (куда ведёт, откуда ссылаются), остальные колонки — числом; подробно — в разделе таблицы
export function erHtml(rel: Rel, L: (key: string, fallback: string) => string): string {
  const edges = erEdges(rel, L);
  const cards = erTables(rel).map(({ table: t, columns: cols }) => {
    const keys = cols.filter(c => c.key), rest = cols.length - keys.length;
    const from = edges.filter(e => e.parent === t.name).map(e => e.child).filter((x, i, l) => l.indexOf(x) === i);
    return `<section class="er-t" id="er-${esc(t.name)}"><h5><a href="#t-${esc(t.name)}"><code>${esc(t.name)}</code></a></h5>` +
      `<ul>${keys.map(c => `<li><code>${esc(c.name)}</code> <span class="note">${esc(c.type)}</span> <b>${c.key}</b>` +
        `${c.ref ? ` → <a href="#er-${esc(c.ref)}">${esc(c.ref)}</a>${c.optional ? ' <span class="note">(может быть пусто)</span>' : ''}` : ''}</li>`).join('')}` +
      `${rest ? `<li class="note">ещё колонок: ${rest}</li>` : ''}</ul>` +
      `${from.length ? `<p class="note">На неё ссылаются: ${from.map(x => `<a href="#er-${esc(x)}">${esc(x)}</a>`).join(', ')}</p>` : ''}</section>`;
  });
  return erOverview(edges) + `<div class="er">${cards.join('\n')}</div>`;
}

export const MODEL_CSS = `
.states h5,.er-t h5{margin:14px 0 6px;font-size:14px}.states details.from{margin:6px 0;border:1px solid var(--line);border-radius:8px;padding:6px 10px}
.states summary{cursor:pointer}.lane{margin:8px 0}.lane figcaption a{color:inherit}
.er{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;margin:12px 0}.er-t{border:1px solid var(--line);border-radius:8px;padding:8px 10px}
.er-t h5{margin:0 0 6px}.er-t ul{margin:0;padding-left:16px;font-size:13px}.er-t p{margin:6px 0 0;font-size:13px}.er-t:target{outline:2px solid var(--accent, #3b82f6)}
`;

// Книга сценариев в HTML (1.9.0, D05–D09): scenarios.html строится из карточек, а не из Markdown. Все данные, схемы
// и ссылки есть без JavaScript; скрипт добавляет поиск, раскрытие блока по прямой ссылке и сброс поиска.
// Экранирование — по контексту (D10): текст и атрибуты — esc, данные поиска — в атрибуте, JSON — в <pre> через esc.

import { Marked } from 'marked';
import { buildCard, stepSummary, type Card, type Part, type Row } from './card.ts';
import { href, celLinks } from './refs.ts';
import type { Book, ScenarioPage } from './book.ts';
import type { Table } from './facts.ts';
import { flowSvg, FLOW_CSS } from './diagrams.ts';

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const inline = new Marked({ gfm: true });
// текст условия (celText — Markdown со ссылками на model.md): строка оформления, а не источник смысла
export const condHtml = (md: string) => (inline.parseInline(celLinks(md, 'html', 'scenarios').replace(/\]\(model\.md#/g, '](model.html#')) as string);

export function tableHtml(t: Table, caption?: string): string {
  if (!t.columns.length) return '';
  return `<div class="table"><table>${caption ? `<caption>${esc(caption)}</caption>` : ''}<thead><tr>${t.columns.map(c => `<th scope="col">${esc(c.label)}</th>`).join('')}</tr></thead>` +
    `<tbody>${t.rows.map(r => `<tr>${r.map(c => (c.missing ? `<td class="missing">${esc(c.text)}</td>` : `<td>${esc(c.text)}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const noteHtml = (s: string) => (s.startsWith('расчёт: ') || s.startsWith('по правилу: ') ? condHtml(s) : esc(s));
const rowsHtml = (rows: Row[]) => `<dl class="kv">${rows.map(r => `<div><dt>${esc(r.label)}</dt><dd><b>${esc(r.value)}</b>${r.note ? ` <span class="note">${noteHtml(r.note)}</span>` : ''}` +
  `${r.table && r.table.rows.length > 1 ? tableHtml(r.table) : ''}</dd></div>`).join('')}</dl>`;
const partHtml = (p: Part, level = 5) => `<section class="part"><h${level}>${esc(p.title)}</h${level}>${p.rows?.length ? rowsHtml(p.rows) : ''}${p.table ? tableHtml(p.table) : ''}${p.text ? `<p>${esc(p.text)}</p>` : ''}</section>`;

// точные данные — в устойчивом порядке ключей: форма записи (отдельный сценарий, examples, fixtures) не меняет вид
const TOP = ['id', 'title', 'section', 'why', 'given', 'rules', 'when', 'query', 'read', 'then'];
export function canonical(v: unknown, top = true): unknown {
  if (Array.isArray(v)) return v.map(x => canonical(x, false));
  if (!v || typeof v !== 'object') return v;
  const keys = Object.keys(v).sort((a, b) => {
    const r = (k: string) => (top ? (TOP.includes(k) ? TOP.indexOf(k) : TOP.length) : k === 'id' ? -1 : 0);
    return r(a) - r(b) || (a < b ? -1 : a > b ? 1 : 0);
  });
  return Object.fromEntries(keys.map(k => [k, canonical((v as any)[k], false)]));
}

export function cardHtml(card: Card, num: string): string {
  const p = card.page, o: string[] = [];
  const search = [p.id, p.title, card.operation.label, card.operation.code, card.aggregate.label].join(' ').toLowerCase();
  o.push(`<article class="card${p.step ? ' step' : ''}" id="${esc(p.anchor)}"${p.step ? '' : ` data-search="${esc(search)}"`}>`);
  o.push(p.step ? `<h5>Шаг ${p.step}${p.stepTitle ? `. ${esc(p.stepTitle)}` : ''}</h5>` : `<h4><span class="num">${esc(num)}</span> ${esc(p.title)}</h4>`);
  o.push(`<p class="meta"><span class="tag ${card.success ? 'ok' : 'warn'}">${card.success ? 'Ожидаемый успех' : 'Ожидаемый отказ'}</span> ${esc(card.aggregate.label)} · ` +
    `<a href="${esc(href(card.operation.ref, 'html', 'scenarios'))}">${esc(card.operation.label)}</a>${p.step ? '' : ` · <code>${esc(p.id)}</code>`}</p>`);
  o.push(`<p class="lead">${esc(card.lead.join(' '))}</p>`);
  o.push(flowSvg(card));
  if (card.why) o.push(`<blockquote><small>Почему так</small> ${esc(card.why)}</blockquote>`);
  if (card.context.length) o.push(`<details><summary>Контекст действия</summary><ul class="context">${card.context.map(c => `<li>${esc(c)}</li>`).join('')}</ul></details>`);
  if (card.params.length > 3) o.push(partHtml({ title: 'Данные действия', rows: card.params }));
  if (card.situation.length) o.push(partHtml({ title: 'Что читает действие', rows: card.situation }));
  if (card.numbers.length) o.push(`<div class="numbers">${card.numbers.map(n => `<div><small>${esc(n.label)}</small><strong>${esc(n.value)}</strong>${n.note ? `<span class="note">${noteHtml(n.note)}</span>` : ''}</div>`).join('')}</div>`);
  for (const c of card.compare)
    o.push(`<p class="compare"><a href="${esc(href(c.ref, 'html', 'scenarios'))}">Сравнить: ${esc(c.title)}</a> <span>${esc(c.text)}.${c.also.length ? ` Различаются также: ${esc(c.also.join(', '))}.` : ''}</span></p>`);
  if (card.reason) {
    const r = card.reason;
    o.push(`<div class="reason"><p><b>Причина отказа:</b> ${esc(r.label)} <code>${esc(r.code)}</code>${r.doc ? ` — ${esc(r.doc)}` : ''}` +
      `${r.hidden ? ' Запись не раскрывается: для участника её как будто нет.' : ''}${p.step ? ' Данные не меняются: следующий шаг — с прежними.' : ''}</p>` +
      (r.checks.length ? `<p class="note">Этот код дают проверки модели (какая сработала — не утверждается):</p><ul>${r.checks.map(c => `<li>${condHtml(c.md)}</li>`).join('')}</ul>` : '') + '</div>');
  }
  if (card.given.length && !p.step) o.push(`<details class="given"><summary>Исходные условия</summary>${card.given.map(g => partHtml(g, 6)).join('')}</details>`);
  if (card.expect.length) o.push(`<section class="expect"><h5>${card.success ? 'Что ожидается' : 'Ожидается отказ'}</h5>${card.expect.map(e => partHtml(e, 6)).join('')}</section>`);
  if (!p.step) o.push(`<details class="exact"><summary>Точные данные · ${esc(p.id)}</summary><p class="note">${esc(p.path)}</p><pre>${esc(JSON.stringify(canonical(p.scenario), null, 2))}</pre></details>`);
  if (card.related.length) o.push(`<nav class="examples" aria-label="Другие примеры этого действия"><h5>Другие примеры этого действия</h5>${card.related.map(x =>
    `<a href="#${esc(x.anchor)}"><i class="${x.error ? 'no' : 'yes'}" aria-hidden="true"></i>${esc(x.title)}${x.error ? ' <span class="note">отказ</span>' : ''}</a>`).join('')}</nav>`);
  o.push('</article>');
  return o.join('\n');
}

function timeline(book: Book, cards: Card[]): string {
  const rows = cards.map(c => {
    const { page: p, operation } = c;
    const { who, expect } = stepSummary(book, c);
    const model = href(operation.ref, 'html', 'scenarios');
    const fields = p.kind === 'read' && c.success ? c.expect[0]?.rows : undefined;
    const outcome = fields?.length ? fields.slice(0, 3).map(r => `${esc(r.label)} — ${esc(r.value)}`).join('<br>') +
      (fields.length > 3 ? `<br>Ещё полей — ${fields.length - 3}` : '') : esc(expect);
    return `<li><div><span class="note">${esc(who)}</span>` +
      `<a class="step-link" href="#${esc(p.anchor)}"><b>${p.step}</b>${esc(p.stepTitle || 'Подробности шага')}</a>` +
      `<a class="operation" href="${esc(model)}">${esc(c.aggregate.label)} · ${esc(operation.label)}</a></div>` +
      `<div class="outcome ${c.success ? 'ok' : 'warn'}">${outcome}</div></li>`;
  });
  return `<ol class="timeline" aria-label="Ход сценария">${rows.join('')}</ol>`;
}

// многошаговый (D14): сценарий, исходные условия один раз, шаги по порядку — каждый своей карточкой
export function flowHtml(book: Book, page: ScenarioPage, num: string): string {
  const steps = page.steps!, cards = steps.map(x => buildCard(book, x)), first = cards[0], o: string[] = [];
  const bad = steps.filter(x => x.error).length;
  const search = [page.id, page.title, ...steps.map(x => x.operation)].join(' ').toLowerCase();
  o.push(`<article class="card flow" id="${esc(page.anchor)}" data-search="${esc(search)}">`);
  o.push(`<h4><span class="num">${esc(num)}</span> ${esc(page.title)}</h4>`);
  o.push(`<p class="meta"><span class="tag ok">Шагов: ${steps.length}</span>${bad ? ` <span class="tag warn">ожидаемых отказов: ${bad}</span>` : ''} <code>${esc(page.id)}</code></p>`);
  o.push(`<p class="lead">Схема показывает ожидаемый ход этого сценария. Следующий шаг использует данные предыдущего. При отказе данные сохраняются без изменений.</p>`);
  if (page.why) o.push(`<blockquote><small>Почему так</small> ${esc(page.why)}</blockquote>`);
  o.push(timeline(book, cards));
  if (first.given.length) o.push(`<details class="given"><summary>Исходные условия</summary>${first.given.map(g => partHtml(g, 6)).join('')}</details>`);
  o.push(`<ol class="steps">${cards.map(c => `<li>${cardHtml(c, '')}</li>`).join('\n')}</ol>`);
  o.push(`<details class="exact"><summary>Точные данные · ${esc(page.id)}</summary><p class="note">${esc(page.path)}</p><pre>${esc(JSON.stringify(canonical(page.scenario), null, 2))}</pre></details>`);
  o.push('</article>');
  return o.join('\n');
}

// тело scenarios.html и заголовки для оглавления (главы и разделы — с прежними явными якорями на самих заголовках)
export function scenariosHtml(book: Book): { body: string; heads: { depth: number; id: string; text: string }[] } {
  const heads: { depth: number; id: string; text: string }[] = [], o: string[] = [];
  const bad = (xs: ScenarioPage[]) => xs.filter(x => x.error).length;
  const count = (xs: ScenarioPage[]) => `${xs.length}${bad(xs) ? `, из них отказов ${bad(xs)}` : ''}`;
  o.push(`<h1 id="сценарии">Сценарии</h1>`);
  o.push(`<p>Бизнес-сценарии — источник истины для поведения: ${esc(count(book.pages))}. Каждый пример — ситуация, действие и ожидаемый результат (успех или отказ); ` +
    `по ним проверяются симулятор модели и сгенерированный код. Ожидания — из сценария, а не результат запуска. Описание модели — <a href="model.html">model.html</a>.</p>`);
  o.push(`<div class="search" hidden><input type="search" aria-label="Поиск примера по названию, коду или действию" placeholder="Поиск примера…"><p class="none" hidden>Совпадений нет.</p></div>`);
  o.push(`<details id="содержание"><summary>Содержание и число примеров</summary><ul class="toc-list">${book.chapters.map(ch => `<li><a href="#${esc(ch.anchor)}">${ch.index + 1}. ${esc(ch.title)}</a> (${esc(count(ch.pages))})<ul>` +
    ch.sections.filter(s => s.pages.length).map((s, si) => `<li><a href="#${esc(s.anchor)}">${ch.index + 1}.${si + 1}. ${esc(s.title)}</a> (${esc(count(s.pages))})</li>`).join('') + '</ul></li>').join('')}</ul></details>`);
  for (const ch of book.chapters) {
    const n = `${ch.index + 1}`, t = `${n}. ${ch.title}`;
    heads.push({ depth: 2, id: ch.anchor, text: t });
    o.push(`<section class="chapter"><h2 id="${esc(ch.anchor)}">${esc(t)}</h2><p class="note">Источник: <code>${esc(ch.path)}</code></p>`);
    if (ch.intro) o.push(`<div class="intro">${inline.parse(ch.intro.trim()) as string}</div>`);
    ch.sections.filter(s => s.pages.length).forEach((s, si) => {
      const sn = `${n}.${si + 1}`;
      heads.push({ depth: 3, id: s.anchor, text: `${sn}. ${s.title}` });
      o.push(`<section class="sec"><h3 id="${esc(s.anchor)}">${esc(`${sn}. ${s.title}`)}</h3>`);
      if (s.text) o.push(`<div class="intro">${inline.parse(s.text.trim()) as string}</div>`);
      s.pages.forEach((x, i) => o.push(x.steps ? flowHtml(book, x, `${sn}.${i + 1}.`) : cardHtml(buildCard(book, x), `${sn}.${i + 1}.`)));
      o.push(`<p><a href="#содержание">↑ к содержанию</a></p></section>`);
    });
    o.push('</section>');
  }
  return { body: o.join('\n'), heads };
}

export const BOOK_CSS = `
.steps{padding-left:1.2em}.card.step{border-top:1px dashed var(--book-line);margin-top:8px;padding-top:10px}
.card{border-top:1px solid var(--book-line);padding:18px 0 8px;margin-top:18px}
.card h4{margin:0 0 6px;font-size:1.2em}.card h4 .num{color:var(--book-muted);font-weight:400}
.card h5{margin:16px 0 6px;font-size:.95em}.card h6{margin:12px 0 4px;font-size:.9em;color:var(--book-muted)}
.meta{font-size:13px;color:var(--book-muted);margin:4px 0}.tag{display:inline-block;padding:1px 8px;border-radius:4px;font-weight:600;margin-right:6px}
.tag.ok{background:var(--book-ok-bg);color:var(--book-ok)}.tag.warn{background:var(--book-bad-bg);color:var(--book-bad)}
.lead{font-size:16px;margin:8px 0 12px}
${FLOW_CSS}
.card.flow{max-width:none}
.timeline{list-style:none;padding:0;margin:16px 0;font-size:14px;overflow-wrap:anywhere}
.timeline li{position:relative;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16em),1fr));align-items:center;gap:8px 16px;padding:0 0 16px 3em;margin:0;break-inside:avoid}
.timeline li:not(:last-child)::before{content:"";position:absolute;top:1em;bottom:-1em;left:1em;border-left:2px solid var(--book-line)}
.timeline .step-link{display:block;font-weight:600;font-size:16px}
.timeline b{position:absolute;top:0;left:0;width:2em;line-height:2em;font-size:14px;text-align:center;border-radius:50%;background:var(--book-cur);color:var(--book-fg)}
.timeline .operation{font-size:13px}
.timeline .outcome{padding:8px 12px;border-radius:6px}
.timeline .ok{background:var(--book-ok-bg);color:var(--book-ok)}
.timeline .warn{background:var(--book-bad-bg);color:var(--book-bad)}
blockquote small{display:block;font-weight:600;color:var(--book-fg)}
.context{font-size:13px;color:var(--book-muted);padding-left:18px}
.kv{margin:4px 0;display:grid;gap:0}.kv div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:12px;padding:5px 0;border-bottom:1px solid var(--book-line)}
.kv dt{color:var(--book-muted)}.kv dd{margin:0}.note{color:var(--book-muted);font-size:13px}
.numbers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--book-line);border-radius:8px;margin:12px 0}
.numbers div{padding:10px;text-align:center}.numbers div+div{border-left:1px solid var(--book-line)}.numbers small{display:block;color:var(--book-muted);font-size:12px}
.numbers strong{display:block;font-size:20px;font-variant-numeric:tabular-nums}
.compare{font-size:14px}.compare a{font-weight:600}.compare span{color:var(--book-muted)}
.reason{background:var(--book-bad-bg);border-radius:8px;padding:8px 14px;margin:12px 0}
details{border-top:1px solid var(--book-line);padding:8px 0;margin:8px 0}summary{cursor:pointer;color:var(--book-link)}
details pre{white-space:pre-wrap;font-size:12px}
.examples{font-size:14px}.examples a{display:block;padding:3px 0}.examples i{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:8px;background:var(--book-ok)}
.examples i.no{background:var(--book-bad)}td.missing{color:var(--book-muted)}.kv dd .table td{white-space:nowrap}
.search input{width:100%;font:inherit;padding:8px 10px;border:1px solid var(--book-line);border-radius:6px;background:var(--book-bg);color:var(--book-fg)}
@media (max-width:860px){.kv div{grid-template-columns:1fr}.numbers{grid-template-columns:1fr}.numbers div+div{border-left:0;border-top:1px solid var(--book-line)}}
@media print{.search,.examples{display:none}.card{break-inside:avoid-page}}
`;

// поиск и прямые ссылки: без скрипта всё видно; со скриптом — фильтр карточек, раскрытие нужного блока по адресу.
// Цель перехода под скрытым предком (глава или раздел, отсеянные поиском) — поиск сбрасывается; цель видима — нет;
// повторный щелчок по тому же адресу (hashchange нет) — тот же переход; фокус — на цели (R66)
export const BOOK_JS = `
const box=document.querySelector('.search');if(box){box.hidden=false;const input=box.querySelector('input'),none=box.querySelector('.none'),cards=[...document.querySelectorAll('.card[data-search]')];
const run=()=>{const q=input.value.trim().toLowerCase().replaceAll('/','-');let n=0;for(const c of cards){const hit=!q||c.dataset.search.replaceAll('/','-').includes(q);c.hidden=!hit;if(hit)n++}none.hidden=n>0;document.querySelectorAll('.sec,.chapter').forEach(s=>{s.hidden=!!q&&!s.querySelector('.card[data-search]:not([hidden])')})};
input.addEventListener('input',run);input.addEventListener('keydown',e=>{if(e.key==='Escape'){input.value='';run()}});}
const hiddenUp=el=>{for(let p=el;p;p=p.parentElement)if(p.hidden)return true;return false};
const open=()=>{const id=decodeURIComponent(location.hash.slice(1));const el=id&&document.getElementById(id);if(!el)return;for(let p=el;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;if(box&&hiddenUp(el)){const i=box.querySelector('input');i.value='';i.dispatchEvent(new Event('input'))}el.scrollIntoView();if(!el.hasAttribute('tabindex'))el.setAttribute('tabindex','-1');el.focus({preventScroll:true})};
addEventListener('hashchange',open);
document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href^="#"]');if(a&&decodeURIComponent(a.getAttribute('href'))===decodeURIComponent(location.hash))open()});
open();
`;

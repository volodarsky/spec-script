// Страница прогонов e2e: строки — сценарии, столбцы — прогоны (сеть, Keycloak, Kafka, экраны). Один файл без внешних ресурсов.
// Числа — из отчётов JSON, страница их не пересчитывает: CLI, JSON и HTML показывают одно и то же.
import { NAMES, STATUSES } from './e2e-plan.js';
import { layerOf, OUTCOMES, outcomeOf,                              } from './e2e-verdict.js';

// dir — от каталога страницы до каталога отчёта (снимки экранов); stale — почему отчёт не учтён
                                                                        

export function columnName({ environment: e }           )         {
  return [e.transport === 'browser' ? 'экраны' : 'сеть', ...(e.auth === 'oidc' ? ['Keycloak'] : []), ...(e.events === 'kafka' ? ['Kafka'] : []), ...(e.server === 'project' ? ['штатный сервер'] : [])].join(' + ');
}

export function e2ePage(title        , columns          , links                                   , total         , absent           = [])         {
  const data = {
    names: NAMES, statuses: STATUSES, outcomes: OUTCOMES, links,
    columns: columns.map(c => ({ name: columnName(c.report), dir: c.dir, stale: c.stale, environment: c.report.environment, run: c.report.run, tools: c.report.tools,
      format: c.report.schemaVersion, outcome: outcomeOf(c.report), layer: layerOf(c.report), checks: [...(c.report.access ?? []).map(x => ({ ...x, check: `вход ${x.scheme}: ${x.check}` })), ...(c.report.delivery ?? []).map(x => ({ ...x, check: `доставка: ${x.check}` }))],
      scenarios: c.report.scenarios })),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
  const esc = (s        ) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  return `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(`${title} — итог: ${OUTCOMES[total.status]}`)}</title>
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#16181c);--fg:light-dark(#1d2126,#e4e7eb);--mut:light-dark(#5d6671,#9aa4b0);--line:light-dark(#dde1e6,#333840);--soft:light-dark(#f4f6f8,#1f2329);
--ok:light-dark(#1b7a43,#5fc98b);--bad:light-dark(#b3261e,#ff8a80);--part:light-dark(#8a5a00,#e8b04b)}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}main{max-width:1200px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:24px;margin:0 0 16px}h2{font-size:18px;margin:32px 0 8px}h3{font-size:15px;margin:16px 0 4px}.mut{color:var(--mut)}a{color:inherit}
.wrap{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 10px;border-bottom:1px solid var(--line);vertical-align:top}thead th{font-weight:600;white-space:nowrap}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
form{display:flex;flex-wrap:wrap;gap:8px 12px;margin:12px 0}label{display:grid;font-size:13px;color:var(--mut)}input,select,button{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:4px;padding:5px 8px;max-width:240px}
#rows button{border:0;padding:2px 6px;cursor:pointer;background:none;text-align:left;text-decoration:underline;text-underline-offset:3px}#rows button[aria-expanded=true]{background:var(--soft)}
.passed{color:var(--ok)}.failed,.error,.blocked{color:var(--bad);font-weight:600}.partial,.skipped{color:var(--part)}.not_applicable{color:var(--mut)}
.detail>td{background:var(--soft)}code{font:13px ui-monospace,monospace;overflow-wrap:anywhere}ul{margin:4px 0;padding-left:20px}img{max-width:100%;border:1px solid var(--line)}
</style></head><body><main>
<h1>${esc(title)}. Итог: <span class="${total.status === 'incomplete' ? 'partial' : total.status}">${OUTCOMES[total.status]}</span></h1>
${absent.length ? `<ul class="failed">${absent.map(x => `<li>Нет отчёта: ${esc(x)}</li>`).join('')}</ul>` : ''}
<div class="wrap"><table><thead><tr><th>Прогон</th><th>Условия</th><th class="n">Прошли</th><th class="n">Применимо</th><th class="n">Выбрано</th><th>Остальные</th><th class="n">Ожиданий</th></tr></thead><tbody id="runs"></tbody></table></div>
<div id="checks"></div>
<h2>Сценарии</h2>
<form id="filter"><label>Найти<input name="text" type="search"></label><label>Роль<select name="role"></select></label><label>Операция<select name="operation"></select></label>
<label>Прогон<select name="column"></select></label><label>Статус<select name="status"></select></label><label>Причина<select name="reason"></select></label></form>
<p class="mut" id="count" aria-live="polite"></p>
<div class="wrap"><table><thead id="head"></thead><tbody id="rows"></tbody></table></div>
<script type="application/json" id="data">${json}</script>
<script>
'use strict';
const D = JSON.parse(document.getElementById('data').textContent), $ = id => document.getElementById(id);
// всё содержимое — текстом: в значениях сценариев может быть что угодно
const el = (tag, props, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props || {})) if (v !== undefined) k === 'class' ? e.className = v : k in e && k !== 'colSpan' ? e[k] = v : e.setAttribute(k, v); e.append(...kids.flat().filter(x => x !== undefined && x !== null && x !== '')); return e; };
const nameOf = (c, s) => s === 'not_applicable' && c.environment.transport === 'browser' ? 'не на экранах' : D.names[s];
const show = v => v === undefined ? 'нет' : typeof v === 'string' ? v : JSON.stringify(v);
const when = s => new Date(s).toLocaleString('ru-RU');
const SOURCE = { response: 'ответ сервера', api: 'чтение через API', database: 'база', outbox: 'outbox', broker: 'брокер', timer: 'таймер', model: 'сверка с моделью', ui: 'экран' };
const TRANSPORT = { network: 'по сети', browser: 'на экране', timer: 'проход таймера', direct: 'прямой вызов', broker: 'фоновый процесс' };
for (const c of D.columns) {
  const s = c.layer, r = c.run, rest = D.statuses.filter(x => x !== 'passed' && s.statuses[x]).map(x => el('span', { class: x }, nameOf(c, x) + ': ' + s.statuses[x]));
  // причины: общие — словами, сценарии — числом (они в таблице ниже)
  const own = c.outcome.reasons.filter(x => x.scenario).length, why = [...c.outcome.reasons.filter(x => !x.scenario).map(x => x.message), ...(own ? ['сценариев: ' + own] : [])];
  const where = (r.revision ? r.revision.slice(0, 10) : '') + (r.dirty ? ' с правками' : '');
  $('runs').append(el('tr', {}, el('th', {}, c.name), el('td', { class: 'mut' }, when(r.startedAt) + ', ' + Math.round(r.durationMs / 1000) + ' с' + (where ? ', ' + where : '') + ', SpecScript ' + c.tools,
    c.format < 2 ? el('div', {}, 'отчёт прежнего формата: выборка и строгость неизвестны') : '',
    c.outcome.status !== 'passed' ? el('div', { class: c.outcome.status === 'failed' ? 'failed' : 'partial' }, D.outcomes[c.outcome.status], why.length ? el('ul', {}, why.map(x => el('li', {}, x))) : '') : '', c.stale ? el('div', { class: 'failed' }, 'не учтён: ' + c.stale) : ''),
    el('td', { class: 'n' }, s.statuses.passed + (s.passedShare === null ? '' : ' (' + Math.floor(s.passedShare * 1000) / 10 + '%)')), el('td', { class: 'n' }, String(s.applicable)), el('td', { class: 'n' }, s.selected + ' из ' + s.catalog),
    el('td', {}, rest.flatMap((x, i) => i ? [', ', x] : [x])), el('td', { class: 'n' }, String(s.expectations.passed + s.expectations.failed))));
  if (c.checks.length && !c.stale) $('checks').append(el('details', { open: c.checks.some(x => x.status === 'failed') }, el('summary', {}, c.name + ': отдельные проверки, прошли ' + c.checks.filter(x => x.status === 'passed').length + ' из ' + c.checks.length),
    el('ul', {}, c.checks.map(x => el('li', {}, el('span', { class: x.status }, D.names[x.status]), ' — ' + x.check, x.status === 'failed' ? '. Ожидалось: ' + x.expected + '. Получено: ' + x.actual : x.reason ? '. ' + x.reason : '')))));
}
// прежние отчёты видны, но помечены: в фильтры и итог они не входят
const live = D.columns.map((c, i) => ({ ...c, i })), old = new Set(live.filter(c => c.stale).map(c => String(c.i))), rows = new Map();
for (const c of live) for (const s of c.scenarios) { if (!rows.has(s.id)) rows.set(s.id, { id: s.id, title: s.title, source: s.source, cells: {} }); rows.get(s.id).cells[c.i] = s; }
const cells = r => Object.values(r.cells), reasons = s => [...new Set([s.reason, ...s.steps.map(x => x.reason)].filter(Boolean).map(x => x.split('\\n')[0]))];
const F = $('filter').elements, uniq = xs => [...new Set(xs)].sort((a, b) => a.localeCompare(b, 'ru'));
const fill = (name, xs) => F[name].append(el('option', { value: '' }, 'все'), ...xs.map(([v, t]) => el('option', { value: v }, t)));
const all = [...rows.values()], ops = r => cells(r).flatMap(s => s.operations || []);
fill('role', uniq(all.flatMap(r => ops(r).map(o => o.role))).map(x => [x, x]));
fill('operation', uniq(all.flatMap(r => ops(r).map(o => o.name))).map(x => [x, x]));
fill('column', live.map(c => [String(c.i), c.name + ', ' + when(c.run.startedAt)]));
fill('status', D.statuses.filter(s => all.some(r => cells(r).some(c => c.status === s))).map(s => [s, D.names[s]]));
fill('reason', uniq(all.flatMap(r => cells(r).flatMap(reasons))).map(x => [x, x.length > 90 ? x.slice(0, 90) + '…' : x]));
$('head').append(el('tr', {}, el('th', {}, 'Сценарий'), live.map(c => el('th', {}, c.name, c.stale ? el('div', { class: 'mut' }, 'прежний') : ''))));
function detail(r, c) {
  const s = r.cells[c.i], out = [el('div', {}, el('strong', {}, r.id), ' — ' + c.name + ': ', el('span', { class: s.status }, nameOf(c, s.status))),
    el('div', { class: 'mut' }, el('a', { href: D.links.source + r.source.file }, r.source.file + (r.source.line ? ':' + r.source.line : '')), D.links.book ? [' · ', el('a', { href: D.links.book + '#sc-' + r.id.replace(/\\//g, '-') }, 'в книге проекта')] : '')];
  if (s.reason) out.push(el('div', {}, s.reason));
  for (const st of s.steps) {
    out.push(el('h3', {}, (s.steps.length > 1 ? 'Шаг ' + st.step + '. ' : '') + (st.title || st.operation) + ' ', el('span', { class: 'mut' }, '(' + TRANSPORT[st.transport] + ') '), el('span', { class: st.status }, D.names[st.status])));
    if (st.requests.length) out.push(el('div', { class: 'mut' }, st.requests.map(q => el('div', {}, el('code', {}, q.method + ' ' + q.path + ' → ' + (q.status ?? 'нет ответа'))))));
    if (st.reason) out.push(el('div', {}, st.reason));
    const bad = st.observations.filter(o => o.status !== 'passed'), good = st.observations.filter(o => o.status === 'passed');
    if (bad.length) out.push(el('ul', {}, bad.map(o => el('li', {}, el('span', { class: o.status }, o.expectation), ' (' + SOURCE[o.source] + ')' + (o.reason ? ' ' + o.reason : ''), o.status === 'failed' ? [': ожидалось ', el('code', {}, show(o.expected)), ', получено ', el('code', {}, show(o.actual))] : ''))));
    if (good.length) out.push(el('details', {}, el('summary', {}, 'Подтверждено: ' + good.length), el('ul', {}, good.map(o => el('li', {}, o.expectation + ' (' + SOURCE[o.source] + ')')))));
    if (st.screenshot) out.push(el('img', { src: c.dir + st.screenshot, alt: 'Экран при расхождении, ' + r.id, loading: 'lazy' }));
  }
  if (s.repeat) out.push(el('p', {}, 'Повторить: ', el('code', {}, s.repeat)));
  return out;
}
function draw() {
  const v = Object.fromEntries(['text', 'role', 'operation', 'column', 'status', 'reason'].map(k => [k, F[k].value])), q = v.text.trim().toLowerCase();
  const found = all.filter(r => (!q || (r.id + ' ' + r.title).toLowerCase().includes(q)) && (!v.role || ops(r).some(o => o.role === v.role)) && (!v.operation || ops(r).some(o => o.name === v.operation))
    && Object.entries(r.cells).some(([i, s]) => (v.column ? i === v.column : !old.has(i) || !v.status && !v.reason) && (!v.status || s.status === v.status) && (!v.reason || reasons(s).includes(v.reason))));
  $('count').textContent = 'Показано: ' + found.length + ' из ' + all.length;
  $('rows').replaceChildren(...found.map(r => {
    const tr = el('tr', {}, el('td', {}, el('div', {}, r.title), el('span', { class: 'mut' }, r.id)), live.map(c => {
      const s = r.cells[c.i];
      if (!s) return el('td', { class: 'mut' }, 'не выбран');
      const b = el('button', { type: 'button', class: c.stale ? 'mut' : s.status }, nameOf(c, s.status));
      b.setAttribute('aria-expanded', 'false');
      b.onclick = () => { const open = b.getAttribute('aria-expanded') === 'true'; if (tr.nextSibling && tr.nextSibling.className === 'detail') tr.nextSibling.remove();
        for (const x of tr.querySelectorAll('button')) x.setAttribute('aria-expanded', 'false');
        if (!open) { b.setAttribute('aria-expanded', 'true'); tr.after(el('tr', { class: 'detail' }, el('td', { colspan: live.length + 1 }, detail(r, c)))); } };
      return el('td', {}, b);
    }));
    return tr;
  }));
}
$('filter').addEventListener('input', draw); $('filter').addEventListener('submit', e => e.preventDefault()); draw();
</script></main></body></html>
`;
}

// Страница прогонов e2e: строки — сценарии, столбцы — прогоны (модель, тесты Go, сеть, Keycloak, Kafka, экраны). Один файл без
// внешних ресурсов. Статусы — из отчётов и матрицы (matrix.ts); числа слоёв — сколько таких статусов среди показанных строк, поэтому
// с фильтром по операции они те же, что в operations матрицы и в сводке diff. Адрес #scenario=<id>&step=<n>&run=<id> открывает ячейку.
import { NAMES, STATUSES } from './e2e-plan.ts';
import { checkName, layerOf, OUTCOMES, outcomeOf, type Outcome, type RunReport } from './e2e-verdict.ts';
import { RACES } from './e2e-races.ts';
import { columnName, layerId, worst, type Matrix } from './matrix.ts';

// dir — от каталога страницы до каталога отчёта (снимки экранов); stale — почему отчёт не учтён
export type Column = { report: RunReport; dir: string; stale?: string };

export function e2ePage(title: string, columns: Column[], matrix: Matrix, links: { book?: string; source: string }, total: Outcome, absent: string[] = []): string {
  const data = {
    names: NAMES, statuses: STATUSES, outcomes: OUTCOMES, links, layers: matrix.layers, rows: matrix.scenarios, refusals: refusalRows(matrix), routes: matrix.routes ?? [], races: caseRows(matrix, (matrix.races ?? []).map(r => ({ ...r, name: RACES[r.kind] }))),
    columns: columns.map(c => ({ name: columnName(c.report), layer_: layerId(c.report), dir: c.dir, stale: c.stale, environment: c.report.environment, run: c.report.run, tools: c.report.tools,
      format: c.report.schemaVersion, outcome: outcomeOf(c.report), layer: layerOf(c.report), checks: [...(c.report.access ?? []).map(x => ({ ...x, check: checkName('access', x) })), ...(c.report.delivery ?? []).map(x => ({ ...x, check: checkName('delivery', x) })), ...(c.report.tests ?? []).map(x => ({ ...x, check: checkName('tests', x) }))],
      scenarios: c.report.scenarios })),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const must = total.reasons.filter(r => r.code === 'e2e.required');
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
${must.length ? `<section id="required"><h2>Обязательные проверки: не хватает ${must.length}</h2><ul class="failed">${must.map(r => `<li><a href="#operation=${encodeURIComponent(r.check!.split(' ')[0])}">${esc(r.message)}</a></li>`).join('')}</ul></section>` : ''}
<div class="wrap"><table><thead><tr><th>Прогон</th><th>Условия</th><th class="n">Прошли</th><th class="n">Применимо</th><th class="n">Выбрано</th><th>Остальные</th><th class="n">Ожиданий</th></tr></thead><tbody id="runs"></tbody></table></div>
<div id="checks"></div>
<h2>Сценарии</h2>
<form id="filter"><label>Найти<input name="text" type="search"></label><label>Роль<select name="role"></select></label><label>Агрегат<select name="aggregate"></select></label><label>Операция<select name="operation"></select></label>
<label>Переход<select name="transition"></select></label><label>Событие<select name="event"></select></label><label>Прогон<select name="column"></select></label><label>Статус<select name="status"></select></label><label>Причина<select name="reason"></select></label></form>
<p class="mut" id="count" aria-live="polite"></p>
<section id="layers" hidden><h3>Слои</h3><div class="wrap"><table><thead><tr><th>Слой</th><th class="n">Прошли</th><th class="n">Применимо</th><th class="n">Выбрано</th><th class="n">Частично</th><th class="n">Не прошли</th><th class="n">Пропущены</th><th class="n">Не поддержаны</th><th>Чем подтверждено, сценариев</th></tr></thead><tbody></tbody></table></div>
<p class="mut" id="scope"></p></section>
<div class="wrap"><table><thead id="head"></thead><tbody id="rows"></tbody></table></div>
<section id="refusals" hidden><h2>Отказы из модели</h2><p class="mut" id="refused"></p>
<details><summary>Показать отказы</summary><div class="wrap"><table><thead><tr><th>Операция</th><th>Одно изменение</th><th>Ожидаемый отказ</th><th>Правило</th><th>Из сценария</th><th>Через сервер</th></tr></thead><tbody></tbody></table></div></details></section>
<section id="races" hidden><h2>Одновременные запросы</h2><p class="mut" id="raced"></p>
<details><summary>Показать проверки</summary><div class="wrap"><table><thead><tr><th>Операции</th><th>Что проверено</th><th>Допустимые исходы</th><th>Из сценария</th><th>Через сервер</th></tr></thead><tbody></tbody></table></div></details></section>
<section id="routes" hidden><h2>Маршруты проекта</h2><p class="mut" id="routed"></p>
<details><summary>Показать маршруты</summary><div class="wrap"><table><thead><tr><th>Маршрут</th><th>Операции</th><th>Из сценария</th><th>Через сервер</th><th>Причина и повтор</th></tr></thead><tbody></tbody></table></div></details></section>
<script type="application/json" id="data">${json}</script>
<script>
'use strict';
const D = JSON.parse(document.getElementById('data').textContent), $ = id => document.getElementById(id);
// всё содержимое — текстом: в значениях сценариев может быть что угодно
const el = (tag, props, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props || {})) if (v !== undefined) k === 'class' ? e.className = v : k in e && k !== 'colSpan' ? e[k] = v : e.setAttribute(k, v); e.append(...kids.flat().filter(x => x !== undefined && x !== null && x !== '')); return e; };
const nameOf = (c, s) => s !== 'not_applicable' ? D.names[s] : c.environment.transport === 'browser' ? 'не на экранах' : c.environment.transport === 'handler' ? 'не по HTTP' : D.names[s];
const show = v => v === undefined ? 'нет' : typeof v === 'string' ? v : JSON.stringify(v);
const when = s => new Date(s).toLocaleString('ru-RU');
const SOURCE = { response: 'ответ сервера', api: 'чтение через API', database: 'база', outbox: 'outbox', broker: 'брокер', timer: 'таймер', model: 'сверка с моделью', ui: 'экран', simulator: 'симулятор', test: 'тест Go' };
const TRANSPORT = { network: 'по сети', browser: 'на экране', timer: 'проход таймера', direct: 'прямой вызов', broker: 'фоновый процесс', call: 'вызов сервиса', handler: 'HTTP в процессе', model: 'на модели' };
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
const live = D.columns.map((c, i) => ({ ...c, i })), old = new Set(live.filter(c => c.stale).map(c => String(c.i))), rows = new Map(), known = new Map(D.rows.map(r => [r.id, r]));
for (const c of live) for (const s of c.scenarios) { if (!rows.has(s.id)) rows.set(s.id, { id: s.id, title: s.title, source: s.source, steps: [], layers: {}, ...known.get(s.id), cells: {} }); rows.get(s.id).cells[c.i] = s; }
const cells = r => Object.values(r.cells), reasons = s => [...new Set([s.reason, ...s.steps.map(x => x.reason)].filter(Boolean).map(x => x.split('\\n')[0]))];
const F = $('filter').elements, uniq = xs => [...new Set(xs)].sort((a, b) => a.localeCompare(b, 'ru'));
const fill = (name, xs) => F[name].append(el('option', { value: '' }, 'все'), ...xs.map(([v, t]) => el('option', { value: v }, t)));
const all = [...rows.values()], PICK = { role: s => [s.role], aggregate: s => [s.aggregate], operation: s => [s.operation], transition: s => s.transitions, event: s => s.events };
for (const k in PICK) fill(k, uniq(all.flatMap(r => r.steps.flatMap(PICK[k]))).map(x => [x, x]));
fill('column', live.map(c => [String(c.i), c.name + ', ' + when(c.run.startedAt)]));
fill('status', D.statuses.filter(s => all.some(r => cells(r).some(c => c.status === s))).map(s => [s, D.names[s]]));
fill('reason', uniq(all.flatMap(r => cells(r).flatMap(reasons))).map(x => [x, x.length > 90 ? x.slice(0, 90) + '…' : x]));
$('head').append(el('tr', {}, el('th', {}, 'Сценарий'), live.map(c => el('th', {}, c.name, c.stale ? el('div', { class: 'mut' }, 'прежний') : ''))));
const out0 = (r, c, name, status) => [el('div', {}, el('strong', {}, r.id), ' — ' + c.name + ': ', el('span', { class: status }, name))];
function detail(r, c) {
  const s = r.cells[c.i], out = [...out0(r, c, s ? nameOf(c, s.status) : 'не выбран', s?.status),
    el('div', { class: 'mut' }, el('a', { href: D.links.source + r.source.file }, r.source.file + (r.source.line ? ':' + r.source.line : '')), D.links.book ? [' · ', el('a', { href: D.links.book + '#sc-' + r.id.replace(/\\//g, '-') }, 'в книге проекта')] : '')];
  if (!s) { const id = r.id, args = c.run.args || []; return [...out, el('p', {}, 'Проверить в этих условиях: ', el('code', {}, 'npx specscript e2e ' + [...args, '--scenario', id].join(' ')))]; }
  if (s.reason) out.push(el('div', {}, s.reason));
  for (const st of s.steps) {
    out.push(el('h3', { 'data-step': st.step }, (s.steps.length > 1 ? 'Шаг ' + st.step + '. ' : '') + (st.title || st.operation) + ' ', el('span', { class: 'mut' }, '(' + TRANSPORT[st.transport] + ') '), el('span', { class: st.status }, D.names[st.status])));
    const m = r.steps[st.step - 1];
    if (m && (m.transitions.length || m.events.length || m.error)) out.push(el('div', { class: 'mut' }, 'По модели: ' + [m.transitions.join(', '), m.events.length ? 'события ' + m.events.join(', ') : '', m.error ? 'отказ ' + m.error : ''].filter(Boolean).join('; ')));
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
  const v = Object.fromEntries(['text', ...Object.keys(PICK), 'column', 'status', 'reason'].map(k => [k, F[k].value])), q = v.text.trim().toLowerCase();
  const found = all.filter(r => (!q || (r.id + ' ' + r.title).toLowerCase().includes(q)) && r.steps.concat(r.steps.length ? [] : [{ none: true }]).some(s => Object.keys(PICK).every(k => !v[k] || !s.none && PICK[k](s).includes(v[k])))
    && Object.entries(r.cells).some(([i, s]) => (v.column ? i === v.column : !old.has(i) || !v.status && !v.reason) && (!v.status || s.status === v.status) && (!v.reason || reasons(s).includes(v.reason))));
  $('count').textContent = 'Показано: ' + found.length + ' из ' + all.length;
  $('scope').textContent = found.length < all.length ? 'Числа — по показанным сценариям.' : 'Слой — условия прогона: повтор в тех же условиях сценариев не прибавляет.';
  $('layers').querySelector('tbody').replaceChildren(...D.layers.map(l => {
    const xs = found.map(r => r.layers[l.layer]).filter(Boolean), n = (...of) => xs.filter(x => of.includes(x)).length, no = n('not_applicable'), can = xs.length - no, cell = (v, cls) => el('td', { class: 'n' + (v && cls ? ' ' + cls : '') }, String(v));
    return el('tr', {}, el('th', {}, l.name), cell(n('passed')), el('td', { class: 'n' }, can + (xs.length && no ? ' (' + Math.floor(can / xs.length * 100) + '%)' : '')), el('td', { class: 'n' }, xs.length + ' из ' + found.length),
      cell(n('partial'), 'partial'), cell(n('failed', 'error', 'blocked'), 'failed'), cell(n('skipped'), 'skipped'), cell(no),
      el('td', { class: 'mut' }, found.length < all.length ? '' : [...Object.entries(l.confirmed).map(([k, v]) => SOURCE[k] + ' ' + v), ...Object.entries(l.checks).map(([k, v]) => ({ access: 'проверок входа ', delivery: 'аварий доставки ', tests: 'других тестов ' })[k] + v)].join(', ')));
  }));
  const shown = new Set(found.map(r => r.id)), no = D.refusals.filter(x => (!v.operation || x.operation === v.operation) && (!v.aggregate || x.operation.startsWith(v.aggregate + '.')) && (shown.has(x.from) || v.operation && !q));
  $('refused').textContent = 'Успешный сценарий с одной правкой, на которую модель отвечает отказом. К сценариям слоёв не прибавляются. Прошли: ' + no.filter(x => x.status === 'passed').length + ' из ' + no.length + '.';
  $('refusals').querySelector('details').open = no.length > 0 && (no.length <= 20 || no.some(x => /failed|error|blocked/.test(x.status)));
  $('refusals').querySelector('tbody').replaceChildren(...no.map(x => el('tr', {}, el('td', {}, x.operation), el('td', {}, x.change), el('td', {}, x.error), el('td', {}, el('code', {}, x.address || '')), el('td', {}, x.from, x.control !== x.from ? el('div', { class: 'mut' }, 'контроль: ' + x.control) : ''), el('td', {}, ...x.runs.map(r => el('div', { class: r.status }, D.names[r.status] + (x.runs.length > 1 ? ' — ' + r.layer : '')))))));
  const both = D.races.filter(x => (!v.operation || x.operations.includes(v.operation)) && (!v.aggregate || x.operations.some(o => o.startsWith(v.aggregate + '.'))) && (shown.has(x.from) || v.operation && !q));
  $('raced').textContent = 'Два запроса доходят до записи в базу одновременно. К сценариям слоёв не прибавляются. Прошли: ' + both.filter(x => x.status === 'passed').length + ' из ' + both.length + '.';
  $('races').querySelector('details').open = both.length > 0 && (both.length <= 20 || both.some(x => /failed|error|blocked/.test(x.status)));
  $('races').querySelector('tbody').replaceChildren(...both.map(x => el('tr', {}, el('td', {}, [...new Set(x.operations)].join(' и ')), el('td', {}, x.name), el('td', {}, x.expected), el('td', {}, x.from), el('td', {}, ...x.runs.map(r => el('div', { class: r.status }, D.names[r.status]))))));
  const ways = D.routes.filter(x => (!v.operation || x.operations.includes(v.operation)) && (!v.aggregate || x.operations.some(o => o.startsWith(v.aggregate + '.'))) && (!x.from || shown.has(x.from) || v.operation && !q));
  $('routed').textContent = 'Маршруты, которые пишет проект, через штатный сервер. К сценариям слоёв не прибавляются. Прошли: ' + ways.filter(x => x.status === 'passed').length + ' из ' + ways.length + '.';
  $('routes').querySelector('details').open = ways.length > 0 && (ways.length <= 20 || ways.some(x => x.status !== 'passed'));
  $('routes').querySelector('tbody').replaceChildren(...ways.map(x => el('tr', {}, el('td', {}, el('code', {}, x.route)), el('td', {}, x.operations.join(', ')), el('td', {}, x.from || ''), el('td', { class: x.status }, D.names[x.status]),
    el('td', {}, x.status === 'passed' ? '' : x.reason || '', x.status !== 'passed' && x.repeat ? el('div', {}, el('code', {}, x.repeat)) : ''))));
  $('rows').replaceChildren(...found.map(r => {
    const tr = el('tr', { 'data-id': r.id }, el('td', {}, el('div', {}, r.title), el('span', { class: 'mut' }, r.id)), live.map(c => {
      const s = r.cells[c.i];
      const b = el('button', { type: 'button', class: c.stale || !s ? 'mut' : s.status, 'data-run': c.run.id }, s ? nameOf(c, s.status) : 'не выбран');
      b.setAttribute('aria-expanded', 'false');
      b.onclick = () => { const open = b.getAttribute('aria-expanded') === 'true'; if (tr.nextSibling && tr.nextSibling.className === 'detail') tr.nextSibling.remove();
        for (const x of tr.querySelectorAll('button')) x.setAttribute('aria-expanded', 'false');
        if (!open) { b.setAttribute('aria-expanded', 'true'); tr.after(el('tr', { class: 'detail' }, el('td', { colspan: live.length + 1 }, detail(r, c)))); } };
      return el('td', {}, b);
    }));
    return tr;
  }));
}
$('filter').addEventListener('input', draw); $('filter').addEventListener('submit', e => e.preventDefault());
$('layers').hidden = D.layers.length < 2; $('refusals').hidden = !D.refusals.length; $('races').hidden = !D.races.length; $('routes').hidden = !D.routes.length;
// из сводки diff: операция — фильтром, сценарий — раскрытой ячейкой (прогон не назван — первой, что не прошла)
function go() {
  const p = new URLSearchParams(location.hash.slice(1)), id = p.get('scenario');
  if (p.get('operation')) F.operation.value = p.get('operation');
  if (id) { for (const k in PICK) F[k].value = ''; F.column.value = F.status.value = F.reason.value = ''; F.text.value = id; }
  draw();
  if (!id) return;
  const tr = [...$('rows').children].find(x => x.dataset.id === id), bs = tr ? [...tr.querySelectorAll('button')] : [], run = p.get('run');
  const b = bs.find(x => run ? x.dataset.run === run : /failed|error|blocked/.test(x.className)) || bs[0];
  if (!b) return;
  b.click();
  ((p.get('step') && tr.nextSibling.querySelector('[data-step="' + Number(p.get('step')) + '"]')) || tr).scrollIntoView({ block: 'center' });
}
addEventListener('hashchange', go); go();
</script></main></body></html>
`;
}

// один случай в нескольких прогонах — одна строка: итог — худший, рядом — чем кончился каждый
function caseRows(m: Matrix, list: ({ id: string; run: string; status: any } & Record<string, any>)[]) {
  const by = new Map<string, any>(), names = new Map(m.runs.map(r => [r.id, columnName(r as any).replace(' + отказы из модели', '')]));
  for (const { run, status, ...x } of list) (by.get(x.id) ?? by.set(x.id, { ...x, runs: [] }).get(x.id)).runs.push({ layer: names.get(run) ?? run, status });
  return [...by.values()].map(x => ({ ...x, status: worst(x.runs.map((r: any) => r.status)) }));
}
const refusalRows = (m: Matrix) => caseRows(m, m.refusals ?? []);

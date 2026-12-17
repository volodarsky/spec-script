// Переходы книги в настоящем браузере (R66), без зависимостей — Chrome через CDP (WebSocket Node 22):
//   node scripts/book-nav.mjs <путь к examples/vetclinic/out/html/scenarios.html>
// Сценарий — на главах ветклиники: поиск скрывает главу, переход по оглавлению, раздел, карточка, повторный щелчок,
// назад/вперёд, пустой результат, видимая цель без сброса поиска, без JavaScript. Chrome — CHROME или стандартный путь macOS.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { resolve } from 'node:path';
const file = resolve(process.argv[2]);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const prof = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'cdp-'));
const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });
const portFile = join(prof, 'DevToolsActivePort');
for (let i = 0; i < 100 && !existsSync(portFile); i++) await new Promise(r => setTimeout(r, 100));
const port = readFileSync(portFile, 'utf8').split('\n')[0];
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let seq = 0; const waits = new Map();
ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); } });
const cmd = (method, params = {}) => new Promise(r => { const id = ++seq; waits.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expr) => { const r = await cmd('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = []; const check = (name, ok, info) => { results.push({ name, ok, info }); console.log(`${ok ? '✔' : '✖'} ${name}${info !== undefined ? ' — ' + JSON.stringify(info) : ''}`); };
await cmd('Page.enable');
const url = 'file://' + file;
await cmd('Page.navigate', { url }); await sleep(800);
const state = (id) => ev(`const el=document.getElementById(${JSON.stringify(id)});const r=el.getBoundingClientRect();
  return {rects: el.getClientRects().length, top: Math.round(r.top), q: document.querySelector('.search input').value, active: document.activeElement===el, hash: location.hash, none: !document.querySelector('.search .none').hidden}`);
const search = (q) => ev(`const i=document.querySelector('.search input');i.value=${JSON.stringify(q)};i.dispatchEvent(new Event('input'));return true`);
const clickToc = (h) => ev(`const a=[...document.querySelectorAll('a[href="#${h}"]')].find(a=>a.getClientRects().length);a.click();await new Promise(r=>setTimeout(r,300));return !!a`);
// 1. ревью: поиск inv/pay-change, затем оглавление → глава записи на приём (скрыта поиском)
await search('inv/pay-change');
const hiddenBefore = await ev(`return document.getElementById('ch-appointment').getClientRects().length`);
check('до перехода: глава скрыта поиском', hiddenBefore === 0, hiddenBefore);
await clickToc('ch-appointment');
let s = await state('ch-appointment');
check('глава: видна, поиск сброшен, вверху экрана, фокус', s.rects > 0 && s.q === '' && (s.top >= 0 && s.top < 40) && s.active, s);
// 2. раздел и карточка — под скрытым предком
await search('inv/pay-change');
const sec = await ev(`return [...document.querySelectorAll('a[href^="#ch-appointment-"]')].map(a=>a.getAttribute('href').slice(1))[0]`);
await ev(`location.hash='#${sec}';await new Promise(r=>setTimeout(r,300));return 1`);
s = await state(sec); check('раздел: виден, поиск сброшен, фокус', s.rects > 0 && s.q === '' && s.active, { sec, ...s });
await search('inv/pay-change');
await ev(`location.hash='#sc-appt-confirm';await new Promise(r=>setTimeout(r,300));return 1`);
const card = await ev(`return document.getElementById('sc-appt-confirm')?'sc-appt-confirm':[...document.querySelectorAll('[id^="sc-appt-"]')][0].id`);
if (card !== 'sc-appt-confirm') await ev(`location.hash='#${card}';await new Promise(r=>setTimeout(r,300));return 1`);
s = await state(card); check('карточка: видна, поиск сброшен', s.rects > 0 && s.q === '', { card, ...s });
// 3. повторный щелчок по тому же адресу после прокрутки
await ev(`scrollTo(0,0);await new Promise(r=>setTimeout(r,100));return 1`);
await clickToc('ch-appointment');            // хеш тот же? сначала ставим, потом щёлкаем ещё раз
await ev(`scrollTo(0,0);await new Promise(r=>setTimeout(r,100));return 1`);
await clickToc('ch-appointment');
s = await state('ch-appointment'); check('повторный щелчок по тому же хешу: снова у цели', (s.top >= 0 && s.top < 40) && s.hash === '#ch-appointment', s);
// 4. назад/вперёд
await clickToc('ch-invoice');
await ev(`history.back();await new Promise(r=>setTimeout(r,400));return 1`);
s = await state('ch-appointment'); check('назад: к прежней цели', s.hash === '#ch-appointment' && (s.top >= 0 && s.top < 40), s);
await ev(`history.forward();await new Promise(r=>setTimeout(r,400));return 1`);
s = await state('ch-invoice'); check('вперёд: к следующей цели', s.hash === '#ch-invoice' && (s.top >= 0 && s.top < 40), s);
// 5. пустой результат
await search('zzzz-нет-такого');
const empty = await ev(`return {none: !document.querySelector('.search .none').hidden, visible: [...document.querySelectorAll('.card')].filter(c=>c.getClientRects().length).length}`);
check('пустой результат: «ничего не найдено», карточек нет', empty.none && empty.visible === 0, empty);
// 6. видимая цель — без лишнего сброса поиска
await search('appt/');
const vis = await ev(`return [...document.querySelectorAll('.card')].find(c=>c.getClientRects().length&&c.id.startsWith('sc-appt'))?.id`);
await ev(`location.hash='#${vis}';await new Promise(r=>setTimeout(r,300));return 1`);
s = await state(vis); check('видимая цель: поиск не сброшен', s.q === 'appt/' && s.rects > 0 && s.active, { vis, ...s });
// 7. без JavaScript: статическая ссылка ведёт к цели, всё видно
await cmd('Emulation.setScriptExecutionDisabled', { value: true });
await cmd('Page.navigate', { url: 'about:blank' }); await sleep(300); await cmd('Page.navigate', { url: url + '#ch-appointment' }); await sleep(800);
const nojs = await cmd('Runtime.evaluate', { expression: `JSON.stringify({rects: document.getElementById('ch-appointment').getClientRects().length, top: Math.round(document.getElementById('ch-appointment').getBoundingClientRect().top), search: document.querySelector('.search').hidden, cards: [...document.querySelectorAll('.card')].filter(c=>c.getClientRects().length).length, all: document.querySelectorAll('.card').length})`, returnByValue: true });
const nj = JSON.parse(nojs.result.result.value);
check('без JS: цель видна и у верха, поиска нет, все карточки видны', nj.rects > 0 && nj.top >= 0 && nj.top < 40 && nj.search && nj.cards === nj.all, nj);
ws.close(); ch.kill();
const bad = results.filter(r => !r.ok).length; console.log(`итог: ${results.length - bad}/${results.length}`); process.exit(bad ? 1 : 0);

// Из tools/specscript — node scripts/check-diagrams.mjs [book|proof]: обычная книга, книга с исполнением; без слова — обе.
// Части независимы: их можно запускать одновременно. Используется Playwright из web ветклиники.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const vet = new URL('../../../examples/vetclinic/', import.meta.url);
const lab = new URL('../../lab/', import.meta.url);
const { chromium } = createRequire(new URL('web/package.json', vet))('@playwright/test');
const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
const file = (project, page) => new URL(`out/html/${page}.html`, project).href;

async function pageAt(width, javaScriptEnabled = true) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, javaScriptEnabled, offline: true });
  page.setDefaultTimeout(30_000);   // страница модели — 2 МБ: на занятой машине отрисовка после поиска идёт дольше 5 с; сама скорость меряется ниже
  page.on('pageerror', e => errors.push(e.message));
  return page;
}

// появление ждём: после перехода на другую страницу она ещё разбирается (на загруженной машине — заметно)
const visible = locator => locator.waitFor({ state: 'visible' });

async function collisions(page, selector) {
  return page.locator(selector).evaluateAll(nodes => nodes.flatMap(parent => {
    const boxes = [...parent.querySelectorAll('rect:not(.erd-hit)')].map(e => e.getBoundingClientRect());
    return boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b =>
      a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1
    ).map(() => parent.getAttribute('aria-label') || 'ER'));
  }));
}

// Вход по постоянному адресу. Сверяем список соседей со стрелками даже у служебных
// таблиц, самоссылок и нескольких FK между одной парой таблиц.
async function checkTableLinks(page, project) {
  const url = file(project, 'schema');
  await page.goto(url);
  const names = await page.locator('.erd-node').evaluateAll(nodes => nodes.map(n => n.dataset.table));
  const edges = await page.locator('.erd polyline').evaluateAll(lines => lines.map(l => [l.dataset.child, l.dataset.parent]));
  for (const name of names) {
    await page.goto(url + '#erd-' + name);
    await page.waitForFunction(t => {
      const info = document.querySelector('.erd output').getBoundingClientRect();
      const header = document.querySelector('#erd-' + t + '.chosen a[aria-expanded=true]')?.getBoundingClientRect();
      return header && info.top >= 0 && info.bottom <= header.top && header.bottom <= innerHeight &&
        header.left >= 0 && header.right <= innerWidth;
    }, name);
    const links = await page.locator('.erd details a').evaluateAll(nodes => nodes.map(a => a.hash).sort());
    const adjacent = edges.filter(pair => pair.includes(name)).map(([a, b]) => '#erd-' + (a === name ? b : a));
    assert.deepEqual(links, adjacent.sort(), name);
  }
}

// Книга с исполнением (render --matrix): короткий прогон через сеть и Postgres, матрица, книга — во временном каталоге
const temp = mkdtempSync(join(tmpdir(), 'specscript-diagrams-'));
// memory — сценарии второго слоя, тестов Go
async function proofBook(project, name, scenarios, memory = []) {
  const cwd = fileURLToPath(project), at = join(temp, name), run = (script, ...args) => new Promise((done, fail) => {
    const p = spawn(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], { cwd });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', d => { out += d; });
    p.on('error', fail); p.on('close', status => done({ status, out }));
  });
  // книгу пишет сам render-matrix.ts: команда render сначала переписала бы out/html, а его читает другая часть проверки
  const cli = (...args) => run('../bin/specscript.ts', ...args), book = (...args) => run('../src/render-matrix.ts', ...args);
  const must = r => assert.equal(r.status, 0, r.out);
  must(await cli('e2e', ...scenarios.flatMap(s => ['--scenario', s]), '--report-dir', join(at, 'run')));
  if (memory.length) must(await cli('e2e', '--tests', 'memory', ...memory.flatMap(s => ['--scenario', s]), '--report-dir', join(at, 'go')));
  must(await cli('e2e', '--merge', join(at, 'run'), ...(memory.length ? ['--merge', join(at, 'go')] : []), '--report-dir', at));
  must(await book('--matrix', at));
  // та же матрица, снятая с другой модели
  const m = JSON.parse(readFileSync(join(at, 'matrix.json'), 'utf8'));
  writeFileSync(join(at, 'old.json'), JSON.stringify({ ...m, candidate: { ...m.candidate, model: 'другая' } }));
  assert.equal((await book('--matrix', join(at, 'old.json'), '--report-dir', join(at, 'old'))).status, 1);
  return (page, dir = 'book') => pathToFileURL(join(at, dir, `${page}.html`)).href;
}

async function checkProof() {
  const [vetBook, labBook] = await Promise.all([proofBook(vet, 'vet', ['inv/pay-part', 'inv/pay-zero', 'inv/pay-paid', 'owner/register-phone-taken'], ['inv/cancel']), proofBook(lab, 'lab', ['l66/start-review'])]);
  for (const width of [1360, 390]) {
    const page = await pageAt(width), fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}: ${page.url()}`);
    await page.goto(vetBook('model') + '#invoice-states');
    const box = page.locator('.states').filter({ has: page.locator('.fsm[aria-label="Все статусы Invoice"]') });
    await fits();
    assert.deepEqual(await collisions(page, '.fsm'), []);
    // исполнена одна из двух команд стрелки Issued → PartiallyPaid; отказ нулевой оплаты других не закрасил
    const layer = box.locator('select[data-proof]');
    await layer.selectOption('http');
    const marks = await box.locator('.fsm a[data-branches]').evaluateAll(as => as.map(a => [a.querySelector('text.run').textContent, a.classList.contains('run-all') || a.classList.contains('run-some')]));
    assert.deepEqual(marks.filter(m => m[1]), [['исполнено 1 из 2', true]]);
    assert.equal(await page.locator('.proof-note').count(), 1);
    // с клавиатуры: отказ → точный шаг в матрице → назад к той же ссылке и раскрытому списку
    await box.locator('details.attempts > summary').focus();
    await page.keyboard.press('Enter');
    const zero = box.locator('details.attempts tr[data-layer=http] a[href*="inv%2Fpay-zero"]');
    const refusal = await box.locator('details.attempts figure').filter({ has: page.locator('a[href*="inv%2Fpay-zero"]') }).innerText();
    assert.match(refusal, /AmountInvalid/);
    assert.match(refusal, /отказ подтверждён: 1/);
    await box.getByRole('button', { name: '+', exact: true }).click();
    const zoom = () => box.evaluate(b => b.dataset.zoom), was = await zoom(), href = await zero.getAttribute('href');
    await zero.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(/e2e\.html#scenario=inv%2Fpay-zero&step=1&run=/);
    await visible(page.getByText('inv/pay-zero').first());
    await page.goBack();
    await page.waitForFunction(h => document.activeElement?.getAttribute('href') === h, href);
    assert.ok(await box.locator('details.attempts').evaluate(d => d.open));
    assert.equal(await zoom(), was);
    // выбранный слой — тоже; у другого слоя свои отметки
    assert.equal(await layer.inputValue(), 'http');
    await layer.selectOption('go');
    assert.deepEqual(await box.locator('.fsm .run-all').evaluateAll(as => as.map(a => a.getAttribute('aria-label').includes('Отменить счёт'))), [true]);
    // таблица: изменённые колонки — с доказательством, остальные — «нет данных»; отказ ограничения — только там, где он был
    await page.goto(vetBook('schema') + '#er-invoice');
    await fits();
    assert.match(await page.locator('#erc-invoice-paid').innerText(), /новое значение Invoice\.paid — inv\/pay-part/);
    assert.match(await page.locator('#erc-invoice-refund_reason').innerText(), /нет данных/);
    await page.goto(vetBook('schema') + '#er-owner');
    assert.match(await page.locator('#er-owner .proof').textContent(), /Отказало ограничение базы: owner_phone_key — owner\/register-phone-taken/);
    assert.doesNotMatch(await page.locator('#er-invoice .proof').textContent(), /Отказало ограничение/);
    // общая таблица: колонки гостя изменились, ключ хозяина — нет
    await page.goto(labBook('schema') + '#er-kno_case');
    assert.match(await page.locator('#erc-kno_case-review_status').textContent(), /новое значение Review\.status/);
    for (const c of ['id', 'title']) assert.match(await page.locator(`#erc-kno_case-${c}`).textContent(), /нет данных/);
    // прежний отчёт: причина есть, отметок нет
    await page.goto(vetBook('model', 'old'));
    assert.match(await page.locator('.proof-note.stale').innerText(), /Отчёт прежний/);
    assert.equal(await page.locator('text.run, .proof').count(), 0);
    await page.close();
  }
  const plain = await pageAt(390, false);
  await plain.goto(vetBook('model'));
  assert.ok(await plain.locator('.fsm text.run').filter({ hasText: 'исполнено 1 из 2' }).count());
  assert.equal(await plain.locator('.proof-pick:visible').count(), 0);
  await plain.goto(vetBook('schema'));
  assert.match(await plain.locator('#erc-invoice-paid').textContent(), /inv\/pay-part/);
  await plain.close();
  // обычная книга и книга с отметками: размер, открытие, поиск — медиана пяти
  const page = await pageAt(1360), median = xs => Math.round(xs.sort((a, b) => a - b)[xs.length >> 1]);
  for (const name of ['model', 'schema']) for (const [title, url] of [['без отметок', file(vet, name)], ['с отметками', vetBook(name)]]) {
    const open = [], search = [];
    for (let i = 0; i < 5; i++) {
      await page.goto(url);
      open.push(await page.evaluate(() => performance.getEntriesByType('navigation')[0].loadEventEnd));
      if (name === 'model') search.push(await page.evaluate(() => { const i = document.querySelector('input[type=search]'), t = performance.now(); i.value = 'оплат'; i.dispatchEvent(new Event('input', { bubbles: true })); void document.body.offsetHeight; return performance.now() - t; }));
    }
    console.log(`  ${name}, ${title}: ${Math.round(readFileSync(new URL(url)).length / 1024)} КБ, открытие ${median(open)} мс${search.length ? `, поиск ${median(search)} мс` : ''}`);
  }
  await page.close();
}

async function checkBook() {
  const page = await pageAt(1360);
  await page.goto(file(vet, 'index'));
  await page.locator('a[href="model.html#model-contexts"]').click();
  const groups = page.locator('#model-contexts + ul');
  assert.deepEqual(await groups.locator('strong').allTextContents(), ['Booking', 'Stock', 'Visits', 'Billing', 'Registry']);
  await groups.locator('a[href="#invoice"]').click();
  assert.ok(page.url().endsWith('#invoice'));
  const search = page.locator('#model-query');
  await search.fill('счет оплату');
  const results = page.locator('#model-results a:visible');
  assert.equal(await results.first().getAttribute('href'), '#pay');
  await search.fill('Invoice.Pay');
  assert.match(await results.first().locator('span').innerText(), /наличными или картой/);
  await search.press('ArrowDown');
  assert.equal(await page.locator(':focus').getAttribute('href'), '#pay');
  await page.keyboard.press('Enter');
  assert.ok(page.url().endsWith('#pay'));
  await search.fill('withinChange');
  await search.press('Enter');
  const rule = page.locator('tr:has(#rule-invoice-withinchange:target)');
  await rule.locator('a[href="#pay"]').click();
  await page.locator('a[href="#evidence-invoice-pay-guard-overpayment"]').click();
  const proof = page.locator('.check-examples[open] li:has(> #evidence-invoice-pay-guard-overpayment:target)');
  await visible(proof.locator('a[href="scenarios.html#sc-inv-pay-change"]'));
  await visible(proof.locator('a[href="scenarios.html#sc-inv-overpay-limit"]'));
  assert.equal(await proof.locator('a[href="scenarios.html#sc-inv-pay-zero"]').count(), 0);
  await search.fill('несуществующее слово');
  assert.equal(await results.count(), 0);
  assert.match(await page.locator('.model-search output').innerText(), /Совпадений нет/);
  await search.press('Escape');
  await visible(page.locator('aside .toc'));
  const invoice = page.locator('.toc li:has(> a[href="#invoice"])');
  assert.ok(await invoice.locator('ol').isHidden());
  await invoice.locator('.sub-toggle').click();
  await visible(invoice.locator('a[href="#invoice-states"]'));
  for (const id of ['sc-inv-pay-change', 'sc-inv-overpay-limit', 'sc-inv-pay-flow.2']) {
    await proof.locator('a[href="scenarios.html#' + id + '"]').click();
    await visible(page.locator('article[id="' + id + '"]:target'));
    await page.goto(file(vet, 'model') + '#evidence-invoice-pay-guard-overpayment');
  }
  // прежний адрес проверки (по номеру) ведёт к ней же
  await page.goto(file(vet, 'model') + '#evidence-invoice-pay-guard-3');
  assert.ok(await page.locator('.check-examples[open] li:has(#evidence-invoice-pay-guard-overpayment) #evidence-invoice-pay-guard-3:target').count());
  await page.locator('main > p a[href="schema.html#erd-invoice_payments"]').click();
  await visible(page.locator('#erd-invoice_payments > a[aria-expanded=true]'));   // раскрывает скрипт страницы — после её загрузки
  await page.locator('.erd output a[href="model.html#invoice"]').click();
  assert.ok(page.url().endsWith('#invoice'));
  await page.goto(file(lab, 'model') + '#review');
  assert.equal(await page.locator('#model-contexts').count(), 0);
  const shared = page.locator('main > p a[href="schema.html#erd-kno_case"]');
  assert.equal(await shared.count(), 2);
  await shared.first().focus();
  await page.keyboard.press('Enter');
  const owners = page.locator('.erd output .er-owners');
  assert.match(await owners.innerText(), /Case.*Review.*review_/);
  await owners.locator('a[href="model.html#case"]').click();
  assert.ok(page.url().endsWith('#case'));
  for (const project of [vet, lab]) {
    await page.goto(file(project, 'model'));
    assert.deepEqual(await collisions(page, '.concept-map'), []);
    const arrow = page.locator(project === vet ? '.concept-edge[data-from=Clinic][data-to=Staff]' :
      '.concept-edge[data-from=Case][data-to=Case]');
    await arrow.focus();
    assert.equal(await page.locator('.concept-map polyline.active').count(), 1);
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('.concept-list[open] a:target').count());
    assert.deepEqual(await collisions(page, '.fsm'), []);
    const agg = project === vet ? 'Invoice' : 'Case';
    const action = page.locator(`.fsm[aria-label="Все статусы ${agg}"] a[data-branches]`).last();
    await action.focus();
    await page.keyboard.press('Enter');
    await visible(page.locator('figure:target'));
    await page.goto(file(project, 'schema') + '#er-map');
    const cards = page.locator('.erd-node');
    assert.deepEqual(await collisions(page, '.erd-canvas'), []);
    await cards.evaluateAll(nodes => nodes.forEach(n => n.querySelector('a').dispatchEvent(new MouseEvent('click', { cancelable: true }))));
    assert.deepEqual(await collisions(page, '.erd-canvas'), []);
    await page.getByRole('button', { name: 'Свернуть всё' }).click();
    assert.equal(await page.locator('.erd-fields[display=inline]').count(), 0);
  }
  await page.goto(file(vet, 'schema') + '#erd-invoice_lines');
  const table = page.locator('#erd-invoice_lines');
  await visible(table.locator('> a[aria-expanded=true]'));
  await page.getByRole('button', { name: 'Только ключи' }).click();
  assert.equal(await table.locator('.erd-fields g[display=inline]').count(), 2);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'SVG' }).click();
  const xml = readFileSync(await (await download).path(), 'utf8');
  assert.ok(xml.includes('<svg') && xml.includes('invoice_lines') && !xml.includes('<script'));
  assert.equal(await page.evaluate(text => new DOMParser().parseFromString(text, 'image/svg+xml').querySelectorAll('parsererror').length, xml), 0);
  const mobile = await pageAt(390);
  await mobile.goto(file(vet, 'model') + '#model-relations');
  await mobile.locator('#model-query').fill('принять оплату');
  await mobile.locator('#model-results a:visible').first().click();
  assert.ok(mobile.url().endsWith('#pay'));
  await mobile.getByRole('button', { name: 'Сбросить поиск' }).click();
  assert.equal(await mobile.locator('#model-query').inputValue(), '');
  const graph = mobile.locator('.concept-map svg');
  const initialWidth = (await graph.boundingBox()).width;
  await mobile.getByRole('button', { name: 'Увеличить схему' }).click();
  assert.ok((await graph.boundingBox()).width > initialWidth);
  await mobile.getByRole('button', { name: 'Вписать схему' }).click();
  assert.equal((await graph.boundingBox()).width, initialWidth);
  await mobile.locator('.concept-node[data-model=Invoice]').click();
  assert.ok(mobile.url().endsWith('#invoice'));
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const project of [vet, lab]) {
    await checkTableLinks(page, project);
    await checkTableLinks(mobile, project);
  }
  await mobile.goto(file(lab, 'model'));
  await mobile.goto(file(lab, 'schema') + '#erd-kno_case');
  await mobile.waitForFunction(() => {
    const owner = document.querySelector('.erd output .er-owners')?.getBoundingClientRect();
    const header = document.querySelector('#erd-kno_case > a').getBoundingClientRect();
    return owner && owner.top >= 0 && owner.bottom <= header.top && header.bottom <= innerHeight;
  });
  assert.equal(await mobile.locator('.erd details[open]').count(), 0);
  await mobile.locator('.erd summary').click();
  await mobile.locator('.erd details a[href="#erd-task"]').first().click();
  await mobile.locator('#erd-task > a[aria-expanded=true]').waitFor();
  assert.equal(await mobile.locator('.erd output a[href="model.html#task"]').count(), 1);
  await mobile.goto(file(vet, 'schema'));
  await mobile.locator('.erd input').fill('clinic_staff_role');
  await mobile.keyboard.press('Enter');
  assert.ok(mobile.url().endsWith('#erd-clinic_staff_role'));
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // «На весь экран»: связи агрегатов и таблицы — одна кнопка; место, масштаб и переход наружу
  for (const reader of [page, mobile]) for (const [project, where, box, pane] of [[vet, 'model', '.concept-full', '.concept-map'], [lab, 'model', '.concept-full', '.concept-map'], [vet, 'schema', '.erd', '.erd-canvas']]) {
    await reader.goto(file(project, where) + (where === 'model' ? '#model-relations' : '#er-map'));
    const area = reader.locator(pane), size = () => area.evaluate(el => [el.clientWidth, el.clientHeight, el.scrollLeft, el.scrollTop]);
    const zoomed = where === 'model', full = reader.locator(box).getByRole('button', { name: 'На весь экран' });
    if (zoomed) await reader.getByRole('button', { name: 'Увеличить схему' }).click();
    await area.evaluate(el => el.scrollTo(60, 20));
    const before = await size();
    await full.focus();
    await reader.keyboard.press('Enter');
    await visible(reader.getByRole('button', { name: 'Выйти' }));
    if (zoomed) {
      assert.ok(await area.evaluate(el => el.getBoundingClientRect().bottom > innerHeight - 20 && el.classList.contains('actual')));
      assert.deepEqual(await collisions(reader, pane), []);
      await reader.getByRole('button', { name: 'Вписать схему' }).click();
      // на широком экране схема видна целиком
      if (reader === page) assert.ok(await area.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
      await reader.getByRole('button', { name: 'Увеличить схему' }).click();
    }
    await reader.getByRole('button', { name: 'Выйти' }).click();
    await visible(full);
    await reader.waitForFunction(([s, was]) => { const el = document.querySelector(s); return el.scrollLeft === was[2] && el.scrollTop === was[3]; }, [pane, before]);
    assert.deepEqual(await size(), before);
    // Escape браузер обрабатывает сам, страница видит только выход: подпись и место возвращаются и без кнопки
    await full.click();
    await visible(reader.getByRole('button', { name: 'Выйти' }));
    await reader.evaluate(() => document.exitFullscreen());
    await visible(full);
    await reader.waitForFunction(([s, was]) => { const el = document.querySelector(s); return el.scrollLeft === was[2] && el.scrollTop === was[3]; }, [pane, before]);
    if (!zoomed) continue;
    await full.click();
    await visible(reader.getByRole('button', { name: 'Выйти' }));
    const id = project === vet ? 'Invoice' : 'Case';
    await reader.locator(`.concept-node[data-model=${id}]`).focus();
    await reader.keyboard.press('Enter');
    await reader.waitForFunction(id => {
      const top = document.getElementById(id).getBoundingClientRect().top;
      return !document.fullscreenElement && location.hash === '#' + id && top >= -5 && top < innerHeight / 2;
    }, id.toLowerCase());
    await full.click();
    await visible(reader.getByRole('button', { name: 'Выйти' }));
    await reader.locator('.concept-edge').first().focus();
    await reader.keyboard.press('Enter');
    await reader.waitForFunction(() => {
      const top = document.querySelector('.concept-list[open] a:target')?.getBoundingClientRect().top;
      return !document.fullscreenElement && top >= -5 && top < innerHeight;
    });
  }
  // Процессы: шаг → переход на полном автомате → обратно; шаг → таблицы на схеме, раскрытие полей, обратно. С клавиатуры
  for (const reader of [page, mobile]) {
    const fits = async () => assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth), reader.url());
    const enter = async link => { await link.focus(); await reader.keyboard.press('Enter'); };
    const back = async () => { await enter(reader.getByRole('link', { name: '← К шагу процесса' })); await reader.waitForURL(/processes\.html#process-taskadded$/); };
    await reader.goto(file(lab, 'processes') + '#process-taskadded');
    await fits();
    const step = reader.locator('li').filter({ has: reader.locator('a[href*="step=process-taskadded&show=Case.OpenWithTasks#"]') }).first();
    await enter(step.locator('a[href*="#fsm-Case-create-"]'));
    await reader.waitForURL(/model\.html\?step=/);
    const states = reader.locator('.states').filter({ has: reader.locator('.fsm[aria-label="Все статусы Case"]') });
    assert.equal(await states.locator('[data-filter=op]').inputValue(), 'Case.OpenWithTasks');
    assert.equal(await states.locator('.fsm-path.on').count(), 1);
    await visible(reader.locator('.lane:target'));
    await fits();
    await back();
    await enter(step.locator('a[href^="schema.html"]'));
    await reader.waitForURL(/schema\.html\?step=/);
    const chosen = () => reader.locator('.erd-node.chosen').evaluateAll(xs => xs.map(x => x.dataset.table).sort());
    assert.deepEqual(await chosen(), ['case_unit_ids', 'kno_case', 'task']);
    await fits();
    await enter(reader.locator('#erd-task > a'));
    assert.deepEqual(await chosen(), ['task']);
    await visible(reader.locator('#erd-task .erd-fields'));
    await enter(reader.locator('#erd-task > a'));
    assert.deepEqual(await chosen(), ['case_unit_ids', 'kno_case', 'task']);
    await back();
    // чужой адрес в запросе ссылкой не становится
    await reader.goto(file(lab, 'model') + '?step=javascript:alert(1)');
    assert.equal(await reader.locator('.step-back').count(), 0);
  }
  // Тема: по системе, выбор действует сразу, на других страницах и после перезагрузки; стили проекта — в обеих темах
  for (const reader of [page, mobile]) {
    const look = () => reader.evaluate(() => { const s = getComputedStyle(document.body), a = getComputedStyle(document.querySelector('main a')); return [document.documentElement.dataset.theme, s.backgroundColor, s.color, a.color].join(' '); });
    const LIGHT = 'light rgb(255, 255, 255) rgb(25, 43, 66)', DARK = 'dark rgb(14, 21, 31) rgb(235, 242, 250)';
    await reader.emulateMedia({ colorScheme: 'dark' });
    await reader.goto(file(vet, 'model'));
    assert.equal(await look(), DARK + ' rgb(111, 207, 192)');
    await reader.getByRole('button', { name: 'Светлая' }).click();
    assert.equal(await look(), LIGHT + ' rgb(31, 122, 109)');
    for (const next of ['index', 'scenarios', 'schema', 'api', 'processes', 'model']) {
      await reader.goto(file(vet, next));
      assert.ok((await look()).startsWith(LIGHT), next);
      assert.ok(await reader.locator('.theme').evaluate(el => el.clientHeight >= el.scrollHeight && el.scrollWidth <= el.clientWidth), next);
      // правила веб-кабинета (nav — flex и другие) в книгу не попали
      if (next === 'api') assert.equal(await reader.locator('.routes').evaluate(el => getComputedStyle(el).display), 'block');
      assert.equal(await reader.locator('.theme [aria-pressed=true]').innerText(), 'Светлая');
      assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth), next);
    }
    await reader.emulateMedia({ colorScheme: 'light' });
    await reader.getByRole('button', { name: 'Тёмная' }).focus();
    await reader.keyboard.press('Enter');
    assert.equal(await look(), DARK + ' rgb(111, 207, 192)');
    await reader.goto(file(lab, 'model'));   // у lab стилей проекта нет
    assert.equal(await look(), DARK + ' rgb(136, 188, 255)');
    await reader.emulateMedia({ media: 'print' });
    assert.ok((await look()).includes('rgb(255, 255, 255) rgb(25, 43, 66)'));
    await reader.emulateMedia({ media: null });
    await reader.getByRole('button', { name: 'Как в системе' }).click();
    assert.ok((await look()).startsWith(LIGHT));
    await reader.emulateMedia({ colorScheme: 'dark' });
    await reader.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    assert.ok((await look()).startsWith(DARK));
    await reader.emulateMedia({ colorScheme: null });
  }
  const plain = await pageAt(390, false);
  for (const reader of [page, plain]) {
    await reader.goto(file(vet, 'scenarios') + '#sc-inv-pay-flow');
    const flow = reader.locator('#sc-inv-pay-flow .timeline');
    assert.deepEqual(await flow.locator('.outcome').evaluateAll(nodes => nodes.map(n => n.className)),
      ['outcome ok', 'outcome warn', 'outcome ok', 'outcome ok']);
    assert.ok(await flow.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
    assert.match(await flow.locator('.outcome').last().innerText(), /К оплате — 0\s₽/);
    await flow.locator('a[href="#sc-inv-pay-flow.2"]').click();
    await visible(reader.locator('.step:target'));
    await flow.locator('.operation').nth(1).click();
    await visible(reader.locator('#pay:target'));
    await reader.locator('a[href="#evidence-invoice-pay-guard-overpayment"]').click();
    await visible(reader.locator('.check-examples[open] li:has(> #evidence-invoice-pay-guard-overpayment:target)'));
  }
  await plain.goto(file(vet, 'model'));
  assert.equal(await plain.getByRole('button', { name: 'На весь экран' }).count(), 0);
  assert.ok(await plain.locator('.theme').isHidden());
  await visible(plain.locator('aside .toc'));
  assert.ok(await plain.locator('#model-query').isHidden());
  await plain.locator('a[href="#evidence-invoice-pay-guard-overpayment"]').click();
  assert.ok(await plain.locator('.check-examples[open] #evidence-invoice-pay-guard-overpayment:target').count());
  await plain.locator('#model-contexts + ul a[href="#clinic"]').click();
  await plain.locator('.concept-edge[data-from=Clinic][data-to=Staff]').click();
  await plain.locator('.concept-list a[href="schema.html#t-clinic_staff_role"]').click();
  await visible(plain.locator('#t-clinic_staff_role:target'));
  await plain.locator('#t-clinic_staff_role + p a[href="model.html#clinic"]').click();
  await visible(plain.locator('#clinic:target'));
  assert.ok(await plain.locator('.fsm-path').count() > 0);
  await plain.locator('.fsm[aria-label="Все статусы Invoice"] a[data-branches]').first().click();
  await visible(plain.locator('figure:target'));
  await plain.goto(file(vet, 'schema'));
  await plain.locator('#erd-invoice_lines > a').click();
  await visible(plain.locator('#er-invoice_lines'));
  await plain.goto(file(lab, 'model') + '#case');
  await plain.locator('main a[href="schema.html#t-kno_case"]:visible').last().click();
  await plain.locator('#t-kno_case + p a[href="#t-kno_case--review"]').click();
  await visible(plain.locator('#t-kno_case--review:target'));
  await plain.locator('#t-kno_case--review + p a[href="model.html#review"]').click();
  await visible(plain.locator('#review:target'));
  // Транзакция и таблицы (1.89): с клавиатуры — раздел, таблица, колонка на схеме; «назад» — раскрытое, фокус и место прежние
  for (const reader of [page, mobile]) {
    await reader.goto(file(vet, 'model') + '#complete');
    const box = reader.locator('#op-tables-visit-complete'), table = box.locator(':scope > details').first();
    await box.locator(':scope > summary').press('Enter');
    await table.locator('summary').press('Enter');
    const column = table.locator('a[href="schema.html#erc-visit-status"]');
    await column.focus();
    const y = await reader.evaluate(() => scrollY);
    await column.press('Enter');
    await reader.waitForURL(/schema\.html#erc-visit-status$/);
    await reader.goBack();
    await visible(column);
    await reader.waitForFunction(y => document.activeElement?.getAttribute('href') === 'schema.html#erc-visit-status' && Math.abs(scrollY - y) < 3, y);
    assert.equal(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  }
  // Покрытие автомата (1.27): стрелка «выставлен → оплачен» — две ветки разных команд, пример есть у каждой;
  // из ветки «частично оплачен → оплачен» — к шагу 3 оплаты по частям и назад. С JavaScript и без, широкий экран и телефон.
  for (const reader of [page, mobile, plain]) {
    await reader.goto(file(vet, 'model') + '#invoice-states');
    assert.deepEqual(await collisions(reader, '.fsm'), []);
    const fsm = reader.locator('.fsm[aria-label="Все статусы Invoice"]');
    const both = fsm.locator('a[data-branches="fsm-Invoice-edge-0 fsm-Invoice-edge-2"]');
    assert.match(await both.locator('text.share').textContent(), /^подтверждено 2 из 2$/);
    assert.match(await both.getAttribute('aria-label'), /подтверждено 2 из 2/);
    await both.click();
    await visible(reader.locator('#fsm-Invoice-edge-0'));
    await visible(reader.locator('#fsm-Invoice-edge-2'));
    assert.match(await reader.locator('#fsm-Invoice-edge-0 .witness').innerText(), /Вся сумма сразу/);
    assert.match(await reader.locator('#fsm-Invoice-edge-2 .witness').innerText(), /Подтверждено сценариями/);
    if (reader !== plain) assert.equal(await reader.locator('.lane.selected').count(), 2);
    await fsm.locator('a[data-branches="fsm-Invoice-edge-5 fsm-Invoice-edge-7"]').click();
    const lane = reader.locator('#fsm-Invoice-edge-5');
    assert.equal(await lane.locator('.witness a[href^="scenarios.html#sc-inv-pay-flow."]').evaluateAll(xs => xs.map(a => a.getAttribute('href')).join()),
      'scenarios.html#sc-inv-pay-flow.3');
    await lane.locator('.witness a[href="scenarios.html#sc-inv-pay-flow.3"]').click();
    assert.ok(reader.url().endsWith('scenarios.html#sc-inv-pay-flow.3'));
    await visible(reader.locator('.step:target'));
    // медленный процессор: без JavaScript Chrome тогда не раскрывает блок после «назад» — это делают стили
    const cpu = reader === plain && await reader.context().newCDPSession(reader);
    if (cpu) await cpu.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await reader.goBack();
    assert.ok(reader.url().endsWith('model.html#fsm-Invoice-edge-5'));
    await visible(reader.locator('#fsm-Invoice-edge-5'));
    if (cpu) await cpu.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  // Колонка на схеме: кто её использует; без JavaScript — ссылка на ту же запись в списке таблиц
  for (const reader of [page, mobile]) {
    await reader.goto(file(vet, 'schema') + '#erd-invoice');
    await reader.locator('#erd-invoice .erd-col[href="#erc-invoice-paid"]').click();
    const used = reader.locator('.erd output .erd-uses');
    await visible(used.locator('a[href="model.html#pay"]').first());
    await visible(used.locator('a[href="model.html#clinicrevenue"]'));
    assert.equal(await reader.locator('.erd-col.picked').count(), 1);
    assert.equal(await reader.locator('#erc-invoice-paid').count(), 1);
    await reader.locator('#erd-invoice .erd-col[href="#erc-invoice-total"]').click();
    assert.equal(await used.count(), 1);
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await plain.goto(file(vet, 'schema') + '#erc-invoice-paid');
  await visible(plain.locator('#erc-invoice-paid'));
  // общая таблица двух агрегатов: запросы обоих, индексы и проверки таблицы
  await page.goto(file(lab, 'schema') + '#er-kno_case');
  const joint = page.locator('#er-kno_case');
  for (const id of ['read-case', 'read-review', 'registry', 'reviewsdone']) assert.ok(await joint.locator(`p > a[href="model.html#${id}"]`).count(), id);
  assert.match(await joint.locator('.er-extra summary').innerText(), /Индексы и проверки · \d+/);
  // Фильтры автомата: схема и карточки остаются, неподходящее бледнеет; сброс возвращает всё; адрес ветки не меняется
  for (const reader of [page, mobile]) {
    await reader.goto(file(vet, 'model') + '#fsm-Invoice-edge-5');
    const box = reader.locator('.states').filter({ has: reader.locator('.fsm[aria-label="Все статусы Invoice"]') });
    const total = await box.locator('.lane').count(), bright = () => box.locator('.lane:not(.off)').evaluateAll(xs => xs.map(x => ({ ...x.dataset, id: x.id })));
    const pick = (name, value) => box.locator(`[data-filter=${name}]`).selectOption(value);
    await pick('status', 'Paid');
    assert.ok((await bright()).length > 0 && (await bright()).every(l => l.from === 'Paid' || l.to === 'Paid'));
    await box.locator('[data-filter=none]').check();
    assert.ok((await bright()).every(l => 'none' in l));
    await box.locator('.fsm-filter button').click();
    assert.equal((await bright()).length, total);
    const role = await box.locator('[data-filter=role] option').nth(1).getAttribute('value');
    await pick('role', role);
    assert.ok((await bright()).every(l => l.roles.split(' ').includes(role)));
    await pick('role', '');
    await pick('path', 'inv/pay-flow');
    const targets = await box.locator('[data-path="inv/pay-flow"] li[data-targets]').evaluateAll(xs => xs.flatMap(x => x.dataset.targets.split(' ')));
    assert.deepEqual((await bright()).map(l => l.id).sort(), [...new Set(targets)].sort());
    assert.match(await box.locator('.fsm-filter output').innerText(), /Шаги: 1\)/);
    assert.equal(await box.locator('.lane').count(), total);
    assert.ok(reader.url().endsWith('#fsm-Invoice-edge-5'));
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  // без JavaScript: панели нет, путь сценария — текстом
  await plain.goto(file(vet, 'model') + '#invoice-states');
  assert.equal(await plain.locator('.fsm-filter:visible').count(), 0);
  await plain.locator('.paths').filter({ has: plain.locator('[data-path="inv/pay-flow"]') }).locator('summary').first().click();
  await visible(plain.locator('[data-path="inv/pay-flow"]'));
  // отказ в пути: статус, в котором команда отказала, выделен
  await page.goto(file(lab, 'model'));
  const refusal = page.locator('.paths li[data-refused][data-at]').first(), at = await refusal.getAttribute('data-at');
  const holder = page.locator('.states').filter({ has: refusal });
  await holder.locator('[data-filter=path]').selectOption(await refusal.locator('xpath=ancestor::*[@data-path]').getAttribute('data-path'));
  assert.ok(await holder.locator(`.fsm-node.refused[data-state="${at}"]`).count());
  await page.goto(file(lab, 'model'));
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.deepEqual(await collisions(page, '.fsm'), []);
  }
  // Сквозной маршрут (S3): правило → команда → переход → назад → колонка → команда → событие → обработчик и команда → сценарий
  const ids = new Map();
  for (const project of [vet, lab]) for (const name of ['model', 'schema']) {
    await page.goto(file(project, name));
    ids.set(file(project, name), new Set(await page.locator('[id]').evaluateAll(xs => xs.map(x => x.id))));
  }
  for (const project of [vet, lab]) {
    await page.goto(file(project, 'model'));
    const links = await page.locator('main a[href*="#fsm-"], main a[href*="#erc-"]').evaluateAll(xs => xs.map(a => new URL(a.getAttribute('href'), location.href).href));
    assert.ok(links.some(h => h.includes('#erc-')) && links.some(h => h.includes('#fsm-')));
    assert.deepEqual([...new Set(links)].filter(h => !ids.get(h.split('#')[0])?.has(decodeURIComponent(h.split('#')[1]))), []);
  }
  // Входы команды (K11): все маршруты ведут к операциям страницы API, вызов — к вызывающей команде; «назад» — к команде
  for (const project of [vet, lab]) {
    await page.goto(file(project, 'api'));
    const known = new Set(await page.locator('[id^="op-"]').evaluateAll(xs => xs.map(x => x.id)));
    await page.goto(file(project, 'model'));
    const used = await page.locator('main a[href^="api.html#op-"]').evaluateAll(xs => xs.map(a => a.getAttribute('href').split('#')[1]));
    assert.ok(used.length > 50);
    assert.deepEqual(used.filter(x => !known.has(x)), []);
  }
  for (const reader of [page, mobile, plain]) {
    await reader.goto(file(vet, 'model') + '#pay');
    await reader.locator('main a[href="api.html#op-pay"]').first().focus();
    await reader.keyboard.press('Enter');
    await visible(reader.locator('#op-pay:target'));
    await reader.goBack();
    assert.ok(reader.url().endsWith('model.html#pay'));
    const calls = reader.locator('main li:has(> strong:text-is("Откуда вызывается:"))').filter({ has: reader.locator('a[href="#givedrug"]') }).first();
    await calls.locator('a[href="#givedrug"]').click();
    await visible(reader.locator('#givedrug:target'));
  }
  for (const reader of [page, mobile, plain]) {
    await reader.goto(file(vet, 'model') + '#rule-invoice-withinchange');
    await reader.locator('tr:has(#rule-invoice-withinchange) a[href="#pay"]').click();
    const where = reader.locator('main li:has(> strong:text-is("Где это видно:"))').filter({ has: reader.locator('a[href="schema.html#erc-invoice-paid"]') }).first();
    await where.locator('a[href="#fsm-Invoice-edge-0"]').click();
    await visible(reader.locator('#fsm-Invoice-edge-0:target'));
    await reader.goBack();
    assert.ok(reader.url().endsWith('#pay'));
    await where.locator('a[href="schema.html#erc-invoice-paid"]').focus();
    await reader.keyboard.press('Enter');
    const column = reader.locator('#erc-invoice-paid:target');
    await visible(column);
    await column.locator('a[href="model.html#pay"]').first().evaluate(a => { for (let d = a.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; });
    await column.locator('a[href="model.html#pay"]').first().click();
    await visible(reader.locator('#pay:target'));
    await reader.locator('main li a[href="#paymentreceived"]').first().click();
    const event = reader.locator('#paymentreceived + ul');
    assert.match(await event.innerText(), /Обрабатывает:.*не указано/);
    await event.locator('a[href="#pay"]').click();
    await reader.locator('main li a[href="scenarios.html#sc-inv-pay-part"]:visible').first().click();
    await visible(reader.locator('article[id="sc-inv-pay-part"]:target'));
    await reader.goBack();
    assert.ok(reader.url().endsWith('model.html#pay'));
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  assert.match(await page.locator('#paybyinsurance ~ ul').first().innerText(), /указан в profile.yaml.*effects\.go/);
  // «Назад» с другой страницы: фильтр, раскрытые ветки, масштаб, место и фокус прежние
  for (const reader of [page, mobile]) {
    await reader.goto(file(vet, 'model') + '#invoice-states');
    const box = reader.locator('.states').filter({ has: reader.locator('.fsm[aria-label="Все статусы Invoice"]') });
    await box.locator('[data-filter=status]').selectOption('Paid');
    await box.getByRole('button', { name: '+', exact: true }).click();
    await box.getByRole('button', { name: 'Все переходы' }).click();
    const away = box.locator('#fsm-Invoice-edge-5 .witness a').first(), href = await away.getAttribute('href');
    await away.scrollIntoViewIfNeeded();
    const look = () => reader.evaluate(() => ({ y: Math.round(scrollY), open: [...document.querySelectorAll('details')].map(d => +d.open).join(''), dim: document.querySelectorAll('.lane.off').length,
      zoom: [...document.querySelectorAll('.states')].map(b => b.dataset.zoom ?? '').join() }));
    const was = await look();
    assert.ok(was.dim && was.zoom.includes('large'));
    await away.click();
    await visible(reader.locator('.step:target, article:target').first());
    await reader.goBack();
    await reader.waitForFunction(h => document.activeElement?.getAttribute('href') === h, href);
    assert.deepEqual(await look(), was);
    await reader.goto(file(vet, 'schema') + '#erd-invoice');
    await reader.locator('#erd-invoice .erd-col[href="#erc-invoice-paid"]').click();
    await reader.getByRole('button', { name: 'Увеличить' }).click();
    const view = () => reader.evaluate(() => { const p = document.querySelector('.erd-canvas'); return { x: p.scrollLeft, y: p.scrollTop, width: p.firstElementChild.style.width, info: document.querySelector('.erd output').textContent, page: Math.round(scrollY) }; });
    const use = reader.locator('.erd output .erd-uses a[href="model.html#pay"]').first();
    await use.scrollIntoViewIfNeeded();
    const before = await view();
    await use.click();
    await visible(reader.locator('#pay:target'));
    await reader.goBack();
    await reader.waitForFunction(() => document.activeElement?.getAttribute('href') === 'model.html#pay');
    assert.deepEqual(await view(), before);
  }
  console.log('✔ На весь экран — связи агрегатов и таблицы; тема и стили проекта');
  console.log('✔ Покрытие автоматов: доля веток на стрелке, примеры ветки, переход к шагу и назад');
  console.log('✔ ER: кто использует колонку, общая таблица, индексы и проверки');
  console.log('✔ Фильтры автомата и путь сценария с отказом');
  console.log('✔ Маршрут от правила до сценария и обратно; «назад» возвращает фильтры, масштаб, место и фокус');
  console.log('✔ Поиск, сценарии проверок, контексты, агрегаты, автоматы и ER в Chrome, клавиатура, телефон, экспорт SVG и работа без JavaScript');
}

const part = process.argv[2];
try {
  assert.ok([undefined, 'book', 'proof'].includes(part), 'check-diagrams.mjs [book|proof]');
  if (part !== 'proof') await checkBook();
  if (part !== 'book') {
    await checkProof();
    console.log('✔ Исполнение на схемах: переходы, отказы, колонки, ограничение, прежний отчёт');
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); rmSync(temp, { recursive: true, force: true }); }

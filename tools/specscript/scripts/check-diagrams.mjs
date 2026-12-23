// Из tools/specscript — node scripts/check-diagrams.mjs. Используется Playwright из web ветклиники.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const vet = new URL('../../../examples/vetclinic/', import.meta.url);
const lab = new URL('../../lab/', import.meta.url);
const { chromium } = createRequire(new URL('web/package.json', vet))('@playwright/test');
const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
const file = (project, page) => new URL(`out/html/${page}.html`, project).href;

async function pageAt(width, javaScriptEnabled = true) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, javaScriptEnabled, offline: true });
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  return page;
}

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

try {
  const page = await pageAt(1360);
  await page.goto(file(vet, 'index'));
  await page.locator('a[href="model.html#model-contexts"]').click();
  const groups = page.locator('#model-contexts + ul');
  assert.deepEqual(await groups.locator('strong').allTextContents(), ['Booking', 'Visits', 'Billing', 'Registry']);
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
  assert.ok(await proof.locator('a[href="scenarios.html#sc-inv-pay-change"]').isVisible());
  assert.ok(await proof.locator('a[href="scenarios.html#sc-inv-overpay-limit"]').isVisible());
  assert.equal(await proof.locator('a[href="scenarios.html#sc-inv-pay-zero"]').count(), 0);
  await search.fill('несуществующее слово');
  assert.equal(await results.count(), 0);
  assert.match(await page.locator('.model-search output').innerText(), /Совпадений нет/);
  await search.press('Escape');
  assert.ok(await page.locator('aside .toc').isVisible());
  const invoice = page.locator('.toc li:has(> a[href="#invoice"])');
  assert.ok(await invoice.locator('ol').isHidden());
  await invoice.locator('.sub-toggle').click();
  assert.ok(await invoice.locator('a[href="#invoice-states"]').isVisible());
  for (const id of ['sc-inv-pay-change', 'sc-inv-overpay-limit', 'sc-inv-pay-flow.2']) {
    await proof.locator('a[href="scenarios.html#' + id + '"]').click();
    assert.ok(await page.locator('article[id="' + id + '"]:target').isVisible());
    await page.goto(file(vet, 'model') + '#evidence-invoice-pay-guard-overpayment');
  }
  // прежний адрес проверки (по номеру) ведёт к ней же
  await page.goto(file(vet, 'model') + '#evidence-invoice-pay-guard-3');
  assert.ok(await page.locator('.check-examples[open] li:has(#evidence-invoice-pay-guard-overpayment) #evidence-invoice-pay-guard-3:target').count());
  await page.locator('main > p a[href="schema.html#erd-invoice_payments"]').click();
  assert.equal(await page.locator('#erd-invoice_payments > a').getAttribute('aria-expanded'), 'true');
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
    assert.ok(await page.locator('figure:target').isVisible());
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
  assert.equal(await table.locator('> a').getAttribute('aria-expanded'), 'true');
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
  const plain = await pageAt(390, false);
  for (const reader of [page, plain]) {
    await reader.goto(file(vet, 'scenarios') + '#sc-inv-pay-flow');
    const flow = reader.locator('#sc-inv-pay-flow .timeline');
    assert.deepEqual(await flow.locator('.outcome').evaluateAll(nodes => nodes.map(n => n.className)),
      ['outcome ok', 'outcome warn', 'outcome ok', 'outcome ok']);
    assert.ok(await flow.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
    assert.match(await flow.locator('.outcome').last().innerText(), /К оплате — 0\s₽/);
    await flow.locator('a[href="#sc-inv-pay-flow.2"]').click();
    assert.ok(await reader.locator('.step:target').isVisible());
    await flow.locator('.operation').nth(1).click();
    assert.ok(await reader.locator('#pay:target').isVisible());
    await reader.locator('a[href="#evidence-invoice-pay-guard-overpayment"]').click();
    assert.ok(await reader.locator('.check-examples[open] li:has(> #evidence-invoice-pay-guard-overpayment:target)').isVisible());
  }
  await plain.goto(file(vet, 'model'));
  assert.ok(await plain.locator('aside .toc').isVisible());
  assert.ok(await plain.locator('#model-query').isHidden());
  await plain.locator('a[href="#evidence-invoice-pay-guard-overpayment"]').click();
  assert.ok(await plain.locator('.check-examples[open] #evidence-invoice-pay-guard-overpayment:target').count());
  await plain.locator('#model-contexts + ul a[href="#clinic"]').click();
  await plain.locator('.concept-edge[data-from=Clinic][data-to=Staff]').click();
  await plain.locator('.concept-list a[href="schema.html#t-clinic_staff_role"]').click();
  assert.ok(await plain.locator('#t-clinic_staff_role:target').isVisible());
  await plain.locator('#t-clinic_staff_role + p a[href="model.html#clinic"]').click();
  assert.ok(await plain.locator('#clinic:target').isVisible());
  assert.ok(await plain.locator('.fsm-path').count() > 0);
  await plain.locator('.fsm[aria-label="Все статусы Invoice"] a[data-branches]').first().click();
  assert.ok(await plain.locator('figure:target').isVisible());
  await plain.goto(file(vet, 'schema'));
  await plain.locator('#erd-invoice_lines > a').click();
  assert.ok(await plain.locator('#er-invoice_lines').isVisible());
  await plain.goto(file(lab, 'model') + '#case');
  await plain.locator('main a[href="schema.html#t-kno_case"]').last().click();
  await plain.locator('#t-kno_case + p a[href="#t-kno_case--review"]').click();
  assert.ok(await plain.locator('#t-kno_case--review:target').isVisible());
  await plain.locator('#t-kno_case--review + p a[href="model.html#review"]').click();
  assert.ok(await plain.locator('#review:target').isVisible());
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
    assert.ok(await reader.locator('#fsm-Invoice-edge-0').isVisible());
    assert.ok(await reader.locator('#fsm-Invoice-edge-2').isVisible());
    assert.match(await reader.locator('#fsm-Invoice-edge-0 .witness').innerText(), /Вся сумма сразу/);
    assert.match(await reader.locator('#fsm-Invoice-edge-2 .witness').innerText(), /Подтверждено сценариями/);
    if (reader !== plain) assert.equal(await reader.locator('.lane.selected').count(), 2);
    await fsm.locator('a[data-branches="fsm-Invoice-edge-5 fsm-Invoice-edge-7"]').click();
    const lane = reader.locator('#fsm-Invoice-edge-5');
    assert.equal(await lane.locator('.witness a[href^="scenarios.html#sc-inv-pay-flow."]').evaluateAll(xs => xs.map(a => a.getAttribute('href')).join()),
      'scenarios.html#sc-inv-pay-flow.3');
    await lane.locator('.witness a[href="scenarios.html#sc-inv-pay-flow.3"]').click();
    assert.ok(reader.url().endsWith('scenarios.html#sc-inv-pay-flow.3'));
    assert.ok(await reader.locator('.step:target').isVisible());
    await reader.goBack();
    assert.ok(reader.url().endsWith('model.html#fsm-Invoice-edge-5'));
    assert.ok(await reader.locator('#fsm-Invoice-edge-5').isVisible());
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  // Колонка на схеме: кто её использует; без JavaScript — ссылка на ту же запись в списке таблиц
  for (const reader of [page, mobile]) {
    await reader.goto(file(vet, 'schema') + '#erd-invoice');
    await reader.locator('#erd-invoice .erd-col[href="#erc-invoice-paid"]').click();
    const used = reader.locator('.erd output .erd-uses');
    assert.ok(await used.locator('a[href="model.html#pay"]').first().isVisible());
    assert.ok(await used.locator('a[href="model.html#clinicrevenue"]').isVisible());
    assert.equal(await reader.locator('.erd-col.picked').count(), 1);
    assert.equal(await reader.locator('#erc-invoice-paid').count(), 1);
    await reader.locator('#erd-invoice .erd-col[href="#erc-invoice-total"]').click();
    assert.equal(await used.count(), 1);
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await plain.goto(file(vet, 'schema') + '#erc-invoice-paid');
  assert.ok(await plain.locator('#erc-invoice-paid').isVisible());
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
  await plain.locator('.paths summary').first().click();
  assert.ok(await plain.locator('[data-path="inv/pay-flow"]').isVisible());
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
  assert.deepEqual(errors, []);
  console.log('✔ Покрытие автоматов: доля веток на стрелке, примеры ветки, переход к шагу и назад');
  console.log('✔ ER: кто использует колонку, общая таблица, индексы и проверки');
  console.log('✔ Фильтры автомата и путь сценария с отказом');
  console.log('✔ Поиск, сценарии проверок, контексты, агрегаты, автоматы и ER в Chrome, клавиатура, телефон, экспорт SVG и работа без JavaScript');
} finally { await browser.close(); }

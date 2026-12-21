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

try {
  const page = await pageAt(1360);
  for (const project of [vet, lab]) {
    await page.goto(file(project, 'model'));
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
  assert.equal(await table.locator('a').getAttribute('aria-expanded'), 'true');
  await page.getByRole('button', { name: 'Только ключи' }).click();
  assert.equal(await table.locator('.erd-fields g[display=inline]').count(), 2);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'SVG' }).click();
  const xml = readFileSync(await (await download).path(), 'utf8');
  assert.ok(xml.includes('<svg') && xml.includes('invoice_lines') && !xml.includes('<script'));
  assert.equal(await page.evaluate(text => new DOMParser().parseFromString(text, 'image/svg+xml').querySelectorAll('parsererror').length, xml), 0);
  const mobile = await pageAt(390);
  await mobile.goto(file(vet, 'schema'));
  await mobile.locator('.erd input').fill('clinic_staff_role');
  await mobile.keyboard.press('Enter');
  assert.ok(mobile.url().endsWith('#erd-clinic_staff_role'));
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const plain = await pageAt(390, false);
  await plain.goto(file(vet, 'model'));
  assert.ok(await plain.locator('.fsm-path').count() > 0);
  await plain.locator('.fsm[aria-label="Все статусы Invoice"] a[data-branches]').first().click();
  assert.ok(await plain.locator('figure:target').isVisible());
  await plain.goto(file(vet, 'schema'));
  await plain.locator('#erd-invoice_lines a').click();
  assert.ok(await plain.locator('#er-invoice_lines').isVisible());
  assert.deepEqual(errors, []);
  console.log('✔ Автоматы и ER в Chrome, клавиатура, телефон, экспорт SVG и работа без JavaScript');
} finally { await browser.close(); }

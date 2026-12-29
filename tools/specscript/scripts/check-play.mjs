// 400 в консоли — ответ на неверное значение в форме: он ожидаем.
// Из tools/specscript — node scripts/check-play.mjs [снимок.png]. Страница specscript play в Chrome (Playwright из web ветклиники).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const vet = new URL('../../../examples/vetclinic/', import.meta.url);
const { chromium } = createRequire(new URL('web/package.json', vet))('@playwright/test');
const server = spawn(process.execPath, [fileURLToPath(new URL('../src/play.ts', import.meta.url)), '--no-open'], { cwd: fileURLToPath(vet) });
let browser;
try {
  const url = await new Promise((ok, fail) => {
    let s = '';
    server.stdout.setEncoding('utf8').on('data', d => { const m = /http:\/\/127\.0\.0\.1:\d+\//.exec(s += d); if (m) ok(m[0]); });
    server.on('exit', () => fail(new Error(`play не запустился: ${s}`)));
  });
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } }), errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/status of 400/.test(m.text())) errors.push(m.text()); });
  const outcome = text => page.locator('#outcome', { hasText: text }).waitFor();
  await page.goto(url + '#inv%2Fpay-part');
  await outcome('Команда выполнена');
  await page.getByText('Вход как в сценарии.').waitFor();
  const amount = page.getByLabel(/^(Сумма|сумма).*в копейках/).first();
  await amount.fill('99999999');
  await outcome('Overpayment');
  assert.equal(await page.locator('#result .no', { hasText: 'отказ' }).count(), 1);
  assert.equal(await page.getByRole('table').count(), 0);
  await amount.fill('много');
  await outcome('целое число копеек');
  await amount.fill('230000');
  await outcome('Команда выполнена');
  await page.locator('#note', { hasText: 'Вход изменён.' }).waitFor();
  assert.ok(await page.getByRole('table').count() > 1);
  if (process.argv[2]) await page.screenshot({ path: process.argv[2], fullPage: true });
  await page.getByLabel('Роль').selectOption('Owner');
  await outcome('ActorNotAllowed');
  await page.getByRole('button', { name: 'Вернуть как в сценарии' }).click();
  await page.locator('#note', { hasText: 'Вход как в сценарии.' }).waitFor();
  // поиск и сценарий с шагами
  await page.getByLabel('Найти действие').fill('шаг 2');
  const step = page.locator('#action option', { hasText: 'шаг 2' }).first();
  await page.locator('#action').selectOption(await step.getAttribute('value'));
  await page.getByText('До этого действия выполняются шаги').waitFor();
  await page.getByRole('heading', { name: 'Шаги до команды' }).waitFor();
  assert.match(page.url(), /%2F2$/);
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'на телефоне страница шире экрана');
  assert.deepEqual(errors, []);
  console.log('✔ Исследование в Chrome: правка входа, отказ, ошибка ввода, роль, возврат, шаги, телефон');
} finally { await browser?.close(); server.kill(); }

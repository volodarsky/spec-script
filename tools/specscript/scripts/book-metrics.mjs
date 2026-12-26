// Книга в браузере: размер страниц, время открытия и отклик поиска. Из tools/specscript:
//   node scripts/book-metrics.mjs [--times N] [каталог проекта …]   (по умолчанию — ветклиника и lab)
// --times N — большая книга: содержимое <main> повторено N раз (адреса у копий свои). Это нагрузка на
// браузер и поиск, а не настоящая модель. Файлы — во временном каталоге, книга проекта не меняется.
// Числа зависят от машины: сравнивать прогоны на одной и той же. Пять открытий, в отчёте — медиана и разброс.
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const vet = new URL('../../../examples/vetclinic/', import.meta.url);
const { chromium } = createRequire(new URL('web/package.json', vet))('@playwright/test');
const args = process.argv.slice(2), at = args.indexOf('--times'), times = at < 0 ? 1 : Number(args.splice(at, 2)[1]);
if (!Number.isInteger(times) || times < 1 || times > 50) { console.error('--times — целое число от 1 до 50'); process.exit(2); }
const projects = args.length ? args : ['../../examples/vetclinic', '../lab'];
const temp = mkdtempSync(join(tmpdir(), 'specscript-book-'));
function enlarged(path, name) {
  const copy = (html, k) => (k ? html.replace(/ (id|data-table|data-child|data-parent)="([^"]+)"/g, ` $1="$2-x${k}"`).replace(/ href="#([^"]+)"/g, ` href="#$1-x${k}"`) : html);
  const repeat = (html, tag) => html.replace(new RegExp(`(<${tag}[^>]*>)([\\s\\S]*)(</${tag}>)`), (_, a, body, b) => a + Array.from({ length: times }, (_, k) => copy(body, k)).join('') + b);
  const out = join(temp, `${name}.html`);
  writeFileSync(out, repeat(readFileSync(path, 'utf8'), 'main'));
  return out;
}
const RUNS = 5, median = xs => [...xs].sort((a, b) => a - b)[xs.length >> 1], ms = xs => `${median(xs)} мс (${Math.min(...xs)}–${Math.max(...xs)})`;
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const project of projects) {
    console.log(project + (times > 1 ? ` × ${times}` : ''));
    for (const name of ['index', 'model', 'scenarios', 'schema', 'api', 'processes']) {
      const own = resolve(project, 'out/html', `${name}.html`);
      if (!existsSync(own)) { console.log(`  ${name}: страницы нет`); continue; }
      const path = times > 1 ? enlarged(own, name) : own;
      for (const width of [1360, 390]) {
        const open = [], find = [];
        let nodes = 0, field;
        for (let i = 0; i < RUNS; i++) {
          const page = await browser.newPage({ viewport: { width, height: 900 }, offline: true });
          await page.goto(pathToFileURL(path).href, { waitUntil: 'load' });
          open.push(await page.evaluate(() => Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd)));
          nodes = await page.evaluate(() => document.getElementsByTagName('*').length);
          // первое поле поиска страницы: ввод и перерисовка до следующего кадра
          const t = await page.evaluate(() => {
            const input = [...document.querySelectorAll('input')].find(x => /search|text/.test(x.type) && x.offsetParent);
            if (!input) return null;
            const from = performance.now();
            input.value = 'о'; input.dispatchEvent(new Event('input', { bubbles: true }));
            return new Promise(done => requestAnimationFrame(() => setTimeout(() => done({ ms: Math.round(performance.now() - from), id: input.id || input.placeholder }))));
          });
          if (t) { find.push(t.ms); field = t.id; }
          await page.close();
        }
        console.log(`  ${name}, ширина ${width}: ${(statSync(path).size / 1024).toFixed(0)} КБ, элементов ${nodes}, открытие ${ms(open)}${find.length ? `, поиск «${field}» ${ms(find)}` : ''}`);
      }
    }
  }
} finally { await browser.close(); rmSync(temp, { recursive: true, force: true }); }

// Крупная схема в книге: синтетическая модель на N таблиц одной схемой. Из tools/specscript:
//   node scripts/schema-metrics.mjs [N …]   (по умолчанию 25 100 200)
// В отличие от book-metrics --times это одна большая схема, а не копии маленькой. У таблицы восемь полей и до трёх ссылок на прежние.
// Меряется сборка книги и работа со схемой: открытие, поиск, раскрытие таблицы, все поля, масштаб. Числа зависят от машины.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const TOOLS = resolve(import.meta.dirname, '..');
const { chromium } = createRequire(new URL('../../../examples/vetclinic/web/package.json', import.meta.url))('@playwright/test');
const sizes = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [25, 100, 200];
if (sizes.some(n => !Number.isInteger(n) || n < 2 || n > 1000)) { console.error('N — целое число от 2 до 1000'); process.exit(2); }

function model(n) {
  const one = i => {
    // ссылки — на соседа, на середину и на общий справочник: схема связная, у первой таблицы много входящих
    const refs = i ? [...new Set([i - 1, i >> 1, 0])] : [];
    return `enum S${i} { Open, Closed }
@aggregate @initial(S${i}.Open) @sample(#{ id: "t${i}-1", ${refs.map(r => `ref${r}Id: "t${r}-1", `).join('')}title: "x", amount: 1, count: 0, active: true, code: "c", note: "n" })
model Table${i} { id: string; @status status: S${i}; ${refs.map(r => `@ref(Table${r}, "ref${r}") ref${r}Id: string; `).join('')}title: string; amount: int64; count: int32; active: boolean; code: string; note: string; }
@commands(Table${i}) interface Table${i}Commands {
  @by(Actor.Clerk) @from(S${i}.Open) @branch(#{ to: S${i}.Closed, set: #{ count: "self.count + 1" }, emits: #[] }) Close(): void;
}`;
  };
  return `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\nenum Actor { Clerk }\n${Array.from({ length: n }, (_, i) => one(i)).join('\n')}\n`;
}

const RUNS = 5, median = xs => [...xs].sort((a, b) => a - b)[xs.length >> 1], ms = xs => `${median(xs)} (${Math.min(...xs)}–${Math.max(...xs)})`;
const root = mkdtempSync(join(tmpdir(), 'specscript-schema-')), browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const n of sizes) {
    const dir = join(root, String(n));
    for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
    symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
    writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\nrender: { html: true }\n');
    writeFileSync(join(dir, 'tsp/main.tsp'), model(n));
    writeFileSync(join(dir, 'spec/t.scenarios.yaml'), `sections: { main: { title: Т, text: Т } }
scenarios:
  - { id: t/close, section: main, title: Закрыть, given: { Table0: { status: Open } }, when: { Close: {}, by: Clerk }, then: { Table0: { status: Closed } } }
`);
    const from = performance.now(), r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'render'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status) throw new Error(`render, таблиц ${n}: ${(r.stderr || r.stdout).slice(-600)}`);
    const file = join(dir, 'out/html/schema.html');
    console.log(`Таблиц ${n}: сборка книги ${Math.round(performance.now() - from)} мс, страница схемы ${(statSync(file).size / 1024).toFixed(0)} КБ`);
    for (const width of [1360, 390]) {
      const got = {}, add = (k, v) => (got[k] ??= []).push(v);
      for (let i = 0; i < RUNS; i++) {
        const page = await browser.newPage({ viewport: { width, height: 900 }, offline: true });
        page.setDefaultTimeout(60000);
        await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
        add('открытие', await page.evaluate(() => Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd)));
        // действие и перерисовка до следующего кадра
        const steps = await page.evaluate(async () => {
          const box = document.getElementById('er-map'), out = {}, press = t => { const b = [...box.querySelectorAll('button')].find(x => x.textContent === t); if (!b) throw new Error(`нет кнопки «${t}»`); b.click(); };
          const take = (name, act) => new Promise(done => { const from = performance.now(); act(); requestAnimationFrame(() => setTimeout(() => { out[name] = Math.round(performance.now() - from); done(); })); });
          const input = box.querySelector('input'), nodes = [...box.querySelectorAll('.erd-node')];
          await take('поиск', () => { input.value = 'table'; input.dispatchEvent(new Event('input', { bubbles: true })); });
          await take('раскрыть таблицу', () => nodes[0].querySelector('a').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
          await take('увеличить', () => press('+'));
          await take('только ключи', () => press('Только ключи'));
          await take('свернуть всё', () => press('Свернуть всё'));
          return out;
        });
        for (const [k, v] of Object.entries(steps)) add(k, v);
        await page.close();
      }
      console.log(`  ширина ${width}, мс: ${Object.entries(got).map(([k, xs]) => `${k} ${ms(xs)}`).join(', ')}`);
    }
  }
} finally { await browser.close(); rmSync(root, { recursive: true, force: true }); }

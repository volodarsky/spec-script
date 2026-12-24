// Стили проекта в книге: render.css профиля и переменные темы.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { projectCss } from './project-css.ts';
import { COLOR_CSS, themeHtml } from './reading/theme.ts';

function project(t: { after: (f: () => void) => void }, files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-css-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); }
  return dir;
}

test('render.css: файлы по порядку, @import со слоем и условиями, шрифты и картинки — внутри страницы', t => {
  const dir = project(t, {
    'docs/book.css': '@charset "utf-8";\n/* @import "нет.css"; url(нет.png) */\n@import url("../web/app.css") layer(app);\n@import \'print.css\' print;\n@import "s.css" supports(display: grid) screen and (min-width: 1px);\n:root{--book-link:var(--accent)}',
    'docs/print.css': 'p{color:red}', 'docs/s.css': 'i{color:blue}',
    'web/app.css': '@font-face{src:url(fonts/a.woff2?v=1) format("woff2")}\n.i{background:url("i.svg#x")}\n.d{background:url(data:image/png;base64,AA)}\n.s::after{content:"url(нет.png) </style>"}',
    'web/fonts/a.woff2': 'F', 'web/i.svg': '<svg/>', 'two.css': 'b{color:green}',
  });
  const css = projectCss(['docs/book.css', 'two.css'], dir);
  assert.match(css, /@layer app\{\n@font-face\{src:url\("data:font\/woff2;base64,Rg=="\) format/);
  assert.match(css, /url\("data:image\/svg\+xml;base64,PHN2Zy8\+#x"\)/);
  assert.match(css, /url\(data:image\/png;base64,AA\)/);
  assert.match(css, /@media print\{\np\{color:red\}/);
  assert.match(css, /@media screen and \(min-width: 1px\)\{\n@supports \(display: grid\)\{\ni\{color:blue\}/);
  assert.ok(css.indexOf('--book-link') < css.indexOf('b{color:green}'));
  assert.ok(!/<\/style/i.test(css) && !css.includes('@charset') && css.includes('/* @import "нет.css"; url(нет.png) */'));
  assert.equal(projectCss(undefined, dir), '');
});

test('render.tokens: из стилей приложения — только переменные и шрифты', t => {
  const dir = project(t, { 'app.css': `@layer base, app;
/* nav{--no:1} */
:root{--bg:#fff;color:red;--quote:"a;}b";--img:url("i.png");/* x */--last:calc(1px + (2px))}
nav{display:flex}nav a::after{content:"}"}
@font-face{font-family:X;src:url(a.woff2)}
@media (prefers-color-scheme:dark){:root{--bg:#000}nav{color:red}}
@media print{nav{display:none}}
@layer app{.dark{--bg:#111;margin:0}}
@keyframes k{from{--bg:red}}
.card{.in{--no:1}}`, 'a.woff2': 'F', 'i.png': 'P' });
  assert.equal(projectCss('app.css', dir, 'tokens').trim(), `:root{--bg:#fff;--quote:"a;}b";--img:url("data:image/png;base64,UA==");--last:calc(1px + (2px))}
@font-face{font-family:X;src:url("data:font/woff2;base64,Rg==")}
@media (prefers-color-scheme:dark){
:root{--bg:#000}
}
@layer app{
.dark{--bg:#111}
}`);
  assert.throws(() => projectCss('no.css', dir, 'tokens'), /render\.tokens — .*нет файла «no\.css»/);
});

test('render.css: ошибка называет файл и причину', t => {
  const dir = project(t, { 'net.css': '@import "https://fonts.example/a.css";', 'img.css': 'a{background:url(//cdn.example/a.png)}', 'out.css': '@import "../x.css";',
    'miss.css': 'a{background:url(a.png)}', 'a.css': '@import "b.css";', 'b.css': '@import "a.css";', 'kind.css': 'a{background:url(kind.css)}' });
  const bad = (v: unknown, re: RegExp) => assert.throws(() => projectCss(v, dir), re);
  bad('net.css', /net\.css: «https:\/\/fonts\.example\/a\.css» — адрес в сети/);
  bad('img.css', /img\.css: .* — адрес в сети/);
  bad('out.css', /out\.css: «\.\.\/x\.css» — вне проекта/);
  bad('miss.css', /miss\.css: нет файла «a\.png»/);
  bad('no.css', /нет файла «no\.css»/);
  bad('a.css', /по кругу: a\.css → b\.css → a\.css/);
  bad('kind.css', /вшиваются шрифты и картинки/);
  for (const v of [7, [''], { a: 1 }]) bad(v, /путь к файлу CSS/);
});

test('тема книги: у каждого цвета светлое и тёмное значение, подписи — по языку', () => {
  assert.equal(COLOR_CSS.match(/--book-[a-z-]+:light-dark\(#[0-9a-f]{6},#[0-9a-f]{6}\)/g)?.length, 11);
  assert.match(themeHtml('ru'), /aria-label="Тема" hidden>.*Как в системе.*Светлая.*Тёмная/);
  assert.match(themeHtml('de'), /Theme.*System/);
});

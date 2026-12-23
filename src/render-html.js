// Читаемый вид в HTML (profile.yaml: render: { html: true }): out/*.md -> out/html/*.html.
// Страница — один файл со своим стилем (светлая и тёмная тема по системе), слева — документы и оглавление разделов;
// ссылки между документами — на .html, якоря — те же. Схемы строятся при генерации (reading/model-views.ts, diagrams.ts):
// блок Mermaid с меткой specscript — из той же модели, без CDN; страницы открываются из папки без сервера и сети.
// Запуск: node src/render-html.ts (после render.ts, render-model.ts, render-tech.ts)

import { Marked, Renderer,             } from 'marked';
import { existsSync, readFileSync, readdirSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { loadProfile, goPath } from './rel.js';
import { apiReader, API_JS, MAP_JS, READER_CSS,              } from './reading/reader.js';
import { loadBook } from './reading/book.js';
import { scenariosHtml, BOOK_CSS, BOOK_JS } from './reading/html.js';
import { statusHtml, erHtml, MARK_STATUS, MARK_ER, MODEL_CSS } from './reading/model-views.js';
import { ER_JS } from './reading/er-map.js';
import { modelSearch, SEARCH_CSS, SEARCH_JS } from './reading/model-search.js';
import { concepts, conceptHtml, MARK_CONCEPTS, CONCEPT_CSS } from './reading/concepts.js';
import { FLOW_CSS } from './reading/diagrams.js';
import { loadIR } from './lib.js';
import { buildRel } from './rel.js';
import { loadScenarioSet, scenarioEvidence } from './check.js';
import { reportFor } from './diagnostics.js';
import { transitionIndex,                      } from './reading/transitions.js';
import { analyzeModel,               } from './analyze-model.js';
import { reachability } from './reading/reachability.js';

const profile = loadProfile();
let IR     ;
const ir = () => (IR ??= loadIR('out/model.ir.json'));
let scenarios                                         ;
const book = () => scenarios ??= loadBook();
// свидетельства переходов — один прогон сценариев на процесс (как у render-model.ts для model.md)
let transitions                             ;
let analysis                      ;
const analyzed = () => analysis ??= analyzeModel(ir());
const witnesses = () => transitions ??= (() => {
  const files = loadScenarioSet(reportFor('check', true), [], ir());
  const { facts, acts } = scenarioEvidence(ir(), files);
  return transitionIndex(facts, files, acts);
})();
const OUT = 'out', HTML = 'out/html';
// язык страницы (project.lang): атрибут lang и подписи меню
const LANG = profile?.project?.lang ?? 'ru';
const UI = (({ ru: { sections: 'Разделы' }, en: { sections: 'Contents' } }                                        )[LANG]) ?? { sections: 'Contents' };

if (!profile?.render?.html) {
  if (existsSync(HTML)) rmSync(HTML, { recursive: true });   // выключили — старых страниц не остаётся
  process.exit(0);
}

const esc = (s        ) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pageOf = (md        ) => (md === 'README.md' ? 'index.html' : md.replace(/\.md$/, '.html'));
const docs = readdirSync(OUT).filter(f => f.endsWith('.md')).sort((a, b) => (a === 'README.md' ? -1 : b === 'README.md' ? 1 : a.localeCompare(b)));

// ссылка из out/*.md: на другой документ — его страница; на файл проекта (../spec/…) — на уровень выше (out/html)
function href(h        )         {
  if (/^([a-z]+:|#|\/)/i.test(h)) return h;
  const m = /^([\w.-]+)\.md(#.*)?$/.exec(h);
  if (m && docs.includes(`${m[1]}.md`)) return pageOf(`${m[1]}.md`) + (m[2] ?? '');
  return `../${h}`;
}

                                                        

// сценарии — из книги (src/reading), не из scenarios.md: смысл не извлекается обратно из Markdown
function bookPage(md        )         {
  const { body, heads } = scenariosHtml(book());
  return shell(md, body, heads, 0, BOOK_CSS, BOOK_JS);
}

function page(md        )         {
  if (md === 'scenarios.md') return bookPage(md);
  // явный якорь прямо перед заголовком (<a id="x"></a> + пустая строка + #…) — id самого заголовка (D09a):
  // один id вместо двух, адреса 1.8 прежние; прочие явные якоря резервируются до slug(), повторов нет
  const src = readFileSync(`${OUT}/${md}`, 'utf8').replace(/<a id="([^"]+)"><\/a>\n\n(#{1,6} )([^\n]*)/g, (_, x, h, t) => `${h}${t} <!--id:${x}-->`);
  const heads         = [], used = new Set        ([...src.matchAll(/<a id="([^"]+)"><\/a>|<!--id:([^>]+)-->/g)].map(m => m[1] ?? m[2]));
  let diagrams = 0;
  const baseSlug = (text        ) => text.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section';
  const slug = (text        ) => {
    const base = baseSlug(text);
    let id = base, n = 1;
    while (used.has(id)) id = `${base}-${++n}`;
    used.add(id);
    return id;
  };
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading(                t                ) {
        const canon = /<!--id:([^>]+)-->/.exec(t.text)?.[1];
        const inner = this.parser.parseInline(t.tokens).replace(/\s*<!--id:[^>]+-->/, ''), text = t.text.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').trim();
        // подпись в оглавлении — текст заголовка без разметки (`код`, **жирный**), как его видит читатель
        const shown = inner.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
        // адрес по тексту заголовка (как в 1.8) остаётся вторым якорем, если не совпадает с явным и не занят
        const b = baseSlug(text), old = canon && b !== canon && !used.has(b) ? (used.add(b), b) : undefined, id = canon ?? slug(text);
        if (t.depth === 2 || t.depth === 3) heads.push({ depth: t.depth, id, text: shown });
        return `<h${t.depth} id="${esc(id)}">${old && old !== id ? `<a id="${esc(old)}"></a>` : ''}${inner}</h${t.depth}>\n`;
      },
      code(t             ) {
        if (t.lang === 'mermaid') {
          // схема по метке — из модели; без метки (чужой блок) — исходный текст, без загрузки скрипта
          const mark = t.text.split('\n').map(l => l.trim()).find(l => l.startsWith('%% specscript:'));
          if (mark?.startsWith(MARK_STATUS)) { diagrams++; return statusHtml(ir(), mark.slice(MARK_STATUS.length).trim(), book().pages.flatMap(p => p.steps ?? [p]), witnesses(), reachability(ir(), analyzed(), mark.slice(MARK_STATUS.length).trim())) + '\n'; }
          if (mark === MARK_CONCEPTS) { diagrams++; return conceptHtml(concepts(ir(), profile.contexts)) + '\n'; }
          if (mark === MARK_ER) { diagrams++; return erHtml(buildRel(ir(), profile), (k, f) => ir().labels?.[k] ?? f, ir()) + '\n'; }
          return `<pre><code class="language-mermaid">${esc(t.text)}</code></pre>\n`;
        }
        return false;
      },
      link(t             ) { t.href = href(t.href); return false; },
      table(                t              ) { return `<div class="table">${Renderer.prototype.table.call(this, t)}</div>\n`; },
    },
  });
  // ссылки на документы в сыром HTML (<a href="model.md#…">) — тоже на страницы (ссылки Markdown уже переведены)
  const body = (marked.parse(src)          ).replace(/href="([\w.-]+\.md(?:#[^"]*)?)"/g, (_, h) => `href="${esc(href(h.replace(/&amp;/g, '&')))}"`);
  if (md === 'api.md' && existsSync(goPath('api/zz_openapi.json'))) {
    const examples = new Map                   ();
    for (const p of book().pages.flatMap(x => x.steps ?? [x])) {   // многошаговый — пример каждой операции шага
      const key = p.kind === 'read' ? `read-${p.aggregate?.toLowerCase()}` : p.operation.toLowerCase();
      if (!examples.has(key)) examples.set(key, []);
      examples.get(key) .push({ anchor: p.anchor, title: p.title, count: p.scenario.query?.count });
    }
    const api = apiReader(JSON.parse(readFileSync(goPath('api/zz_openapi.json'), 'utf8')), ir(), examples);
    // У старых ссылок op-* теперь карточка; полный текст сохраняет все остальные адреса, включая схемы и ошибки.
    const reference = body.replace(/<h3 id="op-/g, '<h3 id="ref-op-');
    return shell(md, api.body + `<div class="reference">${reference}</div>`, [], 0, '', API_JS, api.menu);
  }
  const js = md === 'schema.md' ? ER_JS : diagrams ? MAP_JS : '';
  const storageLinks = md === 'model.md' && profile.storage?.kind === 'postgres';
  const css = diagrams ? FLOW_CSS + MODEL_CSS + (md === 'model.md' ? CONCEPT_CSS : '') : '';
  const model = md === 'model.md';
  return shell(md, body, heads, diagrams, css + (model ? SEARCH_CSS : ''), js + (storageLinks ? TABLE_LINKS : '') + (model ? SEARCH_JS : ''));
}

// Без JS сохраняем прямую ссылку на описание таблицы. С JS сразу раскрываем её на карте.
const TABLE_LINKS = `
for(const a of document.querySelectorAll('main a[href^="schema.html#t-"]')){
  const name=a.querySelector('code')?.textContent;
  if(name&&a.hash==='#t-'+name)a.setAttribute('href','schema.html#erd-'+name);
}
`;

function shell(md        , body        , heads        , diagrams        , css = '', js = '', menu = '')         {
  const title = docTitle(md);
  const nav = docs.map(d => `<a class="doc${d === md ? ' cur' : ''}" href="${pageOf(d)}">${esc(docTitle(d))}</a>`).join('');
  const toc = tocHtml(heads);
  return `<!doctype html>
<html lang="${LANG}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title.replace(/[*`_]/g, ''))}</title>
<style>${CSS}${css}${READER_CSS}</style>
</head>
<body${menu ? ' class="api"' : ''}>
<aside>
<nav class="docs">${nav}</nav>${md === 'model.md' ? modelSearch(ir(), LANG) : ''}
${menu ? `<a href="#http-api">Справочник и схемы</a>${menu}` : ''}
${toc ? `<details class="toc" open><summary>${UI.sections}</summary>${toc}</details>` : ''}
</aside>
<main>
${body}
</main>
<script>if(matchMedia('(max-width:860px)').matches)document.querySelectorAll('details.toc').forEach(d=>d.open=false);
addEventListener('beforeprint',()=>document.querySelectorAll('main details:not([open])').forEach(d=>{d.open=true;d.dataset.print='1'}));
addEventListener('afterprint',()=>document.querySelectorAll('main details[data-print]').forEach(d=>{d.open=false;delete d.dataset.print}))</script>
${js ? `<script>${js}</script>` : ''}
</body>
</html>
`;
}

// название документа — первый заголовок файла
function docTitle(md        )         {
  const t = /^#\s+(.+)$/m.exec(readFileSync(`${OUT}/${md}`, 'utf8'))?.[1] ?? md;
  return t.replace(/[*`_]/g, '').replace(/<[^>]+>/g, '');
}

// оглавление: разделы (##) и подразделы (###) под ними
function tocHtml(heads        )         {
  if (!heads.length) return '';
  let out = '<ol>', open = false;
  for (const h of heads) {
    if (h.depth === 2) { if (open) out += '</ol></li>'; out += `<li><a href="#${esc(h.id)}">${esc(h.text)}</a>`; open = false; continue; }
    if (!open) { out += '<ol>'; open = true; }
    out += `<li><a href="#${esc(h.id)}">${esc(h.text)}</a></li>`;
  }
  if (open) out += '</ol>';
  return out + '</li></ol>';
}

const CSS = `
:root{--bg:#ffffff;--fg:#1f2328;--muted:#59636e;--line:#d1d9e0;--soft:#f6f8fa;--link:#0969da;--cur:#ddf4ff;--ok:#1a7f37;--ok-bg:#dafbe1;--bad:#bc4c00;--bad-bg:#fff1e5}
@media (prefers-color-scheme: dark){:root{--bg:#0d1117;--fg:#e6edf3;--muted:#9198a1;--line:#3d444d;--soft:#151b23;--link:#4493f8;--cur:#122d42;--ok:#3fb950;--ok-bg:#12261e;--bad:#f0883e;--bad-bg:#2d1b0e}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;display:grid;grid-template-columns:300px minmax(0,1fr)}
aside{position:sticky;top:0;height:100vh;overflow:auto;border-right:1px solid var(--line);background:var(--soft);padding:16px;font-size:14px}
main{padding:24px 40px 80px;max-width:1100px;min-width:0}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
.docs{display:flex;flex-direction:column;gap:2px;margin-bottom:16px}
.docs a{padding:6px 10px;border-radius:6px;color:var(--fg)}.docs a.cur{background:var(--cur);font-weight:600}
.toc summary{cursor:pointer;color:var(--muted);margin-bottom:6px}
.toc ol{list-style:none;padding-left:0;margin:0}.toc ol ol{padding-left:14px}
.toc li{margin:2px 0}.toc a{color:var(--fg)}
h1,h2,h3,h4{line-height:1.25;margin:1.6em 0 .6em}h1{font-size:1.9em;margin-top:0}h2{font-size:1.45em;border-bottom:1px solid var(--line);padding-bottom:.3em}
h2,h3,h4,[id]{scroll-margin-top:16px}
code{font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--soft);padding:.15em .35em;border-radius:4px;overflow-wrap:anywhere}
pre{background:var(--soft);padding:12px 14px;border-radius:6px;overflow:auto}pre code{background:none;padding:0}
.table{overflow-x:auto;margin:1em 0}
table{border-collapse:collapse;font-size:14px}th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}th{background:var(--soft)}
blockquote{margin:1em 0;padding:0 1em;color:var(--muted);border-left:4px solid var(--line)}
hr{border:0;border-top:1px solid var(--line);margin:2em 0}
/* узкий экран: оглавление — свернутым блоком над страницей (не скрыто), прокручиваются таблица и код, не вся страница */
@media (max-width:860px){body{display:block}aside{position:static;height:auto;border-right:0;border-bottom:1px solid var(--line)}.toc{max-height:45vh;overflow:auto}main{padding:16px}}
:focus-visible{outline:2px solid var(--link);outline-offset:2px}
@media print{aside{display:none}body{display:block}main{max-width:none;padding:0}details{display:block}details>*{display:block}a{color:inherit}h2,h3,h4{break-after:avoid}}
`;

mkdirSync(HTML, { recursive: true });
for (const f of readdirSync(HTML)) if (f.endsWith('.html')) rmSync(`${HTML}/${f}`);
for (const md of docs) writeFileSync(`${HTML}/${pageOf(md)}`, page(md));
console.log(`Записано: ${docs.map(d => `${HTML}/${pageOf(d)}`).join(', ')}`);

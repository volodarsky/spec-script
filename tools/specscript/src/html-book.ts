// Читаемый вид в HTML (profile.yaml: render: { html: true }): out/*.md -> out/html/*.html.
// Страница — один файл со своим стилем (светлая и тёмная тема — по системе или переключателем, стили проекта — render.tokens и render.css), слева — документы и оглавление разделов;
// ссылки между документами — на .html, якоря — те же. Схемы строятся при генерации (reading/model-views.ts, diagrams.ts):
// блок Mermaid с меткой specscript — из той же модели, без CDN; страницы открываются из папки без сервера и сети.
// Запуск: node src/render-html.ts (после render.ts, render-model.ts, render-tech.ts) — он загружает этот модуль, если страницы нужны

import { Marked, Renderer, type Tokens } from 'marked';
import { existsSync, readFileSync, readdirSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { loadProfile, goPath } from './rel.ts';
import { apiReader, API_JS, MAP_JS, STEP_JS, VIEW_JS, READER_CSS, type Example } from './reading/reader.ts';
import { loadBook } from './reading/book.ts';
import { scenariosHtml, BOOK_CSS, BOOK_JS } from './reading/html.ts';
import { statusHtml, erHtml, MARK_STATUS, MARK_ER, MODEL_CSS } from './reading/model-views.ts';
import { ER_JS } from './reading/er-map.ts';
import { modelSearch, SEARCH_CSS, SEARCH_JS } from './reading/model-search.ts';
import { concepts, conceptHtml, MARK_CONCEPTS, CONCEPT_CSS } from './reading/concepts.ts';
import { FLOW_CSS } from './reading/diagrams.ts';
import { PAGE_CSS } from './reading/page-css.ts';
import { themeHtml, THEME_CSS, THEME_JS } from './reading/theme.ts';
import { projectCss } from './project-css.ts';
import { loadIR } from './lib.ts';
import { buildRel } from './rel.ts';
import { loadScenarioSet, scenarioEvidence } from './check.ts';
import { reportFor } from './diagnostics.ts';
import { transitionIndex, type TransitionIndex } from './reading/transitions.ts';
import { analyzeModel, type Analysis } from './analyze-model.ts';
import { reachability } from './reading/reachability.ts';
import { notice, PROOF_CSS, PROOF_JS } from './reading/execution.ts';
import { attached } from './reading/attached.ts';
import { opAnchor } from './reading/op-tables.ts';
import { BOOK_MARK } from './artifacts.ts';
import { relative } from 'node:path';

const profile = loadProfile();
let IR: any;
const ir = () => (IR ??= loadIR('out/model.ir.json'));
let scenarios: ReturnType<typeof loadBook> | undefined;
const book = () => scenarios ??= loadBook();
// свидетельства переходов — один прогон сценариев на процесс (как у render-model.ts для model.md)
let transitions: TransitionIndex | undefined;
let analysis: Analysis | undefined;
const analyzed = () => analysis ??= analyzeModel(ir());
const witnesses = () => transitions ??= (() => {
  const files = loadScenarioSet(reportFor('check', true), [], ir());
  const { facts, acts } = scenarioEvidence(ir(), files);
  return transitionIndex(facts, files, acts);
})();
const run = attached(), OUT = 'out', HTML = run?.dir ?? 'out/html';   // run — книга с исполнением (render --matrix, --services, --cost): отдельный каталог
const UP = relative(HTML, OUT).replaceAll('\\', '/');
// язык страницы (project.lang): атрибут lang и подписи меню
const LANG = profile?.project?.lang ?? 'ru';
const UI = (({ ru: { sections: 'Разделы' }, en: { sections: 'Contents' } } as Record<string, { sections: string }>)[LANG]) ?? { sections: 'Contents' };

const OWN_CSS = projectCss(profile?.render?.tokens, '.', 'tokens') + projectCss(profile?.render?.css);   // стили проекта; ошибка в них — до записи страниц

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pageOf = (md: string) => (md === 'README.md' ? 'index.html' : md.replace(/\.md$/, '.html'));
const docs = readdirSync(OUT).filter(f => f.endsWith('.md')).sort((a, b) => (a === 'README.md' ? -1 : b === 'README.md' ? 1 : a.localeCompare(b)));

// ссылка из out/*.md: на другой документ — его страница; на файл проекта (../spec/…) — на уровень выше (out/html)
function href(h: string): string {
  if (/^([a-z]+:|#|\/)/i.test(h)) return h;
  const m = /^([\w.-]+)\.md(#.*)?$/.exec(h);
  if (m && docs.includes(`${m[1]}.md`)) return pageOf(`${m[1]}.md`) + (m[2] ?? '');
  return `${UP}/${h}`;
}

type Head = { depth: number; id: string; text: string };

// сценарии — из книги (src/reading), не из scenarios.md: смысл не извлекается обратно из Markdown
function bookPage(md: string): string {
  const { body, heads } = scenariosHtml(book());
  return shell(md, body, heads, 0, BOOK_CSS, BOOK_JS);
}

function page(md: string): string {
  if (md === 'scenarios.md') return bookPage(md);
  // явный якорь прямо перед заголовком (<a id="x"></a> + пустая строка + #…) — id самого заголовка (D09a):
  // один id вместо двух, адреса 1.8 прежние; прочие явные якоря резервируются до slug(), повторов нет
  const src = (run?.pages?.[md] ?? readFileSync(`${OUT}/${md}`, 'utf8')).replace(/<a id="([^"]+)"><\/a>\n\n(#{1,6} )([^\n]*)/g, (_, x, h, t) => `${h}${t} <!--id:${x}-->`);
  const heads: Head[] = [], used = new Set<string>([...src.matchAll(/<a id="([^"]+)"><\/a>|<!--id:([^>]+)-->/g)].map(m => m[1] ?? m[2]));
  let diagrams = 0;
  const baseSlug = (text: string) => text.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section';
  const slug = (text: string) => {
    const base = baseSlug(text);
    let id = base, n = 1;
    while (used.has(id)) id = `${base}-${++n}`;
    used.add(id);
    return id;
  };
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading(this: Renderer, t: Tokens.Heading) {
        const canon = /<!--id:([^>]+)-->/.exec(t.text)?.[1];
        const inner = this.parser.parseInline(t.tokens).replace(/\s*<!--id:[^>]+-->/, ''), text = t.text.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').trim();
        // подпись в оглавлении — текст заголовка без разметки (`код`, **жирный**), как его видит читатель
        const shown = inner.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
        // адрес по тексту заголовка (как в 1.8) остаётся вторым якорем, если не совпадает с явным и не занят
        const b = baseSlug(text), old = canon && b !== canon && !used.has(b) ? (used.add(b), b) : undefined, id = canon ?? slug(text);
        if (t.depth === 2 || t.depth === 3) heads.push({ depth: t.depth, id, text: shown });
        return `<h${t.depth} id="${esc(id)}">${old && old !== id ? `<a id="${esc(old)}"></a>` : ''}${inner}</h${t.depth}>\n`;
      },
      code(t: Tokens.Code) {
        if (t.lang === 'mermaid') {
          // схема по метке — из модели; без метки (чужой блок) — исходный текст, без загрузки скрипта
          const mark = t.text.split('\n').map(l => l.trim()).find(l => l.startsWith('%% specscript:'));
          if (mark?.startsWith(MARK_STATUS)) { diagrams++; return statusHtml(ir(), mark.slice(MARK_STATUS.length).trim(), book().pages.flatMap(p => p.steps ?? [p]), witnesses(), reachability(ir(), analyzed(), mark.slice(MARK_STATUS.length).trim()), run?.execution?.marks) + '\n'; }
          if (mark === MARK_CONCEPTS) { diagrams++; return conceptHtml(concepts(ir(), profile.contexts)) + '\n'; }
          if (mark === MARK_ER) { diagrams++; return erHtml(buildRel(ir(), profile), (k, f) => ir().labels?.[k] ?? f, ir(), run?.execution?.marks) + '\n'; }
          return `<pre><code class="language-mermaid">${esc(t.text)}</code></pre>\n`;
        }
        return false;
      },
      link(t: Tokens.Link) {
        t.href = href(t.href);
        // точное место страницы, которого нет в Markdown: ветка на схеме статусов, колонка в списке таблиц
        // шаг процесса: «step-<якорь шага>|<команда или таблицы>|<место>» — страница подсвечивает его и ведёт обратно (STEP_JS)
        const step = /^step-([\w-]+)\|([\w.,-]+)\|([\w-]+)$/.exec(t.title ?? '');
        if (step) { t.href = t.href.replace(/#.*$/, `?step=${step[1]}&show=${step[2]}#${step[3]}`); t.title = null; }
        if (/^(fsm|erc)-/.test(t.title ?? '')) { t.href = t.href.replace(/#.*$/, `#${t.title}`); t.title = null; }
        return false;
      },
      table(this: Renderer, t: Tokens.Table) { return `<div class="table">${Renderer.prototype.table.call(this, t)}</div>\n`; },
    },
  });
  // ссылки на документы в сыром HTML (<a href="model.md#…">) — тоже на страницы (ссылки Markdown уже переведены)
  let body = (marked.parse(src) as string).replace(/href="([\w.-]+\.md(?:#[^"]*)?)"/g, (_, h) => `href="${esc(href(h.replace(/&amp;/g, '&')))}"`);
  if (md === 'api.md' && existsSync(goPath('api/zz_openapi.json'))) {
    const examples = new Map<string, Example[]>();
    for (const p of book().pages.flatMap(x => x.steps ?? [x])) {   // многошаговый — пример каждой операции шага
      const key = p.kind === 'read' ? `read-${p.aggregate?.toLowerCase()}` : p.operation.toLowerCase();
      if (!examples.has(key)) examples.set(key, []);
      examples.get(key)!.push({ anchor: p.anchor, title: p.title, count: p.scenario.query?.count });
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
  const proof = model || md === 'schema.md' ? run?.execution : undefined;
  // пояснение — под заголовком документа
  // замер — в разделе «Транзакция и таблицы» своей команды
  if (model) for (const [op, html] of run?.costs ?? []) body = body.replace(new RegExp(`(<details class="check-examples op-tables" id="${opAnchor(op)}"><summary>[^<]*</summary>)`), (_, x) => x + html);
  const shown = proof ? body.replace(/<\/h1>/, h => h + notice(proof.marks, proof.page, model ? 'model' : 'schema')) : body;
  return shell(md, shown, heads, diagrams, css + (model ? SEARCH_CSS : '') + (proof ? PROOF_CSS : ''), js + (storageLinks ? TABLE_LINKS : '') + (model ? SEARCH_JS : '') + (proof ? PROOF_JS : ''));
}

// Без JS сохраняем прямую ссылку на описание таблицы. С JS сразу раскрываем её на карте.
const TABLE_LINKS = `
for(const a of document.querySelectorAll('main a[href^="schema.html#t-"]')){
  const name=a.querySelector('code')?.textContent;
  if(name&&a.hash==='#t-'+name)a.setAttribute('href','schema.html#erd-'+name);
}
`;

function shell(md: string, body: string, heads: Head[], diagrams: number, css = '', js = '', menu = ''): string {
  const title = docTitle(md);
  const nav = docs.map(d => `<a class="doc${d === md ? ' cur' : ''}" href="${pageOf(d)}">${esc(docTitle(d))}</a>`).join('');
  const toc = tocHtml(heads);
  return `<!doctype html>
<html lang="${LANG}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${run ? `${BOOK_MARK}\n` : ""}<title>${esc(title.replace(/[*`_]/g, ''))}</title>
<script>${THEME_JS}</script>
<style>${PAGE_CSS}${css}${READER_CSS}${THEME_CSS}</style>
${OWN_CSS ? `<style>${OWN_CSS}</style>\n` : ''}</head>
<body${menu ? ' class="api"' : ''}>
<aside>
<nav class="docs">${nav}</nav>${themeHtml(LANG)}${md === 'model.md' ? modelSearch(ir(), LANG) : ''}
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
<script>${(md === 'model.md' || md === 'schema.md') && docs.includes('processes.md') ? STEP_JS : ''}${VIEW_JS}</script>
</body>
</html>
`;
}

// название документа — первый заголовок файла
function docTitle(md: string): string {
  const t = /^#\s+(.+)$/m.exec(readFileSync(`${OUT}/${md}`, 'utf8'))?.[1] ?? md;
  return t.replace(/[*`_]/g, '').replace(/<[^>]+>/g, '');
}

// оглавление: разделы (##) и подразделы (###) под ними
function tocHtml(heads: Head[]): string {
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

mkdirSync(HTML, { recursive: true });
if (!run) for (const f of readdirSync(HTML)) if (f.endsWith('.html')) rmSync(`${HTML}/${f}`);
for (const md of docs) writeFileSync(`${HTML}/${pageOf(md)}`, page(md));
console.log(`Записано: ${docs.map(d => `${HTML}/${pageOf(d)}`).join(', ')}`);

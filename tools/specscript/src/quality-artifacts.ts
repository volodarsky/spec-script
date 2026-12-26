// Проверяем результат с диска. Профиль определяет обязательные файлы, старые каталоги могут остаться после смены профиля.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import { hasSqlDetails, parse as parseSQL } from 'libpg-query';
import { checkAsyncapi, checkExamples, checkOpenapi, type Block, type Data, type Issue } from './quality-contracts.ts';
import { httpEnabled } from './http.ts';
import { projectOf, type Profile } from './rel.ts';

const versions = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).dependencies;
type Start = (name: string, version: string, scope: string[]) => (file: string) => Issue;

export async function checkSql(src: string, grants: boolean, issue: Issue) {
  // Две подстановки psql и метакоманда в zz_grants.sql. Сохраняем позиции и ничего не исполняем.
  const text = grants ? src.replace(/:(['"])app_role\1/g, ' $1app_role$1').replace(/\\gexec$/gm, ';     ') : src;
  try {
    const { stmts } = await parseSQL(text);
    if (!stmts?.some(s => s.stmt && (grants ? 'GrantStmt' : 'CreateStmt') in s.stmt))
      issue('empty', grants ? 'нет команд GRANT' : 'нет CREATE TABLE');
  } catch (e) {
    if (!hasSqlDetails(e) || !e.sqlDetails) throw e;
    const lines = [...text].slice(0, e.sqlDetails.cursorPosition).join('').split('\n');
    issue('syntax', e.message, lines.length, [...lines.at(-1)!].length + 1);
  }
}

type Link = { file: string; id: string; line?: number };
function textOf(node: Tree.Node): string {
  if ('value' in node) return node.value;
  return 'childNodes' in node ? node.childNodes.map(textOf).join('') : '';
}

export function inspectPage(src: string, file: string, issue: Issue) {
  const ids = new Set<string>(), links: Link[] = [], cards = new Map<string, Block[]>();
  const labels = new Set<string>(), controls: { id: string; tag: string; line?: number }[] = [];
  let title = '', lang = '', main = 0;
  function walk(node: Tree.Node, card?: Block[]) {
    if ('tagName' in node) {
      const tag = node.tagName;
      const a = Object.fromEntries(node.attrs.map(x => [x.name, x.value]));
      const line = node.sourceCodeLocation?.startLine;
      if (tag === 'html') lang = a.lang?.trim();
      if (tag === 'title' && node.namespaceURI.endsWith('xhtml')) title = textOf(node).trim();
      if (tag === 'main') main++;
      if (a.id) {
        if (ids.has(a.id)) issue('duplicate-id', `повтор id="${a.id}"`, line);
        ids.add(a.id);
      }
      for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls'])
        for (const id of a[attr]?.trim().split(/\s+/) ?? []) links.push({ file, id, line });
      if (tag === 'label' && a.for && textOf(node).trim()) labels.add(a.for);
      if (['input', 'textarea', 'select', 'button'].includes(tag) && a.type !== 'hidden' &&
          !a['aria-label']?.trim() && !a['aria-labelledby'] && !(tag === 'button' && textOf(node).trim())) {
        let parent = node.parentNode;
        while (parent && parent.nodeName !== 'label') parent = 'parentNode' in parent ? parent.parentNode : null;
        if (!parent || !textOf(parent).trim()) controls.push({ id: a.id, tag, line });
      }
      if (tag === 'img' && !('alt' in a)) issue('alt', 'изображение без alt', line);
      if (tag === 'svg' && a.role === 'img' && !a['aria-label'] && !a['aria-labelledby'] && !node.childNodes.some(c => c.nodeName === 'title' && textOf(c).trim()))
        issue('svg-name', 'нет названия схемы', line);
      if (tag === 'a' && a.href) {
        const m = /^(?:\.\/)?([\w.-]+\.html)?(?:#(.+))?$/.exec(a.href);
        if (m) {
          try { links.push({ file: m[1] ? join('out/html', m[1]) : file, id: decodeURIComponent(m[2] ?? ''), line }); }
          catch { issue('link', `неверная ссылка ${a.href}`, line); }
        }
      }
      if (tag === 'section' && a.class?.split(' ').includes('operation')) {
        card = [];
        cards.set(a.id, card);
      }
      if (tag === 'pre' && card) card.push({ text: textOf(node), line });
    }
    if ('childNodes' in node) for (const child of node.childNodes) walk(child, card);
  }
  walk(parse(src, { sourceCodeLocationInfo: true }));
  for (const c of controls) if (!labels.has(c.id)) issue('control', `нет подписи ${c.tag}`, c.line);
  if (!lang) issue('lang', 'не указан язык страницы');
  if (!title) issue('title', 'нет заголовка страницы');
  if (main !== 1) issue('main', 'нужен один основной раздел main');
  return { ids, links, cards };
}

export async function checkArtifacts(p: Profile, start: Start) {
  const go = projectOf(p).goDir;
  const pg = p.storage?.kind === 'postgres', http = httpEnabled(p);
  const read = (file: string) => readFileSync(file, 'utf8');
  if (pg) {
    const files = [join(go, 'pg/zz_schema.sql')];
    if (p.storage?.testRole) files.push(join(go, 'pg/zz_grants.sql'));
    const sql = start('libpg-query', versions['libpg-query'], files);
    for (const file of files) {
      try { await checkSql(read(file), file.endsWith('zz_grants.sql'), sql(file)); }
      catch (e) { sql(file)('file', String(e)); }
    }
  }
  function contract(name: string, file: string, validate: (doc: Data, issue: Issue) => void) {
    const issue = start(name, '1', [file])(file);
    try {
      const doc = JSON.parse(read(file));
      validate(doc, issue);
      return doc;
    } catch (e) { issue('file', String(e)); }
  }
  const api = http ? contract('openapi', join(go, 'api/zz_openapi.json'), checkOpenapi) : undefined;
  if (p.events?.broker === 'kafka') contract('asyncapi', join(go, 'kafka/zz_asyncapi.json'), checkAsyncapi);
  if (!p.render?.html) return;
  const files = ['index', 'model', 'scenarios', ...pg ? ['schema'] : [], ...http ? ['api'] : [], ...existsSync('out/processes.md') ? ['processes'] : []].map(f => `out/html/${f}.html`);
  const html = start('html', versions.parse5, files);
  const pages = new Map<string, ReturnType<typeof inspectPage>>();
  for (const file of files) {
    try { pages.set(file, inspectPage(read(file), file, html(file))); }
    catch (e) { html(file)('file', String(e)); }
  }
  for (const [file, page] of pages) for (const link of page.links) {
    const target = pages.get(link.file);
    if (!target || (link.id && !target.ids.has(link.id)))
      html(file)('link', `нет цели ${link.file}#${link.id}`, link.line);
  }
  const file = 'out/html/api.html';
  const page = pages.get(file);
  if (api && page) {
    const issue = start('http-examples', versions.ajv, [file])(file);
    try { checkExamples(api, page.cards, issue); }
    catch (e) { issue('schema', String(e)); }
  }
}

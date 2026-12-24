// Автомат статусов рядом с моделью: страница — от сервера (та же схема, что в книге out/html), обновляется вслед за текстом.
const vscode = require('vscode');
const { randomBytes } = require('node:crypto');

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// цвета книги — из темы редактора
const THEME = `
:root{--book-bg:var(--vscode-editor-background);--book-fg:var(--vscode-editor-foreground);--book-muted:var(--vscode-descriptionForeground);--book-link:var(--vscode-textLink-foreground);
--book-line:color-mix(in srgb,var(--book-fg) 22%,var(--book-bg));--book-soft:color-mix(in srgb,var(--book-fg) 4%,var(--book-bg));--book-cur:color-mix(in srgb,var(--book-link) 18%,var(--book-bg));
--book-ok:var(--vscode-testing-iconPassed,#1a7f37);--book-ok-bg:color-mix(in srgb,var(--book-ok) 14%,var(--book-bg));--book-bad:var(--vscode-testing-iconFailed,#bc4c00);--book-bad-bg:color-mix(in srgb,var(--book-bad) 14%,var(--book-bg))}
/* сервер SpecScript до 1.36 — прежние имена */
:root{--ok-bg:var(--book-ok-bg);--bad-bg:var(--book-bad-bg);--bg:var(--book-bg);--fg:var(--book-fg);--muted:var(--book-muted);--line:var(--book-line);--soft:var(--book-soft);--link:var(--book-link);--cur:var(--book-cur);--ok:var(--book-ok);--bad:var(--book-bad)}
:root:has(body.vscode-dark,body.vscode-high-contrast:not(.vscode-high-contrast-light)){color-scheme:dark}:root:has(body.vscode-light,body.vscode-high-contrast-light){color-scheme:light}
body{display:block;padding:0}main{padding:16px 20px 60px;max-width:none}h1{font-size:1.4em}.alert{border-left:3px solid var(--book-bad);padding:4px 12px}
select,button{font:inherit;color:var(--book-fg);background:var(--book-soft);border:1px solid var(--book-line);border-radius:6px}
`;
// До скрипта книги восстанавливается вид страницы (фильтры), после — раскрытое и прокрутка; ссылки ведут в файлы проекта.
const BEFORE = `
const editor=acquireVsCodeApi(),saved=editor.getState()||{};
const fields=()=>[...document.querySelectorAll('[data-filter]')];
for(const x of fields()){const v=(saved.filters||{})[x.dataset.filter];if(v===undefined)continue;if(x.type==='checkbox')x.checked=v;else if([...x.options].some(o=>o.value===v))x.value=v;}
`;
const AFTER = `
const summary=d=>d.closest('.lane')?.id+'|'+d.querySelector('summary').textContent.replace(/\\d+/g,''),box=document.querySelector('.states');
for(const d of document.querySelectorAll('details'))if((saved.open||[]).includes(summary(d)))d.open=true;
if(saved.zoom&&box)box.dataset.zoom=saved.zoom;
scrollTo(0,saved.y||0);
const save=()=>editor.setState({y:scrollY,zoom:box?.dataset.zoom,open:[...document.querySelectorAll('details[open]')].map(summary),
  filters:Object.fromEntries(fields().map(x=>[x.dataset.filter,x.type==='checkbox'?x.checked:x.value]))});
addEventListener('scroll',save);document.addEventListener('toggle',save,true);document.addEventListener('change',save);
document.body.addEventListener('click',e=>{
  setTimeout(save);
  const a=e.target.closest('a');
  if(!a)return;
  e.preventDefault();e.stopPropagation();
  const href=a.getAttribute('href')||'',op=a.closest('figcaption')&&a.closest('.lane')?.dataset.op,target=href.startsWith('#')&&document.getElementById(href.slice(1));
  if(op)editor.postMessage(op);
  else if(target){for(let d=target.closest('details');d;d=d.parentElement.closest('details'))d.open=true;target.scrollIntoView({block:'nearest'});}
  else editor.postMessage(href);
});
`;
function page(m) {
  const nonce = randomBytes(16).toString('hex'), script = s => `<script nonce="${nonce}">${s}</script>`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width,initial-scale=1"><style>${m.css}${THEME}</style></head><body><main><h1>${esc(m.title)}</h1>${m.notes.map(n => `<p class="alert">${esc(n)}</p>`).join('')}
${m.body}</main>${script(BEFORE)}${script(m.js)}${script(AFTER)}</body></html>`;
}

exports.page = page;
exports.createMachines = (clients, projectOf) => {
  const panels = new Map();   // корень и агрегат -> { root, aggregate, panel, shown, links }
  const ask = (root, params) => { const c = clients.get(root); return c?.isRunning() ? c.sendRequest('specscript/machine', params) : null; };

  function show(p, m) {
    p.links = m.links;
    const text = JSON.stringify([m.title, m.notes, m.body]);
    if (text === p.shown) return;   // текст изменился, автомат — нет: страницу не перерисовываем
    p.shown = text;
    p.panel.title = `Автомат: ${m.title}`;
    p.panel.webview.html = page(m);
  }
  async function go(p, href) {
    const l = p.links[href] ?? p.links[href.replace(/\.\d+$/, '')];   // шаг сценария — на сам сценарий
    if (!l) return;
    const { start, end } = l.range, doc = await vscode.workspace.openTextDocument(vscode.Uri.parse(l.uri));
    const beside = vscode.window.visibleTextEditors.find(e => e.document === doc)?.viewColumn ?? (p.panel.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Beside : vscode.ViewColumn.One);
    await vscode.window.showTextDocument(doc, { viewColumn: beside, selection: new vscode.Range(start.line, start.character, end.line, end.character) });
  }
  // из ссылки над агрегатом — uri и агрегат; из палитры команд — агрегат под курсором
  async function open(uri, aggregate) {
    const editor = vscode.window.activeTextEditor, at = uri ? vscode.Uri.parse(String(uri)) : editor?.document.uri, root = at && projectOf(at);
    if (!root) return void vscode.window.showInformationMessage('Откройте файл модели или сценариев проекта SpecScript.');
    let m;
    try { m = await ask(root, aggregate ? { aggregate } : { textDocument: { uri: at.toString() }, position: { line: editor.selection.active.line, character: editor.selection.active.character } }); }
    catch (e) { return void vscode.window.showErrorMessage(`Автомат не построен: ${e.message}`); }
    if (!m) return void vscode.window.showInformationMessage('Здесь нет агрегата: поставьте курсор в его модель, команды или сценарий.');
    const key = `${root}|${m.aggregate}`, known = panels.get(key);
    if (known) { show(known, m); known.panel.reveal(undefined, true); return known; }
    const p = { root, aggregate: m.aggregate, panel: vscode.window.createWebviewPanel('specscript.machine', m.title, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, localResourceRoots: [] }) };
    panels.set(key, p);
    p.panel.onDidDispose(() => panels.delete(key));
    p.panel.webview.onDidReceiveMessage(href => go(p, String(href)));
    show(p, m);
    return p;
  }
  function refresh(root) {
    for (const p of panels.values()) if (p.root === root) Promise.resolve(ask(root, { aggregate: p.aggregate })).then(m => { if (m && panels.has(`${root}|${p.aggregate}`)) show(p, m); }, () => { /* останется прежняя схема */ });
  }
  return { open, refresh, go, dispose: () => panels.forEach(p => p.panel.dispose()) };
};

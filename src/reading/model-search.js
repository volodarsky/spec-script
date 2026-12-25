// Поиск по именам модели и подписям. Адреса — те же, что в render-model.ts.
// Пользовательский текст попадает только в экранированную разметку, а не в скрипт.
                                    
import { readingDocs } from '../dictionary-texts.js';
import { labelOf } from '../labels.js';

const esc = (s        ) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function modelSearch(ir    , lang         ) {
  const docs = readingDocs(ir, lang);
  const links           = [];
  for (const [owner, a] of Object.entries(ir.aggregates)) {
    const group = labelOf(ir, owner, owner);
    function add(kind        , key        , name        , anchor        ) {
      const label = labelOf(ir, key, name);
      const description = docs[key]?.trim();
      const context = key === owner ? kind : kind + ' · ' + group;
      links.push(`<a href="#${esc(anchor)}" data-key="${esc(key)}" data-name="${esc(name)}">` +
        `<small>${esc(context)}</small><b>${esc(label)}</b>` +
        (key === label ? '' : `<code>${esc(key)}</code>`) +
        (description && description !== label ? `<span>${esc(description)}</span>` : '') + '</a>');
    }
    const id = owner.toLowerCase();
    add('Агрегат', owner, owner, id);
    for (const c of Object.keys(a.commands)) add('Команда', owner + '.' + c, c, c.toLowerCase());
    for (const v of Object.keys(a.views ?? {})) add('Представление', owner + '.' + v, v, v.toLowerCase());
    for (const r of Object.keys(a.rules ?? {})) add('Правило', owner + '.' + r, r, 'rule-' + id + '-' + r.toLowerCase());
  }
  return `<section class="model-search" role="search" aria-label="Поиск по модели" hidden>
<label for="model-query">Поиск по модели</label>
<div><input type="search" id="model-query" placeholder="Название или код" aria-controls="model-results" autocomplete="off">
<button type="button" aria-label="Сбросить поиск" hidden>×</button></div>
<output for="model-query" aria-live="polite"></output>
<nav id="model-results" aria-label="Результаты поиска" hidden>${links.join('\n')}</nav></section>`;
}

export const SEARCH_CSS = `
.model-search{margin:18px 0}
.model-search label{font-weight:650}
.model-search>div{display:flex;gap:4px;margin:6px 0}
.model-search input,.model-search button{font:inherit;background:var(--book-bg);color:var(--book-fg);padding:8px 10px;border:1px solid var(--book-line);border-radius:8px}
.model-search input{min-width:0;flex:1;font-size:16px}
.model-search input::-webkit-search-cancel-button{display:none}
.model-search button{cursor:pointer;min-width:38px;font-size:20px}
.model-search output,.model-search small{color:var(--book-muted)}
.model-search nav{margin-top:8px}
.model-search nav a{display:grid;gap:2px;border-top:1px solid var(--book-line);padding:8px 6px}
.model-search a:hover,.model-search a:focus-visible{background:var(--book-cur);text-decoration:none}
.model-search code{padding:0;background:none;color:var(--book-fg)}
.model-search a span{color:var(--book-muted);font-size:13px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.model-search a:focus-visible span,.model-search a:hover span{display:block}
main tr:has(a:target),main h4:target{background:var(--book-cur)}
.check-examples{border-left:3px solid var(--book-line);padding:6px 12px;margin:12px 0}
.check-examples summary{color:var(--book-link);cursor:pointer;font-weight:600}
.check-examples>p{color:var(--book-muted);font-size:14px}
.check-examples ul{padding-left:18px}
.check-examples>ul>li{padding:8px;list-style:none;border-top:1px solid var(--book-line)}
.check-examples>ul{padding:0}
.check-examples>ul>li:has(>a:target){background:var(--book-cur);border-radius:8px}
.check-examples li li{font-size:14px}
.check-examples>ul>li>ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:12px;padding:0;list-style:none;margin:8px 0}
.check-examples>ul>li>ul>li{margin:0}
.check-examples li li ul{list-style:disc}
.check-examples li li li{line-height:1.4;margin-top:6px}
.toc .sub-toggle{float:right;border:0;border-radius:4px;padding:3px 8px;background:var(--book-cur);color:var(--book-link);cursor:pointer}
.toc .sub-toggle[aria-expanded=true]{transform:rotate(90deg)}
@media(max-width:860px){.model-search nav{max-height:42vh;overflow:auto}}
@media print{.model-search{display:none}}
`;

export const SEARCH_JS = String.raw`
{
  const box=document.querySelector('.model-search'),toc=document.querySelector('aside .toc');
  for(const group of toc?.querySelectorAll(':scope>ol>li')||[]){
    const sub=group.querySelector('ol');
    if(!sub)continue;
    const toggle=document.createElement('button');
    toggle.type='button';toggle.className='sub-toggle';toggle.textContent='❯';
    toggle.setAttribute('aria-label','Подразделы · '+group.querySelector('a').textContent);
    const expand=open=>{sub.hidden=!open;toggle.setAttribute('aria-expanded',String(open))};
    toggle.addEventListener('click',()=>expand(sub.hidden));
    group.prepend(toggle);expand(false);
  }
  const input=box.querySelector('input'),clear=box.querySelector('button'),list=box.querySelector('nav');
  const norm=s=>s.toLowerCase().replaceAll('ё','е').trim();
  const entries=[...list.children].map(a=>({
    a,key:norm(a.dataset.key),name:norm(a.dataset.name),title:norm(a.querySelector('b').textContent),
    words:norm([...a.querySelectorAll('small,b,code')].map(x=>x.textContent).join(' '))
  }));
  function filter(){
    const q=norm(input.value),parts=q.split(/\s+/);
    if(toc)toc.hidden=!!q;
    list.hidden=clear.hidden=!q;
    const matches=[];
    if(q)for(const e of entries){
      e.a.hidden=!parts.every(p=>e.words.includes(p));
      if(!e.a.hidden){
        e.rank=[e.key,e.name,e.title].includes(q)?0:e.name.startsWith(q)||e.title.startsWith(q)?1:2;
        matches.push(e);
      }
    }
    matches.sort((a,b)=>a.rank-b.rank);
    for(const entry of matches)list.append(entry.a);
    box.querySelector('output').textContent=!q?'':matches.length?'Найдено — '+matches.length:'Совпадений нет. Попробуйте часть названия.';
  }
  function reset(){input.value='';filter();input.focus()}
  input.addEventListener('input',filter);
  clear.addEventListener('click',reset);
  box.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();reset();return}
    const items=[...list.querySelectorAll('a:not([hidden])')];
    if(list.hidden||!items.length)return;
    const index=items.indexOf(e.target);
    if(e.key==='Enter'&&e.target===input){e.preventDefault();items[0].click()}
    if(e.key==='ArrowDown'){e.preventDefault();items[Math.min(index+1,items.length-1)].focus()}
    if(e.key==='ArrowUp'&&index>=0){e.preventDefault();(items[index-1]||input).focus()}
  });
  box.hidden=false;filter();
}
`;

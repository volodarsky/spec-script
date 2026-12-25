// Страница specscript play: форма входа и итог. Значения модели выводятся только текстом (textContent), без разметки.
const CSS = `
:root{color-scheme:light dark;--line:light-dark(#d5d9e0,#3a3f49);--soft:light-dark(#f4f6f9,#22262d);--muted:light-dark(#5b6472,#a3abb8);--accent:light-dark(#1f5fbf,#8ab4f8);--ok:light-dark(#1d6b36,#7ccf95);--bad:light-dark(#a32020,#f39a9a);--bg:light-dark(#fff,#181b20)}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg)}
header{padding:12px 20px;border-bottom:1px solid var(--line)}h1{font-size:18px;margin:0}header p,.muted{color:var(--muted);margin:0;font-size:13px}
.pick{display:flex;gap:10px;flex-wrap:wrap;margin-top:10px}.pick label{flex:1 1 240px;min-width:0}
main{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;padding:16px 20px;max-width:1400px}
@media(max-width:800px){main{grid-template-columns:minmax(0,1fr)}}
h2{font-size:17px;margin:0 0 4px}h3{font-size:14px;margin:18px 0 6px}
label{display:block;font-size:13px}.field{margin:8px 0}.field.changed label{font-weight:600;color:var(--accent)}
input,select,textarea{font:inherit;width:100%;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:inherit}textarea{min-height:70px;font:13px/1.4 ui-monospace,monospace}
input[type=checkbox]{width:auto;margin-right:6px}button{font:inherit;padding:6px 12px;border:1px solid var(--line);border-radius:6px;background:var(--soft);color:inherit;cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
details{border:1px solid var(--line);border-radius:6px;margin:6px 0;padding:6px 10px}summary{cursor:pointer}
#outcome{padding:10px 12px;border-radius:6px;background:var(--soft);border-left:4px solid var(--muted);font-weight:600;overflow-wrap:anywhere}#outcome.done{border-color:var(--ok)}#outcome.bad{border-color:var(--bad)}
ul{list-style:none;margin:0;padding:0}li{padding:6px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}code{font:13px ui-monospace,monospace;overflow-wrap:anywhere}
.ok{color:var(--ok)}.no{color:var(--bad)}table{border-collapse:collapse;width:100%;font-size:14px}td,th{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere}caption{text-align:left;font-weight:600;padding:6px 0}
`;
const JS = `
const $=id=>document.getElementById(id);
const el=(tag,props,...kids)=>{const e=document.createElement(tag);Object.assign(e,props||{});e.append(...kids.filter(k=>k!==undefined&&k!==null));return e;};
let actions=[],n=0,edits={},turn=0,timer;
const api=async(url,opt)=>{const r=await fetch(url,opt),x=await r.json();if(!r.ok)throw new Error(x.error);return x;};
const nameOf=a=>a.title+(a.step?' — шаг '+a.step:'')+' · '+a.command+' · '+a.scenario;
const key=a=>a.scenario+(a.step?'/'+a.step:'');
function list(){
  const words=$('find').value.toLowerCase().split(/\\s+/).filter(Boolean),hit=actions.map((a,i)=>[a,i]).filter(([a,i])=>i===n||words.every(w=>nameOf(a).toLowerCase().includes(w)));
  $('action').replaceChildren(...hit.map(([a,i])=>el('option',{value:i,textContent:nameOf(a),selected:i===n})));
}
let ids=0;
// поле формы: change(значение | null) — значение отличается от сценария, undefined — снова как в сценарии
function field(f,path,change){
  const id='f'+(ids++),box=el('div',{className:'field'}),hint=el('span',{className:'muted',id:id+'h'});
  // подсказка — значение для людей; то же, что в поле, не повторяется
  hint.dataset.path=path;hint.dataset.base=f.shown===f.value||f.value===null?'':f.shown;hint.textContent=hint.dataset.base;
  let c;
  if(f.control==='enum'||f.control==='boolean'){
    const opts=f.options||[{value:'true',label:'да'},{value:'false',label:'нет'}];
    c=el('select',{},...opts.map(o=>el('option',{value:o.value,textContent:o.label})));
    hint.hidden=true;
  }else c=el(f.control==='json'?'textarea':'input',f.control==='json'?{spellcheck:false}:{type:'text',autocomplete:'off',spellcheck:false});
  c.id=id;c.setAttribute('aria-describedby',id+'h');
  const none=f.optional||f.value===null?el('input',{type:'checkbox',checked:f.value===null}):undefined;
  c.value=f.value??(c.tagName==='SELECT'?c.options[0]?.value:'');c.disabled=!!none?.checked;
  const on=()=>{c.disabled=!!none?.checked;const v=none?.checked?null:c.value;box.classList.toggle('changed',v!==f.value);change(v===f.value?undefined:v);later();};
  c.addEventListener('input',on);none?.addEventListener('change',on);
  box.append(el('label',{htmlFor:id,textContent:f.label+(f.hint?', '+f.hint:'')}),c,hint);
  if(none)box.append(el('label',{},none,'нет значения'));
  return box;
}
const put=(o,k,v)=>{if(v===undefined)delete o[k];else o[k]=v;};
function form(a){
  edits={args:{},given:[]};
  const box=$('form');
  box.replaceChildren(el('h2',{textContent:a.label}),el('p',{className:'muted',textContent:[a.description,a.source].filter(Boolean).join(' · ')}));
  if(a.before.length)box.append(el('p',{className:'muted',textContent:'До этого действия выполняются шаги: '+a.before.map(s=>s.step+'. '+s.label).join('; ')}));
  if(a.params.length)box.append(el('h3',{textContent:'Вход команды'}),...a.params.map(f=>field(f,'args.'+f.key,v=>put(edits.args,f.key,v))));
  const role={label:'Роль',shown:'',value:a.actor.value,control:'enum',options:a.actor.options};
  box.append(el('h3',{textContent:'Кто и когда'}),field(role,'actor',v=>put(edits,'actor',v)),
    field({label:'Участник (id)',shown:'',value:a.as,control:'text',optional:true},'as',v=>put(edits,'as',v)),field(a.at,'at',v=>put(edits,'at',v)));
  if(a.records.length)box.append(el('h3',{textContent:a.before.length?'Записи до первого шага':'Записи до команды'}));
  for(const r of a.records)box.append(el('details',{open:r.own&&a.records.filter(x=>x.own).length===1},el('summary',{textContent:r.label}),...r.fields.map(f=>field(f,'given.'+r.type+'.'+r.id+'.'+f.key,v=>{
    edits.given=edits.given.filter(g=>!(g.type===r.type&&g.id===r.id&&g.field===f.key));
    if(v!==undefined)edits.given.push({type:r.type,id:r.id,field:f.key,value:v});
  }))));
}
const table=(title,lines,was)=>el('table',{},el('caption',{textContent:title}),...(was?[el('tr',{},el('th',{textContent:'Поле'}),el('th',{textContent:'Было'}),el('th',{textContent:'Стало'}))]:[]),
  ...lines.map(l=>el('tr',{},el('td',{textContent:l.label}),was?el('td',{textContent:l.before}):undefined,el('td',{textContent:l.after}))));
const part=(title,...kids)=>kids.length?[el('h3',{textContent:title}),...kids]:[];
const KINDS={command:'команда',status:'статус',guard:'проверка',branch:'ветка',write:'запись',create:'создание',event:'событие',commit:'зафиксировано',rollback:'откат'};
// запись, созданное и событие — намерение внутри транзакции: сохранено, только если в конце «зафиксировано»
const trace=t=>{const undone=t[t.length-1].kind==='rollback';return el('ol',{className:'trace'},...t.map(x=>{
  const no=x.ok===false&&x.kind!=='branch',gone=undone&&['write','create','event'].includes(x.kind);
  const li=el('li',{},el('span',{className:no||x.kind==='rollback'?'no':x.ok||x.kind==='commit'?'ok':'',textContent:KINDS[x.kind]+' '}),...(x.kind==='commit'||x.kind==='rollback'?[]:[el('code',{textContent:x.at})]),
    el('span',{className:'muted',textContent:(x.label?' '+x.label:'')+(x.kind==='branch'?(x.ok?' — выбрана':' — не подошла'):no?' — отказ'+(x.error?' '+x.error:''):gone?' — не сохранено':'')+(x.source&&x.kind==='guard'?' · '+x.source:'')}));
  li.style.marginLeft=x.depth*1.25+'rem';return li;}));};
function show(r){
  const o=$('outcome');o.className=r.outcome.kind==='done'?'done':'bad';
  o.textContent={done:'',refused:'Отказ: ',violation:'Нарушена гарантия модели: ',undecided:'',invalid:'Не вычислено: '}[r.outcome.kind]+r.outcome.text+(r.outcome.nested?' — отказала вызванная команда':'');
  $('note').textContent=(r.edited?'Вход изменён.':'Вход как в сценарии.')+(r.outcome.kind==='refused'||r.outcome.kind==='violation'?' Записи не изменились, событий нет.':'');
  for(const h of document.querySelectorAll('[data-path]')){const v=r.shown[h.dataset.path];h.textContent=v===undefined?h.dataset.base:v===h.previousElementSibling.value||h.previousElementSibling.disabled?'':v;}
  $('result').replaceChildren(
    ...part('Шаги до команды',...r.earlier.map(s=>el('p',{className:'muted',textContent:s.step+'. '+s.command+' — '+s.outcome}))),
    ...part('Проверки по порядку',...(r.checks.length?[el('ul',{},...r.checks.map(c=>el('li',{},el('span',{className:c.ok?'ok':'no',textContent:c.ok?'✓ пройдена ':'✕ отказ '}),el('code',{textContent:c.text}),el('div',{className:'muted',textContent:[c.error,c.address,c.source].filter(Boolean).join(' · ')}))))]:[])),
    ...part('Выбранные ветки и вложенные вызовы',...(r.branches.length?[el('ul',{},...r.branches.map(b=>{const li=el('li',{},el('span',{textContent:b.creates?b.label+' создаёт — '+b.creates:b.label+(b.from||b.to?': '+[b.from,b.to||b.from].filter(Boolean).join(' → '):'')}),el('div',{className:'muted'},b.when?el('code',{textContent:b.when}):'без условия'));li.style.paddingLeft=b.depth*20+'px';return li;}))]:[])),
    ...part('Ход исполнения',...(r.trace.length?[trace(r.trace)]:[])),
    ...part('Изменились записи',...r.changes.map(c=>table(c.record,c.lines,true))),
    ...part('Созданы записи',...r.created.map(c=>table(c.record,c.lines))),
    ...part('События (не публикуются)',...r.events.map(e=>table(e.label===e.name?e.name:e.label+' · '+e.name,e.lines))),
    ...part('Уведомления (не отправляются)',...(r.notified.length?[el('ul',{},...r.notified.map(x=>el('li',{textContent:x.to+': '+x.text})))]:[])),
    ...part('Отозванные уведомления',...(r.withdrawn.length?[el('ul',{},...r.withdrawn.map(x=>el('li',{textContent:x})))]:[])));
}
function problem(m){$('outcome').className='bad';$('outcome').textContent=m;$('note').textContent='';$('result').replaceChildren();}
// ответы приходят не по порядку: показывается только последний запрос
async function run(){const my=++turn;try{const r=await api('/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({n,edits})});if(my===turn)show(r);}catch(e){if(my===turn)problem(e.message==='Failed to fetch'?'Команда specscript play остановлена':e.message);}}
function later(){clearTimeout(timer);turn++;timer=setTimeout(run,200);}
async function choose(i){
  n=i;list();clearTimeout(timer);const my=++turn;history.replaceState(null,'','#'+encodeURIComponent(key(actions[i])));
  try{const a=await api('/action?n='+i);if(my!==turn)return;form(a);if(a.problem)problem(a.problem);else await run();}catch(e){if(my===turn)problem(e.message);}
}
const fromHash=()=>{let h='';try{h=decodeURIComponent(location.hash.slice(1));}catch{}return Math.max(0,actions.findIndex(a=>key(a)===h));};
$('find').addEventListener('input',list);$('action').addEventListener('change',e=>choose(Number(e.target.value)));$('reset').addEventListener('click',()=>choose(n));
addEventListener('hashchange',()=>choose(fromHash()));
api('/actions').then(x=>{actions=x.actions;$('project').textContent=x.project;document.title='Исследование — '+x.project;choose(fromHash());}).catch(e=>problem(e.message));
`;
export const PAGE = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Исследование модели</title><link rel="icon" href="data:,"><style>${CSS}</style></head><body>
<header><h1>Исследование модели: <span id="project"></span></h1><p>Копия состояния из сценария. Файлы проекта не меняются, наружу ничего не отправляется.</p>
<div class="pick"><label>Найти действие<input id="find" type="search" autocomplete="off"></label><label>Действие сценария<select id="action"></select></label></div></header>
<main><section aria-label="Вход"><div id="form"></div><p><button id="reset" type="button">Вернуть как в сценарии</button></p></section>
<section aria-label="Итог"><div id="outcome" role="status"></div><p id="note" class="muted"></p><div id="result"></div></section></main>
<script>${JS}</script></body></html>`;

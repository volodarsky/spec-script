// Представление книги для браузера. Все данные, включая HTTP, доступны без сети и JS.
// Модуль без внешних зависимостей: его можно использовать и при публикации уже собранной книги.
import { FULL_JS } from './fullscreen.js';

                                
                                                                         
                                                                                                 
const esc = (x         ) => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const code = (v         ) => `<code>${esc(v)}</code>`;
const details = (title        , text        , open = false) =>
  `<details${open ? ' open' : ''}><summary>${title}</summary>${text}</details>`;
const json = (v         ) => `<pre>${esc(JSON.stringify(v, null, 2))}</pre>`;

// Имена operationId задаются emit-http. У счётчика своя операция, но права и модель — представления.
function actions(ir      ) {
  const index = new Map                ();
  const label = (key        ) => ir.labels?.[key] ?? key.split('.').at(-1);
  for (const [agg, a] of Object.entries      (ir.aggregates)) {
    const group = label(agg);
    index.set(`get${agg}`.toLowerCase(), { group, title: `${group} по id`, model: `read-${agg.toLowerCase()}`, actors: [] });
    index.set(`open${agg}file`.toLowerCase(), { group, title: `Файл: ${group}`, model: agg.toLowerCase(), actors: [] });
    for (const [name, op] of Object.entries      ({ ...a.commands, ...a.views })) {
      const model = name.toLowerCase(), title = label(`${agg}.${name}`);
      const action = { group, title, model, actors: op.actors };
      index.set(model, action);
      if (op.count) index.set(model + 'count', { ...action, title: `${title} · количество`, count: true });
    }
  }
  return index;
}

function type(s      )         {
  if (s.$ref) {
    const name = s.$ref.split('/').pop();
    return `<a href="#s-${esc(name.toLowerCase())}">${esc(name)}</a>`;
  }
  if (s.items) return `${type(s.items)}[]${s.type?.includes('null') ? ' | null' : ''}`;
  return esc([Array.isArray(s.type) ? s.type.join(' | ') : s.type, s.format].filter(Boolean).join(' · ') || '—');
}

function fields(params        ) {
  if (!params.length) return '';
  const rows = params.map(p => {
    const s = p.schema;
    const limits = ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'default', 'x-unit', 'x-scale'];
    const info = [esc(p.description || s.description || ''), s.readOnly && 'Только чтение',
      p.explode === false && `Через запятую. Для точных значений повторяйте ${code(p.name + '[]')} для каждого элемента.`,
      (s.enum ?? s.items?.enum)?.map(code).join(' · '), ...limits.filter(k => s[k] !== undefined).map(k => `${k}: ${code(s[k])}`)];
    return `<tr><td>${code(p.name)}<small>${p.required ? 'Обязательно' : 'Необязательно'}</small></td>` +
      `<td>${type(s)}<small>${esc(p.in ?? '')}</small></td><td>${info.filter(Boolean).join('<br>') || '—'}</td></tr>`;
  });
  return `<div class="table"><table><thead><tr><th>Название</th><th>Тип</th><th>Описание и ограничения</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

// Иллюстрация структуры на уровне транспорта, не результат прогона и не обещание прохождения правил.
// Распространённые маски ввода — литералы, классы символов и повторы.
// Не исполняем произвольные выражения и ограничиваем размер иллюстрации.
function stringSample(s      )         {
  const size = Math.min(256, s.maxLength ?? Infinity, Math.max(6, s.minLength ?? 0));
  const fallback = 'string'.padEnd(size, 'x').slice(0, size);
  if (!s.pattern) return fallback;
  const pattern = String(s.pattern).replace(/^\^/, '').replace(/\$$/, '');
  const token = /(\\[dws.+()\-]|\[[^\]]+\]|[\w :/@-])(?:\{(\d+)(?:,\d*)?\}|[+*?])?/y;
  let out = '', i = 0;
  while (i < pattern.length) {
    const m = token.exec(pattern);
    if (!m || out.length + Number(m[2] ?? 1) > 256) return fallback;
    const ch = m[1];
    if (ch.startsWith('[^')) return fallback;
    const first = ch.startsWith('[') ? ch.slice(1, -1) : ch;
    const c = first.startsWith('\\d') ? '0' : first.startsWith('\\w') ? 'a' :
      first.startsWith('\\s') ? ' ' : first.startsWith('\\') ? first[1] : first[0];
    out += c.repeat(Number(m[2] ?? 1));
    i = token.lastIndex;
  }
  return out;
}

function sample(s      , schemas      , refs           = [])          {
  if (s.$ref) {
    if (refs.includes(s.$ref)) return null;
    return sample(schemas[s.$ref.split('/').pop()] ?? {}, schemas, [...refs, s.$ref]);
  }
  if (s.oneOf) return sample(s.oneOf[0], schemas, refs);
  if (s.allOf) return Object.assign({}, ...s.allOf.map((part      ) => sample(part, schemas, refs)));
  if (s.properties) return Object.fromEntries(Object.entries      (s.properties).map(([k, v]) => [k, sample(v, schemas, refs)]));
  if (s.items) return s.maxItems === 0 ? [] : Array(Math.min(32, Math.max(1, s.minItems ?? 1))).fill(sample(s.items, schemas, refs));
  const t = Array.isArray(s.type) ? s.type[0] : s.type;
  return s.example ?? s.default ?? s.const ?? s.enum?.[0] ?? (t === 'integer' ? s.minimum ?? Math.min(0, s.maximum ?? 0) : t === 'boolean' ? false :
    t === 'object' ? {} : t === 'null' ? null : s.format === 'int64-decimal' ? '0' : s.format === 'date' ? '2026-01-01' : s.format === 'date-time' ? '2026-01-01T00:00:00Z' : stringSample(s));
}

function payload(msg      , schemas      ) {
  return Object.entries      (msg.content ?? {}).map(([mime, media]) => {
    const s = media.schema ?? {}, def = s.$ref ? schemas[s.$ref.split('/').pop()] : s;
    const props = Object.entries      (def?.properties ?? {}).map(([name, schema]) => ({ name, schema, required: def.required?.includes(name) }));
    const errors           = s.allOf?.flatMap((a      ) => a.properties?.error?.enum ?? []) ?? [];
    return `<p>${code(mime)} ${s.$ref ? type(s) : ''}</p>` +
      (errors.length ? `<p>Коды отказа: ${errors.map(code).join(', ')}</p>` : '') +
      (props.length ? details('Поля', fields(props), true) : '') +
      (mime === 'application/json' ? details('Пример структуры JSON', json(media.example ?? sample(s, schemas))) : '');
  }).join('');
}

export function apiReader(api      , ir      , examples                        ) {
  const groups = new Map                  (), sections           = [];
  const index = actions(ir), prefix = String(api.servers?.[0]?.url ?? '').replace(/\/$/, '');
  const schemas = api.components?.schemas ?? {}, auth = api.components?.securitySchemes ?? {};
  for (const [path, methods] of Object.entries      (api.paths)) for (const [method, op] of Object.entries      (methods)) {
    const m = method.toUpperCase(), id = op.operationId.toLowerCase();
    const action                     = op['x-notifications']
      ? { group: 'Уведомления', title: 'Уведомления участника', actors: ir.actors, model: 'уведомления' }
      : index.get(id);
    const group = action?.group ?? 'Прочее', title = action?.title ?? op.summary ?? op.operationId;
    const roles = (op['x-read']?.roles ?? op['x-file']?.roles ?? action?.actors ?? []).filter((r        ) => r !== 'System').map((r        ) => ir.labels?.[`Actor.${r}`] ?? r);
    const full = prefix + path, verb = `<b class="verb ${esc(m)}">${esc(m)}</b>`;
    const errors = Object.values      (op.responses).flatMap(r =>
      r.content?.['application/json']?.schema?.allOf?.flatMap((s      ) => s.properties?.error?.enum ?? []) ?? []);
    const search = [group, title, id, full, ...roles, ...errors].join(' ').toLowerCase();
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group) .push(`<a href="#op-${esc(id)}" data-verb="${esc(m)}" data-key="${esc(search)}">${verb}${esc(title)}</a>`);
    const cases = (examples.get(action?.model ?? '') ?? []).filter(c => !!c.count === !!action?.count);
    const links = cases.map(c => `<a href="scenarios.html#${esc(c.anchor)}">${esc(c.title)}</a>`);
    const entry = (op.security ?? api.security ?? []).flatMap((s      ) => Object.keys(s).map(k => {
      const d = auth[k];
      return d?.in ? `${esc(d.in)} ${code(d.name)}` : code(k);
    }));
    const params         = op.parameters ?? [];
    const query = params.filter(p => p.in === 'query' && (p.required || p.schema.default != null));
    const url = full + (query.length ? '?' + query.map(p => `${p.name}=${encodeURIComponent(String(sample(p.schema, schemas)))}`).join('&') : '');
    const headers = params.filter(p => p.in === 'header' && p.required).map(p => `${p.name}: ${sample(p.schema, schemas)}`);
    const body = op.requestBody;
    const bodySchema = body?.content?.['application/json']?.schema;
    const required = (bodySchema?.$ref ? schemas[bodySchema.$ref.split('/').pop()] : bodySchema)?.required;
    const bodyHint = body?.content?.['multipart/form-data'] ? 'Форма с файлом: остальные параметры (input) — раньше файла.' : body?.required ? 'Тело обязательно.' : required?.length
      ? `Передайте JSON с обязательными полями: ${required.map(code).join(', ')}.` : 'Тело можно опустить.';
    const responses = Object.entries      (op.responses).map(([status, r]) => {
      const headers = Object.keys(r.headers ?? {});
      return details(`<b>${esc(status)}</b> &nbsp; ${esc(r.description ?? '')}`,
        (headers.length ? `<p>Заголовки: ${headers.map(code).join(', ')}</p>` : '') + payload(r, schemas), status.startsWith('2'));
    });
    sections.push(`<section class="operation" id="op-${esc(id)}" tabindex="-1">
<div class="sub">HTTP API &nbsp; / &nbsp; ${esc(group)}</div><h2>${esc(title)}</h2>
<div class="endpoint">${verb}${code(full)}</div>
${roles.length ? `<p><b>Доступ:</b> ${esc(roles.join(', '))}</p>` : ''}
${entry.length ? `<p>Вход: ${entry.join(' или ')}</p>` : ''}
<nav class="jump">${action ? `<a href="model.html#${esc(action.model)}">В модели ↗</a>` : ''}<a href="#ref-op-${esc(id)}">Полное описание</a><a href="#op-${esc(id)}">Ссылка на операцию</a></nav>
${links.length ? details(`Сценарии · ${links.length}`, `<div class="case-links">${links.join('')}</div>`) : ''}
${op['x-impl'] ? `<p>${esc(op.description)}</p>` : ''}
<h3>Шаблон запроса</h3><pre>${esc([m + ' ' + url, ...headers].join('\n'))}</pre>
${params.length ? '<h3>Параметры</h3>' + fields(params) : ''}
${body ? `<h3>Тело запроса</h3><p>${bodyHint}</p>${payload(body, schemas)}` : ''}
<h3>Ответы</h3>${responses.join('')}
${details(`OpenAPI · ${esc(op.operationId)}`, json(op))}</section>`);
  }
  const nav = [...groups].map(([group, list]) => details(`${esc(group)} · ${list.length}`, list.join(''))).join('');
  const menu = `<nav class="routes" aria-label="Операции HTTP"><div class="filters" hidden>
<input type="search" aria-label="Поиск по названию, пути, роли или коду ошибки" placeholder="Название, путь, роль, ошибка">
<select aria-label="Метод"><option value="">Все методы</option><option>GET</option><option>POST</option></select>
<span role="status"></span></div>${nav}</nav>`;
  return { menu, body: sections.join('\n'), prefix };
}

// При печати и без JavaScript — все операции. С JS адрес управляет выбранной операцией и ссылками на схемы.
export const API_JS = `
{
  const nav=document.querySelector('.routes'), filter=nav.querySelector('.filters');
  const input=filter.querySelector('input'), method=filter.querySelector('select');
  const items=[...nav.querySelectorAll('a')], groups=[...nav.querySelectorAll('details')];
  const pages=[...document.querySelectorAll('.operation')], ref=document.querySelector('.reference');
  function search(){
    const term=input.value.trim().toLowerCase();
    let n=0;
    for(const a of items){
      a.hidden=!a.dataset.key.includes(term)||!!method.value&&method.value!==a.dataset.verb;
      if(!a.hidden)n++;
    }
    for(const g of groups){
      g.hidden=!g.querySelector('a:not([hidden])');
      g.open=!!term||!!method.value||!!g.querySelector('[aria-current]');
    }
    filter.querySelector('[role=status]').textContent=n?'Найдено: '+n:'Нет совпадений';
  }
  function display(){
    let hash=location.hash.slice(1);
    try { hash=decodeURIComponent(hash) } catch {}
    const el=document.getElementById(hash), reference=el&&ref.contains(el);
    const selected=reference?null:pages.find(p=>p===el)||pages[0];
    for(const p of pages)p.hidden=p!==selected;
    ref.hidden=!!selected;
    for(const a of items){
      if(selected&&a.hash==='#'+selected.id){
        a.setAttribute('aria-current','page');
        if(a.hidden){input.value='';method.value=''}
      }else a.removeAttribute('aria-current');
    }
    search();
    const cur=nav.querySelector('[aria-current]');
    if(cur)nav.scrollTop+=cur.getBoundingClientRect().top-nav.getBoundingClientRect().top-nav.clientHeight/2;
    if(el){el.scrollIntoView();if(selected)selected.focus({preventScroll:true})}
  }
  filter.hidden=false;
  input.addEventListener('input',search);method.addEventListener('change',search);
  addEventListener('hashchange',display);display();
}`;

export const MAP_JS = FULL_JS + `
for(const map of document.querySelectorAll('.concept-map')){
  const box=document.createElement('div'),bar=document.createElement('div');
  box.className='concept-full';bar.className='map-tools';
  const button=(name,act)=>{
    const b=document.createElement('button');b.type='button';b.textContent=name;
    b.addEventListener('click',()=>act(b));bar.append(b);return b;
  };
  button('Увеличить схему',b=>{b.textContent=map.classList.toggle('actual')?'Вписать схему':'Увеличить схему'});
  map.before(box);box.append(bar,map);fullScreen(box,map,button);
  const edges=[...map.querySelectorAll('.concept-edge')],lines=map.querySelectorAll('polyline');
  const nodes=map.querySelectorAll('.concept-node');
  function highlight(item){
    const near=new Set([item?.dataset.model]);
    edges.forEach((edge,i)=>{
      const {from,to}=edge.dataset;
      const on=edge===item||from===item?.dataset.model||to===item?.dataset.model;
      if(on){near.add(from);near.add(to)}
      lines[i].classList.toggle('active',on);
      lines[i].classList.toggle('dim',!!item&&!on);
      edge.classList.toggle('dim',!!item&&!on);
    });
    for(const node of nodes)node.classList.toggle('dim',!!item&&!near.has(node.dataset.model));
  }
  for(const a of map.querySelectorAll('a')){
    a.addEventListener('mouseenter',()=>highlight(a));
    a.addEventListener('mouseleave',()=>highlight(null));
    a.addEventListener('focus',()=>highlight(a));
    a.addEventListener('blur',()=>highlight(null));
  }
}
for(const box of document.querySelectorAll('.states')){
  const panel=document.createElement('div');
  panel.className='map-tools';
  const add=(name,act)=>{
    const b=document.createElement('button');b.type='button';b.textContent=name;
    b.addEventListener('click',()=>act(b));panel.append(b);
  };
  for(const a of box.querySelectorAll('.fsm a'))a.addEventListener('click',()=>{
    for(const node of box.querySelectorAll('.selected'))node.classList.remove('selected');
    a.classList.add('selected');
    for(const id of (a.dataset.branches||a.getAttribute('href').slice(1)).split(' ')){
      const target=document.getElementById(id);
      target.closest('details').open=true;target.classList.add('selected');
    }
  });
  const rows=[...box.querySelectorAll('details.from')];
  if(rows.length)add('Все переходы',b=>{
    const show=rows.some(d=>!d.open);
    for(const d of rows)d.open=show;
    b.textContent=show?'Свернуть переходы':'Все переходы';
  });
  if(box.querySelector('svg')){
    add('−',()=>box.dataset.zoom='small');
    add('100%',()=>delete box.dataset.zoom);
    add('+',()=>box.dataset.zoom='large');
    box.prepend(panel);
  }
  const bar=box.querySelector('.fsm-filter');
  if(!bar)continue;
  // схема остаётся целиком: неподходящее бледнеет, адреса веток и текст под схемой прежние
  const lanes=[...box.querySelectorAll('.lane')],lines=[...box.querySelectorAll('.fsm-path')];
  const badges=[...box.querySelectorAll('.fsm a[data-branches]')],nodes=[...box.querySelectorAll('.fsm-node')];
  const note=bar.querySelector('output'),fields=[...bar.querySelectorAll('[data-filter]')];
  function filter(){
    const f={};
    for(const x of fields)f[x.dataset.filter]=x.type==='checkbox'?x.checked:x.value;
    const active=Object.values(f).some(Boolean);
    const walk=f.path?[...box.querySelectorAll('.paths [data-path]')].find(p=>p.dataset.path===f.path):null;
    const steps=walk?[...walk.querySelectorAll('li')]:[];
    const passed=new Set(steps.flatMap(s=>(s.dataset.targets||'').split(' ').filter(Boolean)));
    const fits=l=>(!f.status||l.dataset.from===f.status||l.dataset.to===f.status)&&(!f.role||l.dataset.roles.split(' ').includes(f.role))&&
      (!f.op||l.dataset.op===f.op)&&(!f.none||'none' in l.dataset)&&(!walk||passed.has(l.id));
    const on=new Set(lanes.filter(fits)),ids=new Set([...on].map(l=>l.id));
    for(const l of lanes)l.classList.toggle('off',active&&!on.has(l));
    badges.forEach((a,i)=>{
      const hit=a.dataset.branches.split(' ').some(id=>ids.has(id));
      a.classList.toggle('off',active&&!hit);lines[i].classList.toggle('off',active&&!hit);lines[i].classList.toggle('on',active&&hit);
    });
    const near=new Set([...on].flatMap(l=>[l.dataset.from,l.dataset.to]));
    const refused=new Set(steps.filter(s=>'refused' in s.dataset).map(s=>s.dataset.at));
    if(f.status)near.add(f.status);
    for(const s of steps)if(s.dataset.at)near.add(s.dataset.at);
    for(const n of nodes){
      const kept=f.op&&(n.dataset.keep||'').split(' ').includes(f.op);
      n.classList.toggle('off',active&&!near.has(n.dataset.state)&&!kept);
      n.classList.toggle('refused',refused.has(n.dataset.state));
    }
    if(walk)walk.closest('details').open=true;
    note.textContent=active?'Переходов: '+on.size+' из '+lanes.length+(walk?'. Шаги: '+steps.map(s=>s.dataset.step+') '+s.textContent).join('; '):''):'';
  }
  bar.addEventListener('change',filter);
  bar.querySelector('button').addEventListener('click',()=>{for(const x of fields)if(x.type==='checkbox')x.checked=false;else x.value='';filter()});
  // пришли из шага процесса: на полной схеме выделен переход его команды
  const asked=new URLSearchParams(location.search).get('show'),own=bar.querySelector('[data-filter=op]');
  if(asked&&own&&box.contains(document.getElementById(location.hash.slice(1)))&&[...own.options].some(o=>o.value===asked))own.value=asked;
  bar.hidden=false;filter();
}
// возврат «назад» загружает страницу заново: карточку из адреса раскрываем сами, не полагаясь на браузер
if(location.hash){
  let id=location.hash.slice(1);
  try{id=decodeURIComponent(id)}catch{}
  const target=document.getElementById(id);
  let closed=false;
  for(let d=target?.closest('details');d;d=d.parentElement.closest('details'))if(!d.open){d.open=true;closed=true}
  if(closed)target.scrollIntoView();
}`;

// Ссылка обратно к шагу процесса (processes.html), из которого открыта страница
export const STEP_JS = `
{
  const step=new URLSearchParams(location.search).get('step');
  if(/^process-[\\w-]+$/.test(step||'')){
    const a=document.createElement('a');
    a.className='step-back';a.href='processes.html#'+step;a.textContent='← К шагу процесса';
    document.querySelector('main').prepend(a);
  }
}
`;

// Возврат «назад» с другой страницы: раскрытые разделы, масштаб, фильтры, фокус и место — как были. Вид записывается в
// запись истории при уходе по ссылке; схема таблиц (er-map.ts) хранит свою часть сама.
export const VIEW_JS = `
{
  const all=s=>[...document.querySelectorAll(s)].filter(x=>!x.closest('.erd'));
  const places='a,button,summary,input,select';
  addEventListener('click',e=>{
    const a=e.target.closest?.('a[href]');
    if(!a||typeof a.href!=='string'||a.href.split('#')[0]===location.href.split('#')[0])return;
    const view={y:scrollY,open:all('details').map(d=>+d.open).join(''),zoom:all('.states').map(b=>b.dataset.zoom||''),
      map:all('.concept-map').map(m=>m.classList.contains('actual')),
      form:all('input,select').map(x=>x.type==='checkbox'?x.checked:x.value),
      focus:[...document.querySelectorAll(places)].indexOf(a)};
    dispatchEvent(new CustomEvent('book-save',{detail:view}));
    history.replaceState({view},'');
  },true);
  addEventListener('load',()=>{
    const view=history.state?.view;
    if(!view)return;
    all('details').forEach((d,i)=>{d.open=view.open[i]==='1'});
    all('.states').forEach((b,i)=>{if(view.zoom[i])b.dataset.zoom=view.zoom[i];else delete b.dataset.zoom});
    all('.concept-map').forEach((m,i)=>{if(view.map[i]!==m.classList.contains('actual'))m.previousElementSibling.querySelector('button').click()});
    const touched=new Set();
    all('input,select').forEach((x,i)=>{
      const v=view.form[i],key=x.type==='checkbox'?'checked':'value';
      if(v===undefined||x[key]===v)return;
      x[key]=v;touched.add(x);
    });
    for(const x of touched)x.dispatchEvent(new Event(x.type==='search'?'input':'change',{bubbles:true}));
    dispatchEvent(new CustomEvent('book-restore',{detail:view}));
    // после переходов по якорю, которые страница откладывает на кадр
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      document.querySelectorAll(places)[view.focus]?.focus({preventScroll:true});
      scrollTo(0,view.y);
      dispatchEvent(new CustomEvent('book-place',{detail:view}));
    }));
  });
}`;

// scripting: none — после «назад» Chrome не всегда раскрывает блок, где цель адреса; со скриптом страница раскрывает его сама
export const READER_CSS = `
.step-back{position:fixed;right:16px;bottom:16px;z-index:3;box-shadow:0 2px 8px #0003;padding:6px 12px;border:1px solid var(--book-line);border-radius:8px;background:var(--book-bg)}
@media print{.step-back{display:none}}
[hidden]{display:none!important}
@media (scripting:none){details:has(:target)::details-content{content-visibility:visible;block-size:auto}}
body{font:16px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}
main{width:100%;margin-inline:auto;padding:36px 5% 90px}
aside{padding:22px 18px;font-size:14px}
.docs a:first-child{font-size:17px;font-weight:700;margin-bottom:8px}
.toc li{margin:8px 0}.toc>ol>li>a{font-weight:620}.toc ol ol{font-size:13px}
main p,main>ul,main>ol{max-width:72ch}
main li+li{margin-top:.45em}h2{margin-top:2.4em}h3{margin-top:2em}h4{font-size:1.15rem;margin-top:2.5em}
.card{margin:36px 0 56px;padding:26px 30px;border:1px solid var(--book-line);border-radius:16px}
.card:target{border-color:var(--book-link)}.card h4{font-size:1.35rem;line-height:1.35;margin-bottom:12px}
.card .lead{font-size:17px;margin:20px 0}.card h5{font-size:1rem}
.card .meta{line-height:2}.expect{margin:20px 0}.card details{margin:0;padding:14px 0}.examples{margin-top:18px}
.kv,.kv div,.kv dd{min-width:0}.kv{grid-template-columns:minmax(0,1fr)}
.flow{max-width:720px;margin:22px 0;overflow:auto}.flow svg{min-width:540px}
.flow .act{fill:var(--book-cur);stroke:var(--book-link)}.flow text.on-act,.flow text.small.on-act,.flow .act+text{fill:var(--book-fg)}
.flow figcaption{margin-top:8px;max-width:72ch}.states details.from{padding:12px 16px}
.er{grid-template-columns:repeat(auto-fill,minmax(min(100%,260px),1fr));gap:16px}.er-t{padding:16px}
.map-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:16px 0}
.map-tools button,.map-tools input{background:var(--book-bg);color:var(--book-fg);font:inherit;font-size:14px;border:1px solid var(--book-line);border-radius:8px;padding:8px 12px;max-width:100%}
.map-tools button{cursor:pointer;min-width:38px}.map-tools button:hover{background:var(--book-cur)}
.table{margin:18px 0 28px}table{width:100%;font-size:14px}td,th{padding:10px 12px;overflow-wrap:normal}th{font-weight:600}
td{font-variant-numeric:tabular-nums}.expect td{white-space:nowrap}code{font-size:.875em}
summary{cursor:pointer;color:var(--book-link)}pre{white-space:pre-wrap;overflow-wrap:anywhere}
.sub,.operation small{color:var(--book-muted);font-size:14px}.operation small{display:block;font-size:13px;margin-top:4px}
.jump{display:flex;flex-wrap:wrap;gap:12px 22px;margin:18px 0;font-size:14px;font-weight:550}
.case-links{display:grid;gap:8px;margin-top:12px}
.api aside{display:flex;flex-direction:column}.api .docs{flex-flow:row wrap;gap:4px;margin-bottom:12px}
.api .docs a{font-size:13px;padding:4px 6px}.api .docs a:first-child{width:100%;font-size:17px}
.routes{overflow:auto;min-height:180px;padding-right:6px}.filters{position:sticky;top:0;padding:10px 0;background:var(--book-soft);border-bottom:1px solid var(--book-line)}
.filters input,.filters select{background:var(--book-bg);color:inherit;max-width:100%;border:1px solid var(--book-line);border-radius:6px;padding:8px;font:inherit}
.filters input{width:100%;margin-bottom:8px}.filters span{margin-left:6px;font-size:13px}
.routes details{margin-top:12px}.routes summary{font-weight:630;padding:6px 0;color:var(--book-fg)}
.routes a{padding:8px 5px;display:flex;gap:8px;align-items:baseline;color:var(--book-fg);border-radius:5px}
.routes a[aria-current]{background:var(--book-cur)}
.verb{background:var(--book-cur);color:var(--book-link);font-size:13px;padding:3px 8px;border-radius:5px;font-weight:720;line-height:1.5}
.verb.POST{color:var(--book-ok);background:var(--book-ok-bg)}.routes .verb{font-size:10px;min-width:44px;text-align:center;padding:2px 4px}
.endpoint{display:flex;align-items:baseline;gap:10px;padding:14px;background:var(--book-soft);border:1px solid var(--book-line);border-radius:9px;margin:18px 0}
.endpoint code{padding:0;font-size:15px}.operation h2{margin:10px 0;border:0;font-size:1.9em}.operation h3{margin-top:30px;font-size:19px}
.operation details{padding:14px 0;border-top:1px solid var(--book-line)}.operation details details{margin-top:12px;padding:10px 0 4px 16px}
.operation th,.operation td{border-width:0 0 1px}.operation table{min-width:510px}.operation td:nth-child(-n+2){width:23%}
.operation pre{background:#16263b;color:#e2eeff;padding:18px;font:14px/1.6 ui-monospace,monospace}
.operation+.operation{border-top:1px solid var(--book-line);padding-top:32px;margin-top:36px}
.operation[hidden]+.operation{border-top:0;padding:0;margin:0}
.operation:focus-visible{outline:0}.operation:focus-visible h2{color:var(--book-link)}
@media(max-width:860px){main{padding:22px 16px 64px}.card{padding:20px 14px}.api .routes{height:34vh}.operation h2{font-size:1.5em}.endpoint code{font-size:13px}}
@media print{.api aside,.map-tools{display:none}.operation[hidden],.reference[hidden]{display:block!important}.flow svg{min-width:0}.table{overflow:visible;max-height:none}.operation table{min-width:0}}
`;

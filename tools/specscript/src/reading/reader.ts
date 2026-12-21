// Представление книги для браузера. Все данные, включая HTTP, доступны без сети и JS.
// Модуль без зависимостей: его можно использовать и при публикации уже собранной книги.
type Data = Record<string, any>;
export type Example = { anchor: string; title: string; count?: boolean };
type Action = { group: string; title: string; model: string; actors: string[]; count?: boolean };
const esc = (x: unknown) => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const code = (v: unknown) => `<code>${esc(v)}</code>`;
const details = (title: string, text: string, open = false) =>
  `<details${open ? ' open' : ''}><summary>${title}</summary>${text}</details>`;
const json = (v: unknown) => `<pre>${esc(JSON.stringify(v, null, 2))}</pre>`;

// Имена operationId задаются emit-http. У счётчика своя операция, но права и модель — представления.
function actions(ir: Data) {
  const index = new Map<string, Action>();
  const label = (key: string) => ir.labels?.[key] ?? key.split('.').at(-1);
  for (const [agg, a] of Object.entries<Data>(ir.aggregates)) {
    const group = label(agg);
    index.set(`get${agg}`.toLowerCase(), { group, title: `${group} по id`, model: `read-${agg.toLowerCase()}`, actors: [] });
    for (const [name, op] of Object.entries<Data>({ ...a.commands, ...a.views })) {
      const model = name.toLowerCase(), title = label(`${agg}.${name}`);
      const action = { group, title, model, actors: op.actors };
      index.set(model, action);
      if (op.count) index.set(model + 'count', { ...action, title: `${title} · количество`, count: true });
    }
  }
  return index;
}

function type(s: Data): string {
  if (s.$ref) {
    const name = s.$ref.split('/').pop();
    return `<a href="#s-${esc(name.toLowerCase())}">${esc(name)}</a>`;
  }
  if (s.items) return `${type(s.items)}[]${s.type?.includes('null') ? ' | null' : ''}`;
  return esc([Array.isArray(s.type) ? s.type.join(' | ') : s.type, s.format].filter(Boolean).join(' · ') || '—');
}

function fields(params: Data[]) {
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
function sample(s: Data, schemas: Data, depth = 0): unknown {
  if (depth > 6) return '…';
  if (s.$ref) return sample(schemas[s.$ref.split('/').pop()] ?? {}, schemas, depth + 1);
  if (s.allOf) return Object.assign({}, ...s.allOf.map((part: Data) => sample(part, schemas, depth + 1)));
  if (s.properties) return Object.fromEntries(Object.entries<Data>(s.properties).map(([k, v]) => [k, sample(v, schemas, depth + 1)]));
  if (s.items) return s.maxItems === 0 ? [] : [sample(s.items, schemas, depth + 1)];
  const t = Array.isArray(s.type) ? s.type[0] : s.type;
  return s.example ?? s.default ?? s.enum?.[0] ?? (t === 'integer' ? s.minimum ?? 0 : t === 'boolean' ? false :
    t === 'object' ? {} : s.format === 'int64-decimal' ? '0' : s.format === 'date' ? '2026-01-01' : s.format === 'date-time' ? '2026-01-01T00:00:00Z' : 'string');
}

function payload(msg: Data, schemas: Data) {
  return Object.entries<Data>(msg.content ?? {}).map(([mime, media]) => {
    const s = media.schema ?? {}, def = s.$ref ? schemas[s.$ref.split('/').pop()] : s;
    const props = Object.entries<Data>(def?.properties ?? {}).map(([name, schema]) => ({ name, schema, required: def.required?.includes(name) }));
    const errors: string[] = s.allOf?.flatMap((a: Data) => a.properties?.error?.enum ?? []) ?? [];
    return `<p>${code(mime)} ${s.$ref ? type(s) : ''}</p>` +
      (errors.length ? `<p>Коды отказа: ${errors.map(code).join(', ')}</p>` : '') +
      (props.length ? details('Поля', fields(props), true) : '') +
      (mime === 'application/json' ? details('Пример структуры JSON', json(media.example ?? sample(s, schemas))) : '');
  }).join('');
}

export function apiReader(api: Data, ir: Data, examples: Map<string, Example[]>) {
  const groups = new Map<string, string[]>(), sections: string[] = [];
  const index = actions(ir), prefix = String(api.servers?.[0]?.url ?? '').replace(/\/$/, '');
  const schemas = api.components?.schemas ?? {}, auth = api.components?.securitySchemes ?? {};
  for (const [path, methods] of Object.entries<Data>(api.paths)) for (const [method, op] of Object.entries<Data>(methods)) {
    const m = method.toUpperCase(), id = op.operationId.toLowerCase();
    const action: Action | undefined = op['x-notifications']
      ? { group: 'Уведомления', title: 'Уведомления участника', actors: ir.actors, model: 'уведомления' }
      : index.get(id);
    const group = action?.group ?? 'Прочее', title = action?.title ?? op.summary ?? op.operationId;
    const roles = (op['x-read']?.roles ?? action?.actors ?? []).filter((r: string) => r !== 'System').map((r: string) => ir.labels?.[`Actor.${r}`] ?? r);
    const full = prefix + path, verb = `<b class="verb ${esc(m)}">${esc(m)}</b>`;
    const errors = Object.values<Data>(op.responses).flatMap(r =>
      r.content?.['application/json']?.schema?.allOf?.flatMap((s: Data) => s.properties?.error?.enum ?? []) ?? []);
    const search = [group, title, id, full, ...roles, ...errors].join(' ').toLowerCase();
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(`<a href="#op-${esc(id)}" data-verb="${esc(m)}" data-key="${esc(search)}">${verb}${esc(title)}</a>`);
    const cases = (examples.get(action?.model ?? '') ?? []).filter(c => !!c.count === !!action?.count);
    const links = cases.map(c => `<a href="scenarios.html#${esc(c.anchor)}">${esc(c.title)}</a>`);
    const entry = (op.security ?? api.security ?? []).flatMap((s: Data) => Object.keys(s).map(k => {
      const d = auth[k];
      return d?.in ? `${esc(d.in)} ${code(d.name)}` : code(k);
    }));
    const params: Data[] = op.parameters ?? [];
    const query = params.filter(p => p.in === 'query' && (p.required || p.schema.default != null));
    const url = full + (query.length ? '?' + query.map(p => `${p.name}=${encodeURIComponent(String(sample(p.schema, schemas)))}`).join('&') : '');
    const headers = params.filter(p => p.in === 'header' && p.required).map(p => `${p.name}: ${sample(p.schema, schemas)}`);
    const body = op.requestBody;
    const bodySchema = body?.content?.['application/json']?.schema;
    const required = (bodySchema?.$ref ? schemas[bodySchema.$ref.split('/').pop()] : bodySchema)?.required;
    const bodyHint = body?.required ? 'Тело обязательно.' : required?.length
      ? `Передайте JSON с обязательными полями: ${required.map(code).join(', ')}.` : 'Тело можно опустить.';
    const responses = Object.entries<Data>(op.responses).map(([status, r]) => {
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

// Статический обзор связей: одна дорожка на родителя, рядом входящие ключи.
// Одинаковые имена колонок разных таблиц не объединяются.
export function erOverview(edges: { parent: string; child: string; label: string; optional: boolean }[]) {
  const groups = new Map<string, string[]>();
  const table = (name: string) => `<a href="#er-${esc(name)}">${esc(name)}</a>`;
  for (const { parent, child, label, optional } of edges) {
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent)!.push(`<li><a href="#er-${esc(child)}">${esc(child)}<span>${esc(label)}${optional ? ' · необяз.' : ''}</span></a></li>`);
  }
  if (!groups.size) return '';
  return `<section class="relations"><h3>Карта связей</h3><p>Слева — таблица, справа — кто на неё ссылается и по какому полю.</p>` +
    `<div class="map-scroll"><div class="map-lines">${[...groups].map(([key, rows]) =>
      `<div class="family">${table(key)}<ul>${rows.join('')}</ul></div>`).join('')}</div></div></section>`;
}

export const MAP_JS = `
for(const box of document.querySelectorAll('.states,.relations')){
  const panel=document.createElement('div');
  panel.className='map-tools';
  const add=(name,act)=>{
    const b=document.createElement('button');b.type='button';b.textContent=name;
    b.addEventListener('click',()=>act(b));panel.append(b);
  };
  const rows=[...box.querySelectorAll('details.from')];
  if(rows.length)add('Все переходы',b=>{
    const show=rows.some(d=>!d.open);
    for(const d of rows)d.open=show;
    b.textContent=show?'Свернуть переходы':'Все переходы';
  });
  const lines=box.querySelector('.map-lines');
  if(lines){
    const search=document.createElement('input');search.type='search';search.placeholder='Таблица или ключ';
    search.setAttribute('aria-label','Поиск связей по таблице или ключу');
    const none=document.createElement('span');none.hidden=true;none.textContent='Связей не найдено';none.setAttribute('role','status');
    search.addEventListener('input',()=>{
      const term=search.value.toLowerCase().trim();
      for(const row of lines.children){
        const all=row.firstElementChild.textContent.toLowerCase().includes(term);
        for(const li of row.querySelectorAll('li'))li.hidden=!all&&!li.textContent.toLowerCase().includes(term);
        row.hidden=!row.querySelector('li:not([hidden])');
      }
      none.hidden=!!lines.querySelector('.family:not([hidden])');
    });
    panel.append(search,none);
  }
  if(lines||box.querySelector('svg')){
    add('−',()=>box.dataset.zoom='small');
    add('100%',()=>delete box.dataset.zoom);
    add('+',()=>box.dataset.zoom='large');
    box.insertBefore(panel,lines?lines.parentNode:box.firstChild);
  }
}`;

export const READER_CSS = `
:root{color-scheme:light dark;--fg:#192b42;--soft:#f5f8fc;--line:#dbe3eb;--cur:#dfedff;--link:#155fbd;--muted:#52647c}
@media(prefers-color-scheme:dark){:root{--bg:#0e151f;--fg:#ebf2fa;--soft:#141d29;--line:#303e4e;--cur:#203c5a;--link:#88bcff;--muted:#a6b6cc}}
[hidden]{display:none!important}
body{font:16px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}
main{width:100%;margin-inline:auto;padding:36px 5% 90px}
aside{padding:22px 18px;font-size:14px}
.docs a:first-child{font-size:17px;font-weight:700;margin-bottom:8px}
.toc li{margin:8px 0}.toc>ol>li>a{font-weight:620}.toc ol ol{font-size:13px}
main p,main>ul,main>ol{max-width:72ch}
main li+li{margin-top:.45em}h2{margin-top:2.4em}h3{margin-top:2em}h4{font-size:1.15rem;margin-top:2.5em}
.card{margin:36px 0 56px;padding:26px 30px;border:1px solid var(--line);border-radius:16px}
.card:target{border-color:var(--link)}.card h4{font-size:1.35rem;line-height:1.35;margin-bottom:12px}
.card .lead{font-size:17px;margin:20px 0}.card h5{font-size:1rem}
.card .meta{line-height:2}.expect{margin:20px 0}.card details{margin:0;padding:14px 0}.examples{margin-top:18px}
.kv,.kv div,.kv dd{min-width:0}.kv{grid-template-columns:minmax(0,1fr)}
.flow{max-width:720px;margin:22px 0;overflow:auto}.flow svg{min-width:540px}
.flow .act{fill:var(--cur);stroke:var(--link)}.flow text.on-act,.flow text.small.on-act,.flow .act+text{fill:var(--fg)}
.flow figcaption{margin-top:8px;max-width:72ch}.states details.from{padding:12px 16px}
.er{grid-template-columns:repeat(auto-fill,minmax(min(100%,260px),1fr));gap:16px}.er-t{padding:16px}
.map-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:16px 0}
.map-tools button,.map-tools input{background:var(--bg);color:var(--fg);font:inherit;font-size:14px;border:1px solid var(--line);border-radius:8px;padding:8px 12px;max-width:100%}
.map-tools button{cursor:pointer;min-width:38px}.map-tools button:hover{background:var(--cur)}
.map-scroll{overflow:auto;max-height:62vh;border:1px solid var(--line);padding:16px;border-radius:12px}
.map-lines{min-width:34em;font-size:15px}.family{display:grid;grid-template-columns:34% 1fr;align-items:center;margin:0 0 1.4em}
.family a{background:var(--cur);padding:.6em 1em;font-weight:600;border-radius:8px}
.family ul{list-style:none;padding:0 0 0 1.5em;margin:0;position:relative}
.family li{display:flex;flex-direction:column;position:relative;padding:.4em 0 .4em 1.5em;margin:0}
.family ul:before,.family li:before,.family li:after{content:'';position:absolute;left:0;top:50%;width:1.5em;border-top:1px solid var(--muted)}
.family li:after{width:0;top:0;bottom:0;border-left:1px solid var(--muted);border-top:0}
.family li:first-child:after{top:50%}.family li:last-child:after{bottom:50%}
.family li a{background:var(--soft);border:1px solid var(--line)}
.family li span{display:block;font-size:.88em;color:var(--muted);font-weight:400}
[data-zoom=large] .map-lines{font-size:20px}[data-zoom=small] .map-lines{font-size:12px}
[data-zoom=large] .flow svg{width:135%}[data-zoom=small] .flow svg{width:75%;min-width:390px}
.table{margin:18px 0 28px}table{width:100%;font-size:14px}td,th{padding:10px 12px;overflow-wrap:normal}th{font-weight:600}
td{font-variant-numeric:tabular-nums}.expect td{white-space:nowrap}code{font-size:.875em}
summary{cursor:pointer;color:var(--link)}pre{white-space:pre-wrap;overflow-wrap:anywhere}
.sub,.operation small{color:var(--muted);font-size:14px}.operation small{display:block;font-size:13px;margin-top:4px}
.jump{display:flex;flex-wrap:wrap;gap:12px 22px;margin:18px 0;font-size:14px;font-weight:550}
.case-links{display:grid;gap:8px;margin-top:12px}
.api aside{display:flex;flex-direction:column}.api .docs{flex-flow:row wrap;gap:4px;margin-bottom:12px}
.api .docs a{font-size:13px;padding:4px 6px}.api .docs a:first-child{width:100%;font-size:17px}
.routes{overflow:auto;min-height:180px;padding-right:6px}.filters{position:sticky;top:0;padding:10px 0;background:var(--soft);border-bottom:1px solid var(--line)}
.filters input,.filters select{background:var(--bg);color:inherit;max-width:100%;border:1px solid var(--line);border-radius:6px;padding:8px;font:inherit}
.filters input{width:100%;margin-bottom:8px}.filters span{margin-left:6px;font-size:13px}
.routes details{margin-top:12px}.routes summary{font-weight:630;padding:6px 0;color:var(--fg)}
.routes a{padding:8px 5px;display:flex;gap:8px;align-items:baseline;color:var(--fg);border-radius:5px}
.routes a[aria-current]{background:var(--cur)}
.verb{background:var(--cur);color:var(--link);font-size:13px;padding:3px 8px;border-radius:5px;font-weight:720;line-height:1.5}
.verb.POST{color:var(--ok);background:var(--ok-bg)}.routes .verb{font-size:10px;min-width:44px;text-align:center;padding:2px 4px}
.endpoint{display:flex;align-items:baseline;gap:10px;padding:14px;background:var(--soft);border:1px solid var(--line);border-radius:9px;margin:18px 0}
.endpoint code{padding:0;font-size:15px}.operation h2{margin:10px 0;border:0;font-size:1.9em}.operation h3{margin-top:30px;font-size:19px}
.operation details{padding:14px 0;border-top:1px solid var(--line)}.operation details details{margin-top:12px;padding:10px 0 4px 16px}
.operation th,.operation td{border-width:0 0 1px}.operation table{min-width:510px}.operation td:nth-child(-n+2){width:23%}
.operation pre{background:#16263b;color:#e2eeff;padding:18px;font:14px/1.6 ui-monospace,monospace}
.operation+.operation{border-top:1px solid var(--line);padding-top:32px;margin-top:36px}
.operation[hidden]+.operation{border-top:0;padding:0;margin:0}
.operation:focus-visible{outline:0}.operation:focus-visible h2{color:var(--link)}
@media(max-width:860px){main{padding:22px 16px 64px}.card{padding:20px 14px}.api .routes{height:34vh}.operation h2{font-size:1.5em}.endpoint code{font-size:13px}}
@media print{.api aside,.map-tools{display:none}.operation[hidden],.reference[hidden]{display:block!important}.flow svg{min-width:0}.table,.map-scroll{overflow:visible;max-height:none}.operation table{min-width:0}}
`;

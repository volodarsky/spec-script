// Узлы и маршруты FK рассчитываются при сборке. В браузере раскрытие таблицы
// сдвигает только пересекающихся соседей в её колонке и концы их связей.
import { FULL_JS } from './fullscreen.ts';
import { Graph, layout, type Point } from '@dagrejs/dagre';
import type { Relation, ForeignKey } from './catalog.ts';

const esc = (x: string) => x.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const W = 180, H = 46, ROW = 33;
const truncate = (s: string, n: number) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const line = (points: Point[]) => points.map(p => `${p.x},${p.y}`).join(' ');

const runMark = (layers: string[]) => `<text x="170" y="13" text-anchor="end" class="erd-run${layers.length ? ' on' : ''}" data-done="${esc(layers.join(' '))}">${layers.length ? '✓' : '—'}</text>`;

export function erMap(tables: Relation[], edges: ForeignKey[], title: (name: string) => string,
  ran?: (table: string, column: string) => string[]) {   // слои, где видели новое значение колонки (render --matrix)
  const g = new Graph({ multigraph: true });
  g.setGraph({ rankdir: 'LR', ranksep: 55, nodesep: 21, edgesep: 13, marginx: 18, marginy: 18 });
  const active = new Set(edges.flatMap(e => [e.child, e.parent]));
  const names = tables.map(t => t.table.name);
  const keys = new Map(names.map((s, i) => [s, 't' + i]));
  const loose = names.filter(s => !active.has(s));
  for (const name of names) if (active.has(name)) g.setNode(keys.get(name)!, { width: W, height: H });
  for (const [i, e] of edges.entries()) g.setEdge(keys.get(e.parent)!, keys.get(e.child)!, {}, String(i));
  if (active.size) layout(g);
  const width = g.graph().width || (W + 20) * Math.max(1, Math.min(4, loose.length)) + 16;
  const cols = Math.max(1, Math.floor((width - 16) / (W + 20)));
  const bottom = g.graph().height || 0;
  const height = bottom + Math.ceil(loose.length / cols) * (H + 14) + 22;
  const links = edges.map((e, i) => {
    const { points } = g.edge(keys.get(e.parent)!, keys.get(e.child)!, String(i));
    const label = `${e.child}.${e.field} → ${e.parent}.${e.target}${e.optional ? ' · необязательная' : ''}${e.unique ? ' · уникальная' : ''}`;
    return `<polyline data-child="${esc(e.child)}" data-parent="${esc(e.parent)}" points="${line(points)}" marker-start="url(#erd-tip)"${e.optional ? ' stroke-dasharray="5 4"' : ''}><title>${esc(label)}</title></polyline>`;
  }).join('');
  const cards = tables.map(({ table, columns, unique }) => {
    const name = table.name, i = loose.indexOf(name);
    const { x, y } = i < 0 ? g.node(keys.get(name)!) : { x: 18 + W / 2 + i % cols * (W + 20), y: bottom + H / 2 + 12 + Math.floor(i / cols) * (H + 14) };
    const left = x - W / 2, top = y - H / 2;
    const label = title(name);
    const fields = columns.map((col, j) => {
      const flags = [col.key, col.optional ? 'NULL' : ''].filter(Boolean).join(' · ');
      const ref = col.ref ? ` → ${col.ref}.${col.target}` : '';
      const detail = `${col.name} · ${col.type} ${flags}${ref}`;
      return `<g data-key="${col.key ? 1 : 0}" transform="translate(0 ${H + j * ROW})"><a class="erd-col" href="#erc-${esc(name)}-${esc(col.name)}"><title>${esc(detail)}</title>` +
        `<rect class="erd-hit" width="${W}" height="${ROW}"/><path d="M0 0H${W}"/><text x="10" y="13">${esc(truncate(col.name, ran ? 20 : 22))}</text>` +
        `<text x="10" y="27" class="erd-type">${esc(col.type)}${flags ? ' · ' + flags : ''}</text>${ran ? runMark(ran(name, col.name)) : ''}</a></g>`;
    }).join('');
    const seen = ran && columns.filter(c => ran(name, c.name).length).length;
    const total = ran ? `<text x="170" y="36" text-anchor="end" class="erd-run total${seen ? ' on' : ''}">${seen}/${columns.length}</text>` : '';
    const tip = [name, label, ...unique.map(u => 'UNIQUE (' + u.join(', ') + ')')].join(' · ');
    return `<g class="erd-node${i >= 0 ? ' loose' : ''}" id="erd-${esc(name)}" data-table="${esc(name)}" data-x="${left}" data-y="${top}" transform="translate(${left} ${top})">` +
      `<rect width="${W}" height="${H}" rx="7"/><a href="#er-${esc(name)}" aria-label="${esc(name)} · ${esc(label)}, полей ${columns.length}"><title>${esc(tip)}</title>` +
      `<rect class="erd-hit" width="${W}" height="${H}" rx="7"/><text x="10" y="19" class="erd-name">${esc(truncate(name, 19))}</text>` +
      `<text x="10" y="36" class="erd-label">${esc(truncate(label, ran ? 17 : 21))}</text>${total}<text x="170" y="19" text-anchor="end" class="erd-count">${columns.length}</text></a>` +
      `<g class="erd-fields" display="none">${fields}</g></g>`;
  }).join('');
  return `<section class="erd" id="er-map"><h3>Схема связей</h3><p>Таблиц — ${tables.length}, внешних ключей — ${edges.length}. Стрелка ведёт от ключа к таблице, на которую он ссылается. Пунктиром показаны необязательные связи.</p>` +
    '<p class="note">Число рядом с названием показывает количество полей. Выберите таблицу, чтобы открыть поля и выделить её связи.</p>' +
    `<div class="erd-canvas" tabindex="0" role="region" aria-label="Реляционная схема"><svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="group" aria-labelledby="erd-title"><title id="erd-title">Таблицы и внешние ключи PostgreSQL</title>` +
    `<defs><marker id="erd-tip" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto-start-reverse"><path d="M0 0L7 3.5L0 7Z"/></marker></defs>` +
    links + cards + '</svg></div></section>';
}

export const ER_CSS = `
.erd:fullscreen{overflow:auto;background:var(--book-bg);padding:16px}
.erd:fullscreen h3,.erd:fullscreen p{display:none}
.erd .map-tools{gap:6px;margin:10px 0}
.erd .map-tools button,.erd .map-tools input{font-size:13px;padding:7px 10px}
.erd .map-tools input{flex:1;min-width:145px}
.erd-canvas{overflow:auto;max-height:80vh;border:1px solid var(--book-line);border-radius:12px;background:var(--book-soft);overscroll-behavior:contain}
.erd:fullscreen .erd-canvas{max-height:calc(100vh - 106px)}
.erd-canvas svg{display:block;width:100%;height:auto;margin:auto}
.erd-canvas polyline{fill:none;stroke:var(--book-muted);stroke-width:1.55;stroke-linejoin:round}
.erd-canvas marker path{fill:var(--book-muted)}
.erd-node rect{fill:var(--book-bg);stroke:var(--book-muted);stroke-width:1.3}
.erd-node text{font:12px system-ui;fill:var(--book-fg)}.erd-node .erd-name{font-weight:680;font-size:14px}
.erd-node .erd-label,.erd-node .erd-type{fill:var(--book-muted);font-size:11.5px}
.erd-node .erd-count{fill:var(--book-link);font-weight:bold;font-size:13px}
.erd-node .erd-hit{fill:transparent;stroke:none}.erd-node.loose rect:first-child{stroke-dasharray:3 2}
.erd-fields path{stroke:var(--book-line)}
.erd-node a:hover rect,.erd-node a:focus-visible rect,.erd-node.chosen>a .erd-hit,.erd-col.picked .erd-hit{fill:var(--book-cur);stroke:var(--book-link);stroke-width:2}
.erd-canvas polyline.active{stroke:var(--book-link);stroke-width:2.5}
.erd-canvas .dim{opacity:.23}.erd-node.dim:hover,.erd-node.dim:focus-within{opacity:1}
.erd-node a:hover{text-decoration:none}.erd output{display:block;font-size:14px;margin:8px 0;scroll-margin-top:12px}.erd output>a{margin-right:12px}
.erd-uses{margin-top:6px;padding:8px 10px;border:1px solid var(--book-line);border-radius:8px}.erd-uses details p{margin:2px 0;max-width:none}
.erd output .er-owners{margin:0 0 4px;max-width:none}
.erd details{font-size:14px;margin:6px 0 10px}.erd summary{cursor:pointer}
.erd ul{padding-left:20px;margin:6px 0}.erd li{margin:0}
@media print{.erd-canvas{overflow:visible;max-height:none}.erd-canvas svg{width:100%!important}.erd-canvas .dim{opacity:1}}
`;

export const ER_JS = FULL_JS + `
for(const box of document.querySelectorAll('.erd')){
  const pane=box.querySelector('.erd-canvas'),svg=pane.querySelector('svg');
  const width=+svg.getAttribute('width'),height=+svg.getAttribute('height');
  const cards=[...svg.querySelectorAll('.erd-node')].map(node=>({
    node,name:node.dataset.table,x:+node.dataset.x,y:+node.dataset.y,dy:0,open:false,
    link:node.querySelector('a'),fields:node.querySelector('.erd-fields')
  })).sort((a,b)=>a.y-b.y);
  const links=[...svg.querySelectorAll('polyline')].map(node=>({
    node,start:cards.find(c=>c.name===node.dataset.parent),end:cards.find(c=>c.name===node.dataset.child),
    points:Array.from(node.points,p=>[p.x,p.y])
  }));
  const bar=document.createElement('div'),info=document.createElement('output'),refs=document.createElement('details');
  bar.className='map-tools';refs.hidden=true;pane.before(bar,info,refs);
  const search=document.createElement('input');search.type='search';search.placeholder='Таблица или поле';
  search.setAttribute('aria-label','Поиск таблицы или поля');bar.append(search);
  let keys=false,zoom=0,selected;
  // пришли из шага процесса: выделены его таблицы; раскрыли и закрыли таблицу — снова они
  const asked=(new URLSearchParams(location.search).get('show')||'').split(','),shown=cards.filter(c=>asked.includes(c.name));
  const button=(label,fn)=>{
    const b=document.createElement('button');b.type='button';b.textContent=label;
    b.addEventListener('click',()=>fn(b));bar.append(b);return b;
  };
  function draw(){
    const next=new Map();
    let bottom=height,below=0;
    for(const c of cards){
      const detached=c.node.classList.contains('loose');
      const y=Math.max(c.y,next.get(c.x)||0,detached?below:0);
      c.dy=y-c.y;
      c.node.setAttribute('transform','translate('+c.x+' '+y+')');
      c.link.setAttribute('aria-expanded',String(c.open));
      c.fields.setAttribute('display',c.open?'inline':'none');
      let h=${H};
      if(c.open)for(const row of c.fields.children){
        const show=!keys||row.dataset.key==='1';
        row.setAttribute('display',show?'inline':'none');
        row.setAttribute('transform','translate(0 '+h+')');
        if(show)h+=${ROW};
      }
      c.node.firstElementChild.setAttribute('height',h);
      next.set(c.x,y+h+12);
      if(!detached)below=Math.max(below,y+h+20);
      bottom=Math.max(bottom,y+h+16);
    }
    for(const l of links){
      const points=l.points.map(([x,y],i)=>{
        if(i===0)return [x,y+l.start.dy];
        if(i===l.points.length-1)return [x,y+l.end.dy];
        const node=cards.find(c=>x>=c.x&&x<=c.x+${W}&&y>=c.y&&y<=c.y+${H});
        return [x,y+(node?.dy||0)];
      });
      l.node.setAttribute('points',points.map(p=>p.join(',')).join(' '));
    }
    svg.setAttribute('viewBox','0 0 '+width+' '+bottom);
    svg.setAttribute('height',bottom);svg.style.width=zoom?width*zoom+'px':'100%';
  }
  function focus(matches){
    const related=new Set(matches);
    info.replaceChildren();refs.hidden=true;for(const x of svg.querySelectorAll('.erd-col.picked'))x.classList.remove('picked');refs.open=false;refs.replaceChildren();
    for(const l of links){
      const on=matches.includes(l.start)||matches.includes(l.end);
      if(on){related.add(l.start);related.add(l.end)}
      l.node.classList.toggle('dim',!!matches.length&&!on);l.node.classList.toggle('active',on);
    }
    for(const c of cards){
      c.node.classList.toggle('dim',!!matches.length&&!related.has(c));
      c.node.classList.toggle('chosen',matches.includes(c));
    }
    if(matches===shown&&shown.length)info.textContent='Таблицы шага — '+shown.map(c=>c.name).join(', ');
    else if(matches.length===1){
      const c=matches[0],a=document.createElement('a');
      const owners=document.getElementById('er-'+c.name)?.querySelector('.er-owners');
      if(owners)info.append(owners.cloneNode(true));
      a.href='#er-'+c.name;a.textContent=c.name+' · ключи и связи';info.append(a);
      const adjacent=links.filter(l=>l.start===c||l.end===c);
      if(!adjacent.length){info.append('Нет внешних ключей');return}
      const summary=document.createElement('summary'),list=document.createElement('ul');
      summary.textContent='Внешние ключи · '+adjacent.length;
      for(const l of adjacent){
        const row=document.createElement('li'),link=document.createElement('a');
        link.href='#erd-'+(l.start===c?l.end:l.start).name;
        link.textContent=l.node.textContent;row.append(link);list.append(row);
      }
      refs.append(summary,list);refs.hidden=false;refs.open=adjacent.length<=2;
    }else if(search.value.trim())info.textContent=matches.length?'Найдено таблиц — '+matches.length:'Таблиц не найдено';
  }
  function toggle(c,open){
    search.value='';
    const old=c.link.getBoundingClientRect();
    c.open=open;selected=open?c:undefined;
    if(open&&!zoom&&pane.clientWidth<width*.82)zoom=1;
    draw();
    pane.scrollBy(c.link.getBoundingClientRect().left-old.left,c.link.getBoundingClientRect().top-old.top);
    focus(open?[c]:shown);
    if(location.hash!=='#erd-'+c.name||!open)history.replaceState(null,'',open?'#erd-'+c.name:'#er-map');
    if(open)c.link.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  for(const c of cards){
    c.link.addEventListener('click',e=>{if(e.metaKey||e.ctrlKey)return;e.preventDefault();toggle(c,!c.open)});
    c.link.addEventListener('keydown',e=>{if(e.key===' '){e.preventDefault();toggle(c,!c.open)}});
  }
  // колонка: кто её использует — та же запись, что в списке таблиц под схемой
  for(const a of svg.querySelectorAll('.erd-col'))a.addEventListener('click',e=>{
    if(e.metaKey||e.ctrlKey)return;
    const row=document.getElementById(a.getAttribute('href').slice(1));
    if(!row)return;
    e.preventDefault();
    for(const x of svg.querySelectorAll('.erd-col.picked'))x.classList.remove('picked');
    a.classList.add('picked');
    const old=info.querySelector('.erd-uses');if(old)old.remove();
    const box=document.createElement('div'),copy=row.cloneNode(true),more=document.createElement('a');
    box.className='erd-uses';copy.removeAttribute('id');
    for(const d of copy.querySelectorAll('details'))d.open=true;
    more.href=a.getAttribute('href');more.textContent='В списке таблиц ↓';
    box.append(...copy.childNodes,more);info.append(box);
  });
  const matches=()=>cards.filter(c=>c.node.textContent.toLowerCase().includes(search.value.trim().toLowerCase()));
  search.addEventListener('input',()=>focus(search.value.trim()?matches():shown));
  search.addEventListener('keydown',e=>{if(e.key==='Enter'&&matches().length)toggle(matches()[0],true)});
  const keysOnly=button('Только ключи',b=>{keys=!keys;b.textContent=keys?'Все поля':'Только ключи';draw()});
  button('Свернуть всё',()=>{for(const c of cards)c.open=false;selected=undefined;search.value='';zoom=0;focus(shown);draw();pane.scrollTo(0,0);history.replaceState(null,'','#er-map')});
  function scale(f){
    zoom=Math.max(.35,Math.min(3,svg.clientWidth/width*f));draw();
    selected?.link.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  button('−',()=>scale(.8)).setAttribute('aria-label','Уменьшить');
  button('Вписать',()=>{zoom=0;draw()});
  button('+',()=>scale(1.25)).setAttribute('aria-label','Увеличить');
  fullScreen(box,pane,button);
  button('SVG',()=>{
    const copy=svg.cloneNode(true),list=copy.querySelectorAll('*');
    svg.querySelectorAll('*').forEach((el,i)=>{
      const css=getComputedStyle(el);
      for(const k of ['font-size','font-weight','font-family','fill','stroke','stroke-width','opacity','display'])
        list[i].style.setProperty(k,css.getPropertyValue(k));
      if(el.tagName==='a')list[i].removeAttribute('href');
    });
    copy.removeAttribute('style');
    const blob=new Blob([new XMLSerializer().serializeToString(copy)],{type:'image/svg+xml'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='schema.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  });
  let drag;
  pane.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='mouse'||e.button!==0||e.target.closest('a'))return;
    drag=[e.clientX+pane.scrollLeft,e.clientY+pane.scrollTop];pane.setPointerCapture(e.pointerId);
  });
  pane.addEventListener('pointermove',e=>{if(drag)pane.scrollTo(drag[0]-e.clientX,drag[1]-e.clientY)});
  pane.addEventListener('lostpointercapture',()=>drag=undefined);
  function openLink(){
    const node=cards.find(c=>'#erd-'+c.name===location.hash);
    if(!node)return;
    toggle(node,true);
    // После перехода по якорю браузер прижимает узел к краю окна, скрывая обратные ссылки.
    requestAnimationFrame(()=>{
      if(selected!==node)return;
      pane.scrollTop+=node.link.getBoundingClientRect().top-pane.getBoundingClientRect().top-14;
      info.scrollIntoView({block:'start'});
    });
  }
  addEventListener('book-save',e=>{
    e.detail.er={open:cards.filter(c=>c.open).map(c=>c.name),keys,zoom,selected:selected?.name,query:search.value,
      picked:svg.querySelector('.erd-col.picked')?.getAttribute('href'),x:pane.scrollLeft,y:pane.scrollTop};
  });
  addEventListener('book-restore',e=>{
    const s=e.detail.er;
    if(!s)return;
    for(const c of cards)c.open=s.open.includes(c.name);
    if(keys!==s.keys)keysOnly.click();
    zoom=s.zoom;search.value=s.query;selected=cards.find(c=>c.name===s.selected);
    draw();focus(selected?[selected]:s.query?matches():shown);
    if(s.picked)[...svg.querySelectorAll('.erd-col')].find(a=>a.getAttribute('href')===s.picked)?.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
  });
  addEventListener('book-place',e=>{if(e.detail.er)pane.scrollTo(e.detail.er.x,e.detail.er.y)});
  draw();if(shown.length)focus(shown);addEventListener('load',openLink);addEventListener('hashchange',openLink);
}
`;

// Ссылки полей доменной модели. Обратное чтение @hasMany не создаёт ещё одну ссылку.
import { FULL_CSS } from './fullscreen.js';
import { Graph, layout,            } from '@dagrejs/dagre';
                                    
                                               
import { labelOf } from '../labels.js';
import { mdText } from './markdown.js';
                                                         

export const MARK_CONCEPTS = '%% specscript:concepts';
const esc = (s        ) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
                                                                           

export function concepts(ir    , contexts           ) {
  const groups = new Map                ();
  if (contexts) {
    for (const [name, group] of Object.entries(contexts)) for (const key of group.aggregates) groups.set(key, name);
  } else if (ir.namespaces) {
    for (const [key, ns] of Object.entries(ir.namespaces)) groups.set(key, ns || 'Глобальное пространство');
  }
  const names = Object.keys(ir.aggregates);
  const nodes = names.map((key, i) => ({ key, id: 'a' + i, label: labelOf(ir, key, key), group: groups.get(key) }));
  const edges = new Map             ();
  for (const from of names) {
    const a = ir.aggregates[from];
    for (const [role, r] of Object.entries(a.relations ?? {})) {
      if (!r.field) continue;
      const to = r.aggregate, pair = from + '>' + to;
      if (!edges.has(pair)) edges.set(pair, { from, to, roles: [], counts: [] });
      const edge = edges.get(pair) ;
      const count = r.many ? '0..*' : r.optional || a.fields[r.field]?.optional ? '0..1' : '1';
      edge.counts.push(count);
      edge.roles.push(`${labelOf(ir, from + '.' + r.field, role)} · ${r.field} (${count})`);
    }
  }
  return { nodes, arcs: [...edges.values()] };
}

const badge = (a     ) => a.roles.length > 1 ? '×' + a.roles.length : a.counts[0];
                                         

export function conceptMarkdown({ nodes, arcs }       , storage                                       ) {
  if (!arcs.length) return '';
  const ids = new Map(nodes.map(n => [n.key, n.id]));
  const links = new Map(nodes.map(n => [n.key, `[${mdText(n.label)}](#${n.key.toLowerCase()})`]));
  const rows = nodes.map(n => {
    const refs = arcs.filter(a => a.from === n.key).map(a => `${links.get(a.to)} — ${a.roles.map(mdText).join(', ')}`);
    const tables = storage?.tablesFor(n.key);
    return `- <a id="links-${n.key.toLowerCase()}"></a>**${links.get(n.key)}** · [Статусы](#${n.key.toLowerCase()}-states)` +
      (tables ? ' · ' + tables : '') + '\n  - ' + (refs.join('\n  - ') || 'Нет исходящих ссылок');
  });
  return ['<a id="model-relations"></a>\n\n## Связи агрегатов',
    'Стрелка ведёт от поля к связанному агрегату. Метка `1` означает обязательную ссылку, `0..1` — необязательную, `0..*` — список. Знак × показывает число разных ссылок между двумя агрегатами.',
    ['```mermaid', 'flowchart LR', '  ' + MARK_CONCEPTS,
      ...nodes.map(n => `  ${n.id}["${n.key}"]`),
      ...arcs.map(a => `  ${ids.get(a.from)} -->|"${badge(a)}"| ${ids.get(a.to)}`), '```'].join('\n'),
    '<details class="concept-list"><summary>Поля связей, статусы и хранение</summary>', rows.join('\n'), '</details>'].join('\n\n');
}

const short = (s        ) => esc(s.length > 18 ? s.slice(0, 17) + '…' : s);
export function conceptHtml({ nodes, arcs }       ) {
  const g = new Graph();
  g.setGraph({ rankdir: 'LR', ranksep: 55, nodesep: 18, edgesep: 14, marginx: 16, marginy: 16 });
  const active = new Set(arcs.flatMap(a => [a.from, a.to]));
  const ids = new Map(nodes.map(n => [n.key, n.id]));
  const w = 166, h = 50;
  for (const n of nodes) if (active.has(n.key)) g.setNode(n.id, { width: w, height: h });
  for (const a of arcs) g.setEdge(ids.get(a.from) , ids.get(a.to) , { width: 40, height: 20, labelpos: 'c' });
  layout(g);
  const width = Math.max(g.graph().width, 2 * (w + 16) + 16), cols = Math.floor((width - 16) / (w + 16));
  const groups = [...new Set(nodes.map(n => n.group))];
  const badges           = [];
  const paths = arcs.map(a => {
    const e = g.edge(ids.get(a.from) , ids.get(a.to) );
    let points          = e.points, { x, y } = e;
    if (a.from === a.to) {
      // Dagre резервирует место снизу, но точки самоссылки могут не касаться узла.
      const n = g.node(ids.get(a.from) );
      const base = n.y + h / 2;
      x = n.x; y = base + 27;
      points = [{ x: x - 40, y: base }, { x: x - 40, y }, { x: x + 40, y }, { x: x + 40, y: base }];
    }
    const title = esc(a.from + ' → ' + a.to + ' · ' + a.roles.join(', '));
    badges.push(`<a class="concept-edge" data-from="${esc(a.from)}" data-to="${esc(a.to)}" href="#links-${esc(a.from.toLowerCase())}">` +
      `<title>${title}</title><rect x="${x - 21}" y="${y - 11}" rx="9" width="42" height="22"/>` +
      `<text x="${x}" y="${y + 5}">${badge(a)}</text></a>`);
    return `<polyline points="${points.map(p => p.x + ',' + p.y).join(' ')}" marker-end="url(#concept-tip)"><title>${title}</title></polyline>`;
  });
  let loose = 0;
  const cards = nodes.map(n => {
    const p = g.node(n.id);
    const left = p ? p.x - w / 2 : 16 + loose % cols * (w + 16);
    const top = p ? p.y - h / 2 : g.graph().height + Math.floor(loose++ / cols) * (h + 16);
    const sub = n.group ?? (n.key === n.label ? 'Агрегат' : n.key);
    return `<a class="concept-node" data-model="${esc(n.key)}" href="#${esc(n.key.toLowerCase())}" transform="translate(${left} ${top})">` +
      `<title>${esc([n.group, n.label, n.key].filter(Boolean).join(' · '))}</title>` +
      `<rect rx="8" width="${w}" height="${h}"/><path d="M5 8v34" stroke="hsl(${groups.indexOf(n.group) * 137 + 207} 60% 48%)"/>` +
      `<text x="83" y="21">${short(n.label)}</text><text x="83" y="39" class="sub">${short(sub)}</text></a>`;
  });
  const height = g.graph().height + Math.ceil(loose / cols) * (h + 16);
  return `<p>Выберите агрегат, чтобы открыть его описание, или метку на стрелке, чтобы увидеть поля связи.</p>` +
    `<div class="concept-map" tabindex="0" role="region" aria-label="Связи агрегатов"><svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="group" aria-label="Ссылки полей модели">` +
    '<defs><marker id="concept-tip" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path d="M0 0L7 3.5L0 7Z" fill="var(--book-muted)"/></marker></defs>' +
    paths.join('\n') + badges.join('\n') + cards.join('\n') + '</svg></div>';
}

export const CONCEPT_CSS = `
.concept-map{overflow:auto;max-height:76vh;border:1px solid var(--book-line);border-radius:12px;background:var(--book-soft)}
.concept-map svg{display:block;width:100%;min-width:760px;height:auto}
@media screen{.concept-map.actual svg{width:auto;min-width:125%}}
.concept-map text{text-anchor:middle;fill:var(--book-fg);font:bold 14px system-ui}
.concept-map .sub{font:13px system-ui;fill:var(--book-muted)}
.concept-map rect{fill:var(--book-bg);stroke:var(--book-muted)}
.concept-node path{stroke-width:4}
.concept-map polyline{fill:none;stroke:var(--book-muted);stroke-width:1.6}
.concept-edge text{font:bold 15px monospace;fill:var(--book-link)}
.concept-edge rect{stroke:var(--book-line)}
.concept-map a:hover rect,.concept-map a:focus rect{fill:var(--book-cur);stroke:var(--book-link)}
.concept-map polyline.active{stroke:var(--book-link);stroke-width:3}
.concept-map .dim{opacity:.2}
.concept-list summary{cursor:pointer;padding:12px 0;color:var(--book-link)}
.concept-list li:has(>a:target){background:var(--book-cur)}
@media print{.concept-map{max-height:none;overflow:visible}.concept-map svg{min-width:0}}
` + FULL_CSS;

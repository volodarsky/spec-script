// Один граф на агрегат. Dagre работает только при генерации, все ссылки и подписи входят в SVG.
import { Graph, layout, type Point } from '@dagrejs/dagre';
import type { StatusGraph } from './status.ts';
import { wrap } from './diagrams.ts';

const esc = (x: string) => x.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const START = '@start';
type Arc = { from: string; to: string; labels: string[]; targets: string[] };

// Dagre раскладывает по порядку узлов и стрелок: другой порядок — другой рисунок. Перестановка по номеру попытки
// (линейный генератор): повторная генерация даёт те же байты. Попытка 0 — исходный порядок.
const ATTEMPTS = 48;
function shuffled<T>(list: T[], attempt: number): T[] {
  const out = [...list];
  let seed = attempt;
  if (attempt) for (let i = out.length - 1; i > 0; i--) {
    seed = (seed * 48271 + 11) % 2147483647;
    const j = seed % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// сколько раз ломаные разных стрелок пересекают друг друга; общая точка у узла — не пересечение
export function crossings(lines: Point[][]) {
  const side = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const cross = (a: Point, b: Point, c: Point, d: Point) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  let n = 0;
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++)
    for (let p = 1; p < lines[i].length; p++) for (let q = 1; q < lines[j].length; q++)
      if (cross(lines[i][p - 1], lines[i][p], lines[j][q - 1], lines[j][q])) n++;
  return n;
}

export function keptAt(g: StatusGraph, s: string) {
  return g.commands.filter(c => {
    const cell = g.cells[s][c];
    return cell.kind === 'transition' && cell.ways.length && cell.ways.every(w => !w.to);
  });
}

// ran — чем кончилась ветка в прогонах (render --matrix); нет функции — книга без матрицы
// covered — есть ли подтверждённый пример у карточки (адрес цели); нет функции — данных о сценариях нет, доля не пишется
export function machine(g: StatusGraph, prefix: string, state: (s: string) => string, command: (a: string, c: string) => string,
  covered?: (target: string) => boolean, ran?: (target: string) => 'done' | 'bad' | undefined) {
  const edges = new Map<string, Arc>();
  const add = (from: string, to: string, label: string, target: string) => {
    const key = from + '>' + to;
    if (!edges.has(key)) edges.set(key, { from, to, labels: [], targets: [] });
    const arc = edges.get(key)!;
    if (!arc.labels.includes(label)) arc.labels.push(label);
    arc.targets.push(target);
  };
  g.creation.forEach((c, i) => add(START, c.to, command(c.aggregate, c.command), `${prefix}-create-${i}`));
  g.edges.forEach((e, i) => add(e.from, e.to, command(g.aggregate, e.command), `${prefix}-edge-${i}`));
  const arcs = [...edges.values()];
  const nodes = [...(g.creation.length ? [START] : []), ...g.statuses].map((s, i) => {
    const start = s === START, terminal = g.terminal.includes(s);
    const title = start ? 'Создание' : state(s);
    const kept = start ? [] : keptAt(g, s);
    const note = [s === g.initial ? 'начальный' : '', terminal ? 'конечный' : ''].filter(Boolean).join(' · ');
    const lines = wrap(title, 19);
    const width = Math.max(start ? 100 : 138, ...lines.map(l => l.length * 9 + 32));
    const height = 22 + 18 * lines.length + (note ? 17 : 0) + (kept.length ? 18 : 0);
    return { s, key: 'n' + i, start, terminal, title, kept, note, lines, width, height };
  });
  const key = new Map(nodes.map(n => [n.s, n.key]));
  const labels = arcs.map(a => {
    const full = a.labels.join(' · ');
    const loop = a.from === a.to ? '↺ ' : '', words = wrap(loop + full, 18);
    const lines = words.length > 3 ? [...wrap(loop + a.labels[0], 18).slice(0, 2), a.labels.length > 1 ? 'ещё ' + (a.labels.length - 1) : '…'] : words;
    // доля подтверждённых вариантов стрелки: числитель — карточки с примером, знаменатель — все карточки стрелки
    const done = covered ? a.targets.filter(covered).length : undefined;
    const share = done === undefined ? undefined : `подтверждено ${done} из ${a.targets.length}`;
    const states = ran && a.targets.map(ran), good = states?.filter(x => x === 'done').length, bad = states?.includes('bad');
    const run = states && { text: `${bad ? 'не прошло · ' : ''}исполнено ${good} из ${states.length}`, cls: bad ? 'run-bad' : good === states.length ? 'run-all' : good ? 'run-some' : '' };
    // место — под самую длинную подпись: выбор прогона её меняет
    const all = [...lines, ...(share ? [share] : []), ...(run ? [`не прошло · исполнено ${states!.length} из ${states!.length}`] : [])];
    return { full, lines, share, run, none: done === 0, width: Math.max(...all.map(l => l.length)) * 8 + 22, height: 10 + 16 * all.length };
  });
  function arrange(rankdir: 'TB' | 'LR', attempt = 0) {
    const graph = new Graph();
    graph.setGraph({ rankdir, nodesep: 32, ranksep: 42, edgesep: 20, marginx: 18, marginy: 18 });
    for (const n of shuffled(nodes, attempt)) graph.setNode(n.key, { width: n.width, height: n.height });
    shuffled([...arcs.entries()], attempt).forEach(([i, a]) => graph.setEdge(key.get(a.from)!, key.get(a.to)!, {
      width: labels[i].width, height: labels[i].height, labelpos: 'c', labeloffset: 0,
    }));
    layout(graph);
    const { width, height } = graph.graph();
    const lines = arcs.filter(a => a.from !== a.to).map(a => graph.edge(key.get(a.from)!, key.get(a.to)!).points as Point[]);
    return { graph, width, height, rankdir, scale: Math.min(850 / width, 560 / height), crossings: crossings(lines) };
  }
  const vertical = arrange('TB'), horizontal = arrange('LR');
  const usual = vertical.scale >= horizontal.scale ? vertical : horizontal;
  // Линии пересеклись — ищем раскладку, где пересечений меньше, а подписи не мельче 0,8 прежних. При равенстве остаётся прежняя.
  let best = usual;
  if (usual.crossings) for (let attempt = 1; attempt <= ATTEMPTS; attempt++) for (const dir of ['TB', 'LR'] as const) {
    const next = arrange(dir, attempt);
    if (next.scale < usual.scale * 0.8) continue;
    if (next.crossings < best.crossings || (next.crossings === best.crossings && best !== usual && next.scale > best.scale)) best = next;
  }
  const { graph, width, height, rankdir } = best;
  const marker = `${prefix}-arrow`;
  const paths: string[] = [], badges: string[] = [];
  arcs.forEach((arc, i) => {
    const { x, y, points } = graph.edge(key.get(arc.from)!, key.get(arc.to)!);
    const label = labels[i];
    let d = (points as Point[]).map((p, j) => `${j ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
    // Петля идёт от узла за подпись и возвращается к другой точке на той же грани.
    if (arc.from === arc.to) {
      const n = graph.node(key.get(arc.from)!);
      const vertical = rankdir === 'TB';
      const edge = vertical ? n.x + n.width / 2 : n.y + n.height / 2;
      const far = vertical ? x + label.width / 2 + 7 : y + label.height / 2 + 7;
      const half = (vertical ? label.height : label.width) / 2 + 5;
      const pt = (u: number, v: number) => vertical ? `${u} ${n.y + v}` : `${n.x + v} ${u}`;
      d = `M${pt(edge,-9)} Q${pt(edge+9,-half)} ${pt(edge+19,-half)} L${pt(far-6,-half)} Q${pt(far,-half)} ${pt(far,-half+6)} ` +
        `L${pt(far,half-6)} Q${pt(far,half)} ${pt(far-6,half)} L${pt(edge+19,half)} Q${pt(edge+9,half)} ${pt(edge,9)}`;
    }
    const description = `${arc.from === START ? 'Создание' : state(arc.from)} → ${label.full} → ${state(arc.to)}${label.share ? ' · ' + label.share : ''}${label.run ? ' · ' + label.run.text : ''}`;
    paths.push(`<path class="fsm-path" d="${d}" marker-end="url(#${marker})"/>`);
    const lines = [...label.lines, ...(label.share ? [label.share] : []), ...(label.run ? [label.run.text] : [])], extra = (j: number) => label.run && j === lines.length - 1 ? ' class="run"' : label.share && j === label.lines.length ? ' class="share"' : '';
    const cls = [label.none ? 'unconfirmed' : '', label.run?.cls ?? ''].filter(Boolean).join(' ');
    badges.push(`<a href="#${arc.targets[0]}" data-branches="${arc.targets.join(' ')}"${cls ? ` class="${cls}"` : ''} aria-label="${esc(description)}">` +
      `<title>${esc(description)}</title><rect x="${x - label.width / 2}" y="${y - label.height / 2}" width="${label.width}" height="${label.height}" rx="7"/>` +
      lines.map((l, j) => `<text${extra(j)} x="${x}" y="${y + 4 + 16 * (j - (lines.length - 1) / 2)}">${esc(l)}</text>`).join('') + '</a>');
  });
  const boxes = nodes.map(n => {
    const { x, y } = graph.node(n.key);
    const keep = n.kept.map(c => command(g.aggregate, c)).join(', ');
    return `<g transform="translate(${x} ${y})" class="fsm-node${n.start ? ' start' : n.terminal ? ' final' : ''}" data-state="${esc(n.s)}"${n.kept.length ? ` data-keep="${n.kept.map(c => esc(`${g.aggregate}.${c}`)).join(' ')}"` : ''}>` +
      `<title>${esc(n.title + (keep ? ' · Статус не меняют — ' + keep : ''))}</title>` +
      `<rect x="${-n.width / 2}" y="${-n.height / 2}" width="${n.width}" height="${n.height}" rx="${n.start ? 20 : 10}"/>` +
      n.lines.map((l, j) => `<text y="${-n.height / 2 + 25 + j * 18}">${esc(l)}</text>`).join('') +
      (n.note ? `<text class="minor" y="${-n.height / 2 + 24 + n.lines.length * 18}">${n.note}</text>` : '') +
      (keep ? `<a href="#${prefix}-keep-${g.statuses.indexOf(n.s)}"><text class="minor" y="${n.height / 2 - 9}">Без смены · ${n.kept.length}</text></a>` : '') + '</g>';
  });
  return `<div class="fsm" tabindex="0" role="region" aria-label="Все статусы ${esc(g.aggregate)}">` +
    `<svg style="--fsm-width:${width}px" data-direction="${rankdir}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="group" aria-labelledby="${prefix}-title">` +
    `<title id="${prefix}-title">${esc(g.aggregate)} · все переходы</title><defs><marker id="${marker}" markerWidth="7" markerHeight="7" refX="7" refY="3.5" orient="auto"><path d="M0 0L7 3.5L0 7Z"/></marker></defs>` +
    paths.join('') + boxes.join('') + badges.join('') + '</svg></div>';
}

export const MACHINE_CSS = `
.fsm{border:1px solid var(--book-line);border-radius:14px;overflow:auto;background:var(--book-soft);margin:8px 0}
.fsm svg{display:block;margin:auto;max-width:100%;height:auto;min-width:min(630px, var(--fsm-width,630px))}
.fsm text{text-anchor:middle;fill:var(--book-fg);font:600 14px system-ui,sans-serif}
.fsm rect{fill:var(--book-bg);stroke:var(--book-line);stroke-width:1.5}
.fsm .fsm-path{stroke:var(--book-muted);stroke-width:1.7;fill:none;stroke-linejoin:round}
.fsm marker path{fill:var(--book-muted)}
.fsm .fsm-node rect{fill:var(--book-cur);stroke:var(--book-link)}
.fsm .fsm-node.start rect{fill:var(--book-bg);stroke:var(--book-muted);stroke-dasharray:4 3}
.fsm .fsm-node.final rect{fill:var(--book-ok-bg);stroke:var(--book-ok)}
.fsm text.minor{font:12px system-ui;fill:var(--book-muted)}
.fsm a text{fill:var(--book-link);font-size:12.5px}
.fsm a:hover rect,.fsm a:focus-visible rect,.fsm a.selected rect{fill:var(--book-cur);stroke:var(--book-link)}
.fsm a:hover text,.fsm a:focus-visible text{text-decoration:underline}
.fsm a text.share{fill:var(--book-muted);font-size:11.5px;font-weight:400}
.fsm a.unconfirmed rect{stroke-dasharray:4 3}
.states .witness{margin:6px 0;padding:4px 0 0;border-top:1px dashed var(--book-line)}
.states .witness ul{margin:4px 0;padding-left:18px;font-size:14px}.states .witness .none{color:var(--book-muted);font-style:italic}
.states .lane{padding:10px 12px;border-left:3px solid var(--book-line);margin:10px 0}
.states .lane:target,.states .lane.selected,.states p:target{background:var(--book-cur);border-color:var(--book-link)}
.states .lane p{margin:4px 0;font-size:14px}.states .lane figcaption{font-weight:600}
.states[data-zoom=large] .fsm svg{max-width:none;min-width:120%}
.states[data-zoom=small] .fsm svg{max-width:75%;min-width:0}
.fsm .off{opacity:.18}.states .lane.off{opacity:.5}
.fsm .fsm-path.on{stroke:var(--book-link);stroke-width:2.4}.fsm .fsm-node.refused rect{stroke:var(--book-bad,#c0362c);stroke-width:2.5;stroke-dasharray:5 3}
.fsm-filter label{display:inline-flex;align-items:center;gap:6px;font-size:14px;max-width:100%}
.fsm-filter select{min-width:0;max-width:min(15em,60vw);background:var(--book-bg);color:var(--book-fg);font:inherit;border:1px solid var(--book-line);border-radius:8px;padding:6px 8px}
.fsm-filter output{flex-basis:100%;font-size:14px;color:var(--book-muted)}
.states .paths li{margin:4px 0;font-size:14px}.states .paths .refusal{color:var(--book-bad,#c0362c)}
@media print{.fsm .off,.states .lane.off{opacity:1}.fsm svg{max-width:100%;min-width:0}.fsm{break-inside:avoid}}
`;

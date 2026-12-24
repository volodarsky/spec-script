// Страница хода исполнения (parity --trace-page): один файл без скриптов и внешних ресурсов. Строки — решения и действия
// по порядку, столбцы — симулятор и стенды Go. Ссылки ведут в книгу проекта, только если такое место в ней есть.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type { GoTrace } from './observe-go.ts';
import { comparableNodes, traceDifference, traceText } from './observe-go.ts';
import { checkAnchor } from './reading/check-examples.ts';
import { esc } from './reading/html.ts';
import { COLOR_CSS } from './reading/theme.ts';
import type { TraceKind, TraceNode } from './trace.ts';

export type TracedStep = { scenario: string; variant: number; step: number; command: string; sim: TraceNode[]; go: Record<string, GoTrace> };
export const KINDS: Record<TraceKind, string> = { command: 'команда', status: 'статус', guard: 'проверка', branch: 'ветка', write: 'запись', create: 'создание',
  event: 'событие', outbox: 'в outbox', commit: 'зафиксировано', rollback: 'откат' };
const STAND: Record<string, string> = { memory: 'Go, память', postgres: 'Go, Postgres' };
const LIMIT = 500;   // шагов на странице: сначала расхождения

// ссылка на место книги: страница и якорь; нет файла или якоря — без ссылки
export function bookLinks(page: string, book = 'out/html') {
  const ids = new Map<string, Set<string>>();
  const link = (file: string, anchor: string): string | undefined => {
    if (!ids.has(file)) ids.set(file, new Set(existsSync(join(book, file)) ? [...readFileSync(join(book, file), 'utf8').matchAll(/ id="([^"]+)"/g)].map(m => m[1]) : []));
    return ids.get(file)!.has(anchor) ? `${relative(dirname(resolve(page)), resolve(book, file)).split('\\').join('/')}#${anchor}` : undefined;
  };
  const slug = (s: string) => s.toLowerCase().replace(/[.@#~/]+/g, '-');
  return {
    scenario: (id: string) => link('scenarios.html', `sc-${slug(id)}`),
    // from — статус, с которым команда прошла: карточка перехода называется по нему
    node(x: TraceNode, from?: string): string | undefined {
      const [type, rest = ''] = [x.at.split('.')[0], x.at.slice(x.at.indexOf('.') + 1)];
      if (x.kind === 'guard') return link('model.html', checkAnchor(x.at));
      if (x.kind === 'status') return link('model.html', `${slug(type)}-states`);
      if (x.kind === 'branch' && from) return link('model.html', `transition-${slug(type)}-${slug(from)}-${slug(rest.replace('.@branch.', '-'))}`);
      if (x.kind === 'write' || x.kind === 'create' || x.kind === 'command') return link('model.html', slug(type));
    },
  };
}

export function tracePage(title: string, steps: TracedStep[], links?: ReturnType<typeof bookLinks>): string {
  const differs = (s: TracedStep) => Object.values(s.go).some(g => traceDifference(s.sim, g.nodes));
  const sorted = [...steps.filter(differs), ...steps.filter(s => !differs(s))], shown = sorted.slice(0, LIMIT);
  const bad = steps.filter(differs).length;
  const a = (href: string | undefined, html: string) => (href ? `<a href="${esc(href)}">${html}</a>` : html);

  const table = (s: TracedStep) => {
    const stands = Object.keys(s.go), sim = s.sim;
    const go = stands.map(k => comparableNodes(s.go[k].nodes)), first = stands.map((k, i) => traceDifference(sim, s.go[k].nodes)?.index ?? Infinity);
    // отказ по роли: симулятор отвечает до входа в команду — строки берутся у Go
    const lead = sim.length ? sim : go[0] ?? [];
    const depth = (xs: TraceNode[], x: TraceNode) => { let d = 0; for (let p = x.in; p; p = xs.find(y => y.n === p)?.in) d++; return d; };
    const from = new Map<number, string>();
    const cell = (x: TraceNode | undefined, xs: TraceNode[]) => {
      if (!x) return '<td class="no">дальше ничего</td>';
      if (x.kind === 'status') from.set(x.in ?? 0, x.at.split('.')[1]);
      const mark = x.ok === undefined ? '' : x.ok ? ' <span class="ok">✓</span>' : ` <span class="no">✕ ${esc(x.error ?? 'нет')}</span>`;
      const skipped = x.kind === 'branch' && x.ok === false ? ' <span class="mut">не выбрана</span>' : mark;
      const end = x.kind === 'commit' || x.kind === 'rollback';
      return `<td style="padding-left:${10 + 18 * depth(xs, x)}px"><span class="${x.kind === 'rollback' ? 'no' : 'mut'}">${KINDS[x.kind]}</span>${end ? '' : ` ${a(links?.node(x, from.get(x.in ?? 0)), `<code>${esc(x.at)}</code>`)}${skipped}`}</td>`;
    };
    const rows: string[] = [];
    const count = Math.max(lead.length, ...go.map(x => x.length));
    for (let i = 0; i < count; i++) {
      // чего симулятор не видит: события, попавшие в outbox той же транзакцией
      if (['commit', 'rollback'].includes(lead[i]?.kind ?? '')) {
        const boxes = stands.map(k => s.go[k].nodes.filter(x => x.kind === 'outbox'));
        for (let k = 0; k < Math.max(0, ...boxes.map(b => b.length)); k++)
          rows.push(`<tr><td class="mut">${KINDS.outbox}: модель этого не видит</td>${boxes.map(b => (b[k] ? cell(b[k], []) : '<td class="mut">нет</td>')).join('')}</tr>`);
      }
      const same = (k: number) => i < first[k];
      const at = first.some(f => f === i);
      rows.push(`<tr${at ? ' class="first"' : ''}>${sim.length ? cell(sim[i], sim) : '<td class="mut">отказ до входа в команду</td>'}${go.map((xs, k) => (sim.length && same(k) ? '<td class="ok">так же</td>' : cell(xs[i], xs))).join('')}</tr>`);
    }
    return `<div class="wrap"><table><thead><tr><th>Симулятор</th>${stands.map(k => `<th>${STAND[k] ?? esc(k)}<div class="mut">${s.go[k].durationUs} мкс${s.go[k].attempts > 1 ? `, попыток транзакции: ${s.go[k].attempts}` : ''}</div></th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  };
  const section = (s: TracedStep) => {
    const d = Object.entries(s.go).map(([k, g]) => [k, traceDifference(s.sim, g.nodes)] as const).find(([, x]) => x);
    const refused = s.sim[0]?.error;
    return `<details${d || shown.length === 1 ? ' open' : ''}><summary><strong>${esc(s.scenario)}</strong>, шаг ${s.step}${s.variant ? `, вариант ${s.variant}` : ''}: <code>${esc(s.command)}</code>${refused ? ` — отказ ${esc(refused)}` : ''}${d ? ' <span class="no">ход расходится</span>' : ''}</summary>
${d ? `<p class="no">Первое расхождение (${STAND[d[0]] ?? esc(d[0])}): <code>${esc(d[1]!.at)}</code>. Симулятор: ${esc(traceText(d[1]!.expected))}. Go: ${esc(traceText(d[1]!.actual))}.</p>` : ''}
${links?.scenario(s.scenario) ? `<p>${a(links.scenario(s.scenario), 'Сценарий в книге')}</p>` : ''}${table(s)}</details>`;
  };
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — ход исполнения</title>
<style>${COLOR_CSS}
*{box-sizing:border-box}body{margin:0;background:var(--book-bg);color:var(--book-fg);font:15px/1.5 system-ui,sans-serif}main{max-width:1200px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:24px;margin:0 0 8px}a{color:var(--book-link)}.mut{color:var(--book-muted);font-weight:400;font-size:13px}.ok{color:light-dark(#1b7a43,#5fc98b)}.no{color:light-dark(#b3261e,#ff8a80)}
details{border-top:1px solid var(--book-line);padding:8px 0}summary{cursor:pointer}.wrap{overflow-x:auto;margin:8px 0}table{border-collapse:collapse;width:100%}
th,td{border-bottom:1px solid var(--book-line);padding:5px 10px;text-align:left;vertical-align:top}.first td{background:var(--book-cur)}code{font:13px/1.45 ui-monospace,monospace;overflow-wrap:anywhere}
</style></head><body><main><h1>${esc(title)}. Ход исполнения</h1>
<p>Шагов: ${steps.length}. ${bad ? `<span class="no">Ход расходится: ${bad}.</span>` : 'Ход у симулятора и Go одинаков.'}${shown.length < steps.length ? ` Показано ${shown.length}: сначала расхождения.` : ''}</p>
<p class="mut">Записи, создания и события внутри команды — намерение. Сохранены они, только если последняя строка — «зафиксировано». Значений полей, id и параметров здесь нет.</p>
${shown.map(section).join('\n')}
</main></body></html>
`;
}

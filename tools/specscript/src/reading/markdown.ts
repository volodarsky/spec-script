// Книга сценариев в Markdown (1.9.0): out/scenarios.md из карточек — тот же смысл, что в HTML, без извлечения
// его из строк. Адреса прежние (sc-<id>, ch-<файл>, ch-<файл>-<раздел>); данные экранируются (D10).

import { buildCard, stepSummary, type Card, type Part, type Row } from './card.ts';
import { href, celLinks } from './refs.ts';
import { errorLabelOf } from '../labels.ts';
import type { Book, ScenarioPage } from './book.ts';
import type { Table } from './facts.ts';

// текст данных в Markdown: разметка не срабатывает, перевод строки — пробел
export const mdText = (s: string) => s.replace(/\r?\n/g, ' ').replace(/([\\`*_[\]#|!])/g, '\\$1').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cell = (s: string) => mdText(s) || ' ';

export function mdTable(t: Table): string {
  if (!t.columns.length) return '';
  return [`| ${t.columns.map(c => cell(c.label)).join(' | ')} |`, `|${t.columns.map(() => ' --- |').join('')}`,
    ...t.rows.map(r => `| ${r.map(c => (c.missing ? '—' : cell(c.text))).join(' | ')} |`)].join('\n');
}
const rowsMd = (rows: Row[]) => rows.map(r => `- ${mdText(r.label)}: **${mdText(r.value)}**${r.note ? ` — ${note(r.note)}` : ''}` +
  (r.table && r.table.rows.length > 1 ? '\n\n' + indent(mdTable(r.table)) + '\n' : '')).join('\n');
// примечание: расчёт содержит текст условия (celText — уже Markdown), остальное — данные
const note = (s: string) => (s.startsWith('расчёт: ') || s.startsWith('по правилу: ') ? celLinks(s, 'md', 'scenarios') : mdText(s));
const indent = (s: string) => s.split('\n').map(l => '   ' + l).join('\n');
const partMd = (p: Part) => [`**${mdText(p.title)}**`, p.rows?.length ? rowsMd(p.rows) : '', p.table ? mdTable(p.table) : '', p.text ? mdText(p.text) : ''].filter(Boolean).join('\n\n');

export function cardMd(card: Card, num: string): string {
  const p = card.page, out: string[] = [];
  const opLink = `[${mdText(card.operation.label)}](${href(card.operation.ref, 'md', 'scenarios')})`;
  if (p.step) out.push(`<a id="${p.anchor}"></a>\n\n##### Шаг ${p.step}${p.stepTitle ? `. ${mdText(p.stepTitle)}` : ''}${card.success ? '' : ' · отказ'}`,
    `*${card.success ? 'Ожидаемый успех' : 'Ожидаемый отказ'}* · ${mdText(card.aggregate.label)} · ${opLink}`);
  else out.push(`<a id="${p.anchor}"></a>\n\n#### ${num} ${mdText(p.title)}${card.success ? '' : ' · отказ'}`,
    `*${card.success ? 'Ожидаемый успех' : 'Ожидаемый отказ'}* · ${mdText(card.aggregate.label)} · ${opLink} · \`${p.id}\``);
  out.push(card.lead.map(mdText).join(' '));
  out.push(`${mdText(card.flow.before[1])} → **${mdText(card.flow.action[1])}** → ${card.success ? '' : 'отказ: '}${mdText(card.flow.after[1])}` + (card.flow.events ? card.flow.ordered ? `  \nСобытия — в этом порядке: ${card.flow.events.map(mdText).join(' → ')}` : `  \nСобытия в записи сценария (очерёдность не проверяется): ${card.flow.events.map(mdText).join(', ')}` : ''));
  if (card.why) out.push(`> *Почему так:* ${mdText(card.why)}`);
  if (card.context.length) out.push(card.context.map(c => `- ${mdText(c)}`).join('\n'));
  if (card.params.length > 3) out.push(partMd({ title: 'Данные действия', rows: card.params }));
  if (card.situation.length) out.push(partMd({ title: 'Что читает действие', rows: card.situation }));
  if (card.numbers.length) out.push(partMd({ title: 'Расчёт', rows: card.numbers }));
  for (const c of card.compare)
    out.push(`**Сравнить:** [${mdText(c.title)}](${href(c.ref, 'md', 'scenarios')}) — ${mdText(c.text)}.` +
      (c.also.length ? ` Различаются также: ${mdText(c.also.join(', '))}.` : ''));
  if (card.reason) {
    const r = card.reason;
    out.push(`**Причина отказа:** ${mdText(r.label)} (\`${r.code}\`)${r.doc ? ` — ${mdText(r.doc)}` : ''}` +
      (r.hidden ? '. Запись не раскрывается: для участника её как будто нет.' : '') +
      (p.step ? '. Данные не меняются: следующий шаг — с прежними.' : ''));
    if (r.checks.length) out.push(`Этот код дают проверки модели (какая сработала — не утверждается):\n\n` + r.checks.map(c => `- ${celLinks(c.md, 'md', 'scenarios')}`).join('\n'));
  }
  // исходные условия — раскрываемым блоком (GitHub и render показывают <details>; без поддержки — просто текст);
  // у шага — нет: исходное сценария показано один раз, перед шагами
  if (card.given.length && !p.step) out.push('<details><summary>Исходные условия</summary>\n\n' + card.given.map(g => [`*${mdText(g.title)}*`, g.rows?.length ? rowsMd(g.rows) : '', g.text ? mdText(g.text) : ''].filter(Boolean).join('\n\n')).join('\n\n') + '\n\n</details>');
  for (const e of card.expect) out.push(partMd(e));
  if (card.related.length) out.push(`**Другие примеры этого действия:** ${card.related.map(x => `[${mdText(x.title)}](#${x.anchor})${x.error ? ' (отказ)' : ''}`).join(' · ')}`);
  return out.join('\n\n');
}

// многошаговый (D14): сценарий, исходные условия один раз, шаги по порядку — действие, кто, когда, ожидание
export function flowMd(book: Book, page: ScenarioPage, num: string): string {
  const steps = page.steps!, cards = steps.map(x => buildCard(book, x)), first = cards[0], out: string[] = [];
  const bad = steps.filter(x => x.error).length;
  out.push(`<a id="${page.anchor}"></a>\n\n#### ${num} ${mdText(page.title)} · шагов: ${steps.length}`);
  out.push(`*Сценарий из ${steps.length} шагов${bad ? `, из них ожидаемых отказов ${bad}` : ''}* · \`${page.id}\``);
  out.push(`Шаги идут по порядку на одних данных: каждый — с тем, что оставил прошлый; ожидаемый отказ данных не меняет.`);
  if (page.why) out.push(`> *Почему так:* ${mdText(page.why)}`);
  out.push(cards.map((c, i) => { const t = stepSummary(book, c); return `${i + 1}. [${mdText(t.what)}](#${c.page.anchor}) — ${mdText(t.who)} — ${mdText(t.expect)}`; }).join('\n'));
  if (first.given.length) out.push('<details><summary>Исходные условия</summary>\n\n' + first.given.map(g => [`*${mdText(g.title)}*`, g.rows?.length ? rowsMd(g.rows) : '', g.text ? mdText(g.text) : ''].filter(Boolean).join('\n\n')).join('\n\n') + '\n\n</details>');
  for (const c of cards) out.push(cardMd(c, ''));
  return out.join('\n\n');
}

export function scenariosMarkdown(book: Book): string {
  const bad = (xs: ScenarioPage[]) => xs.filter(x => x.error).length;
  const count = (xs: ScenarioPage[]) => `${xs.length}${bad(xs) ? `, из них отказов ${bad(xs)}` : ''}`;
  const toc: string[] = [], body: string[] = [];
  for (const ch of book.chapters) {
    const n = `${ch.index + 1}`;
    toc.push(`- [${n}. ${mdText(ch.title)}](#${ch.anchor}) (${count(ch.pages)})`);
    body.push(`<a id="${ch.anchor}"></a>\n\n## ${n}. ${mdText(ch.title)}`, `*Источник: \`${ch.path}\`*`);
    if (ch.intro) body.push(ch.intro.trim());
    const secs = ch.sections.filter(s => s.pages.length);
    body.push(secs.map((s, si) => `- **${n}.${si + 1}. ${mdText(s.title)}**\n` +
      s.pages.map((x, i) => `   - [${n}.${si + 1}.${i + 1}. ${mdText(x.title)}](#${x.anchor})${x.steps ? ` — шагов: ${x.steps.length}` : ''}${x.error ? ` — отказ «${mdText(buildCardError(book, x))}»` : ''}`).join('\n')).join('\n'));
    secs.forEach((s, si) => {
      const sn = `${n}.${si + 1}`;
      toc.push(`   - [${sn}. ${mdText(s.title)}](#${s.anchor}) (${count(s.pages)})`);
      body.push(`<a id="${s.anchor}"></a>\n\n### ${sn}. ${mdText(s.title)}`);
      if (s.text) body.push(s.text.trim());
      s.pages.forEach((x, i) => body.push(x.steps ? flowMd(book, x, `${sn}.${i + 1}.`) : cardMd(buildCard(book, x), `${sn}.${i + 1}.`)));
      body.push('[↑ к содержанию](#содержание)');
    });
  }
  return [
    '<!-- Сгенерировано из spec/*.scenarios.yaml и модели (названия — @label). Не редактировать. -->',
    '# Сценарии',
    `Бизнес-сценарии — источник истины для поведения: ${count(book.pages)}. Каждый пример — ситуация, действие и ожидаемый ` +
    'результат (успех или отказ); по ним проверяются симулятор модели и сгенерированный код. Ожидания — из сценария, а не ' +
    'результат запуска. Описание модели — [model.md](model.md).',
    '<a id="содержание"></a>\n\n## Содержание', toc.join('\n'), ...body,
  ].join('\n\n') + '\n';
}
const buildCardError = (book: Book, x: ScenarioPage) => errorLabelOf(book.ir, x.error!) ?? x.error!;

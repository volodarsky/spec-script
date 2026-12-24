// Сведения о прохождении проверок берём из того же прогона, что check --checks.
// Многошаговый сценарий может достичь проверки несколько раз, в том числе во вложенной команде.
import { checkStepKey, scenarioEvidence, type LoadedScenarios, type ScenarioEvidence } from '../check.ts';
import type { IR } from '../lib.ts';
import type { CheckCoverage } from '../coverage/checks.ts';
import { conditionCoverage, type ConditionCoverage, type Observed } from '../coverage/conditions.ts';
import { scAnchor } from '../scenario-names.ts';
import { mdText } from './markdown.ts';

export const checkAnchor = (id: string) => 'evidence-' + id.toLowerCase().replace(/[.@#~]+/g, '-');

// evidence — прогон сценариев, общий с переходами книги (render-model.ts); нет — свой прогон
export function checkExamples(ir: IR, files: LoadedScenarios[], evidence: ScenarioEvidence = scenarioEvidence(ir, files, undefined, true)) {
  const titles = new Map<string, string>();
  for (const file of files) for (const sc of [...file.scenarios, ...(file.flows ?? [])]) titles.set(sc.id, sc.title);
  const { checks, checkSteps: steps } = evidence;
  const groups = new Map<string, CheckCoverage[]>();
  for (const check of checks) {
    const key = check.aggregate + '.' + (check.command ?? check.view ?? '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(check);
  }
  const examples = (c: CheckCoverage, ok: boolean) => {
    const ids = ok ? c.passed : c.refused;
    const label = ok ? 'Условие выполнено' : 'Отказ на этом условии';
    const rows = ids.map(id => {
      const url = 'scenarios.md#' + scAnchor(id);
      const numbers = steps.get(checkStepKey(c.id, ok, id));
      const links = numbers ? [...numbers].map(n => ` · [шаг ${n}](${url}.${n})`).join('') : '';
      return `\n    - [${mdText(titles.get(id) ?? id)}](${url})${links}`;
    });
    return `  - **${label} · ${ids.length}**` + (rows.join('') || ' — нет примера');
  };

  // исходы условий и их частей (B1): таблица операции; у записи (operation пуст) — чтение по id и гарантии
  const outcomes = new Map<string, ConditionCoverage[]>();
  for (const c of evidence.looks.length ? conditionCoverage(ir, evidence.looks) : []) outcomes.set(c.operation, [...outcomes.get(c.operation) ?? [], c]);
  const seen = (o: Observed) => !o.times ? '—' : `${o.scenarios.length}: ` + o.scenarios.slice(0, 2).map(x => {
    const [id, step] = x.split('#шаг');
    return `[${mdText(titles.get(id) ?? id)}${step ? `, шаг ${step}` : ''}](scenarios.md#${scAnchor(id)}${step ? `.${step}` : ''})`;
  }).join('; ') + (o.scenarios.length > 2 ? '; …' : '');
  const cell = (text: string) => mdText(text.replace(/\s+/g, ' ')).replace(/(?<!\\)\|/g, '\\|');
  const table = (key: string): string[] => {
    const list = outcomes.get(key) ?? [];
    if (!list.length) return [];
    const open = list.filter(c => c.missing.length).length;
    return [`<details class="check-examples"><summary>Исходы условий · ${list.length}${open ? `, показаны не полностью · ${open}` : ''}</summary>\n\n` +
      'Что показал симулятор: было ли условие и каждая его часть истинно и ложно. Часть, до которой вычисление не дошло, исхода не получает.\n\n' +
      '| Условие | Истинно | Ложно |\n| --- | --- | --- |\n' +
      list.map(c => `| ${'↳ '.repeat(c.path ? c.path.split('.').length : 0)}${cell(c.written)} | ${c.impossible ? 'невозможно (analyze)' : c.assumed?.includes('true') ? 'не требуется' : seen(c.true)} | ${c.assumed?.includes('false') ? 'не требуется' : seen(c.false)} |`).join('\n') + '\n\n</details>'];
  };

  return (aggregate: string, operation = '') => {
    const items = groups.get(aggregate + '.' + operation), conditions = table(operation ? `${aggregate}.${operation}` : aggregate);
    if (!items) return conditions;
    const rows = items.map(c => {
      const condition = c.param ? c.param + ' · ' + (c.constraint ?? c.written) : c.written;
      const title = `${mdText(condition)} → ${mdText(c.error)}`;
      const repeated = c.refused.some(id => c.passed.includes(id));
      return [// номер — адрес ссылок до 1.25: ведёт на проверку, которая стоит на этом месте сейчас
        `- <a id="${checkAnchor(c.address)}"></a><a id="${checkAnchor(c.id)}"></a>**${title}**`,
        ...(repeated ? ['  В одном сценарии проверка могла выполниться несколько раз с разными результатами.'] : []),
        examples(c, true), examples(c, false)].join('\n');
    });
    const kind = operation ? 'Сценарии по проверкам' : 'Проверки чтения по id';
    return [`<details class="check-examples"><summary>${kind} · ${items.length}</summary>\n\n` +
      'Симулятор подтвердил ожидания этих сценариев. Если условие выполнено, операция всё ещё может завершиться отказом на следующей проверке.\n\n' +
      rows.join('\n') + '\n\n</details>', ...conditions];
  };
}

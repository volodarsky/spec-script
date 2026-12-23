// Сведения о прохождении проверок берём из того же прогона, что check --checks.
// Многошаговый сценарий может достичь проверки несколько раз, в том числе во вложенной команде.
import { checkStepKey, scenarioEvidence,                                             } from '../check.js';
                                    
                                                           
import { scAnchor } from '../scenario-names.js';
import { mdText } from './markdown.js';

export const checkAnchor = (id        ) => 'evidence-' + id.toLowerCase().replace(/[.@#~]+/g, '-');

// evidence — прогон сценариев, общий с переходами книги (render-model.ts); нет — свой прогон
export function checkExamples(ir    , files                   , evidence                   = scenarioEvidence(ir, files)) {
  const titles = new Map                ();
  for (const file of files) for (const sc of [...file.scenarios, ...(file.flows ?? [])]) titles.set(sc.id, sc.title);
  const { checks, checkSteps: steps } = evidence;
  const groups = new Map                         ();
  for (const check of checks) {
    const key = check.aggregate + '.' + (check.command ?? check.view ?? '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key) .push(check);
  }
  const examples = (c               , ok         ) => {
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

  return (aggregate        , operation = '') => {
    const items = groups.get(aggregate + '.' + operation);
    if (!items) return [];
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
      rows.join('\n') + '\n\n</details>'];
  };
}

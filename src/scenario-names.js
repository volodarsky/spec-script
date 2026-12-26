                                                   
import { InputError } from './diagnostics.js';

export const scAnchor = (id        ) => `sc-${id.replace(/[^a-zA-Z0-9-]+/g, '-')}`;
export const testName = (id        ) => 'TestScenario_' + id.replace(/[^A-Za-z0-9]+/g, '_');

// Имена уникальны во всей выборке. Разные якоря (a-b и a--b) ещё не
// гарантируют разные функции Go. Проверяем до индексации сценариев по id.
export function scenarioNames() {
  const seen = new Map                                               ();
  return (id        , location             ) => {
    for (const [kind, value] of [['duplicate', id], ['anchor', scAnchor(id)], ['test-name', testName(id)]]         ) {
      const key = `${kind}:${value}`;
      const first = seen.get(key);
      if (first) {
        const conflict = kind === 'duplicate' ? 'id повторяется'
          : `${kind === 'anchor' ? 'якорь' : 'имя теста'} ${value} совпадает с «${first.id}»`;
        const message = `${conflict} (${first.location.file}:${first.location.line})`;
        throw new InputError({ source: 'scenario', code: `scenario.${kind}`, severity: 'error',
          message, location, scenario: id, field: 'id' }, `${location.file}:${location.line}: ${id}: ${message}`);
      }
      seen.set(key, { id, location });
    }
  };
}

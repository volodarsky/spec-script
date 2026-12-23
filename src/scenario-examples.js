// Раскрываем на дереве YAML: у каждого значения остаётся диапазон в исходном
// файле. Он нужен и диагностике, и migrate ids, даже если ячейка — целый then.
import { isMap, isNode, isScalar, isSeq, visit,                                        } from 'yaml';
                                                   
import { InputError } from './diagnostics.js';

                                                                                        
const name = (x         )              => typeof x === 'string' && !!x.trim();

function examples(template         , fail      )            {
  const rows = template.get('examples', true);
  if (!isSeq(rows) || !rows.items.length) return fail(rows, 'examples', 'нужен непустой список примеров');
  for (const k of ['id', 'title']) if (template.has(k))
    fail(template.get(k, true), k, `укажите ${k} в каждой строке examples, а не в шаблоне`);
  template.delete('examples');
  return rows.items.map(row => {
    if (!isMap(row)) return fail(row, 'examples', 'нужна строка с id и title');
    const id = row.get('id');
    if (!name(id)) return fail(row, 'examples.id', 'у строки нет id');
    if (!name(row.get('title'))) fail(row, 'examples.title', 'у строки нет названия', id);
    const sc = template.clone()           ;
    const used = new Set        ();
    const cells = new Set         ();
    visit(sc, {
      // Подставляем значение целиком и ровно один раз. Вложенный JSON в
      // ячейке — данные, даже если в нём встречается ключ «$».
      Collection(key, node) {
        if (cells.has(node)) return visit.SKIP;
        if (!isMap(node) || !node.has('$')) return;
        const k = node.get('$');
        if (key === 'key' || key === null || node.items.length !== 1 || !name(k) || k === 'id' || k === 'title')
          return fail(node, 'examples', 'подстановка — значение { $: имя_столбца }', id);
        const cell = row.get(k, true);
        if (!isNode(cell)) return fail(row, `examples.${k}`, `нет значения столбца «${k}»`, id);
        used.add(k);
        const value = cell.clone()        ;
        cells.add(value);
        return value;
      },
    });
    for (const pair of row.items) {
      const { key } = pair;
      if (!isScalar(key) || !name(key.value)) fail(key, 'examples', 'нужно имя столбца', id);
      else if (key.value === 'id' || key.value === 'title') sc.add(pair);
      else if (!used.has(key.value)) fail(key, `examples.${key.value}`, `столбец «${key.value}» не используется`, id);
    }
    return sc;
  });
}

function includeFixture(sc         , fixtures         , fail      ) {
  const given = sc.get('given', true);
  if (!isMap(given) || !given.has('use')) return;
  const ref = given.get('use', true);
  const id = sc.get('id');
  const scenario = name(id) ? id : undefined;
  const fixture = given.get('use');
  if (!name(fixture)) return fail(ref, 'given.use', 'нужно имя набора исходных данных', scenario);
  const data = isMap(fixtures) && fixtures.get(fixture, true);
  if (!isMap(data)) return fail(ref, 'given.use', `нет набора исходных данных «${fixture}»`, scenario);
  for (const { key } of data.items) {
    if (isScalar(key) && given.has(key.value))
      fail(given.get(key.value, true), `given.${key.value}`, `«${key.value}» уже задано в наборе «${fixture}»`, scenario);
  }
  // Порядок given значим: вставляем данные именно на место use.
  const i = given.items.findIndex(p => isScalar(p.key) && p.key.value === 'use');
  given.items.splice(i, 1, ...data.items);
}

export function expandScenarios(doc          , pos                                 ) {
  const list = doc.get('scenarios', true);
  if (!isSeq(list)) return;
  const fixtures = doc.get('fixtures', true);
  const fail       = (node, field, message, scenario) => {
    const location = pos(isNode(node) && node.range ? node.range[0] : 0);
    const code = field.startsWith('given.') ? 'scenario.fixture' : 'scenario.example';
    throw new InputError({ source: 'scenario', code, severity: 'error', message, location, scenario, field },
      `${location.file}:${location.line}: ${scenario ? scenario + ': ' : ''}${field} — ${message}`);
  };
  list.items = list.items.flatMap(sc => {
    if (!isMap(sc)) return [sc];
    const items = sc.has('examples') ? examples(sc, fail) : [sc];
    for (const item of items) includeFixture(item, fixtures, fail);
    return items;
  });
}

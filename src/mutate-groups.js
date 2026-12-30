// Выжившие мутации — по команде и условию (K8.1): на большой модели их сотни, а пробелов в сценариях — десятки.
// Условие, у которого выжила мутация «всегда выполнено», — один пробел: остальные мутации того же условия — его следствия.
                                                  
                                                   

                                                                                                                              
// порядок — по риску: сначала то, что сценарии не проверяют вовсе
export const REASONS                         = {
  refusal: 'отказ не проверен', delete: 'удаление не проверено', event: 'событие не проверено', 'event-data': 'данные события не проверены', order: 'порядок веток не различён',
  part: 'часть условия не проверена', variant: 'вариант ?: не проверен', comparison: 'сравнение не проверено', boundary: 'граница не проверена',
};
                                                                                   
                                                                                                                           

const ORDER = Object.keys(REASONS)            ;
// адрес мутации: владелец (команда, представление, агрегат; у Go — функция) и место в нём
export function placeOf(id        )                                {
  const rest = id.slice(id.indexOf(':') + 1).replace(/[:#]\d+$/, '');
  if (id.startsWith('go-')) { const [file, ...at] = rest.split(':'); return { owner: file, at: at.join(':') || file }; }
  const [aggregate, second, ...at] = rest.split('.');
  return !second || second.startsWith('@') ? { owner: aggregate, at: [second, ...at].filter(Boolean).join('.') || aggregate } : { owner: `${aggregate}.${second}`, at: at.join('.') || second };
}
export const reasonOf = (m                                                  )         =>
  m.operator === 'true' || m.operator === 'in-use' ? 'refusal' : m.operator === 'keep-record' ? 'delete' : m.operator.endsWith('drop-event') ? 'event' : m.operator === 'event-input' ? 'event-data' : m.operator === 'swap' ? 'order'
  : m.operator === 'logic' ? 'part' : m.operator === 'then' || m.operator === 'else' ? 'variant' : /(==|!=) → (==|!=)/.test(m.description) ? 'comparison' : 'boundary';

export function groupSurvivors(results                  )          {
  const groups = new Map               ();
  for (const r of results) {
    const { owner, at } = placeOf(r.id);
    let g = groups.get(owner);
    if (!g) groups.set(owner, g = { owner, checked: 0, survived: 0, new: 0, gaps: [] });
    if (r.status === 'killed' || r.status === 'survived') g.checked++;   // эквивалентные и не собравшиеся — не проверка
    if (r.status !== 'survived') continue;
    g.survived++; g.location ??= r.location;
    let gap = g.gaps.find(x => x.at === at);
    if (!gap) g.gaps.push(gap = { at, reason: reasonOf(r), new: 0, mutations: [] });
    if (!r.known) { g.new++; gap.new++; }
    const reason = reasonOf(r);
    if (ORDER.indexOf(reason) < ORDER.indexOf(gap.reason)) gap.reason = reason;
    gap.mutations.push(r.id);
  }
  return [...groups.values()].filter(g => g.survived);
}
/** Новые выжившие строками отчёта: причины числом, затем команды и их условия; повтор — один на команду. */
export function groupLines(groups         , results                  , replay                           )           {
  const mine = groups.filter(g => g.new), byId = new Map(results.map(r => [r.id, r])), gaps = mine.flatMap(g => g.gaps.filter(x => x.new));
  if (!mine.length) return [];
  const by = ORDER.map(r => [r, gaps.filter(g => g.reason === r).length]         ).filter(([, n]) => n);
  const out = [`  новых пробелов ${gaps.length}, мест ${mine.length}: ${by.map(([r, n]) => `${REASONS[r]} — ${n}`).join(', ')}`];
  for (const g of mine) {
    const ids           = [];
    out.push(`  ${g.owner}${g.location ? `  ${g.location.file}:${g.location.line}` : ''} — обнаружено ${g.checked - g.survived} из ${g.checked}`);
    for (const x of g.gaps.filter(x => x.new)) {
      const fresh = x.mutations.filter(id => !byId.get(id) .known), what = fresh.map(id => byId.get(id) ).filter(r => reasonOf(r) === x.reason).map(r => /\S+ → \S+/.exec(r.description)?.[0] ?? r.description.split(': ').at(-1) );
      ids.push(...fresh);
      out.push(`    ! ${x.at}: ${REASONS[x.reason]}${x.reason === 'refusal' || x.reason === 'event' ? '' : ` (${[...new Set(what)].join('; ')})`}${fresh.length > 1 ? `, мутаций ${fresh.length}` : ''}`);
    }
    out.push(`      повтор: ${replay(ids)}`);
  }
  return out;
}

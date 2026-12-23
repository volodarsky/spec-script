// Подбор входа для пробела (coverage --find, план после 1.23, этап C) — поиском explore от готовых сценариев.
// Пробел превращается в копию модели, которая ведёт себя иначе только на нём: у варианта — та же ветка из этого статуса
// ведёт в другой статус (копия стоит прямо перед веткой, поэтому выбирается ровно тогда же); у отказа — проверка всегда
// пройдена. Вход, на котором копия и модель расходятся, и есть пример. Ожидание (then) в черновике пустое: его пишет человек.
                                    
                                                   
import { explore, inputLines,              } from '../explore.js';
import { modelMutations } from '../mutate.js';
                                           

                                                                                                                                                                                 

const searchable = (m         ) => (m.kind === 'transition' || m.kind === 'keep' || m.kind === 'refused')
  && (m.reason === 'none' || m.reason === 'unknown') && m.operation.includes('.');

function copyFor(ir    , m         )                 {
  const [type, command] = m.operation.split('.'), copy      = structuredClone(ir), agg = copy.aggregates[type], cmd = agg.commands[command];
  if (!cmd) return;   // проверка представления: explore ищет по командам
  if (m.kind === 'refused') {
    const x = modelMutations(ir).find(y => y.id === `true:${m.address}`);
    if (!x) return;
    x.apply(copy);
    return copy;
  }
  const b = cmd.branches[m.branch ], field = agg.stateField;
  const other = agg.fields[field].values.find((s        ) => s !== m.from && s !== m.to);
  if (!other) return;
  delete cmd.keepStatus;
  cmd.branches.splice(m.branch , 0, { ...structuredClone(b), when: `${b.when ? `(${b.when}) && ` : ''}self.${field} == '${m.from}'`, to: other });
  return copy;
}

// undefined — для такого пробела поиска нет (создание, чтение, представление, невозможная ветка)
export function findExample(ir    , files                   , m         , n        , opt                                  , tz        )                    {
  const copy = searchable(m) ? copyFor(ir, m) : undefined;
  if (!copy) return;
  const r = explore(ir, structuredClone(files), { ...opt, depth: 3, command: m.operation, first: true, mutant: { id: m.address , description: '', ir: copy, n } }, tz);
  const f = r.findings[0];
  if (!f) return { tried: r.tried };
  const goal = m.kind === 'refused' ? `отказ ${m.address}` : `${m.from} → ${m.to}: ${m.address}`;
  // шапка explore — про мутанта; здесь — какой пробел закрывает черновик
  const body = f.draft.split('\n').filter(l => !l.startsWith('#')).join('\n').replace(/~mutant-(\d+)/, '~coverage-$1');
  const draft = `# черновик coverage: ${goal}\n# модель: ${f.outcome.join(' → ')}\n# решение — человека: верно ли это поведение; then и название — по решению\n${body}`;
  return { tried: r.tried, scenario: f.scenario, step: f.step, ...(f.flowStep ? { flowStep: f.flowStep } : {}), input: inputLines(ir, f, tz), outcome: f.outcome, sequence: f.sequence, draft };
}

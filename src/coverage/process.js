// Процессы: команды, которые меняют записи нескольких видов (вызовы и creates, в том числе у вызванных команд).
// Для них порознь — пять примеров; первый достаточно одиночного сценария, остальные видны только в сценарии с шагами:
//   rollback — отказала вызванная команда, и всё откатилось (только если команда кого-то вызывает);
//   steps    — процесс выполнен как шаг цепочки;
//   refusal  — в такой цепочке отказ посередине: до него и после него есть выполненные команды;
//   repeat   — та же команда для той же записи ещё раз после выполненной (фабрика — просто ещё раз);
//   read     — после процесса прочитана запись одного из этих видов (read или query).
                                    
import { branchesOf, createsOf, eachesOf } from '../lib.js';
import { relOrMany } from '../cel-go.js';
                                       
                                                    

export const SIGNALS = ['rollback', 'steps', 'refusal', 'repeat', 'read']         ;
                                            
                                                   
// examples: null — примера нет; ключа нет — к этой команде не относится
                                                                                                                                                              

export function processesOf(ir    , acts       , only         )            {
  const direct = (type        , command        ) => {
    const agg = ir.aggregates[type], c = agg.commands[command], calls = new Set        (), creates = new Set        ();
    for (const b of branchesOf(c)) {
      for (const i of [...b.invokes, ...eachesOf(b)]) calls.add(`${relOrMany(agg, c, i.relation) .aggregate}.${i.command}`);
      for (const x of createsOf(b)) creates.add(x.aggregate);
    }
    return { calls, creates };
  };
  // записи всех вызванных команд на любой глубине
  const touched = (op        , seen = new Set        ())              => {
    const [type, command] = op.split('.'), out = new Set([type]);
    if (seen.has(op)) return out;
    seen.add(op);
    const d = direct(type, command);
    for (const t of d.creates) out.add(t);
    for (const c of d.calls) for (const t of touched(c, seen)) out.add(t);
    return out;
  };
  const by = new Map               ();
  for (const a of acts) by.set(a.scenario, [...(by.get(a.scenario) ?? []), a]);
  const at = (a     )          => ({ scenario: a.scenario, ...(a.step ? { step: a.step } : {}) });
  return Object.entries     (ir.aggregates).filter(([n]) => !only || n === only).flatMap(([name, agg]) => Object.entries     (agg.commands).flatMap(([cn, c]) => {
    // внутреннюю команду снаружи не запускают: её показывают процессы, которые её вызывают
    if (c.standard || c.internal) return [];
    const op = `${name}.${cn}`, others = [...touched(op)].filter(t => t !== name), calls = [...direct(name, cn).calls];
    if (!others.length) return [];
    const ex                      = {};
    const put = (s        , a      ) => { ex[s] ??= a ? at(a) : null; };
    for (const xs of by.values()) for (const [i, a] of xs.entries()) {
      if (a.command !== op) continue;
      if (a.error) { if (a.nested && calls.length) put('rollback', a); continue; }
      if (a.step === undefined) continue;
      put('steps', a);
      const done = (x     ) => x.command !== undefined && !x.error;
      const middle = xs.find((x, j) => x.command !== undefined && x.error && xs.slice(0, j).some(done) && xs.slice(j + 1).some(done));
      if (middle) put('refusal', middle);
      const again = xs.slice(i + 1).find(x => x.command === op && x.target === a.target);
      if (again) put('repeat', again);
      const read = xs.slice(i + 1).find(x => x.read && !x.error && (x.read === name || others.includes(x.read)));
      if (read) put('read', read);
    }
    const examples = Object.fromEntries(SIGNALS.filter(s => s !== 'rollback' || calls.length).map(s => [s, ex[s] ?? null]))                       ;
    const location = ir.commandSources?.[op]?.declaration;
    return [{ operation: op, aggregates: others, calls, examples, ...(location ? { location } : {}) }];
  }));
}

export const SIGNAL_TEXT                         = { rollback: 'откат при отказе вызова', steps: 'в шагах', refusal: 'отказ посередине', repeat: 'повтор', read: 'чтение после' };
export function processText(list           )           {
  if (!list.length) return [];
  const share = (s        ) => { const xs = list.filter(p => s in p.examples); return `${SIGNAL_TEXT[s]} ${xs.filter(p => p.examples[s]).length}/${xs.length}`; };
  return ['', `Процессы — команды, меняющие записи нескольких видов: ${list.length} · ${SIGNALS.filter(s => list.some(p => s in p.examples)).map(share).join(' · ')}`,
    ...list.map(p => {
      const has = SIGNALS.filter(s => p.examples[s]), no = SIGNALS.filter(s => p.examples[s] === null);
      const parts = [...(has.length ? [`есть: ${has.map(s => `${SIGNAL_TEXT[s]} (${p.examples[s] .scenario}${p.examples[s] .step ? `, шаг ${p.examples[s] .step}` : ''})`).join(', ')}`] : []),
        ...(no.length ? [`нет: ${no.map(s => SIGNAL_TEXT[s]).join(', ')}`] : [])];
      return `  - ${p.operation} + ${p.aggregates.join(', ')} — ${parts.join('; ')}`;
    })];
}

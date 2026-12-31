// Статический анализ модели без CLI (1.27): граф статусов, достижимость от создания, тупики, замкнутые группы и
// ограничения анализа условий. Не читает аргументы процесса, не печатает и не завершает процесс: события — по порядку,
// сообщения, координаты и коды диагностики формирует analyze.ts; книга модели берёт те же выводы.
// Граф допускает лишние пути: переход удаляется только при доказанной невозможности выбора ветки.
                                                       
import { decide } from './lib.js';
import { boundToActor } from './role-conditions.js';
import { analyzeConditions } from './analyze-conditions.js';
import { expressionIndex } from './expr-scope.js';

// Условия команды против гарантий записи: до команды гарантии выполнены всегда. Противоречие доказано перебором; из набора
// убраны условия, без которых оно остаётся. Не хватает перебора или условие не разобрано — вывода нет.
export function againstInvariants(agg           , cmd         , state        , extra           = []) {
  const invariants = (agg.invariants ?? []).filter(i => i.expr !== 'true');
  const possible = (guards          , inv                   ) => {
    const r = analyzeConditions(agg, { ...cmd, from: [state], forbidden: {}, guards: [...inv.map(i => i.expr), ...guards].map(expr => ({ expr, error: '' })), branches: [{ ...cmd.branches[0], when: undefined }] }           );
    return !('allowed' in r) || !!r.allowed;
  };
  let guards = [...(cmd.guards ?? []).map(g => g.expr), ...extra], inv = invariants;
  if (!inv.length || !guards.length) return;
  // все гарантии сразу могут не уместиться в перебор — тогда по одной
  if (possible(guards, inv)) { const one = inv.find(i => !possible(guards, [i])); if (!one) return; inv = [one]; }
  if (!possible(guards, []) || !possible([], inv)) return;   // спорят сами условия (analysis.guards) или сами гарантии
  for (const g of [...guards]) { const less = guards.filter(x => x !== g); if (!possible(less, inv)) guards = less; }
  for (const i of [...inv]) { const less = inv.filter(x => x !== i); if (!possible(guards, less)) inv = less; }
  return { guards, invariants: inv.map(i => i.id) };
}

                                      
function addEdge(graph       , from        , to        ) {
  if (!graph.has(from)) graph.set(from, new Set());
  graph.get(from) .add(to);
}
function closure(graph       , start        ) {
  const seen = new Set([start]);
  for (const x of seen) for (const y of graph.get(x) ?? []) seen.add(y);
  return seen;
}

                                                                                                            
// замечания анализа — данными; command — «Агрегат.Команда», state — статус без агрегата, ключи графа — «Агрегат.Статус»
                                               
                                                                         
                                                                                         
                                                                                                                   
                                                                                                                                                        
                                                                                                                
                                                             
                                                       
                                                                            
                                                                                                                                    
                                                                                                                                     
                                                                               
                                                                                                 
// события по порядку анализа: ограничение (строка журнала) или замечание
                                                                                                          
                        
                          
                                                                               
                                                                                                              
                                                                                                                      
                                                                                    
                                                                                                      
  

export function analyzeModel(ir    )           {
  const events                  = [];
  const limited            = [];
  let analyzed = 0, unconditional = 0, partial = 0;
  const warn = (finding         ) => events.push({ kind: 'finding', finding });
  const limit = (l         ) => { limited.push(l); events.push({ kind: 'limited', limited: l }); };

  const roots = new Set        ();
  const excluded = new Set        ();
  const edges        = new Map(), transitions        = new Map(), reverse        = new Map();
  function link(from                    , to        , create = false) {
    if (!from) { roots.add(to); return; }
    addEdge(edges, from, to);
    if (!create) {
      addEdge(transitions, from, to);
      addEdge(reverse, to, from);
    }
  }

  // условия команд — деревьями общего разбора, по областям имён своих мест (expr-scope.ts)
  const exprs = expressionIndex(ir);
  const treeAt = new Map(exprs.all.map(x => [`${x.site}\u0000${x.expr}`, x.r.node]));
  for (const [type, agg] of Object.entries(ir.aggregates)) {
    roots.add(`${type}.${agg.initial}`);
    for (const [name, cmd] of Object.entries(agg.commands)) {
      const command = `${type}.${name}`;
      const from = cmd.factory ? [undefined] : cmd.from.filter(s => {
        if (decide(agg, s, name).kind === 'transition') return true;
        warn({ aggregate: type, code: 'forbidden', command, state: s, error: cmd.forbidden?.[s] });
        return false;
      });
      // Ни одного разрешённого источника: команда всегда отказывает по статусу (analysis.forbidden уже есть),
      // примеры для веток не подбираются — иначе no-branch при значениях, до которых дело не доходит.
      if (!cmd.factory && !from.length) continue;
      const check = analyzeConditions(agg, cmd, (expr, at) =>
        treeAt.get(`${at.guard !== undefined ? `${command}.@guard#${at.guard}` : `${command}#${at.branch}.when`}\u0000${expr}`));
      if (check.reason) limit({ command, reason: check.reason, expressions: check.unsupported, partial: false });
      else {
        // Условия вне подмножества — неизвестные: остальное доказывается, но пример не найдётся.
        if (check.unsupported.length) {
          partial++;
          limit({ command, reason: 'условие вне поддерживаемого подмножества CEL', expressions: check.unsupported, partial: true });
        } else analyzed++;
        if (!check.guards.length && cmd.branches.every(b => !b.when)) unconditional++;
        if (!check.allowed) {
          warn({ aggregate: type, code: 'guards', command, guards: check.guards, combinations: check.count });
          continue;
        }
        if (check.missing) warn({ aggregate: type, code: 'no-branch', command, example: check.missing });
        // частичная команда (1.15.1): пустая клетка при допущении о неизвестных условиях — тоже замечание, с допущением
        else if (check.missingIf) warn({ aggregate: type, code: 'no-branch', command, example: check.missingIf.witness, assumed: check.missingIf.assumed });
      }

      if (!cmd.factory) {
        const group = (branch         ) => {
          const b = branch === undefined ? undefined : cmd.branches[branch], found = new Map                                                                      ();
          for (const state of from            ) {
            const x = againstInvariants(agg, cmd, state, b?.when ? [b.when] : []);
            if (!x || b?.when && !x.guards.includes(b.when)) continue;
            const key = JSON.stringify(x), was = found.get(key);
            if (was) was.states.push(state); else found.set(key, { states: [state], ...x });
          }
          return [...found.values()];
        };
        const whole = group(), never = new Set(whole.flatMap(x => x.states));
        for (const x of whole) warn({ aggregate: type, code: 'invariants', command, ...x });
        // ветка — только когда ни в одном статусе не выбирается, а сама команда выполнима
        if (never.size < from.length) for (const [branch, b] of cmd.branches.entries()) {
          if (!b.when || check.choices?.[branch] && !check.choices[branch].selected) continue;
          const xs = group(branch);
          if (new Set(xs.flatMap(x => x.states)).size + [...never].filter(s => !xs.some(x => x.states.includes(s))).length === from.length && xs.length)
            warn({ aggregate: type, code: 'invariants', command, branch, when: b.when, ...xs[0], states: [...new Set(xs.flatMap(x => x.states))] });
        }
      }

      for (const [branch, b] of cmd.branches.entries()) {
        const choice = check.choices?.[branch];
        if (choice && !choice.selected) {
          excluded.add(`${command}#${branch}`);
          if (choice.example) {
            const blockers = [...choice.blockers].sort((a, b) => a - b);
            warn({ aggregate: type, code: 'shadowed', command, branch, when: b.when, guards: check.guards, combinations: check.count, blockers, example: choice.example });
          } else warn({ aggregate: type, code: 'branch', command, branch, when: b.when, guards: check.guards, combinations: check.count });
          continue;
        }
        for (const status of from) {
          const source = status && `${type}.${status}`;
          link(source, `${type}.${b.to ?? status}`);
          // Условия создания и результат вложенных вызовов не ограничивают граф.
          for (const c of b.creates) link(source, `${c.aggregate}.${c.status}`, true);
        }
      }
    }
  }

  // Отдельно учитываем создание другого агрегата: оно не даёт выхода
  // из текущего состояния исходного объекта.
  const paths = new Map([...roots].map(x => [x, [x]]));
  for (const [source, path] of paths) for (const target of edges.get(source) ?? [])
    if (!paths.has(target)) paths.set(target, [...path, target]);

  for (const [type, agg] of Object.entries(ir.aggregates)) {
    const states = agg.fields[agg.stateField].values ;
    const reached = states.filter(s => paths.has(`${type}.${s}`));
    const checked = new Set        ();
    for (const state of states) {
      const key = `${type}.${state}`, path = paths.get(key);
      if (!path) {
        warn({ aggregate: type, code: 'unreachable', state, reached });
        continue;
      }
      if (agg.terminal.includes(state) || states.length === 1) continue;
      // удаление — тоже выход: у записи, которую можно удалить, тупика нет
      const leaves = (s        ) => Object.entries(agg.commands).some(([n, c]) => c.delete && c.from.includes(s) && decide(agg, s, n).kind === 'transition');
      if (leaves(state)) continue;
      const next = transitions.get(key);
      if (!next?.size) {
        warn({ aggregate: type, code: 'dead-end', state, path });
        continue;
      }
      // Замкнутый цикл существенен только в процессе с явным завершением.
      if (!agg.terminal.length || checked.has(key)) continue;
      // Если из каждого достижимого статуса можно вернуться, компонент
      // замкнут. Проверять его ещё раз для других участников не нужно.
      const forward = closure(transitions, key), back = closure(reverse, key);
      const group = [...forward].filter(s => back.has(s));
      group.forEach(s => checked.add(s));
      if (group.length !== forward.size || group.some(s => leaves(s.slice(type.length + 1)))) continue;
      warn({ aggregate: type, code: 'closed-cycle', state, path, group });
    }
  }
  // событие, которое публикуют только невозможные ветки и команды из недостижимых статусов: подписчик его не дождётся
  const publishers = new Map                                                               ();
  for (const [type, agg] of Object.entries(ir.aggregates)) for (const [name, cmd] of Object.entries(agg.commands)) {
    const alive = cmd.factory || cmd.from.some(s => decide(agg, s, name).kind === 'transition' && paths.has(`${type}.${s}`));
    cmd.branches.forEach((b, i) => { for (const e of new Set(b.emits ?? [])) (publishers.get(e) ?? publishers.set(e, []).get(e) ).push({ command: `${type}.${name}`, branch: `${type}.${name}#${i}`, alive: alive && !excluded.has(`${type}.${name}#${i}`) }); });
  }
  for (const [event, xs] of publishers) if (xs.every(x => !x.alive))
    warn({ aggregate: xs[0].command.split('.')[0], code: 'unpublished', command: xs[0].command, event, branches: xs.map(x => x.branch) });

  // роль меняет запись, которую по id прочитать не может: одно замечание на роль и причину
  for (const [type, agg] of Object.entries(ir.aggregates)) {
    const read = (agg       ).read;
    if (!read || read.none) continue;
    const own = Object.entries(agg.commands).filter(([, c]) => !c.factory && !c.standard);
    for (const role of new Set(own.flatMap(([, c]) => c.actors            ))) {
      if (role === 'System') continue;
      const mine = own.filter(([, c]) => (c.actors            ).includes(role));
      if (read.actors && !read.actors.includes(role)) { warn({ aggregate: type, code: 'action-without-read', role, by: 'role', commands: mine.map(([n]) => `${type}.${n}`) }); continue; }
      if (!read.guards?.length || !boundToActor(read.guards, role)) continue;
      const open = mine.filter(([, c]) => !boundToActor((c.guards ?? []).map(g => g.expr), role));
      if (open.length) warn({ aggregate: type, code: 'action-without-read', role, by: 'condition', commands: open.map(([n]) => `${type}.${n}`) });
    }
  }
  return { events, analyzed, unconditional, partial, limited, roots, paths, transitions, excluded };
}

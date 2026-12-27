// Достижимость в книге модели (1.27): те же выводы, что specscript analyze (analyze-model.ts), по одному агрегату.
// Структурный вывод не зависит от сценариев; примеры переходов — отдельный факт (transitions.ts): запись в given может
// проверить переход из статуса, до которого от создания пути нет, — это не доказывает путь, но и пример не отменяет.
                                    
                                                             

                     
                    
                                                                                                                                     
                                                                                                                      
                    
                        
                                                                                                      
                                                                                       
                                                                                                   
                                                                                                               
  

export function reachability(ir    , a          , aggregate        )        {
  const agg = ir.aggregates[aggregate];
  const states = agg.fields[agg.stateField].values ;
  const own = (k        ) => k.startsWith(aggregate + '.') ? k.slice(aggregate.length + 1) : undefined;
  const roots = states.filter(s => a.roots.has(`${aggregate}.${s}`));
  const creators = Object.entries(ir.aggregates).flatMap(([an, oa]) => Object.entries(oa.commands)
    .filter(([, c]) => c.branches.some(b => b.creates.some(cr => cr.aggregate === aggregate))).map(([cn]) => `${an}.${cn}`));
  const r        = { aggregate, roots, creators, reached: states.filter(s => a.paths.has(`${aggregate}.${s}`)), unreachable: [], deadEnds: [], closed: [], excluded: [],
    limited: a.limited.filter(l => l.command.startsWith(aggregate + '.') || creators.includes(l.command)) };
  for (const ev of a.events) {
    if (ev.kind !== 'finding' || ev.finding.aggregate !== aggregate) continue;
    const f = ev.finding;
    if (f.code === 'unreachable') r.unreachable.push(f.state);
    else if (f.code === 'dead-end') r.deadEnds.push({ state: f.state, path: f.path });
    else if (f.code === 'closed-cycle') r.closed.push({ group: f.group.map(k => own(k) ?? k), path: f.path });
    else if (f.code === 'shadowed' || f.code === 'branch')
      r.excluded.push({ command: f.command.slice(aggregate.length + 1), branch: f.branch, kind: f.code, blockers: f.code === 'shadowed' ? f.blockers : [] });
  }
  return r;
}

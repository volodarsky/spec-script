// Пути сценариев с шагами по автомату агрегата: какие переходы прошёл сценарий, где запись не изменила статус и где
// команда отказала. Источник — прогон сценариев (check.ts: scenarioEvidence), а не текст; список виден и без JavaScript.
                                                        

                                                                                                              // targets — карточки переходов
                                                                                  

// hits — «сценарий|шаг» -> карточки переходов этого агрегата, пройденные на шаге (и вложенным вызовом)
export function scenarioPaths(aggregate        , acts       , files                   , hits                       )                 {
  const by = new Map               ();
  for (const a of acts) if (a.step && a.command) by.set(a.scenario, [...by.get(a.scenario) ?? [], a]);
  return files.flatMap(f => f.flows ?? []).flatMap(flow => {
    const steps = (by.get(flow.id) ?? []).flatMap((a)             => {
      const targets = hits.get(`${flow.id}|${a.step}`) ?? [], own = a.command .startsWith(aggregate + '.');
      return own || targets.length ? [{ step: a.step , command: a.command , ...(own && a.from ? { from: a.from } : {}), ...(a.error ? { error: a.error } : {}), targets }] : [];
    });
    return steps.length ? [{ scenario: flow.id, title: flow.title, steps }] : [];
  });
}

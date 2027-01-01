// Трасса исполнения операции (B3 плана после 1.41): что произошло по порядку и внутри чего. Только адреса модели и исходы —
// без значений полей, id записей и параметров. Одна форма у обоих источников: симулятора и тестовой сборки Go (observe-go.ts).
//   status, guard, branch — вычисленные решения (чего нет в трассе, то не вычислялось);
//   write, create, event — намерение внутри транзакции; сохранено оно, только если трасса кончается commit.
//   outbox — событие записано в outbox той же транзакцией (видит только Go).
                                                                                                                                    
// n — порядковый номер с 1; in — номер команды, внутри которой это произошло; at — место модели, у guard и branch — адрес
// (addresses.ts); ok — исход решения и команды; error — отказ или нарушенная гарантия
                                                                                                                              

export function tracer() {
  let nodes              = [], inside                    ;
  const add = (kind           , at        , rest                                   = {})            => {
    const x            = { n: nodes.length + 1, ...(inside ? { in: inside } : {}), kind, at, ...rest };
    nodes.push(x);
    return x;
  };
  return {
    add,
    // решение: отметить исход и вернуть его
    decide(kind                    , at        , ok         , error         )          { add(kind, at, { ok, ...(!ok && error ? { error } : {}) }); return ok; },
    // команда: всё, что записано при run, — внутри неё; исход — из её результата или ошибки исполнения
    within   (at        , run         , failed                              )    {
      const was = inside, own = add('command', at);
      inside = own.n;
      try {
        const x = run(), error = failed(x);
        own.ok = !error;
        if (error) own.error = error;
        return x;
      } catch (e) { own.ok = false; throw e; } finally { inside = was; }
    },
    take()              { const x = nodes; nodes = []; inside = undefined; return x; },
  };
}

// итог попытки: транзакция одна на всю операцию, поэтому откат отменяет и записи вложенных команд
export const closed = (nodes             , done         )              => nodes.length
  ? [...nodes, { n: nodes.length + 1, kind: done ? 'commit' : 'rollback', at: nodes[0].at }] : nodes;
export const addressed = (nodes             , address                             )              => nodes.map(x => ({ ...x, at: address.get(x.at) ?? x.at }));

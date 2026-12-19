// Ключи ожиданий сценария (then) — поля модели. Опечатка с null иначе совпала бы с «поля нет»:
// check прошёл бы, а сгенерированный Go-тест — тоже. Одна проверка для check и gen (emit-go-tests).
// Вложенные модели и списки моделей — по их полям, с путём и индексом; json — произвольные ключи.
                                    
                                                                                     

function unknownKeys(ir     , fields                       , data      , extra                         , prefix        )           {
  return Object.entries(data).flatMap(([k, v]) => {
    const f = fields[k];
    if (!f) return Object.hasOwn(extra, k) ? [] : [`${prefix}${k}`];
    const model = f.type === 'model' ? f.model : f.type === 'list' && f.of?.type === 'model' ? f.of.model : undefined;
    const inner = model && ir.types?.[model];
    if (!inner || v === null || typeof v !== 'object') return [];
    return (Array.isArray(v) ? v : [v]).flatMap((x, i) => x && typeof x === 'object' && !Array.isArray(x)
      ? unknownKeys(ir, inner, x        , {}, `${prefix}${k}${Array.isArray(v) ? `[${i}]` : ''}.`) : []);
  });
}

// Неизвестные ключи ожидания для записи агрегата: пути вида addr.ctiy, lines[1].prcie.
export function unknownExpectationKeys(ir     , aggregate        , data      )           {
  const a = ir.aggregates[aggregate];
  return a ? unknownKeys(ir, a.fields, data, a.derived ?? {}, '') : [];
}

// then.unchanged (F02): вид, поля (модели и вычисляемые) и запись — по данным перед действием (given и созданное прошлыми
// шагами); вид без id — запись этого вида одна. Поле не может быть и ожидаемым в then.<Вид>, и неизменным.
// thenIds — id записей then.<Вид> (правило thenIds). Ответ — сообщения с путём then.unchanged.…
export function unchangedProblems(ir     , u                                                                        ,
  world                                      , states                        , thenIds                            )           {
  const out           = [];
  for (const r of u.records) {
    const where = `then.unchanged.${r.type}${r.id !== undefined ? `.${r.id}` : ''}`;
    const a = ir.aggregates[r.type];
    if (!a) { out.push(`${where}: в модели нет агрегата ${r.type}`); continue; }
    if (r.fields !== 'all') {
      const unknown = r.fields.filter(f => !a.fields[f] && !(a.derived ?? {})[f]);
      if (unknown.length) out.push(`${where}: у ${r.type} нет полей ${unknown.join(', ')}`);
    }
    const ids = Object.keys(world[r.type] ?? {});
    let id = r.id;
    if (id === undefined) {
      if (ids.length !== 1) { out.push(`${where}: ${ids.length ? `записей ${r.type} несколько (${ids.join(', ')}) — укажите id: { ${ids[0]}: … }` : `записи ${r.type} нет в данных перед действием`}`); continue; }
      id = ids[0];
    } else if (!ids.includes(id)) { out.push(`${where}: записи ${r.type} ${id} нет в данных перед действием${ids.length ? ` (есть: ${ids.join(', ')})` : ''}`); continue; }
    const i = thenIds(r.type).indexOf(id), expected = i >= 0 ? states[r.type]?.[i] : undefined;
    if (!expected) continue;
    const both = r.fields === 'all' ? Object.keys(expected).filter(k => k !== 'id') : r.fields.filter(f => f in expected);
    if (r.fields === 'all' && both.length) out.push(`${where}: запись целиком неизменна, а в then.${r.type} ожидаются ${both.join(', ')}`);
    else if (both.length) out.push(`${where}: ${both.join(', ')} — и в then.${r.type}, и в unchanged`);
  }
  return out;
}

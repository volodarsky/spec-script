// Одновременные запросы, выведенные из успешных сценариев (e2e --races). Проверяются только заявленные гарантии:
//   изменяемая запись блокируется — итог такой, как если бы команды шли по очереди (docs/storage.md);
//   If-Match — по одной версии проходит один запрос; @unique — одно значение достаётся одному;
//   ключ запроса (journal: true) — повтор возвращает итог первого и второй раз не выполняется.
// Чужие записи правило читает без блокировки: отказ, который зависит от них, гарантией не является — случай назван, но не проверяется.
// Здесь только план: ни процессов, ни сети.
import { stepDetail } from './check.js';
import { dependencies } from './dependencies.js';
import { sequenceSteps,           } from './explore.js';
import { relatedCommands } from './impact.js';
import { agentParams, DEFAULT_AT, givenIds, ownerOf, thenIds,                                          } from './lib.js';
                                                 
import { unorderedLists } from './parity-compare.js';
                                        
                                                     

                                                            
export const RACES                           = { twice: 'одна команда дважды', pair: 'две команды над одной записью', version: 'две правки одной версии (If-Match)', key: 'один ключ запроса' };
// порядок, в котором запросы могли выполниться: ошибка каждого запроса (null — успех) и весь итог по модели
                                                              
                                                                                                                                       // raw — второй сценарий, как он записан
                                                                                      
                                                                                                           

// одинаковые запросы неразличимы: который из них прошёл, не важно
export const told = (r                                   , errors                   ) => { const xs = errors.map(e => e ?? 'успех'); return (r.operations[0] === r.operations[1] ? xs.sort((a, b) => Number(b === 'успех') - Number(a === 'успех')) : xs).join(' + '); };
export const raceInfo = ({ orders, target: _, raw: _raw, ...r }      )           => ({ ...r, expected: [...new Set(orders.map(o => told(r, o.errors)))].join(' или ') });

// Итог двух шагов как одного: записи — после второго, созданное, события и уведомления — обоих
// told — в каком порядке записаны события: у независимых записей порядок не обещан
export function merged(steps        , told = steps)       {
  const last = steps.at(-1) , first = steps[0], withdrawn = steps.flatMap(s => s.withdrawn);
  // null — запись удалена (@delete): созданной первым шагом и удалённой вторым нет и среди созданных
  const now = (type        , id        , state             ) => { const s = last.states[type]?.[id]; return s === undefined ? state : s; };
  return { states: Object.fromEntries(Object.entries(first.states).map(([t, by]) => [t, Object.fromEntries(Object.keys(by).map(id => [id, now(t, id, by[id])]))])),
    created: steps.flatMap(s => s.created).flatMap(c => { const state = now(c.type, String(c.state.id), c.state); return state ? [{ ...c, state }] : []; }), events: told.flatMap(s => s.events),
    notified: told.flatMap(s => s.notified.filter(n => !n.key || !steps.slice(steps.indexOf(s) + 1).some(l => l.withdrawn.includes(n.key )))), withdrawn };
}

// команды с кодом агента (impl/) и те, что их вызывают: их итог модель целиком не предсказывает
export function opaqueOf(ir    )              {
  const hooks = Object.entries(ir.aggregates).flatMap(([t, a]) => Object.entries(a.commands).flatMap(([n, c]) => agentParams(c).length ? [`${t}.${n}`] : []));
  return new Set(relatedCommands(ir, hooks, new Map()).map(c => c.command));
}

export function racesOf(ir    , catalog               , profile         , opaque                     )        {
  const members = unorderedLists(ir, profile);
  const list                = [], skipped                   = [], done = new Set        ();
  const good = catalog.filter(x => !x.flow && x.steps[0].sc.when && x.steps[0].net && !x.steps[0].file && !('error' in x.steps[0].sc.then));
  const opOf = (sc                 ) => `${ownerOf(ir, sc.when.command)}.${sc.when.command}`;
  const moveOf = ({ when: w }                 , at = w.at)       => ({ command: w.command, args: w.args, actor: w.actor, as: w.as, at: at ?? DEFAULT_AT, ...(w.on !== undefined && { on: w.on }) }        );
  const run = (x             , seq        ) => { try { const s = sequenceSteps(ir, x.steps[0].sc                   , x.point, seq); return s.some(y => y.violation || y.ensures) ? undefined : s; } catch { return; } };

  // правило отказа зависит от записей, которые команда читает без блокировки
  const others = (step      ) => {
    // условие может быть и у вызванной команды: тогда self — её запись, она тоже заблокирована
    const at = /^([^.]+)\.([^.]+)\.@guard#(\d+)$/.exec(stepDetail.get(step)?.checks.filter(h => !h.ok).at(-1)?.id ?? '');
    if (!at) return;
    const [, type, command, n] = at, a      = ir.aggregates[type], names = { ...a.relations, ...a.hasMany, ...a.commands[command].relations }                                         ;
    const seen = new Set        (), read = (expr        )                     => {
      const d = dependencies(expr);
      for (const r of d.roots) if (names[r]) return names[r].aggregate;
      for (const [k, e] of Object.entries        (a.derived ?? {})) if (!seen.has(k) && [...d.paths].some(p => p.startsWith(`self.${k}`))) { seen.add(k); const o = read(e); if (o) return o; }
    };
    return read(a.commands[command].guards[Number(n)].expr);
  };
  const add = (x             , kind          , key        , operations          , orders         , target         , second              ) => {
    const id = `${x.id}~${key}`, race       = { id, kind, from: x.id, operations, orders, ...(target !== undefined && { target }), ...(second && { raw: second.raw }) };
    const sc = x.steps[0].sc                   ;
    list.push({ ...x, id, title: `${x.title} — ${RACES[kind]}${second ? `: ${operations.join(' и ')}` : ''}`, race,
      steps: [x.steps[0], second ? { ...second.steps[0], sc: { ...second.steps[0].sc, given: sc.given, rules: sc.rules, when: { ...second.steps[0].sc.when , at: sc.when.at, on: sc.when.on } }                    } : x.steps[0]] });
  };
  const doubled = (want      ) => Object.entries      (want.states).some(([t, by]) => [...members[t] ?? []].some(k => Object.values      (by).some(s => Array.isArray(s[k]) && new Set(s[k]).size < s[k].length)));
  const errorsOf = (s        ) => s.map(y => y.error ?? null);

  for (const x of good) {
    const sc = x.steps[0].sc                   , type = ownerOf(ir, sc.when.command) , op = opOf(sc), cmd = ir.aggregates[type].commands[sc.when.command];
    if (done.has(op)) continue;
    const skip = (reason        ) => skipped.push({ scenario: x.id, what: op, reason });
    if (opaque.has(op)) { done.add(op); skip('эффект impl/: итог двух команд модель не предсказывает'); continue; }
    const me = moveOf(sc), one = run(x, [me]);
    if (!one || one[0].error) continue;
    done.add(op);
    const target = cmd.factory ? undefined : String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]), alone = merged(one);
    const two = run(x, [me, me]);
    if (!two) skip('повтор команды модель не определяет');
    else if (doubled(merged(two))) skip('повтор добавляет в список членства id, который там уже есть: база хранит его один раз, модель — дважды');
    else {
      const foreign = two[1].error && others(two[1]);
      if (foreign) skip(`повтор отклоняет правило, которое читает ${foreign} без блокировки: одновременно могут пройти оба`);
      else add(x, 'twice', 'twice', [op, op], [{ errors: errorsOf(two), want: merged(two) }, ...(target === undefined && !two[1].error ? [{ errors: errorsOf(two), want: merged(two, [two[1], two[0]]) }] : [])], target);
    }
    // удалённой записи уже нет — до сравнения версий дело не дойдёт
    if (target !== undefined) add(x, 'version', 'version', [op, op], [{ errors: [null, cmd.delete ? 'NotFound' : 'PreconditionFailed'], want: alone }], target);
    if ((profile       ).journal) add(x, 'key', 'key', [op, op], [{ errors: [null, null], want: alone }], target);

    // другая команда над той же записью: обе допустимы, порядок решает исход
    if (target === undefined) continue;
    const alien = new Map                ();   // вторая команда → запись, которой нет у первой
    for (const y of good) {
      const other = y.steps[0].sc                   , name = opOf(other), pair = [op, name].sort().join('|');
      if (name === op || done.has(pair) || opaque.has(name) || ownerOf(ir, other.when.command) !== type || ir.aggregates[type].commands[other.when.command].factory) continue;
      // id из параметра ведёт на запись второго сценария: в базе её не будет, сервер ответит NotFound
      const lost = Object.values     ({ ...ir.aggregates[type].commands[other.when.command].relations }).find(r => r.param && [other.when.args[r.param]].flat().some(v => typeof v === 'string'
        && other.given[r.aggregate] && givenIds(ir, other.given, r.aggregate).includes(v) && !(sc.given[r.aggregate] && givenIds(ir, sc.given, r.aggregate).includes(v))));
      if (lost) { alien.set(name, lost.aggregate); continue; }
      const it = { ...moveOf(other, me.at), ...(me.on !== undefined ? { on: me.on } : { on: undefined }) }        , solo = run(x, [it]);
      if (!solo || solo[0].error) continue;
      const ab = run(x, [me, it]), ba = run(x, [it, me]);
      if (!ab || !ba || doubled(merged(ab)) || doubled(merged(ba))) continue;
      const foreign = ab[1].error && others(ab[1]) || ba[1].error && others(ba[1]);
      if (foreign) continue;
      done.add(pair);
      add(x, 'pair', `with-${other.when.command}`, [op, name], [{ errors: errorsOf(ab), want: merged(ab) }, { errors: errorsOf(ba).reverse(), want: merged(ba) }], target, y);
    }
    for (const [name, kind] of alien) if (!done.has([op, name].sort().join('|'))) skipped.push({ scenario: x.id, what: `${op} и ${name}`, reason: `второй команде нужна запись ${kind}, которой нет в исходных данных первого сценария` });
  }
  return { list, skipped };
}

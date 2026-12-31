// В каком порядке обновлять два сервиса, если меняется сообщение (routes --was, D3 плана 1.63). Прежний и новый контракты каждой
// стороны сверяются в четырёх сочетаниях — так же, как routes сверяет одно. Пока обновлена одна сторона, работает смешанное; а в
// теме ещё лежат сообщения прежнего отправителя, и новый получатель прочтёт их при любом порядке.
                                                       
import { eventRoutes, prepare, uncheckedText,                              } from './event-routes.js';

/** absent — такого сообщения или приёма в этом сочетании нет; unchecked — контракт прочитан не целиком. */
                                                             
                                                                                                    
                                                                                                                                            
                                                                                                                                                         
                            // order: unknown — чего прочитать не удалось

                                                               
/** Операции одной стороны под её именем: сервис вправе брать и свои события, поэтому отправка и приём разведены. */
function sideOf(c          , side            )           {
  const service = `${side} ${c.service}`, own = (u        )         => ({ ...u, service }), wrong = side === 'из' ? 'receive' : 'send';
  // направление неизвестно (action не прочитан) — операция остаётся на обеих сторонах
  return { service, doc: c.doc, ...(c.file ? { file: c.file } : {}), operations: c.operations.filter(o => o.action !== wrong).map((o)            => ({ ...o, service, unread: o.unread.map(own),
    messages: o.messages.map(m => ({ ...m, damage: m.damage.map(own), body: m.body.ok ? m.body : { ok: false         , problem: own(m.body.problem) } })) })) };
}
/** Одно сочетание: отправители одной версии, получатели другой. */
function combination(senders            , receivers            )                                                                                       {
  const x = eventRoutes([...senders.map(c => sideOf(c, 'из')), ...receivers.map(c => sideOf(c, 'в'))]), name = (s        ) => s.slice(s.indexOf(' ') + 1);
  const seen = new Map              (), keys                                         = new Map();
  for (const r of x.routes) if (r.status !== 'skipped') {
    const from = { service: name(r.from.service), event: r.from.event }, to = { service: name(r.to.service), consumer: r.to.consumer, command: r.to.command }, key = JSON.stringify([from.service, from.event, r.topic, to.service, to.consumer]);
    keys.set(key, { from, to, topic: r.topic });
    // два сообщения одного события: хватает одного несходящегося
    const was = seen.get(key);
    if (!was || r.status === 'mismatch') seen.set(key, { fit: r.status       , problems: [...was?.problems ?? [], ...r.problems], unread: [] });
  }
  return { keys, of: key => {
    const [s, , topic, r] = JSON.parse(key)            , torn = x.unchecked.filter(u => (u.service === `из ${s}` || u.service === `в ${r}`) && (u.topic === undefined || u.topic === topic));
    return torn.length ? { fit: 'unchecked', problems: [], unread: torn.map(u => ({ ...u, service: name(u.service) })) } : seen.get(key) ?? { fit: 'absent', problems: [], unread: [] };
  } };
}

export function orderOf(f                 )        {
  const bad = (x     ) => x === 'mismatch';
  if (Object.values(f).includes('unchecked')) return 'unknown';
  if (bad(f.newNew)) return 'broken';
  return bad(f.newToOld) ? (bad(f.oldToNew) ? 'transition' : 'receiver-first') : bad(f.oldToNew) ? 'sender-first' : 'any';
}
/** was — прежние контракты по имени сервиса; у кого прежнего нет, тот не менялся. */
export function upgrades(current                         , former                         )            {
  const ready = (c                     ) => ('operations' in c ? c : prepare(c)), now = current.map(ready), was = former.map(ready);
  const old = now.map(c => was.find(w => w.service === c.service) ?? c), xs = { oldOld: combination(old, old), newToOld: combination(now, old), oldToNew: combination(old, now), newNew: combination(now, now) };
  const keys = new Map(Object.values(xs).flatMap(x => [...x.keys]));
  return [...keys].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, head]) => {
    const s = Object.fromEntries(Object.entries(xs).map(([k, x]) => [k, x.of(key)]))                                 , fits = { oldOld: s.oldOld.fit, newToOld: s.newToOld.fit, oldToNew: s.oldToNew.fit, newNew: s.newNew.fit };
    const unread = [...new Map(Object.values(s).flatMap(x => x.unread).map(u => [JSON.stringify(u), u])).values()];
    return { ...head, fits, order: orderOf(fits), ...(unread.length ? { unchecked: unread } : {}), problems: { newToOld: s.newToOld.problems, oldToNew: s.oldToNew.problems, newNew: s.newNew.problems } };
  });
}

const SAY                          = {
  any: ['порядок любой, откатить можно любую сторону'],
  'receiver-first': ['сначала получатель, потом отправитель', 'откат получателя — только пока отправитель прежний: новых сообщений старая версия не примет, в том числе уже лежащих в теме'],
  'sender-first': ['сначала отправитель; получатель — когда прочитаны все сообщения прежнего отправителя', 'откат отправителя после этого нельзя: новый получатель прежних сообщений не примет'],
  transition: ['по очереди не обновить: нужен переходный получатель, который берёт обе формы, или новая тема'],
  broken: ['новые версии не сходятся между собой'],
  unknown: ['не проверено: контракт прочитан не целиком'],
};
export function upgradesText(list           )           {
  const plain = list.filter(u => u.order === 'any'), out = ['', `Обновление: связей ${list.length}, порядок важен или не проверен — у ${list.length - plain.length}`];
  for (const u of list) if (u.order !== 'any') {
    out.push('', `${u.from.service}: ${u.from.event} → ${u.to.service}: ${u.to.command} (${u.topic})`, ...SAY[u.order].map(l => `  ${l}`));
    for (const x of u.unchecked ?? []) out.push(`  ${x.file ? `${x.file}: ` : ''}${uncheckedText(x)}`);
    if (u.problems.newToOld.length) out.push(`  новый отправитель — прежний получатель: ${u.problems.newToOld.join('; ')}`);
    if (u.problems.oldToNew.length) out.push(`  прежний отправитель — новый получатель: ${u.problems.oldToNew.join('; ')}`);
    if (u.order === 'broken') out.push(`  новые версии: ${u.problems.newNew.join('; ')}`);
  }
  if (plain.length) out.push('', `${SAY.any[0][0].toUpperCase()}${SAY.any[0].slice(1)}: ${plain.map(u => `${u.from.event} → ${u.to.command}`).join(', ')}`);
  return out;
}

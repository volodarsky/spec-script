// В каком порядке обновлять два сервиса, если меняется сообщение (routes --was, D3 плана 1.63). Прежний и новый контракты каждой
// стороны сверяются в четырёх сочетаниях — так же, как routes сверяет одно. Пока обновлена одна сторона, работает смешанное; а в
// теме ещё лежат сообщения прежнего отправителя, и новый получатель прочтёт их при любом порядке.
import { eventRoutes, type Contract } from './event-routes.ts';

/** absent — такого сообщения или приёма в этом сочетании нет; unchecked — контракт прочитан не целиком. */
export type Fit = 'ok' | 'mismatch' | 'absent' | 'unchecked';
export type Order = 'any' | 'receiver-first' | 'sender-first' | 'transition' | 'broken' | 'unknown';
export type Upgrade = { from: { service: string; event: string }; to: { service: string; consumer: string; command: string }; topic: string;
  fits: { oldOld: Fit; newToOld: Fit; oldToNew: Fit; newNew: Fit }; order: Order; problems: { newToOld: string[]; oldToNew: string[]; newNew: string[] } };

type Seen = { fit: Fit; problems: string[] };
/** Одно сочетание: отправители одной версии, получатели другой. Направления разведены: сервис вправе брать и свои события. */
function combination(senders: Contract[], receivers: Contract[]): { of(key: string): Seen; keys: Map<string, Pick<Upgrade, 'from' | 'to' | 'topic'>> } {
  const only = (c: Contract, action: string, side: string): Contract => ({ service: `${side} ${c.service}`, doc: { ...c.doc, operations: Object.fromEntries(Object.entries<any>(c.doc.operations).filter(([, o]) => o?.action === action)) }, ...(c.file ? { file: c.file } : {}) });
  const x = eventRoutes([...senders.map(c => only(c, 'send', 'из')), ...receivers.map(c => only(c, 'receive', 'в'))]), name = (s: string) => s.slice(s.indexOf(' ') + 1);
  const seen = new Map<string, Seen>(), keys: ReturnType<typeof combination>['keys'] = new Map(), torn = x.unchecked.map(u => ({ side: u.service, topic: u.topic }));
  for (const r of x.routes) if (r.status !== 'skipped') {
    const from = { service: name(r.from.service), event: r.from.event }, to = { service: name(r.to.service), consumer: r.to.consumer, command: r.to.command }, key = [from.service, from.event, r.topic, to.service, to.consumer].join('|');
    keys.set(key, { from, to, topic: r.topic });
    // два сообщения одного события: хватает одного несходящегося
    const was = seen.get(key);
    if (!was || r.status === 'mismatch') seen.set(key, { fit: r.status as Fit, problems: [...was?.problems ?? [], ...r.problems] });
  }
  return { keys, of: key => {
    const [s, , topic, r] = key.split('|');
    return torn.some(u => (u.side === `из ${s}` || u.side === `в ${r}`) && (u.topic === undefined || u.topic === topic)) ? { fit: 'unchecked', problems: [] } : seen.get(key) ?? { fit: 'absent', problems: [] };
  } };
}

export function orderOf(f: Upgrade['fits']): Order {
  const bad = (x: Fit) => x === 'mismatch';
  if (Object.values(f).includes('unchecked')) return 'unknown';
  if (bad(f.newNew)) return 'broken';
  return bad(f.newToOld) ? (bad(f.oldToNew) ? 'transition' : 'receiver-first') : bad(f.oldToNew) ? 'sender-first' : 'any';
}
/** was — прежние контракты по имени сервиса; у кого прежнего нет, тот не менялся. */
export function upgrades(now: Contract[], was: Contract[]): Upgrade[] {
  const old = now.map(c => was.find(w => w.service === c.service) ?? c), xs = { oldOld: combination(old, old), newToOld: combination(now, old), oldToNew: combination(old, now), newNew: combination(now, now) };
  const keys = new Map(Object.values(xs).flatMap(x => [...x.keys]));
  return [...keys].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, head]) => {
    const s = Object.fromEntries(Object.entries(xs).map(([k, x]) => [k, x.of(key)])) as Record<keyof typeof xs, Seen>, fits = { oldOld: s.oldOld.fit, newToOld: s.newToOld.fit, oldToNew: s.oldToNew.fit, newNew: s.newNew.fit };
    return { ...head, fits, order: orderOf(fits), problems: { newToOld: s.newToOld.problems, oldToNew: s.oldToNew.problems, newNew: s.newNew.problems } };
  });
}

const SAY: Record<Order, string[]> = {
  any: ['порядок любой, откатить можно любую сторону'],
  'receiver-first': ['сначала получатель, потом отправитель', 'откат получателя — только пока отправитель прежний: новых сообщений старая версия не примет, в том числе уже лежащих в теме'],
  'sender-first': ['сначала отправитель; получатель — когда прочитаны все сообщения прежнего отправителя', 'откат отправителя после этого нельзя: новый получатель прежних сообщений не примет'],
  transition: ['по очереди не обновить: нужен переходный получатель, который берёт обе формы, или новая тема'],
  broken: ['новые версии не сходятся между собой'],
  unknown: ['не проверено: контракт прочитан не целиком'],
};
export function upgradesText(list: Upgrade[]): string[] {
  const plain = list.filter(u => u.order === 'any'), out = ['', `Обновление: связей ${list.length}, порядок важен или не проверен — у ${list.length - plain.length}`];
  for (const u of list) if (u.order !== 'any') {
    out.push('', `${u.from.service}: ${u.from.event} → ${u.to.service}: ${u.to.command} (${u.topic})`, ...SAY[u.order].map(l => `  ${l}`));
    if (u.problems.newToOld.length) out.push(`  новый отправитель — прежний получатель: ${u.problems.newToOld.join('; ')}`);
    if (u.problems.oldToNew.length) out.push(`  прежний отправитель — новый получатель: ${u.problems.oldToNew.join('; ')}`);
    if (u.order === 'broken') out.push(`  новые версии: ${u.problems.newNew.join('; ')}`);
  }
  if (plain.length) out.push('', `${SAY.any[0][0].toUpperCase()}${SAY.any[0].slice(1)}: ${plain.map(u => `${u.from.event} → ${u.to.command}`).join(', ')}`);
  return out;
}

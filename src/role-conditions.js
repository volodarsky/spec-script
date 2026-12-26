// Что условие значит для одной роли: actor.role известен, остальное — нет. Общее у lint (список показывает закрытое) и
// analyze (действие доступно, а чтение нет).
import { parse } from '@marcbachmann/cel-js';
const SYSTEM = 'System';

// Условие для одной роли: сравнения actor.role вычислены. true и false — решено самой ролью, иначе — что осталось
export function forRole(n     , role        )      {
  if (typeof n === 'boolean' || !n?.op) return n;
  const isRole = (x     ) => x?.op === '.' && x.args[1] === 'role' && x.args[0]?.op === 'id' && x.args[0].args === 'actor';
  const text = (x     ) => (x?.op === 'value' && typeof x.args === 'string' ? x.args : undefined);
  switch (n.op) {
    case 'value': return typeof n.args === 'boolean' ? n.args : n;
    case '==': case '!=': {
      const [a, b] = n.args, v = isRole(a) ? text(b) : isRole(b) ? text(a) : undefined;
      return v === undefined ? n : (v === role) === (n.op === '==');
    }
    case 'in': {
      const list = n.args[1]?.op === 'list' ? n.args[1].args.map(text) : [undefined];
      return isRole(n.args[0]) && list.every((x     ) => x !== undefined) ? list.includes(role) : n;
    }
    case '!_': { const x = forRole(n.args, role); return typeof x === 'boolean' ? !x : { ...n, args: x }; }
    case '&&': case '||': {
      const ends = n.op === '||', xs = n.args.map((x     ) => forRole(x, role)).filter((x     ) => x !== !ends);
      return xs.includes(ends) ? ends : !xs.length ? !ends : xs.length === 1 ? xs[0] : { ...n, args: xs };
    }
    case '?:': { const [c, a, b] = n.args, x = forRole(c, role); return typeof x === 'boolean' ? forRole(x ? a : b, role) : { ...n, args: [x, forRole(a, role), forRole(b, role)] }; }
    default: return n;
  }
}
export const readsActor = (n     )          => Array.isArray(n) ? n.some(readsActor) : !!n && typeof n === 'object' && (n.op === 'id' ? n.args === 'actor' : n.op !== 'value' && readsActor(n.args));
/** Роли, которым чтение по id закрыто условием на участника, а представление отбирает записи без участника. */
export function openViewRoles(read     , view     )           {
  if (!read?.guards?.length) return [];
  const left = (exprs          , role        ) => exprs.some(e => readsActor(forRole(parse(e).ast, role)));
  return (view.actors            ).filter(r => r !== SYSTEM && (read.actors ?? [r]).includes(r)
    && left(read.guards, r) && !left([...(view.filter ? [view.filter] : []), ...(view.guards ?? []).map((g     ) => g.expr)], r));
}
/** Условия оставляют роли решение за участником: чья запись, в каком он списке. */
export const boundToActor = (exprs          , role        ) => exprs.some(e => { try { return readsActor(forRole(parse(e).ast, role)); } catch { return true; } });

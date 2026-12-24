// Список шире чтения: правило @readGuard ограничивает роль её записями, а представление, доступное той же роли, участника
// не проверяет — в списке видно то, что по id не откроется. Считается по каждой роли: actor.role в условиях известен.
import { parse, type ASTNode } from '@marcbachmann/cel-js';
import type { IR } from '../lib.ts';

// true, false — условие решено ролью; actor — зависит от того, кто именно; data — только от записи, параметров и времени
type Verdict = boolean | 'actor' | 'data';
const isRole = (n: ASTNode) => n.op === '.' && n.args[1] === 'role' && n.args[0].op === 'id' && n.args[0].args === 'actor';
const mentionsActor = (n: unknown): boolean => {
  if (Array.isArray(n)) return n.some(mentionsActor);
  const x = n as ASTNode | undefined;
  return typeof x?.op === 'string' && (x.op === 'id' ? x.args === 'actor' : mentionsActor(x.args));
};

function verdict(n: ASTNode, role: string): Verdict {
  const mixed = (xs: Verdict[]): Verdict => (xs.includes('actor') ? 'actor' : 'data');
  switch (n.op) {
    case 'value': return typeof n.args === 'boolean' ? n.args : 'data';
    case '!_': { const v = verdict(n.args, role); return typeof v === 'boolean' ? !v : v; }
    case '||': case '&&': {
      const stop = n.op === '||', xs = n.args.map(x => verdict(x, role));
      if (xs.includes(stop)) return stop;
      return xs.every(x => typeof x === 'boolean') ? !stop : mixed(xs);
    }
    case '?:': {
      const [when, yes, no] = n.args.map(x => verdict(x, role));
      if (typeof when === 'boolean') return when ? yes : no;
      return yes === no && typeof yes === 'boolean' ? yes : mixed([when, yes, no]);
    }
    case '==': case '!=': {
      const [a, b] = n.args, other = isRole(a) ? b : isRole(b) ? a : undefined;
      if (other?.op === 'value') return (other.args === role) === (n.op === '==');
      break;
    }
    case 'in': {
      const [a, list] = n.args;
      if (isRole(a) && list.op === 'list' && list.args.every(x => x.op === 'value')) return list.args.some(x => x.args === role);
    }
  }
  return mentionsActor(n) ? 'actor' : 'data';
}
export const roleVerdict = (expr: string, role: string): Verdict => verdict(parse(expr).ast, role);

const limits = (expr: string, role: string) => [false, 'actor'].includes(roleVerdict(expr, role) as any);

export function widerLists(ir: IR): string[] {
  const out: string[] = [];
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    if (!a.read?.guards?.length) continue;
    // false — роль не откроет ни одной записи: список для неё тоже шире
    // без @readBy читает любой внешний участник
    const readers: string[] = a.read.actors ?? [...new Set(Object.values<any>(a.views ?? {}).flatMap(v => v.actors as string[]))].filter(r => r !== 'System');
    const limited = readers.filter(role => a.read.guards.some((g: string) => limits(g, role)));
    for (const [vn, v] of Object.entries<any>(a.views ?? {})) {
      if (v.standard) continue;
      const conditions: string[] = [v.filter, ...(v.guards ?? []).map((g: any) => g.expr)].filter(Boolean);
      const wide = limited.filter(role => v.actors.includes(role) && !conditions.some(c => limits(c, role)));
      if (wide.length) out.push(`${an}.${vn}: ${wide.join(', ')} — чтение записи ограничено @readGuard, а список участника не проверяет: в нём видны и записи, которые по id не откроются. Повторите условие в @filter или @guard представления, если это не задумано`);
    }
  }
  return out;
}

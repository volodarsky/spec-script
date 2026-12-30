// «Транзакция и таблицы» у команды в модели (D3 плана 1.82): что она запирает, читает и пишет вместе с вызванными командами, по таблицам.
// Возможное по модели и схеме, а не наблюдение: запросы одного прогона подключает render --cost (op-sql.ts).
import { commandEffects } from '../effects.ts';
import type { ResolvedExpr } from '../expr-scope.ts';
import type { IR } from '../lib.ts';
import { operation, type Lock } from '../operation.ts';
import type { Rel } from '../rel.ts';
import type { ForeignKey } from './catalog.ts';
import { mdText } from './markdown.ts';

export const opAnchor = (op: string) => `op-tables-${op.toLowerCase().replaceAll('.', '-')}`;
type Of = { rel: Rel; edges: ForeignKey[]; columns: Map<string, string[]>; label: (key: string, fallback: string) => string; all: ResolvedExpr[] };
const code = (s: string) => '`' + s + '`', uniq = <T>(xs: T[]) => [...new Set(xs)];

export function opTables(ir: IR, op: string, x: Of): string[] {
  const o = operation(ir, op, x.all), effects = commandEffects(ir, op), L = (a: string) => mdText(x.label(a, a));
  const root = (a: string) => x.rel.tables.find(t => t.aggregate === a && t.role === 'root')?.name;
  type Use = { locks: string[]; makes: string[]; removes: string[]; writes: string[]; reads: string[] };
  const uses = new Map<string, Use>(), use = (t: string) => uses.get(t) ?? uses.set(t, { locks: [], makes: [], removes: [], writes: [], reads: [] }).get(t)!;
  const columns = (key: string, kind: 'writes' | 'reads') => { for (const c of x.columns.get(key) ?? []) { const [t, name] = c.split('.'); use(t)[kind].push(name); } };
  const lockName = (l: Lock) => `${L(l.aggregate)}${l.via === 'self' ? '' : ` (${code(l.via)}${l.shared ? ', разделяемо' : ''}${l.many ? ', каждая из списка' : ''})`}`;
  for (const l of o.locks.flat()) { const t = root(l.aggregate); if (t) use(t).locks.push(l.shared ? 'разделяемо' : 'до конца транзакции'); }
  for (const e of effects) {
    if (e.kind === 'create') { const t = root(e.aggregate); if (t) use(t).makes.push(e.command); }
    if (e.kind === 'delete') { const t = root(e.aggregate); if (t) use(t).removes.push(e.command); }
    if (e.kind === 'write') columns(`${e.aggregate}.${e.field}`, 'writes');
    if (e.kind === 'transition') columns(`${e.aggregate}.${(ir.aggregates[e.aggregate] as any).stateField}`, 'writes');
  }
  for (const r of o.reads) columns(`${r.aggregate}.${r.field}`, 'reads');
  if (!uses.size) return [];
  const link = (t: string, c: string) => `[${code(c)}](schema.md#t-${t} "erc-${t}-${c}")`, facts: string[] = [], paths = uniq(o.locks.filter(p => p.length).map(p => uniq(p.map(lockName)).join(' → ')));
  if (paths.length) facts.push(`- **Запирает до конца, по порядку:** ${paths.join('; или ')}`);
  for (const u of o.unique) facts.push(`- **Не повторяется:** ${u.fields.map(f => code(f)).join(' + ')} у «${L(u.aggregate)}» — иначе ${code(u.error)}`);
  if (o.unknown.length) facts.push(`- **По модели не видно:** ${o.unknown.map(mdText).join(', ')}`);
  const tables = [...uses].map(([t, u]) => {
    const did = [u.locks.length && `запирает${u.locks.every(l => l === 'разделяемо') ? ' разделяемо' : ''}`, u.makes.length && 'создаёт запись', u.removes.length && 'удаляет запись', u.writes.length && !u.makes.length && 'пишет', u.reads.length && 'читает без блокировки'].filter(Boolean);
    const near = x.edges.filter(e => e.child === t && e.parent !== t && uses.has(e.parent)).map(e => `${link(t, e.field)} → ${code(e.parent)}`);
    const rows = [['пишет', uniq(u.writes).map(c => link(t, c))], ['читает без блокировки', uniq(u.reads).map(c => link(t, c))], ['ссылается', uniq(near)]].filter(([, xs]) => xs.length) as [string, string[]][];
    return `<details><summary><code>${t}</code> — ${did.join(', ') || 'участвует'}</summary>\n\n${[...rows.map(([k, xs]) => `- ${k}: ${xs.join(', ')}`), `- [вся таблица](schema.md#t-${t})`].join('\n')}\n\n</details>`;
  });
  return [`<details class="check-examples op-tables" id="${opAnchor(op)}"><summary>Транзакция и таблицы · ${uses.size}</summary>\n\nВозможное по модели, вместе с вызванными командами. Журнал, события и уведомления — служебные таблицы, их здесь нет.\n\n${facts.length ? facts.join('\n') + '\n\n' : ''}${tables.join('\n\n')}\n\n</details>`];
}

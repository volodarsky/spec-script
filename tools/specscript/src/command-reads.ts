// Что команда читает — один обход для инструментов (D2 плана 1.63), пара к effects.ts: свою запись, записи по связям и созданные ею.
// Обход статический: всё, что названо в выражениях и связях модели. Что читает код impl/, модель не знает.
import { relOrMany } from './cel-go.ts';
import type { ResolvedExpr } from './expr-scope.ts';
import { branchesOf, createsOf, eachesOf, type IR } from './lib.ts';

export type ReadFact = {
  command: string; aggregate: string; field: string;
  record: 'own' | 'new' | 'other';                // своя запись, создаваемая этой командой, чужая
  via: string;                                    // путь, как он назван в модели: self, clinic, pet.owner, item
  root?: { name: string; symbol: string };        // имя, с которого начинается путь в выражении
  site?: string;                                  // место выражения; нет — чтение не из выражения (why)
  why?: 'status' | 'call' | 'copy' | 'backlink';  // исходный статус, связь вызова, copy и backlink у creates
  link?: true;                                    // поле, по которому находят связанную запись
  grows?: true;                                   // список «все, кто ссылается» (@hasMany): его меняет и новая запись
  ensures?: true;                                 // постусловие (@ensures): запись до и после команды
};

export function commandReads(ir: IR, op: string, all: ResolvedExpr[]): ReadFact[] {
  const [type, name] = op.split('.'), agg = ir.aggregates[type], cmd = agg.commands[name], out: ReadFact[] = [];
  const add = (f: Omit<ReadFact, 'command'>) => out.push({ command: op, ...f });
  // связь читает своё поле-ссылку; @hasMany — поле-ссылку у тех, кто ссылается
  const link = (owner: string, relation: string, at: { record: ReadFact['record']; via: string; path: string }, extra: Partial<ReadFact>) => {
    const r = relOrMany(ir.aggregates[owner], at.path === relation ? cmd : undefined, relation);
    if (r?.field) add({ aggregate: owner, field: r.field, record: at.record, via: at.via, link: true, ...extra });
    if (r?.hasMany) add({ aggregate: r.aggregate, field: r.hasMany.field, record: 'other', via: at.path, link: true, grows: true, ...extra });
  };
  const self = cmd.factory ? 'new' as const : 'own' as const;
  for (const x of all) {
    const o = x.owner, ensures = o.kind === 'ensures';
    if (o.aggregate !== type || !(o.kind === 'command' && o.name === name) && !(ensures && o.name!.startsWith(`${name}.`))) continue;
    const at = { site: x.site, ...(ensures ? { ensures: true as const } : {}) };
    for (const [root, { symbol }] of x.r.roots) if (symbol === 'relation') link(type, root, { record: 'own', via: 'self', path: root }, { ...at, root: { name: root, symbol } });
    for (const s of x.r.steps) {
      const parts = s.path.split('.'), symbol = x.r.roots.get(parts[0])?.symbol ?? '', via = parts.slice(0, -1).join('.');
      const record = symbol === 'created' && parts.length === 2 ? 'new' : (symbol === 'self' || symbol === 'result') && parts.length === 2 ? self : 'other';
      const root = { name: parts[0], symbol };
      if (s.kind === 'relation') link(s.owner, s.member, { record, via, path: s.path }, { ...at, root });
      else add({ aggregate: s.owner, field: s.member, record, via, ...at, root });
    }
  }
  if (!cmd.factory && agg.stateField) add({ aggregate: type, field: agg.stateField, record: 'own', via: 'self', why: 'status' });
  for (const b of branchesOf(cmd)) {
    for (const i of [...b.invokes, ...eachesOf(b)]) link(type, i.relation, { record: 'own', via: 'self', path: i.relation }, { why: 'call' });
    for (const c of createsOf(b)) {
      for (const field of c.copy ?? []) add({ aggregate: type, field, record: self, via: 'self', why: 'copy' });
      if (c.backlink && agg.fields[c.backlink].type === 'list') add({ aggregate: type, field: c.backlink, record: self, via: 'self', why: 'backlink' });
    }
  }
  return out;
}

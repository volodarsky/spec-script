// Размещение и связи объявлений domain определяются по IR, до печати Go.
import { goName, goPlural, relOrMany } from './cel-go.ts';
import type { IR } from './lib.ts';

const keywords = new Set('break default func interface select case defer go map struct chan else goto package switch const fallthrough if range type continue for import return var'.split(' '));
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export type Placement = {
  pkg: string; receiver: string; core: string; commands: string; read: string; views: string;
};
type Transaction = { method: string; params: string; cross: boolean };
export type DomainPlan = ReturnType<typeof domainPlan>;

export function domainPlan({ aggregates }: Pick<IR, 'aggregates'>) {
  const places = new Map<string, Placement>();
  const owners = new Map<string, string>();
  const exportedChecks = new Set<string>();
  const cross = new Set<string>();
  const key = (agg: string, cmd: string) => `${agg}.${cmd}`;
  for (const [name, a] of Object.entries(aggregates)) {
    const raw = name.toLowerCase();
    const pkg = a.dictionary ? 'dict' : keywords.has(raw) || raw === 'core' || raw === 'dict' ? goPlural(name).toLowerCase() : raw;
    if (pkg !== 'dict' && owners.has(pkg)) throw new Error(`пакет Go ${pkg}: и ${owners.get(pkg)}, и ${name}`);
    owners.set(pkg, name);
    const file = `zz_${lower(name)}.go`;
    const part = (kind: string) => `domain/${pkg}/${a.dictionary ? file : `zz_${kind}.go`}`;
    places.set(name, {
      pkg, receiver: a.dictionary ? 'DictService' : `${cap(name)}Service`,
      core: `domain/core/${a.dictionary ? 'zz_dictionaries.go' : file}`,
      commands: part('commands'), read: part('read'), views: part('views'),
    });
  }
  const place = (name: string) => {
    const result = places.get(name);
    if (!result) throw new Error(`нет пакета Go для ${name}`);
    return result;
  };
  for (const [name, a] of Object.entries(aggregates)) {
    for (const [cn, cmd] of Object.entries(a.commands)) {
      exportedChecks.add(name);
      for (const branch of cmd.branches) {
        for (const cr of branch.creates) exportedChecks.add(cr.aggregate);
        for (const inv of [...branch.invokes, ...branch.invokesEach]) {
          const target = relOrMany(a, cmd, inv.relation)?.aggregate;
          if (!target || !aggregates[target]?.commands[inv.command])
            throw new Error(`${name}.${cn}: нет команды ${inv.relation}.${inv.command} для вызова`);
          if (place(name).pkg !== place(target).pkg) cross.add(key(target, inv.command));
        }
      }
    }
  }
  const methods = new Map<string, Transaction>();
  for (const [name, a] of Object.entries(aggregates)) for (const [cn, cmd] of Object.entries(a.commands)) {
    const local = goName(lower(cn)), exported = cross.has(key(name, cn));
    const method = exported ? `${cap(local)}Tx` : local;
    const params = `ctx context.Context, st Store, actor Actor, ${cmd.factory ? '' : `x *${name}, `}in ${cn}Input`;
    methods.set(key(name, cn), { method, params, cross: exported });
  }
  const transaction = (owner: string, command: string) => {
    const tx = methods.get(key(owner, command));
    if (!tx) throw new Error(`нет команды ${owner}.${command} в плане Go`);
    return tx;
  };
  const call = (from: string, target: string, command: string) => {
    const tx = transaction(target, command);
    if (place(from).pkg === place(target).pkg) return `s.${tx.method}`;
    if (!tx.cross) throw new Error(`вызов ${from} → ${target}.${command} не объявлен в Internal`);
    return `s.In.${tx.method}`;
  };
  const internal = [...methods.values()].filter(t => t.cross).sort((a, b) => a.method.localeCompare(b.method));
  const check = (name: string) => `${exportedChecks.has(name) ? 'Check' : 'check'}${name}`;
  return { place, owners, check, transaction, call, internal };
}

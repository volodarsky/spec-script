// Сборка domain из разделов с заданным владельцем. Тела объявлений не разбираем
// и не переименовываем. Имя для фасада регистрируется там же, где объявлено.
import type { DomainPlan } from './go-plan.ts';

type Alias = { pkg: string; kind: 'type' | 'var' | 'const'; name: string };
export type DomainFiles = ReturnType<typeof domainFiles>;

export function domainFiles(plan: DomainPlan, mod: string) {
  const sections = new Map<string, string[]>();
  const aliases = new Map<string, Alias>();
  const define = (kind: Alias['kind'], name: string, pkg = 'core') => {
    if (!/^[A-Z]/.test(name)) return name;
    const prev = aliases.get(name);
    if (prev) throw new Error(`повторное объявление domain.${name}: ${prev.pkg} и ${pkg}`);
    aliases.set(name, { pkg, kind, name });
    return name;
  };
  const add = (file: string, body: string) => {
    if (!body.trim()) return;
    if (!sections.has(file)) sections.set(file, []);
    sections.get(file)!.push(body.trimEnd());
  };
  const packages = [...plan.owners.keys()].sort();
  const receiver = (pkg: string) => plan.place(plan.owners.get(pkg)!).receiver;
  // В NewService имя пакета не должно перекрываться параметром или b := core.NewBase(...).
  const qualifier = (p: string) => ['specrt', 'uow', 'ids', 'fx', 'b'].includes(p) ? `agg_${p}` : p;
  const head = (deps: string[]) => `package domain\n\nimport (\n` +
    ['core', ...deps].map(pkg => `\t${qualifier(pkg) === pkg ? '' : qualifier(pkg) + ' '}"${mod}/domain/${pkg}"`).join('\n') + `\n)\n\n`;
  const render = () => {
    const out: Record<string, string> = {};
    const seen = new Set<string>();
    for (const file of [...sections.keys()].sort()) {
      const pkg = file.split('/')[1];
      let prefix = `package ${pkg}\n\n`;
      if (pkg !== 'core') {
        prefix += `import . "${mod}/domain/core"\n\n`;
        if (!seen.has(pkg)) {
          const owner = pkg === 'dict' ? 'справочники' : `агрегат ${plan.owners.get(pkg)}`;
          prefix += `// ${receiver(pkg)} — ${owner}: команды, представления, чтение (методы Service пакета domain).\n` +
            `type ${receiver(pkg)} struct {\n\t*Base\n}\n\n`;
          seen.add(pkg);
        }
      }
      out[file] = prefix + sections.get(file)!.join('\n\n') + '\n';
    }
    out['domain/core/zz_internal.go'] = `package core\n\n` + (plan.internal.length
      ? `// Internal — команды агрегатов, которые вызывают другие агрегаты (invokes, creates): реализует Service пакета domain.\n` +
        `type Internal interface {\n${plan.internal.map(t => `\t${t.method}(${t.params}) (*specrt.Outcome, error)`).join('\n')}\n}\n`
      : `// Internal — команды агрегатов, которые вызывают другие агрегаты: здесь таких нет.\ntype Internal interface{}\n`);
    out['domain/zz_service.go'] = head(packages) +
      `// Service — сервис модели: общая часть (core.Base) и сервисы агрегатов; их методы — методы Service.\n` +
      `type Service struct {\n\t*core.Base\n${packages.map(p => `\t${qualifier(p)}.${receiver(p)}`).join('\n')}\n}\n\n` +
      `func NewService(uow UnitOfWork, ids specrt.IDs, fx Effects) *Service {\n\tb := core.NewBase(uow, ids, fx)\n` +
      `\ts := &Service{Base: b${packages.map(p => `, ${receiver(p)}: ${qualifier(p)}.${receiver(p)}{Base: b}`).join('')}}\n\tb.In = s\n\treturn s\n}\n`;
    const names = [...aliases.values()].sort((a, b) => a.name.localeCompare(b.name));
    const core = names.filter(x => x.pkg === 'core'), other = names.filter(x => x.pkg !== 'core');
    out['domain/zz_aliases.go'] = head([...new Set(other.map(x => x.pkg))].sort()) +
      `// Имена core и пакетов агрегатов — в пакете domain: impl/, pg, api и тесты пишут их, как раньше, без core.\n` +
      [...core, ...other].map(({ kind, name, pkg }) => `${kind} ${name} = ${qualifier(pkg)}.${name}`).join('\n') + '\n';
    return out;
  };
  return { add, define, render };
}

export const baseStruct = (policy: boolean) => `// Base — общая часть сервиса: транзакции, id, внешние эффекты, часы. In — команды агрегатов для вызова из другого агрегата.
type Base struct {
	UOW   UnitOfWork
	IDs   specrt.IDs
	Fx    Effects
	Clock func() time.Time // часы сервиса: время команды и запроса (now); nil — системные
	In    Internal
${policy ? '	Policy specrt.Policy // запрет команд настройкой (SetPolicy); nil — команды участников не выполняются\n' : ''}}

`;

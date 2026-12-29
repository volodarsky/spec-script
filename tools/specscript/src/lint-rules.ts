// Замечания о читаемости и полноте модели: их показывают lint и редактор (lsp.ts). Используем исходные декораторы: два
// обращения к одному @rule после раскрытия не должны выглядеть как копии условия.
import type { DiagnosticTarget } from '@typespec/compiler';
import { parse as parseYaml } from 'yaml';
import { siteAddresses } from './addresses.ts';
import { redundantGuards } from './analyze-conditions.ts';
import { position, type CompiledModel } from './compile-model.ts';
import type { ConditionCoverage } from './coverage/conditions.ts';
import { withInputs } from './cel-go.ts';
import { resolvedExpressions, type ResolvedExpr } from './expr-scope.ts';
import { decide, type IR } from './lib.ts';
import { openViewRoles } from './role-conditions.ts';
import { FILE_PARAMS } from './files.ts';
import { SYSTEM } from './http.ts';
import { canonicalExpr } from './plan-diff.ts';

export type Finding = { code: 'lint.label' | 'lint.repeated-condition' | 'lint.redundant-forbidden' | 'lint.redundant-guard' | 'lint.unshown-refusal' | 'lint.open-view' | 'lint.server-param';
  id: string; message: string; location?: { file: string; line: number; column: number }; command?: string };   // id — «вид:адрес», ключ исключения

// имена, по которым lint спрашивает, кто ставит значение
const SERVER_NAMES = /^(checksum|sha256|contentHash|contentType|mimeType|fileSize|storageKey|objectKey|ipAddress|userAgent|(created|changed|updated|approved|signed)(By|At)|actorId)$/;

function normal(e: string) { try { return canonicalExpr(e); } catch { return e.trim(); } }

/** Что читает условие и какого это типа — по разобранному выражению и его области имён: строковые литералы и переменные
 * коллекций сюда не попадают. undefined — тип чего-то прочитанного неизвестен (произвольный JSON). */
function conditionTypes(ir: IR) {
  let sites: Map<string, ResolvedExpr[]> | undefined;
  const models: Record<string, Record<string, any>> = (withInputs(ir) as any).types;
  // тип значения: перечисление и структура — по имени, у числа — единица; проверки параметра и подписи на условие не влияют
  const shape = (f: any): unknown => !f || f.type === 'json' ? undefined : f.type === 'list' ? (e => e && ['list', e])(shape(f.of))
    : [f.type, f.enum ?? f.model ?? '', f.unit ?? '', f.scale ?? 0, !!f.optional];
  return (site: string): unknown[] | undefined => {
    sites ??= resolvedExpressions(ir).reduce((m, x) => m.set(x.site, [...(m.get(x.site) ?? []), x]), new Map<string, ResolvedExpr[]>());
    const out = new Map<string, unknown>();
    for (const { r, owner } of sites.get(site) ?? []) {
      for (const [name, { symbol, type }] of r.roots) if (symbol === 'relation') out.set(name, type);
      const input = r.roots.get('input')?.type, reads = [...r.reads].filter(p => p.startsWith('input.'));
      const op = ir.aggregates[owner.aggregate].commands[owner.name!] ?? (ir.aggregates[owner.aggregate] as any).views?.[owner.name!];
      for (const path of reads) {
        let fields = input?.k === 'model' ? models[input.name] : undefined, f: any;
        const steps = path.split('.').slice(1);
        for (const p of steps) { f = fields?.[p]; const e = f?.type === 'list' ? f.of : f; fields = e?.type === 'model' ? models[e.model] : undefined; }
        // структуру, из которой читают поля, определяют сами эти поля; от неё — только «может не быть»
        const t = f && reads.some(p => p.startsWith(`${path}.`)) ? ['part', f.type === 'list', !!f.optional] : shape(f);
        if (!t) return undefined;
        const ref = steps.length === 1 ? Object.values<any>(op?.relations ?? {}).find(r => r.param === steps[0])?.aggregate : undefined;   // id чего
        out.set(path, ref ? [t, ref] : t);
      }
    }
    return [...out].sort(([a], [b]) => (a < b ? -1 : 1));
  };
}

// модель и — если переданы — исходы условий: их считают сценарии этого же запуска, поэтому чужих данных быть не может
export function lintFindings({ ir, targets }: CompiledModel, conditions?: ConditionCoverage[]): Finding[] {
  const out: Finding[] = [], addresses = siteAddresses(ir);
  const warn = (code: Finding['code'], address: string, message: string, target: DiagnosticTarget, command?: string) =>
    out.push({ code, id: `${code.slice(5)}:${address}`, message, location: position(target), ...(command ? { command } : {}) });
  const label = (name: string, target: DiagnosticTarget, command?: string) => {
    if (!ir.labels?.[name]?.trim()) warn('lint.label', name, `${name}: нет подписи @label`, target, command);
  };
  for (const [name, m] of targets.aggregates) {
    if (m.kind === 'Model') label(name, m.node && 'id' in m.node && m.node.id ? m.node.id : m);
  }
  // место условия: проверка и ветка — по адресу (как в mutations.yaml), фильтр у представления один
  const siteOf = (key: string, kind: string, expr: string): { site: string; compiled?: string } => {
    const [an, name] = key.split('.'), a = ir.aggregates[an] as any, op = a.commands[name] ?? a.views?.[name], written = (ir as any).checkWritten ?? {};
    if (kind === 'filter') return { site: `${key}.@filter`, compiled: op?.filter };
    const list: any[] = (kind === 'guard' ? op?.guards : op?.branches) ?? [], of = (x: any) => (kind === 'guard' ? x.expr : x.when);
    const at = (i: number) => (kind === 'guard' ? `${key}.@guard#${i}` : `${key}#${i}`), i = list.findIndex((x, i) => (written[at(i)] ?? of(x)) === expr);
    return i < 0 ? { site: `${key}.@${kind}` } : { site: at(i), compiled: of(list[i]) };
  };
  const types = conditionTypes(ir);
  const first = new Map<string, string>(), redundant = new Set<string>();
  for (const ops of [targets.commands, targets.views]) for (const [key, op] of ops) {
    if (op.kind !== 'Operation') continue; // стандартные операции справочников
    const command = ops === targets.commands ? key : undefined;
    label(key, op.node?.id ?? op, command);
    const aggregate = key.split('.')[0];
    // @forbidden с той же ошибкой, что дал бы отказ по умолчанию: без него ничего не изменится
    const agg = ir.aggregates[aggregate], name = key.split('.')[1], cmd = command ? agg.commands[name] : undefined;
    if (cmd && (cmd.otherwise ?? agg.otherwise)) for (const [state, error] of Object.entries(cmd.forbidden ?? {})) {
      const { [state]: _, ...rest } = cmd.forbidden!, d = decide({ ...agg, commands: { ...agg.commands, [name]: { ...cmd, forbidden: rest } } }, state, name);
      if (d.kind === 'otherwise' && d.error === error) warn('lint.redundant-forbidden', `${key}.@forbidden.${state}`, `${key}: @forbidden(${state}, ${error}) повторяет отказ по умолчанию (@otherwise)`,
        op.decorators.find(x => x.decorator.name === '$forbidden' || x.decorator.name === 'forbidden' && (x.args[0]?.jsValue as any)?.value?.name === state)?.node ?? op, command);
    }
    // проверка, которая не может отказать после предыдущих: её ошибка недостижима
    for (const i of cmd ? redundantGuards(agg, cmd) : []) {
      const g = cmd!.guards![i] as any, site = `${key}.@guard#${i}`, written = (ir as any).checkWritten?.[site] ?? g.expr;
      redundant.add(site);
      warn('lint.redundant-guard', addresses.get(site) ?? site, `${key}: проверка «${written}» (${g.error}) не может отказать: её условие уже гарантируют проверки до неё. Уберите её или поставьте раньше.`,
        op.decorators.find(x => ['guard', 'guardFirst'].includes(x.decorator.name) && x.args[0]?.jsValue === written)?.node ?? op, command);
    }
    // имя похоже на служебное значение, а присылает его клиент: только подсказка — решает @serverSet
    for (const [p, f] of op.kind === 'Operation' && command && cmd && !cmd.internal && !cmd.timer && !cmd.httpImpl && cmd.actors.some(x => x !== SYSTEM) ? Object.entries<any>(cmd.params) : [])
      if (!f.server && !(cmd!.file && (FILE_PARAMS as readonly string[]).includes(p)) && SERVER_NAMES.test(p))
        warn('lint.server-param', `${key}.${p}`, `${key}.${p}: имя похоже на значение, которое ставит сервер, а сейчас его присылает клиент. Если ставит сервер — @serverSet и свой вход команды; если клиент — запишите причину в lint.yaml`,
          op.parameters.properties.get(p) ?? op, command);
    // по id запись видна не всем, а список показывает её любому с той же ролью
    const open = command ? [] : openViewRoles((agg as any).read, (agg as any).views[name]);
    if (open.length) warn('lint.open-view', key, `${key}: ${open.join(', ')} видит записи, которые чтение по id (@readGuard) этой роли закрывает: в отборе нет условия на участника. Добавьте его в @filter или @guard; если так задумано — запишите причину в lint.yaml.`, op.decorators.find(x => x.decorator.name === 'filter')?.node ?? op);
    for (const d of [...op.decorators].reverse()) {
      const kind = d.decorator.name;
      const value = d.args[0]?.jsValue;
      const expr = kind === 'branch' && value && typeof value === 'object' && 'when' in value
        ? value.when : kind === 'guard' || kind === 'filter' ? value : undefined;
      if (typeof expr !== 'string' || !expr.trim() || /^\w+$/.test(expr.trim())) continue;
      // одно условие в разной записи — повтор; те же слова о данных другого типа, другой связи или другом @let — нет
      const { site, compiled } = siteOf(key, kind, expr), used = compiled === undefined ? undefined : types(kind === 'branch' ? `${site}.when` : site);
      if (!used) continue;   // тип прочитанного неизвестен — совет объединить был бы догадкой
      const id = JSON.stringify([aggregate, normal(expr), normal(compiled!), used]);
      const prev = first.get(id);
      if (prev && prev !== key)
        warn('lint.repeated-condition', addresses.get(site) ?? site, `${key}: условие «${expr}» есть и в ${prev}. Проверьте, подходит ли @rule.`, d.node ?? op, command);
      else first.set(id, key);
    }
  }
  // отказ, которого не показал ни один сценарий; недостижимый уже назван выше
  for (const c of conditions ?? []) {
    if (c.path || c.standard || c.kind !== 'guard' && c.kind !== 'param' || !c.missing.includes('false') || redundant.has(c.site)) continue;
    const command = targets.commands.has(c.operation);
    out.push({ code: 'lint.unshown-refusal', id: `unshown-refusal:${c.address}`, ...(c.location ? { location: c.location } : {}), ...(command ? { command: c.operation } : {}),
      message: `${c.address}: отказ${c.error ? ` ${c.error}` : ''} не показан ни одним сценарием${command ? ` — подобрать пример: npx specscript coverage --suggest --command ${c.operation}` : ''}` });
  }
  return out;
}

// lint.yaml — принятые замечания: [{ id, why }]. id — «вид:адрес», причина обязательна
export const LINT_EXCEPTIONS = 'lint.yaml';
export function lintExceptions(text: string | undefined): Map<string, string> {
  const list = text === undefined ? [] : parseYaml(text) ?? [];
  if (!Array.isArray(list) || list.some((e: any) => typeof e?.id !== 'string' || typeof e?.why !== 'string' || !e.why.trim())) throw new Error(`${LINT_EXCEPTIONS}: нужен список { id, why }, причина обязательна`);
  return new Map(list.map((e: any) => [e.id, e.why]));
}

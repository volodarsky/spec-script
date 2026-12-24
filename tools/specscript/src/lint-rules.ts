// Замечания о читаемости и полноте модели: их показывают lint и редактор (lsp.ts). Используем исходные декораторы: два
// обращения к одному @rule после раскрытия не должны выглядеть как копии условия.
import type { DiagnosticTarget } from '@typespec/compiler';
import { parse as parseYaml } from 'yaml';
import { siteAddresses } from './addresses.ts';
import { redundantGuards } from './analyze-conditions.ts';
import { position, type CompiledModel } from './compile-model.ts';
import type { ConditionCoverage } from './coverage/conditions.ts';
import { decide } from './lib.ts';
import { canonicalExpr } from './plan-diff.ts';

export type Finding = { code: 'lint.label' | 'lint.repeated-condition' | 'lint.redundant-forbidden' | 'lint.redundant-guard' | 'lint.unshown-refusal';
  id: string; message: string; location?: { file: string; line: number; column: number }; command?: string };   // id — «вид:адрес», ключ исключения

function normal(e: string) { try { return canonicalExpr(e); } catch { return e.trim(); } }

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
  const addressOf = (key: string, kind: string, expr: string) => {
    const [an, name] = key.split('.'), a = ir.aggregates[an] as any, op = a.commands[name] ?? a.views?.[name], written = (ir as any).checkWritten ?? {};
    if (kind === 'filter') return `${key}.@filter`;
    const i = kind === 'guard' ? (op?.guards ?? []).findIndex((g: any, i: number) => (written[`${key}.@guard#${i}`] ?? g.expr) === expr) : (op?.branches ?? []).findIndex((x: any, i: number) => (written[`${key}#${i}`] ?? x.when) === expr);
    return addresses.get(kind === 'guard' ? `${key}.@guard#${i}` : `${key}#${i}`) ?? `${key}.@${kind}`;
  };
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
        op.decorators.find(x => x.decorator.name === 'guard' && x.args[0]?.jsValue === written)?.node ?? op, command);
    }
    for (const d of [...op.decorators].reverse()) {
      const kind = d.decorator.name;
      const value = d.args[0]?.jsValue;
      const expr = kind === 'branch' && value && typeof value === 'object' && 'when' in value
        ? value.when : kind === 'guard' || kind === 'filter' ? value : undefined;
      if (typeof expr !== 'string' || !expr.trim() || /^\w+$/.test(expr.trim())) continue;
      // одно условие в разной записи — повтор; параметр с тем же именем, но другого вида — нет
      const params = (agg.commands[name] ?? agg.views?.[name])?.params as Record<string, any> | undefined;
      const inputs = [...new Set([...expr.matchAll(/\binput\.(\w+)/g)].map(m => m[1]))].sort().map(p => `${p}:${params?.[p]?.type}`);
      const id = `${aggregate}:${inputs}:${normal(expr)}`;
      const prev = first.get(id);
      if (prev && prev !== key)
        warn('lint.repeated-condition', addressOf(key, kind, expr), `${key}: условие «${expr}» есть и в ${prev}. Проверьте, подходит ли @rule.`, d.node ?? op, command);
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

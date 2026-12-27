// Наблюдение за готовым Go проекта (B3 плана после 1.41): размеченная копия файлов команд и пакет-сборщик подкладываются
// тестовой сборке через -overlay. В каталоге проекта ничего не меняется, рабочая сборка о наблюдении не знает.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteAddresses } from './addresses.ts';
import { goPlural, pascal } from './cel-go.ts';
import { domainPlan } from './go-plan.ts';
import { branchesOf, type IR } from './lib.ts';
import type { TraceNode } from './trace.ts';

export type GoTrace = { nodes: TraceNode[]; attempts: number; durationUs: number; truncated?: boolean };
const PACKAGE = 'zzspectrace';
const script = (name: string) => fileURLToPath(new URL(`../scripts/${name}`, import.meta.url));

// overlay для go build: путь в проекте -> файл во временном каталоге dir
export function observeGo(ir: IR, module: string, cwd: string, dir: string): Record<string, string> {
  const plan = domainPlan(ir), address = siteAddresses(ir);
  const commands = Object.entries(ir.aggregates).flatMap(([type, a]) => Object.entries(a.commands).map(([name, c]) => ({
    receiver: plan.place(type).receiver, public: name, method: plan.transaction(type, name).method, op: `${type}.${name}`, type,
    state: pascal(a.stateField), branches: branchesOf(c).map((_: unknown, i: number) => address.get(`${type}.${name}#${i}`)!),
    // чего ждать: у фабрики статуса до команды нет
    guards: (c.guards ?? []).map((_: unknown, i: number) => address.get(`${type}.${name}.@guard#${i}`)!), factory: !!c.factory,
  })));
  const domain = join(cwd, 'domain');
  const files = readdirSync(domain, { recursive: true, encoding: 'utf8' }).filter(f => /(^|[\\/])zz_[^\\/]*\.go$/.test(f)).sort().map(f => join(domain, f));
  const got = JSON.parse(execFileSync('go', ['run', script('go-observe.go')], {
    input: JSON.stringify({ files, package: `${module}/${PACKAGE}`, commands,
      repos: Object.fromEntries(Object.keys(ir.aggregates).map(t => [goPlural(t), t])) }),
    encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
  })) as { Files: Record<string, string>; Sites: Record<string, string[]> };
  // пропущенное место выглядело бы в трассе как «не вычислялось» — это не то же самое, поэтому разметка обязана быть полной
  for (const c of commands) {
    const want = [...(c.factory ? [] : [`${c.op}.@status`]), ...c.guards, ...c.branches].sort();
    const have = [...new Set(got.Sites[c.op] ?? [])].sort();
    if (want.join('\n') !== have.join('\n')) throw new Error(`трасса Go: ${c.op} — в коде не найдены места ${want.filter(x => !have.includes(x)).join(', ') || '—'}, лишние ${have.filter(x => !want.includes(x)).join(', ') || '—'}`);
  }
  mkdirSync(join(dir, 'observed'), { recursive: true });
  const replace: Record<string, string> = { [join(cwd, PACKAGE, 'trace.go')]: script('spectrace/trace.go') };
  Object.entries(got.Files).forEach(([path, text], i) => {
    const copy = join(dir, 'observed', `${i}.go`);
    writeFileSync(copy, text);
    replace[path] = copy;
  });
  return replace;
}

export type TraceDifference = { at: string; index: number; expected?: TraceNode; actual?: TraceNode };
// что видят оба: outbox и неудачная запись (её отказ — у команды) есть только в Go
export const comparableNodes = (go: TraceNode[]) => go.filter(x => x.kind !== 'outbox' && !(x.ok === false && ['write', 'create'].includes(x.kind)));
// Первое место, где наблюдения расходятся. Сравниваются вид, адрес, исход, отказ и внешняя команда
// Отказ до первого решения (роль, форма входа) у исполнителей
// бывает и до входа в команду, и внутри: если решений нет у обоих, разницы нет.
export function traceDifference(sim: TraceNode[], go: TraceNode[]): TraceDifference | undefined {
  const shown = comparableNodes(go);
  // отказ записи пачкой: база не говорит, какая запись не принята, и принятых до неё в трассе Go нет, а у симулятора они есть
  const failed = go.findIndex(x => x.batch);
  if (failed >= 0) {
    const from = comparableNodes(go.slice(0, failed)).length, { batch, at } = go[failed];
    let n = 0;
    while (n < batch! - 1 && sim[from + n]?.kind === 'create' && sim[from + n].at === at) n++;
    sim = sim.toSpliced(from, n);
  }
  const early = (xs: TraceNode[]) => xs.every(x => x.kind === 'command' && !x.ok || x.kind === 'rollback') && xs.length <= 2;
  if (early(sim) && early(shown) && !(sim.length && shown.length)) return;
  // номера у исполнителей свои: внешняя команда — по её месту среди сравниваемых
  const view = (xs: TraceNode[]) => {
    const place = new Map(xs.map((x, i) => [x.n, i]));
    return xs.map(x => JSON.stringify([x.kind, x.at, x.ok ?? null, x.error ?? null, x.in ? place.get(x.in) ?? -1 : null]));
  };
  const a = view(sim), b = view(shown);
  // исход команды известен в конце, а узел её — первый: сначала ищем различие среди решений и действий
  const own = (i: number) => sim[i]?.kind === 'command' && shown[i]?.kind === 'command' && sim[i].at === shown[i].at;
  const n = Math.max(a.length, b.length), all = Array.from({ length: n }, (_, i) => i).filter(i => a[i] !== b[i]);
  const i = all.find(i => !own(i)) ?? all[0];
  return i === undefined ? undefined : { at: (sim[i] ?? shown[i]).at, index: i, ...(sim[i] ? { expected: sim[i] } : {}), ...(shown[i] ? { actual: shown[i] } : {}) };
}
export const traceText = (x?: TraceNode) => !x ? 'дальше ничего' : `${x.kind} ${x.at}${x.ok === undefined ? '' : x.ok ? ' ✓' : ` ✕${x.error ? ' ' + x.error : ''}`}`;

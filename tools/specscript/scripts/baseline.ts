// Снимок поведения проекта для перестройки компилятора (этап 3 плана, задача D1): перенос логики
// без изменения поведения проверяется сравнением снимков до и после.
//
//   node <инструменты>/scripts/baseline.ts <снимок.json>            (из корня проекта)
//   node <инструменты>/scripts/baseline.ts --compare <до.json> <после.json>
//
// В снимке: выражения по местам использования, результаты check --strict и analyze, карта contexts,
// explain каждой команды, impact каждого поля, наблюдения симулятора по сценариям и хеши
// сгенерированного (go/**/zz_*, out/). Хеши покрывают публичные API Go и TypeScript, схему и читаемый вид.
// Сравнение печатает различия по разделам и завершается с кодом 1, если они есть.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

// SPEC_BASELINE_TOOLS — снимок инструментами другой версии (exec-corpus.ts: эталон прежнего выпуска)
const TOOLS = process.env.SPEC_BASELINE_TOOLS ?? join(dirname(fileURLToPath(import.meta.url)), '..');
type Snapshot = Record<string, Record<string, unknown>>;

// Ключи по алфавиту на всех уровнях: снимок не зависит от порядка обхода.
const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted((v as any)[k])])) : v;

async function snapshot(): Promise<Snapshot> {
  const { reportFor } = await import(join(TOOLS, 'src/diagnostics.ts'));
  const { compileModel } = await import(join(TOOLS, 'src/compile-model.ts'));
  const { loadScenarioSet, simulate } = await import(join(TOOLS, 'src/check.ts'));
  const { parseIR } = await import(join(TOOLS, 'src/lib.ts'));
  const { examplesByOperation, explain } = await import(join(TOOLS, 'src/review-model.ts'));
  const { impact } = await import(join(TOOLS, 'src/impact.ts'));
  const { exprSites } = await import(join(TOOLS, 'src/expr-sites.ts'));

  const report = reportFor('ir', true);
  const model = await compileModel(report);
  // модель не собирается (отрицательные примеры корпуса) — в снимке её диагностика
  if (!model) return sorted({ ir: { diagnostics: report.diagnostics } }) as Snapshot;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель');
  const files = loadScenarioSet(report);
  const examples = examplesByOperation(ir, files);

  const sites: Record<string, string> = {};
  for (const { site, expr } of exprSites(ir)) sites[site] = expr;
  const explained: Record<string, unknown> = {}, impacts: Record<string, unknown> = {};
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    for (const cn of Object.keys(a.commands)) explained[`${an}.${cn}`] = explain(ir, `${an}.${cn}`, examples);
    for (const f of Object.keys(a.fields)) impacts[`${an}.${f}`] = impact(ir, `${an}.${f}`, examples);
  }
  const observations = Object.fromEntries(simulate(ir, files));

  const cli = (...args: string[]) => {
    const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args, '--json'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    try { const doc = JSON.parse(r.stdout); return { ok: doc.ok, diagnostics: doc.diagnostics, result: doc.result ?? doc.summary }; }
    catch { return { status: r.status, output: (r.stdout + r.stderr).slice(-2000) }; }
  };

  const hashes: Record<string, string> = {};
  const walk = (d: string) => {
    if (!existsSync(d)) return;
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { if (name !== 'node_modules') walk(p); }
      else if (d.startsWith('out') || name.startsWith('zz_')) hashes[relative('.', p)] = createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16);
    }
  };
  walk('go'); walk('out');

  return sorted({
    sites, explain: explained, impact: impacts, observations,
    contexts: { result: model.contexts },
    // --checks: достигнутые проверки по сценариям (эталон исполнения команд, 1.7.5)
    check: cli('check', '--strict', '--checks'), analyze: cli('analyze'),
    hashes,
  }) as Snapshot;
}

function compare(before: Snapshot, after: Snapshot): number {
  let count = 0;
  const show = (v: unknown) => { const s = JSON.stringify(v); return s === undefined ? '—' : s.length > 300 ? s.slice(0, 300) + '…' : s; };
  for (const section of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const a = before[section] ?? {}, b = after[section] ?? {};
    const lines: string[] = [];
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort())
      if (!isDeepStrictEqual(a[key], b[key])) lines.push(`  ${key}: ${show(a[key])} → ${show(b[key])}`);
    if (!lines.length) { console.log(`${section}: без изменений (${Object.keys(b).length})`); continue; }
    count += lines.length;
    console.log(`${section}: изменений ${lines.length}`);
    lines.slice(0, 40).forEach(l => console.log(l));
    if (lines.length > 40) console.log(`  … ещё ${lines.length - 40}`);
  }
  return count;
}

const args = process.argv.slice(2);
if (args[0] === '--compare' && args.length === 3) {
  const [a, b] = args.slice(1).map(p => JSON.parse(readFileSync(p, 'utf8')));
  process.exit(compare(a, b) ? 1 : 0);
} else if (args.length === 1 && !args[0].startsWith('-')) {
  writeFileSync(args[0], JSON.stringify(await snapshot(), null, 1) + '\n');
  console.log(`Снимок: ${args[0]}`);
} else {
  console.error('node scripts/baseline.ts <снимок.json> | --compare <до.json> <после.json>');
  process.exit(2);
}

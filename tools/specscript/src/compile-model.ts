import { mkdirSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { compile, formatDiagnostic, getSourceLocation, NodeHost, NoTarget, type Diagnostic, type DiagnosticTarget } from '@typespec/compiler';
import { buildIR } from './ir.ts';
import { builtinErrorLabels } from './builtin-errors.ts';
import { checkHandlers } from './handlers.ts';
import { buildRel, loadProfile, projectOf, retiredKeys, type Profile } from './rel.ts';
import { checkContexts } from './contexts.ts';
import { serviceNameProblems, storeNameProblems } from './go-names.ts';
import { dualReads } from './cel-dual.ts';
import { resolveSampleIds, type IR } from './lib.ts';
import type { Report } from './diagnostics.ts';
import { compilerCode } from './codes.ts';

export type CompiledModel = NonNullable<Awaited<ReturnType<typeof compileModel>>>;

export function position(target: DiagnosticTarget) {
  const loc = getSourceLocation(target);
  const pos = loc?.file.getLineAndCharacterOfPosition(loc.pos);
  return loc && pos && {
    file: relative(process.cwd(), loc.file.path).replaceAll('\\', '/'), line: pos.line + 1, column: pos.character + 1,
  };
}

function compilerMessage(d: Diagnostic, report: Report) {
  const location = d.target === NoTarget ? undefined : position(d.target);
  let text: string | undefined;
  if (!report.json) {
    try { text = formatDiagnostic(d, { pretty: true }); }
    catch { text = `${location ? `${location.file}:${location.line}:${location.column} - ` : ''}${d.severity} ${d.code}: ${d.message}`; }
  }
  report.add({ code: compilerCode(d.code), source: 'model', severity: d.severity, message: d.message, location }, text);
}

// @invariant с database: true, который не переводится в SQL: место — декоратор, а не общая ошибка gen.
// Остальные ошибки таблиц, как и прежде, сообщает gen
function databaseProblems(ir: IR, profile: Profile) {
  const checks = Object.entries<any>(ir.aggregates).flatMap(([aggregate, a]) => (a.checks ?? []).map((c: any) => ({ aggregate, id: c.id as string, expr: c.expr as string })));
  if (!checks.length || profile.storage?.kind !== 'postgres') return [];
  let lines: string[] = [];
  try { buildRel(ir, profile); } catch (e) { lines = String((e as Error).message).split('\n'); }
  return checks.flatMap(c => lines.filter(l => l.startsWith(`${c.aggregate}: @invariant (database) «${c.expr}»`)).map(message => ({ ...c, message })));
}

// ir, check и lint используют одну компиляцию. Неудачная сборка не даёт перейти
// к проверке сценариев по оставшемуся от предыдущего запуска снимку.
export async function compileModel(report: Report, main?: string, out?: string, host = NodeHost) {
  let profile, builtin;
  try { profile = loadProfile(); retiredKeys(profile); builtin = builtinErrorLabels(profile); main ??= projectOf(profile).main; }
  catch (e) { report.error(e, 'profile', 'profile.invalid', 'profile.yaml'); return; }
  try {
    const program = await compile(host, resolve(main), { noEmit: true });
    for (const d of program.diagnostics) compilerMessage(d, report);
    if (program.hasError()) return;
    const { ir, targets } = buildIR(program, main);
    if (builtin) ir.builtinErrorLabels = builtin;
    for (const message of resolveSampleIds(ir)) {
      report.add({ source: 'model', code: 'model.sample-id', severity: 'error', message }, `✖ ${message}`);
    }
    // имя команды или представления занято методом сервиса в Go — по тем же условиям, что у генератора (R05)
    for (const p of serviceNameProblems(ir as IR, profile)) {
      const node = (p.kind === 'команда' ? targets.commands : targets.views).get(`${p.aggregate}.${p.name}`);
      const location = node ? position(node) : undefined;
      report.add({ code: compilerCode('specscript/model'), source: 'model', severity: 'error', message: p.message, location },
        `✖ ${location ? `${location.file}:${location.line}:${location.column}: ` : ''}${p.message}`);
    }
    for (const p of storeNameProblems(ir as IR, profile)) {
      const node = targets.aggregates.get(p.aggregate);
      const location = node ? position(node) : undefined;
      report.add({ code: compilerCode('specscript/model'), source: 'model', severity: 'error', message: p.message, location },
        `✖ ${location ? `${location.file}:${location.line}:${location.column}: ` : ''}${p.message}`);
    }
    if (!report.summary.errors) for (const p of databaseProblems(ir as IR, profile)) {
      const m = targets.aggregates.get(p.aggregate) as any;
      const node = m?.decorators.find((d: any) => d.decorator.name === 'invariant' && d.args[0]?.jsValue === p.id)?.node ?? m;
      const location = node ? position(node) : undefined;
      report.add({ code: compilerCode('specscript/model'), source: 'model', severity: 'error', message: p.message, location },
        `✖ ${location ? `${location.file}:${location.line}:${location.column}: ` : ''}${p.message}`);
    }
    if (report.summary.errors) return;
    // двойной разбор (этап 3): области имён expr-scope.ts должны принимать каждое выражение проверенной модели
    if (process.env.SPECSCRIPT_DUAL_PARSE) dualReads(ir);
    const contexts = profile.contexts !== undefined || report.command === 'contexts'
      ? checkContexts(ir, targets, profile.contexts, report, position) : undefined;
    try { checkHandlers(ir as IR, profile.handlers); }
    catch (e) { report.error(e, 'profile', 'handlers.invalid', 'profile.yaml'); return; }
    // Для обзора сохраняем и разрешённые, и запрещённые рёбра. При ошибке
    // никакой потребитель модели не должен получить новый снимок IR.
    if (report.summary.errors && (report.command !== 'contexts' || out)) return;
    if (out) {
      mkdirSync('out', { recursive: true });
      writeFileSync(out, JSON.stringify(ir, null, 2) + '\n');
      report.log(`Записано: ${out}  (агрегатов: ${Object.keys(ir.aggregates).length})`);
    }
    return { ir: ir as IR, program, targets, contexts };
  } catch (e) { report.error(e, 'model', 'model.compile', main); }
}

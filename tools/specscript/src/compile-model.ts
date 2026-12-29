import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { compile, formatDiagnostic, getSourceLocation, NodeHost, NoTarget, type Diagnostic, type DiagnosticTarget } from '@typespec/compiler';
import { buildIR } from './ir.ts';
import { builtinErrorLabels } from './builtin-errors.ts';
import { unreached } from './event-process.ts';
import { checkHandlers } from './handlers.ts';
import { requiredOf } from './e2e-required.ts';
import { manualRoutes, routeProblems } from './operations.ts';
import { consumers, eventMessages } from './events-contract.ts';
import { buildRel, goPath, loadProfile, projectOf, retiredKeys, type Profile } from './rel.ts';
import { fileProblems } from './files.ts';
import { httpEnabled, httpRoutes, queryProblem, requestProblem } from './http.ts';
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
    for (const p of fileProblems(ir, profile)) {
      const op = targets.commands.get(`${p.aggregate}.${p.command}`) as any, own = [...op?.parameters?.properties?.values() ?? []].find((x: any) => x.decorators?.some((d: any) => d.decorator.name === 'file'));
      const location = position(own?.decorators.find((d: any) => d.decorator.name === 'file')?.node ?? op);
      report.add({ code: compilerCode('specscript/model'), source: 'model', severity: 'error', message: p.message, location },
        `✖ ${location ? `${location.file}:${location.line}:${location.column}: ` : ''}${p.message}`);
    }
    // параметр, который не передать в запросе: место — сам параметр, а не общая ошибка gen
    if (!report.summary.errors && httpEnabled(profile)) {
      const routes = httpRoutes(ir);
      const params = [...[...routes.commands, ...routes.files].map(r => ({ key: `${r.agg}.${r.cmd}`, op: targets.commands.get(`${r.agg}.${r.cmd}`), params: ir.aggregates[r.agg].commands[r.cmd].params, problem: (f: any) => requestProblem(f, ir.types) })),
        ...routes.views.map(r => ({ key: `${r.agg}.${r.view}`, op: targets.views.get(`${r.agg}.${r.view}`), params: ir.aggregates[r.agg].views[r.view].params, problem: queryProblem }))];
      for (const { key, op, params: ps, problem } of params) for (const [n, f] of Object.entries<any>(ps ?? {})) {
        const why = f.server ? 'значение ставит сервер (@serverSet), а сгенерированный маршрут принимает его от клиента — нужен другой вход: @httpImpl(Тело), api.routes, events.consume или @internalCommand' : problem(f);
        if (!why) continue;
        const node = op?.kind === 'Operation' ? op.parameters.properties.get(n) ?? op : op, location = node ? position(node) : undefined, message = `${key}(${n}): ${why}`;
        report.add({ code: compilerCode('specscript/model'), source: 'model', severity: 'error', message, location },
          `✖ ${location ? `${location.file}:${location.line}:${location.column}: ` : ''}${message}`);
      }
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
    try { if (profile.events?.broker === 'kafka') eventMessages(ir as IR, profile); consumers(ir as IR, profile); }
    catch (e) { report.error(e, 'profile', 'profile.invalid', 'profile.yaml'); return; }
    try {
      for (const u of unreached(ir as IR, checkHandlers(ir as IR, profile.handlers), '.', goPath('', profile)))
        report.add({ code: 'handlers.unreached', source: 'profile', severity: 'warning', message: u.message, location: { file: 'profile.yaml' } }, `⚠ ${u.message}`);
    }
    catch (e) { report.error(e, 'profile', 'handlers.invalid', 'profile.yaml'); return; }
    try {
      manualRoutes(ir as IR, profile);
      requiredOf(ir as IR, profile);
      // вопрос к проекту, а не к запросу: повторять его в каждой команде незачем
      const found = ['ir', 'check'].includes(report.command) ? routeProblems(ir as IR, profile, goPath('', profile)) : [], wrong = found.filter(p => p.strict).length;
      for (const p of found) report.add({ code: p.code, source: 'profile', severity: 'warning', message: p.message, location: { file: 'profile.yaml' } }, `⚠ ${p.message}`);
      if (wrong && report.strict && report.command === 'check') {
        const message = `маршрутов проекта не сошлось с api.routes: ${wrong}`;
        report.add({ code: 'routes.strict', source: 'profile', severity: 'error', message, location: { file: 'profile.yaml' } }, `✖ --strict: ${message}`);
      }
    }
    catch (e) { report.error(e, 'profile', 'profile.invalid', 'profile.yaml'); return; }
    // Для обзора сохраняем и разрешённые, и запрещённые рёбра. При ошибке
    // никакой потребитель модели не должен получить новый снимок IR.
    if (report.summary.errors && (report.command !== 'contexts' || out)) return;
    if (out) {
      mkdirSync('out', { recursive: true });
      // подменой: другая команда в том же проекте может читать снимок прямо сейчас
      const tmp = `${out}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(ir, null, 2) + '\n');
      renameSync(tmp, out);
      report.log(`Записано: ${out}  (агрегатов: ${Object.keys(ir.aggregates).length})`);
    }
    return { ir: ir as IR, program, targets, contexts };
  } catch (e) {
    const literals = /^Numeric value /.test(String((e as Error)?.message)) ? dateLiterals(dirname(resolve(main))) : [];
    for (const l of literals) {
      const message = `${l.name ? `${l.name}: ` : ''}дата и момент пишутся строкой — "${l.text}"`;
      report.add({ source: 'model', code: 'model.sample-id', severity: 'error', message, location: l.location }, `✖ ${l.location.file}:${l.location.line}:${l.location.column}: ${message}`);
    }
    if (!literals.length) report.error(e, 'model', 'model.compile', main);
  }
}

// Момент без кавычек (2026-12-24T09:00:00+03:00) компилятор читает как числа и падает без места ошибки (#18) — находим его сами.
// Строки и комментарии закрыты пробелами: место в файле сохраняется.
function dateLiterals(dir: string) {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsp') && !f.includes('node_modules')).sort().flatMap(f => {
    const path = join(dir, f), text = readFileSync(path, 'utf8');
    const code = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, x => x.replace(/[^\n]/g, ' '));
    return [...code.matchAll(/(?:([A-Za-z_]\w*)\s*[:=]\s*)?(\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2})?)?)/g)].map(m => {
      const before = code.slice(0, m.index + m[0].length - m[2].length).split('\n');
      return { name: m[1], text: m[2], location: { file: relative(process.cwd(), path), line: before.length, column: before.at(-1)!.length + 1 } };
    });
  });
}

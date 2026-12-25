// specscript lint [--scenarios] [--json] — замечания о модели (lint-rules.ts); принятые записаны в lint.yaml с причиной.
// --scenarios — ещё и отказы, которых не показал ни один сценарий: сценарии исполняются здесь же, на этой модели.
import { existsSync, readFileSync } from 'node:fs';
import { loadScenarioSet, scenarioEvidence } from './check.js';
import { compileModel } from './compile-model.js';
import { conditionCoverage,                        } from './coverage/conditions.js';
import { reportFor } from './diagnostics.js';
import { parseIR } from './lib.js';
import { LINT_EXCEPTIONS, lintExceptions, lintFindings } from './lint-rules.js';

const args = process.argv.slice(2), scenarios = args.includes('--scenarios');
const report = reportFor('lint', args.includes('--json'));
const unknown = args.find(a => a !== '--json' && a !== '--scenarios');
if (unknown) report.error(`неизвестный аргумент: ${unknown}`, 'cli', 'cli.option');
else await main();
report.log(`Замечаний: ${report.summary.warnings}; ошибок: ${report.summary.errors}`);
report.finish();

async function main() {
  const model = await compileModel(report);
  if (!model) return;
  let accepted                     ;
  try { accepted = lintExceptions(existsSync(LINT_EXCEPTIONS) ? readFileSync(LINT_EXCEPTIONS, 'utf8') : undefined); }
  catch (e) { return report.error(e, 'lint', 'lint.exceptions', LINT_EXCEPTIONS); }
  let conditions                                 ;
  if (scenarios) {
    const ir = parseIR(JSON.stringify(model.ir), 'текущая модель'), files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return;
    const ev = scenarioEvidence(ir, files, undefined, true);
    if (ev.failed.length) return report.error(`сценарии не проходят (${ev.failed.slice(0, 3).join(', ')}): сначала specscript check`, 'scenario', 'check.execution');
    conditions = conditionCoverage(ir, ev.looks);
  }
  const found = lintFindings(model, conditions), ids = new Set(found.map(f => f.id));
  for (const { id, ...f } of found) if (!accepted.has(id))
    report.add({ ...f, id, source: 'lint', severity: 'warning' }, `${f.location ? `${f.location.file}:${f.location.line}:${f.location.column}: ` : ''}${f.code}: ${f.message}`);
  // без --scenarios об отказах ничего не известно — и об их исключениях тоже
  for (const id of accepted.keys()) if (!ids.has(id) && (scenarios || !id.startsWith('unshown-refusal:'))) {
    const message = `${LINT_EXCEPTIONS}: ${id} — такого замечания больше нет, исключение не нужно`;
    report.add({ code: 'lint.exception', id, source: 'lint', severity: 'warning', message, location: { file: LINT_EXCEPTIONS } }, `lint.exception: ${message}`);
  }
  const kept = [...accepted.keys()].filter(id => ids.has(id)).length;
  if (kept) report.log(`Принято в ${LINT_EXCEPTIONS}: ${kept}`);
}

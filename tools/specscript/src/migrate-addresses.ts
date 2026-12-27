// specscript migrate addresses [--write] [--json] — исключения mutations.yaml: номер проверки или ветки -> устойчивый адрес
// (1.25, src/addresses.ts). Номера берутся по текущей модели, поэтому переводить нужно до её правки: сдвинулись ли они
// раньше, видно только человеку — по выражению рядом с адресом. Адреса ограничений с отпечатком (до 1.81.0) — тоже. Комментарии и причины файла сохраняются.
// Нет такой мутации — вопрос человеку, и --write ничего не пишет.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { compileModel } from './compile-model.ts';
import { reportFor } from './diagnostics.ts';
import { parseIR } from './lib.ts';
import { addressId, formerAddresses, isNumbered, movedId, siteAddresses } from './addresses.ts';
import { EXCEPTIONS, loadExceptions, modelMutations } from './mutate.ts';

const args = process.argv.slice(2), write = args.includes('--write');
const report = reportFor('migrate', args.includes('--json'));
const unknown = args.filter(a => a !== '--json' && a !== '--write');

async function main() {
  if (unknown.length) return report.error(`неизвестная опция ${unknown.join(' ')}: specscript migrate addresses [--write] [--json]`, 'cli', 'cli.option');
  const model = await compileModel(report);
  if (!model) return;
  const ir = parseIR(JSON.stringify(model.ir), 'текущая модель');
  const changes: { file: string; line: number; field: 'id'; before: string; after: string; description: string; expr?: string }[] = [];
  let questions = 0, text = existsSync(EXCEPTIONS) ? readFileSync(EXCEPTIONS, 'utf8') : '';
  const ex = (() => { try { return loadExceptions(EXCEPTIONS, true); } catch (e) { report.error((e as Error).message, 'mutate', 'mutate.exceptions', EXCEPTIONS); } })();
  if (!ex) return;
  const map = siteAddresses(ir), former = formerAddresses(ir), all = new Map(modelMutations(ir).map(m => [m.id, m]));
  const lines = text.split('\n'), known = new Set([...ex.equivalent.keys(), ...ex.known]);
  const place = (id: string) => new RegExp(`(^|[\\s"'])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|["'\\s])`);
  for (const id of known) {
    if (!isNumbered(id) && !movedId(id, former)) continue;
    const after = addressId(ir, id, map), m = after ? all.get(after) : undefined, re = place(id);
    const line = lines.findIndex(l => re.test(l)) + 1;
    if (!after || !m) {
      questions++;
      const message = `${id}: такой мутации в модели нет — уберите исключение или найдите проверку, к которой оно относилось`;
      report.add({ code: 'migrate.question', source: 'migrate', severity: 'warning', message, location: { file: EXCEPTIONS, line: line || 1, column: 1 } }, `  ? ${EXCEPTIONS}:${line} ${message}`);
      continue;
    }
    changes.push({ file: EXCEPTIONS, line, field: 'id', before: id, after, description: m.description, ...(m.expr ? { expr: m.expr } : {}) });
    lines.forEach((l, i) => { lines[i] = l.replace(re, (_, lead) => lead + after); });
  }
  changes.sort((a, b) => a.line - b.line);
  for (const c of changes) report.log(`  ${c.file}:${c.line}  ${c.before} → ${c.after}\n      ${c.description}${c.expr ? `\n      выражение: ${c.expr}` : ''}`);
  if (!changes.length && !questions) report.log('  номеров и прежних адресов нет — переводить нечего');
  const written = write && !questions && changes.length > 0;
  if (written) { writeFileSync(EXCEPTIONS, lines.join('\n')); report.log(`Записано: ${EXCEPTIONS} (${changes.length})`); }
  else if (write && questions) report.add({ code: 'migrate.write', source: 'migrate', severity: 'error', message: 'ничего не записано: есть вопросы' }, '✖ ничего не записано: есть вопросы');
  else if (changes.length && !questions) report.log('Проверьте, что выражение — то, о котором записано исключение. Записать: npx specscript migrate addresses --write');
  return { changes, retired: [] as string[], questions, written };
}
const result = await main();
report.finish(result ? { result } : {});

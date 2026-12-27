// Форматируем только исходники проекта. Сначала проверяем весь набор в памяти,
// затем (только с --write) записываем отличающиеся файлы.
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { createSourceFile, formatTypeSpec, NodeHost } from '@typespec/compiler';
import { format } from 'prettier';
import { isMap, isSeq, parseDocument, visit } from 'yaml';
import { compileModel } from './compile-model.ts';
import { reportFor } from './diagnostics.ts';
import { settled } from './fmt-settle.ts';
import { scenarioDocument, type MomentIssue } from './scenario-yaml.ts';
import { scenarioMoments, type IR } from './lib.ts';

const args = process.argv.slice(2);
const write = args.includes('--write'), check = args.includes('--check');
const report = reportFor('fmt', args.includes('--json'));
const changed = new Map<string, string>();
const unknown = args.find(a => a.startsWith('-') && !['--write', '--check', '--json'].includes(a));
if (unknown) report.error(`неизвестная опция: ${unknown}`, 'cli', 'cli.option');
else if (write && check) report.error('--check и --write несовместимы', 'cli', 'cli.option');
else {
  try { await run(args.filter(a => !a.startsWith('-'))); }
  catch (e) { report.error(e, 'format', 'format.failed'); }
}
report.finish({ changed: [...changed.keys()] });

function local(path: string) {
  const file = relative(process.cwd(), path);
  return !isAbsolute(file) && !file.split(sep).some(x => x === '..' || x === 'node_modules');
}

async function formatted(file: string, text: string, ir: IR, warn = false) {
  const opts = { printWidth: 120, endOfLine: text.includes('\r\n') ? 'crlf' as const : 'lf' as const };
  if (file.endsWith('.tsp')) return settled(x => formatTypeSpec(x, opts), text);
  const parse = (input: string, show = false) => {
    const moments: MomentIssue[] = [];
    const { doc } = scenarioDocument(input, file, { moments, ir });
    const warnings = scenarioMoments(file, moments, ir);
    if (show) for (const d of warnings) report.add(d);
    return doc;
  };
  const raw = (input: string) => scenarioDocument(input, undefined, { ir }).doc;
  const before = parse(text, warn);
  const result = await format(quoteQuestions(text), { ...opts, parser: 'yaml', proseWrap: 'preserve' });
  // Сравнение включает порядок ключей и десятичную запись @scale, например 60.00.
  if (JSON.stringify(before) !== JSON.stringify(parse(result)) ||
      JSON.stringify(raw(text)) !== JSON.stringify(raw(result)))
    throw new Error('после форматирования изменились данные или порядок ключей YAML');
  return result;
}

// «?» в значении без кавычек внутри { } и [ ] по YAML 1.2 допустим, но PyYAML и другие парсеры YAML 1.1 на нём останавливаются
export function quoteQuestions(text: string): string {
  const spots: { from: number; to: number; value: string }[] = [];
  visit(parseDocument(text), { Scalar(_, node, path) {
    if (node.type === 'PLAIN' && typeof node.value === 'string' && node.value.includes('?') && node.range && path.some(p => (isMap(p) || isSeq(p)) && p.flow)) spots.push({ from: node.range[0], to: node.range[1], value: node.value });
  } });
  for (const s of spots.reverse()) text = text.slice(0, s.from) + JSON.stringify(s.value) + text.slice(s.to);
  return text;
}

function content({ commandSources, checkSources, checkWritten, ...ir }: IR) {
  return JSON.stringify(ir);
}

async function run(paths: string[]) {
  const model = await compileModel(report);
  if (!model) return;
  const files = new Set([...model.program.sourceFiles.keys()]
    .filter(p => p.endsWith('.tsp') && local(p)).map(p => relative(process.cwd(), p)));
  if (existsSync('spec')) for (const f of readdirSync('spec')) {
    if (f.endsWith('.scenarios.yaml')) files.add(relative(process.cwd(), `spec/${f}`));
  }
  const selected = paths.length ? new Set(paths.map(p => relative(process.cwd(), p))) : files;
  for (const file of [...selected].sort()) {
    try {
      if (!files.has(file) || !lstatSync(file).isFile()) throw new Error('нужен файл модели проекта или spec/*.scenarios.yaml');
      const text = readFileSync(file, 'utf8');
      const result = await formatted(file, text, model.ir, true);
      if (result === text) continue;
      if (await formatted(file, result, model.ir) !== result) throw new Error('повторное форматирование изменило результат');
      changed.set(file, result);
    } catch (e) { report.error(e, 'format', 'format.input', file); }
  }
  // Ошибка во входе не скрывает отличий в остальных файлах, но запрещает запись всего набора.
  const blocked = report.summary.errors > 0;
  if ([...changed.keys()].some(p => p.endsWith('.tsp'))) {
    const overlay = new Map([...changed].map(([p, text]) => [resolve(p), text]));
    // отдельный отчёт: compileModel не собирает модель, если в отчёте уже есть ошибки входа
    const inner = reportFor('fmt', true);
    const next = await compileModel(inner, undefined, undefined, {
      ...NodeHost,
      readFile: async path => {
        const text = overlay.get(resolve(path));
        return text === undefined ? NodeHost.readFile(path) : createSourceFile(text, path);
      },
    });
    for (const d of inner.diagnostics) report.add(d);
    if (!next) return;
    if (content(model.ir) !== content(next.ir)) {
      report.error('после форматирования изменился IR модели', 'format', 'format.model');
      return;
    }
  }
  for (const [file, text] of changed) {
    if (write && !blocked) writeFileSync(file, text);
    if (check) report.add({ code: 'format.required', severity: 'error', source: 'format',
      message: 'требуется форматирование', location: { file } });
    report.log(`${write && !blocked ? 'Записано' : 'Изменится'}: ${file}`);
  }
  if (write && blocked && changed.size) report.log('Ничего не записано: сначала исправьте ошибки выше');
  report.log(`Файлов проверено: ${selected.size}; отличий: ${changed.size}`);
}

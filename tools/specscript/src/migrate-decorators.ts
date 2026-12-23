// specscript migrate decorators [--write] [--json] — убранные декораторы модели (1.25: @ownKey, @externalId, @check) ->
// их замены (retired-decorators.ts). Записи находит компилятор, а не поиск по тексту: видны @@ownKey(…) и перенос строк,
// а примеры в комментариях не трогаются. Проверка перехода — сборка исправленного текста в памяти: IR обязан совпасть.
import { writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { compile, createSourceFile, NodeHost } from '@typespec/compiler';
import { position } from './compile-model.ts';
import { compilerCode } from './codes.ts';
import { reportFor } from './diagnostics.ts';
import { buildIR } from './ir.ts';
import { loadProfile, projectOf } from './rel.ts';
import type { Retired } from './retired-decorators.ts';

const args = process.argv.slice(2), write = args.includes('--write');
const report = reportFor('migrate', args.includes('--json'));
const unknown = args.filter(a => a !== '--json' && a !== '--write');

// места записи (строка и колонка) от замены сдвигаются — в сравнение не входят
const content = (ir: any) => { const { commandSources, checkSources, ...plan } = JSON.parse(JSON.stringify(ir)); return plan; };

async function build(main: string, texts = new Map<string, string>()) {
  const program = await compile({ ...NodeHost, readFile: async (path: string) => {
    const text = texts.get(resolve(path));
    return text === undefined ? NodeHost.readFile(path) : createSourceFile(text, path);
  } }, resolve(main), { noEmit: true });
  // ошибки модели повторяет buildIR — здесь только ошибки самого TypeSpec
  const errors = program.diagnostics.filter(d => d.severity === 'error' && d.code !== 'specscript/model').map(d => ({ message: d.message, target: d.target as any }));
  if (errors.length) return { ir: undefined, errors, retired: [] as Retired[] };
  const { ir, problems, retired } = buildIR(program, main), old = new Set(retired.map(r => r.node));
  return { ir, errors: problems.filter(p => !old.has(p.target)), retired };
}
const at = (target: any) => { try { return position(target); } catch { return undefined; } };

async function main() {
  if (unknown.length) return report.error(`неизвестная опция ${unknown.join(' ')}: specscript migrate decorators [--write] [--json]`, 'cli', 'cli.option');
  let entry: string;
  try { entry = projectOf(loadProfile()).main; } catch (e) { return report.error(e, 'profile', 'profile.invalid', 'profile.yaml'); }
  const before = await build(entry);
  // модель с другими ошибками не с чем сравнивать
  for (const e of before.errors) { const location = at(e.target); report.add({ code: compilerCode('specscript/model'), source: 'model', severity: 'error', message: e.message, location }, `✖ ${location ? `${location.file}:${location.line} ` : ''}${e.message}`); }
  if (before.errors.length) return;

  const changes = before.retired.map(r => ({ file: relative(process.cwd(), r.file).replaceAll('\\', '/'), line: at(r.node)!.line, field: 'decorator', before: r.before, after: r.after }));
  let questions = 0;
  before.retired.forEach((r, i) => {
    const c = changes[i], outside = c.file.startsWith('../') || c.file.includes('node_modules/');
    if (r.text !== undefined && !outside) return report.log(`  ${c.file}:${c.line}  ${c.before}  →  ${c.after}`);
    questions++;
    const message = `${c.before} → ${c.after}: ${outside ? 'файл вне проекта' : 'внутри записи комментарий'} — замените вручную`;
    report.add({ code: 'migrate.question', source: 'migrate', severity: 'warning', message, location: { file: c.file, line: c.line, column: at(r.node)!.column } }, `  ? ${c.file}:${c.line} ${message}`);
  });
  if (!changes.length) report.log('  убранных декораторов нет — переводить нечего');

  let written = false;
  if (changes.length && !questions) {
    const texts = new Map<string, string>();
    for (const r of [...before.retired].reverse()) {   // с конца файла: позиции остальных не сдвигаются
      const path = resolve(r.file), text = texts.get(path) ?? (await NodeHost.readFile(r.file)).text;
      texts.set(path, text.slice(0, r.pos) + r.text + text.slice(r.end));
    }
    const after = await build(entry, texts);
    if (after.errors.length || after.retired.length || !isDeepStrictEqual(content(before.ir), content(after.ir)))
      report.add({ code: 'migrate.transition', source: 'migrate', severity: 'error', message: `после замены модель другая: ${after.errors[0]?.message ?? 'IR не совпал'}` },
        `✖ после замены модель другая: ${after.errors[0]?.message ?? 'IR не совпал'}`);
    else {
      report.log('IR до и после: одинаковы');
      if (write) { for (const [path, text] of texts) writeFileSync(path, text); written = true; report.log(`Записано: ${[...texts.keys()].map(p => relative(process.cwd(), p)).join(', ')}`); }
      else report.log('Записать: npx specscript migrate decorators --write');
    }
  }
  if (write && changes.length && !written) report.add({ code: 'migrate.write', source: 'migrate', severity: 'error', message: 'ничего не записано: есть вопросы или проверка перехода не пройдена' },
    '✖ ничего не записано: есть вопросы или проверка перехода не пройдена');
  return { changes, retired: [] as string[], questions, written };
}
const result = await main();
report.finish(result ? { result } : {});

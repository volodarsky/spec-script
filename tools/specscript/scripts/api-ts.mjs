// Экспорты TypeScript-клиента — по строке на имя, поле и тип. compat.sh сравнивает вывод
// до и после обновления: прежние строки должны сохраниться.
//
//   node api-ts.mjs <каталог клиента>     (из каталога веб-клиента: typescript — из его зависимостей)
//   node api-ts.mjs --against <копия прежнего клиента> <каталог клиента>
//
// Второй режим проверяет направление: строки не видят, что новое обязательное поле запроса
// ломает прежний вызов. Каждая прежняя функция и метод фабрики (createApi) присваивается из новой
// версии: TypeScript сам проверяет, что прежние аргументы подходят новым параметрам, а новый
// ответ — прежнему ожиданию, транзитивно, с необязательностью и объединениями.
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';

const against = process.argv[2] === '--against' ? resolve(process.argv[3]) : undefined;
const dir = resolve(process.argv[against ? 4 : 2]);
const ts = createRequire(join(process.cwd(), 'package.json'))('typescript');
const sources = d => readdirSync(d).filter(f => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')).map(f => join(d, f));
const options = {
  strict: true, skipLibCheck: true, noEmit: true, jsx: ts.JsxEmit.Preserve,
  module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022,
};
if (against) process.exit(compatible(against, dir));
const files = sources(dir);
const program = ts.createProgram(files, options);
const checker = program.getTypeChecker();
const flags = ts.TypeFormatFlags.NoTruncation;
// Варианты объединения верхнего уровня — по тексту записи, с учётом скобок и строк.
function variants(text) {
  const out = [];
  let depth = 0, quote = '', start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('([{<'.includes(c)) depth++;
    else if (')]}>'.includes(c)) depth--;
    else if (depth === 0 && text.startsWith(' | ', i)) { out.push(text.slice(start, i)); start = i + 3; i += 2; }
  }
  out.push(text.slice(start));
  return out;
}
// Тип строкой; варианты объединения верхнего уровня упорядочены: перестановка не меняет строки.
const show = (type, extra = 0) => {
  const text = checker.typeToString(type, undefined, flags | extra);
  return type.isUnion() ? variants(text).sort().join(' | ') : text;
};
const lines = new Set();
for (const file of files) {
  const source = program.getSourceFile(file);
  const module = source && checker.getSymbolAtLocation(source);
  if (!module) continue;
  const prefix = `${relative(dir, file)}: `;
  for (let symbol of checker.getExportsOfModule(module)) {
    const name = symbol.getName();
    if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    if (symbol.flags & (ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Interface | ts.SymbolFlags.Enum)) {
      const type = checker.getDeclaredTypeOfSymbol(symbol);
      const props = type.isUnion() || type.isIntersection() ? [] : checker.getPropertiesOfType(type);
      // Тип-объект — строкой на поле: новое поле не меняет прежних строк.
      if (props.length && !(symbol.flags & ts.SymbolFlags.Enum)) {
        lines.add(`${prefix}type ${name}`);
        for (const p of props) {
          const optional = p.flags & ts.SymbolFlags.Optional ? '?' : '';
          lines.add(`${prefix}field ${name}.${p.getName()}${optional}: ${show(checker.getTypeOfSymbol(p))}`);
        }
      } else if (type.isUnion() && !(symbol.flags & ts.SymbolFlags.Enum)) {
        // Объединение — строкой на вариант: удаление варианта теряет строку, новый вариант её не трогает.
        lines.add(`${prefix}type ${name}`);
        for (const v of variants(checker.typeToString(type, undefined, flags | ts.TypeFormatFlags.InTypeAlias)))
          lines.add(`${prefix}type ${name} | ${v}`);
      } else lines.add(`${prefix}type ${name} = ${show(type, ts.TypeFormatFlags.InTypeAlias)}`);
    }
    if (symbol.flags & ts.SymbolFlags.Value && !(symbol.flags & ts.SymbolFlags.Enum)) {
      const type = checker.getTypeOfSymbol(symbol);
      const [call, ...more] = type.getCallSignatures();
      const result = call && !more.length ? call.getReturnType() : undefined;
      // Фабрика объекта (createApi) — строкой на метод результата: новый метод не меняет прежних строк.
      if (result && result.flags & ts.TypeFlags.Object && result.symbol?.flags & (ts.SymbolFlags.TypeLiteral | ts.SymbolFlags.ObjectLiteral)) {
        // Тип параметра — как записан (Api), а не раскрытый: состав Api уже проверяют строки createApi().
        const param = p => p.valueDeclaration?.type?.getText() ?? show(checker.getTypeOfSymbol(p));
        const params = call.getParameters().map(p => `${p.getName()}${p.valueDeclaration?.questionToken ? '?' : ''}: ${param(p)}`).join(', ');
        lines.add(`${prefix}value ${name}(${params})`);
        for (const p of checker.getPropertiesOfType(result))
          lines.add(`${prefix}result ${name}().${p.getName()}: ${show(checker.getTypeOfSymbol(p))}`);
      } else lines.add(`${prefix}value ${name}: ${show(type)}`);
    }
  }
}
console.log([...lines].sort().join('\n'));

// Прежняя копия и проверочный файл — рядом с клиентом: импорты пакетов (react-query) разрешаются
// из тех же node_modules, иначе типы стали бы any и проверка прошла бы молча.
function compatible(oldDir, newDir) {
  const work = mkdtempSync(join(dirname(newDir), '.api-compat-'));
  try {
    cpSync(oldDir, join(work, 'old'), { recursive: true });
    const oldFiles = sources(join(work, 'old'));
    const setup = ts.createProgram(oldFiles, options);
    const checker = setup.getTypeChecker();
    const imports = [], checks = [];
    const mod = f => basename(f).replace(/\.tsx?$/, '');
    oldFiles.forEach((file, i) => {
      const module = checker.getSymbolAtLocation(setup.getSourceFile(file));
      if (!module) return;
      const rel = relative(work, join(newDir, mod(file))).split('\\').join('/');
      imports.push(`import * as O${i} from './old/${mod(file)}'`, `import * as N${i} from '${rel.startsWith('.') ? rel : './' + rel}'`);
      for (let symbol of checker.getExportsOfModule(module)) {
        const name = symbol.getName();
        if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        if (!(symbol.flags & ts.SymbolFlags.Value) || symbol.flags & ts.SymbolFlags.Enum) continue;
        const label = `${basename(file)}: ${name}`;
        const type = checker.getTypeOfSymbol(symbol);
        const [call, ...more] = type.getCallSignatures();
        const result = call && !more.length ? call.getReturnType() : undefined;
        if (result && result.flags & ts.TypeFlags.Object && result.symbol?.flags & (ts.SymbolFlags.TypeLiteral | ts.SymbolFlags.ObjectLiteral)) {
          // Фабрика: параметры самой фабрики и каждый метод результата отдельно — ошибка называет метод.
          checks.push([`${label}()`, `{ const _: (...a: Parameters<typeof O${i}.${name}>) => unknown = N${i}.${name} }`]);
          for (const p of checker.getPropertiesOfType(result)) {
            const key = JSON.stringify(p.getName());
            checks.push([`${label}().${p.getName()}`,
              `{ const _: ReturnType<typeof O${i}.${name}>[${key}] = null! as ReturnType<typeof N${i}.${name}>[${key}] }`]);
          }
        } else checks.push([label, `{ const _: typeof O${i}.${name} = N${i}.${name} }`]);
      }
    });
    const lines = [...imports, ...checks.map(c => c[1])];
    const checkFile = join(work, 'check.ts');
    writeFileSync(checkFile, lines.join('\n') + '\n');
    const program = ts.createProgram([checkFile], options);
    const found = [];
    for (const d of ts.getPreEmitDiagnostics(program)) {
      // Из цепочки TypeScript — два последних звена (параметр и поле), без путей import("…").
      const text = ts.flattenDiagnosticMessageText(d.messageText, '\n').split('\n').map(l => l.trim())
        .slice(-2).join(' ← ').replace(/import\("[^"]*"\)\./g, '');
      if (d.file?.fileName !== checkFile) { found.push(`${d.file ? relative(work, d.file.fileName) : ''}: ${text}`); continue; }
      const line = d.file.getLineAndCharacterOfPosition(d.start ?? 0).line;
      const label = line < imports.length ? 'импорт' : checks[line - imports.length][0];
      found.push(`${label}: ${text}`);
    }
    if (!found.length) {
      console.log(`прежние вызовы совместимы: ${checks.length}`);
      return 0;
    }
    console.error(`несовместимо с прежним клиентом:\n${found.join('\n')}`);
    return 1;
  } finally { rmSync(work, { recursive: true, force: true }); }
}

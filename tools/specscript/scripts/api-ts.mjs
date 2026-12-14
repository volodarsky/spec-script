// Экспорты TypeScript-клиента — по строке на имя, поле и тип. compat.sh сравнивает вывод
// до и после обновления: прежние строки должны сохраниться.
//
//   node api-ts.mjs <каталог клиента>     (из каталога веб-клиента: typescript — из его зависимостей)
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';

const dir = resolve(process.argv[2]);
const ts = createRequire(join(process.cwd(), 'package.json'))('typescript');
const files = readdirSync(dir).filter(f => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')).map(f => join(dir, f));
const program = ts.createProgram(files, {
  strict: true, skipLibCheck: true, noEmit: true, jsx: ts.JsxEmit.Preserve,
  module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022,
});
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

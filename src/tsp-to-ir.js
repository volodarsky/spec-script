// TypeSpec (модель проекта [+ модель хранения]) -> IR (out/model.ir.json).
// Проверки модели выполняет сама библиотека (spec.js -> $onValidate), здесь — только запись.
// Запуск: node src/tsp-to-ir.ts [main.tsp] [out.json]

import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile, NodeHost, formatDiagnostic } from '@typespec/compiler';
import { buildIR } from './ir.js';
import { projectOf } from './rel.js';
import { resolveSampleIds } from './lib.js';

// точка входа: модель хранения из профиля (она импортирует доменную модель) или сама доменная модель
const [mainPath = projectOf().main, outPath = 'out/model.ir.json'] = process.argv.slice(2);

const program = await compile(NodeHost, resolve(mainPath), { noEmit: true });
// pretty-вывод (фрагмент кода) может упасть на неудачной позиции — тогда без фрагмента: код, сообщение, файл:строка
const plain = (d     ) => {
  const t = d.target && typeof d.target === 'object' && 'file' in d.target ? d.target : undefined;
  let at = '';
  if (t?.file) { const { line, character } = t.file.getLineAndCharacterOfPosition(t.pos ?? 0); at = `${t.file.path}:${line + 1}:${character + 1} - `; }
  return `${at}${d.severity} ${d.code}: ${d.message}`;
};
for (const d of program.diagnostics) {
  let s        ;
  try { s = formatDiagnostic(d, { pretty: true }); } catch { try { s = formatDiagnostic(d, { pretty: false }); } catch { s = plain(d); } }
  console.log(s);
}
if (program.hasError()) process.exit(1);

const { ir } = buildIR(program, mainPath);
// образцы: запись id «агрегат_число» (числовые ключи) -> id домена; чужой префикс у ссылки — ошибка
const sampleErrors = resolveSampleIds(ir       );
if (sampleErrors.length) { for (const e of sampleErrors) console.log(`✖ ${e}`); process.exit(1); }
mkdirSync('out', { recursive: true });
writeFileSync(outPath, JSON.stringify(ir, null, 2) + '\n');
console.log(`Записано: ${outPath}  (агрегатов: ${Object.keys(ir.aggregates).length})`);

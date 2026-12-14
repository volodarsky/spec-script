#!/usr/bin/env node
// Разбор отчёта specscript mutate --strict --json для релиза: итог одной строкой; при ошибке — новые выжившие
// (их нет в mutations.yaml) с местом и командой повтора, сбои, а также команда повтора всего набора.
// node scripts/mutate-check.mjs <отчёт.json> <проект> <код выхода mutate>
import { readFileSync } from 'node:fs';

const [path, project, status] = process.argv.slice(2);
let doc;
try { doc = JSON.parse(readFileSync(path, 'utf8')); }
catch (e) { console.log(`✖ ${project}: отчёт mutate не читается (${e.message}), код выхода ${status}`); process.exit(1); }
const r = doc.result;
const at = l => (l ? `  ${l.file}:${l.line}` : '');
if (r) {
  const s = r.summary;
  console.log(`  ${project}${r.go ? ' (Go)' : ''}: мутаций ${s.selected} из ${s.generated}, обнаружено ${s.killed}, выжило ${s.survived} (новых ${s.new}), эквивалентных ${s.equivalent}, не собралось ${s.invalid}`);
}
const ok = doc.ok === true && String(status) === '0';
if (!ok) {
  for (const m of r?.mutations ?? []) {
    if (m.status === 'survived' && !m.known) console.log(`    ! выжила ${m.id} — ${m.description}${at(m.location)}\n        повтор: (cd ${project} && npx specscript mutate --only ${m.id}${r.go ? ' --go' : ''})`);
    if (m.status === 'error') console.log(`    ✖ сбой ${m.id}: ${m.message}`);
  }
  for (const d of doc.diagnostics.filter(d => d.severity === 'error')) console.log(`    ✖ ${d.code}: ${d.message}`);
  if (r?.replay) console.log(`    весь набор: (cd ${project} && ${r.replay} --strict)`);
  console.log('    новая выжившая — нужен сценарий (граница, отказ) или запись в mutations.yaml: equivalent с причиной; принять как известную — mutate --record');
  process.exit(1);
}

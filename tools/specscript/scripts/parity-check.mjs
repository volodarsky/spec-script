// Проверка отчёта `parity --json` при выпуске: release.sh (рабочие копии) и compat.sh (обновлённые проекты).
//   node parity-check.mjs <отчёт.json> <проект: examples/vetclinic | tools/lab> <код выхода parity> [--base]
// --base — проект из прежнего выпуска (compat.sh): сценариев с шагами (1.12) в нём нет, flows не требуется.
// Пропуск разрешён только для сценариев из списка ниже: их команды вызывают эффекты impl/,
// симулятор их не исполняет. Новый пропуск, расхождение, отчёт без результата или ненулевой
// код выхода parity, пустой прогон (нет сценариев или шагов), отсутствие одного из стендов и прогон без
// запросов и чтений (parity --include-reads, 1.10) и без сценариев с шагами (1.12) останавливают выпуск до тегов.
import { readFileSync } from 'node:fs';

export const ALLOWED_SKIPS = {
  'examples/vetclinic': [],
  'tools/lab': ['l46/remark-plain', 'l46/remark-urgent'],
};

const diagnostics = report => (Array.isArray(report?.diagnostics) ? report.diagnostics : [])
  .map(d => `${d?.code ?? '?'}: ${d?.message ?? ''}`).join('; ');

// Отчёт из текста файла: пустой или не JSON — сбой чтения, а не «проблем нет».
export function parse(text) {
  if (!text.trim()) return { error: 'отчёт parity пуст — parity не дошёл до вывода' };
  try { return { report: JSON.parse(text) }; }
  catch (e) { return { error: `отчёт parity не читается как JSON: ${e.message}` }; }
}

export function problems(report, project, status, { base = false } = {}) {
  const allowed = ALLOWED_SKIPS[project];
  if (!allowed) return [`нет списка пропусков для ${project}`];
  const out = [];
  if (!Number.isInteger(status)) out.push(`нет кода выхода parity: ${JSON.stringify(status)}`);
  else if (status !== 0) out.push(`parity завершился с кодом ${status}`);
  if (report?.version !== 1 || report?.command !== 'parity') {
    out.push(`не отчёт parity версии 1 (version ${JSON.stringify(report?.version)}, command ${JSON.stringify(report?.command)})`);
    return out;
  }
  const r = report.result;
  if (!report.ok || !r) out.push(`parity: ${diagnostics(report) || (r ? 'ok: false без диагностик' : 'нет result и диагностик')}`);
  if (!r) return out;
  // Полнота: пустой прогон или прогон на одном стенде ничего не сравнил, хотя ok и код 0.
  for (const key of ['scenarios', 'sequences', 'steps'])
    if (!Number.isInteger(r[key]) || r[key] <= 0) out.push(`пустой прогон parity: ${key} = ${JSON.stringify(r[key])}`);
  const reads = r.reads;
  if (!reads || typeof reads !== 'object') out.push('parity без запросов и чтений — запустите с --include-reads');
  else for (const key of ['queries', 'reads', 'steps'])
    if (!Number.isInteger(reads[key]) || reads[key] < 0) out.push(`в отчёте parity нет reads.${key}`);
  if (reads && Number.isInteger(reads.steps) && reads.steps !== reads.queries + reads.reads) out.push('reads.steps ≠ queries + reads');
  // многошаговые (1.12): в обоих проектах они есть — отчёт без них не сравнил шаги
  if (!r.flows || typeof r.flows !== 'object') { if (!base) out.push('parity без сценариев с шагами (result.flows)'); }
  else for (const key of ['scenarios', 'steps'])
    if (!Number.isInteger(r.flows[key]) || r.flows[key] <= 0) out.push(`в отчёте parity неверно flows.${key}: ${JSON.stringify(r.flows[key])}`);
  for (const key of ['failures', 'skipped'])
    if (!Array.isArray(r[key])) out.push(`в отчёте parity нет списка ${key}`);
  const backends = Array.isArray(r.backends) ? r.backends : [];
  if (!backends.includes('postgres')) out.push('parity без Postgres');
  if (!backends.includes('memory')) out.push('parity без стенда в памяти');
  const kinds = { query: 'запрос', read: 'чтение' };
  for (const f of Array.isArray(r.failures) ? r.failures : [])
    out.push(`расхождение ${f.scenario} (${f.backend}, ${kinds[f.kind] ?? `шаг ${f.step}${f.operation ? ' ' + f.operation : ''}`})`);
  const skips = Array.isArray(r.skipped) ? r.skipped : [];
  const skipped = skips.map(s => s.scenario);
  for (const s of skips) if (!allowed.includes(s.scenario)) out.push(`новый пропуск ${s.scenario}: ${s.reason}`);
  for (const id of allowed) if (!skipped.includes(id)) out.push(`${id} больше не пропускается — уберите из списка`);
  return out;
}

if (import.meta.main) {
  const [path, project, code, flag] = process.argv.slice(2);
  let text = '';
  try { text = readFileSync(path, 'utf8'); }
  catch (e) { console.log(`✖ ${project}: отчёт parity не прочитан: ${e.message}`); process.exit(1); }
  const { report, error } = parse(text);
  const status = /^\d+$/.test(code ?? '') ? Number(code) : code;
  const found = error ? [error, ...(Number(status) ? [`parity завершился с кодом ${status}`] : [])] : problems(report, project, status, { base: flag === '--base' });
  if (found.length) { console.log(found.map(p => `✖ ${project}: ${p}`).join('\n')); process.exit(1); }
  const r = report.result;
  console.log(`  parity ${project}: ${r.steps} шагов команд и ${r.reads.steps} запросов и чтений на каждом стенде${r.flows ? `, ${r.flows.steps} шагов в сценариях с шагами (${r.flows.scenarios})` : ''}, пропущено ${r.skipped.length} из разрешённых`);
}
